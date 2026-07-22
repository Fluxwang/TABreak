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

test('stopwatch counts elapsed time upward', () => {
  const originalNow = Date.now;
  let now = 5_000;
  Date.now = () => now;
  try {
    const timer = new TimerEngine();
    timer.startFocus('write', 'stopwatch');
    assert.equal(timer.getSnapshot().mode, 'stopwatch');
    assert.equal(timer.getSnapshot().elapsedMs, 0);
    now += 30_000;
    timer._tick();
    assert.equal(timer.getSnapshot().state, 'focusing');
    assert.equal(timer.getSnapshot().elapsedMs, 30_000);
    timer._clearInterval();
  } finally {
    Date.now = originalNow;
  }
});

test('stopwatch pause and resume preserve accumulated elapsed', () => {
  const originalNow = Date.now;
  let now = 5_000;
  Date.now = () => now;
  try {
    const timer = new TimerEngine();
    timer.startFocus('write', 'stopwatch');
    now += 20_000;
    timer.pauseFocus();
    assert.equal(timer.getSnapshot().state, 'paused');
    assert.equal(timer.getSnapshot().elapsedMs, 20_000);
    now += 60_000; // time passing while paused should not count
    timer.resumeFocus();
    now += 10_000;
    timer._tick();
    assert.equal(timer.getSnapshot().elapsedMs, 30_000);
    timer._clearInterval();
  } finally {
    Date.now = originalNow;
  }
});

test('completeFocus ends a stopwatch session and emits focus-ended', () => {
  const originalNow = Date.now;
  let now = 5_000;
  Date.now = () => now;
  try {
    const timer = new TimerEngine();
    let ended = false;
    timer.on('focus-ended', () => { ended = true; });
    timer.startFocus('write', 'stopwatch');
    now += 45_000;
    timer.completeFocus();
    assert.equal(timer.getSnapshot().state, 'focusEnded');
    assert.equal(timer.getSnapshot().elapsedMs, 45_000);
    assert.equal(ended, true);
  } finally {
    Date.now = originalNow;
  }
});

test('completeFocus is a no-op in countdown mode', () => {
  const timer = new TimerEngine();
  timer.setDurations({ focusDurationMs: 60_000 });
  timer.startFocus('x', 'countdown');
  timer.completeFocus();
  assert.equal(timer.getSnapshot().state, 'focusing');
  timer._clearInterval();
});

test('rejects invalid duration values', () => {
  const timer = new TimerEngine();
  const original = timer.focusDurationMs;
  timer.setDurations({ focusDurationMs: Number.NaN });
  assert.equal(timer.focusDurationMs, original);
});
