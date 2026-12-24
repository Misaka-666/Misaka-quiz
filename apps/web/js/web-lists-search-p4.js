(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Adapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebLists] MisakaCore is required before web-lists-search-p4.js');
  }
  if (!Adapter) {
    throw new Error('[MisakaWebLists] MisakaStateAdapter is required before web-lists-search-p4.js');
  }

  const Models = Core.load('domain/Models');
  const PendingNotes = Core.load('state/PendingNotes');
  const QuestionSearch = Core.load('state/QuestionSearch');
  const WrongBookOps = Core.load('state/WrongBookOps');
  const BankGroups = Core.load('state/BankGroups');
  const AnswerJudge = Core.load('state/AnswerJudge');
  const LatexDisplayFormatter = Core.load('state/LatexDisplayFormatter');

  function formatLatex(raw) {
    const s = String(raw ?? '');
    return s ? LatexDisplayFormatter.formatLatexDisplay(s) : '';
  }

  function aiCacheSummaryFor(bankId, q) {
    if (!globalObj.MisakaWebAI || typeof globalObj.MisakaWebAI.getSingleQuestionAiSummary !== 'function') {
      return { hasAnalysis: false, askCount: 0, label: '' };
    }
    return globalObj.MisakaWebAI.getSingleQuestionAiSummary(bankId, q);
  }

  const CHUNK_SIZE = 40;
  const TYPE_TABS = [
    { key: '', label: '全部' },
    { key: 'single', label: '单选' },
    { key: 'multiple', label: '多选' },
    { key: 'judge', label: '判断' },
    { key: 'blank', label: '填空' },
    { key: 'short', label: '简答' }
  ];

  // =========================================================================
  // 1. 纯逻辑与跨端语义层（Node 回归直测）
  // =========================================================================

  function cloneJson(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function normGroupName(raw) {
    return Models.normalizeBankGroupName(raw == null ? '' : String(raw));
  }

  function ensureListScope(state, settingKey) {
    Adapter.ensureExtendedState(state);
    const raw = state.settings[settingKey];
    let scope = { mode: 'ALL', value: '' };
    if (raw && typeof raw === 'object') {
      const m = String(raw.mode || 'ALL').toUpperCase();
      const v = String(raw.value || '').trim();
      if (m === 'GROUP' && v) {
        const exists = (state.banks || []).some(b => normGroupName(b.groupName) === v);
        scope = exists ? { mode: 'GROUP', value: v } : { mode: 'ALL', value: '' };
      } else if (m === 'BANK' && v) {
        const exists = (state.banks || []).some(b => b.id === v);
        scope = exists ? { mode: 'BANK', value: v } : { mode: 'ALL', value: '' };
      }
    }
    state.settings[settingKey] = scope;
    return scope;
  }

  function setListScope(state, settingKey, nextScope) {
    Adapter.ensureExtendedState(state);
    const mode = String((nextScope && nextScope.mode) || 'ALL').toUpperCase();
    const value = String((nextScope && nextScope.value) || '').trim();
    if (mode === 'GROUP' && value) {
      state.settings[settingKey] = { mode: 'GROUP', value };
    } else if (mode === 'BANK' && value) {
      state.settings[settingKey] = { mode: 'BANK', value };
    } else {
      state.settings[settingKey] = { mode: 'ALL', value: '' };
    }
    return ensureListScope(state, settingKey);
  }

  function listScopeLabel(state, scope) {
    if (!scope || scope.mode === 'ALL') return '全部题库';
    if (scope.mode === 'GROUP') return `分组：${scope.value}`;
    if (scope.mode === 'BANK') {
      const b = (state.banks || []).find(x => x.id === scope.value);
      return b ? `题库：${b.name}` : '全部题库';
    }
    return '全部题库';
  }

  function matchesScope(bank, scope) {
    if (!scope || scope.mode === 'ALL') return true;
    if (scope.mode === 'GROUP') {
      // 严格按 normalizeBankGroupName 匹配：「未分组」绝不误含已分组题库（0.9.38）
      return normGroupName(bank && bank.groupName) === scope.value;
    }
    if (scope.mode === 'BANK') {
      return !!(bank && bank.id === scope.value);
    }
    return true;
  }

  function buildHarmonyBanksForState(state) {
    return (state.banks || []).map(b => Adapter.webBankToHarmony(b));
  }

  function getBankGroupsWithCounts(state, countByBankId = null) {
    const hBanks = buildHarmonyBanksForState(state);
    return BankGroups.bankGroups(hBanks, countByBankId);
  }

  // ---------- 1A. 待做笔记本 ----------
  function getNotebookRows(state, query = '') {
    Adapter.ensureExtendedState(state);
    const hBanks = buildHarmonyBanksForState(state);
    const webBankMap = new Map((state.banks || []).map(b => [b.id, b]));
    const rows = PendingNotes.noteRows(state.pendingNotes || [], hBanks);
    const tokens = QuestionSearch.searchTokens(String(query || ''));
    const out = [];
    for (const row of rows) {
      if (tokens.length > 0 && !QuestionSearch.matchesListQuestion(row.question, tokens, row.bankPosition)) {
        continue;
      }
      const webBank = webBankMap.get(row.entry.bankId);
      const webQ = webBank && Array.isArray(webBank.questions)
        ? webBank.questions.find(q => q && q.id === row.entry.questionId)
        : null;
      out.push({
        key: `${row.entry.bankId}#${row.entry.questionId}`,
        entry: row.entry,
        bankId: row.entry.bankId,
        bankName: row.bankName,
        groupName: webBank ? normGroupName(webBank.groupName) : Models.DEFAULT_BANK_GROUP_NAME,
        bankPosition: row.bankPosition,
        title: row.title(),
        harmonyQuestion: row.question,
        question: webQ || Adapter.harmonyQuestionToWeb(row.question, row.bankPosition - 1)
      });
    }
    return out;
  }

  function completePendingNote(state, bankId, questionId) {
    Adapter.ensureExtendedState(state);
    const before = (state.pendingNotes || []).length;
    state.pendingNotes = (state.pendingNotes || []).filter(
      n => !(n && n.bankId === bankId && n.questionId === questionId)
    );
    return state.pendingNotes.length < before;
  }

  // ---------- 1B. 错题本扁平投影 + 独立范围/五题型/背题/搜索隔离 ----------
  function parseTsMillis(v, fallback = 0) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (!v) return fallback;
    const p = Date.parse(String(v));
    return Number.isFinite(p) && p > 0 ? p : fallback;
  }

  function collectAllWrongItems(state) {
    Adapter.ensureExtendedState(state);
    const bankById = new Map((state.banks || []).map(b => [b.id, b]));
    const items = [];
    for (const bid of Object.keys(state.wrongBook || {})) {
      const bank = bankById.get(bid);
      if (!bank) continue;
      const posByQid = new Map();
      const qById = new Map();
      (bank.questions || []).forEach((q, idx) => {
        if (q && q.id) {
          qById.set(q.id, q);
          posByQid.set(q.id, idx + 1);
        }
      });
      const list = Array.isArray(state.wrongBook[bid]) ? state.wrongBook[bid] : [];
      for (const raw of list) {
        if (!raw || typeof raw !== 'object' || !raw.id) continue;
        const q = qById.get(raw.id) || (raw.nativeQuestion && typeof raw.nativeQuestion === 'object' ? raw.nativeQuestion : null);
        if (!q) continue;
        const hq = Adapter.webQuestionToHarmony(q);
        const ts = parseTsMillis(raw.timestamp, 0) || parseTsMillis(raw.lastWrongAt, 0);
        const hEntry = new Models.WrongQuestionEntry(
          bid,
          bank.name || '',
          hq,
          Array.isArray(raw.lastAnswer) ? raw.lastAnswer.slice() : [],
          String(raw.source || 'web'),
          ts
        );
        hEntry.wrongCount = Math.max(0, Number(raw.wrongCount ?? 1));
        hEntry.rightCount = Math.max(0, Number(raw.rightCount ?? 0));
        hEntry.reviewRightCount = Math.max(0, Number(raw.reviewRightCount ?? 0));
        hEntry.streakCorrectCount = Math.max(0, Number(raw.streakCorrectCount ?? 0));
        hEntry.lastWrongAt = parseTsMillis(raw.lastWrongAt, ts);
        hEntry.lastCorrectAt = parseTsMillis(raw.lastCorrectAt, 0) || null;
        hEntry.lastReviewedAt = parseTsMillis(raw.lastReviewedAt, 0) || null;
        hEntry.nextReviewAt = parseTsMillis(raw.nextReviewAt, 0) || null;
        hEntry.reviewLevel = Math.max(0, Number(raw.reviewLevel ?? 0));
        hEntry.status = Models.normalizeWrongStatus(String(raw.status || '未掌握'));

        items.push({
          key: `${bid}#${q.id}`,
          bankId: bid,
          bankName: bank.name || '',
          groupName: normGroupName(bank.groupName),
          bankPosition: posByQid.get(q.id) || 0,
          question: q,
          harmonyQuestion: hq,
          rawEntry: raw,
          hEntry
        });
      }
    }
    return items;
  }

  function sortWrongWrappedItems(items, sortMode) {
    const out = items.slice();
    if (sortMode === 'wrongCount') {
      out.sort((a, b) => (b.hEntry.wrongCount - a.hEntry.wrongCount) || (b.hEntry.lastWrongAt - a.hEntry.lastWrongAt));
    } else if (sortMode === 'status') {
      out.sort((a, b) => {
        const ra = a.hEntry.status === '已掌握' ? 1 : 0;
        const rb = b.hEntry.status === '已掌握' ? 1 : 0;
        if (ra !== rb) return ra - rb;
        return b.hEntry.wrongCount - a.hEntry.wrongCount;
      });
    } else {
      out.sort((a, b) => b.hEntry.lastWrongAt - a.hEntry.lastWrongAt);
    }
    return out;
  }

  function filterWrongList(state, opts = {}) {
    const scope = opts.scope || ensureListScope(state, 'wrongBookScope');
    const questionType = String(opts.questionType || '').trim().toLowerCase();
    const statusFilter = String(opts.statusFilter || 'not_mastered'); // 'not_mastered' | 'mastered' | 'all'
    const sortMode = String(opts.sortMode || 'lastWrong'); // 'lastWrong' | 'wrongCount' | 'status'
    const reciteMode = !!opts.reciteMode;
    const smartReview = !!opts.smartReview;
    const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
    const query = String(opts.query || '').trim();
    const tokens = QuestionSearch.searchTokens(query);

    const allItems = collectAllWrongItems(state);
    const bankById = new Map((state.banks || []).map(b => [b.id, b]));

    // 1. 先按原筛选范围（范围 + 题型 + 掌握状态）构建开练题池（绝不受搜索词影响！）
    const scoped = allItems.filter(item => matchesScope(bankById.get(item.bankId), scope));

    const typeMatched = questionType
      ? scoped.filter(item => {
          const t = item.question.type === 'multi' ? 'multiple' : item.question.type;
          return t === questionType;
        })
      : scoped;

    // 错题背题模式开启时：筛选与题数自动允许包含「已掌握」错题（0.9.22）
    const effectiveStatus = reciteMode && statusFilter === 'not_mastered' ? 'all' : statusFilter;
    const filtered = typeMatched.filter(item => {
      const mastered = item.hEntry.status === '已掌握';
      if (effectiveStatus === 'not_mastered') return !mastered;
      if (effectiveStatus === 'mastered') return mastered;
      return true;
    });

    const practicePool = sortWrongWrappedItems(filtered, sortMode);

    // 今日智能复习到期题池（在当前范围与题型下）
    const dueEntries = typeMatched.filter(item => WrongBookOps.isWrongEntryDueForSmartReview(item.hEntry, nowMs));
    const dueOrder = WrongBookOps.sortTodaySmartReviewEntries(dueEntries.map(x => x.hEntry));
    const dueMap = new Map(dueEntries.map(x => [`${x.bankId}#${x.question.id}`, x]));
    const dueTodayPool = dueOrder.map(e => dueMap.get(`${e.bankId}#${e.question.id}`)).filter(Boolean);

    // 2. 搜索态：全页搜索（临时忽略分组、题库、题型、掌握状态筛选），列表显示搜索结果，但开练池仍为 practicePool！
    let displayItems;
    if (tokens.length > 0) {
      displayItems = sortWrongWrappedItems(
        allItems.filter(item => QuestionSearch.matchesListQuestion(item.harmonyQuestion, tokens, item.bankPosition)),
        sortMode
      );
    } else if (smartReview && !reciteMode) {
      displayItems = dueTodayPool;
    } else {
      displayItems = practicePool;
    }

    const countByBankId = new Map();
    for (const item of allItems) {
      countByBankId.set(item.bankId, (countByBankId.get(item.bankId) || 0) + 1);
    }

    return {
      allCount: allItems.length,
      displayItems,
      practicePool: (smartReview && !reciteMode) ? dueTodayPool : practicePool,
      rawFilteredPool: practicePool,
      dueTodayPool,
      isSearching: tokens.length > 0,
      searchQuery: query,
      countByBankId
    };
  }

  function mutateWrongMastered(state, bankId, questionId, mastered) {
    const arr = Array.isArray(state.wrongBook && state.wrongBook[bankId]) ? state.wrongBook[bankId] : [];
    const entry = arr.find(x => x && x.id === questionId);
    if (!entry) return null;
    const nowMs = Date.now();
    const iso = new Date(nowMs).toISOString();
    const days = mastered ? [1, 1, 3, 7, 14, 30, 60][Math.min(5, Math.max(2, Number(entry.reviewLevel || 0)))] || 3 : 0;
    if (mastered) {
      entry.status = '已掌握';
      entry.streakCorrectCount = Math.max(2, Number(entry.streakCorrectCount || 0));
      entry.rightCount = Math.max(2, Number(entry.rightCount || 0));
      entry.reviewLevel = Math.max(2, Number(entry.reviewLevel || 0));
      entry.lastCorrectAt = iso;
      entry.nextReviewAt = new Date(nowMs + days * 86400000).toISOString();
    } else {
      entry.status = '未掌握';
      entry.streakCorrectCount = 0;
      entry.reviewLevel = 0;
      entry.nextReviewAt = iso;
    }
    entry.lastReviewedAt = iso;
    return entry;
  }

  function removeWrongEntry(state, bankId, questionId) {
    if (!state.wrongBook || !Array.isArray(state.wrongBook[bankId])) return false;
    const before = state.wrongBook[bankId].length;
    state.wrongBook[bankId] = state.wrongBook[bankId].filter(x => !(x && x.id === questionId));
    return state.wrongBook[bankId].length < before;
  }

  // ---------- 1C. 收藏夹扁平投影 + 独立范围/五题型/背题/搜索隔离 ----------
  function collectAllFavoriteItems(state) {
    Adapter.ensureExtendedState(state);
    const bankById = new Map((state.banks || []).map(b => [b.id, b]));
    const items = [];
    for (const bid of Object.keys(state.favorites || {})) {
      const bank = bankById.get(bid);
      if (!bank) continue;
      const qById = new Map();
      const posByQid = new Map();
      (bank.questions || []).forEach((q, idx) => {
        if (q && q.id) {
          qById.set(q.id, q);
          posByQid.set(q.id, idx + 1);
        }
      });
      const ids = Array.isArray(state.favorites[bid]) ? state.favorites[bid] : [];
      for (const qid of ids) {
        const q = qById.get(qid);
        if (!q) continue;
        items.push({
          key: `${bid}#${q.id}`,
          bankId: bid,
          bankName: bank.name || '',
          groupName: normGroupName(bank.groupName),
          bankPosition: posByQid.get(q.id) || 0,
          question: q,
          harmonyQuestion: Adapter.webQuestionToHarmony(q)
        });
      }
    }
    return items;
  }

  function filterFavoriteList(state, opts = {}) {
    const scope = opts.scope || ensureListScope(state, 'favoriteScope');
    const questionType = String(opts.questionType || '').trim().toLowerCase();
    const query = String(opts.query || '').trim();
    const tokens = QuestionSearch.searchTokens(query);

    const allItems = collectAllFavoriteItems(state);
    const bankById = new Map((state.banks || []).map(b => [b.id, b]));

    const practicePool = allItems.filter(item => {
      if (!matchesScope(bankById.get(item.bankId), scope)) return false;
      if (questionType) {
        const t = item.question.type === 'multi' ? 'multiple' : item.question.type;
        if (t !== questionType) return false;
      }
      return true;
    });

    const displayItems = tokens.length > 0
      ? allItems.filter(item => QuestionSearch.matchesListQuestion(item.harmonyQuestion, tokens, item.bankPosition))
      : practicePool;

    const countByBankId = new Map();
    for (const item of allItems) {
      countByBankId.set(item.bankId, (countByBankId.get(item.bankId) || 0) + 1);
    }

    return {
      allCount: allItems.length,
      displayItems,
      practicePool,
      isSearching: tokens.length > 0,
      searchQuery: query,
      countByBankId
    };
  }

  function removeFavoriteEntry(state, bankId, questionId) {
    if (!state.favorites || !Array.isArray(state.favorites[bankId])) return false;
    const before = state.favorites[bankId].length;
    state.favorites[bankId] = state.favorites[bankId].filter(id => id !== questionId);
    if (state.crossPlatformMeta && state.crossPlatformMeta.favoriteQuestions && state.crossPlatformMeta.favoriteQuestions[bankId]) {
      delete state.crossPlatformMeta.favoriteQuestions[bankId][questionId];
    }
    return state.favorites[bankId].length < before;
  }

  // ---------- 1D. 题库管理搜索、分组操作与已斩题恢复 ----------
  function filterBanksList(state, query = '') {
    const banks = Array.isArray(state.banks) ? state.banks : [];
    const q = String(query || '').trim();
    if (!q) return banks.slice();
    const hBanks = buildHarmonyBanksForState(state);
    const matchedIds = new Set(QuestionSearch.matchingBanks(hBanks, q).map(b => b.id));
    return banks.filter(b => matchedIds.has(b.id));
  }

  function moveBanksToGroup(state, bankIds, rawTargetGroup) {
    Adapter.ensureExtendedState(state);
    const ids = Array.isArray(bankIds) ? bankIds.filter(Boolean) : [];
    if (!ids.length) return { ok: false, message: '请先勾选至少一个题库。', movedCount: 0 };
    const targetNorm = normGroupName(rawTargetGroup);
    const hBanks = buildHarmonyBanksForState(state);
    const nextHBanks = BankGroups.movedBanks(hBanks, ids, targetNorm);
    const byId = new Map(nextHBanks.map(b => [b.id, b]));
    let movedCount = 0;
    for (const bank of state.banks || []) {
      const updated = byId.get(bank.id);
      if (!updated) continue;
      const oldNorm = normGroupName(bank.groupName);
      if (oldNorm !== updated.groupName || bank.name !== updated.name) {
        bank.name = updated.name;
        bank.groupName = updated.groupName === Models.DEFAULT_BANK_GROUP_NAME ? '' : updated.groupName;
        bank.updatedAt = new Date().toISOString();
        movedCount++;
      }
    }
    const nextGroups = BankGroups.bankGroups(nextHBanks, null);
    state.practiceSequentialProgress = BankGroups.updatedGroupProgress(
      state.practiceSequentialProgress || {}, nextGroups, '', targetNorm
    );
    ensureListScope(state, 'wrongBookScope');
    ensureListScope(state, 'favoriteScope');
    return { ok: true, message: `已将 ${movedCount} 个题库移动至“${targetNorm}”。`, movedCount, targetGroup: targetNorm };
  }

  function renameBankGroup(state, oldGroupName, newGroupName) {
    Adapter.ensureExtendedState(state);
    const oldNorm = normGroupName(oldGroupName);
    if (oldNorm === Models.DEFAULT_BANK_GROUP_NAME) {
      return { ok: false, message: '“未分组”不可重命名。' };
    }
    const hBanks = buildHarmonyBanksForState(state);
    const err = BankGroups.groupNameError(hBanks, String(newGroupName || ''));
    if (err) return { ok: false, message: err };
    const targetNorm = String(newGroupName || '').trim();
    const ids = (state.banks || []).filter(b => normGroupName(b.groupName) === oldNorm).map(b => b.id);
    if (!ids.length) return { ok: false, message: '未找到该分组下的题库。' };
    for (const bank of state.banks || []) {
      if (normGroupName(bank.groupName) === oldNorm) {
        bank.groupName = targetNorm;
        bank.updatedAt = new Date().toISOString();
      }
    }
    const nextGroups = BankGroups.bankGroups(buildHarmonyBanksForState(state), null);
    state.practiceSequentialProgress = BankGroups.updatedGroupProgress(
      state.practiceSequentialProgress || {}, nextGroups, oldNorm, targetNorm
    );
    if (state.settings.practiceScope && state.settings.practiceScope.type === 'group' && state.settings.practiceScope.value === oldNorm) {
      state.settings.practiceScope.value = targetNorm;
    }
    if (state.settings.wrongBookScope && state.settings.wrongBookScope.mode === 'GROUP' && state.settings.wrongBookScope.value === oldNorm) {
      state.settings.wrongBookScope.value = targetNorm;
    }
    if (state.settings.favoriteScope && state.settings.favoriteScope.mode === 'GROUP' && state.settings.favoriteScope.value === oldNorm) {
      state.settings.favoriteScope.value = targetNorm;
    }
    return { ok: true, message: `已将分组“${oldNorm}”重命名为“${targetNorm}”。` };
  }

  function dissolveBankGroup(state, groupName) {
    Adapter.ensureExtendedState(state);
    const oldNorm = normGroupName(groupName);
    if (oldNorm === Models.DEFAULT_BANK_GROUP_NAME) {
      return { ok: false, message: '“未分组”无需解散。' };
    }
    const ids = (state.banks || []).filter(b => normGroupName(b.groupName) === oldNorm).map(b => b.id);
    if (!ids.length) return { ok: false, message: '该分组下暂无题库。' };
    const res = moveBanksToGroup(state, ids, '');
    return { ok: res.ok, message: `已解散分组“${oldNorm}”，原 ${ids.length} 个题库归入未分组。`, movedCount: ids.length };
  }

  function getSlashedForBank(state, bankId) {
    Adapter.ensureExtendedState(state);
    const bank = (state.banks || []).find(b => b.id === bankId);
    if (!bank) return [];
    const qMap = new Map((bank.questions || []).map((q, idx) => [q.id, { q, pos: idx + 1 }]));
    return (state.slashedQuestions || [])
      .filter(s => s && s.bankId === bankId && qMap.has(s.questionKey))
      .map(s => {
        const found = qMap.get(s.questionKey);
        return {
          bankId,
          questionId: s.questionKey,
          slashedAt: s.slashedAt || 0,
          bankPosition: found.pos,
          question: found.q
        };
      });
  }

  function restoreSlashedQuestions(state, bankId, questionIds = null) {
    Adapter.ensureExtendedState(state);
    const before = state.slashedQuestions.length;
    if (questionIds === null) {
      state.slashedQuestions = state.slashedQuestions.filter(s => !(s && s.bankId === bankId));
    } else {
      const targetSet = new Set(Array.isArray(questionIds) ? questionIds : [questionIds]);
      state.slashedQuestions = state.slashedQuestions.filter(
        s => !(s && s.bankId === bankId && targetSet.has(s.questionKey))
      );
    }
    return before - state.slashedQuestions.length;
  }

  function filterBankDetailQuestions(bank, query = '') {
    const qs = Array.isArray(bank && bank.questions) ? bank.questions : [];
    const tokens = QuestionSearch.searchTokens(String(query || ''));
    const out = [];
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      if (tokens.length > 0) {
        const hq = Adapter.webQuestionToHarmony(q, i);
        if (!QuestionSearch.matchesListQuestion(hq, tokens, i + 1)) continue;
      }
      out.push({
        key: `${bank.id}#${q.id}#${i}`,
        bankId: bank.id,
        bankPosition: i + 1,
        question: q
      });
    }
    return out;
  }

  // ---------- 1E. 独立跨库搜题（四字段含逐项解析 + 指定分组支持） ----------
  function searchCrossBanks(state, query, scopeKey = 'all') {
    const qText = String(query || '').trim();
    if (!qText) return [];
    const rawBanks = Array.isArray(state.banks) ? state.banks : [];
    const webBankMap = new Map(rawBanks.map(b => [b.id, b]));
    let targetBanks = rawBanks;
    let effectiveScope = String(scopeKey || 'all');

    if (effectiveScope.startsWith('group:')) {
      const gName = effectiveScope.slice('group:'.length);
      targetBanks = rawBanks.filter(b => normGroupName(b.groupName) === gName);
      effectiveScope = QuestionSearch.SEARCH_SCOPE_ALL;
    }

    // 构造只读搜索用 harmonyBanks：把逐项解析 Option.analysis 合并进搜索解析字段，确保跨库搜题四字段命中逐项/总解析
    const searchHarmonyBanks = targetBanks.map(b => {
      const hb = Adapter.webBankToHarmony(b);
      hb.questions.forEach(hq => {
        const optAnalyses = (hq.options || []).map(o => String(o.analysis || '').trim()).filter(Boolean);
        if (optAnalyses.length) {
          hq.analysis = [hq.analysis, ...optAnalyses].filter(Boolean).join(' ');
        }
      });
      return hb;
    });

    const hits = QuestionSearch.searchQuestions(
      searchHarmonyBanks,
      state.activeBankId || null,
      qText,
      effectiveScope
    );

    return hits.map(hit => {
      const webBank = webBankMap.get(hit.bankId);
      const webQ = webBank && webBank.questions && webBank.questions[hit.questionIndex - 1]
        ? webBank.questions[hit.questionIndex - 1]
        : Adapter.harmonyQuestionToWeb(hit.question, hit.questionIndex - 1);
      return {
        key: hit.resultKey(),
        bankId: hit.bankId,
        bankName: hit.bankName,
        groupName: hit.groupName,
        questionIndex: hit.questionIndex,
        question: webQ,
        matchedFields: hit.matchedFields.slice()
      };
    });
  }

  // ---------- 1F. 学习记录删除 ----------
  function deleteRecordById(state, recordId) {
    if (!Array.isArray(state.records)) return false;
    const before = state.records.length;
    state.records = state.records.filter(r => !(r && r.id === recordId));
    return state.records.length < before;
  }

  // =========================================================================
  // 2. 浏览器 DOM 渲染层（分块按需渲染 + 原地局部刷新 + 五页搜索隔离）
  // =========================================================================

  let host = null;

  // 页面级瞬态 UI 状态（搜索词严禁持久化，切页自动清空）
  const ui = {
    notebookQuery: '',
    wrongQuery: '',
    wrongType: '',
    wrongStatus: 'not_mastered',
    wrongSort: 'lastWrong',
    wrongSmartReview: false,
    wrongOrder: 'sequence',
    wrongReciteMode: false,
    wrongReciteInitialized: false,
    favQuery: '',
    favType: '',
    favOrder: 'sequence',
    favReciteMode: false,
    favReciteInitialized: false,
    banksQuery: '',
    bankDetailId: '',
    bankDetailQuery: '',
    searchScope: 'all',
    searchQuery: '',
    // 分块控制器缓存
    chunkers: new Map(),
    // 当前两页缓存数据（供单题原地刷新与开练）
    lastWrongResult: null,
    lastFavResult: null,
    lastNoteRows: [],
    lastDetailItems: [],
    lastSearchHits: []
  };

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return [...(root || document).querySelectorAll(sel)];
  }

  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function renderRich(s) {
    return host && typeof host.renderQuestionContent === 'function' ? host.renderQuestionContent(s) : escHtml(s);
  }

  function typeLabel(t) {
    return host && typeof host.label === 'function' ? host.label(t) : String(t || '');
  }

  function formatTime(iso) {
    if (!iso) return '';
    if (host && typeof host.fmt === 'function') return host.fmt(iso);
    try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch (_) { return String(iso); }
  }

  // ---------- 通用分块按需渲染器（40 条/块 + IntersectionObserver） ----------
  function mountChunkedList(containerId, listEl, items, renderItemHtml, onBindChunk) {
    const prev = ui.chunkers.get(containerId);
    if (prev && prev.observer) {
      try { prev.observer.disconnect(); } catch (_) {}
    }
    listEl.innerHTML = '';
    if (!items.length) {
      ui.chunkers.delete(containerId);
      return null;
    }

    let renderedCount = 0;
    const sentinel = document.createElement('div');
    sentinel.className = 'list-sentinel';
    listEl.appendChild(sentinel);

    function appendNextChunk() {
      if (renderedCount >= items.length) {
        sentinel.textContent = `已全部显示（共 ${items.length} 条）`;
        sentinel.style.cursor = 'default';
        sentinel.onclick = null;
        return;
      }
      const end = Math.min(items.length, renderedCount + CHUNK_SIZE);
      const frag = document.createDocumentFragment();
      const temp = document.createElement('div');
      const chunkItems = items.slice(renderedCount, end);
      temp.innerHTML = chunkItems.map((item, offset) => renderItemHtml(item, renderedCount + offset)).join('');
      const createdNodes = [];
      while (temp.firstElementChild) {
        const node = temp.firstElementChild;
        createdNodes.push(node);
        frag.appendChild(node);
      }
      listEl.insertBefore(frag, sentinel);
      renderedCount = end;
      if (typeof onBindChunk === 'function') {
        onBindChunk(createdNodes);
      }
      if (renderedCount >= items.length) {
        sentinel.textContent = `已全部显示（共 ${items.length} 条）`;
        sentinel.style.cursor = 'default';
        sentinel.onclick = null;
      } else {
        sentinel.textContent = `已加载 ${renderedCount} / ${items.length} 条 · 向下滚动或点击加载更多`;
        sentinel.style.cursor = 'pointer';
        sentinel.onclick = appendNextChunk;
      }
    }

    appendNextChunk();

    let observer = null;
    if (typeof IntersectionObserver === 'function' && renderedCount < items.length) {
      observer = new IntersectionObserver((entries) => {
        if (entries.some(e => e.isIntersecting)) {
          appendNextChunk();
          if (renderedCount >= items.length && observer) {
            observer.disconnect();
          }
        }
      }, { rootMargin: '320px' });
      observer.observe(sentinel);
    }

    const ctrl = {
      items,
      observer,
      sentinel,
      loadMore: appendNextChunk,
      removeKeyInPlace(key) {
        const idx = items.findIndex(x => x && x.key === key);
        if (idx >= 0) items.splice(idx, 1);
        const node = listEl.querySelector(`.review-card[data-item-key="${CSS.escape(key)}"]`);
        if (node) {
          node.remove();
          renderedCount = Math.max(0, renderedCount - 1);
        }
        if (items.length === 0) {
          if (observer) observer.disconnect();
          listEl.innerHTML = '';
        } else {
          sentinel.textContent = renderedCount >= items.length
            ? `已全部显示（共 ${items.length} 条）`
            : `已加载 ${renderedCount} / ${items.length} 条 · 向下滚动或点击加载更多`;
        }
      },
      replaceKeyInPlace(key, nextItem) {
        const idx = items.findIndex(x => x && x.key === key);
        if (idx >= 0) items[idx] = nextItem;
        const node = listEl.querySelector(`.review-card[data-item-key="${CSS.escape(key)}"]`);
        if (!node) return;
        const temp = document.createElement('div');
        temp.innerHTML = renderItemHtml(nextItem, idx >= 0 ? idx : 0);
        const nextNode = temp.firstElementChild;
        if (nextNode) {
          node.replaceWith(nextNode);
          if (typeof onBindChunk === 'function') onBindChunk([nextNode]);
        }
      }
    };
    ui.chunkers.set(containerId, ctrl);
    return ctrl;
  }

  // ---------- 共享通用 Modal（复用阶段三 #misaka-v2-modal-root） ----------
  function ensureModalRoot() {
    let root = $('#misaka-v2-modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'misaka-v2-modal-root';
      root.className = 'misaka-v2-modal-backdrop is-hidden';
      root.setAttribute('aria-hidden', 'true');
      root.addEventListener('click', (e) => {
        if (e.target === root) closeModal();
      });
      document.body.appendChild(root);
    }
    return root;
  }

  function openModal(html) {
    const root = ensureModalRoot();
    root.innerHTML = `<div class="misaka-v2-modal-panel" role="dialog" aria-modal="true">${html}</div>`;
    root.classList.remove('is-hidden');
    root.setAttribute('aria-hidden', 'false');
    return root;
  }

  function closeModal() {
    const root = $('#misaka-v2-modal-root');
    if (!root) return;
    root.classList.add('is-hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  }

  // ---------- 题目详情 HTML（按原题原始选项顺序 + 标准答案 + 逐项解析 + 总解析） ----------
  function renderQuestionDetailBlockHtml(q) {
    const ansSet = new Set((q.answer || []).map(x => String(x).trim().toUpperCase()));
    const opts = Array.isArray(q.options) ? q.options : [];
    const optionsHtml = opts.length
      ? `<div class="review-card-options">${opts.map(o => {
          const isAns = ansSet.has(String(o.key || '').trim().toUpperCase());
          return `<div class="review-opt-line ${isAns ? 'is-answer' : ''}"><b>${escHtml(o.key)}.</b> ${renderRich(o.text)}</div>`;
        }).join('')}</div>`
      : '';

    const isMultiBlank = host && host.isMultiBlankQuestion(q);
    const ansHtml = isMultiBlank
      ? host.renderMultiBlankComparison(q.blankAnswers, [], false)
      : `<div><b>标准答案：</b>${escHtml((q.answer || []).join(' / ') || '未提供')}</div>`;

    const optAnalyses = opts.filter(o => o && String(o.analysis || '').trim());
    const optAnalysesHtml = optAnalyses.length
      ? `<div class="option-analyses-box"><div class="option-analyses-title">选项解析</div>${optAnalyses.map(o => `
          <div class="option-analysis-row">
            <span class="option-analysis-key">${escHtml(o.key)}.</span>
            <span class="option-analysis-text">${renderRich(o.analysis)}</span>
          </div>
        `).join('')}</div>`
      : '';

    const genAnalysisHtml = String(q.analysis || '').trim()
      ? `<div class="general-analysis-box"><b>总解析：</b>${renderRich(q.analysis)}</div>`
      : '';

    return `
      <div class="review-card-detail">
        ${optionsHtml}
        ${ansHtml}
        ${optAnalysesHtml}
        ${genAnalysisHtml}
      </div>
    `;
  }

  // ---------- 单题快速编辑弹窗（用于题库详情 & 跨库搜题） ----------
  function openQuestionQuickEditModal(bankId, questionId, onSaved) {
    const state = host.getState();
    const bank = (state.banks || []).find(b => b.id === bankId);
    if (!bank) return;
    const qIdx = (bank.questions || []).findIndex(q => q && q.id === questionId);
    if (qIdx < 0) return;
    const q = bank.questions[qIdx];
    const isObj = ['single', 'multiple', 'multi', 'judge'].includes(String(q.type || '').toLowerCase());
    const optionsText = (q.options || []).map(o => `${o.key}. ${o.text}`).join('\n');
    const optAnalysesInputs = isObj
      ? (q.options || []).map(o => `
          <label><span>${escHtml(o.key)} 项解析</span><input type="text" data-qe4-opt-analysis="${escHtml(o.key)}" value="${escHtml(o.analysis || '')}" /></label>
        `).join('')
      : '';
    const ansVal = isObj ? (q.answer || []).join('') : (q.answer || []).join(' || ');

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <h3>编辑题目（${escHtml(bank.name)}）</h3>
        <button type="button" class="ghost mini-btn" id="qe4-close">关闭</button>
      </div>
      <div class="quick-edit-form-p3">
        <label>题型
          <select id="qe4-type">
            <option value="single" ${q.type === 'single' ? 'selected' : ''}>单选题</option>
            <option value="multiple" ${q.type === 'multiple' ? 'selected' : ''}>多选题</option>
            <option value="judge" ${q.type === 'judge' ? 'selected' : ''}>判断题</option>
            <option value="blank" ${q.type === 'blank' ? 'selected' : ''}>填空题</option>
            <option value="short" ${q.type === 'short' ? 'selected' : ''}>简答题</option>
          </select>
        </label>
        <label>题干<textarea id="qe4-question" rows="3">${escHtml(q.question || '')}</textarea></label>
        <label>答案<input id="qe4-answer" type="text" value="${escHtml(ansVal)}" /></label>
        ${isObj ? `<label>选项（每行一项，如 A. 选项一）<textarea id="qe4-options" rows="4">${escHtml(optionsText)}</textarea></label>` : ''}
        ${optAnalysesInputs ? `<div><b>逐项解析</b>${optAnalysesInputs}</div>` : ''}
        <label>总解析<textarea id="qe4-analysis" rows="3">${escHtml(q.analysis || '')}</textarea></label>
        <label>分类<input id="qe4-category" type="text" value="${escHtml(q.category || '')}" /></label>
      </div>
      <div class="misaka-v2-modal-actions">
        <button type="button" class="ghost" id="qe4-cancel">取消</button>
        <button type="button" class="primary" id="qe4-save">保存修改</button>
      </div>
    `);
    $('#qe4-close', modal).onclick = closeModal;
    $('#qe4-cancel', modal).onclick = closeModal;
    $('#qe4-save', modal).onclick = () => {
      const nextType = $('#qe4-type', modal).value;
      const optBox = $('#qe4-options', modal);
      let nextOptions = (q.options || []).map(o => ({ ...o }));
      if (optBox) {
        const analysisMap = {};
        $$('[data-qe4-opt-analysis]', modal).forEach(inp => {
          analysisMap[String(inp.dataset.qe4OptAnalysis || '').toUpperCase()] = inp.value.trim();
        });
        nextOptions = optBox.value.split('\n').map(l => l.trim()).filter(Boolean).map((line, i) => {
          const m = line.match(/^\s*([A-Ga-g])[.．、:：\s]+(.*)$/);
          const key = m ? m[1].toUpperCase() : String.fromCharCode(65 + i);
          const text = m ? m[2].trim() : line;
          const prev = (q.options || []).find(o => String(o.key).toUpperCase() === key);
          return { key, text, analysis: Object.prototype.hasOwnProperty.call(analysisMap, key) ? analysisMap[key] : (prev ? prev.analysis || '' : '') };
        });
      }
      const hType = Models.parseQuestionType(nextType);
      const hOpts = nextOptions.map(o => new Models.Option(o.key, o.text, o.analysis));
      const rawAns = $('#qe4-answer', modal).value;
      const nextAnswer = ['single', 'multiple', 'judge'].includes(nextType)
        ? AnswerJudge.parseQuickEditAnswer(rawAns, hType, hOpts)
        : rawAns.split(/\s*\|\|\s*/).map(s => s.trim()).filter(Boolean);

      bank.questions[qIdx] = {
        ...q,
        type: nextType,
        question: $('#qe4-question', modal).value.trim(),
        options: nextOptions,
        answer: nextAnswer,
        analysis: $('#qe4-analysis', modal).value.trim(),
        category: $('#qe4-category', modal).value.trim()
      };
      bank.updatedAt = new Date().toISOString();
      host.saveSilent();
      closeModal();
      host.toast('题目修改已保存。', 'ok');
      if (typeof onSaved === 'function') onSaved(bank.questions[qIdx]);
    };
  }

  // ---------- 两级范围选择器弹窗（错题本 / 收藏夹各自独立） ----------
  function openScopePickerModal(settingKey, countByBankId, title, onPicked) {
    const state = host.getState();
    const curScope = ensureListScope(state, settingKey);
    const groups = getBankGroupsWithCounts(state, countByBankId);
    const totalCount = [...(countByBankId ? countByBankId.values() : [])].reduce((a, b) => a + b, 0);

    const groupsHtml = groups.map((g, gIdx) => {
      const groupSelected = curScope.mode === 'GROUP' && curScope.value === g.name;
      const hasSelectedChild = curScope.mode === 'BANK' && g.banks.some(b => b.id === curScope.value);
      const expanded = hasSelectedChild;
      const childrenHtml = g.banks.map(b => {
        const bSel = curScope.mode === 'BANK' && curScope.value === b.id;
        const cnt = countByBankId ? (countByBankId.get(b.id) || 0) : b.questions.length;
        return `
          <div class="scope-tree-row-p4 ${bSel ? 'is-selected' : ''}">
            <button type="button" class="scope-tree-label-btn" data-pick-scope-mode="BANK" data-pick-scope-val="${escHtml(b.id)}">
              <span>${escHtml(b.name)}</span>
              <span class="muted">${cnt} 题</span>
            </button>
          </div>
        `;
      }).join('');

      return `
        <div class="scope-tree-group-wrap" data-group-idx="${gIdx}">
          <div class="scope-tree-row-p4 ${groupSelected ? 'is-selected' : ''}">
            <button type="button" class="scope-tree-expand-btn" data-expand-group="${gIdx}" aria-expanded="${expanded ? 'true' : 'false'}" title="展开/收起组内题库">${expanded ? '▾' : '▸'}</button>
            <button type="button" class="scope-tree-label-btn" data-pick-scope-mode="GROUP" data-pick-scope-val="${escHtml(g.name)}">
              <span>${escHtml(g.name)}（${g.banks.length} 库）</span>
              <span class="muted">${g.total} 题</span>
            </button>
          </div>
          <div class="scope-tree-children-p4" data-group-children="${gIdx}" ${expanded ? '' : 'hidden'}>
            ${childrenHtml}
          </div>
        </div>
      `;
    }).join('');

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <h3>${escHtml(title)}</h3>
        <button type="button" class="ghost mini-btn" id="scope-picker-close">关闭</button>
      </div>
      <p class="muted">点击左侧箭头展开/收起二级具体题库；点击组名直接选中整组。仅影响本页筛选，不改变首页普通练习与考试题库。</p>
      <div class="scope-tree-p4">
        <div class="scope-tree-row-p4 ${curScope.mode === 'ALL' ? 'is-selected' : ''}">
          <button type="button" class="scope-tree-label-btn" data-pick-scope-mode="ALL" data-pick-scope-val="">
            <span>全部题库</span>
            <span class="muted">${totalCount} 题</span>
          </button>
        </div>
        ${groupsHtml}
      </div>
    `);

    $('#scope-picker-close', modal).onclick = closeModal;
    $$('[data-expand-group]', modal).forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const idx = btn.dataset.expandGroup;
        const box = modal.querySelector(`[data-group-children="${idx}"]`);
        if (!box) return;
        const nextHidden = !box.hidden;
        box.hidden = nextHidden;
        btn.textContent = nextHidden ? '▸' : '▾';
        btn.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
      };
    });
    $$('[data-pick-scope-mode]', modal).forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.pickScopeMode;
        const value = btn.dataset.pickScopeVal || '';
        setListScope(state, settingKey, { mode, value });
        host.saveSilent();
        closeModal();
        if (typeof onPicked === 'function') onPicked();
      };
    });
  }

  // ---------- 角标更新（侧栏笔记本角标 + 首页笔记本角标） ----------
  function updateBadges() {
    if (!host || typeof document === 'undefined') return;
    const state = host.getState();
    const count = getNotebookRows(state, '').length;
    const navBadge = $('#nav-note-badge');
    if (navBadge) {
      navBadge.textContent = String(count);
      navBadge.hidden = count === 0;
    }
    const homeBadge = $('#home-note-badge');
    if (homeBadge) {
      homeBadge.textContent = String(count);
      homeBadge.hidden = count === 0;
    }
  }

  // =========================================================================
  // 2A. 渲染待做笔记本视图（#notebook）
  // =========================================================================
  function renderNotebookView() {
    if (!host || typeof document === 'undefined') return;
    const sec = $('#notebook');
    if (!sec) return;
    const state = host.getState();
    const allRows = getNotebookRows(state, '');
    const rows = ui.notebookQuery ? getNotebookRows(state, ui.notebookQuery) : allRows;
    ui.lastNoteRows = rows;
    updateBadges();

    if (!$('#notebook-shell-p4', sec)) {
      sec.innerHTML = `
        <div class="card" id="notebook-shell-p4">
          <div class="section-head">
            <div><p class="kicker">Notebook</p><h2>待做笔记本</h2></div>
            <div class="pill" id="notebook-count-pill">${allRows.length} 条待办</div>
          </div>
          <p class="muted">按最早加入顺序排列，直接关联最新原题。标题始终优先显示原题号（缺号按题库内位置补号），完成一条即移出待办。</p>
          <div class="list-search-bar-p4">
            <input id="notebook-search-input-p4" class="list-search-input-p4" type="search" placeholder="搜索原题号、题干、选项、答案或解析..." />
            <button type="button" class="ghost mini-btn" id="notebook-search-clear-p4">清空</button>
          </div>
          <div id="notebook-list-p4" class="list"></div>
        </div>
      `;
      const inp = $('#notebook-search-input-p4', sec);
      if (inp) {
        inp.value = ui.notebookQuery;
        inp.addEventListener('input', () => {
          ui.notebookQuery = inp.value;
          renderNotebookListOnly();
        });
      }
      const clr = $('#notebook-search-clear-p4', sec);
      if (clr) {
        clr.onclick = () => {
          ui.notebookQuery = '';
          if (inp) inp.value = '';
          renderNotebookListOnly();
        };
      }
    } else {
      const inp = $('#notebook-search-input-p4', sec);
      if (inp && inp.value !== ui.notebookQuery) inp.value = ui.notebookQuery;
    }

    renderNotebookListOnly();
  }

  function renderNotebookListOnly() {
    const sec = $('#notebook');
    if (!sec) return;
    const state = host.getState();
    const allCount = getNotebookRows(state, '').length;
    const rows = getNotebookRows(state, ui.notebookQuery);
    ui.lastNoteRows = rows;
    const pill = $('#notebook-count-pill', sec);
    if (pill) {
      pill.textContent = ui.notebookQuery.trim()
        ? `命中 ${rows.length} / 共 ${allCount} 条`
        : `${allCount} 条待办`;
    }
    const listEl = $('#notebook-list-p4', sec);
    if (!listEl) return;
    if (!rows.length) {
      listEl.innerHTML = `<div class="empty">${ui.notebookQuery.trim() ? '没有匹配当前关键词的笔记。' : '暂无待做笔记。练习时点击工具栏「记笔记」，这里会按加入顺序展示。'}</div>`;
      return;
    }

    const renderNoteCard = (row) => `
      <article class="review-card" data-item-key="${escHtml(row.key)}">
        <div class="review-card-head">
          <div class="review-card-title" data-toggle-note-detail="${escHtml(row.key)}" style="cursor:pointer">
            ${escHtml(formatLatex(row.title))}
          </div>
          <div class="row-actions">
            <button type="button" class="ghost mini-btn" data-toggle-note-detail="${escHtml(row.key)}">展开详情</button>
            <button type="button" class="ghost mini-btn" data-practice-note="${escHtml(row.key)}">练习本题</button>
            <button type="button" class="primary mini-btn" data-complete-note="${escHtml(row.key)}">完成</button>
          </div>
        </div>
        <div class="review-card-meta">
          <span class="pill">${escHtml(typeLabel(row.question.type))}</span>
          <span>题库：${escHtml(row.bankName)}</span>
          <span>加入时间：${escHtml(formatTime(row.entry.addedAt))}</span>
        </div>
        <div class="note-detail-slot" data-note-detail-slot="${escHtml(row.key)}" hidden></div>
      </article>
    `;

    const bindChunk = (nodes) => {
      nodes.forEach(node => {
        const key = node.dataset.itemKey;
        const row = rows.find(r => r.key === key);
        if (!row) return;
        const teardownNoteAi = (slot) => {
          if (!slot) return;
          const aiSlot = slot.querySelector('.note-ai-panel-slot-p9');
          if (aiSlot && typeof aiSlot._aiUnsubP9 === 'function') {
            aiSlot._aiUnsubP9();
            aiSlot._aiUnsubP9 = null;
          }
          if (typeof document !== 'undefined' && document.activeElement && slot.contains(document.activeElement)) {
            try { document.activeElement.blur(); } catch (_) {}
          }
        };
        $$('[data-toggle-note-detail]', node).forEach(el => {
          el.onclick = () => {
            const slot = node.querySelector(`[data-note-detail-slot="${CSS.escape(key)}"]`);
            if (!slot) return;
            if (slot.hidden) {
              if (!slot.innerHTML) {
                slot.innerHTML = renderQuestionDetailBlockHtml(row.question) + '<div class="note-ai-panel-slot-p9"></div>';
              }
              slot.hidden = false;
              const aiSlot = slot.querySelector('.note-ai-panel-slot-p9');
              if (aiSlot && globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.mountSingleQuestionAiPanel === 'function') {
                globalObj.MisakaWebAI.mountSingleQuestionAiPanel(aiSlot, {
                  bankId: row.bankId,
                  bankName: row.bankName,
                  webQ: row.question,
                  displayOpts: [],
                  userAnswer: [],
                  compactContext: true
                });
              }
            } else {
              teardownNoteAi(slot);
              slot.hidden = true;
            }
          };
        });
        const pracBtn = node.querySelector('[data-practice-note]');
        if (pracBtn) {
          pracBtn.onclick = () => {
            const bank = (state.banks || []).find(b => b.id === row.bankId);
            if (bank && globalObj.MisakaWebSession) {
              globalObj.MisakaWebSession.startSingleQuestionPractice(bank, row.question);
            }
          };
        }
        const doneBtn = node.querySelector('[data-complete-note]');
        if (doneBtn) {
          doneBtn.onclick = () => {
            const slot = node.querySelector(`[data-note-detail-slot="${CSS.escape(key)}"]`);
            teardownNoteAi(slot);
            completePendingNote(state, row.bankId, row.entry.questionId);
            host.saveSilent();
            const ctrl = ui.chunkers.get('notebook');
            if (ctrl) ctrl.removeKeyInPlace(key);
            updateBadges();
            const remainAll = getNotebookRows(state, '').length;
            if (pill) {
              pill.textContent = ui.notebookQuery.trim()
                ? `命中 ${ctrl ? ctrl.items.length : 0} / 共 ${remainAll} 条`
                : `${remainAll} 条待办`;
            }
            if (ctrl && ctrl.items.length === 0) {
              listEl.innerHTML = '<div class="empty">全部待做笔记已完成！</div>';
            }
            host.toast('已完成并移出待做笔记。', 'ok');
          };
        }
      });
    };

    mountChunkedList('notebook', listEl, rows.slice(), renderNoteCard, bindChunk);
  }

  // =========================================================================
  // 2B. 渲染错题本（#wrongbook：独立范围 + 五题型 + 背题/智能复习 + 搜全页 + 40条分块）
  // =========================================================================
  function renderWrongBookView() {
    if (!host || typeof document === 'undefined') return;
    const sec = $('#wrongbook');
    if (!sec) return;
    const state = host.getState();
    const prefs = globalObj.MisakaWebSession ? globalObj.MisakaWebSession.ensurePrefs(state) : { reciteMode: false };
    if (!ui.wrongReciteInitialized) {
      ui.wrongReciteMode = !!prefs.reciteMode;
      ui.wrongReciteInitialized = true;
    }

    if (!$('#wrongbook-shell-p4', sec)) {
      sec.innerHTML = `
        <div class="card" id="wrongbook-shell-p4">
          <div class="section-head">
            <div><p class="kicker">Wrongbook</p><h2>错题整理</h2></div>
            <div class="row-actions">
              <span class="pill" id="wrongbook-count-pill-p4">0 道</span>
              <button id="clear-wrong-btn-p4" class="danger mini-btn" type="button">清空当前范围错题</button>
            </div>
          </div>
          <div class="page-art-strip wrongbook-art-strip">
            <div><b>错题独立范围筛选、背题与智能复习</b><span>搜索框搜全量错题找题，点击开练始终严格按上方原筛选范围出题。</span></div>
            <img src="./media/wrong_question_review_clipboard.webp" alt="错题复习素材" />
          </div>
          <div class="review-toolbar-p4">
            <div class="review-toolbar-group-p4">
              <button type="button" class="scope-trigger-btn-p4" id="wrong-scope-btn-p4">范围：全部题库 ▾</button>
              <label style="margin:0;display:inline-flex;align-items:center;gap:6px;font-size:13px">状态
                <select id="wrong-status-filter-p4">
                  <option value="not_mastered">未掌握/复习中</option>
                  <option value="all">全部错题</option>
                  <option value="mastered">仅已掌握</option>
                </select>
              </label>
              <label style="margin:0;display:inline-flex;align-items:center;gap:6px;font-size:13px">排序
                <select id="wrong-sort-mode-p4">
                  <option value="lastWrong">最近答错</option>
                  <option value="wrongCount">错误次数最多</option>
                  <option value="status">掌握程度</option>
                </select>
              </label>
              <label style="margin:0;display:inline-flex;align-items:center;gap:6px;font-size:13px">出题
                <select id="wrong-order-mode-p4">
                  <option value="sequence">顺序</option>
                  <option value="random">随机</option>
                </select>
              </label>
            </div>
            <div class="review-toolbar-group-p4">
              <label class="pref-toggle-item"><input type="checkbox" id="wrong-smart-review-p4" /><span>智能复习模式</span></label>
              <label class="pref-toggle-item"><input type="checkbox" id="wrong-recite-toggle-p4" /><span>背题模式</span></label>
            </div>
          </div>
          <div id="wrong-type-pills-p4" class="type-pills-row-p4"></div>
          <div class="actions" style="margin:8px 0">
            <button type="button" class="primary" id="wrong-start-practice-p4">开始错题练习（0）</button>
            <button type="button" class="ghost" id="wrong-due-today-btn-p4">今日待复习（0）</button>
          </div>
          <div class="list-search-bar-p4">
            <input id="wrongbook-search-input-p4" class="list-search-input-p4" type="search" placeholder="全页搜索错题（临时忽略分组/题库/题型/掌握状态，不影响开练范围）..." />
            <button type="button" class="ghost mini-btn" id="wrongbook-search-clear-p4">清空</button>
          </div>
          <div id="wrongbook-search-banner-p4" class="list-search-banner-p4" hidden></div>
          <div id="wrongbook-list" class="list"></div>
        </div>
      `;

      $('#wrong-scope-btn-p4', sec).onclick = () => {
        const res = ui.lastWrongResult || filterWrongList(state, {});
        openScopePickerModal('wrongBookScope', res.countByBankId, '选择错题本范围', () => renderWrongBookListOnly());
      };
      $('#wrong-status-filter-p4', sec).onchange = (e) => { ui.wrongStatus = e.target.value; renderWrongBookListOnly(); };
      $('#wrong-sort-mode-p4', sec).onchange = (e) => { ui.wrongSort = e.target.value; renderWrongBookListOnly(); };
      $('#wrong-order-mode-p4', sec).onchange = (e) => { ui.wrongOrder = e.target.value; };
      $('#wrong-smart-review-p4', sec).onchange = (e) => { ui.wrongSmartReview = !!e.target.checked; renderWrongBookListOnly(); };
      $('#wrong-recite-toggle-p4', sec).onchange = (e) => { ui.wrongReciteMode = !!e.target.checked; renderWrongBookListOnly(); };

      const inp = $('#wrongbook-search-input-p4', sec);
      inp.addEventListener('input', () => { ui.wrongQuery = inp.value; renderWrongBookListOnly(); });
      $('#wrongbook-search-clear-p4', sec).onclick = () => { ui.wrongQuery = ''; inp.value = ''; renderWrongBookListOnly(); };

      $('#wrong-start-practice-p4', sec).onclick = () => {
        const res = ui.lastWrongResult;
        if (!res || !res.practicePool.length) { host.toast('当前原筛选范围下暂无可练错题。', 'warn'); return; }
        const scope = ensureListScope(state, 'wrongBookScope');
        const items = res.practicePool.map(x => ({
          sessionKey: `${x.bankId}#${x.question.id}`,
          bankId: x.bankId,
          bankName: x.bankName,
          question: x.question
        }));
        globalObj.MisakaWebSession.startCustomPractice({
          items,
          title: `错题${ui.wrongReciteMode ? '背题' : '练习'} · ${listScopeLabel(state, scope)}`,
          scopeType: scope.mode === 'GROUP' ? 'GROUP' : 'BANK',
          scopeValue: scope.value,
          reciteMode: ui.wrongReciteMode,
          order: ui.wrongOrder
        });
      };

      $('#wrong-due-today-btn-p4', sec).onclick = () => {
        const res = ui.lastWrongResult;
        if (!res || !res.dueTodayPool.length) { host.toast('当前范围内暂无今日到期错题。', 'warn'); return; }
        const scope = ensureListScope(state, 'wrongBookScope');
        const items = res.dueTodayPool.map(x => ({
          sessionKey: `${x.bankId}#${x.question.id}`,
          bankId: x.bankId,
          bankName: x.bankName,
          question: x.question
        }));
        globalObj.MisakaWebSession.startCustomPractice({
          items,
          title: `今日待复习 · ${listScopeLabel(state, scope)}`,
          scopeType: scope.mode === 'GROUP' ? 'GROUP' : 'BANK',
          scopeValue: scope.value,
          reciteMode: ui.wrongReciteMode,
          order: 'sequence'
        });
      };

      $('#clear-wrong-btn-p4', sec).onclick = () => {
        const res = ui.lastWrongResult;
        if (!res || !res.practicePool.length) { host.toast('当前筛选范围内暂无错题。', 'warn'); return; }
        if (!confirm(`确定清空当前筛选范围下的 ${res.practicePool.length} 道错题记录？`)) return;
        for (const item of res.practicePool) {
          removeWrongEntry(state, item.bankId, item.question.id);
        }
        host.saveSilent();
        host.renderStats();
        renderWrongBookListOnly();
        host.toast('已清空当前筛选范围的错题。', 'ok');
      };
    }

    renderWrongBookListOnly();
  }

  function renderWrongBookListOnly() {
    const sec = $('#wrongbook');
    if (!sec) return;
    const state = host.getState();
    const scope = ensureListScope(state, 'wrongBookScope');

    const scopeBtn = $('#wrong-scope-btn-p4', sec);
    if (scopeBtn) scopeBtn.textContent = `范围：${listScopeLabel(state, scope)} ▾`;
    const statusSel = $('#wrong-status-filter-p4', sec);
    if (statusSel) statusSel.value = ui.wrongStatus;
    const sortSel = $('#wrong-sort-mode-p4', sec);
    if (sortSel) sortSel.value = ui.wrongSort;
    const orderSel = $('#wrong-order-mode-p4', sec);
    if (orderSel) orderSel.value = ui.wrongOrder;
    const smartEl = $('#wrong-smart-review-p4', sec);
    if (smartEl) smartEl.checked = ui.wrongSmartReview;
    const reciteEl = $('#wrong-recite-toggle-p4', sec);
    if (reciteEl) reciteEl.checked = ui.wrongReciteMode;
    const searchInp = $('#wrongbook-search-input-p4', sec);
    if (searchInp && searchInp.value !== ui.wrongQuery) searchInp.value = ui.wrongQuery;

    // 渲染五题型胶囊
    const pillsWrap = $('#wrong-type-pills-p4', sec);
    if (pillsWrap) {
      pillsWrap.innerHTML = TYPE_TABS.map(tab => `
        <button type="button" class="type-pill-btn-p4 ${ui.wrongType === tab.key ? 'is-active' : ''}" data-wrong-type="${escHtml(tab.key)}">${escHtml(tab.label)}</button>
      `).join('');
      $$('[data-wrong-type]', pillsWrap).forEach(btn => {
        btn.onclick = () => { ui.wrongType = btn.dataset.wrongType; renderWrongBookListOnly(); };
      });
    }

    const res = filterWrongList(state, {
      scope,
      questionType: ui.wrongType,
      statusFilter: ui.wrongStatus,
      sortMode: ui.wrongSort,
      smartReview: ui.wrongSmartReview,
      reciteMode: ui.wrongReciteMode,
      query: ui.wrongQuery
    });
    ui.lastWrongResult = res;

    const refreshWrongCounters = () => {
      const pCount = res.practicePool.length;
      const dCount = res.dueTodayPool.length;
      const pill = $('#wrongbook-count-pill-p4', sec);
      if (pill) pill.textContent = `${pCount} 道`;
      const startBtn = $('#wrong-start-practice-p4', sec);
      if (startBtn) {
        startBtn.textContent = `${ui.wrongReciteMode ? '开始错题背题' : '开始错题练习'}（${pCount}）`;
        startBtn.disabled = pCount === 0;
      }
      const dueBtn = $('#wrong-due-today-btn-p4', sec);
      if (dueBtn) {
        dueBtn.textContent = `今日待复习（${dCount}）`;
        dueBtn.disabled = dCount === 0;
      }
      const banner = $('#wrongbook-search-banner-p4', sec);
      if (banner) {
        if (res.isSearching) {
          banner.hidden = false;
          banner.textContent = `搜索命中 ${res.displayItems.length} 道（开始练习仍按上方原筛选范围共 ${pCount} 道出题）`;
        } else {
          banner.hidden = true;
          banner.textContent = '';
        }
      }
    };
    refreshWrongCounters();

    const listEl = $('#wrongbook-list', sec);
    if (!listEl) return;
    if (!res.displayItems.length) {
      listEl.innerHTML = `<div class="empty">${res.isSearching ? '没有搜索到匹配的错题。' : '当前筛选条件下暂无错题。'}</div>`;
      return;
    }

    const renderCard = (item) => {
      const q = item.question;
      const e = item.hEntry;
      const mastered = e.status === '已掌握';
      const fav = host.isFavorite(q.id, item.bankId);
      const numPrefix = String(q.number || '').trim() || (item.bankPosition ? String(item.bankPosition) : '');
      const aiSum = aiCacheSummaryFor(item.bankId, q);
      return `
        <article class="review-card" data-item-key="${escHtml(item.key)}">
          <div class="review-card-head">
            <div class="review-card-title" data-toggle-wrong-detail="${escHtml(item.key)}" style="cursor:pointer">
              ${numPrefix ? escHtml(numPrefix + '. ') : ''}${escHtml(formatLatex(String(q.question || '')).slice(0, 140))}
            </div>
            <div class="row-actions">
              ${aiSum.label ? `<button type="button" class="ghost mini-btn ai-cache-pill-btn-p9" data-wrong-ai-cache="${escHtml(item.key)}">AI 记录（${escHtml(aiSum.label)}）</button>` : ''}
              <button type="button" class="ghost mini-btn" data-wrong-practice-one="${escHtml(item.key)}">${ui.wrongReciteMode ? '背题' : '练习'}</button>
              <button type="button" class="ghost mini-btn" data-wrong-master="${escHtml(item.key)}">${mastered ? '恢复未掌握' : '标记已掌握'}</button>
              <button type="button" class="ghost mini-btn" data-wrong-fav="${escHtml(item.key)}">${fav ? '取消收藏' : '收藏'}</button>
              <button type="button" class="ghost danger mini-btn" data-wrong-remove="${escHtml(item.key)}">移出</button>
            </div>
          </div>
          <div class="review-card-meta">
            <span class="pill">${escHtml(typeLabel(q.type))}</span>
            <span class="pill">${escHtml(e.status)}</span>
            <span>错 ${e.wrongCount} 次 / 对 ${e.rightCount} 次</span>
            <span>${escHtml(item.groupName)} / ${escHtml(item.bankName)}</span>
          </div>
          <div data-wrong-detail-slot="${escHtml(item.key)}" hidden></div>
        </article>
      `;
    };

    const bindChunk = (nodes) => {
      const ctrl = ui.chunkers.get('wrongbook');
      nodes.forEach(node => {
        const key = node.dataset.itemKey;
        const findItem = () => res.displayItems.find(x => x.key === key);

        const titleEl = node.querySelector('[data-toggle-wrong-detail]');
        if (titleEl) {
          titleEl.onclick = () => {
            const item = findItem();
            const slot = node.querySelector(`[data-wrong-detail-slot="${CSS.escape(key)}"]`);
            if (!item || !slot) return;
            if (slot.hidden) {
              if (!slot.innerHTML) slot.innerHTML = renderQuestionDetailBlockHtml(item.question);
              slot.hidden = false;
            } else {
              slot.hidden = true;
            }
          };
        }

        const aiCacheBtn = node.querySelector('[data-wrong-ai-cache]');
        if (aiCacheBtn) {
          aiCacheBtn.onclick = () => {
            const item = findItem();
            if (item && globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.openAiQuestionCacheModal === 'function') {
              globalObj.MisakaWebAI.openAiQuestionCacheModal({ bankId: item.bankId, bankName: item.bankName, webQ: item.question });
            }
          };
        }

        const pracBtn = node.querySelector('[data-wrong-practice-one]');
        if (pracBtn) {
          pracBtn.onclick = () => {
            const item = findItem();
            const bank = item && (state.banks || []).find(b => b.id === item.bankId);
            if (bank && globalObj.MisakaWebSession) {
              globalObj.MisakaWebSession.startSingleQuestionPractice(bank, item.question, ui.wrongReciteMode);
            }
          };
        }

        const masterBtn = node.querySelector('[data-wrong-master]');
        if (masterBtn) {
          masterBtn.onclick = () => {
            const item = findItem();
            if (!item) return;
            const nextMastered = item.hEntry.status !== '已掌握';
            mutateWrongMastered(state, item.bankId, item.question.id, nextMastered);
            item.hEntry.status = nextMastered ? '已掌握' : '未掌握';
            host.saveSilent();
            host.renderStats();

            // 同步更新原筛选池（原地维护，不整表清空重渲染！）
            const removeFromView = !res.isSearching && !ui.wrongReciteMode && (
              (ui.wrongStatus === 'not_mastered' && nextMastered) ||
              (ui.wrongStatus === 'mastered' && !nextMastered)
            );
            if (nextMastered && ui.wrongStatus === 'not_mastered' && !ui.wrongReciteMode) {
              const pIdx = res.practicePool.findIndex(x => x.key === key);
              if (pIdx >= 0) res.practicePool.splice(pIdx, 1);
            }
            const dIdx = res.dueTodayPool.findIndex(x => x.key === key);
            if (nextMastered && dIdx >= 0) res.dueTodayPool.splice(dIdx, 1);

            if (removeFromView && ctrl) {
              ctrl.removeKeyInPlace(key);
              const di = res.displayItems.findIndex(x => x.key === key);
              if (di >= 0) res.displayItems.splice(di, 1);
              if (!res.displayItems.length) listEl.innerHTML = '<div class="empty">当前筛选条件下暂无错题。</div>';
            } else if (ctrl) {
              ctrl.replaceKeyInPlace(key, item);
            }
            refreshWrongCounters();
          };
        }

        const favBtn = node.querySelector('[data-wrong-fav]');
        if (favBtn) {
          favBtn.onclick = () => {
            const item = findItem();
            if (!item) return;
            host.toggleFavorite(item.question.id, item.bankId);
            const nowFav = host.isFavorite(item.question.id, item.bankId);
            favBtn.textContent = nowFav ? '取消收藏' : '收藏';
          };
        }

        const remBtn = node.querySelector('[data-wrong-remove]');
        if (remBtn) {
          remBtn.onclick = () => {
            const item = findItem();
            if (!item || !confirm('确定将这道题移出错题本？')) return;
            removeWrongEntry(state, item.bankId, item.question.id);
            host.saveSilent();
            host.renderStats();
            const di = res.displayItems.findIndex(x => x.key === key);
            if (di >= 0) res.displayItems.splice(di, 1);
            const pi = res.practicePool.findIndex(x => x.key === key);
            if (pi >= 0) res.practicePool.splice(pi, 1);
            const dti = res.dueTodayPool.findIndex(x => x.key === key);
            if (dti >= 0) res.dueTodayPool.splice(dti, 1);
            if (ctrl) ctrl.removeKeyInPlace(key);
            if (!res.displayItems.length) listEl.innerHTML = '<div class="empty">当前筛选条件下暂无错题。</div>';
            refreshWrongCounters();
          };
        }
      });
    };

    mountChunkedList('wrongbook', listEl, res.displayItems.slice(), renderCard, bindChunk);
  }

  // =========================================================================
  // 2C. 渲染收藏夹（#favorites：独立范围 + 五题型 + 背题 + 搜全页 + 40条分块）
  // =========================================================================
  function renderFavoritesView() {
    if (!host || typeof document === 'undefined') return;
    const sec = $('#favorites');
    if (!sec) return;
    const state = host.getState();
    const prefs = globalObj.MisakaWebSession ? globalObj.MisakaWebSession.ensurePrefs(state) : { reciteMode: false };
    if (!ui.favReciteInitialized) {
      ui.favReciteMode = !!prefs.reciteMode;
      ui.favReciteInitialized = true;
    }

    if (!$('#favorites-shell-p4', sec)) {
      sec.innerHTML = `
        <div class="card favorites-card-v596" id="favorites-shell-p4">
          <div class="section-head">
            <div><p class="kicker">Favorites</p><h2>收藏夹</h2></div>
            <div class="row-actions">
              <div class="pill" id="favorites-count-v596">0 道</div>
              <button id="clear-favorites-btn-p4" class="ghost danger mini-btn" type="button">清空当前范围收藏</button>
            </div>
          </div>
          <div class="review-toolbar-p4">
            <div class="review-toolbar-group-p4">
              <button type="button" class="scope-trigger-btn-p4" id="fav-scope-btn-p4">范围：全部题库 ▾</button>
              <label style="margin:0;display:inline-flex;align-items:center;gap:6px;font-size:13px">出题
                <select id="fav-order-mode-p4">
                  <option value="sequence">顺序</option>
                  <option value="random">随机</option>
                </select>
              </label>
            </div>
            <div class="review-toolbar-group-p4">
              <label class="pref-toggle-item"><input type="checkbox" id="fav-recite-toggle-p4" /><span>背题模式</span></label>
              <button id="practice-favorites-btn-p4" class="primary mini-btn" type="button">练习收藏题（0）</button>
            </div>
          </div>
          <div id="fav-type-pills-p4" class="type-pills-row-p4"></div>
          <div class="list-search-bar-p4">
            <input id="favorites-search-input-p4" class="list-search-input-p4" type="search" placeholder="全页搜索收藏题（临时忽略分组/题库/题型，不影响开练范围）..." />
            <button type="button" class="ghost mini-btn" id="favorites-search-clear-p4">清空</button>
          </div>
          <div id="favorites-search-banner-p4" class="list-search-banner-p4" hidden></div>
          <div id="favorites-list-v596" class="list favorites-list-v596"></div>
        </div>
      `;

      $('#fav-scope-btn-p4', sec).onclick = () => {
        const res = ui.lastFavResult || filterFavoriteList(state, {});
        openScopePickerModal('favoriteScope', res.countByBankId, '选择收藏夹范围', () => renderFavoritesListOnly());
      };
      $('#fav-order-mode-p4', sec).onchange = (e) => { ui.favOrder = e.target.value; };
      $('#fav-recite-toggle-p4', sec).onchange = (e) => { ui.favReciteMode = !!e.target.checked; renderFavoritesListOnly(); };

      const inp = $('#favorites-search-input-p4', sec);
      inp.addEventListener('input', () => { ui.favQuery = inp.value; renderFavoritesListOnly(); });
      $('#favorites-search-clear-p4', sec).onclick = () => { ui.favQuery = ''; inp.value = ''; renderFavoritesListOnly(); };

      $('#practice-favorites-btn-p4', sec).onclick = () => {
        const res = ui.lastFavResult;
        if (!res || !res.practicePool.length) { host.toast('当前原筛选范围下暂无收藏题。', 'warn'); return; }
        const scope = ensureListScope(state, 'favoriteScope');
        const items = res.practicePool.map(x => ({
          sessionKey: `${x.bankId}#${x.question.id}`,
          bankId: x.bankId,
          bankName: x.bankName,
          question: x.question
        }));
        globalObj.MisakaWebSession.startCustomPractice({
          items,
          title: `收藏${ui.favReciteMode ? '背题' : '练习'} · ${listScopeLabel(state, scope)}`,
          scopeType: scope.mode === 'GROUP' ? 'GROUP' : 'BANK',
          scopeValue: scope.value,
          reciteMode: ui.favReciteMode,
          order: ui.favOrder
        });
      };

      $('#clear-favorites-btn-p4', sec).onclick = () => {
        const res = ui.lastFavResult;
        if (!res || !res.practicePool.length) { host.toast('当前筛选范围暂无收藏题。', 'warn'); return; }
        if (!confirm(`确定清空当前筛选范围下的 ${res.practicePool.length} 道收藏题？`)) return;
        for (const item of res.practicePool) {
          removeFavoriteEntry(state, item.bankId, item.question.id);
        }
        host.saveSilent();
        renderFavoritesListOnly();
        host.toast('已清空当前筛选范围的收藏题。', 'ok');
      };
    }

    renderFavoritesListOnly();
  }

  function renderFavoritesListOnly() {
    const sec = $('#favorites');
    if (!sec) return;
    const state = host.getState();
    const scope = ensureListScope(state, 'favoriteScope');

    const scopeBtn = $('#fav-scope-btn-p4', sec);
    if (scopeBtn) scopeBtn.textContent = `范围：${listScopeLabel(state, scope)} ▾`;
    const orderSel = $('#fav-order-mode-p4', sec);
    if (orderSel) orderSel.value = ui.favOrder;
    const reciteEl = $('#fav-recite-toggle-p4', sec);
    if (reciteEl) reciteEl.checked = ui.favReciteMode;
    const searchInp = $('#favorites-search-input-p4', sec);
    if (searchInp && searchInp.value !== ui.favQuery) searchInp.value = ui.favQuery;

    const pillsWrap = $('#fav-type-pills-p4', sec);
    if (pillsWrap) {
      pillsWrap.innerHTML = TYPE_TABS.map(tab => `
        <button type="button" class="type-pill-btn-p4 ${ui.favType === tab.key ? 'is-active' : ''}" data-fav-type="${escHtml(tab.key)}">${escHtml(tab.label)}</button>
      `).join('');
      $$('[data-fav-type]', pillsWrap).forEach(btn => {
        btn.onclick = () => { ui.favType = btn.dataset.favType; renderFavoritesListOnly(); };
      });
    }

    const res = filterFavoriteList(state, {
      scope,
      questionType: ui.favType,
      query: ui.favQuery
    });
    ui.lastFavResult = res;

    const refreshFavCounters = () => {
      const pCount = res.practicePool.length;
      const countEl = $('#favorites-count-v596', sec);
      if (countEl) countEl.textContent = `${pCount} 道`;
      const startBtn = $('#practice-favorites-btn-p4', sec);
      if (startBtn) {
        startBtn.textContent = `${ui.favReciteMode ? '背诵收藏题' : '练习收藏题'}（${pCount}）`;
        startBtn.disabled = pCount === 0;
      }
      const banner = $('#favorites-search-banner-p4', sec);
      if (banner) {
        if (res.isSearching) {
          banner.hidden = false;
          banner.textContent = `搜索命中 ${res.displayItems.length} 道（开始练习仍按上方原筛选范围共 ${pCount} 道出题）`;
        } else {
          banner.hidden = true;
          banner.textContent = '';
        }
      }
    };
    refreshFavCounters();

    const listEl = $('#favorites-list-v596', sec);
    if (!listEl) return;
    if (!res.displayItems.length) {
      listEl.innerHTML = `<div class="empty">${res.isSearching ? '没有搜索到匹配的收藏题。' : '当前筛选条件下暂无收藏题。'}</div>`;
      return;
    }

    const renderCard = (item) => {
      const q = item.question;
      const numPrefix = String(q.number || '').trim() || (item.bankPosition ? String(item.bankPosition) : '');
      const aiSum = aiCacheSummaryFor(item.bankId, q);
      return `
        <article class="review-card" data-item-key="${escHtml(item.key)}">
          <div class="review-card-head">
            <div class="review-card-title" data-toggle-fav-detail="${escHtml(item.key)}" style="cursor:pointer">
              ${numPrefix ? escHtml(numPrefix + '. ') : ''}${escHtml(formatLatex(String(q.question || '')).slice(0, 140))}
            </div>
            <div class="row-actions">
              ${aiSum.label ? `<button type="button" class="ghost mini-btn ai-cache-pill-btn-p9" data-fav-ai-cache="${escHtml(item.key)}">AI 记录（${escHtml(aiSum.label)}）</button>` : ''}
              <button type="button" class="ghost mini-btn" data-fav-practice-one="${escHtml(item.key)}">${ui.favReciteMode ? '背题' : '练习本题'}</button>
              <button type="button" class="ghost danger mini-btn" data-fav-unfav="${escHtml(item.key)}">取消收藏</button>
            </div>
          </div>
          <div class="review-card-meta">
            <span class="pill">${escHtml(typeLabel(q.type))}</span>
            <span>${escHtml(item.groupName)} / ${escHtml(item.bankName)}</span>
          </div>
          <div data-fav-detail-slot="${escHtml(item.key)}" hidden></div>
        </article>
      `;
    };

    const bindChunk = (nodes) => {
      const ctrl = ui.chunkers.get('favorites');
      nodes.forEach(node => {
        const key = node.dataset.itemKey;
        const findItem = () => res.displayItems.find(x => x.key === key);

        const titleEl = node.querySelector('[data-toggle-fav-detail]');
        if (titleEl) {
          titleEl.onclick = () => {
            const item = findItem();
            const slot = node.querySelector(`[data-fav-detail-slot="${CSS.escape(key)}"]`);
            if (!item || !slot) return;
            if (slot.hidden) {
              if (!slot.innerHTML) slot.innerHTML = renderQuestionDetailBlockHtml(item.question);
              slot.hidden = false;
            } else {
              slot.hidden = true;
            }
          };
        }

        const aiCacheBtn = node.querySelector('[data-fav-ai-cache]');
        if (aiCacheBtn) {
          aiCacheBtn.onclick = () => {
            const item = findItem();
            if (item && globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.openAiQuestionCacheModal === 'function') {
              globalObj.MisakaWebAI.openAiQuestionCacheModal({ bankId: item.bankId, bankName: item.bankName, webQ: item.question });
            }
          };
        }

        const pracBtn = node.querySelector('[data-fav-practice-one]');
        if (pracBtn) {
          pracBtn.onclick = () => {
            const item = findItem();
            const bank = item && (state.banks || []).find(b => b.id === item.bankId);
            if (bank && globalObj.MisakaWebSession) {
              globalObj.MisakaWebSession.startSingleQuestionPractice(bank, item.question, ui.favReciteMode);
            }
          };
        }

        const unfavBtn = node.querySelector('[data-fav-unfav]');
        if (unfavBtn) {
          unfavBtn.onclick = () => {
            const item = findItem();
            if (!item) return;
            removeFavoriteEntry(state, item.bankId, item.question.id);
            host.saveSilent();
            const di = res.displayItems.findIndex(x => x.key === key);
            if (di >= 0) res.displayItems.splice(di, 1);
            const pi = res.practicePool.findIndex(x => x.key === key);
            if (pi >= 0) res.practicePool.splice(pi, 1);
            if (ctrl) ctrl.removeKeyInPlace(key);
            if (!res.displayItems.length) listEl.innerHTML = '<div class="empty">当前筛选条件下暂无收藏题。</div>';
            refreshFavCounters();
            host.toast('已取消收藏。', 'ok');
          };
        }
      });
    };

    mountChunkedList('favorites', listEl, res.displayItems.slice(), renderCard, bindChunk);
  }

  // =========================================================================
  // 2D. 题库管理搜索、分组批量操作与完整题库详情面板
  // =========================================================================
  function ensureBanksManageWidgets() {
    if (!host || typeof document === 'undefined') return;
    const banksSec = $('#banks');
    if (!banksSec) return;
    const bankList = $('#bank-list', banksSec);
    if (!bankList) return;

    // 1. 题库管理搜索栏 + 分组批量管理栏
    if (!$('#banks-search-wrap-p4', banksSec)) {
      bankList.insertAdjacentHTML('beforebegin', `
        <div id="banks-search-wrap-p4">
          <div class="list-search-bar-p4">
            <input id="banks-search-input-p4" class="list-search-input-p4" type="search" placeholder="搜索题库名称或一级分组名称..." />
            <button type="button" class="ghost mini-btn" id="banks-search-clear-p4">清空</button>
          </div>
          <div class="bank-group-ops-bar-p4">
            <b>分组管理</b>
            <input id="bank-batch-move-target-p4" list="bank-group-list-v58" placeholder="目标分组（留空=未分组）" />
            <button type="button" class="ghost mini-btn" id="bank-batch-move-btn-p4">批量移至分组</button>
            <select id="bank-group-ops-select-p4"></select>
            <input id="bank-group-rename-new-p4" placeholder="分组新名称" />
            <button type="button" class="ghost mini-btn" id="bank-group-rename-btn-p4">重命名分组</button>
            <button type="button" class="ghost danger mini-btn" id="bank-group-dissolve-btn-p4">解散分组</button>
          </div>
        </div>
      `);

      const inp = $('#banks-search-input-p4', banksSec);
      inp.addEventListener('input', () => {
        ui.banksQuery = inp.value;
        applyBanksSearchFilterToDom();
      });
      $('#banks-search-clear-p4', banksSec).onclick = () => {
        ui.banksQuery = '';
        inp.value = '';
        applyBanksSearchFilterToDom();
      };
      $('#bank-batch-move-btn-p4', banksSec).onclick = () => {
        const state = host.getState();
        const selectedIds = $$('[data-bank-bulk-v23]:checked').map(el => el.dataset.bankBulkV23);
        const target = $('#bank-batch-move-target-p4', banksSec).value;
        const res = moveBanksToGroup(state, selectedIds, target);
        if (!res.ok) { host.toast(res.message, 'warn'); return; }
        host.saveSilent();
        host.renderAll();
        host.toast(res.message, 'ok');
      };
      $('#bank-group-rename-btn-p4', banksSec).onclick = () => {
        const state = host.getState();
        const oldG = $('#bank-group-ops-select-p4', banksSec).value;
        const newG = $('#bank-group-rename-new-p4', banksSec).value;
        if (!oldG) { host.toast('请先选择可重命名的分组。', 'warn'); return; }
        const res = renameBankGroup(state, oldG, newG);
        if (!res.ok) { host.toast(res.message, 'warn'); return; }
        $('#bank-group-rename-new-p4', banksSec).value = '';
        host.saveSilent();
        host.renderAll();
        host.toast(res.message, 'ok');
      };
      $('#bank-group-dissolve-btn-p4', banksSec).onclick = () => {
        const state = host.getState();
        const oldG = $('#bank-group-ops-select-p4', banksSec).value;
        if (!oldG) { host.toast('请先选择可解散的分组。', 'warn'); return; }
        if (!confirm(`确定解散分组“${oldG}”？该组内题库将归入“未分组”。`)) return;
        const res = dissolveBankGroup(state, oldG);
        if (!res.ok) { host.toast(res.message, 'warn'); return; }
        host.saveSilent();
        host.renderAll();
        host.toast(res.message, 'ok');
      };
    }

    // 同步分组下拉选项
    const state = host.getState();
    const groups = getBankGroupsWithCounts(state, null).filter(g => g.name !== Models.DEFAULT_BANK_GROUP_NAME);
    const sel = $('#bank-group-ops-select-p4', banksSec);
    if (sel) {
      const oldVal = sel.value;
      sel.innerHTML = groups.length
        ? groups.map(g => `<option value="${escHtml(g.name)}">${escHtml(g.name)}（${g.banks.length}库）</option>`).join('')
        : '<option value="">暂无自定义分组</option>';
      if (oldVal && groups.some(g => g.name === oldVal)) sel.value = oldVal;
    }

    // 为每张题库卡片注入「详情」按钮
    $$('#bank-list .bank-item', banksSec).forEach(card => {
      const openBtn = card.querySelector('[data-openbank]');
      if (!openBtn) return;
      const bid = openBtn.dataset.openbank;
      if (!card.querySelector('[data-bank-detail-btn-p4]')) {
        const detBtn = document.createElement('button');
        detBtn.type = 'button';
        detBtn.className = 'ghost mini-btn';
        detBtn.dataset.bankDetailBtnP4 = bid;
        detBtn.textContent = '详情';
        detBtn.onclick = () => {
          ui.bankDetailId = bid;
          ui.bankDetailQuery = '';
          renderBankDetailPanel();
          const panel = $('#bank-detail-panel-p4');
          if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        openBtn.insertAdjacentElement('beforebegin', detBtn);
      }
    });

    applyBanksSearchFilterToDom();
  }

  function applyBanksSearchFilterToDom() {
    const state = host.getState();
    const matchedIds = new Set(filterBanksList(state, ui.banksQuery).map(b => b.id));
    $$('#bank-list .bank-group-section-v58').forEach(section => {
      let visibleInGroup = 0;
      $$('.bank-item', section).forEach(card => {
        const chk = card.querySelector('[data-bank-bulk-v23]');
        const bid = chk ? chk.dataset.bankBulkV23 : '';
        const show = !ui.banksQuery.trim() || matchedIds.has(bid);
        card.style.display = show ? '' : 'none';
        if (show) visibleInGroup++;
      });
      section.style.display = visibleInGroup > 0 ? '' : 'none';
    });
  }

  function renderBankDetailPanel() {
    if (!host || typeof document === 'undefined') return;
    const banksSec = $('#banks');
    if (!banksSec) return;
    const state = host.getState();
    const previewTable = $('#bank-preview', banksSec);
    const previewCard = previewTable ? previewTable.closest('.card') : banksSec.querySelectorAll('.card')[1];
    if (!previewCard) return;

    const targetBank = (state.banks || []).find(b => b.id === ui.bankDetailId) || host.activeBank();
    if (!targetBank || !targetBank.id) {
      previewCard.innerHTML = '<h2>题库详情</h2><p class="muted">暂无题库。</p>';
      return;
    }
    ui.bankDetailId = targetBank.id;

    if (!$('#bank-detail-panel-p4', previewCard)) {
      previewCard.innerHTML = `
        <div id="bank-detail-panel-p4">
          <div class="section-head">
            <div>
              <p class="kicker">Bank Detail</p>
              <h2 id="bank-detail-title-p4">题库详情</h2>
            </div>
            <div class="row-actions">
              <span class="pill" id="bank-detail-count-p4">0 题</span>
              <button type="button" class="primary mini-btn" id="bank-detail-set-active-p4">设为当前题库</button>
            </div>
          </div>
          <div class="list-search-bar-p4">
            <input id="bank-detail-search-input-p4" class="list-search-input-p4" type="search" placeholder="搜索本库原题号、题干、选项、答案或解析..." />
            <button type="button" class="ghost mini-btn" id="bank-detail-search-clear-p4">清空</button>
          </div>
          <div id="bank-detail-slashed-wrap-p4"></div>
          <div id="bank-detail-list-p4" class="list"></div>
        </div>
      `;
      const inp = $('#bank-detail-search-input-p4', previewCard);
      inp.addEventListener('input', () => {
        ui.bankDetailQuery = inp.value;
        renderBankDetailContentOnly();
      });
      $('#bank-detail-search-clear-p4', previewCard).onclick = () => {
        ui.bankDetailQuery = '';
        inp.value = '';
        renderBankDetailContentOnly();
      };
      $('#bank-detail-set-active-p4', previewCard).onclick = () => {
        if (ui.bankDetailId) {
          host.setPracticeBankScope(ui.bankDetailId, true);
          host.saveSilent();
          host.renderAll();
          host.toast('已设为当前题库。', 'ok');
        }
      };
    }

    renderBankDetailContentOnly();
  }

  function renderBankDetailContentOnly() {
    const state = host.getState();
    const panel = $('#bank-detail-panel-p4');
    if (!panel) return;
    const bank = (state.banks || []).find(b => b.id === ui.bankDetailId) || host.activeBank();
    if (!bank) return;

    const titleEl = $('#bank-detail-title-p4', panel);
    if (titleEl) titleEl.textContent = `${normGroupName(bank.groupName)} / ${bank.name}`;
    const inp = $('#bank-detail-search-input-p4', panel);
    if (inp && inp.value !== ui.bankDetailQuery) inp.value = ui.bankDetailQuery;

    const items = filterBankDetailQuestions(bank, ui.bankDetailQuery);
    ui.lastDetailItems = items;
    const countEl = $('#bank-detail-count-p4', panel);
    if (countEl) {
      countEl.textContent = ui.bankDetailQuery.trim()
        ? `命中 ${items.length} / 共 ${(bank.questions || []).length} 题`
        : `共 ${(bank.questions || []).length} 题`;
    }

    // 已斩题折叠区
    const slashedWrap = $('#bank-detail-slashed-wrap-p4', panel);
    const slashedList = getSlashedForBank(state, bank.id);
    if (slashedWrap) {
      if (!slashedList.length) {
        slashedWrap.innerHTML = '';
      } else {
        slashedWrap.innerHTML = `
          <details class="slashed-section-p4">
            <summary>已斩题（${slashedList.length}）— 点击展开单题恢复或一键恢复</summary>
            <div class="actions" style="margin:8px 0">
              <button type="button" class="ghost mini-btn" id="restore-all-slashed-p4">一键全部恢复斩题</button>
            </div>
            <div class="list">
              ${slashedList.map(s => `
                <div class="saved-practice-row">
                  <div class="saved-practice-info">
                    <b>${escHtml((String(s.question.number || '').trim() || String(s.bankPosition)) + '. ' + String(s.question.question || '').slice(0, 90))}</b>
                    <span>${escHtml(typeLabel(s.question.type))}</span>
                  </div>
                  <button type="button" class="ghost mini-btn" data-restore-slash-qid="${escHtml(s.questionId)}">恢复</button>
                </div>
              `).join('')}
            </div>
          </details>
        `;
        const allBtn = $('#restore-all-slashed-p4', slashedWrap);
        if (allBtn) {
          allBtn.onclick = () => {
            const n = restoreSlashedQuestions(state, bank.id, null);
            host.saveSilent();
            renderBankDetailContentOnly();
            host.toast(`已恢复该库全部 ${n} 道已斩题。`, 'ok');
          };
        }
        $$('[data-restore-slash-qid]', slashedWrap).forEach(btn => {
          btn.onclick = () => {
            restoreSlashedQuestions(state, bank.id, [btn.dataset.restoreSlashQid]);
            host.saveSilent();
            renderBankDetailContentOnly();
            host.toast('已恢复该题。', 'ok');
          };
        });
      }
    }

    const listEl = $('#bank-detail-list-p4', panel);
    if (!listEl) return;
    if (!items.length) {
      listEl.innerHTML = `<div class="empty">${ui.bankDetailQuery.trim() ? '本库未搜索到匹配题目。' : '该题库暂无题目。'}</div>`;
      return;
    }

    const renderCard = (item) => {
      const q = item.question;
      const numText = String(q.number || '').trim() || String(item.bankPosition);
      return `
        <article class="review-card" data-item-key="${escHtml(item.key)}">
          <div class="review-card-head">
            <div class="review-card-title" data-toggle-bd-detail="${escHtml(item.key)}" style="cursor:pointer">
              ${escHtml(numText)}. ${escHtml(formatLatex(String(q.question || '')).slice(0, 160))}
            </div>
            <div class="row-actions">
              <button type="button" class="ghost mini-btn" data-bd-edit="${escHtml(q.id)}">编辑</button>
              <button type="button" class="ghost mini-btn" data-bd-practice="${escHtml(q.id)}">单题练习</button>
            </div>
          </div>
          <div class="review-card-meta">
            <span class="pill">${escHtml(typeLabel(q.type))}</span>
            <span>答案：${escHtml((q.answer || []).join(' / ') || '未提供')}</span>
            ${q.category ? `<span>分类：${escHtml(q.category)}</span>` : ''}
          </div>
          <div data-bd-detail-slot="${escHtml(item.key)}" hidden></div>
        </article>
      `;
    };

    const bindChunk = (nodes) => {
      nodes.forEach(node => {
        const key = node.dataset.itemKey;
        const item = items.find(x => x.key === key);
        if (!item) return;
        const titleEl2 = node.querySelector('[data-toggle-bd-detail]');
        if (titleEl2) {
          titleEl2.onclick = () => {
            const slot = node.querySelector(`[data-bd-detail-slot="${CSS.escape(key)}"]`);
            if (!slot) return;
            if (slot.hidden) {
              if (!slot.innerHTML) slot.innerHTML = renderQuestionDetailBlockHtml(item.question);
              slot.hidden = false;
            } else {
              slot.hidden = true;
            }
          };
        }
        const editBtn = node.querySelector('[data-bd-edit]');
        if (editBtn) {
          editBtn.onclick = () => {
            openQuestionQuickEditModal(bank.id, item.question.id, () => renderBankDetailContentOnly());
          };
        }
        const pracBtn = node.querySelector('[data-bd-practice]');
        if (pracBtn) {
          pracBtn.onclick = () => {
            if (globalObj.MisakaWebSession) {
              globalObj.MisakaWebSession.startSingleQuestionPractice(bank, item.question);
            }
          };
        }
      });
    };

    mountChunkedList('bankDetail', listEl, items.slice(), renderCard, bindChunk);
  }

  // =========================================================================
  // 2E. 独立跨库「搜题」页（#search）
  // =========================================================================
  function renderSearchView() {
    if (!host || typeof document === 'undefined') return;
    const sec = $('#search');
    if (!sec) return;
    const state = host.getState();

    if (!$('#search-shell-p4', sec)) {
      sec.innerHTML = `
        <div class="card" id="search-shell-p4">
          <div class="section-head">
            <div><p class="kicker">Cross-Bank Search</p><h2>跨库搜题</h2></div>
            <div class="pill" id="search-count-pill-p4">输入关键词搜索</div>
          </div>
          <p class="muted">支持多关键词空白分词与全角标点归一，同时检索题干、选项、答案（含多空）与解析（含逐项解析）。</p>
          <div class="form-grid">
            <label>搜索范围<select id="search-scope-select-p4"></select></label>
            <label>关键词<input id="search-query-input-p4" type="search" placeholder="例如：高血压 禁忌症（空格分隔多个关键词）" /></label>
          </div>
          <div class="actions" style="margin:10px 0">
            <button type="button" class="primary" id="search-run-btn-p4">立即搜索</button>
            <button type="button" class="ghost" id="search-clear-btn-p4">清空</button>
          </div>
          <div id="search-results-list-p4" class="list"></div>
        </div>
      `;
      const scopeSel = $('#search-scope-select-p4', sec);
      const qInp = $('#search-query-input-p4', sec);
      scopeSel.onchange = () => { ui.searchScope = scopeSel.value; runCrossBankSearchUi(); };
      let timer = null;
      qInp.addEventListener('input', () => {
        ui.searchQuery = qInp.value;
        clearTimeout(timer);
        timer = setTimeout(runCrossBankSearchUi, 120);
      });
      qInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); runCrossBankSearchUi(); }
      });
      $('#search-run-btn-p4', sec).onclick = () => { ui.searchQuery = qInp.value; runCrossBankSearchUi(); };
      $('#search-clear-btn-p4', sec).onclick = () => { ui.searchQuery = ''; qInp.value = ''; runCrossBankSearchUi(); };
    }

    // 刷新范围下拉（全部 / 当前题库 / 指定分组 / 指定单库）
    const scopeSel = $('#search-scope-select-p4', sec);
    if (scopeSel) {
      const groups = getBankGroupsWithCounts(state, null);
      const opts = [
        `<option value="all">全部题库（${(state.banks || []).length} 库）</option>`,
        `<option value="active">当前题库：${escHtml(host.activeBank().name || '无')}</option>`
      ];
      groups.forEach(g => {
        opts.push(`<option value="group:${escHtml(g.name)}">分组：${escHtml(g.name)}（${g.banks.length} 库）</option>`);
      });
      (state.banks || []).forEach(b => {
        opts.push(`<option value="bank:${escHtml(b.id)}">单库：${escHtml(normGroupName(b.groupName))} / ${escHtml(b.name)}</option>`);
      });
      scopeSel.innerHTML = opts.join('');
      const hasVal = [...scopeSel.options].some(o => o.value === ui.searchScope);
      scopeSel.value = hasVal ? ui.searchScope : 'all';
      ui.searchScope = scopeSel.value;
    }

    const qInp = $('#search-query-input-p4', sec);
    if (qInp && qInp.value !== ui.searchQuery) qInp.value = ui.searchQuery;
    runCrossBankSearchUi();
  }

  function runCrossBankSearchUi() {
    const sec = $('#search');
    if (!sec) return;
    const state = host.getState();
    const listEl = $('#search-results-list-p4', sec);
    const pill = $('#search-count-pill-p4', sec);
    if (!listEl) return;

    const qText = String(ui.searchQuery || '').trim();
    if (!qText) {
      ui.lastSearchHits = [];
      if (pill) pill.textContent = '输入关键词搜索';
      listEl.innerHTML = '<div class="empty">输入关键词开始跨库检索题目。</div>';
      return;
    }

    const hits = searchCrossBanks(state, qText, ui.searchScope);
    ui.lastSearchHits = hits;
    if (pill) pill.textContent = `命中 ${hits.length} 题`;
    if (!hits.length) {
      listEl.innerHTML = '<div class="empty">未检索到符合全部关键词的题目。</div>';
      return;
    }

    const renderHit = (hit) => {
      const q = hit.question;
      const numText = String(q.number || '').trim() || String(hit.questionIndex);
      const badges = hit.matchedFields.map(f => `<span class="search-hit-badge-p4">命中：${escHtml(f)}</span>`).join('');
      return `
        <article class="review-card" data-item-key="${escHtml(hit.key)}">
          <div class="review-card-head">
            <div class="review-card-title" data-toggle-search-detail="${escHtml(hit.key)}" style="cursor:pointer">
              ${escHtml(numText)}. ${escHtml(formatLatex(String(q.question || '')).slice(0, 160))}
            </div>
            <div class="row-actions">
              <button type="button" class="ghost mini-btn" data-toggle-search-detail="${escHtml(hit.key)}">展开解析</button>
              <button type="button" class="ghost mini-btn" data-search-edit="${escHtml(hit.key)}">编辑</button>
              <button type="button" class="ghost mini-btn" data-search-practice="${escHtml(hit.key)}">单题练习</button>
            </div>
          </div>
          <div class="review-card-meta">
            <span class="pill">${escHtml(typeLabel(q.type))}</span>
            <span>${escHtml(hit.groupName)} / ${escHtml(hit.bankName)} · 原题号 ${escHtml(numText)}</span>
            ${badges}
          </div>
          <div data-search-detail-slot="${escHtml(hit.key)}" hidden></div>
        </article>
      `;
    };

    const bindChunk = (nodes) => {
      nodes.forEach(node => {
        const key = node.dataset.itemKey;
        const hit = hits.find(h => h.key === key);
        if (!hit) return;
        $$('[data-toggle-search-detail]', node).forEach(el => {
          el.onclick = () => {
            const slot = node.querySelector(`[data-search-detail-slot="${CSS.escape(key)}"]`);
            if (!slot) return;
            if (slot.hidden) {
              if (!slot.innerHTML) slot.innerHTML = renderQuestionDetailBlockHtml(hit.question);
              slot.hidden = false;
            } else {
              slot.hidden = true;
            }
          };
        });
        const editBtn = node.querySelector('[data-search-edit]');
        if (editBtn) {
          editBtn.onclick = () => {
            openQuestionQuickEditModal(hit.bankId, hit.question.id, () => runCrossBankSearchUi());
          };
        }
        const pracBtn = node.querySelector('[data-search-practice]');
        if (pracBtn) {
          pracBtn.onclick = () => {
            const bank = (state.banks || []).find(b => b.id === hit.bankId);
            if (bank && globalObj.MisakaWebSession) {
              globalObj.MisakaWebSession.startSingleQuestionPractice(bank, hit.question);
            }
          };
        }
      });
    };

    mountChunkedList('crossSearch', listEl, hits.slice(), renderHit, bindChunk);
  }

  // =========================================================================
  // 2F. 学习记录增强（单条删除 + 完整作答明细弹层 + 只看错题 + 逐项解析）
  // =========================================================================
  function openRecordDetailModal(rec) {
    const details = Array.isArray(rec && rec.details) ? rec.details : [];
    const wrongCount = details.filter(d => !d.correct).length;
    const rowsHtml = details.map((d, idx) => {
      const q = d.nativeQuestion && typeof d.nativeQuestion === 'object'
        ? d.nativeQuestion
        : { type: d.type, question: d.question, answer: d.answer || [], options: [], analysis: '' };
      const userAns = Array.isArray(d.userBlankAnswers) && d.userBlankAnswers.length
        ? d.userBlankAnswers
        : (Array.isArray(d.userAnswer) ? d.userAnswer : (Array.isArray(d.chosen) ? d.chosen : []));
      const isMultiBlank = Array.isArray(d.blankAnswers) && d.blankAnswers.length > 0;
      const ansBlock = isMultiBlank
        ? host.renderMultiBlankComparison(d.blankAnswers, userAns, true)
        : `<div><b>你的答案：</b>${escHtml(userAns.join(' / ') || '未作答')} ｜ <b>标准答案：</b>${escHtml((d.answer || q.answer || []).join(' / ') || '未提供')}</div>`;

      const opts = Array.isArray(q.options) ? q.options : [];
      const optAnalyses = opts.filter(o => o && String(o.analysis || '').trim());
      const optAnalysesHtml = optAnalyses.length
        ? `<div class="option-analyses-box"><div class="option-analyses-title">选项解析</div>${optAnalyses.map(o => `
            <div class="option-analysis-row">
              <span class="option-analysis-key">${escHtml(o.key)}.</span>
              <span class="option-analysis-text">${renderRich(o.analysis)}</span>
            </div>
          `).join('')}</div>`
        : '';
      const genHtml = String(q.analysis || '').trim()
        ? `<div class="general-analysis-box"><b>总解析：</b>${renderRich(q.analysis)}</div>`
        : '';

      return `
        <article class="review-card record-detail-item-p4" data-rec-correct="${d.correct ? '1' : '0'}">
          <div class="review-card-head">
            <div class="review-card-title">${idx + 1}. ${escHtml(formatLatex(q.question || d.question || ''))}</div>
            <span class="pill">${d.correct ? '✓ 正确' : '✕ 错误'}</span>
          </div>
          <div class="review-card-meta">
            <span class="pill">${escHtml(typeLabel(q.type || d.type))}</span>
            ${d.sourceBankName ? `<span>来源：${escHtml(d.sourceBankName)}</span>` : ''}
          </div>
          <div class="review-card-detail">
            ${ansBlock}
            ${optAnalysesHtml}
            ${genHtml}
          </div>
        </article>
      `;
    }).join('');

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <h3>${escHtml(rec.name || rec.mode)} · 完整作答明细（共 ${details.length} 题）</h3>
        <button type="button" class="ghost mini-btn" id="rec-detail-close-p4">关闭</button>
      </div>
      <div class="exam-result-filter-bar">
        <label class="pref-toggle-item">
          <input type="checkbox" id="rec-detail-wrong-only-p4" />
          <span>只看错题（${wrongCount} 题）</span>
        </label>
        <span class="muted">${escHtml(rec.bankName || '')} · 正确率 ${rec.accuracy ?? 0}%</span>
      </div>
      <div class="record-detail-list-p4">${rowsHtml || '<div class="empty">该记录暂无明细。</div>'}</div>
    `);
    $('#rec-detail-close-p4', modal).onclick = closeModal;
    const chk = $('#rec-detail-wrong-only-p4', modal);
    if (chk) {
      chk.onchange = () => {
        const onlyWrong = !!chk.checked;
        $$('.record-detail-item-p4', modal).forEach(el => {
          el.classList.toggle('is-hidden-by-filter', onlyWrong && el.dataset.recCorrect === '1');
        });
      };
    }
  }

  function renderRecordsView() {
    if (!host || typeof document === 'undefined') return;
    const list = $('#records-list');
    if (!list) return;
    const state = host.getState();
    let rows = [...(state.records || [])];
    const mode = $('#record-mode-filter')?.value || 'all';
    if (mode !== 'all') rows = rows.filter(r => r.mode === mode);
    const lim = $('#record-limit')?.value || '30';
    if (lim !== 'all') rows = rows.slice(0, Number(lim));

    if (!rows.length) {
      list.innerHTML = '<p class="muted">暂无练习或考试记录。</p>';
      return;
    }

    list.innerHTML = rows.map(r => {
      const summary = `题数${r.total}｜已答${r.answered}｜正确${r.correct}｜错误${r.wrong}｜正确率${r.accuracy}%${
        r.score != null ? `｜得分${r.score}/${r.totalScore}${r.passScore != null ? `｜及格线${r.passScore}｜${r.passed ? '合格' : '未合格'}` : ''}` : ''
      }｜用时${r.duration}秒`;
      const detailCount = Array.isArray(r.details) ? r.details.length : 0;
      return `
        <div class="record-item" data-record-id="${escHtml(r.id)}">
          <div class="review-card-head">
            <div>
              <b>${escHtml(r.name || r.mode)}｜${escHtml(r.bankName)}｜${escHtml(formatTime(r.date))}</b>
              <p class="muted" style="margin:4px 0 0">${escHtml(summary)}</p>
            </div>
            <div class="row-actions">
              ${detailCount > 0 ? `<button type="button" class="ghost mini-btn" data-rec-open-detail="${escHtml(r.id)}">查看全部作答明细（${detailCount}）</button>` : ''}
              <button type="button" class="ghost danger mini-btn" data-rec-delete="${escHtml(r.id)}">删除</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    $$('[data-rec-open-detail]', list).forEach(btn => {
      btn.onclick = () => {
        const rec = (state.records || []).find(r => r && r.id === btn.dataset.recOpenDetail);
        if (rec) openRecordDetailModal(rec);
      };
    });
    $$('[data-rec-delete]', list).forEach(btn => {
      btn.onclick = () => {
        const rid = btn.dataset.recDelete;
        if (!confirm('确定删除这条学习记录？')) return;
        if (deleteRecordById(state, rid)) {
          host.saveSilent();
          host.renderStats();
          const card = list.querySelector(`[data-record-id="${CSS.escape(rid)}"]`);
          if (card) card.remove();
          if (!list.children.length) list.innerHTML = '<p class="muted">暂无练习或考试记录。</p>';
          host.toast('已删除该条学习记录。', 'ok');
        }
      };
    });
  }

  // =========================================================================
  // 3. 生命周期钩子（切换视图自动清空五页搜索词）
  // =========================================================================

  function clearFivePageSearchQueries(keepViewId = '') {
    if (keepViewId !== 'notebook') ui.notebookQuery = '';
    if (keepViewId !== 'wrongbook') ui.wrongQuery = '';
    if (keepViewId !== 'favorites') ui.favQuery = '';
    if (keepViewId !== 'banks') {
      ui.banksQuery = '';
      ui.bankDetailQuery = '';
    }
    if (typeof document === 'undefined') return;
    const inputs = [
      ['notebook', '#notebook-search-input-p4'],
      ['wrongbook', '#wrongbook-search-input-p4'],
      ['favorites', '#favorites-search-input-p4'],
      ['banks', '#banks-search-input-p4'],
      ['banks', '#bank-detail-search-input-p4']
    ];
    inputs.forEach(([view, sel]) => {
      if (keepViewId !== view) {
        const el = $(sel);
        if (el) el.value = '';
      }
    });
  }

  function onViewChange(viewId) {
    if (!host) return;
    clearFivePageSearchQueries(viewId);
    if (viewId === 'notebook') renderNotebookView();
    else if (viewId === 'wrongbook') renderWrongBookView();
    else if (viewId === 'favorites') renderFavoritesView();
    else if (viewId === 'search') renderSearchView();
    else if (viewId === 'banks') {
      ensureBanksManageWidgets();
      renderBankDetailPanel();
    } else if (viewId === 'records') {
      renderRecordsView();
    }
    updateBadges();
  }

  function onRenderAll() {
    if (!host) return;
    updateBadges();
    ensureBanksManageWidgets();
    renderBankDetailPanel();
    renderWrongBookView();
    renderFavoritesView();
    renderNotebookView();
    renderRecordsView();
    if (document.querySelector('#search.view.active')) {
      renderSearchView();
    }
  }

  function attach(bridgeHost) {
    host = bridgeHost;
    const state = host.getState();
    ensureListScope(state, 'wrongBookScope');
    ensureListScope(state, 'favoriteScope');
    updateBadges();
  }

  const MisakaWebLists = {
    CHUNK_SIZE,
    TYPE_TABS,
    // 纯逻辑 API（Node 回归直测）
    ensureListScope,
    setListScope,
    listScopeLabel,
    getBankGroupsWithCounts,
    getNotebookRows,
    completePendingNote,
    filterWrongList,
    mutateWrongMastered,
    removeWrongEntry,
    filterFavoriteList,
    removeFavoriteEntry,
    filterBanksList,
    moveBanksToGroup,
    renameBankGroup,
    dissolveBankGroup,
    getSlashedForBank,
    restoreSlashedQuestions,
    filterBankDetailQuestions,
    searchCrossBanks,
    deleteRecordById,
    // DOM 挂载 API
    attach,
    onRenderAll,
    onViewChange,
    clearFivePageSearchQueries,
    updateBadges,
    renderNotebookView,
    renderWrongBookView,
    renderFavoritesView,
    ensureBanksManageWidgets,
    renderBankDetailPanel,
    renderSearchView,
    renderRecordsView
  };

  globalObj.MisakaWebLists = MisakaWebLists;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebLists;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
