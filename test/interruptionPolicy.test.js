const assert = require('node:assert/strict');
const test = require('node:test');
const { InterruptionPolicy } = require('../src/main/interruptionPolicy');

test('waits until fullscreen and meeting checks are clear', async () => {
  let fullscreenChecks = 0;
  const policy = new InterruptionPolicy({
    isFullscreenActive: async () => fullscreenChecks++ === 0,
    isMeetingActive: async () => false,
    checkIntervalMs: 1,
  });

  await new Promise((resolve) => {
    policy.waitUntilReady(
      () => ({ autoSilenceFullscreen: true, quietDuringMeetings: true }),
      resolve
    );
  });

  assert.equal(fullscreenChecks, 2);
  policy.cancel();
});

test('cancel prevents a delayed callback', async () => {
  let called = false;
  const policy = new InterruptionPolicy({
    isFullscreenActive: async () => true,
    isMeetingActive: async () => false,
    checkIntervalMs: 1,
  });
  policy.waitUntilReady(
    () => ({ autoSilenceFullscreen: true, quietDuringMeetings: false }),
    () => { called = true; }
  );
  policy.cancel();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(called, false);
});
