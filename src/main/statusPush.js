// 向 WebTABreak 推送当前专注状态。
// 协议的唯一来源是 WebTABreak 仓库的 docs/status-push-protocol.md。
//
// 推送是易失快照，不是必须送达的历史记录：失败即丢，不落盘也不排队重试。
// 重放一条五分钟前的「专注中」制造的是错误而非修复；下一次心跳会纠正一切。
// 这与隔壁 googleCalendarSync.js 的 pending/failed 落盘重试是有意不同的。

const DEFAULT_HEARTBEAT_MS = 60_000;
// 问 Spotify 的频率。这个间隔只花 Spotify 的配额，不碰本项目的后端。
const DEFAULT_MUSIC_POLL_MS = 20_000;

function buildPayload(snapshot, stats, idleMs, todaySessions, music) {
  return {
    state: snapshot.state,
    mode: snapshot.mode,
    taskName: snapshot.taskName,
    focusCategory: snapshot.focusCategory,
    remainingMs: snapshot.remainingMs,
    elapsedMs: snapshot.elapsedMs,
    focusDurationMs: snapshot.focusDurationMs,
    idleMs,
    todaySessions,
    music,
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
  // 系统输入空闲时长。网页端据此判定「离开」——人不在键鼠前时，前台开着什么
  // 窗口都不代表他在，当前活动应如实报为无从得知。阈值由后端持有，这里只报原值。
  getIdleMs = () => 0,
  // 今日专注时段。每次推送全量带上——后端不持久化，状态推送依然是易失快照。
  getTodaySessions = () => [],
  // 正在听。异步向 Spotify 取，因此结果缓存在这里，push() 仍是同步的。
  // 未配置或未授权时返回 null——页面显示「暂无数据」，而非编造。
  readNowPlaying = null,
  send,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
  musicPollMs = DEFAULT_MUSIC_POLL_MS,
}) {
  let lastPushedState = null;
  let heartbeat = null;
  let musicPoll = null;
  let music = null;
  // 去重的依据：换歌，或者播放/暂停切换。其余变化（进度推进）由后端换算，不值得一次请求。
  let lastPushedTrack = null;

  function target() {
    const { webSync } = getSettings();
    if (!webSync || !webSync.enabled || !webSync.endpoint) return null;
    return webSync;
  }

  function push(snapshot = getSnapshot()) {
    const webSync = target();
    if (!webSync) return;
    const payload = buildPayload(snapshot, getStats(), getIdleMs(), getTodaySessions(), music);
    Promise.resolve()
      .then(() => send({ endpoint: webSync.endpoint, secret: webSync.secret, payload }))
      .catch((err) => {
        console.error('[statusPush] 推送状态失败，已丢弃本次快照:', err.message);
      });
  }

  // 换歌与播放/暂停是唯一会让页面显示错误的事件——进度由后端换算、前端平滑，
  // 不需要为它推送。采样便宜，推送才贵，与 handleTimerChange 是同一个模式。
  function trackKey(value) {
    return value ? `${value.trackId}:${value.isPlaying}` : 'none';
  }

  async function pollMusic() {
    if (!readNowPlaying) return;
    try {
      music = await readNowPlaying();
    } catch (err) {
      // 正在听是可有可无的一格，取不到就当作没在听，不影响专注状态那条主链路。
      console.error('[statusPush] 读取 Spotify 失败，本次视为没在听:', err.message);
      music = null;
    }
    const key = trackKey(music);
    if (key === lastPushedTrack) return;
    lastPushedTrack = key;
    push();
  }

  return {
    // 心跳的语义是「TABreak 还活着」而非「我正在专注」：只有这样，网页端才能把
    // 「不在专注」（已知事实）和「离线」（失去信号）区分开。
    start() {
      if (heartbeat) return;
      heartbeat = setInterval(() => push(), heartbeatMs);
      if (heartbeat.unref) heartbeat.unref();
      if (!readNowPlaying) return;
      musicPoll = setInterval(() => pollMusic(), musicPollMs);
      if (musicPoll.unref) musicPoll.unref();
      pollMusic();
    },

    stop() {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (musicPoll) {
        clearInterval(musicPoll);
        musicPoll = null;
      }
    },

    // timer 的 change 事件每秒都会触发，只有状态真的跃迁时才值得占用一次请求。
    handleTimerChange(snapshot) {
      if (snapshot.state === lastPushedState) return;
      lastPushedState = snapshot.state;
      push(snapshot);
    },

    pollMusic,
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

module.exports = {
  createStatusPusher,
  sendOverHttp,
  DEFAULT_HEARTBEAT_MS,
  DEFAULT_MUSIC_POLL_MS,
};
