(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Adapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);
  const Storage = globalObj.MisakaWebStorage || (typeof require === 'function' ? require('./web-storage.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebAI] MisakaCore is required before web-ai-suite-p5.js');
  }
  if (!Adapter) {
    throw new Error('[MisakaWebAI] MisakaStateAdapter is required before web-ai-suite-p5.js');
  }

  // 直接复用鸿蒙全部 11 个纯逻辑 AI 模块
  const AiProfiles = Core.load('ai/AiProfiles');
  const Gemini = Core.load('ai/Gemini');
  const AiCodec = Core.load('ai/AiCodec');
  const AiPrompts = Core.load('ai/AiPrompts');
  const AiSse = Core.load('ai/AiSse');
  const AiSuggestions = Core.load('ai/AiSuggestions');
  const AiTypes = Core.load('ai/AiTypes');
  const AiSingleCache = Core.load('ai/AiSingleQuestionCacheCodec');
  const AiAnswerMarkdown = Core.load('ai/AiAnswerMarkdown');
  const AiAnalysisParagraphs = Core.load('ai/AiAnalysisParagraphs');
  const AiUsage = Core.load('ai/AiUsage');
  const LatexDisplayFormatter = Core.load('state/LatexDisplayFormatter');
  const OptionShuffle = Core.load('state/OptionShuffle');
  const DiagnosticsMod = Core.load('state/Diagnostics');
  const Models = Core.load('domain/Models');

  function aiDiagFeatureId(featureName) {
    const f = String(featureName || '');
    if (f.includes('单题')) return DiagnosticsMod.logFeature('单题解析');
    if (f.includes('追问')) return DiagnosticsMod.logFeature('问 AI');
    if (f.includes('核对')) return DiagnosticsMod.logFeature('导入核对');
    if (f.includes('补解析')) return DiagnosticsMod.logFeature('导入补解析');
    if (f.includes('重构')) return DiagnosticsMod.logFeature('导入重构');
    if (f.includes('题库')) return DiagnosticsMod.logFeature('题库分析');
    if (f.includes('测试')) return DiagnosticsMod.logFeature('测试连接');
    return 0;
  }

  const cacheListeners = new Set();

  function addCacheListener(fn) {
    if (typeof fn !== 'function') return () => {};
    cacheListeners.add(fn);
    return () => { cacheListeners.delete(fn); };
  }

  function notifyCacheChanged(questionKey = '') {
    for (const fn of [...cacheListeners]) {
      try { fn(questionKey); } catch (_) {}
    }
  }

  function formatDisplayText(raw) {
    const s = String(raw ?? '');
    if (!s) return '';
    return LatexDisplayFormatter.formatLatexDisplay(s);
  }

  const KV_AI_PROFILES = 'ai_profiles';
  const KV_AI_SECRETS = 'ai_secrets';
  const KV_SINGLE_CACHE = 'ai_single_cache';
  const KV_BANK_CACHE = 'ai_bank_cache';
  const KV_USAGE_INDEX = 'ai_usage_months_index';
  const KV_USAGE_PREFIX = 'ai_usage_';
  const CACHE_SCOPE = 'web';

  const PROVIDER_PRESETS = Object.freeze({
    DeepSeek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
    Gemini: { baseUrl: Gemini.GEMINI_BASE, model: 'gemini-2.5-flash' },
    'OpenAI 兼容': { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    '自定义': { baseUrl: '', model: '' }
  });

  const THINKING_LABELS = Object.freeze({
    default: '默认',
    none: '关闭',
    minimal: '最低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: '最高'
  });

  const DEFAULT_AI_PREFS = Object.freeze({
    singleAnalysis: true,
    freeAsk: true,
    importReview: true,
    importAnalysis: true,
    importRefactor: true,
    bankAnalysis: true,
    batchMaxQuestions: 10,
    refactorMaxChars: 12000,
    timeoutSec: 60
  });

  // =========================================================================
  // 1. 内存镜像存储 + IndexedDB 异步持久化（密钥绝不进入 state / 备份 / 云同步）
  // =========================================================================

  let memProfileJson = null;
  let memSecrets = {};
  let memSingleCacheText = null;
  let memBankCache = {};
  let memUsageMonths = new Map(); // YYYY-MM -> UsageRow[]
  let memUsageMonthList = [];
  let loadedFromStorage = false;
  let secretSeq = 0;

  function persistKvAsync(key, value) {
    if (!Storage || typeof Storage.setKv !== 'function') return Promise.resolve();
    try {
      return Promise.resolve(Storage.setKv(key, value)).catch(() => {});
    } catch (_) {
      return Promise.resolve();
    }
  }

  function deleteKvAsync(key) {
    if (!Storage || typeof Storage.deleteKv !== 'function') return Promise.resolve();
    try {
      return Promise.resolve(Storage.deleteKv(key)).catch(() => {});
    } catch (_) {
      return Promise.resolve();
    }
  }

  function createProfileStorageAdapter() {
    return {
      write(data) {
        memProfileJson = String(data);
        persistKvAsync(KV_AI_PROFILES, memProfileJson);
        return true;
      },
      add(key) {
        secretSeq += 1;
        const ref = `k_${Date.now().toString(36)}_${secretSeq}_${Math.random().toString(36).slice(2, 8)}`;
        memSecrets[ref] = String(key);
        persistKvAsync(KV_AI_SECRETS, { ...memSecrets });
        return ref;
      },
      read(ref) {
        return typeof memSecrets[ref] === 'string' ? memSecrets[ref] : '';
      },
      remove(ref) {
        if (Object.prototype.hasOwnProperty.call(memSecrets, ref)) {
          delete memSecrets[ref];
          persistKvAsync(KV_AI_SECRETS, { ...memSecrets });
        }
      },
      id() {
        return `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      }
    };
  }

  let profileBook = new AiProfiles.AiProfileBook(createProfileStorageAdapter());

  const singleCacheStorage = new AiSingleCache.SingleQuestionAiCacheStorage(
    (_scope) => {
      if (!memSingleCacheText) return null;
      try {
        return JSON.parse(memSingleCacheText);
      } catch (_) {
        return null;
      }
    },
    (_scope, text) => {
      memSingleCacheText = String(text);
      persistKvAsync(KV_SINGLE_CACHE, memSingleCacheText);
      return true;
    }
  );
  const singleCacheStore = new AiSingleCache.SingleQuestionAiCacheStore(singleCacheStorage);

  function currentMonthKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function resetMemoryForTests() {
    memProfileJson = null;
    memSecrets = {};
    memSingleCacheText = null;
    memBankCache = {};
    memUsageMonths = new Map();
    memUsageMonthList = [];
    loadedFromStorage = false;
    profileBook = new AiProfiles.AiProfileBook(createProfileStorageAdapter());
    singleCacheStore.resetMemoryCache();
  }

  function ensureAiPrefs(state) {
    Adapter.ensureExtendedState(state);
    const raw = state.settings.aiPrefs && typeof state.settings.aiPrefs === 'object' ? state.settings.aiPrefs : {};
    const clamp = (n, min, max, def) => {
      const v = Number(n);
      return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : def;
    };
    const prefs = {
      singleAnalysis: raw.singleAnalysis === undefined ? true : !!raw.singleAnalysis,
      freeAsk: raw.freeAsk === undefined ? true : !!raw.freeAsk,
      importReview: raw.importReview === undefined ? true : !!raw.importReview,
      importAnalysis: raw.importAnalysis === undefined ? true : !!raw.importAnalysis,
      importRefactor: raw.importRefactor === undefined ? true : !!raw.importRefactor,
      bankAnalysis: raw.bankAnalysis === undefined ? true : !!raw.bankAnalysis,
      batchMaxQuestions: clamp(raw.batchMaxQuestions, 1, 30, DEFAULT_AI_PREFS.batchMaxQuestions),
      refactorMaxChars: clamp(raw.refactorMaxChars, 1000, 60000, DEFAULT_AI_PREFS.refactorMaxChars),
      timeoutSec: clamp(raw.timeoutSec, 15, 180, DEFAULT_AI_PREFS.timeoutSec)
    };
    state.settings.aiPrefs = prefs;
    return prefs;
  }

  function detectLegacyProvider(baseUrl, model) {
    const u = String(baseUrl || '').toLowerCase();
    const m = String(model || '').toLowerCase();
    if (u.includes('generativelanguage.googleapis.com') || m.startsWith('gemini-')) return 'Gemini';
    if (u.includes('api.deepseek.com') || m.includes('deepseek')) return 'DeepSeek';
    if (u.includes('api.openai.com')) return 'OpenAI 兼容';
    return '自定义';
  }

  function loadAndMigrateProfiles(state, rawProfilesJson = undefined, secretsObj = undefined) {
    if (rawProfilesJson !== undefined) memProfileJson = rawProfilesJson;
    if (secretsObj !== undefined) memSecrets = secretsObj && typeof secretsObj === 'object' ? { ...secretsObj } : {};

    profileBook = new AiProfiles.AiProfileBook(createProfileStorageAdapter());
    const legacy = new AiProfiles.AiProfile();
    let legacyKey = '';
    const oldCfg = state && state.settings && state.settings.aiConfig && typeof state.settings.aiConfig === 'object'
      ? state.settings.aiConfig
      : null;

    if (oldCfg && (String(oldCfg.apiBaseUrl || '').trim() || String(oldCfg.apiKey || '').trim())) {
      legacy.provider = detectLegacyProvider(oldCfg.apiBaseUrl, oldCfg.modelName);
      legacy.baseUrl = String(oldCfg.apiBaseUrl || '').trim();
      legacy.model = String(oldCfg.modelName || 'deepseek-chat').trim();
      legacy.name = `${legacy.provider}（已迁移）`;
      legacy.thinking = 'default';
      legacyKey = String(oldCfg.apiKey || '').trim();
    }

    const ok = profileBook.load(memProfileJson, legacy, legacyKey);
    // 若完成首次旧配置迁移，清理 state.settings.aiConfig 中的明文密钥避免进入备份 JSON
    if (ok && memProfileJson && oldCfg && oldCfg.apiKey) {
      state.settings.aiConfig = { apiBaseUrl: '', apiKey: '', modelName: '' };
    }
    return { ok, book: profileBook };
  }

  async function hydrateFromIndexedDb(state) {
    if (loadedFromStorage || !Storage || typeof Storage.getKv !== 'function') {
      if (!loadedFromStorage) {
        loadAndMigrateProfiles(state);
        loadedFromStorage = true;
      }
      return;
    }
    try {
      const [rawProf, rawSec, rawSingle, rawBank, rawMonthIdx] = await Promise.all([
        Storage.getKv(KV_AI_PROFILES),
        Storage.getKv(KV_AI_SECRETS),
        Storage.getKv(KV_SINGLE_CACHE),
        Storage.getKv(KV_BANK_CACHE),
        Storage.getKv(KV_USAGE_INDEX)
      ]);
      memProfileJson = typeof rawProf === 'string' && rawProf.trim() ? rawProf : null;
      memSecrets = rawSec && typeof rawSec === 'object' && !Array.isArray(rawSec) ? { ...rawSec } : {};
      memSingleCacheText = typeof rawSingle === 'string' && rawSingle.trim() ? rawSingle : null;
      memBankCache = rawBank && typeof rawBank === 'object' && !Array.isArray(rawBank) ? { ...rawBank } : {};
      memUsageMonthList = Array.isArray(rawMonthIdx) ? rawMonthIdx.filter(m => /^\d{4}-\d{2}$/.test(m)) : [];

      const curMonth = currentMonthKey();
      if (!memUsageMonthList.includes(curMonth)) memUsageMonthList.push(curMonth);
      await Promise.all(memUsageMonthList.map(async (m) => {
        const raw = await Storage.getKv(KV_USAGE_PREFIX + m);
        if (typeof raw === 'string' && raw.trim()) {
          try {
            memUsageMonths.set(m, AiUsage.readUsageMonth(raw, m));
          } catch (_) {
            memUsageMonths.set(m, []);
          }
        }
      }));
      singleCacheStore.resetMemoryCache();
      loadAndMigrateProfiles(state);
      loadedFromStorage = true;
    } catch (_) {
      loadAndMigrateProfiles(state);
      loadedFromStorage = true;
    }
  }

  function getActiveConnection() {
    const conn = profileBook.connection;
    return new AiProfiles.AiConnection(
      Object.assign(new AiProfiles.AiProfile(), {
        provider: conn.provider,
        baseUrl: conn.baseUrl,
        model: conn.model,
        thinking: conn.thinking
      }),
      conn.key
    );
  }

  function isConfigured(conn = null) {
    const c = conn || profileBook.connection;
    return !!(c && String(c.baseUrl || '').trim() && String(c.key || '').trim() && String(c.model || '').trim());
  }

  function normalizeThinkingForModel(provider, model, thinking) {
    const opts = Gemini.aiThinkingOptions(provider, model);
    return opts.includes(thinking) ? thinking : 'default';
  }

  // =========================================================================
  // 2. 统一 SSE 流式传输 + 停滞看门狗（Watchdog）+ 本地回环测试放行 + 实报 Usage
  // =========================================================================

  function isLocalLoopbackHttp(url) {
    return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(String(url || '').trim());
  }

  function resolveEndpoint(conn, stream, listModels = false, pageToken = '') {
    const baseClean = String(conn.baseUrl || '').trim().replace(/\/+$/, '');
    const isGemini = conn.provider === 'Gemini';
    if (isLocalLoopbackHttp(baseClean)) {
      if (isGemini) {
        const root = baseClean.replace(/\/models$/, '') + '/models';
        if (listModels) return root + (pageToken ? '?pageToken=' + encodeURIComponent(pageToken) : '');
        const model = Gemini.geminiModel(conn.model);
        if (!/^[a-zA-Z0-9_.-]+$/.test(model)) throw new Error('请填写有效的 Gemini 模型名称。');
        return `${root}/${model}${stream ? ':streamGenerateContent?alt=sse' : ':generateContent'}`;
      }
      return baseClean.endsWith('/chat/completions') ? baseClean : `${baseClean}/chat/completions`;
    }
    if (isGemini) {
      return Gemini.geminiEndpoint(conn, stream, listModels, pageToken);
    }
    return AiCodec.normalizeChatEndpoint(conn.baseUrl);
  }

  function recordAiTokenUsage(conn, featureName, bankId, bankName, usageTokens, nowDate = new Date()) {
    if (!usageTokens || !usageTokens.reported) return null;
    const row = AiUsage.usageRow(conn, String(featureName || 'AI 请求'), String(bankId || ''), String(bankName || ''));
    row.day = AiUsage.usageDay(nowDate);
    if (row.host === '未知接口' && isLocalLoopbackHttp(conn.baseUrl)) {
      try { row.host = new URL(conn.baseUrl).hostname; } catch (_) {}
    }
    AiUsage.addUsage(row, usageTokens);
    const month = row.day.slice(0, 7);
    const rows = memUsageMonths.get(month) || [];
    AiUsage.mergeUsage(rows, row);
    memUsageMonths.set(month, rows);
    if (!memUsageMonthList.includes(month)) {
      memUsageMonthList.push(month);
      memUsageMonthList.sort().reverse();
      persistKvAsync(KV_USAGE_INDEX, memUsageMonthList.slice());
    }
    persistKvAsync(KV_USAGE_PREFIX + month, JSON.stringify(rows));
    return row;
  }

  function getUsageRowsForMonth(month) {
    return (memUsageMonths.get(month) || []).slice();
  }

  function getAvailableUsageMonths() {
    const cur = currentMonthKey();
    const set = new Set([cur, ...memUsageMonthList, ...memUsageMonths.keys()]);
    return [...set].sort().reverse();
  }

  function getUsageReport(month, filters = ['', '', '', ''], dimension = 0, state = null) {
    const rows = getUsageRowsForMonth(month);
    const [yStr, mStr] = String(month || currentMonthKey()).split('-');
    const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate() || 31;
    const start = `${month}-01`;
    const end = `${month}-${String(lastDay).padStart(2, '0')}`;
    const bankMap = new Map();
    if (state && Array.isArray(state.banks)) {
      state.banks.forEach(b => bankMap.set(b.id, b.name || '未命名题库'));
    }
    return AiUsage.usageReport(rows, start, end, filters, dimension, bankMap);
  }

  function clearUsageMonth(month) {
    memUsageMonths.set(month, []);
    persistKvAsync(KV_USAGE_PREFIX + month, JSON.stringify([]));
  }

  function clearAllUsage() {
    const months = getAvailableUsageMonths();
    memUsageMonths.clear();
    memUsageMonthList = [currentMonthKey()];
    months.forEach(m => deleteKvAsync(KV_USAGE_PREFIX + m));
    persistKvAsync(KV_USAGE_INDEX, memUsageMonthList.slice());
  }

  async function streamAiRequest(connection, opts = {}) {
    const conn = connection || getActiveConnection();
    AiCodec.validateAiConfig(conn.baseUrl || '', conn.key || '', conn.model || '');

    const isGemini = conn.provider === 'Gemini';
    const systemPrompt = String(opts.systemPrompt || '');
    const userPayload = String(opts.userPayload || '');
    const timeoutSec = Math.max(5, Math.min(180, Number(opts.timeoutSec) || 60));
    const fetchFn = opts.fetchImpl || globalObj.fetch;
    if (typeof fetchFn !== 'function') {
      throw new Error('当前环境不支持网络请求 fetch。');
    }

    const endpoint = resolveEndpoint(conn, true, false);
    const headers = Gemini.aiHeaders(conn, true);
    const body = isGemini
      ? Gemini.geminiBody(conn, systemPrompt, userPayload, true)
      : AiCodec.buildChatRequestBody(conn.model, systemPrompt, userPayload, null, true, conn.thinking, true);

    const controller = new AbortController();
    let timedOut = false;
    let watchdog = null;
    const armWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        timedOut = true;
        try { controller.abort(); } catch (_) {}
      }, timeoutSec * 1000);
    };
    const clearWatchdog = () => {
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
    };

    let thoughtPreview = '';
    const acc = new AiSse.AiSseAccumulator({
      onReasoning(chunk) {
        thoughtPreview = AiSse.appendAiReasoningPreview(thoughtPreview, String(chunk || ''));
        const cleanLine = thoughtPreview.trim();
        if (cleanLine && typeof opts.onThoughtLine === 'function') {
          opts.onThoughtLine(cleanLine);
        }
      },
      onContent(fullContent) {
        if (typeof opts.onContentText === 'function') {
          opts.onContentText(fullContent);
        }
      }
    }, isGemini);

    armWatchdog();
    const diagFeat = aiDiagFeatureId(opts.featureName);
    let diagOp = null;
    try { diagOp = DiagnosticsMod.diagnostics.begin('AI 流式请求', 0, diagFeat); } catch (_) {}
    let response;
    try {
      response = await fetchFn(endpoint, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal
      });
    } catch (err) {
      clearWatchdog();
      if (timedOut || (err && err.name === 'AbortError')) {
        if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '超时', 0, diagFeat); } catch (_) {} }
        throw new Error('AI 请求超时，请检查网络或调大超时时间。');
      }
      if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '网络异常', 0, diagFeat); } catch (_) {} }
      if (err && (err.name === 'TypeError' || /Failed to fetch/i.test(String(err.message || '')))) {
        throw new Error('网络请求被拦截或无法连接，请检查接口地址、网络连接与服务端的 CORS 跨域支持。');
      }
      throw err;
    }

    if (!response.ok) {
      clearWatchdog();
      if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, 'HTTP 异常', Number(response.status || 0), diagFeat); } catch (_) {} }
      const errText = await response.text().catch(() => '');
      throw new Error(AiCodec.formatAiHttpError(response.status, errText));
    }

    const contentType = String(response.headers && response.headers.get ? (response.headers.get('content-type') || '') : '').toLowerCase();
    // 兼容部分代理忽略 stream:true 直接返回整包 JSON 的情况
    if (contentType.includes('application/json') || !response.body || typeof response.body.getReader !== 'function') {
      try {
        const rawText = await response.text();
        clearWatchdog();
        let finalContent = '';
        let usageTokens = null;
        if (isGemini) {
          const out = Gemini.geminiOutput(rawText, false, (rawU) => {
            usageTokens = AiUsage.parseUsage(rawU, true) || usageTokens;
          });
          if (out.summary && typeof opts.onThoughtLine === 'function') {
            opts.onThoughtLine(AiSse.appendAiReasoningPreview('', out.summary).trim());
          }
          finalContent = out.text.trim();
        } else {
          finalContent = AiCodec.contentFromChatResponse(rawText, (rawU) => {
            usageTokens = AiUsage.parseUsage(rawU, false) || usageTokens;
          }).trim();
        }
        if (typeof opts.onContentText === 'function') opts.onContentText(finalContent);
        if (usageTokens && !opts.skipUsage) {
          recordAiTokenUsage(conn, opts.featureName, opts.bankId, opts.bankName, usageTokens);
        }
        if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '完成', Number(response.status || 200), diagFeat); } catch (_) {} }
        return { content: finalContent, usage: usageTokens, model: conn.model };
      } catch (err) {
        clearWatchdog();
        if (timedOut || (err && err.name === 'AbortError')) {
          if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '超时', 0, diagFeat); } catch (_) {} }
          throw new Error('AI 请求超时，请检查网络或调大超时时间。');
        }
        if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '流中断', 0, diagFeat); } catch (_) {} }
        throw err;
      }
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    try {
      while (true) {
        armWatchdog();
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          acc.push(decoder.decode(value, { stream: true }));
        }
      }
      const rest = decoder.decode();
      if (rest) acc.push(rest);
      clearWatchdog();
    } catch (err) {
      clearWatchdog();
      if (timedOut || (err && err.name === 'AbortError')) {
        if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '超时', 0, diagFeat); } catch (_) {} }
        throw new Error('AI 请求超时，请检查网络或调大超时时间。');
      }
      if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '流中断', 0, diagFeat); } catch (_) {} }
      throw err;
    }

    const content = acc.finish();
    if (!content) {
      if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '解析失败', Number(response.status || 200), diagFeat); } catch (_) {} }
      throw new Error('AI 接口返回内容为空。');
    }
    if (acc.usage && !opts.skipUsage) {
      recordAiTokenUsage(conn, opts.featureName, opts.bankId, opts.bankName, acc.usage);
    }
    if (diagOp) { try { DiagnosticsMod.diagnostics.end(diagOp, '完成', Number(response.status || 200), diagFeat); } catch (_) {} }
    return { content, usage: acc.usage, model: conn.model };
  }

  async function fetchGeminiModelList(conn, fetchImpl = null) {
    const fetchFn = fetchImpl || globalObj.fetch;
    if (!conn.baseUrl || !conn.key) throw new Error('请先填写 Gemini API 地址与 API Key。');
    const models = [];
    let pageToken = '';
    for (let guard = 0; guard < 10; guard++) {
      const url = resolveEndpoint(conn, false, true, pageToken);
      const resp = await fetchFn(url, {
        method: 'GET',
        headers: { 'x-goog-api-key': conn.key.trim(), 'Accept': 'application/json' }
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(AiCodec.formatAiHttpError(resp.status, errText));
      }
      const raw = await resp.text();
      pageToken = Gemini.appendGeminiModels(raw, models);
      if (!pageToken) break;
    }
    return models;
  }

  async function testConnectionDraft(draftProfile, key, timeoutSec = 30, fetchImpl = null) {
    const conn = new AiProfiles.AiConnection(draftProfile, key);
    AiCodec.validateAiConfig(conn.baseUrl, conn.key, conn.model);
    const res = await streamAiRequest(conn, {
      systemPrompt: '你是 Misaka Quiz 的接口连通性测试助手，只返回简短确认。',
      userPayload: JSON.stringify({ task: 'connection_test' }),
      featureName: '连通性测试',
      timeoutSec,
      skipUsage: true,
      fetchImpl
    });
    return `连接成功（${conn.model}）：${res.content.slice(0, 48)}`;
  }

  // =========================================================================
  // 3. XSS 安全原生 Markdown 渲染 + AI 单题解析/追问核心（Node 可测）
  // =========================================================================

  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function renderRunsHtml(runs) {
    if (!Array.isArray(runs)) return '';
    return runs.map(r => {
      const rawText = String(r && r.text || '');
      let safe = escHtml(rawText).replace(/\n/g, '<br>');
      if (r && r.code) safe = `<code class="ai-md-inline-code">${safe}</code>`;
      if (r && r.strike) safe = `<del>${safe}</del>`;
      if (r && r.italic) safe = `<em>${safe}</em>`;
      if (r && r.bold) safe = `<strong>${safe}</strong>`;
      return safe;
    }).join('');
  }

  function renderAiMarkdownHtml(source, opts = {}) {
    const text = String(source || '');
    const blocks = opts && opts.asAnalysis
      ? AiAnswerMarkdown.parseAiAnalysisMarkdown(text)
      : AiAnswerMarkdown.parseAiAnswerMarkdown(text);
    return blocks.map(block => {
      const kind = block.kind || (Array.isArray(block.rows) && block.rows.length > 0 ? 'table' : (block.heading ? 'heading' : (block.marker ? 'list' : 'paragraph')));
      if (kind === 'table' || (Array.isArray(block.rows) && block.rows.length > 0)) {
        const [headRow, ...bodyRows] = block.rows;
        const thead = `<thead><tr>${headRow.cells.map(c => `<th>${renderRunsHtml(c.runs)}</th>`).join('')}</tr></thead>`;
        const tbody = bodyRows.length
          ? `<tbody>${bodyRows.map(r => `<tr>${r.cells.map(c => `<td>${renderRunsHtml(c.runs)}</td>`).join('')}</tr>`).join('')}</tbody>`
          : '';
        return `<div class="ai-md-table-scroll"><table>${thead}${tbody}</table></div>`;
      }
      if (kind === 'divider') {
        return '<hr class="ai-md-hr" />';
      }
      if (kind === 'blockquote') {
        return `<blockquote class="ai-md-quote">${renderRunsHtml(block.runs)}</blockquote>`;
      }
      if (kind === 'code') {
        const codeText = (block.runs || []).map(r => String(r && r.text || '')).join('');
        const langAttr = block.codeLang ? ` data-lang="${escHtml(block.codeLang)}"` : '';
        return `<pre class="ai-md-code"${langAttr}><code>${escHtml(codeText)}</code></pre>`;
      }
      if (kind === 'math') {
        return `<div class="ai-md-math">${renderRunsHtml(block.runs)}</div>`;
      }
      if (kind === 'heading' || block.heading) {
        return `<h4 class="ai-md-h">${renderRunsHtml(block.runs)}</h4>`;
      }
      if (kind === 'list' || block.marker) {
        const indentPx = Math.max(0, Number(block.indent || 0)) * 16;
        const styleAttr = indentPx > 0 ? ` style="padding-left:${indentPx}px"` : '';
        return `<div class="ai-md-li"${styleAttr}><span class="ai-md-marker">${escHtml(block.marker)}</span><span>${renderRunsHtml(block.runs)}</span></div>`;
      }
      return `<p class="ai-md-p">${renderRunsHtml(block.runs)}</p>`;
    }).join('');
  }

  function defaultOriginalDisplayOpts(harmonyQ) {
    return OptionShuffle.practiceDisplayOptions(harmonyQ, false, 0, '');
  }

  function buildSingleQuestionSnapshot(bankId, webQ, displayOpts, userAnswer) {
    const hq = Adapter.webQuestionToHarmony(webQ);
    const dOpts = Array.isArray(displayOpts) && displayOpts.length > 0 ? displayOpts : defaultOriginalDisplayOpts(hq);
    const uAns = Array.isArray(userAnswer) ? userAnswer.slice() : [];
    const questionKey = AiSingleCache.singleQuestionAiQuestionKey(String(bankId || ''), hq);
    const cacheKey = AiSingleCache.singleQuestionAiCacheKey(String(bankId || ''), hq, dOpts, uAns);
    return { bankId: String(bankId || ''), harmonyQ: hq, displayOpts: dOpts, userAnswer: uAns, questionKey, cacheKey };
  }

  function loadSingleQuestionCache(bankId, webQ, displayOpts, userAnswer, compactContext = false) {
    const snap = buildSingleQuestionSnapshot(bankId, webQ, displayOpts, userAnswer);
    const loadRes = singleCacheStore.loadWithFallback(CACHE_SCOPE, snap.bankId, snap.harmonyQ, snap.displayOpts, snap.userAnswer);
    const history = singleCacheStore.historyForQuestion(CACHE_SCOPE, snap.bankId, snap.harmonyQ);
    const fallbackNote = loadRes && !loadRes.exactMatch
      ? AiSingleCache.formatFallbackAnalysisNote(snap.harmonyQ, snap.displayOpts, loadRes, snap.userAnswer, !!compactContext)
      : '';
    return {
      cacheKey: snap.cacheKey,
      questionKey: snap.questionKey,
      exactMatch: !!(loadRes && loadRes.exactMatch),
      optionsRemapped: !!(loadRes && loadRes.optionsRemapped),
      cachedUserAnswerDisplay: loadRes ? loadRes.cachedUserAnswerDisplay : [],
      fallbackNote,
      analysis: loadRes ? loadRes.analysis : null,
      history
    };
  }

  function getSingleQuestionAiSummary(bankId, webQ) {
    if (!bankId || !webQ) return { hasAnalysis: false, askCount: 0, label: '' };
    const hq = Adapter.webQuestionToHarmony(webQ);
    const s = singleCacheStore.summary(CACHE_SCOPE, String(bankId), hq);
    const parts = [];
    if (s.hasAnalysis) parts.push('AI 解析');
    if (s.askCount > 0) parts.push(`${s.askCount} 问`);
    return { hasAnalysis: !!s.hasAnalysis, askCount: Number(s.askCount || 0), label: parts.join(' · ') };
  }

  async function runSingleQuestionAnalysis(params) {
    const { bankId, bankName, webQ, displayOpts, userAnswer, connection, timeoutSec, onThoughtLine, fetchImpl } = params;
    const conn = connection || getActiveConnection();
    const snap = buildSingleQuestionSnapshot(bankId, webQ, displayOpts, userAnswer);
    const reqToken = singleCacheStore.beginRequest(snap.bankId, snap.harmonyQ, snap.displayOpts, snap.userAnswer);

    // 将展示序与映射后的用户答案传给 AI，避免乱序字母错位
    const mapped = snap.displayOpts.length > 0
      ? AiSuggestions.aiDisplayQuestionWithAnswer(snap.harmonyQ, snap.displayOpts, snap.userAnswer)
      : { question: snap.harmonyQ, userAnswer: snap.userAnswer };
    const optionKeys = snap.displayOpts.length > 0
      ? snap.displayOpts.map(o => String(o.displayKey || '').trim().toUpperCase())
      : null;

    const userPayload = AiCodec.singleQuestionUserPayload(mapped.question, mapped.userAnswer);
    const streamRes = await streamAiRequest(conn, {
      systemPrompt: AiPrompts.AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT,
      userPayload,
      featureName: '单题分析',
      bankId: snap.bankId,
      bankName: bankName || '',
      timeoutSec,
      onThoughtLine,
      fetchImpl
    });

    const parsed = AiCodec.parseSingleQuestionAnalysis(streamRes.content, snap.harmonyQ.id, optionKeys);
    parsed.sourceModel = conn.model;

    if (!AiSingleCache.isCompleteSingleQuestionAnalysis(parsed)) {
      throw new Error('AI 未返回完整有效的单题解析，已保留旧缓存。');
    }

    const saved = singleCacheStore.save(
      CACHE_SCOPE, snap.bankId, snap.harmonyQ, snap.displayOpts, snap.userAnswer, parsed, reqToken, Date.now()
    );
    if (saved) notifyCacheChanged(snap.questionKey);
    return { cacheKey: snap.cacheKey, questionKey: snap.questionKey, analysis: parsed, saved, reqToken };
  }

  async function runSingleQuestionFollowUp(params) {
    const { bankId, bankName, webQ, displayOpts, userAnswer, prompt, connection, timeoutSec, onThoughtLine, onContentText, fetchImpl } = params;
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) throw new Error('请输入要追问的问题。');
    const conn = connection || getActiveConnection();
    const snap = buildSingleQuestionSnapshot(bankId, webQ, displayOpts, userAnswer);
    const orderCode = AiSingleCache.displayOptionOrderCode(snap.displayOpts);

    const qaId = `qa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const pendingTurn = new AiSingleCache.AiQuestionTurn(qaId, cleanPrompt, '', conn.model, orderCode);
    singleCacheStore.saveTurnForQuestion(CACHE_SCOPE, snap.bankId, snap.harmonyQ, pendingTurn);
    notifyCacheChanged(snap.questionKey);

    const mapped = snap.displayOpts.length > 0
      ? AiSuggestions.aiDisplayQuestionWithAnswer(snap.harmonyQ, snap.displayOpts, snap.userAnswer)
      : { question: snap.harmonyQ, userAnswer: snap.userAnswer };

    const userPayload = AiCodec.freeAskUserPayload(mapped.question, cleanPrompt);
    const streamRes = await streamAiRequest(conn, {
      systemPrompt: AiPrompts.AI_FREE_ASK_SYSTEM_PROMPT,
      userPayload,
      featureName: '练习追问',
      bankId: snap.bankId,
      bankName: bankName || '',
      timeoutSec,
      onThoughtLine,
      onContentText,
      fetchImpl
    });

    const doneTurn = new AiSingleCache.AiQuestionTurn(qaId, cleanPrompt, streamRes.content, conn.model, orderCode);
    singleCacheStore.saveTurnForQuestion(CACHE_SCOPE, snap.bankId, snap.harmonyQ, doneTurn);
    notifyCacheChanged(snap.questionKey);
    return { qaId, cacheKey: snap.cacheKey, questionKey: snap.questionKey, turn: doneTurn };
  }

  function saveBankAnalysisCache(bankId, analysisObj, meta = {}) {
    if (!bankId || !analysisObj) return;
    memBankCache[bankId] = {
      updatedAt: Date.now(),
      sourceModel: String(meta.sourceModel || ''),
      sentCount: Number(meta.sentCount || 0),
      truncated: !!meta.truncated,
      analysis: JSON.parse(JSON.stringify(analysisObj))
    };
    persistKvAsync(KV_BANK_CACHE, { ...memBankCache });
  }

  function loadBankAnalysisCache(bankId) {
    return (memBankCache && memBankCache[bankId]) || null;
  }

  function clearCachesForBanks(bankIds) {
    const ids = Array.isArray(bankIds) ? bankIds : [...(bankIds || [])];
    let changedBank = false;
    for (const bid of ids) {
      if (!bid) continue;
      singleCacheStore.clearBank(CACHE_SCOPE, String(bid));
      if (Object.prototype.hasOwnProperty.call(memBankCache, bid)) {
        delete memBankCache[bid];
        changedBank = true;
      }
    }
    if (changedBank) persistKvAsync(KV_BANK_CACHE, { ...memBankCache });
    notifyCacheChanged('');
  }

  function clearSingleCacheForBank(bankId) {
    if (!bankId) return false;
    const removed = singleCacheStore.clearBank(CACHE_SCOPE, String(bankId));
    if (removed) notifyCacheChanged('');
    return removed;
  }

  function clearAllSingleQuestionAiCache() {
    const ok = singleCacheStore.clearAll(CACHE_SCOPE);
    notifyCacheChanged('');
    return ok;
  }

  function getRawSingleCacheObject() {
    if (!memSingleCacheText) return null;
    try { return JSON.parse(memSingleCacheText); } catch (_) { return null; }
  }

  function clearAllAiCaches() {
    singleCacheStore.clearAll(CACHE_SCOPE);
    memBankCache = {};
    persistKvAsync(KV_BANK_CACHE, {});
    notifyCacheChanged('');
  }

  // =========================================================================
  // 4. 浏览器 UI 渲染与交互（设置页、练习页单题+追问、导入三件套、编辑器、题库分析、Token统计）
  // =========================================================================

  let host = null;
  let activePracticeKey = '';
  let importSuggestionsMap = new Map(); // questionId -> AiReviewSuggestion[]
  let bankAnalysisTasks = new Map();    // bankId -> { status, thought, error }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return [...(root || document).querySelectorAll(sel)]; }

  function ensureModalRoot() {
    let root = $('#misaka-v2-modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'misaka-v2-modal-root';
      root.className = 'misaka-v2-modal-backdrop is-hidden';
      root.setAttribute('aria-hidden', 'true');
      root.addEventListener('click', (e) => { if (e.target === root) closeModal(); });
      document.body.appendChild(root);
    }
    return root;
  }

  function openModal(html) {
    const root = ensureModalRoot();
    root.innerHTML = `<div class="misaka-v2-modal-panel" role="dialog" aria-modal="true" style="width:min(760px,100%)">${html}</div>`;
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

  function buildProfileSwitcherOptionsHtml() {
    const list = profileBook.data.profiles || [];
    if (!list.length) return '<option value="">未配置 AI</option>';
    return list.map(p => `<option value="${escHtml(p.id)}" ${p.id === profileBook.data.activeId ? 'selected' : ''}>${escHtml(p.name)} (${escHtml(p.model || p.provider)})</option>`).join('');
  }

  // ---------- 4A. 设置页多配置 + 功能开关 + Token 统计入口 ----------
  function renderSettingsAiPanel() {
    if (!host || typeof document === 'undefined') return;
    const settingsCard = $('#settings .card');
    if (!settingsCard) return;
    const state = host.getState();
    const prefs = ensureAiPrefs(state);

    let panel = $('#settings-ai-panel');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'settings-ai-panel';
      panel.className = 'data-tools-v23';
      settingsCard.appendChild(panel);
    }

    const cur = profileBook.current();
    const curConn = profileBook.connection;
    const activeProvider = PROVIDER_PRESETS[cur.provider] ? cur.provider : 'DeepSeek';
    const thinkingOpts = Gemini.aiThinkingOptions(activeProvider, cur.model || PROVIDER_PRESETS[activeProvider].model);
    const activeThinking = thinkingOpts.includes(cur.thinking) ? cur.thinking : 'default';

    const profileChips = (profileBook.data.profiles || []).map(p => `
      <div class="ai-profile-chip-p5 ${p.id === profileBook.data.activeId ? 'is-active' : ''}">
        <div style="min-width:0;flex:1">
          <b>${escHtml(p.name)}</b>
          <div class="muted" style="font-size:12px">${escHtml(p.provider)} · ${escHtml(p.model || '未填模型')}</div>
        </div>
        <div class="row-actions">
          ${p.id === profileBook.data.activeId ? '<span class="ai-badge-p5 is-model">当前</span>' : `<button type="button" class="ghost mini-btn" data-ai-select-prof="${escHtml(p.id)}">启用</button>`}
          <button type="button" class="ghost danger mini-btn" data-ai-del-prof="${escHtml(p.id)}">删除</button>
        </div>
      </div>
    `).join('');

    panel.innerHTML = `
      <div class="section-head compact">
        <div>
          <h2>AI 多配置与功能开关</h2>
          <p class="muted">支持 DeepSeek、Gemini 原生协议（含思考强度与模型列表）、OpenAI 兼容接口。密钥独立保存于本机 IndexedDB，绝不随备份或云同步导出。</p>
        </div>
        <div class="row-actions">
          <button type="button" class="primary mini-btn" id="ai-open-usage-btn-p5">查看 Token 用量统计</button>
          <button type="button" class="ghost mini-btn" id="ai-clear-cache-btn-p5">清空 AI 缓存</button>
        </div>
      </div>

      ${profileChips ? `<div class="ai-settings-profiles-grid-p5">${profileChips}</div>` : '<p class="muted">尚未保存 AI 配置，填写下方表单即可新增。</p>'}

      <div class="form-grid" style="margin-top:10px">
        <label>配置名称<input id="ai-prof-name-p5" value="${escHtml(cur.name || '')}" placeholder="例如：主力 DeepSeek / Gemini 2.5" /></label>
        <label>服务商预设
          <select id="ai-prof-provider-p5">
            ${Object.keys(PROVIDER_PRESETS).map(k => `<option value="${escHtml(k)}" ${k === activeProvider ? 'selected' : ''}>${escHtml(k)}</option>`).join('')}
          </select>
        </label>
        <label>API 地址
          <input id="ai-api-base" type="url" value="${escHtml(cur.baseUrl || PROVIDER_PRESETS[activeProvider].baseUrl)}" placeholder="https://..." />
        </label>
        <label>API Key（本机独立保存）
          <input id="ai-api-key" type="password" value="${escHtml(curConn.key || '')}" placeholder="sk-... 或 AIza..." />
        </label>
        <label>模型名称
          <input id="ai-model-name" value="${escHtml(cur.model || PROVIDER_PRESETS[activeProvider].model)}" placeholder="deepseek-chat / gemini-2.5-flash" />
        </label>
        <label>思考强度
          <select id="ai-prof-thinking-p5">
            ${thinkingOpts.map(t => `<option value="${escHtml(t)}" ${t === activeThinking ? 'selected' : ''}>${escHtml(THINKING_LABELS[t] || t)}</option>`).join('')}
          </select>
        </label>
      </div>

      <div class="actions wrap-v23" style="margin-top:10px">
        <button class="primary" id="ai-save-config-btn" type="button">保存当前配置</button>
        <button class="ghost" id="ai-save-as-new-btn-p5" type="button">另存为新配置</button>
        <button class="ghost" id="ai-test-connection-btn" type="button">测试连接</button>
        <button class="ghost" id="ai-gemini-models-btn-p5" type="button" ${activeProvider === 'Gemini' ? '' : 'hidden style="display:none"'}>获取模型列表</button>
        <button class="ghost" id="ai-gemini-official-btn-p5" type="button" ${activeProvider === 'Gemini' ? '' : 'hidden style="display:none"'}>恢复官方地址</button>
        <span id="ai-config-status" class="muted"></span>
      </div>

      <div class="practice-prefs-panel-p3" style="margin-top:14px">
        <div class="practice-prefs-head"><b>AI 全局功能开关与限额</b><span>全局共用，不影响配置切换</span></div>
        <div class="practice-prefs-grid">
          <label class="pref-toggle-item"><input type="checkbox" data-ai-pref="singleAnalysis" ${prefs.singleAnalysis ? 'checked' : ''} /><span>题目页 AI 分析（练习与笔记本详情）</span></label>
          <label class="pref-toggle-item"><input type="checkbox" data-ai-pref="freeAsk" ${prefs.freeAsk ? 'checked' : ''} /><span>题目页「问 AI」追问</span></label>
          <label class="pref-toggle-item"><input type="checkbox" data-ai-pref="importReview" ${prefs.importReview ? 'checked' : ''} /><span>导入 AI 核对</span></label>
          <label class="pref-toggle-item"><input type="checkbox" data-ai-pref="importAnalysis" ${prefs.importAnalysis ? 'checked' : ''} /><span>导入 AI 补解析</span></label>
          <label class="pref-toggle-item"><input type="checkbox" data-ai-pref="importRefactor" ${prefs.importRefactor ? 'checked' : ''} /><span>导入 AI 重构原文</span></label>
          <label class="pref-toggle-item"><input type="checkbox" data-ai-pref="bankAnalysis" ${prefs.bankAnalysis ? 'checked' : ''} /><span>题库 AI 深度分析</span></label>
          <label class="pref-inline-number"><span>单批上限</span><input type="number" min="1" max="30" data-ai-pref-num="batchMaxQuestions" value="${prefs.batchMaxQuestions}" /></label>
          <label class="pref-inline-number"><span>重构字数上限</span><input type="number" min="1000" max="60000" step="1000" data-ai-pref-num="refactorMaxChars" value="${prefs.refactorMaxChars}" /></label>
          <label class="pref-inline-number"><span>超时(秒)</span><input type="number" min="15" max="180" data-ai-pref-num="timeoutSec" value="${prefs.timeoutSec}" /></label>
        </div>
      </div>
    `;

    const provSel = $('#ai-prof-provider-p5', panel);
    const baseInp = $('#ai-api-base', panel);
    const keyInp = $('#ai-api-key', panel);
    const modelInp = $('#ai-model-name', panel);
    const thinkSel = $('#ai-prof-thinking-p5', panel);
    const nameInp = $('#ai-prof-name-p5', panel);
    const statusEl = $('#ai-config-status', panel);
    const modelsBtn = $('#ai-gemini-models-btn-p5', panel);
    const officialBtn = $('#ai-gemini-official-btn-p5', panel);

    const syncThinkingDropdown = () => {
      const p = provSel.value;
      const m = modelInp.value.trim();
      const opts = Gemini.aiThinkingOptions(p, m);
      const prev = thinkSel.value;
      const next = opts.includes(prev) ? prev : 'default';
      thinkSel.innerHTML = opts.map(t => `<option value="${escHtml(t)}" ${t === next ? 'selected' : ''}>${escHtml(THINKING_LABELS[t] || t)}</option>`).join('');
      thinkSel.value = next;
      const isGem = p === 'Gemini';
      if (modelsBtn) { modelsBtn.hidden = !isGem; modelsBtn.style.display = isGem ? '' : 'none'; }
      if (officialBtn) { officialBtn.hidden = !isGem; officialBtn.style.display = isGem ? '' : 'none'; }
    };

    provSel.onchange = () => {
      const preset = PROVIDER_PRESETS[provSel.value];
      if (preset) {
        if (preset.baseUrl) baseInp.value = preset.baseUrl;
        if (preset.model) modelInp.value = preset.model;
      }
      syncThinkingDropdown();
    };
    modelInp.addEventListener('input', syncThinkingDropdown);

    const buildDraft = (asNew = false) => {
      const p = new AiProfiles.AiProfile();
      p.id = asNew ? '' : (cur.id || '');
      p.name = nameInp.value.trim();
      p.provider = provSel.value;
      p.baseUrl = baseInp.value.trim();
      p.model = modelInp.value.trim();
      p.thinking = normalizeThinkingForModel(p.provider, p.model, thinkSel.value);
      return p;
    };

    const doSave = (asNew) => {
      try {
        const draft = buildDraft(asNew);
        profileBook.save(draft, keyInp.value.trim());
        renderSettingsAiPanel();
        host.toast(asNew ? '已另存为新 AI 配置。' : 'AI 配置已保存。', 'ok');
      } catch (e) {
        if (statusEl) statusEl.textContent = '保存失败：' + e.message;
      }
    };

    $('#ai-save-config-btn', panel).onclick = () => doSave(false);
    $('#ai-save-as-new-btn-p5', panel).onclick = () => doSave(true);

    $('#ai-test-connection-btn', panel).onclick = async () => {
      statusEl.textContent = '正在测试连接...';
      try {
        const msg = await testConnectionDraft(buildDraft(false), keyInp.value.trim(), prefs.timeoutSec);
        statusEl.textContent = msg;
      } catch (e) {
        statusEl.textContent = '连接失败：' + e.message;
      }
    };

    if (officialBtn) {
      officialBtn.onclick = () => {
        baseInp.value = Gemini.GEMINI_BASE;
        statusEl.textContent = '已恢复 Gemini 官方地址。';
      };
    }

    if (modelsBtn) {
      modelsBtn.onclick = async () => {
        modelsBtn.disabled = true;
        modelsBtn.textContent = '拉取中...';
        try {
          const conn = new AiProfiles.AiConnection(buildDraft(false), keyInp.value.trim());
          const list = await fetchGeminiModelList(conn);
          if (!list.length) {
            host.toast('未获取到支持生成内容的 Gemini 模型。', 'warn');
          } else {
            openModelPickerModal(list, modelInp.value.trim(), (picked) => {
              modelInp.value = picked;
              syncThinkingDropdown();
            });
          }
        } catch (e) {
          host.toast('获取模型列表失败：' + e.message, 'danger');
        } finally {
          modelsBtn.disabled = false;
          modelsBtn.textContent = '获取模型列表';
        }
      };
    }

    $$('[data-ai-select-prof]', panel).forEach(btn => {
      btn.onclick = () => {
        try {
          profileBook.select(btn.dataset.aiSelectProf);
          renderSettingsAiPanel();
          host.toast('已切换当前 AI 配置。', 'ok');
        } catch (e) { host.toast(e.message, 'danger'); }
      };
    });
    $$('[data-ai-del-prof]', panel).forEach(btn => {
      btn.onclick = () => {
        if (!confirm('确定删除该 AI 配置？')) return;
        try {
          profileBook.remove(btn.dataset.aiDelProf, false);
          renderSettingsAiPanel();
          host.toast('已删除配置。', 'ok');
        } catch (e) { host.toast(e.message, 'danger'); }
      };
    });

    $$('[data-ai-pref]', panel).forEach(cb => {
      cb.onchange = () => {
        prefs[cb.dataset.aiPref] = !!cb.checked;
        host.saveSilent();
      };
    });
    $$('[data-ai-pref-num]', panel).forEach(inp => {
      inp.onchange = () => {
        prefs[inp.dataset.aiPrefNum] = Number(inp.value);
        ensureAiPrefs(state);
        host.saveSilent();
      };
    });

    $('#ai-open-usage-btn-p5', panel).onclick = () => openUsageStatsModal();
    $('#ai-clear-cache-btn-p5', panel).onclick = () => {
      if (!confirm('确定清空全部单题与题库 AI 本地缓存？')) return;
      clearAllAiCaches();
      host.toast('已清空全部 AI 本地缓存。', 'ok');
    };
  }

  function openModelPickerModal(models, currentModel, onPick) {
    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <h3>选择 Gemini 模型（共 ${models.length} 个）</h3>
        <button type="button" class="ghost mini-btn" id="mp-close-p5">关闭</button>
      </div>
      <div class="ai-model-picker-list-p5">
        ${models.map(m => `<button type="button" class="ai-model-picker-item-p5 ${m === currentModel ? 'is-selected' : ''}" data-pick-model="${escHtml(m)}">${escHtml(m)}</button>`).join('')}
      </div>
    `);
    $('#mp-close-p5', modal).onclick = closeModal;
    $$('[data-pick-model]', modal).forEach(btn => {
      btn.onclick = () => {
        const picked = btn.dataset.pickModel;
        closeModal();
        if (typeof onPick === 'function') onPick(picked);
      };
    });
  }

  // ---------- 4B. 共用单题 AI 面板（练习页 & 笔记本详情页 + 错题/收藏只读弹层） ----------
  function renderSingleAnalysisResultHtml(analysis, fallbackNote = '') {
    if (!analysis) return '';
    const analysisHtml = String(analysis.analysis || '').trim()
      ? `<div class="ai-analysis-paras-p5">${renderAiMarkdownHtml(analysis.analysis || '', { asAnalysis: true })}</div>`
      : '';
    const optRows = Array.isArray(analysis.optionAnalyses) && analysis.optionAnalyses.length
      ? `<div class="option-analyses-box"><div class="option-analyses-title">AI 选项解析</div>${analysis.optionAnalyses.map(o => `
          <div class="option-analysis-row">
            <span class="option-analysis-key">${escHtml(o.key)}.</span>
            <span class="option-analysis-text">${escHtml(formatDisplayText(o.analysis))}</span>
          </div>
        `).join('')}</div>`
      : '';

    const warnHighlight = analysis.needsReview || analysis.matchesLocalAnswer === false;
    const matchBadge = analysis.matchesLocalAnswer === true
      ? '<span class="ai-badge-p5 is-ok">与题库一致</span>'
      : (analysis.matchesLocalAnswer === false ? '<span class="ai-badge-p5 is-warn">⚠ 与题库不一致</span>' : '');
    const confBadge = `<span class="ai-badge-p5">${escHtml(AiSuggestions.aiConfidenceLabel(analysis.confidence || 'MEDIUM'))}</span>`;
    const modelBadge = analysis.sourceModel ? `<span class="ai-badge-p5 is-model">来源模型：${escHtml(analysis.sourceModel)}</span>` : '';
    const reviewBadge = analysis.needsReview ? '<span class="ai-badge-p5 is-warn">⚠ 建议人工复核</span>' : '';
    const fbHtml = fallbackNote
      ? `<div class="ai-fallback-note-p9">${escHtml(fallbackNote)}</div>`
      : '';

    return `
      <div class="ai-result-card-p5 ${warnHighlight ? 'is-warning' : ''}">
        <div class="ai-result-head-p5">
          <b>AI 总解析</b>
          <div class="ai-badges-row-p5">${modelBadge}${matchBadge}${confBadge}${reviewBadge}</div>
        </div>
        ${fbHtml}
        ${analysis.suggestedAnswer ? `<div style="font-size:13px;margin-bottom:6px"><b>AI 建议答案：</b>${escHtml(formatDisplayText(analysis.suggestedAnswer))}</div>` : ''}
        ${analysis.warning ? `<div class="feedback warn" style="margin:6px 0">${escHtml(formatDisplayText(analysis.warning))}</div>` : ''}
        ${analysisHtml}
        ${optRows}
      </div>
    `;
  }

  function renderFollowUpTurnsHtml(turns, currentDisplayOpts = [], readOnly = false) {
    if (!Array.isArray(turns) || !turns.length) return '';
    return turns.map(t => {
      const orderNote = AiSingleCache.formatDisplayOrderDiffNote(String(t.displayOrder || ''), currentDisplayOpts || []);
      const pendingText = readOnly ? '尚无回答记录' : 'AI 正在回答中...';
      return `
        <div class="ai-qa-turn-p5" data-qa-turn-id="${escHtml(t.id)}">
          <div class="ai-qa-q-p5">
            <span>问：${escHtml(formatDisplayText(t.prompt))}</span>
            ${t.sourceModel ? `<span class="ai-badge-p5 is-model" style="margin-left:6px">${escHtml(t.sourceModel)}</span>` : ''}
          </div>
          ${orderNote ? `<div class="ai-order-diff-note-p9">${escHtml(orderNote)}</div>` : ''}
          <div class="ai-qa-a-p5">${t.reply ? renderAiMarkdownHtml(t.reply) : `<span class="muted">${pendingText}</span>`}</div>
        </div>
      `;
    }).join('');
  }

  function openAiQuestionCacheModal(ctx) {
    if (!host || !ctx || !ctx.bankId || !ctx.webQ) return;
    const hq = Adapter.webQuestionToHarmony(ctx.webQ);
    const origOpts = defaultOriginalDisplayOpts(hq);
    const loaded = loadSingleQuestionCache(ctx.bankId, ctx.webQ, origOpts, [], true);
    const analysisHtml = loaded.analysis
      ? renderSingleAnalysisResultHtml(loaded.analysis, loaded.fallbackNote)
      : '<div class="muted" style="margin:8px 0">暂无单题 AI 参考分析记录。</div>';
    const historyHtml = loaded.history.length > 0
      ? `<div class="ai-followup-wrap-p5" style="margin-top:12px">
           <div class="ai-qa-toggle-bar-p9"><b>问 AI 记录（${loaded.history.length}）</b></div>
           <div class="ai-qa-list-p5">${renderFollowUpTurnsHtml(loaded.history, origOpts, true)}</div>
         </div>`
      : '<div class="muted" style="margin-top:8px">暂无「问 AI」追问记录。</div>';

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <div>
          <p class="kicker">AI Cache</p>
          <h3>本题 AI 记录</h3>
        </div>
        <button type="button" class="ghost mini-btn" id="ai-cache-modal-close-p9">关闭</button>
      </div>
      <div class="muted" style="margin-bottom:10px;font-size:13px">${escHtml(formatDisplayText(String(ctx.webQ.question || '').slice(0, 120)))}</div>
      ${analysisHtml}
      ${historyHtml}
    `);
    const closeBtn = $('#ai-cache-modal-close-p9', modal);
    if (closeBtn) closeBtn.onclick = closeModal;
  }

  let panelMountSeq = 0;

  function mountSingleQuestionAiPanel(slotEl, ctx) {
    // ctx: { bankId, bankName, webQ, displayOpts, userAnswer, compactContext }
    if (!slotEl || !host) return () => {};
    if (typeof slotEl._aiUnsubP9 === 'function') {
      slotEl._aiUnsubP9();
      slotEl._aiUnsubP9 = null;
    }
    const state = host.getState();
    const prefs = ensureAiPrefs(state);
    const compactContext = !!ctx.compactContext;
    const hq = Adapter.webQuestionToHarmony(ctx.webQ);
    const effectiveOpts = Array.isArray(ctx.displayOpts) && ctx.displayOpts.length > 0
      ? ctx.displayOpts
      : defaultOriginalDisplayOpts(hq);
    const userAnswer = Array.isArray(ctx.userAnswer) ? ctx.userAnswer : [];

    const initialLoaded = loadSingleQuestionCache(ctx.bankId, ctx.webQ, effectiveOpts, userAnswer, compactContext);
    const { cacheKey, questionKey } = initialLoaded;
    const canAnalyze = !!prefs.singleAnalysis;
    const canAsk = compactContext ? !!prefs.singleAnalysis && !!prefs.freeAsk : !!prefs.freeAsk;

    // 开关关闭时：若有已缓存分析或追问历史，仍只读保留展示（对齐鸿蒙 0.9.59）
    if (!canAnalyze && !canAsk && !initialLoaded.analysis && initialLoaded.history.length === 0) {
      slotEl.innerHTML = '';
      return () => {};
    }

    const myMountId = ++panelMountSeq;
    slotEl._aiMountIdP9 = myMountId;
    if (!compactContext) activePracticeKey = cacheKey;
    let historyExpanded = true;

    const isAlive = () => slotEl.isConnected && slotEl._aiMountIdP9 === myMountId;

    const renderPanel = () => {
      if (!isAlive()) return;
      const loaded = loadSingleQuestionCache(ctx.bankId, ctx.webQ, effectiveOpts, userAnswer, compactContext);
      const hasHistory = loaded.history.length > 0;

      slotEl.innerHTML = `
        <div class="ai-panel-p5" data-ai-cache-key="${escHtml(cacheKey)}">
          ${(canAnalyze || canAsk) ? `
            <div class="ai-panel-head-p5">
              <div class="row-actions">
                ${canAnalyze ? `<button type="button" class="ghost mini-btn" data-ai-analyze-btn>${loaded.analysis ? '重新分析本题' : 'AI 分析本题'}</button>` : ''}
              </div>
              <label class="ai-profile-switcher-p5">
                <span>AI 配置</span>
                <select data-ai-profile-select>${buildProfileSwitcherOptionsHtml()}</select>
              </label>
            </div>
          ` : ''}
          <div class="ai-thought-strip" data-ai-thought-strip hidden></div>
          <div data-ai-analysis-wrap>${renderSingleAnalysisResultHtml(loaded.analysis, loaded.fallbackNote)}</div>
          ${(canAsk || hasHistory) ? `
            <div class="ai-followup-wrap-p5">
              ${hasHistory ? `
                <div class="ai-qa-toggle-bar-p9">
                  <b>问 AI 记录（${loaded.history.length}）</b>
                  <button type="button" class="ghost mini-btn" data-ai-qa-toggle>${historyExpanded ? '收起' : '展开'}</button>
                </div>
              ` : ''}
              <div class="ai-qa-list-p5" data-ai-qa-list ${hasHistory && !historyExpanded ? 'hidden' : ''}>${renderFollowUpTurnsHtml(loaded.history, effectiveOpts, !canAsk)}</div>
              <div class="ai-thought-strip" data-ai-qa-thought-strip hidden></div>
              ${canAsk ? `
                <div class="ai-qa-input-row-p5">
                  <input type="text" data-ai-qa-input id="${compactContext ? '' : 'p-ai-qa-input'}" placeholder="针对本题继续问 AI（支持表格/公式/代码 Markdown）..." />
                  <button type="button" class="primary mini-btn" data-ai-qa-send id="${compactContext ? '' : 'p-ai-qa-send'}">${hasHistory ? '继续追问' : '问 AI'}</button>
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;

      const profSel = $('[data-ai-profile-select]', slotEl);
      if (profSel) {
        profSel.onchange = () => {
          if (!profSel.value) return;
          try {
            profileBook.select(profSel.value);
            renderSettingsAiPanel();
            host.toast('已切换 AI 配置（后续请求生效，不影响当前题缓存）。', 'ok');
          } catch (e) { host.toast(e.message, 'danger'); }
        };
      }

      const toggleBtn = $('[data-ai-qa-toggle]', slotEl);
      const qaList = $('[data-ai-qa-list]', slotEl);
      if (toggleBtn && qaList) {
        toggleBtn.onclick = () => {
          historyExpanded = !historyExpanded;
          qaList.hidden = !historyExpanded;
          toggleBtn.textContent = historyExpanded ? '收起' : '展开';
        };
      }

      const analyzeBtn = $('[data-ai-analyze-btn]', slotEl);
      if (analyzeBtn) {
        if (!compactContext) analyzeBtn.id = 'p-ai-analyze-p5';
        analyzeBtn.onclick = async () => {
          if (!isConfigured()) {
            host.toast('请先在设置/导出页配置 AI 接口。', 'warn');
            return;
          }
          const connSnapshot = getActiveConnection();
          const thoughtEl = $('[data-ai-thought-strip]', slotEl);
          const resultWrap = $('[data-ai-analysis-wrap]', slotEl);
          analyzeBtn.disabled = true;
          analyzeBtn.textContent = 'AI 分析中...';
          if (thoughtEl) { thoughtEl.hidden = false; thoughtEl.textContent = `正在连接 ${connSnapshot.model}...`; }

          try {
            const res = await runSingleQuestionAnalysis({
              bankId: ctx.bankId,
              bankName: ctx.bankName,
              webQ: ctx.webQ,
              displayOpts: effectiveOpts,
              userAnswer,
              connection: connSnapshot,
              timeoutSec: prefs.timeoutSec,
              onThoughtLine(line) {
                if (isAlive() && thoughtEl) {
                  thoughtEl.hidden = false;
                  thoughtEl.textContent = '思考：' + line;
                }
              }
            });
            if (isAlive() && resultWrap) {
              resultWrap.innerHTML = renderSingleAnalysisResultHtml(res.analysis, '');
              if (thoughtEl) thoughtEl.hidden = true;
              analyzeBtn.disabled = false;
              analyzeBtn.textContent = '重新分析本题';
            }
          } catch (err) {
            if (isAlive()) {
              if (thoughtEl) thoughtEl.hidden = true;
              const oldLoaded = loadSingleQuestionCache(ctx.bankId, ctx.webQ, effectiveOpts, userAnswer, compactContext);
              if (resultWrap) {
                resultWrap.innerHTML = `<div class="feedback bad" style="margin-bottom:8px">AI 分析失败：${escHtml(err.message)}</div>` +
                  renderSingleAnalysisResultHtml(oldLoaded.analysis, oldLoaded.fallbackNote);
              }
              analyzeBtn.disabled = false;
              analyzeBtn.textContent = oldLoaded.analysis ? '重新分析本题' : 'AI 分析本题（重试）';
            }
          }
        };
      }

      const qaSend = $('[data-ai-qa-send]', slotEl);
      const qaInput = $('[data-ai-qa-input]', slotEl);
      if (qaSend && qaInput) {
        const doSendQa = async () => {
          const prompt = qaInput.value.trim();
          if (!prompt) return;
          if (!isConfigured()) { host.toast('请先在设置/导出页配置 AI 接口。', 'warn'); return; }
          qaInput.value = '';
          historyExpanded = true;
          const connSnapshot = getActiveConnection();
          const curQaList = $('[data-ai-qa-list]', slotEl);
          const qaThought = $('[data-ai-qa-thought-strip]', slotEl);
          if (curQaList) curQaList.hidden = false;
          if (qaThought) { qaThought.hidden = false; qaThought.textContent = `正在向 ${connSnapshot.model} 提问...`; }

          const promise = runSingleQuestionFollowUp({
            bankId: ctx.bankId,
            bankName: ctx.bankName,
            webQ: ctx.webQ,
            displayOpts: effectiveOpts,
            userAnswer,
            prompt,
            connection: connSnapshot,
            timeoutSec: prefs.timeoutSec,
            onThoughtLine(line) {
              if (isAlive() && qaThought) {
                qaThought.hidden = false;
                qaThought.textContent = '思考：' + line;
              }
            },
            onContentText(partial) {
              if (isAlive()) {
                const liveList = $('[data-ai-qa-list]', slotEl);
                const lastAnswerBox = liveList && liveList.querySelector('.ai-qa-turn-p5:last-child .ai-qa-a-p5');
                if (lastAnswerBox) lastAnswerBox.innerHTML = renderAiMarkdownHtml(partial);
              }
            }
          });

          if (isAlive() && curQaList) {
            curQaList.innerHTML = renderFollowUpTurnsHtml(singleCacheStore.historyForQuestion(CACHE_SCOPE, ctx.bankId, hq), effectiveOpts, false);
          }

          try {
            await promise;
            if (isAlive()) {
              if (qaThought) qaThought.hidden = true;
              const liveList = $('[data-ai-qa-list]', slotEl);
              if (liveList) liveList.innerHTML = renderFollowUpTurnsHtml(singleCacheStore.historyForQuestion(CACHE_SCOPE, ctx.bankId, hq), effectiveOpts, false);
            }
          } catch (err) {
            if (isAlive()) {
              if (qaThought) qaThought.hidden = true;
              host.toast('追问失败：' + err.message, 'danger');
            }
          }
        };
        qaSend.onclick = doSendQa;
        qaInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doSendQa(); } };
      }
    };

    renderPanel();
    const unsub = addCacheListener((changedQKey) => {
      if (!isAlive()) { unsub(); return; }
      if (!changedQKey || changedQKey === questionKey) {
        // 若正在输入追问或正在流式分析则仅更新列表/结果区域，不重置输入焦点
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        if (active && slotEl.contains(active) && active.tagName === 'INPUT') {
          const liveList = $('[data-ai-qa-list]', slotEl);
          if (liveList) {
            liveList.innerHTML = renderFollowUpTurnsHtml(singleCacheStore.historyForQuestion(CACHE_SCOPE, ctx.bankId, hq), effectiveOpts, !canAsk);
          }
          return;
        }
        const liveAnalyzeBtn = $('[data-ai-analyze-btn]', slotEl);
        if (liveAnalyzeBtn && liveAnalyzeBtn.disabled) return;
        renderPanel();
      }
    });
    slotEl._aiUnsubP9 = unsub;
    return unsub;
  }

  function mountPracticeAiPanel(slotEl, ctx) {
    return mountSingleQuestionAiPanel(slotEl, { ...(ctx || {}), compactContext: false });
  }

  // ---------- 4C. 导入页 AI 三件套（核对 / 补解析 / 重构原文）+ #edit-modal 单题补解析 ----------
  function mountImportAiToolbar(importCache, onCacheMutated) {
    if (!host || typeof document === 'undefined') return;
    const summaryEl = $('#import-summary');
    if (!summaryEl) return;
    const state = host.getState();
    const prefs = ensureAiPrefs(state);

    let bar = $('#import-ai-toolbar-p5');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'import-ai-toolbar-p5';
      bar.className = 'import-ai-toolbar-p5';
      summaryEl.insertAdjacentElement('beforebegin', bar);
    }

    const count = Array.isArray(importCache) ? importCache.length : 0;
    bar.innerHTML = `
      <b>AI 导入助手</b>
      ${prefs.importReview ? `<button type="button" class="ghost mini-btn" id="ai-import-review-btn-p5" ${count ? '' : 'disabled'}>AI 核对</button>` : ''}
      ${prefs.importAnalysis ? `<button type="button" class="ghost mini-btn" id="ai-import-analysis-btn-p5" ${count ? '' : 'disabled'}>AI 补解析</button>` : ''}
      ${prefs.importRefactor ? `<button type="button" class="ghost mini-btn" id="ai-import-refactor-btn-p5">AI 重构原文</button>` : ''}
      <span class="muted" id="ai-import-status-p5"></span>
      <div class="ai-thought-strip" id="ai-import-thought-p5" style="width:100%" hidden></div>
    `;

    const statusEl = $('#ai-import-status-p5', bar);
    const thoughtEl = $('#ai-import-thought-p5', bar);

    // AI 核对
    const reviewBtn = $('#ai-import-review-btn-p5', bar);
    if (reviewBtn) {
      reviewBtn.onclick = async () => {
        if (!isConfigured()) { host.toast('请先在设置页配置 AI 接口。', 'warn'); return; }
        const onlyProb = confirm('点击“确定”仅核对当前异常题；点击“取消”核对全部题目。');
        const targets = onlyProb
          ? importCache.filter(q => host.validateQuestion(q) !== '正常')
          : importCache.slice();
        if (!targets.length) { host.toast('当前没有需要核对的题目。', 'warn'); return; }

        reviewBtn.disabled = true;
        const conn = getActiveConnection();
        const batchSize = prefs.batchMaxQuestions;
        let allSuggestions = [];
        try {
          for (let i = 0; i < targets.length; i += batchSize) {
            const chunk = targets.slice(i, i + batchSize);
            statusEl.textContent = `AI 核对中（${Math.min(i + batchSize, targets.length)} / ${targets.length}）...`;
            const hQs = chunk.map((q, idx) => Adapter.webQuestionToHarmony(q, idx));
            const res = await streamAiRequest(conn, {
              systemPrompt: AiPrompts.AI_REVIEW_SYSTEM_PROMPT,
              userPayload: AiCodec.reviewUserPayload(hQs),
              featureName: '导入AI核对',
              timeoutSec: prefs.timeoutSec,
              onThoughtLine(line) { if (thoughtEl) { thoughtEl.hidden = false; thoughtEl.textContent = '思考：' + line; } }
            });
            const parsed = AiCodec.parseReviewSuggestions(res.content);
            allSuggestions = AiSuggestions.mergeAiReviewSuggestions(allSuggestions, parsed, chunk.map(q => q.id));
          }
          importSuggestionsMap.clear();
          allSuggestions.forEach(s => {
            if (!importSuggestionsMap.has(s.questionId)) importSuggestionsMap.set(s.questionId, []);
            importSuggestionsMap.get(s.questionId).push(s);
          });
          if (thoughtEl) thoughtEl.hidden = true;
          statusEl.textContent = `核对完成：发现 ${allSuggestions.length} 条可执行建议。`;
          renderImportSuggestionRows(importCache, onCacheMutated);
        } catch (e) {
          if (thoughtEl) thoughtEl.hidden = true;
          statusEl.textContent = 'AI 核对失败：' + e.message;
        } finally {
          reviewBtn.disabled = false;
        }
      };
    }

    // AI 补解析（筛选解析 < 20 字或“无/暂无”或缺逐项解析）
    const analysisBtn = $('#ai-import-analysis-btn-p5', bar);
    if (analysisBtn) {
      analysisBtn.onclick = async () => {
        if (!isConfigured()) { host.toast('请先在设置页配置 AI 接口。', 'warn'); return; }
        const needList = importCache.filter((q, i) => AiSuggestions.shouldApplyAiAnalysis(Adapter.webQuestionToHarmony(q, i)));
        if (!needList.length) { host.toast('所有题目均已有完整解析。', 'ok'); return; }

        analysisBtn.disabled = true;
        const conn = getActiveConnection();
        const batchSize = prefs.batchMaxQuestions;
        let updatedCount = 0;
        try {
          for (let i = 0; i < needList.length; i += batchSize) {
            const chunk = needList.slice(i, i + batchSize);
            statusEl.textContent = `AI 补解析中（${Math.min(i + batchSize, needList.length)} / ${needList.length}）...`;
            const hQs = chunk.map((q, idx) => Adapter.webQuestionToHarmony(q, idx));
            const res = await streamAiRequest(conn, {
              systemPrompt: AiPrompts.AI_ANALYSIS_SYSTEM_PROMPT,
              userPayload: AiCodec.analysisUserPayload(hQs),
              featureName: '导入AI补解析',
              timeoutSec: prefs.timeoutSec,
              onThoughtLine(line) { if (thoughtEl) { thoughtEl.hidden = false; thoughtEl.textContent = '思考：' + line; } }
            });
            const suggestions = AiCodec.parseAnalysisSuggestions(res.content);
            const byId = new Map(suggestions.map(s => [s.questionId, s]));
            chunk.forEach((webQ, idx) => {
              const s = byId.get(webQ.id);
              if (!s) return;
              const appliedH = AiSuggestions.applyAiAnalysisSuggestion(hQs[idx], s, false);
              const converted = Adapter.harmonyQuestionToWeb(appliedH, idx);
              webQ.analysis = converted.analysis;
              webQ.answer = converted.answer;
              webQ.options = converted.options;
              updatedCount++;
            });
          }
          if (thoughtEl) thoughtEl.hidden = true;
          statusEl.textContent = `AI 补解析完成：更新 ${updatedCount} 道题。`;
          if (typeof onCacheMutated === 'function') onCacheMutated();
        } catch (e) {
          if (thoughtEl) thoughtEl.hidden = true;
          statusEl.textContent = 'AI 补解析失败：' + e.message;
        } finally {
          analysisBtn.disabled = false;
        }
      };
    }

    // AI 重构原文
    const refactorBtn = $('#ai-import-refactor-btn-p5', bar);
    if (refactorBtn) {
      refactorBtn.onclick = async () => {
        if (!isConfigured()) { host.toast('请先在设置页配置 AI 接口。', 'warn'); return; }
        const rawText = ($('#import-text')?.value || '').trim();
        const dualQ = ($('#dual-question-text')?.value || '').trim();
        const dualA = ($('#dual-answer-text')?.value || '').trim();
        const sourceText = rawText || dualQ;
        if (!sourceText) { host.toast('请先粘贴或上传题库原文。', 'warn'); return; }
        if (sourceText.length > prefs.refactorMaxChars) {
          host.toast(`原文共 ${sourceText.length} 字，超过当前重构上限（${prefs.refactorMaxChars} 字），请在设置中调大或分段处理。`, 'warn');
          return;
        }

        refactorBtn.disabled = true;
        const conn = getActiveConnection();
        statusEl.textContent = 'AI 正在重构原文...';
        try {
          const hQs = (importCache || []).map((q, i) => Adapter.webQuestionToHarmony(q, i));
          const res = await streamAiRequest(conn, {
            systemPrompt: AiPrompts.AI_REFACTOR_SYSTEM_PROMPT,
            userPayload: AiCodec.refactorUserPayload(sourceText, dualA, hQs, []),
            featureName: '导入AI重构',
            timeoutSec: prefs.timeoutSec,
            onThoughtLine(line) { if (thoughtEl) { thoughtEl.hidden = false; thoughtEl.textContent = '思考：' + line; } }
          });
          const parsed = AiCodec.parseRefactorResult(res.content);
          if (thoughtEl) thoughtEl.hidden = true;

          if (parsed.mode === 'clean_text' && parsed.cleanedText) {
            if ($('#import-text')) $('#import-text').value = parsed.cleanedText;
            statusEl.textContent = '已完成文本清洗重构，正在重新识别...';
            if (typeof host.triggerSingleImportParse === 'function') host.triggerSingleImportParse();
          } else if (parsed.questions && parsed.questions.length > 0) {
            const webQs = parsed.questions.map((hq, idx) => {
              const wq = Adapter.harmonyQuestionToWeb(hq, idx);
              wq._harmonyParsed = true;
              return wq;
            });
            importCache.splice(0, importCache.length, ...webQs);
            statusEl.textContent = `AI 重构直接生成 ${webQs.length} 道结构化题目。`;
            if (typeof onCacheMutated === 'function') onCacheMutated();
          } else {
            statusEl.textContent = 'AI 重构未返回有效题目或清洗文本。';
          }
        } catch (e) {
          if (thoughtEl) thoughtEl.hidden = true;
          statusEl.textContent = 'AI 重构失败：' + e.message;
        } finally {
          refactorBtn.disabled = false;
        }
      };
    }

    if (importSuggestionsMap.size > 0) {
      renderImportSuggestionRows(importCache, onCacheMutated);
    }
  }

  function renderImportSuggestionRows(importCache, onCacheMutated) {
    const tbody = $('#import-preview tbody');
    if (!tbody) return;
    $$('.import-ai-sugg-row-p5', tbody).forEach(tr => tr.remove());
    const rows = [...tbody.querySelectorAll('tr')];
    rows.forEach(tr => {
      const editBtn = tr.querySelector('[data-edit-import]');
      if (!editBtn) return;
      const idx = Number(editBtn.dataset.editImport);
      const webQ = importCache[idx];
      if (!webQ || !importSuggestionsMap.has(webQ.id)) return;
      const suggs = importSuggestionsMap.get(webQ.id);
      const cardsHtml = suggs.map((s, sIdx) => {
        const canApply = AiSuggestions.canApplyAiSuggestion(s);
        const summary = AiSuggestions.aiSuggestionApplySummary(s);
        return `
          <div class="import-ai-sugg-card-p5">
            <div style="flex:1;min-width:0">
              <b>AI 核对建议</b>：${escHtml(s.reason || s.suggestion || '发现可优化项')}
              ${summary ? `<div class="muted">建议改动：${escHtml(summary)}</div>` : ''}
            </div>
            ${canApply ? `<button type="button" class="primary mini-btn" data-ai-apply-sugg="${idx}:${sIdx}">一键采纳</button>` : '<span class="ai-badge-p5 is-warn">需人工确认</span>'}
          </div>
        `;
      }).join('');
      const suggTr = document.createElement('tr');
      suggTr.className = 'import-ai-sugg-row-p5';
      suggTr.innerHTML = `<td colspan="8">${cardsHtml}</td>`;
      tr.insertAdjacentElement('afterend', suggTr);
    });

    $$('[data-ai-apply-sugg]', tbody).forEach(btn => {
      btn.onclick = () => {
        const [qIdxStr, sIdxStr] = btn.dataset.aiApplySugg.split(':');
        const qIdx = Number(qIdxStr);
        const sIdx = Number(sIdxStr);
        const webQ = importCache[qIdx];
        if (!webQ) return;
        const list = importSuggestionsMap.get(webQ.id) || [];
        const s = list[sIdx];
        if (!s) return;
        const hq = Adapter.webQuestionToHarmony(webQ, qIdx);
        const applied = AiSuggestions.applyAiReviewSuggestion(hq, s);
        const converted = Adapter.harmonyQuestionToWeb(applied, qIdx);
        converted._harmonyParsed = true;
        importCache[qIdx] = converted;
        importSuggestionsMap.delete(webQ.id);
        host.toast('已采纳 AI 核对建议。', 'ok');
        if (typeof onCacheMutated === 'function') onCacheMutated();
      };
    });
  }

  function mountEditModalAiBtn() {
    if (!host || typeof document === 'undefined') return;
    const analysisArea = $('#edit-analysis');
    if (!analysisArea || $('#edit-ai-gen-btn-p5')) return;
    const labelEl = analysisArea.closest('label');
    if (!labelEl) return;
    const holder = document.createElement('div');
    holder.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0';
    holder.innerHTML = `
      <button type="button" class="ghost mini-btn" id="edit-ai-gen-btn-p5">AI 生成/优化本题解析</button>
      <span class="ai-thought-strip" id="edit-ai-thought-p5" style="flex:1;margin:0" hidden></span>
    `;
    labelEl.insertAdjacentElement('beforebegin', holder);

    const btn = $('#edit-ai-gen-btn-p5', holder);
    const thoughtEl = $('#edit-ai-thought-p5', holder);
    btn.onclick = async () => {
      if (!isConfigured()) { host.toast('请先在设置页配置 AI 接口。', 'warn'); return; }
      const state = host.getState();
      const prefs = ensureAiPrefs(state);
      const q = {
        id: 'edit_tmp_' + Date.now(),
        type: $('#edit-type')?.value || 'single',
        question: $('#edit-question')?.value || '',
        options: (typeof host.parseOptionsText === 'function' ? host.parseOptionsText($('#edit-options')?.value || '') : []),
        answer: [$('#edit-answer')?.value || ''],
        analysis: $('#edit-analysis')?.value || ''
      };
      if (!q.question.trim()) { host.toast('请先填写题干。', 'warn'); return; }

      btn.disabled = true;
      btn.textContent = 'AI 生成中...';
      if (thoughtEl) { thoughtEl.hidden = false; thoughtEl.textContent = '正在生成解析...'; }
      try {
        const hq = Adapter.webQuestionToHarmony(q);
        const conn = getActiveConnection();
        const res = await streamAiRequest(conn, {
          systemPrompt: AiPrompts.AI_ANALYSIS_SYSTEM_PROMPT,
          userPayload: AiCodec.analysisUserPayload([hq]),
          featureName: '编辑补解析',
          timeoutSec: prefs.timeoutSec,
          onThoughtLine(line) { if (thoughtEl) { thoughtEl.hidden = false; thoughtEl.textContent = '思考：' + line; } }
        });
        const suggs = AiCodec.parseAnalysisSuggestions(res.content);
        if (!suggs.length) throw new Error('未返回有效解析');
        const first = suggs[0];
        if (first.analysis) $('#edit-analysis').value = first.analysis;
        if (Array.isArray(first.optionAnalyses)) {
          first.optionAnalyses.forEach(oa => {
            const inp = document.querySelector(`#edit-option-analyses-list [data-opt-analysis-key="${CSS.escape(oa.key)}"]`);
            if (inp && oa.analysis) inp.value = oa.analysis;
          });
        }
        host.toast('AI 解析已填入编辑框，请核对后保存。', 'ok');
      } catch (e) {
        host.toast('AI 生成解析失败：' + e.message, 'danger');
      } finally {
        if (thoughtEl) thoughtEl.hidden = true;
        btn.disabled = false;
        btn.textContent = 'AI 生成/优化本题解析';
      }
    };
  }

  // ---------- 4D. 题库管理页「AI 分析题库」多选抽屉与六段式报告 ----------
  function mountBankAnalysisButton() {
    if (!host || typeof document === 'undefined') return;
    const actionsRow = document.querySelector('#banks .actions');
    if (!actionsRow || $('#open-bank-ai-analysis-btn-p5')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'open-bank-ai-analysis-btn-p5';
    btn.className = 'primary';
    btn.textContent = 'AI 分析题库';
    btn.onclick = () => openBankAnalysisModal();
    actionsRow.appendChild(btn);
  }

  function renderBankReportHtml(cached) {
    if (!cached || !cached.analysis) return '';
    const a = cached.analysis;
    const clustersHtml = (a.clusters || []).map(c => `<li><b>${escHtml(c.topic)}</b>（题号：${escHtml((c.questionNumbers || []).join('、'))}）— ${escHtml(c.reason)}</li>`).join('');
    const pairsHtml = (a.confusingPairs || []).map(p => `<li><b>${escHtml(p.questionA)} vs ${escHtml(p.questionB)}</b>：${escHtml(p.reason)}</li>`).join('');
    const progHtml = (a.progressions || []).map(p => `<li><b>${escHtml((p.chain || []).join(' → '))}</b>：${escHtml(p.description)}</li>`).join('');
    const tipsHtml = (a.memoryTips || []).map(t => `<li>${escHtml(t)}</li>`).join('');
    const entitiesHtml = (a.entityKnowledgeMap || []).map(e => {
      const apps = (e.appearances || []).map(ap => `题${escHtml(ap.questionNumber)}（${escHtml(ap.point)}）`).join('；');
      return `<li><b>${escHtml(e.entity)}</b>${e.summary ? '：' + escHtml(e.summary) : ''}${apps ? `<div class="muted" style="font-size:12px">${apps}</div>` : ''}</li>`;
    }).join('');

    return `
      <div class="bank-ai-report-section-p5">
        <div class="ai-badges-row-p5" style="margin-bottom:8px">
          ${cached.sourceModel ? `<span class="ai-badge-p5 is-model">模型：${escHtml(cached.sourceModel)}</span>` : ''}
          ${cached.truncated ? `<span class="ai-badge-p5 is-warn">题库超 200 题，已按题号抽样前 ${cached.sentCount} 题</span>` : ''}
        </div>
        ${a.overview ? `<h4>1. 整体概览</h4><p>${escHtml(a.overview)}</p>` : ''}
        ${clustersHtml ? `<h4>2. 知识点聚类</h4><ul>${clustersHtml}</ul>` : ''}
        ${pairsHtml ? `<h4>3. 易混淆题对</h4><ul>${pairsHtml}</ul>` : ''}
        ${progHtml ? `<h4>4. 知识递进链</h4><ul>${progHtml}</ul>` : ''}
        ${tipsHtml ? `<h4>5. 记忆技巧</h4><ul>${tipsHtml}</ul>` : ''}
        ${a.studyStrategy ? `<h4>6. 复习策略</h4><p>${escHtml(a.studyStrategy)}</p>` : ''}
        ${entitiesHtml ? `<h4>知识点关联图谱</h4><ul>${entitiesHtml}</ul>` : ''}
      </div>
    `;
  }

  function openBankAnalysisModal() {
    if (!host) return;
    const state = host.getState();
    const prefs = ensureAiPrefs(state);
    if (!prefs.bankAnalysis) { host.toast('已在设置中关闭题库 AI 分析功能。', 'warn'); return; }
    const banks = state.banks || [];

    const renderBody = () => {
      const cards = banks.map(b => {
        const cached = loadBankAnalysisCache(b.id);
        const task = bankAnalysisTasks.get(b.id);
        const over200 = (b.questions || []).length > AiCodec.AI_BANK_ANALYSIS_MAX_QUESTIONS;
        return `
          <div class="review-card" data-bank-ai-card="${escHtml(b.id)}" style="margin-bottom:10px">
            <div class="review-card-head">
              <label class="pref-toggle-item">
                <input type="checkbox" class="bank-ai-check-p5" value="${escHtml(b.id)}" ${b.id === state.activeBankId ? 'checked' : ''} />
                <b>${escHtml(b.name)}（${(b.questions || []).length} 题）</b>
              </label>
              <div class="row-actions">
                ${over200 ? '<span class="ai-badge-p5 is-warn">将抽样前 200 题</span>' : ''}
                ${cached ? '<span class="ai-badge-p5 is-ok">已有缓存</span>' : ''}
                <button type="button" class="ghost mini-btn" data-bank-ai-run-one="${escHtml(b.id)}">${cached ? '重新分析' : '分析本库'}</button>
              </div>
            </div>
            <div class="ai-thought-strip" data-bank-ai-thought="${escHtml(b.id)}" ${task && task.status === 'running' ? '' : 'hidden'}>${escHtml(task && task.thought || '')}</div>
            ${task && task.error ? `<div class="feedback bad">分析失败：${escHtml(task.error)}</div>` : ''}
            <div data-bank-ai-report="${escHtml(b.id)}">${renderBankReportHtml(cached)}</div>
          </div>
        `;
      }).join('');

      const modal = openModal(`
        <div class="misaka-v2-modal-head">
          <h3>AI 深度分析题库（多选顺序流式分析）</h3>
          <button type="button" class="ghost mini-btn" id="bank-ai-close-p5">关闭</button>
        </div>
        <div class="actions" style="margin-bottom:10px">
          <button type="button" class="primary" id="bank-ai-run-selected-p5">一键分析所选题库</button>
          <span class="muted">每库独立流式面板与持久化缓存，单库报错不中断后续题库。</span>
        </div>
        <div style="max-height:66vh;overflow-y:auto">${cards || '<p class="muted">暂无题库。</p>'}</div>
      `);

      $('#bank-ai-close-p5', modal).onclick = closeModal;

      const runListSequentially = async (ids) => {
        if (!isConfigured()) { host.toast('请先在设置页配置 AI 接口。', 'warn'); return; }
        const connSnapshot = getActiveConnection();
        for (const bid of ids) {
          const bank = banks.find(x => x.id === bid);
          if (!bank || !(bank.questions || []).length) continue;
          bankAnalysisTasks.set(bid, { status: 'running', thought: `正在分析 ${bank.name}...`, error: '' });
          const thEl = modal.querySelector(`[data-bank-ai-thought="${CSS.escape(bid)}"]`);
          if (thEl) { thEl.hidden = false; thEl.textContent = `正在分析 ${bank.name}...`; }
          try {
            const hQs = bank.questions.map((q, i) => Adapter.webQuestionToHarmony(q, i));
            const req = AiCodec.bankAnalysisUserPayload(hQs, bank.name);
            const res = await streamAiRequest(connSnapshot, {
              systemPrompt: AiCodec.aiBankAnalysisSystemPrompt(),
              userPayload: req.userPayload,
              featureName: '题库分析',
              bankId: bank.id,
              bankName: bank.name,
              timeoutSec: prefs.timeoutSec,
              onThoughtLine(line) {
                bankAnalysisTasks.set(bid, { status: 'running', thought: '思考：' + line, error: '' });
                const el = document.querySelector(`[data-bank-ai-thought="${CSS.escape(bid)}"]`);
                if (el) { el.hidden = false; el.textContent = '思考：' + line; }
              }
            });
            const parsed = AiCodec.parseBankAnalysis(res.content);
            saveBankAnalysisCache(bank.id, parsed, {
              sourceModel: connSnapshot.model,
              sentCount: req.sentCount,
              truncated: req.truncated
            });
            bankAnalysisTasks.set(bid, { status: 'done', thought: '', error: '' });
            const repEl = document.querySelector(`[data-bank-ai-report="${CSS.escape(bid)}"]`);
            if (repEl) repEl.innerHTML = renderBankReportHtml(loadBankAnalysisCache(bank.id));
            if (thEl) thEl.hidden = true;
          } catch (err) {
            // 单库报错不中断后续题库（1.3.0-native）
            bankAnalysisTasks.set(bid, { status: 'error', thought: '', error: err.message });
            if (thEl) { thEl.hidden = false; thEl.textContent = '失败：' + err.message; }
          }
        }
      };

      $('#bank-ai-run-selected-p5', modal).onclick = () => {
        const ids = $$('.bank-ai-check-p5:checked', modal).map(c => c.value);
        if (!ids.length) { host.toast('请至少勾选一个题库。', 'warn'); return; }
        runListSequentially(ids);
      };
      $$('[data-bank-ai-run-one]', modal).forEach(btn => {
        btn.onclick = () => runListSequentially([btn.dataset.bankAiRunOne]);
      });
    };

    renderBody();
  }

  // ---------- 4E. Token 用量统计面板 ----------
  function openUsageStatsModal() {
    if (!host) return;
    const state = host.getState();
    let month = currentMonthKey();
    let dimension = 0; // 0: 题库, 1: 模型, 2: 服务商, 3: 功能
    let filters = ['', '', '', ''];
    const dimNames = ['按题库', '按模型', '按服务商', '按功能'];

    const renderStatsModal = () => {
      const months = getAvailableUsageMonths();
      if (!months.includes(month)) month = months[0];
      const report = getUsageReport(month, filters, dimension, state);
      const s = report.summary;
      const cacheRate = s.cacheBase > 0 ? `${Math.round((s.cached * 100) / s.cacheBase)}%` : '—';
      const maxDayTotal = report.days.reduce((m, d) => Math.max(m, d.total), 0) || 1;

      const barsHtml = report.days.length
        ? report.days.map(d => {
            const h = Math.max(4, Math.round((d.total / maxDayTotal) * 96));
            return `
              <div class="usage-bar-col-p5" title="${escHtml(d.key)}：总 ${d.total} tokens（${d.reported} 次）">
                <div class="usage-bar-fill-p5" style="height:${h}px"></div>
                <span class="usage-bar-lbl-p5">${escHtml(d.label)}</span>
              </div>
            `;
          }).join('')
        : '<div class="muted" style="padding:18px;text-align:center;width:100%">本月暂无实报 Token 用量。</div>';

      const activeFilterTags = filters.map((f, idx) => f ? `<button type="button" class="ai-badge-p5 is-model" data-clear-dim-filter="${idx}">${escHtml(dimNames[idx])}：${escHtml(f)} ✕</button>` : '').join('');

      const ranksHtml = report.ranks.length
        ? report.ranks.map(r => {
            const isSel = filters[dimension] === r.key;
            return `
              <div class="usage-rank-row-p5 ${isSel ? 'is-selected' : ''}" data-usage-rank-key="${escHtml(r.key)}">
                <div><b>${escHtml(r.label)}</b><div class="muted" style="font-size:12px">输入 ${r.input} · 输出 ${r.output}${r.thought ? ` · 思考 ${r.thought}` : ''} · ${r.reported} 次</div></div>
                <b>${r.total.toLocaleString()}</b>
              </div>
            `;
          }).join('')
        : '<p class="muted">当前筛选下暂无排行数据。</p>';

      const modal = openModal(`
        <div class="misaka-v2-modal-head">
          <h3>AI Token 用量统计（按月实报）</h3>
          <button type="button" class="ghost mini-btn" id="usage-close-p5">关闭</button>
        </div>
        <div class="review-toolbar-p4">
          <label style="margin:0;display:inline-flex;align-items:center;gap:6px;font-size:13px">月份
            <select id="usage-month-sel-p5">
              ${months.map(m => `<option value="${escHtml(m)}" ${m === month ? 'selected' : ''}>${escHtml(m)}</option>`).join('')}
            </select>
          </label>
          <div class="row-actions">
            <button type="button" class="ghost danger mini-btn" id="usage-clear-month-p5">清除当月</button>
            <button type="button" class="ghost danger mini-btn" id="usage-clear-all-p5">清除全部</button>
          </div>
        </div>
        <div class="usage-summary-grid-p5">
          <div class="usage-stat-tile-p5"><span>总 Token</span><b>${s.total.toLocaleString()}</b></div>
          <div class="usage-stat-tile-p5"><span>输入 Token</span><b>${s.input.toLocaleString()}</b></div>
          <div class="usage-stat-tile-p5"><span>输出(含思考)</span><b>${s.output.toLocaleString()}</b></div>
          <div class="usage-stat-tile-p5"><span>思考 Token</span><b>${s.thought.toLocaleString()}</b></div>
          <div class="usage-stat-tile-p5"><span>缓存命中率</span><b>${cacheRate}</b></div>
          <div class="usage-stat-tile-p5"><span>实报调用次数</span><b>${s.reported}</b></div>
        </div>
        <div class="usage-chart-wrap-p5">
          <div style="font-size:12px;font-weight:700;margin-bottom:4px">每日 Token 趋势</div>
          <div class="usage-bars-p5">${barsHtml}</div>
        </div>
        <div class="type-pills-row-p4">
          ${dimNames.map((n, i) => `<button type="button" class="type-pill-btn-p4 ${dimension === i ? 'is-active' : ''}" data-usage-dim="${i}">${escHtml(n)}</button>`).join('')}
        </div>
        ${activeFilterTags ? `<div class="ai-badges-row-p5" style="margin-bottom:8px">${activeFilterTags}</div>` : ''}
        <div style="max-height:34vh;overflow-y:auto">${ranksHtml}</div>
      `);

      $('#usage-close-p5', modal).onclick = closeModal;
      $('#usage-month-sel-p5', modal).onchange = (e) => { month = e.target.value; filters = ['', '', '', '']; renderStatsModal(); };
      $$('[data-usage-dim]', modal).forEach(btn => {
        btn.onclick = () => { dimension = Number(btn.dataset.usageDim); renderStatsModal(); };
      });
      $$('[data-usage-rank-key]', modal).forEach(row => {
        row.onclick = () => {
          const k = row.dataset.usageRankKey;
          filters[dimension] = filters[dimension] === k ? '' : k;
          renderStatsModal();
        };
      });
      $$('[data-clear-dim-filter]', modal).forEach(btn => {
        btn.onclick = () => { filters[Number(btn.dataset.clearDimFilter)] = ''; renderStatsModal(); };
      });
      $('#usage-clear-month-p5', modal).onclick = () => {
        if (!confirm(`确定清除 ${month} 的全部 Token 用量统计？`)) return;
        clearUsageMonth(month);
        renderStatsModal();
      };
      $('#usage-clear-all-p5', modal).onclick = () => {
        if (!confirm('确定清除所有月份的 Token 用量统计？')) return;
        clearAllUsage();
        renderStatsModal();
      };
    };

    renderStatsModal();
  }

  // =========================================================================
  // 5. 挂载初始化
  // =========================================================================

  function attach(bridgeHost) {
    host = bridgeHost;
    const state = host.getState();
    ensureAiPrefs(state);
    mountEditModalAiBtn();
    mountBankAnalysisButton();
    hydrateFromIndexedDb(state).then(() => {
      renderSettingsAiPanel();
      mountBankAnalysisButton();
    });
  }

  function onRenderAll() {
    if (!host) return;
    mountBankAnalysisButton();
    renderSettingsAiPanel();
  }

  const MisakaWebAI = {
    PROVIDER_PRESETS,
    THINKING_LABELS,
    DEFAULT_AI_PREFS,
    // 复用的鸿蒙核心引用
    AiProfiles,
    Gemini,
    AiCodec,
    AiPrompts,
    AiSse,
    AiSuggestions,
    AiTypes,
    AiSingleCache,
    AiAnswerMarkdown,
    AiAnalysisParagraphs,
    AiUsage,
    LatexDisplayFormatter,
    // 纯逻辑 / 存储 API（Node 回归直测）
    formatDisplayText,
    addCacheListener,
    resetMemoryForTests,
    ensureAiPrefs,
    loadAndMigrateProfiles,
    hydrateFromIndexedDb,
    getProfileBook: () => profileBook,
    getActiveConnection,
    isConfigured,
    normalizeThinkingForModel,
    streamAiRequest,
    fetchGeminiModelList,
    testConnectionDraft,
    renderAiMarkdownHtml,
    buildSingleQuestionSnapshot,
    loadSingleQuestionCache,
    getSingleQuestionAiSummary,
    getRawSingleCacheObject,
    runSingleQuestionAnalysis,
    runSingleQuestionFollowUp,
    saveBankAnalysisCache,
    loadBankAnalysisCache,
    clearCachesForBanks,
    clearSingleCacheForBank,
    clearAllSingleQuestionAiCache,
    clearAllAiCaches,
    recordAiTokenUsage,
    getUsageRowsForMonth,
    getAvailableUsageMonths,
    getUsageReport,
    clearUsageMonth,
    clearAllUsage,
    // 浏览器 DOM 挂载 API
    attach,
    onRenderAll,
    renderSettingsAiPanel,
    mountSingleQuestionAiPanel,
    mountPracticeAiPanel,
    openAiQuestionCacheModal,
    mountImportAiToolbar,
    mountEditModalAiBtn,
    mountBankAnalysisButton,
    openBankAnalysisModal,
    openUsageStatsModal
  };

  globalObj.MisakaWebAI = MisakaWebAI;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebAI;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
