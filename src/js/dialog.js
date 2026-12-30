/* ==========================================================================
   Аметист — диалоги и общие UI-помощники
   ========================================================================== */
'use strict';

(function () {
  const A = window.A;
  const U = A.util;
  const I = A.icon;

  /* ---------- аватарки-буквы для сайтов без фавиконки ---------- */

  function hashString(str) {
    let h = 0;
    const s = String(str ?? '');
    for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  function avatar(url, title, size = 18) {
    const host = U.getHost(url) || title || '?';
    const letter = ((title || host).trim().charAt(0) || '?').toUpperCase();
    const hue = hashString(host) % 360;
    return `<span class="letter-avatar" style="width:${size}px;height:${size}px;font-size:${Math.max(9, Math.round(size * 0.54))}px;background:linear-gradient(135deg,hsl(${hue} 68% 56%),hsl(${(hue + 42) % 360} 68% 40%))">${U.escapeHtml(letter)}</span>`;
  }

  A.ui = { avatar, hashString };

  /* ---------- диалоги ---------- */

  const dialog = {
    _resolve: null,
    _collect: null,
    _esc: null,

    isOpen() {
      const root = document.getElementById('dialog-root');
      return !!(root && root.classList.contains('open'));
    },

    /**
     * opts: { title, icon, message, html, fields, buttons, wide, onMount }
     * Если заданы fields — результатом будет объект значений полей.
     * Если onMount вернул функцию collect() — её результат и станет ответом.
     * Отмена / Esc / клик по фону дают null.
     */
    open(opts = {}) {
      if (this.isOpen()) this.close(null);

      return new Promise((resolve) => {
        const root = document.getElementById('dialog-root');
        this._resolve = resolve;
        this._collect = null;

        const fields = opts.fields || [];
        const buttons = opts.buttons || [
          { label: 'Отмена', value: null, cancel: true, kind: 'ghost' },
          { label: 'Готово', value: 'ok', kind: 'primary', default: true },
        ];

        const fieldsHtml = fields.map((f, i) => {
          const id = `dlg-f-${i}`;
          const val = f.value ?? '';
          const name = U.escapeHtml(f.name);
          let control;
          if (f.type === 'textarea') {
            control = `<textarea class="code-input" id="${id}" data-field="${name}" placeholder="${U.escapeHtml(f.placeholder || '')}" style="min-height:88px">${U.escapeHtml(val)}</textarea>`;
          } else if (f.type === 'select') {
            control = `<select class="select-input" id="${id}" data-field="${name}" style="width:100%">${(f.options || []).map((o) => `<option value="${U.escapeHtml(o.value)}" ${String(o.value) === String(val) ? 'selected' : ''}>${U.escapeHtml(o.label)}</option>`).join('')}</select>`;
          } else {
            control = `<input class="text-input" id="${id}" data-field="${name}" type="text" value="${U.escapeHtml(val)}" placeholder="${U.escapeHtml(f.placeholder || '')}" spellcheck="false" autocomplete="off">`;
          }
          return `<div class="field"><label for="${id}">${U.escapeHtml(f.label)}</label>${control}</div>`;
        }).join('');

        const buttonsHtml = buttons.map((b, i) => `<button class="btn ${b.kind || ''}" data-dbtn="${i}">${U.escapeHtml(b.label)}</button>`).join('');

        root.innerHTML = `<div class="dialog ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true">
          <h3>${opts.icon ? I(opts.icon, 20) : ''}<span>${U.escapeHtml(opts.title || '')}</span></h3>
          ${opts.message ? `<div class="dialog-msg">${opts.message}</div>` : ''}
          ${opts.html || ''}
          ${fieldsHtml ? `<form class="dialog-form" autocomplete="off">${fieldsHtml}</form>` : ''}
          <div class="dialog-actions">${buttonsHtml}</div>
        </div>`;
        root.classList.add('open');

        const dialogEl = root.firstElementChild;
        if (typeof opts.onMount === 'function') {
          const ret = opts.onMount(dialogEl);
          if (typeof ret === 'function') this._collect = ret;
        }

        const defaultIndex = Math.max(0, buttons.findIndex((b) => b.default || b.primary));

        const finish = (index) => {
          const btn = buttons[index];
          if (!btn) return;
          let result;
          if (btn.cancel) {
            result = null;
          } else if (this._collect) {
            result = this._collect(dialogEl);
            if (result === undefined) return; // валидация не прошла
          } else if (fields.length) {
            result = {};
            dialogEl.querySelectorAll('[data-field]').forEach((f) => { result[f.dataset.field] = f.value.trim(); });
          } else {
            result = btn.value !== undefined ? btn.value : btn.label;
          }
          this.close(result);
        };

        root.querySelectorAll('[data-dbtn]').forEach((btn) => {
          btn.addEventListener('click', () => finish(Number(btn.dataset.dbtn)));
        });

        dialogEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            const tag = e.target.tagName;
            if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return;
            e.preventDefault();
            finish(defaultIndex);
          }
        });

        root.onmousedown = (e) => {
          if (e.target === root) this.close(null);
        };

        this._esc = (e) => {
          if (e.key === 'Escape' && this.isOpen()) {
            e.preventDefault();
            e.stopPropagation();
            this.close(null);
          }
        };
        document.addEventListener('keydown', this._esc, true);

        requestAnimationFrame(() => {
          const first = dialogEl.querySelector('input.text-input, textarea, select') || dialogEl.querySelector('.btn.primary, .btn.danger');
          if (first) {
            try { first.focus(); if (first.select) first.select(); } catch { /* ignore */ }
          }
        });
      });
    },

    close(value) {
      const root = document.getElementById('dialog-root');
      if (!root || !root.classList.contains('open')) return;
      root.classList.remove('open');
      root.innerHTML = '';
      root.onmousedown = null;
      if (this._esc) {
        document.removeEventListener('keydown', this._esc, true);
        this._esc = null;
      }
      this._collect = null;
      const resolve = this._resolve;
      this._resolve = null;
      if (resolve) resolve(value === undefined ? null : value);
    },

    confirm(opts = {}) {
      return this.open({
        title: opts.title || 'Подтвердите действие',
        icon: opts.icon || 'alert',
        message: opts.message || '',
        buttons: [
          { label: 'Отмена', value: false, cancel: true, kind: 'ghost' },
          { label: opts.confirmLabel || 'Подтвердить', value: true, kind: opts.danger ? 'danger' : 'primary', default: true },
        ],
      }).then((v) => v === true);
    },
  };

  A.dialog = dialog;
})();
