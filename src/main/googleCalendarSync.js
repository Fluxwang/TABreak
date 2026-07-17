const { google } = require('googleapis');
const { saveSettings } = require('./settings');
const googleAuth = require('./googleAuth');
const stats = require('./stats');

const DEDICATED_CALENDAR_NAME = 'TABreak';

let syncing = false;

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

function buildEventPayload(session) {
  return {
    summary: session.taskName || 'TABreak 专注',
    start: { dateTime: new Date(session.startedAt).toISOString() },
    end: { dateTime: new Date(session.completedAt).toISOString() },
  };
}

async function syncPendingSessions(settings) {
  if (syncing) return;
  if (!googleAuth.isConnected()) return;

  syncing = true;
  try {
    const { clientId, clientSecret } = settings.googleCalendar;
    const oAuth2Client = googleAuth.getAuthorizedClient(clientId, clientSecret);
    if (!oAuth2Client) return;

    const calendar = google.calendar({ version: 'v3', auth: oAuth2Client });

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
  } finally {
    syncing = false;
  }
}

module.exports = { syncPendingSessions };
