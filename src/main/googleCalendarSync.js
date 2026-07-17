const { calendar: createCalendar } = require('@googleapis/calendar');
const { buildEventPayload } = require('./calendarEvent');
const { saveSettings } = require('./settings');
const googleAuth = require('./googleAuth');
const stats = require('./stats');

const DEDICATED_CALENDAR_NAME = 'TABreak';

let syncing = false;
let queuedSettings = null;

function isAuthError(err) {
  const status = err?.code || err?.response?.status;
  const reason = err?.response?.data?.error;
  return status === 401 || reason === 'invalid_grant' || reason === 'invalid_client';
}

function disconnectDueToAuthFailure(settings) {
  googleAuth.clearToken();
  settings.googleCalendar.dedicatedCalendarId = null;
  saveSettings(settings);
  console.error('[googleCalendarSync] Google 授权已失效，已自动断开连接');
}

async function resolveCalendarId(calendar, settings) {
  const gc = settings.googleCalendar;
  if (gc.calendarTarget !== 'dedicated') return 'primary';
  if (gc.dedicatedCalendarId) return gc.dedicatedCalendarId;

  const res = await calendar.calendars.insert({
    requestBody: { summary: DEDICATED_CALENDAR_NAME },
  });
  gc.dedicatedCalendarId = res.data.id;
  saveSettings(settings);
  return gc.dedicatedCalendarId;
}

async function runSync(settings) {
  if (!googleAuth.isConnected()) return;

  const { clientId, clientSecret } = settings.googleCalendar;
  const oAuth2Client = googleAuth.getAuthorizedClient(clientId, clientSecret);
  if (!oAuth2Client) return;

  const calendar = createCalendar({ version: 'v3', auth: oAuth2Client });

  let calendarId;
  try {
    calendarId = await resolveCalendarId(calendar, settings);
  } catch (err) {
    if (isAuthError(err)) {
      disconnectDueToAuthFailure(settings);
    } else {
      console.error('[googleCalendarSync] 确定目标日历失败:', err.message);
    }
    return;
  }

  const pendingSessions = stats.getUnsyncedSessions();
  for (const session of pendingSessions) {
    try {
      await calendar.events.insert({
        calendarId,
        requestBody: buildEventPayload(session),
      });
      stats.updateSessionSyncStatus(session.startedAt, 'synced');
    } catch (err) {
      if (isAuthError(err)) {
        disconnectDueToAuthFailure(settings);
        return;
      }
      console.error('[googleCalendarSync] 同步记录失败:', err.message);
      stats.updateSessionSyncStatus(session.startedAt, 'failed');
    }
  }
}

async function syncPendingSessions(settings) {
  if (syncing) {
    queuedSettings = settings;
    return;
  }

  syncing = true;
  let currentSettings = settings;
  try {
    do {
      queuedSettings = null;
      await runSync(currentSettings);
      currentSettings = queuedSettings;
    } while (currentSettings);
  } finally {
    syncing = false;
  }
}

async function isMeetingActive(settings) {
  if (!googleAuth.isConnected()) return false;
  try {
    const { clientId, clientSecret } = settings.googleCalendar;
    const auth = googleAuth.getAuthorizedClient(clientId, clientSecret);
    if (!auth) return false;
    const calendar = createCalendar({ version: 'v3', auth });
    const now = new Date();
    const response = await calendar.events.list({
      calendarId: 'primary',
      timeMin: now.toISOString(),
      timeMax: new Date(now.getTime() + 60_000).toISOString(),
      singleEvents: true,
      maxResults: 20,
    });
    return (response.data.items || []).some((event) => (
      event.status !== 'cancelled'
      && event.transparency !== 'transparent'
      && Boolean(event.start?.dateTime)
      && !event.attendees?.some((attendee) => attendee.self && attendee.responseStatus === 'declined')
    ));
  } catch (err) {
    if (isAuthError(err)) disconnectDueToAuthFailure(settings);
    else console.error('[googleCalendarSync] 检查会议状态失败:', err.message);
    return false;
  }
}

module.exports = { isMeetingActive, syncPendingSessions };
