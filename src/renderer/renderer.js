const viewIdleEl = document.getElementById('viewIdle');
const viewRunningEl = document.getElementById('viewRunning');

const idlePreviewTimeEl = document.getElementById('idlePreviewTime');
const idlePreviewCaptionEl = document.getElementById('idlePreviewCaption');
const modeToggleEl = document.getElementById('modeToggle');
const presetsEl = document.getElementById('presets');
const categorySelectEl = document.getElementById('categorySelect');
const taskInputEl = document.getElementById('taskInput');
const startButtonEl = document.getElementById('startButton');
const ringDotsEl = document.getElementById('ringDots');

const statusDotEl = document.getElementById('statusDot');
const statusTextEl = document.getElementById('statusText');
const taskBannerEl = document.getElementById('taskBanner');
const countdownEl = document.getElementById('countdown');
const ringCaptionEl = document.getElementById('ringCaption');
const ringProgressEl = document.getElementById('ringProgress');
const actionButtonEl = document.getElementById('actionButton');
const secondaryButtonEl = document.getElementById('secondaryButton');

const statsEl = document.getElementById('stats');
const settingsButtonEl = document.getElementById('settingsButton');
const autoLaunchEl = document.getElementById('autoLaunch');

const RING_RADIUS = 86;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

let selectedMinutes = 45;
let selectedMode = 'countdown';

const STATUS_DOT_STATE = {
  focusing: 'active',
  paused: 'idle',
  focusEnded: 'active',
  breaking: 'active',
  breakEnded: 'active',
};

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const s = (totalSeconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function setButton(el, { text, onclick, visible = true } = {}) {
  el.textContent = text || '';
  el.onclick = onclick || null;
  el.disabled = !onclick;
  el.classList.toggle('hidden', !visible);
}

function setRingDots() {
  const dotCount = 44;
  const gap = RING_CIRCUMFERENCE / dotCount;
  ringDotsEl.setAttribute('stroke-dasharray', `0 ${gap}`);
}

function setRingProgress(progress) {
  const clamped = Math.min(1, Math.max(0, progress));
  ringProgressEl.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
  ringProgressEl.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * (1 - clamped)));
}

function renderIdlePreview() {
  const isStopwatch = selectedMode === 'stopwatch';
  presetsEl.classList.toggle('hidden', isStopwatch);
  idlePreviewCaptionEl.textContent = isStopwatch ? '正计时' : '预计时长';
  idlePreviewTimeEl.textContent = isStopwatch
    ? '00:00'
    : `${String(selectedMinutes).padStart(2, '0')}:00`;
  [...presetsEl.querySelectorAll('.preset')].forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.minutes) === selectedMinutes);
  });
}

function renderRunning(snapshot) {
  const { state, mode, remainingMs, elapsedMs, focusDurationMs, breakDurationMs, taskName } = snapshot;
  const isBreak = state === 'breaking' || state === 'breakEnded';
  const isStopwatch = mode === 'stopwatch' && !isBreak;
  const totalMs = isBreak ? breakDurationMs : focusDurationMs;
  const elapsedMinutes = isStopwatch
    ? Math.max(0, Math.round(elapsedMs / 60000))
    : Math.max(0, Math.round((totalMs - remainingMs) / 60000));

  statusDotEl.dataset.state = STATUS_DOT_STATE[state] || 'active';

  switch (state) {
    case 'focusing':
      statusTextEl.innerHTML = `专注中 · 已坚持 <span class="accent">${elapsedMinutes}</span> 分钟`;
      break;
    case 'paused':
      statusTextEl.innerHTML = `已暂停 · 已坚持 <span class="accent">${elapsedMinutes}</span> 分钟`;
      break;
    case 'focusEnded':
      statusTextEl.textContent = '该休息一下了';
      break;
    case 'breaking':
      statusTextEl.innerHTML = `休息中 · 已坚持 <span class="accent">${elapsedMinutes}</span> 分钟`;
      break;
    case 'breakEnded':
      statusTextEl.textContent = '休息结束了';
      break;
    default:
      statusTextEl.textContent = '';
  }

  const showTask = Boolean(taskName) && !isBreak;
  taskBannerEl.textContent = showTask ? taskName : '';
  taskBannerEl.classList.toggle('hidden', !showTask);

  if (state === 'breakEnded') {
    countdownEl.textContent = '00:00';
  } else if (state === 'focusEnded') {
    countdownEl.textContent = isStopwatch ? formatDuration(elapsedMs) : '00:00';
  } else if (isStopwatch) {
    countdownEl.textContent = formatDuration(elapsedMs);
  } else {
    countdownEl.textContent = formatDuration(remainingMs);
  }

  ringCaptionEl.textContent = state === 'focusEnded'
    ? '专注完成'
    : state === 'breakEnded'
      ? '休息完成'
      : isStopwatch
        ? '已用时'
        : '剩余';

  const progress = (state === 'focusEnded' || state === 'breakEnded')
    ? 1
    : isStopwatch
      ? 0
      : totalMs > 0 ? (totalMs - remainingMs) / totalMs : 0;
  setRingProgress(progress);

  switch (state) {
    case 'focusing':
      if (isStopwatch) {
        setButton(actionButtonEl, { text: '完成', onclick: onCompleteFocus });
        setButton(secondaryButtonEl, { text: '暂停', onclick: onPauseFocus });
      } else {
        setButton(actionButtonEl, { text: '暂停', onclick: onPauseFocus });
        setButton(secondaryButtonEl, { text: '重新开始', onclick: onCancelFocus });
      }
      break;
    case 'paused':
      if (isStopwatch) {
        setButton(actionButtonEl, { text: '完成', onclick: onCompleteFocus });
        setButton(secondaryButtonEl, { text: '继续', onclick: onResumeFocus });
      } else {
        setButton(actionButtonEl, { text: '继续', onclick: onResumeFocus });
        setButton(secondaryButtonEl, { text: '重新开始', onclick: onCancelFocus });
      }
      break;
    case 'focusEnded':
      setButton(actionButtonEl, snapshot.breakMode === 'force'
        ? { visible: false }
        : { text: '休息一下', onclick: onStartBreak });
      setButton(secondaryButtonEl, { visible: false });
      break;
    case 'breaking':
      setButton(actionButtonEl, snapshot.breakMode === 'force'
        ? { visible: false }
        : { text: '提前结束休息', onclick: onContinueFocus });
      setButton(secondaryButtonEl, { visible: false });
      break;
    case 'breakEnded':
      setButton(actionButtonEl, { text: '继续专注', onclick: onContinueFocus });
      setButton(secondaryButtonEl, { visible: false });
      break;
    default:
      break;
  }
}

function render(snapshot) {
  const isIdle = snapshot.state === 'idle';
  viewIdleEl.classList.toggle('hidden', !isIdle);
  viewRunningEl.classList.toggle('hidden', isIdle);

  if (isIdle) {
    if (snapshot.focusDurationMs) {
      selectedMinutes = Math.round(snapshot.focusDurationMs / 60000);
    }
    renderIdlePreview();
  } else {
    renderRunning(snapshot);
  }
}

function onSelectPreset(minutes) {
  selectedMinutes = minutes;
  renderIdlePreview();
}

async function onStartFocus() {
  if (selectedMode === 'countdown') {
    const focusDurationMs = selectedMinutes * 60 * 1000;
    await window.api.setDurations({ focusDurationMs });
  }
  await window.api.startFocus(taskInputEl.value.trim(), selectedMode, categorySelectEl.value);
}

async function onStartBreak() {
  await window.api.startBreak();
}

async function onContinueFocus() {
  await window.api.continueFocus();
}

async function onCompleteFocus() {
  await window.api.completeFocus();
}

async function onPauseFocus() {
  await window.api.pauseFocus();
}

async function onResumeFocus() {
  await window.api.resumeFocus();
}

async function onCancelFocus() {
  await window.api.cancelFocus();
}

function renderFooterStats(summary) {
  const hours = Math.floor(summary.todayMinutes / 60);
  const minutes = summary.todayMinutes % 60;
  statsEl.textContent = `今日已专注 ${hours}h ${minutes}m · 连续 ${summary.streakDays} 天`;
}

function initPresets() {
  presetsEl.querySelectorAll('.preset').forEach((btn) => {
    btn.onclick = () => onSelectPreset(Number(btn.dataset.minutes));
  });
  renderIdlePreview();
}

function initModeToggle() {
  modeToggleEl.querySelectorAll('.mode-option').forEach((btn) => {
    btn.onclick = () => {
      selectedMode = btn.dataset.mode === 'stopwatch' ? 'stopwatch' : 'countdown';
      modeToggleEl.querySelectorAll('.mode-option').forEach((el) => {
        el.classList.toggle('active', el.dataset.mode === selectedMode);
      });
      renderIdlePreview();
    };
  });
}

startButtonEl.onclick = onStartFocus;
settingsButtonEl.onclick = () => window.api.openSettingsWindow();

async function init() {
  setRingDots();
  initPresets();
  initModeToggle();
  window.uiShared.initTheme();

  const [snapshot, summary] = await Promise.all([window.api.getState(), window.api.getStats()]);
  render(snapshot);
  renderFooterStats(summary);

  const autoLaunch = await window.api.getAutoLaunch();
  autoLaunchEl.checked = autoLaunch;
  autoLaunchEl.onchange = () => window.api.setAutoLaunch(autoLaunchEl.checked);

  window.api.onStateUpdate(render);
  window.api.onStatsUpdate(renderFooterStats);
}

init();
