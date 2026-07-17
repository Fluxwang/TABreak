const assert = require('node:assert/strict');
const test = require('node:test');
const { TimerEngine } = require('../src/main/timer');

test('uses wall-clock time after a delayed tick', () => {
  const originalNow = Date.now;
  let now = 1_000;
  Date.now = () => now;
  try {
    const timer = new TimerEngine();
    timer.setDurations({ focusDurationMs: 60_000 });
    timer.startFocus('test');
    timer._clearInterval();
    now += 60_001;
    timer._tick();
    assert.equal(timer.getSnapshot().state, 'focusEnded');
    assert.equal(timer.getSnapshot().remainingMs, 0);
  } finally {
    Date.now = originalNow;
  }
});

test('pause and resume preserve the remaining duration', () => {
  const originalNow = Date.now;
  let now = 10_000;
  Date.now = () => now;
  try {
    const timer = new TimerEngine();
    timer.setDurations({ focusDurationMs: 60_000 });
    timer.startFocus();
    now += 15_000;
    timer.pauseFocus();
    assert.equal(timer.getSnapshot().remainingMs, 45_000);
    now += 30_000;
    timer.resumeFocus();
    timer._clearInterval();
    now += 45_001;
    timer._tick();
    assert.equal(timer.getSnapshot().state, 'focusEnded');
  } finally {
    Date.now = originalNow;
  }
});

test('rejects invalid duration values', () => {
  const timer = new TimerEngine();
  const original = timer.focusDurationMs;
  timer.setDurations({ focusDurationMs: Number.NaN });
  assert.equal(timer.focusDurationMs, original);
});
