# 专注会话同步到 Google Calendar

## 背景

TABreak 是一个 Electron 桌面应用,提供专注计时 + 休息提醒。目前每次专注会话结束(`focus-ended` 事件)后,`src/main/stats.js` 的 `recordSession()` 会把 `{ completedAt, durationMs, taskName }` 写入本地 `userData/stats.json`,仅用于本地统计展示(设置页/统计页)。

本设计新增:将每次**自然完成**的专注会话,自动同步为 Google Calendar 上的一个日历事件。

## 范围

- 仅支持 Google Calendar(不做 Outlook/其他日历,后续如需可作为独立的 spark 迭代)
- 仅同步"自然到时结束"的专注会话(与现有 `recordSession` 的触发条件一致);中途取消(`cancelFocus`)的会话不记录、不同步,行为与现状保持一致
- 不做双向同步(不从 Google Calendar 读取/删除/更新已同步的事件)

## 架构

新增两个 main 进程模块:

- **`src/main/googleAuth.js`** —— 负责 OAuth2 授权全流程:
  - 发起系统浏览器登录(`shell.openExternal`)
  - 本地固定端口 HTTP server 接收授权回调
  - 用 `googleapis` 的 `OAuth2Client` 换取 access token / refresh token
  - 用 Electron `safeStorage`(系统级加密存储,Windows 上基于 DPAPI)加密 refresh token 后写入 `userData/google-auth.enc`
  - 提供 `loadToken()` / `clearToken()` / `isConnected()` 等方法

- **`src/main/googleCalendarSync.js`** —— 负责实际的同步逻辑:
  - 检查是否已连接(token 是否存在)
  - 根据设置决定目标日历:`primary` 或专属 "TABreak" 日历(首次使用专属日历模式时通过 API 自动创建,日历 ID 存入 `settings.json`)
  - 把一条 session 记录转换为 Calendar API 的 event payload 并调用 `events.insert`
  - 更新 session 的 `syncStatus`
  - 暴露 `syncPendingSessions()`,在每次专注结束时被调用,一次性尝试同步所有 `syncStatus !== 'synced'` 的历史记录(自动补传之前失败/未同步的)

新增生产依赖:`googleapis`(官方 Google API Node SDK,负责 OAuth2 token 管理与刷新、Calendar API 调用)。

### 技术选型说明

调用 Google Calendar API 有两种方式:
- **官方 `googleapis` npm 包**(采用):token 刷新、API 调用都已封装好,代码量少、可靠性高。代价是增加应用体积,对桌面应用可接受。
- 手写 REST 调用:免依赖,但 OAuth2 的 token 交换/过期刷新逻辑需要自己实现和维护,细节多、出错概率更高。个人项目不划算,不采用。

## 现有文件改动

- **`timer.js`**:`startFocus()` 记录 `this.startedAt = Date.now()`,并加入 `getSnapshot()` 返回值,用于准确反映专注会话的真实起止时间(避免暂停/恢复导致的时长偏差)
- **`stats.js`**:
  - `recordSession()` 新增入参/字段:`startedAt`(真实开始时间)、`syncStatus`(初始值 `'pending'`)
  - 新增 `updateSessionSyncStatus(session, status)` —— 按 session 标识更新同步状态
  - 新增 `getUnsyncedSessions()` —— 返回所有 `syncStatus !== 'synced'` 的记录
- **`main.js`**:`focus-ended` 处理器里,`recordSession` 之后异步调用 `googleCalendarSync.syncPendingSessions()`(不阻塞、不影响现有通知/弹窗逻辑)
- **`settings.js`**:`DEFAULTS` 新增 `googleCalendar` 配置块:
  ```js
  googleCalendar: {
    clientId: '',
    clientSecret: '',
    calendarTarget: 'dedicated', // 'primary' | 'dedicated'
    dedicatedCalendarId: null,
  }
  ```
- **设置页 UI**(`settings.html` / `settings.js` / `settings.css`):新增"Google 日历同步"区块
  - Client ID / Client Secret 输入框
  - "连接 / 断开 Google 日历"按钮 + 连接状态展示
  - 日历目标选择:写入主日历 / 写入专属 TABreak 日历(默认专属)

## 数据流

### 连接账号

1. 用户在设置页填好 Client ID / Secret(存入 `settings.json`),点击"连接"
2. `googleAuth.js` 在 `127.0.0.1:5000` 起本地 HTTP server(固定端口 —— Google OAuth 客户端的 Authorized redirect URI 要求精确匹配,不能用随机端口),用系统浏览器打开 Google 授权页,scope 为 `https://www.googleapis.com/auth/calendar`(需要能创建日历,而不仅是管理事件)
3. 用户登录并同意后,Google 重定向到 `http://127.0.0.1:5000/callback?code=...`
4. 本地 server 收到 `code` 后关闭,用 `OAuth2Client` 换取 token
5. refresh token 加密后写入 `google-auth.enc`;设置页显示"已连接"
6. 若这一步失败(Client Secret 填错、用户拒绝授权等),设置页给出文字提示(这是用户主动触发的操作,失败需要让用户知道)

### 专注结束自动同步

1. `timer.js` 的 `focus-ended` 事件携带 `{ startedAt, completedAt: now, durationMs, taskName }`
2. `stats.recordSession()` 写入一条 `syncStatus: 'pending'` 的记录
3. `googleCalendarSync.syncPendingSessions()` 被调用:
   - 未连接(无 token)→ 直接静默返回,不影响专注/休息流程
   - 已连接 → 加载 token(`googleapis` 的 `OAuth2Client` 会在需要时自动用 refresh token 刷新 access token)
   - 确定目标日历:`primary` 直接用;`dedicated` 则检查 `settings.json` 是否已有 `dedicatedCalendarId`,没有则调 API 创建一个名为 "TABreak" 的日历并保存 ID
   - 遍历所有 `syncStatus !== 'synced'` 的记录(含本次新记录 + 历史遗留的),逐条构造事件 payload 并调用 `events.insert`:
     ```js
     {
       summary: session.taskName || 'TABreak 专注',
       start: { dateTime: new Date(session.startedAt).toISOString() },
       end: { dateTime: new Date(session.completedAt).toISOString() },
     }
     ```
   - 单条成功 → 该记录 `syncStatus` 更新为 `'synced'`
   - 单条失败(网络错误、日历被手动删除导致 404 等)→ 该记录 `syncStatus` 更新为 `'failed'`,写 console 日志,不通知用户,继续处理下一条;`getUnsyncedSessions()` 会同时捞出 `'pending'`(从未尝试过)和 `'failed'`(尝试过但失败)的记录,下次专注结束时一起重试

## 错误处理

- **未连接账号**:同步逻辑一进来就返回,专注/休息主流程完全不受影响
- **后台自动同步失败**(网络、token 刷新失败、API 报错):静默处理,记录 `syncStatus` 置为 `'failed'`,下次自动重试,不弹通知打扰用户
- **手动连接账号失败**:设置页文字提示,因为是用户主动发起的操作
- **专属日历被手动删除**:插入事件报错(404/410 等)→ 按失败处理、保留 pending、下次重试;不自动重建日历,避免用户主动删除后又被静默重建

## 测试

项目目前未引入任何测试框架,本功能不额外引入测试基础设施,延续现有项目风格:

- **手动端到端验证**(依赖真实 Google 账号,无法自动化):
  1. 在 Google Cloud Console 注册 OAuth 客户端(Desktop app 类型),配置 Authorized redirect URI 为 `http://127.0.0.1:5000/callback`,把 Client ID/Secret 填入设置页并完成一次连接授权
  2. 完成一次专注会话,确认 Google Calendar 主日历/专属日历(按设置)中出现对应事件,标题、起止时间正确
  3. 切换"专属 TABreak 日历"模式,确认日历被自动创建且事件写入正确的日历
  4. 断网或故意填错 Client Secret,确认连接/同步失败时专注流程本身不受影响,恢复后能自动补传之前失败的记录
- **可脱离 Google API 单独验证的逻辑**:
  - "session → Calendar event payload" 的转换写成纯函数,可以直接跑一下检查输出结构是否符合预期
  - `stats.js` 中 `syncStatus` 的状态流转(pending → synced / failed)逻辑与网络调用解耦,便于单独检查

实现完成后会用 `run` skill 实际启动应用,走一遍"专注结束 → 日历自动出现事件"的完整链路进行验证(OAuth 首次授权这一步需要用户本人的 Google 账号手动登录完成,无法代劳)。

## 前提条件(需用户手动完成)

- 在 Google Cloud Console 创建项目、启用 Google Calendar API
- 创建 OAuth 2.0 客户端 ID(类型:Desktop app),配置 Authorized redirect URI 为 `http://127.0.0.1:5000/callback`
- 将得到的 Client ID / Client Secret 填入 TABreak 设置页
