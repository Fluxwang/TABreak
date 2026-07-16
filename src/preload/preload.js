const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('get-state'),
  setDurations: (payload) => ipcRenderer.invoke('set-durations', payload),
  startFocus: (taskName) => ipcRenderer.invoke('start-focus', taskName),
  startBreak: () => ipcRenderer.invoke('start-break'),
  continueFocus: () => ipcRenderer.invoke('continue-focus'),
  pauseFocus: () => ipcRenderer.invoke('pause-focus'),
  resumeFocus: () => ipcRenderer.invoke('resume-focus'),
  cancelFocus: () => ipcRenderer.invoke('cancel-focus'),
  getAutoLaunch: () => ipcRenderer.invoke('get-autolaunch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-autolaunch', enabled),
  onStateUpdate: (callback) => {
    ipcRenderer.on('state-update', (_event, snapshot) => callback(snapshot));
  },
});
