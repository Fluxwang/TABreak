const path = require('path');
const { readJson, writeJsonAtomic } = require('./jsonStore');

function getSettingsPath() {
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'settings.json');
}

const DEFAULTS = {
  autoLaunch: true,
  minimizeToTray: true,
  focusMinutes: 45,
  breakMinutes: 10,
  breakMode: 'force',
  soundEnabled: true,
  breakMessages: [
    '站起来，伸个懒腰吧',
    '看看窗外六米以外的地方，让眼睛松一松',
    '接杯水，顺便走两步',
    '深呼吸三次，把肩膀放下来',
  ],
  autoSilenceFullscreen: true,
  quietDuringMeetings: false,
  googleCalendar: {
    clientId: '',
    clientSecret: '',
    calendarTarget: 'dedicated',
    dedicatedCalendarId: null,
  },
  webSync: {
    enabled: false,
    endpoint: '',
    secret: '',
  },
  // 走 Authorization Code + PKCE，因此只需要 Client ID，没有 clientSecret 可存。
  spotify: {
    enabled: false,
    clientId: '',
  },
};

// 嵌套设置在 IPC 里以局部补丁形式到达，需要与现有值合并而非整体替换。
const NESTED_KEYS = ['googleCalendar', 'webSync', 'spotify'];

function numberInRange(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
}

function normalizeSettings(value = {}) {
  const googleCalendar = value.googleCalendar || {};
  const webSync = value.webSync || {};
  const spotify = value.spotify || {};
  return {
    autoLaunch: typeof value.autoLaunch === 'boolean' ? value.autoLaunch : DEFAULTS.autoLaunch,
    minimizeToTray: typeof value.minimizeToTray === 'boolean' ? value.minimizeToTray : DEFAULTS.minimizeToTray,
    focusMinutes: numberInRange(value.focusMinutes, DEFAULTS.focusMinutes, 1, 600),
    breakMinutes: numberInRange(value.breakMinutes, DEFAULTS.breakMinutes, 1, 120),
    breakMode: ['force', 'soft'].includes(value.breakMode) ? value.breakMode : DEFAULTS.breakMode,
    soundEnabled: typeof value.soundEnabled === 'boolean' ? value.soundEnabled : DEFAULTS.soundEnabled,
    breakMessages: Array.isArray(value.breakMessages)
      ? value.breakMessages.filter((message) => typeof message === 'string').map((message) => message.trim()).filter(Boolean).slice(0, 50)
      : [...DEFAULTS.breakMessages],
    autoSilenceFullscreen: typeof value.autoSilenceFullscreen === 'boolean'
      ? value.autoSilenceFullscreen
      : DEFAULTS.autoSilenceFullscreen,
    quietDuringMeetings: typeof value.quietDuringMeetings === 'boolean'
      ? value.quietDuringMeetings
      : DEFAULTS.quietDuringMeetings,
    googleCalendar: {
      clientId: typeof googleCalendar.clientId === 'string' ? googleCalendar.clientId.trim() : '',
      clientSecret: typeof googleCalendar.clientSecret === 'string' ? googleCalendar.clientSecret.trim() : '',
      calendarTarget: ['primary', 'dedicated'].includes(googleCalendar.calendarTarget)
        ? googleCalendar.calendarTarget
        : DEFAULTS.googleCalendar.calendarTarget,
      dedicatedCalendarId: typeof googleCalendar.dedicatedCalendarId === 'string'
        ? googleCalendar.dedicatedCalendarId
        : null,
    },
    webSync: {
      enabled: typeof webSync.enabled === 'boolean' ? webSync.enabled : DEFAULTS.webSync.enabled,
      endpoint: typeof webSync.endpoint === 'string' ? webSync.endpoint.trim() : '',
      secret: typeof webSync.secret === 'string' ? webSync.secret.trim() : '',
    },
    spotify: {
      enabled: typeof spotify.enabled === 'boolean' ? spotify.enabled : DEFAULTS.spotify.enabled,
      clientId: typeof spotify.clientId === 'string' ? spotify.clientId.trim() : '',
    },
  };
}

function mergeSettingsPatch(settings, patch) {
  const safePatch = patch && typeof patch === 'object' ? patch : {};
  const merged = { ...settings, ...safePatch };
  NESTED_KEYS.forEach((key) => {
    if (safePatch[key]) merged[key] = { ...settings[key], ...safePatch[key] };
  });
  return normalizeSettings(merged);
}

function loadSettings() {
  return normalizeSettings(readJson(getSettingsPath(), {}));
}

function saveSettings(settings) {
  writeJsonAtomic(getSettingsPath(), normalizeSettings(settings));
}

module.exports = { DEFAULTS, loadSettings, mergeSettingsPatch, normalizeSettings, saveSettings };
