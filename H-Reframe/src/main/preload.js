'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('reframe', {
  info: () => ipcRenderer.invoke('app:info'),
  pickVideo: () => ipcRenderer.invoke('video:pick'),
  probeVideo: (p) => ipcRenderer.invoke('video:probe', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  pickSubtitles: () => ipcRenderer.invoke('subs:pick'),
  pickOutDir: (current) => ipcRenderer.invoke('out:pick', current),
  preview: (o) => ipcRenderer.invoke('preview', o),
  startExport: (o) => ipcRenderer.invoke('export:start', o),
  cancelExport: () => ipcRenderer.invoke('export:cancel'),
  openFolder: (p) => ipcRenderer.invoke('open:folder', p),
  showItem: (p) => ipcRenderer.invoke('open:item', p),
  onMeasuring: (fn) => {
    const h = (_e, u) => fn(u);
    ipcRenderer.on('video:measuring', h);
    return () => ipcRenderer.removeListener('video:measuring', h);
  },
  onExportUpdate: (fn) => {
    const h = (_e, u) => fn(u);
    ipcRenderer.on('export:update', h);
    return () => ipcRenderer.removeListener('export:update', h);
  },
});
