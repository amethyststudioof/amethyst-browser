/* ==========================================================================
   Аметист — окно настроек (полная кастомизация)
   ========================================================================== */
'use strict';

(function () {
  const A = window.A;
  const U = A.util;
  const I = A.icon;
  const store = A.store;
  const esc = U.escapeHtml;
  const api = window.amethyst;

  const SECTIONS = [
    { id: 'appearance', name: 'Внешний вид', icon: 'palette' },
    { id: 'tabs', name: 'Вкладки и панель', icon: 'layout' },
    { id: 'mods', name: 'Оформление и моды', icon: 'wand' },
    { id: 'newtab', name: 'Новая вкладка', icon: 'home' },
    { id: 'search', name: 'Поиск', icon: 'search' },
    { id: 'data', name: 'Данные и резервные копии', icon: 'database' },
    { id: 'about', name: 'О браузере', icon: 'info' },
  ];

  const ENGINE_STYLE = {
    yandex: { letter: 'Я', color: '#fc3f1d' },
    google: { letter: 'G', color: '#4285f4' },
    duckduckgo: { letter: 'D', color: '#de5833' },
    bing: { letter: 'B', color: '#0a8ea0' },
  };

  function plural(n, forms) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  }

  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }

  function setPath(obj, path, value) {
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  const settings = {
    section: 'appearance',
    appInfo: null,
    el: {},

    init() {
      this.el.overlay = document.getElementById('settings-overlay');
      this.el.nav = document.getElementById('settings-nav');
      this.el.content = document.getElementById('settings-content');
      const closeBtn = document.getElementById('settings-close');
      closeBtn.innerHTML = I('x', 18);
      closeBtn.addEventListener('click', () => this.close());
      this.el.overlay.addEventListener('mousedown', (e) => {
        if (e.target === this.el.overlay) this.close();
      });
      this.el.nav.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-section]');
        if (btn) this.setSection(btn.dataset.section);
      });
      this.el.content.addEventListener('click', (e) => this.onClick(e));
      this.el.content.addEventListener('input', (e) => this.onInput(e));
      this.el.content.addEventListener('change', (e) => this.onChange(e));
      this.renderNav();

      api.appInfo().then((info) => {
        this.appInfo = info;
        if (this.isOpen() && this.section === 'about') this.render();
      }).catch(() => {});
    },

    isOpen() {
      return !!(this.el.overlay && !this.el.overlay.classList.contains('hidden'));
    },

    open(section) {
      const wanted = section || this.section || 'appearance';
      this.section = SECTIONS.some((s) => s.id === wanted) ? wanted : 'appearance';
      this.renderNav();
      this.render();
      this.el.overlay.classList.remove('hidden');
      this.el.overlay.setAttribute('aria-hidden', 'false');
      this.el.content.scrollTop = 0;
    },

    close() {
      if (!this.isOpen()) return;
      this.el.overlay.classList.add('hidden');
      this.el.overlay.setAttribute('aria-hidden', 'true');
    },

    toggle(section) {
      if (this.isOpen()) this.close();
      else this.open(section);
    },

    setSection(id) {
      if (!SECTIONS.some((s) => s.id === id)) return;
      this.section = id;
      this.renderNav();
      this.render();
      this.el.content.scrollTop = 0;
    },

    renderNav() {
      const theme = store.theme();
      this.el.nav.innerHTML = SECTIONS.map((s) => `
        <button class="snav-item ${s.id === this.section ? 'active' : ''}" data-section="${s.id}">
          ${I(s.icon, 18)}<span>${esc(s.name)}</span>
        </button>`).join('') + `
        <div class="snav-spacer"></div>
        <div class="snav-footer">Аметист 1.0 · тема «${esc(theme.name)}»</div>`;
    },

    render() {
      const fn = this[`sec_${this.section}`];
      this.el.content.innerHTML = fn ? fn.call(this) : '';
    },

    changed() {
      store.save();
      A.actions.onSettingsChanged();
    },

    /* ------------------------- обработчики событий ------------------------- */

    onClick(e) {
      const scDel = e.target.closest('[data-sc-del]');
      if (scDel) {
        const id = scDel.dataset.scDel;
        const idx = store.state.shortcuts.findIndex((x) => x.id === id);
        if (idx >= 0) {
          const [removed] = store.state.shortcuts.splice(idx, 1);
          store.save();
          A.actions.refreshNewtab();
          this.render();
          U.toast(`Ссылка «${removed.title}» удалена`, {
            icon: I('trash', 16),
            actionLabel: 'Вернуть',
            action: () => {
              store.state.shortcuts.splice(Math.min(idx, store.state.shortcuts.length), 0, removed);
              store.save();
              A.actions.refreshNewtab();
              if (this.isOpen() && this.section === 'newtab') this.render();
            },
          });
        }
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        this.handleAction(actionEl.dataset.action, actionEl);
        return;
      }

      const setEl = e.target.closest('[data-set]');
      if (setEl) {
        const path = setEl.dataset.set;
        const value = setEl.dataset.value ?? '';
        setPath(store.settings, path, value);
        const group = setEl.closest('.theme-grid, .engine-grid, .swatches, .segmented');
        if (group) {
          group.querySelectorAll(`[data-set="${path}"]`).forEach((b) => b.classList.toggle('active', b === setEl));
        }
        if (path === 'accent') {
          const custom = this.el.content.querySelector('.swatch-custom');
          if (custom) custom.style.background = '';
        }
        if (this.el.content.querySelector('.segmented') && setEl.closest('.segmented') && path === 'sidebarPosition') {
          // мгновенная визуальная проверка положения панели уже применена через changed()
        }
        this.changed();
        if (path === 'theme') {
          this.renderNav();
          // активный цвет темы мог измениться — обновляем нав-футер и превью не требуется
        }
        return;
      }

      const toggleEl = e.target.closest('[data-toggle]');
      if (toggleEl) {
        const path = toggleEl.dataset.toggle;
        const cur = !!getPath(store.settings, path);
        const next = !cur;
        setPath(store.settings, path, next);
        toggleEl.classList.toggle('on', next);
        toggleEl.setAttribute('aria-checked', String(next));
        const modCard = toggleEl.closest('.mod-card');
        if (modCard) modCard.classList.toggle('on', next);
        this.changed();
      }
    },

    onInput(e) {
      const t = e.target;

      if (t.matches('[data-range]')) {
        const path = t.dataset.range;
        const value = Number(t.value);
        const min = Number(t.min);
        const max = Number(t.max);
        setPath(store.settings, path, value);
        const pct = ((value - min) / (max - min)) * 100;
        t.style.setProperty('--fill', `${pct}%`);
        const valEl = this.el.content.querySelector(`[data-range-val="${path}"]`);
        if (valEl) valEl.textContent = `${value}${t.dataset.unit || ''}`;
        this.changed();
        return;
      }

      if (t.matches('[data-text]')) {
        const path = t.dataset.text;
        setPath(store.settings, path, t.value);
        this.changed();
        return;
      }

      if (t.matches('[data-color]')) {
        const path = t.dataset.color;
        const value = t.value;
        setPath(store.settings, path, value);
        const custom = t.closest('.swatch-custom');
        const swatches = t.closest('.swatches');
        if (swatches) {
          swatches.querySelectorAll('.swatch').forEach((b) => b.classList.remove('active'));
          swatches.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
        }
        if (custom) {
          custom.style.background = value;
          custom.classList.add('active');
        }
        this.changed();
        return;
      }

      if (t.matches('[data-css]')) {
        store.settings.customCss = t.value;
        store.applyCustomCss();
        store.save();
        const status = document.getElementById('css-status');
        if (status) status.textContent = t.value.trim() ? 'Стили применены ✓' : 'Пока пусто';
        return;
      }

      if (t.matches('[data-sc-field]')) {
        const row = t.closest('[data-sc-id]');
        if (!row) return;
        const sc = store.state.shortcuts.find((x) => x.id === row.dataset.scId);
        if (!sc) return;
        const field = t.dataset.scField;
        sc[field] = t.value;
        store.save();
        A.actions.refreshNewtab();
      }
    },

    onChange(e) {
      const t = e.target;
      if (t.matches('[data-sc-field="url"]')) {
        const row = t.closest('[data-sc-id]');
        const sc = row && store.state.shortcuts.find((x) => x.id === row.dataset.scId);
        if (!sc) return;
        if (t.value.trim()) {
          sc.url = U.ensureHttp(t.value.trim());
          t.value = sc.url;
        } else {
          sc.url = '';
        }
        store.save();
        A.actions.refreshNewtab();
        return;
      }
      if (t.matches('[data-text="homepage"]')) {
        if (t.value.trim()) {
          const url = U.ensureHttp(t.value.trim());
          store.settings.homepage = url;
          t.value = url;
          this.changed();
        }
      }
      if (t.matches('[data-sc-field="title"]')) {
        const row = t.closest('[data-sc-id]');
        const sc = row && store.state.shortcuts.find((x) => x.id === row.dataset.scId);
        if (sc && !t.value.trim()) {
          sc.title = U.getHost(sc.url) || sc.title;
          t.value = sc.title;
          store.save();
          A.actions.refreshNewtab();
        }
      }
    },

    async handleAction(action, el) {
      const s = store.settings;

      if (action === 'manage-workspaces') {
        A.actions.openWorkspacesDialog();
        return;
      }

      if (action === 'set-homepage') {
        const value = el.dataset.value;
        if (value === 'newtab') s.homepage = 'newtab';
        else if (!s.homepage || s.homepage === 'newtab') s.homepage = 'https://ya.ru';
        this.changed();
        this.render();
        return;
      }

      if (action === 'reset-css') {
        s.customCss = '';
        store.applyCustomCss();
        store.save();
        this.render();
        U.toast('Свой CSS сброшен', { icon: I('rotate-ccw', 16) });
        return;
      }

      if (action === 'pick-bg') {
        const res = await api.pickImage();
        if (!res) return;
        if (res.error) { U.toast(res.error, { type: 'error', icon: I('alert', 16) }); return; }
        s.newtabCustomBg = res.dataUrl;
        s.newtabBackground = 'custom';
        this.changed();
        this.render();
        U.toast(`Фон установлен: ${res.name}`, { icon: I('circle-check', 16), type: 'success' });
        return;
      }

      if (action === 'clear-bg') {
        s.newtabCustomBg = '';
        if (s.newtabBackground === 'custom') s.newtabBackground = 'solid';
        this.changed();
        this.render();
        return;
      }

      if (action === 'add-shortcut') {
        await A.newtab.addShortcut();
        if (this.isOpen() && this.section === 'newtab') this.render();
        return;
      }

      if (action === 'export') {
        const res = await api.exportSettings(store.exportSettings());
        if (res && res.ok) U.toast(`Настройки сохранены: ${res.path}`, { icon: I('circle-check', 16), type: 'success', duration: 5000 });
        else if (res && res.error) U.toast(`Не удалось сохранить: ${res.error}`, { type: 'error', icon: I('alert', 16) });
        return;
      }

      if (action === 'import') {
        const res = await api.importSettings();
        if (!res || !res.ok) {
          if (res && res.error) U.toast(res.error, { type: 'error', icon: I('alert', 16) });
          return;
        }
        const r = store.importSettings(res.data);
        if (!r.ok) { U.toast(r.error || 'Не удалось импортировать настройки', { type: 'error', icon: I('alert', 16) }); return; }
        A.actions.onSettingsChanged();
        this.renderNav();
        this.render();
        U.toast('Настройки импортированы и применены', { icon: I('circle-check', 16), type: 'success' });
        return;
      }

      if (action === 'clear-history') {
        const ok = await A.dialog.confirm({
          title: 'Очистить историю?',
          message: 'Все записи о посещённых страницах будут удалены. Закладки и настройки останутся на месте.',
          confirmLabel: 'Очистить',
          danger: true,
        });
        if (!ok) return;
        A.data.clearHistory();
        this.render();
        U.toast('История очищена', { icon: I('trash', 16) });
        return;
      }

      if (action === 'clear-cache') {
        const res = await api.clearCache();
        if (res && res.ok) U.toast('Кэш очищен', { icon: I('circle-check', 16), type: 'success' });
        else U.toast('Не удалось очистить кэш', { type: 'error', icon: I('alert', 16) });
        return;
      }

      if (action === 'clear-storage') {
        const ok = await A.dialog.confirm({
          title: 'Удалить куки и данные сайтов?',
          message: 'Будут удалены <b>куки, локальное хранилище и данные сайтов</b>. Возможно, придётся заново войти в аккаунты. История и закладки не пострадают.',
          confirmLabel: 'Удалить данные',
          danger: true,
        });
        if (!ok) return;
        const res = await api.clearStorage();
        if (res && res.ok) U.toast('Данные сайтов удалены', { icon: I('circle-check', 16), type: 'success' });
        else U.toast('Не удалось удалить данные', { type: 'error', icon: I('alert', 16) });
        return;
      }

      if (action === 'reset-settings') {
        const ok = await A.dialog.confirm({
          title: 'Сбросить все настройки?',
          message: 'Темы, шрифты, моды, фон новой вкладки и быстрые ссылки вернутся к значениям по умолчанию. Вкладки, закладки и история останутся на месте.',
          confirmLabel: 'Сбросить настройки',
          danger: true,
        });
        if (!ok) return;
        store.resetSettings();
        A.actions.onSettingsChanged();
        this.renderNav();
        this.render();
        U.toast('Настройки сброшены к стандартным', { icon: I('rotate-ccw', 16), type: 'success' });
      }
    },

    /* ------------------------- строители элементов ------------------------- */

    themeCard(t) {
      const c = t.colors;
      const active = store.settings.theme === t.id;
      return `<button class="theme-card ${active ? 'active' : ''}" data-set="theme" data-value="${t.id}">
        <span class="theme-preview" style="background:${c.bg}">
          <span class="tp-side" style="background:${c.sidebar}">
            <span class="tp-logo" style="background:linear-gradient(135deg,${c.accent},${c.accent2})"></span>
            <span class="tp-line w70" style="background:${c.textDim}"></span>
            <span class="tp-line w50" style="background:${c.textFaint}"></span>
            <span class="tp-pill" style="background:${c.accent};opacity:.55"></span>
            <span class="tp-line w70" style="background:${c.textFaint};opacity:.45"></span>
          </span>
          <span class="tp-main">
            <span class="tp-bar" style="background:${c.surface}"></span>
            <span class="tp-content" style="background:${c.bg2}">
              <span class="tp-accent" style="background:${c.accent}"></span>
              <span class="tp-accent2" style="background:${c.accent2}"></span>
            </span>
          </span>
        </span>
        <span class="t-name">${esc(t.name)}</span>
        <span class="t-desc">${esc(t.desc)}</span>
        <span class="t-check">${I('check', 13)}</span>
      </button>`;
    },

    segRow(o) {
      return `<div class="setting-row">
        <div class="setting-info">
          <div class="setting-name">${o.label}</div>
          ${o.desc ? `<div class="setting-desc">${o.desc}</div>` : ''}
        </div>
        <div class="setting-control">
          <div class="segmented">
            ${o.options.map((opt) => `<button class="${opt.value === o.value ? 'active' : ''}" data-set="${o.path}" data-value="${esc(String(opt.value))}">${opt.icon ? I(opt.icon, 15) : ''}${esc(opt.label)}</button>`).join('')}
          </div>
        </div>
      </div>`;
    },

    toggleRow(o) {
      return `<div class="setting-row">
        <div class="setting-info">
          <div class="setting-name">${o.label}</div>
          ${o.desc ? `<div class="setting-desc">${o.desc}</div>` : ''}
        </div>
        <div class="setting-control">
          <button class="switch ${o.value ? 'on' : ''}" data-toggle="${o.path}" role="switch" aria-checked="${o.value ? 'true' : 'false'}" aria-label="${esc(o.label)}"></button>
        </div>
      </div>`;
    },

    rangeRow(o) {
      const pct = ((o.value - o.min) / (o.max - o.min)) * 100;
      const unit = o.unit || '';
      return `<div class="setting-row">
        <div class="setting-info">
          <div class="setting-name">${o.label}</div>
          ${o.desc ? `<div class="setting-desc">${o.desc}</div>` : ''}
        </div>
        <div class="setting-control">
          <div class="range-wrap">
            <input type="range" data-range="${o.path}" data-unit="${unit}" min="${o.min}" max="${o.max}" step="${o.step || 1}" value="${o.value}" style="--fill:${pct}%" aria-label="${esc(o.label)}">
            <span class="range-val" data-range-val="${o.path}">${o.value}${unit}</span>
          </div>
        </div>
      </div>`;
    },

    /* ------------------------- раздел: внешний вид ------------------------- */

    sec_appearance() {
      const s = store.settings;
      const theme = store.theme();
      return `
        <h2 class="sec-title">Внешний вид</h2>
        <p class="sec-sub">Тема, акцентный цвет, шрифт и форма элементов. Всё применяется сразу и сохраняется автоматически.</p>

        <div class="card pad">
          <div class="card-head">Тема оформления <span class="badge-soft">${A.THEMES.length} тем</span></div>
          <div class="theme-grid" style="padding-bottom:4px">${A.THEMES.map((t) => this.themeCard(t)).join('')}</div>
        </div>

        <div class="card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Акцентный цвет</div>
              <div class="setting-desc">Перекрашивает активные элементы, кнопки и подсветку. Работает поверх любой темы.</div>
            </div>
            <div class="setting-control">
              <div class="swatches">
                <button class="chip ${!s.accent ? 'active' : ''}" data-set="accent" data-value="">Как в теме</button>
                ${A.ACCENT_PRESETS.map((p) => `<button class="swatch ${s.accent === p.value ? 'active' : ''}" data-set="accent" data-value="${p.value}" title="${esc(p.name)}" style="background:${p.value}"></button>`).join('')}
                <label class="swatch swatch-custom ${s.accent && !A.ACCENT_PRESETS.some((p) => p.value === s.accent) ? 'active' : ''}" title="Свой цвет" ${s.accent ? `style="background:${s.accent}"` : ''}>
                  ${I('pipette', 13)}
                  <input type="color" data-color="accent" value="${s.accent || theme.colors.accent}" aria-label="Свой акцентный цвет">
                </label>
              </div>
            </div>
          </div>
          ${this.segRow({
            path: 'font', label: 'Шрифт интерфейса', desc: 'Inter — современный и нейтральный, Noto Sans — системный, моноширинный — для любителей терминалов.',
            value: s.font,
            options: [
              { value: 'inter', label: 'Inter', icon: 'type' },
              { value: 'noto', label: 'Noto Sans', icon: 'type' },
              { value: 'mono', label: 'Моно', icon: 'code' },
            ],
          })}
          ${this.rangeRow({ path: 'fontSize', label: 'Размер шрифта интерфейса', desc: 'Влияет на весь интерфейс браузера, кроме содержимого страниц.', min: 12, max: 18, step: 1, value: s.fontSize, unit: ' px' })}
          ${this.rangeRow({ path: 'radius', label: 'Скругление углов', desc: 'От строгих прямых углов до мягких «пузырьковых» панелей.', min: 0, max: 24, step: 1, value: s.radius, unit: ' px' })}
          ${this.segRow({
            path: 'density', label: 'Плотность интерфейса', desc: 'Комфортная — просторные вкладки и панели, компактная — больше контента на экране.',
            value: s.density,
            options: [
              { value: 'comfortable', label: 'Комфортная' },
              { value: 'compact', label: 'Компактная' },
            ],
          })}
          ${this.toggleRow({ path: 'glass', label: 'Стеклянные панели', desc: 'Полупрозрачные панели с размытием фона: меню, настройки, панель загрузок и подсказки адресной строки.', value: s.glass })}
          ${this.toggleRow({ path: 'animations', label: 'Анимации интерфейса', desc: 'Плавные переходы, раскрытие панелей и появление окон. Отключите для максимальной отзывчивости.', value: s.animations })}
        </div>`;
    },

    /* ------------------------- раздел: вкладки и панель ------------------------- */

    sec_tabs() {
      const s = store.settings;
      const st = store.state;
      const ws = st.workspaces;
      return `
        <h2 class="sec-title">Вкладки и панель</h2>
        <p class="sec-sub">Вертикальная панель вкладок в духе Zen: рабочие пространства, закреплённые вкладки, компактный режим и разделённый экран.</p>

        <div class="card">
          ${this.segRow({
            path: 'sidebarPosition', label: 'Положение панели', desc: 'Слева или справа от страницы.',
            value: s.sidebarPosition,
            options: [
              { value: 'left', label: 'Слева', icon: 'panel-left' },
              { value: 'right', label: 'Справа', icon: 'panel-right' },
            ],
          })}
          ${this.rangeRow({ path: 'sidebarWidth', label: 'Ширина панели', desc: 'Ширину также можно менять, потянув за её границу мышью.', min: 220, max: 380, step: 2, value: s.sidebarWidth, unit: ' px' })}
          ${this.toggleRow({ path: 'compactSidebar', label: 'Компактный режим', desc: 'Панель сворачивается в узкую полосу с иконками и плавно раскрывается при наведении. Переключение — Ctrl+B.', value: s.compactSidebar })}
          ${this.toggleRow({ path: 'showCloseAlways', label: 'Всегда показывать кнопку закрытия', desc: 'Крестик на вкладках виден постоянно, а не только при наведении или на активной вкладке.', value: s.showCloseAlways })}
          ${this.toggleRow({ path: 'restoreSession', label: 'Восстанавливать сессию при запуске', desc: 'При следующем запуске откроются вкладки, рабочие пространства, тема и настройки.', value: s.restoreSession })}
        </div>

        <div class="card pad">
          <div class="card-head">Рабочие пространства <span class="badge-soft">${ws.length}</span></div>
          <p class="card-desc">Каждое пространство — отдельный набор вкладок со своим названием, иконкой и цветом. Переключайтесь между ними кнопкой над списком вкладок или через меню.</p>
          <div class="ws-list">
            ${ws.map((w) => {
              const count = st.tabs.filter((t) => t.workspaceId === w.id).length;
              return `<div class="ws-item ${w.id === st.activeWorkspaceId ? 'active' : ''}">
                <span class="workspace-icon" style="background:${w.color}">${I(w.icon, 14)}</span>
                <span class="ws-name">${esc(w.name)}</span>
                ${w.id === st.activeWorkspaceId ? '<span class="ws-active-mark">активно</span>' : ''}
                <span class="ws-count">${count} ${plural(count, ['вкладка', 'вкладки', 'вкладок'])}</span>
              </div>`;
            }).join('')}
          </div>
          <div style="margin-top:12px">
            <button class="btn" data-action="manage-workspaces">${I('edit', 15)} Настроить пространства</button>
          </div>
        </div>`;
    },

    /* ------------------------- раздел: оформление и моды ------------------------- */

    sec_mods() {
      const s = store.settings;
      const mods = [
        { key: 'neonGlow', icon: 'sun', name: 'Неоновое свечение', desc: 'Мягкое аметистовое свечение активной вкладки, адресной строки и поиска' },
        { key: 'pixelHeadings', icon: 'type', name: 'Пиксельные заголовки', desc: 'Бренд, заголовки, часы и диалоги — пиксельным шрифтом Handjet в духе логотипа' },
        { key: 'starfield', icon: 'sparkles', name: 'Звёздное небо', desc: 'Пиксельные звёзды, медленно плывущие по панели вкладок и фону' },
        { key: 'square', icon: 'square', name: 'Квадратные углы', desc: 'Полностью убирает скругления — строгий ретро-интерфейс' },
        { key: 'thinScrollbars', icon: 'sliders', name: 'Тонкие полосы прокрутки', desc: 'Аккуратные скроллбары шириной 6 пикселей' },
      ];
      return `
        <h2 class="sec-title">Оформление и моды</h2>
        <p class="sec-sub">Готовые модификации интерфейса и собственный CSS — как моды Zen, только уже встроенные.</p>

        <div class="mod-list">
          ${mods.map((m) => {
            const on = !!s.mods[m.key];
            return `<button class="mod-card ${on ? 'on' : ''}" data-toggle="mods.${m.key}">
              <span class="mod-icon">${I(m.icon, 19)}</span>
              <span class="mod-info">
                <span class="mod-name">${m.name}</span>
                <span class="mod-desc">${m.desc}</span>
              </span>
              <span class="switch ${on ? 'on' : ''}"></span>
            </button>`;
          }).join('')}
        </div>

        <div class="card pad">
          <div class="card-head">Свой CSS <span class="badge-soft">для продвинутых</span></div>
          <p class="card-desc">Стили применяются прямо к интерфейсу браузера. Примеры: <code>#sidebar { background: #150a26; }</code>, <code>.tab-item.active { border-radius: 4px; }</code>, <code>#omnibox { border-radius: 10px; }</code>. Изменения видны сразу.</p>
          <textarea class="code-input" data-css spellcheck="false" placeholder="/* Ваш CSS здесь */">${esc(s.customCss)}</textarea>
          <div class="row-gap">
            <button class="btn sm" data-action="reset-css">${I('rotate-ccw', 14)} Сбросить CSS</button>
            <span class="hint" id="css-status">${s.customCss.trim() ? 'Стили применены ✓' : 'Пока пусто'}</span>
          </div>
        </div>`;
    },

    /* ------------------------- раздел: новая вкладка ------------------------- */

    bgOption(id, name, desc, active, thumbClass, thumbStyle, extraInner = '') {
      return `<button class="bg-option ${active ? 'active' : ''}" data-set="newtabBackground" data-value="${id}">
        <span class="bg-thumb ${thumbClass}" ${thumbStyle ? `style="${thumbStyle}"` : ''}>${extraInner}<span class="thumb-badge">${I('check', 12)}</span></span>
        <span class="bg-name">${name}</span>
        <span class="bg-desc">${desc}</span>
      </button>`;
    },

    sec_newtab() {
      const s = store.settings;
      const hasCustom = !!s.newtabCustomBg;
      const onImage = s.newtabBackground === 'cave' || s.newtabBackground === 'aurora' || (s.newtabBackground === 'custom' && hasCustom);
      const customThumbStyle = hasCustom ? `background-image:url('${String(s.newtabCustomBg).replace(/'/g, '%27')}')` : '';
      return `
        <h2 class="sec-title">Новая вкладка</h2>
        <p class="sec-sub">Оформление стартовой страницы: фон, часы, приветствие и быстрые ссылки. Всё выглядит по-аметистовому.</p>

        <div class="card pad">
          <div class="card-head">Фон</div>
          <div class="bg-grid">
            ${this.bgOption('cave', 'Пещера аметиста', 'Пиксельный арт в стиле логотипа', s.newtabBackground === 'cave', 'cave', '', '')}
            ${this.bgOption('aurora', 'Сияние', 'Переливающееся фиолетово-розовое свечение', s.newtabBackground === 'aurora', 'aurora', '', '')}
            ${this.bgOption('solid', 'Однотонный', 'Цвет текущей темы без картинки', s.newtabBackground === 'solid', 'solid', '', '')}
            ${this.bgOption('custom', 'Свой фон', hasCustom ? 'Ваше изображение' : 'Загрузите свою картинку', s.newtabBackground === 'custom', 'custom' + (hasCustom ? ' has-image' : ''), customThumbStyle, hasCustom ? '' : I('upload', 22))}
          </div>
          ${s.newtabBackground === 'custom' ? `
            <div class="row-gap">
              <button class="btn sm" data-action="pick-bg">${I('image', 14)} ${hasCustom ? 'Заменить изображение…' : 'Выбрать изображение…'}</button>
              ${hasCustom ? `<button class="btn sm ghost" data-action="clear-bg">${I('trash', 14)} Убрать</button>` : '<span class="hint">PNG, JPG, WebP, GIF до 12 МБ</span>'}
            </div>` : ''}
        </div>

        <div class="card">
          ${onImage ? this.rangeRow({ path: 'newtabDim', label: 'Затемнение фона', desc: 'Помогает тексту и поиску оставаться читаемыми на ярких картинках.', min: 0, max: 85, step: 5, value: s.newtabDim, unit: '%' }) : ''}
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Приветствие</div>
              <div class="setting-desc">Текст под логотипом на новой вкладке.</div>
            </div>
            <div class="setting-control">
              <input class="text-input" data-text="newtabGreeting" type="text" value="${esc(s.newtabGreeting)}" placeholder="Добро пожаловать в Аметист" maxlength="80" style="width:300px">
            </div>
          </div>
          ${this.toggleRow({ path: 'newtabShowClock', label: 'Часы и дата', desc: 'Крупные пиксельные часы в стиле Handjet и текущая дата.', value: s.newtabShowClock })}
          ${this.toggleRow({ path: 'newtabShowWordmark', label: 'Пиксельная надпись AS', desc: 'Фирменный логотип-слово из двух пиксельных букв под кристаллом.', value: s.newtabShowWordmark })}
          ${this.toggleRow({ path: 'newtabShowShortcuts', label: 'Быстрые ссылки', desc: 'Плитки любимых сайтов под поисковой строкой.', value: s.newtabShowShortcuts })}
        </div>

        <div class="card pad">
          <div class="card-head">Быстрые ссылки <button class="btn sm" data-action="add-shortcut">${I('plus', 14)} Добавить</button></div>
          ${store.state.shortcuts.length ? `<div class="shortcut-list">
            ${store.state.shortcuts.map((sc, i) => `
              <div class="shortcut-row" data-sc-id="${esc(sc.id)}">
                <span class="sc-num">${i + 1}</span>
                ${A.ui.avatar(sc.url, sc.title, 24)}
                <input class="text-input sc-title-in" data-sc-field="title" type="text" value="${esc(sc.title)}" placeholder="Название" maxlength="40" aria-label="Название">
                <input class="text-input sc-url-in" data-sc-field="url" type="text" value="${esc(sc.url)}" placeholder="https://example.ru" spellcheck="false" aria-label="Адрес">
                <button class="icon-btn sm" data-sc-del="${esc(sc.id)}" title="Удалить ссылку">${I('trash', 15)}</button>
              </div>`).join('')}
          </div>` : '<p class="card-desc" style="margin-bottom:12px">Ссылок пока нет. Нажмите «Добавить», чтобы создать первую.</p>'}
          <p class="hint">Эти же ссылки можно добавлять, изменять и удалять прямо на новой вкладке.</p>
        </div>`;
    },

    /* ------------------------- раздел: поиск ------------------------- */

    sec_search() {
      const s = store.settings;
      const customHome = s.homepage && s.homepage !== 'newtab';
      return `
        <h2 class="sec-title">Поиск и домашняя страница</h2>
        <p class="sec-sub">Поисковая система используется в адресной строке, на новой вкладке и в контекстном меню.</p>

        <div class="card pad">
          <div class="card-head">Поисковая система</div>
          <div class="engine-grid">
            ${A.SEARCH_ENGINES.map((e) => {
              const st = ENGINE_STYLE[e.id] || { letter: e.name.charAt(0), color: '#7c3aed' };
              const active = s.searchEngine === e.id;
              return `<button class="engine-card ${active ? 'active' : ''}" data-set="searchEngine" data-value="${e.id}">
                <span class="engine-logo" style="background:${st.color}">${st.letter}</span>
                <span class="engine-name">${esc(e.name)}</span>
                <span class="engine-dot">${active ? I('check', 12) : ''}</span>
              </button>`;
            }).join('')}
          </div>
          <p class="hint">Запросы, не похожие на адрес сайта, отправляются в выбранную систему. Адреса вида <code>site.ru</code> открываются напрямую.</p>
        </div>

        <div class="card pad">
          <div class="card-head">Домашняя страница</div>
          <p class="card-desc">Открывается при клике на логотип «Аметист» в панели вкладок.</p>
          <div class="segmented" style="margin-bottom:12px">
            <button class="${!customHome ? 'active' : ''}" data-action="set-homepage" data-value="newtab">${I('home', 15)} Новая вкладка</button>
            <button class="${customHome ? 'active' : ''}" data-action="set-homepage" data-value="custom">${I('link', 15)} Свой адрес</button>
          </div>
          ${customHome ? `
            <div class="field">
              <input class="text-input w-full" data-text="homepage" type="text" value="${esc(s.homepage)}" placeholder="https://example.ru" spellcheck="false" aria-label="Адрес домашней страницы">
            </div>
            <p class="hint">Например: <code>https://ya.ru</code> или <code>https://habr.com</code></p>` : '<p class="hint">Клик по логотипу откроет новую вкладку Аметиста.</p>'}
        </div>`;
    },

    /* ------------------------- раздел: данные ------------------------- */

    sec_data() {
      const st = store.state;
      return `
        <h2 class="sec-title">Данные и резервные копии</h2>
        <p class="sec-sub">Экспортируйте настройки, чтобы перенести любимую тему и моды на другой компьютер, или очистите накопленные данные.</p>

        <div class="card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Экспорт настроек</div>
              <div class="setting-desc">Сохранит темы, моды, оформление новой вкладки и быстрые ссылки в JSON-файл.</div>
            </div>
            <div class="setting-control"><button class="btn" data-action="export">${I('download', 15)} Экспортировать</button></div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Импорт настроек</div>
              <div class="setting-desc">Загрузит настройки из ранее сохранённого файла и сразу применит их.</div>
            </div>
            <div class="setting-control"><button class="btn" data-action="import">${I('upload', 15)} Импортировать</button></div>
          </div>
        </div>

        <div class="card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">История просмотров</div>
              <div class="setting-desc">Сейчас сохранено: ${st.history.length} ${plural(st.history.length, ['запись', 'записи', 'записей'])}. Закладки: ${st.bookmarks.length}.</div>
            </div>
            <div class="setting-control"><button class="btn" data-action="clear-history" ${st.history.length ? '' : 'disabled'}>${I('trash', 15)} Очистить историю</button></div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Кэш страниц</div>
              <div class="setting-desc">Временные файлы сайтов. Очистка освобождает место, сайты загрузятся заново.</div>
            </div>
            <div class="setting-control"><button class="btn" data-action="clear-cache">${I('rotate-ccw', 15)} Очистить кэш</button></div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Куки и данные сайтов</div>
              <div class="setting-desc">Удалит куки, локальное хранилище и сервис-воркеры. Возможно, придётся заново войти в аккаунты.</div>
            </div>
            <div class="setting-control"><button class="btn danger" data-action="clear-storage">${I('trash', 15)} Удалить данные</button></div>
          </div>
        </div>

        <div class="card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-name">Сброс настроек</div>
              <div class="setting-desc">Вернёт тему, шрифты, моды, фон новой вкладки и быстрые ссылки к значениям по умолчанию. Вкладки и закладки останутся.</div>
            </div>
            <div class="setting-control"><button class="btn danger" data-action="reset-settings">${I('rotate-ccw', 15)} Сбросить настройки</button></div>
          </div>
        </div>`;
    },

    /* ------------------------- раздел: о браузере ------------------------- */

    sec_about() {
      const info = this.appInfo;
      const keys = [
        ['Новая вкладка', ['Ctrl', 'T']],
        ['Закрыть вкладку', ['Ctrl', 'W']],
        ['Вернуть закрытую вкладку', ['Ctrl', 'Shift', 'T']],
        ['Адресная строка', ['Ctrl', 'L']],
        ['Поиск по странице', ['Ctrl', 'F']],
        ['Обновить страницу', ['Ctrl', 'R'], ['F5']],
        ['Добавить в закладки', ['Ctrl', 'D']],
        ['Компактная панель', ['Ctrl', 'B']],
        ['История', ['Ctrl', 'H']],
        ['Загрузки', ['Ctrl', 'J']],
        ['Закладки', ['Ctrl', 'Shift', 'O']],
        ['Настройки', ['Ctrl', ',']],
        ['Следующая / предыдущая вкладка', ['Ctrl', 'Tab']],
        ['Вкладка по номеру', ['Ctrl', '1…9']],
        ['Масштаб страницы', ['Ctrl', '+ / − / 0']],
        ['Назад / вперёд', ['Alt', '← / →']],
        ['Инструменты разработчика', ['Ctrl', 'Shift', 'I']],
        ['Печать', ['Ctrl', 'P']],
        ['Полный экран', ['F11']],
        ['Разделить экран', ['ПКМ по вкладке']],
      ];
      return `
        <div class="about-hero">
          <div class="about-logos">
            <img class="about-crystal" src="assets/logo-crystal.png" alt="Аметист">
            <img class="about-wordmark" src="assets/wordmark.png" alt="AS">
          </div>
          <h2>Аметист</h2>
          <p>Тёмный фиолетовый браузер в духе Zen: вертикальные вкладки, рабочие пространства, разделённый экран, моды и полная кастомизация. Полностью на русском языке.</p>
          <div class="about-badges">
            <span class="about-badge">Аметист ${esc(info ? info.appVersion : '1.0.0')}</span>
            <span class="about-badge">Chromium ${esc(info ? info.chrome : '—')}</span>
            <span class="about-badge">Electron ${esc(info ? info.electron : '—')}</span>
            <span class="about-badge">${info && info.platform === 'linux' ? 'Linux' : esc(info ? info.platform : '—')} · ${esc(info ? info.arch : '—')}</span>
          </div>
        </div>

        <div class="card pad">
          <div class="card-head">Горячие клавиши</div>
          <div class="keys-grid">
            ${keys.map(([name, ...combos]) => `<div class="key-row">
              <span class="k-name">${name}</span>
              <span class="k-keys">${combos.map((c) => `<kbd>${c.join('</kbd> + <kbd>')}</kbd>`).join(' <span style="color:var(--text-faint)">/</span> ')}</span>
            </div>`).join('')}
          </div>
        </div>

        <div class="card pad">
          <div class="card-head">Где хранятся данные</div>
          <code class="path-box">${esc(info ? info.userData : '…')}</code>
          <code class="path-box" style="margin-bottom:0">Загрузки: ${esc(info ? info.downloads : '…')}</code>
        </div>`;
    },
  };

  A.settings = settings;
})();
