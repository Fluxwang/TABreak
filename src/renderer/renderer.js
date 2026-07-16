const statusLabelEl = document.getElementById('statusLabel');
const countdownEl = document.getElementById('countdown');
const focusMinutesEl = document.getElementById('focusMinutes');
const breakMinutesEl = document.getElementById('breakMinutes');
const durationsEl = document.getElementById('durations');
const actionButtonEl = document.getElementById('actionButton');
const secondaryButtonEl = document.getElementById('secondaryButton');
const autoLaunchEl = document.getElementById('autoLaunch');

const STATE_LABELS = {
  idle: '待机中',
  focusing: '专注中',
  paused: '已暂停',
  focusEnded: '该休息一下了',
  breaking: '休息中',
  breakEnded: '休息结束了',
};

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const s = (totalSeconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function setButton(el, { text, onclick, visible = true }) {
  el.textContent = text || '';
  el.onclick = onclick || null;
  el.disabled = !onclick;
  el.classList.toggle('hidden', !visible);
}

function render(snapshot) {
  statusLabelEl.textContent = STATE_LABELS[snapshot.state] || '';
  countdownEl.textContent = snapshot.state === 'idle' ? '--:--' : formatDuration(snapshot.remainingMs);

  const isIdle = snapshot.state === 'idle';
  durationsEl.style.display = isIdle ? 'flex' : 'none';
  if (isIdle) {
    focusMinutesEl.value = Math.round(snapshot.focusDurationMs / 60000);
    breakMinutesEl.value = Math.round(snapshot.breakDurationMs / 60000);
  }

  switch (snapshot.state) {
    case 'idle':
      setButton(actionButtonEl, { text: '开始专注', onclick: onStartFocus });
      setButton(secondaryButtonEl, { visible: false });
      break;
    case 'focusing':
      setButton(actionButtonEl, { text: '暂停', onclick: onPauseFocus });
      setButton(secondaryButtonEl, { text: '重新开始', onclick: onCancelFocus });
      break;
    case 'paused':
      setButton(actionButtonEl, { text: '继续', onclick: onResumeFocus });
      setButton(secondaryButtonEl, { text: '重新开始', onclick: onCancelFocus });
      break;
    case 'focusEnded':
      setButton(actionButtonEl, { text: '休息一下', onclick: onStartBreak });
      setButton(secondaryButtonEl, { visible: false });
      break;
    case 'breaking':
      setButton(actionButtonEl, { text: '提前结束休息', onclick: onContinueFocus });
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

async function onStartFocus() {
  const focusDurationMs = Math.max(1, Number(focusMinutesEl.value) || 60) * 60 * 1000;
  const breakDurationMs = Math.max(1, Number(breakMinutesEl.value) || 15) * 60 * 1000;
  await window.api.setDurations({ focusDurationMs, breakDurationMs });
  await window.api.startFocus();
}

async function onStartBreak() {
  await window.api.startBreak();
}

async function onContinueFocus() {
  await window.api.continueFocus();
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

async function init() {
  const snapshot = await window.api.getState();
  render(snapshot);

  const autoLaunch = await window.api.getAutoLaunch();
  autoLaunchEl.checked = autoLaunch;
  autoLaunchEl.onchange = () => window.api.setAutoLaunch(autoLaunchEl.checked);

  window.api.onStateUpdate(render);
}

init();
