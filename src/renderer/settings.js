const navItems = [...document.querySelectorAll('.navitem')];
const panels = [...document.querySelectorAll('.tab-panel')];

const focusRangeEl = document.getElementById('focusRange');
const focusAmountEl = document.getElementById('focusAmount');
const focusCustomEl = document.getElementById('focusCustom');
const breakRangeEl = document.getElementById('breakRange');
const breakAmountEl = document.getElementById('breakAmount');
const swAutoLaunchEl = document.getElementById('swAutoLaunch');
const swMinimizeToTrayEl = document.getElementById('swMinimizeToTray');
const segBreakModeEl = document.getElementById('segBreakMode');
const swSoundEl = document.getElementById('swSound');
const breakMessagesEl = document.getElementById('breakMessages');
const swFullscreenSilenceEl = document.getElementById('swFullscreenSilence');
const swMeetingQuietEl = document.getElementById('swMeetingQuiet');
const gcalClientIdEl = document.getElementById('gcalClientId');
const gcalClientSecretEl = document.getElementById('gcalClientSecret');
const gcalStatusTextEl = document.getElementById('gcalStatusText');
const gcalConnectBtnEl = document.getElementById('gcalConnectBtn');
const segCalendarTargetEl = document.getElementById('segCalendarTarget');
const swSpotifyEl = document.getElementById('swSpotify');
const spotifyClientIdEl = document.getElementById('spotifyClientId');
const spotifyStatusTextEl = document.getElementById('spotifyStatusText');
const spotifyConnectBtnEl = document.getElementById('spotifyConnectBtn');
const swWebSyncEl = document.getElementById('swWebSync');
const webSyncEndpointEl = document.getElementById('webSyncEndpoint');
const webSyncSecretEl = document.getElementById('webSyncSecret');
const aboutVersionEl = document.getElementById('aboutVersion');
const cardCountEl = document.getElementById('cardCount');
const cardDurationEl = document.getElementById('cardDuration');
const cardStreakEl = document.getElementById('cardStreak');
const barsEl = document.getElementById('bars');
const statsElements = { bars: barsEl, count: cardCountEl, duration: cardDurationEl, streak: cardStreakEl };

function initTabs() {
  navItems.forEach((btn) => {
    btn.onclick = () => {
      const tab = btn.dataset.tab;
      navItems.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== tab));
    };
  });
  navItems[0].classList.add('active');
}

function setSwitch(el, on) {
  el.classList.toggle('on', on);
}

function isOn(el) {
  return el.classList.contains('on');
}

function highlightPreset(container, value) {
  container.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.value) === value);
  });
}

const THUMB_SIZE = 18;

function layoutPresets(rangeEl, container) {
  const min = Number(rangeEl.min);
  const max = Number(rangeEl.max);
  container.querySelectorAll('.preset-btn').forEach((btn) => {
    const percent = (Number(btn.dataset.value) - min) / (max - min);
    btn.style.left = `calc((100% - ${THUMB_SIZE}px) * ${percent} + ${THUMB_SIZE / 2}px)`;
  });
}

function highlightSeg(container, value) {
  container.querySelectorAll('.seg-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === value);
  });
}

async function init() {
  window.uiShared.initTheme();
  initTabs();

  const settings = await window.api.getSettings();
  const autoLaunch = await window.api.getAutoLaunch();

  focusRangeEl.value = settings.focusMinutes;
  focusCustomEl.value = settings.focusMinutes;
  focusAmountEl.textContent = `${settings.focusMinutes} 分钟`;
  layoutPresets(focusRangeEl, document.querySelector('[data-presets="focus"]'));
  highlightPreset(document.querySelector('[data-presets="focus"]'), settings.focusMinutes);

  breakRangeEl.value = settings.breakMinutes;
  breakAmountEl.textContent = `${settings.breakMinutes} 分钟`;
  layoutPresets(breakRangeEl, document.querySelector('[data-presets="break"]'));
  highlightPreset(document.querySelector('[data-presets="break"]'), settings.breakMinutes);

  setSwitch(swAutoLaunchEl, autoLaunch);
  setSwitch(swMinimizeToTrayEl, settings.minimizeToTray);
  highlightSeg(segBreakModeEl, settings.breakMode);
  setSwitch(swSoundEl, settings.soundEnabled);
  breakMessagesEl.value = settings.breakMessages.join('\n');
  setSwitch(swFullscreenSilenceEl, settings.autoSilenceFullscreen);
  setSwitch(swMeetingQuietEl, settings.quietDuringMeetings);

  gcalClientIdEl.value = settings.googleCalendar.clientId;
  gcalClientSecretEl.value = settings.googleCalendar.clientSecret;
  highlightSeg(segCalendarTargetEl, settings.googleCalendar.calendarTarget);

  setSwitch(swSpotifyEl, settings.spotify.enabled);
  spotifyClientIdEl.value = settings.spotify.clientId;
  setSwitch(swWebSyncEl, settings.webSync.enabled);
  webSyncEndpointEl.value = settings.webSync.endpoint;
  webSyncSecretEl.value = settings.webSync.secret;

  const version = await window.api.getAppVersion();
  aboutVersionEl.textContent = `版本 ${version.app} · Electron ${version.electron}`;

  function setFocusMinutes(value) {
    focusRangeEl.value = value;
    focusCustomEl.value = value;
    focusAmountEl.textContent = `${value} 分钟`;
    highlightPreset(document.querySelector('[data-presets="focus"]'), value);
    window.api.setSettings({ focusMinutes: value });
  }

  focusRangeEl.oninput = () => {
    const value = Number(focusRangeEl.value);
    focusCustomEl.value = value;
    focusAmountEl.textContent = `${value} 分钟`;
    highlightPreset(document.querySelector('[data-presets="focus"]'), value);
  };
  focusRangeEl.onchange = () => {
    window.api.setSettings({ focusMinutes: Number(focusRangeEl.value) });
  };
  document.querySelector('[data-presets="focus"]').querySelectorAll('.preset-btn').forEach((btn) => {
    btn.onclick = () => setFocusMinutes(Number(btn.dataset.value));
  });
  focusCustomEl.onchange = () => {
    const value = Math.max(1, Math.round(Number(focusCustomEl.value)) || 1);
    setFocusMinutes(value);
  };

  breakRangeEl.oninput = () => {
    const value = Number(breakRangeEl.value);
    breakAmountEl.textContent = `${value} 分钟`;
    highlightPreset(document.querySelector('[data-presets="break"]'), value);
  };
  breakRangeEl.onchange = () => {
    window.api.setSettings({ breakMinutes: Number(breakRangeEl.value) });
  };
  document.querySelector('[data-presets="break"]').querySelectorAll('.preset-btn').forEach((btn) => {
    btn.onclick = () => {
      const value = Number(btn.dataset.value);
      breakRangeEl.value = value;
      breakAmountEl.textContent = `${value} 分钟`;
      highlightPreset(document.querySelector('[data-presets="break"]'), value);
      window.api.setSettings({ breakMinutes: value });
    };
  });

  swAutoLaunchEl.onclick = () => {
    const next = !isOn(swAutoLaunchEl);
    setSwitch(swAutoLaunchEl, next);
    window.api.setAutoLaunch(next);
  };
  swMinimizeToTrayEl.onclick = () => {
    const next = !isOn(swMinimizeToTrayEl);
    setSwitch(swMinimizeToTrayEl, next);
    window.api.setSettings({ minimizeToTray: next });
  };

  segBreakModeEl.querySelectorAll('.seg-opt').forEach((btn) => {
    btn.onclick = () => {
      highlightSeg(segBreakModeEl, btn.dataset.value);
      window.api.setSettings({ breakMode: btn.dataset.value });
    };
  });

  swSoundEl.onclick = () => {
    const next = !isOn(swSoundEl);
    setSwitch(swSoundEl, next);
    window.api.setSettings({ soundEnabled: next });
  };

  breakMessagesEl.onchange = () => {
    const lines = breakMessagesEl.value.split('\n').map((line) => line.trim()).filter(Boolean);
    window.api.setSettings({ breakMessages: lines });
  };

  swFullscreenSilenceEl.onclick = () => {
    const next = !isOn(swFullscreenSilenceEl);
    setSwitch(swFullscreenSilenceEl, next);
    window.api.setSettings({ autoSilenceFullscreen: next });
  };
  swMeetingQuietEl.onclick = () => {
    const next = !isOn(swMeetingQuietEl);
    setSwitch(swMeetingQuietEl, next);
    window.api.setSettings({ quietDuringMeetings: next });
  };

  gcalClientIdEl.onchange = () => {
    window.api.setSettings({ googleCalendar: { clientId: gcalClientIdEl.value.trim() } });
  };
  gcalClientSecretEl.onchange = () => {
    window.api.setSettings({ googleCalendar: { clientSecret: gcalClientSecretEl.value.trim() } });
  };
  swWebSyncEl.onclick = () => {
    const next = !isOn(swWebSyncEl);
    setSwitch(swWebSyncEl, next);
    window.api.setSettings({ webSync: { enabled: next } });
  };
  webSyncEndpointEl.onchange = () => {
    window.api.setSettings({ webSync: { endpoint: webSyncEndpointEl.value.trim() } });
  };
  webSyncSecretEl.onchange = () => {
    window.api.setSettings({ webSync: { secret: webSyncSecretEl.value.trim() } });
  };
  swSpotifyEl.onclick = () => {
    const next = !isOn(swSpotifyEl);
    setSwitch(swSpotifyEl, next);
    window.api.setSettings({ spotify: { enabled: next } });
  };
  spotifyClientIdEl.onchange = () => {
    window.api.setSettings({ spotify: { clientId: spotifyClientIdEl.value.trim() } });
  };

  segCalendarTargetEl.querySelectorAll('.seg-opt').forEach((btn) => {
    btn.onclick = () => {
      highlightSeg(segCalendarTargetEl, btn.dataset.value);
      window.api.setSettings({ googleCalendar: { calendarTarget: btn.dataset.value } });
    };
  });

  function renderGoogleCalendarStatus(connected) {
    gcalStatusTextEl.textContent = connected ? '已连接' : '未连接';
    gcalConnectBtnEl.textContent = connected ? '断开' : '连接';
    gcalConnectBtnEl.classList.toggle('connected', connected);
    gcalConnectBtnEl.dataset.connected = connected ? '1' : '';
  }

  const gcalStatus = await window.api.getGoogleCalendarStatus();
  renderGoogleCalendarStatus(gcalStatus.connected);

  gcalConnectBtnEl.onclick = async () => {
    if (gcalConnectBtnEl.dataset.connected) {
      await window.api.disconnectGoogleCalendar();
      renderGoogleCalendarStatus(false);
      return;
    }
    gcalConnectBtnEl.disabled = true;
    gcalStatusTextEl.textContent = '等待浏览器授权中…';
    const result = await window.api.connectGoogleCalendar();
    gcalConnectBtnEl.disabled = false;
    if (result.success) {
      renderGoogleCalendarStatus(true);
    } else {
      renderGoogleCalendarStatus(false);
      gcalStatusTextEl.textContent = result.error || '连接失败';
    }
  };

  function renderSpotifyStatus(connected) {
    spotifyStatusTextEl.textContent = connected ? '已连接' : '未连接';
    spotifyConnectBtnEl.textContent = connected ? '断开' : '连接';
    spotifyConnectBtnEl.classList.toggle('connected', connected);
    spotifyConnectBtnEl.dataset.connected = connected ? '1' : '';
  }

  const spotifyStatus = await window.api.getSpotifyStatus();
  renderSpotifyStatus(spotifyStatus.connected);

  spotifyConnectBtnEl.onclick = async () => {
    if (spotifyConnectBtnEl.dataset.connected) {
      await window.api.disconnectSpotify();
      renderSpotifyStatus(false);
      return;
    }
    spotifyConnectBtnEl.disabled = true;
    spotifyStatusTextEl.textContent = '等待浏览器授权中…';
    const result = await window.api.connectSpotify();
    spotifyConnectBtnEl.disabled = false;
    if (result.success) {
      renderSpotifyStatus(true);
    } else {
      renderSpotifyStatus(false);
      spotifyStatusTextEl.textContent = result.error || '连接失败';
    }
  };

  const stats = await window.api.getStats();
  window.uiShared.renderStats(stats, statsElements);
  window.api.onStatsUpdate((summary) => window.uiShared.renderStats(summary, statsElements));
}

init();
