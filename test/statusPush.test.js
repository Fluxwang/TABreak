const assert = require('node:assert/strict');
const test = require('node:test');
const { createStatusPusher } = require('../src/main/statusPush');

const ENABLED = { enabled: true, endpoint: 'https://status.example/api/status', secret: 's3cret' };

const SNAPSHOT = {
  state: 'focusing',
  mode: 'countdown',
  remainingMs: 2_700_000,
  elapsedMs: 0,
  focusDurationMs: 2_700_000,
  breakDurationMs: 600_000,
  taskName: '重构状态面板',
  startedAt: 1_700_000_000_000,
};

const STATS = {
  todayCount: 3,
  todayMinutes: 130,
  streakDays: 4,
  week: [{ day: '一', minutes: 138, today: false }],
};

function makePusher({ webSync = ENABLED, snapshot = SNAPSHOT, heartbeatMs, send } = {}) {
  const sent = [];
  const pusher = createStatusPusher({
    getSettings: () => ({ webSync }),
    getSnapshot: () => snapshot,
    getStats: () => STATS,
    send: send || ((request) => { sent.push(request); return Promise.resolve(); }),
    heartbeatMs,
  });
  return { pusher, sent };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('sends the protocol payload to the configured endpoint', async () => {
  const { pusher, sent } = makePusher();

  pusher.handleTimerChange(SNAPSHOT);
  await settle();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].endpoint, ENABLED.endpoint);
  assert.equal(sent[0].secret, ENABLED.secret);
  assert.deepEqual(sent[0].payload, {
    state: 'focusing',
    mode: 'countdown',
    taskName: '重构状态面板',
    remainingMs: 2_700_000,
    elapsedMs: 0,
    focusDurationMs: 2_700_000,
    stats: { todayMinutes: 130, todayCount: 3, week: STATS.week },
  });
});

test('pushes once per state transition, not on every change event', async () => {
  const { pusher, sent } = makePusher();

  pusher.handleTimerChange({ ...SNAPSHOT, remainingMs: 2_700_000 });
  pusher.handleTimerChange({ ...SNAPSHOT, remainingMs: 2_699_000 });
  pusher.handleTimerChange({ ...SNAPSHOT, remainingMs: 2_698_000 });
  await settle();
  assert.equal(sent.length, 1, '同一状态下的每秒变更事件不应重复推送');

  pusher.handleTimerChange({ ...SNAPSHOT, state: 'paused' });
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.state, 'paused');
});

test('heartbeats while running regardless of focus state', async () => {
  const idle = { ...SNAPSHOT, state: 'idle' };
  const { pusher, sent } = makePusher({ snapshot: idle, heartbeatMs: 20 });

  pusher.start();
  await new Promise((resolve) => setTimeout(resolve, 70));
  pusher.stop();

  assert.ok(sent.length >= 2, `心跳应持续发出，实际发出 ${sent.length} 次`);
  assert.ok(sent.every((request) => request.payload.state === 'idle'));
});

test('stays silent when web sync is disabled or has no endpoint', async () => {
  for (const webSync of [
    { ...ENABLED, enabled: false },
    { ...ENABLED, endpoint: '' },
  ]) {
    const { pusher, sent } = makePusher({ webSync, heartbeatMs: 20 });
    pusher.start();
    pusher.handleTimerChange({ ...SNAPSHOT, state: 'paused' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    pusher.stop();
    assert.equal(sent.length, 0);
  }
});

test('a failing push is dropped rather than retried or thrown', async () => {
  let attempts = 0;
  const { pusher } = makePusher({
    send: () => { attempts += 1; return Promise.reject(new Error('网络不可达')); },
    heartbeatMs: 20,
  });

  assert.doesNotThrow(() => pusher.handleTimerChange({ ...SNAPSHOT, state: 'paused' }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  pusher.stop();

  assert.equal(attempts, 1, '失败的推送不应被重投');
});
