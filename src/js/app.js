/* ==========================================================================
   Аметист — ядро браузера: вкладки, окна, навигация, пространства
   ========================================================================== */
'use strict';

(function () {
  const A = window.A;
  const U = A.util;
  const I = A.icon;
  const store = A.store;
  const data = A.data;
  const api = window.amethyst;
  const esc = U.escapeHtml;
  const $ = (id) => document.getElementById(id);

  const els = {};
  const runtime = new Map(); // id вкладки -> { slot, webview, loading, canGoBack, canGoForward, error }
  const closedTabs = [];
  const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

  let suggItems = [];
  let suggIndex = -1;
  let dragTabId = null;
  let resizing = false;
  let maxState = { maximized: false, fullscreen: false };
  let findState = { open: false, tabId: null, query: '', matches: 0, active: 0 };

  /* ====================================================================== */
  /*  Состояние                                                             */
  /* ====================================================================== */

  function activeWorkspace() {
    if (!store.state) return null;
    return store.state.workspaces.find((w) => w.id === store.state.activeWorkspaceId) || store.state.workspaces[0];
  }

  function tabsOfWorkspace(wsId = store.state.activeWorkspaceId) {
    return store.state.tabs.filter((t) => t.workspaceId === wsId);
  }

  /** Вкладки пространства в порядке отображения: сначала закреплённые, затем обычные. */
  function orderedTabs(wsId = store.state.activeWorkspaceId) {
    const all = tabsOfWorkspace(wsId);
    return [...all.filter((t) => t.pinned), ...all.filter((t) => !t.pinned)];
  }

  function tabById(id) {
    return store.state.tabs.find((t) => t.id === id) || null;
  }

  function activeTab() {
    const id = store.state.activeTabByWorkspace[store.state.activeWorkspaceId];
    return id ? tabById(id) : null;
  }

  function isWeb(tab) {
    return !!tab && tab.type === 'web';
  }

  function isActiveTab(id) {
    const t = activeTab();
    return !!t && t.id === id;
  }

  /* ====================================================================== */
  /*  Иконки интерфейса                                                     */
  /* ====================================================================== */

  function initIcons() {
    $('sidebar-collapse-btn').innerHTML = I('panel-close', 18);
    $('new-tab-quick').innerHTML = I('plus', 16);
    $('workspace-chevron').innerHTML = I('chevron-down', 16);
    document.querySelector('.newtab-plus').innerHTML = I('plus', 14);
    const panelIcons = { bookmarks: 'bookmark', history: 'history', downloads: 'download' };
    document.querySelectorAll('[data-panel]').forEach((b) => { b.innerHTML = I(panelIcons[b.dataset.panel] || 'list', 18); });
    $('open-settings').innerHTML = I('settings', 18);
    $('btn-back').innerHTML = I('arrow-left', 18);
    $('btn-forward').innerHTML = I('arrow-right', 18);
    $('btn-reload').innerHTML = I('reload', 17);
    $('menu-btn').innerHTML = I('more', 18);
    $('win-min').innerHTML = I('minus', 15);
    $('win-max').innerHTML = I('square', 13);
    $('win-close').innerHTML = I('x', 16);
    $('find-prev').innerHTML = I('chevron-up', 16);
    $('find-next').innerHTML = I('chevron-down', 16);
    $('find-close').innerHTML = I('x', 16);
    $('omnibox-icon').innerHTML = I('search', 16);
    $('omnibox-bookmark').innerHTML = I('star', 17);
  }

  /* ====================================================================== */
  /*  Webview: создание и события                                           */
  /* ====================================================================== */

  function ensureWebview(tab) {
    let rt = runtime.get(tab.id);
    if (rt) return rt;

    const slot = document.createElement('div');
    slot.className = 'view-slot';
    slot.dataset.tabId = tab.id;

    const wv = document.createElement('webview');
    wv.setAttribute('partition', 'persist:amethyst');
    wv.setAttribute('allowpopups', '');
    slot.appendChild(wv);
    els.webviews.appendChild(slot);

    rt = { id: tab.id, slot, webview: wv, loading: true, canGoBack: false, canGoForward: false, error: tab.error || null, ready: false };
    runtime.set(tab.id, rt);
    attachWebviewEvents(tab.id, wv);
    wv.setAttribute('src', tab.url);
    return rt;
  }

  function destroyRuntime(id) {
    const rt = runtime.get(id);
    if (!rt) return;
    try { rt.webview.remove(); } catch { /* ignore */ }
    try { rt.slot.remove(); } catch { /* ignore */ }
    runtime.delete(id);
    if (findState.open && findState.tabId === id) closeFind();
    if (!document.querySelector('.view-slot.fullscreen')) document.body.classList.remove('html-fullscreen');
  }

  function attachWebviewEvents(id, wv) {
    const getTab = () => tabById(id);
    const getRt = () => runtime.get(id);

    wv.addEventListener('did-start-loading', () => {
      const rt = getRt();
      const tab = getTab();
      if (!rt || !tab) return;
      rt.loading = true;
      if (isActiveTab(id)) updateLoadbar();
      renderSidebar();
    });

    wv.addEventListener('did-stop-loading', () => {
      const rt = getRt();
      if (!rt) return;
      rt.loading = false;
      try { rt.canGoBack = wv.canGoBack(); rt.canGoForward = wv.canGoForward(); } catch { /* ignore */ }
      if (isActiveTab(id)) { updateToolbar(); updateLoadbar(); }
      renderSidebar();
    });

    wv.addEventListener('did-navigate', (e) => {
      const rt = getRt();
      const tab = getTab();
      if (!rt || !tab || !e.url) return;
      tab.url = e.url;
      tab.error = null;
      rt.error = null;
      data.addHistory({ url: tab.url, title: tab.title });
      applyZoomForTab(tab);
      if (isActiveTab(id)) {
        updateOmnibox(false, id);
        updateToolbar();
        hideError();
      }
      store.save();
    });

    wv.addEventListener('did-navigate-in-page', (e) => {
      const rt = getRt();
      const tab = getTab();
      if (!rt || !tab || !e.isMainFrame || !e.url) return;
      tab.url = e.url;
      if (isActiveTab(id)) { updateOmnibox(); updateToolbar(); }
      store.save();
    });

    wv.addEventListener('page-title-updated', (e) => {
      const tab = getTab();
      if (!tab) return;
      const title = (e.title || '').trim();
      if (!title) return;
      tab.title = title;
      data.updateLatestHistory(tab.url, title);
      if (isActiveTab(id)) updateToolbar();
      renderSidebar();
    });

    wv.addEventListener('page-favicon-updated', (e) => {
      const tab = getTab();
      if (!tab || !Array.isArray(e.favicons) || !e.favicons.length) return;
      tab.favicon = e.favicons[0] || '';
      renderSidebar();
    });

    wv.addEventListener('dom-ready', () => {
      const rt = getRt();
      const tab = getTab();
      if (!rt || !tab) return;
      rt.ready = true;
      applyZoomForTab(tab);
      try { rt.canGoBack = wv.canGoBack(); rt.canGoForward = wv.canGoForward(); } catch { /* ignore */ }
      if (isActiveTab(id)) updateToolbar();
    });

    wv.addEventListener('did-fail-load', (e) => {
      if (!e.isMainFrame || e.errorCode === -3) return;
      const rt = getRt();
      const tab = getTab();
      if (!rt || !tab) return;
      if (/^chrome-error:/i.test(e.validatedURL || '')) return;
      tab.error = { code: e.errorCode, desc: e.errorDescription || '', url: e.validatedURL || tab.url };
      rt.error = tab.error;
      rt.loading = false;
      renderSidebar();
      if (isActiveTab(id)) { renderStage(); updateToolbar(); updateLoadbar(); }
    });

    wv.addEventListener('found-in-page', (e) => {
      if (!findState.open || findState.tabId !== id) return;
      const r = e.result || {};
      findState.matches = r.matches || 0;
      findState.active = r.activeMatchOrdinal || 0;
      updateFindCount();
    });

    wv.addEventListener('enter-html-full-screen', () => {
      const rt = getRt();
      if (!rt) return;
      rt.slot.classList.add('fullscreen');
      document.body.classList.add('html-fullscreen');
    });

    wv.addEventListener('leave-html-full-screen', () => {
      const rt = getRt();
      if (!rt) return;
      rt.slot.classList.remove('fullscreen');
      if (!document.querySelector('.view-slot.fullscreen')) document.body.classList.remove('html-fullscreen');
    });

    wv.addEventListener('context-menu', (e) => {
      const rt = getRt();
      const tab = getTab();
      if (!rt || !tab) return;
      openPageMenu(tab, rt, e.params || {});
    });
  }

  /* ====================================================================== */
  /*  Масштаб страниц                                                       */
  /* ====================================================================== */

  function zoomKey(tab) {
    if (!isWeb(tab)) return '';
    return U.getHost(tab.url) || U.getOrigin(tab.url) || '';
  }

  function zoomForTab(tab) {
    const key = zoomKey(tab);
    if (!key) return 1;
    const z = Number(store.state.zoomByHost[key]);
    return Number.isFinite(z) && z > 0 ? U.clamp(z, 0.5, 3) : 1;
  }

  function applyZoomForTab(tab) {
    const rt = runtime.get(tab.id);
    if (!rt) return;
    try { rt.webview.setZoomFactor(zoomForTab(tab)); } catch { /* ignore */ }
  }

  function setZoom(factor) {
    const tab = activeTab();
    const key = zoomKey(tab);
    if (!key) return;
    const z = U.clamp(Math.round(factor * 100) / 100, 0.5, 3);
    if (Math.abs(z - 1) < 0.001) delete store.state.zoomByHost[key];
    else store.state.zoomByHost[key] = z;
    const rt = runtime.get(tab.id);
    if (rt) { try { rt.webview.setZoomFactor(z); } catch { /* ignore */ } }
    store.save();
    updateZoomBadge();
  }

  function zoomIn() {
    const cur = zoomForTab(activeTab());
    setZoom(ZOOM_STEPS.find((z) => z > cur + 0.001) || 3);
  }

  function zoomOut() {
    const cur = zoomForTab(activeTab());
    const rev = [...ZOOM_STEPS].reverse();
    setZoom(rev.find((z) => z < cur - 0.001) || 0.5);
  }

  function zoomReset() {
    if (isWeb(activeTab())) setZoom(1);
  }

  /* ====================================================================== */
  /*  Вкладки: создание, навигация, закрытие                                */
  /* ====================================================================== */

  function normalizeTabTarget(url) {
    const s = String(url || '').trim();
    if (!s || s === 'amethyst://newtab' || s === 'newtab' || s === 'about:newtab') return 'amethyst://newtab';
    return U.normalizeUrl(s) || U.ensureHttp(s);
  }

  function newTab(url = 'amethyst://newtab', opts = {}) {
    const wsExists = opts.workspaceId && store.state.workspaces.some((w) => w.id === opts.workspaceId);
    const wsId = wsExists ? opts.workspaceId : store.state.activeWorkspaceId;
    if (wsExists) store.state.activeWorkspaceId = wsId;
    const target = normalizeTabTarget(url);
    const isNew = target === 'amethyst://newtab';
    const tab = {
      id: U.uid('tab'),
      workspaceId: wsId,
      url: target,
      title: isNew ? 'Новая вкладка' : (U.getHost(target) || target),
      favicon: '',
      pinned: !!opts.pinned,
      type: isNew ? 'newtab' : 'web',
      pair: null,
    };
    store.state.tabs.push(tab);
    store.state.activeTabByWorkspace[wsId] = tab.id;
    store.save();
    hideSuggestions();
    renderSidebar();
    renderStage();
    return tab;
  }

  function goNewtab(tab) {
    if (!tab) return;
    if (tab.type === 'newtab') { renderStage(); return; }
    if (tab.pair) {
      const other = tabById(tab.pair);
      if (other) other.pair = null;
      tab.pair = null;
    }
    destroyRuntime(tab.id);
    tab.type = 'newtab';
    tab.url = 'amethyst://newtab';
    tab.title = 'Новая вкладка';
    tab.favicon = '';
    tab.error = null;
    store.save();
    hideSuggestions();
    renderSidebar();
    renderStage();
    updateOmnibox(true);
  }

  function navigate(url, tabId) {
    const tab = tabId ? tabById(tabId) : activeTab();
    if (!tab) { newTab(url); return; }
    const target = normalizeTabTarget(url);
    if (target === 'amethyst://newtab') { goNewtab(tab); return; }

    if (tab.type === 'newtab') {
      tab.type = 'web';
      tab.url = target;
      tab.title = U.getHost(target) || target;
      tab.favicon = '';
      tab.error = null;
      tab.pair = null;
      const rt = ensureWebview(tab);
      rt.error = null;
    } else {
      tab.error = null;
      tab.url = target;
      const rt = ensureWebview(tab);
      rt.error = null;
      rt.loading = true;
      try {
        const p = rt.webview.loadURL(target);
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        try { rt.webview.src = target; } catch { /* ignore */ }
      }
    }
    store.save();
    hideSuggestions();
    if (document.activeElement === els.omniboxInput) els.omniboxInput.blur();
    renderSidebar();
    renderStage();
    updateOmnibox(true);
  }

  function activateTab(id) {
    const tab = tabById(id);
    if (!tab) return;
    const st = store.state;
    if (st.activeWorkspaceId !== tab.workspaceId || st.activeTabByWorkspace[tab.workspaceId] !== id) {
      st.activeWorkspaceId = tab.workspaceId;
      st.activeTabByWorkspace[tab.workspaceId] = id;
      store.save();
    }
    hideSuggestions();
    renderSidebar();
    renderStage();
  }

  function closeTab(id) {
    const st = store.state;
    const idx = st.tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const tab = st.tabs[idx];
    const wsId = tab.workspaceId;
    const before = orderedTabs(wsId);
    const pos = before.findIndex((t) => t.id === id);

    if (tab.pair) {
      const other = tabById(tab.pair);
      if (other) other.pair = null;
    }
    if (isWeb(tab) && tab.url && tab.url !== 'amethyst://newtab') {
      closedTabs.push({
        url: tab.url, title: tab.title, favicon: tab.favicon, pinned: tab.pinned,
        workspaceId: wsId, type: 'web',
      });
      if (closedTabs.length > 25) closedTabs.shift();
    }
    destroyRuntime(id);
    st.tabs.splice(idx, 1);

    const isActive = st.activeTabByWorkspace[wsId] === id;
    if (isActive) {
      const remaining = orderedTabs(wsId);
      const next = remaining[Math.min(pos, remaining.length - 1)] || null;
      if (next) st.activeTabByWorkspace[wsId] = next.id;
      else delete st.activeTabByWorkspace[wsId];
    }
    store.save();

    if (isActive && !st.activeTabByWorkspace[wsId]) {
      // последняя вкладка пространства — открываем новую
      if (st.activeWorkspaceId === wsId) newTab('amethyst://newtab', { workspaceId: wsId });
      else if (st.activeWorkspaceId !== wsId) { renderSidebar(); renderStage(); }
      return;
    }
    if (st.activeWorkspaceId === wsId) { renderSidebar(); renderStage(); }
    else renderSidebar();
  }

  function restoreClosedTab() {
    const rec = closedTabs.pop();
    if (!rec) { U.toast('Нет закрытых вкладок для восстановления', { icon: I('info', 16), duration: 2000 }); return; }
    const st = store.state;
    const wsId = st.workspaces.some((w) => w.id === rec.workspaceId) ? rec.workspaceId : st.activeWorkspaceId;
    const tab = {
      id: U.uid('tab'),
      workspaceId: wsId,
      url: rec.url,
      title: rec.title || U.getHost(rec.url) || rec.url,
      favicon: rec.favicon || '',
      pinned: !!rec.pinned,
      type: 'web',
      pair: null,
    };
    st.activeWorkspaceId = wsId;
    st.tabs.push(tab);
    st.activeTabByWorkspace[wsId] = tab.id;
    store.save();
    renderSidebar();
    renderStage();
    U.toast('Вкладка восстановлена', { icon: I('rotate-ccw', 16), duration: 1800 });
  }

  function duplicateTab(id) {
    const tab = tabById(id);
    if (!tab) return;
    if (tab.type === 'newtab') { newTab('amethyst://newtab', { workspaceId: tab.workspaceId }); return; }
    newTab(tab.url, { workspaceId: tab.workspaceId });
  }

  function togglePin(id) {
    const tab = tabById(id);
    if (!tab) return;
    tab.pinned = !tab.pinned;
    store.save();
    renderSidebar();
  }

  function toggleSplit(id) {
    const tab = tabById(id);
    if (!tab) return;
    if (tab.type !== 'web') {
      U.toast('Разделить экран можно только между веб-страницами', { icon: I('alert', 16), type: 'error' });
      return;
    }
    if (tab.pair) {
      const other = tabById(tab.pair);
      if (other) other.pair = null;
      tab.pair = null;
      store.save();
      renderSidebar();
      renderStage();
      return;
    }
    let partner = null;
    const act = activeTab();
    if (act && act.id !== tab.id && act.type === 'web' && act.workspaceId === tab.workspaceId) partner = act;
    if (!partner) {
      partner = orderedTabs(tab.workspaceId).find((t) => t.id !== tab.id && t.type === 'web') || null;
    }
    if (!partner) {
      U.toast('Нужна ещё одна веб-страница в этом пространстве', { icon: I('alert', 16), type: 'error' });
      return;
    }
    if (partner.pair) {
      const pp = tabById(partner.pair);
      if (pp && pp.id !== tab.id) pp.pair = null;
    }
    tab.pair = partner.id;
    partner.pair = tab.id;
    store.state.activeWorkspaceId = tab.workspaceId;
    store.state.activeTabByWorkspace[tab.workspaceId] = tab.id;
    store.save();
    renderSidebar();
    renderStage();
  }

  function moveTabToWorkspace(id, wsId) {
    const tab = tabById(id);
    const ws = store.state.workspaces.find((w) => w.id === wsId);
    if (!tab || !ws || tab.workspaceId === wsId) return;
    const oldWs = tab.workspaceId;
    const st = store.state;
    if (tab.pair) {
      const other = tabById(tab.pair);
      if (other) other.pair = null;
      tab.pair = null;
    }
    const orderedBefore = orderedTabs(oldWs);
    const pos = orderedBefore.findIndex((t) => t.id === id);
    tab.workspaceId = wsId;
    if (st.activeTabByWorkspace[oldWs] === id) {
      const remaining = orderedTabs(oldWs);
      const next = remaining[Math.min(pos, remaining.length - 1)] || null;
      if (next) st.activeTabByWorkspace[oldWs] = next.id;
      else delete st.activeTabByWorkspace[oldWs];
    }
    if (!st.activeTabByWorkspace[wsId]) st.activeTabByWorkspace[wsId] = tab.id;
    store.save();
    if (st.activeWorkspaceId === oldWs && !st.activeTabByWorkspace[oldWs]) {
      newTab('amethyst://newtab', { workspaceId: oldWs });
    } else {
      renderSidebar();
      if (st.activeWorkspaceId === oldWs) renderStage();
    }
    U.toast(`Вкладка перенесена в «${ws.name}»`, { icon: I(ws.icon, 16), duration: 2400 });
  }

  function switchWorkspace(id) {
    const st = store.state;
    const ws = st.workspaces.find((w) => w.id === id);
    if (!ws) return;
    if (st.activeWorkspaceId === id && orderedTabs(id).length) { hideSuggestions(); return; }
    st.activeWorkspaceId = id;
    const tabs = orderedTabs(id);
    if (!tabs.length) {
      newTab('amethyst://newtab', { workspaceId: id });
      return;
    }
    if (!tabs.some((t) => t.id === st.activeTabByWorkspace[id])) st.activeTabByWorkspace[id] = tabs[0].id;
    store.save();
    hideSuggestions();
    renderSidebar();
    renderStage();
  }

  /* ====================================================================== */
  /*  Боковая панель                                                        */
  /* ====================================================================== */

  function wireFavicons(root) {
    root.querySelectorAll('img.fav-img').forEach((img) => {
      img.addEventListener('error', () => { img.remove(); });
    });
  }

  function faviconHtml(tab, size = 18) {
    if (tab.type === 'newtab') {
      return `<img class="fav-img-static" src="assets/logo-128.png" width="${size}" height="${size}" alt="">`;
    }
    const avatar = A.ui.avatar(tab.url, tab.title, size);
    if (tab.favicon) {
      return `<span class="fav-wrap" style="width:${size}px;height:${size}px">${avatar}<img class="fav-img" src="${esc(tab.favicon)}" alt=""></span>`;
    }
    return avatar;
  }

  function pinnedHtml(tab, act) {
    const isActive = !!act && act.id === tab.id;
    const isPartner = !!act && act.pair === tab.id;
    return `<button class="pinned-item ${isActive ? 'active' : ''} ${isPartner ? 'split-partner' : ''}" data-id="${tab.id}"
      title="${esc(tab.title)} — ${esc(U.prettyUrl(tab.url) || 'Новая вкладка')}" role="tab" aria-selected="${isActive}">
      ${faviconHtml(tab, 22)}
    </button>`;
  }

  function tabHtml(tab, act) {
    const isActive = !!act && act.id === tab.id;
    const isPartner = !!act && act.pair === tab.id;
    const rt = runtime.get(tab.id);
    const loading = tab.type === 'web' && rt && rt.loading;
    const badge = isActive && tab.pair ? `<span class="tab-badge" title="Разделённый экран">${I('split', 13)}</span>` : '';
    return `<div class="tab-item ${isActive ? 'active' : ''} ${isPartner ? 'split-partner' : ''}" data-id="${tab.id}"
        role="tab" aria-selected="${isActive}" draggable="true" title="${esc(tab.title)}">
      <span class="tab-favicon">${loading ? '<span class="tab-spinner"></span>' : faviconHtml(tab, 18)}</span>
      <span class="tab-title">${esc(tab.title || 'Без названия')}</span>
      <span class="tab-badges">${badge}</span>
      <button class="tab-close" data-close="${tab.id}" title="Закрыть вкладку (Ctrl+W)" tabindex="-1">${I('x', 14)}</button>
    </div>`;
  }

  function renderSidebar() {
    if (!store.state) return;
    const ws = activeWorkspace();
    if (!ws) return;
    els.workspaceIcon.style.background = ws.color;
    els.workspaceIcon.innerHTML = I(ws.icon, 15);
    els.workspaceName.textContent = ws.name;
    els.workspaceBtn.title = `Рабочее пространство: ${ws.name}`;

    const all = tabsOfWorkspace(ws.id);
    const pinned = all.filter((t) => t.pinned);
    const normal = all.filter((t) => !t.pinned);
    const act = activeTab();

    if (pinned.length) {
      els.pinnedSection.innerHTML = `<div class="section-label">Закреплённые</div>
        <div class="pinned-grid">${pinned.map((t) => pinnedHtml(t, act)).join('')}</div>
        <div class="pinned-divider"></div>`;
    } else {
      els.pinnedSection.innerHTML = '';
    }

    els.tabsList.innerHTML = normal.map((t) => tabHtml(t, act)).join('');
    wireFavicons(els.sidebar);
  }

  /* ====================================================================== */
  /*  Сцена, новая вкладка, ошибки                                          */
  /* ====================================================================== */

  function renderStage() {
    const tab = activeTab();
    for (const rt of runtime.values()) {
      rt.slot.classList.remove('visible');
      rt.slot.style.order = '0';
    }
    let showNewtab = false;
    if (tab && tab.type === 'web') {
      const rt = ensureWebview(tab);
      rt.slot.classList.add('visible');
      rt.slot.style.order = '0';
      const partner = tab.pair ? tabById(tab.pair) : null;
      if (partner && partner.type === 'web') {
        const prt = ensureWebview(partner);
        prt.slot.classList.add('visible');
        prt.slot.style.order = '1';
        els.webviews.classList.add('split');
      } else {
        els.webviews.classList.remove('split');
      }
      if (tab.error) showError(tab.error);
      else hideError();
    } else {
      els.webviews.classList.remove('split');
      hideError();
      if (tab) showNewtab = true;
    }
    els.newtabView.classList.toggle('visible', showNewtab);
    if (showNewtab) A.newtab.render();
    if (findState.open && (!tab || findState.tabId !== tab.id)) closeFind();
    updateToolbar();
    updateLoadbar();
  }

  function showError(error) {
    if (!els.errorView) return;
    els.errorView.innerHTML = errorHtml(error);
    els.errorView.classList.add('visible');
  }

  function hideError() {
    if (!els.errorView) return;
    els.errorView.classList.remove('visible');
    els.errorView.innerHTML = '';
  }

  function errorInfo(code) {
    const map = {
      '-105': ['Сайт не найден', 'Проверьте адрес и подключение к интернету. Возможно, в адресе опечатка или сайт временно недоступен.'],
      '-106': ['Нет подключения к интернету', 'Проверьте сетевое соединение и попробуйте открыть страницу ещё раз.'],
      '-7': ['Превышено время ожидания', 'Сайт слишком долго не отвечает. Попробуйте обновить страницу чуть позже.'],
      '-102': ['Соединение отклонено', 'Сайт отклонил подключение. Возможно, сервер недоступен или его закрывает файрвол.'],
      '-101': ['Соединение сброшено', 'Сервер неожиданно разорвал соединение. Попробуйте обновить страницу.'],
      '-118': ['Соединение не установлено', 'Не удалось подключиться к серверу. Проверьте соединение и повторите попытку.'],
      '-200': ['Небезопасное соединение', 'Сертификат сайта недействителен, поэтому Аметист не стал открывать страницу ради вашей безопасности.'],
      '-21': ['Слишком много перенаправлений', 'Сервер зациклил перенаправления и не смог открыть страницу.'],
    };
    return map[String(code)] || ['Не удалось открыть страницу', 'Произошла ошибка при загрузке. Проверьте адрес и попробуйте ещё раз.'];
  }

  function errorHtml(error) {
    const [title, desc] = errorInfo(error.code);
    return `<div class="err-wrap">
      <div class="err-art">${I('alert', 40)}</div>
      <div class="err-code">Ошибка ${esc(String(error.code || ''))}</div>
      <h2 class="err-title">${esc(title)}</h2>
      <p class="err-desc">${esc(desc)}</p>
      <div class="err-url">${esc(error.url || '')}</div>
      <div class="err-actions">
        <button class="btn primary" data-err-action="retry">${I('reload', 15)} Повторить</button>
        <button class="btn" data-err-action="home">${I('home', 15)} На главную</button>
        <button class="btn ghost" data-err-action="copy">${I('copy', 15)} Копировать адрес</button>
      </div>
      ${error.desc ? `<div class="err-url" style="margin-top:6px;border:none;background:transparent">${esc(error.desc)}</div>` : ''}
    </div>`;
  }

  /* ====================================================================== */
  /*  Панель инструментов и адресная строка                                 */
  /* ====================================================================== */

  function updateToolbar() {
    const tab = activeTab();
    const rt = tab && tab.type === 'web' ? runtime.get(tab.id) : null;
    els.btnBack.disabled = !(rt && rt.canGoBack);
    els.btnForward.disabled = !(rt && rt.canGoForward);
    const loading = !!(rt && rt.loading);
    els.btnReload.innerHTML = I(loading ? 'x' : 'reload', loading ? 16 : 17);
    els.btnReload.title = loading ? 'Остановить загрузку' : 'Обновить (Ctrl+R)';
    els.btnReload.classList.toggle('loading', loading);
    updateOmnibox();
    document.title = tab && tab.title ? `${tab.title} — Аметист` : 'Аметист';
  }

  function updateLoadbar() {
    const tab = activeTab();
    const rt = tab && tab.type === 'web' ? runtime.get(tab.id) : null;
    els.loadbar.classList.toggle('loading', !!(rt && rt.loading));
  }

  function updateZoomBadge() {
    const tab = activeTab();
    const z = isWeb(tab) ? zoomForTab(tab) : 1;
    if (Math.abs(z - 1) > 0.001) {
      els.zoomBadge.textContent = `${Math.round(z * 100)}%`;
      els.zoomBadge.classList.remove('hidden');
    } else {
      els.zoomBadge.classList.add('hidden');
    }
  }

  function updateOmnibox(force = false, onlyTabId = null) {
    if (onlyTabId && !isActiveTab(onlyTabId)) return;
    const tab = activeTab();
    const focused = document.activeElement === els.omniboxInput;
    if (!focused || force) {
      els.omniboxInput.value = tab && tab.type === 'web' ? tab.url : '';
    }
    const engine = U.getEngine(store.settings.searchEngine);
    els.omniboxInput.placeholder = tab && tab.type === 'web'
      ? 'Поиск или адрес сайта'
      : `Поиск в ${engine.name} или адрес сайта`;

    let icon = 'search';
    let cls = '';
    let title = 'Поиск или адрес сайта';
    if (tab && tab.type === 'web') {
      if (/^https:/i.test(tab.url)) { icon = 'lock'; cls = 'secure'; title = 'Защищённое соединение (HTTPS)'; }
      else if (/^http:/i.test(tab.url)) { icon = 'info'; cls = 'insecure'; title = 'Соединение не защищено'; }
      else { icon = 'globe'; title = 'Адрес страницы'; }
    }
    els.omniboxIcon.className = cls;
    els.omniboxIcon.innerHTML = I(icon, 16);
    els.omniboxIcon.title = title;

    const canBookmark = !!(tab && tab.type === 'web');
    const marked = canBookmark && data.isBookmarked(tab.url);
    els.omniboxBookmark.disabled = !canBookmark;
    els.omniboxBookmark.classList.toggle('active', !!marked);
    els.omniboxBookmark.innerHTML = I(marked ? 'star-fill' : 'star', 17);
    els.omniboxBookmark.title = marked ? 'Удалить из закладок (Ctrl+D)' : 'Добавить в закладки (Ctrl+D)';
    updateZoomBadge();
  }

  function toggleBookmarkActive(tabId) {
    const tab = tabId ? tabById(tabId) : activeTab();
    if (!tab || tab.type !== 'web') {
      U.toast('Откройте сайт, чтобы добавить его в закладки', { icon: I('info', 16), duration: 2200 });
      return;
    }
    const added = data.toggleBookmark({ url: tab.url, title: tab.title });
    updateToolbar();
    if (added) {
      els.omniboxBookmark.classList.remove('pop');
      void els.omniboxBookmark.offsetWidth;
      els.omniboxBookmark.classList.add('pop');
    }
    U.toast(added ? 'Страница добавлена в закладки' : 'Страница удалена из закладок', {
      icon: I(added ? 'star-fill' : 'trash', 16),
    });
    A.panels.refresh();
  }

  /* --------------------------- подсказки омнибокса --------------------------- */

  function buildSuggestions(q) {
    const s = q.trim();
    const engine = U.getEngine(store.settings.searchEngine);
    const items = [];
    if (!s) {
      const seen = new Set();
      for (const h of store.state.history) {
        if (seen.has(h.url)) continue;
        seen.add(h.url);
        items.push({ kind: 'history', title: h.title || h.url, sub: U.prettyUrl(h.url), action: 'История', value: h.url });
        if (items.length >= 7) break;
      }
      if (!items.length) {
        for (const b of store.state.bookmarks.slice(0, 7)) {
          items.push({ kind: 'bookmark', title: b.title, sub: U.prettyUrl(b.url), action: 'Закладка', value: b.url });
        }
      }
      return items;
    }
    const url = U.normalizeUrl(s);
    if (url) items.push({ kind: 'url', title: url, sub: 'Перейти по адресу', action: 'Перейти', value: url });
    items.push({ kind: 'search', title: `Искать «${s}»`, sub: `Поиск в ${engine.name}`, action: engine.name, value: U.searchUrl(store.settings.searchEngine, s) });
    const ql = s.toLowerCase();
    for (const b of store.state.bookmarks) {
      if (items.length >= 12) break;
      if (b.title.toLowerCase().includes(ql) || b.url.toLowerCase().includes(ql)) {
        items.push({ kind: 'bookmark', title: b.title, sub: U.prettyUrl(b.url), action: 'Закладка', value: b.url });
      }
    }
    const seen = new Set();
    let histCount = 0;
    for (const h of store.state.history) {
      if (items.length >= 12 || histCount >= 5) break;
      if (seen.has(h.url)) continue;
      if ((h.title || '').toLowerCase().includes(ql) || h.url.toLowerCase().includes(ql)) {
        seen.add(h.url);
        histCount += 1;
        items.push({ kind: 'history', title: h.title || h.url, sub: U.prettyUrl(h.url), action: 'История', value: h.url });
      }
    }
    return items;
  }

  function renderSuggestions() {
    if (!els.suggestions) return;
    if (!suggItems.length) { hideSuggestions(); return; }
    els.suggestions.innerHTML = suggItems.map((it, i) => {
      let ic;
      if (it.kind === 'search') ic = I('search', 16);
      else if (it.kind === 'url') ic = I('globe', 16);
      else ic = A.ui.avatar(it.value, it.title, 24);
      return `<button class="sugg-item ${i === suggIndex ? 'sel' : ''}" data-i="${i}" type="button">
        <span class="sugg-icon">${ic}</span>
        <span class="sugg-text">
          <span class="sugg-title">${esc(it.title)}</span>
          <span class="sugg-sub">${esc(it.sub)}</span>
        </span>
        <span class="sugg-action">${esc(it.action)}</span>
      </button>`;
    }).join('');
    els.suggestions.classList.remove('hidden');
    const sel = els.suggestions.querySelector('.sugg-item.sel');
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
  }

  function openSuggestions() {
    if (!els.suggestions) return;
    suggItems = buildSuggestions(els.omniboxInput.value || '');
    suggIndex = -1;
    renderSuggestions();
  }

  function hideSuggestions() {
    if (els.suggestions) els.suggestions.classList.add('hidden');
    suggIndex = -1;
  }

  function chooseSuggestion(i) {
    if (i < 0 || i >= suggItems.length) { submitOmnibox(); return; }
    const url = suggItems[i].value;
    hideSuggestions();
    navigate(url);
  }

  function submitOmnibox() {
    const q = (els.omniboxInput.value || '').trim();
    if (!q) return;
    const url = U.resolveInput(q, store.settings.searchEngine);
    if (!url) return;
    hideSuggestions();
    els.omniboxInput.blur();
    navigate(url);
  }

  function focusOmnibox() {
    els.omniboxInput.focus();
    els.omniboxInput.select();
    openSuggestions();
  }

  /* ====================================================================== */
  /*  Поиск на странице                                                     */
  /* ====================================================================== */

  function updateFindCount() {
    if (!els.findCount) return;
    if (!findState.query) {
      els.findCount.textContent = '0/0';
      els.findCount.classList.remove('empty');
      return;
    }
    if (!findState.matches) {
      els.findCount.textContent = 'Нет совпадений';
      els.findCount.classList.add('empty');
    } else {
      els.findCount.textContent = `${findState.active || 1}/${findState.matches}`;
      els.findCount.classList.remove('empty');
    }
  }

  function runFind(findNext, forward = true) {
    const q = els.findInput.value;
    findState.query = q;
    const rt = findState.tabId ? runtime.get(findState.tabId) : null;
    if (!rt) return;
    if (!q) {
      try { rt.webview.stopFindInPage('clearSelection'); } catch { /* ignore */ }
      findState.matches = 0;
      findState.active = 0;
      updateFindCount();
      return;
    }
    try {
      const p = rt.webview.findInPage(q, findNext ? { forward, findNext: true } : { forward: true, findNext: false });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore */ }
  }

  function openFind() {
    const tab = activeTab();
    if (!tab || tab.type !== 'web') {
      U.toast('Поиск по странице работает только на веб-страницах', { icon: I('search', 16), duration: 2200 });
      return;
    }
    if (findState.tabId !== tab.id) {
      els.findInput.value = '';
      findState.query = '';
      findState.matches = 0;
      findState.active = 0;
      updateFindCount();
    }
    findState.open = true;
    findState.tabId = tab.id;
    els.findbar.classList.remove('hidden');
    requestAnimationFrame(() => {
      els.findInput.focus();
      els.findInput.select();
      if (els.findInput.value.trim()) runFind(false);
    });
  }

  function closeFind() {
    if (findState.tabId) {
      const rt = runtime.get(findState.tabId);
      if (rt) { try { rt.webview.stopFindInPage('clearSelection'); } catch { /* ignore */ } }
    }
    findState = { open: false, tabId: null, query: '', matches: 0, active: 0 };
    els.findbar.classList.add('hidden');
    els.findInput.value = '';
    updateFindCount();
  }

  function stepFind(dir) {
    if (!findState.open) return;
    if (!els.findInput.value.trim()) return;
    runFind(true, dir > 0);
  }

  /* ====================================================================== */
  /*  Индикаторы панели                                                     */
  /* ====================================================================== */

  function updateSidebarButtons() {
    document.querySelectorAll('[data-panel]').forEach((btn) => {
      const on = A.panels.isOpen() && A.panels.kind === btn.dataset.panel;
      btn.classList.toggle('active', on);
    });
    const setBtn = $('open-settings');
    if (setBtn) setBtn.classList.toggle('active', A.settings.isOpen());
  }

  function updateDownloadBadge() {
    const btn = document.querySelector('[data-panel="downloads"]');
    if (!btn) return;
    let active = 0;
    for (const d of A.panels.downloads.values()) {
      if (d.state === 'progressing' || d.state === 'paused') active += 1;
    }
    let dot = btn.querySelector('.badge-dot');
    if (!active) { if (dot) dot.remove(); return; }
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'badge-dot';
      btn.appendChild(dot);
    }
    dot.textContent = active > 9 ? '9+' : String(active);
  }

  /* ====================================================================== */
  /*  Базовые действия со вкладками                                         */
  /* ====================================================================== */

  function reloadTab(id) {
    const tab = tabById(id);
    if (!tab) return;
    if (tab.type !== 'web') {
      if (isActiveTab(id)) { A.newtab.render(); updateToolbar(); }
      return;
    }
    tab.error = null;
    hideError();
    const rt = ensureWebview(tab);
    rt.error = null;
    rt.loading = true;
    try { rt.webview.reload(); } catch { /* ignore */ }
    renderSidebar();
    if (isActiveTab(id)) { updateToolbar(); updateLoadbar(); }
  }

  function goBackTab(id) {
    const rt = runtime.get(id);
    if (!rt) return;
    try { if (rt.webview.canGoBack()) rt.webview.goBack(); } catch { /* ignore */ }
  }

  function goForwardTab(id) {
    const rt = runtime.get(id);
    if (!rt) return;
    try { if (rt.webview.canGoForward()) rt.webview.goForward(); } catch { /* ignore */ }
  }

  function stopOrReloadActive() {
    const tab = activeTab();
    if (!tab) return;
    if (tab.type !== 'web') { A.newtab.render(); updateToolbar(); return; }
    const rt = runtime.get(tab.id);
    if (rt && rt.loading) {
      try { rt.webview.stop(); } catch { /* ignore */ }
      return;
    }
    reloadTab(tab.id);
  }

  function reloadActive() {
    const tab = activeTab();
    if (tab) reloadTab(tab.id);
  }

  function hardReloadActive() {
    const tab = activeTab();
    if (!tab) return;
    if (tab.type !== 'web') { A.newtab.render(); return; }
    const rt = ensureWebview(tab);
    tab.error = null;
    rt.error = null;
    hideError();
    rt.loading = true;
    try { rt.webview.reloadIgnoringCache(); } catch { reloadTab(tab.id); }
    updateToolbar();
    updateLoadbar();
  }

  function goBackActive() {
    const tab = activeTab();
    if (tab && tab.type === 'web') goBackTab(tab.id);
  }

  function goForwardActive() {
    const tab = activeTab();
    if (tab && tab.type === 'web') goForwardTab(tab.id);
  }

  function openDevToolsActive() {
    const tab = activeTab();
    if (!tab || tab.type !== 'web') return;
    const rt = runtime.get(tab.id);
    if (!rt) return;
    try { rt.webview.openDevTools(); } catch { /* ignore */ }
  }

  function printActive() {
    const tab = activeTab();
    if (!tab || tab.type !== 'web') return;
    const rt = runtime.get(tab.id);
    if (!rt) return;
    try { rt.webview.print(); } catch { /* ignore */ }
  }

  async function closeOtherTabs(tabId) {
    const tab = tabById(tabId);
    if (!tab) return;
    const others = tabsOfWorkspace(tab.workspaceId).filter((t) => t.id !== tabId);
    if (!others.length) return;
    const ok = await A.dialog.confirm({
      title: 'Закрыть другие вкладки?',
      message: `Будут закрыты все остальные вкладки этого пространства (${others.length}). Закреплённые вкладки тоже будут закрыты.`,
      confirmLabel: 'Закрыть остальные',
      danger: true,
    });
    if (!ok) return;
    for (const t of others) {
      if (t.pair) {
        const p = tabById(t.pair);
        if (p && p.id !== tabId) p.pair = null;
      }
      if (t.id === tabId) continue;
      destroyRuntime(t.id);
      const idx = store.state.tabs.indexOf(t);
      if (idx >= 0) store.state.tabs.splice(idx, 1);
    }
    if (tab.pair) {
      const p = tabById(tab.pair);
      if (p) p.pair = null;
      tab.pair = null;
    }
    store.state.activeTabByWorkspace[tab.workspaceId] = tabId;
    store.save();
    renderSidebar();
    renderStage();
  }

  /* ====================================================================== */
  /*  Компактный режим и применение настроек                                */
  /* ====================================================================== */

  function toggleCompact() {
    const s = store.settings;
    s.compactSidebar = !s.compactSidebar;
    store.save();
    A.actions.onSettingsChanged();
    if (A.settings.isOpen()) A.settings.render();
    U.toast(s.compactSidebar ? 'Компактная панель вкладок включена' : 'Компактная панель вкладок выключена', {
      icon: I(s.compactSidebar ? 'panel-close' : 'panel-open', 16),
      duration: 1800,
    });
  }

  function onSettingsChanged() {
    store.applySettings();
    renderSidebar();
    const tab = activeTab();
    if (tab && tab.type === 'newtab') A.newtab.render();
    updateToolbar();
    if (document.activeElement !== els.omniboxInput) updateOmnibox();
  }

  /* ====================================================================== */
  /*  Рабочие пространства: меню и редактор                                 */
  /* ====================================================================== */

  const WS_ICON_LABELS = {
    sparkles: 'Искры', briefcase: 'Работа', book: 'Книги', gamepad: 'Игры', music: 'Музыка',
    code: 'Код', palette: 'Творчество', globe: 'Путешествия', graduation: 'Учёба',
    heart: 'Личное', home: 'Дом', rocket: 'Проекты',
  };
  const WS_COLOR_LABELS = {
    '#a855f7': 'Аметист', '#6366f1': 'Индиго', '#ec4899': 'Розовый', '#06b6d4': 'Бирюзовый',
    '#10b981': 'Изумрудный', '#f59e0b': 'Янтарный', '#fb7185': 'Коралловый', '#8b5cf6': 'Фиолетовый',
    '#14b8a6': 'Морская волна', '#f97316': 'Оранжевый',
  };

  function openWorkspaceMenu(anchor) {
    const ws = activeWorkspace();
    const items = [{ header: 'Рабочие пространства' }];
    for (const w of store.state.workspaces) {
      const count = tabsOfWorkspace(w.id).length;
      items.push({
        label: `${w.name} · ${count}`,
        icon: w.icon,
        checked: w.id === ws.id,
        action: () => switchWorkspace(w.id),
      });
    }
    items.push({ separator: true });
    items.push({ label: 'Создать пространство…', icon: 'plus', action: createWorkspaceDialog });
    items.push({ label: 'Настроить пространства…', icon: 'sliders', action: openWorkspacesDialog });
    const r = anchor.getBoundingClientRect();
    A.menu.show(items, r.left, r.bottom + 6);
  }

  async function createWorkspaceDialog() {
    const res = await A.dialog.open({
      title: 'Новое пространство',
      icon: 'layers',
      message: 'Пространство — это отдельный набор вкладок со своим названием, иконкой и цветом.',
      fields: [
        { name: 'name', label: 'Название', value: '', placeholder: 'Например, Работа' },
        {
          name: 'icon', label: 'Иконка', type: 'select', value: 'rocket',
          options: A.WS_ICONS.map((ic) => ({ value: ic, label: WS_ICON_LABELS[ic] || ic })),
        },
        {
          name: 'color', label: 'Цвет', type: 'select', value: A.WS_COLORS[1] || '#6366f1',
          options: A.WS_COLORS.map((c) => ({ value: c, label: WS_COLOR_LABELS[c] || c })),
        },
      ],
      buttons: [
        { label: 'Отмена', value: null, cancel: true, kind: 'ghost' },
        { label: 'Создать', value: 'create', kind: 'primary', default: true },
      ],
    });
    if (!res) return;
    const name = (res.name || '').trim() || 'Новое пространство';
    const ws = { id: U.uid('ws'), name, icon: res.icon || 'rocket', color: res.color || '#6366f1' };
    store.state.workspaces.push(ws);
    switchWorkspace(ws.id);
    if (A.settings.isOpen() && A.settings.section === 'tabs') A.settings.render();
    U.toast(`Пространство «${name}» создано`, { icon: I(ws.icon, 16), type: 'success' });
  }

  function wsEditRow(w, isNew = false) {
    const icon = w.icon || 'sparkles';
    const color = w.color || '#a855f7';
    return `<div class="ws-edit-row" data-ws-id="${esc(w.id || '')}" data-is-new="${isNew ? 1 : 0}" data-icon="${esc(icon)}" data-color="${esc(color)}">
      <button class="ws-color-btn" type="button" data-ws-action="color" title="Изменить цвет" style="background:${esc(color)}">${I('palette', 14)}</button>
      <button class="ws-icon-btn" type="button" data-ws-action="icon" title="Изменить иконку">${I(icon, 15)}</button>
      <input class="text-input" data-ws-name type="text" maxlength="28" value="${esc(w.name || '')}" placeholder="Название пространства" spellcheck="false" autocomplete="off">
      <button class="icon-btn sm" type="button" data-ws-action="delete" title="Удалить пространство">${I('trash', 15)}</button>
    </div>`;
  }

  function openWorkspacesDialog() {
    const st = store.state;
    const rows = st.workspaces.map((w) => wsEditRow(w, false)).join('');
    const html = `<p class="dialog-msg" style="margin-bottom:12px">Переименовывайте пространства, меняйте цвет и иконку. Вкладки удалённого пространства закроются.</p>
      <div class="ws-edit-list" id="ws-edit-list">${rows}</div>
      <button class="btn sm" id="ws-add-btn" type="button">${I('plus', 14)} Добавить пространство</button>
      <div class="ws-dialog-hint">Цвет и иконка переключаются по клику. Названия не должны повторяться.</div>`;

    A.dialog.open({
      title: 'Рабочие пространства',
      icon: 'layers',
      wide: true,
      html,
      buttons: [
        { label: 'Отмена', value: null, cancel: true, kind: 'ghost' },
        { label: 'Сохранить', value: 'save', kind: 'primary', default: true },
      ],
      onMount: (dialogEl) => {
        dialogEl.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-ws-action]');
          if (!btn) return;
          const row = btn.closest('.ws-edit-row');
          if (!row) return;
          const act = btn.dataset.wsAction;
          if (act === 'color') {
            const cur = row.dataset.color || A.WS_COLORS[0];
            const next = A.WS_COLORS[(A.WS_COLORS.indexOf(cur) + 1 + A.WS_COLORS.length) % A.WS_COLORS.length];
            row.dataset.color = next;
            const cb = row.querySelector('.ws-color-btn');
            if (cb) cb.style.background = next;
          } else if (act === 'icon') {
            const cur = row.dataset.icon || A.WS_ICONS[0];
            const next = A.WS_ICONS[(A.WS_ICONS.indexOf(cur) + 1 + A.WS_ICONS.length) % A.WS_ICONS.length];
            row.dataset.icon = next;
            const ib = row.querySelector('.ws-icon-btn');
            if (ib) ib.innerHTML = I(next, 15);
          } else if (act === 'delete') {
            const all = dialogEl.querySelectorAll('.ws-edit-row');
            if (all.length <= 1) {
              U.toast('Должно остаться хотя бы одно пространство', { icon: I('alert', 16), type: 'error' });
              return;
            }
            row.remove();
          }
        });
        const addBtn = dialogEl.querySelector('#ws-add-btn');
        if (addBtn) {
          addBtn.addEventListener('click', () => {
            const list = dialogEl.querySelector('#ws-edit-list');
            const n = list.querySelectorAll('.ws-edit-row').length + 1;
            const used = new Set([...list.querySelectorAll('.ws-edit-row')].map((r) => r.dataset.color));
            const color = A.WS_COLORS.find((c) => !used.has(c)) || A.WS_COLORS[0];
            list.insertAdjacentHTML('beforeend', wsEditRow({ name: `Новое пространство ${n}`, icon: 'sparkles', color }, true));
            const inputs = list.querySelectorAll('[data-ws-name]');
            const last = inputs[inputs.length - 1];
            if (last) { last.focus(); last.select(); }
          });
        }
        return (root) => {
          const out = [];
          const names = new Set();
          for (const row of root.querySelectorAll('.ws-edit-row')) {
            const input = row.querySelector('[data-ws-name]');
            const name = (input ? input.value : '').trim() || 'Пространство';
            const low = name.toLowerCase();
            if (names.has(low)) {
              U.toast('Названия пространств не должны повторяться', { icon: I('alert', 16), type: 'error' });
              if (input) input.focus();
              return undefined;
            }
            names.add(low);
            out.push({
              id: row.dataset.wsId,
              isNew: row.dataset.isNew === '1',
              name,
              icon: row.dataset.icon || 'sparkles',
              color: row.dataset.color || '#a855f7',
            });
          }
          return out;
        };
      },
    }).then((result) => {
      if (!Array.isArray(result) || !result.length) return;
      applyWorkspaces(result);
    });
  }

  function applyWorkspaces(result) {
    const st = store.state;
    const keptIds = new Set(result.filter((r) => !r.isNew).map((r) => r.id));
    const removed = st.workspaces.filter((w) => !keptIds.has(w.id)).map((w) => w.id);
    const removedSet = new Set(removed);

    if (removed.length) {
      for (const tab of [...st.tabs]) {
        if (removedSet.has(tab.workspaceId)) {
          if (tab.pair) { const p = tabById(tab.pair); if (p) p.pair = null; }
          destroyRuntime(tab.id);
          const i = st.tabs.indexOf(tab);
          if (i >= 0) st.tabs.splice(i, 1);
        }
      }
      removed.forEach((id) => { delete st.activeTabByWorkspace[id]; });
    }

    const wasActiveRemoved = removedSet.has(st.activeWorkspaceId);
    const nextWs = [];
    for (const r of result) {
      if (r.isNew) {
        nextWs.push({ id: U.uid('ws'), name: r.name, icon: r.icon, color: r.color });
      } else {
        const w = st.workspaces.find((x) => x.id === r.id);
        if (w) { w.name = r.name; w.icon = r.icon; w.color = r.color; nextWs.push(w); }
      }
    }
    if (!nextWs.length) return;
    st.workspaces = nextWs;
    if (!st.workspaces.some((w) => w.id === st.activeWorkspaceId)) st.activeWorkspaceId = st.workspaces[0].id;

    if (wasActiveRemoved) {
      const wsId = st.activeWorkspaceId;
      const tabs = orderedTabs(wsId);
      if (!tabs.length) {
        newTab('amethyst://newtab', { workspaceId: wsId });
      } else {
        if (!tabs.some((t) => t.id === st.activeTabByWorkspace[wsId])) st.activeTabByWorkspace[wsId] = tabs[0].id;
        store.save();
        renderSidebar();
        renderStage();
      }
    } else {
      store.save();
      renderSidebar();
      renderStage();
    }
    if (A.settings.isOpen() && A.settings.section === 'tabs') A.settings.render();
    U.toast('Пространства сохранены', { icon: I('circle-check', 16), type: 'success' });
  }

  /* ====================================================================== */
  /*  Контекстные меню                                                      */
  /* ====================================================================== */

  function openTabMenu(tab, x, y) {
    const act = activeTab();
    const isAct = !!act && act.id === tab.id;
    const items = [{ header: tab.title || 'Вкладка' }];
    items.push({ label: 'Обновить', icon: 'reload', disabled: tab.type !== 'web', action: () => reloadTab(tab.id) });
    items.push({
      label: tab.pinned ? 'Открепить вкладку' : 'Закрепить вкладку',
      icon: tab.pinned ? 'pin-off' : 'pin',
      action: () => togglePin(tab.id),
    });
    items.push({
      label: tab.pair ? 'Убрать разделение экрана' : 'Разделить экран',
      icon: 'split',
      disabled: tab.type !== 'web',
      action: () => toggleSplit(tab.id),
    });
    items.push({ label: 'Дублировать вкладку', icon: 'copy', action: () => duplicateTab(tab.id) });
    if (tab.type === 'web') {
      items.push({
        label: 'Копировать адрес',
        icon: 'link',
        action: () => { api.copyText(tab.url); U.toast('Адрес скопирован', { icon: I('link', 16), duration: 1800 }); },
      });
    }

    const others = store.state.workspaces.filter((w) => w.id !== tab.workspaceId);
    if (others.length) {
      items.push({ separator: true });
      items.push({ header: 'Перенести в пространство' });
      for (const w of others) {
        items.push({ label: w.name, icon: w.icon, action: () => moveTabToWorkspace(tab.id, w.id) });
      }
    }

    items.push({ separator: true });
    items.push({ label: 'Закрыть вкладку', icon: 'x', kbd: 'Ctrl+W', danger: true, action: () => closeTab(tab.id) });
    if (orderedTabs(tab.workspaceId).length > 1) {
      items.push({ label: 'Закрыть другие вкладки', icon: 'circle-x', danger: true, action: () => closeOtherTabs(tab.id) });
    }
    if (isAct && tab.type === 'web') {
      items.push({ label: 'Добавить в закладки', icon: data.isBookmarked(tab.url) ? 'star-fill' : 'star', kbd: 'Ctrl+D', action: () => toggleBookmarkActive(tab.id) });
    }
    A.menu.show(items, x, y);
  }

  function openPageMenu(tab, rt, params) {
    const wv = rt.webview;
    const wvRect = wv.getBoundingClientRect();
    const px = wvRect.left + (Number(params.x) || 0);
    const py = wvRect.top + (Number(params.y) || 0);
    const engine = U.getEngine(store.settings.searchEngine);
    const items = [];

    if (params.linkURL) {
      items.push({ label: 'Открыть в новой вкладке', icon: 'external', action: () => newTab(params.linkURL) });
      items.push({ label: 'Открыть в текущей вкладке', icon: 'arrow-right', action: () => navigate(params.linkURL, tab.id) });
      items.push({
        label: 'Копировать адрес ссылки', icon: 'link',
        action: () => { api.copyText(params.linkURL); U.toast('Адрес ссылки скопирован', { icon: I('link', 16), duration: 1800 }); },
      });
      items.push({ separator: true });
    }

    if (params.mediaType === 'image' && params.srcURL) {
      items.push({ label: 'Открыть изображение в новой вкладке', icon: 'image', action: () => newTab(params.srcURL) });
      items.push({
        label: 'Копировать адрес изображения', icon: 'link',
        action: () => { api.copyText(params.srcURL); U.toast('Адрес изображения скопирован', { icon: I('link', 16), duration: 1800 }); },
      });
      items.push({ separator: true });
    }

    if (params.isEditable) {
      const f = params.editFlags || {};
      items.push({ label: 'Вырезать', icon: 'scissors', kbd: 'Ctrl+X', disabled: f.canCut === false, action: () => { try { wv.cut(); } catch { /* ignore */ } } });
      items.push({ label: 'Копировать', icon: 'copy', kbd: 'Ctrl+C', disabled: f.canCopy === false, action: () => { try { wv.copy(); } catch { /* ignore */ } } });
      items.push({ label: 'Вставить', icon: 'clipboard', kbd: 'Ctrl+V', disabled: f.canPaste === false, action: () => { try { wv.paste(); } catch { /* ignore */ } } });
      items.push({ label: 'Выделить всё', icon: 'mouse-pointer', kbd: 'Ctrl+A', action: () => { try { wv.selectAll(); } catch { /* ignore */ } } });
      items.push({ separator: true });
    } else if (params.selectionText && params.selectionText.trim()) {
      const sel = params.selectionText.trim();
      const short = sel.length > 28 ? `${sel.slice(0, 28)}…` : sel;
      items.push({ label: 'Копировать', icon: 'copy', kbd: 'Ctrl+C', action: () => { api.copyText(params.selectionText); } });
      items.push({
        label: `Искать «${short}» в ${engine.name}`, icon: 'search',
        action: () => newTab(U.searchUrl(store.settings.searchEngine, sel)),
      });
      items.push({ separator: true });
    }

    const canBack = rt.canGoBack;
    const canFwd = rt.canGoForward;
    items.push({ label: 'Назад', icon: 'arrow-left', disabled: !canBack, action: () => goBackTab(tab.id) });
    items.push({ label: 'Вперёд', icon: 'arrow-right', disabled: !canFwd, action: () => goForwardTab(tab.id) });
    items.push({ label: 'Обновить', icon: 'reload', kbd: 'Ctrl+R', action: () => reloadTab(tab.id) });
    items.push({ separator: true });

    const marked = data.isBookmarked(tab.url);
    items.push({
      label: marked ? 'Удалить из закладок' : 'Добавить в закладки', icon: marked ? 'star-fill' : 'star', kbd: 'Ctrl+D',
      action: () => toggleBookmarkActive(tab.id),
    });
    items.push({
      label: 'Копировать адрес страницы', icon: 'link',
      action: () => { api.copyText(tab.url); U.toast('Адрес страницы скопирован', { icon: I('link', 16), duration: 1800 }); },
    });
    items.push({
      label: 'Сохранить страницу как…', icon: 'download',
      action: () => {
        try {
          if (typeof wv.downloadURL === 'function') wv.downloadURL(tab.url);
          else U.toast('Загрузка страницы недоступна', { icon: I('alert', 16), type: 'error' });
        } catch {
          U.toast('Не удалось сохранить страницу', { icon: I('alert', 16), type: 'error' });
        }
      },
    });
    items.push({ separator: true });
    items.push({
      label: 'Печать…', icon: 'printer', kbd: 'Ctrl+P',
      action: () => { try { wv.print(); } catch { /* ignore */ } },
    });
    items.push({
      label: 'Просмотреть код', icon: 'code', kbd: 'Ctrl+Shift+I',
      action: () => { try { wv.openDevTools(); } catch { /* ignore */ } },
    });

    A.menu.show(items, px, py);
  }

  function quitApp() {
    try { store.saveNow(true); } catch { /* ignore */ }
    api.window.close();
  }

  function openAppMenu(anchor) {
    const s = store.settings;
    const ws = activeWorkspace();
    const tab = activeTab();
    const rect = anchor.getBoundingClientRect();
    const items = [{ header: `Аметист · ${ws ? ws.name : ''}` }];
    items.push({ label: 'Новая вкладка', icon: 'plus', kbd: 'Ctrl+T', action: () => newTab() });
    if (store.state.workspaces.length > 1) {
      items.push({ header: 'Новая вкладка в пространстве' });
      for (const w of store.state.workspaces) {
        items.push({
          label: w.name, icon: w.icon, checked: w.id === ws.id,
          action: () => newTab('amethyst://newtab', { workspaceId: w.id }),
        });
      }
    }
    items.push({ separator: true });
    items.push({ label: 'Закладки', icon: 'bookmark', kbd: 'Ctrl+Shift+O', action: () => A.panels.toggle('bookmarks') });
    items.push({ label: 'История', icon: 'history', kbd: 'Ctrl+H', action: () => A.panels.toggle('history') });
    items.push({ label: 'Загрузки', icon: 'download', kbd: 'Ctrl+J', action: () => A.panels.toggle('downloads') });
    items.push({ separator: true });
    items.push({
      label: tab && tab.pair ? 'Убрать разделение экрана' : 'Разделить экран',
      icon: 'split', disabled: !tab || tab.type !== 'web',
      action: () => toggleSplit(tab.id),
    });
    items.push({
      label: 'Компактная панель вкладок', icon: 'panel-close', kbd: 'Ctrl+B',
      checked: !!s.compactSidebar, action: () => toggleCompact(),
    });
    items.push({ separator: true });
    items.push({ label: 'Настройки', icon: 'settings', kbd: 'Ctrl+,', action: () => A.settings.open() });
    items.push({ label: 'О браузере', icon: 'info', action: () => A.settings.open('about') });
    items.push({ separator: true });
    items.push({ label: 'Выйти из Аметиста', icon: 'x', danger: true, action: () => quitApp() });
    A.menu.show(items, rect.right - 240, rect.bottom + 8);
  }

  /* ====================================================================== */
  /*  Привязка событий интерфейса                                           */
  /* ====================================================================== */

  function goHome() {
    const s = store.settings;
    if (s.homepage && s.homepage !== 'newtab') {
      navigate(s.homepage);
      return;
    }
    const existing = orderedTabs(store.state.activeWorkspaceId).find((t) => t.type === 'newtab');
    if (existing) activateTab(existing.id);
    else newTab('amethyst://newtab');
  }

  function bindSidebar() {
    const sb = els.sidebar;

    sb.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('.tab-close');
      if (closeBtn) {
        e.stopPropagation();
        closeTab(closeBtn.dataset.close);
        return;
      }
      const item = e.target.closest('.tab-item, .pinned-item');
      if (item && item.dataset.id) activateTab(item.dataset.id);
    });

    sb.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const item = e.target.closest('.tab-item, .pinned-item');
      if (!item || !item.dataset.id) return;
      e.preventDefault();
      closeTab(item.dataset.id);
    });

    sb.addEventListener('contextmenu', (e) => {
      const item = e.target.closest('.tab-item, .pinned-item');
      if (!item || !item.dataset.id) return;
      e.preventDefault();
      const tab = tabById(item.dataset.id);
      if (tab) openTabMenu(tab, e.clientX, e.clientY);
    });

    els.brandBtn.addEventListener('click', goHome);
    els.sidebarCollapseBtn.addEventListener('click', toggleCompact);
    els.newTabQuick.addEventListener('click', () => newTab());
    els.newTabBtn.addEventListener('click', () => newTab());
    els.workspaceBtn.addEventListener('click', () => openWorkspaceMenu(els.workspaceBtn));
    $('open-settings').addEventListener('click', () => {
      A.settings.toggle();
      updateSidebarButtons();
    });
  }

  function bindToolbar() {
    els.btnBack.addEventListener('click', goBackActive);
    els.btnForward.addEventListener('click', goForwardActive);
    els.btnReload.addEventListener('click', stopOrReloadActive);
    els.menuBtn.addEventListener('click', () => openAppMenu(els.menuBtn));
    els.zoomBadge.addEventListener('click', zoomReset);
    els.omniboxBookmark.addEventListener('click', () => toggleBookmarkActive());

    els.toolbar.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, input, #omnibox, #nav-group, #omnibox-wrap')) return;
      api.window.toggleMaximize();
    });

    $('win-min').addEventListener('click', () => api.window.minimize());
    $('win-max').addEventListener('click', () => api.window.toggleMaximize());
    $('win-close').addEventListener('click', quitApp);
  }

  function bindOmnibox() {
    const input = els.omniboxInput;

    input.addEventListener('focus', () => {
      if (!A.dialog.isOpen() && !A.settings.isOpen() && !A.panels.isOpen()) openSuggestions();
    });

    input.addEventListener('input', () => {
      suggIndex = -1;
      suggItems = buildSuggestions(input.value || '');
      renderSuggestions();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (els.suggestions.classList.contains('hidden')) { openSuggestions(); return; }
        if (!suggItems.length) return;
        suggIndex = (suggIndex + 1) % suggItems.length;
        renderSuggestions();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!suggItems.length) return;
        suggIndex = suggIndex <= 0 ? suggItems.length - 1 : suggIndex - 1;
        renderSuggestions();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!els.suggestions.classList.contains('hidden') && suggIndex >= 0) chooseSuggestion(suggIndex);
        else submitOmnibox();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!els.suggestions.classList.contains('hidden')) hideSuggestions();
        else input.blur();
      }
    });

    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (document.activeElement !== input) hideSuggestions();
      }, 130);
    });

    els.suggestions.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const btn = e.target.closest('.sugg-item');
      if (!btn) return;
      chooseSuggestion(Number(btn.dataset.i));
    });
  }

  function bindFindbar() {
    els.findInput.addEventListener('input', () => {
      runFind(false);
    });
    els.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        stepFind(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeFind();
      }
    });
    els.findPrev.addEventListener('click', () => stepFind(-1));
    els.findNext.addEventListener('click', () => stepFind(1));
    els.findClose.addEventListener('click', () => closeFind());
  }

  function bindErrorView() {
    els.errorView.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-err-action]');
      if (!btn) return;
      const tab = activeTab();
      if (!tab) return;
      const act = btn.dataset.errAction;
      if (act === 'retry') reloadTab(tab.id);
      else if (act === 'home') goNewtab(tab);
      else if (act === 'copy') {
        const url = tab.error ? tab.error.url : tab.url;
        if (url) { api.copyText(url); U.toast('Адрес скопирован', { icon: I('link', 16), duration: 1600 }); }
      }
    });
  }

  /* ----------------------------- изменение ширины панели ----------------------------- */

  function bindResizer() {
    const r = els.sidebarResizer;
    r.addEventListener('pointerdown', (e) => {
      if (store.settings.compactSidebar) return;
      if (e.button !== 0) return;
      resizing = true;
      r.classList.add('dragging');
      try { r.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      document.body.style.cursor = 'col-resize';
      e.preventDefault();
    });
    r.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      const right = store.settings.sidebarPosition === 'right';
      const raw = right ? window.innerWidth - e.clientX : e.clientX;
      const w = Math.round(U.clamp(raw, 220, 380));
      store.settings.sidebarWidth = w;
      document.documentElement.style.setProperty('--sidebar-w', `${w}px`);
    });
    const finish = (e) => {
      if (!resizing) return;
      resizing = false;
      r.classList.remove('dragging');
      document.body.style.cursor = '';
      try { r.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      store.save();
      if (A.settings.isOpen()) A.settings.render();
    };
    r.addEventListener('pointerup', finish);
    r.addEventListener('pointercancel', finish);
  }

  /* ----------------------------- перетаскивание вкладок ----------------------------- */

  function cleanupDrag() {
    dragTabId = null;
    els.tabsList.querySelectorAll('.tab-item').forEach((el) => {
      el.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom');
      delete el.dataset.dropBefore;
    });
  }

  function reorderTab(dragId, targetId, before) {
    const st = store.state;
    const drag = tabById(dragId);
    const target = tabById(targetId);
    if (!drag || !target || drag.id === target.id) return;
    if (drag.pinned !== target.pinned) return;
    const from = st.tabs.indexOf(drag);
    if (from >= 0) st.tabs.splice(from, 1);
    const ti = st.tabs.indexOf(target);
    if (ti < 0) return;
    st.tabs.splice(before ? ti : ti + 1, 0, drag);
    store.save();
    renderSidebar();
  }

  function bindTabDrag() {
    const list = els.tabsList;
    list.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.tab-item');
      if (!item) return;
      dragTabId = item.dataset.id;
      item.classList.add('dragging');
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragTabId);
      } catch { /* ignore */ }
    });
    list.addEventListener('dragover', (e) => {
      if (!dragTabId) return;
      const item = e.target.closest('.tab-item');
      if (!item || item.dataset.id === dragTabId) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
      const rect = item.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      list.querySelectorAll('.drag-over-top, .drag-over-bottom').forEach((x) => x.classList.remove('drag-over-top', 'drag-over-bottom'));
      item.classList.add(before ? 'drag-over-top' : 'drag-over-bottom');
      item.dataset.dropBefore = before ? '1' : '0';
    });
    list.addEventListener('drop', (e) => {
      if (!dragTabId) return;
      e.preventDefault();
      const item = e.target.closest('.tab-item');
      if (item && item.dataset.id !== dragTabId) {
        reorderTab(dragTabId, item.dataset.id, item.dataset.dropBefore !== '0');
      }
      cleanupDrag();
    });
    list.addEventListener('dragend', cleanupDrag);
  }

  /* ====================================================================== */
  /*  Горячие клавиши                                                       */
  /* ====================================================================== */

  function normalizeShortcut(e) {
    return {
      key: String(e.key || '').toLowerCase(),
      code: e.code || '',
      ctrl: !!(e.ctrlKey || e.control || e.metaKey || e.meta),
      shift: !!e.shiftKey,
      alt: !!e.altKey,
    };
  }

  function cycleTab(dir) {
    const tabs = orderedTabs();
    if (tabs.length < 2) return;
    const cur = activeTab();
    const idx = Math.max(0, tabs.findIndex((t) => cur && t.id === cur.id));
    activateTab(tabs[(idx + dir + tabs.length) % tabs.length].id);
  }

  function activateNth(n) {
    const tabs = orderedTabs();
    if (tabs[n - 1]) activateTab(tabs[n - 1].id);
  }

  function handleShortcut(sc) {
    const key = String(sc.key || '').toLowerCase();
    const ctrl = !!sc.ctrl;
    const shift = !!sc.shift;
    const alt = !!sc.alt;
    if (!key) return false;
    if (A.dialog.isOpen()) return false;
    if (A.settings.isOpen()) {
      if (ctrl && key === ',') { A.settings.close(); updateSidebarButtons(); return true; }
      return false;
    }

    if (ctrl && !alt) {
      if (key === '=' || key === '+') { zoomIn(); return true; }
      if (key === '-' || key === '_') { zoomOut(); return true; }
      if (key === '0') { zoomReset(); return true; }

      if (shift) {
        switch (key) {
          case 't': restoreClosedTab(); return true;
          case 'r': hardReloadActive(); return true;
          case 'o': A.panels.toggle('bookmarks'); return true;
          case 'i': openDevToolsActive(); return true;
          case 'tab': cycleTab(-1); return true;
          case 'p': printActive(); return true;
          default: return false;
        }
      }
      switch (key) {
        case 't': newTab(); return true;
        case 'w': { const t = activeTab(); if (t) closeTab(t.id); return true; }
        case 'l': focusOmnibox(); return true;
        case 'f': openFind(); return true;
        case 'r': reloadActive(); return true;
        case 'd': { const t = activeTab(); if (t) toggleBookmarkActive(t.id); return true; }
        case 'b': toggleCompact(); return true;
        case 'h': A.panels.toggle('history'); return true;
        case 'j': A.panels.toggle('downloads'); return true;
        case ',': A.settings.open(); updateSidebarButtons(); return true;
        case 'tab': cycleTab(1); return true;
        case 'p': printActive(); return true;
        default:
          if (/^[1-9]$/.test(key)) { activateNth(Number(key)); return true; }
          return false;
      }
    }

    if (alt && !ctrl) {
      if (key === 'arrowleft') { goBackActive(); return true; }
      if (key === 'arrowright') { goForwardActive(); return true; }
      return false;
    }

    if (!ctrl && !alt) {
      if (key === 'f5') { if (shift) hardReloadActive(); else reloadActive(); return true; }
      if (key === 'f11') { api.window.toggleFullscreen(); return true; }
      if (key === 'f12') { openDevToolsActive(); return true; }
    }
    return false;
  }

  function onGlobalKeyDown(e) {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === 'Escape') {
      if (A.dialog.isOpen() || A.menu.isOpen) return;
      if (els.suggestions && !els.suggestions.classList.contains('hidden')) {
        hideSuggestions();
        if (document.activeElement !== els.omniboxInput) els.omniboxInput.blur();
        return;
      }
      if (findState.open) { closeFind(); return; }
      if (A.panels.isOpen()) { A.panels.close(); return; }
      if (A.settings.isOpen()) { A.settings.close(); updateSidebarButtons(); return; }
      return;
    }
    if (handleShortcut(normalizeShortcut(e))) e.preventDefault();
  }

  /* ====================================================================== */
  /*  Окно, инициализация                                                   */
  /* ====================================================================== */

  function updateWinControls() {
    const b = $('win-max');
    if (!b) return;
    b.innerHTML = I(maxState.maximized ? 'window-restore' : 'square', 13);
    b.title = maxState.maximized ? 'Восстановить' : 'Развернуть';
  }

  function ensureActiveTab() {
    const st = store.state;
    const wsId = st.activeWorkspaceId;
    if (st.tabs.some((t) => t.id === st.activeTabByWorkspace[wsId])) return;
    const tabs = orderedTabs(wsId);
    if (tabs.length) {
      st.activeTabByWorkspace[wsId] = tabs[0].id;
      return;
    }
    const tab = {
      id: U.uid('tab'), workspaceId: wsId, url: 'amethyst://newtab', title: 'Новая вкладка',
      favicon: '', pinned: false, type: 'newtab', pair: null,
    };
    st.tabs.push(tab);
    st.activeTabByWorkspace[wsId] = tab.id;
  }

  function cacheEls() {
    const ids = [
      'sidebar', 'pinned-section', 'tabs-list', 'new-tab-btn', 'new-tab-quick', 'brand-btn',
      'sidebar-collapse-btn', 'workspace-btn', 'workspace-icon', 'workspace-name', 'workspace-chevron',
      'sidebar-resizer', 'toolbar', 'btn-back', 'btn-forward', 'btn-reload', 'omnibox', 'omnibox-input',
      'omnibox-icon', 'omnibox-bookmark', 'omnibox-suggestions', 'zoom-badge', 'menu-btn', 'win-min',
      'win-max', 'win-close', 'stage', 'webviews', 'newtab-view', 'error-view', 'loadbar', 'findbar',
      'find-input', 'find-count', 'find-prev', 'find-next', 'find-close', 'open-settings',
    ];
    for (const id of ids) {
      const camel = id.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      els[camel] = $(id);
    }
    els.sidebarWrap = $('sidebar-wrap');
    els.suggestions = els.omniboxSuggestions;
  }

  A.actions = {
    navigate,
    newTab,
    activateTab,
    closeTab,
    refreshNewtab: () => A.newtab.render(),
    onSettingsChanged,
    updateSidebarButtons,
    updateDownloadBadge,
    syncToolbar: () => updateToolbar(),
    openFromPanel: (url) => newTab(url),
    openWorkspacesDialog,
    openTabMenu,
    toggleCompact,
  };

  async function init() {
    cacheEls();
    initIcons();
    try {
      await store.load();
    } catch (err) {
      console.error('[amethyst] не удалось загрузить состояние', err);
    }
    if (!store.state) return;
    store.applySettings();
    ensureActiveTab();

    A.newtab.init();
    A.panels.init();
    A.settings.init();

    bindSidebar();
    bindToolbar();
    bindOmnibox();
    bindFindbar();
    bindErrorView();
    bindResizer();
    bindTabDrag();
    document.addEventListener('keydown', onGlobalKeyDown);

    api.onDownload((ev) => A.panels.onDownloadEvent(ev));
    api.onOpenUrl((payload) => {
      const url = payload && payload.url;
      if (url) newTab(url);
    });
    api.onShortcut((combo) => { handleShortcut(normalizeShortcut(combo || {})); });
    api.window.onState((st) => {
      maxState = st || { maximized: false, fullscreen: false };
      updateWinControls();
    });
    window.addEventListener('beforeunload', () => {
      try { store.saveNow(true); } catch { /* ignore */ }
    });

    renderSidebar();
    renderStage();
    updateWinControls();
    updateSidebarButtons();
    updateDownloadBadge();
    A.newtab.tick();
  }

  init();
})();
