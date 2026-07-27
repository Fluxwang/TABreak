const path = require("path");
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  nativeImage,
  powerMonitor,
  screen,
} = require("electron");
const { TimerEngine } = require("./timer");
const { showNotification } = require("./notifications");
const {
  loadSettings,
  mergeSettingsPatch,
  saveSettings,
} = require("./settings");
const { recordSession, getStatsSummary, getTodaySessions } = require("./stats");
const { createStatusPusher, sendOverHttp } = require("./statusPush");
const { InterruptionPolicy } = require("./interruptionPolicy");
const googleAuth = require("./googleAuth");
const googleCalendarSync = require("./googleCalendarSync");
const spotifyAuth = require("./spotifyAuth");
const { createNowPlaying } = require("./spotifyNowPlaying");

const APP_USER_MODEL_ID = "com.tabreak.app";
const ICON_PATH = path.join(__dirname, "..", "..", "assets", "icon.png");
const MAIN_WINDOW_WIDTH = 400;
// 内容区高度（不含标题栏），首页实测约 684，留一点余量作为初始值。
const MAIN_WINDOW_DEFAULT_HEIGHT = 700;
const MAIN_WINDOW_MIN_HEIGHT = 560;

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
let isForcedBreakActive = false;
let settings = null;

const timer = new TimerEngine();
const interruptionPolicy = new InterruptionPolicy({
  isMeetingActive: (currentSettings) =>
    googleCalendarSync.isMeetingActive(currentSettings),
});
// 未开启或未授权时返回 null，页面显示「暂无数据」而非编造。
const readNowPlaying = createNowPlaying({
  getAccessToken: () => {
    const { spotify } = settings || {};
    if (!spotify || !spotify.enabled || !spotify.clientId) return null;
    return spotifyAuth.getAccessToken(spotify.clientId);
  },
});

const statusPusher = createStatusPusher({
  getSettings: () => settings,
  getSnapshot: () => timer.getSnapshot(),
  getStats: () => getStatsSummary(),
  // Windows 上底层是 GetLastInputInfo：只认键盘与鼠标，全系统级。看视频、编译、
  // 放音乐都不算「动」——这是有意的，屏幕上在动不代表人在。
  getIdleMs: () => powerMonitor.getSystemIdleTime() * 1000,
  getTodaySessions: () => getTodaySessions(),
  readNowPlaying,
  send: sendOverHttp,
});

function formatState(state) {
  switch (state) {
    case "idle":
      return "待机";
    case "focusing":
      return "专注中";
    case "paused":
      return "已暂停";
    case "focusEnded":
      return "该休息了";
    case "breaking":
      return "休息中";
    case "breakEnded":
      return "休息结束";
    default:
      return "";
  }
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (totalSeconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function createAppWindow(options, page) {
  const window = new BrowserWindow({
    icon: ICON_PATH,
    ...options,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.setMenuBarVisibility(false);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.loadFile(path.join(__dirname, "..", "renderer", page));
  return window;
}

// 首页内容比窗口高时按钮会被截断，加载完成后按实际内容高度调整一次。
// 不同系统字体的行高有差异，写死高度不可靠，因此以渲染结果为准。
async function fitMainWindowToContent(window) {
  try {
    const contentHeight = await window.webContents.executeJavaScript(
      "document.body.scrollHeight",
    );
    if (window.isDestroyed() || !Number.isFinite(contentHeight)) return;
    const { workAreaSize } = screen.getDisplayMatching(window.getBounds());
    const frameHeight = window.getSize()[1] - window.getContentSize()[1];
    const maxHeight = Math.max(MAIN_WINDOW_MIN_HEIGHT, workAreaSize.height - frameHeight);
    const target = Math.min(Math.ceil(contentHeight), maxHeight);
    window.setContentSize(MAIN_WINDOW_WIDTH, Math.max(target, MAIN_WINDOW_MIN_HEIGHT));
    window.center();
    // 屏幕放不下时改为可滚动，避免底部按钮仍然点不到。
    if (contentHeight > target) {
      await window.webContents.insertCSS("body { overflow-y: auto; }");
    }
  } catch {
    // 测量失败时保留默认高度，不影响窗口显示。
  }
}

function createWindow() {
  mainWindow = createAppWindow(
    {
      width: MAIN_WINDOW_WIDTH,
      height: MAIN_WINDOW_DEFAULT_HEIGHT,
      useContentSize: true,
      resizable: false,
      show: false,
    },
    "index.html",
  );

  mainWindow.webContents.once("did-finish-load", async () => {
    await fitMainWindowToContent(mainWindow);
    if (!mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting && (isForcedBreakActive || settings.minimizeToTray)) {
      event.preventDefault();
      if (isForcedBreakActive) mainWindow.show();
      else mainWindow.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  mainWindow.show();
  mainWindow.focus();
}

function createSettingsWindow() {
  if (settingsWindow) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = createAppWindow(
    {
      width: 760,
      height: 560,
      minWidth: 640,
      minHeight: 460,
    },
    "settings.html",
  );
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

function createStatsWindow() {
  if (statsWindow) {
    statsWindow.show();
    statsWindow.focus();
    return;
  }
  statsWindow = createAppWindow(
    {
      width: 760,
      height: 520,
      minWidth: 620,
      minHeight: 420,
    },
    "stats.html",
  );
  statsWindow.on("closed", () => {
    statsWindow = null;
  });
}

function pickBreakMessage() {
  const messages = settings.breakMessages;
  if (!messages || messages.length === 0) return "";
  return messages[Math.floor(Math.random() * messages.length)];
}

function createTray() {
  const trayIcon = nativeImage
    .createFromPath(ICON_PATH)
    .resize({ width: 32, height: 32 });
  tray = new Tray(trayIcon);
  tray.setToolTip("TABreak");
  tray.on("click", showMainWindow);
  updateTrayMenu();
}

function updateTrayMenu() {
  if (!tray) return;
  const snapshot = timer.getSnapshot();
  const statusMs =
    snapshot.mode === "stopwatch" ? snapshot.elapsedMs : snapshot.remainingMs;
  const statusLabel =
    snapshot.state === "idle"
      ? "待机中"
      : `${formatState(snapshot.state)} ${formatDuration(statusMs)}`;
  const contextMenu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
    { type: "separator" },
    { label: "显示主界面", click: showMainWindow },
    { label: "设置", click: createSettingsWindow },
    { label: "统计", click: createStatsWindow },
    { type: "separator" },
    {
      label: "退出",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
  tray.setToolTip(`TABreak - ${statusLabel}`);
}

function broadcastState() {
  const snapshot = getRuntimeSnapshot();
  if (mainWindow) mainWindow.webContents.send("state-update", snapshot);
  updateTrayMenu();
  statusPusher.handleTimerChange(snapshot);
}

function getRuntimeSnapshot() {
  return { ...timer.getSnapshot(), breakMode: settings?.breakMode || "soft" };
}

function broadcastStats() {
  const summary = getStatsSummary();
  [mainWindow, settingsWindow, statsWindow].forEach((window) => {
    if (window && !window.isDestroyed())
      window.webContents.send("stats-update", summary);
  });
}

function enterForcedBreak() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  isForcedBreakActive = true;
  mainWindow.setResizable(true);
  mainWindow.setAlwaysOnTop(true, "screen-saver");
  mainWindow.setKiosk(true);
  mainWindow.show();
  mainWindow.focus();
}

function exitForcedBreak() {
  if (!isForcedBreakActive) return;
  isForcedBreakActive = false;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setKiosk(false);
  mainWindow.setAlwaysOnTop(false);
  mainWindow.setSize(400, 580);
  mainWindow.center();
  mainWindow.setResizable(false);
}

function presentBreakReminder() {
  if (timer.getSnapshot().state !== "focusEnded") return;
  showNotification({
    title: "该休息一下了",
    body: pickBreakMessage() || "已经专注了一段时间，起来走走吧",
    silent: !settings.soundEnabled,
    onClick: showMainWindow,
  });
  if (settings.breakMode === "force") {
    timer.startBreak();
    enterForcedBreak();
  } else {
    showMainWindow();
  }
}

function applyAutoLaunch(enabled) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
}

app.on("second-instance", () => {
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
  statusPusher.start();

  if (googleAuth.isConnected()) {
    googleCalendarSync.syncPendingSessions(settings);
  }

  timer.on("change", broadcastState);
  timer.on("focus-ended", () => {
    const snapshot = timer.getSnapshot();
    const durationMs =
      snapshot.mode === "stopwatch"
        ? snapshot.elapsedMs
        : snapshot.focusDurationMs;
    recordSession({
      durationMs,
      taskName: snapshot.taskName,
      startedAt: snapshot.startedAt,
      category: snapshot.focusCategory,
    });
    googleCalendarSync.syncPendingSessions(settings);
    broadcastStats();
    interruptionPolicy.waitUntilReady(() => settings, presentBreakReminder);
  });
  timer.on("break-ended", () => {
    exitForcedBreak();
    showNotification({
      title: "休息结束",
      body: "准备好了吗?要继续专注了吗?",
      silent: !settings.soundEnabled,
      onClick: showMainWindow,
    });
    showMainWindow();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  interruptionPolicy.cancel();
  statusPusher.stop();
});

app.on("window-all-closed", () => {
  // keep running in tray; do not quit
});

ipcMain.handle("get-state", () => getRuntimeSnapshot());

ipcMain.handle("set-durations", (_event, payload) =>
  timer.setDurations(payload),
);

ipcMain.handle("start-focus", (_event, payload) => {
  const { taskName, mode, focusCategory } =
    payload && typeof payload === "object" ? payload : { taskName: payload };
  const snapshot = timer.startFocus(taskName, mode, focusCategory);
  if (mainWindow) mainWindow.hide();
  return snapshot;
});

ipcMain.handle("start-break", () =>
  settings.breakMode === "force" ? getRuntimeSnapshot() : timer.startBreak(),
);

ipcMain.handle("continue-focus", () => {
  if (isForcedBreakActive) return getRuntimeSnapshot();
  const snapshot = timer.continueFocus();
  if (mainWindow) mainWindow.hide();
  return snapshot;
});

ipcMain.handle("complete-focus", () => timer.completeFocus());

ipcMain.handle("pause-focus", () => timer.pauseFocus());

ipcMain.handle("resume-focus", () => timer.resumeFocus());

ipcMain.handle("cancel-focus", () => timer.cancelFocus());

ipcMain.handle("get-autolaunch", () => settings.autoLaunch);

ipcMain.handle("set-autolaunch", (_event, enabled) => {
  settings.autoLaunch = enabled;
  saveSettings(settings);
  applyAutoLaunch(enabled);
  return settings.autoLaunch;
});

ipcMain.handle("get-settings", () => settings);

ipcMain.handle("set-settings", (_event, patch) => {
  const safePatch = patch && typeof patch === "object" ? patch : {};
  settings = mergeSettingsPatch(settings, safePatch);
  saveSettings(settings);
  if (
    Object.hasOwn(safePatch, "focusMinutes") ||
    Object.hasOwn(safePatch, "breakMinutes")
  ) {
    timer.setDurations({
      focusDurationMs: settings.focusMinutes * 60 * 1000,
      breakDurationMs: settings.breakMinutes * 60 * 1000,
    });
  }
  broadcastState();
  return settings;
});

ipcMain.handle("get-google-calendar-status", () => ({
  connected: googleAuth.isConnected(),
}));

ipcMain.handle("connect-google-calendar", async () => {
  const result = await googleAuth.connect({
    clientId: settings.googleCalendar.clientId,
    clientSecret: settings.googleCalendar.clientSecret,
  });
  if (result.success) {
    googleCalendarSync.syncPendingSessions(settings);
  }
  return result;
});

ipcMain.handle("disconnect-google-calendar", () => {
  googleAuth.clearToken();
  settings.googleCalendar.dedicatedCalendarId = null;
  saveSettings(settings);
  return { connected: false };
});

ipcMain.handle("get-spotify-status", () => ({
  connected: spotifyAuth.isConnected(),
}));

ipcMain.handle("connect-spotify", async () =>
  spotifyAuth.connect({ clientId: settings.spotify.clientId }),
);

ipcMain.handle("disconnect-spotify", () => {
  spotifyAuth.clearToken();
  return { connected: false };
});

ipcMain.handle("get-stats", () => getStatsSummary());

ipcMain.handle("open-settings-window", () => createSettingsWindow());

ipcMain.handle("open-stats-window", () => createStatsWindow());

ipcMain.handle("get-app-version", () => ({
  app: app.getVersion(),
  electron: process.versions.electron,
}));
