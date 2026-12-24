'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const start = JSON.parse(process.argv.find((a) => a.startsWith('--h-start=')).slice('--h-start='.length));
contextBridge.exposeInMainWorld('desktop', {
  ...start, // system, version, languages
  words: (w) => ipcRenderer.send('words', w),
  unsaved: (yes) => ipcRenderer.send('unsaved', yes),
  /** Ask where to save. Answers a ticket for `write` and `reveal`, or null. */
  pickFile: (name, format) => ipcRenderer.invoke('pick:file', name, format),
  pickFolder: () => ipcRenderer.invoke('pick:folder'),
  write: (ticket, name, format, bytes) => ipcRenderer.invoke('write', ticket, name, format, bytes),
  reveal: (ticket) => ipcRenderer.send('reveal', ticket),
  code: () => ipcRenderer.send('code'),
  heic: (file) => ipcRenderer.invoke('heic', webUtils.getPathForFile(file)),
});
