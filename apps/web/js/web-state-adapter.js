(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Storage = globalObj.MisakaWebStorage || (typeof require === 'function' ? require('./web-storage.js') : null);

  if (!Core) {
    throw new Error('[MisakaStateAdapter] MisakaCore is required before web-state-adapter.js');
  }

  const Models = Core.load('domain/Models');
  const BackupCodec = Core.load('state/BackupCodec');
  const JudgeResultRepair = Core.load('state/JudgeResultRepair');
  const AnswerJudge = Core.load('state/AnswerJudge');
  const PendingNotes = Core.load('state/PendingNotes');
  const BankGroups = Core.load('state/BankGroups');

  const HARMONY_TO_WEB_TYPE = {
    SINGLE: 'single',
    MULTIPLE: 'multiple',
    JUDGE: 'judge',
    BLANK: 'blank',
    SHORT: 'short'
  };

  const LOCAL_GRADING_SOURCES = new Set(['练习', '考试', '错题练习', '收藏练习', '今日复习']);

  function nowIso() {
    return new Date().toISOString();
  }

  function makeRandId(prefix = 'id') {
    if (globalObj.crypto && typeof globalObj.crypto.randomUUID === 'function') {
      return `${prefix}_${globalObj.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function toMillis(value, fallback = null) {
    if (value === null || value === undefined || value === '') return fallback;
    if (typeof value === 'number' && Number.isFinite(value)) return value > 0 ? value : fallback;
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  function toIsoOrEmpty(ms) {
    if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
      return new Date(ms).toISOString();
    }
    return '';
  }

  function mimeFromExt(ext) {
    const clean = String(ext || '').toLowerCase().replace(/^\./, '');
    if (clean === 'png') return 'image/png';
    if (clean === 'jpg' || clean === 'jpeg') return 'image/jpeg';
    if (clean === 'gif') return 'image/gif';
    if (clean === 'webp') return 'image/webp';
    if (clean === 'bmp') return 'image/bmp';
    return 'application/octet-stream';
  }

  function extFromMime(mimeSuffix) {
    const clean = String(mimeSuffix || '').toLowerCase();
    if (clean === 'jpeg' || clean === 'jpg') return 'jpg';
    if (clean === 'png' || clean === 'gif' || clean === 'webp' || clean === 'bmp') return clean;
    return 'bin';
  }

  function extFromPath(filePath) {
    const base = String(filePath || '').split('/').pop() || '';
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  }

  function uint8ToBase64(u8) {
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function sanitizeFileToken(raw, fallback = 'asset', maxLen = 80) {
    const safe = String(raw || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, maxLen);
    return safe.length > 0 ? safe : fallback;
  }

  // ---------- 1. Web 新增顶层字段初始化 ----------

  function ensureExtendedState(state) {
    if (!state || typeof state !== 'object') return state;
    if (!state.settings || typeof state.settings !== 'object' || Array.isArray(state.settings)) {
      state.settings = {};
    }
    if (!Array.isArray(state.pendingNotes)) {
      state.pendingNotes = [];
    } else {
      state.pendingNotes = state.pendingNotes
        .map(item => PendingNotes.parsePendingNote(item))
        .filter(Boolean)
        .map(n => ({ bankId: n.bankId, questionId: n.questionId, addedAt: n.addedAt }));
    }
    if (!Array.isArray(state.slashedQuestions)) {
      state.slashedQuestions = [];
    } else {
      state.slashedQuestions = state.slashedQuestions
        .filter(item => item && typeof item === 'object' && String(item.bankId || '').trim() && String(item.questionKey || '').trim())
        .map(item => ({
          bankId: String(item.bankId).trim(),
          questionKey: String(item.questionKey).trim(),
          slashedAt: Number(item.slashedAt || 0) || 0
        }));
    }
    if (!state.practiceSession || typeof state.practiceSession !== 'object' || Array.isArray(state.practiceSession)) {
      state.practiceSession = null;
    }
    if (!state.deferredPracticeSession || typeof state.deferredPracticeSession !== 'object' || Array.isArray(state.deferredPracticeSession)) {
      state.deferredPracticeSession = null;
    }
    if (!Array.isArray(state.savedPractices)) {
      state.savedPractices = [];
    } else {
      state.savedPractices = state.savedPractices.filter(s => s && typeof s === 'object' && !Array.isArray(s));
    }
    if (!Array.isArray(state.completedPracticeIds)) {
      state.completedPracticeIds = [];
    } else {
      state.completedPracticeIds = [...new Set(state.completedPracticeIds.map(x => String(x || '').trim()).filter(Boolean))];
    }
    if (!state.practiceSequentialProgress || typeof state.practiceSequentialProgress !== 'object' || Array.isArray(state.practiceSequentialProgress)) {
      state.practiceSequentialProgress = {};
    } else {
      const cleanProgress = {};
      for (const k of Object.keys(state.practiceSequentialProgress)) {
        const val = Number(state.practiceSequentialProgress[k]);
        if (k && Number.isFinite(val) && val >= 0) {
          cleanProgress[k] = Math.floor(val);
        }
      }
      state.practiceSequentialProgress = cleanProgress;
    }
    if (!state.wrongBook || typeof state.wrongBook !== 'object' || Array.isArray(state.wrongBook)) {
      state.wrongBook = {};
    }
    if (!state.favorites || typeof state.favorites !== 'object' || Array.isArray(state.favorites)) {
      state.favorites = {};
    }
    if (!Array.isArray(state.records)) {
      state.records = [];
    }
    if (!state.crossPlatformMeta || typeof state.crossPlatformMeta !== 'object') {
      state.crossPlatformMeta = { favoriteQuestions: {} };
    }
    if (!state.crossPlatformMeta.favoriteQuestions || typeof state.crossPlatformMeta.favoriteQuestions !== 'object') {
      state.crossPlatformMeta.favoriteQuestions = {};
    }
    return state;
  }

  // ---------- 2. 保留逐项解析 Option.analysis ----------

  function preserveOptionAnalysis(rawOptions, normalizedOptions) {
    const byKey = new Map();
    const byIndex = new Map();
    if (Array.isArray(rawOptions)) {
      rawOptions.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object') return;
        const analysis = String(raw.analysis || '').trim();
        if (!analysis) return;
        byIndex.set(idx, analysis);
        const k = String(raw.key || raw.label || raw.value || String.fromCharCode(65 + idx)).trim().toUpperCase();
        if (k && !byKey.has(k)) byKey.set(k, analysis);
      });
    } else if (rawOptions && typeof rawOptions === 'object') {
      Object.keys(rawOptions).forEach((k, idx) => {
        const raw = rawOptions[k];
        if (!raw || typeof raw !== 'object') return;
        const analysis = String(raw.analysis || '').trim();
        if (!analysis) return;
        const normKey = String(k || '').trim().toUpperCase();
        if (normKey) byKey.set(normKey, analysis);
        byIndex.set(idx, analysis);
      });
    }
    return (Array.isArray(normalizedOptions) ? normalizedOptions : []).map((opt, idx) => {
      if (!opt || typeof opt !== 'object') return opt;
      const keyUpper = String(opt.key || '').trim().toUpperCase();
      const existing = String(opt.analysis || '').trim();
      const restored = existing || byKey.get(keyUpper) || (
        Array.isArray(rawOptions) && rawOptions[idx] && typeof rawOptions[idx] === 'object' &&
        String(rawOptions[idx].key || rawOptions[idx].label || String.fromCharCode(65 + idx)).trim().toUpperCase() === keyUpper
          ? (byIndex.get(idx) || '')
          : ''
      );
      return {
        ...opt,
        key: String(opt.key || String.fromCharCode(65 + idx)),
        text: String(opt.text || ''),
        analysis: String(restored || '').trim()
      };
    });
  }

  // ---------- 3. Web <-> Harmony 领域模型双向映射 ----------

  function webQuestionToHarmony(webQ, index = 0) {
    const raw = webQ && typeof webQ === 'object' ? webQ : {};
    const hType = Models.parseQuestionType(String(raw.type || raw.questionType || raw.kind || ''));
    const hq = new Models.Question(String(raw.id || ''), hType, String(raw.question || ''));
    hq.number = raw.number !== undefined && raw.number !== null ? String(raw.number) : '';
    hq.options = (Array.isArray(raw.options) ? raw.options : []).map((o, j) => {
      if (typeof o === 'string') return new Models.Option(String.fromCharCode(65 + j), o, '');
      return new Models.Option(
        String(o && o.key || String.fromCharCode(65 + j)).trim().toUpperCase(),
        String(o && o.text || ''),
        String(o && o.analysis || '').trim()
      );
    });
    hq.answer = Array.isArray(raw.answer)
      ? raw.answer.map(x => String(x ?? '').trim()).filter(Boolean)
      : [];
    hq.blankAnswers = Array.isArray(raw.blankAnswers)
      ? raw.blankAnswers.map(g => Array.isArray(g) ? g.map(x => String(x ?? '').trim()).filter(Boolean) : [String(g ?? '').trim()].filter(Boolean))
      : [];
    hq.analysis = String(raw.analysis || '');
    hq.category = String(raw.category || raw.group || '');
    hq.images = (Array.isArray(raw.images) ? raw.images : [])
      .filter(img => img && typeof img === 'object')
      .map((img, k) => {
        const localPath = String(img.localPath || img.dataUrl || img.dataUri || img.src || '');
        return new Models.QuestionImage(
          String(img.id || `img_${k + 1}`),
          localPath,
          String(img.sourceName || img.name || `image_${k + 1}`),
          Number(img.order || k + 1) || (k + 1),
          img.width == null ? null : Number(img.width),
          img.height == null ? null : Number(img.height),
          Number(img.sizeBytes || 0) || 0
        );
      });
    const scoreNum = raw.score != null && raw.score !== '' ? Number(raw.score) : NaN;
    hq.score = Number.isFinite(scoreNum) && scoreNum > 0 ? scoreNum : null;
    hq.subject = String(raw.subject || '');
    hq.grade = String(raw.grade || '');
    hq.difficulty = String(raw.difficulty || '');
    hq.knowledgePoints = Array.isArray(raw.knowledgePoints) ? raw.knowledgePoints.slice() : [];
    hq.tags = Array.isArray(raw.tags) ? raw.tags.slice() : [];
    hq.source = String(raw.source || '');
    hq.sourceFileId = String(raw.sourceFileId || '');
    hq.version = Number(raw.version || 1) || 1;
    hq.reviewStatus = String(raw.reviewStatus || 'approved');
    hq.aiConfidence = raw.aiConfidence == null ? null : Number(raw.aiConfidence);
    hq.warnings = Array.isArray(raw.warnings) ? raw.warnings.slice() : [];
    return hq;
  }

  function harmonyQuestionToWeb(hq, index = 0, assetMetaByDataUrl = null) {
    const webType = HARMONY_TO_WEB_TYPE[hq.type] || 'single';
    const rawNum = hq.number !== undefined && hq.number !== null ? String(hq.number).trim() : '';
    const webImages = (hq.images || []).map((img, k) => {
      const dataUrl = /^data:image\//i.test(img.localPath || '') ? img.localPath : '';
      const meta = assetMetaByDataUrl && dataUrl ? assetMetaByDataUrl.get(dataUrl) : null;
      return {
        id: img.id || `img_${k + 1}`,
        localPath: dataUrl || img.localPath || '',
        dataUrl: dataUrl || '',
        sha256: meta ? meta.sha256 : '',
        sourceName: img.sourceName || `题目图片${k + 1}`,
        order: img.order || (k + 1),
        width: img.width ?? null,
        height: img.height ?? null,
        sizeBytes: img.sizeBytes || (meta ? meta.sizeBytes : 0)
      };
    });
    const webQ = {
      id: hq.id || makeRandId('q'),
      type: webType,
      number: rawNum || (index + 1),
      volume: '',
      group: hq.category || '',
      question: String(hq.question || ''),
      options: (hq.options || []).map(o => ({
        key: String(o.key || ''),
        text: String(o.text || ''),
        analysis: String(o.analysis || '').trim()
      })),
      answer: Array.isArray(hq.answer) ? hq.answer.slice() : [],
      analysis: String(hq.analysis || ''),
      category: String(hq.category || ''),
      images: webImages,
      score: hq.score == null ? undefined : hq.score,
      subject: hq.subject || '',
      grade: hq.grade || '',
      difficulty: hq.difficulty || '',
      knowledgePoints: Array.isArray(hq.knowledgePoints) ? hq.knowledgePoints.slice() : [],
      tags: Array.isArray(hq.tags) ? hq.tags.slice() : [],
      source: hq.source || '',
      sourceFileId: hq.sourceFileId || '',
      version: hq.version || 1,
      reviewStatus: hq.reviewStatus || 'approved',
      aiConfidence: hq.aiConfidence == null ? null : hq.aiConfidence,
      warnings: Array.isArray(hq.warnings) ? hq.warnings.slice() : []
    };
    if (Array.isArray(hq.blankAnswers) && hq.blankAnswers.length > 0) {
      webQ.blankAnswers = hq.blankAnswers.map(g => g.slice());
    }
    return webQ;
  }

  function webBankToHarmony(bank) {
    const hb = new Models.QuizBank(
      String(bank && bank.id || ''),
      String(bank && bank.name || '未命名题库'),
      Models.normalizeBankGroupName(bank && bank.groupName != null ? String(bank.groupName) : '')
    );
    hb.questions = (bank && Array.isArray(bank.questions) ? bank.questions : []).map((q, i) => webQuestionToHarmony(q, i));
    return hb;
  }

  function harmonyBankToWeb(hb, assetMetaByDataUrl = null) {
    const groupClean = Models.normalizeBankGroupName(hb.groupName);
    return {
      id: hb.id,
      name: hb.name,
      groupName: groupClean === Models.DEFAULT_BANK_GROUP_NAME ? '' : groupClean,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      questions: (hb.questions || []).map((q, i) => harmonyQuestionToWeb(q, i, assetMetaByDataUrl))
    };
  }

  function webStateToHarmonyCollections(state, questionMapper = webQuestionToHarmony, fallbackNow = Date.now()) {
    ensureExtendedState(state);
    const seenBankIds = new Set();
    const banks = [];
    for (const b of (state.banks || [])) {
      if (!b || typeof b !== 'object') continue;
      const bid = String(b.id || '');
      if (!bid || seenBankIds.has(bid)) continue;
      seenBankIds.add(bid);
      const hb = new Models.QuizBank(
        bid,
        String(b.name || '未命名题库'),
        Models.normalizeBankGroupName(b.groupName != null ? String(b.groupName) : '')
      );
      hb.questions = (b.questions || []).map((q, i) => questionMapper(q, i));
      banks.push(hb);
    }
    const bankById = new Map(banks.map(b => [b.id, b]));
    const qMapByBank = new Map();
    banks.forEach(b => {
      const qm = new Map();
      b.questions.forEach(q => qm.set(q.id, q));
      qMapByBank.set(b.id, qm);
    });

    const wrongBook = [];
    const seenWrong = new Set();
    for (const bid of Object.keys(state.wrongBook || {})) {
      const list = Array.isArray(state.wrongBook[bid]) ? state.wrongBook[bid] : [];
      const bank = bankById.get(bid);
      const qm = qMapByBank.get(bid);
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const qid = String(raw.id || '');
        if (!qid) continue;
        const wKey = `${bid}#${qid}`;
        if (seenWrong.has(wKey)) continue;
        const foundQ = qm ? qm.get(qid) : null;
        const q = raw.nativeQuestion && typeof raw.nativeQuestion === 'object'
          ? questionMapper(raw.nativeQuestion, 0)
          : (foundQ || null);
        if (!q) continue;
        if (foundQ && !q.id) q.id = foundQ.id;
        seenWrong.add(wKey);
        const ts = toMillis(raw.timestamp, null) || toMillis(raw.lastWrongAt, fallbackNow);
        const entry = new Models.WrongQuestionEntry(
          bid,
          bank ? bank.name : String(raw.bankName || ''),
          q,
          Array.isArray(raw.lastAnswer) ? raw.lastAnswer.map(x => String(x ?? '')) : [],
          String(raw.source || 'web'),
          ts
        );
        entry.wrongCount = Math.max(0, Number(raw.wrongCount ?? 1));
        entry.rightCount = Math.max(0, Number(raw.rightCount ?? 0));
        entry.reviewRightCount = Math.max(0, Number(raw.reviewRightCount ?? 0));
        entry.streakCorrectCount = Math.max(0, Number(raw.streakCorrectCount ?? 0));
        entry.lastWrongAt = toMillis(raw.lastWrongAt, ts) || ts;
        entry.lastWrongJudgeRepaired = !!raw.lastWrongJudgeRepaired;
        entry.lastCorrectAt = toMillis(raw.lastCorrectAt, null);
        entry.status = Models.normalizeWrongStatus(String(raw.status || '未掌握'));
        entry.lastReviewedAt = toMillis(raw.lastReviewedAt, null);
        entry.nextReviewAt = toMillis(raw.nextReviewAt, null);
        entry.reviewLevel = Math.max(0, Number(raw.reviewLevel ?? 0));
        wrongBook.push(entry);
      }
    }

    const favorites = [];
    const favMetaAll = (state.crossPlatformMeta && state.crossPlatformMeta.favoriteQuestions) || {};
    for (const bid of Object.keys(state.favorites || {})) {
      const qids = Array.isArray(state.favorites[bid]) ? state.favorites[bid] : [];
      const bank = bankById.get(bid);
      const qm = qMapByBank.get(bid);
      const metaForBank = favMetaAll[bid] || {};
      const seenFav = new Set();
      for (const qid of qids) {
        if (!qid || seenFav.has(qid)) continue;
        const meta = metaForBank[qid];
        const q = (qm && qm.get(qid)) || (meta && meta.question ? questionMapper(meta.question, 0) : null);
        if (!q) continue;
        seenFav.add(qid);
        const favoritedAt = toMillis(meta && meta.favoritedAt, fallbackNow) || fallbackNow;
        favorites.push(new Models.FavoriteQuestionEntry(bid, bank ? bank.name : '', q, favoritedAt));
      }
    }

    const records = [];
    const seenRecIds = new Set();
    for (const r of state.records || []) {
      if (!r || typeof r !== 'object') continue;
      const rid = String(r.id || makeRandId('rec'));
      if (seenRecIds.has(rid)) continue;
      seenRecIds.add(rid);
      const bid = r.bankId ? String(r.bankId) : null;
      const bank = bid ? bankById.get(bid) : null;
      const ts = toMillis(r.date || r.timestamp, fallbackNow) || fallbackNow;
      const source = String(r.nativeSource || r.mode || '练习');
      const title = String(r.nativeTitle || r.name || r.mode || '练习');
      const rec = new Models.StudyRecord(
        rid,
        String(r.bankName || (bank ? bank.name : '')),
        source,
        title,
        Number(r.total ?? (Array.isArray(r.details) ? r.details.length : 0)) || 0,
        Number(r.correct ?? 0) || 0,
        ts
      );
      rec.bankId = bid && bid.length > 0 ? bid : null;
      rec.durationSeconds = r.duration != null ? Number(r.duration) : null;
      rec.autoSubmitted = !!r.autoSubmitted;
      rec.startedAt = toMillis(r.startedAt, null);
      rec.earnedScore = r.nativeEarnedScore !== undefined ? r.nativeEarnedScore : (r.score == null ? null : Number(r.score));
      rec.totalScore = r.nativeTotalScore !== undefined ? r.nativeTotalScore : (r.totalScore == null ? null : Number(r.totalScore));
      rec.scopeType = r.scopeType || null;
      rec.scopeName = r.scopeName || null;
      rec.questionResults = (Array.isArray(r.details) ? r.details : []).map((d, idx) => {
        const srcBid = d.sourceBankId ? String(d.sourceBankId) : bid;
        const srcBank = srcBid ? bankById.get(srcBid) : null;
        const srcQm = srcBid ? qMapByBank.get(srcBid) : null;
        const foundQ = srcQm ? srcQm.get(String(d.questionId || '')) : null;
        const fallbackRaw = (d.nativeQuestion && typeof d.nativeQuestion === 'object')
          ? d.nativeQuestion
          : (foundQ || {
              id: d.questionId || `record_q_${idx}`,
              number: String(idx + 1),
              type: d.type || 'short',
              question: d.question || '',
              options: [],
              answer: Array.isArray(d.answer) ? d.answer : [],
              blankAnswers: Array.isArray(d.blankAnswers) ? d.blankAnswers : [],
              analysis: '',
              category: d.category || ''
            });
        const hq = fallbackRaw instanceof Models.Question ? fallbackRaw : questionMapper(fallbackRaw, idx);
        const userAns = Array.isArray(d.userAnswer) ? d.userAnswer.map(x => String(x ?? '')) : (Array.isArray(d.chosen) ? d.chosen.map(x => String(x ?? '')) : []);
        const ansText = d.nativeAnswerText != null
          ? String(d.nativeAnswerText)
          : (hq.answer && hq.answer.length ? hq.answer.join(' / ') : (Array.isArray(d.answer) ? d.answer.join(' / ') : ''));
        const res = new Models.StudyQuestionResult(hq, userAns, !!d.correct, ansText);
        res.userBlankAnswers = Array.isArray(d.userBlankAnswers) ? d.userBlankAnswers.map(x => String(x ?? '')) : [];
        res.earnedScore = d.nativeEarnedScore !== undefined ? d.nativeEarnedScore : (d.score == null ? null : Number(d.score));
        res.maxScore = d.nativeMaxScore !== undefined ? d.nativeMaxScore : (d.fullScore == null ? null : Number(d.fullScore));
        res.autoScored = d.autoScored !== false;
        res.sourceBankId = srcBid || null;
        res.sourceBankName = d.sourceBankName || (srcBank ? srcBank.name : null);
        return res;
      });
      records.push(rec);
    }

    const pendingNotes = (state.pendingNotes || [])
      .map(n => PendingNotes.parsePendingNote(n))
      .filter(Boolean);

    const slashedQuestions = (state.slashedQuestions || [])
      .map(s => new Models.SlashedQuestionEntry(s.bankId, s.questionKey, Number(s.slashedAt || 0)));

    return { banks, wrongBook, favorites, records, pendingNotes, slashedQuestions };
  }

  // ---------- 4. 判断题统一判分与历史误判修复 ----------

  function evaluateWebQuestion(webQuestion, userChosenArray, overrideAnswer = null) {
    const qInput = overrideAnswer && Array.isArray(overrideAnswer)
      ? { ...webQuestion, answer: overrideAnswer }
      : webQuestion;
    const hq = webQuestionToHarmony(qInput);
    const chosen = Array.isArray(userChosenArray) ? userChosenArray.map(x => String(x ?? '')) : [];
    const res = AnswerJudge.evaluateQuestion(hq, chosen);
    return {
      correct: res.correct,
      autoScored: res.autoScored,
      answerText: res.answerText,
      userAnswer: res.userAnswer,
      userBlankAnswers: res.userBlankAnswers
    };
  }

  function runLegacyJudgeRepairOnce(state) {
    ensureExtendedState(state);
    if (state.settings.judgeRepairedV0931) {
      return false;
    }
    const { banks, wrongBook } = webStateToHarmonyCollections(state);
    const qMapByBank = new Map();
    banks.forEach(b => {
      const m = new Map();
      b.questions.forEach(q => m.set(q.id, q));
      qMapByBank.set(b.id, m);
    });

    let changed = false;

    // 1) 修复学习记录中的判断题误判
    for (const rec of state.records || []) {
      if (!rec || typeof rec !== 'object' || !Array.isArray(rec.details)) continue;
      const rawSource = String(rec.nativeSource || rec.mode || '');
      const effectiveSource = LOCAL_GRADING_SOURCES.has(rawSource)
        ? rawSource
        : (rec.mode === '考试' ? '考试' : (rec.mode === '练习' ? '练习' : rawSource));
      if (!LOCAL_GRADING_SOURCES.has(effectiveSource)) continue;

      const hRec = new Models.StudyRecord(
        String(rec.id || ''),
        String(rec.bankName || ''),
        effectiveSource,
        String(rec.nativeTitle || rec.mode || '练习'),
        Number(rec.total || rec.details.length || 0),
        Number(rec.correct || 0),
        toMillis(rec.date || rec.timestamp, Date.now()) || Date.now()
      );
      hRec.earnedScore = rec.score == null ? null : Number(rec.score);
      hRec.questionResults = rec.details.map((d, idx) => {
        const srcBid = d.sourceBankId || rec.bankId || '';
        const qm = qMapByBank.get(srcBid);
        const foundQ = qm ? qm.get(String(d.questionId || '')) : null;
        const rawQ = (d.nativeQuestion && typeof d.nativeQuestion === 'object')
          ? d.nativeQuestion
          : (foundQ || { id: d.questionId || `q_${idx}`, type: d.type || 'judge', question: d.question || '', options: [], answer: Array.isArray(d.answer) ? d.answer : [] });
        const hq = rawQ instanceof Models.Question ? rawQ : webQuestionToHarmony(rawQ, idx);
        const userAns = Array.isArray(d.userAnswer) ? d.userAnswer : (Array.isArray(d.chosen) ? d.chosen : []);
        const ansText = d.nativeAnswerText != null ? String(d.nativeAnswerText) : '';
        const qr = new Models.StudyQuestionResult(hq, userAns.map(x => String(x ?? '')), !!d.correct, ansText);
        qr.autoScored = d.autoScored !== false;
        qr.earnedScore = d.score == null ? null : Number(d.score);
        qr.maxScore = d.fullScore == null ? null : Number(d.fullScore);
        return qr;
      });

      if (JudgeResultRepair.repairJudgeRecord(hRec)) {
        changed = true;
        rec.correct = hRec.correct;
        const baseDenom = rec.answered != null ? Number(rec.answered) : Number(rec.total || hRec.questionResults.length);
        if (rec.wrong != null) {
          rec.wrong = Math.max(0, baseDenom - rec.correct);
        }
        if (rec.accuracy != null && baseDenom > 0) {
          rec.accuracy = Math.round(rec.correct / baseDenom * 100);
        }
        if (hRec.earnedScore !== null && rec.score != null) {
          rec.score = hRec.earnedScore;
          if (rec.nativeEarnedScore !== undefined) rec.nativeEarnedScore = hRec.earnedScore;
          if (rec.passScore != null) rec.passed = rec.score >= Number(rec.passScore);
        }
        for (let i = 0; i < hRec.questionResults.length; i++) {
          const qr = hRec.questionResults[i];
          const detail = rec.details[i];
          if (detail && qr.correct && !detail.correct) {
            detail.correct = true;
            if (qr.earnedScore !== null && detail.score != null) {
              detail.score = qr.earnedScore;
              if (detail.nativeEarnedScore !== undefined) detail.nativeEarnedScore = qr.earnedScore;
            }
          }
        }
      }
    }

    // 2) 修复错题本中的判断题误判条目
    for (const bid of Object.keys(state.wrongBook || {})) {
      const list = Array.isArray(state.wrongBook[bid]) ? state.wrongBook[bid] : [];
      const qm = qMapByBank.get(bid);
      const nextList = [];
      for (const raw of list) {
        if (!raw || typeof raw !== 'object' || !raw.id) continue;
        const foundQ = qm ? qm.get(raw.id) : null;
        const rawQ = (raw.nativeQuestion && typeof raw.nativeQuestion === 'object') ? raw.nativeQuestion : foundQ;
        if (!rawQ) {
          nextList.push(raw);
          continue;
        }
        const hq = rawQ instanceof Models.Question ? rawQ : webQuestionToHarmony(rawQ, 0);
        const rawSrc = String(raw.source || 'web');
        const effectiveSrc = LOCAL_GRADING_SOURCES.has(rawSrc)
          ? rawSrc
          : (rawSrc === 'web' || rawSrc === 'web-backup' || rawSrc === 'web-export' || rawSrc === '' ? '练习' : rawSrc);
        const ts = toMillis(raw.timestamp, null) || toMillis(raw.lastWrongAt, Date.now()) || Date.now();
        const entry = new Models.WrongQuestionEntry(
          bid,
          String(raw.bankName || ''),
          hq,
          Array.isArray(raw.lastAnswer) ? raw.lastAnswer.map(x => String(x ?? '')) : [],
          effectiveSrc,
          ts
        );
        entry.wrongCount = Number(raw.wrongCount ?? 1);
        entry.rightCount = Number(raw.rightCount ?? 0);
        entry.lastWrongAt = toMillis(raw.lastWrongAt, ts) || ts;
        entry.lastCorrectAt = toMillis(raw.lastCorrectAt, null);
        entry.lastWrongJudgeRepaired = !!raw.lastWrongJudgeRepaired;

        const shouldRemove = JudgeResultRepair.repairJudgeWrongEntry(entry);
        if (entry.lastWrongJudgeRepaired !== !!raw.lastWrongJudgeRepaired || entry.wrongCount !== Number(raw.wrongCount ?? 1)) {
          changed = true;
        }
        if (!shouldRemove) {
          nextList.push({
            ...raw,
            wrongCount: entry.wrongCount,
            lastWrongJudgeRepaired: entry.lastWrongJudgeRepaired
          });
        }
      }
      state.wrongBook[bid] = nextList;
    }

    // 3) 若存在兼容格式的练习快照则一并修补
    if (state.practiceSession && typeof state.practiceSession === 'object') {
      if (JudgeResultRepair.repairJudgeSnapshot(state.practiceSession)) {
        changed = true;
      }
    }

    state.settings.judgeRepairedV0931 = true;
    return changed;
  }

  // ---------- 5. 同组重命名查重与删库级联清理 ----------

  function renameBankSafely(state, bankId, rawNewName, rawNewGroup) {
    ensureExtendedState(state);
    const banks = Array.isArray(state.banks) ? state.banks : [];
    const target = banks.find(b => b.id === bankId);
    if (!target) return null;

    const oldGroup = Models.normalizeBankGroupName(target.groupName != null ? String(target.groupName) : '');
    const targetGroupRaw = rawNewGroup !== undefined ? String(rawNewGroup ?? '') : (target.groupName != null ? String(target.groupName) : '');
    const cleanGroup = Models.normalizeBankGroupName(targetGroupRaw);

    const harmonyBanks = banks.map(webBankToHarmony);
    const uniqueName = Models.uniqueBankNameAmong(harmonyBanks, String(rawNewName || ''), cleanGroup, bankId, '未命名题库');

    target.name = uniqueName;
    target.groupName = cleanGroup === Models.DEFAULT_BANK_GROUP_NAME ? '' : cleanGroup;
    target.updatedAt = nowIso();

    // 同步学习记录中的库名快照
    for (const r of state.records || []) {
      if (!r || typeof r !== 'object') continue;
      if (r.bankId === bankId) {
        r.bankName = uniqueName;
      }
      if (Array.isArray(r.details)) {
        for (const d of r.details) {
          if (d && d.sourceBankId === bankId) {
            d.sourceBankName = uniqueName;
          }
        }
      }
    }

    // 同步 crossPlatformMeta 中的库名快照
    const favMeta = state.crossPlatformMeta && state.crossPlatformMeta.favoriteQuestions && state.crossPlatformMeta.favoriteQuestions[bankId];
    if (favMeta && typeof favMeta === 'object') {
      for (const qid of Object.keys(favMeta)) {
        if (favMeta[qid] && typeof favMeta[qid] === 'object') {
          favMeta[qid].bankName = uniqueName;
        }
      }
    }

    // 分组改变时清理不再存在题库的分组进度
    if (oldGroup !== cleanGroup) {
      const updatedHarmonyBanks = banks.map(webBankToHarmony);
      state.practiceSequentialProgress = BankGroups.updatedGroupProgress(
        state.practiceSequentialProgress || {},
        BankGroups.bankGroups(updatedHarmonyBanks),
        '',
        ''
      );
    }

    return { bank: target, oldGroup, newGroup: cleanGroup, name: uniqueName };
  }

  function sessionReferencesDeletedBank(session, deletedIdsSet) {
    if (!session || typeof session !== 'object') return false;
    if (session.scopeType === 'BANK' && deletedIdsSet.has(session.scopeValue)) return true;
    if (session.banks && typeof session.banks === 'object') {
      for (const key of Object.keys(session.banks)) {
        if (deletedIdsSet.has(session.banks[key])) return true;
      }
    }
    return false;
  }

  function cascadeDeleteBanks(state, deletedIdsInput) {
    ensureExtendedState(state);
    const deletedIdsSet = deletedIdsInput instanceof Set
      ? deletedIdsInput
      : new Set((Array.isArray(deletedIdsInput) ? deletedIdsInput : [deletedIdsInput]).filter(Boolean));
    if (!deletedIdsSet.size) return false;

    state.banks = (state.banks || []).filter(b => !deletedIdsSet.has(b.id));

    const nextWrongBook = {};
    for (const bid of Object.keys(state.wrongBook || {})) {
      if (!deletedIdsSet.has(bid)) nextWrongBook[bid] = state.wrongBook[bid];
    }
    state.wrongBook = nextWrongBook;

    const nextFavorites = {};
    for (const bid of Object.keys(state.favorites || {})) {
      if (!deletedIdsSet.has(bid)) nextFavorites[bid] = state.favorites[bid];
    }
    state.favorites = nextFavorites;

    if (state.crossPlatformMeta && state.crossPlatformMeta.favoriteQuestions) {
      const nextFavMeta = {};
      for (const bid of Object.keys(state.crossPlatformMeta.favoriteQuestions)) {
        if (!deletedIdsSet.has(bid)) nextFavMeta[bid] = state.crossPlatformMeta.favoriteQuestions[bid];
      }
      state.crossPlatformMeta.favoriteQuestions = nextFavMeta;
    }

    state.slashedQuestions = (state.slashedQuestions || []).filter(s => !deletedIdsSet.has(s.bankId));
    state.pendingNotes = (state.pendingNotes || []).filter(n => !deletedIdsSet.has(n.bankId));
    state.records = (state.records || []).filter(r => !r || !r.bankId || !deletedIdsSet.has(r.bankId));

    const nextProgress = {};
    for (const key of Object.keys(state.practiceSequentialProgress || {})) {
      const stripBank = key.startsWith('BANK:') ? key.slice(5) : key;
      if (!deletedIdsSet.has(key) && !deletedIdsSet.has(stripBank)) {
        nextProgress[key] = state.practiceSequentialProgress[key];
      }
    }
    const remainingHarmonyBanks = state.banks.map(webBankToHarmony);
    state.practiceSequentialProgress = BankGroups.updatedGroupProgress(
      nextProgress,
      BankGroups.bankGroups(remainingHarmonyBanks),
      '',
      ''
    );

    if (sessionReferencesDeletedBank(state.practiceSession, deletedIdsSet)) {
      state.practiceSession = null;
    }
    if (sessionReferencesDeletedBank(state.deferredPracticeSession, deletedIdsSet)) {
      state.deferredPracticeSession = null;
    }
    state.savedPractices = (state.savedPractices || []).filter(s => !sessionReferencesDeletedBank(s, deletedIdsSet));

    if (!state.banks.length) {
      state.activeBankId = '';
      state.settings.suppressDefaultBank = true;
    } else if (!state.banks.some(b => b.id === state.activeBankId)) {
      state.activeBankId = state.banks[0].id;
    }

    // 异步清理对应单题与题库 AI 缓存（若已产生）
    if (Storage && typeof Storage.getKv === 'function') {
      cleanupAiCachesForDeletedBanks(deletedIdsSet).catch(() => {});
    }

    return true;
  }

  async function cleanupAiCachesForDeletedBanks(deletedIdsSet) {
    const singleCache = await Storage.getKv('ai_single_cache', null);
    if (singleCache && typeof singleCache === 'object' && !Array.isArray(singleCache)) {
      let modified = false;
      const next = {};
      for (const k of Object.keys(singleCache)) {
        const entry = singleCache[k];
        if (entry && deletedIdsSet.has(entry.bankId)) {
          modified = true;
        } else {
          next[k] = entry;
        }
      }
      if (modified) await Storage.setKv('ai_single_cache', next);
    }
    const bankCache = await Storage.getKv('ai_bank_cache', null);
    if (bankCache && typeof bankCache === 'object' && !Array.isArray(bankCache)) {
      let modified = false;
      const next = {};
      for (const k of Object.keys(bankCache)) {
        if (deletedIdsSet.has(k)) {
          modified = true;
        } else {
          next[k] = bankCache[k];
        }
      }
      if (modified) await Storage.setKv('ai_bank_cache', next);
    }
  }

  // ---------- 6. v3 ZIP / JSON 完整备份双向导出与导入 ----------

  async function prepareQuestionForZipExport(webQ, idx, zipAssetsByPath, usedPaths) {
    const hq = webQuestionToHarmony(webQ, idx);
    const mdImgRe = /!\[([^\]]*)\]\((data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n\s]+))\)/gi;
    const seenDataUris = new Map();
    const collectedImages = [];

    for (let i = 0; i < (webQ.images || []).length; i++) {
      const img = webQ.images[i];
      if (!img || typeof img !== 'object') continue;
      let bytes = null;
      let ext = extFromPath(img.sourceName) || extFromPath(img.localPath) || 'png';
      const src = String(img.dataUrl || img.localPath || '').trim();
      if (/^data:image\//i.test(src)) {
        const parsed = /^data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n\s]+)$/i.exec(src);
        if (parsed) {
          ext = extFromMime(parsed[1]);
          bytes = BackupCodec.decodeBase64Bytes(parsed[2]);
        }
      } else if (img.sha256 && Storage && typeof Storage.getAssetBytesBySha256 === 'function') {
        bytes = await Storage.getAssetBytesBySha256(img.sha256);
      }
      const order = Number(img.order || (collectedImages.length + 1)) || (collectedImages.length + 1);
      const id = String(img.id || `img_${hq.id || idx}_${order}`);
      const sourceName = String(img.sourceName || `题目图片${order}.${ext}`);
      const hImg = new Models.QuestionImage(
        id,
        src,
        sourceName,
        order,
        img.width == null ? null : Number(img.width),
        img.height == null ? null : Number(img.height),
        bytes ? bytes.length : (Number(img.sizeBytes || 0) || 0)
      );
      if (bytes && bytes.length > 0) {
        const assetPath = allocateZipAssetPath(id, ext, bytes, zipAssetsByPath, usedPaths);
        hImg.localPath = assetPath;
        if (/^data:image\//i.test(src)) seenDataUris.set(src, hImg);
      }
      collectedImages.push(hImg);
    }

    let nextOrder = collectedImages.reduce((m, img) => Math.max(m, img.order || 0), 0) + 1;
    if (hq.question.toLowerCase().indexOf('data:image/') >= 0) {
      const originalText = hq.question;
      hq.question = hq.question.replace(mdImgRe, (_full, altRaw, dataUri, mimeRaw, b64Raw) => {
        const alt = String(altRaw || `题目图片${nextOrder}`).trim() || `题目图片${nextOrder}`;
        if (seenDataUris.has(dataUri)) {
          const baseAlt = alt.replace(/\.[^.]+$/, '');
          if (originalText.includes(`【${alt}】`) || (baseAlt && originalText.includes(`【${baseAlt}】`))) {
            return '';
          }
          return `\n【${alt}】\n`;
        }
        const ext = extFromMime(mimeRaw);
        const bytes = BackupCodec.decodeBase64Bytes(b64Raw);
        if (!bytes || bytes.length === 0) {
          return `【${alt}】`;
        }
        const safeQid = sanitizeFileToken(hq.id || `q${idx}`, 'q', 40);
        const id = sanitizeFileToken(`web_${safeQid}_${nextOrder}`, 'web_img', 80);
        const assetPath = allocateZipAssetPath(id, ext, bytes, zipAssetsByPath, usedPaths);
        const hImg = new Models.QuestionImage(id, assetPath, `${alt}.${ext}`, nextOrder, null, null, bytes.length);
        seenDataUris.set(dataUri, hImg);
        collectedImages.push(hImg);
        nextOrder += 1;
        return `\n【${alt}】\n`;
      }).replace(/\n{3,}/g, '\n\n').trim();
    }

    hq.images = collectedImages;
    return hq;
  }

  function allocateZipAssetPath(rawId, ext, bytes, zipAssetsByPath, usedPaths) {
    const safeId = sanitizeFileToken(rawId, 'asset', 80);
    const cleanExt = ext || 'bin';
    let candidate = `assets/${safeId}.${cleanExt}`;
    let n = 2;
    while (usedPaths.has(candidate)) {
      const existing = zipAssetsByPath.get(candidate);
      if (existing && bytesEqual(existing, bytes)) {
        return candidate;
      }
      candidate = `assets/${safeId}_${n}.${cleanExt}`;
      n += 1;
    }
    usedPaths.add(candidate);
    zipAssetsByPath.set(candidate, bytes);
    return candidate;
  }

  function bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  async function buildBackupZipPackage(state, selectedBanks = null, isFull = true, nowTs = Date.now()) {
    ensureExtendedState(state);
    if (!Storage || typeof Storage.buildZipBytes !== 'function') {
      throw new Error('ZIP 打包器未初始化');
    }

    const zipAssetsByPath = new Map();
    const usedPaths = new Set();
    const targetBanks = Array.isArray(selectedBanks) ? selectedBanks : (state.banks || []);
    const targetBankIds = new Set(targetBanks.map(b => b.id));

    const harmonyBanks = [];
    const harmonyQuestionByKey = new Map();
    for (const bank of targetBanks) {
      const hb = new Models.QuizBank(
        String(bank.id || ''),
        String(bank.name || '未命名题库'),
        Models.normalizeBankGroupName(bank.groupName != null ? String(bank.groupName) : '')
      );
      const qs = bank.questions || [];
      for (let i = 0; i < qs.length; i++) {
        const hq = await prepareQuestionForZipExport(qs[i], i, zipAssetsByPath, usedPaths);
        hb.questions.push(hq);
        harmonyQuestionByKey.set(`${hb.id}#${hq.id}`, hq);
      }
      harmonyBanks.push(hb);
    }

    let harmonyWrong = [];
    let harmonyFavs = [];
    let harmonyRecords = [];
    let pendingNotes = [];

    if (isFull) {
      const collections = webStateToHarmonyCollections(state);
      harmonyWrong = collections.wrongBook.filter(w => targetBankIds.has(w.bankId));
      harmonyFavs = collections.favorites.filter(f => targetBankIds.has(f.bankId));
      harmonyRecords = collections.records;
      for (const w of harmonyWrong) {
        const matched = harmonyQuestionByKey.get(`${w.bankId}#${w.question.id}`);
        if (matched) w.question = matched;
        else w.question = await prepareQuestionForZipExport(w.question, 0, zipAssetsByPath, usedPaths);
      }
      for (const f of harmonyFavs) {
        const matched = harmonyQuestionByKey.get(`${f.bankId}#${f.question.id}`);
        if (matched) f.question = matched;
        else f.question = await prepareQuestionForZipExport(f.question, 0, zipAssetsByPath, usedPaths);
      }
      for (const rec of harmonyRecords) {
        for (const qr of rec.questionResults) {
          const srcBid = qr.sourceBankId || rec.bankId || '';
          const matched = srcBid ? harmonyQuestionByKey.get(`${srcBid}#${qr.question.id}`) : null;
          if (matched) qr.question = matched;
          else qr.question = await prepareQuestionForZipExport(qr.question, 0, zipAssetsByPath, usedPaths);
        }
      }
      pendingNotes = collections.pendingNotes;
    }

    const registerAsset = (image) => {
      if (!image || !image.localPath) return null;
      if (zipAssetsByPath.has(image.localPath)) return image.localPath;
      return null;
    };

    const kind = isFull ? BackupCodec.BACKUP_KIND_FULL : BackupCodec.BACKUP_KIND_SELECTED;
    const activeId = isFull
      ? String(state.activeBankId || '')
      : (harmonyBanks[0] ? harmonyBanks[0].id : '');

    const backupRoot = BackupCodec.buildBackupJson(
      kind,
      harmonyBanks,
      activeId,
      harmonyWrong,
      harmonyFavs,
      harmonyRecords,
      isFull,
      isFull,
      isFull,
      registerAsset,
      nowTs,
      isFull ? (state.practiceSequentialProgress || {}) : {},
      isFull ? pendingNotes : []
    );

    if (isFull && (state.slashedQuestions || []).length > 0) {
      backupRoot['slashedQuestions'] = state.slashedQuestions.map(s =>
        Models.slashedEntryToJson(new Models.SlashedQuestionEntry(s.bankId, s.questionKey, Number(s.slashedAt || nowTs)))
      );
    }

    const backupJsonText = JSON.stringify(backupRoot, null, 2);
    const jsonBytes = new TextEncoder().encode(backupJsonText);
    const zipEntries = [{ name: 'backup.json', bytes: jsonBytes }];
    for (const [assetPath, bytes] of zipAssetsByPath.entries()) {
      zipEntries.push({ name: assetPath, bytes });
    }
    const zipBytes = Storage.buildZipBytes(zipEntries);

    return {
      zipBytes,
      backupJsonObj: backupRoot,
      backupJsonText,
      assetCount: zipAssetsByPath.size
    };
  }

  function triggerBytesDownload(fileName, bytes, mime = 'application/zip') {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return false;
    }
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  async function exportFullBackupZip(state, triggerDownload = true) {
    const pkg = await buildBackupZipPackage(state, state.banks || [], true, Date.now());
    const dateTag = new Date().toISOString().slice(0, 10);
    const fileName = `misaka-quiz-backup-v3-${dateTag}.zip`;
    if (triggerDownload) {
      triggerBytesDownload(fileName, pkg.zipBytes, 'application/zip');
    }
    return { ...pkg, fileName };
  }

  async function exportSelectedBanksZip(state, selectedBanks, triggerDownload = true) {
    const banks = Array.isArray(selectedBanks) ? selectedBanks : [];
    const pkg = await buildBackupZipPackage(state, banks, false, Date.now());
    const dateTag = new Date().toISOString().slice(0, 10);
    const fileName = banks.length === 1
      ? `misaka-quiz-bank-${sanitizeFileToken(banks[0].name || 'bank', 'bank', 60)}-${dateTag}.zip`
      : `misaka-quiz-banks-${dateTag}.zip`;
    if (triggerDownload) {
      triggerBytesDownload(fileName, pkg.zipBytes, 'application/zip');
    }
    return { ...pkg, fileName };
  }

  function convertHarmonyRecordToWeb(hr, assetMetaByDataUrl = null) {
    const details = (hr.questionResults || []).map(qr => {
      const webQ = harmonyQuestionToWeb(qr.question, 0, assetMetaByDataUrl);
      const userAns = Array.isArray(qr.userAnswer) ? qr.userAnswer.slice() : [];
      const userBlank = Array.isArray(qr.userBlankAnswers) ? qr.userBlankAnswers.slice() : [];
      const detail = {
        questionId: webQ.id,
        question: webQ.question,
        type: webQ.type,
        category: webQ.category || '',
        chosen: userBlank.length ? userBlank.slice() : userAns.slice(),
        userAnswer: userAns,
        answer: Array.isArray(webQ.answer) && webQ.answer.length
          ? webQ.answer.slice()
          : String(qr.answerText || '').split(/\s*(?:\/|；|;)\s*/).filter(Boolean),
        correct: !!qr.correct,
        score: qr.earnedScore == null ? (qr.correct ? 1 : 0) : Number(qr.earnedScore),
        fullScore: qr.maxScore == null ? 1 : Number(qr.maxScore),
        nativeEarnedScore: qr.earnedScore ?? null,
        nativeMaxScore: qr.maxScore ?? null,
        nativeAnswerText: qr.answerText ?? '',
        autoScored: qr.autoScored !== false,
        sourceBankId: qr.sourceBankId || hr.bankId || '',
        sourceBankName: qr.sourceBankName || hr.bankName || '',
        time: toIsoOrEmpty(hr.timestamp),
        nativeQuestion: webQ
      };
      if (Array.isArray(webQ.blankAnswers) && webQ.blankAnswers.length > 0) {
        detail.blankAnswers = webQ.blankAnswers.map(g => g.slice());
      }
      if (userBlank.length > 0 || (Array.isArray(webQ.blankAnswers) && webQ.blankAnswers.length > 0)) {
        detail.userBlankAnswers = userBlank.slice();
      }
      return detail;
    });
    const total = Number(hr.total || details.length || 0);
    const correct = Number(hr.correct || 0);
    return {
      id: hr.id || makeRandId('rec'),
      mode: hr.title || hr.source || '练习',
      nativeTitle: hr.title || '',
      nativeSource: hr.source || '',
      bankId: hr.bankId || '',
      bankName: hr.bankName || '',
      scopeType: hr.scopeType || null,
      scopeName: hr.scopeName || null,
      date: toIsoOrEmpty(hr.timestamp) || nowIso(),
      total,
      correct,
      wrong: Math.max(0, total - correct),
      answered: total,
      accuracy: total > 0 ? Math.round(correct / total * 100) : 0,
      duration: Number(hr.durationSeconds || 0),
      score: hr.earnedScore == null ? null : Number(hr.earnedScore),
      totalScore: hr.totalScore == null ? null : Number(hr.totalScore),
      nativeEarnedScore: hr.earnedScore ?? null,
      nativeTotalScore: hr.totalScore ?? null,
      passScore: null,
      passed: null,
      autoSubmitted: !!hr.autoSubmitted,
      startedAt: toIsoOrEmpty(hr.startedAt),
      details
    };
  }

  function convertHarmonyWrongToWeb(hw, assetMetaByDataUrl = null) {
    const webQ = harmonyQuestionToWeb(hw.question, 0, assetMetaByDataUrl);
    return {
      id: webQ.id,
      bankName: hw.bankName || '',
      wrongCount: Number(hw.wrongCount ?? 1),
      rightCount: Number(hw.rightCount ?? 0),
      reviewRightCount: Number(hw.reviewRightCount ?? 0),
      streakCorrectCount: Number(hw.streakCorrectCount ?? 0),
      lastWrongAt: toIsoOrEmpty(hw.lastWrongAt) || toIsoOrEmpty(hw.timestamp),
      lastWrongJudgeRepaired: !!hw.lastWrongJudgeRepaired,
      lastCorrectAt: toIsoOrEmpty(hw.lastCorrectAt),
      lastReviewedAt: toIsoOrEmpty(hw.lastReviewedAt),
      nextReviewAt: toIsoOrEmpty(hw.nextReviewAt),
      reviewLevel: Number(hw.reviewLevel ?? 0),
      lastAnswer: Array.isArray(hw.lastAnswer) ? hw.lastAnswer.slice() : [],
      source: hw.source || 'harmony',
      timestamp: Number(hw.timestamp || hw.lastWrongAt || 0),
      status: Models.normalizeWrongStatus(hw.status),
      nativeQuestion: webQ
    };
  }

  async function importBackupBytes(state, arrayBufferOrBytes, fileName = 'backup.zip', mode = 'merge', nowTs = Date.now()) {
    ensureExtendedState(state);
    const bytes = arrayBufferOrBytes instanceof Uint8Array
      ? arrayBufferOrBytes
      : new Uint8Array(arrayBufferOrBytes);

    if (bytes.length === 0) {
      throw new Error('导入失败：文件内容为空。');
    }

    const isZip = /\.zip$/i.test(String(fileName || '')) ||
      (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04);

    let jsonText = '';
    let zipAssets = new Map();

    if (isZip) {
      if (!Storage || typeof Storage.readZipArchive !== 'function') {
        throw new Error('ZIP 解压器未初始化');
      }
      const entries = await Storage.readZipArchive(bytes);
      let jsonBytes = entries.get('backup.json');
      if (!jsonBytes) {
        for (const [name, data] of entries.entries()) {
          if (/\.json$/i.test(name)) {
            jsonBytes = data;
            break;
          }
        }
      }
      if (!jsonBytes) {
        throw new Error('ZIP 备份中没有 backup.json');
      }
      jsonText = new TextDecoder('utf-8').decode(jsonBytes);
      for (const [name, data] of entries.entries()) {
        if (name.startsWith('assets/')) {
          zipAssets.set(name, data);
        }
      }
    } else {
      jsonText = new TextDecoder('utf-8').decode(bytes);
    }

    let parsedRoot = null;
    try {
      parsedRoot = JSON.parse(jsonText.trim());
    } catch (_) {
      parsedRoot = null;
    }

    const pendingAssets = [];
    const assetMetaByDataUrl = new Map();
    const writeAssetSync = (assetName, assetBytes) => {
      const ext = extFromPath(assetName) || 'png';
      const mime = mimeFromExt(ext);
      const dataUrl = `data:${mime};base64,${uint8ToBase64(assetBytes)}`;
      pendingAssets.push({ assetName, assetBytes, mime, dataUrl });
      return dataUrl;
    };

    const existingHarmonyBanks = mode === 'overwrite'
      ? []
      : (state.banks || []).map(webBankToHarmony);

    const outcome = BackupCodec.importBackupText(
      jsonText,
      existingHarmonyBanks,
      zipAssets,
      writeAssetSync,
      () => makeRandId('q'),
      nowTs
    );

    if (!outcome.ok) {
      throw new Error(outcome.message || '导入失败');
    }

    if (Storage && typeof Storage.putAssetBytes === 'function') {
      for (const item of pendingAssets) {
        const stored = await Storage.putAssetBytes(item.assetBytes, item.mime, item.assetName);
        assetMetaByDataUrl.set(item.dataUrl, {
          sha256: stored.sha256,
          sizeBytes: item.assetBytes.length
        });
      }
    }

    const importedWebBanks = outcome.banks.map(hb => harmonyBankToWeb(hb, assetMetaByDataUrl));

    // 按 oldBankId -> newBankId 映射 slashedQuestions（若备份中有携带）
    const remappedSlashed = [];
    if (parsedRoot && typeof parsedRoot === 'object' && Array.isArray(parsedRoot.slashedQuestions)) {
      const bankById = new Map(importedWebBanks.map(b => [b.id, b]));
      for (const raw of parsedRoot.slashedQuestions) {
        if (!raw || typeof raw !== 'object') continue;
        const oldBid = String(raw.bankId || '');
        const newBid = outcome.idMap.get(oldBid) || (mode === 'overwrite' && bankById.has(oldBid) ? oldBid : '');
        const qKey = String(raw.questionKey || '').trim();
        if (!newBid || !qKey) continue;
        remappedSlashed.push({
          bankId: newBid,
          questionKey: qKey,
          slashedAt: Number(raw.slashedAt || nowTs) || nowTs
        });
      }
    }

    const importedWrongByBank = {};
    for (const hw of outcome.wrongBook) {
      if (!importedWrongByBank[hw.bankId]) importedWrongByBank[hw.bankId] = [];
      importedWrongByBank[hw.bankId].push(convertHarmonyWrongToWeb(hw, assetMetaByDataUrl));
    }

    const importedFavIdsByBank = {};
    const importedFavMetaByBank = {};
    for (const hf of outcome.favorites) {
      if (!importedFavIdsByBank[hf.bankId]) importedFavIdsByBank[hf.bankId] = [];
      if (!importedFavIdsByBank[hf.bankId].includes(hf.question.id)) {
        importedFavIdsByBank[hf.bankId].push(hf.question.id);
      }
      if (!importedFavMetaByBank[hf.bankId]) importedFavMetaByBank[hf.bankId] = {};
      importedFavMetaByBank[hf.bankId][hf.question.id] = {
        favoritedAt: hf.favoritedAt || nowTs,
        question: harmonyQuestionToWeb(hf.question, 0, assetMetaByDataUrl)
      };
    }

    const importedRecords = outcome.records.map(hr => convertHarmonyRecordToWeb(hr, assetMetaByDataUrl));
    const importedNotes = outcome.pendingNotes.map(n => ({
      bankId: n.bankId,
      questionId: n.questionId,
      addedAt: n.addedAt
    }));

    if (mode === 'overwrite') {
      const prevSettings = state.settings && typeof state.settings === 'object' ? state.settings : {};
      const hasWebSettings = parsedRoot && typeof parsedRoot === 'object' &&
        BackupCodec.isWebBackupJson(parsedRoot) &&
        ((parsedRoot.webState && Object.prototype.hasOwnProperty.call(parsedRoot.webState, 'settings')) ||
          Object.prototype.hasOwnProperty.call(parsedRoot, 'webSettings') ||
          Object.prototype.hasOwnProperty.call(parsedRoot, 'settings'));
      const restoredSettings = hasWebSettings
        ? ((parsedRoot.webState && parsedRoot.webState.settings) || parsedRoot.webSettings || parsedRoot.settings || prevSettings)
        : prevSettings;

      state.banks = importedWebBanks;
      state.activeBankId = outcome.activeBankId || (importedWebBanks[0] ? importedWebBanks[0].id : '');
      state.wrongBook = importedWrongByBank;
      state.favorites = importedFavIdsByBank;
      state.crossPlatformMeta = { favoriteQuestions: importedFavMetaByBank };
      state.records = importedRecords;
      state.pendingNotes = importedNotes;
      state.slashedQuestions = remappedSlashed;
      state.practiceSequentialProgress = { ...(outcome.progress || {}) };
      state.practiceSession = null;
      state.deferredPracticeSession = null;
      state.savedPractices = [];
      state.settings = restoredSettings && typeof restoredSettings === 'object' ? { ...restoredSettings } : prevSettings;
    } else {
      state.banks = (state.banks || []).concat(importedWebBanks);
      for (const bid of Object.keys(importedWrongByBank)) {
        state.wrongBook[bid] = (state.wrongBook[bid] || []).concat(importedWrongByBank[bid]);
      }
      for (const bid of Object.keys(importedFavIdsByBank)) {
        state.favorites[bid] = [...new Set([...(state.favorites[bid] || []), ...importedFavIdsByBank[bid]])];
      }
      for (const bid of Object.keys(importedFavMetaByBank)) {
        state.crossPlatformMeta.favoriteQuestions[bid] = {
          ...(state.crossPlatformMeta.favoriteQuestions[bid] || {}),
          ...importedFavMetaByBank[bid]
        };
      }
      state.records = importedRecords.concat(state.records || []);
      const mergedHarmonyBanks = state.banks.map(webBankToHarmony);
      const mergedNotes = PendingNotes.readPendingNotes(
        [...(state.pendingNotes || []), ...importedNotes],
        mergedHarmonyBanks
      );
      state.pendingNotes = mergedNotes.map(n => ({ bankId: n.bankId, questionId: n.questionId, addedAt: n.addedAt }));
      const slashedMap = new Map();
      for (const s of [...(state.slashedQuestions || []), ...remappedSlashed]) {
        slashedMap.set(`${s.bankId}#${s.questionKey}`, s);
      }
      state.slashedQuestions = [...slashedMap.values()];
      state.practiceSequentialProgress = {
        ...(state.practiceSequentialProgress || {}),
        ...(outcome.progress || {})
      };
      if (outcome.activeBankId) {
        state.activeBankId = outcome.activeBankId;
      } else if (!state.activeBankId && importedWebBanks[0]) {
        state.activeBankId = importedWebBanks[0].id;
      }
    }

    ensureExtendedState(state);
    state.settings.judgeRepairedV0931 = true;

    return {
      ok: true,
      message: outcome.message,
      banksCount: importedWebBanks.length,
      questionsCount: importedWebBanks.reduce((n, b) => n + (b.questions ? b.questions.length : 0), 0),
      jsonText,
      outcome
    };
  }

  const MisakaStateAdapter = {
    ensureExtendedState,
    preserveOptionAnalysis,
    webQuestionToHarmony,
    harmonyQuestionToWeb,
    webBankToHarmony,
    harmonyBankToWeb,
    webStateToHarmonyCollections,
    convertHarmonyRecordToWeb,
    convertHarmonyWrongToWeb,
    evaluateWebQuestion,
    runLegacyJudgeRepairOnce,
    renameBankSafely,
    cascadeDeleteBanks,
    buildBackupZipPackage,
    exportFullBackupZip,
    exportSelectedBanksZip,
    importBackupBytes
  };

  globalObj.MisakaStateAdapter = MisakaStateAdapter;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaStateAdapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
