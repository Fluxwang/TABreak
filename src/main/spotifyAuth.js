// Spotify 授权。形状照抄 googleAuth.js：本地回环收 code，token 加密落盘。
//
// 用 Authorization Code + PKCE，因此**只需要 Client ID，不需要 Client Secret**。
// 桌面应用没有能保守秘密的地方，少存一个密钥就少一处泄漏面。
//
// localhost 不被 Spotify 接受，必须是回环 IP 字面量；端口与 Google 的 5000 错开。

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, shell, safeStorage } = require('electron');

const REDIRECT_PORT = 5001;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const SCOPE = 'user-read-currently-playing';
const AUTH_TIMEOUT_MS = 2 * 60 * 1000;

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

// 提前 60 秒视为过期，免得刚好卡在边界上发一个必然 401 的请求。
const EXPIRY_SKEW_MS = 60 * 1000;

function getTokenPath() {
  return path.join(app.getPath('userData'), 'spotify-auth.enc');
}

function saveToken(tokens) {
  fs.writeFileSync(getTokenPath(), safeStorage.encryptString(JSON.stringify(tokens)));
}

function loadToken() {
  try {
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(getTokenPath())));
  } catch {
    return null;
  }
}

function clearToken() {
  try {
    fs.unlinkSync(getTokenPath());
  } catch {
    // 没连接过就没有文件，无需清理
  }
}

function isConnected() {
  return loadToken() !== null;
}

function createVerifier() {
  const codeVerifier = crypto.randomBytes(64).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

async function requestToken(body) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Spotify token 接口返回 ${response.status}`);
  return response.json();
}

// 刷新时 Spotify 不一定回新的 refresh_token；没回就继续用旧的。
function storeToken(previous, tokens) {
  saveToken({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || (previous && previous.refreshToken),
    expiresAt: Date.now() + tokens.expires_in * 1000,
  });
}

// 返回可用的 access token；过期就先刷新。未连接返回 null，由调用方安静地不推送音乐。
async function getAccessToken(clientId) {
  const stored = loadToken();
  if (!stored || !stored.refreshToken) return null;
  if (stored.accessToken && Date.now() < stored.expiresAt - EXPIRY_SKEW_MS) {
    return stored.accessToken;
  }

  const tokens = await requestToken({
    grant_type: 'refresh_token',
    refresh_token: stored.refreshToken,
    client_id: clientId,
  });
  storeToken(stored, tokens);
  return tokens.access_token;
}

function respondCallback(res, result) {
  res.writeHead(result.success ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    result.success
      ? '<html><body><p>授权成功，可以关闭这个页面了。</p></body></html>'
      : '<html><body><p>授权未完成，请返回 TABreak 重试。</p></body></html>'
  );
}

async function connect({ clientId }) {
  if (!clientId) return { success: false, error: '请先填写 Spotify Client ID' };
  if (!safeStorage.isEncryptionAvailable()) {
    return { success: false, error: '当前系统不支持安全存储，无法连接' };
  }

  const state = crypto.randomBytes(32).toString('base64url');
  const { codeVerifier, codeChallenge } = createVerifier();
  const authUrl = `${AUTHORIZE_URL}?${new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPE,
    redirect_uri: REDIRECT_URI,
    state,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
  })}`;

  return new Promise((resolve) => {
    let settled = false;
    let timeoutId;

    const server = http.createServer((req, res) => {
      if (!req.url.startsWith('/callback')) {
        res.writeHead(404);
        res.end();
        return;
      }

      const url = new URL(req.url, `http://127.0.0.1:${REDIRECT_PORT}`);
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');

      if (error) {
        settle({ success: false, error: `Spotify 授权被拒绝(${error})` }, res);
        return;
      }
      if (url.searchParams.get('state') !== state) {
        settle({ success: false, error: '授权回调校验失败，请重试' }, res);
        return;
      }
      if (!code) {
        settle({ success: false, error: '授权回调缺少 code' }, res);
        return;
      }

      requestToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: codeVerifier,
      })
        .then((tokens) => {
          storeToken(null, tokens);
          settle({ success: true }, res);
        })
        .catch((err) => {
          settle({ success: false, error: `换取 token 失败:${err.message}` }, res);
        });
    });

    function settle(result, response) {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (response && !response.writableEnded) respondCallback(response, result);
      server.close();
      resolve(result);
    }

    server.on('error', (err) => {
      settle({ success: false, error: `本地端口 ${REDIRECT_PORT} 无法监听:${err.message}` });
    });

    server.listen(REDIRECT_PORT, '127.0.0.1', () => {
      shell.openExternal(authUrl).catch((err) => {
        settle({ success: false, error: `无法打开系统浏览器:${err.message}` });
      });
    });

    timeoutId = setTimeout(() => {
      settle({ success: false, error: '连接超时，请重试' });
    }, AUTH_TIMEOUT_MS);
  });
}

module.exports = {
  connect,
  clearToken,
  getAccessToken,
  isConnected,
  loadToken,
  saveToken,
  REDIRECT_URI,
};
