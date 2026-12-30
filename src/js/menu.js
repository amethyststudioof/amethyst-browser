/* ==========================================================================
   Аметист — контекстные меню и всплывающие списки
   ========================================================================== */
'use strict';

(function () {
  const A = window.A;
  const U = A.util;
  const I = A.icon;

  let opened = false;
  let onCloseCb = null;

  const el = () => document.getElementById('context-menu');

  function onDocDown(e) {
    const menu = el();
    if (menu && !menu.contains(e.target)) menuApi.close();
  }
  function onDismiss() { menuApi.close(); }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      menuApi.close();
    }
  }
  function bind() {
    document.addEventListener('pointerdown', onDocDown, true);
    window.addEventListener('blur', onDismiss);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onDismiss);
  }
  function unbind() {
    document.removeEventListener('pointerdown', onDocDown, true);
    window.removeEventListener('blur', onDismiss);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onDismiss);
  }

  const menuApi = {
    get isOpen() { return opened; },

    show(items, x, y, opts = {}) {
      const menu = el();
      if (opened) this.close();

      const html = items.map((it, i) => {
        if (!it) return '';
        if (it.separator) return '<div class="menu-sep" role="separator"></div>';
        if (it.header) return `<div class="menu-header">${U.escapeHtml(it.label)}</div>`;
        if (it.empty) return `<div class="menu-empty">${U.escapeHtml(it.label)}</div>`;
        const iconName = it.checked ? 'check' : (it.icon || '');
        return `<button class="menu-item ${it.disabled ? 'disabled' : ''} ${it.danger ? 'danger' : ''} ${it.checked ? 'checked' : ''}"
            data-mi="${i}" role="menuitem" ${it.disabled ? 'disabled' : ''}>
          <span class="menu-icon">${iconName ? I(iconName, 16) : ''}</span>
          <span class="menu-label">${U.escapeHtml(it.label)}</span>
          ${it.kbd ? `<span class="menu-kbd">${U.escapeHtml(it.kbd)}</span>` : ''}
        </button>`;
      }).join('');

      menu.innerHTML = html;
      menu.classList.add('open');
      menu.style.left = '0px';
      menu.style.top = '0px';

      const rect = menu.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let px = x;
      let py = y;
      if (px + rect.width > vw - 8) px = Math.max(8, x - rect.width);
      if (px + rect.width > vw - 8) px = Math.max(8, vw - rect.width - 8);
      if (px < 8) px = 8;
      if (py + rect.height > vh - 8) py = Math.max(8, y - rect.height);
      if (py < 8) py = 8;
      menu.style.left = `${Math.round(px)}px`;
      menu.style.top = `${Math.round(py)}px`;

      menu.querySelectorAll('.menu-item').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const it = items[Number(btn.dataset.mi)];
          if (!it || it.disabled) return;
          menuApi.close();
          if (typeof it.action === 'function') it.action();
        });
      });

      opened = true;
      onCloseCb = typeof opts.onClose === 'function' ? opts.onClose : null;
      setTimeout(() => { if (opened) bind(); }, 0);
    },

    close() {
      const menu = el();
      if (!menu) return;
      menu.classList.remove('open');
      if (opened) {
        opened = false;
        unbind();
        const cb = onCloseCb;
        onCloseCb = null;
        if (cb) cb();
      }
    },
  };

  A.menu = menuApi;
})();
