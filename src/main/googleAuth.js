const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, shell, safeStorage } = require('electron');
const { OAuth2Client } = require('google-auth-library');

const REDIRECT_PORT = 5000;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const SCOPE = 'https://www.googleapis.com/auth/calendar';
const AUTH_TIMEOUT_MS = 2 * 60 * 1000;

function getTokenPath() {
  return path.join(app.getPath('userData'), 'google-auth.enc');
}

function createOAuthClient(clientId, clientSecret) {
  return new OAuth2Client(clientId, clientSecret, REDIRECT_URI);
}

function saveToken(tokens) {
  const encrypted = safeStorage.encryptString(JSON.stringify(tokens));
  fs.writeFileSync(getTokenPath(), encrypted);
}

function loadToken() {
  try {
    const encrypted = fs.readFileSync(getTokenPath());
    return JSON.parse(safeStorage.decryptString(encrypted));
  } catch {
    return null;
  }
}

function clearToken() {
  try {
    fs.unlinkSync(getTokenPath());
  } catch {
    // token file may not exist, nothing to clear
  }
}

function isConnected() {
  return loadToken() !== null;
}

function getAuthorizedClient(clientId, clientSecret) {
  const tokens = loadToken();
  if (!tokens) return null;
  const oAuth2Client = createOAuthClient(clientId, clientSecret);
  oAuth2Client.setCredentials(tokens);
  oAuth2Client.on('tokens', (newTokens) => {
    saveToken({ ...tokens, ...newTokens });
  });
  return oAuth2Client;
}

function respondCallback(res, result) {
  res.writeHead(result.success ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    result.success
      ? '<html><body><p>授权成功，可以关闭这个页面了。</p></body></html>'
      : `<html><body><p>授权未完成，请返回 TABreak 重试。</p></body></html>`
  );
}

async function connect({ clientId, clientSecret }) {
  if (!clientId || !clientSecret) {
    return { success: false, error: '请先填写 Client ID 和 Client Secret' };
  }
  if (!safeStorage.isEncryptionAvailable()) {
    return { success: false, error: '当前系统不支持安全存储，无法连接' };
  }

  const oAuth2Client = createOAuthClient(clientId, clientSecret);
  const state = crypto.randomBytes(32).toString('base64url');
  const { codeVerifier, codeChallenge } = await oAuth2Client.generateCodeVerifierAsync();
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [SCOPE],
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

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
      const returnedState = url.searchParams.get('state');

      if (error) {
        settle({ success: false, error: `Google 授权被拒绝(${error})` }, res);
        return;
      }
      if (returnedState !== state) {
        settle({ success: false, error: '授权回调校验失败，请重试' }, res);
        return;
      }
      if (!code) {
        settle({ success: false, error: '授权回调缺少 code' }, res);
        return;
      }
      oAuth2Client
        .getToken({ code, codeVerifier, redirect_uri: REDIRECT_URI })
        .then(({ tokens }) => {
          saveToken(tokens);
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
  loadToken,
  saveToken,
  clearToken,
  isConnected,
  getAuthorizedClient,
  REDIRECT_URI,
};
