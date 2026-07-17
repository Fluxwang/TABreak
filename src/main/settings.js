const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function getSettingsPath() {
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
};

function loadSettings() {
  try {
    const raw = fs.readFileSync(getSettingsPath(), 'utf-8');
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(settings) {
  fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), 'utf-8');
}

module.exports = { loadSettings, saveSettings };
