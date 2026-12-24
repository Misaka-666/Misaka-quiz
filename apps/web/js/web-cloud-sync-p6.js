(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Adapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);
  const Storage = globalObj.MisakaWebStorage || (typeof require === 'function' ? require('./web-storage.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebCloud] MisakaCore is required before web-cloud-sync-p6.js');
  }
  if (!Adapter) {
    throw new Error('[MisakaWebCloud] MisakaStateAdapter is required before web-cloud-sync-p6.js');
  }

  const CloudCodec = Core.load('state/CloudCodec');
  const CloudQueueMod = Core.load('state/CloudQueue');
  const PracticeData = Core.load('state/PracticeData');
  const PracticeRetention = Core.load('state/PracticeRetention');
  const DiagnosticsMod = Core.load('state/Diagnostics');
  const Models = Core.load('domain/Models');

  const KV_CLOUD_JOURNAL = 'cloud_journal';
  const KV_CLOUD_TOKEN_PREFIX = 'cloud_token_';
  const KV_PRE_CLOUD_BACKUP = 'pre_cloud_backup';
  const DEFAULT_CLOUD_URL = 'https://quiz.misaka.fan';
  const SHA_RE = /^[a-f0-9]{64}$/;
  const PROD_HTTPS_RE = /^https:\/\/[a-zA-Z0-9.-]+(:[0-9]{1,5})?$/;
  const LOCAL_HTTP_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:[0-9]{1,5})?$/i;

  // =========================================================================
  // 1. 工具：SHA-256（浏览器 SubtleCrypto / Node crypto 双端兼容）与 URL 校验
  // =========================================================================

  function normalizeSyncUrl(raw) {
    return String(raw || '').trim().replace(/\/+$/, '');
  }

  function isValidSyncUrl(url) {
    const clean = normalizeSyncUrl(url);
    if (!clean || clean.length > 160) return false;
    return PROD_HTTPS_RE.test(clean) || LOCAL_HTTP_RE.test(clean);
  }

  function hexFromBytes(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(16).padStart(2, '0');
    }
    return out;
  }

  async function sha256Hex(uint8) {
    const bytes = uint8 instanceof Uint8Array ? uint8 : new Uint8Array(uint8);
    if (globalObj.crypto && globalObj.crypto.subtle && typeof globalObj.crypto.subtle.digest === 'function') {
      const buf = await globalObj.crypto.subtle.digest('SHA-256', bytes);
      return hexFromBytes(new Uint8Array(buf));
    }
    if (typeof require === 'function') {
      const nodeCrypto = require('node:crypto');
      return nodeCrypto.createHash('sha256').update(bytes).digest('hex');
    }
    throw new Error('当前环境不支持 SHA-256 计算。');
  }

  function dataUrlToUint8(dataUrl) {
    const m = /^data:([^;,]+)?;base64,(.+)$/i.exec(String(dataUrl || ''));
    if (!m) return null;
    const b64 = m[2];
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function uint8ToDataUrl(bytes, mime = 'image/png') {
    let b64 = '';
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      b64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    } else {
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      b64 = btoa(bin);
    }
    return `data:${mime};base64,${b64}`;
  }

  function detectImageMime(bytes) {
    if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
    if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
    if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
    if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
    return 'image/png';
  }

  function tokenKvKey(url, device) {
    return `${KV_CLOUD_TOKEN_PREFIX}${normalizeSyncUrl(url).toLowerCase()}/${String(device || '')}`;
  }

  // =========================================================================
  // 2. Web state <-> 鸿蒙规范 Cloud Doc 确定性投影（严禁带入 AI 凭证/缓存/用量/本机设置）
  // =========================================================================

  function toMillis(v, fallback = 0) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (!v) return fallback;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
    const p = Date.parse(String(v));
    return Number.isFinite(p) && p > 0 ? p : fallback;
  }

  function wrongEntryToHarmonyJson(raw, fallbackBankId = '', fallbackQuestion = null) {
    if (!raw || typeof raw !== 'object') return false;
    if (raw.bankId && raw.question && typeof raw.question === 'object') {
      const parsed = Models.parseWrongEntry(raw);
      if (parsed) return Models.wrongEntryToJson(parsed);
    }
    const q = raw.nativeQuestion || raw.question || fallbackQuestion;
    if (!q) return false;
    const hq = Adapter.webQuestionToHarmony(q);
    const ts = toMillis(raw.timestamp, 0) || toMillis(raw.lastWrongAt, 1);
    const entry = new Models.WrongQuestionEntry(
      String(raw.bankId || fallbackBankId || ''),
      String(raw.bankName || ''),
      hq,
      Array.isArray(raw.lastAnswer) ? raw.lastAnswer.slice() : [],
      String(raw.source || 'web'),
      ts
    );
    entry.wrongCount = Math.max(0, Number(raw.wrongCount ?? 1));
    entry.rightCount = Math.max(0, Number(raw.rightCount ?? 0));
    entry.reviewRightCount = Math.max(0, Number(raw.reviewRightCount ?? 0));
    entry.streakCorrectCount = Math.max(0, Number(raw.streakCorrectCount ?? 0));
    entry.lastWrongAt = toMillis(raw.lastWrongAt, ts);
    entry.lastCorrectAt = toMillis(raw.lastCorrectAt, 0) || null;
    entry.lastReviewedAt = toMillis(raw.lastReviewedAt, 0) || null;
    entry.nextReviewAt = toMillis(raw.nextReviewAt, 0) || null;
    entry.reviewLevel = Math.max(0, Number(raw.reviewLevel ?? 0));
    entry.status = Models.normalizeWrongStatus(String(raw.status || '未掌握'));
    return Models.wrongEntryToJson(entry);
  }

  function harmonyWrongJsonToWeb(raw) {
    if (!raw || raw === false || typeof raw !== 'object') return false;
    const hw = Models.parseWrongEntry(raw);
    if (!hw || !hw.bankId || !hw.question || !hw.question.id) return false;
    return {
      id: hw.question.id,
      bankId: hw.bankId,
      bankName: hw.bankName,
      wrongCount: hw.wrongCount,
      rightCount: hw.rightCount,
      reviewRightCount: hw.reviewRightCount,
      streakCorrectCount: hw.streakCorrectCount,
      status: hw.status,
      lastAnswer: hw.lastAnswer.slice(),
      source: hw.source,
      timestamp: hw.timestamp,
      lastWrongAt: hw.lastWrongAt ? new Date(hw.lastWrongAt).toISOString() : '',
      lastCorrectAt: hw.lastCorrectAt ? new Date(hw.lastCorrectAt).toISOString() : '',
      lastReviewedAt: hw.lastReviewedAt ? new Date(hw.lastReviewedAt).toISOString() : '',
      nextReviewAt: hw.nextReviewAt ? new Date(hw.nextReviewAt).toISOString() : '',
      reviewLevel: hw.reviewLevel,
      nativeQuestion: Adapter.harmonyQuestionToWeb(hw.question, 0)
    };
  }

  function webSessionToCloudDoc(session) {
    if (!session || typeof session !== 'object' || !session.sessionId || !Array.isArray(session.questions) || !session.questions.length) {
      return {};
    }
    const questions = session.questions.map((q, idx) => Models.questionToJson(Adapter.webQuestionToHarmony(q, idx)));
    const keys = Array.isArray(session.keys) && session.keys.length === questions.length
      ? session.keys.slice()
      : questions.map((q, idx) => `${(session.banks && session.banks[q.id]) || 'bank'}#${q.id || idx}`);
    const banks = session.banks && typeof session.banks === 'object' ? { ...session.banks } : {};
    const keyToIndex = new Map();
    keys.forEach((k, i) => keyToIndex.set(k, i));

    const submittedMap = session.submittedMap && typeof session.submittedMap === 'object' ? session.submittedMap : {};
    const resultKeys = Object.keys(submittedMap).sort();
    const questionResults = resultKeys.map(k => {
      const r = submittedMap[k] || {};
      const qIdx = keyToIndex.has(k) ? keyToIndex.get(k) : -1;
      const webQ = qIdx >= 0 ? session.questions[qIdx] : null;
      const hQ = qIdx >= 0 ? questions[qIdx] : null;
      const sourceBankId = String(r.sourceBankId || banks[k] || '');
      const userAnswer = Array.isArray(r.userAnswer) ? r.userAnswer.slice() : [];
      const userBlankAnswers = Array.isArray(r.userBlankAnswers) ? r.userBlankAnswers.slice() : [];
      const correctAns = Array.isArray(r.correctAnswer)
        ? r.correctAnswer.slice()
        : (webQ && Array.isArray(webQ.answer) ? webQ.answer.slice() : []);
      const row = {
        questionId: String(r.questionId || (webQ && webQ.id) || (k.includes('#') ? k.split('#').slice(1).join('#') : k)),
        question: hQ || Models.questionToJson(Adapter.webQuestionToHarmony(webQ || {}, 0)),
        sourceBankId,
        sourceBankName: String(r.sourceBankName || session.sourceLabel || session.title || ''),
        userAnswer,
        userBlankAnswers,
        answerText: String(r.answerText || correctAns.join(' / ')),
        correctAnswer: correctAns,
        correct: !!r.correct,
        autoScored: r.autoScored !== false,
        revealed: !!r.revealed,
        selfGraded: !!r.selfGraded,
        score: Number(r.score || 0),
        fullScore: Number(r.fullScore || 1)
      };
      if (r.practiceEdit && typeof r.practiceEdit === 'object') {
        const pe = {
          before: r.practiceEdit.before === false || r.practiceEdit.before === null
            ? false
            : wrongEntryToHarmonyJson(r.practiceEdit.before, sourceBankId, webQ),
          submittedAt: Number(r.practiceEdit.submittedAt || 0)
        };
        if (Array.isArray(r.practiceEdit.draft)) {
          pe.draft = r.practiceEdit.draft.slice();
        }
        row.practiceEdit = pe;
      }
      return row;
    });

    const drafts = {};
    if (session.draftAnswers && typeof session.draftAnswers === 'object') {
      for (const dk of Object.keys(session.draftAnswers)) {
        if (Array.isArray(session.draftAnswers[dk])) {
          drafts[dk] = session.draftAnswers[dk].slice();
        }
      }
    }

    const answered = resultKeys.length;
    const correct = questionResults.filter(r => r.correct).length;
    const clampedIdx = Math.max(0, Math.min(questions.length - 1, Math.floor(Number(session.currentIndex ?? session.index ?? 0) || 0)));
    const mode = session.mode === 'batch_review' || session.instantMode === false ? 'batch_review' : 'instant_feedback';
    const batchGroupSize = Math.max(1, Number(session.batchGroupSize || session.batchSize || 10));
    const batchGroupStartIndex = mode === 'batch_review'
      ? Math.max(0, Math.min(clampedIdx, Math.floor(clampedIdx / batchGroupSize) * batchGroupSize))
      : 0;
    const optionShuffleSeed = Number(session.optionShuffleSeed ?? session.sessionSeed ?? 1);
    const sourceLabel = String(session.sourceLabel || session.title || '练习');
    const scopeName = String(session.scopeName || session.scopeValue || '');
    const lastActiveAt = toMillis(session.lastActiveAt, 0) || toMillis(session.startedAt, 0) || Date.now();
    return {
      version: 1,
      sessionId: String(session.sessionId),
      revision: String(session.revision || '1'),
      mode,
      index: clampedIdx,
      currentIndex: clampedIdx,
      instantMode: mode === 'instant_feedback',
      title: sourceLabel,
      sourceLabel,
      scopeType: String(session.scopeType || 'BANK'),
      scopeName,
      scopeValue: scopeName,
      sequentialBankId: String(session.sequentialBankId || ''),
      sequentialStartIndex: Number.isFinite(Number(session.sequentialStartIndex)) ? Number(session.sequentialStartIndex) : -1,
      sequentialNextIndex: Number.isFinite(Number(session.sequentialNextIndex)) ? Number(session.sequentialNextIndex) : -1,
      batchSubmitted: !!session.batchSubmitted,
      batchGroupSize,
      batchGroupStartIndex,
      batchSize: batchGroupSize,
      reciteMode: !!session.reciteMode,
      shuffleEnabled: !!session.shuffleEnabled,
      optionShuffleSeed,
      sessionSeed: optionShuffleSeed,
      transferred: !!session.transferred,
      elapsedMs: Number(session.elapsedMs || 0),
      startedAt: Number(session.startedAt || 0),
      lastActiveAt,
      isCurrent: session.isCurrent !== false,
      keys,
      banks,
      questions,
      drafts,
      resultKeys,
      results: {
        id: 'draft',
        bankName: '',
        source: '',
        title: '',
        total: 0,
        correct,
        timestamp: 0,
        autoSubmitted: false,
        answered,
        wrong: Math.max(0, answered - correct),
        questionResults
      }
    };
  }

  function cloudSessionDocToWeb(snap) {
    if (!snap || typeof snap !== 'object' || !snap.sessionId || !Array.isArray(snap.questions) || !snap.questions.length) {
      return null;
    }
    const questions = snap.questions.map((rawQ, idx) => {
      const hq = Models.parseQuestion(rawQ, idx);
      return Adapter.harmonyQuestionToWeb(hq, idx);
    });
    const keys = Array.isArray(snap.keys) ? snap.keys.slice() : questions.map(q => q.id);
    const banks = snap.banks && typeof snap.banks === 'object' ? { ...snap.banks } : {};
    const submittedMap = {};
    const draftAnswers = {};
    if (snap.drafts && typeof snap.drafts === 'object') {
      for (const dk of Object.keys(snap.drafts)) {
        if (Array.isArray(snap.drafts[dk])) {
          draftAnswers[dk] = snap.drafts[dk].slice();
        }
      }
    }
    const resultKeys = Array.isArray(snap.resultKeys) ? snap.resultKeys : [];
    const qResults = snap.results && Array.isArray(snap.results.questionResults) ? snap.results.questionResults : [];
    for (let i = 0; i < resultKeys.length; i++) {
      const k = String(resultKeys[i]);
      const r = qResults[i] || {};
      const uAns = Array.isArray(r.userAnswer) ? r.userAnswer.slice() : [];
      const uBlanks = Array.isArray(r.userBlankAnswers) ? r.userBlankAnswers.slice() : [];
      const entry = {
        questionId: String(r.questionId || (r.question && r.question.id) || ''),
        sourceBankId: String(r.sourceBankId || banks[k] || ''),
        sourceBankName: String(r.sourceBankName || ''),
        userAnswer: uAns,
        userBlankAnswers: uBlanks,
        correct: !!r.correct,
        autoScored: r.autoScored !== false,
        revealed: !!r.revealed,
        selfGraded: !!r.selfGraded,
        score: Number(r.earnedScore ?? r.score ?? 0),
        fullScore: Number(r.maxScore ?? r.fullScore ?? 1)
      };
      if (r.practiceEdit && typeof r.practiceEdit === 'object') {
        const before = r.practiceEdit.before === false || r.practiceEdit.before === null
          ? false
          : harmonyWrongJsonToWeb(r.practiceEdit.before);
        const pe = {
          before,
          submittedAt: Number(r.practiceEdit.submittedAt || 0),
          draft: Array.isArray(r.practiceEdit.draft) ? r.practiceEdit.draft.slice() : null
        };
        entry.practiceEdit = pe;
      }
      submittedMap[k] = entry;
      if (!draftAnswers[k]) {
        draftAnswers[k] = uAns.length ? uAns.slice() : uBlanks.slice();
      }
    }
    const rawIdx = snap.index !== undefined ? snap.index : snap.currentIndex;
    const clampedIdx = Math.max(0, Math.min(questions.length - 1, Math.floor(Number(rawIdx || 0) || 0)));
    const instantMode = snap.mode !== undefined ? snap.mode !== 'batch_review' : snap.instantMode !== false;
    const startedAt = Number(snap.startedAt || 0);
    const lastActiveAt = toMillis(snap.lastActiveAt, 0) || (startedAt > 0 ? startedAt : 0);
    const batchSize = Math.max(1, Number(snap.batchGroupSize || snap.batchSize || 5));
    const submittedGroups = {};
    if (!instantMode) {
      for (let i = 0; i < keys.length; i++) {
        if (submittedMap[keys[i]]) {
          submittedGroups[Math.floor(i / batchSize)] = true;
        }
      }
      if (snap.batchSubmitted) {
        submittedGroups[Math.floor(clampedIdx / batchSize)] = true;
      }
    }
    const seed = Number(snap.optionShuffleSeed ?? snap.sessionSeed ?? 1);
    const label = String(snap.sourceLabel || snap.title || '云端练习');
    const scopeName = String(snap.scopeName || snap.scopeValue || '');
    return {
      version: 1,
      sessionId: String(snap.sessionId),
      revision: String(snap.revision || '1'),
      title: label,
      sourceLabel: label,
      scopeType: String(snap.scopeType || 'BANK'),
      scopeName,
      scopeValue: scopeName,
      sequentialBankId: String(snap.sequentialBankId || ''),
      sequentialStartIndex: Number.isFinite(Number(snap.sequentialStartIndex)) ? Number(snap.sequentialStartIndex) : -1,
      sequentialNextIndex: Number.isFinite(Number(snap.sequentialNextIndex)) ? Number(snap.sequentialNextIndex) : -1,
      currentIndex: clampedIdx,
      instantMode,
      batchSubmitted: !!snap.batchSubmitted,
      batchSize,
      batchGroupSize: batchSize,
      reciteMode: !!snap.reciteMode,
      shuffleEnabled: !!snap.shuffleEnabled,
      sessionSeed: seed,
      optionShuffleSeed: seed,
      transferred: !!snap.transferred,
      elapsedMs: Number(snap.elapsedMs || 0),
      startedAt: startedAt || Date.now(),
      lastActiveAt,
      isCurrent: snap.isCurrent !== false,
      keys,
      banks,
      questions,
      draftAnswers,
      submittedMap,
      submittedGroups,
      batchSubmittedGroups: { ...submittedGroups }
    };
  }

  function webStateToCloudDoc(webState) {
    Adapter.ensureExtendedState(webState);
    // 复用 web-state-adapter.js 的权威双向映射（传 deterministic fallbackNow=1 避免误判改动）
    const collections = Adapter.webStateToHarmonyCollections(webState, Adapter.webQuestionToHarmony, 1);
    const banks = collections.banks.map(b => Models.bankToJson(b));
    const wrongBook = collections.wrongBook.map(e => Models.wrongEntryToJson(e));
    const favoriteQuestions = collections.favorites.map(e => Models.favoriteEntryToJson(e));
    const studyRecords = collections.records.map(r => Models.studyRecordToJson(r));

    const seenSlash = new Set();
    const slashedQuestions = [];
    for (const s of (webState.slashedQuestions || [])) {
      if (!s || !s.bankId || !s.questionKey) continue;
      const sk = `${s.bankId}#${s.questionKey}`;
      if (seenSlash.has(sk)) continue;
      seenSlash.add(sk);
      slashedQuestions.push(Models.slashedEntryToJson(new Models.SlashedQuestionEntry(String(s.bankId), String(s.questionKey), Number(s.slashedAt || 1))));
    }

    const seenNote = new Set();
    const pendingNotes = [];
    for (const n of (webState.pendingNotes || [])) {
      if (!n || !n.bankId || !n.questionId) continue;
      const nk = `${n.bankId}#${n.questionId}`;
      if (seenNote.has(nk)) continue;
      seenNote.add(nk);
      pendingNotes.push({ bankId: String(n.bankId), questionId: String(n.questionId), addedAt: Number(n.addedAt || 1) });
    }

    const savedPractices = (webState.savedPractices || [])
      .map(s => {
        const doc = webSessionToCloudDoc(s);
        if (doc && doc.sessionId) doc.isCurrent = false;
        return doc;
      })
      .filter(s => s && s.sessionId);

    const practiceSession = webSessionToCloudDoc(webState.practiceSession);
    if (practiceSession && practiceSession.sessionId) practiceSession.isCurrent = true;
    const deferredPracticeSession = webSessionToCloudDoc(webState.deferredPracticeSession);
    if (deferredPracticeSession && deferredPracticeSession.sessionId) deferredPracticeSession.isCurrent = true;

    return {
      banks,
      wrongBook,
      favoriteQuestions,
      slashedQuestions,
      studyRecords,
      pendingNotes,
      practiceSequentialProgress: { ...(webState.practiceSequentialProgress || {}) },
      completedPracticeIds: Array.isArray(webState.completedPracticeIds) ? webState.completedPracticeIds.slice() : [],
      savedPractices,
      practiceSession,
      deferredPracticeSession
    };
  }

  function applyCloudDocToWebState(webState, cloudDoc, assetMetaByDataUrl = null) {
    Adapter.ensureExtendedState(webState);
    if (!cloudDoc || typeof cloudDoc !== 'object') return webState;

    const banks = [];
    for (const rawB of (Array.isArray(cloudDoc.banks) ? cloudDoc.banks : [])) {
      const hb = Models.parseBank(rawB);
      if (hb) banks.push(Adapter.harmonyBankToWeb(hb, assetMetaByDataUrl));
    }

    const wrongBook = {};
    for (const rawW of (Array.isArray(cloudDoc.wrongBook) ? cloudDoc.wrongBook : [])) {
      const hw = Models.parseWrongEntry(rawW);
      if (!hw || !hw.bankId || !hw.question || !hw.question.id) continue;
      if (!wrongBook[hw.bankId]) wrongBook[hw.bankId] = [];
      const converted = Adapter.convertHarmonyWrongToWeb(hw, assetMetaByDataUrl);
      converted.bankId = hw.bankId;
      wrongBook[hw.bankId].push(converted);
    }

    const favorites = {};
    const favMeta = {};
    for (const rawF of (Array.isArray(cloudDoc.favoriteQuestions) ? cloudDoc.favoriteQuestions : [])) {
      const hf = Models.parseFavoriteEntry(rawF);
      if (!hf || !hf.bankId || !hf.question || !hf.question.id) continue;
      if (!favorites[hf.bankId]) favorites[hf.bankId] = [];
      if (!favorites[hf.bankId].includes(hf.question.id)) favorites[hf.bankId].push(hf.question.id);
      if (!favMeta[hf.bankId]) favMeta[hf.bankId] = {};
      favMeta[hf.bankId][hf.question.id] = {
        favoritedAt: hf.favoritedAt || 1,
        question: Adapter.harmonyQuestionToWeb(hf.question, 0, assetMetaByDataUrl)
      };
    }

    const slashedQuestions = [];
    for (const rawS of (Array.isArray(cloudDoc.slashedQuestions) ? cloudDoc.slashedQuestions : [])) {
      const hs = Models.parseSlashedEntry(rawS);
      if (hs) slashedQuestions.push({ bankId: hs.bankId, questionKey: hs.questionKey, slashedAt: hs.slashedAt });
    }

    const pendingNotes = (Array.isArray(cloudDoc.pendingNotes) ? cloudDoc.pendingNotes : [])
      .filter(n => n && n.bankId && n.questionId)
      .map(n => ({ bankId: String(n.bankId), questionId: String(n.questionId), addedAt: Number(n.addedAt || 1) }));

    const records = [];
    for (const rawR of (Array.isArray(cloudDoc.studyRecords) ? cloudDoc.studyRecords : [])) {
      const hr = Models.parseStudyRecord(rawR);
      if (!hr) continue;
      records.push(Adapter.convertHarmonyRecordToWeb(hr, assetMetaByDataUrl));
    }

    webState.banks = banks;
    if (!banks.some(b => b.id === webState.activeBankId)) {
      webState.activeBankId = banks[0] ? banks[0].id : '';
    }
    webState.wrongBook = wrongBook;
    webState.favorites = favorites;
    webState.crossPlatformMeta = { favoriteQuestions: favMeta };
    webState.slashedQuestions = slashedQuestions;
    webState.pendingNotes = pendingNotes;
    webState.records = records;
    webState.practiceSequentialProgress = { ...(cloudDoc.practiceSequentialProgress || {}) };
    webState.completedPracticeIds = Array.isArray(cloudDoc.completedPracticeIds) ? cloudDoc.completedPracticeIds.slice() : [];
    webState.practiceSession = cloudSessionDocToWeb(cloudDoc.practiceSession);
    webState.deferredPracticeSession = cloudSessionDocToWeb(cloudDoc.deferredPracticeSession);
    webState.savedPractices = (Array.isArray(cloudDoc.savedPractices) ? cloudDoc.savedPractices : [])
      .map(cloudSessionDocToWeb)
      .filter(Boolean);
    if (globalObj.MisakaWebSession && typeof globalObj.MisakaWebSession.observeActiveAt === 'function') {
      if (webState.practiceSession) globalObj.MisakaWebSession.observeActiveAt(webState.practiceSession.lastActiveAt);
      if (webState.deferredPracticeSession) globalObj.MisakaWebSession.observeActiveAt(webState.deferredPracticeSession.lastActiveAt);
      for (const s of webState.savedPractices) {
        globalObj.MisakaWebSession.observeActiveAt(s.lastActiveAt);
      }
    }
    return webState;
  }

  // =========================================================================
  // 3. 传输层 WebCloudTransport（对齐鸿蒙 CloudTransport.ets + SHA-256 题图去重）
  // =========================================================================

  const memTokens = new Map(); // kvKey -> token

  async function saveToken(url, device, token) {
    const k = tokenKvKey(url, device);
    memTokens.set(k, token);
    if (Storage && typeof Storage.setKv === 'function') {
      await Storage.setKv(k, token);
    }
  }

  async function loadToken(url, device) {
    const k = tokenKvKey(url, device);
    if (memTokens.has(k)) return memTokens.get(k);
    if (Storage && typeof Storage.getKv === 'function') {
      const v = await Storage.getKv(k);
      if (typeof v === 'string' && SHA_RE.test(v)) {
        memTokens.set(k, v);
        return v;
      }
    }
    throw new CloudCodec.CloudAuthError();
  }

  async function removeToken(url, device) {
    const k = tokenKvKey(url, device);
    memTokens.delete(k);
    if (Storage && typeof Storage.deleteKv === 'function') {
      await Storage.deleteKv(k).catch(() => {});
    }
  }

  class WebCloudTransport {
    constructor(journal, fetchImpl = null) {
      this.url = normalizeSyncUrl(journal && journal.url);
      this.device = String((journal && journal.device) || '');
      this.customFetch = typeof fetchImpl === 'function' ? fetchImpl : null;
      this.active = true;
      this.uploadCache = new Map(); // localPath -> sha256
      this.assetMetaByDataUrl = new Map(); // dataUrl -> { sha256, sizeBytes }
    }

    stop(remove = false) {
      this.active = false;
      if (remove && this.device) {
        removeToken(this.url, this.device).catch(() => {});
      }
    }

    async request(method, path, body, sessionToken, hasNotes = false) {
      if (!this.active || !isValidSyncUrl(this.url)) {
        throw new Error('请输入有效的 HTTPS 同步服务地址（本地调试允许 http://127.0.0.1 或 http://localhost）');
      }
      const binary = path.startsWith('images/');
      const headers = {};
      if (path !== 'login') {
        const tok = sessionToken !== undefined ? sessionToken : await loadToken(this.url, this.device);
        headers['Authorization'] = 'Bearer ' + tok;
      }
      if (body !== undefined) {
        headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
      }
      let resp;
      try {
        const doFetch = this.customFetch || globalObj.fetch.bind(globalObj);
        resp = await doFetch(this.url + '/v1/' + path, {
          method,
          headers,
          body: body !== undefined ? body : undefined
        });
      } catch (_) {
        throw new Error('无法连接同步服务器，请检查网络、地址或 CORS 配置');
      }
      const code = resp.status;
      if (code === 401) {
        if (path === 'login') throw new Error('账号或密码错误');
        throw new CloudCodec.CloudAuthError();
      }
      if (code === 429) throw new Error('尝试过于频繁，请 60 秒后重试');
      if (code === 400 && hasNotes) throw new Error('服务器拒绝笔记同步，请升级同步服务后重试');
      if (code === 413) throw new Error('单次同步数据过大');
      if (code === 409 && path !== 'commit') throw new Error('服务器版本回退，请检查备份');
      if ((code === 409 && path === 'commit') || (code === 404 && method === 'HEAD')) {
        return resp;
      }
      if (code < 200 || code >= 300) throw new Error('服务器错误 ' + code);
      return resp;
    }

    async login(journal, username, password) {
      const resp = await this.request('POST', 'login', JSON.stringify({ Username: username, Password: password }));
      const data = await resp.json();
      const token = String(data.Token || '');
      const device = String(data.Device || '');
      const userId = String(data.UserID || '');
      if (!SHA_RE.test(token) || !/^[a-f0-9]{16}$/.test(device) || !/^[a-f0-9]{32}$/.test(userId) || data.Username !== username) {
        throw new Error('登录响应无效');
      }
      await saveToken(this.url, device, token);
      this.device = device;
      journal.device = device;
      journal.username = username;
      journal.userId = userId;
      return data.LegacyOwner === true;
    }

    async logout() {
      try {
        const tok = await loadToken(this.url, this.device);
        const pending = this.request('POST', 'logout', undefined, tok);
        this.stop(true);
        await pending;
        return true;
      } catch (err) {
        return err instanceof CloudCodec.CloudAuthError;
      } finally {
        if (this.active) this.stop(true);
      }
    }

    async uploadImage(localPath) {
      if (SHA_RE.test(localPath)) return localPath;
      if (this.uploadCache.has(localPath)) return this.uploadCache.get(localPath);
      let bytes = null;
      if (localPath.startsWith('data:')) {
        bytes = dataUrlToUint8(localPath);
      }
      if (!bytes || !bytes.length) return localPath;
      if (bytes.length > PracticeData.MAX_ASSET_BYTES) throw new Error('单张题图超过大小限制');
      const sha = await sha256Hex(bytes);
      const check = await this.request('HEAD', 'images/' + sha);
      if (check.status === 404) {
        await this.request('PUT', 'images/' + sha, bytes);
      }
      this.uploadCache.set(localPath, sha);
      return sha;
    }

    async downloadImage(name) {
      if (!SHA_RE.test(name)) return name;
      if (Storage && typeof Storage.getAssetBytesBySha256 === 'function') {
        const cachedBytes = await Storage.getAssetBytesBySha256(name);
        if (cachedBytes && cachedBytes.length > 0) {
          const mime = detectImageMime(cachedBytes);
          const dataUrl = uint8ToDataUrl(cachedBytes, mime);
          this.assetMetaByDataUrl.set(dataUrl, { sha256: name, sizeBytes: cachedBytes.byteLength });
          return dataUrl;
        }
      }
      const resp = await this.request('GET', 'images/' + name);
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (!bytes.length || bytes.length > PracticeData.MAX_ASSET_BYTES || (await sha256Hex(bytes)) !== name) {
        throw new Error('题图校验失败');
      }
      const mime = detectImageMime(bytes);
      let dataUrl = uint8ToDataUrl(bytes, mime);
      if (Storage && typeof Storage.putAssetBytes === 'function') {
        const stored = await Storage.putAssetBytes(bytes, mime, 'cloud_' + name).catch(() => null);
        if (stored && stored.dataUrl) dataUrl = stored.dataUrl;
      }
      this.assetMetaByDataUrl.set(dataUrl, { sha256: name, sizeBytes: bytes.byteLength });
      return dataUrl;
    }

    async mapImages(changes, isUpload) {
      const paths = new Set();
      PracticeData.mapImagePaths(changes, (p) => { paths.add(p); return p; });
      const mapped = new Map();
      for (const p of paths) {
        mapped.set(p, isUpload ? await this.uploadImage(p) : await this.downloadImage(p));
      }
      return PracticeData.mapImagePaths(changes, (p) => mapped.get(p) ?? p);
    }

    async push(batch) {
      const out = new CloudCodec.Batch();
      out.ID = batch.ID;
      out.Base = batch.Base;
      out.Changes = await this.mapImages(batch.Changes, true);
      const hasNotes = batch.Changes.some(c => String(c.Key || '').startsWith('note:'));
      const resp = await this.request('POST', 'commit', JSON.stringify(out), undefined, hasNotes);
      if (resp.status === 409) return -1;
      const data = await resp.json();
      if (data.ID !== batch.ID) throw new Error('同步回执不匹配');
      return Number(data.Version);
    }

    async pull(cursor) {
      const resp = await this.request('GET', 'pull?since=' + cursor);
      const raw = await resp.json();
      const page = new CloudCodec.Page();
      page.Head = Number(raw.Head || 0);
      page.Next = Number(raw.Next || 0);
      page.Changes = await this.mapImages(Array.isArray(raw.Changes) ? raw.Changes : [], false);
      return page;
    }
  }

  // =========================================================================
  // 4. 云同步控制器（队列托管 + 换号拦截 + 首次合并保护 + 自动同步 + UI）
  // =========================================================================

  let host = null;
  let queue = null;
  let transport = null;
  let syncStatus = { busy: false, expired: false, message: '', failure: '' };
  let retryTimer = null;
  let captureTimer = null;
  let checkTimer = null;
  let checkVisible = false;
  let modalOpen = false;
  let modalError = '';
  let modalDraftUrl = '';
  let modalDraftUser = '';
  let suppressCapture = false;
  let onlineBound = false;
  let escBound = false;

  function serializeJournal(j) {
    return JSON.parse(JSON.stringify(j || new CloudCodec.Journal()));
  }

  function hydrateJournal(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const j = new CloudCodec.Journal();
    j.url = String(raw.url || '');
    j.userId = String(raw.userId || '');
    j.username = String(raw.username || '');
    j.device = String(raw.device || '');
    j.cursor = Number(raw.cursor || 0);
    j.last = Number(raw.last || 0);
    j.pending = Array.isArray(raw.pending) ? raw.pending.map(p => Object.assign(new CloudCodec.Pending(p.key), p)) : [];
    j.sending = Array.isArray(raw.sending) ? raw.sending.map(p => Object.assign(new CloudCodec.Pending(p.key), p)) : [];
    j.flight = raw.flight && typeof raw.flight === 'object' ? Object.assign(new CloudCodec.Batch(), raw.flight) : null;
    j.conflicts = Array.isArray(raw.conflicts) ? raw.conflicts.map(c => new CloudCodec.Change(c.Key, c.Value)) : [];
    j.remote = Array.isArray(raw.remote) ? raw.remote.slice() : [];
    j.parked = Array.isArray(raw.parked) ? raw.parked.slice() : [];
    j.evictCandidates = Array.isArray(raw.evictCandidates) ? raw.evictCandidates.slice() : [];
    j.demotePending = Array.isArray(raw.demotePending) ? raw.demotePending.slice() : [];
    j.flightIsCleanup = raw.flightIsCleanup === true;
    j.cleanupRevisions = raw.cleanupRevisions && typeof raw.cleanupRevisions === 'object' ? { ...raw.cleanupRevisions } : {};
    return j;
  }

  function persistJournalAsync(j) {
    if (!Storage || typeof Storage.setKv !== 'function') return;
    Storage.setKv(KV_CLOUD_JOURNAL, serializeJournal(j)).catch(() => {});
  }

  function getJournal() {
    return queue ? queue.journal : new CloudCodec.Journal();
  }

  function isEnabled() {
    const j = getJournal();
    return !!(j && j.url);
  }

  function pendingCount() {
    const j = getJournal();
    return (j.pending ? j.pending.length : 0) + (j.sending ? j.sending.length : 0);
  }

  function isSignedIn() {
    const j = getJournal();
    return !syncStatus.expired && !!j.userId && !!j.device;
  }

  function flashSyncSuccess() {
    if (typeof document === 'undefined') return;
    clearTimeout(checkTimer);
    checkVisible = true;
    checkTimer = setTimeout(() => {
      checkVisible = false;
      renderHomeCloudBar();
    }, 1800);
  }

  function attachQueue(webState, journal, trans, initial = false) {
    const doc = webStateToCloudDoc(webState);
    const io = {
      save(data, j, apply) {
        if (apply) {
          // 必须先将云端数据应用并立即刷盘到主状态，再持久化推进后的游标，
          // 防止异常或刷新窗口导致 cursor 超前而跳过未落盘的云端题库。
          applyCloudDocToWebState(webState, data, trans ? trans.assetMetaByDataUrl : null);
          suppressCapture = true;
          try {
            if (Storage && typeof Storage.scheduleSave === 'function' && Storage.isReady()) {
              Storage.scheduleSave(webState, true);
            } else if (host) {
              host.saveSilent();
            }
          } finally {
            suppressCapture = false;
          }
          persistJournalAsync(j);
          if (host) {
            suppressCapture = true;
            try { host.renderAll(); } finally { suppressCapture = false; }
          }
        } else {
          persistJournalAsync(j);
        }
        return true;
      },
      flush() { return true; },
      push(batch) { return trans.push(batch); },
      pull(cursor) { return trans.pull(cursor); },
      protectActive() {
        return !!(globalObj.MisakaWebSession && typeof globalObj.MisakaWebSession.isPracticeViewActive === 'function' && globalObj.MisakaWebSession.isPracticeViewActive());
      }
    };
    transport = trans;
    queue = new CloudQueueMod.CloudQueue(doc, journal, io, initial);
    // 历史遗留超 5 场旧暂存挂入独立清理候选，避免误进普通删除队列
    if (globalObj.MisakaWebSession && typeof globalObj.MisakaWebSession.normalizeSavedPractices === 'function' &&
      Array.isArray(webState.savedPractices) && webState.savedPractices.length > PracticeRetention.MAX_SAVED_PRACTICES) {
      const activeId = webState.practiceSession ? String(webState.practiceSession.sessionId || '') : '';
      const ret = globalObj.MisakaWebSession.normalizeSavedPractices(webState, activeId, PracticeRetention.MAX_SAVED_PRACTICES);
      const overflowDocs = ret.evicted.concat(ret.unqualified).map(webSessionToCloudDoc).filter(d => d && d.sessionId);
      if (overflowDocs.length > 0 && typeof queue.stageEvictCandidates === 'function') {
        queue.stageEvictCandidates(overflowDocs);
      }
    }
    queue.status = (msg) => {
      syncStatus.message = msg;
      renderCloudUi();
    };
  }

  function onLeavePracticeView() {
    if (!host) return;
    const state = host.getState();
    Adapter.ensureExtendedState(state);
    if (!state.deferredPracticeSession) return;
    const j = queue ? queue.journal : null;
    const cur = state.practiceSession;
    const curParkKey = cur ? `${cur.sessionId}/${String(cur.revision || '')}` : '';
    const isUnmodifiedParked = !!(j && Array.isArray(j.parked) && curParkKey && j.parked.includes(curParkKey));
    if (isUnmodifiedParked) {
      j.parked = j.parked.filter(k => k !== curParkKey);
      state.practiceSession = state.deferredPracticeSession;
      state.deferredPracticeSession = null;
      suppressCapture = true;
      try {
        if (Storage && typeof Storage.scheduleSave === 'function' && Storage.isReady()) {
          Storage.scheduleSave(state, true);
        } else {
          host.saveSilent();
        }
      } finally {
        suppressCapture = false;
      }
      persistJournalAsync(j);
      if (queue) {
        try { queue.capture(webStateToCloudDoc(state)); } catch (_) {}
      }
      suppressCapture = true;
      try { host.renderAll(); } finally { suppressCapture = false; }
    } else {
      state.deferredPracticeSession = null;
      host.saveSilent();
    }
  }

  async function loginAccount(url, username, password, confirmMergeFn) {
    if (!host) throw new Error('云同步尚未初始化');
    if (syncStatus.busy) throw new Error('正在同步中，请稍候');
    const cleanUrl = normalizeSyncUrl(url).toLowerCase();
    const cleanUser = String(username || '').trim();
    if (!isValidSyncUrl(cleanUrl)) throw new Error('请输入有效的 HTTPS 同步服务器地址');
    if (!cleanUser || !password) throw new Error('请输入账号和密码');

    const prevJournal = queue ? queue.journal : null;
    if (prevJournal && prevJournal.url && prevJournal.url.toLowerCase() !== cleanUrl) {
      throw new Error('本机数据属于其他账号。换人前请先在设置中导出备份并清除全部本地数据。');
    }

    const loginJournal = new CloudCodec.Journal();
    loginJournal.url = cleanUrl;
    const ch = new WebCloudTransport(loginJournal);
    syncStatus.busy = true;
    syncStatus.message = '正在登录...';
    syncStatus.failure = '';
    renderCloudUi();

    let attached = false;
    try {
      const legacyOwner = await ch.login(loginJournal, cleanUser, password);
      const initial = !prevJournal;
      const mergedJournal = CloudQueueMod.resumeAccount(prevJournal, loginJournal, legacyOwner);
      const webState = host.getState();
      const doc = webStateToCloudDoc(webState);
      if ((initial || !prevJournal.userId) && CloudCodec.project(doc).size > 0) {
        const ok = typeof confirmMergeFn === 'function' ? await confirmMergeFn() : true;
        if (!ok) {
          await ch.logout();
          return false;
        }
      }
      // 合并前备份快照存入 IndexedDB kv['pre_cloud_backup']
      if (!prevJournal || !prevJournal.userId) {
        if (Storage && typeof Storage.setKv === 'function') {
          await Storage.setKv(KV_PRE_CLOUD_BACKUP, JSON.parse(JSON.stringify(webState)));
        }
      }
      if (queue) queue.stop();
      if (transport) transport.stop(false);
      syncStatus.expired = false;
      attachQueue(webState, mergedJournal, ch, initial);
      persistJournalAsync(mergedJournal);
      if (initial) queue.capture(webStateToCloudDoc(webState));
      attached = true;
    } catch (err) {
      if (!attached && loginJournal.device) ch.logout().catch(() => {});
      syncStatus.failure = err.message;
      throw err;
    } finally {
      syncStatus.busy = false;
      syncStatus.message = '';
      renderCloudUi();
    }

    await syncNow(true);
    return true;
  }

  async function logoutAccount() {
    if (syncStatus.busy) throw new Error('请等待本次同步结束');
    if (!queue || !transport) return true;
    syncStatus.busy = true;
    syncStatus.message = '正在退出登录...';
    renderCloudUi();
    try {
      syncStatus.expired = true;
      clearTimeout(retryTimer);
      queue.journal.device = '';
      persistJournalAsync(queue.journal);
      await transport.logout();
      return true;
    } finally {
      syncStatus.busy = false;
      syncStatus.message = '';
      renderCloudUi();
    }
  }

  async function syncNow(manual = false) {
    if (!queue || !isSignedIn()) return false;
    if (syncStatus.busy) return false;
    syncStatus.busy = true;
    syncStatus.failure = '';
    syncStatus.message = '正在同步...';
    renderCloudUi();
    let op = null;
    try { op = DiagnosticsMod.diagnostics.begin(manual ? '手动同步' : '自动同步'); } catch (_) {}
    if (queue) queue.trace = op;
    try {
      const changed = await queue.run();
      syncStatus.message = '';
      syncStatus.failure = '';
      flashSyncSuccess();
      if (op) { try { DiagnosticsMod.diagnostics.end(op, changed ? '完成' : '无需更新'); } catch (_) {} }
      if (manual && host) host.toast(changed ? '云同步完成，已更新最新进度。' : '云端已是最新状态。', 'ok');
      return changed;
    } catch (err) {
      if (err instanceof CloudCodec.CloudAuthError) {
        syncStatus.expired = true;
        queue.journal.device = '';
        persistJournalAsync(queue.journal);
        syncStatus.failure = '登录已失效，重新登录原账号后自动补传离线改动';
        if (op) { try { DiagnosticsMod.diagnostics.end(op, '登录失效'); } catch (_) {} }
      } else {
        syncStatus.failure = err.message || '同步失败';
        if (op) { try { DiagnosticsMod.diagnostics.end(op, '失败'); } catch (_) {} }
      }
      if (manual && host) host.toast(syncStatus.failure, 'danger');
      return false;
    } finally {
      if (queue) queue.trace = null;
      syncStatus.busy = false;
      syncStatus.message = '';
      renderCloudUi();
      // 同步期间若产生新的待发修改且本次未失败/无冲突，自动补推一次避免滞留
      if (!syncStatus.failure && isSignedIn() && pendingCount() > 0 && !(getJournal().conflicts || []).length) {
        setTimeout(() => {
          if (!syncStatus.busy && isSignedIn() && pendingCount() > 0) syncNow(false);
        }, 120);
      }
    }
  }

  async function resyncFromCloud() {
    if (!queue || !isSignedIn()) return false;
    if (syncStatus.busy) throw new Error('正在同步中，请稍候');
    if ((queue.journal.conflicts || []).length > 0) {
      throw new Error('请先处理当前同步冲突，再重新拉取云端数据');
    }
    queue.journal.cursor = 0;
    persistJournalAsync(queue.journal);
    return syncNow(true);
  }

  function captureLocalChange() {
    if (!host || !queue || suppressCapture) return;
    clearTimeout(captureTimer);
    captureTimer = setTimeout(() => {
      if (!queue || !host) return;
      try {
        const hasPending = queue.capture(webStateToCloudDoc(host.getState()));
        renderCloudUi();
        if (hasPending && isSignedIn() && !syncStatus.busy) {
          syncNow(false);
        }
      } catch (_) {}
    }, 350);
  }

  function resolveConflict(useRemote) {
    if (!queue) return;
    try {
      queue.resolve(!!useRemote);
      renderCloudUi();
      if (isSignedIn()) syncNow(false);
      if (host) host.toast(useRemote ? '已采用云端版本。' : '已保留本机版本并准备上传。', 'ok');
    } catch (e) {
      if (host) host.toast('冲突处理失败：' + e.message, 'danger');
    }
  }

  function resumeRemotePractice(sessionId) {
    if (!host || !queue) return;
    const state = host.getState();
    if (state.practiceSession && state.practiceSession.sessionId === sessionId) {
      if (globalObj.MisakaWebSession) globalObj.MisakaWebSession.resumeActivePractice();
      return;
    }
    if (globalObj.MisakaWebSession && Array.isArray(state.savedPractices) && state.savedPractices.some(s => s.sessionId === sessionId)) {
      globalObj.MisakaWebSession.switchSavedPractice(state, sessionId);
      host.saveSilent();
      globalObj.MisakaWebSession.resumeActivePractice();
    }
  }

  // =========================================================================
  // 5. UI：首页「云同步按钮与快捷弹窗」（对齐鸿蒙 Index.ets）+ 设置页管理卡片
  // =========================================================================

  function $(sel, root) { return (root || document).querySelector(sel); }
  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function formatLastSyncTime(ms, nowMs = Date.now()) {
    if (!ms) return '尚未同步';
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return String(ms);
    const clock = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const now = new Date(nowMs);
    return d.toDateString() === now.toDateString()
      ? `上次 ${clock}`
      : `${d.getMonth() + 1}月${d.getDate()}日 ${clock}`;
  }

  function getCloudButtonLabel(stateOverride = null) {
    const enabled = stateOverride ? !!stateOverride.enabled : isEnabled();
    const signed = stateOverride ? !!stateOverride.signedIn : isSignedIn();
    const busy = stateOverride ? !!stateOverride.busy : !!syncStatus.busy;
    const conflicts = stateOverride ? Number(stateOverride.conflicts || 0) : ((getJournal().conflicts || []).length);
    const failure = stateOverride ? String(stateOverride.failure || '') : String(syncStatus.failure || '');
    const pending = stateOverride ? Number(stateOverride.pending || 0) : pendingCount();
    const okFlash = stateOverride ? !!stateOverride.checkVisible : checkVisible;
    if (!enabled) return '开启同步';
    if (!signed) return '重新登录';
    if (busy) return '同步中';
    if (conflicts > 0) return '处理冲突';
    if (failure) return '重试';
    return okFlash && pending === 0 ? '✓ 同步' : '同步';
  }

  function getCloudStatusText(stateOverride = null) {
    const j = getJournal();
    const enabled = stateOverride ? !!stateOverride.enabled : isEnabled();
    const signed = stateOverride ? !!stateOverride.signedIn : isSignedIn();
    const busy = stateOverride ? !!stateOverride.busy : !!syncStatus.busy;
    const message = stateOverride ? String(stateOverride.message || '') : String(syncStatus.message || '');
    const conflicts = stateOverride ? Number(stateOverride.conflicts || 0) : ((j.conflicts || []).length);
    const failure = stateOverride ? String(stateOverride.failure || '') : String(syncStatus.failure || '');
    const pending = stateOverride ? Number(stateOverride.pending || 0) : pendingCount();
    const username = stateOverride ? String(stateOverride.username || '') : String(j.username || '');
    const last = stateOverride ? Number(stateOverride.last || 0) : Number(j.last || 0);
    if (!enabled) return '未开启 · 与鸿蒙端互通题库、笔记与练习进度';
    if (busy) return message || '正在同步...';
    if (!signed) return `同步已暂停${username ? `（${username}）` : ''}${pending ? ` · 待同步 ${pending} 项` : ''}`;
    if (conflicts > 0) return `有冲突待处理（${conflicts} 项）`;
    if (failure) return failure;
    if (pending > 0) return `待同步（${pending} 项）`;
    return `${username ? `${username} · ` : ''}${formatLastSyncTime(last)}`;
  }

  function getConflictName() {
    const j = getJournal();
    const c = j.conflicts && j.conflicts[0];
    if (!c) return '';
    const key = String(c.Key || '');
    const banks = (host && host.getState() && Array.isArray(host.getState().banks)) ? host.getState().banks : [];
    if (key.startsWith('note:') || key.startsWith('wrong:')) {
      const ids = key.split(':');
      const bankId = decodeURIComponent(ids[1] || '');
      const qId = decodeURIComponent(ids[2] || '');
      const bank = banks.find(b => b && b.id === bankId);
      const q = bank && Array.isArray(bank.questions) ? bank.questions.find(item => item && item.id === qId) : null;
      const snippet = q && q.question ? String(q.question).slice(0, 32) : '';
      if (key.startsWith('wrong:')) {
        return `错题「${(bank && bank.name) || '原题库'}」${snippet}${c.Value === null ? '（云端已移除）' : '（两端记录不同）'}`;
      }
      return `待做笔记「${(bank && bank.name) || '原题库'}」${snippet}${c.Value === null ? '（云端已移出）' : '（本机已移出）'}`;
    }
    const rawName = (c.Value && (c.Value.name || c.Value.title)) || decodeURIComponent((key.split(':')[1]) || key);
    return `${String(rawName)}${c.Value === null ? '（云端已删除）' : '（两端有不同版本）'}`;
  }

  function buildMergeConfirmMessage(username) {
    const s = host ? host.getState() : null;
    const bankCnt = s && Array.isArray(s.banks) ? s.banks.length : 0;
    const qCnt = s && Array.isArray(s.banks)
      ? s.banks.reduce((sum, b) => sum + ((b && Array.isArray(b.questions)) ? b.questions.length : 0), 0)
      : 0;
    const recCnt = s && Array.isArray(s.records) ? s.records.length : 0;
    return `账号：${username}\n本机题库：${bankCnt} 个\n本机题目：${qCnt} 道\n学习记录：${recCnt} 条\n\n将本机数据与该账号的云端数据合并（合并前自动保留本地备份），是否继续？`;
  }

  function findRemotePracticeSession() {
    if (!host) return null;
    const j = getJournal();
    const state = host.getState();
    const activeId = state.practiceSession && Array.isArray(state.practiceSession.questions) && state.practiceSession.questions.length > 0
      ? String(state.practiceSession.sessionId || '')
      : '';
    for (const id of (Array.isArray(j.remote) ? j.remote : [])) {
      if (!id || id === activeId) continue;
      if (Array.isArray(state.savedPractices)) {
        const hit = state.savedPractices.find(s => s && s.sessionId === id && Array.isArray(s.questions) && s.questions.length > 0);
        if (hit) return hit;
      }
    }
    return null;
  }

  function ensureCloudModalRoot() {
    let root = $('#misaka-v2-modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'misaka-v2-modal-root';
      root.className = 'misaka-v2-modal-backdrop is-hidden';
      root.setAttribute('aria-hidden', 'true');
      document.body.appendChild(root);
    }
    if (!root.dataset.cloudBackdropBound) {
      root.dataset.cloudBackdropBound = '1';
      root.addEventListener('click', (e) => {
        if (e.target === root && root.dataset.modalOwner === 'cloud-p6') {
          closeCloudModal();
        }
      });
    }
    return root;
  }

  function closeCloudModal() {
    modalOpen = false;
    modalError = '';
    if (typeof document === 'undefined') return;
    const root = $('#misaka-v2-modal-root');
    if (!root || root.dataset.modalOwner !== 'cloud-p6') return;
    root.classList.add('is-hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    delete root.dataset.modalOwner;
  }

  function openCloudModal() {
    if (typeof document === 'undefined') return;
    const j = getJournal();
    modalError = '';
    modalDraftUrl = j.url || modalDraftUrl || DEFAULT_CLOUD_URL;
    modalDraftUser = j.username || modalDraftUser || '';
    modalOpen = true;
    renderCloudModal(true);
  }

  function renderCloudModal(force = false) {
    if (!modalOpen || typeof document === 'undefined') return;
    const root = ensureCloudModalRoot();
    if (!force && root.dataset.modalOwner !== 'cloud-p6') {
      modalOpen = false;
      return;
    }
    // 未登录且用户正在表单内输入时，避免后台状态刷新清空已输入密码
    const signed = isSignedIn();
    if (!force && !signed && !syncStatus.busy && root.contains(document.activeElement) &&
      document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      return;
    }

    const j = getJournal();
    const enabled = isEnabled();
    const pendingCnt = pendingCount();
    const conflictCnt = j.conflicts ? j.conflicts.length : 0;
    const detailStatus = syncStatus.busy
      ? (syncStatus.message || '正在同步...')
      : (syncStatus.failure || (conflictCnt > 0 ? '有冲突待处理' : (pendingCnt > 0 ? `待同步（${pendingCnt} 项）` : formatLastSyncTime(j.last))));
    const lastText = formatLastSyncTime(j.last);

    let bodyHtml = '';
    if (signed) {
      bodyHtml = `
        <div class="cloud-modal-info-p6">
          <div class="cloud-modal-kv-p6"><span>账号</span><b>${escHtml(j.username || '—')}</b></div>
          <div class="cloud-modal-kv-p6"><span>服务器</span><span>${escHtml(j.url || '—')}</span></div>
          <div class="cloud-modal-kv-p6"><span>设备编号</span><code>${escHtml(j.device || '—')}</code></div>
          <div class="cloud-modal-kv-p6"><span>同步状态</span><span>${escHtml(detailStatus)}</span></div>
          ${j.last > 0 && detailStatus !== lastText ? `<div class="cloud-modal-kv-p6"><span>最近同步</span><span>${escHtml(lastText)}</span></div>` : ''}
        </div>
        ${conflictCnt > 0 ? `
          <div class="cloud-modal-conflict-p6">
            <b>发现同步冲突（${conflictCnt} 项）</b>
            <p>${escHtml(getConflictName())}</p>
            <div class="cloud-modal-btn-row-p6">
              <button type="button" class="ghost" id="cloud-modal-keep-local-p6">保留本机</button>
              <button type="button" class="primary" id="cloud-modal-use-remote-p6">使用云端</button>
            </div>
          </div>
        ` : `
          <button type="button" class="primary cloud-modal-full-btn-p6" id="cloud-modal-sync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>
            ${syncStatus.busy ? '同步中...' : '立即同步'}
          </button>
          <button type="button" class="ghost cloud-modal-full-btn-p6" id="cloud-modal-resync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>重新拉取云端全量数据</button>
        `}
        <button type="button" class="ghost danger cloud-modal-full-btn-p6" id="cloud-modal-logout-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>退出登录</button>
      `;
    } else {
      const urlVal = j.url || modalDraftUrl || DEFAULT_CLOUD_URL;
      const userVal = j.username || modalDraftUser || '';
      bodyHtml = `
        <p class="muted" style="margin:0 0 12px;font-size:13px">同步题库、待做笔记、学习记录与练习进度；不同步 AI 凭证、缓存、用量与本机外观设置。</p>
        <form id="cloud-modal-form-p6" class="cloud-modal-form-p6">
          <label>服务器地址
            <input id="cloud-modal-url-p6" type="url" value="${escHtml(urlVal)}" placeholder="${DEFAULT_CLOUD_URL}" ${enabled || syncStatus.busy ? 'disabled' : ''} required />
          </label>
          <label>账号
            <input id="cloud-modal-user-p6" type="text" value="${escHtml(userVal)}" placeholder="管理员创建的账号" autocomplete="username" ${syncStatus.busy ? 'disabled' : ''} required />
          </label>
          <label>密码
            <input id="cloud-modal-pass-p6" type="password" value="" placeholder="输入账号密码" autocomplete="current-password" ${syncStatus.busy ? 'disabled' : ''} required />
          </label>
          ${modalError ? `<div class="cloud-modal-error-p6" id="cloud-modal-error-p6">${escHtml(modalError)}</div>` : ''}
          <button type="submit" class="primary cloud-modal-full-btn-p6" id="cloud-modal-submit-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>
            ${syncStatus.busy ? '正在登录...' : '登录并同步'}
          </button>
        </form>
      `;
    }

    root.dataset.modalOwner = 'cloud-p6';
    root.innerHTML = `
      <div class="misaka-v2-modal-panel cloud-modal-panel-p6" role="dialog" aria-modal="true" aria-labelledby="cloud-modal-title-p6">
        <div class="misaka-v2-modal-head">
          <h3 id="cloud-modal-title-p6">云同步</h3>
          <button type="button" class="ghost mini-btn" id="cloud-modal-close-p6" aria-label="关闭">✕</button>
        </div>
        ${bodyHtml}
      </div>
    `;
    root.classList.remove('is-hidden');
    root.setAttribute('aria-hidden', 'false');

    const closeBtn = $('#cloud-modal-close-p6', root);
    if (closeBtn) closeBtn.onclick = () => closeCloudModal();

    const syncBtn = $('#cloud-modal-sync-btn-p6', root);
    if (syncBtn) syncBtn.onclick = () => syncNow(true);

    const resyncBtn = $('#cloud-modal-resync-btn-p6', root);
    if (resyncBtn) {
      resyncBtn.onclick = async () => {
        try {
          await resyncFromCloud();
        } catch (err) {
          modalError = err.message || '重新拉取失败';
          renderCloudModal(true);
        }
      };
    }

    const logoutBtn = $('#cloud-modal-logout-btn-p6', root);
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        if (!confirm('退出登录？\n本机学习数据会保留。重新登录原账号后继续同步。')) return;
        try {
          await logoutAccount();
          closeCloudModal();
          if (host) host.toast('已退出云同步登录。', 'ok');
        } catch (err) {
          modalError = err.message;
          renderCloudModal(true);
        }
      };
    }

    const kl = $('#cloud-modal-keep-local-p6', root);
    if (kl) kl.onclick = () => { resolveConflict(false); renderCloudModal(true); };
    const ur = $('#cloud-modal-use-remote-p6', root);
    if (ur) ur.onclick = () => { resolveConflict(true); renderCloudModal(true); };

    const form = $('#cloud-modal-form-p6', root);
    if (form) {
      const urlInput = $('#cloud-modal-url-p6', root);
      const userInput = $('#cloud-modal-user-p6', root);
      const passInput = $('#cloud-modal-pass-p6', root);
      if (urlInput) urlInput.oninput = () => { modalDraftUrl = urlInput.value.trim(); };
      if (userInput) userInput.oninput = () => { modalDraftUser = userInput.value.trim(); };
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const u = (urlInput ? urlInput.value : urlVal).trim();
        const name = (userInput ? userInput.value : '').trim();
        const pw = passInput ? passInput.value : '';
        modalDraftUrl = u;
        modalDraftUser = name;
        modalError = '';
        try {
          const ok = await loginAccount(u, name, pw, async () => confirm(buildMergeConfirmMessage(name)));
          if (ok) closeCloudModal();
        } catch (err) {
          modalError = err.message || '登录失败';
          renderCloudModal(true);
        }
      };
      if (force) {
        if (userInput && !userInput.value) userInput.focus();
        else if (passInput) passInput.focus();
      }
    }
  }

  function renderHomeCloudBar() {
    if (!host || typeof document === 'undefined') return;
    const wrap = $('#home-cloud-bar-p6');
    if (!wrap) return;
    const j = getJournal();
    const enabled = isEnabled();
    const signed = isSignedIn();
    const pendingCnt = pendingCount();
    const conflictCnt = j.conflicts ? j.conflicts.length : 0;
    const remoteSession = findRemotePracticeSession();
    const isWarn = !!(syncStatus.failure || conflictCnt > 0);
    const btnLabel = getCloudButtonLabel();
    const statusText = getCloudStatusText();
    const dotClass = syncStatus.busy
      ? 'is-busy'
      : (isWarn ? 'is-warn' : (signed ? 'is-ok' : 'is-idle'));

    const inHarmonyBanner = !!wrap.closest('.hm-home-banner');
    if (inHarmonyBanner) {
      wrap.innerHTML = `
        <div class="hm-cloud-col">
          <button type="button" class="hm-cloud-main-btn ${checkVisible && signed && !syncStatus.busy && !conflictCnt && !syncStatus.failure && pendingCnt === 0 ? 'is-ok' : ''}" id="home-cloud-sync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>
            ${syncStatus.busy ? '<span class="cloud-spinner-p6" aria-hidden="true"></span>' : ''}${escHtml(btnLabel)}
          </button>
          ${enabled ? `<button type="button" class="hm-cloud-status-link" id="home-cloud-status-trigger-p6" title="管理云同步">${escHtml(statusText)}</button>` : ''}
        </div>
      `;
    } else {
      wrap.innerHTML = `
        <div class="cloud-status-bar-p6 ${isWarn ? 'is-warn' : ''} ${signed ? 'is-connected' : ''}">
          <button type="button" class="cloud-status-copy-p6 cloud-status-trigger-p6" id="home-cloud-status-trigger-p6" title="查看或管理云同步">
            <span class="cloud-status-dot-p6 ${dotClass}" aria-hidden="true"></span>
            <b>云同步</b>
            <span class="cloud-status-text-p6">${escHtml(statusText)}</span>
          </button>
          <div class="row-actions cloud-bar-actions-p6">
            ${remoteSession ? `<button type="button" class="ghost mini-btn" id="home-cloud-resume-remote-p6">继续其他设备的练习（${(remoteSession.currentIndex || 0) + 1}/${remoteSession.questions.length}）</button>` : ''}
            ${signed && !conflictCnt ? `<button type="button" class="ghost mini-btn" id="home-cloud-manage-btn-p6">管理</button>` : ''}
            <button type="button" class="primary mini-btn cloud-home-btn-p6 ${checkVisible && signed && !syncStatus.busy && !conflictCnt && !syncStatus.failure && pendingCnt === 0 ? 'is-ok' : ''}" id="home-cloud-sync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>
              ${syncStatus.busy ? '<span class="cloud-spinner-p6" aria-hidden="true"></span>' : ''}${escHtml(btnLabel)}
            </button>
          </div>
        </div>
      `;
    }

    const statusTrigger = $('#home-cloud-status-trigger-p6', wrap);
    if (statusTrigger) statusTrigger.onclick = () => openCloudModal();
    const manageBtn = $('#home-cloud-manage-btn-p6', wrap);
    if (manageBtn) manageBtn.onclick = () => openCloudModal();
    const mainBtn = $('#home-cloud-sync-btn-p6', wrap);
    if (mainBtn) {
      mainBtn.onclick = () => {
        if (!isSignedIn() || (getJournal().conflicts || []).length > 0) {
          openCloudModal();
        } else {
          syncNow(true);
        }
      };
    }
    const remBtn = $('#home-cloud-resume-remote-p6', wrap);
    if (remBtn && remoteSession) remBtn.onclick = () => resumeRemotePractice(remoteSession.sessionId);
  }

  function renderSettingsCloudPanel() {
    if (!host || typeof document === 'undefined') return;
    const settingsCard = $('#settings .card');
    if (!settingsCard) return;

    let panel = $('#settings-cloud-panel-p6');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'settings-cloud-panel-p6';
      panel.className = 'data-tools-v23';
      const aboutCard = $('#settings-about-card-p6', settingsCard);
      if (aboutCard) aboutCard.insertAdjacentElement('beforebegin', panel);
      else settingsCard.appendChild(panel);
    }

    const j = getJournal();
    const signed = isSignedIn();
    const enabled = isEnabled();
    const pendingCnt = pendingCount();
    const conflictCnt = j.conflicts ? j.conflicts.length : 0;

    panel.innerHTML = `
      <div class="section-head compact">
        <div>
          <h2>私人云同步 V4（Web ↔ 鸿蒙互通）</h2>
          <p class="muted">同步题库、待做笔记、学习记录与练习现场；绝不上传 AI 凭证、缓存、用量或本机外观设置。设备 Token 独立存放于本机 IndexedDB。</p>
        </div>
        <span class="pill">${signed ? '已登录' : (j.userId ? '已暂停（保留游标）' : '未绑定')}</span>
      </div>
      <div class="form-grid" style="margin-top:8px">
        <label>同步服务器地址<input id="cloud-url-p6" type="url" value="${escHtml(j.url || DEFAULT_CLOUD_URL)}" placeholder="${DEFAULT_CLOUD_URL}" ${signed || enabled ? 'disabled' : ''} /></label>
        <label>账号<input id="cloud-user-p6" type="text" value="${escHtml(j.username || '')}" placeholder="管理员创建的用户名" ${signed ? 'disabled' : ''} /></label>
        <label>密码<input id="cloud-pass-p6" type="password" value="" placeholder="${signed ? '已登录，无需重填' : '输入账号密码'}" ${signed ? 'disabled' : ''} /></label>
      </div>
      <div class="actions wrap-v23" style="margin-top:10px">
        ${signed
          ? `<button type="button" class="primary" id="cloud-sync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>立即同步</button>
             <button type="button" class="ghost" id="cloud-resync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>重新拉取云端全量</button>
             <button type="button" class="ghost danger" id="cloud-logout-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>退出登录</button>`
          : `<button type="button" class="primary" id="cloud-login-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>登录并启用云同步</button>`
        }
        ${conflictCnt > 0 ? `<button type="button" class="ghost" id="cloud-keep-local-p6">冲突：保留本机</button><button type="button" class="primary" id="cloud-use-remote-p6">冲突：采用云端</button>` : ''}
        <span class="muted" id="cloud-status-msg-p6">
          ${escHtml(syncStatus.message || syncStatus.failure || (j.userId ? `游标 #${j.cursor} · ${formatLastSyncTime(j.last)} · 待发 ${pendingCnt} 项` : '未配置同步服务'))}
        </span>
      </div>
    `;

    const loginBtn = $('#cloud-login-btn-p6', panel);
    if (loginBtn) {
      loginBtn.onclick = async () => {
        const u = $('#cloud-url-p6', panel).value.trim();
        const name = $('#cloud-user-p6', panel).value.trim();
        const pw = $('#cloud-pass-p6', panel).value;
        try {
          await loginAccount(u, name, pw, async () => confirm(buildMergeConfirmMessage(name)));
        } catch (err) {
          host.toast('云同步登录失败：' + err.message, 'danger');
        }
      };
    }
    const syncBtn = $('#cloud-sync-btn-p6', panel);
    if (syncBtn) syncBtn.onclick = () => syncNow(true);
    const resyncBtn = $('#cloud-resync-btn-p6', panel);
    if (resyncBtn) {
      resyncBtn.onclick = async () => {
        try { await resyncFromCloud(); }
        catch (e) { host.toast(e.message, 'danger'); }
      };
    }
    const logoutBtn = $('#cloud-logout-btn-p6', panel);
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        if (!confirm('退出登录后将清除本机设备凭证，但保留账号绑定与离线改动队列，重新登录原账号后自动续传。确定退出？')) return;
        try {
          await logoutAccount();
          host.toast('已退出云同步登录。', 'ok');
        } catch (e) { host.toast(e.message, 'danger'); }
      };
    }
    const kl = $('#cloud-keep-local-p6', panel);
    if (kl) kl.onclick = () => resolveConflict(false);
    const ur = $('#cloud-use-remote-p6', panel);
    if (ur) ur.onclick = () => resolveConflict(true);
  }

  function renderCloudUi() {
    renderHomeCloudBar();
    renderSettingsCloudPanel();
    if (modalOpen) renderCloudModal(false);
  }

  async function hydrateCloud(webState) {
    if (!Storage || typeof Storage.getKv !== 'function') return;
    try {
      const rawJ = await Storage.getKv(KV_CLOUD_JOURNAL);
      const j = hydrateJournal(rawJ);
      if (j && j.url) {
        const trans = new WebCloudTransport(j);
        attachQueue(webState, j, trans, false);
        if (!j.device) syncStatus.expired = true;
        renderCloudUi();
        if (isSignedIn()) syncNow(false);
      }
    } catch (_) {}
  }

  function attach(bridgeHost) {
    host = bridgeHost;
    if (typeof window !== 'undefined' && !onlineBound) {
      onlineBound = true;
      window.addEventListener('online', () => {
        if (isSignedIn() && !syncStatus.busy) syncNow(false);
      });
    }
    if (typeof document !== 'undefined' && !escBound) {
      escBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalOpen) closeCloudModal();
      });
    }
    renderCloudUi();
    hydrateCloud(host.getState());
  }

  function onRenderAll() {
    if (!host) return;
    renderCloudUi();
  }

  const MisakaWebCloud = {
    CloudCodec,
    CloudQueueMod,
    PracticeData,
    PracticeRetention,
    DEFAULT_CLOUD_URL,
    normalizeSyncUrl,
    isValidSyncUrl,
    sha256Hex,
    formatLastSyncTime,
    getCloudButtonLabel,
    getCloudStatusText,
    webSessionToCloudDoc,
    cloudSessionDocToWeb,
    webStateToCloudDoc,
    applyCloudDocToWebState,
    WebCloudTransport,
    attach,
    onRenderAll,
    onLeavePracticeView,
    captureLocalChange,
    loginAccount,
    logoutAccount,
    syncNow,
    resyncFromCloud,
    resolveConflict,
    openCloudModal,
    closeCloudModal,
    getJournal,
    isEnabled,
    isSignedIn,
    renderCloudUi
  };

  globalObj.MisakaWebCloud = MisakaWebCloud;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebCloud;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
