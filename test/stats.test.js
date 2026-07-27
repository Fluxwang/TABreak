const assert = require('node:assert/strict');
const test = require('node:test');
const { collectTodaySessions, summarizeSessions } = require('../src/main/stats');

test('summarizes valid sessions and ignores malformed records', () => {
  const now = new Date(2026, 6, 17, 12);
  const sessions = [
    { completedAt: new Date(2026, 6, 17, 9).toISOString(), durationMs: 45 * 60_000 },
    { completedAt: new Date(2026, 6, 17, 10).toISOString(), durationMs: 30 * 60_000 },
    { completedAt: 'invalid', durationMs: 99 },
  ];
  const summary = summarizeSessions(sessions, now);
  assert.equal(summary.todayCount, 2);
  assert.equal(summary.todayMinutes, 75);
  assert.equal(summary.streakDays, 1);
  assert.equal(summary.week.length, 7);
});

// 「今天」按本地时区判定——服务器可能在别的时区，凌晨会算错。
test('collects only today\'s sessions, most recent first', () => {
  const now = new Date(2026, 6, 17, 20);
  const sessions = [
    { startedAt: new Date(2026, 6, 17, 9).getTime(), completedAt: new Date(2026, 6, 17, 9, 45).toISOString(), durationMs: 45 * 60_000, taskName: '早上那轮', category: 'coding' },
    { startedAt: new Date(2026, 6, 17, 14).getTime(), completedAt: new Date(2026, 6, 17, 14, 25).toISOString(), durationMs: 25 * 60_000, taskName: '下午那轮', category: 'writing' },
    { startedAt: new Date(2026, 6, 16, 9).getTime(), completedAt: new Date(2026, 6, 16, 9, 45).toISOString(), durationMs: 45 * 60_000, taskName: '昨天', category: 'coding' },
  ];

  const today = collectTodaySessions(sessions, now);

  assert.equal(today.length, 2);
  assert.equal(today[0].taskName, '下午那轮');
  assert.equal(today[1].taskName, '早上那轮');
  assert.equal(today[0].startedAt, new Date(2026, 6, 17, 14).toISOString());
});

// 归属哪一天用 completedAt，与 summarizeSessions 一致——否则一段跨零点的会话会
// 出现在今日累计里却不出现在时段列表里。
test('assigns a session spanning midnight to the day it ended', () => {
  const now = new Date(2026, 6, 17, 12);
  const sessions = [
    { startedAt: new Date(2026, 6, 16, 23, 50).getTime(), completedAt: new Date(2026, 6, 17, 0, 10).toISOString(), durationMs: 20 * 60_000, taskName: '跨零点', category: 'coding' },
  ];

  assert.equal(collectTodaySessions(sessions, now).length, 1);
  assert.equal(summarizeSessions(sessions, now).todayCount, 1);
});

// 早于专注类别存在的记录确实没有类别，那是事实，不补默认值。
test('reports a missing or unknown category as null rather than guessing', () => {
  const now = new Date(2026, 6, 17, 12);
  const base = { startedAt: new Date(2026, 6, 17, 9).getTime(), completedAt: new Date(2026, 6, 17, 9, 45).toISOString(), durationMs: 45 * 60_000, taskName: 'x' };

  assert.equal(collectTodaySessions([base], now)[0].category, null);
  assert.equal(collectTodaySessions([{ ...base, category: 'gardening' }], now)[0].category, null);
  assert.equal(collectTodaySessions([{ ...base, category: 'exercise' }], now)[0].category, 'exercise');
});

// 没有起始时刻就画不出时段，如实略过而非猜一个。
test('skips sessions without a usable start time', () => {
  const now = new Date(2026, 6, 17, 12);
  const sessions = [
    { completedAt: new Date(2026, 6, 17, 9, 45).toISOString(), durationMs: 45 * 60_000, taskName: '没有起始时刻' },
  ];

  assert.deepEqual(collectTodaySessions(sessions, now), []);
});
