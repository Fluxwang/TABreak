const path = require('path');
const { readJson, writeJsonAtomic } = require('./jsonStore');
const { FOCUS_CATEGORIES } = require('./timer');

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

function recordSession({ durationMs, taskName, startedAt, category }) {
  const sessions = loadSessions();
  const session = {
    completedAt: new Date().toISOString(),
    durationMs,
    taskName: taskName || '',
    // 早于专注类别存在的记录没有这个字段，读取时会得到 null——那是事实，不补默认值。
    category: FOCUS_CATEGORIES.includes(category) ? category : null,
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

// 今日专注时段。「今天」按本地时区判定——服务器可能在别的时区，凌晨会算错。
//
// 归属哪一天用 completedAt，与 summarizeSessions 保持一致：否则一段 23:50 开始、
// 次日 00:10 结束的会话，会出现在今日累计里却不出现在时段列表里。
function collectTodaySessions(sessions, now = new Date()) {
  const todayKey = toDateKey(now);
  return sessions
    .filter((session) => Number.isFinite(session.durationMs) && session.durationMs > 0)
    .filter((session) => {
      const completedAt = new Date(session.completedAt).getTime();
      return Number.isFinite(completedAt) && toDateKey(new Date(completedAt)) === todayKey;
    })
    // 没有起始时刻就画不出时段。早期记录可能缺它，如实略过而非猜一个。
    .filter((session) => Number.isFinite(new Date(session.startedAt).getTime()))
    .map((session) => ({
      startedAt: new Date(session.startedAt).toISOString(),
      durationMs: session.durationMs,
      category: FOCUS_CATEGORIES.includes(session.category) ? session.category : null,
      taskName: session.taskName || '',
    }))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}

function getStatsSummary() {
  return summarizeSessions(loadSessions());
}

function getTodaySessions() {
  return collectTodaySessions(loadSessions());
}

module.exports = {
  collectTodaySessions,
  getStatsSummary,
  getTodaySessions,
  getUnsyncedSessions,
  loadSessions,
  recordSession,
  summarizeSessions,
  updateSessionSyncStatus,
};
