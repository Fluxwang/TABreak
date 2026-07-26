const assert = require('node:assert/strict');
const test = require('node:test');
const { normalizeSettings } = require('../src/main/settings');

test('deeply fills defaults and clamps numeric settings', () => {
  const settings = normalizeSettings({
    focusMinutes: 9999,
    breakMinutes: 0,
    googleCalendar: { clientId: '  id  ' },
  });
  assert.equal(settings.focusMinutes, 600);
  assert.equal(settings.breakMinutes, 1);
  assert.equal(settings.googleCalendar.clientId, 'id');
  assert.equal(settings.googleCalendar.calendarTarget, 'dedicated');
});

test('filters malformed break messages', () => {
  const settings = normalizeSettings({ breakMessages: [' hello ', 42, '', 'world'] });
  assert.deepEqual(settings.breakMessages, ['hello', 'world']);
});

test('fills webSync defaults and trims its endpoint and secret', () => {
  const settings = normalizeSettings({});
  assert.deepEqual(settings.webSync, { enabled: false, endpoint: '', secret: '' });

  const configured = normalizeSettings({
    webSync: { enabled: true, endpoint: '  https://status.example/api/status  ', secret: '  s3cret  ' },
  });
  assert.deepEqual(configured.webSync, {
    enabled: true,
    endpoint: 'https://status.example/api/status',
    secret: 's3cret',
  });
});
