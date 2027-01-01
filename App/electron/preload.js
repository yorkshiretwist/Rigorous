const { contextBridge, ipcRenderer, webFrame } = require('electron');

const listeners = [];
ipcRenderer.on('engine:event', (e, name, params) => listeners.forEach((l) => l(name, params)));
contextBridge.exposeInMainWorld('engine', {
  ready: () => ipcRenderer.invoke('engine:ready'),
  call: (method, params) => ipcRenderer.invoke('engine:call', method, params),
  on: (fn) => { listeners.push(fn); },
});

const menuListeners = [];
ipcRenderer.on('menu', (e, name, arg) => menuListeners.forEach((l) => l(name, arg)));
contextBridge.exposeInMainWorld('host', {
  openProject: () => ipcRenderer.invoke('file:open'),
  openProjectPath: (p) => ipcRenderer.invoke('file:openPath', p),
  saveProject: (p, text, saveAs) => ipcRenderer.invoke('file:save', p, text, saveAs),
  pickFolder: () => ipcRenderer.invoke('dialog:folder'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  listThemes: () => ipcRenderer.invoke('themes:list'),
  customThemes: (dir, o) => ipcRenderer.invoke('themes:custom', dir, o),
  copyTheme: (id) => ipcRenderer.invoke('themes:copy', id),
  themeHelp: () => ipcRenderer.invoke('themes:help'),
  themed: () => ipcRenderer.invoke('app:themed'),
  loadTags: (o) => ipcRenderer.invoke('tags:load', o),
  inspectTags: (folder) => ipcRenderer.invoke('tags:inspect', folder),
  saveTags: (dir, stamp, text) => ipcRenderer.invoke('tags:save', dir, stamp, text),
  pickTags: () => ipcRenderer.invoke('tags:pick'),
  reaperTags: () => ipcRenderer.invoke('tags:reaper'),
  pickReaperTags: () => ipcRenderer.invoke('tags:pickReaper'),
  exportTags: (text) => ipcRenderer.invoke('tags:export', text),
  setTitle: (t) => ipcRenderer.invoke('app:setTitle', t),
  setDirty: (d) => ipcRenderer.invoke('app:setDirty', d),
  quit: () => ipcRenderer.invoke('app:quit'),
  setScale: (f) => { try { webFrame.setZoomFactor(f); } catch (e) { /* ignore */ } },
  version: () => ipcRenderer.invoke('app:version'),
  metrics: () => ipcRenderer.invoke('app:metrics'),
  logPath: () => ipcRenderer.invoke('app:logPath'),
  readLog: () => ipcRenderer.invoke('app:readLog'),
  showLog: () => ipcRenderer.invoke('app:showLog'),
  openExternal: (which) => ipcRenderer.invoke('app:openExternal', which),
  writeRecovery: (text) => ipcRenderer.invoke('recovery:write', text),
  readRecovery: () => ipcRenderer.invoke('recovery:read'),
  clearRecovery: () => ipcRenderer.invoke('recovery:clear'),
  initialFile: () => ipcRenderer.invoke('app:initialFile'),
  onMenu: (fn) => { menuListeners.push(fn); },
});
