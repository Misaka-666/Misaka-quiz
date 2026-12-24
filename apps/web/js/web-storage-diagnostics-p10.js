// Phase 10：存储空间统计清理（对齐鸿蒙 0.9.60 StorageUsage）+ 本机诊断日志（对齐鸿蒙 0.9.62 Diagnostics）
(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Storage = globalObj.MisakaWebStorage || (typeof require === 'function' ? require('./web-storage.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebDataTools] MisakaCore is required before web-storage-diagnostics-p10.js');
  }

  const StorageUsage = Core.load('state/StorageUsage');
  const Diagnostics = Core.load('state/Diagnostics');

  const KV_SINGLE_AI_CACHE = 'ai_single_cache';
  const KV_BANK_AI_CACHE = 'ai_bank_cache';
  const KV_PRE_CLOUD_BACKUP = 'pre_cloud_backup';
  const KV_DIAG_SLOT_0 = 'diag_log_slot_0';
  const KV_DIAG_SLOT_1 = 'diag_log_slot_1';

  let host = null;
  let diagBooted = false;
  let visibilityBound = false;
  let latestSummary = null;

  // =========================================================================
  // 1. 本机诊断日志桥（严格纯数值枚举，绝不记录敏感内容，失败绝不阻塞业务）
  // =========================================================================

  function initDiagnostics(versionStr = 'v0.9.0-web', customDisk = null) {
    if (diagBooted && !customDisk) return Diagnostics.diagnostics;
    const disk = customDisk || (Storage && typeof Storage.createDiagnosticsLogDisk === 'function'
      ? Storage.createDiagnosticsLogDisk()
      : null);
    if (!disk) return Diagnostics.diagnostics;
    try {
      const m = String(versionStr || '').match(/v?(\d+\.\d+\.\d+)/);
      const cleanVer = m ? m[1] : '0.9.0';
      Diagnostics.diagnostics.init(disk, cleanVer);
      diagBooted = true;
    } catch (_) {}
    if (Storage && typeof Storage.setStorageTelemetryHook === 'function') {
      Storage.setStorageTelemetryHook((event, result, a, b) => {
        recordEvent(event, result, a, b);
      });
    }
    if (typeof document !== 'undefined' && !visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          recordEvent('进入后台', '完成');
        } else if (document.visibilityState === 'visible') {
          recordEvent('进入前台', '完成');
        }
      });
    }
    return Diagnostics.diagnostics;
  }

  function recordEvent(event, result = '完成', a = 0, b = 0, op = null, tag = 0, change = 0) {
    try {
      Diagnostics.diagnostics.record(event, result, Math.max(0, Math.floor(Number(a) || 0)), Math.max(0, Math.floor(Number(b) || 0)), op, tag, change);
    } catch (_) {}
  }

  function beginOp(event, a = 0, b = 0) {
    try {
      return Diagnostics.diagnostics.begin(event, Math.max(0, Math.floor(Number(a) || 0)), Math.max(0, Math.floor(Number(b) || 0)));
    } catch (_) {
      return null;
    }
  }

  function endOp(op, result = '完成', a = 0, b = 0, tag = 0) {
    if (!op) return;
    try {
      Diagnostics.diagnostics.end(op, result, Math.max(0, Math.floor(Number(a) || 0)), Math.max(0, Math.floor(Number(b) || 0)), tag);
    } catch (_) {}
  }

  async function readDiagnosticsView() {
    try {
      return await Diagnostics.diagnostics.view();
    } catch (_) {
      return new Diagnostics.LogView();
    }
  }

  async function buildDiagnosticsReportText() {
    const view = await readDiagnosticsView();
    return { view, text: Diagnostics.logReport(view) };
  }

  async function clearDiagnosticsLog() {
    try {
      await Diagnostics.diagnostics.clear();
      return true;
    } catch (_) {
      return false;
    }
  }

  // =========================================================================
  // 2. 存储空间统计与安全清理（复用鸿蒙 StorageUsage.ts）
  // =========================================================================

  function utf8SizeOfValue(val) {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'string') return StorageUsage.utf8Bytes(val);
    try {
      return StorageUsage.utf8Bytes(JSON.stringify(val));
    } catch (_) {
      return 0;
    }
  }

  function collectReferencedAssetTokens(roots) {
    const refs = new Set();
    const visit = (val) => {
      if (!val) return;
      if (typeof val === 'string') {
        if (val.includes('asset_')) {
          const matches = val.match(/asset_[0-9a-fA-F]{8,64}/g);
          if (matches) matches.forEach(m => refs.add(StorageUsage.normalizePath(m)));
        }
        return;
      }
      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) visit(val[i]);
        return;
      }
      if (typeof val === 'object') {
        for (const k of Object.keys(val)) {
          const v = val[k];
          if ((k === 'assetId' || k === 'sha256' || k === 'localPath') && typeof v === 'string' && v.trim()) {
            refs.add(StorageUsage.normalizePath(v));
          } else {
            visit(v);
          }
        }
      }
    };
    for (const root of roots) {
      if (!root) continue;
      visit(root);
      const pathSet = StorageUsage.collectImagePaths([root]);
      for (const p of pathSet) refs.add(p);
    }
    return refs;
  }

  function isTempKvKey(key) {
    const k = String(key || '').trim();
    if (!k) return false;
    return StorageUsage.isTempName(k) || k.startsWith('tmp_');
  }

  async function computeStorageSummary(state, opts = {}) {
    const now = Number(opts.now) || Date.now();
    const graceMs = opts.graceMs !== undefined ? Number(opts.graceMs) : StorageUsage.ORPHAN_GRACE_MS;

    const kvEntries = opts.kvEntries || (Storage && typeof Storage.listAllKvEntries === 'function'
      ? await Storage.listAllKvEntries()
      : []);
    const assets = opts.assets || (Storage && typeof Storage.listAllAssets === 'function'
      ? await Storage.listAllAssets()
      : []);
    const browserEstimate = opts.browserEstimate !== undefined
      ? opts.browserEstimate
      : (Storage && typeof Storage.getBrowserStorageEstimate === 'function'
          ? await Storage.getBrowserStorageEstimate()
          : null);

    const kvMap = new Map();
    for (const item of kvEntries) {
      if (item && item.key) kvMap.set(String(item.key), item.value);
    }

    // 校验主存档与合并前备份是否可读，若存在但损坏则禁用无主清理（对齐鸿蒙 0.9.60 安全护栏）
    let orphanDisabledReason = '';
    if (opts.stateCorrupted) {
      orphanDisabledReason = '主存档读取异常，为防误删已暂停无主题图清理';
    } else if (kvMap.has(KV_PRE_CLOUD_BACKUP)) {
      const pre = kvMap.get(KV_PRE_CLOUD_BACKUP);
      if (!pre || typeof pre !== 'object') {
        orphanDisabledReason = '云同步合并前备份异常，已暂停无主题图清理';
      }
    }

    // 解析单题 AI 缓存（优先走 MisakaWebAI 内存镜像，兜底读 kv）
    let singleAiRoot = null;
    if (opts.singleAiRoot !== undefined) {
      singleAiRoot = opts.singleAiRoot;
    } else if (globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.getRawSingleCacheObject === 'function') {
      singleAiRoot = globalObj.MisakaWebAI.getRawSingleCacheObject();
    }
    if (!singleAiRoot && kvMap.has(KV_SINGLE_AI_CACHE)) {
      const raw = kvMap.get(KV_SINGLE_AI_CACHE);
      if (typeof raw === 'string') {
        try { singleAiRoot = JSON.parse(raw); } catch (_) {}
      } else if (raw && typeof raw === 'object') {
        singleAiRoot = raw;
      }
    }
    const aiByBank = StorageUsage.aiCacheUsageByBank(singleAiRoot);
    const singleAiBytes = singleAiRoot ? utf8SizeOfValue(singleAiRoot) : utf8SizeOfValue(kvMap.get(KV_SINGLE_AI_CACHE));

    // 引用资产扫描
    const preCloudObj = kvMap.has(KV_PRE_CLOUD_BACKUP) && typeof kvMap.get(KV_PRE_CLOUD_BACKUP) === 'object'
      ? kvMap.get(KV_PRE_CLOUD_BACKUP)
      : null;
    const referencedTokens = collectReferencedAssetTokens([state, preCloudObj]);

    const storageFiles = assets.map(a => new StorageUsage.StorageFile(a.id, a.byteLength, a.updatedAt));
    const referencedForPicker = new Set();
    let referencedAssetsBytes = 0;
    for (const a of assets) {
      const normId = StorageUsage.normalizePath(a.id);
      const normSha = a.sha256 ? StorageUsage.normalizePath(a.sha256) : '';
      const normName = a.sourceName ? StorageUsage.normalizePath(a.sourceName) : '';
      const isRef = referencedTokens.has(normId) ||
        (normSha && referencedTokens.has(normSha)) ||
        (normName && referencedTokens.has(normName));
      if (isRef) {
        referencedForPicker.add(normId);
        referencedAssetsBytes += Number(a.byteLength || 0);
      }
    }

    const orphanFiles = orphanDisabledReason
      ? []
      : StorageUsage.pickOrphans(storageFiles, referencedForPicker, now, graceMs);
    const orphanAssetBytes = StorageUsage.sumSizes(orphanFiles);
    const orphanAssetIds = orphanFiles.map(f => f.path);

    // 临时 KV 项
    const tempKvKeys = [];
    let tempKvBytes = 0;
    for (const [k, v] of kvMap.entries()) {
      if (isTempKvKey(k)) {
        tempKvKeys.push(k);
        tempKvBytes += StorageUsage.utf8Bytes(k) + utf8SizeOfValue(v);
      }
    }

    // 按题库统计
    const banks = Array.isArray(state && state.banks) ? state.banks : [];
    const bankRows = [];
    let banksTextBytes = 0;
    for (const b of banks) {
      if (!b || !b.id) continue;
      const textBytes = utf8SizeOfValue(b);
      banksTextBytes += textBytes;
      const aiUsage = aiByBank.get(b.id) || { bytes: 0, analyses: 0, turns: 0 };
      bankRows.push({
        bankId: b.id,
        bankName: b.name || '未命名题库',
        groupName: b.groupName || '默认分组',
        questionCount: Array.isArray(b.questions) ? b.questions.length : 0,
        textBytes,
        aiBytes: Number(aiUsage.bytes || 0),
        aiAnalyses: Number(aiUsage.analyses || 0),
        aiTurns: Number(aiUsage.turns || 0)
      });
    }
    bankRows.sort((a, b) => (b.textBytes + b.aiBytes) - (a.textBytes + a.aiBytes));

    // 只读学习数据（错题/收藏/笔记/斩题/记录/练习会话）
    const studyDataBytes =
      utf8SizeOfValue(state && state.wrongBook) +
      utf8SizeOfValue(state && state.favorites) +
      utf8SizeOfValue(state && state.crossPlatformMeta) +
      utf8SizeOfValue(state && state.pendingNotes) +
      utf8SizeOfValue(state && state.slashedQuestions) +
      utf8SizeOfValue(state && state.records) +
      utf8SizeOfValue(state && state.practiceSequentialProgress) +
      utf8SizeOfValue(state && state.completedPracticeIds) +
      utf8SizeOfValue(state && state.practiceSession) +
      utf8SizeOfValue(state && state.deferredPracticeSession) +
      utf8SizeOfValue(state && state.savedPractices);

    // 其他（只读）：AI 题库分析缓存、月度 Token 用量、云同步队列与合并前备份、诊断日志、AI 配置/密钥、设置、宽限期内未引用图片
    const graceProtectedAssetBytes = Math.max(0,
      assets.reduce((acc, a) => acc + Number(a.byteLength || 0), 0) - referencedAssetsBytes - orphanAssetBytes
    );
    let otherKvBytes = utf8SizeOfValue(state && state.settings);
    let diagLogBytes = 0;
    for (const [k, v] of kvMap.entries()) {
      if (k === 'main_state' || k === KV_SINGLE_AI_CACHE || isTempKvKey(k)) continue;
      const sz = StorageUsage.utf8Bytes(k) + utf8SizeOfValue(v);
      otherKvBytes += sz;
      if (k === KV_DIAG_SLOT_0 || k === KV_DIAG_SLOT_1) diagLogBytes += sz;
    }

    const banksCategoryBytes = banksTextBytes + referencedAssetsBytes + studyDataBytes;
    const cacheCategoryBytes = singleAiBytes + orphanAssetBytes + tempKvBytes;
    const otherCategoryBytes = otherKvBytes + graceProtectedAssetBytes;
    const totalTrackedBytes = banksCategoryBytes + cacheCategoryBytes + otherCategoryBytes;

    return {
      computedAt: now,
      totalTrackedBytes,
      banksCategoryBytes,
      banksTextBytes,
      referencedAssetsBytes,
      studyDataBytes,
      cacheCategoryBytes,
      singleAiBytes,
      orphanAssetBytes,
      orphanAssetIds,
      orphanDisabledReason,
      tempKvBytes,
      tempKvKeys,
      otherCategoryBytes,
      diagLogBytes,
      browserEstimate,
      bankRows
    };
  }

  async function clearCacheCategory(category, state, opts = {}) {
    const summary = await computeStorageSummary(state, opts);
    let freedBytes = 0;
    let removedCount = 0;
    const details = [];

    const doSingleAi = category === 'single_ai' || category === 'all';
    const doOrphans = category === 'orphan_assets' || category === 'all';
    const doTemp = category === 'temp_kv' || category === 'all';

    if (doSingleAi && summary.singleAiBytes > 0) {
      if (globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.clearAllSingleQuestionAiCache === 'function') {
        globalObj.MisakaWebAI.clearAllSingleQuestionAiCache();
      }
      if (Storage && typeof Storage.deleteKv === 'function') {
        await Storage.deleteKv(KV_SINGLE_AI_CACHE);
      }
      freedBytes += summary.singleAiBytes;
      removedCount += 1;
      details.push(`单题 AI 缓存 ${StorageUsage.formatBytes(summary.singleAiBytes)}`);
    }

    if (doOrphans && !summary.orphanDisabledReason && summary.orphanAssetIds.length > 0) {
      if (Storage && typeof Storage.deleteAssetById === 'function') {
        for (const id of summary.orphanAssetIds) {
          await Storage.deleteAssetById(id);
        }
      }
      freedBytes += summary.orphanAssetBytes;
      removedCount += summary.orphanAssetIds.length;
      details.push(`无主题图 ${summary.orphanAssetIds.length} 个（${StorageUsage.formatBytes(summary.orphanAssetBytes)}）`);
    }

    if (doTemp && summary.tempKvKeys.length > 0) {
      if (Storage && typeof Storage.deleteKv === 'function') {
        for (const k of summary.tempKvKeys) {
          await Storage.deleteKv(k);
        }
      }
      freedBytes += summary.tempKvBytes;
      removedCount += summary.tempKvKeys.length;
      details.push(`临时数据 ${summary.tempKvKeys.length} 项（${StorageUsage.formatBytes(summary.tempKvBytes)}）`);
    }

    return { freedBytes, removedCount, details };
  }

  // =========================================================================
  // 3. 设置页 UI（存储空间分区 + 题库明细/缓存清理弹窗 + 诊断日志查看/导出/清空）
  // =========================================================================

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return [...(root || document).querySelectorAll(sel)]; }
  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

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

  function downloadTextFile(filename, content) {
    try {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function renderStorageAndDiagPanels() {
    if (!host || typeof document === 'undefined') return;
    const settingsCard = $('#settings .card');
    if (!settingsCard) return;

    let wrap = $('#settings-data-tools-p10');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'settings-data-tools-p10';
      wrap.className = 'data-tools-v23';
      const aboutCard = $('#settings-about-card-p6', settingsCard);
      if (aboutCard) aboutCard.insertAdjacentElement('beforebegin', wrap);
      else settingsCard.appendChild(wrap);
    }

    const state = host.getState();
    const summary = await computeStorageSummary(state);
    latestSummary = summary;
    const diagView = await readDiagnosticsView();

    const quotaHint = summary.browserEstimate && summary.browserEstimate.quota > 0
      ? `浏览器站点估算：${StorageUsage.formatBytes(summary.browserEstimate.usage)} / ${StorageUsage.formatBytes(summary.browserEstimate.quota)}`
      : '基于本机 IndexedDB 实际字节统计';

    wrap.innerHTML = `
      <div class="section-head compact">
        <div>
          <h2>存储空间</h2>
          <p class="muted">${escHtml(quotaHint)} · 题库、可清理缓存与其他三分类互斥统计。</p>
        </div>
        <button type="button" class="ghost mini-btn" id="p10-storage-refresh-btn">刷新统计</button>
      </div>
      <div class="storage-summary-grid-p10">
        <div class="storage-stat-tile-p10">
          <span>本地总计</span>
          <b id="p10-storage-total">${escHtml(StorageUsage.formatBytes(summary.totalTrackedBytes))}</b>
        </div>
        <div class="storage-stat-tile-p10">
          <span>题库与学习数据</span>
          <b>${escHtml(StorageUsage.formatBytes(summary.banksCategoryBytes))}</b>
        </div>
        <div class="storage-stat-tile-p10">
          <span>可清理缓存</span>
          <b id="p10-storage-cache">${escHtml(StorageUsage.formatBytes(summary.cacheCategoryBytes))}</b>
        </div>
        <div class="storage-stat-tile-p10">
          <span>其他（只读）</span>
          <b>${escHtml(StorageUsage.formatBytes(summary.otherCategoryBytes))}</b>
        </div>
      </div>
      <div class="actions wrap-v23" style="margin-top:8px">
        <button type="button" class="ghost" id="p10-open-banks-storage-btn">题库存储明细（${summary.bankRows.length} 库）</button>
        <button type="button" class="ghost" id="p10-open-cache-storage-btn">缓存管理（${escHtml(StorageUsage.formatBytes(summary.cacheCategoryBytes))}）</button>
      </div>

      <hr class="ai-md-hr" style="margin:16px 0" />

      <div class="section-head compact">
        <div>
          <h2>本机诊断日志</h2>
          <p class="muted">仅在本机记录存档、练习、同步、导入、考试和 AI 请求的固定步骤与错误码（不含题目内容、答案、账号或密钥），最多保留 7 天，不进备份与云同步。</p>
        </div>
        <span class="pill" id="p10-diag-pill">${diagView.errors > 0 ? `异常 ${diagView.errors} 条` : `共 ${diagView.rows.length} 条`}</span>
      </div>
      <div class="muted" style="font-size:13px;margin:6px 0 8px">
        本机占用：<b>${escHtml(StorageUsage.formatBytes(diagView.bytes))}</b> · 记录 ${diagView.rows.length} 条${diagView.lost ? ` · 曾丢弃 ${diagView.lost} 条` : ''}${diagView.damaged ? ` · 跳过损坏行 ${diagView.damaged} 条` : ''}
      </div>
      <div class="actions wrap-v23">
        <button type="button" class="ghost" id="p10-open-diag-modal-btn">查看诊断日志</button>
        <button type="button" class="ghost" id="p10-export-diag-btn">导出日志 (.txt)</button>
        <button type="button" class="ghost danger" id="p10-clear-diag-btn">清空日志</button>
      </div>
    `;

    const refBtn = $('#p10-storage-refresh-btn', wrap);
    if (refBtn) refBtn.onclick = () => renderStorageAndDiagPanels();
    const banksBtn = $('#p10-open-banks-storage-btn', wrap);
    if (banksBtn) banksBtn.onclick = () => openBankStorageModal();
    const cacheBtn = $('#p10-open-cache-storage-btn', wrap);
    if (cacheBtn) cacheBtn.onclick = () => openCacheStorageModal();
    const openDiagBtn = $('#p10-open-diag-modal-btn', wrap);
    if (openDiagBtn) openDiagBtn.onclick = () => openDiagnosticsModal(true);
    const expDiagBtn = $('#p10-export-diag-btn', wrap);
    if (expDiagBtn) {
      expDiagBtn.onclick = async () => {
        const { text } = await buildDiagnosticsReportText();
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const ok = downloadTextFile(`misaka-diagnostics-${stamp}.txt`, text);
        if (host) host.toast(ok ? '已导出本机诊断日志。' : '导出失败。', ok ? 'ok' : 'danger');
      };
    }
    const clrDiagBtn = $('#p10-clear-diag-btn', wrap);
    if (clrDiagBtn) {
      clrDiagBtn.onclick = async () => {
        if (!confirm('确定清空全部本机诊断日志？')) return;
        await clearDiagnosticsLog();
        await renderStorageAndDiagPanels();
        if (host) host.toast('已清空本机诊断日志。', 'ok');
      };
    }
  }

  async function openBankStorageModal() {
    if (!host) return;
    const state = host.getState();
    const summary = await computeStorageSummary(state);
    const rowsHtml = summary.bankRows.length
      ? summary.bankRows.map(r => `
          <div class="storage-detail-row-p10">
            <div style="min-width:0;flex:1">
              <b>${escHtml(r.bankName)}</b>
              <div class="muted" style="font-size:12px">
                ${escHtml(r.groupName)} · ${r.questionCount} 题 · 题库 ${escHtml(StorageUsage.formatBytes(r.textBytes))}
                ${r.aiBytes > 0 ? ` · AI 缓存 ${escHtml(StorageUsage.formatBytes(r.aiBytes))}（${r.aiAnalyses} 解析 / ${r.aiTurns} 问）` : ' · 无 AI 缓存'}
              </div>
            </div>
            <div class="row-actions">
              ${r.aiBytes > 0 ? `<button type="button" class="ghost danger mini-btn" data-p10-clear-bank-ai="${escHtml(r.bankId)}">清理本题库 AI 缓存</button>` : ''}
            </div>
          </div>
        `).join('')
      : '<p class="muted">暂无题库。</p>';

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <h3>题库存储明细</h3>
        <button type="button" class="ghost mini-btn" id="p10-modal-close">关闭</button>
      </div>
      <div class="muted" style="font-size:13px;margin-bottom:10px">
        题库文本 ${escHtml(StorageUsage.formatBytes(summary.banksTextBytes))} · 题图资产 ${escHtml(StorageUsage.formatBytes(summary.referencedAssetsBytes))} · 学习数据（只读）${escHtml(StorageUsage.formatBytes(summary.studyDataBytes))}
      </div>
      <div class="storage-detail-list-p10">${rowsHtml}</div>
    `);
    $('#p10-modal-close', modal).onclick = closeModal;
    $$('[data-p10-clear-bank-ai]', modal).forEach(btn => {
      btn.onclick = async () => {
        const bid = btn.dataset.p10ClearBankAi;
        if (globalObj.MisakaWebAI && typeof globalObj.MisakaWebAI.clearSingleCacheForBank === 'function') {
          globalObj.MisakaWebAI.clearSingleCacheForBank(bid);
        }
        await renderStorageAndDiagPanels();
        await openBankStorageModal();
        host.toast('已清理该题库的单题 AI 缓存。', 'ok');
      };
    });
  }

  async function openCacheStorageModal() {
    if (!host) return;
    const state = host.getState();
    const summary = await computeStorageSummary(state);

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <h3>缓存管理</h3>
        <button type="button" class="ghost mini-btn" id="p10-modal-close">关闭</button>
      </div>
      <div class="storage-detail-list-p10">
        <div class="storage-detail-row-p10">
          <div>
            <b>单题 AI 解析与「问 AI」缓存</b>
            <div class="muted" style="font-size:12px">占用 ${escHtml(StorageUsage.formatBytes(summary.singleAiBytes))}（不含题库 AI 报告与 Token 用量）</div>
          </div>
          <button type="button" class="ghost danger mini-btn" data-p10-clear-cat="single_ai" ${summary.singleAiBytes > 0 ? '' : 'disabled'}>清理</button>
        </div>
        <div class="storage-detail-row-p10">
          <div>
            <b>无主题图资产</b>
            <div class="muted" style="font-size:12px">${
              summary.orphanDisabledReason
                ? escHtml(summary.orphanDisabledReason)
                : `${summary.orphanAssetIds.length} 个文件 · ${escHtml(StorageUsage.formatBytes(summary.orphanAssetBytes))}（自动保护 1 小时内新写入文件）`
            }</div>
          </div>
          <button type="button" class="ghost danger mini-btn" data-p10-clear-cat="orphan_assets" ${!summary.orphanDisabledReason && summary.orphanAssetIds.length > 0 ? '' : 'disabled'}>清理</button>
        </div>
        <div class="storage-detail-row-p10">
          <div>
            <b>临时残留数据</b>
            <div class="muted" style="font-size:12px">${summary.tempKvKeys.length} 项 · ${escHtml(StorageUsage.formatBytes(summary.tempKvBytes))}</div>
          </div>
          <button type="button" class="ghost danger mini-btn" data-p10-clear-cat="temp_kv" ${summary.tempKvKeys.length > 0 ? '' : 'disabled'}>清理</button>
        </div>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="danger" id="p10-clear-all-cache-btn" ${summary.cacheCategoryBytes > 0 ? '' : 'disabled'}>一键清理全部可清理缓存（${escHtml(StorageUsage.formatBytes(summary.cacheCategoryBytes))}）</button>
      </div>
    `);

    $('#p10-modal-close', modal).onclick = closeModal;
    $$('[data-p10-clear-cat]', modal).forEach(btn => {
      btn.onclick = async () => {
        const cat = btn.dataset.p10ClearCat;
        const res = await clearCacheCategory(cat, state);
        await renderStorageAndDiagPanels();
        await openCacheStorageModal();
        host.toast(res.details.length ? `已清理：${res.details.join('，')}` : '当前无可清理内容。', 'ok');
      };
    });
    const allBtn = $('#p10-clear-all-cache-btn', modal);
    if (allBtn) {
      allBtn.onclick = async () => {
        const res = await clearCacheCategory('all', state);
        await renderStorageAndDiagPanels();
        await openCacheStorageModal();
        host.toast(res.details.length ? `已释放 ${StorageUsage.formatBytes(res.freedBytes)}（${res.details.join('，')}）` : '当前无可清理缓存。', 'ok');
      };
    }
  }

  async function openDiagnosticsModal(onlyErrors = true) {
    if (!host) return;
    const view = await readDiagnosticsView();
    const allRows = view.rows.slice();
    const displayRows = (onlyErrors ? allRows.filter(Diagnostics.logError) : allRows).slice().reverse();

    const rowsHtml = displayRows.length
      ? displayRows.map((row, idx) => {
          const isErr = Diagnostics.logError(row);
          const opId = row[4];
          const bootId = row[2];
          return `
            <div class="diag-row-p10 ${isErr ? 'is-error' : ''}" data-diag-idx="${idx}" data-diag-boot="${bootId}" data-diag-op="${opId}">
              <div class="diag-row-main-p10">${escHtml(Diagnostics.logLine(row))}</div>
              <div class="diag-row-context-p10" hidden></div>
            </div>
          `;
        }).join('')
      : `<p class="muted">${onlyErrors ? '最近 7 天暂无异常记录，可切换到「全部记录」查看正常步骤。' : '暂无诊断日志记录。'}</p>`;

    const modal = openModal(`
      <div class="misaka-v2-modal-head">
        <div>
          <h3>本机诊断日志</h3>
          <p class="muted" style="margin:2px 0 0;font-size:12px">占用 ${escHtml(StorageUsage.formatBytes(view.bytes))} · 共 ${allRows.length} 条 · 异常 ${view.errors} 条（点任意行可展开同次操作前后步骤）</p>
        </div>
        <button type="button" class="ghost mini-btn" id="p10-modal-close">关闭</button>
      </div>
      <div class="actions wrap-v23" style="margin:8px 0">
        <button type="button" class="${onlyErrors ? 'primary' : 'ghost'} mini-btn" id="p10-diag-tab-err">仅看异常（${view.errors}）</button>
        <button type="button" class="${!onlyErrors ? 'primary' : 'ghost'} mini-btn" id="p10-diag-tab-all">全部记录（${allRows.length}）</button>
        <button type="button" class="ghost mini-btn" id="p10-diag-modal-export">导出日志</button>
        <button type="button" class="ghost danger mini-btn" id="p10-diag-modal-clear">清空日志</button>
      </div>
      <div class="diag-list-p10">${rowsHtml}</div>
    `);

    $('#p10-modal-close', modal).onclick = closeModal;
    $('#p10-diag-tab-err', modal).onclick = () => openDiagnosticsModal(true);
    $('#p10-diag-tab-all', modal).onclick = () => openDiagnosticsModal(false);
    $('#p10-diag-modal-export', modal).onclick = async () => {
      const { text } = await buildDiagnosticsReportText();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const ok = downloadTextFile(`misaka-diagnostics-${stamp}.txt`, text);
      host.toast(ok ? '已导出诊断日志。' : '导出失败。', ok ? 'ok' : 'danger');
    };
    $('#p10-diag-modal-clear', modal).onclick = async () => {
      if (!confirm('确定清空全部本机诊断日志？')) return;
      await clearDiagnosticsLog();
      await renderStorageAndDiagPanels();
      await openDiagnosticsModal(onlyErrors);
      host.toast('已清空诊断日志。', 'ok');
    };
    $$('.diag-row-p10', modal).forEach(el => {
      el.onclick = () => {
        const ctxBox = el.querySelector('.diag-row-context-p10');
        if (!ctxBox) return;
        if (!ctxBox.hidden) { ctxBox.hidden = true; return; }
        const bId = Number(el.dataset.diagBoot);
        const oId = Number(el.dataset.diagOp);
        const related = allRows.filter(r => r[2] === bId && r[4] === oId);
        ctxBox.innerHTML = related.map(r => `<div>${escHtml(Diagnostics.logLine(r))}</div>`).join('') || '<div>无关联步骤</div>';
        ctxBox.hidden = false;
      };
    });
  }

  function attach(bridgeHost) {
    host = bridgeHost;
    const ver = host && typeof host.getVersion === 'function' ? host.getVersion() : 'v0.9.0-web';
    initDiagnostics(ver);
    recordEvent('首页加载', '完成');
    renderStorageAndDiagPanels();
  }

  function onRenderAll() {
    if (!host) return;
    renderStorageAndDiagPanels();
  }

  const MisakaWebDataTools = {
    StorageUsage,
    Diagnostics,
    initDiagnostics,
    recordEvent,
    beginOp,
    endOp,
    readDiagnosticsView,
    buildDiagnosticsReportText,
    clearDiagnosticsLog,
    computeStorageSummary,
    clearCacheCategory,
    getLatestSummary: () => latestSummary,
    attach,
    onRenderAll,
    renderStorageAndDiagPanels,
    openBankStorageModal,
    openCacheStorageModal,
    openDiagnosticsModal
  };

  globalObj.MisakaWebDataTools = MisakaWebDataTools;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebDataTools;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
