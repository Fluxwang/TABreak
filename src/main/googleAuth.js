const http = require('http');
const fs = require('fs');
const path = require('path');
const { app, shell, safeStorage } = require('electron');
const { google } = require('googleapis');

const REDIRECT_PORT = 5000;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const SCOPE = 'https://www.googleapis.com/auth/calendar';
const AUTH_TIMEOUT_MS = 2 * 60 * 1000;

function getTokenPath() {
  return path.join(app.getPath('userData'), 'google-auth.enc');
}

function createOAuthClient(clientId, clientSecret) {
  return new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI);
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

function respondCallback(res, ok) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    ok
      ? '<html><body><p>授权成功，可以关闭这个页面了。</p></body></html>'
      : '<html><body><p>授权未完成，请返回 TABreak 重试。</p></body></html>'
  );
}

function connect({ clientId, clientSecret }) {
  return new Promise((resolve) => {
    if (!clientId || !clientSecret) {
      resolve({ success: false, error: '请先填写 Client ID 和 Client Secret' });
      return;
    }
    if (!safeStorage.isEncryptionAvailable()) {
      resolve({ success: false, error: '当前系统不支持安全存储，无法连接' });
      return;
    }

    const oAuth2Client = createOAuthClient(clientId, clientSecret);
    const authUrl = oAuth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [SCOPE],
    });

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

      respondCallback(res, !error);

      if (error) {
        settle({ success: false, error: `Google 授权被拒绝(${error})` });
        return;
      }
      oAuth2Client
        .getToken(code)
        .then(({ tokens }) => {
          saveToken(tokens);
          settle({ success: true });
        })
        .catch((err) => {
          settle({ success: false, error: `换取 token 失败:${err.message}` });
        });
    });

    function settle(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      server.close();
      resolve(result);
    }

    server.on('error', (err) => {
      settle({ success: false, error: `本地端口 ${REDIRECT_PORT} 无法监听:${err.message}` });
    });

    server.listen(REDIRECT_PORT, '127.0.0.1', () => {
      shell.openExternal(authUrl);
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
