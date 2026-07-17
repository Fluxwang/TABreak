function buildEventPayload(session) {
  return {
    summary: session.taskName || 'TABreak 专注',
    start: { dateTime: new Date(session.startedAt).toISOString() },
    end: { dateTime: new Date(session.completedAt).toISOString() },
  };
}

module.exports = { buildEventPayload };
