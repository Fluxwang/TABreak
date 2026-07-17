# 专注会话同步到 Google Calendar

## 背景

TABreak 是一个 Electron 桌面应用,提供专注计时 + 休息提醒。目前每次专注会话结束(`focus-ended` 事件)后,`src/main/stats.js` 的 `recordSession()` 会把 `{ completedAt, durationMs, taskName }` 写入本地 `userData/stats.json`,仅用于本地统计展示(设置页/统计页)。

本设计新增:将每次**自然完成**的专注会话,自动同步为 Google Calendar 上的一个日历事件。

## 范围

- 仅支持 Google Calendar(不做 Outlook/其他日历,后续如需可作为独立的 spark 迭代)
- 仅同步"自然到时结束"的专注会话(与现有 `recordSession` 的触发条件一致);中途取消(`cancelFocus`)的会话不记录、不同步,行为与现状保持一致
- 不做双向同步(不从 Google Calendar 读取/删除/更新已同步的事件)
- 仅同步**功能上线后产生的新记录**(即带 `startedAt` 字段的记录);上线前已存在的历史记录不做迁移、不追溯同步(详见"现有文件改动"里 `getUnsyncedSessions()` 的说明)
- OAuth scope 仅申请 `https://www.googleapis.com/auth/calendar`,不申请账号身份信息(email/profile)相关 scope——设置页只区分"已连接/未连接",不显示具体连的是哪个 Google 账号。个人桌面单用户场景下这个信息价值不大,换来的是更小的授权同意范围

## 架构

新增两个 main 进程模块:

- **`src/main/googleAuth.js`** —— 负责 OAuth2 授权全流程:
  - 发起系统浏览器登录(`shell.openExternal`)
  - 本地固定端口(`127.0.0.1:5000`)HTTP server 接收授权回调,带 2 分钟超时:超时或收到回调后都会关闭 server,避免端口一直被占用;回调命中时返回一个简单的静态 HTML 提示"授权成功,可以关闭这个页面了"
  - 用 `googleapis` 的 `OAuth2Client` 换取 access token / refresh token
  - 用 Electron `safeStorage`(系统级加密存储,Windows 上基于 DPAPI)加密 refresh token 后写入 `userData/google-auth.enc`;若 `safeStorage.isEncryptionAvailable()` 返回 `false`(项目目前只打 Windows 包,基本不会遇到),直接让连接操作失败并提示"当前系统不支持安全存储",不做明文兜底
  - 提供 `loadToken()` / `saveToken()` / `clearToken()` / `isConnected()` 等方法;`clearToken()` 会被"断开连接"和"检测到 token 失效"两种场景复用

- **`src/main/googleCalendarSync.js`** —— 负责实际的同步逻辑:
  - 检查是否已连接(token 是否存在)
  - 根据设置决定目标日历:`primary` 或专属 "TABreak" 日历(首次使用专属日历模式时通过 API 自动创建,日历 ID 存入 `settings.json`)
  - 把一条 session 记录转换为 Calendar API 的 event payload 并调用 `events.insert`
  - 更新 session 的 `syncStatus`
  - 暴露 `syncPendingSessions()`,在三个时机被调用(见"数据流"):专注结束、账号连接成功、应用启动完成;一次性尝试同步所有 `syncStatus !== 'synced'` 的记录(自动补传之前失败/未同步的)
  - 模块内维护一个 `syncing` 布尔标志作为简单的重入锁:`syncPendingSessions()` 一进来检查如果已经在跑就直接返回,跑完再置回 `false`——三个触发点理论上可能在极端情况下短时间内重叠调用,如果不加锁,专属日历模式下可能因为 `dedicatedCalendarId` 还没保存成功而并发创建出两个同名日历,数据分裂

新增生产依赖:`googleapis`(官方 Google API Node SDK,负责 OAuth2 token 管理与刷新、Calendar API 调用)。

### 技术选型说明

调用 Google Calendar API 有两种方式:
- **官方 `googleapis` npm 包**(采用):token 刷新、API 调用都已封装好,代码量少、可靠性高。代价是增加应用体积,对桌面应用可接受。
- 手写 REST 调用:免依赖,但 OAuth2 的 token 交换/过期刷新逻辑需要自己实现和维护,细节多、出错概率更高。个人项目不划算,不采用。

## 现有文件改动

- **`timer.js`**:`startFocus()` 记录 `this.startedAt = Date.now()`,并加入 `getSnapshot()` 返回值,用于准确反映专注会话的真实起止时间(避免暂停/恢复导致的时长偏差)
- **`stats.js`**:
  - `recordSession()` 新增字段:`startedAt`(真实开始时间,同时复用作为这条记录的唯一标识——毫秒精度足够保证两次专注不会撞同一个值,不需要额外引入 `crypto.randomUUID()`)、`syncStatus`(初始值 `'pending'`)
  - 新增 `updateSessionSyncStatus(startedAt, status)` —— 按 `startedAt` 匹配并更新对应记录的同步状态
  - 新增 `getUnsyncedSessions()` —— 返回所有 `syncStatus !== 'synced'` **且带有 `startedAt` 字段**的记录。功能上线前的老记录没有 `startedAt`,天然被这个过滤条件排除,不会被误当成待同步数据(也避免了用 `completedAt - durationMs` 倒推不准确的开始时间)
- **`main.js`**:
  - `focus-ended` 处理器里,`recordSession` 之后异步调用 `googleCalendarSync.syncPendingSessions()`(不阻塞、不影响现有通知/弹窗逻辑)
  - `app.whenReady()` 里,加载完 settings 后,如果 Google 账号已连接,也异步调用一次 `syncPendingSessions()`,补传应用未运行期间积压的失败/待同步记录
- **`settings.js`**:`DEFAULTS` 新增 `googleCalendar` 配置块:
  ```js
  googleCalendar: {
    clientId: '',
    clientSecret: '', // 明文存储,Google 官方对 Desktop app 类型 OAuth 客户端的 client secret 就不作为强机密对待
    calendarTarget: 'dedicated', // 'primary' | 'dedicated'
    dedicatedCalendarId: null,
  }
  ```
  切换 `calendarTarget` 只影响**以后**新产生的同步,不会把已经同步过去的历史事件迁移或重复插入到新的目标日历(设计范围里已声明不做双向同步/事件更新能力)
- **设置页 UI**(`settings.html` / `settings.js` / `settings.css`):新增"Google 日历同步"区块
  - Client ID / Client Secret 输入框
  - "连接 / 断开 Google 日历"按钮 + 连接状态展示(仅"已连接/未连接"文字,不显示具体账号)
  - 日历目标选择:写入主日历 / 写入专属 TABreak 日历(默认专属)
  - 点击"连接"后按钮 disable 并显示"等待浏览器授权中…",直到 IPC 调用 resolve(成功/失败/超时)再恢复;不引入额外的推送事件,复用现有 `invoke`/`await` 模式(见"数据流 → 连接账号")

## 数据流

### 连接账号

1. 用户在设置页填好 Client ID / Secret(存入 `settings.json`),点击"连接"——渲染进程调用 `await window.api.connectGoogleCalendar()`,按钮 disable、显示"等待浏览器授权中…"
2. 对应的 `ipcMain.handle('connect-google-calendar', ...)` 里,`googleAuth.js` 在 `127.0.0.1:5000` 起本地 HTTP server(固定端口 —— Google OAuth 客户端的 Authorized redirect URI 要求精确匹配,不能用随机端口),用系统浏览器打开 Google 授权页,scope 为 `https://www.googleapis.com/auth/calendar`(需要能创建日历,而不仅是管理事件,不申请 email/profile scope)
3. 用户登录并同意后,Google 重定向到 `http://127.0.0.1:5000/callback?code=...`;本地 server 返回一个简单的静态 HTML("授权成功,可以关闭这个页面了")
4. 本地 server 收到 `code` 后关闭,用 `OAuth2Client` 换取 token;若 2 分钟内没收到回调(用户没操作/关掉了浏览器标签页),server 自动超时关闭
5. refresh token 加密后写入 `google-auth.enc`;IPC 调用 resolve 成功,设置页显示"已连接",随后立刻触发一次 `syncPendingSessions()`(见下文),把连接之前积压的记录尽快补传
6. 若中途失败(Client Secret 填错、用户拒绝授权、超时、`safeStorage` 不可用等),IPC 调用 resolve 失败原因,设置页给出文字提示(这是用户主动触发的操作,失败需要让用户知道),按钮恢复可点击

### 断开连接

1. 用户在设置页点击"断开",调用 `googleAuth.clearToken()` 删除本地加密的 token 文件
2. 同时清空 `settings.json` 里的 `dedicatedCalendarId`(重置为 `null`)——这个 ID 是绑定在"上一个已连接账号"下的私有状态,断开后应该失效;否则下次重新连接(哪怕是同一账号但日历已被手动删除,或换了个账号)时,同步逻辑会拿着这个失效 ID 去插入事件,每次都报错却看不出原因
3. 设置页恢复显示"未连接"

### 自动同步(专注结束 / 连接成功 / 应用启动,共三个触发点)

1. 触发来源之一:`timer.js` 的 `focus-ended` 事件携带 `{ startedAt, completedAt: now, durationMs, taskName }`,`stats.recordSession()` 写入一条 `syncStatus: 'pending'` 的新记录,随后调用 `syncPendingSessions()`
2. 触发来源之二:账号连接成功那一刻(见上文"连接账号"步骤 5)
3. 触发来源之三:应用启动完成(`app.whenReady()`)时,如果已连接
4. `googleCalendarSync.syncPendingSessions()` 内部:
   - 进入时若模块内 `syncing` 标志已为 `true`(说明有另一次调用还没跑完),直接返回,不重入
   - 未连接(无 token)→ 直接静默返回,不影响专注/休息流程
   - 已连接 → 加载 token(`googleapis` 的 `OAuth2Client` 会在需要时自动用 refresh token 刷新 access token)
   - 确定目标日历:`primary` 直接用;`dedicated` 则检查 `settings.json` 是否已有 `dedicatedCalendarId`,没有则调 API 创建一个名为 "TABreak" 的日历并保存 ID
   - 调用 `getUnsyncedSessions()` 取出所有待处理记录(自动排除没有 `startedAt` 的老数据,见"现有文件改动"),逐条构造事件 payload 并调用 `events.insert`:
     ```js
     {
       summary: session.taskName || 'TABreak 专注',
       start: { dateTime: new Date(session.startedAt).toISOString() },
       end: { dateTime: new Date(session.completedAt).toISOString() },
     }
     ```
   - 单条成功 → 该记录 `syncStatus` 更新为 `'synced'`
   - 单条失败 → 区分错误类型(见"错误处理"):认证类错误直接清空本地连接状态并中止本轮同步;其他错误该记录 `syncStatus` 置为 `'failed'`,继续处理下一条
   - 结束时(无论成功失败)把 `syncing` 标志重置为 `false`

## 错误处理

- **未连接账号**:同步逻辑一进来就返回,专注/休息主流程完全不受影响
- **后台自动同步失败,需要区分两类错误**:
  - **认证类错误**(HTTP 401、`invalid_grant` 等,说明 refresh token 本身已经失效,比如用户在 Google 账号设置里手动撤销了 TABreak 的访问权限):这类错误不会自愈,继续重试没有意义,还会让设置页一直显示"已连接"却实际不可用、误导用户。处理方式是调用 `googleAuth.clearToken()`(同时清空 `dedicatedCalendarId`,和"断开连接"走同一套清理逻辑)把状态打回"未连接",中止本轮同步。用户下次打开设置页会自然看到"未连接",引导他重新走一遍连接流程
  - **其他错误**(网络超时、5xx、日历被手动删除导致的 404/410 等临时性或环境性问题):记录 `syncStatus` 置为 `'failed'`,静默处理、写 console 日志,不通知用户,下次自动重试;不自动重建被删除的日历,避免用户主动删除后又被静默重建
- **手动连接账号失败**(Client Secret 填错、用户拒绝授权、2 分钟超时、`safeStorage` 不可用等):设置页文字提示,因为是用户主动发起的操作,失败需要让用户当场知道

## 测试

项目目前未引入任何测试框架,本功能不额外引入测试基础设施,延续现有项目风格:

- **手动端到端验证**(依赖真实 Google 账号,无法自动化):
  1. 在 Google Cloud Console 注册 OAuth 客户端(Desktop app 类型),配置 Authorized redirect URI 为 `http://127.0.0.1:5000/callback`,把 Client ID/Secret 填入设置页并完成一次连接授权
  2. 完成一次专注会话,确认 Google Calendar 主日历/专属日历(按设置)中出现对应事件,标题、起止时间正确
  3. 切换"专属 TABreak 日历"模式,确认日历被自动创建且事件写入正确的日历
  4. 断网或故意填错 Client Secret,确认连接/同步失败时专注流程本身不受影响,恢复后能自动补传之前失败的记录
  5. 在 Google 账号的第三方应用权限页面手动撤销 TABreak 的访问权限,确认下次同步会把设置页状态自动打回"未连接",而不是无限空转重试
  6. 点击"断开"后重新连接,确认专属日历模式下会重新创建一个新的 TABreak 日历(而不是复用断开前的 `dedicatedCalendarId`)
- **可脱离 Google API 单独验证的逻辑**:
  - "session → Calendar event payload" 的转换写成纯函数,可以直接跑一下检查输出结构是否符合预期
  - `stats.js` 中 `syncStatus` 的状态流转(pending → synced / failed)逻辑与网络调用解耦,便于单独检查

实现完成后会用 `run` skill 实际启动应用,走一遍"专注结束 → 日历自动出现事件"的完整链路进行验证(OAuth 首次授权这一步需要用户本人的 Google 账号手动登录完成,无法代劳)。

## 前提条件(需用户手动完成)

- 在 Google Cloud Console 创建项目、启用 Google Calendar API
- 创建 OAuth 2.0 客户端 ID(类型:Desktop app),配置 Authorized redirect URI 为 `http://127.0.0.1:5000/callback`
- 将得到的 Client ID / Client Secret 填入 TABreak 设置页
