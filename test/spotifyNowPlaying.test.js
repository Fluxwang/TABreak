const assert = require('node:assert/strict');
const test = require('node:test');
const { createNowPlaying, toMusic } = require('../src/main/spotifyNowPlaying');

const TRACK_BODY = {
  is_playing: true,
  progress_ms: 42_000,
  currently_playing_type: 'track',
  item: {
    id: '3n3Ppam7vgaVa1iaRUc9Lp',
    name: 'Mr. Brightside',
    duration_ms: 222_000,
    artists: [{ name: 'The Killers' }],
    album: { images: [{ url: 'https://i.scdn.co/image/big' }, { url: 'https://i.scdn.co/image/small' }] },
  },
};

function stubFetch(response) {
  return async () => response;
}

test('maps a playing track onto the protocol shape', async () => {
  const read = createNowPlaying({
    getAccessToken: async () => 'token',
    fetchImpl: stubFetch({ ok: true, status: 200, json: async () => TRACK_BODY }),
  });

  assert.deepEqual(await read(), {
    trackId: '3n3Ppam7vgaVa1iaRUc9Lp',
    title: 'Mr. Brightside',
    artist: 'The Killers',
    albumArtUrl: 'https://i.scdn.co/image/big',
    isPlaying: true,
    progressMs: 42_000,
    durationMs: 222_000,
  });
});

test('joins multiple artists', () => {
  const body = { ...TRACK_BODY, item: { ...TRACK_BODY.item, artists: [{ name: 'A' }, { name: 'B' }] } };
  assert.equal(toMusic(body).artist, 'A, B');
});

// 204 是「压根没在听」，是正常状况而不是错误。
test('treats 204 No Content as not listening', async () => {
  const read = createNowPlaying({
    getAccessToken: async () => 'token',
    fetchImpl: stubFetch({ ok: false, status: 204 }),
  });

  assert.equal(await read(), null);
});

test('reports not listening when Spotify is not configured', async () => {
  const read = createNowPlaying({
    getAccessToken: async () => null,
    fetchImpl: () => assert.fail('未配置时不该发出请求'),
  });

  assert.equal(await read(), null);
});

// 播客等非曲目类型没有 artists，映射不过来——当作没在听，而不是编一个空歌手。
test('ignores anything that is not a track', () => {
  assert.equal(toMusic({ ...TRACK_BODY, currently_playing_type: 'episode' }), null);
  assert.equal(toMusic({ is_playing: true, item: null }), null);
  assert.equal(toMusic({ ...TRACK_BODY, item: { ...TRACK_BODY.item, artists: undefined } }), null);
});

test('keeps a paused track but reports it as paused', () => {
  const music = toMusic({ ...TRACK_BODY, is_playing: false });
  assert.equal(music.isPlaying, false);
  assert.equal(music.title, 'Mr. Brightside');
});

test('tolerates a missing album image', () => {
  const body = { ...TRACK_BODY, item: { ...TRACK_BODY.item, album: { images: [] } } };
  assert.equal(toMusic(body).albumArtUrl, null);
});

test('surfaces a failing request so the caller can decide', async () => {
  const read = createNowPlaying({
    getAccessToken: async () => 'token',
    fetchImpl: stubFetch({ ok: false, status: 401 }),
  });

  await assert.rejects(read(), /401/);
});
