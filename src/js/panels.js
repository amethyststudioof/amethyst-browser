/* ==========================================================================
   Аметист — выдвижная панель: закладки, история, загрузки
   ========================================================================== */
'use strict';

(function () {
  const A = window.A;
  const U = A.util;
  const I = A.icon;
  const store = A.store;

  function plural(n, forms) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  }

  function dayLabel(ts) {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Сегодня';
    const yest = new Date(now.getTime() - 86400000);
    if (d.toDateString() === yest.toDateString()) return 'Вчера';
    try {
      return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }).format(d);
    } catch {
      return d.toLocaleDateString('ru-RU');
    }
  }

  function emptyState(iconName, title, text) {
    return `<div class="empty-state">
      <div class="empty-icon">${I(iconName, 28)}</div>
      <h3>${U.escapeHtml(title)}</h3>
      <p>${U.escapeHtml(text)}</p>
    </div>`;
  }

  const panels = {
    kind: null,
    downloads: new Map(),
    historyFilter: '',
    el: {},

    init() {
      this.el.drawer = document.getElementById('drawer');
      this.el.title = document.getElementById('drawer-title');
      this.el.body = document.getElementById('drawer-body');
      this.el.backdrop = document.getElementById('drawer-backdrop');
      this.el.action = document.getElementById('drawer-action');
      const closeBtn = document.getElementById('drawer-close');
      closeBtn.innerHTML = I('x', 18);
      closeBtn.addEventListener('click', () => this.close());
      this.el.backdrop.addEventListener('click', () => this.close());
      this.el.action.addEventListener('click', () => this.onHeaderAction());

      this.el.body.addEventListener('click', (e) => this.onBodyClick(e));
      this.el.body.addEventListener('input', (e) => {
        if (e.target.id === 'history-search') {
          this.historyFilter = e.target.value;
          this.renderHistoryList();
        }
      });
      this.el.body.addEventListener('submit', (e) => {
        if (e.target.id === 'history-search-form') e.preventDefault();
      });

      document.querySelectorAll('[data-panel]').forEach((btn) => {
        btn.addEventListener('click', () => this.toggle(btn.dataset.panel));
      });
    },

    isOpen() {
      return !!(this.el.drawer && this.el.drawer.classList.contains('open'));
    },

    toggle(kind) {
      if (this.isOpen() && this.kind === kind) this.close();
      else this.open(kind);
    },

    open(kind) {
      this.kind = kind;
      this.el.drawer.classList.add('open');
      this.el.drawer.setAttribute('aria-hidden', 'false');
      this.el.backdrop.classList.remove('hidden');
      this.render();
      A.actions.updateSidebarButtons();
    },

    close() {
      if (!this.isOpen()) return;
      this.el.drawer.classList.remove('open');
      this.el.drawer.setAttribute('aria-hidden', 'true');
      this.el.backdrop.classList.add('hidden');
      this.kind = null;
      A.actions.updateSidebarButtons();
    },

    refresh() {
      if (this.isOpen()) this.render();
    },

    render() {
      const kind = this.kind;
      if (!kind) return;
      this.el.action.classList.add('hidden');
      this.el.action.innerHTML = '';

      if (kind === 'bookmarks') {
        const list = store.state.bookmarks;
        this.el.title.textContent = 'Закладки';
        if (!list.length) {
          this.el.body.innerHTML = emptyState('bookmark', 'Закладок пока нет', 'Нажмите на звёздочку в адресной строке или Ctrl+D, чтобы сохранить страницу.');
          return;
        }
        this.el.body.innerHTML = `<div class="group-label">${list.length} ${plural(list.length, ['закладка', 'закладки', 'закладок'])}</div>` + list.map((b) => `
          <div class="list-item" data-bm-item="${U.escapeHtml(b.id)}">
            <button class="li-main" data-open-url="${U.escapeHtml(b.url)}" data-open-title="${U.escapeHtml(b.title)}">
              <span class="li-icon">${A.ui.avatar(b.url, b.title, 24)}</span>
              <span class="li-text">
                <span class="li-title">${U.escapeHtml(b.title)}</span>
                <span class="li-sub">${U.escapeHtml(U.prettyUrl(b.url))}</span>
              </span>
            </button>
            <span class="li-actions">
              <button class="icon-btn sm" data-bm-del="${U.escapeHtml(b.id)}" title="Удалить закладку">${I('trash', 15)}</button>
            </span>
          </div>`).join('');
        return;
      }

      if (kind === 'history') {
        const count = store.state.history.length;
        this.el.title.textContent = 'История';
        if (count) {
          this.el.action.classList.remove('hidden');
          this.el.action.innerHTML = I('trash', 16);
          this.el.action.title = 'Очистить историю';
        }
        this.el.body.innerHTML = `
          <form class="drawer-search" id="history-search-form" autocomplete="off">
            ${I('search', 16)}
            <input id="history-search" type="text" placeholder="Поиск по истории" value="${U.escapeHtml(this.historyFilter)}" spellcheck="false" autocomplete="off">
          </form>
          <div id="history-list"></div>`;
        this.renderHistoryList();
        return;
      }

      if (kind === 'downloads') {
        this.el.title.textContent = 'Загрузки';
        const hasFinished = [...this.downloads.values()].some((d) => ['completed', 'cancelled', 'interrupted'].includes(d.state));
        if (hasFinished) {
          this.el.action.classList.remove('hidden');
          this.el.action.innerHTML = I('trash', 16);
          this.el.action.title = 'Убрать завершённые из списка';
        }
        this.renderDownloads();
      }
    },

    renderHistoryList() {
      const list = this.el.body.querySelector('#history-list');
      if (!list) return;
      let items = store.state.history;
      const q = this.historyFilter.trim().toLowerCase();
      if (q) {
        items = items.filter((h) => (h.title || '').toLowerCase().includes(q) || h.url.toLowerCase().includes(q));
      }
      if (!items.length) {
        list.innerHTML = q
          ? emptyState('search', 'Ничего не найдено', 'Попробуйте изменить поисковый запрос.')
          : emptyState('history', 'История пуста', 'Посещённые страницы будут появляться здесь. История хранится только на этом компьютере.');
        return;
      }
      const groups = new Map();
      for (const h of items.slice(0, 400)) {
        const label = dayLabel(h.visitedAt);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(h);
      }
      let html = '';
      for (const [label, arr] of groups) {
        html += `<div class="group-label">${U.escapeHtml(label)}</div>`;
        html += arr.map((h) => `
          <div class="list-item">
            <button class="li-main" data-open-url="${U.escapeHtml(h.url)}" data-open-title="${U.escapeHtml(h.title || '')}">
              <span class="li-icon">${A.ui.avatar(h.url, h.title, 24)}</span>
              <span class="li-text">
                <span class="li-title">${U.escapeHtml(h.title || U.getHost(h.url) || h.url)}</span>
                <span class="li-sub">${U.escapeHtml(U.formatClock(h.visitedAt))} · ${U.escapeHtml(U.getHost(h.url))}</span>
              </span>
            </button>
            <span class="li-actions">
              <button class="icon-btn sm" data-hist-del="${U.escapeHtml(h.id)}" title="Удалить из истории">${I('x', 15)}</button>
            </span>
          </div>`).join('');
      }
      list.innerHTML = html;
    },

    renderDownloads() {
      const items = [...this.downloads.values()].reverse();
      if (!items.length) {
        this.el.body.innerHTML = emptyState('download', 'Загрузок пока нет', 'Файлы, скачанные из браузера, появятся здесь. Готовые загрузки можно открыть или показать в папке.');
        return;
      }
      this.el.body.innerHTML = `<div class="group-label">${items.length} ${plural(items.length, ['загрузка', 'загрузки', 'загрузок'])}</div>` + items.map((d) => {
        const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : 0;
        let meta = '';
        let barClass = '';
        let actions = '';
        if (d.state === 'progressing') {
          meta = d.totalBytes > 0
            ? `${U.formatBytes(d.receivedBytes)} из ${U.formatBytes(d.totalBytes)} · ${pct}%`
            : `${U.formatBytes(d.receivedBytes)} · загрузка…`;
          actions = `${Ibtn('pause', 'Приостановить', 'pause')}${Ibtn('x', 'Отменить', 'cancel')}`;
        } else if (d.state === 'paused') {
          meta = `Приостановлено · ${U.formatBytes(d.receivedBytes)}${d.totalBytes > 0 ? ' из ' + U.formatBytes(d.totalBytes) : ''}`;
          barClass = ' paused';
          actions = `${d.canResume ? Ibtn('play', 'Продолжить', 'resume') : ''}${Ibtn('x', 'Отменить', 'cancel')}`;
        } else if (d.state === 'completed') {
          meta = `${U.formatBytes(d.receivedBytes || d.totalBytes)} · <span class="dl-state-done">Завершено</span>`;
          barClass = ' done';
          actions = `${Ibtn('external', 'Открыть файл', 'open')}${Ibtn('folder', 'Показать в папке', 'show')}`;
        } else if (d.state === 'cancelled') {
          meta = '<span class="dl-state-done">Отменено</span>';
          barClass = ' error';
          actions = `${Ibtn('folder', 'Показать в папке', 'show')}`;
        } else {
          meta = '<span class="dl-state-error">Ошибка загрузки</span>';
          barClass = ' error';
          actions = '';
        }
        const progress = d.state === 'completed' ? 100 : (d.state === 'cancelled' || d.state === 'interrupted' ? 100 : pct);
        return `<div class="dl-item" data-dl-id="${U.escapeHtml(d.id)}">
          <div class="dl-top">
            <span class="li-icon">${I('file', 18)}</span>
            <span class="li-text">
              <span class="dl-name" title="${U.escapeHtml(d.filename)}">${U.escapeHtml(d.filename)}</span>
              <span class="dl-meta">${meta}</span>
            </span>
            <span class="dl-actions">${actions}</span>
          </div>
          <div class="dl-progress"><div class="dl-bar${barClass}" style="width:${progress}%"></div></div>
        </div>`;
      }).join('');
    },

    onBodyClick(e) {
      const openBtn = e.target.closest('[data-open-url]');
      if (openBtn) {
        const url = openBtn.dataset.openUrl;
        this.close();
        A.actions.openFromPanel(url, openBtn.dataset.openTitle || '');
        return;
      }
      const bmDel = e.target.closest('[data-bm-del]');
      if (bmDel) {
        e.stopPropagation();
        const id = bmDel.dataset.bmDel;
        const bm = store.state.bookmarks.find((b) => b.id === id);
        if (!bm) return;
        A.data.removeBookmark(id);
        this.render();
        U.toast(`Закладка «${bm.title}» удалена`, {
          icon: I('trash', 16),
          actionLabel: 'Вернуть',
          action: () => {
            store.state.bookmarks.unshift(bm);
            store.save();
            this.refresh();
            A.actions.syncToolbar();
          },
        });
        A.actions.syncToolbar();
        return;
      }
      const histDel = e.target.closest('[data-hist-del]');
      if (histDel) {
        e.stopPropagation();
        const id = histDel.dataset.histDel;
        const idx = store.state.history.findIndex((h) => h.id === id);
        if (idx < 0) return;
        store.state.history.splice(idx, 1);
        store.save();
        this.renderHistoryList();
        return;
      }
      const dlBtn = e.target.closest('[data-dl-action]');
      if (dlBtn) {
        const item = dlBtn.closest('[data-dl-id]');
        if (item) window.amethyst.downloadAction(item.dataset.dlId, dlBtn.dataset.dlAction);
      }
    },

    async onHeaderAction() {
      if (this.kind === 'history') {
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
      } else if (this.kind === 'downloads') {
        for (const [id, d] of this.downloads) {
          if (['completed', 'cancelled', 'interrupted'].includes(d.state)) this.downloads.delete(id);
        }
        this.render();
      }
    },

    onDownloadEvent(ev) {
      const map = this.downloads;
      if (ev.type === 'started') {
        map.set(ev.id, {
          id: ev.id,
          filename: ev.filename || 'download',
          url: ev.url || '',
          savePath: ev.savePath || '',
          totalBytes: ev.totalBytes || 0,
          receivedBytes: 0,
          state: 'progressing',
          paused: false,
          canResume: false,
        });
      } else {
        const d = map.get(ev.id);
        if (!d) return;
        if (ev.type === 'updated') {
          d.receivedBytes = ev.receivedBytes ?? d.receivedBytes;
          d.totalBytes = ev.totalBytes || d.totalBytes;
          d.paused = !!ev.paused;
          d.canResume = !!ev.canResume;
          d.state = d.paused ? 'paused' : 'progressing';
        } else if (ev.type === 'done') {
          d.receivedBytes = ev.receivedBytes ?? d.receivedBytes;
          d.totalBytes = ev.totalBytes || d.totalBytes;
          d.state = ev.state === 'completed' ? 'completed' : ev.state;
          if (ev.savePath) d.savePath = ev.savePath;
          if (ev.state === 'completed') {
            U.toast(`Загрузка завершена: ${d.filename}`, {
              icon: I('circle-check', 16),
              type: 'success',
              duration: 6000,
              actionLabel: 'Открыть',
              action: () => window.amethyst.downloadAction(d.id, 'open'),
            });
          } else if (ev.state === 'interrupted') {
            U.toast(`Не удалось скачать «${d.filename}»`, { icon: I('alert', 16), type: 'error' });
          }
        }
      }
      A.actions.updateDownloadBadge();
      if (this.isOpen() && this.kind === 'downloads') this.render();
    },
  };

  function Ibtn(iconName, title, action) {
    return `<button class="icon-btn sm" data-dl-action="${action}" title="${title}">${I(iconName, 15)}</button>`;
  }

  A.panels = panels;
})();
