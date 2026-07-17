const assert = require('node:assert/strict');
const test = require('node:test');
const { summarizeSessions } = require('../src/main/stats');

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
