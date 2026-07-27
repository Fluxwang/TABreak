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
  focusCategory: 'coding',
  startedAt: 1_700_000_000_000,
};

const STATS = {
  todayCount: 3,
  todayMinutes: 130,
  streakDays: 4,
  week: [{ day: '一', minutes: 138, today: false }],
};

function makePusher({ webSync = ENABLED, snapshot = SNAPSHOT, heartbeatMs, idleMs = 0, send } = {}) {
  const sent = [];
  const pusher = createStatusPusher({
    getSettings: () => ({ webSync }),
    getSnapshot: () => snapshot,
    getStats: () => STATS,
    getIdleMs: () => idleMs,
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
    focusCategory: 'coding',
    remainingMs: 2_700_000,
    elapsedMs: 0,
    focusDurationMs: 2_700_000,
    idleMs: 0,
    todaySessions: [],
    music: null,
    stats: { todayMinutes: 130, todayCount: 3, week: STATS.week },
  });
});

// 阈值由后端持有，桌面端只报推送那一刻的原值——与时长字段同一条规则。
test('reports the raw system idle time without judging it', async () => {
  const { pusher, sent } = makePusher({ idleMs: 7 * 60 * 1000 });

  pusher.handleTimerChange(SNAPSHOT);
  await settle();

  assert.equal(sent[0].payload.idleMs, 420_000);
});

test('carries the declared focus category, not a fixed one', async () => {
  const { pusher, sent } = makePusher({
    snapshot: { ...SNAPSHOT, focusCategory: 'exercise' },
  });

  pusher.handleTimerChange({ ...SNAPSHOT, focusCategory: 'exercise' });
  await settle();

  assert.equal(sent[0].payload.focusCategory, 'exercise');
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

const MUSIC = {
  trackId: 'track-a',
  title: 'Mr. Brightside',
  artist: 'The Killers',
  albumArtUrl: null,
  isPlaying: true,
  progressMs: 42_000,
  durationMs: 222_000,
};

function makeMusicPusher(tracks) {
  const sent = [];
  let index = 0;
  const pusher = createStatusPusher({
    getSettings: () => ({ webSync: ENABLED }),
    getSnapshot: () => SNAPSHOT,
    getStats: () => STATS,
    readNowPlaying: async () => {
      const value = tracks[Math.min(index, tracks.length - 1)];
      index += 1;
      if (value instanceof Error) throw value;
      return value;
    },
    send: (request) => { sent.push(request); return Promise.resolve(); },
  });
  return { pusher, sent };
}

// 采样便宜，推送才贵：进度每 20 秒都在变，但那由后端换算，不值得占一次请求。
test('pushes only when the track or play state changes', async () => {
  const { pusher, sent } = makeMusicPusher([
    MUSIC,
    { ...MUSIC, progressMs: 62_000 },
    { ...MUSIC, progressMs: 82_000 },
  ]);

  await pusher.pollMusic();
  await pusher.pollMusic();
  await pusher.pollMusic();
  await settle();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.music.trackId, 'track-a');
});

test('pushes on a track change', async () => {
  const { pusher, sent } = makeMusicPusher([MUSIC, { ...MUSIC, trackId: 'track-b' }]);

  await pusher.pollMusic();
  await pusher.pollMusic();
  await settle();

  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.music.trackId, 'track-b');
});

test('pushes when playback is paused', async () => {
  const { pusher, sent } = makeMusicPusher([MUSIC, { ...MUSIC, isPlaying: false }]);

  await pusher.pollMusic();
  await pusher.pollMusic();
  await settle();

  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.music.isPlaying, false);
});

test('pushes when the music stops entirely', async () => {
  const { pusher, sent } = makeMusicPusher([MUSIC, null]);

  await pusher.pollMusic();
  await pusher.pollMusic();
  await settle();

  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.music, null);
});

// 正在听是可有可无的一格，取不到就当作没在听——不能因此拖垮专注状态那条主链路。
test('treats a Spotify failure as not listening rather than throwing', async () => {
  const { pusher, sent } = makeMusicPusher([new Error('Spotify 接口返回 502')]);

  await pusher.pollMusic();
  await settle();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.music, null);
});

test('omits music entirely when Spotify is not wired up', async () => {
  const { pusher, sent } = makePusher();

  pusher.handleTimerChange(SNAPSHOT);
  await settle();

  assert.equal(sent[0].payload.music, null);
});
