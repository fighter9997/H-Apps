'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (fn) => {
  const h = (_e, u) => fn(u);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('hclip', {
  info: () => ipcRenderer.invoke('app:info'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  pickVideo: () => ipcRenderer.invoke('video:pick'),
  openVideo: (p) => ipcRenderer.invoke('video:open', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  removeProject: (id) => ipcRenderer.invoke('projects:remove', id),
  saveProject: (p) => ipcRenderer.invoke('project:save', p),
  modelStatus: () => ipcRenderer.invoke('models:status'),
  downloadModel: (id) => ipcRenderer.invoke('models:download', id),
  removeModel: (id) => ipcRenderer.invoke('models:remove', id),
  analyze: (o) => ipcRenderer.invoke('analyze:start', o),
  cancel: () => ipcRenderer.invoke('task:cancel'),
  nudge: (o) => ipcRenderer.invoke('clip:nudge', o),
  moreClips: (o) => ipcRenderer.invoke('clips:more', o),
  preview: (o) => ipcRenderer.invoke('clip:preview', o),
  pickOutDir: (current) => ipcRenderer.invoke('out:pick', current),
  exportClips: (o) => ipcRenderer.invoke('export:start', o),
  openFolder: (p) => ipcRenderer.invoke('open:folder', p),
  showItem: (p) => ipcRenderer.invoke('open:item', p),
  onTask: on('task:update'),
  onExport: on('export:update'),
});
