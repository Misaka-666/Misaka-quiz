// 鸿蒙平板态 UI 壳与页面控制器（1:1 对齐 apps/harmony/entry/src/main/ets/pages/）
// 保持原有业务插件与 DOM ID 完整存活，仅接管导航、首页、练习设置、导入分段、我的子页与考试快捷面板。
(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Adapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);

  const LS_SIDENAV_FAST = 'misaka_web_sidenav_fast';
  const REPO_URL = 'https://github.com/Misaka-666/Misaka-quiz';

  const PRIMARY_TABS = Object.freeze(['dashboard', 'practice', 'import', 'settings']);
  const SUBPAGE_META = Object.freeze({
    banks: { title: '题库管理', parent: 'dashboard' },
    wrongbook: { title: '错题本', parent: 'dashboard' },
    favorites: { title: '收藏夹', parent: 'dashboard' },
    notebook: { title: '笔记本', parent: 'dashboard' },
    records: { title: '学习记录', parent: 'dashboard' },
    search: { title: '题目搜索', parent: 'dashboard' },
    exam: { title: '开始考试', parent: 'dashboard' }
  });

  const ME_SUBPAGE_TITLES = Object.freeze({
    appearance: { title: '外观偏好', sub: 'Appearance' },
    ai: { title: 'AI 设置', sub: 'AI' },
    data: { title: '数据管理', sub: '' },
    about: { title: '关于 Misaka Quiz', sub: 'About' }
  });

  const TYPE_ORDER = Object.freeze(['single', 'multiple', 'judge', 'blank', 'short']);
  const TYPE_LABELS = Object.freeze({
    single: '单选',
    multiple: '多选',
    judge: '判断',
    blank: '填空',
    short: '简答'
  });

  const EXAM_COUNT_OPTIONS = Object.freeze([10, 20, 50, 100]);
  const EXAM_DURATION_OPTIONS = Object.freeze([10, 15, 20, 30, 45, 60, 90]);

  let host = null;
  let activeMeSubpage = 'root';
  let importSubMode = 'single'; // 'single' | 'dual'
  let themePopoverOpen = false;
  let customSeqStart = 1;
  let docClickBound = false;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return [...(root || document).querySelectorAll(sel)]; }
  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function safeLsGet(key) {
    try { return globalObj.localStorage ? globalObj.localStorage.getItem(key) : null; } catch (_) { return null; }
  }
  function safeLsSet(key, val) {
    try { if (globalObj.localStorage) globalObj.localStorage.setItem(key, val); } catch (_) {}
  }

  // ---------- 纯逻辑辅助（可单测） ----------

  function resolveRailTabForView(viewId) {
    if (PRIMARY_TABS.includes(viewId)) return viewId;
    const meta = SUBPAGE_META[viewId];
    return meta ? meta.parent : 'dashboard';
  }

  function normalizeGroupName(name) {
    const s = String(name ?? '').replace(/\s+/g, ' ').trim();
    return s || '未分组';
  }

  function buildGroupedBanks(banks) {
    const map = new Map();
    for (const b of (Array.isArray(banks) ? banks : [])) {
      if (!b || !b.id) continue;
      const gName = normalizeGroupName(b.groupName);
      if (!map.has(gName)) map.set(gName, { name: gName, banks: [], total: 0 });
      const entry = map.get(gName);
      entry.banks.push(b);
      entry.total += Array.isArray(b.questions) ? b.questions.length : 0;
    }
    const groups = [...map.values()];
    groups.sort((a, b) => {
      if ((a.name === '未分组') !== (b.name === '未分组')) return a.name === '未分组' ? 1 : -1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    return groups;
  }

  function computePracticeScopeInfo(state) {
    const banks = Array.isArray(state && state.banks) ? state.banks : [];
    const scope = state && state.settings && state.settings.practiceScope;
    if (scope && scope.type === 'GROUP' && scope.value) {
      const targetGroup = normalizeGroupName(scope.value);
      const matched = banks.filter(b => normalizeGroupName(b.groupName) === targetGroup);
      if (matched.length > 0) {
        return {
          type: 'GROUP',
          key: `GROUP:${targetGroup}`,
          value: targetGroup,
          label: targetGroup,
          banks: matched
        };
      }
    }
    const active = banks.find(b => b && b.id === (state && state.activeBankId)) || banks[0] || null;
    if (!active) {
      return { type: 'BANK', key: '', value: '', label: '暂无题库', banks: [] };
    }
    return {
      type: 'BANK',
      key: `BANK:${active.id}`,
      value: active.id,
      label: active.name || '未命名题库',
      banks: [active]
    };
  }

  function computePoolCounts(state) {
    const info = computePracticeScopeInfo(state);
    const slashEnabled = !!(state && state.settings && state.settings.practicePrefs && state.settings.practicePrefs.slashEnabled);
    const slashedMap = (state && state.slashedQuestions && typeof state.slashedQuestions === 'object') ? state.slashedQuestions : {};
    const byType = { single: 0, multiple: 0, judge: 0, blank: 0, short: 0 };
    let total = 0;
    for (const bank of info.banks) {
      const slashed = slashEnabled && Array.isArray(slashedMap[bank.id]) ? new Set(slashedMap[bank.id]) : null;
      for (const q of (Array.isArray(bank.questions) ? bank.questions : [])) {
        if (!q) continue;
        if (slashed && slashed.has(q.id)) continue;
        const rawT = String(q.type || 'single').toLowerCase();
        const t = rawT === 'multi' ? 'multiple' : rawT;
        if (Object.prototype.hasOwnProperty.call(byType, t)) byType[t] += 1;
        total += 1;
      }
    }
    return { info, total, byType };
  }

  function countWrongEntriesTotal(state) {
    const wb = state && state.wrongBook;
    if (!wb || typeof wb !== 'object') return 0;
    return Object.values(wb).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
  }

  function countFavoritesTotal(state) {
    const fav = state && state.favorites;
    if (!fav || typeof fav !== 'object') return 0;
    return Object.values(fav).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
  }

  function countNotesTotal(state) {
    const notes = state && state.pendingNotes;
    return Array.isArray(notes) ? notes.length : 0;
  }

  function formatShortTime(ts) {
    const ms = Number(ts || 0);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const d = new Date(ms);
    const p = v => String(v).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function ensureSideNavPref(state) {
    if (!state.settings || typeof state.settings !== 'object') state.settings = {};
    if (!state.settings.appearance || typeof state.settings.appearance !== 'object') state.settings.appearance = {};
    const app = state.settings.appearance;
    if (typeof app.tabletSideNavigation !== 'boolean') {
      const fast = safeLsGet(LS_SIDENAV_FAST);
      app.tabletSideNavigation = fast === null ? true : fast !== '0';
    }
    return app.tabletSideNavigation;
  }

  function applySideNavToDocument(enabled) {
    const on = enabled !== false;
    safeLsSet(LS_SIDENAV_FAST, on ? '1' : '0');
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.toggle('hm-bottom-nav', !on);
    }
    return on;
  }

  // ---------- 视图导航与子页顶栏 ----------

  function navigateToView(viewId) {
    if (host && typeof host.switchView === 'function') {
      host.switchView(viewId);
      return;
    }
    const nav = document.querySelector(`.nav[data-view="${viewId}"]`);
    if (nav) nav.click();
  }

  function syncRailHighlight(viewId) {
    if (typeof document === 'undefined') return;
    const current = viewId || document.querySelector('.view.active')?.id || 'dashboard';
    const railTarget = resolveRailTabForView(current);
    $$('.hm-rail-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === railTarget);
    });
    if (current !== 'settings' && activeMeSubpage !== 'root') {
      activeMeSubpage = 'root';
      applyMeSubpageState();
    }
    updateSubpageHeaderMeta(current);
  }

  function ensureSubpageHeaders() {
    if (typeof document === 'undefined') return;
    Object.keys(SUBPAGE_META).forEach(viewId => {
      const sec = $('#' + viewId);
      if (!sec) return;
      if ($('.hm-subpage-header', sec)) return;
      const meta = SUBPAGE_META[viewId];
      const hdr = document.createElement('div');
      hdr.className = 'hm-subpage-header';
      hdr.dataset.hmSubpageHeader = viewId;
      hdr.innerHTML = `
        <button type="button" class="hm-back-btn" data-hm-back="${escHtml(meta.parent)}">‹ 返回</button>
        <h2 class="hm-subpage-title">${escHtml(meta.title)}</h2>
        <span class="hm-subpage-meta" id="hm-submeta-${escHtml(viewId)}"></span>
      `;
      sec.insertAdjacentElement('afterbegin', hdr);
      const backBtn = $('.hm-back-btn', hdr);
      if (backBtn) {
        backBtn.onclick = () => {
          navigateToView(meta.parent);
        };
      }
    });
  }

  function updateSubpageHeaderMeta(viewId) {
    if (!host || typeof document === 'undefined') return;
    const state = host.getState();
    const banks = Array.isArray(state.banks) ? state.banks : [];
    const totalQ = banks.reduce((n, b) => n + (Array.isArray(b.questions) ? b.questions.length : 0), 0);
    const setMeta = (id, text) => {
      const el = $('#hm-submeta-' + id);
      if (el) el.textContent = text;
    };
    setMeta('banks', `${banks.length} 个题库 · ${totalQ} 题`);
    setMeta('wrongbook', `共 ${countWrongEntriesTotal(state)} 题`);
    setMeta('favorites', `共 ${countFavoritesTotal(state)} 题`);
    setMeta('notebook', `共 ${countNotesTotal(state)} 题`);
    setMeta('records', `共 ${(state.records || []).length} 条`);
    setMeta('search', `${banks.length} 个题库`);
    const active = banks.find(b => b.id === state.activeBankId) || banks[0];
    setMeta('exam', active ? `${active.name} · ${(active.questions || []).length} 题` : '暂无题库');
  }

  // ---------- 练习范围选择器弹窗（对齐 Index.ets practiceScopeSheet） ----------

  function closeScopeModal() {
    if (typeof document === 'undefined') return;
    const root = $('#misaka-v2-modal-root');
    if (!root || root.dataset.modalOwner !== 'harmony-scope') return;
    root.classList.add('is-hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    delete root.dataset.modalOwner;
  }

  function openScopeModal() {
    if (!host || typeof document === 'undefined') return;
    const state = host.getState();
    const info = computePracticeScopeInfo(state);
    const groups = buildGroupedBanks(state.banks);

    let root = $('#misaka-v2-modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'misaka-v2-modal-root';
      root.className = 'misaka-v2-modal-backdrop is-hidden';
      root.setAttribute('aria-hidden', 'true');
      document.body.appendChild(root);
    }
    if (!root.dataset.hmScopeBackdrop) {
      root.dataset.hmScopeBackdrop = '1';
      root.addEventListener('click', (e) => {
        if (e.target === root && root.dataset.modalOwner === 'harmony-scope') closeScopeModal();
      });
    }

    const rowsHtml = groups.length
      ? groups.map(g => {
          const gKey = `GROUP:${g.name}`;
          const gActive = info.key === gKey;
          const banksHtml = g.banks.map(b => {
            const bKey = `BANK:${b.id}`;
            const bActive = info.key === bKey;
            return `
              <button type="button" class="hm-scope-item is-bank" data-scope-kind="BANK" data-scope-val="${escHtml(b.id)}">
                <span class="hm-scope-item-title">${escHtml(b.name || '未命名题库')}</span>
                <span class="hm-scope-item-count">${(b.questions || []).length} 题</span>
                ${bActive ? '<span class="hm-scope-item-check">✓</span>' : ''}
              </button>
            `;
          }).join('');
          return `
            <button type="button" class="hm-scope-item is-group" data-scope-kind="GROUP" data-scope-val="${escHtml(g.name)}">
              <span class="hm-scope-item-title">${escHtml(g.name)}（整组）</span>
              <span class="hm-scope-item-count">${g.total} 题</span>
              ${gActive ? '<span class="hm-scope-item-check">✓</span>' : ''}
            </button>
            ${banksHtml}
          `;
        }).join('')
      : '<p class="muted">暂无题库，请先到「导入」页添加题库。</p>';

    root.dataset.modalOwner = 'harmony-scope';
    root.innerHTML = `
      <div class="misaka-v2-modal-panel" style="max-width:560px" role="dialog" aria-modal="true">
        <div class="misaka-v2-modal-head">
          <h3>练习范围</h3>
          <button type="button" class="ghost mini-btn" id="hm-scope-close-btn">关闭</button>
        </div>
        <div class="hm-scope-list">${rowsHtml}</div>
        <div class="hm-btn-row">
          <button type="button" class="hm-pill-btn is-grow" id="hm-scope-cancel-btn">取消</button>
        </div>
      </div>
    `;
    root.classList.remove('is-hidden');
    root.setAttribute('aria-hidden', 'false');

    const closeBtns = [$('#hm-scope-close-btn', root), $('#hm-scope-cancel-btn', root)];
    closeBtns.forEach(b => { if (b) b.onclick = closeScopeModal; });

    $$('[data-scope-kind]', root).forEach(btn => {
      btn.onclick = () => {
        const kind = btn.dataset.scopeKind;
        const val = btn.dataset.scopeVal;
        if (kind === 'GROUP') {
          if (typeof host.setPracticeGroupScope === 'function') host.setPracticeGroupScope(val);
          else {
            state.settings = state.settings || {};
            state.settings.practiceScope = { type: 'GROUP', value: val };
          }
        } else {
          if (typeof host.setPracticeBankScope === 'function') host.setPracticeBankScope(val, true);
          else {
            state.activeBankId = val;
            state.settings = state.settings || {};
            state.settings.practiceScope = { type: 'BANK', value: val };
          }
        }
        if (typeof host.saveSilent === 'function') host.saveSilent();
        closeScopeModal();
        if (typeof host.renderAll === 'function') host.renderAll();
      };
    });
  }

  // ---------- Tab 1 首页刷新（Index.ets homeTab） ----------

  function renderHomeHarmony() {
    if (!host || typeof document === 'undefined') return;
    const state = host.getState();
    const { info, total } = computePoolCounts(state);
    const banks = Array.isArray(state.banks) ? state.banks : [];
    const activeBank = banks.find(b => b.id === state.activeBankId) || banks[0] || null;

    const scopeLabelEl = $('#hm-home-scope-label');
    const scopeValEl = $('#hm-home-scope-value');
    if (scopeLabelEl) scopeLabelEl.textContent = info.type === 'GROUP' ? '练习分组' : '练习题库';
    if (scopeValEl) scopeValEl.textContent = info.label;

    const statTotal = $('#stat-total');
    if (statTotal) statTotal.textContent = String(total);

    const wrongTotal = countWrongEntriesTotal(state);
    const favTotal = countFavoritesTotal(state);
    const noteTotal = countNotesTotal(state);
    const recTotal = Array.isArray(state.records) ? state.records.length : 0;

    const statWrong = $('#stat-wrong');
    if (statWrong) statWrong.textContent = String(wrongTotal);

    const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    setText('#hm-sc-banks-val', `${banks.length} 库`);
    setText('#hm-sc-wrong-val', `${wrongTotal} 题`);
    setText('#hm-sc-fav-val', `${favTotal} 题`);
    setText('#hm-sc-note-val', `${noteTotal} 题`);
    setText('#hm-sc-records-val', `${recTotal} 条`);

    const startPracticeBtn = $('#hm-home-start-practice');
    if (startPracticeBtn) {
      startPracticeBtn.disabled = total <= 0;
      startPracticeBtn.onclick = () => navigateToView('practice');
    }
    const startExamBtn = $('#hm-home-start-exam');
    if (startExamBtn) {
      startExamBtn.textContent = info.type === 'GROUP' ? '当前题库考试' : '开始考试';
      startExamBtn.disabled = !(activeBank && Array.isArray(activeBank.questions) && activeBank.questions.length > 0);
      startExamBtn.onclick = () => navigateToView('exam');
    }

    const scopeCard = $('#hm-home-scope-card');
    if (scopeCard && !scopeCard.dataset.hmBound) {
      scopeCard.dataset.hmBound = '1';
      scopeCard.onclick = () => openScopeModal();
    }

    $$('[data-hm-go]').forEach(btn => {
      if (!btn.dataset.hmGoBound) {
        btn.dataset.hmGoBound = '1';
        btn.onclick = () => navigateToView(btn.dataset.hmGo);
      }
    });

    // 远端其他设备的练习接续按钮（与 Index.ets remoteLabel() 对齐）
    const remoteWrap = $('#hm-home-remote-practice');
    if (remoteWrap && globalObj.MisakaWebCloud && typeof globalObj.MisakaWebCloud.getJournal === 'function') {
      const j = globalObj.MisakaWebCloud.getJournal();
      const activeId = state.practiceSession && Array.isArray(state.practiceSession.questions) && state.practiceSession.questions.length > 0
        ? String(state.practiceSession.sessionId || '') : '';
      let remoteSession = null;
      for (const id of (Array.isArray(j.remote) ? j.remote : [])) {
        if (!id || id === activeId) continue;
        const hit = (state.savedPractices || []).find(s => s && s.sessionId === id && Array.isArray(s.questions) && s.questions.length > 0);
        if (hit) { remoteSession = hit; break; }
      }
      if (remoteSession) {
        const idx = Math.min((Number(remoteSession.currentIndex) || 0) + 1, remoteSession.questions.length);
        remoteWrap.innerHTML = `<button type="button" class="hm-pill-btn is-grow" id="hm-home-resume-remote-btn">继续其他设备的练习（${idx}/${remoteSession.questions.length}）</button>`;
        const rBtn = $('#hm-home-resume-remote-btn', remoteWrap);
        if (rBtn) {
          rBtn.onclick = () => {
            if (globalObj.MisakaWebSession && typeof globalObj.MisakaWebSession.resumeSavedPracticeChecked === 'function') {
              const res = globalObj.MisakaWebSession.resumeSavedPracticeChecked(state, remoteSession.sessionId);
              if (res && res.ok) {
                if (typeof host.saveSilent === 'function') host.saveSilent();
                globalObj.MisakaWebSession.resumeActivePractice();
              } else if (res && res.error && host.toast) {
                host.toast(res.error, 'warn');
              }
            }
          };
        }
      } else {
        remoteWrap.innerHTML = '';
      }
    }
  }

  // ---------- Tab 2 练习设置页（1:1 对齐 Index.ets practiceTab） ----------

  function ensurePracticeSetupContainer() {
    const sec = $('#practice');
    if (!sec) return null;
    const legacyCard = sec.querySelector(':scope > .card:not(#practice-card)');
    if (legacyCard) legacyCard.classList.add('hm-legacy-practice-card');
    let box = $('#harmony-practice-setup', sec);
    if (!box) {
      box = document.createElement('div');
      box.id = 'harmony-practice-setup';
      box.className = 'hm-stack';
      sec.insertAdjacentElement('afterbegin', box);
    }
    return box;
  }

  function renderPracticeHarmony() {
    if (!host || typeof document === 'undefined') return;
    const box = ensurePracticeSetupContainer();
    if (!box) return;
    const state = host.getState();
    const Session = globalObj.MisakaWebSession;
    const prefs = Session && typeof Session.ensurePrefs === 'function'
      ? Session.ensurePrefs(state)
      : { instantMode: true, batchSize: 10, reciteMode: false };

    const { info, total, byType } = computePoolCounts(state);
    const typeSel = $('#practice-type');
    const orderSel = $('#practice-order');
    const startSel = $('#practice-start-mode-v58916');
    const limitSel = $('#practice-limit');
    const customCntInp = $('#practice-custom-count');
    const rangeInp = $('#practice-number-range-v58916');

    const curType = typeSel ? typeSel.value : 'all';
    const curOrder = orderSel ? orderSel.value : 'random';
    const curStart = startSel ? startSel.value : 'continue';
    const curLimit = limitSel ? limitSel.value : 'custom';
    const curCustomCnt = Math.max(1, Math.floor(Number(customCntInp ? customCntInp.value : 20) || 20));

    const selectedAvail = curType === 'all' ? total : (byType[curType === 'multi' ? 'multiple' : curType] || 0);
    let resolvedCnt = selectedAvail;
    if (selectedAvail > 0) {
      if (curLimit === 'all') resolvedCnt = selectedAvail;
      else if (curLimit === '50' || curLimit === '100') resolvedCnt = Math.min(Number(curLimit), selectedAvail);
      else if (curLimit === 'half') resolvedCnt = Math.max(1, Math.floor(selectedAvail / 2));
      else resolvedCnt = Math.min(curCustomCnt, selectedAvail);
    } else {
      resolvedCnt = 0;
    }

    // 顺序进度提示
    const seqMap = (state.practiceSequentialProgress && typeof state.practiceSequentialProgress === 'object')
      ? state.practiceSequentialProgress : {};
    const savedSeqVal = Math.max(0, Math.floor(Number(seqMap[info.key] ?? seqMap[info.key.toLowerCase()] ?? 0) || 0));
    let seqStartIdx = 0;
    if (curStart === 'from_start') seqStartIdx = 0;
    else if (curStart === 'custom') seqStartIdx = Math.min(Math.max(0, customSeqStart - 1), Math.max(0, selectedAvail - 1));
    else seqStartIdx = Math.min(savedSeqVal, Math.max(0, selectedAvail - 1));
    const seqEndIdx = Math.min(seqStartIdx + resolvedCnt, selectedAvail);
    const seqRangeText = curOrder === 'sequence' && selectedAvail > 0
      ? `将从第 ${seqStartIdx + 1} 题做到第 ${seqEndIdx} 题（可用 ${selectedAvail} 题）`
      : '';

    // 活跃练习 & 暂存练习（X/5）
    const activeSession = state.practiceSession && Array.isArray(state.practiceSession.questions) && state.practiceSession.questions.length > 0
      ? state.practiceSession : null;
    const savedList = Array.isArray(state.savedPractices)
      ? state.savedPractices.filter(s => s && Array.isArray(s.questions) && s.questions.length > 0) : [];
    const maxSaved = (Session && Session.MAX_SAVED_PRACTICES) || 5;

    const sessionsHtml = `
      ${activeSession ? `
        <div class="hm-btn-row">
          <button type="button" class="hm-pill-btn is-primary is-grow" id="hm-prac-resume-active">
            继续练习（${Math.min((Number(activeSession.currentIndex) || 0) + 1, activeSession.questions.length)}/${activeSession.questions.length}）
          </button>
        </div>
      ` : ''}
      ${savedList.length > 0 ? `
        <div class="hm-stack" style="gap:8px">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="hm-section-title" style="margin:0;font-size:14px">暂存练习</span>
            <span class="hm-caption">${savedList.length}/${maxSaved}</span>
          </div>
          <div class="hm-saved-list-card">
            ${savedList.map(s => {
              const sIdx = Math.min((Number(s.currentIndex) || 0) + 1, s.questions.length);
              const ts = Number(s.lastActiveAt || s.updatedAt || s.startedAt || 0);
              const tStr = formatShortTime(ts);
              return `
                <button type="button" class="hm-saved-row" data-hm-resume-saved="${escHtml(s.sessionId)}">
                  <div class="hm-saved-row-top">
                    <span class="hm-saved-row-title">${escHtml(s.title || '练习')}</span>
                    <span class="hm-saved-row-prog">${sIdx}/${s.questions.length}</span>
                    <span class="hm-saved-row-arrow">›</span>
                  </div>
                  ${tStr ? `<span class="hm-saved-row-time">${escHtml(tStr)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}
    `;

    // 题型胶囊
    const typeChipsHtml = [
      `<button type="button" class="hm-chip ${curType === 'all' ? 'is-active' : ''}" data-hm-type="all">全部 ${total}</button>`,
      ...TYPE_ORDER.filter(t => byType[t] > 0).map(t =>
        `<button type="button" class="hm-chip ${curType === t ? 'is-active' : ''}" data-hm-type="${t}">${TYPE_LABELS[t]} ${byType[t]}</button>`
      )
    ].join('');

    // 题量胶囊
    const countChips = [];
    if (selectedAvail > 0) {
      countChips.push(`<button type="button" class="hm-chip ${curLimit === 'custom' ? 'is-active' : ''}" data-hm-limit="custom">自定义</button>`);
      if (selectedAvail >= 50) countChips.push(`<button type="button" class="hm-chip ${curLimit === '50' ? 'is-active' : ''}" data-hm-limit="50">50 题</button>`);
      if (selectedAvail >= 100) countChips.push(`<button type="button" class="hm-chip ${curLimit === '100' ? 'is-active' : ''}" data-hm-limit="100">100 题</button>`);
      if (selectedAvail > 1) countChips.push(`<button type="button" class="hm-chip ${curLimit === 'half' ? 'is-active' : ''}" data-hm-limit="half">一半 ${Math.max(1, Math.floor(selectedAvail / 2))} 题</button>`);
      countChips.push(`<button type="button" class="hm-chip ${curLimit === 'all' ? 'is-active' : ''}" data-hm-limit="all">全部 ${selectedAvail} 题</button>`);
    }

    const batchSize = Number(prefs.batchSize) || 10;
    const batchModeKey = batchSize === 10 ? '10' : (batchSize === 20 ? '20' : 'custom');

    box.innerHTML = `
      <div class="hm-practice-header-card">
        <button type="button" class="hm-practice-scope-trigger" id="hm-prac-scope-btn">
          <span class="hm-practice-scope-name">${escHtml((info.type === 'GROUP' ? '分组：' : '') + info.label)}</span>
          <span class="hm-practice-scope-sub">可用 ${total} 题　　切换范围 ›</span>
        </button>
        <button type="button" class="hm-pill-btn ${selectedAvail > 0 ? 'is-primary' : ''}" id="hm-prac-start-top" ${selectedAvail > 0 ? '' : 'disabled'}>开始练习</button>
      </div>

      ${sessionsHtml}

      <div class="hm-stack" style="gap:8px">
        <span class="hm-section-title">出题顺序</span>
        <div class="hm-btn-row">
          <button type="button" class="hm-pill-btn is-grow ${curOrder === 'random' ? 'is-primary' : ''}" data-hm-order="random">随机抽题</button>
          <button type="button" class="hm-pill-btn is-grow ${curOrder === 'sequence' ? 'is-primary' : ''}" data-hm-order="sequence">顺序刷题</button>
        </div>
        <p class="hm-caption">${curOrder === 'random' ? '从已选题型中随机抽题。' : '按题库顺序从指定起点取题。'}</p>
      </div>

      ${curOrder === 'sequence' ? `
        <div class="hm-stack" style="gap:8px">
          <span class="hm-section-title">顺序起点</span>
          <div class="hm-btn-row">
            <button type="button" class="hm-pill-btn is-grow ${curStart === 'continue' ? 'is-primary' : ''}" data-hm-start="continue">继续上次</button>
            <button type="button" class="hm-pill-btn is-grow ${curStart === 'from_start' ? 'is-primary' : ''}" data-hm-start="from_start">从头开始</button>
          </div>
          <div class="hm-btn-row">
            <button type="button" class="hm-pill-btn is-grow ${curStart === 'custom' ? 'is-primary' : ''}" data-hm-start="custom">自选：第 ${customSeqStart} 题</button>
            <button type="button" class="hm-pill-btn is-compact" id="hm-seq-minus" ${customSeqStart <= 1 ? 'disabled' : ''}>-1</button>
            <button type="button" class="hm-pill-btn is-compact" id="hm-seq-plus">+1</button>
          </div>
          ${seqRangeText ? `<p class="hm-caption">${escHtml(seqRangeText)}</p>` : ''}
          <div>
            <button type="button" class="hm-pill-btn is-compact" id="hm-seq-clear">清除顺序进度</button>
          </div>
        </div>
      ` : ''}

      <div class="hm-toggle-card">
        <div class="hm-toggle-row" id="hm-prac-recite-row">
          <div class="hm-toggle-copy">
            <b>背题模式</b>
            <span>直接显示答案和解析，不计入正确率和错题</span>
          </div>
          <button type="button" class="hm-toggle-pill ${prefs.reciteMode ? 'is-on' : ''}">${prefs.reciteMode ? '已开启' : '已关闭'}</button>
        </div>
      </div>

      ${!prefs.reciteMode ? `
        <div class="hm-stack" style="gap:8px">
          <span class="hm-section-title">答题方式</span>
          <div class="hm-btn-row">
            <button type="button" class="hm-pill-btn is-grow ${prefs.instantMode ? 'is-primary' : ''}" data-hm-instant="1">即时反馈</button>
            <button type="button" class="hm-pill-btn is-grow ${!prefs.instantMode ? 'is-primary' : ''}" data-hm-instant="0">批量做题</button>
          </div>
          <p class="hm-caption">${prefs.instantMode ? '每题提交后立即查看结果和解析。' : '按每组题数连续做题，提交本组后统一看解析。'}</p>
          ${!prefs.instantMode ? `
            <span class="hm-section-title" style="margin-top:4px">每组题数</span>
            <div class="hm-btn-row">
              <button type="button" class="hm-pill-btn is-compact ${batchModeKey === '10' ? 'is-primary' : ''}" data-hm-bsize="10">10 题</button>
              <button type="button" class="hm-pill-btn is-compact ${batchModeKey === '20' ? 'is-primary' : ''}" data-hm-bsize="20">20 题</button>
              <button type="button" class="hm-pill-btn is-compact ${batchModeKey === 'custom' ? 'is-primary' : ''}" data-hm-bsize="custom">自定义 ${batchSize}</button>
            </div>
            <div class="hm-btn-row is-center">
              <button type="button" class="hm-pill-btn is-compact" id="hm-batch-minus" ${batchSize <= 1 ? 'disabled' : ''}>-1</button>
              <span class="hm-stepper-val">${batchSize} 题/组</span>
              <button type="button" class="hm-pill-btn is-compact" id="hm-batch-plus">+1</button>
            </div>
          ` : ''}
        </div>
      ` : ''}

      <div class="hm-stack" style="gap:8px">
        <span class="hm-section-title">题型</span>
        <div class="hm-chip-wrap">${typeChipsHtml}</div>
      </div>

      <div class="hm-stack" style="gap:8px">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <span class="hm-section-title" style="margin:0">题量</span>
          <span class="hm-caption">可用 ${selectedAvail} 题</span>
        </div>
        ${selectedAvail > 0 ? `
          <div class="hm-chip-wrap">${countChips.join('')}</div>
          ${curLimit === 'custom' ? `
            <div class="hm-btn-row is-center" style="margin-top:4px">
              <button type="button" class="hm-pill-btn is-compact" id="hm-cnt-minus" ${curCustomCnt <= 1 ? 'disabled' : ''}>-5</button>
              <span class="hm-stepper-val">${Math.min(curCustomCnt, selectedAvail)} 题</span>
              <button type="button" class="hm-pill-btn is-compact" id="hm-cnt-plus">+5</button>
            </div>
          ` : ''}
        ` : `
          <div class="hm-notice is-warn">${total > 0 ? '当前筛选范围内没有可练习题目。若题目已被斩题，可到题库详情恢复后继续。' : '当前范围没有可练习的题目。'}</div>
        `}
      </div>

      <div class="hm-btn-row">
        <button type="button" class="hm-pill-btn is-primary is-grow" id="hm-prac-start-bottom" ${selectedAvail > 0 ? '' : 'disabled'}>
          开始练习（${resolvedCnt} 题）
        </button>
      </div>
    `;

    // 绑定事件
    const scopeBtn = $('#hm-prac-scope-btn', box);
    if (scopeBtn) scopeBtn.onclick = openScopeModal;

    const triggerStart = () => {
      if (curOrder === 'sequence' && curStart === 'custom' && rangeInp) {
        const endNum = Math.min(customSeqStart + Math.max(1, resolvedCnt) - 1, selectedAvail);
        rangeInp.value = `${customSeqStart}-${endNum}`;
      }
      const realBtn = $('#start-practice-btn');
      if (realBtn) realBtn.click();
    };
    const startTop = $('#hm-prac-start-top', box);
    const startBot = $('#hm-prac-start-bottom', box);
    if (startTop) startTop.onclick = triggerStart;
    if (startBot) startBot.onclick = triggerStart;

    const resumeActiveBtn = $('#hm-prac-resume-active', box);
    if (resumeActiveBtn && Session) resumeActiveBtn.onclick = () => Session.resumeActivePractice();

    $$('[data-hm-resume-saved]', box).forEach(btn => {
      btn.onclick = () => {
        if (!Session) return;
        const res = Session.resumeSavedPracticeChecked(state, btn.dataset.hmResumeSaved);
        if (typeof host.saveSilent === 'function') host.saveSilent();
        if (res && res.ok) {
          Session.resumeActivePractice();
        } else if (res && res.error && host.toast) {
          host.toast(res.error, 'warn');
          renderPracticeHarmony();
        }
      };
    });

    $$('[data-hm-order]', box).forEach(btn => {
      btn.onclick = () => {
        if (orderSel) {
          orderSel.value = btn.dataset.hmOrder;
          orderSel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderPracticeHarmony();
      };
    });

    $$('[data-hm-start]', box).forEach(btn => {
      btn.onclick = () => {
        if (startSel) {
          startSel.value = btn.dataset.hmStart;
          startSel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderPracticeHarmony();
      };
    });

    const seqMinus = $('#hm-seq-minus', box);
    const seqPlus = $('#hm-seq-plus', box);
    const seqClear = $('#hm-seq-clear', box);
    if (seqMinus) seqMinus.onclick = () => { customSeqStart = Math.max(1, customSeqStart - 1); if (startSel) startSel.value = 'custom'; renderPracticeHarmony(); };
    if (seqPlus) seqPlus.onclick = () => { customSeqStart = Math.min(Math.max(1, selectedAvail), customSeqStart + 1); if (startSel) startSel.value = 'custom'; renderPracticeHarmony(); };
    if (seqClear) {
      seqClear.onclick = () => {
        if (state.practiceSequentialProgress && typeof state.practiceSequentialProgress === 'object') {
          delete state.practiceSequentialProgress[info.key];
          delete state.practiceSequentialProgress[info.key.toLowerCase()];
        }
        if (typeof host.saveSilent === 'function') host.saveSilent();
        if (host.toast) host.toast('已清除当前范围顺序进度。', 'ok');
        renderPracticeHarmony();
      };
    }

    const reciteRow = $('#hm-prac-recite-row', box);
    if (reciteRow && Session) {
      reciteRow.onclick = () => {
        Session.updatePracticePrefs(state, { reciteMode: !prefs.reciteMode });
        if (typeof host.saveSilent === 'function') host.saveSilent();
        Session.renderPracticePrefsUi();
        renderPracticeHarmony();
      };
    }

    $$('[data-hm-instant]', box).forEach(btn => {
      btn.onclick = () => {
        if (!Session) return;
        Session.updatePracticePrefs(state, { instantMode: btn.dataset.hmInstant === '1' });
        if (typeof host.saveSilent === 'function') host.saveSilent();
        Session.renderPracticePrefsUi();
        renderPracticeHarmony();
      };
    });

    $$('[data-hm-bsize]', box).forEach(btn => {
      btn.onclick = () => {
        if (!Session) return;
        const val = btn.dataset.hmBsize;
        if (val === '10' || val === '20') {
          Session.updatePracticePrefs(state, { batchSize: Number(val) });
          if (typeof host.saveSilent === 'function') host.saveSilent();
          Session.renderPracticePrefsUi();
        }
        renderPracticeHarmony();
      };
    });

    const bMinus = $('#hm-batch-minus', box);
    const bPlus = $('#hm-batch-plus', box);
    if (bMinus && Session) {
      bMinus.onclick = () => {
        Session.updatePracticePrefs(state, { batchSize: Math.max(1, batchSize - 1) });
        if (typeof host.saveSilent === 'function') host.saveSilent();
        Session.renderPracticePrefsUi();
        renderPracticeHarmony();
      };
    }
    if (bPlus && Session) {
      bPlus.onclick = () => {
        Session.updatePracticePrefs(state, { batchSize: Math.min(50, batchSize + 1) });
        if (typeof host.saveSilent === 'function') host.saveSilent();
        Session.renderPracticePrefsUi();
        renderPracticeHarmony();
      };
    }

    $$('[data-hm-type]', box).forEach(btn => {
      btn.onclick = () => {
        if (typeSel) {
          typeSel.value = btn.dataset.hmType;
          typeSel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderPracticeHarmony();
      };
    });

    $$('[data-hm-limit]', box).forEach(btn => {
      btn.onclick = () => {
        if (limitSel) {
          limitSel.value = btn.dataset.hmLimit;
          limitSel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderPracticeHarmony();
      };
    });

    const cntMinus = $('#hm-cnt-minus', box);
    const cntPlus = $('#hm-cnt-plus', box);
    if (cntMinus && customCntInp) {
      cntMinus.onclick = () => {
        customCntInp.value = String(Math.max(1, curCustomCnt - 5));
        customCntInp.dispatchEvent(new Event('change', { bubbles: true }));
        renderPracticeHarmony();
      };
    }
    if (cntPlus && customCntInp) {
      cntPlus.onclick = () => {
        customCntInp.value = String(Math.min(Math.max(1, selectedAvail), curCustomCnt + 5));
        customCntInp.dispatchEvent(new Event('change', { bubbles: true }));
        renderPracticeHarmony();
      };
    }
  }

  // ---------- Tab 3 导入页（内置 C1 + 单/双文件分段器） ----------

  function renderImportHarmony() {
    if (!host || typeof document === 'undefined') return;
    const sec = $('#import');
    if (!sec) return;
    const state = host.getState();
    const hasC1 = (state.banks || []).some(b => b && String(b.name || '').includes('C1'));

    let c1Card = $('#hm-import-c1-card', sec);
    if (!c1Card) {
      c1Card = document.createElement('div');
      c1Card.id = 'hm-import-c1-card';
      c1Card.className = 'hm-import-c1-card';
      sec.insertAdjacentElement('afterbegin', c1Card);
    }
    c1Card.innerHTML = `
      <b>内置题库</b>
      <p>C1 驾照科目一模拟题库（393 题），来自默认内置题库。</p>
      <div>
        <button type="button" class="hm-pill-btn ${hasC1 ? '' : 'is-primary'}" id="hm-import-c1-btn">
          ${hasC1 ? '再次导入 C1 题库' : '导入内置 C1 题库'}
        </button>
      </div>
    `;
    const c1Btn = $('#hm-import-c1-btn', c1Card);
    if (c1Btn) {
      c1Btn.onclick = () => {
        const legacyBtn = $('#load-built-in-bank-btn') || $('#load-built-in-bank-btn-banks');
        if (legacyBtn) legacyBtn.click();
        else if (typeof host.loadBuiltInBank === 'function') host.loadBuiltInBank();
      };
    }

    let modeBar = $('#hm-import-mode-bar', sec);
    if (!modeBar) {
      modeBar = document.createElement('div');
      modeBar.id = 'hm-import-mode-bar';
      modeBar.className = 'hm-import-mode-bar';
      c1Card.insertAdjacentElement('afterend', modeBar);
    }
    modeBar.innerHTML = `
      <button type="button" class="hm-pill-btn is-grow ${importSubMode === 'single' ? 'is-primary' : ''}" data-hm-imp-mode="single">单文件 / 粘贴导入</button>
      <button type="button" class="hm-pill-btn is-grow ${importSubMode === 'dual' ? 'is-primary' : ''}" data-hm-imp-mode="dual">双文件合并导入</button>
    `;

    // 定位单文件卡片与双文件卡片
    const singleCard = $('#parse-import-btn')?.closest('.card');
    const dualCard = $('#parse-dual-import-btn')?.closest('.card');
    if (singleCard) singleCard.classList.toggle('hm-import-card-hidden', importSubMode !== 'single');
    if (dualCard) dualCard.classList.toggle('hm-import-card-hidden', importSubMode !== 'dual');

    $$('[data-hm-imp-mode]', modeBar).forEach(btn => {
      btn.onclick = () => {
        importSubMode = btn.dataset.hmImpMode;
        renderImportHarmony();
      };
    });
  }

  // ---------- Tab 4 我的与二级子页（1:1 对齐 Index.ets meTab + Appearance/AI/Data/About） ----------

  function applyMeSubpageState() {
    if (typeof document === 'undefined') return;
    const sec = $('#settings');
    if (!sec) return;
    sec.dataset.meSubpage = activeMeSubpage;
    const detailCard = sec.querySelector(':scope > .card');
    if (detailCard) detailCard.classList.add('hm-settings-detail-card');

    const hdr = $('#hm-me-subpage-header', sec);
    if (hdr && activeMeSubpage !== 'root') {
      const meta = ME_SUBPAGE_TITLES[activeMeSubpage] || { title: '设置', sub: '' };
      const titleEl = $('.hm-subpage-title', hdr);
      const subEl = $('.hm-subpage-meta', hdr);
      if (titleEl) titleEl.textContent = meta.title;
      if (subEl) {
        if (activeMeSubpage === 'data' && host) {
          const banks = host.getState().banks || [];
          const qCnt = banks.reduce((n, b) => n + (b.questions || []).length, 0);
          subEl.textContent = `${banks.length} 个题库 · ${qCnt} 题`;
        } else {
          subEl.textContent = meta.sub;
        }
      }
    }
  }

  function openMeSubpage(subId) {
    activeMeSubpage = subId || 'root';
    applyMeSubpageState();
    if (activeMeSubpage === 'data' && globalObj.MisakaWebDataTools && typeof globalObj.MisakaWebDataTools.renderStorageAndDiagPanels === 'function') {
      globalObj.MisakaWebDataTools.renderStorageAndDiagPanels();
    }
    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) {}
  }

  function renderMeHarmony() {
    if (!host || typeof document === 'undefined') return;
    const sec = $('#settings');
    if (!sec) return;
    const state = host.getState();
    const Theme = globalObj.MisakaWebTheme;
    const Session = globalObj.MisakaWebSession;
    const prefs = Session && typeof Session.ensurePrefs === 'function' ? Session.ensurePrefs(state) : {};
    const appearance = Theme && typeof Theme.ensureAppearance === 'function' ? Theme.ensureAppearance(state) : { themeMode: 'light', misakaMode: true };
    const sideNavOn = ensureSideNavPref(state);
    applySideNavToDocument(sideNavOn);

    const detailCard = sec.querySelector(':scope > .card');
    if (detailCard) detailCard.classList.add('hm-settings-detail-card');

    // 子页顶栏
    let subHdr = $('#hm-me-subpage-header', sec);
    if (!subHdr) {
      subHdr = document.createElement('div');
      subHdr.id = 'hm-me-subpage-header';
      subHdr.className = 'hm-subpage-header';
      subHdr.innerHTML = `
        <button type="button" class="hm-back-btn" id="hm-me-back-btn">‹ 返回</button>
        <h2 class="hm-subpage-title">设置</h2>
        <span class="hm-subpage-meta"></span>
      `;
      sec.insertAdjacentElement('afterbegin', subHdr);
      $('#hm-me-back-btn', subHdr).onclick = () => openMeSubpage('root');
    }

    // 「我的」主视图（对齐 Index.ets meTab）
    let meRoot = $('#hm-me-root', sec);
    if (!meRoot) {
      meRoot = document.createElement('div');
      meRoot.id = 'hm-me-root';
      meRoot.className = 'hm-stack';
      subHdr.insertAdjacentElement('afterend', meRoot);
    }

    const themeLabels = { light: '浅色', dark: '暗色', eye_care: '护眼' };
    const curTheme = appearance.themeMode || 'light';

    const prefRows = [
      { key: 'shuffleOptions', title: '选项打乱', desc: '单选/多选练习时随机打乱选项顺序', val: !!prefs.shuffleOptions },
      { key: 'slashEnabled', title: '斩题开关', desc: '练习页显示斩题按钮，斩掉的题不再出现', val: !!prefs.slashEnabled },
      { key: 'autoNextOnCorrect', title: '自动下一题', desc: '即时模式答对后自动进入下一题', val: !!prefs.autoNextOnCorrect },
      { key: 'batchAutoNext', title: '批量自动下一题', desc: '批量模式选完单选/判断自动跳下一题', val: !!prefs.batchAutoNext },
      { key: 'examShuffleOptions', title: '考试选项打乱', desc: '模拟考试单选/多选题随机打乱选项顺序', val: !!prefs.examShuffleOptions }
    ];

    meRoot.innerHTML = `
      <div class="hm-me-header">
        <div>
          <div class="hm-me-kicker">Me</div>
          <h2 class="hm-me-title">设置与资料</h2>
        </div>
        <div class="hm-theme-menu-wrap">
          <button type="button" class="hm-theme-trigger" id="hm-me-theme-btn">主题 · ${escHtml(themeLabels[curTheme] || '浅色')}</button>
          <div class="hm-theme-popover" id="hm-me-theme-popover" ${themePopoverOpen ? '' : 'hidden'}>
            ${['light', 'dark', 'eye_care'].map(m => `
              <button type="button" class="hm-theme-opt ${curTheme === m ? 'is-active' : ''}" data-hm-set-theme="${m}">
                <span>${escHtml(themeLabels[m])}</span>
                <span>${curTheme === m ? '✓' : ''}</span>
              </button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="hm-me-hero">
        <div class="hm-me-hero-copy">
          <b>我是Misaka</b>
          <span>欢迎关注，喜欢的话请给我⭐️⭐️</span>
        </div>
        <img class="hm-me-hero-art" src="./media/illus_me.webp" alt="Misaka" />
      </div>

      <span class="hm-section-title">功能与档案</span>
      <div class="hm-strip-card">
        <button type="button" class="hm-strip-row" data-hm-me-open="appearance">
          <div class="hm-strip-copy"><b>外观偏好</b><span>主题、Misaka 模式、开屏图、字号和平板侧边导航。</span></div>
          <span class="hm-strip-arrow">›</span>
        </button>
        <button type="button" class="hm-strip-row" data-hm-me-open="ai">
          <div class="hm-strip-copy"><b>AI 设置</b><span>接口配置、导入核对、题目页分析和成本限制。</span></div>
          <span class="hm-strip-arrow">›</span>
        </button>
        <button type="button" class="hm-strip-row" data-hm-me-open="usage">
          <div class="hm-strip-copy"><b>Token 用量</b><span>每日趋势、题库、模型、服务商和功能排行。</span></div>
          <span class="hm-strip-arrow">›</span>
        </button>
        <button type="button" class="hm-strip-row" data-hm-me-open="cloud">
          <div class="hm-strip-copy"><b>云同步</b><span>管理账号、设备与同步状态。</span></div>
          <span class="hm-strip-arrow">›</span>
        </button>
        <button type="button" class="hm-strip-row" data-hm-me-open="data">
          <div class="hm-strip-copy"><b>数据管理</b><span>导入、导出、备份、存储空间、诊断日志和清除本地数据。</span></div>
          <span class="hm-strip-arrow">›</span>
        </button>
        <button type="button" class="hm-strip-row" data-hm-me-open="about">
          <div class="hm-strip-copy"><b>关于 Misaka Quiz</b><span>项目地址、版本说明和开源信息。</span></div>
          <span class="hm-strip-arrow">›</span>
        </button>
      </div>

      <span class="hm-section-title">刷题偏好</span>
      <div class="hm-toggle-card">
        ${prefRows.map(r => `
          <div class="hm-toggle-row" data-hm-pref-key="${escHtml(r.key)}">
            <div class="hm-toggle-copy">
              <b>${escHtml(r.title)}</b>
              <span>${escHtml(r.desc)}</span>
            </div>
            <button type="button" class="hm-toggle-pill ${r.val ? 'is-on' : ''}">${r.val ? '已开启' : '已关闭'}</button>
          </div>
        `).join('')}
      </div>
    `;

    // 绑定主题菜单
    const themeBtn = $('#hm-me-theme-btn', meRoot);
    const themePop = $('#hm-me-theme-popover', meRoot);
    if (themeBtn && themePop) {
      themeBtn.onclick = (e) => {
        e.stopPropagation();
        themePopoverOpen = !themePopoverOpen;
        themePop.hidden = !themePopoverOpen;
      };
    }
    $$('[data-hm-set-theme]', meRoot).forEach(opt => {
      opt.onclick = (e) => {
        e.stopPropagation();
        const mode = opt.dataset.hmSetTheme;
        themePopoverOpen = false;
        if (Theme) {
          const ap = Theme.ensureAppearance(state);
          ap.themeMode = mode;
          Theme.applyAppearanceToDocument(ap);
          if (typeof host.saveSilent === 'function') host.saveSilent();
          if (globalObj.MisakaWebStorage && globalObj.MisakaWebStorage.isReady()) {
            globalObj.MisakaWebStorage.scheduleSave(state, true);
          }
          Theme.renderAppearancePanel();
        }
        renderMeHarmony();
      };
    });

    // 绑定「功能与档案」条目
    $$('[data-hm-me-open]', meRoot).forEach(btn => {
      btn.onclick = () => {
        const dest = btn.dataset.hmMeOpen;
        if (dest === 'cloud') {
          if (globalObj.MisakaWebCloud && typeof globalObj.MisakaWebCloud.openCloudModal === 'function') {
            globalObj.MisakaWebCloud.openCloudModal();
          }
          return;
        }
        if (dest === 'usage') {
          const usageBtn = $('#ai-open-usage-btn-p5');
          if (usageBtn) usageBtn.click();
          else openMeSubpage('ai');
          return;
        }
        openMeSubpage(dest);
      };
    });

    // 绑定「刷题偏好」开关
    $$('[data-hm-pref-key]', meRoot).forEach(row => {
      row.onclick = () => {
        if (!Session) return;
        const k = row.dataset.hmPrefKey;
        const nextVal = !prefs[k];
        Session.updatePracticePrefs(state, { [k]: nextVal });
        if (k === 'examShuffleOptions') {
          const ec = $('#exam-shuffle-options');
          if (ec) ec.checked = nextVal;
        }
        if (typeof host.saveSilent === 'function') host.saveSilent();
        Session.renderPracticePrefsUi();
        renderMeHarmony();
      };
    });

    // 注入「数据管理」2×2 操作格面板与「关于 Misaka Quiz」面板到 .hm-settings-detail-card
    if (detailCard) {
      ensureDataManagerTiles(detailCard);
      ensureAboutSubpagePanel(detailCard);
      injectSideNavToggleIntoAppearance(state);
    }

    applyMeSubpageState();
  }

  function ensureDataManagerTiles(detailCard) {
    let tilesPanel = $('#hm-data-tiles-panel', detailCard);
    if (!tilesPanel) {
      tilesPanel = document.createElement('div');
      tilesPanel.id = 'hm-data-tiles-panel';
      tilesPanel.className = 'hm-sub-card';
      detailCard.insertAdjacentElement('afterbegin', tilesPanel);
    }
    tilesPanel.innerHTML = `
      <span class="hm-section-title" style="margin:0">题库与备份</span>
      <div class="hm-data-tiles">
        <button type="button" class="hm-data-tile" id="hm-dm-import">
          <b>导入备份</b>
          <span>导入 ZIP / JSON</span>
        </button>
        <button type="button" class="hm-data-tile" id="hm-dm-export-json">
          <b>导出 JSON</b>
          <span>完整数据 JSON</span>
        </button>
        <button type="button" class="hm-data-tile" id="hm-dm-export-zip">
          <b>导出全部</b>
          <span>鸿蒙互通 ZIP 备份</span>
        </button>
        <button type="button" class="hm-data-tile is-warn" id="hm-dm-clear">
          <b>清除数据</b>
          <span>需二次确认</span>
        </button>
      </div>
    `;
    $('#hm-dm-import', tilesPanel).onclick = () => { const b = $('#import-backup-quick-btn-v598'); if (b) b.click(); };
    $('#hm-dm-export-json', tilesPanel).onclick = () => { const b = $('#export-all-btn'); if (b) b.click(); };
    $('#hm-dm-export-zip', tilesPanel).onclick = () => { const b = $('#export-all-zip-btn'); if (b) b.click(); };
    $('#hm-dm-clear', tilesPanel).onclick = () => { const b = $('#reset-data-btn'); if (b) b.click(); };

    let noteEl = $('#hm-data-backup-note', detailCard);
    if (!noteEl) {
      noteEl = document.createElement('div');
      noteEl.id = 'hm-data-backup-note';
      noteEl.className = 'hm-notice';
      noteEl.textContent = '完整备份含题库、错题本、收藏夹、待做笔记和学习记录（含图片），支持与鸿蒙端 v3 ZIP 双向互通。';
      detailCard.appendChild(noteEl);
    }
  }

  function ensureAboutSubpagePanel(detailCard) {
    let aboutPanel = $('#hm-about-page-panel', detailCard);
    if (!aboutPanel) {
      aboutPanel = document.createElement('div');
      aboutPanel.id = 'hm-about-page-panel';
      aboutPanel.className = 'hm-stack';
      detailCard.appendChild(aboutPanel);
    }
    const verText = (host && typeof host.getVersion === 'function' ? host.getVersion() : '') ||
      ($('#home-version-label')?.textContent || 'v0.10.0-web');
    aboutPanel.innerHTML = `
      <div class="hm-sub-card" style="text-align:center">
        <p class="hm-caption" style="font-size:14px">我是 Misaka，欢迎关注。</p>
        <img class="hm-about-art" src="./media/illus_me.webp" alt="Misaka" />
      </div>
      <div class="hm-sub-card hm-stack" style="gap:10px">
        <span class="hm-section-title" style="margin:0">项目地址</span>
        <span style="font-size:14px;color:var(--blue);word-break:break-all">${REPO_URL}</span>
        <div class="hm-btn-row">
          <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="hm-pill-btn is-primary is-grow" style="text-decoration:none">打开 GitHub 项目页 ↗</a>
        </div>
      </div>
      <div class="hm-sub-card hm-stack" style="gap:8px">
        <span class="hm-section-title" style="margin:0">项目说明</span>
        <p class="hm-caption" style="font-size:14px;line-height:1.65">Misaka Quiz 是一个面向本地题库导入、练习、考试、错题复习和学习记录管理的开源刷题工具。Web 端采用鸿蒙平板态 UI 布局，并与鸿蒙端共享核心逻辑、ZIP 备份及私人云同步 V4 协议。</p>
      </div>
      <div class="hm-sub-card hm-stack" style="gap:8px">
        <span class="hm-section-title" style="margin:0">版本与数据</span>
        <p class="hm-caption" style="font-size:14px;line-height:1.65">当前版本：${escHtml(verText)}<br/>题库、错题本和学习记录默认保存在浏览器本机 IndexedDB 中，支持离线运行与手动备份。</p>
      </div>
    `;
  }

  function injectSideNavToggleIntoAppearance(state) {
    const appPanel = $('#settings-appearance-panel-p6');
    if (!appPanel) return;
    const grid = appPanel.querySelector('.practice-prefs-grid');
    if (!grid) return;
    let label = $('#hm-pref-sidenav-wrap', grid);
    const enabled = ensureSideNavPref(state);
    if (!label) {
      label = document.createElement('label');
      label.id = 'hm-pref-sidenav-wrap';
      label.className = 'pref-toggle-item';
      label.innerHTML = `<input type="checkbox" id="pref-tablet-sidenav-hm" ${enabled ? 'checked' : ''} /><span>平板侧边导航（宽屏将四 Tab 导航置左侧）</span>`;
      grid.appendChild(label);
    }
    const cb = $('#pref-tablet-sidenav-hm', label);
    if (cb) {
      cb.checked = enabled;
      if (!cb.dataset.hmBound) {
        cb.dataset.hmBound = '1';
        cb.onchange = () => {
          state.settings.appearance.tabletSideNavigation = !!cb.checked;
          applySideNavToDocument(!!cb.checked);
          if (typeof host.saveSilent === 'function') host.saveSilent();
          if (globalObj.MisakaWebStorage && globalObj.MisakaWebStorage.isReady()) {
            globalObj.MisakaWebStorage.scheduleSave(state, true);
          }
        };
      }
    }
  }

  // ---------- 考试设置页（对齐 ExamSetupPage.ets 快捷胶囊 + 可折叠高级项） ----------

  function renderExamHarmony() {
    if (!host || typeof document === 'undefined') return;
    const setupCard = $('#exam-setup');
    if (!setupCard) return;
    const state = host.getState();
    const banks = Array.isArray(state.banks) ? state.banks : [];
    const active = banks.find(b => b.id === state.activeBankId) || banks[0] || null;
    const poolTotal = active && Array.isArray(active.questions) ? active.questions.length : 0;

    // 将原始繁杂表单收进折叠高级区（保留全部 ID 与事件绑定）
    const origGrid = setupCard.querySelector(':scope > .form-grid');
    if (origGrid && !origGrid.closest('.hm-exam-advanced-details')) {
      const details = document.createElement('details');
      details.className = 'hm-exam-advanced-details';
      details.innerHTML = '<summary>高级配置（考试名称 / 各题型分值 / 及格线 / 抽题方式）</summary>';
      origGrid.insertAdjacentElement('beforebegin', details);
      details.appendChild(origGrid);
    }

    const secHead = setupCard.querySelector(':scope > .section-head');
    if (secHead) secHead.classList.add('hm-legacy-hidden');
    const noteEl = $('#exam-bank-summary-v8916', setupCard);
    if (noteEl) noteEl.classList.add('hm-legacy-hidden');

    let panel = $('#hm-exam-quick-panel', setupCard);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'hm-exam-quick-panel';
      panel.className = 'hm-exam-quick-panel';
      setupCard.insertAdjacentElement('afterbegin', panel);
    }

    const cntInp = $('#exam-count');
    const minInp = $('#exam-minutes');
    const shufInp = $('#exam-shuffle-options');
    const curCount = Math.max(1, Math.floor(Number(cntInp ? cntInp.value : 50) || 50));
    const curMin = Math.max(0, Math.floor(Number(minInp ? minInp.value : 60) || 60));
    const curShuf = !!(shufInp && shufInp.checked);
    const effectiveTotal = poolTotal > 0 ? Math.min(curCount, poolTotal) : 0;

    panel.innerHTML = `
      <div class="hm-notice">当前题库：${escHtml(active ? active.name : '无')} · 可用 ${poolTotal} 题</div>

      <div class="hm-stack" style="gap:8px">
        <span class="hm-section-title">题量</span>
        <div class="hm-chip-wrap">
          ${EXAM_COUNT_OPTIONS.map(n => `
            <button type="button" class="hm-chip ${curCount === n && poolTotal >= n ? 'is-active' : ''}" data-hm-ex-cnt="${n}" ${poolTotal < n ? 'disabled' : ''}>${n} 题</button>
          `).join('')}
          <button type="button" class="hm-chip ${poolTotal > 0 && curCount >= poolTotal ? 'is-active' : ''}" data-hm-ex-cnt="${poolTotal || 1}" ${poolTotal <= 0 ? 'disabled' : ''}>全部 ${poolTotal} 题</button>
        </div>
      </div>

      <div class="hm-stack" style="gap:8px">
        <span class="hm-section-title">考试时长</span>
        <div class="hm-chip-wrap">
          ${EXAM_DURATION_OPTIONS.map(m => `
            <button type="button" class="hm-chip ${curMin === m ? 'is-active' : ''}" data-hm-ex-min="${m}">${m} 分钟</button>
          `).join('')}
          <button type="button" class="hm-chip ${curMin === 0 ? 'is-active' : ''}" data-hm-ex-min="0">不限时</button>
        </div>
      </div>

      <div class="hm-toggle-card">
        <div class="hm-toggle-row" id="hm-exam-shuf-row">
          <div class="hm-toggle-copy">
            <b>打乱选项顺序</b>
            <span>单选/多选题开考后随机打乱选项</span>
          </div>
          <button type="button" class="hm-toggle-pill ${curShuf ? 'is-on' : ''}">${curShuf ? '已开启' : '已关闭'}</button>
        </div>
      </div>

      <div class="hm-btn-row">
        <button type="button" class="hm-pill-btn is-primary is-grow" id="hm-exam-start-btn" ${effectiveTotal > 0 ? '' : 'disabled'}>
          开始考试（${effectiveTotal} 题 / ${curMin > 0 ? curMin + ' 分钟' : '不限时'}）
        </button>
      </div>
    `;

    $$('[data-hm-ex-cnt]', panel).forEach(btn => {
      btn.onclick = () => {
        if (cntInp) {
          cntInp.value = btn.dataset.hmExCnt;
          cntInp.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderExamHarmony();
      };
    });

    $$('[data-hm-ex-min]', panel).forEach(btn => {
      btn.onclick = () => {
        if (minInp) {
          minInp.value = btn.dataset.hmExMin;
          minInp.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderExamHarmony();
      };
    });

    const shufRow = $('#hm-exam-shuf-row', panel);
    if (shufRow && shufInp) {
      shufRow.onclick = () => {
        shufInp.checked = !shufInp.checked;
        shufInp.dispatchEvent(new Event('change', { bubbles: true }));
        renderExamHarmony();
      };
    }

    const startBtn = $('#hm-exam-start-btn', panel);
    if (startBtn) {
      startBtn.onclick = () => {
        const real = $('#start-exam-btn');
        if (real) real.click();
      };
    }
  }

  // ---------- 生命周期 ----------

  function bindGlobalHandlers() {
    if (typeof document === 'undefined' || docClickBound) return;
    docClickBound = true;
    document.addEventListener('click', () => {
      if (themePopoverOpen) {
        themePopoverOpen = false;
        const pop = $('#hm-me-theme-popover');
        if (pop) pop.hidden = true;
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeScopeModal();
    });
    // 点击「我的」Rail Tab 时如果已在子页，退回「我的」根页
    const meTab = document.querySelector('.hm-rail-tab[data-view="settings"]');
    if (meTab) {
      meTab.addEventListener('click', () => {
        if (activeMeSubpage !== 'root') openMeSubpage('root');
      });
    }
  }

  function attach(bridgeHost) {
    host = bridgeHost;
    ensureSubpageHeaders();
    bindGlobalHandlers();
    onRenderAll();
    syncRailHighlight();
  }

  function onViewChange(viewId) {
    syncRailHighlight(viewId);
    if (viewId === 'practice') renderPracticeHarmony();
    if (viewId === 'exam') renderExamHarmony();
    if (viewId === 'settings') renderMeHarmony();
    if (viewId === 'import') renderImportHarmony();
  }

  function onRenderAll() {
    if (!host || typeof document === 'undefined') return;
    ensureSubpageHeaders();
    renderHomeHarmony();
    renderPracticeHarmony();
    renderImportHarmony();
    renderMeHarmony();
    renderExamHarmony();
    syncRailHighlight();
  }

  const MisakaHarmonyShell = {
    LS_SIDENAV_FAST,
    PRIMARY_TABS,
    SUBPAGE_META,
    ME_SUBPAGE_TITLES,
    resolveRailTabForView,
    buildGroupedBanks,
    computePracticeScopeInfo,
    computePoolCounts,
    ensureSideNavPref,
    applySideNavToDocument,
    openScopeModal,
    closeScopeModal,
    openMeSubpage,
    getActiveMeSubpage: () => activeMeSubpage,
    attach,
    onViewChange,
    onRenderAll
  };

  globalObj.MisakaHarmonyShell = MisakaHarmonyShell;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaHarmonyShell;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
