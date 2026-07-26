// 向 WebTABreak 推送当前专注状态。
// 协议的唯一来源是 WebTABreak 仓库的 docs/status-push-protocol.md。
//
// 推送是易失快照，不是必须送达的历史记录：失败即丢，不落盘也不排队重试。
// 重放一条五分钟前的「专注中」制造的是错误而非修复；下一次心跳会纠正一切。
// 这与隔壁 googleCalendarSync.js 的 pending/failed 落盘重试是有意不同的。

const DEFAULT_HEARTBEAT_MS = 60_000;

function buildPayload(snapshot, stats) {
  return {
    state: snapshot.state,
    mode: snapshot.mode,
    taskName: snapshot.taskName,
    remainingMs: snapshot.remainingMs,
    elapsedMs: snapshot.elapsedMs,
    focusDurationMs: snapshot.focusDurationMs,
    stats: {
      todayMinutes: stats.todayMinutes,
      todayCount: stats.todayCount,
      week: stats.week,
    },
  };
}

function createStatusPusher({
  getSettings,
  getSnapshot,
  getStats,
  send,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
}) {
  let lastPushedState = null;
  let heartbeat = null;

  function target() {
    const { webSync } = getSettings();
    if (!webSync || !webSync.enabled || !webSync.endpoint) return null;
    return webSync;
  }

  function push(snapshot = getSnapshot()) {
    const webSync = target();
    if (!webSync) return;
    const payload = buildPayload(snapshot, getStats());
    Promise.resolve()
      .then(() => send({ endpoint: webSync.endpoint, secret: webSync.secret, payload }))
      .catch((err) => {
        console.error('[statusPush] 推送状态失败，已丢弃本次快照:', err.message);
      });
  }

  return {
    // 心跳的语义是「TABreak 还活着」而非「我正在专注」：只有这样，网页端才能把
    // 「不在专注」（已知事实）和「离线」（失去信号）区分开。
    start() {
      if (heartbeat) return;
      heartbeat = setInterval(() => push(), heartbeatMs);
      if (heartbeat.unref) heartbeat.unref();
    },

    stop() {
      if (!heartbeat) return;
      clearInterval(heartbeat);
      heartbeat = null;
    },

    // timer 的 change 事件每秒都会触发，只有状态真的跃迁时才值得占用一次请求。
    handleTimerChange(snapshot) {
      if (snapshot.state === lastPushedState) return;
      lastPushedState = snapshot.state;
      push(snapshot);
    },
  };
}

async function sendOverHttp({ endpoint, secret, payload }) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`状态接口返回 ${response.status}`);
}

module.exports = { createStatusPusher, sendOverHttp, DEFAULT_HEARTBEAT_MS };
