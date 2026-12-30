/* ==========================================================================
   Аметист — новая вкладка
   ========================================================================== */
'use strict';

(function () {
  const A = window.A;
  const U = A.util;
  const I = A.icon;
  const store = A.store;

  const TIPS = [
    'Нажмите Ctrl+T, чтобы открыть новую вкладку',
    'Ctrl+Shift+T вернёт последнюю закрытую вкладку',
    'Ctrl+B включает компактную панель вкладок',
    'Правый клик по вкладке — закрепить, разделить экран или перенести в другое пространство',
    'Тему, шрифт, фон и моды можно настроить в Настройках (Ctrl+,)',
    'Перетаскивайте вкладки мышью, чтобы менять их порядок',
    'Рабочие пространства переключаются кнопкой над списком вкладок',
    'Ctrl+щелчок по ссылке откроет её в новой вкладке',
  ];

  let tipIndex = Math.floor(Math.random() * TIPS.length);

  function clockHtml() {
    return `<div class="nt-top">
      <div class="nt-clock" id="nt-clock">${U.formatClock()}</div>
      <div class="nt-date" id="nt-date">${U.formatDateRu()}</div>
    </div>`;
  }

  function tileHtml(sc) {
    const host = U.getHost(sc.url) || sc.title;
    const letter = ((sc.title || host || '?').trim().charAt(0) || '?').toUpperCase();
    const hue = A.ui.hashString(host) % 360;
    return `<div class="nt-shortcut" data-id="${U.escapeHtml(sc.id)}" title="${U.escapeHtml(sc.title)} — ${U.escapeHtml(U.prettyUrl(sc.url))}">
      <button class="nt-shortcut-main" data-action="open" tabindex="-1">
        <span class="nt-shortcut-avatar" style="background:linear-gradient(135deg,hsl(${hue} 70% 58%),hsl(${(hue + 45) % 360} 70% 42%))">${U.escapeHtml(letter)}</span>
        <span class="nt-shortcut-title">${U.escapeHtml(sc.title)}</span>
      </button>
      <button class="nt-shortcut-edit" data-action="edit" title="Изменить">${I('edit', 11)}</button>
      <button class="nt-shortcut-del" data-action="del" title="Удалить">${I('x', 12)}</button>
    </div>`;
  }

  function render() {
    const view = document.getElementById('newtab-view');
    if (!view) return;
    const s = store.settings;
    const engine = U.getEngine(s.searchEngine);

    const hasCustom = s.newtabBackground === 'custom' && !!s.newtabCustomBg;
    const onImage = s.newtabBackground === 'cave' || s.newtabBackground === 'aurora' || hasCustom;

    view.classList.add('visible');
    view.classList.toggle('nt-on-image', onImage);

    let bgClass = 'nt-bg';
    let bgStyle = '';
    if (s.newtabBackground === 'cave') {
      bgClass += ' bg-cave';
    } else if (s.newtabBackground === 'aurora') {
      bgClass += ' bg-aurora';
    } else if (hasCustom) {
      bgClass += ' bg-custom';
      bgStyle = ` style="background-image:url('${String(s.newtabCustomBg).replace(/'/g, '%27')}')"`;
    } else {
      bgClass += ' bg-solid';
    }

    const dim = onImage
      ? `<div class="nt-dim" style="opacity:${(Number(s.newtabDim) || 0) / 100}"></div>`
      : '';

    let shortcutsHtml = '';
    if (s.newtabShowShortcuts) {
      const tiles = store.state.shortcuts.map(tileHtml).join('');
      const addTile = store.state.shortcuts.length < 24
        ? `<button class="nt-shortcut nt-shortcut-add" data-action="add" title="Добавить ссылку"><span class="plus-circle">${I('plus', 16)}</span><span>Добавить</span></button>`
        : '';
      shortcutsHtml = `<div class="nt-shortcuts" id="nt-shortcuts">${tiles}${addTile}</div>`;
    }

    view.innerHTML = `
      <div class="${bgClass}"${bgStyle}></div>
      ${dim}
      <div class="nt-content">
        ${s.newtabShowClock ? clockHtml() : '<div class="nt-top nt-top-empty"></div>'}
        <div class="nt-hero">
          <img class="nt-logo" src="assets/logo-crystal.png" alt="Аметист" draggable="false">
          ${s.newtabShowWordmark ? '<img class="nt-wordmark" src="assets/wordmark.png" alt="AS" draggable="false">' : ''}
          <div class="nt-greeting">${U.escapeHtml(s.newtabGreeting || 'Добро пожаловать в Аметист')}</div>
          <form class="nt-search" id="nt-search" autocomplete="off">
            ${I('search', 18)}
            <input id="nt-search-input" type="text" placeholder="Поиск в ${U.escapeHtml(engine.name)} или адрес сайта" spellcheck="false" autocomplete="off" aria-label="Поиск">
            <kbd>Enter</kbd>
          </form>
        </div>
        <div class="nt-bottom">
          ${shortcutsHtml}
          <div class="nt-footer"><b>Аметист</b> · ${U.escapeHtml(TIPS[tipIndex % TIPS.length])}</div>
        </div>
      </div>`;
  }

  function tick() {
    const clock = document.getElementById('nt-clock');
    if (clock) clock.textContent = U.formatClock();
    const date = document.getElementById('nt-date');
    if (date) date.textContent = U.formatDateRu();
  }

  function focusSearch() {
    const view = document.getElementById('newtab-view');
    const input = document.getElementById('nt-search-input');
    if (view && view.classList.contains('visible') && input) {
      try { input.focus({ preventScroll: true }); } catch { input.focus(); }
    }
  }

  function findShortcut(id) {
    return store.state.shortcuts.find((x) => x.id === id);
  }

  async function editShortcut(sc) {
    const res = await A.dialog.open({
      title: 'Изменить ссылку',
      icon: 'edit',
      fields: [
        { name: 'title', label: 'Название', value: sc.title, placeholder: 'Например, Хабр' },
        { name: 'url', label: 'Адрес', value: sc.url, placeholder: 'https://example.ru' },
      ],
      buttons: [
        { label: 'Отмена', value: null, cancel: true, kind: 'ghost' },
        { label: 'Сохранить', value: 'save', kind: 'primary', default: true },
      ],
    });
    if (!res) return;
    if (!res.url) { U.toast('Укажите адрес сайта', { type: 'error' }); return; }
    const url = U.ensureHttp(res.url);
    if (!U.looksLikeUrl(url) && !/^https?:\/\//i.test(url)) { U.toast('Похоже, адрес указан неверно', { type: 'error' }); return; }
    sc.title = res.title || U.getHost(url) || url;
    sc.url = url;
    store.save();
    render();
    U.toast('Ссылка обновлена', { icon: I('circle-check', 16), type: 'success' });
  }

  async function addShortcut() {
    const res = await A.dialog.open({
      title: 'Новая быстрая ссылка',
      icon: 'plus',
      fields: [
        { name: 'title', label: 'Название', value: '', placeholder: 'Например, Хабр' },
        { name: 'url', label: 'Адрес', value: 'https://', placeholder: 'https://example.ru' },
      ],
      buttons: [
        { label: 'Отмена', value: null, cancel: true, kind: 'ghost' },
        { label: 'Добавить', value: 'add', kind: 'primary', default: true },
      ],
    });
    if (!res) return;
    if (!res.url || res.url === 'https://' || res.url === 'http://') { U.toast('Укажите адрес сайта', { type: 'error' }); return; }
    const url = U.ensureHttp(res.url);
    if (!/^https?:\/\//i.test(url) || !U.getHost(url)) { U.toast('Похоже, адрес указан неверно', { type: 'error' }); return; }
    let title = res.title;
    if (!title) {
      // если не указали название — берём домен и делаем первую букву заглавной
      const host = U.getHost(url);
      title = host.charAt(0).toUpperCase() + host.slice(1);
    }
    store.state.shortcuts.push({ id: U.uid('sc'), title, url });
    store.save();
    render();
    U.toast('Ссылка добавлена', { icon: I('circle-check', 16), type: 'success' });
  }

  function removeShortcut(id) {
    const list = store.state.shortcuts;
    const idx = list.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const [removed] = list.splice(idx, 1);
    store.save();
    render();
    U.toast(`Ссылка «${removed.title}» удалена`, {
      icon: I('trash', 16),
      actionLabel: 'Вернуть',
      action: () => {
        if (!store.state.shortcuts.some((x) => x.id === removed.id)) {
          store.state.shortcuts.splice(Math.min(idx, store.state.shortcuts.length), 0, removed);
          store.save();
          render();
        }
      },
    });
  }

  function init() {
    const view = document.getElementById('newtab-view');
    if (!view) return;

    view.addEventListener('submit', (e) => {
      if (e.target && e.target.id === 'nt-search') {
        e.preventDefault();
        const input = view.querySelector('#nt-search-input');
        const q = (input.value || '').trim();
        if (!q) return;
        const url = U.resolveInput(q, store.settings.searchEngine);
        input.value = '';
        if (url) A.actions.navigate(url);
      }
    });

    view.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'add') { addShortcut(); return; }
      const card = btn.closest('.nt-shortcut[data-id]');
      if (!card) return;
      const sc = findShortcut(card.dataset.id);
      if (!sc) return;
      if (action === 'open') {
        A.actions.navigate(sc.url);
      } else if (action === 'edit') {
        editShortcut(sc);
      } else if (action === 'del') {
        removeShortcut(sc.id);
      }
    });

    // клик по пустому месту вокруг поиска фокусирует строку поиска
    view.addEventListener('mousedown', (e) => {
      if (e.target === view || e.target.classList.contains('nt-hero') || e.target.classList.contains('nt-content')) {
        const input = document.getElementById('nt-search-input');
        if (input) {
          setTimeout(() => input.focus(), 0);
        }
      }
    });

    setInterval(tick, 1000);
  }

  A.newtab = { render, tick, focusSearch, init, addShortcut, nextTip: () => { tipIndex += 1; } };
})();
