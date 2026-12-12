const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('app:init'),
  selectProfile: (id) => ipcRenderer.invoke('profile:select', id),
  createProfile: (name) => ipcRenderer.invoke('profile:create', name),
  save: (payload) => ipcRenderer.invoke('data:save', payload),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  importFile: () => ipcRenderer.invoke('data:importFile'),
  offerPdf: (html, fileName, mode) => ipcRenderer.invoke('offer:pdf', { html, fileName, mode }),
  pickLogo: () => ipcRenderer.invoke('company:logo'),
  openDataFolder: () => ipcRenderer.invoke('data:folder'),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  checkNow: () => ipcRenderer.invoke('notify:check'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdatePrompt: (cb) => ipcRenderer.on('update:prompt', () => cb()),
  newNote: () => ipcRenderer.send('note:new-from-main'),
  onNavigate: (cb) => ipcRenderer.on('navigate', (_e, view, id) => cb(view, id)),
});
