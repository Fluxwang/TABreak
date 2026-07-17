const path = require('path');
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require('electron');
const { TimerEngine } = require('./timer');
const { showNotification } = require('./notifications');
const { loadSettings, saveSettings } = require('./settings');
const { recordSession, getStatsSummary } = require('./stats');
const googleAuth = require('./googleAuth');
const googleCalendarSync = require('./googleCalendarSync');

const APP_USER_MODEL_ID = 'com.tabreak.app';
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');

app.setAppUserModelId(APP_USER_MODEL_ID);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let settingsWindow = null;
let statsWindow = null;
let tray = null;
let isQuitting = false;
let settings = null;

const timer = new TimerEngine();

function formatState(state) {
  switch (state) {
    case 'idle': return '待机';
    case 'focusing': return '专注中';
    case 'paused': return '已暂停';
    case 'focusEnded': return '该休息了';
    case 'breaking': return '休息中';
    case 'breakEnded': return '休息结束';
    default: return '';
  }
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const s = (totalSeconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 400,
    height: 580,
    resizable: false,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('close', (event) => {
    if (!isQuitting && settings.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function showMainWindow() {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
}

function createSettingsWindow() {
  if (settingsWindow) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 760,
    height: 560,
    minWidth: 640,
    minHeight: 460,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'settings.html'));
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function createStatsWindow() {
  if (statsWindow) {
    statsWindow.show();
    statsWindow.focus();
    return;
  }
  statsWindow = new BrowserWindow({
    width: 760,
    height: 520,
    minWidth: 620,
    minHeight: 420,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  statsWindow.setMenuBarVisibility(false);
  statsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'stats.html'));
  statsWindow.on('closed', () => {
    statsWindow = null;
  });
}

function pickBreakMessage() {
  const messages = settings.breakMessages;
  if (!messages || messages.length === 0) return '';
  return messages[Math.floor(Math.random() * messages.length)];
}

function createTray() {
  const trayIcon = nativeImage.createFromPath(ICON_PATH).resize({ width: 32, height: 32 });
  tray = new Tray(trayIcon);
  tray.setToolTip('TABreak');
  tray.on('click', showMainWindow);
  updateTrayMenu();
}

function updateTrayMenu() {
  if (!tray) return;
  const snapshot = timer.getSnapshot();
  const statusLabel = snapshot.state === 'idle'
    ? '待机中'
    : `${formatState(snapshot.state)} ${formatDuration(snapshot.remainingMs)}`;
  const contextMenu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
    { type: 'separator' },
    { label: '显示主界面', click: showMainWindow },
    { label: '设置', click: createSettingsWindow },
    { label: '统计', click: createStatsWindow },
    { type: 'separator' },
    { label: '退出', click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(contextMenu);
  tray.setToolTip(`TABreak - ${statusLabel}`);
}

function broadcastState() {
  const snapshot = timer.getSnapshot();
  if (mainWindow) mainWindow.webContents.send('state-update', snapshot);
  updateTrayMenu();
}

function applyAutoLaunch(enabled) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(() => {
  settings = loadSettings();
  applyAutoLaunch(settings.autoLaunch);
  timer.setDurations({
    focusDurationMs: settings.focusMinutes * 60 * 1000,
    breakDurationMs: settings.breakMinutes * 60 * 1000,
  });

  createWindow();
  createTray();

  if (googleAuth.isConnected()) {
    googleCalendarSync.syncPendingSessions(settings);
  }

  timer.on('change', broadcastState);
  timer.on('focus-ended', () => {
    const snapshot = timer.getSnapshot();
    recordSession({ durationMs: snapshot.focusDurationMs, taskName: snapshot.taskName, startedAt: snapshot.startedAt });
    googleCalendarSync.syncPendingSessions(settings);
    const statsSummary = getStatsSummary();
    if (statsWindow) statsWindow.webContents.send('stats-update', statsSummary);
    if (settingsWindow) settingsWindow.webContents.send('stats-update', statsSummary);

    showNotification({
      title: '该休息一下了',
      body: pickBreakMessage() || '已经专注了一段时间,起来走走吧',
      silent: !settings.soundEnabled,
      onClick: showMainWindow,
    });
    showMainWindow();
  });
  timer.on('break-ended', () => {
    showNotification({
      title: '休息结束',
      body: '准备好了吗?要继续专注了吗?',
      silent: !settings.soundEnabled,
      onClick: showMainWindow,
    });
    showMainWindow();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  // keep running in tray; do not quit
});

ipcMain.handle('get-state', () => timer.getSnapshot());

ipcMain.handle('set-durations', (_event, payload) => timer.setDurations(payload));

ipcMain.handle('start-focus', (_event, taskName) => {
  const snapshot = timer.startFocus(taskName);
  if (mainWindow) mainWindow.hide();
  return snapshot;
});

ipcMain.handle('start-break', () => timer.startBreak());

ipcMain.handle('continue-focus', () => {
  const snapshot = timer.continueFocus();
  if (mainWindow) mainWindow.hide();
  return snapshot;
});

ipcMain.handle('pause-focus', () => timer.pauseFocus());

ipcMain.handle('resume-focus', () => timer.resumeFocus());

ipcMain.handle('cancel-focus', () => timer.cancelFocus());

ipcMain.handle('get-autolaunch', () => settings.autoLaunch);

ipcMain.handle('set-autolaunch', (_event, enabled) => {
  settings.autoLaunch = enabled;
  saveSettings(settings);
  applyAutoLaunch(enabled);
  return settings.autoLaunch;
});

ipcMain.handle('get-settings', () => settings);

ipcMain.handle('set-settings', (_event, patch) => {
  settings = {
    ...settings,
    ...patch,
    ...(patch.googleCalendar ? { googleCalendar: { ...settings.googleCalendar, ...patch.googleCalendar } } : {}),
  };
  saveSettings(settings);
  if (patch.focusMinutes || patch.breakMinutes) {
    timer.setDurations({
      focusDurationMs: settings.focusMinutes * 60 * 1000,
      breakDurationMs: settings.breakMinutes * 60 * 1000,
    });
  }
  return settings;
});

ipcMain.handle('get-google-calendar-status', () => ({ connected: googleAuth.isConnected() }));

ipcMain.handle('connect-google-calendar', async () => {
  const result = await googleAuth.connect({
    clientId: settings.googleCalendar.clientId,
    clientSecret: settings.googleCalendar.clientSecret,
  });
  if (result.success) {
    googleCalendarSync.syncPendingSessions(settings);
  }
  return result;
});

ipcMain.handle('disconnect-google-calendar', () => {
  googleAuth.clearToken();
  settings.googleCalendar.dedicatedCalendarId = null;
  saveSettings(settings);
  return { connected: false };
});

ipcMain.handle('get-stats', () => getStatsSummary());

ipcMain.handle('open-settings-window', () => createSettingsWindow());

ipcMain.handle('open-stats-window', () => createStatsWindow());

ipcMain.handle('get-app-version', () => ({
  app: app.getVersion(),
  electron: process.versions.electron,
}));
