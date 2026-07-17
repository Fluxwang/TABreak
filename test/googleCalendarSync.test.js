const assert = require('node:assert/strict');
const test = require('node:test');
const { buildEventPayload } = require('../src/main/calendarEvent');

test('maps a focus session to a calendar event', () => {
  const payload = buildEventPayload({
    taskName: 'Write report',
    startedAt: Date.parse('2026-07-17T01:00:00.000Z'),
    completedAt: '2026-07-17T01:45:00.000Z',
  });
  assert.deepEqual(payload, {
    summary: 'Write report',
    start: { dateTime: '2026-07-17T01:00:00.000Z' },
    end: { dateTime: '2026-07-17T01:45:00.000Z' },
  });
});
