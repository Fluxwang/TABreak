// 正在听：向 Spotify 问「现在放什么」，映射成协议里的 music 形状。
// 协议的唯一来源是 WebTABreak 仓库的 docs/status-push-protocol.md。
//
// 不读本机播放器窗口标题：那里只有「歌手 - 歌名」，没有进度、时长和封面，
// 补不上的部分只能编，而编数据是本项目明令禁止的（见 ADR 0004）。

const CURRENTLY_PLAYING_URL = 'https://api.spotify.com/v1/me/player/currently-playing';

// 只取曲目；播客等其他类型没有 artists，映射不过来，当作没在听。
function toMusic(body) {
  const item = body && body.item;
  if (!item || body.currently_playing_type !== 'track') return null;
  if (!Array.isArray(item.artists) || !Number.isFinite(item.duration_ms)) return null;

  const images = (item.album && item.album.images) || [];
  return {
    trackId: item.id,
    title: item.name,
    artist: item.artists.map((artist) => artist.name).join(', '),
    albumArtUrl: images.length > 0 ? images[0].url : null,
    isPlaying: body.is_playing === true,
    progressMs: Number.isFinite(body.progress_ms) ? body.progress_ms : 0,
    durationMs: item.duration_ms,
  };
}

// 拿不到就报「没在听」而不是抛错：正在听是可有可无的一格，
// 它的缺失不该影响专注状态那条主链路。
function createNowPlaying({ getAccessToken, fetchImpl = fetch }) {
  return async function readNowPlaying() {
    const accessToken = await getAccessToken();
    if (!accessToken) return null;

    const response = await fetchImpl(CURRENTLY_PLAYING_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });

    // 204：压根没在听。这是正常状况，不是错误。
    if (response.status === 204) return null;
    if (!response.ok) throw new Error(`Spotify 接口返回 ${response.status}`);

    return toMusic(await response.json());
  };
}

module.exports = { createNowPlaying, toMusic, CURRENTLY_PLAYING_URL };
