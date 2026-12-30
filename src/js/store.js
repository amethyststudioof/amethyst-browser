/* ==========================================================================
   Аметист — хранилище состояния, темы и вспомогательные функции
   ========================================================================== */
'use strict';

window.A = window.A || {};

(function () {
  const A = window.A;

  /* ----------------------------- утилиты ----------------------------- */

  const uid = (prefix = 'id') =>
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  const escapeHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function hexToRgb(hex) {
    let h = String(hex || '').trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return { r: 168, g: 85, b: 247 };
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }

  function rgbToHex({ r, g, b }) {
    const to = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return `#${to(r)}${to(g)}${to(b)}`;
  }

  function mix(hexA, hexB, t) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    return rgbToHex({
      r: a.r + (b.r - a.r) * t,
      g: a.g + (b.g - a.g) * t,
      b: a.b + (b.b - a.b) * t,
    });
  }

  const lighten = (hex, amt) => mix(hex, '#ffffff', amt);
  const darken = (hex, amt) => mix(hex, '#000000', amt);

  function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function luminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  const contrastText = (hex) => (luminance(hex) > 0.55 ? '#180b2b' : '#ffffff');

  function formatBytes(n) {
    if (!Number.isFinite(n) || n <= 0) return '0 Б';
    const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    const v = n / Math.pow(1024, i);
    return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1).replace('.', ',')} ${units[i]}`;
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  function formatClock(ts = Date.now()) {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatDateRu(ts = Date.now()) {
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        weekday: 'long', day: 'numeric', month: 'long',
      }).format(new Date(ts));
    } catch {
      return new Date(ts).toLocaleDateString('ru-RU');
    }
  }

  function formatDateTime(ts) {
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      }).format(new Date(ts)).replace(',', '');
    } catch {
      return new Date(ts).toLocaleString('ru-RU');
    }
  }

  function formatRelative(ts) {
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const yest = new Date(now.getTime() - 86400000);
    const isYest = d.toDateString() === yest.toDateString();
    if (sameDay) return `сегодня, ${formatClock(ts)}`;
    if (isYest) return `вчера, ${formatClock(ts)}`;
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      }).format(d).replace(',', '');
    } catch {
      return formatDateTime(ts);
    }
  }

  /* ----------------------------- адреса ----------------------------- */

  const URL_RE = /^(https?|file|ftp|about|data|view-source):/i;

  function looksLikeUrl(input) {
    const s = String(input || '').trim();
    if (!s) return false;
    if (/\s/.test(s)) return false;
    if (URL_RE.test(s)) return true;
    if (/^localhost(:\d+)?(\/.*)?$/i.test(s)) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(s)) return true;
    // домен вида site.ru, site.ru/path?q=1
    return /^[a-zа-яё0-9]([a-zа-яё0-9-]*[a-zа-яё0-9])?(\.[a-zа-яё0-9]([a-zа-яё0-9-]*[a-zа-яё0-9])+)+(:\d+)?([/?#].*)?$/i.test(s);
  }

  function normalizeUrl(input) {
    let s = String(input || '').trim();
    if (!s) return null;
    if (URL_RE.test(s)) return s;
    if (/^localhost(:\d+)?(\/.*)?$/i.test(s) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(s)) {
      return `http://${s}`;
    }
    if (looksLikeUrl(s)) return `https://${s}`;
    return null;
  }

  function ensureHttp(url) {
    let s = String(url || '').trim();
    if (!s) return '';
    if (!URL_RE.test(s)) s = `https://${s}`;
    return s;
  }

  function getHost(url) {
    try {
      return new URL(url).hostname.replace(/^www\./i, '');
    } catch {
      return '';
    }
  }

  function getOrigin(url) {
    try {
      return new URL(url).origin;
    } catch {
      return '';
    }
  }

  function prettyUrl(url) {
    if (!url || url === 'amethyst://newtab') return '';
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return url;
      let s = `${u.host}${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`;
      return decodeURI(s);
    } catch {
      return url;
    }
  }

  const SEARCH_ENGINES = [
    { id: 'yandex', name: 'Яндекс', url: 'https://yandex.ru/search/?text=%s', home: 'https://ya.ru' },
    { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s', home: 'https://www.google.com' },
    { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', home: 'https://duckduckgo.com' },
    { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=%s', home: 'https://www.bing.com' },
  ];

  function getEngine(id) {
    return SEARCH_ENGINES.find((e) => e.id === id) || SEARCH_ENGINES[0];
  }

  function searchUrl(engineId, query) {
    return getEngine(engineId).url.replace('%s', encodeURIComponent(query));
  }

  /** Определяет, куда ведёт ввод из адресной строки: URL или поисковый запрос. */
  function resolveInput(input, engineId) {
    const s = String(input || '').trim();
    if (!s) return null;
    const url = normalizeUrl(s);
    if (url) return url;
    return searchUrl(engineId, s);
  }

  /* ----------------------------- темы ----------------------------- */

  const THEMES = [
    {
      id: 'amethyst',
      name: 'Аметист',
      desc: 'Фирменная тёмно-фиолетовая тема',
      swatch: ['#0b0614', '#1a1030', '#a855f7', '#d8b4fe'],
      colors: {
        bg: '#0b0614', bg2: '#0f0819', sidebar: '#130b22', sidebar2: '#0d0718',
        surface: '#1a1030', surface2: '#24163f', surface3: '#301e55',
        border: 'rgba(168, 122, 255, 0.14)', borderStrong: 'rgba(168, 122, 255, 0.30)',
        text: '#f3ecff', textDim: '#ab9bd0', textFaint: '#7c6da1',
        accent: '#a855f7', accent2: '#d8b4fe',
        success: '#4ade80', warning: '#fbbf24', danger: '#fb7185',
      },
    },
    {
      id: 'midnight',
      name: 'Полночь',
      desc: 'Глубокая сине-фиолетовая ночь',
      swatch: ['#05070f', '#101a33', '#6366f1', '#a5b4fc'],
      colors: {
        bg: '#05070f', bg2: '#080b16', sidebar: '#0a0f1f', sidebar2: '#070a15',
        surface: '#101830', surface2: '#17223f', surface3: '#1f2f55',
        border: 'rgba(129, 140, 248, 0.15)', borderStrong: 'rgba(129, 140, 248, 0.32)',
        text: '#eef1ff', textDim: '#9aa6cf', textFaint: '#6c78a3',
        accent: '#6366f1', accent2: '#a5b4fc',
        success: '#34d399', warning: '#fbbf24', danger: '#fb7185',
      },
    },
    {
      id: 'neon',
      name: 'Неон',
      desc: 'Розовый неон и киберпанк',
      swatch: ['#0a0616', '#22103d', '#ec4899', '#22d3ee'],
      colors: {
        bg: '#0a0616', bg2: '#0e081d', sidebar: '#120a24', sidebar2: '#0c0619',
        surface: '#1b1034', surface2: '#281646', surface3: '#37205e',
        border: 'rgba(236, 72, 153, 0.18)', borderStrong: 'rgba(236, 72, 153, 0.38)',
        text: '#fdf0ff', textDim: '#c79ad6', textFaint: '#9468a6',
        accent: '#ec4899', accent2: '#22d3ee',
        success: '#4ade80', warning: '#facc15', danger: '#fb7185',
      },
    },
    {
      id: 'royal',
      name: 'Королевская',
      desc: 'Тёмный сливовый бархат с золотом',
      swatch: ['#0c0812', '#26142e', '#8b5cf6', '#fbbf24'],
      colors: {
        bg: '#0c0812', bg2: '#100a17', sidebar: '#140d1c', sidebar2: '#0d0813',
        surface: '#1e1328', surface2: '#2a1a37', surface3: '#382347',
        border: 'rgba(251, 191, 36, 0.14)', borderStrong: 'rgba(251, 191, 36, 0.32)',
        text: '#fbf3e6', textDim: '#c0ab92', textFaint: '#8f7c67',
        accent: '#8b5cf6', accent2: '#fbbf24',
        success: '#4ade80', warning: '#fbbf24', danger: '#fb7185',
      },
    },
    {
      id: 'oled',
      name: 'OLED',
      desc: 'Абсолютно чёрный с аметистовым светом',
      swatch: ['#000000', '#120a1f', '#a855f7', '#e9d5ff'],
      colors: {
        bg: '#000000', bg2: '#030205', sidebar: '#050308', sidebar2: '#000000',
        surface: '#0c0812', surface2: '#151020', surface3: '#1f1730',
        border: 'rgba(168, 85, 247, 0.18)', borderStrong: 'rgba(168, 85, 247, 0.38)',
        text: '#f7f2ff', textDim: '#a394c2', textFaint: '#6f638a',
        accent: '#a855f7', accent2: '#e9d5ff',
        success: '#4ade80', warning: '#fbbf24', danger: '#fb7185',
      },
    },
    {
      id: 'emerald',
      name: 'Изумруд',
      desc: 'Тёмная зелень и малахит',
      swatch: ['#04100c', '#0c2119', '#10b981', '#6ee7b7'],
      colors: {
        bg: '#04100c', bg2: '#06150f', sidebar: '#071a13', sidebar2: '#04110c',
        surface: '#0c231a', surface2: '#123024', surface3: '#1a4031',
        border: 'rgba(52, 211, 153, 0.15)', borderStrong: 'rgba(52, 211, 153, 0.32)',
        text: '#eafff5', textDim: '#8fc7b1', textFaint: '#5f927f',
        accent: '#10b981', accent2: '#6ee7b7',
        success: '#4ade80', warning: '#fbbf24', danger: '#fb7185',
      },
    },
    {
      id: 'sunset',
      name: 'Закат',
      desc: 'Тёплый розово-янтарный вечер',
      swatch: ['#120814', '#2a1229', '#fb7185', '#fbbf24'],
      colors: {
        bg: '#120814', bg2: '#170a19', sidebar: '#1b0d1e', sidebar2: '#120814',
        surface: '#28132c', surface2: '#361a3a', surface3: '#47244b',
        border: 'rgba(251, 113, 133, 0.17)', borderStrong: 'rgba(251, 113, 133, 0.35)',
        text: '#fff1f2', textDim: '#d3a3ae', textFaint: '#a37b86',
        accent: '#fb7185', accent2: '#fbbf24',
        success: '#4ade80', warning: '#fbbf24', danger: '#f43f5e',
      },
    },
    {
      id: 'light',
      name: 'Светлый аметист',
      desc: 'Лавандовая светлая тема',
      light: true,
      swatch: ['#f3eefb', '#ffffff', '#7c3aed', '#a855f7'],
      colors: {
        bg: '#efe8f9', bg2: '#f6f1fc', sidebar: '#e9e0f8', sidebar2: '#e2d7f5',
        surface: '#ffffff', surface2: '#f3ecfc', surface3: '#e6dbf8',
        border: 'rgba(100, 60, 170, 0.16)', borderStrong: 'rgba(100, 60, 170, 0.32)',
        text: '#2b1a48', textDim: '#6b5a8c', textFaint: '#9a8bb8',
        accent: '#7c3aed', accent2: '#a855f7',
        success: '#16a34a', warning: '#d97706', danger: '#e11d48',
      },
    },
  ];

  const ACCENT_PRESETS = [
    { name: 'Аметист', value: '#a855f7' },
    { name: 'Лаванда', value: '#8b7cf6' },
    { name: 'Индиго', value: '#6366f1' },
    { name: 'Неон', value: '#ec4899' },
    { name: 'Бирюза', value: '#06b6d4' },
    { name: 'Изумруд', value: '#10b981' },
    { name: 'Золото', value: '#f59e0b' },
    { name: 'Закат', value: '#fb7185' },
    { name: 'Лайм', value: '#84cc16' },
    { name: 'Сталь', value: '#64748b' },
  ];

  const FONT_STACKS = {
    inter: "'Inter', 'Noto Sans', system-ui, -apple-system, sans-serif",
    noto: "'Noto Sans', 'Inter', system-ui, sans-serif",
    mono: "'JetBrains Mono', 'DejaVu Sans Mono', ui-monospace, monospace",
  };

  const WS_ICONS = ['sparkles', 'briefcase', 'book', 'gamepad', 'music', 'code', 'palette', 'globe', 'graduation', 'heart', 'home', 'rocket'];
  const WS_COLORS = ['#a855f7', '#6366f1', '#ec4899', '#06b6d4', '#10b981', '#f59e0b', '#fb7185', '#8b5cf6', '#14b8a6', '#f97316'];

  /* ----------------------------- состояние ----------------------------- */

  const DEFAULT_SHORTCUTS = [
    { id: 'sc-1', title: 'Яндекс', url: 'https://ya.ru' },
    { id: 'sc-2', title: 'ВКонтакте', url: 'https://vk.com' },
    { id: 'sc-3', title: 'YouTube', url: 'https://www.youtube.com' },
    { id: 'sc-4', title: 'Википедия', url: 'https://ru.wikipedia.org' },
    { id: 'sc-5', title: 'Хабр', url: 'https://habr.com' },
    { id: 'sc-6', title: 'GitHub', url: 'https://github.com' },
    { id: 'sc-7', title: 'Telegram', url: 'https://web.telegram.org' },
    { id: 'sc-8', title: 'Кинопоиск', url: 'https://www.kinopoisk.ru' },
  ];

  const DEFAULT_SETTINGS = {
    // Внешний вид
    theme: 'amethyst',
    accent: '',
    font: 'inter',
    fontSize: 14,
    radius: 14,
    density: 'comfortable',
    glass: true,
    animations: true,
    // Панель и вкладки
    sidebarPosition: 'left',
    sidebarWidth: 272,
    compactSidebar: false,
    showCloseAlways: false,
    restoreSession: true,
    // Адресная строка и поиск
    searchEngine: 'yandex',
    homepage: 'newtab',
    // Новая вкладка
    newtabBackground: 'cave',
    newtabCustomBg: '',
    newtabDim: 30,
    newtabShowClock: true,
    newtabShowShortcuts: true,
    newtabShowWordmark: true,
    newtabGreeting: 'Добро пожаловать в Аметист',
    // Моды
    mods: {
      neonGlow: false,
      pixelHeadings: false,
      starfield: false,
      square: false,
      thinScrollbars: true,
    },
    customCss: '',
  };

  const DEFAULT_STATE = {
    version: 1,
    settings: DEFAULT_SETTINGS,
    workspaces: [{ id: 'ws-personal', name: 'Личное', icon: 'sparkles', color: '#a855f7' }],
    activeWorkspaceId: 'ws-personal',
    tabs: [],
    activeTabByWorkspace: {},
    bookmarks: [],
    history: [],
    shortcuts: DEFAULT_SHORTCUTS,
    zoomByHost: {},
  };

  function deepMerge(base, extra) {
    if (Array.isArray(base)) return Array.isArray(extra) ? extra : base.slice();
    if (base && typeof base === 'object') {
      const out = {};
      const src = extra && typeof extra === 'object' ? extra : {};
      for (const k of new Set([...Object.keys(base), ...Object.keys(src)])) {
        if (k in base) out[k] = deepMerge(base[k], src[k]);
        else out[k] = src[k];
      }
      return out;
    }
    return extra === undefined ? base : extra;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  const store = {
    state: null,
    _saveTimer: null,
    _loaded: false,

    get settings() { return this.state.settings; },

    async load() {
      let saved = null;
      try {
        saved = await window.amethyst.loadState();
      } catch (err) {
        console.warn('[amethyst] не удалось загрузить состояние', err);
      }

      let state;
      if (saved && typeof saved === 'object') {
        state = {
          version: 1,
          settings: deepMerge(DEFAULT_SETTINGS, saved.settings || {}),
          workspaces: Array.isArray(saved.workspaces) && saved.workspaces.length
            ? saved.workspaces : clone(DEFAULT_STATE.workspaces),
          activeWorkspaceId: saved.activeWorkspaceId || 'ws-personal',
          tabs: Array.isArray(saved.tabs) ? saved.tabs : [],
          activeTabByWorkspace: saved.activeTabByWorkspace && typeof saved.activeTabByWorkspace === 'object'
            ? saved.activeTabByWorkspace : {},
          bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks : [],
          history: Array.isArray(saved.history) ? saved.history : [],
          shortcuts: Array.isArray(saved.shortcuts) ? saved.shortcuts : clone(DEFAULT_SHORTCUTS),
          zoomByHost: saved.zoomByHost && typeof saved.zoomByHost === 'object' ? saved.zoomByHost : {},
        };
      } else {
        const wsId = 'ws-personal';
        const tabId = uid('tab');
        state = clone(DEFAULT_STATE);
        state.tabs = [{
          id: tabId, workspaceId: wsId, url: 'amethyst://newtab', title: 'Новая вкладка',
          favicon: '', pinned: false, type: 'newtab', pair: null,
        }];
        state.activeTabByWorkspace = { [wsId]: tabId };
      }

      this.state = state;
      this._normalize();
      this._loaded = true;
      return state;
    },

    _normalize() {
      const st = this.state;
      // рабочие пространства
      st.workspaces = st.workspaces.filter((w) => w && w.id).map((w) => ({
        id: w.id,
        name: String(w.name || 'Пространство'),
        icon: w.icon || 'sparkles',
        color: w.color || '#a855f7',
      }));
      if (!st.workspaces.length) {
        st.workspaces = clone(DEFAULT_STATE.workspaces);
      }
      if (!st.workspaces.some((w) => w.id === st.activeWorkspaceId)) {
        st.activeWorkspaceId = st.workspaces[0].id;
      }
      const wsIds = new Set(st.workspaces.map((w) => w.id));

      // вкладки
      const seen = new Set();
      st.tabs = st.tabs.filter((t) => t && t.id && !seen.has(t.id) && seen.add(t.id)).map((t) => {
        const tab = {
          id: t.id,
          workspaceId: wsIds.has(t.workspaceId) ? t.workspaceId : st.activeWorkspaceId,
          url: typeof t.url === 'string' && t.url ? t.url : 'amethyst://newtab',
          title: String(t.title || 'Новая вкладка'),
          favicon: typeof t.favicon === 'string' ? t.favicon : '',
          pinned: !!t.pinned,
          type: t.type === 'newtab' || t.url === 'amethyst://newtab' ? 'newtab' : 'web',
          pair: t.pair || null,
        };
        if (tab.type === 'newtab') {
          tab.url = 'amethyst://newtab';
          tab.title = 'Новая вкладка';
          tab.favicon = '';
          tab.pair = null;
        }
        return tab;
      });

      // корректность split-пар
      for (const tab of st.tabs) {
        if (tab.pair) {
          const other = st.tabs.find((t) => t.id === tab.pair);
          if (!other || other.pair !== tab.id || other.workspaceId !== tab.workspaceId || other.type !== 'web') {
            tab.pair = null;
          }
        }
      }

      // активные вкладки пространств
      for (const ws of st.workspaces) {
        const tabs = st.tabs.filter((t) => t.workspaceId === ws.id);
        let activeId = st.activeTabByWorkspace[ws.id];
        let active = tabs.find((t) => t.id === activeId);
        if (!active) {
          active = tabs[0];
          if (active) st.activeTabByWorkspace[ws.id] = active.id;
          else delete st.activeTabByWorkspace[ws.id];
        }
      }

      // закладки
      st.bookmarks = st.bookmarks.filter((b) => b && b.url).map((b) => ({
        id: b.id || uid('bm'),
        title: String(b.title || getHost(b.url) || b.url),
        url: ensureHttp(b.url),
        addedAt: b.addedAt || Date.now(),
      }));

      // история
      st.history = st.history.filter((h) => h && h.url).slice(0, 2500);

      // быстрые ссылки
      st.shortcuts = st.shortcuts.filter((s) => s && s.url).map((s) => ({
        id: s.id || uid('sc'),
        title: String(s.title || getHost(s.url) || 'Сайт'),
        url: ensureHttp(s.url),
      }));

      // настройки: границы значений
      const s = st.settings;
      s.fontSize = clamp(Number(s.fontSize) || 14, 12, 18);
      s.radius = clamp(Number(s.radius) || 14, 0, 24);
      s.sidebarWidth = clamp(Number(s.sidebarWidth) || 272, 220, 380);
      s.newtabDim = clamp(Number(s.newtabDim) || 0, 0, 85);
      if (!THEMES.some((t) => t.id === s.theme)) s.theme = 'amethyst';
      if (!FONT_STACKS[s.font]) s.font = 'inter';
      if (!SEARCH_ENGINES.some((e) => e.id === s.searchEngine)) s.searchEngine = 'yandex';
      if (!['left', 'right'].includes(s.sidebarPosition)) s.sidebarPosition = 'left';
      if (!['comfortable', 'compact'].includes(s.density)) s.density = 'comfortable';
      if (!['cave', 'aurora', 'solid', 'custom'].includes(s.newtabBackground)) s.newtabBackground = 'cave';
      if (s.accent && !/^#[0-9a-fA-F]{6}$/.test(s.accent)) s.accent = '';
    },

    serialize() {
      return JSON.stringify(this.state);
    },

    save() {
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => this.saveNow(false), 350);
    },

    saveNow(sync = true) {
      clearTimeout(this._saveTimer);
      if (!this.state) return;
      const json = this.serialize();
      try {
        if (sync) window.amethyst.saveStateSync(json);
        else window.amethyst.saveState(json);
      } catch (err) {
        console.warn('[amethyst] ошибка сохранения', err);
      }
    },

    resetSettings() {
      const keep = { ...this.state.settings };
      this.state.settings = deepMerge(DEFAULT_SETTINGS, {});
      // сохраняем пользовательские данные, сбрасываем только настройки
      this.applySettings();
      this.save();
      return keep;
    },

    exportSettings() {
      return JSON.stringify({
        app: 'amethyst-browser',
        type: 'settings',
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: this.state.settings,
        shortcuts: this.state.shortcuts,
      }, null, 2);
    },

    importSettings(data) {
      if (!data || typeof data !== 'object') return { ok: false, error: 'Некорректный файл настроек' };
      const incoming = data.settings && typeof data.settings === 'object' ? data.settings : data;
      if (!incoming || typeof incoming !== 'object') return { ok: false, error: 'В файле нет настроек' };
      this.state.settings = deepMerge(DEFAULT_SETTINGS, incoming);
      if (Array.isArray(data.shortcuts)) {
        this.state.shortcuts = data.shortcuts.filter((s) => s && s.url).map((s) => ({
          id: s.id || uid('sc'), title: String(s.title || getHost(s.url)), url: ensureHttp(s.url),
        }));
      }
      this._normalize();
      this.applySettings();
      this.save();
      return { ok: true };
    },

    /* ---------------------- применение настроек ---------------------- */

    theme() {
      return THEMES.find((t) => t.id === this.state.settings.theme) || THEMES[0];
    },

    applyTheme() {
      if (!this.state) return;
      const s = this.state.settings;
      const theme = this.theme();
      const c = { ...theme.colors };
      const custom = !!s.accent;

      if (custom) {
        c.accent = s.accent;
        c.accent2 = lighten(s.accent, 0.32);
      }

      const root = document.documentElement;
      const set = (name, val) => root.style.setProperty(name, val);

      set('--bg', c.bg);
      set('--bg-2', c.bg2);
      set('--sidebar', c.sidebar);
      set('--sidebar-2', c.sidebar2);
      set('--surface', c.surface);
      set('--surface-2', c.surface2);
      set('--surface-3', c.surface3);
      set('--border', c.border);
      set('--border-strong', c.borderStrong);
      set('--text', c.text);
      set('--text-dim', c.textDim);
      set('--text-faint', c.textFaint);
      set('--accent', c.accent);
      set('--accent-2', c.accent2);
      set('--accent-soft', rgba(c.accent, theme.light ? 0.14 : 0.17));
      set('--accent-soft-2', rgba(c.accent, theme.light ? 0.22 : 0.28));
      set('--accent-glow', rgba(c.accent, 0.50));
      set('--accent-contrast', contrastText(c.accent));
      set('--success', c.success);
      set('--warning', c.warning);
      set('--danger', c.danger);
      set('--danger-soft', rgba(c.danger, 0.16));
      set('--shadow', theme.light ? 'rgba(60, 30, 110, 0.18)' : 'rgba(0, 0, 0, 0.55)');
      set('--gradient-accent', `linear-gradient(135deg, ${c.accent}, ${c.accent2})`);

      // производные размеры и шрифты
      const radius = s.mods.square ? 0 : s.radius;
      set('--radius', `${radius}px`);
      set('--radius-sm', `${Math.max(0, Math.round(radius * 0.6))}px`);
      set('--radius-lg', `${Math.round(radius * 1.35)}px`);
      set('--sidebar-w', `${s.sidebarWidth}px`);
      set('--ui-font', `${s.fontSize}px`);
      set('--font', FONT_STACKS[s.font] || FONT_STACKS.inter);
      set('--tab-h', s.density === 'compact' ? '30px' : '38px');
      set('--toolbar-h', s.density === 'compact' ? '46px' : '54px');
      set('--input-h', s.density === 'compact' ? '32px' : '38px');

      document.body.classList.toggle('theme-light', !!theme.light);
      document.body.classList.toggle('sidebar-right', s.sidebarPosition === 'right');
      document.body.classList.toggle('compact', !!s.compactSidebar);
      document.body.classList.toggle('no-anim', !s.animations);
      document.body.classList.toggle('glass', !!s.glass && !theme.light);
      document.body.classList.toggle('mod-neon', !!s.mods.neonGlow);
      document.body.classList.toggle('mod-starfield', !!s.mods.starfield);
      document.body.classList.toggle('mod-pixel', !!s.mods.pixelHeadings);
      document.body.classList.toggle('mod-thin-scroll', !!s.mods.thinScrollbars);
    },

    applyCustomCss() {
      const s = this.state.settings;
      const el = document.getElementById('custom-css');
      if (el) el.textContent = s.customCss || '';
    },

    applySettings() {
      this.applyTheme();
      this.applyCustomCss();
    },
  };

  /* ----------------------------- закладки / история ----------------------------- */

  const data = {
    isBookmarked(url) {
      return store.state.bookmarks.some((b) => b.url === url);
    },
    findBookmark(url) {
      return store.state.bookmarks.find((b) => b.url === url);
    },
    addBookmark({ url, title }) {
      const clean = ensureHttp(url);
      if (!clean || clean === 'amethyst://newtab') return null;
      const existing = store.state.bookmarks.find((b) => b.url === clean);
      if (existing) {
        if (title) existing.title = title;
        store.save();
        return existing;
      }
      const bm = { id: uid('bm'), url: clean, title: title || getHost(clean) || clean, addedAt: Date.now() };
      store.state.bookmarks.unshift(bm);
      store.save();
      return bm;
    },
    toggleBookmark({ url, title }) {
      const clean = ensureHttp(url);
      const idx = store.state.bookmarks.findIndex((b) => b.url === clean);
      if (idx >= 0) {
        store.state.bookmarks.splice(idx, 1);
        store.save();
        return false;
      }
      this.addBookmark({ url: clean, title });
      return true;
    },
    removeBookmark(id) {
      const i = store.state.bookmarks.findIndex((b) => b.id === id);
      if (i >= 0) { store.state.bookmarks.splice(i, 1); store.save(); }
    },
    addHistory({ url, title }) {
      if (!/^https?:/i.test(url)) return;
      const hist = store.state.history;
      const now = Date.now();
      // не дублируем подряд идущие одинаковые адреса
      if (hist[0] && hist[0].url === url && now - hist[0].visitedAt < 5000) {
        hist[0].visitedAt = now;
        if (title) hist[0].title = title;
        store.save();
        return;
      }
      hist.unshift({ id: uid('h'), url, title: title || getHost(url), visitedAt: now });
      if (hist.length > 2500) hist.length = 2500;
      store.save();
    },
    updateLatestHistory(url, title) {
      const hist = store.state.history;
      if (hist[0] && hist[0].url === url && title) {
        hist[0].title = title;
        store.save();
      }
    },
    clearHistory() {
      store.state.history = [];
      store.save();
    },
  };

  /* ----------------------------- DOM-помощники ----------------------------- */

  function toast(message, opts = {}) {
    const root = document.getElementById('toasts');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${opts.type ? 'toast-' + opts.type : ''}`;
    el.innerHTML = `
      ${opts.icon ? `<span class="toast-icon">${opts.icon}</span>` : ''}
      <span class="toast-text">${escapeHtml(message)}</span>
      ${opts.actionLabel ? `<button class="toast-action">${escapeHtml(opts.actionLabel)}</button>` : ''}
    `;
    if (opts.actionLabel && typeof opts.action === 'function') {
      el.querySelector('.toast-action').addEventListener('click', () => {
        opts.action();
        dismiss();
      });
    }
    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      el.classList.add('toast-out');
      setTimeout(() => el.remove(), 260);
    };
    root.appendChild(el);
    // не копим больше 4 уведомлений
    while (root.children.length > 4) root.firstElementChild.remove();
    setTimeout(dismiss, opts.duration || 3200);
  }

  A.util = {
    uid, clamp, escapeHtml, hexToRgb, rgbToHex, mix, lighten, darken, rgba, luminance, contrastText,
    formatBytes, formatClock, formatDateRu, formatDateTime, formatRelative,
    looksLikeUrl, normalizeUrl, ensureHttp, getHost, getOrigin, prettyUrl,
    resolveInput, searchUrl, getEngine, deepMerge, clone, toast,
  };
  A.store = store;
  A.data = data;
  A.THEMES = THEMES;
  A.ACCENT_PRESETS = ACCENT_PRESETS;
  A.SEARCH_ENGINES = SEARCH_ENGINES;
  A.WS_ICONS = WS_ICONS;
  A.WS_COLORS = WS_COLORS;
  A.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
})();
