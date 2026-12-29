const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('c5Desktop', {
  isElectron: true,
  getModelsFolder: () => ipcRenderer.invoke('c5:get-models-folder'),
  selectModelsFolder: () => ipcRenderer.invoke('c5:select-models-folder'),
  quitApp: () => ipcRenderer.invoke('c5:quit-app'),
});
