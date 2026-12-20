'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('twins', {
  info: () => ipcRenderer.invoke('app:info'),
  pickFolders: () => ipcRenderer.invoke('folder:pick'),
  checkFolder: (p) => ipcRenderer.invoke('folder:check', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  scan: (o) => ipcRenderer.invoke('scan:start', o),
  cancelScan: () => ipcRenderer.invoke('scan:cancel'),
  thumb: (id, size) => ipcRenderer.invoke('photo:thumb', id, size),
  show: (id) => ipcRenderer.invoke('photo:show', id),
  keepers: (rule) => ipcRenderer.invoke('keepers', rule),
  trash: (ids) => ipcRenderer.invoke('trash', ids),
  onProgress: (fn) => {
    const h = (_e, p) => fn(p);
    ipcRenderer.on('scan:progress', h);
    return () => ipcRenderer.removeListener('scan:progress', h);
  },
});
