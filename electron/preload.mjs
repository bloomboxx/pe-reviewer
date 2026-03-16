import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  analyzeImage: (data) => ipcRenderer.invoke('analyze-image', data),
  exportPDF: () => ipcRenderer.invoke('export-pdf'),
  createCache: (data) => ipcRenderer.invoke('create-cache', data)
});
