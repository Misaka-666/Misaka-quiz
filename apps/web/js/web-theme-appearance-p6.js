(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const Adapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebTheme] MisakaCore is required before web-theme-appearance-p6.js');
  }

  const QuizTheme = Core.load('state/QuizTheme');
  const ThemeMode = QuizTheme.ThemeMode;
  const EyeCareColors = QuizTheme.EyeCareColors;

  const LS_THEME_FAST = 'misaka_web_theme_fast';
  const LS_SPLASH_FAST = 'misaka_web_splash_fast';
  const LS_MISAKA_FAST = 'misaka_web_misaka_fast';
  const REPO_URL = 'https://github.com/Misaka-666/Misaka-quiz';

  // 严格对齐鸿蒙 color.json / dark/color.json / QuizTheme.ts（21+ 核心语义色令牌）
  const THEME_TOKENS = Object.freeze({
    light: Object.freeze({
      startBg: '#FFFFFF',
      bg: '#F4F5FA',
      card: '#FFFFFF',
      ink: '#1B1D26',
      muted: '#7A7F8C',
      textTertiary: '#8A8A8A',
      textDisabled: '#B9BCC8',
      surfaceMuted: '#F0F1F6',
      line: '#E4E6EF',
      blue: '#4F6BFF',
      blue2: '#E8EDFF',
      onBrand: '#FFFFFF',
      onBrandSub: '#D8DFF5',
      green: '#18A058',
      green2: '#E3F5EC',
      red: '#D93838',
      red2: '#FBE7E7',
      amber: '#B27B18',
      amber2: '#FFF4E0',
      warn: '#D0902A',
      accentPurple: '#9A5CE0'
    }),
    dark: Object.freeze({
      startBg: '#0E1627',
      bg: '#0E1627',
      card: '#17233D',
      ink: '#F8FAFC',
      muted: '#B8C2D6',
      textTertiary: '#8794AA',
      textDisabled: '#5A6A8C',
      surfaceMuted: '#25324F',
      line: '#334462',
      blue: '#89A7FF',
      blue2: '#243A63',
      onBrand: '#0F172A',
      onBrandSub: '#2E3E63',
      green: '#5FE3A2',
      green2: '#123A2A',
      red: '#FF8A80',
      red2: '#3B1E24',
      amber: '#F9C46B',
      amber2: '#3B2B12',
      warn: '#F9B955',
      accentPurple: '#C3A6FF'
    }),
    eye_care: Object.freeze({
      startBg: EyeCareColors.BG,
      bg: EyeCareColors.BG,
      card: EyeCareColors.CARD,
      ink: EyeCareColors.TEXT,
      muted: EyeCareColors.TEXT_SUB,
      textTertiary: EyeCareColors.TEXT_TERTIARY,
      textDisabled: EyeCareColors.TEXT_DISABLED,
      surfaceMuted: EyeCareColors.MUTED,
      line: EyeCareColors.BORDER,
      blue: EyeCareColors.PRIMARY,
      blue2: EyeCareColors.PRIMARY_SOFT,
      onBrand: EyeCareColors.ON_BRAND,
      onBrandSub: EyeCareColors.ON_BRAND_SUB,
      green: EyeCareColors.GREEN,
      green2: EyeCareColors.GREEN_SOFT,
      red: EyeCareColors.RED,
      red2: EyeCareColors.RED_SOFT,
      amber: EyeCareColors.AMBER,
      amber2: EyeCareColors.AMBER_SOFT,
      warn: EyeCareColors.WARN,
      accentPurple: EyeCareColors.ACCENT_PURPLE,
      action: EyeCareColors.ACTION
    })
  });

  const THEME_META_COLOR = Object.freeze({
    light: '#F4F5FA',
    dark: '#0E1627',
    eye_care: '#EDE5DA'
  });

  const THEME_LABELS = Object.freeze({
    light: '浅色',
    dark: '暗色',
    eye_care: '护眼'
  });

  const THEME_ORDER = [ThemeMode.Light, ThemeMode.Dark, ThemeMode.EyeCare];

  const FONT_SCALES = Object.freeze([
    { value: 88, label: '小 88%' },
    { value: 100, label: '标准 100%' },
    { value: 114, label: '大 114%' },
    { value: 128, label: '特大 128%' }
  ]);

  const DEFAULT_APPEARANCE = Object.freeze({
    themeMode: ThemeMode.Light,
    fontScale: 100,
    compactOptions: false,
    misakaMode: true,
    splashEnabled: true
  });

  function safeLocalStorageGet(key) {
    try {
      return globalObj.localStorage ? globalObj.localStorage.getItem(key) : null;
    } catch (_) {
      return null;
    }
  }

  function safeLocalStorageSet(key, val) {
    try {
      if (globalObj.localStorage) globalObj.localStorage.setItem(key, val);
    } catch (_) {}
  }

  function ensureAppearance(state) {
    if (Adapter && typeof Adapter.ensureExtendedState === 'function') {
      Adapter.ensureExtendedState(state);
    } else if (!state.settings || typeof state.settings !== 'object') {
      state.settings = {};
    }
    const raw = state.settings.appearance && typeof state.settings.appearance === 'object'
      ? state.settings.appearance
      : {};
    const fastTheme = safeLocalStorageGet(LS_THEME_FAST) || '';
    const mode = QuizTheme.readThemeMode(String(raw.themeMode || fastTheme), !!raw.darkMode);
    const scaleNum = Number(raw.fontScale);
    const validScale = FONT_SCALES.some(s => s.value === scaleNum) ? scaleNum : 100;
    const fastMisaka = safeLocalStorageGet(LS_MISAKA_FAST);
    const fastSplash = safeLocalStorageGet(LS_SPLASH_FAST);
    const prefs = {
      themeMode: mode,
      fontScale: validScale,
      compactOptions: !!raw.compactOptions,
      misakaMode: raw.misakaMode === undefined ? (fastMisaka === null ? true : fastMisaka !== '0') : !!raw.misakaMode,
      splashEnabled: raw.splashEnabled === undefined ? (fastSplash === null ? true : fastSplash !== '0') : !!raw.splashEnabled
    };
    state.settings.appearance = prefs;
    return prefs;
  }

  function persistAppearance(state) {
    if (host && typeof host.saveSilent === 'function') host.saveSilent();
    if (globalObj.MisakaWebStorage && typeof globalObj.MisakaWebStorage.scheduleSave === 'function' && globalObj.MisakaWebStorage.isReady()) {
      globalObj.MisakaWebStorage.scheduleSave(state, true);
    }
  }

  function applyThemeToDocument(mode) {
    const valid = QuizTheme.readThemeMode(String(mode || ''), false);
    safeLocalStorageSet(LS_THEME_FAST, valid);
    if (typeof document === 'undefined') return valid;
    const root = document.documentElement;
    if (root) {
      root.dataset.theme = valid;
      root.style.colorScheme = valid === ThemeMode.Dark ? 'dark' : 'light';
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLOR[valid] || THEME_META_COLOR.light);
    }
    updateQuickThemeButtons(valid);
    return valid;
  }

  function applySplashAsset() {
    if (typeof document === 'undefined') return;
    const splash = document.querySelector('.app-splash');
    if (!splash) return;
    const isWide = typeof window !== 'undefined' && window.innerWidth > window.innerHeight;
    const img = splash.querySelector('.app-splash-logo');
    if (img) {
      img.src = isWide ? './media/illus_splash_wide.webp' : './media/illus_splash.webp';
      img.classList.add('misaka-splash-illus-p6');
      img.classList.toggle('is-wide', isWide);
    }
  }

  function applyAppearanceToDocument(prefs) {
    const p = prefs || DEFAULT_APPEARANCE;
    applyThemeToDocument(p.themeMode);
    safeLocalStorageSet(LS_SPLASH_FAST, p.splashEnabled ? '1' : '0');
    safeLocalStorageSet(LS_MISAKA_FAST, p.misakaMode ? '1' : '0');
    if (typeof document === 'undefined') return p;
    const root = document.documentElement;
    if (root) {
      root.dataset.fontScale = String(p.fontScale || 100);
      root.style.setProperty('--quiz-font-scale', ((p.fontScale || 100) / 100).toFixed(2));
      root.classList.toggle('misaka-compact-options', !!p.compactOptions);
      root.classList.toggle('misaka-mode-off', !p.misakaMode);
    }
    // Misaka 模式：首页英雄区使用重绘版 illus_me.webp
    const homeMascot = document.querySelector('.hero-mascot-main');
    if (homeMascot) {
      if (p.misakaMode && !String(homeMascot.getAttribute('src') || '').includes('illus_me.webp')) {
        homeMascot.setAttribute('src', './media/illus_me.webp');
      }
    }
    applySplashAsset();
    return p;
  }

  // =========================================================================
  // 浏览器 UI 控制器（顶栏/侧栏快捷切换 + 设置页外观与关于面板）
  // =========================================================================

  let host = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return [...(root || document).querySelectorAll(sel)]; }
  function escHtml(s) {
    if (host && typeof host.esc === 'function') return host.esc(s);
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function updateQuickThemeButtons(mode) {
    if (typeof document === 'undefined') return;
    const label = THEME_LABELS[mode] || '浅色';
    const icon = mode === ThemeMode.Dark ? '🌙' : (mode === ThemeMode.EyeCare ? '🌿' : '☀');
    ['#topbar-theme-toggle-p6', '#side-theme-toggle-p6'].forEach(sel => {
      const btn = $(sel);
      if (btn) {
        btn.textContent = `${icon} 主题：${label}`;
        btn.setAttribute('data-theme-current', mode);
      }
    });
  }

  function cycleThemeMode() {
    if (!host) return ThemeMode.Light;
    const state = host.getState();
    const prefs = ensureAppearance(state);
    const idx = THEME_ORDER.indexOf(prefs.themeMode);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    prefs.themeMode = next;
    applyAppearanceToDocument(prefs);
    persistAppearance(state);
    renderAppearancePanel();
    host.toast(`已切换至${THEME_LABELS[next]}主题。`, 'ok');
    return next;
  }

  function mountQuickThemeButtons() {
    if (typeof document === 'undefined') return;
    const topActions = $('.top-actions');
    if (topActions && !$('#topbar-theme-toggle-p6')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'topbar-theme-toggle-p6';
      btn.className = 'ghost theme-toggle-btn-p6';
      btn.title = '切换浅色 / 暗色 / 护眼主题';
      btn.onclick = cycleThemeMode;
      topActions.insertAdjacentElement('afterbegin', btn);
    }
    const side = $('aside.side');
    if (side && !$('#side-theme-toggle-p6')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'side-theme-toggle-p6';
      btn.className = 'ghost theme-toggle-side-p6';
      btn.title = '切换浅色 / 暗色 / 护眼主题';
      btn.onclick = cycleThemeMode;
      side.appendChild(btn);
    }
    if (host) {
      updateQuickThemeButtons(ensureAppearance(host.getState()).themeMode);
    }
  }

  function renderAppearancePanel() {
    if (!host || typeof document === 'undefined') return;
    const settingsCard = $('#settings .card');
    if (!settingsCard) return;
    const state = host.getState();
    const prefs = ensureAppearance(state);

    let panel = $('#settings-appearance-panel-p6');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'settings-appearance-panel-p6';
      panel.className = 'data-tools-v23 appearance-panel-p6';
      const prefAnchor = $('#settings-practice-prefs-p3');
      if (prefAnchor) prefAnchor.insertAdjacentElement('beforebegin', panel);
      else settingsCard.appendChild(panel);
    }

    const themeBtns = THEME_ORDER.map(m => `
      <button type="button" class="type-pill-btn-p4 ${prefs.themeMode === m ? 'is-active' : ''}" data-set-theme-p6="${escHtml(m)}">
        ${m === ThemeMode.Dark ? '🌙 ' : (m === ThemeMode.EyeCare ? '🌿 ' : '☀ ')}${escHtml(THEME_LABELS[m])}
      </button>
    `).join('');

    const scaleBtns = FONT_SCALES.map(s => `
      <button type="button" class="type-pill-btn-p4 ${prefs.fontScale === s.value ? 'is-active' : ''}" data-set-scale-p6="${s.value}">
        ${escHtml(s.label)}
      </button>
    `).join('');

    panel.innerHTML = `
      <div class="section-head compact">
        <div>
          <h2>外观与阅读偏好</h2>
          <p class="muted">三套主题色值与鸿蒙端完全一致；字号与紧凑选项实时作用于刷题与考试视图。</p>
        </div>
      </div>
      <div class="appearance-row-p6">
        <span class="appearance-label-p6">主题模式</span>
        <div class="type-pills-row-p4" style="margin:0">${themeBtns}</div>
      </div>
      <div class="appearance-row-p6">
        <span class="appearance-label-p6">刷题字号缩放</span>
        <div class="type-pills-row-p4" style="margin:0">${scaleBtns}</div>
      </div>
      <div class="practice-prefs-grid" style="margin-top:10px">
        <label class="pref-toggle-item">
          <input type="checkbox" id="pref-compact-options-p6" ${prefs.compactOptions ? 'checked' : ''} />
          <span>紧凑选项模式（练习与考试选项更省纵向空间）</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" id="pref-misaka-mode-p6" ${prefs.misakaMode ? 'checked' : ''} />
          <span>Misaka 插画模式（关闭后隐藏全站角色插画与挂件）</span>
        </label>
        <label class="pref-toggle-item">
          <input type="checkbox" id="pref-splash-enabled-p6" ${prefs.splashEnabled ? 'checked' : ''} />
          <span>开屏插画（冷启动按横竖屏展示重绘开屏图）</span>
        </label>
      </div>
    `;

    $$('[data-set-theme-p6]', panel).forEach(btn => {
      btn.onclick = () => {
        prefs.themeMode = btn.dataset.setThemeP6;
        applyAppearanceToDocument(prefs);
        persistAppearance(state);
        renderAppearancePanel();
      };
    });
    $$('[data-set-scale-p6]', panel).forEach(btn => {
      btn.onclick = () => {
        prefs.fontScale = Number(btn.dataset.setScaleP6) || 100;
        applyAppearanceToDocument(prefs);
        persistAppearance(state);
        renderAppearancePanel();
      };
    });
    const compactCb = $('#pref-compact-options-p6', panel);
    if (compactCb) {
      compactCb.onchange = () => {
        prefs.compactOptions = !!compactCb.checked;
        applyAppearanceToDocument(prefs);
        persistAppearance(state);
      };
    }
    const misakaCb = $('#pref-misaka-mode-p6', panel);
    if (misakaCb) {
      misakaCb.onchange = () => {
        prefs.misakaMode = !!misakaCb.checked;
        applyAppearanceToDocument(prefs);
        persistAppearance(state);
      };
    }
    const splashCb = $('#pref-splash-enabled-p6', panel);
    if (splashCb) {
      splashCb.onchange = () => {
        prefs.splashEnabled = !!splashCb.checked;
        applyAppearanceToDocument(prefs);
        persistAppearance(state);
      };
    }

    renderConciseAboutCard(settingsCard, prefs);
  }

  function renderConciseAboutCard(settingsCard, prefs) {
    // 精简设置底部冗余素材折叠，改用简洁关于卡片（版本 + GitHub 链接 + Misaka 模式插画）
    const legacyRef = settingsCard.querySelector('.asset-reference-details');
    if (legacyRef) legacyRef.style.display = 'none';

    let about = $('#settings-about-card-p6', settingsCard);
    if (!about) {
      about = document.createElement('div');
      about.id = 'settings-about-card-p6';
      about.className = 'about-card-p6';
      settingsCard.appendChild(about);
    }
    const versionText = (typeof host.getVersion === 'function' ? host.getVersion() : '') ||
      ($('#home-version-label')?.textContent || 'v0.8.5-web');
    about.innerHTML = `
      <div class="about-card-copy-p6">
        <b>Misaka Quiz</b>
        <span class="muted">${escHtml(versionText)}</span>
        <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="about-repo-link-p6">GitHub：Misaka-666/Misaka-quiz ↗</a>
      </div>
      <img class="about-misaka-art-p6" src="./media/illus_me.webp" alt="Misaka 插画" ${prefs.misakaMode ? '' : 'hidden'} />
    `;
  }

  function attach(bridgeHost) {
    host = bridgeHost;
    const state = host.getState();
    const prefs = ensureAppearance(state);
    applyAppearanceToDocument(prefs);
    mountQuickThemeButtons();
    renderAppearancePanel();
  }

  function onRenderAll() {
    if (!host) return;
    const prefs = ensureAppearance(host.getState());
    applyAppearanceToDocument(prefs);
    mountQuickThemeButtons();
    renderAppearancePanel();
  }

  const MisakaWebTheme = {
    ThemeMode,
    EyeCareColors,
    THEME_TOKENS,
    THEME_META_COLOR,
    THEME_LABELS,
    FONT_SCALES,
    DEFAULT_APPEARANCE,
    LS_THEME_FAST,
    LS_SPLASH_FAST,
    LS_MISAKA_FAST,
    ensureAppearance,
    applyThemeToDocument,
    applyAppearanceToDocument,
    cycleThemeMode,
    attach,
    onRenderAll,
    renderAppearancePanel
  };

  globalObj.MisakaWebTheme = MisakaWebTheme;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebTheme;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
