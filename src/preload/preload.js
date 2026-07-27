const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('get-state'),
  setDurations: (payload) => ipcRenderer.invoke('set-durations', payload),
  startFocus: (taskName, mode, focusCategory) =>
    ipcRenderer.invoke('start-focus', { taskName, mode, focusCategory }),
  startBreak: () => ipcRenderer.invoke('start-break'),
  continueFocus: () => ipcRenderer.invoke('continue-focus'),
  completeFocus: () => ipcRenderer.invoke('complete-focus'),
  pauseFocus: () => ipcRenderer.invoke('pause-focus'),
  resumeFocus: () => ipcRenderer.invoke('resume-focus'),
  cancelFocus: () => ipcRenderer.invoke('cancel-focus'),
  getAutoLaunch: () => ipcRenderer.invoke('get-autolaunch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-autolaunch', enabled),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  openSettingsWindow: () => ipcRenderer.invoke('open-settings-window'),
  openStatsWindow: () => ipcRenderer.invoke('open-stats-window'),
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getStats: () => ipcRenderer.invoke('get-stats'),
  getGoogleCalendarStatus: () => ipcRenderer.invoke('get-google-calendar-status'),
  connectGoogleCalendar: () => ipcRenderer.invoke('connect-google-calendar'),
  disconnectGoogleCalendar: () => ipcRenderer.invoke('disconnect-google-calendar'),
  getSpotifyStatus: () => ipcRenderer.invoke('get-spotify-status'),
  connectSpotify: () => ipcRenderer.invoke('connect-spotify'),
  disconnectSpotify: () => ipcRenderer.invoke('disconnect-spotify'),
  onStateUpdate: (callback) => {
    ipcRenderer.on('state-update', (_event, snapshot) => callback(snapshot));
  },
  onStatsUpdate: (callback) => {
    ipcRenderer.on('stats-update', (_event, summary) => callback(summary));
  },
});
