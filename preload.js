'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
}

contextBridge.exposeInMainWorld('amethyst', {
  window: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
    close: () => ipcRenderer.send('win:close'),
    toggleFullscreen: () => ipcRenderer.send('win:toggle-fullscreen'),
    isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
    onState: (cb) => listen('win:state', cb),
  },

  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (json) => ipcRenderer.send('state:save', json),
  saveStateSync: (json) => ipcRenderer.sendSync('state:save-sync', json),

  appInfo: () => ipcRenderer.invoke('app:info'),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  copyText: (text) => ipcRenderer.send('clipboard:write', text),
  readText: () => ipcRenderer.invoke('clipboard:read'),

  downloadAction: (id, action) => ipcRenderer.send('download:action', { id, action }),
  onDownload: (cb) => listen('download:event', cb),

  pickImage: () => ipcRenderer.invoke('dialog:pick-image'),
  exportSettings: (json) => ipcRenderer.invoke('settings:export', json),
  importSettings: () => ipcRenderer.invoke('settings:import'),
  clearCache: () => ipcRenderer.invoke('data:clear-cache'),
  clearStorage: () => ipcRenderer.invoke('data:clear-storage'),

  onOpenUrl: (cb) => listen('webview:open-url', cb),
  onShortcut: (cb) => listen('shortcut', cb),
});
