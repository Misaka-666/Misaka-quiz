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
      const row = {
        questionId: String(r.questionId || (webQ && webQ.id) || (k.includes('#') ? k.split('#').slice(1).join('#') : k)),
        question: hQ || (webQ ? Models.questionToJson(Adapter.webQuestionToHarmony(webQ, 0)) : undefined),
        sourceBankId,
        sourceBankName: String(r.sourceBankName || session.title || ''),
        userAnswer: Array.isArray(r.userAnswer) ? r.userAnswer.slice() : [],
        userBlankAnswers: Array.isArray(r.userBlankAnswers) ? r.userBlankAnswers.slice() : [],
        correctAnswer: Array.isArray(r.correctAnswer) ? r.correctAnswer.slice() : (webQ && Array.isArray(webQ.answer) ? webQ.answer.slice() : []),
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
    const lastActiveAt = toMillis(session.lastActiveAt, 0) || toMillis(session.startedAt, 0) || Date.now();
    return {
      version: 1,
      sessionId: String(session.sessionId),
      revision: String(session.revision || '1'),
      mode,
      index: clampedIdx,
      currentIndex: clampedIdx,
      instantMode: mode === 'instant_feedback',
      title: String(session.title || '刷题练习'),
      scopeType: String(session.scopeType || 'BANK'),
      scopeValue: String(session.scopeValue || ''),
      sequentialBankId: String(session.sequentialBankId || ''),
      batchSize: Math.max(1, Number(session.batchSize || 5)),
      reciteMode: !!session.reciteMode,
      shuffleEnabled: !!session.shuffleEnabled,
      sessionSeed: Number(session.sessionSeed || 1),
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
        answered,
        correct,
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
        questionId: String(r.questionId || ''),
        sourceBankId: String(r.sourceBankId || banks[k] || ''),
        sourceBankName: String(r.sourceBankName || ''),
        userAnswer: uAns,
        userBlankAnswers: uBlanks,
        correct: !!r.correct,
        autoScored: r.autoScored !== false,
        revealed: !!r.revealed,
        selfGraded: !!r.selfGraded,
        score: Number(r.score || 0),
        fullScore: Number(r.fullScore || 1)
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
    return {
      version: 1,
      sessionId: String(snap.sessionId),
      revision: String(snap.revision || '1'),
      title: String(snap.title || '云端练习'),
      scopeType: String(snap.scopeType || 'BANK'),
      scopeValue: String(snap.scopeValue || ''),
      sequentialBankId: String(snap.sequentialBankId || ''),
      currentIndex: clampedIdx,
      instantMode,
      batchSize: Math.max(1, Number(snap.batchSize || 5)),
      reciteMode: !!snap.reciteMode,
      shuffleEnabled: !!snap.shuffleEnabled,
      sessionSeed: Number(snap.sessionSeed || 1),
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
      submittedGroups: {},
      batchSubmittedGroups: {}
    };
  }

  function webStateToCloudDoc(webState) {
    Adapter.ensureExtendedState(webState);
    const banks = (webState.banks || []).map(b => Models.bankToJson(Adapter.webBankToHarmony(b)));
    const bankById = new Map((webState.banks || []).map(b => [b.id, b]));

    const wrongBook = [];
    for (const bid of Object.keys(webState.wrongBook || {})) {
      const bank = bankById.get(bid);
      if (!bank) continue;
      const qById = new Map((bank.questions || []).map(q => [q.id, q]));
      for (const raw of (webState.wrongBook[bid] || [])) {
        if (!raw || !raw.id) continue;
        const q = qById.get(raw.id) || raw.nativeQuestion;
        if (!q) continue;
        const hq = Adapter.webQuestionToHarmony(q);
        const ts = toMillis(raw.timestamp, 0) || toMillis(raw.lastWrongAt, 1);
        const entry = new Models.WrongQuestionEntry(
          bid,
          bank.name || '',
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
        wrongBook.push(Models.wrongEntryToJson(entry));
      }
    }

    const favoriteQuestions = [];
    for (const bid of Object.keys(webState.favorites || {})) {
      const bank = bankById.get(bid);
      if (!bank) continue;
      const qById = new Map((bank.questions || []).map(q => [q.id, q]));
      const metaMap = (webState.crossPlatformMeta && webState.crossPlatformMeta.favoriteQuestions && webState.crossPlatformMeta.favoriteQuestions[bid]) || {};
      const seen = new Set();
      for (const qid of (webState.favorites[bid] || [])) {
        if (!qid || seen.has(qid)) continue;
        const q = qById.get(qid) || (metaMap[qid] && metaMap[qid].question);
        if (!q) continue;
        seen.add(qid);
        const entry = new Models.FavoriteQuestionEntry(
          bid,
          bank.name || '',
          Adapter.webQuestionToHarmony(q),
          toMillis(metaMap[qid] && metaMap[qid].favoritedAt, 1)
        );
        favoriteQuestions.push(Models.favoriteEntryToJson(entry));
      }
    }

    const slashedQuestions = (webState.slashedQuestions || [])
      .filter(s => s && s.bankId && s.questionKey)
      .map(s => Models.slashedEntryToJson(new Models.SlashedQuestionEntry(s.bankId, s.questionKey, Number(s.slashedAt || 1))));

    const pendingNotes = (webState.pendingNotes || [])
      .filter(n => n && n.bankId && n.questionId)
      .map(n => ({ bankId: String(n.bankId), questionId: String(n.questionId), addedAt: Number(n.addedAt || 1) }));

    const studyRecords = (webState.records || []).filter(r => r && r.id).map(r => {
      const hr = new Models.StudyRecord(
        String(r.id),
        String(r.mode === '考试' ? 'EXAM' : (r.mode === '练习' ? 'PRACTICE' : (r.mode || 'PRACTICE'))),
        String(r.bankId || ''),
        String(r.bankName || ''),
        toMillis(r.date, 1)
      );
      hr.totalQuestions = Number(r.total || 0);
      hr.answeredCount = Number(r.answered || 0);
      hr.correctCount = Number(r.correct || 0);
      hr.wrongCount = Number(r.wrong || 0);
      hr.accuracy = Number(r.accuracy || 0);
      hr.score = Number(r.score || 0);
      hr.totalScore = Number(r.totalScore || 0);
      hr.durationSeconds = Number(r.duration || 0);
      hr.questionResults = (Array.isArray(r.details) ? r.details : []).map(d => {
        const qr = new Models.StudyQuestionResult(
          String(d.questionId || ''),
          String(d.question || ''),
          Array.isArray(d.chosen) ? d.chosen.slice() : (Array.isArray(d.userAnswer) ? d.userAnswer.slice() : []),
          Array.isArray(d.answer) ? d.answer.slice() : [],
          !!d.correct,
          Number(d.score || 0),
          Number(d.fullScore || 1)
        );
        return qr;
      });
      return Models.studyRecordToJson(hr);
    });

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

  function applyCloudDocToWebState(webState, cloudDoc) {
    Adapter.ensureExtendedState(webState);
    if (!cloudDoc || typeof cloudDoc !== 'object') return webState;

    const banks = [];
    for (const rawB of (Array.isArray(cloudDoc.banks) ? cloudDoc.banks : [])) {
      const hb = Models.parseBank(rawB);
      if (hb) banks.push(Adapter.harmonyBankToWeb(hb));
    }

    const wrongBook = {};
    for (const rawW of (Array.isArray(cloudDoc.wrongBook) ? cloudDoc.wrongBook : [])) {
      const hw = Models.parseWrongEntry(rawW);
      if (!hw || !hw.bankId || !hw.question || !hw.question.id) continue;
      if (!wrongBook[hw.bankId]) wrongBook[hw.bankId] = [];
      wrongBook[hw.bankId].push({
        id: hw.question.id,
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
      });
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
        question: Adapter.harmonyQuestionToWeb(hf.question, 0)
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
      records.push({
        id: hr.id,
        mode: hr.mode === 'EXAM' ? '考试' : (hr.mode === 'PRACTICE' ? '练习' : hr.mode),
        bankId: hr.bankId,
        bankName: hr.bankName,
        total: hr.totalQuestions,
        answered: hr.answeredCount,
        correct: hr.correctCount,
        wrong: hr.wrongCount,
        accuracy: hr.accuracy,
        score: hr.score,
        totalScore: hr.totalScore,
        duration: hr.durationSeconds,
        date: hr.timestamp ? new Date(hr.timestamp).toISOString() : new Date().toISOString(),
        details: (hr.questionResults || []).map(qr => ({
          questionId: qr.questionId,
          question: qr.question,
          chosen: qr.userAnswer.slice(),
          userAnswer: qr.userAnswer.slice(),
          answer: qr.correctAnswer.slice(),
          correct: qr.correct,
          score: qr.score,
          fullScore: qr.fullScore
        }))
      });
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
      } else if (Storage && typeof Storage.getAsset === 'function') {
        const rec = await Storage.getAsset(localPath);
        if (rec && rec.bytes) bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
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
      if (Storage && typeof Storage.getAssetBySha256 === 'function') {
        const existing = await Storage.getAssetBySha256(name);
        if (existing && existing.bytes) {
          const b = existing.bytes instanceof Uint8Array ? existing.bytes : new Uint8Array(existing.bytes);
          return existing.dataUrl || uint8ToDataUrl(b, existing.mime || detectImageMime(b));
        }
      }
      const resp = await this.request('GET', 'images/' + name);
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (!bytes.length || bytes.length > PracticeData.MAX_ASSET_BYTES || (await sha256Hex(bytes)) !== name) {
        throw new Error('题图校验失败');
      }
      const mime = detectImageMime(bytes);
      const dataUrl = uint8ToDataUrl(bytes, mime);
      if (Storage && typeof Storage.putAsset === 'function') {
        await Storage.putAsset({ id: 'cloud_' + name, sha256: name, mime, bytes, dataUrl }).catch(() => {});
      }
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
  let onlineBound = false;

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

  function isSignedIn() {
    const j = getJournal();
    return !syncStatus.expired && !!j.userId && !!j.device;
  }

  function attachQueue(webState, journal, trans, initial = false) {
    const doc = webStateToCloudDoc(webState);
    const io = {
      save(data, j, apply) {
        persistJournalAsync(j);
        if (apply) {
          applyCloudDocToWebState(webState, data);
          if (host) {
            host.saveSilent();
            host.renderAll();
          }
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
      persistJournalAsync(j);
      host.saveSilent();
      if (queue) {
        try { queue.capture(webStateToCloudDoc(state)); } catch (_) {}
      }
      host.renderAll();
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
    }
  }

  function captureLocalChange() {
    if (!host || !queue) return;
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
  // 5. UI：首页「云同步状态条」+ 设置页「私人云同步 V4」管理卡片
  // =========================================================================

  function $(sel, root) { return (root || document).querySelector(sel); }
  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function fmtTs(ms) {
    if (!ms) return '尚未同步';
    try { return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false }); } catch (_) { return String(ms); }
  }

  function renderHomeCloudBar() {
    if (!host || typeof document === 'undefined') return;
    const wrap = $('#home-cloud-bar-p6');
    if (!wrap) return;
    const j = getJournal();
    if (!queue && !j.url) {
      wrap.innerHTML = '';
      return;
    }
    const state = host.getState();
    const pendingCnt = (j.pending ? j.pending.length : 0) + (j.sending ? j.sending.length : 0);
    const conflictCnt = j.conflicts ? j.conflicts.length : 0;
    const remoteId = (j.remote && j.remote[0]) || '';
    let remoteSession = null;
    if (remoteId) {
      if (state.practiceSession && state.practiceSession.sessionId === remoteId) remoteSession = state.practiceSession;
      else if (Array.isArray(state.savedPractices)) remoteSession = state.savedPractices.find(s => s && s.sessionId === remoteId);
    }

    const statusLine = syncStatus.busy
      ? (syncStatus.message || '正在同步...')
      : (syncStatus.failure
          ? `⚠ ${syncStatus.failure}`
          : (isSignedIn()
              ? `云同步已连接（${j.username}） · 上次同步 ${fmtTs(j.last)}${pendingCnt ? ` · 待传 ${pendingCnt} 项` : ''}`
              : `已退出云同步（${j.username || '原账号'}） · 保留本地游标 #${j.cursor}${pendingCnt ? ` · 离线待传 ${pendingCnt} 项` : ''}`));

    wrap.innerHTML = `
      <div class="cloud-status-bar-p6 ${syncStatus.failure || conflictCnt ? 'is-warn' : ''}">
        <div class="cloud-status-copy-p6">
          <b>私人云同步 V4</b>
          <span>${escHtml(statusLine)}</span>
        </div>
        <div class="row-actions">
          ${remoteSession ? `<button type="button" class="primary mini-btn" id="home-cloud-resume-remote-p6">接续云端练习（${(remoteSession.currentIndex || 0) + 1}/${remoteSession.questions.length}）</button>` : ''}
          ${conflictCnt > 0 ? `<button type="button" class="ghost mini-btn" id="home-cloud-keep-local-p6">保留本机</button><button type="button" class="primary mini-btn" id="home-cloud-use-remote-p6">采用云端</button>` : ''}
          ${isSignedIn() ? `<button type="button" class="ghost mini-btn" id="home-cloud-sync-now-p6" ${syncStatus.busy ? 'disabled' : ''}>立即同步</button>` : `<button type="button" class="ghost mini-btn" id="home-cloud-goto-settings-p6">重新登录</button>`}
        </div>
      </div>
    `;

    const syncBtn = $('#home-cloud-sync-now-p6', wrap);
    if (syncBtn) syncBtn.onclick = () => syncNow(true);
    const goSet = $('#home-cloud-goto-settings-p6', wrap);
    if (goSet) goSet.onclick = () => { const n = document.querySelector('.nav[data-view="settings"]'); if (n) n.click(); };
    const remBtn = $('#home-cloud-resume-remote-p6', wrap);
    if (remBtn && remoteSession) remBtn.onclick = () => resumeRemotePractice(remoteSession.sessionId);
    const keepLocal = $('#home-cloud-keep-local-p6', wrap);
    if (keepLocal) keepLocal.onclick = () => resolveConflict(false);
    const useRem = $('#home-cloud-use-remote-p6', wrap);
    if (useRem) useRem.onclick = () => resolveConflict(true);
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
    const pendingCnt = (j.pending ? j.pending.length : 0) + (j.sending ? j.sending.length : 0);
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
        <label>同步服务器地址<input id="cloud-url-p6" type="url" value="${escHtml(j.url || '')}" placeholder="https://sync.example.com" ${signed ? 'disabled' : ''} /></label>
        <label>账号<input id="cloud-user-p6" type="text" value="${escHtml(j.username || '')}" placeholder="管理员创建的用户名" ${signed ? 'disabled' : ''} /></label>
        <label>密码<input id="cloud-pass-p6" type="password" value="" placeholder="${signed ? '已登录，无需重填' : '输入账号密码'}" ${signed ? 'disabled' : ''} /></label>
      </div>
      <div class="actions wrap-v23" style="margin-top:10px">
        ${signed
          ? `<button type="button" class="primary" id="cloud-sync-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>立即同步</button>
             <button type="button" class="ghost danger" id="cloud-logout-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>退出登录</button>`
          : `<button type="button" class="primary" id="cloud-login-btn-p6" ${syncStatus.busy ? 'disabled' : ''}>登录并启用云同步</button>`
        }
        ${conflictCnt > 0 ? `<button type="button" class="ghost" id="cloud-keep-local-p6">冲突：保留本机</button><button type="button" class="primary" id="cloud-use-remote-p6">冲突：采用云端</button>` : ''}
        <span class="muted" id="cloud-status-msg-p6">
          ${escHtml(syncStatus.message || syncStatus.failure || (j.userId ? `游标 #${j.cursor} · 上次同步 ${fmtTs(j.last)} · 待发 ${pendingCnt} 项` : '未配置同步服务'))}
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
          await loginAccount(u, name, pw, async () => confirm('检测到本机已有题库数据，首次绑定将自动在本地保留合并前备份并与云端合并，是否继续？'));
        } catch (err) {
          host.toast('云同步登录失败：' + err.message, 'danger');
        }
      };
    }
    const syncBtn = $('#cloud-sync-btn-p6', panel);
    if (syncBtn) syncBtn.onclick = () => syncNow(true);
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
    normalizeSyncUrl,
    isValidSyncUrl,
    sha256Hex,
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
    resolveConflict,
    getJournal,
    isSignedIn,
    renderCloudUi
  };

  globalObj.MisakaWebCloud = MisakaWebCloud;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebCloud;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
