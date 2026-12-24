(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Adapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);
  const Storage = globalObj.MisakaWebStorage || (typeof require === 'function' ? require('./web-storage.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebSession] MisakaCore is required before web-practice-exam-p3.js');
  }
  if (!Adapter) {
    throw new Error('[MisakaWebSession] MisakaStateAdapter is required before web-practice-exam-p3.js');
  }

  const Models = Core.load('domain/Models');
  const OptionShuffle = Core.load('state/OptionShuffle');
  const PracticeData = Core.load('state/PracticeData');
  const PracticeRetention = Core.load('state/PracticeRetention');
  const DiagnosticsMod = Core.load('state/Diagnostics');

  function diagRecord(event, result = '完成', a = 0, b = 0, rev = '') {
    try {
      const tag = rev ? DiagnosticsMod.revisionTag(String(rev)) : 0;
      DiagnosticsMod.diagnostics.record(event, result, Math.max(0, Math.floor(Number(a) || 0)), Math.max(0, Math.floor(Number(b) || 0)), null, tag);
    } catch (_) {}
  }
  const AnswerJudge = Core.load('state/AnswerJudge');
  const JudgeAnswer = Core.load('importer/model/JudgeAnswer');
  const QuestionSplitLayout = Core.load('pages/common/QuestionSplitLayout');
  const PendingNotes = Core.load('state/PendingNotes');

  const DUAL_PANE_MEDIA_QUERY = '(min-width: 720px) and (orientation: landscape), (min-width: 960px)';
  const MAX_SAVED_PRACTICES = PracticeRetention.MAX_SAVED_PRACTICES;
  let minObservedActiveAt = 0;
  let practiceViewActive = false;

  function observeActiveAt(ts) {
    const n = Number(ts);
    if (Number.isFinite(n) && n > minObservedActiveAt) {
      minObservedActiveAt = Math.floor(n);
    }
  }

  function resetObservedActiveAt() {
    minObservedActiveAt = 0;
  }

  function readSessionLastActiveAt(session) {
    if (!session || typeof session !== 'object') return 0;
    const active = Number(session.lastActiveAt);
    if (Number.isFinite(active) && active > 0) return Math.floor(active);
    const started = Number(session.startedAt);
    if (Number.isFinite(started) && started > 0) return Math.floor(started);
    return 0;
  }

  function nextActiveAt(session, nowMs = Date.now()) {
    const base = Math.max(0, Math.floor(Number(nowMs) || Date.now()));
    const prev = readSessionLastActiveAt(session);
    const next = Math.max(base, prev + 1, minObservedActiveAt + 1);
    if (next > minObservedActiveAt) minObservedActiveAt = next;
    return next;
  }

  function isPracticeViewActive() {
    return practiceViewActive;
  }

  function setPracticeViewActive(active) {
    practiceViewActive = !!active;
  }

  const DEFAULT_PRACTICE_PREFS = Object.freeze({
    instantMode: true,
    batchSize: 5,
    reciteMode: false,
    slashEnabled: false,
    shuffleOptions: false,
    examShuffleOptions: false,
    autoNextOnCorrect: false,
    batchAutoNext: false
  });

  const DEFAULT_EXAM_CONFIG = Object.freeze({
    name: '模拟考试',
    count: 50,
    minutes: 60,
    passScore: 60,
    scoreSingle: 1,
    scoreMultiple: 2,
    scoreJudge: 1,
    scoreBlank: 1,
    scoreShort: 5,
    type: 'all',
    order: 'random',
    shuffleOptions: false
  });

  // =========================================================================
  // 1. 纯逻辑与持久化状态辅助（Node 可直接测）
  // =========================================================================

  function cloneJson(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function makeSessionSeed() {
    return Math.floor(Math.random() * 0xFFFFFFFFFFFF);
  }

  function ensurePrefs(state) {
    Adapter.ensureExtendedState(state);
    const raw = state.settings.practicePrefs && typeof state.settings.practicePrefs === 'object'
      ? state.settings.practicePrefs
      : {};
    const batchRaw = Number(raw.batchSize);
    const prefs = {
      instantMode: raw.instantMode === undefined ? DEFAULT_PRACTICE_PREFS.instantMode : !!raw.instantMode,
      batchSize: Number.isFinite(batchRaw) && batchRaw >= 1 ? Math.min(50, Math.floor(batchRaw)) : DEFAULT_PRACTICE_PREFS.batchSize,
      reciteMode: !!raw.reciteMode,
      slashEnabled: !!raw.slashEnabled,
      shuffleOptions: !!raw.shuffleOptions,
      examShuffleOptions: !!raw.examShuffleOptions,
      autoNextOnCorrect: !!raw.autoNextOnCorrect,
      batchAutoNext: !!raw.batchAutoNext
    };
    state.settings.practicePrefs = prefs;
    return prefs;
  }

  function updatePracticePrefs(state, patch) {
    const cur = ensurePrefs(state);
    const next = { ...cur, ...(patch || {}) };
    state.settings.practicePrefs = next;
    return ensurePrefs(state);
  }

  function ensureExamConfig(state) {
    Adapter.ensureExtendedState(state);
    const raw = state.settings.examConfig && typeof state.settings.examConfig === 'object'
      ? state.settings.examConfig
      : {};
    const prefs = ensurePrefs(state);
    const cfg = {
      name: String(raw.name || DEFAULT_EXAM_CONFIG.name),
      count: Math.max(1, Number(raw.count) || DEFAULT_EXAM_CONFIG.count),
      minutes: Math.max(0, Number.isFinite(Number(raw.minutes)) ? Number(raw.minutes) : DEFAULT_EXAM_CONFIG.minutes),
      passScore: Math.max(0, Number.isFinite(Number(raw.passScore)) ? Number(raw.passScore) : DEFAULT_EXAM_CONFIG.passScore),
      scoreSingle: Math.max(0, Number.isFinite(Number(raw.scoreSingle)) ? Number(raw.scoreSingle) : DEFAULT_EXAM_CONFIG.scoreSingle),
      scoreMultiple: Math.max(0, Number.isFinite(Number(raw.scoreMultiple)) ? Number(raw.scoreMultiple) : DEFAULT_EXAM_CONFIG.scoreMultiple),
      scoreJudge: Math.max(0, Number.isFinite(Number(raw.scoreJudge)) ? Number(raw.scoreJudge) : DEFAULT_EXAM_CONFIG.scoreJudge),
      scoreBlank: Math.max(0, Number.isFinite(Number(raw.scoreBlank)) ? Number(raw.scoreBlank) : DEFAULT_EXAM_CONFIG.scoreBlank),
      scoreShort: Math.max(0, Number.isFinite(Number(raw.scoreShort)) ? Number(raw.scoreShort) : DEFAULT_EXAM_CONFIG.scoreShort),
      type: String(raw.type || DEFAULT_EXAM_CONFIG.type),
      order: raw.order === 'sequence' ? 'sequence' : 'random',
      shuffleOptions: raw.shuffleOptions !== undefined ? !!raw.shuffleOptions : !!prefs.examShuffleOptions
    };
    state.settings.examConfig = cfg;
    return cfg;
  }

  function getSavedSheetRatio(state) {
    if (!state || !state.settings || typeof state.settings !== 'object') return -1;
    const raw = state.settings.questionSheetRatio;
    if (raw === 0) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 && n <= 0.5 ? n : -1;
  }

  function saveSheetRatio(state, width, containerWidth) {
    Adapter.ensureExtendedState(state);
    if (width <= 0 || containerWidth <= 0) {
      state.settings.questionSheetRatio = 0;
      return 0;
    }
    const ratio = Number(Math.min(0.5, Math.max(0.05, width / containerWidth)).toFixed(4));
    state.settings.questionSheetRatio = ratio;
    return ratio;
  }

  function isSlashed(state, bankId, questionId) {
    if (!state || !Array.isArray(state.slashedQuestions)) return false;
    const b = String(bankId || '').trim();
    const q = String(questionId || '').trim();
    if (!b || !q) return false;
    return state.slashedQuestions.some(item => item && item.bankId === b && item.questionKey === q);
  }

  function addSlashed(state, bankId, questionId, ts = Date.now()) {
    Adapter.ensureExtendedState(state);
    const b = String(bankId || '').trim();
    const q = String(questionId || '').trim();
    if (!b || !q) return false;
    const idx = state.slashedQuestions.findIndex(item => item.bankId === b && item.questionKey === q);
    if (idx >= 0) {
      state.slashedQuestions[idx].slashedAt = ts;
      return false;
    }
    state.slashedQuestions.push({ bankId: b, questionKey: q, slashedAt: ts });
    return true;
  }

  function filterPracticeItemsForSlashed(state, items) {
    if (!Array.isArray(items)) return [];
    return items.filter(item => {
      const bid = item && item.bankId ? item.bankId : '';
      const q = item && item.question ? item.question : item;
      return !isSlashed(state, bid, q && q.id);
    });
  }

  function hasPendingNote(state, bankId, questionId) {
    if (!state || !Array.isArray(state.pendingNotes)) return false;
    const b = String(bankId || '').trim();
    const q = String(questionId || '').trim();
    return state.pendingNotes.some(n => n && n.bankId === b && n.questionId === q);
  }

  function togglePendingNote(state, bankId, questionId, ts = Date.now()) {
    Adapter.ensureExtendedState(state);
    const b = String(bankId || '').trim();
    const q = String(questionId || '').trim();
    if (!b || !q) return false;
    const exists = hasPendingNote(state, b, q);
    if (exists) {
      state.pendingNotes = state.pendingNotes.filter(n => !(n.bankId === b && n.questionId === q));
      return false;
    }
    const entry = PendingNotes.parsePendingNote({ bankId: b, questionId: q, addedAt: Math.floor(ts) });
    if (entry) {
      state.pendingNotes.push({ bankId: entry.bankId, questionId: entry.questionId, addedAt: entry.addedAt });
    }
    return true;
  }

  function getDisplayOptions(webQ, shuffleEnabled, sessionSeed, sessionKey) {
    const hq = Adapter.webQuestionToHarmony(webQ);
    return OptionShuffle.practiceDisplayOptions(hq, !!shuffleEnabled, Number(sessionSeed || 0), String(sessionKey || ''));
  }

  function mapAnswersForDisplay(webQ, rawKeys, displayOpts) {
    const list = Array.isArray(rawKeys) ? rawKeys.map(x => String(x ?? '').trim()).filter(Boolean) : [];
    if (!list.length) return [];
    const type = String(webQ && webQ.type || 'single').toLowerCase();
    if (type === 'blank' || type === 'short') {
      return list;
    }
    let normalizedKeys = list;
    if (type === 'judge') {
      const hq = Adapter.webQuestionToHarmony(webQ);
      normalizedKeys = list.map(token => {
        const opt = JudgeAnswer.resolveJudgeOption([token], hq.options);
        return opt ? opt.key : token;
      });
    }
    return OptionShuffle.practiceAnswersForDisplay(normalizedKeys, displayOpts || []);
  }

  function isObjectiveDisplayType(type) {
    const t = String(type || '').toLowerCase();
    return t === 'single' || t === 'multiple' || t === 'multi' || t === 'judge';
  }

  function computeSessionAccuracy(session) {
    const map = session && session.submittedMap && typeof session.submittedMap === 'object'
      ? session.submittedMap
      : {};
    let autoScoredCount = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let totalSubmitted = 0;
    for (const key of Object.keys(map)) {
      const rec = map[key];
      if (!rec || rec.revealed) continue;
      totalSubmitted++;
      if (rec.autoScored === true) {
        autoScoredCount++;
        if (rec.correct) correctCount++;
        else wrongCount++;
      }
    }
    if (autoScoredCount === 0) {
      return {
        autoScoredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        totalSubmitted,
        percent: null,
        label: '—'
      };
    }
    const percent = Math.floor((correctCount * 100) / autoScoredCount);
    return {
      autoScoredCount,
      correctCount,
      wrongCount,
      totalSubmitted,
      percent,
      label: `${percent}%`
    };
  }

  function getBatchBounds(session, idx = null) {
    const total = session && Array.isArray(session.questions) ? session.questions.length : 0;
    const size = Math.max(1, Number(session && session.batchSize) || 5);
    const cur = idx === null ? Number(session && session.currentIndex || 0) : Number(idx);
    const start = Math.floor(Math.max(0, cur) / size) * size;
    const end = Math.min(total, start + size);
    return { start, end, size };
  }

  function isBatchGroupSubmitted(session, groupStart) {
    if (!session || session.instantMode) return false;
    if (session.submittedGroups && session.submittedGroups[String(groupStart)] === true) return true;
    const { start, end } = getBatchBounds(session, groupStart);
    if (end <= start) return false;
    for (let i = start; i < end; i++) {
      const key = session.keys[i];
      if (!session.submittedMap || !session.submittedMap[key]) return false;
    }
    return true;
  }

  function createPracticeSession(options) {
    const items = Array.isArray(options && options.items) ? options.items : [];
    const keys = [];
    const banks = {};
    const questions = [];
    items.forEach((item, idx) => {
      const q = item && item.question ? item.question : item;
      const bid = String((item && item.bankId) || options.scopeValue || '');
      const key = String((item && item.sessionKey) || `${bid}#${q && q.id || idx}`);
      keys.push(key);
      banks[key] = bid;
      questions.push(cloneJson(q));
    });
    const prefs = options && options.prefs ? options.prefs : DEFAULT_PRACTICE_PREFS;
    const instantMode = options.instantMode !== undefined ? !!options.instantMode : !!prefs.instantMode;
    const batchSize = Math.max(1, Math.min(50, Number(options.batchSize || prefs.batchSize || 5)));
    const reciteMode = options.reciteMode !== undefined ? !!options.reciteMode : !!prefs.reciteMode;
    const shuffleEnabled = options.shuffleEnabled !== undefined ? !!options.shuffleEnabled : !!prefs.shuffleOptions;

    const nowTs = Date.now();
    return {
      version: 1,
      sessionId: PracticeData.newPracticeId(),
      revision: PracticeData.newPracticeId(),
      title: String(options.title || '刷题练习'),
      scopeType: String(options.scopeType || 'BANK').toUpperCase() === 'GROUP' ? 'GROUP' : 'BANK',
      scopeValue: String(options.scopeValue || ''),
      reciteMode,
      instantMode,
      batchSize,
      shuffleEnabled,
      sessionSeed: Number.isFinite(Number(options.sessionSeed)) ? Number(options.sessionSeed) : makeSessionSeed(),
      currentIndex: 0,
      startedAt: nowTs,
      lastActiveAt: nextActiveAt(null, nowTs),
      isCurrent: true,
      elapsedMs: 0,
      keys,
      banks,
      questions,
      draftAnswers: {},
      submittedMap: {},
      submittedGroups: {},
      order: String(options.order || 'sequence'),
      startMode: String(options.startMode || 'from_start'),
      startIndex: Number(options.startIndex || 0),
      progressKey: String(options.progressKey || ''),
      baseItemKeys: Array.isArray(options.baseItemKeys) ? options.baseItemKeys.slice() : []
    };
  }

  function touchSession(session, nowMs = Date.now(), opts = {}) {
    if (!session) return;
    session.revision = PracticeData.newPracticeId();
    if (!opts || !opts.preserveActiveAt) {
      session.lastActiveAt = nextActiveAt(session, nowMs);
    }
    if (session.startedAt && nowMs >= session.startedAt) {
      session.elapsedMs = (Number(session.elapsedMs) || 0) + (nowMs - session.startedAt);
    }
    session.startedAt = nowMs;
  }

  function sessionHasSubmittedAnswer(session) {
    if (!session || typeof session !== 'object' || !session.submittedMap || typeof session.submittedMap !== 'object') {
      return false;
    }
    for (const k of Object.keys(session.submittedMap)) {
      const entry = session.submittedMap[k];
      if (!entry || typeof entry !== 'object') continue;
      if (Array.isArray(entry.userAnswer) && entry.userAnswer.some(v => typeof v === 'string' && v.trim().length > 0)) {
        return true;
      }
      if (Array.isArray(entry.userBlankAnswers) && entry.userBlankAnswers.some(v => typeof v === 'string' && v.trim().length > 0)) {
        return true;
      }
    }
    return false;
  }

  function isValidWebPracticeSession(session, validBankIds = null) {
    if (!session || typeof session !== 'object') return false;
    if (!String(session.sessionId || '').trim()) return false;
    if (!Array.isArray(session.questions) || !Array.isArray(session.keys)) return false;
    if (session.questions.length === 0 || session.questions.length !== session.keys.length) return false;
    const idx = Number(session.currentIndex || 0);
    if (!Number.isSafeInteger(idx) || idx < 0 || idx >= session.keys.length) return false;
    if (validBankIds instanceof Set && session.banks && typeof session.banks === 'object') {
      for (const k of Object.keys(session.banks)) {
        const bid = session.banks[k];
        if (typeof bid === 'string' && bid.length > 0 && !validBankIds.has(bid)) return false;
      }
    }
    return true;
  }

  function compareWebSessionsDesc(a, b) {
    const diff = readSessionLastActiveAt(b) - readSessionLastActiveAt(a);
    if (diff !== 0) return diff;
    const idA = String(a && a.sessionId || '');
    const idB = String(b && b.sessionId || '');
    return idA < idB ? -1 : (idA > idB ? 1 : 0);
  }

  function normalizeSavedPractices(state, activeSessionId = '', limit = MAX_SAVED_PRACTICES) {
    Adapter.ensureExtendedState(state);
    const completed = new Set(Array.isArray(state.completedPracticeIds) ? state.completedPracticeIds : []);
    const validBankIds = Array.isArray(state.banks) && state.banks.length > 0
      ? new Set(state.banks.map(b => b && b.id).filter(Boolean))
      : null;
    const byId = new Map();
    const candidates = Array.isArray(state.savedPractices) ? state.savedPractices : [];
    for (const snap of candidates) {
      if (!isValidWebPracticeSession(snap, validBankIds)) continue;
      const sid = String(snap.sessionId);
      if (sid === activeSessionId || completed.has(sid)) continue;
      const prev = byId.get(sid);
      if (!prev || readSessionLastActiveAt(snap) > readSessionLastActiveAt(prev)) {
        byId.set(sid, snap);
      }
    }
    const eligible = [];
    const unqualified = [];
    for (const snap of byId.values()) {
      if (!sessionHasSubmittedAnswer(snap)) {
        unqualified.push(snap);
        continue;
      }
      eligible.push(snap);
    }
    eligible.sort(compareWebSessionsDesc);
    const safeLimit = Math.max(0, Math.floor(Number(limit) || 0));
    const saved = [];
    const evicted = [];
    for (let i = 0; i < eligible.length; i++) {
      const snap = eligible[i];
      if (i < safeLimit) {
        snap.isCurrent = false;
        if (!snap.lastActiveAt) snap.lastActiveAt = readSessionLastActiveAt(snap);
        saved.push(snap);
      } else {
        evicted.push(snap);
      }
    }
    state.savedPractices = saved;
    return { saved, evicted, unqualified };
  }

  function replayWrongEntry(beforeEntry, bankId, questionId, correct, userAnswer, nowMs = Date.now()) {
    if (!bankId || !questionId) return null;
    const ts = Math.floor(Number(nowMs) || Date.now());
    const iso = new Date(ts).toISOString();
    const nextReviewIso = (level) => {
      const days = [1, 1, 3, 7, 14, 30, 60][Math.max(0, Math.min(6, Number(level || 0)))] || 1;
      return new Date(ts + days * 86400000).toISOString();
    };
    const hasBefore = beforeEntry && beforeEntry !== false && typeof beforeEntry === 'object';
    if (!correct) {
      const entry = hasBefore ? cloneJson(beforeEntry) : {
        id: questionId,
        wrongCount: 0,
        rightCount: 0,
        reviewRightCount: 0,
        streakCorrectCount: 0,
        lastWrongAt: '',
        lastCorrectAt: '',
        lastReviewedAt: '',
        nextReviewAt: '',
        reviewLevel: 0,
        lastAnswer: [],
        source: 'web',
        timestamp: 0,
        status: '未掌握'
      };
      entry.wrongCount = Number(entry.wrongCount || 0) + 1;
      entry.rightCount = 0;
      entry.reviewRightCount = 0;
      entry.streakCorrectCount = 0;
      entry.reviewLevel = 0;
      entry.lastWrongAt = iso;
      entry.lastReviewedAt = iso;
      entry.nextReviewAt = nextReviewIso(0);
      entry.lastAnswer = Array.isArray(userAnswer) ? userAnswer.slice() : [];
      entry.timestamp = ts;
      entry.source = 'web';
      entry.status = '未掌握';
      return entry;
    }
    if (!hasBefore) return null;
    const entry = cloneJson(beforeEntry);
    entry.rightCount = Number(entry.rightCount || 0) + 1;
    entry.reviewRightCount = Number(entry.reviewRightCount || 0) + 1;
    entry.streakCorrectCount = Number(entry.streakCorrectCount || 0) + 1;
    const mastered = entry.streakCorrectCount >= 2;
    entry.reviewLevel = mastered
      ? Math.max(2, Number(entry.reviewLevel || 0) + 1)
      : Math.max(1, Number(entry.reviewLevel || 0));
    entry.lastCorrectAt = iso;
    entry.lastReviewedAt = iso;
    entry.nextReviewAt = nextReviewIso(entry.reviewLevel);
    entry.timestamp = ts;
    entry.status = mastered ? '已掌握' : '复习中';
    return entry;
  }

  function canonicalWrongEntry(entry) {
    if (!entry || entry === false || typeof entry !== 'object') return null;
    return {
      id: String(entry.id || ''),
      wrongCount: Number(entry.wrongCount || 0),
      rightCount: Number(entry.rightCount || 0),
      reviewRightCount: Number(entry.reviewRightCount || 0),
      streakCorrectCount: Number(entry.streakCorrectCount || 0),
      reviewLevel: Number(entry.reviewLevel || 0),
      lastAnswer: Array.isArray(entry.lastAnswer) ? entry.lastAnswer.slice() : [],
      timestamp: Number(entry.timestamp || 0),
      status: String(entry.status || '未掌握')
    };
  }

  function findWrongEntry(state, bankId, questionId) {
    if (!state || !state.wrongBook || !bankId || !questionId) return { list: [], index: -1, entry: null };
    const list = Array.isArray(state.wrongBook[bankId]) ? state.wrongBook[bankId] : [];
    const index = list.findIndex(x => x && x.id === questionId);
    return { list, index, entry: index >= 0 ? list[index] : null };
  }

  function writeWrongEntry(state, bankId, questionId, nextEntry) {
    if (!state || !bankId || !questionId) return;
    state.wrongBook = state.wrongBook && typeof state.wrongBook === 'object' ? state.wrongBook : {};
    const list = Array.isArray(state.wrongBook[bankId]) ? state.wrongBook[bankId] : [];
    const index = list.findIndex(x => x && x.id === questionId);
    if (!nextEntry) {
      if (index >= 0) list.splice(index, 1);
    } else if (index >= 0) {
      list[index] = nextEntry;
    } else {
      list.push(nextEntry);
    }
    state.wrongBook[bankId] = list;
  }

  function applyWrongBookSideEffect(state, bankId, questionId, correct, userAnswer, nowMs = Date.now()) {
    if (!state || !bankId || !questionId) return;
    const { entry } = findWrongEntry(state, bankId, questionId);
    const next = replayWrongEntry(entry, bankId, questionId, correct, userAnswer, nowMs);
    writeWrongEntry(state, bankId, questionId, next);
  }

  function isEditingAnswer(session, index = null) {
    if (!session || !session.instantMode || session.reciteMode || !Array.isArray(session.keys)) return false;
    const idx = index === null ? Number(session.currentIndex || 0) : Number(index);
    const key = session.keys[idx];
    const sub = key && session.submittedMap ? session.submittedMap[key] : null;
    return !!(sub && sub.practiceEdit && Array.isArray(sub.practiceEdit.draft));
  }

  function getAnswerEditError(state, session, index = null) {
    if (!session || !Array.isArray(session.keys)) return '旧版练习缺少判题记录，无法修改答案';
    const idx = index === null ? Number(session.currentIndex || 0) : Number(index);
    const key = session.keys[idx];
    const q = session.questions && session.questions[idx];
    const saved = key && session.submittedMap ? session.submittedMap[key] : null;
    const bankId = (session.banks && session.banks[key]) || '';
    if (!session.instantMode || session.reciteMode || !saved || saved.revealed || !saved.practiceEdit || !q || !bankId) {
      return '旧版练习缺少判题记录，无法修改答案';
    }
    const edit = saved.practiceEdit;
    if (typeof edit.submittedAt !== 'number' || !Number.isFinite(edit.submittedAt) || edit.submittedAt <= 0) {
      return '旧版练习缺少判题记录，无法修改答案';
    }
    if (!saved.autoScored && !saved.selfGraded) {
      return '';
    }
    const expected = replayWrongEntry(edit.before, bankId, q.id, saved.correct, saved.userAnswer, edit.submittedAt);
    const actual = findWrongEntry(state, bankId, q.id).entry;
    if (JSON.stringify(canonicalWrongEntry(expected)) !== JSON.stringify(canonicalWrongEntry(actual))) {
      return '该题的错题记录已更新，无法修改答案';
    }
    return '';
  }

  function beginAnswerEdit(state, session, index = null, nowMs = Date.now()) {
    const idx = index === null ? Number(session && session.currentIndex || 0) : Number(index);
    const error = getAnswerEditError(state, session, idx);
    if (error) return { ok: false, error };
    const key = session.keys[idx];
    const saved = session.submittedMap[key];
    if (!Array.isArray(saved.practiceEdit.draft)) {
      saved.practiceEdit.draft = Array.isArray(saved.userAnswer) ? saved.userAnswer.slice() : [];
      touchSession(session, nowMs);
      diagRecord('修改答案', '完成', idx + 1, Object.keys(session.submittedMap || {}).length, session.revision);
    }
    return { ok: true, error: '', draft: saved.practiceEdit.draft.slice() };
  }

  function updateAnswerEditDraft(session, index, chosen, nowMs = Date.now()) {
    if (!isEditingAnswer(session, index)) return false;
    const key = session.keys[index];
    const saved = session.submittedMap[key];
    saved.practiceEdit.draft = Array.isArray(chosen) ? chosen.slice() : [];
    touchSession(session, nowMs);
    diagRecord('保存草稿', '完成', index + 1, Object.keys(session.submittedMap || {}).length, session.revision);
    return true;
  }

  function cancelAnswerEdit(session, index = null, nowMs = Date.now()) {
    const idx = index === null ? Number(session && session.currentIndex || 0) : Number(index);
    if (!isEditingAnswer(session, idx)) return false;
    const key = session.keys[idx];
    const saved = session.submittedMap[key];
    saved.practiceEdit.draft = null;
    touchSession(session, nowMs);
    diagRecord('取消修改', '完成', idx + 1, Object.keys(session.submittedMap || {}).length, session.revision);
    return true;
  }

  function setDraftAnswer(session, index, chosen) {
    if (!session || !Array.isArray(session.keys)) return false;
    const key = session.keys[index];
    if (!key) return false;
    session.draftAnswers = session.draftAnswers || {};
    session.draftAnswers[key] = Array.isArray(chosen) ? chosen.slice() : [];
    touchSession(session);
    return true;
  }

  function submitInstantQuestion(state, session, index, chosen, options = {}) {
    if (!session || !session.keys || !session.questions[index]) return null;
    const key = session.keys[index];
    const q = session.questions[index];
    const bankId = session.banks[key] || '';
    const reveal = !!options.reveal;
    const userAnswer = Array.isArray(chosen) ? chosen.slice() : [];

    session.draftAnswers = session.draftAnswers || {};
    session.draftAnswers[key] = userAnswer.slice();
    session.submittedMap = session.submittedMap || {};

    if (reveal) {
      if (!session.submittedMap[key]) {
        session.submittedMap[key] = {
          userAnswer,
          correct: false,
          autoScored: false,
          revealed: true
        };
        touchSession(session);
      }
      return {
        alreadySubmitted: false,
        entry: session.submittedMap[key],
        shouldScheduleAutoNext: false
      };
    }

    const existing = session.submittedMap[key];
    const editing = !!(existing && existing.practiceEdit && Array.isArray(existing.practiceEdit.draft));
    if (existing && !existing.revealed && !editing) {
      return {
        alreadySubmitted: true,
        entry: existing,
        shouldScheduleAutoNext: false
      };
    }

    const nowMs = Math.floor(Number(options.nowMs) || Date.now());
    if (editing) {
      const editErr = getAnswerEditError(state, session, index);
      if (editErr) {
        return {
          alreadySubmitted: true,
          error: editErr,
          entry: existing,
          shouldScheduleAutoNext: false
        };
      }
    }

    const evalRes = Adapter.evaluateWebQuestion(q, userAnswer, q.answer);
    const prevWrong = findWrongEntry(state, bankId, q.id).entry;
    const practiceEdit = editing
      ? {
          before: existing.practiceEdit.before,
          submittedAt: nowMs,
          draft: null
        }
      : {
          before: prevWrong ? cloneJson(prevWrong) : false,
          submittedAt: nowMs,
          draft: null
        };
    const entry = {
      questionId: q.id,
      sourceBankId: bankId,
      userAnswer: Array.isArray(evalRes.userAnswer) ? evalRes.userAnswer.slice() : userAnswer,
      correct: !!evalRes.correct,
      autoScored: !!evalRes.autoScored,
      revealed: false,
      practiceEdit: session.instantMode && !session.reciteMode ? practiceEdit : undefined
    };
    session.submittedMap[key] = entry;
    if (!session.reciteMode && entry.autoScored) {
      const nextWrong = replayWrongEntry(practiceEdit.before, bankId, q.id, entry.correct, entry.userAnswer, nowMs);
      writeWrongEntry(state, bankId, q.id, nextWrong);
    }
    touchSession(session, nowMs);
    diagRecord('提交答案', '完成', index + 1, Object.keys(session.submittedMap || {}).length, session.revision);
    const prefs = ensurePrefs(state);
    const shouldScheduleAutoNext = !!(
      !editing &&
      session.instantMode &&
      !session.reciteMode &&
      prefs.autoNextOnCorrect &&
      entry.autoScored &&
      entry.correct &&
      index < session.questions.length - 1
    );
    return {
      alreadySubmitted: false,
      edited: editing,
      entry,
      shouldScheduleAutoNext
    };
  }

  function submitSubjectiveSelfGrade(state, session, index, chosen, ok, nowMs = Date.now()) {
    if (!session || !session.keys || !session.questions[index]) return null;
    const key = session.keys[index];
    const q = session.questions[index];
    const bankId = session.banks[key] || '';
    const userAnswer = Array.isArray(chosen) ? chosen.slice() : [];
    session.draftAnswers = session.draftAnswers || {};
    session.draftAnswers[key] = userAnswer.slice();
    session.submittedMap = session.submittedMap || {};
    const existing = session.submittedMap[key];
    const editing = !!(existing && existing.practiceEdit && Array.isArray(existing.practiceEdit.draft));
    const ts = Math.floor(Number(nowMs) || Date.now());
    const prevWrong = findWrongEntry(state, bankId, q.id).entry;
    const practiceEdit = editing
      ? { before: existing.practiceEdit.before, submittedAt: ts, draft: null }
      : { before: prevWrong ? cloneJson(prevWrong) : false, submittedAt: ts, draft: null };
    const entry = {
      questionId: q.id,
      sourceBankId: bankId,
      userAnswer,
      correct: !!ok,
      autoScored: false,
      revealed: false,
      selfGraded: true,
      practiceEdit: session.instantMode && !session.reciteMode ? practiceEdit : undefined
    };
    session.submittedMap[key] = entry;
    if (!session.reciteMode) {
      const nextWrong = replayWrongEntry(practiceEdit.before, bankId, q.id, !!ok, userAnswer, ts);
      writeWrongEntry(state, bankId, q.id, nextWrong);
    }
    touchSession(session, ts);
    return entry;
  }

  function submitBatchGroup(state, session, groupStartIndex = null) {
    if (!session || session.instantMode) return [];
    const { start, end } = getBatchBounds(session, groupStartIndex === null ? session.currentIndex : groupStartIndex);
    session.submittedMap = session.submittedMap || {};
    session.submittedGroups = session.submittedGroups || {};
    const results = [];
    for (let i = start; i < end; i++) {
      const key = session.keys[i];
      const q = session.questions[i];
      const bankId = session.banks[key] || '';
      if (session.submittedMap[key] && !session.submittedMap[key].revealed) {
        results.push({ index: i, key, entry: session.submittedMap[key] });
        continue;
      }
      const draft = Array.isArray(session.draftAnswers && session.draftAnswers[key])
        ? session.draftAnswers[key].slice()
        : [];
      const evalRes = Adapter.evaluateWebQuestion(q, draft, q.answer);
      const entry = {
        userAnswer: Array.isArray(evalRes.userAnswer) ? evalRes.userAnswer.slice() : draft,
        correct: !!evalRes.correct,
        autoScored: !!evalRes.autoScored,
        revealed: false
      };
      session.submittedMap[key] = entry;
      if (!session.reciteMode && entry.autoScored) {
        applyWrongBookSideEffect(state, bankId, q.id, entry.correct, entry.userAnswer);
      }
      results.push({ index: i, key, entry });
    }
    session.submittedGroups[String(start)] = true;
    touchSession(session);
    return results;
  }

  function slashCurrentQuestion(state, session, index = null) {
    if (!session || !Array.isArray(session.questions) || !session.questions.length) {
      return { slashed: false, empty: true };
    }
    const idx = index === null ? Number(session.currentIndex || 0) : Number(index);
    if (idx < 0 || idx >= session.questions.length) {
      return { slashed: false, empty: false };
    }
    const key = session.keys[idx];
    const q = session.questions[idx];
    const bankId = session.banks[key] || '';
    addSlashed(state, bankId, q.id, Date.now());

    session.keys.splice(idx, 1);
    session.questions.splice(idx, 1);
    if (session.banks) delete session.banks[key];
    if (session.draftAnswers) delete session.draftAnswers[key];
    if (session.submittedMap) delete session.submittedMap[key];

    if (session.questions.length === 0) {
      state.practiceSession = null;
      return { slashed: true, empty: true, bankId, questionId: q.id };
    }
    session.currentIndex = Math.min(idx, session.questions.length - 1);
    touchSession(session);
    return { slashed: true, empty: false, bankId, questionId: q.id, nextIndex: session.currentIndex };
  }

  function exitPracticeKeepSession(state, nowMs = Date.now()) {
    if (!state || !state.practiceSession) return null;
    touchSession(state.practiceSession, nowMs, { preserveActiveAt: true });
    return state.practiceSession;
  }

  function stashCurrentAndReplace(state, nextSession, nowMs = Date.now()) {
    Adapter.ensureExtendedState(state);
    const candidates = Array.isArray(state.savedPractices) ? state.savedPractices.slice() : [];
    const old = state.practiceSession;
    let stashedOld = false;
    if (old && (!nextSession || old.sessionId !== nextSession.sessionId)) {
      if (sessionHasSubmittedAnswer(old)) {
        old.isCurrent = false;
        old.revision = PracticeData.newPracticeId();
        if (!old.lastActiveAt) old.lastActiveAt = readSessionLastActiveAt(old) || nowMs;
        candidates.push(old);
        stashedOld = true;
      }
    }
    if (nextSession) {
      nextSession.isCurrent = true;
      nextSession.lastActiveAt = nextActiveAt(nextSession, nowMs);
      nextSession.revision = PracticeData.newPracticeId();
      nextSession.startedAt = nowMs;
    }
    state.practiceSession = nextSession || null;
    state.savedPractices = candidates;
    const activeId = nextSession ? String(nextSession.sessionId || '') : '';
    const retention = normalizeSavedPractices(state, activeId, MAX_SAVED_PRACTICES);
    state._lastRetentionInfo = { stashedOld, evictedCount: retention.evicted.length, unqualifiedCount: retention.unqualified.length };
    if (stashedOld) diagRecord('暂存练习', '完成', state.savedPractices.length);
    if (retention.evicted.length > 0) diagRecord('超限淘汰', '完成', retention.evicted.length);
    if (nextSession) diagRecord('开始练习', '完成', nextSession.questions.length, 0, nextSession.revision);
    return state.practiceSession;
  }

  function resumeSavedPracticeChecked(state, targetSessionId, nowMs = Date.now()) {
    Adapter.ensureExtendedState(state);
    const list = Array.isArray(state.savedPractices) ? state.savedPractices : [];
    const targetIdx = list.findIndex(s => s && s.sessionId === targetSessionId);
    if (targetIdx < 0) {
      return { ok: false, session: null, error: '该暂存练习已不存在或已被移除。' };
    }
    const target = list[targetIdx];
    const validBankIds = Array.isArray(state.banks) && state.banks.length > 0
      ? new Set(state.banks.map(b => b && b.id).filter(Boolean))
      : null;
    if (!isValidWebPracticeSession(target, validBankIds)) {
      state.savedPractices = list.filter((_, i) => i !== targetIdx);
      return { ok: false, session: null, error: '该暂存练习的题库已删除或快照已损坏，已自动移除。' };
    }
    const remaining = list.filter((_, i) => i !== targetIdx);
    const old = state.practiceSession;
    if (old && old.sessionId !== target.sessionId && sessionHasSubmittedAnswer(old)) {
      old.isCurrent = false;
      old.revision = PracticeData.newPracticeId();
      if (!old.lastActiveAt) old.lastActiveAt = readSessionLastActiveAt(old) || nowMs;
      remaining.push(old);
    }
    target.isCurrent = true;
    target.lastActiveAt = nextActiveAt(target, nowMs);
    target.revision = PracticeData.newPracticeId();
    target.startedAt = nowMs;
    state.practiceSession = target;
    state.savedPractices = remaining;
    normalizeSavedPractices(state, String(target.sessionId), MAX_SAVED_PRACTICES);
    return { ok: true, session: target, error: '' };
  }

  function switchSavedPractice(state, targetSessionId, nowMs = Date.now()) {
    const res = resumeSavedPracticeChecked(state, targetSessionId, nowMs);
    return res.ok ? res.session : null;
  }

  function removeSavedPractice(state, targetSessionId) {
    Adapter.ensureExtendedState(state);
    state.savedPractices = (state.savedPractices || []).filter(s => s && s.sessionId !== targetSessionId);
    return state.savedPractices;
  }

  function updateSequentialProgressFromSession(state, session) {
    if (!session || session.order !== 'sequence' || !session.progressKey || !Array.isArray(session.baseItemKeys) || !session.baseItemKeys.length) {
      return;
    }
    if (!['from_start', 'continue'].includes(session.startMode)) return;
    let nextKey = '';
    for (const key of session.keys) {
      const sub = session.submittedMap && session.submittedMap[key];
      if (!sub) {
        nextKey = key;
        break;
      }
    }
    let nextIndex = nextKey ? session.baseItemKeys.indexOf(nextKey) : -1;
    if (nextIndex < 0 && session.keys.length > 0) {
      const lastKey = session.keys[session.keys.length - 1];
      const lastIdx = session.baseItemKeys.indexOf(lastKey);
      nextIndex = lastIdx >= 0 ? lastIdx + 1 : Number(session.startIndex || 0) + session.keys.length;
    }
    state.settings = state.settings || {};
    state.settings.practiceProgressV58916 = state.settings.practiceProgressV58916 || {};
    if (nextIndex >= session.baseItemKeys.length || nextIndex < 0) {
      delete state.settings.practiceProgressV58916[session.progressKey];
    } else {
      state.settings.practiceProgressV58916[session.progressKey] = {
        nextSessionKey: session.baseItemKeys[nextIndex],
        nextIndex,
        updatedAt: new Date().toISOString(),
        scopeType: session.scopeType || 'BANK',
        scopeValue: session.scopeValue || ''
      };
    }
    if (session.scopeValue && nextIndex >= 0 && nextIndex < session.baseItemKeys.length) {
      state.practiceSequentialProgress = state.practiceSequentialProgress || {};
      const pKey = session.scopeType === 'GROUP' ? `GROUP:${session.scopeValue}` : `BANK:${session.scopeValue}`;
      state.practiceSequentialProgress[pKey] = nextIndex;
    }
  }

  function finishPracticeSettle(state, nowMs = Date.now()) {
    Adapter.ensureExtendedState(state);
    const session = state.practiceSession;
    if (!session) return null;

    touchSession(session, nowMs);
    const bankNameById = new Map((state.banks || []).map(b => [b.id, b.name || '']));
    const details = [];
    let answered = 0;
    let correct = 0;
    let wrong = 0;
    let autoScoredCount = 0;
    let autoCorrectCount = 0;

    for (let i = 0; i < session.keys.length; i++) {
      const key = session.keys[i];
      const sub = session.submittedMap && session.submittedMap[key];
      if (!sub || sub.revealed) continue;
      const q = session.questions[i];
      if (!q) continue;
      const bid = session.banks[key] || '';
      const values = Array.isArray(sub.userAnswer) ? sub.userAnswer.slice() : [];
      answered++;
      if (sub.correct) correct++;
      else wrong++;
      if (sub.autoScored === true) {
        autoScoredCount++;
        if (sub.correct) autoCorrectCount++;
      }
      const detail = {
        questionId: q.id,
        question: String(q.question || '').slice(0, 120),
        type: q.type,
        category: q.category || '',
        chosen: values,
        userAnswer: values.slice(),
        answer: Array.isArray(q.answer) ? q.answer.slice() : [],
        correct: !!sub.correct,
        score: sub.correct ? Number(q.score || 1) : 0,
        fullScore: Number(q.score || 1),
        time: new Date(nowMs).toISOString(),
        sourceBankId: bid,
        sourceBankName: bankNameById.get(bid) || '',
        nativeQuestion: cloneJson(q)
      };
      if (Array.isArray(q.blankAnswers) && q.blankAnswers.length > 0) {
        detail.blankAnswers = q.blankAnswers.map(g => Array.isArray(g) ? g.slice() : [String(g)]);
        detail.userBlankAnswers = values.slice();
      }
      details.push(detail);
    }

    const acc = autoScoredCount > 0
      ? Math.floor((autoCorrectCount * 100) / autoScoredCount)
      : (answered > 0 ? Math.floor((correct * 100) / answered) : 0);

    const record = details.length > 0 ? {
      id: `rec_practice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      mode: '练习',
      bankId: session.scopeType === 'GROUP' ? '' : (session.scopeValue || (session.banks[session.keys[0]] || '')),
      bankName: session.title || '刷题练习',
      scopeType: session.scopeType || 'BANK',
      scopeName: session.title || '刷题练习',
      total: session.questions.length,
      answered,
      correct,
      wrong,
      accuracy: acc,
      score: null,
      date: new Date(nowMs).toISOString(),
      duration: Math.max(0, Math.round((Number(session.elapsedMs) || 0) / 1000)),
      details
    } : null;

    if (record) {
      state.records.unshift(record);
    }
    if (session.sessionId && !state.completedPracticeIds.includes(session.sessionId)) {
      state.completedPracticeIds.push(session.sessionId);
    }
    updateSequentialProgressFromSession(state, session);
    state.practiceSession = null;

    return {
      sessionId: session.sessionId,
      record,
      answered,
      correct,
      wrong,
      accuracy: acc,
      total: session.questions.length,
      reciteMode: !!session.reciteMode
    };
  }

  function applyQuickEditToQuestion(state, session, index, patch) {
    if (!session || !session.questions || !session.questions[index]) return null;
    const key = session.keys[index];
    const bankId = session.banks[key] || '';
    const oldQ = session.questions[index];
    const nextType = String(patch.type || oldQ.type || 'single').toLowerCase();
    const hType = Models.parseQuestionType(nextType);

    const nextOptions = Array.isArray(patch.options)
      ? patch.options.map((o, idx) => ({
          key: String(o.key || String.fromCharCode(65 + idx)).trim().toUpperCase(),
          text: String(o.text || '').trim(),
          analysis: String(o.analysis || '').trim()
        })).filter(o => o.text)
      : (oldQ.options || []).map(o => ({ ...o }));

    const hOptions = nextOptions.map(o => new Models.Option(o.key, o.text, o.analysis));
    let nextAnswer;
    if (typeof patch.answerRaw === 'string') {
      if (isObjectiveDisplayType(nextType)) {
        nextAnswer = AnswerJudge.parseQuickEditAnswer(patch.answerRaw, hType, hOptions);
      } else {
        nextAnswer = patch.answerRaw.split(/\s*\|\|\s*/).map(s => s.trim()).filter(Boolean);
      }
    } else if (Array.isArray(patch.answer)) {
      nextAnswer = patch.answer.slice();
    } else {
      nextAnswer = Array.isArray(oldQ.answer) ? oldQ.answer.slice() : [];
    }

    const updated = {
      ...oldQ,
      type: nextType,
      question: patch.question !== undefined ? String(patch.question).trim() : oldQ.question,
      options: nextOptions,
      answer: nextAnswer,
      analysis: patch.analysis !== undefined ? String(patch.analysis).trim() : (oldQ.analysis || ''),
      category: patch.category !== undefined ? String(patch.category).trim() : (oldQ.category || '')
    };

    session.questions[index] = cloneJson(updated);
    const bank = (state.banks || []).find(b => b.id === bankId);
    if (bank && Array.isArray(bank.questions)) {
      const qIdx = bank.questions.findIndex(item => item && item.id === oldQ.id);
      if (qIdx >= 0) {
        bank.questions[qIdx] = cloneJson(updated);
        bank.updatedAt = new Date().toISOString();
      }
    }
    touchSession(session);
    return updated;
  }

  // 考试抽题始终使用全量题库，绝对不过滤已斩题（0.9.5 B1）
  function filterExamQuestions(bank, type = 'all', order = 'random', count = 50) {
    let qs = Array.isArray(bank && bank.questions) ? bank.questions.map(q => cloneJson(q)) : [];
    if (type && type !== 'all') {
      const t = type === 'multi' ? 'multiple' : type;
      qs = qs.filter(q => q.type === t);
    }
    if (order === 'random') {
      for (let i = qs.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = qs[i];
        qs[i] = qs[j];
        qs[j] = tmp;
      }
    }
    const n = Math.max(1, Number(count) || 50);
    return qs.slice(0, n);
  }

  function createExamSession(bank, config) {
    const cfg = { ...DEFAULT_EXAM_CONFIG, ...(config || {}) };
    const items = filterExamQuestions(bank, cfg.type, cfg.order, cfg.count);
    return {
      bankId: bank ? bank.id : '',
      bankName: bank ? (bank.name || '当前题库') : '当前题库',
      name: String(cfg.name || '模拟考试').trim() || '模拟考试',
      passScore: Number(cfg.passScore) || 0,
      minutes: Number(cfg.minutes) || 0,
      shuffleOptions: !!cfg.shuffleOptions,
      sessionSeed: Number.isFinite(Number(cfg.sessionSeed)) ? Number(cfg.sessionSeed) : makeSessionSeed(),
      items,
      answers: {},
      start: Date.now(),
      deadline: (Number(cfg.minutes) || 0) > 0 ? Date.now() + Number(cfg.minutes) * 60000 : 0,
      timer: null,
      submitted: false,
      activeIndex: 0
    };
  }

  function computeSplitMetrics(containerWidth, savedRatio) {
    const restored = QuestionSplitLayout.restoreSheetWidth(containerWidth, savedRatio);
    const cols = restored > 0 ? QuestionSplitLayout.sheetColumnCount(restored) : 0;
    return { width: restored, cols };
  }

  // =========================================================================
  // 2. 浏览器 DOM 控制器与可拖动分栏组件
  // =========================================================================

  let host = null;
  let activeExam = null;
  let autoNextTimer = null;
  let pendingAutoNext = false;
  let aiRequestGen = 0;
  let dualPaneMql = null;
  let globalListenersBound = false;
  let lastViewBeforePractice = 'practice';

  // 当前活跃分栏控制器状态（供 resize/mediaQuery 同步）
  let activeSplitCtx = null;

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

  function isDualPaneActive() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    if (!dualPaneMql) dualPaneMql = window.matchMedia(DUAL_PANE_MEDIA_QUERY);
    return !!dualPaneMql.matches;
  }

  function cancelAutoNext() {
    if (autoNextTimer) {
      clearTimeout(autoNextTimer);
      autoNextTimer = null;
    }
    pendingAutoNext = false;
  }

  function scheduleAutoNext(delayMs, callback) {
    cancelAutoNext();
    pendingAutoNext = true;
    autoNextTimer = setTimeout(() => {
      autoNextTimer = null;
      if (!pendingAutoNext) return;
      pendingAutoNext = false;
      callback();
    }, delayMs);
  }

  function flushPersistence() {
    if (host && typeof host.saveSilent === 'function') host.saveSilent();
    if (Storage && typeof Storage.flushSave === 'function' && Storage.isReady && Storage.isReady()) {
      Storage.flushSave();
    }
  }

  // ---------- 通用 Modal ----------
  function ensureModalRoot() {
    let root = $('#misaka-v2-modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'misaka-v2-modal-root';
      root.className = 'misaka-v2-modal-backdrop is-hidden';
      root.setAttribute('aria-hidden', 'true');
      root.addEventListener('click', (e) => {
        if (e.target === root) closeV2Modal();
      });
      document.body.appendChild(root);
    }
    return root;
  }

  function openV2Modal(innerHtml) {
    const root = ensureModalRoot();
    root.innerHTML = `<div class="misaka-v2-modal-panel" role="dialog" aria-modal="true">${innerHtml}</div>`;
    root.classList.remove('is-hidden');
    root.setAttribute('aria-hidden', 'false');
    return root;
  }

  function closeV2Modal() {
    const root = $('#misaka-v2-modal-root');
    if (!root) return;
    root.classList.add('is-hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  }

  // ---------- 窄屏答题卡底部抽屉 ----------
  function ensureSheetDrawer() {
    let drawer = $('#misaka-sheet-drawer-p3');
    if (!drawer) {
      drawer = document.createElement('div');
      drawer.id = 'misaka-sheet-drawer-p3';
      drawer.className = 'sheet-drawer-backdrop is-hidden';
      drawer.setAttribute('aria-hidden', 'true');
      drawer.addEventListener('click', (e) => {
        if (e.target === drawer) closeSheetDrawer();
      });
      document.body.appendChild(drawer);
    }
    return drawer;
  }

  function closeSheetDrawer() {
    const drawer = $('#misaka-sheet-drawer-p3');
    if (!drawer) return;
    drawer.classList.add('is-hidden');
    drawer.setAttribute('aria-hidden', 'true');
    drawer.innerHTML = '';
  }

  function openSheetDrawer(title, count, getBtnClass, onJump) {
    if (isDualPaneActive()) return;
    const drawer = ensureSheetDrawer();
    const btns = [];
    for (let i = 0; i < count; i++) {
      btns.push(`<button type="button" class="split-sheet-btn ${getBtnClass(i)}" data-drawer-jump="${i}">${i + 1}</button>`);
    }
    drawer.innerHTML = `
      <div class="sheet-drawer-panel" role="dialog" aria-modal="true">
        <div class="sheet-drawer-head">
          <b>${escHtml(title)}</b>
          <button type="button" class="ghost mini-btn" id="drawer-close-btn-p3">关闭</button>
        </div>
        <div class="sheet-drawer-body">
          <div class="sheet-drawer-grid">${btns.join('')}</div>
        </div>
      </div>
    `;
    drawer.classList.remove('is-hidden');
    drawer.setAttribute('aria-hidden', 'false');
    const closeBtn = $('#drawer-close-btn-p3', drawer);
    if (closeBtn) closeBtn.onclick = closeSheetDrawer;
    $$('[data-drawer-jump]', drawer).forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.drawerJump);
        closeSheetDrawer();
        onJump(idx);
      };
    });
  }

  // ---------- 刷题偏好开关组 UI（练习页 & 设置页双向同步） ----------
  function buildPracticePrefsHtml(prefix, prefs) {
    return `
      <div class="practice-prefs-head">
        <b>刷题偏好设置</b>
        <span>自动保存 · 与首页/练习/考试联动</span>
      </div>
      <div class="practice-prefs-grid">
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="instantMode" id="${prefix}-pref-instant" ${prefs.instantMode ? 'checked' : ''} />
          <span>即时判题（关闭进入批量模式）</span>
        </label>
        <label class="pref-inline-number">
          <span>批量每组题数</span>
          <input type="number" min="1" max="50" data-pref-key="batchSize" id="${prefix}-pref-batch-size" value="${prefs.batchSize}" ${prefs.instantMode ? 'disabled' : ''} />
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="reciteMode" id="${prefix}-pref-recite" ${prefs.reciteMode ? 'checked' : ''} />
          <span>背题模式（直出答案，不计错题）</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="slashEnabled" id="${prefix}-pref-slash" ${prefs.slashEnabled ? 'checked' : ''} />
          <span>开启斩题（练习跳过，考试仍全量）</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="shuffleOptions" id="${prefix}-pref-shuffle" ${prefs.shuffleOptions ? 'checked' : ''} />
          <span>练习选项顺序打乱</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="examShuffleOptions" id="${prefix}-pref-exam-shuffle" ${prefs.examShuffleOptions ? 'checked' : ''} />
          <span>考试选项顺序打乱</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="autoNextOnCorrect" id="${prefix}-pref-auto-next" ${prefs.autoNextOnCorrect ? 'checked' : ''} />
          <span>即时模式答对自动下一题</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" data-pref-key="batchAutoNext" id="${prefix}-pref-batch-auto-next" ${prefs.batchAutoNext ? 'checked' : ''} />
          <span>批量模式单选/判断自动下一题</span>
        </label>
      </div>
    `;
  }

  function renderPracticePrefsUi() {
    if (!host || typeof document === 'undefined') return;
    const state = host.getState();
    const prefs = ensurePrefs(state);

    const mounts = [
      { el: $('#practice-prefs-panel-p3'), prefix: 'practice' },
      { el: $('#settings-practice-prefs-p3'), prefix: 'settings' }
    ];

    mounts.forEach(({ el, prefix }) => {
      if (!el) return;
      el.innerHTML = buildPracticePrefsHtml(prefix, prefs);
      $$('[data-pref-key]', el).forEach(input => {
        const key = input.dataset.prefKey;
        input.addEventListener('change', () => {
          const patch = {};
          if (key === 'batchSize') {
            const n = Math.max(1, Math.min(50, Math.floor(Number(input.value) || 5)));
            patch.batchSize = n;
          } else {
            patch[key] = !!input.checked;
          }
          const updated = updatePracticePrefs(state, patch);
          if (key === 'examShuffleOptions') {
            ensureExamConfig(state).shuffleOptions = updated.examShuffleOptions;
            const examCheck = $('#exam-shuffle-options');
            if (examCheck) examCheck.checked = updated.examShuffleOptions;
          }
          host.saveSilent();
          renderPracticePrefsUi();
        });
      });
    });

    const examCheck = $('#exam-shuffle-options');
    if (examCheck) {
      examCheck.checked = ensureExamConfig(state).shuffleOptions;
    }
  }

  // ---------- 考试设置记忆 ----------
  function restoreExamConfigUi() {
    if (!host || typeof document === 'undefined') return;
    const state = host.getState();
    const cfg = ensureExamConfig(state);
    const setVal = (sel, v) => { const el = $(sel); if (el) el.value = String(v); };
    setVal('#exam-name', cfg.name);
    setVal('#exam-count', cfg.count);
    setVal('#exam-minutes', cfg.minutes);
    setVal('#exam-pass-score', cfg.passScore);
    setVal('#score-single', cfg.scoreSingle);
    setVal('#score-multiple', cfg.scoreMultiple);
    setVal('#score-judge', cfg.scoreJudge);
    setVal('#score-blank', cfg.scoreBlank);
    setVal('#score-short', cfg.scoreShort);
    setVal('#exam-type', cfg.type);
    setVal('#exam-order', cfg.order);
    const shuf = $('#exam-shuffle-options');
    if (shuf) shuf.checked = !!cfg.shuffleOptions;
  }

  function readAndSaveExamConfigFromUi() {
    if (!host || typeof document === 'undefined') return DEFAULT_EXAM_CONFIG;
    const state = host.getState();
    const cfg = ensureExamConfig(state);
    const numVal = (sel, fallback) => {
      const el = $(sel);
      if (!el) return fallback;
      const n = Number(el.value);
      return Number.isFinite(n) ? n : fallback;
    };
    cfg.name = ($('#exam-name')?.value || '模拟考试').trim() || '模拟考试';
    cfg.count = Math.max(1, numVal('#exam-count', cfg.count));
    cfg.minutes = Math.max(0, numVal('#exam-minutes', cfg.minutes));
    cfg.passScore = Math.max(0, numVal('#exam-pass-score', cfg.passScore));
    cfg.scoreSingle = Math.max(0, numVal('#score-single', cfg.scoreSingle));
    cfg.scoreMultiple = Math.max(0, numVal('#score-multiple', cfg.scoreMultiple));
    cfg.scoreJudge = Math.max(0, numVal('#score-judge', cfg.scoreJudge));
    cfg.scoreBlank = Math.max(0, numVal('#score-blank', cfg.scoreBlank));
    cfg.scoreShort = Math.max(0, numVal('#score-short', cfg.scoreShort));
    cfg.type = $('#exam-type')?.value || 'all';
    cfg.order = $('#exam-order')?.value === 'sequence' ? 'sequence' : 'random';
    const shuf = $('#exam-shuffle-options');
    if (shuf) {
      cfg.shuffleOptions = !!shuf.checked;
      updatePracticePrefs(state, { examShuffleOptions: cfg.shuffleOptions });
    }
    state.settings.examConfig = cfg;
    host.saveSilent();
    return cfg;
  }

  function bindExamConfigPersistence() {
    const selectors = [
      '#exam-name', '#exam-count', '#exam-minutes', '#exam-pass-score',
      '#score-single', '#score-multiple', '#score-judge', '#score-blank', '#score-short',
      '#exam-type', '#exam-order', '#exam-shuffle-options'
    ];
    selectors.forEach(sel => {
      const el = $(sel);
      if (el && !el.dataset.examCfgBoundP3) {
        el.dataset.examCfgBoundP3 = '1';
        el.addEventListener('change', () => {
          readAndSaveExamConfigFromUi();
          renderPracticePrefsUi();
        });
      }
    });
  }

  function formatSavedActiveTime(ts) {
    const ms = Number(ts || 0);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    try {
      const d = new Date(ms);
      const now = new Date();
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      return sameDay
        ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
        : `${d.getMonth() + 1}/${d.getDate()} ${d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
    } catch (_) {
      return '';
    }
  }

  // ---------- 首页「继续训练（X / Y）」横幅 & 暂存练习卡片（上限 5 场） ----------
  function renderHomeResumeBanner() {
    if (!host || typeof document === 'undefined') return;
    const wrap = $('#home-resume-banner-wrap');
    if (!wrap) return;
    const state = host.getState();
    Adapter.ensureExtendedState(state);
    const session = state.practiceSession && Array.isArray(state.practiceSession.questions) && state.practiceSession.questions.length > 0
      ? state.practiceSession
      : null;
    const saved = Array.isArray(state.savedPractices)
      ? state.savedPractices.filter(s => s && Array.isArray(s.questions) && s.questions.length > 0)
      : [];

    if (!session && saved.length === 0) {
      wrap.innerHTML = '';
      return;
    }

    const modeTags = [];
    if (session) {
      if (session.reciteMode) modeTags.push('背题模式');
      else modeTags.push(session.instantMode ? '即时模式' : `批量 ${session.batchSize} 题/组`);
      if (session.shuffleEnabled) modeTags.push('选项乱序');
    }
    const acc = session ? computeSessionAccuracy(session) : null;

    const savedCardsHtml = saved.length > 0
      ? `
        <div class="saved-practices-inline-p7">
          <div class="saved-practices-inline-head-p7">
            <b>已暂存练习（${saved.length} / ${MAX_SAVED_PRACTICES}）</b>
            <button type="button" class="ghost mini-btn" id="home-saved-practices-btn">管理全部</button>
          </div>
          <div class="saved-practices-inline-list-p7">
            ${saved.map(s => {
              const sIdx = Math.min((Number(s.currentIndex) || 0) + 1, s.questions.length);
              const sAcc = computeSessionAccuracy(s);
              const sMode = s.reciteMode ? '背题' : (s.instantMode ? '即时' : `批量${s.batchSize}`);
              const tLabel = formatSavedActiveTime(readSessionLastActiveAt(s));
              return `
                <div class="saved-practice-inline-item-p7">
                  <div class="saved-practice-inline-main-p7">
                    <span class="saved-practice-title-ellipsis-p7" title="${escHtml(s.title)}">${escHtml(s.title)}</span>
                    <small>${escHtml(`第 ${sIdx}/${s.questions.length} 题 · ${sMode} · 已判 ${sAcc.totalSubmitted} 题${tLabel ? ' · ' + tLabel : ''}`)}</small>
                  </div>
                  <button type="button" class="ghost mini-btn" data-home-resume-saved="${escHtml(s.sessionId)}">继续</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `
      : '';

    wrap.innerHTML = `
      <div class="resume-banner-card">
        <div class="resume-banner-main">
          <span class="resume-banner-kicker">${session ? '未完成练习' : '已暂存练习'}</span>
          <div class="resume-banner-title">${
            session
              ? escHtml(`${session.title}（第 ${Math.min(session.currentIndex + 1, session.questions.length)} / ${session.questions.length} 题）`)
              : escHtml(`共有 ${saved.length} / ${MAX_SAVED_PRACTICES} 场暂存练习可随时切回`)
          }</div>
          <div class="resume-banner-meta">${
            session
              ? escHtml(`${modeTags.join(' · ')} · 已判 ${acc.totalSubmitted} 题 · 正确率 ${acc.label}`)
              : '自动保留最近 5 场至少提交过 1 题的未结束练习'
          }</div>
        </div>
        <div class="resume-banner-actions">
          ${session ? `<button type="button" class="primary" id="home-resume-practice-btn">继续训练（${Math.min(session.currentIndex + 1, session.questions.length)} / ${session.questions.length}） · ${escHtml(session.title)}</button>` : ''}
        </div>
      </div>
      ${savedCardsHtml}
    `;

    const resumeBtn = $('#home-resume-practice-btn', wrap);
    if (resumeBtn) resumeBtn.onclick = () => resumeActivePractice();
    const savedBtn = $('#home-saved-practices-btn', wrap);
    if (savedBtn) savedBtn.onclick = () => openSavedPracticesModal();
    $$('[data-home-resume-saved]', wrap).forEach(btn => {
      btn.onclick = () => {
        const sid = btn.dataset.homeResumeSaved;
        const res = resumeSavedPracticeChecked(state, sid);
        flushPersistence();
        renderHomeResumeBanner();
        if (!res.ok) {
          host.toast(res.error || '无法恢复该暂存练习。', 'warn');
          return;
        }
        resumeActivePractice();
      };
    });
  }

  function openSavedPracticesModal() {
    if (!host) return;
    const state = host.getState();
    const list = (state.savedPractices || []).filter(s => s && Array.isArray(s.questions) && s.questions.length > 0);
    const rowsHtml = list.length
      ? list.map(s => {
          const acc = computeSessionAccuracy(s);
          const idx = Math.min((Number(s.currentIndex) || 0) + 1, s.questions.length);
          const modeTxt = s.reciteMode ? '背题' : (s.instantMode ? '即时' : `批量${s.batchSize}`);
          const tLabel = formatSavedActiveTime(readSessionLastActiveAt(s));
          return `
            <div class="saved-practice-row">
              <div class="saved-practice-info">
                <b class="saved-practice-title-ellipsis-p7" title="${escHtml(s.title)}">${escHtml(s.title)}（${idx} / ${s.questions.length}）</b>
                <span>${escHtml(`${modeTxt} · 已判 ${acc.totalSubmitted} 题 · 正确率 ${acc.label}${tLabel ? ' · ' + tLabel : ''}`)}</span>
              </div>
              <div class="row-actions">
                <button type="button" class="primary mini-btn" data-switch-saved-id="${escHtml(s.sessionId)}">继续本场</button>
                <button type="button" class="ghost danger mini-btn" data-del-saved-id="${escHtml(s.sessionId)}">删除</button>
              </div>
            </div>
          `;
        }).join('')
      : '<p class="muted">暂无暂存练习（自动保留最近 5 场至少提交过 1 题的未结束练习）。</p>';

    const modal = openV2Modal(`
      <div class="misaka-v2-modal-head">
        <h3>切换暂存练习（${list.length} / ${MAX_SAVED_PRACTICES}）</h3>
        <button type="button" class="ghost mini-btn" id="v2-modal-close">关闭</button>
      </div>
      <div class="saved-practice-list">${rowsHtml}</div>
    `);
    const closeBtn = $('#v2-modal-close', modal);
    if (closeBtn) closeBtn.onclick = closeV2Modal;
    $$('[data-switch-saved-id]', modal).forEach(btn => {
      btn.onclick = () => {
        const sid = btn.dataset.switchSavedId;
        const res = resumeSavedPracticeChecked(state, sid);
        flushPersistence();
        closeV2Modal();
        renderHomeResumeBanner();
        if (!res.ok) {
          host.toast(res.error || '无法恢复该暂存练习。', 'warn');
          return;
        }
        resumeActivePractice();
      };
    });
    $$('[data-del-saved-id]', modal).forEach(btn => {
      btn.onclick = () => {
        const sid = btn.dataset.delSavedId;
        removeSavedPractice(state, sid);
        flushPersistence();
        renderHomeResumeBanner();
        openSavedPracticesModal();
      };
    });
  }

  // ---------- 共享可拖动分栏壳体 ----------
  function mountSplitShell(container, config) {
    // config: { kind: 'practice' | 'exam', count, sheetTitle, getBtnClass, onJump, bodyHtml, onAfterMount }
    container.classList.add('has-split-shell-p3');
    const state = host.getState();
    const dual = isDualPaneActive();
    const containerWidth = Math.max(container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 32 : 1024), 540);
    const savedRatio = getSavedSheetRatio(state);
    const initialW = QuestionSplitLayout.restoreSheetWidth(containerWidth, savedRatio);
    const initialCols = initialW > 0 ? QuestionSplitLayout.sheetColumnCount(initialW) : 6;

    const btnHtml = [];
    for (let i = 0; i < config.count; i++) {
      btnHtml.push(`<button type="button" class="split-sheet-btn ${config.getBtnClass(i)}" data-sheet-idx="${i}" title="第${i + 1}题">${i + 1}</button>`);
    }

    container.innerHTML = `
      <div class="quiz-split-shell ${dual ? 'is-dual-pane' : 'is-single-pane'}" data-split-kind="${escHtml(config.kind)}">
        <aside class="split-sheet-pane ${initialW === 0 ? 'is-collapsed' : ''}" style="width:${initialW > 0 ? initialW : 0}px">
          <div class="split-sheet-header">
            <b>${escHtml(config.sheetTitle || '答题卡')}</b>
            <span class="split-sheet-meta" data-sheet-meta></span>
          </div>
          <div class="split-sheet-scroll">
            <div class="split-sheet-grid" style="--sheet-cols:${initialCols}">${btnHtml.join('')}</div>
          </div>
        </aside>
        <button type="button" class="split-sheet-collapsed-bar ${initialW === 0 ? '' : 'is-hidden'}" title="展开答题卡" aria-label="展开答题卡">›</button>
        <div class="split-resizer" role="separator" aria-orientation="vertical" aria-label="拖动调整答题卡宽度" tabindex="0"></div>
        <div class="split-question-pane">
          ${config.bodyHtml}
        </div>
      </div>
    `;

    const shell = $('.quiz-split-shell', container);
    const sheetPane = $('.split-sheet-pane', shell);
    const sheetScroll = $('.split-sheet-scroll', shell);
    const sheetGrid = $('.split-sheet-grid', shell);
    const collapsedBar = $('.split-sheet-collapsed-bar', shell);
    const resizer = $('.split-resizer', shell);
    const questionPane = $('.split-question-pane', shell);

    let currentWidth = initialW;
    let currentCols = initialCols;

    function applyWidth(w, colsOverride = null) {
      currentWidth = w;
      if (w <= 0) {
        sheetPane.classList.add('is-collapsed');
        sheetPane.style.width = '0px';
        collapsedBar.classList.remove('is-hidden');
      } else {
        const cols = colsOverride !== null ? colsOverride : QuestionSplitLayout.sheetColumnCount(w);
        currentCols = cols;
        sheetPane.classList.remove('is-collapsed');
        sheetPane.style.width = `${Math.round(w)}px`;
        sheetGrid.style.setProperty('--sheet-cols', String(cols));
        collapsedBar.classList.add('is-hidden');
      }
    }

    // 拖动逻辑：pointerdown + setPointerCapture + pointermove + pointerup
    let dragging = false;
    let dragStartX = 0;
    let dragStartW = 0;
    let dragStartScrollTop = 0;
    let dragStartCols = initialCols;
    let dragGridTop = 12;

    resizer.addEventListener('pointerdown', (e) => {
      if (!shell.classList.contains('is-dual-pane')) return;
      dragging = true;
      dragStartX = e.clientX;
      dragStartW = currentWidth;
      dragStartScrollTop = sheetScroll.scrollTop;
      dragStartCols = currentCols || 6;
      dragGridTop = sheetGrid.offsetTop || 12;
      resizer.classList.add('is-dragging');
      if (typeof resizer.setPointerCapture === 'function') {
        try { resizer.setPointerCapture(e.pointerId); } catch (_) {}
      }
      e.preventDefault();
    });

    resizer.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const totalW = Math.max(shell.clientWidth || containerWidth, 540);
      const requested = dragStartW + (e.clientX - dragStartX);
      const nextW = QuestionSplitLayout.dragSheetWidth(totalW, requested);
      const nextCols = QuestionSplitLayout.sheetColumnCount(nextW);
      applyWidth(nextW, nextCols);
      if (nextW > 0 && dragStartCols > 0 && nextCols > 0 && nextCols !== dragStartCols) {
        const compensated = QuestionSplitLayout.sheetScrollOffset(dragStartScrollTop, dragGridTop, dragStartCols, nextCols);
        sheetScroll.scrollTop = Math.max(0, compensated);
      }
    });

    function finishDrag(e) {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('is-dragging');
      if (e && typeof resizer.releasePointerCapture === 'function') {
        try { resizer.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      const totalW = Math.max(shell.clientWidth || containerWidth, 540);
      const settled = QuestionSplitLayout.settleSheetWidth(totalW, currentWidth);
      const nextCols = settled > 0 ? QuestionSplitLayout.sheetColumnCount(settled) : currentCols;
      applyWidth(settled, nextCols);
      if (settled > 0 && dragStartCols > 0 && nextCols > 0 && nextCols !== dragStartCols) {
        sheetScroll.scrollTop = Math.max(0, QuestionSplitLayout.sheetScrollOffset(dragStartScrollTop, dragGridTop, dragStartCols, nextCols));
      }
      saveSheetRatio(state, settled, totalW);
      host.saveSilent();
    }

    resizer.addEventListener('pointerup', finishDrag);
    resizer.addEventListener('pointercancel', finishDrag);

    collapsedBar.onclick = () => {
      const totalW = Math.max(shell.clientWidth || containerWidth, 540);
      const restored = QuestionSplitLayout.restoreSheetWidth(totalW, -1);
      applyWidth(restored);
      saveSheetRatio(state, restored, totalW);
      host.saveSilent();
    };

    // 题号按钮事件委托（只绑定一次，后续永不重建按钮节点！）
    sheetGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sheet-idx]');
      if (!btn) return;
      const idx = Number(btn.dataset.sheetIdx);
      if (Number.isFinite(idx)) config.onJump(idx);
    });

    const ctx = {
      kind: config.kind,
      shell,
      sheetPane,
      sheetScroll,
      sheetGrid,
      questionPane,
      updateSheetClasses(getBtnClass, metaText) {
        const metaEl = $('[data-sheet-meta]', sheetPane);
        if (metaEl && metaText !== undefined) metaEl.textContent = metaText;
        const buttons = sheetGrid.children;
        for (let i = 0; i < buttons.length; i++) {
          const btn = buttons[i];
          btn.className = `split-sheet-btn ${getBtnClass(i)}`;
        }
      },
      updateSingleButton(idx, cls) {
        const btn = sheetGrid.children[idx];
        if (btn) btn.className = `split-sheet-btn ${cls}`;
      },
      syncViewport() {
        const nowDual = isDualPaneActive();
        shell.classList.toggle('is-dual-pane', nowDual);
        shell.classList.toggle('is-single-pane', !nowDual);
        if (nowDual) {
          closeSheetDrawer();
          const totalW = Math.max(shell.clientWidth || containerWidth, 540);
          const restored = QuestionSplitLayout.restoreSheetWidth(totalW, getSavedSheetRatio(state));
          applyWidth(restored);
        }
      }
    };

    activeSplitCtx = ctx;
    return ctx;
  }

  // ---------- 逐项解析 + 总解析渲染 ----------
  function renderOptionAnalysesHtml(displayOpts) {
    if (!Array.isArray(displayOpts)) return '';
    const rows = displayOpts.filter(o => o && String(o.analysis || '').trim().length > 0);
    if (!rows.length) return '';
    const itemsHtml = rows.map(o => `
      <div class="option-analysis-row">
        <span class="option-analysis-key">${escHtml(o.displayKey)}.</span>
        <span class="option-analysis-text">${host ? host.renderQuestionContent(o.analysis) : escHtml(o.analysis)}</span>
      </div>
    `).join('');
    return `
      <div class="option-analyses-box">
        <div class="option-analyses-title">选项解析</div>
        ${itemsHtml}
      </div>
    `;
  }

  function renderGeneralAnalysisHtml(q) {
    const text = String(q && q.analysis || '').trim();
    if (!text) return '';
    return `<div class="general-analysis-box"><b>总解析：</b>${host ? host.renderQuestionContent(text) : escHtml(text)}</div>`;
  }

  function renderDisplayOptionsHtml(q, displayOpts, inputNamePrefix, chosenOriginalKeys, disabled = false) {
    const isMulti = q.type === 'multiple' || q.type === 'multi';
    const chosenSet = new Set((chosenOriginalKeys || []).map(k => String(k).trim().toUpperCase()));
    return `<div class="options">${displayOpts.map(opt => {
      const displayText = host && typeof host.displayOptionText === 'function'
        ? host.displayOptionText(q, { key: opt.displayKey, text: opt.text })
        : opt.text;
      const checked = chosenSet.has(String(opt.originalKey).trim().toUpperCase());
      return `
        <label class="option${displayText ? '' : ' option-key-only-v59'}${checked ? ' selected' : ''}" data-key="${escHtml(opt.displayKey)}" data-original-key="${escHtml(opt.originalKey)}">
          <input type="${isMulti ? 'checkbox' : 'radio'}" name="${escHtml(inputNamePrefix)}" value="${escHtml(opt.originalKey)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} />
          <span class="option-key">${escHtml(opt.displayKey)}${displayText ? '.' : ''}</span>
          ${displayText ? `<span class="option-text">${host ? host.renderQuestionContent(displayText) : escHtml(displayText)}</span>` : ''}
        </label>
      `;
    }).join('')}</div>`;
  }

  function applyOptionVerdictClasses(rootEl, q, displayOpts, chosenOriginalKeys, showUserWrong = true) {
    if (!rootEl || !isObjectiveDisplayType(q.type)) return;
    const hq = Adapter.webQuestionToHarmony(q);
    let expectedOriginal = new Set((q.answer || []).map(k => String(k).trim().toUpperCase()));
    if (q.type === 'judge') {
      const resolved = JudgeAnswer.resolveJudgeOption(q.answer || [], hq.options);
      expectedOriginal = new Set(resolved ? [resolved.key.toUpperCase()] : []);
    }
    const chosenSet = new Set((chosenOriginalKeys || []).map(k => String(k).trim().toUpperCase()));
    $$('.option', rootEl).forEach(optEl => {
      const orig = String(optEl.dataset.originalKey || '').trim().toUpperCase();
      optEl.classList.remove('correct', 'wrong');
      if (expectedOriginal.has(orig)) {
        optEl.classList.add('correct');
      } else if (showUserWrong && chosenSet.has(orig)) {
        optEl.classList.add('wrong');
      }
    });
  }

  // =========================================================================
  // 3. 练习模式 UI 控制（原地更新不跳滚动条 + 切题回题首 + 快速编辑）
  // =========================================================================

  function practiceSheetBtnClass(state, session, idx) {
    const key = session.keys[idx];
    const q = session.questions[idx];
    const bid = session.banks[key] || '';
    const sub = session.submittedMap && session.submittedMap[key];
    const draft = session.draftAnswers && session.draftAnswers[key];
    const cls = [];
    if (idx === session.currentIndex) cls.push('is-current');
    if (!session.instantMode && !session.reciteMode) {
      const { start, end } = getBatchBounds(session);
      if (idx >= start && idx < end) cls.push('is-batch-group');
    }
    if (sub) {
      if (sub.revealed) cls.push('is-revealed');
      else if (sub.correct) cls.push('is-ok');
      else cls.push('is-bad');
    } else if (Array.isArray(draft) && draft.some(v => String(v || '').trim().length > 0)) {
      cls.push('is-draft');
    }
    if (host && host.isFavorite(q.id, bid)) cls.push('is-favorite');
    return cls.join(' ');
  }

  function renderPracticeShellAndCurrent() {
    if (!host) return;
    const state = host.getState();
    const session = state.practiceSession;
    const card = $('#practice-card');
    if (!card || !session || !session.questions.length) return;

    const acc = computeSessionAccuracy(session);
    const total = session.questions.length;
    const progEl = $('#practice-progress');
    if (progEl) progEl.textContent = `${session.currentIndex + 1} / ${total}`;

    const modeBadge = session.reciteMode
      ? '背题模式'
      : (session.instantMode ? '即时判题' : `批量 ${session.batchSize}题/组`);

    const bodyHtml = `
      <div class="session-topbar-p3">
        <div class="session-topbar-left">
          <span class="session-topbar-title">${escHtml(session.title)}</span>
          <span class="session-topbar-pill" id="p-index-pill">${session.currentIndex + 1} / ${total}</span>
          <span class="session-topbar-pill">${escHtml(modeBadge)}</span>
          <span class="session-topbar-pill is-accent" id="p-accuracy-pill">正确率 ${acc.label}</span>
        </div>
        <div class="session-topbar-right">
          <button type="button" class="ghost mini-btn" id="p-open-drawer-btn">答题卡</button>
          <button type="button" class="ghost mini-btn" id="p-finish-btn">结束结算</button>
          <button type="button" class="ghost mini-btn" id="p-exit-btn">退出</button>
        </div>
      </div>
      <div id="p-batch-banner-wrap"></div>
      <div id="p-question-body-wrap"></div>
      <div id="p-actions-wrap" class="actions practice-actions-v44"></div>
      <div id="p-feedback"></div>
    `;

    const splitCtx = mountSplitShell(card, {
      kind: 'practice',
      count: total,
      sheetTitle: '练习答题卡',
      getBtnClass: (i) => practiceSheetBtnClass(state, session, i),
      onJump: (idx) => navigatePracticeTo(idx),
      bodyHtml
    });

    splitCtx.updateSheetClasses(
      (i) => practiceSheetBtnClass(state, session, i),
      `已判 ${acc.totalSubmitted} / ${total}`
    );

    const openDrawerBtn = $('#p-open-drawer-btn', card);
    if (openDrawerBtn) {
      openDrawerBtn.onclick = () => {
        openSheetDrawer(
          `练习答题卡（已判 ${computeSessionAccuracy(session).totalSubmitted} / ${session.questions.length}）`,
          session.questions.length,
          (i) => practiceSheetBtnClass(state, session, i),
          (idx) => navigatePracticeTo(idx)
        );
      };
    }

    const exitBtn = $('#p-exit-btn', card);
    if (exitBtn) {
      exitBtn.onclick = () => handlePracticeExitKeep();
    }

    const finishBtn = $('#p-finish-btn', card);
    if (finishBtn) {
      finishBtn.onclick = () => handlePracticeFinishSettle();
    }

    renderPracticeQuestionContent(false);
  }

  function updatePracticeHeaderAndSheetInPlace() {
    if (!host) return;
    const state = host.getState();
    const session = state.practiceSession;
    if (!session) return;
    const total = session.questions.length;
    const acc = computeSessionAccuracy(session);
    const idxPill = $('#p-index-pill');
    if (idxPill) idxPill.textContent = `${session.currentIndex + 1} / ${total}`;
    const accPill = $('#p-accuracy-pill');
    if (accPill) accPill.textContent = `正确率 ${acc.label}`;
    const progEl = $('#practice-progress');
    if (progEl) progEl.textContent = `${session.currentIndex + 1} / ${total}`;
    if (activeSplitCtx && activeSplitCtx.kind === 'practice') {
      activeSplitCtx.updateSheetClasses(
        (i) => practiceSheetBtnClass(state, session, i),
        `已判 ${acc.totalSubmitted} / ${total}`
      );
    }
  }

  function buildPracticeFeedbackHtml(q, displayOpts, entry, reciteMode, session = null) {
    const isMultiBlank = host && host.isMultiBlankQuestion(q);
    const isText = host && host.isTextType(q.type);
    const userRaw = entry && Array.isArray(entry.userAnswer) ? entry.userAnswer : [];
    const canShowEditBtn = !!(session && session.instantMode && !reciteMode && entry && !entry.revealed);

    let answerLineHtml = '';
    if (isMultiBlank) {
      answerLineHtml = host.renderMultiBlankComparison(q.blankAnswers, userRaw, !reciteMode);
    } else if (isObjectiveDisplayType(q.type)) {
      const dispExpected = mapAnswersForDisplay(q, q.answer || [], displayOpts).join(' / ') || '未识别答案';
      if (reciteMode) {
        answerLineHtml = `<span>参考答案：<b>${escHtml(dispExpected)}</b></span>`;
      } else {
        const dispUser = mapAnswersForDisplay(q, userRaw, displayOpts).join(' / ') || '未作答';
        answerLineHtml = `<span>你的答案：<b>${escHtml(dispUser)}</b> ｜ 正确答案：<b>${escHtml(dispExpected)}</b></span>`;
      }
    } else {
      const expectedTxt = (q.answer || []).join('；') || '未提供';
      if (reciteMode) {
        answerLineHtml = `<span>参考答案：<b>${escHtml(expectedTxt)}</b></span>`;
      } else {
        answerLineHtml = `<span>你的答案：${escHtml(userRaw.join('；') || '未作答')} ｜ 参考答案：<b>${escHtml(expectedTxt)}</b></span>`;
      }
    }

    const optAnalysesHtml = isObjectiveDisplayType(q.type) ? renderOptionAnalysesHtml(displayOpts) : '';
    const genAnalysisHtml = renderGeneralAnalysisHtml(q);
    const aiBtnHtml = globalObj.MisakaWebAI
      ? `<div id="p-ai-panel-slot-p5"></div>`
      : (host && host.isAiConfigured()
          ? `<div style="margin-top:8px"><button class="ghost mini-btn" id="p-ai-analyze" type="button">AI 分析本题</button><div id="p-ai-result" style="margin-top:8px"></div></div>`
          : '');

    if (reciteMode) {
      // 背题模式：不显示“✓ 回答正确”判题标签（0.9.9）
      return `
        <div class="feedback">
          <div><b>背题参考</b> ｜ ${answerLineHtml}</div>
          ${optAnalysesHtml}
          ${genAnalysisHtml}
          ${aiBtnHtml}
        </div>
      `;
    }

    if (q.type === 'short' && (!entry || !entry.selfGraded)) {
      return `
        <div class="feedback warn">
          <div><b>简答题参考</b> ｜ ${answerLineHtml}</div>
          ${genAnalysisHtml}
          <div class="actions" style="margin-top:10px">
            <button type="button" class="primary" id="p-self-right">判为正确</button>
            <button type="button" class="danger" id="p-self-wrong">判为错误</button>
          </div>
          ${aiBtnHtml}
        </div>
      `;
    }

    const verdictClass = entry && entry.revealed ? 'warn' : (entry && entry.correct ? 'ok' : 'bad');
    const verdictText = entry && entry.revealed
      ? '已显示参考答案'
      : (entry && entry.correct ? '✓ 回答正确' : '✕ 这题要再看一遍');
    const editBtnHtml = canShowEditBtn
      ? `<button type="button" class="ghost mini-btn p-edit-answer-btn-p8" id="p-edit-answer-btn">修改答案</button>`
      : '';

    return `
      <div class="feedback ${verdictClass}">
        <div class="feedback-head-row-p8">
          <div><b>${verdictText}</b>${isMultiBlank ? '' : ' ｜ ' + answerLineHtml}</div>
          ${editBtnHtml}
        </div>
        ${isMultiBlank ? answerLineHtml : ''}
        ${optAnalysesHtml}
        ${genAnalysisHtml}
        ${aiBtnHtml}
      </div>
    `;
  }

  function bindPracticeAiAndSelfGrade(session, idx, q, displayOpts, entry) {
    const state = host.getState();
    const editAnswerBtn = $('#p-edit-answer-btn');
    if (editAnswerBtn) {
      editAnswerBtn.onclick = () => {
        cancelAutoNext();
        const res = beginAnswerEdit(state, session, idx);
        if (!res.ok) {
          host.toast(res.error || '当前无法修改答案。', 'warn');
          return;
        }
        host.saveSilent();
        enterPracticeEditModeInPlace(session, idx, q, displayOpts);
      };
    }
    const selfRight = $('#p-self-right');
    const selfWrong = $('#p-self-wrong');
    if (selfRight) {
      selfRight.onclick = () => {
        const chosen = collectPracticeCurrentAnswer(q);
        const nextEntry = submitSubjectiveSelfGrade(state, session, idx, chosen, true);
        host.saveSilent();
        host.renderStats();
        updatePracticeJudgeInPlace(session, idx, q, displayOpts, nextEntry);
      };
    }
    if (selfWrong) {
      selfWrong.onclick = () => {
        const chosen = collectPracticeCurrentAnswer(q);
        const nextEntry = submitSubjectiveSelfGrade(state, session, idx, chosen, false);
        host.saveSilent();
        host.renderStats();
        updatePracticeJudgeInPlace(session, idx, q, displayOpts, nextEntry);
      };
    }

    const aiSlot = $('#p-ai-panel-slot-p5');
    if (aiSlot && globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.mountPracticeAiPanel === 'function') {
      const key = session.keys[idx];
      const bid = (session.banks && session.banks[key]) || '';
      const bank = (state.banks || []).find(b => b.id === bid);
      globalObj.MisakaWebAI.mountPracticeAiPanel(aiSlot, {
        bankId: bid,
        bankName: bank ? bank.name : (session.title || ''),
        webQ: q,
        displayOpts,
        userAnswer: (entry && Array.isArray(entry.userAnswer)) ? entry.userAnswer : []
      });
      return;
    }

    const aiBtn = $('#p-ai-analyze');
    if (aiBtn && host && typeof host.aiAnalyzeSingleQuestion === 'function') {
      const myGen = aiRequestGen;
      aiBtn.onclick = async () => {
        aiBtn.disabled = true;
        aiBtn.textContent = 'AI 正在分析...';
        const resultEl = $('#p-ai-result');
        try {
          const result = await host.aiAnalyzeSingleQuestion(q, (entry && entry.userAnswer) || []);
          if (myGen !== aiRequestGen) return; // 切题或斩题后丢弃旧请求
          if (resultEl && result) {
            resultEl.innerHTML = `<div class="feedback ${result.needsReview ? 'warn' : 'ok'}"><b>AI 分析</b>${result.suggestedAnswer ? '｜建议答案：' + escHtml(result.suggestedAnswer) : ''}${result.matchesLocalAnswer != null ? '｜' + (result.matchesLocalAnswer ? '与题库一致' : '与题库不一致') : ''}<br>${escHtml(result.analysis || '')}<br><small>置信度：${escHtml(result.confidence || 'MEDIUM')}${result.needsReview ? ' ⚠ 需要人工确认' : ''}${result.warning ? ' — ' + escHtml(result.warning) : ''}</small></div>`;
          }
        } catch (err) {
          if (myGen !== aiRequestGen) return;
          if (resultEl) resultEl.innerHTML = `<div class="feedback bad">AI 分析失败：${escHtml(err.message)}</div>`;
          aiBtn.disabled = false;
          aiBtn.textContent = 'AI 分析本题（重试）';
        }
      };
    }
  }

  function collectPracticeCurrentAnswer(q) {
    const wrap = $('#p-question-body-wrap');
    if (!wrap) return [];
    if (host && host.isMultiBlankQuestion(q)) {
      return $$('.multi-blank-answer-input-v58914', wrap).map(inp => String(inp.value || '').trim());
    }
    if (host && host.isTextType(q.type)) {
      const el = $('.text-answer', wrap);
      return el && el.value.trim() ? [el.value.trim()] : [];
    }
    return $$('input:checked', wrap).map(inp => inp.value);
  }

  function bindPracticeEditInputHandlers(session, idx, q, displayOpts) {
    const state = host.getState();
    const wrap = $('#p-question-body-wrap');
    if (!wrap) return;
    const isSingleLike = q.type === 'single' || q.type === 'judge';
    $$('.option', wrap).forEach(optEl => {
      optEl.onclick = () => {
        setTimeout(() => {
          $$('.option', wrap).forEach(o => {
            const inp = $('input', o);
            if (inp) o.classList.toggle('selected', inp.checked);
          });
          const chosen = collectPracticeCurrentAnswer(q);
          updateAnswerEditDraft(session, idx, chosen);
          host.saveSilent();
          // 单选/判断题修改答案点选新选项立即自动提交（对齐鸿蒙 0.9.61）
          if (isSingleLike && host.hasAnswerValue(chosen)) {
            const res = submitInstantQuestion(state, session, idx, chosen, { reveal: false });
            host.saveSilent();
            host.renderStats();
            if (res && res.error) {
              host.toast(res.error, 'warn');
              return;
            }
            if (res) {
              updatePracticeJudgeInPlace(session, idx, q, displayOpts, res.entry);
              host.toast('已按新答案更新成绩与错题记录。', 'ok');
            }
          }
        }, 0);
      };
    });
    $$('.text-answer', wrap).forEach(el => {
      el.oninput = () => {
        const chosen = collectPracticeCurrentAnswer(q);
        updateAnswerEditDraft(session, idx, chosen);
        host.saveSilent();
      };
    });
  }

  function renderPracticeEditActionsAndBanner(session, idx, q, displayOpts) {
    const state = host.getState();
    const actionsWrap = $('#p-actions-wrap');
    const feedback = $('#p-feedback');
    const isLast = idx >= session.questions.length - 1;
    const isSingleLike = q.type === 'single' || q.type === 'judge';
    if (actionsWrap) {
      actionsWrap.innerHTML = `
        <button type="button" class="ghost" id="p-prev" ${idx === 0 ? 'disabled' : ''}>上一题</button>
        <button type="button" class="ghost" id="p-next">${isLast ? '完成练习' : '下一题'}</button>
        ${isSingleLike ? '' : `<button type="button" class="primary" id="p-commit-edit-btn">提交修改</button>`}
        <button type="button" class="ghost" id="p-cancel-edit-btn">取消修改</button>
      `;
      const prevBtn = $('#p-prev', actionsWrap);
      if (prevBtn) prevBtn.onclick = () => navigatePracticeTo(idx - 1);
      const nextBtn = $('#p-next', actionsWrap);
      if (nextBtn) nextBtn.onclick = () => { cancelAutoNext(); if (isLast) handlePracticeFinishSettle(); else navigatePracticeTo(idx + 1); };
      const cancelBtn = $('#p-cancel-edit-btn', actionsWrap);
      if (cancelBtn) {
        cancelBtn.onclick = () => {
          cancelAnswerEdit(session, idx);
          host.saveSilent();
          const key = session.keys[idx];
          const saved = session.submittedMap[key];
          restorePracticeSelectionInPlace(q, saved ? saved.userAnswer : []);
          updatePracticeJudgeInPlace(session, idx, q, displayOpts, saved);
          restorePracticeNormalInstantActions(session, idx, true);
        };
      }
      const commitBtn = $('#p-commit-edit-btn', actionsWrap);
      if (commitBtn) {
        commitBtn.onclick = () => {
          const chosen = collectPracticeCurrentAnswer(q);
          if (!host.hasAnswerValue(chosen)) {
            host.toast('请先选择或填写新答案，再提交修改。', 'warn');
            return;
          }
          if (q.type === 'short') {
            updateAnswerEditDraft(session, idx, chosen);
            host.saveSilent();
            updatePracticeJudgeInPlace(session, idx, q, displayOpts, { userAnswer: chosen, correct: false, autoScored: false, revealed: false, selfGraded: false });
            return;
          }
          const res = submitInstantQuestion(state, session, idx, chosen, { reveal: false });
          host.saveSilent();
          host.renderStats();
          if (res && res.error) {
            host.toast(res.error, 'warn');
            return;
          }
          if (res) {
            updatePracticeJudgeInPlace(session, idx, q, displayOpts, res.entry);
            restorePracticeNormalInstantActions(session, idx, true);
            host.toast('已按新答案更新成绩与错题记录。', 'ok');
          }
        };
      }
    }
    if (feedback) {
      feedback.innerHTML = `<div class="feedback warn practice-edit-banner-p8"><b>正在修改答案</b> ｜ ${isSingleLike ? '直接点选新选项将自动重新判分；切题或关闭前可随时取消修改。' : '修改完成后点击「提交修改」重新判分；切题与重启会自动保留当前草稿。'}</div>`;
    }
  }

  function restorePracticeNormalInstantActions(session, idx, locked) {
    const actionsWrap = $('#p-actions-wrap');
    if (!actionsWrap || !session.instantMode || session.reciteMode) return;
    const isLast = idx >= session.questions.length - 1;
    actionsWrap.innerHTML = `
      <button type="button" class="ghost" id="p-prev" ${idx === 0 ? 'disabled' : ''}>上一题</button>
      <button type="button" class="ghost" id="p-next">${isLast ? '完成练习' : '下一题'}</button>
      <button type="button" class="primary" id="p-submit" ${locked ? 'disabled' : ''}>提交答案</button>
      <button type="button" class="ghost" id="p-reveal" ${locked ? 'disabled' : ''}>看答案</button>
    `;
    const prevBtn = $('#p-prev', actionsWrap);
    if (prevBtn) prevBtn.onclick = () => navigatePracticeTo(idx - 1);
    const nextBtn = $('#p-next', actionsWrap);
    if (nextBtn) nextBtn.onclick = () => { cancelAutoNext(); if (isLast) handlePracticeFinishSettle(); else navigatePracticeTo(idx + 1); };
  }

  function restorePracticeSelectionInPlace(q, chosenArr) {
    const wrap = $('#p-question-body-wrap');
    if (!wrap) return;
    const vals = Array.isArray(chosenArr) ? chosenArr : [];
    if (host && host.isMultiBlankQuestion(q)) {
      $$('.multi-blank-answer-input-v58914', wrap).forEach((inp, bIdx) => { inp.value = String(vals[bIdx] || ''); });
    } else if (host && host.isTextType(q.type)) {
      const el = $('.text-answer', wrap);
      if (el) el.value = vals.join('；');
    } else {
      const set = new Set(vals.map(v => String(v || '').trim().toUpperCase()));
      $$('.option', wrap).forEach(optEl => {
        const inp = $('input', optEl);
        const orig = String(optEl.dataset.originalKey || (inp && inp.value) || '').trim().toUpperCase();
        const checked = set.has(orig);
        if (inp) inp.checked = checked;
        optEl.classList.toggle('selected', checked);
      });
    }
  }

  function enterPracticeEditModeInPlace(session, idx, q, displayOpts) {
    const wrap = $('#p-question-body-wrap');
    const key = session.keys[idx];
    const sub = session.submittedMap && session.submittedMap[key];
    const editDraft = sub && sub.practiceEdit && Array.isArray(sub.practiceEdit.draft) ? sub.practiceEdit.draft : [];
    if (wrap) {
      $$('.option', wrap).forEach(o => { o.classList.remove('correct', 'wrong'); });
      $$('input, textarea', wrap).forEach(el => { el.disabled = false; });
      restorePracticeSelectionInPlace(q, editDraft);
    }
    bindPracticeEditInputHandlers(session, idx, q, displayOpts);
    renderPracticeEditActionsAndBanner(session, idx, q, displayOpts);
  }

  // 判题原地更新：绝不重写 #practice-card 或 #p-question-body-wrap，保持页面滚动位置纹丝不动（0.9.34）
  function updatePracticeJudgeInPlace(session, idx, q, displayOpts, entry) {
    const wrap = $('#p-question-body-wrap');
    const feedback = $('#p-feedback');
    if (wrap) {
      applyOptionVerdictClasses(wrap, q, displayOpts, (entry && entry.userAnswer) || [], !session.reciteMode);
      $$('input, textarea', wrap).forEach(el => { el.disabled = true; });
    }
    if (feedback) {
      feedback.innerHTML = buildPracticeFeedbackHtml(q, displayOpts, entry, session.reciteMode, session);
      bindPracticeAiAndSelfGrade(session, idx, q, displayOpts, entry);
    }
    const subBtn = $('#p-submit');
    const revBtn = $('#p-reveal');
    if (subBtn) subBtn.disabled = true;
    if (revBtn) revBtn.disabled = true;
    if (session.instantMode && !session.reciteMode && ($('#p-cancel-edit-btn') || $('#p-commit-edit-btn'))) {
      restorePracticeNormalInstantActions(session, idx, true);
    }

    // 批量模式复盘态：自动隐藏失效提交按钮行（0.9.4 B2）
    if (!session.instantMode && !session.reciteMode) {
      const { start } = getBatchBounds(session, idx);
      if (isBatchGroupSubmitted(session, start)) {
        const batchSubmitBtn = $('#p-batch-submit-btn');
        if (batchSubmitBtn) batchSubmitBtn.style.display = 'none';
        renderPracticeBatchBanner(session);
      }
    }

    updatePracticeHeaderAndSheetInPlace();
  }

  function renderPracticeBatchBanner(session) {
    const wrap = $('#p-batch-banner-wrap');
    if (!wrap) return;
    if (session.instantMode || session.reciteMode) {
      wrap.innerHTML = '';
      return;
    }
    const { start, end } = getBatchBounds(session);
    const submitted = isBatchGroupSubmitted(session, start);
    let drafted = 0;
    for (let i = start; i < end; i++) {
      const d = session.draftAnswers && session.draftAnswers[session.keys[i]];
      if (Array.isArray(d) && d.some(v => String(v || '').trim().length > 0)) drafted++;
    }
    const groupNo = Math.floor(start / session.batchSize) + 1;
    wrap.innerHTML = `
      <div class="batch-banner-p3">
        <span><b>第 ${groupNo} 组</b>（第 ${start + 1}–${end} 题） · ${submitted ? '本组已提交，当前为复盘态' : `已填 ${drafted} / ${end - start} 题`}</span>
        ${submitted && end < session.questions.length ? `<button type="button" class="primary mini-btn" id="p-next-batch-btn">进入下一组</button>` : ''}
      </div>
    `;
    const nextBatchBtn = $('#p-next-batch-btn', wrap);
    if (nextBatchBtn) nextBatchBtn.onclick = () => navigatePracticeTo(end);
  }

  function renderPracticeQuestionContent(resetScroll = true) {
    if (!host) return;
    const state = host.getState();
    const session = state.practiceSession;
    if (!session || !session.questions.length) return;

    aiRequestGen++;
    const idx = session.currentIndex;
    const key = session.keys[idx];
    const q = session.questions[idx];
    const bid = session.banks[key] || '';
    const prefs = ensurePrefs(state);
    const sub = session.submittedMap && session.submittedMap[key];
    const editingAnswer = isEditingAnswer(session, idx);
    const draft = editingAnswer
      ? sub.practiceEdit.draft.slice()
      : ((sub && sub.userAnswer) || (session.draftAnswers && session.draftAnswers[key]) || []);
    const displayOpts = isObjectiveDisplayType(q.type)
      ? getDisplayOptions(q, session.shuffleEnabled, session.sessionSeed, key)
      : [];

    const noted = hasPendingNote(state, bid, q.id);
    const fav = host.isFavorite(q.id, bid);
    const isLast = idx >= session.questions.length - 1;
    const isBatch = !session.instantMode && !session.reciteMode;
    const batchBounds = isBatch ? getBatchBounds(session, idx) : null;
    const batchSubmitted = isBatch ? isBatchGroupSubmitted(session, batchBounds.start) : false;
    const locked = !!session.reciteMode || (!!sub && !editingAnswer) || batchSubmitted;

    renderPracticeBatchBanner(session);

    // 操作栏从左到右：快速编辑 -> 待做笔记（在收藏左侧，双 span 对齐）-> 收藏 -> 斩题（仅开启斩题偏好时显示）
    const toolbarHtml = `
      <div class="question-toolbar-p3">
        <div class="qmeta" style="margin:0">
          <span class="pill">${escHtml(host.label(q.type))}</span>
          <span class="pill">${escHtml(q.category || '未分类')}</span>
          ${q.number ? `<span class="pill">原题号 ${escHtml(String(q.number))}</span>` : ''}
        </div>
        <div class="question-toolbar-actions-p3">
          <button type="button" class="tool-icon-btn" id="p-quick-edit-btn" title="快速编辑本题">
            <span class="icon-glyph" aria-hidden="true">✎</span><span class="btn-label">编辑</span>
          </button>
          <button type="button" class="tool-icon-btn ${noted ? 'is-active' : ''}" id="p-note-btn" title="${noted ? '移出待做笔记' : '加入待做笔记'}">
            <span class="icon-glyph" aria-hidden="true">${noted ? '✓' : '✎'}</span><span class="btn-label">${noted ? '已记笔记' : '记笔记'}</span>
          </button>
          <button type="button" class="tool-icon-btn ${fav ? 'is-active' : ''}" id="p-favorite-btn" title="${fav ? '取消收藏' : '收藏题目'}">
            <span class="icon-glyph" aria-hidden="true">${fav ? '★' : '☆'}</span><span class="btn-label">${fav ? '已收藏' : '收藏'}</span>
          </button>
          ${prefs.slashEnabled ? `
            <button type="button" class="tool-icon-btn is-danger" id="p-slash-btn" title="斩掉本题（练习跳过）">
              <span class="icon-glyph" aria-hidden="true">✕</span><span class="btn-label">斩题</span>
            </button>
          ` : ''}
        </div>
      </div>
    `;

    let inputAreaHtml = '';
    if (host.isMultiBlankQuestion(q)) {
      const inputs = q.blankAnswers.map((_, bIdx) => `
        <label class="multi-blank-answer-item-v58914">
          <span>第${bIdx + 1}空</span>
          <input class="text-answer multi-blank-answer-input-v58914" data-qid="${escHtml(q.id)}" data-blank-index-v58914="${bIdx}" value="${escHtml(String(draft[bIdx] || ''))}" placeholder="请输入第${bIdx + 1}空答案" ${locked ? 'disabled' : ''} />
        </label>
      `).join('');
      inputAreaHtml = `<div class="answer-input-wrap multi-blank-answer-list-v58914">${inputs}</div>`;
    } else if (host.isTextType(q.type)) {
      const val = draft.join('；');
      const placeholder = q.type === 'short' ? '请输入你的简答内容；提交后可对照参考答案。' : '请输入答案。';
      inputAreaHtml = q.type === 'short'
        ? `<div class="answer-input-wrap"><textarea class="text-answer" data-qid="${escHtml(q.id)}" placeholder="${placeholder}" ${locked ? 'disabled' : ''}>${escHtml(val)}</textarea></div>`
        : `<div class="answer-input-wrap"><input class="text-answer" data-qid="${escHtml(q.id)}" value="${escHtml(val)}" placeholder="${placeholder}" ${locked ? 'disabled' : ''} /></div>`;
    } else {
      inputAreaHtml = renderDisplayOptionsHtml(q, displayOpts, `p_q_${idx}`, draft, locked);
    }

    const bodyWrap = $('#p-question-body-wrap');
    if (bodyWrap) {
      bodyWrap.innerHTML = `
        ${toolbarHtml}
        <div class="question-title">${host.renderQuestionBody(q)}</div>
        ${inputAreaHtml}
      `;
    }

    // 底部操作按钮
    const actionsWrap = $('#p-actions-wrap');
    if (actionsWrap) {
      if (session.reciteMode) {
        // 背题模式：最后一题不显示“补答未提交”（0.9.22）
        actionsWrap.innerHTML = `
          <button type="button" class="ghost" id="p-prev" ${idx === 0 ? 'disabled' : ''}>上一题</button>
          <button type="button" class="primary" id="p-next">${isLast ? '完成背题' : '下一题'}</button>
        `;
      } else if (isBatch) {
        actionsWrap.innerHTML = `
          <button type="button" class="ghost" id="p-prev" ${idx === 0 ? 'disabled' : ''}>上一题</button>
          <button type="button" class="ghost" id="p-next">${isLast ? '结束结算' : '下一题'}</button>
          ${batchSubmitted ? '' : `<button type="button" class="primary" id="p-batch-submit-btn">提交本组（${batchBounds.start + 1}–${batchBounds.end}）</button>`}
        `;
      } else {
        actionsWrap.innerHTML = `
          <button type="button" class="ghost" id="p-prev" ${idx === 0 ? 'disabled' : ''}>上一题</button>
          <button type="button" class="ghost" id="p-next">${isLast ? '完成练习' : '下一题'}</button>
          <button type="button" class="primary" id="p-submit" ${locked ? 'disabled' : ''}>提交答案</button>
          <button type="button" class="ghost" id="p-reveal" ${locked ? 'disabled' : ''}>看答案</button>
        `;
      }
    }

    // 绑定选项与文本草稿保存
    if (bodyWrap && !locked) {
      $$('.option', bodyWrap).forEach(optEl => {
        optEl.onclick = () => {
          setTimeout(() => {
            $$('.option', bodyWrap).forEach(o => {
              const inp = $('input', o);
              if (inp) o.classList.toggle('selected', inp.checked);
            });
            const chosen = collectPracticeCurrentAnswer(q);
            setDraftAnswer(session, idx, chosen);
            host.saveSilent();
            updatePracticeHeaderAndSheetInPlace();
            // 批量模式单选/判断自动下一题
            if (isBatch && !batchSubmitted && prefs.batchAutoNext && (q.type === 'single' || q.type === 'judge')) {
              if (idx + 1 < batchBounds.end) {
                scheduleAutoNext(260, () => navigatePracticeTo(idx + 1));
              }
            }
          }, 0);
        };
      });
      $$('.text-answer', bodyWrap).forEach(el => {
        el.oninput = () => {
          const chosen = collectPracticeCurrentAnswer(q);
          setDraftAnswer(session, idx, chosen);
          host.saveSilent();
          updatePracticeHeaderAndSheetInPlace();
        };
      });
    }

    // 绑定工具栏按钮
    const quickEditBtn = $('#p-quick-edit-btn', bodyWrap);
    if (quickEditBtn) quickEditBtn.onclick = () => { cancelAutoNext(); openQuickEditModal(session, idx); };

    const noteBtn = $('#p-note-btn', bodyWrap);
    if (noteBtn) {
      noteBtn.onclick = () => {
        const added = togglePendingNote(state, bid, q.id, Date.now());
        host.saveSilent();
        noteBtn.classList.toggle('is-active', added);
        noteBtn.innerHTML = `<span class="icon-glyph" aria-hidden="true">${added ? '✓' : '✎'}</span><span class="btn-label">${added ? '已记笔记' : '记笔记'}</span>`;
        noteBtn.title = added ? '移出待做笔记' : '加入待做笔记';
        if (globalObj.MisakaWebLists && typeof globalObj.MisakaWebLists.updateBadges === 'function') {
          globalObj.MisakaWebLists.updateBadges();
        }
        host.toast(added ? '已加入待做笔记。' : '已移出待做笔记。', 'ok');
      };
    }

    const favBtn = $('#p-favorite-btn', bodyWrap);
    if (favBtn) {
      favBtn.onclick = () => {
        host.toggleFavorite(q.id, bid);
        const nowFav = host.isFavorite(q.id, bid);
        favBtn.classList.toggle('is-active', nowFav);
        favBtn.innerHTML = `<span class="icon-glyph" aria-hidden="true">${nowFav ? '★' : '☆'}</span><span class="btn-label">${nowFav ? '已收藏' : '收藏'}</span>`;
        favBtn.title = nowFav ? '取消收藏' : '收藏题目';
        updatePracticeHeaderAndSheetInPlace();
      };
    }

    const slashBtn = $('#p-slash-btn', bodyWrap);
    if (slashBtn) {
      slashBtn.onclick = () => {
        cancelAutoNext();
        aiRequestGen++;
        const aiRes = $('#p-ai-result');
        if (aiRes) aiRes.innerHTML = '';
        const res = slashCurrentQuestion(state, session, idx);
        flushPersistence();
        if (res.empty) {
          host.toast('本题已斩，当前队列已全部完成。', 'ok');
          host.exitPracticeFocus();
          $('#practice-card').classList.remove('has-split-shell-p3');
          $('#practice-card').innerHTML = '<div class="empty">当前练习队列已全部斩题或完成。</div>';
          host.renderAll();
          return;
        }
        host.toast('已斩掉本题，练习池将不再出现（考试仍全量）。', 'ok');
        renderPracticeShellAndCurrent();
      };
    }

    // 绑定底部导航与提交
    const prevBtn = $('#p-prev');
    if (prevBtn) prevBtn.onclick = () => navigatePracticeTo(idx - 1);

    const nextBtn = $('#p-next');
    if (nextBtn) {
      nextBtn.onclick = () => {
        cancelAutoNext();
        if (isLast) {
          handlePracticeFinishSettle();
        } else {
          navigatePracticeTo(idx + 1);
        }
      };
    }

    const submitBtn = $('#p-submit');
    if (submitBtn) {
      submitBtn.onclick = () => {
        cancelAutoNext();
        const chosen = collectPracticeCurrentAnswer(q);
        if (!host.hasAnswerValue(chosen)) {
          const fb = $('#p-feedback');
          if (fb) fb.innerHTML = '<div class="feedback warn">请先作答，再提交。</div>';
          return;
        }
        if (q.type === 'short') {
          setDraftAnswer(session, idx, chosen);
          host.saveSilent();
          updatePracticeJudgeInPlace(session, idx, q, displayOpts, { userAnswer: chosen, correct: false, autoScored: false, revealed: false, selfGraded: false });
          return;
        }
        const res = submitInstantQuestion(state, session, idx, chosen, { reveal: false });
        host.saveSilent();
        host.renderStats();
        if (res) {
          updatePracticeJudgeInPlace(session, idx, q, displayOpts, res.entry);
          if (res.shouldScheduleAutoNext) {
            scheduleAutoNext(650, () => navigatePracticeTo(idx + 1));
          }
        }
      };
    }

    const revealBtn = $('#p-reveal');
    if (revealBtn) {
      revealBtn.onclick = () => {
        // 防呆约束（0.9.7）：点看答案立即取消自动跳题，且不计入错题
        cancelAutoNext();
        const chosen = collectPracticeCurrentAnswer(q);
        const res = submitInstantQuestion(state, session, idx, chosen, { reveal: true });
        host.saveSilent();
        if (res) {
          updatePracticeJudgeInPlace(session, idx, q, displayOpts, res.entry);
        }
      };
    }

    const batchSubmitBtn = $('#p-batch-submit-btn');
    if (batchSubmitBtn) {
      batchSubmitBtn.onclick = () => {
        cancelAutoNext();
        submitBatchGroup(state, session, batchBounds.start);
        host.saveSilent();
        host.renderStats();
        const entry = session.submittedMap[key];
        updatePracticeJudgeInPlace(session, idx, q, displayOpts, entry);
      };
    }

    // 恢复已提交/背题反馈区（或正在修改答案的编辑态）
    const feedback = $('#p-feedback');
    if (editingAnswer) {
      bindPracticeEditInputHandlers(session, idx, q, displayOpts);
      renderPracticeEditActionsAndBanner(session, idx, q, displayOpts);
    } else if (session.reciteMode) {
      if (bodyWrap) applyOptionVerdictClasses(bodyWrap, q, displayOpts, [], false);
      if (feedback) {
        feedback.innerHTML = buildPracticeFeedbackHtml(q, displayOpts, null, true, session);
        bindPracticeAiAndSelfGrade(session, idx, q, displayOpts, null);
      }
    } else if (sub) {
      if (bodyWrap) applyOptionVerdictClasses(bodyWrap, q, displayOpts, sub.userAnswer || [], true);
      if (feedback) {
        feedback.innerHTML = buildPracticeFeedbackHtml(q, displayOpts, sub, false, session);
        bindPracticeAiAndSelfGrade(session, idx, q, displayOpts, sub);
      }
    } else if (feedback) {
      feedback.innerHTML = '';
    }

    updatePracticeHeaderAndSheetInPlace();

    // 只有切题时将右侧题目滚动容器置顶（0.9.34）
    if (resetScroll) {
      if (activeSplitCtx && activeSplitCtx.questionPane) {
        activeSplitCtx.questionPane.scrollTop = 0;
      }
      if (!isDualPaneActive() && typeof window !== 'undefined') {
        try { window.scrollTo(0, 0); } catch (_) {}
      }
    }
  }

  function navigatePracticeTo(targetIdx) {
    if (!host) return;
    cancelAutoNext();
    const state = host.getState();
    const session = state.practiceSession;
    if (!session || !session.questions.length) return;
    const clamped = Math.max(0, Math.min(session.questions.length - 1, Number(targetIdx)));
    if (clamped === session.currentIndex) return;
    session.currentIndex = clamped;
    touchSession(session);
    host.saveSilent();
    renderPracticeQuestionContent(true);
  }

  function handlePracticeExitKeep() {
    if (!host) return;
    cancelAutoNext();
    closeSheetDrawer();
    practiceViewActive = false;
    const state = host.getState();
    exitPracticeKeepSession(state);
    flushPersistence();
    if (globalObj.MisakaWebCloud && typeof globalObj.MisakaWebCloud.onLeavePracticeView === 'function') {
      globalObj.MisakaWebCloud.onLeavePracticeView();
    }
    activeSplitCtx = null;
    host.exitPracticeFocus();
    const card = $('#practice-card');
    if (card) {
      card.classList.remove('has-split-shell-p3');
      card.innerHTML = '<div class="empty">已保存练习现场，可随时从首页「继续训练」回到原题。</div>';
    }
    host.switchView(lastViewBeforePractice === 'dashboard' ? 'dashboard' : 'practice');
    host.renderAll();
    host.toast('已自动保存进度，可从首页继续训练。', 'ok');
  }

  function handlePracticeFinishSettle() {
    if (!host) return;
    cancelAutoNext();
    closeSheetDrawer();
    practiceViewActive = false;
    const state = host.getState();
    const settled = finishPracticeSettle(state);
    flushPersistence();
    if (globalObj.MisakaWebCloud && typeof globalObj.MisakaWebCloud.onLeavePracticeView === 'function') {
      globalObj.MisakaWebCloud.onLeavePracticeView();
    }
    activeSplitCtx = null;
    if (!settled) return;

    const card = $('#practice-card');
    if (card) {
      card.classList.remove('has-split-shell-p3');
      card.innerHTML = `
        <div class="score-card">
          <div class="metric"><span>已判题</span><b>${settled.answered}</b></div>
          <div class="metric"><span>正确</span><b>${settled.correct}</b></div>
          <div class="metric"><span>错误</span><b>${settled.wrong}</b></div>
          <div class="metric"><span>正确率</span><b>${settled.answered ? settled.accuracy + '%' : '—'}</b></div>
        </div>
        <div class="notice ok">${settled.record ? '本轮练习已结算，仅已判分题目写入学习记录。' : '本轮练习已结束（无新增已判分记录）。'}</div>
        <div class="actions">
          <button class="primary" id="back-practice-setup-p3" type="button">返回练习设置</button>
          <button class="ghost" id="again-practice-p3" type="button">按当前条件再练一次</button>
        </div>
      `;
      const backBtn = $('#back-practice-setup-p3', card);
      if (backBtn) backBtn.onclick = () => { host.exitPracticeFocus(); host.renderAll(); };
      const againBtn = $('#again-practice-p3', card);
      if (againBtn) againBtn.onclick = () => startPractice();
    }
    host.showNotice('练习完成', `已判 ${settled.answered} 道，正确率 ${settled.answered ? settled.accuracy + '%' : '—'}。`, 'ok');
    host.renderAll();
  }

  function openQuickEditModal(session, idx) {
    const state = host.getState();
    const q = session.questions[idx];
    if (!q) return;
    const isObj = isObjectiveDisplayType(q.type);
    const optionsText = (q.options || []).map(o => `${o.key}. ${o.text}`).join('\n');
    const optAnalysesInputs = isObj
      ? (q.options || []).map(o => `
          <label>
            <span>${escHtml(o.key)} 项解析</span>
            <input type="text" data-qe-opt-analysis="${escHtml(o.key)}" value="${escHtml(o.analysis || '')}" placeholder="可空" />
          </label>
        `).join('')
      : '';
    const answerVal = isObj ? (q.answer || []).join('') : (q.answer || []).join(' || ');

    const modal = openV2Modal(`
      <div class="misaka-v2-modal-head">
        <h3>快速编辑本题</h3>
        <button type="button" class="ghost mini-btn" id="qe-close-btn">关闭</button>
      </div>
      <div class="quick-edit-form-p3">
        <label>题型
          <select id="qe-type">
            <option value="single" ${q.type === 'single' ? 'selected' : ''}>单选题</option>
            <option value="multiple" ${q.type === 'multiple' ? 'selected' : ''}>多选题</option>
            <option value="judge" ${q.type === 'judge' ? 'selected' : ''}>判断题</option>
            <option value="blank" ${q.type === 'blank' ? 'selected' : ''}>填空题</option>
            <option value="short" ${q.type === 'short' ? 'selected' : ''}>简答题</option>
          </select>
        </label>
        <label>题干<textarea id="qe-question" rows="3">${escHtml(q.question || '')}</textarea></label>
        <label>答案（判断题支持填 正确/对/T/√ 或 A/B）<input id="qe-answer" type="text" value="${escHtml(answerVal)}" /></label>
        ${isObj ? `<label>选项（每行一项，如 A. 选项一）<textarea id="qe-options" rows="4">${escHtml(optionsText)}</textarea></label>` : ''}
        ${optAnalysesInputs ? `<div><b>逐项解析</b>${optAnalysesInputs}</div>` : ''}
        <label>总解析<textarea id="qe-analysis" rows="3">${escHtml(q.analysis || '')}</textarea></label>
        <label>分类<input id="qe-category" type="text" value="${escHtml(q.category || '')}" /></label>
      </div>
      <div class="misaka-v2-modal-actions">
        <button type="button" class="ghost" id="qe-cancel-btn">取消</button>
        <button type="button" class="primary" id="qe-save-btn">保存修改</button>
      </div>
    `);

    const close = () => closeV2Modal();
    $('#qe-close-btn', modal).onclick = close;
    $('#qe-cancel-btn', modal).onclick = close;
    $('#qe-save-btn', modal).onclick = () => {
      const nextType = $('#qe-type', modal).value;
      const optBox = $('#qe-options', modal);
      let nextOptions = q.options || [];
      if (optBox) {
        const analysisMap = {};
        $$('[data-qe-opt-analysis]', modal).forEach(inp => {
          analysisMap[String(inp.dataset.qeOptAnalysis || '').toUpperCase()] = inp.value.trim();
        });
        nextOptions = optBox.value.split('\n').map(l => l.trim()).filter(Boolean).map((line, i) => {
          const m = line.match(/^\s*([A-Ga-g])[.．、:：\s]+(.*)$/);
          const key = m ? m[1].toUpperCase() : String.fromCharCode(65 + i);
          const text = m ? m[2].trim() : line;
          const prev = (q.options || []).find(o => String(o.key).toUpperCase() === key);
          const analysis = Object.prototype.hasOwnProperty.call(analysisMap, key)
            ? analysisMap[key]
            : (prev ? prev.analysis || '' : '');
          return { key, text, analysis };
        });
      }
      applyQuickEditToQuestion(state, session, idx, {
        type: nextType,
        question: $('#qe-question', modal).value,
        answerRaw: $('#qe-answer', modal).value,
        options: nextOptions,
        analysis: $('#qe-analysis', modal).value,
        category: $('#qe-category', modal).value
      });
      flushPersistence();
      closeV2Modal();
      renderPracticeQuestionContent(false);
      host.toast('已更新题库与当前练习中的本题。', 'ok');
    };
  }

  function launchPracticeSession(newSession) {
    const state = host.getState();
    const activeView = document.querySelector('.view.active')?.id || 'practice';
    lastViewBeforePractice = activeView;
    const hadActiveWithSubmission = !!(state.practiceSession && sessionHasSubmittedAnswer(state.practiceSession));
    stashCurrentAndReplace(state, newSession);
    practiceViewActive = true;
    flushPersistence();
    host.switchView('practice');
    host.enterPracticeFocus();
    renderPracticeShellAndCurrent();
    if (hadActiveWithSubmission) {
      const cnt = Array.isArray(state.savedPractices) ? state.savedPractices.length : 0;
      host.toast(`已自动暂存原练习（${cnt}/${MAX_SAVED_PRACTICES}）并开始新练习。`, 'ok');
    } else {
      host.showNotice('练习开始', `${newSession.title} · 共 ${newSession.questions.length} 道题。`, 'ok');
    }
    renderHomeResumeBanner();
  }

  function promptConflictAndLaunch(newSession) {
    // 对齐鸿蒙 0.9.56：移除开始新练习时的阻塞弹窗，自动暂存最近 5 场有效未结束练习
    launchPracticeSession(newSession);
  }

  function startPractice(scopeOverride) {
    if (!host) return;
    const state = host.getState();
    const prefs = ensurePrefs(state);
    const selection = host.buildPracticeSelection(scopeOverride);
    if (!selection) return;
    if (selection.error) {
      $('#practice-card').innerHTML = `<div class="empty">${escHtml(selection.error)}</div>`;
      host.showNotice('无法开始练习', selection.error, 'warn');
      return;
    }

    // 练习抽题池过滤已斩题
    const filteredItems = filterPracticeItemsForSlashed(state, selection.items);
    if (!filteredItems.length) {
      const msg = selection.items.length > 0
        ? '当前筛选条件的题目均已斩题，无法开始练习（可在设置中关闭斩题或换个范围）。'
        : '当前筛选条件下没有题目。';
      $('#practice-card').innerHTML = `<div class="empty">${escHtml(msg)}</div>`;
      host.showNotice('无法开始练习', msg, 'warn');
      return;
    }

    const newSession = createPracticeSession({
      items: filteredItems,
      title: selection.scopeName,
      scopeType: selection.scopeType,
      scopeValue: selection.scopeValue,
      prefs,
      order: selection.order,
      startMode: selection.startMode,
      startIndex: selection.startIndex,
      progressKey: selection.progressKey,
      baseItemKeys: selection.baseItemKeys
    });
    promptConflictAndLaunch(newSession);
  }

  function startSingleQuestionPractice(bank, question, reciteModeOverride) {
    if (!host || !bank || !question) return;
    const state = host.getState();
    const prefs = ensurePrefs(state);
    const newSession = createPracticeSession({
      items: [{ sessionKey: `${bank.id}#${question.id}`, bankId: bank.id, bankName: bank.name, question }],
      title: `${bank.name || '单题'} · 单题练习`,
      scopeType: 'BANK',
      scopeValue: bank.id,
      prefs,
      reciteMode: reciteModeOverride !== undefined ? !!reciteModeOverride : prefs.reciteMode
    });
    promptConflictAndLaunch(newSession);
  }

  function startCustomPractice(opts) {
    if (!host || !opts || !Array.isArray(opts.items) || !opts.items.length) {
      if (host) host.toast('当前筛选条件下没有可练习的题目。', 'warn');
      return false;
    }
    const state = host.getState();
    const prefs = ensurePrefs(state);
    let items = opts.items.slice();
    if (opts.order === 'random') {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = items[i];
        items[i] = items[j];
        items[j] = tmp;
      }
    }
    const newSession = createPracticeSession({
      items,
      title: String(opts.title || '专项练习'),
      scopeType: opts.scopeType || 'BANK',
      scopeValue: opts.scopeValue || '',
      prefs,
      reciteMode: opts.reciteMode !== undefined ? !!opts.reciteMode : prefs.reciteMode,
      instantMode: opts.instantMode !== undefined ? !!opts.instantMode : prefs.instantMode,
      order: opts.order || 'sequence'
    });
    promptConflictAndLaunch(newSession);
    return true;
  }

  function resumeActivePractice() {
    if (!host) return;
    const state = host.getState();
    const session = state.practiceSession;
    if (!session || !Array.isArray(session.questions) || !session.questions.length) {
      host.toast('当前没有可继续的练习。', 'warn');
      return;
    }
    lastViewBeforePractice = document.querySelector('.view.active')?.id || 'dashboard';
    session.startedAt = Date.now();
    practiceViewActive = true;
    host.switchView('practice');
    host.enterPracticeFocus();
    renderPracticeShellAndCurrent();
  }

  // =========================================================================
  // 4. 考试模式 UI 控制（全量题库 + 独立选项乱序 + 可拖动分栏 + 仅文本刷新的倒计时）
  // =========================================================================

  function examSheetBtnClass(examState, idx) {
    const q = examState.items[idx];
    const ans = examState.answers[q.id] || [];
    const cls = [];
    if (idx === examState.activeIndex) cls.push('is-current');
    if (host && host.hasAnswerValue(ans)) cls.push('is-answered');
    return cls.join(' ');
  }

  function examAnsweredCount(examState) {
    if (!examState || !Array.isArray(examState.items)) return 0;
    return examState.items.filter(q => host && host.hasAnswerValue(examState.answers[q.id] || [])).length;
  }

  function updateExamTimerTextOnly() {
    if (!activeExam || !activeExam.deadline || activeExam.submitted) return;
    const leftMs = Math.max(0, activeExam.deadline - Date.now());
    const totalSec = Math.floor(leftMs / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const text = `剩余 ${m}:${String(s).padStart(2, '0')}`;
    const urgent = totalSec <= 60;

    // 严格仅更新文本节点与 urgent 样式，绝不重绘试卷或答题卡 DOM（0.9.5 A7）
    const setupTimer = $('#exam-timer');
    if (setupTimer) {
      setupTimer.textContent = text;
      setupTimer.classList.toggle('timer-urgent', urgent);
    }
    const focusTimer = $('#exam-focus-timer');
    if (focusTimer) {
      focusTimer.textContent = text;
      focusTimer.classList.toggle('timer-urgent', urgent);
    }
    if (leftMs <= 0) {
      submitExam(true);
    }
  }

  function jumpExamQuestion(targetIdx) {
    if (!activeExam || !activeExam.items.length) return;
    const clamped = Math.max(0, Math.min(activeExam.items.length - 1, Number(targetIdx)));
    const prevIdx = activeExam.activeIndex;
    activeExam.activeIndex = clamped;
    const card = $('#exam-card');
    if (card) {
      const prevEl = $(`#exam-q-${prevIdx + 1}`, card);
      if (prevEl) prevEl.classList.remove('is-active-exam-q');
      const targetEl = $(`#exam-q-${clamped + 1}`, card);
      if (targetEl) {
        targetEl.classList.add('is-active-exam-q');
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    if (activeSplitCtx && activeSplitCtx.kind === 'exam') {
      activeSplitCtx.updateSingleButton(prevIdx, examSheetBtnClass(activeExam, prevIdx));
      activeSplitCtx.updateSingleButton(clamped, examSheetBtnClass(activeExam, clamped));
    }
  }

  function renderExamSplitPaper() {
    if (!host || !activeExam) return;
    const card = $('#exam-card');
    if (!card) return;
    const total = activeExam.items.length;
    const timerText = activeExam.deadline ? ($('#exam-timer')?.textContent || '计时中') : '不限时';

    const questionsHtml = activeExam.items.map((q, i) => {
      const qKey = `exam#${i}#${q.id}`;
      const displayOpts = isObjectiveDisplayType(q.type)
        ? getDisplayOptions(q, activeExam.shuffleOptions, activeExam.sessionSeed, qKey)
        : [];
      const chosen = activeExam.answers[q.id] || [];
      let inputHtml = '';
      if (host.isMultiBlankQuestion(q)) {
        inputHtml = `<div class="answer-input-wrap multi-blank-answer-list-v58914">${q.blankAnswers.map((_, bIdx) => `
          <label class="multi-blank-answer-item-v58914">
            <span>第${bIdx + 1}空</span>
            <input class="text-answer multi-blank-answer-input-v58914" data-qid="${escHtml(q.id)}" data-blank-index-v58914="${bIdx}" value="${escHtml(String(chosen[bIdx] || ''))}" placeholder="请输入第${bIdx + 1}空答案" />
          </label>
        `).join('')}</div>`;
      } else if (host.isTextType(q.type)) {
        const val = chosen.join('；');
        inputHtml = q.type === 'short'
          ? `<div class="answer-input-wrap"><textarea class="text-answer" data-qid="${escHtml(q.id)}" placeholder="请输入简答内容">${escHtml(val)}</textarea></div>`
          : `<div class="answer-input-wrap"><input class="text-answer" data-qid="${escHtml(q.id)}" value="${escHtml(val)}" placeholder="请输入答案" /></div>`;
      } else {
        inputHtml = renderDisplayOptionsHtml(q, displayOpts, `exam_q_${i}_${q.id}`, chosen, false);
      }

      return `
        <div class="exam-q ${i === activeExam.activeIndex ? 'is-active-exam-q' : ''}" data-qid="${escHtml(q.id)}" data-exam-idx="${i}" id="exam-q-${i + 1}">
          <div class="qmeta">
            <span class="pill">${escHtml(host.label(q.type))}</span>
            <span class="pill">${escHtml(q.category || '未分类')}</span>
            <span class="pill">${host.scoreOf(q)}分</span>
          </div>
          <div class="question-title">${i + 1}. ${host.renderQuestionBody(q)}</div>
          ${inputHtml}
        </div>
      `;
    }).join('');

    const bodyHtml = `
      <div class="session-topbar-p3">
        <div class="session-topbar-left">
          <span class="session-topbar-title">${escHtml(activeExam.name)}</span>
          <span class="session-topbar-pill is-accent" id="exam-focus-timer">${escHtml(timerText)}</span>
          ${activeExam.shuffleOptions ? '<span class="session-topbar-pill">选项乱序</span>' : ''}
        </div>
        <div class="session-topbar-right">
          <button type="button" class="ghost mini-btn" id="exam-open-drawer-btn">答题卡</button>
          <button type="button" class="ghost mini-btn" id="exam-exit-focus">退出考试</button>
          <button type="button" class="danger mini-btn" id="exam-submit-focus">交卷评分</button>
        </div>
      </div>
      <div class="notice warn">考试中（全量题库抽题，不跳过已斩题）：多选题需完全一致才得分；支持 PageUp / PageDown 切题。</div>
      ${questionsHtml}
      <div class="exam-focus-actions"><button class="danger" id="exam-submit-focus-bottom" type="button">交卷评分</button></div>
    `;

    const splitCtx = mountSplitShell(card, {
      kind: 'exam',
      count: total,
      sheetTitle: '考试答题卡',
      getBtnClass: (i) => examSheetBtnClass(activeExam, i),
      onJump: (idx) => jumpExamQuestion(idx),
      bodyHtml
    });

    splitCtx.updateSheetClasses(
      (i) => examSheetBtnClass(activeExam, i),
      `已答 ${examAnsweredCount(activeExam)} / ${total}`
    );

    const openDrawerBtn = $('#exam-open-drawer-btn', card);
    if (openDrawerBtn) {
      openDrawerBtn.onclick = () => {
        openSheetDrawer(
          `考试答题卡（已答 ${examAnsweredCount(activeExam)} / ${total}）`,
          total,
          (i) => examSheetBtnClass(activeExam, i),
          (idx) => jumpExamQuestion(idx)
        );
      };
    }

    $('#exam-submit-focus', card).onclick = () => submitExam(false);
    $('#exam-submit-focus-bottom', card).onclick = () => submitExam(false);
    $('#exam-exit-focus', card).onclick = () => {
      if (confirm('退出本次考试？当前作答不会评分保存。')) {
        clearInterval(activeExam.timer);
        activeExam = null;
        activeSplitCtx = null;
        closeSheetDrawer();
        card.classList.remove('has-split-shell-p3');
        card.innerHTML = '<div class="empty">考试已退出，可重新配置后开始。</div>';
        const subBtn = $('#submit-exam-btn');
        if (subBtn) subBtn.disabled = true;
        const timerEl = $('#exam-timer');
        if (timerEl) { timerEl.textContent = '未开始'; timerEl.classList.remove('timer-urgent'); }
        host.exitExamFocus();
      }
    };

    // 原地更新单个题号状态，绝不重建答题卡 DOM
    $$('.exam-q .option', card).forEach(optEl => {
      optEl.onclick = () => setTimeout(() => {
        const box = optEl.closest('.exam-q');
        if (!box || !activeExam) return;
        const qid = box.dataset.qid;
        const qIdx = Number(box.dataset.examIdx);
        activeExam.answers[qid] = $$('input:checked', box).map(x => x.value);
        $$('.option', box).forEach(o => {
          const inp = $('input', o);
          if (inp) o.classList.toggle('selected', inp.checked);
        });
        if (activeSplitCtx && activeSplitCtx.kind === 'exam') {
          activeSplitCtx.updateSingleButton(qIdx, examSheetBtnClass(activeExam, qIdx));
          const metaEl = $('[data-sheet-meta]', activeSplitCtx.sheetPane);
          if (metaEl) metaEl.textContent = `已答 ${examAnsweredCount(activeExam)} / ${activeExam.items.length}`;
        }
      }, 0);
    });

    $$('.exam-q .text-answer', card).forEach(el => {
      el.oninput = () => {
        const box = el.closest('.exam-q');
        if (!box || !activeExam) return;
        const qid = box.dataset.qid;
        const qIdx = Number(box.dataset.examIdx);
        const q = activeExam.items[qIdx];
        if (!q) return;
        if (host.isMultiBlankQuestion(q)) {
          activeExam.answers[qid] = $$('.multi-blank-answer-input-v58914', box).map(inp => String(inp.value || '').trim());
        } else {
          const val = String(el.value || '').trim();
          activeExam.answers[qid] = val ? [val] : [];
        }
        if (activeSplitCtx && activeSplitCtx.kind === 'exam') {
          activeSplitCtx.updateSingleButton(qIdx, examSheetBtnClass(activeExam, qIdx));
          const metaEl = $('[data-sheet-meta]', activeSplitCtx.sheetPane);
          if (metaEl) metaEl.textContent = `已答 ${examAnsweredCount(activeExam)} / ${activeExam.items.length}`;
        }
      };
    });
  }

  function startExam() {
    if (!host) return;
    const cfg = readAndSaveExamConfigFromUi();
    const bank = host.activeBank();
    const examSession = createExamSession(bank, cfg);
    if (!examSession.items.length) {
      $('#exam-card').innerHTML = '<div class="empty">当前条件下没有题目。</div>';
      return;
    }
    if (activeExam && activeExam.timer) clearInterval(activeExam.timer);
    activeExam = examSession;

    if (activeExam.deadline > 0) {
      activeExam.timer = setInterval(updateExamTimerTextOnly, 1000);
      updateExamTimerTextOnly();
    } else {
      const t = $('#exam-timer');
      if (t) { t.textContent = '不限时'; t.classList.remove('timer-urgent'); }
    }
    const subBtn = $('#submit-exam-btn');
    if (subBtn) subBtn.disabled = false;
    document.body.classList.add('exam-focus');
    host.autoCollapseSidebar();
    host.updateShellLayout('exam');
    renderExamSplitPaper();
  }

  function submitExam(auto = false) {
    if (!host || !activeExam || activeExam.submitted) return;
    const state = host.getState();
    const card = $('#exam-card');
    // 同步收集文本题最新输入
    activeExam.items.forEach((q, i) => {
      if (!host.isTextType(q.type)) return;
      const box = card ? $(`#exam-q-${i + 1}`, card) : null;
      if (!box) return;
      if (host.isMultiBlankQuestion(q)) {
        activeExam.answers[q.id] = $$('.multi-blank-answer-input-v58914', box).map(inp => String(inp.value || '').trim());
      } else {
        const el = $('.text-answer', box);
        activeExam.answers[q.id] = el && el.value.trim() ? [el.value.trim()] : [];
      }
    });

    activeExam.submitted = true;
    clearInterval(activeExam.timer);
    closeSheetDrawer();
    activeSplitCtx = null;

    let got = 0;
    let totalScore = 0;
    let correct = 0;
    const details = [];
    const byType = {};

    activeExam.items.forEach(q => {
      const sc = host.scoreOf(q);
      totalScore += sc;
      const ans = activeExam.answers[q.id] || [];
      const evalRes = Adapter.evaluateWebQuestion(q, ans, q.answer);
      const ok = !!evalRes.correct;
      if (ok) {
        got += sc;
        correct++;
      }
      applyWrongBookSideEffect(state, activeExam.bankId, q.id, ok, ans);
      const detail = {
        questionId: q.id,
        question: String(q.question || '').slice(0, 120),
        type: q.type,
        category: q.category || '',
        chosen: ans.slice(),
        userAnswer: ans.slice(),
        answer: Array.isArray(q.answer) ? q.answer.slice() : [],
        correct: ok,
        score: ok ? sc : 0,
        fullScore: sc,
        time: new Date().toISOString(),
        sourceBankId: activeExam.bankId,
        sourceBankName: activeExam.bankName,
        nativeQuestion: cloneJson(q)
      };
      if (host.isMultiBlankQuestion(q)) {
        detail.blankAnswers = q.blankAnswers.map(g => g.slice());
        detail.userBlankAnswers = ans.slice();
      }
      details.push(detail);
      const k = q.type || 'single';
      byType[k] = byType[k] || { total: 0, correct: 0, score: 0, fullScore: 0 };
      byType[k].total++;
      if (ok) byType[k].correct++;
      byType[k].score += ok ? sc : 0;
      byType[k].fullScore += sc;
    });

    const acc = activeExam.items.length ? Math.floor((correct * 100) / activeExam.items.length) : 0;
    const rec = {
      id: `rec_exam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      name: activeExam.name,
      mode: '考试',
      bankId: activeExam.bankId,
      bankName: activeExam.bankName,
      total: activeExam.items.length,
      answered: examAnsweredCount(activeExam),
      correct,
      wrong: activeExam.items.length - correct,
      accuracy: acc,
      score: got,
      totalScore,
      passScore: activeExam.passScore,
      passed: got >= Number(activeExam.passScore || 0),
      autoSubmitted: !!auto,
      date: new Date().toISOString(),
      duration: Math.max(0, Math.round((Date.now() - activeExam.start) / 1000)),
      details,
      byType
    };

    state.records.unshift(rec);
    flushPersistence();
    const subBtn = $('#submit-exam-btn');
    if (subBtn) subBtn.disabled = true;
    const timerEl = $('#exam-timer');
    if (timerEl) { timerEl.textContent = auto ? '已自动交卷' : '已交卷'; timerEl.classList.remove('timer-urgent'); }

    renderExamResultView(activeExam, rec);
    host.renderAll();
  }

  function renderExamResultView(examSnapshot, rec) {
    const card = $('#exam-card');
    if (!card) return;
    card.classList.remove('has-split-shell-p3');
    const typeRows = Object.entries(rec.byType || {}).map(([t, v]) =>
      `<tr><td>${escHtml(host.label(t))}</td><td>${v.correct}/${v.total}</td><td>${Number(v.score.toFixed ? v.score.toFixed(1) : v.score)}/${v.fullScore}</td></tr>`
    ).join('');

    const wrongTotal = examSnapshot.items.filter((q, i) => !(rec.details[i] && rec.details[i].correct)).length;

    const itemsHtml = examSnapshot.items.map((q, i) => {
      const ans = examSnapshot.answers[q.id] || [];
      const ok = !!(rec.details[i] && rec.details[i].correct);
      const qKey = `exam#${i}#${q.id}`;
      const displayOpts = isObjectiveDisplayType(q.type)
        ? getDisplayOptions(q, examSnapshot.shuffleOptions, examSnapshot.sessionSeed, qKey)
        : [];

      const optHtml = isObjectiveDisplayType(q.type)
        ? renderDisplayOptionsHtml(q, displayOpts, `exam_res_${i}`, ans, true)
        : '';

      let ansLine = '';
      if (host.isMultiBlankQuestion(q)) {
        ansLine = host.renderMultiBlankComparison(q.blankAnswers, ans, true);
      } else if (isObjectiveDisplayType(q.type)) {
        const dispUser = mapAnswersForDisplay(q, ans, displayOpts).join(' / ') || '未作答';
        const dispExpected = mapAnswersForDisplay(q, q.answer || [], displayOpts).join(' / ') || '未识别答案';
        ansLine = `你的答案：<b>${escHtml(dispUser)}</b> ｜ 正确答案：<b>${escHtml(dispExpected)}</b>`;
      } else {
        ansLine = `你的答案：${escHtml(ans.join('；') || '未作答')} ｜ 参考答案：<b>${escHtml((q.answer || []).join('；') || '未提供')}</b>`;
      }

      return `
        <div class="exam-q" data-result-qid="${escHtml(q.id)}" data-result-correct="${ok ? '1' : '0'}">
          <div class="qmeta">
            <span class="pill">${escHtml(host.label(q.type))}</span>
            <span class="pill">${host.scoreOf(q)}分</span>
            <span class="pill">${ok ? '✓ 正确' : '✕ 错误'}</span>
          </div>
          <div class="question-title">${i + 1}. ${host.renderQuestionBody(q)}</div>
          ${optHtml}
          <div class="feedback ${ok ? 'ok' : 'bad'}">
            <div>${ansLine}</div>
            ${isObjectiveDisplayType(q.type) ? renderOptionAnalysesHtml(displayOpts) : ''}
            ${renderGeneralAnalysisHtml(q)}
          </div>
        </div>
      `;
    }).join('');

    card.innerHTML = `
      <div class="exam-focus-head">
        <div><b>考试结果</b><span>${escHtml(rec.name)}</span></div>
        <div class="exam-head-actions"><button class="primary focus-mini-btn" id="exam-back-setup-p3" type="button">返回考试设置</button></div>
      </div>
      <div class="score-card">
        <div class="metric"><span>得分</span><b>${rec.score}/${rec.totalScore}</b></div>
        <div class="metric"><span>结果</span><b>${rec.passed ? '合格' : '未合格'}</b></div>
        <div class="metric"><span>正确率</span><b>${rec.accuracy}%</b></div>
        <div class="metric"><span>用时</span><b>${rec.duration}秒</b></div>
      </div>
      <div class="notice ${rec.passed ? 'ok' : 'warn'}">${escHtml(rec.name)}：及格线 ${rec.passScore} 分，${rec.autoSubmitted ? '系统已自动交卷。' : '已交卷。'}</div>
      ${typeRows ? `<div class="table-wrap"><table><thead><tr><th>题型</th><th>正确</th><th>得分</th></tr></thead><tbody>${typeRows}</tbody></table></div>` : ''}
      <div class="exam-result-filter-bar">
        <label class="pref-toggle-item">
          <input type="checkbox" id="exam-result-wrong-only" />
          <span>只看错题（共 ${wrongTotal} 道错题）</span>
        </label>
        <span class="muted">共 ${examSnapshot.items.length} 题 · 已展示逐项解析与总解析</span>
      </div>
      <div id="exam-result-list-p3">${itemsHtml}</div>
    `;

    examSnapshot.items.forEach((q, i) => {
      if (!isObjectiveDisplayType(q.type)) return;
      const box = card.querySelectorAll('[data-result-qid]')[i];
      const qKey = `exam#${i}#${q.id}`;
      const displayOpts = getDisplayOptions(q, examSnapshot.shuffleOptions, examSnapshot.sessionSeed, qKey);
      applyOptionVerdictClasses(box, q, displayOpts, examSnapshot.answers[q.id] || [], true);
    });

    const wrongOnlyEl = $('#exam-result-wrong-only', card);
    if (wrongOnlyEl) {
      wrongOnlyEl.onchange = () => {
        const onlyWrong = !!wrongOnlyEl.checked;
        $$('[data-result-qid]', card).forEach(el => {
          const isCorrect = el.dataset.resultCorrect === '1';
          el.classList.toggle('is-hidden-by-filter', onlyWrong && isCorrect);
        });
      };
    }

    const backBtn = $('#exam-back-setup-p3', card);
    if (backBtn) backBtn.onclick = () => host.exitExamFocus();
  }

  // =========================================================================
  // 5. 全局事件绑定（PageUp/PageDown + 练习快捷键 + 横竖屏切换）
  // =========================================================================

  function bindGlobalListeners() {
    if (globalListenersBound || typeof document === 'undefined' || typeof window === 'undefined') return;
    globalListenersBound = true;

    // 媒体查询横竖屏切换：进入双栏时自动关闭窄屏答题卡抽屉，并保留作答和倒计时
    if (typeof window.matchMedia === 'function') {
      dualPaneMql = window.matchMedia(DUAL_PANE_MEDIA_QUERY);
      const onMediaChange = () => {
        if (activeSplitCtx) activeSplitCtx.syncViewport();
      };
      if (typeof dualPaneMql.addEventListener === 'function') {
        dualPaneMql.addEventListener('change', onMediaChange);
      } else if (typeof dualPaneMql.addListener === 'function') {
        dualPaneMql.addListener(onMediaChange);
      }
    }

    window.addEventListener('resize', () => {
      if (activeSplitCtx) activeSplitCtx.syncViewport();
    }, { passive: true });

    // PageUp / PageDown 翻页（练习 & 考试通用）+ 练习沉浸态快捷键
    document.addEventListener('keydown', (e) => {
      if (!host || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const inPractice = document.body.classList.contains('practice-focus');
      const inExam = document.body.classList.contains('exam-focus');
      if (!inPractice && !inExam) return;

      // 弹层打开时不截获键盘
      const modalRoot = $('#misaka-v2-modal-root');
      if (modalRoot && !modalRoot.classList.contains('is-hidden')) return;

      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        const delta = e.key === 'PageUp' ? -1 : 1;
        if (inPractice) {
          const s = host.getState().practiceSession;
          if (s && s.questions.length) navigatePracticeTo(s.currentIndex + delta);
        } else if (inExam && activeExam && !activeExam.submitted) {
          jumpExamQuestion(activeExam.activeIndex + delta);
        }
        return;
      }

      if (!inPractice) return;
      const target = e.target;
      const tag = (target && target.tagName || '').toUpperCase();
      const inputType = String(target && target.type || '').toLowerCase();
      const editable = target && (target.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['radio', 'checkbox', 'button', 'submit'].includes(inputType)));
      if (editable || (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' '))) return;

      const s = host.getState().practiceSession;
      if (!s || !s.questions.length) return;
      const q = s.questions[s.currentIndex];
      const clickReady = (sel) => {
        const b = $(sel);
        if (b && !b.disabled) { b.click(); return true; }
        return false;
      };
      if (e.key === 'ArrowLeft') { e.preventDefault(); clickReady('#p-prev'); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); clickReady('#p-next'); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!clickReady('#p-submit') && !clickReady('#p-batch-submit-btn')) clickReady('#p-next');
        return;
      }
      if (String(e.key || '').toLowerCase() === 'v') { e.preventDefault(); clickReady('#p-reveal'); return; }
      if (/^[1-7]$/.test(String(e.key || '').trim()) && q && isObjectiveDisplayType(q.type)) {
        const label = $$('#p-question-body-wrap .option')[Number(e.key) - 1];
        if (label) { e.preventDefault(); label.click(); }
      }
    });
  }

  function attach(bridgeHost) {
    host = bridgeHost;
    bindGlobalListeners();
    ensurePrefs(host.getState());
    ensureExamConfig(host.getState());
    restoreExamConfigUi();
    bindExamConfigPersistence();
    renderPracticePrefsUi();
    renderHomeResumeBanner();
  }

  function onRenderAll() {
    if (!host) return;
    renderHomeResumeBanner();
    renderPracticePrefsUi();
  }

  function isPendingAutoNext() {
    return pendingAutoNext;
  }

  const MisakaWebSession = {
    DUAL_PANE_MEDIA_QUERY,
    DEFAULT_PRACTICE_PREFS,
    DEFAULT_EXAM_CONFIG,
    MAX_SAVED_PRACTICES,
    // 纯逻辑 API（Node 回归直测）
    ensurePrefs,
    updatePracticePrefs,
    ensureExamConfig,
    getSavedSheetRatio,
    saveSheetRatio,
    isSlashed,
    addSlashed,
    filterPracticeItemsForSlashed,
    hasPendingNote,
    togglePendingNote,
    getDisplayOptions,
    mapAnswersForDisplay,
    computeSessionAccuracy,
    getBatchBounds,
    isBatchGroupSubmitted,
    createPracticeSession,
    setDraftAnswer,
    submitInstantQuestion,
    submitSubjectiveSelfGrade,
    submitBatchGroup,
    isEditingAnswer,
    getAnswerEditError,
    beginAnswerEdit,
    updateAnswerEditDraft,
    cancelAnswerEdit,
    replayWrongEntry,
    slashCurrentQuestion,
    exitPracticeKeepSession,
    finishPracticeSettle,
    stashCurrentAndReplace,
    switchSavedPractice,
    resumeSavedPracticeChecked,
    removeSavedPractice,
    sessionHasSubmittedAnswer,
    isValidWebPracticeSession,
    normalizeSavedPractices,
    observeActiveAt,
    resetObservedActiveAt,
    readSessionLastActiveAt,
    isPracticeViewActive,
    setPracticeViewActive,
    PracticeRetention,
    applyQuickEditToQuestion,
    filterExamQuestions,
    createExamSession,
    computeSplitMetrics,
    QuestionSplitLayout,
    OptionShuffle,
    AnswerJudge,
    // 浏览器 DOM 挂载 API
    attach,
    onRenderAll,
    startPractice,
    startSingleQuestionPractice,
    startCustomPractice,
    resumeActivePractice,
    startExam,
    submitExam,
    cancelAutoNext,
    scheduleAutoNext,
    isPendingAutoNext,
    renderHomeResumeBanner,
    renderPracticePrefsUi
  };

  globalObj.MisakaWebSession = MisakaWebSession;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebSession;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
