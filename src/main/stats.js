const path = require('path');
const { readJson, writeJsonAtomic } = require('./jsonStore');

function getStatsPath() {
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'stats.json');
}

function loadSessions() {
  const sessions = readJson(getStatsPath(), []);
  return Array.isArray(sessions) ? sessions : [];
}

function saveSessions(sessions) {
  writeJsonAtomic(getStatsPath(), sessions);
}

function recordSession({ durationMs, taskName, startedAt }) {
  const sessions = loadSessions();
  const session = {
    completedAt: new Date().toISOString(),
    durationMs,
    taskName: taskName || '',
  };
  if (startedAt) {
    session.startedAt = startedAt;
    session.syncStatus = 'pending';
  }
  sessions.push(session);
  saveSessions(sessions);
  return session;
}

function updateSessionSyncStatus(startedAt, status) {
  const sessions = loadSessions();
  const session = sessions.find((s) => s.startedAt === startedAt);
  if (!session) return;
  session.syncStatus = status;
  saveSessions(sessions);
}

function getUnsyncedSessions() {
  return loadSessions().filter((s) => s.startedAt && s.syncStatus !== 'synced');
}

function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function summarizeSessions(sessions, now = new Date()) {
  const validSessions = sessions.filter((session) => (
    Number.isFinite(session.durationMs)
    && session.durationMs > 0
    && Number.isFinite(new Date(session.completedAt).getTime())
  ));
  const todayKey = toDateKey(now);

  const minutesByDay = new Map();
  validSessions.forEach((session) => {
    const key = toDateKey(new Date(session.completedAt));
    minutesByDay.set(key, (minutesByDay.get(key) || 0) + session.durationMs / 60000);
  });

  const todayCount = validSessions.filter((session) => toDateKey(new Date(session.completedAt)) === todayKey).length;
  const todayMinutes = Math.round(minutesByDay.get(todayKey) || 0);

  const week = [];
  for (let i = 6; i >= 0; i -= 1) {
    const day = new Date(now);
    day.setDate(day.getDate() - i);
    const key = toDateKey(day);
    week.push({
      day: WEEKDAY_LABELS[day.getDay()],
      minutes: Math.round(minutesByDay.get(key) || 0),
      today: key === todayKey,
    });
  }

  let streakDays = 0;
  const cursor = new Date(now);
  if (!minutesByDay.get(toDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (minutesByDay.get(toDateKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { todayCount, todayMinutes, streakDays, week };
}

function getStatsSummary() {
  return summarizeSessions(loadSessions());
}

module.exports = {
  getStatsSummary,
  getUnsyncedSessions,
  loadSessions,
  recordSession,
  summarizeSessions,
  updateSessionSyncStatus,
};
