const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('noteApi', {
  get: () => ipcRenderer.invoke('note:get'),
  update: (patch) => ipcRenderer.send('note:update', patch),
  remove: () => ipcRenderer.send('note:delete'),
  create: () => ipcRenderer.send('note:new'),
  onTheme: (cb) => ipcRenderer.on('note:theme', (_e, dark) => cb(dark)),
});
