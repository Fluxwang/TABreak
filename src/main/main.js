const path = require('path');
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require('electron');
const { TimerEngine } = require('./timer');
const { showNotification } = require('./notifications');
const { loadSettings, saveSettings } = require('./settings');

const APP_USER_MODEL_ID = 'com.tabreak.app';
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');

app.setAppUserModelId(APP_USER_MODEL_ID);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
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
    if (!isQuitting) {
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

  createWindow();
  createTray();

  timer.on('change', broadcastState);
  timer.on('focus-ended', () => {
    showNotification({
      title: '该休息一下了',
      body: '已经专注了一段时间,起来走走吧',
      onClick: showMainWindow,
    });
    showMainWindow();
  });
  timer.on('break-ended', () => {
    showNotification({
      title: '休息结束',
      body: '准备好了吗?要继续专注了吗?',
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
