# 实现细节与协议参考

> 对应 **v1.2.1**。本文记录实际实现，§13 列出与旧版文档的差异。

## 1. 范围、基线与代码地图

- 协议基线为 Capy Desktop `0.14.1`（Electron `45.3.3`、Chromium `156.0.8078.100`）。核对范围包括安装包 `resources/app.asar` 内的主进程 `out/main/main.js` 和渲染层 `index-*.js`、`jams-*.js`、`events-*.js`、`models-*.js`、`store.worker-*.js`。
- 版本探测（`adapters/capy/client-version.mjs`）：`currentVersion()` 立即返回当前值，后台探测 `https://downloads.capy.ai/stable/latest.yml`（`version:` 行，超时 4 秒）与 `https://capy.ai/download`（`Version x.y.z`，超时 6 秒）；成功结果缓存 24 小时并写 `stateDir/desktop-version.json`，失败负缓存 5 分钟；探测成功后 `UA` 与设备隧道 `clientVersion` 全进程同步更新。落盘版本只作兜底与首屏 UA，不命中新鲜 TTL。
- 逆向只读取安装包与公开协议字段，不读取或输出本机 `%APPDATA%\Capy` 下的凭据值；本插件不拿本机已登录账号做真实对话或建线程。
- 代码地图：
  - `index.mjs` 装配插件依赖，提供 `config`、`auth`、`provider`、`chat.headers`、`dispose` 等宿主钩子，维护模型目录与快照和额度查询。
  - `src/capy/adapters/host/http-gateway.mjs` 实现宿主 HTTP 路由、请求解析、附件绑定、流处理与响应编码。16 个导出见 §7.1。
  - `src/capy/application/chat.mjs` 的 `ChatUseCase` 编排回合。`legacy-tool-envelope.mjs` 选择工具模式（§5.1、§5.12），`turn-stream.mjs` 负责投递、实时流、公共 SSE 和清理（§6）。`ads-resume.mjs` 解析开关、构造线程链接并控制广告等待与续跑（§6.2）。`thread-ops.mjs` 提供远端状态探测、等待与恢复、错误映射、广告预检、JWT 缓存和压缩摘要流。`session-jwt.mjs` 计算缓存截止时间并处理单次换票重试（§2.4）。
  - 本地会话由 `conversation.mjs` 的 `ConversationRegistry` 管理。`response-lineage.mjs` 记录执行者、响应节点和工具批次归属。`domain/thread-fsm.mjs` 推导阶段和写入补丁。`turn-projection.mjs` 提供正交的 `buildTurnInput` 事实、`isUserPrompt`、`isPassiveUser` 与消息分类，`history-digest.mjs` 计算摘要，`turn-history.mjs` 核对全历史，`turn-decision.mjs` 决定动作，`turn-reuse.mjs` 执行取锁、复核、恢复与压缩接续（含 `activitySnapshot`）。`turn-prompt.mjs` 筛选附件并拼装提示词，`context-rotation.mjs` 处理预警与轮换，`turn-finalize.mjs` 的 `sealToolCalls` 与 `commitTurn` 及 `thread-transition.mjs` 负责工具封存和原线程或候选线程的原子提交（§5.14、§8）。
  - `tool-recovery.mjs` 负责回填归属、恢复输入和失效映射清理。`chat.mjs` 继续导出 `latestToolReturn` 和 `recoverStaleHeldTool`。`tool-session.mjs` 管理本轮订阅、结果结算、工具交付、原生通知和掉线探测。`JamSession` 管理订阅确认与事件队列，`ToolBridgeHub` 持有上下文、挂起调用及响应目标。
  - `tool-mapping.mjs` 负责能力匹配、路径与补丁改写、PowerShell 包装和代理入参构建。`tool-result-shaper.mjs` 负责错误推断、7:3 截断、图片和原生结果信封整形。`invocations.mjs` 管理调用登记、防重、等待方和重载交付证明，`tool-outputs.mjs` 管理内存长输出。
  - 其他应用模块包括 `catalog.mjs`、`app-free-models.mjs`、`usage.mjs`、`setup-guide.mjs`、`request-options.mjs`、`attachments.mjs`、`tools.mjs`、`tool-sniff.mjs`、`workspace-target.mjs`、`login.mjs`、`stream.mjs`、`minimal-gate.mjs`、`native-tool-guard.mjs`、`response-guards.mjs`、`tool-limits.mjs`、`framework-reads.mjs`、`bootstrap-probes.mjs`、`thread-state.mjs`、`device.mjs` 和 `key-hash.mjs`。
  - `src/capy/adapters/capy/` 中，`realtime-client.mjs` 管理实时连接、心跳、鉴权续期与退避，`realtime-events.mjs` 解码事件。设备连接、帧协议与设备调用路由分别在 `device-tunnel.mjs`、`device-tunnel-frame.mjs`、`invocation-router.mjs`（§4）。`device-host-info.mjs` 提供宿主信息、工作区、状态目录和 `FileSecretStore`，`device-machine-tools.mjs` 执行机器能力检查及受限读写。
  - 会话存储入口是 `adapters/capy/store-factory.mjs`。`sqlite-conversation-store.mjs` 与 `conversation-store.mjs` 提供两种后端，底层分别使用 `adapters/platform/sqlite-adapter.mjs` 和 `state-file-lock.mjs`（§8）。
  - Capy 适配层还包括 `app-client.mjs`、`public-client.mjs`、`endpoints.mjs`、`client-version.mjs`、`machine-capability.mjs`、`machine-path.mjs`、`browser-login.mjs`、`local-login.mjs`、`cookie-login.mjs`、`clerk-client.mjs` 和 `model-snapshot-store.mjs`。
  - `src/capy/adapters/platform/` 还包括 `proxy-fetch.mjs`、`proxy-websocket.mjs`、`guarded-fetch.mjs`、`http.mjs`、`dpapi.mjs`、`token-estimate.mjs`、`console-logger.mjs`、`memory-cache.mjs`、`system-clock.mjs` 和 `ulid.mjs`。
  - 其他边界包括 `adapters/host/magpie-auth.mjs`、`domain/{chat,errors,model,account,net,workspace,context-usage}.mjs`、`protocol/{openai,responses,sse}.mjs`、`observability/redact.mjs` 及 `src/{quota,credential,refresh-lock,usage-cache}.mjs`。
  - `src/capy/application/compaction-bridge.mjs` 管理本机压缩桥接的鉴权、发现文件、摘要与提交票据（§8.3）；可选脚本 `scripts/setup-dsh-compaction-bridge.mjs` 在 `DSH_HOME` 安装/卸载独立的 Cordis 发送端插件（§8.3）。
  - `src/capy/application/compaction-detect.mjs` 负责切换模式归一化、摘要头识别和工具配对与末轮问题校验（§8.4）。云端压缩事件与原线程续流见 §6.1。
  - `src/capy/application/branch-isolation.mjs` 选择独立分支并核对带追问的回填。`sidechat-fork.mjs` 识别 DSH 占位结果并为隔离首轮筛选文字历史（§8）。
  - `src/capy/adapters/compat/client-messages.mjs` 集中客户端兼容方言：合成工具结果三态（`none`/`suspect`/`fork`）、图片占位与回声文本、运行时记忆、提醒分类、日期/环境快照、后台通知和压缩摘要头。`client-identity.mjs` 集中请求头读取、Chat/Responses 共用的请求体会话身份与客户端能力解析，以及排除 `assistant` 与 `tool` 的客户端工作目录提取。
  - `src/capy/adapters/capy/snapshot-reconciler.mjs` 为文件与 SQLite 两个会话后端共享版本 1 快照校验、索引、容量淘汰计划、三方合并和 `matchesSnapshot`（§8）。
  - `scripts/check-dsh-compaction.mjs` 是离线回放入口，8 个实验模块归档在 `scripts/experiments/dsh-compaction/{evidence,history,inbox,loop,relay,resume,trial,turns}.mjs`（§8.2）。
  - `src/` 下 103 个 `.mjs` 均可沿静态导入或再导出从 `index.mjs` 到达。含入口共 104 个生产模块。
  - 源码自检入口 `scripts/doctor.mjs` 用 `detectSqliteRuntime` 和 `resolveStoreBackend` 报告内置驱动能力与预计后端，不打开会话库或试写 WAL。状态目录只统计会话文件与缓存修改时间，仅从普通小文件 `desktop-version.json` 读取版本。默认对比公开清单，`--offline` 跳过网络，`--json` 输出结构化结果。自检和其他开发脚本均不进入 npm 发布清单。

## 2. HTTP 客户端画像

### 2.1 端点

| 常量 | 值 |
|---|---|
| `CAPY_PUBLIC` / `BASE` | `https://api.capy.ai/api/v1` |
| `CAPY_APP` | `https://api.capy.ai/app` |
| `CAPY_FAPI` | `https://clerk.capy.ai` |
| `CAPY_ORIGIN` | `https://capy.ai` |
| `CAPY_REALTIME` | `wss://realtime-production.cloud.capy.ai/realtime` |
| `DEVICE_TUNNEL` | `wss://device-tunnel-production.cloud.capy.ai/tunnel` |
| `CAPY_APP_ORIGIN` | `capy://app` |
| `CONTRACT_VERSION` | `2` |

### 2.2 两套请求头（不能混用）

`clientHeaders(jwt, clientId)`（桌面端主 App 构造器 `oVe`）：

- `authorization: Bearer <jwt>`、`accept: */*`、`accept-language: en-US`、`origin: capy://app`、`priority: u=1, i`
- `sec-ch-ua: "Not:A-Brand";v="8", "Chromium";v="156"`、`sec-ch-ua-mobile: ?0`、`sec-ch-ua-platform: "Windows"`
- `sec-fetch-dest: empty`、`sec-fetch-mode: cors`、`sec-fetch-site: cross-site`
- `traceparent: 00-<32hex>-<16hex>-01`（每请求随机）
- `user-agent`：见 §2.3
- `x-capy-client-surface: desktop`、`x-capy-client-features: message-edit,visual,ads-models,needs-you,tolerant-models`（固定五项，不再按广告模型条件拼接）
- `x-capy-client-timezone`：运行时 IANA 时区，回退 `UTC`
- `x-capy-client-id`：32 位小写十六进制（`newClientId()` 为去横线 UUID；每账号持久化；旧记录缺失时 `deriveClientId("uid:orgId:clientJwt")` = sha256 前 32 位）
- `content-type: application/json` 仅在有 body 时添加

`storeHeaders(jwt)`（桌面端 store worker `buildClientHeaders`）：

- `authorization`、`accept: application/json`（NDJSON 端点由调用方覆盖为 `application/x-ndjson`）、`accept-language`、`origin`、`priority`、`sec-fetch-*`、`traceparent`、`user-agent`、`x-capy-client-surface`、`x-capy-client-features`、`x-capy-timezone`
- **不带** `x-capy-client-id`、`x-capy-client-timezone`、`sec-ch-ua*`

端点选择：`getJamEvents`（`GET /app/orgs/{orgId}/jams/{jamId}/events`）与 `getJam`（`POST /app/orgs/{orgId}/jams/by-id`，body `{ shapes: { detail: [jamId] } }`，`accept: application/x-ndjson`，解析 NDJSON/JSON 帧中的 `detail`、`missing` 与错误帧）用 `storeHeaders`；其余 `/app` 请求用 `clientHeaders`。`/telemetry/*` 不发送（见 §2.5）。

`publicHeaders(apiKey)`：`authorization: Bearer <apiKey>`、`accept: application/json`、`user-agent`。

### 2.3 桌面端 UA

`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Capy/<version> Chrome/156.0.8078.100 Electron/45.3.3 Safari/537.36`，`<version>` 默认 `0.14.1`，探测成功后更新。

### 2.4 Clerk 原生请求

- 换票：`POST https://clerk.capy.ai/v1/client/sessions/{sessionId}/tokens?_is_native=1&__clerk_api_version=2026-08-20&_clerk_js_version=6.43.1`，头 `authorization: Bearer <clientJwt>`、`origin: capy://app`、`content-type: application/x-www-form-urlencoded`、`priority: u=4, i`、`accept-language: en-US`、`sec-fetch-*`、`user-agent`，无 `accept`、无 `cookie`、空 body；响应带 `authorization` 时更新内存中的 `clientJwt`。
- 会话发现：`GET https://clerk.capy.ai/v1/client?_is_native=1&__clerk_api_version=2026-08-20&_clerk_js_version=6.43.1`，取 `active` 会话 id。
- 校验 JWT `azp` 为 `capy://app`（桌面端）或 `https://capy.ai`（网页）。

#### 会话 JWT 的复用与换票

- `thread-ops.mjs` 的 `createJwtCache` 按账户和 Clerk 会话隔离，默认缓存上限为 128 项，`JWT_TTL_MS = 35_000`。取票成功时，`session-jwt.mjs` 的 `jwtExpiresAt` 对三段式 JWT 的有限数字 `exp` 取 `Math.min(now + ttlMs, exp * 1000 - 20_000)`。截止时间已到则不缓存。其他格式或缺少有效 `exp` 时沿用 `now + ttlMs`。
- `invalidate(session, staleJwt)` 仅清除匹配的旧票，省略第二个参数时清除该会话缓存。`forceRefresh: true` 跳过缓存和普通在途请求，可合并 TTL 内尚未取消的强刷。已被取代的请求返回时不能覆盖新票。
- 普通回合和压缩摘要在工作区解析、线程探测、广告预检、投递、失败详情、用量查询和中断清理等请求前通过 `withFreshJwt` 取票。仅当首次业务请求抛出 `CapyError` 且 `kind === "session_expired"`（401）、信号未取消时，清除匹配的旧票并强制换票，重试该请求一次。投递沿用同一 `clientKey` 和目标 `jamId`。Clerk 换票或第二次请求失败时，包装器原样抛出错误。

### 2.5 残余信号（外部观察，非代码事实）

- 桌面端每 60 秒向 `/app/orgs/{orgId}/telemetry/metrics` 与 `/spans` 上报；本插件不上报。
- 桌面端在 `/me/acquisition` 带 `x-capy-acquisition-release: <version>`；本插件不调用。
- 公开报告里唯一被确认的服务端封禁信号是 `capy/AccountSuspended`：`GET /app/me` 返回 403，JSON `_tag` 为 `capy/AccountSuspended`；此时 Clerk 登录仍有效，但 App 接口与设备隧道都会被拒。
- 并发：社区报告同一账号并发 ≥3 会被上游排队（首字约 90 秒），建议并发 ≤2；本插件 `maxConcurrency = 2`。
- 这些是外部观察，服务端是否据此判定无法从客户端代码确认；本插件不伪造遥测。

## 3. createJam 与工作区解析

### 3.1 载荷

```json
{
  "jamId": "jam_<ULID>",
  "requestId": "<ULID>",
  "message": "<prompt>",
  "files": [{ "fileId": "...", "name": "...", "mediaType": "...", "sizeBytes": 123 }],
  "clientKey": "<与 requestId 相同的 ULID>",
  "model": { "modelId": "...", "reasoningMode": "high" },
  "device": {
    "deviceId": "device_...",
    "workspace": { "kind": "linked", "root": "F:\\project\\demo" }
  }
}
```

- 端点：设置 `MAGPIE_CAPY_PROJECT_ID` 时 `POST /app/orgs/{orgId}/projects/{projectId}/jams`；否则 `POST /app/orgs/{orgId}/jams`。
- 只写有值字段，缺失字段省略（不是显式 `null`）；`files`、`promptVariant`、`reasoningMode`、`model.modes` 仅在存在时出现；`model.reasoningMode` 只在模型声明的 `reasoningModes` 内发送。
- `device.workspace` 来自 `MAGPIE_CAPY_WORKSPACE`：`linked:<绝对目录>`、`worktree[:repo1,repo2]` 或 JSON；支持 `linked`（`root`，可选 `roots` 映射）与 `worktree`（可选 `repos`、`base`、`startFromOrigin`、`root`）。不设时自动解析，匹配不到才用 `{ "kind": "worktree" }`。
- `MAGPIE_CAPY_DEVICE_ID` 覆盖 `device.deviceId`；此时插件不再连接自己的无头设备。
- 插件未实现 `deviceGrant`。0.14.1 的主进程静态配置中仅看到 staging 隧道主机的 device trust pin。生产端是否强制签发仍需联验。
- `promptVariant` 默认不发。`MAGPIE_CAPY_PROMPT_VARIANT=minimal` 显式尝试。普通新建遇到一般 403 时去掉 variant 重试，并记住该账号（`minimal-gate.mjs`）。账号暂停和广告未加载单独处理。
- `CapyAppClient.createJam` 要求返回非空 `id`。仅当 `primaryMachine` 缺失或为 `null` 时，用返回的编号调用一次 `getJam`（`maxRetries: 0`）补查，不重复建线程。机器信息仍缺失、格式非法或 `kind` 不在 `device/cloud` 内时抛出 `upstream_error`。投递层另行要求 `kind === "device"`。

### 3.2 自动项目/工作区解析

未设置 `MAGPIE_CAPY_PROJECT_ID`、`MAGPIE_CAPY_WORKSPACE`、`MAGPIE_CAPY_DEVICE_ID` 时，`ChatUseCase` 按每次请求的 `x-magpie-work-dir` 自动解析：

- Magpie 在插件 fetch 上带 `x-magpie-work-dir`（percent-encoded 的 agent 工作目录）与 `x-magpie-work-git`；插件只读取，不转发给 Capy。Windows 下 `/mnt/<盘符>/...` 转成 `<盘符>:\...`。
- `WorkspaceResolver` 调 `GET /app/orgs/{orgId}/projects` 与 `GET /app/orgs/{orgId}/devices`，按账号缓存 60 秒（两源都失败时只缓存 5 秒，并保留旧值）。
- 用最长目录前缀把 `workDir` 匹配到某个设备的 `workspaces[].root`；再用该工作区的 `repos`（为空时尝试 `git remote origin`）匹配项目仓库，匹配不到时用目录名匹配项目 `name`/`code`。
- 同一目录出现在多个设备时，优先本机主机名对应的设备、已连接的外部设备（如桌面端），最后才是无头设备；匹配到的设备离线时退回无头设备。
- 匹配成功返回 `{ projectId, deviceId, workspace: { kind: "linked", root } }`；匹配不到返回空，退回无项目线程。
- 固定环境变量任意一个存在时，自动解析整体关闭，按固定值发送。

### 3.3 客户端工作目录（`clientWorkDirOf`）

- 优先扫描非 assistant 且非 tool 消息中的 DSH 规范快照行 `Current working directory: "<JSON路径>".` 与 Codex CLI `<environment_context><cwd>...</cwd></environment_context>`（限长 4096 字符、忽略嵌套块，按在消息中最后出现位置取最新一条）。工具输出里的目录文本不参与提取。
- 回退请求头 `x-magpie-work-dir`：`decodeURIComponent` + WSL `/mnt/<盘>/` 转换后，剥除外层引号与尾点。
- 候选必须 `path.isAbsolute` 且 `fs.statSync().isDirectory()` 通过本地存在性校验，才写入 `run.clientWorkDir` 并作为工具桥 `clientRoot`。

## 4. 无头设备隧道

### 4.1 连接、帧协议与调用路由

| 模块 | 职责与交接 |
|---|---|
| `device-tunnel.mjs` | `HeadlessDevice` 管理握手、心跳、重连、收包、窗口和响应目标。`handleStream` 拼合正文并解析 JSON，将请求、目标和 `respond` 回调交给 `routeInvocation`。回调经 `finishResponse` 校验目标并向原连接发送。 |
| `device-tunnel-frame.mjs` | `decodeTunnelControl` 校验 JSON 控制帧，序列化上限为 65536 字节。`encodeDataFrame` / `decodeDataFrame` 用 4 字节无符号大端流号标识二进制帧。流号为 0、空正文、超长分片和截断帧均解码为 `null`。`writeTunnelResponse` 按 `response`、正文分帧、`close` 的顺序发送，返回 `null` 表示等待额度，`false` 表示写入失败。 |
| `invocation-router.mjs` | `routeInvocation` 统一处理隧道请求与已解析的调用。`/v1/git/capture` 返回空仓库列表。调用查询与取消先按作用域和 jam 查找，POST 执行请求由 `invocations.begin` 登记，仅新认领的调用进入 `dispatchInvocation`；携带 `wait`/`hold` 参数时单次等待封顶 `INVOCATION_MAX_WAIT_MS = 30000`，到期仍未完成则返回 `200 { status: "running" }`（不取消调用，不携带参数时保持原等待契约）；`mcp_sync` 合并核对 `params.jamId` 并在外层与参数冲突时拒绝。取消和带 `wait`/`hold` 的轮询通过 `observeInvocation` 输出脱敏的 `invocation_cancel` / `invocation_poll` 事件（仅本地数字、布尔与窗口毫秒，不含路径或参数）。可用回调独立测试，无需连接 WebSocket。 |

`dispatchInvocation` 先检查恢复限制。恢复首轮仅允许 `RECOVERY_ALLOWED_HANDLERS` 中的 `worktree_ensure`、`worktree_list`、`mcp_sync`。随后依次处理原生附件拒绝（§5.15）、框架文件读取、开场探测、`routeMcpSync`、工具桥 `hold`、机器能力拒绝、内部长输出和机器工具执行。已匹配的探测未返回结果且原响应目标已失效时停止执行。已挂起的调用等待桥接结果，其他分支由调用登记表完成响应。查询和取消的防重边界见 §5.9。

### 4.2 握手、重连与响应生命周期

- 端点 `wss://device-tunnel-production.cloud.capy.ai/tunnel`；握手头 `authorization: Bearer capyd_...`、桌面端 UA、`x-capy-device-sso-refusal: 1`。
- `hello` 帧（`contractVersion: 2`）：`deviceId`、`hostname`、`os`（`win32`/`darwin`/`linux`）、`workspaces`（`root`/`repos`/`dirty`/`insertions`/`deletions`/`missing`）、`worktreeBase`、`clientVersion: "desktop <version>"`、`hardware`、`desktop: true`、`installId`。
- `installId` = `inst_` + 32 位十六进制（`newInstallId()`），随设备凭据持久化；旧状态文件缺失时生成并回写。
- `hardware`：Windows 下连接前用 PowerShell/CIM 探测（4 秒超时、进程内缓存）并映射 `formFactor`（cloud/server/laptop/desktop）、`vendor`、`model`、`modelIdentifier`（Lenovo 将 `version` 映射为 `model`、`Win32_ComputerSystem.Model` 映射为 `modelIdentifier`），保留 `chip`/`cpuCores`/`memoryBytes`/`osName`/`osVersion`；探测失败或非 Windows 回退 Node 基础字段；无效值（`HARDWARE_INVALID` 列表）省略，不伪造。`drive`/`driveEngineVersion`/`driveProtocolVersion` 在 Windows 省略；`trust` 在生产版无 pin 时省略。
- `workspaces` 上报：配置 `MAGPIE_CAPY_WORKSPACE=linked:<目录>` 时包含该目录（`roots` 映射拆成多条并按仓库归属填充 `repos`；无映射时尝试从 `git remote origin` 推断 `owner/repo`）；连接前读取 `/devices`，把其他设备上、且本机真实存在的 linked 目录镜像到无头设备；`worktree` 工作区不上报。
- 收到 `session-config` 后，若带有非空 `orgId` 则校验配对组织。随后发送 `workspaces-changed`、`ready`，每 10 秒发送一次 `ping`，收到服务端 `ping` 回 `pong`。本地握手超时（`READY_TIMEOUT_MS = 15000`）先退役连接，再以 4000 关闭，等待方收到 `device_connect_timeout`。
- `tunnelCloseReason` 优先按服务端关闭码识别 4000（`refused`）和 4001（`update-required`）。握手前后都适用，原因文本为空或包含鉴权字样也不会触发 `device_token_rejected`、清除设备凭据或重新配对。两者停止自动重连，按账号退避 60 秒。退避期间 `ensure()` 返回 `upstream_unavailable`，内部错误码分别为 `device_refused` 和 `device_update_required`，附剩余 `retryAfterMs`。
- 4001 另触发后台版本探测 `currentVersion({ force: true })`，跳过成功与失败缓存的有效期，复用在途请求。探测失败仍保留上次已知版本或冷启动回退值。下次建连使用同一版本快照生成 UA 和 `hello.clientVersion`。
- 1006（`disconnected`）和 4002（`displaced`）在握手后走 `scheduleReconnect()`。超过 25 秒没有任何入站消息时，心跳检查记录 `capy device tunnel heartbeat timeout`，以 4002 关闭并重连。默认 `reconnectBaseMs = 2000`，延迟为 `min(30000, base * 2^min(attempt,4))` 毫秒，加小于 `min(400, base)` 毫秒的随机抖动。成功握手重置普通重试计数。主动关闭清除重连定时器，显式 `ensure()` 也会接管尚未执行的重连。
- 仅已握手且 4003 原因完整匹配 `Response on unknown stream: <数字>` 才归为 `unknown_stream`。独立预算 `UNKNOWN_STREAM_RETRY_LIMIT = 3`，默认退避 2、4、8 秒加抖动，包含本次恢复期间的握手重试。短暂握手成功不重置预算，下一次断开时若本次在线至少 `STABLE_CONNECTION_MS = 60000` 才重置。耗尽后仍可由新请求显式建连。
- 4401、4403 和明确的鉴权拒绝归为 `rejected`，账号暂停文本优先归为 `suspended`。其余无法分类的 4003 为 `unclassified_4003`。这三类都停止自动重连，仅握手阶段的 `rejected` 会产生 `device_token_rejected`。运行时先探测一次账号状态，排除暂停后才可能重新配对。4000 和 4001 跳过该探测。
- 关闭日志 `capy device tunnel closed` 记录进程内 `connectionId`、`code`、原因类别 `reason` 和 `willReconnect`，4000 和 4001 另记 `retryAfterMs`。成功自动重连记录 `device_tunnel_reconnected`。
- 每次 `open` 由 `openResponse` 绑定原 WebSocket 和独立响应目标。同一连接上未结束的流号不能重复打开。`streams` 只管理收包，收到足够的 `content-length` 字节或入站 `close` 即取消接收计时器并释放槽位。`responses` 在执行调用和等待补窗期间保留目标，直到写完、失败、收到 `reset` 或连接退役。已记录在 `resetStreams` 中的流收到迟到二进制分片时，仍累计到连接级接收窗口并在达到半窗时通过 `streamId: 0` 归还额度。重连后同号流拥有独立目标。
- 响应头、数据和结束帧通过 `writeFrame` 逐帧核对原连接。按字节切分正文，每帧 1 到 `TUNNEL_DATA_CHUNK_MAX = 65536` 字节，另有 4 字节流号。发送失败立刻停止并记录 `device_response_send_failed`。连接结束时尚未回包的目标记录 `device_response_dropped`。两者都只记录连接序号和流号。本地写入成功不能证明上游已收到。
- 双向流控按正文的字节数记账。每流初始窗口为 `TUNNEL_STREAM_WINDOW = 262144`（256 KiB），同一连接共享 `TUNNEL_CONNECTION_WINDOW = 2097152`（2 MiB）。`{"type":"credit","streamId":0,"bytes":n}` 只补连接窗，正流号只补对应流。忽略非正整数、累计超窗和已失效流的授权。
- 发送时 `flushResponse` 取剩余正文、单帧上限和两级可用额度的最小值，任一窗口为零就暂停。补窗后从同一缓冲区的原偏移续写，响应头只发一次。连续 30 秒无进展则发送 `reset`（`reason: "credit timeout"`）并按写入失败结算。
- 接收时每流累计到 128 KiB 即归还单流额度和该流尚未归还的连接额度。小请求的连接额度可合并，合计达到 1 MiB 即整批归还，保留各流的单流累计值。分片跨过阈值时按实际字节数归还。补窗帧写入失败时以 4002 关闭连接。若收到入站 `close` 时正文仍短于声明的 `content-length`，发送 `reset`（`incomplete request`）并丢弃半包。
- 收到 `{"type":"reset","streamId":id,"reason":"cancel"}` 后，释放半包和定时器，解绑该响应目标，等待发送的 Promise 以 `false` 结束。半包只归还尚未确认的连接接收额度。已经写出的响应字节仍须由对端补窗。重复 `reset` 和迟到回调不再写入。每条连接记住最近 1024 个重置流号，连接退役时清空记录并重建窗口。重置只终止该流的响应，逻辑调用仍按 §5.9 防重和查询，隧道不会重放工具。
- 流与限额包括 `MAX_CONCURRENT_STREAMS = 16`、`STREAM_IDLE_TIMEOUT_MS = 60000`、`MAX_READ_BYTES = 8 MiB`、`MAX_STREAM_BYTES = 32 MiB`、`BASH_OUTPUT_LIMIT = 4 MiB`、`AUDIT_COMMAND_LIMIT = 200`。
- 设备 token 存储：Windows 用 DPAPI 加密保存为 `tokenCiphertext`；其他平台明文保存但目录 0700、文件 0600。状态目录可用 `MAGPIE_CAPY_STATE_DIR` 覆盖。
- 机器工具（`machine-capability.mjs`）：默认 `files`（`worktree_ensure`、`worktree_list`、`read`、`file_read`、`write`、`edit`、`file_write`）；`full` 额外允许 `bash`；`off` 全部拒绝；`bash_output`/`volume_landed`/`volume_probe` 未实现。非法取值告警后按 `files`。`bash` 使用环境变量白名单、不加载 profile、超时杀进程组，审计只记命令摘要（≤200 字符）、耗时与退出码，不记 stdout/stderr。拒绝文案带当前模式与允许列表，并明确要求不要重试（`files` 下 `bash`：「不要重试 bash；请改用文件工具，或告知用户设置 `MAGPIE_CAPY_MACHINE_TOOLS=full` 并重启」）。
- 路径约束（`machine-path.mjs`）：拒绝 NUL、Windows UNC/设备路径、盘符相对路径、符号链接逃逸；`worktree_ensure` 的 root 必须位于 worktree base 内（或精确匹配已配置/镜像的 linked 根目录）；`JamRootRegistry` 记录每个 jam 的根（TTL 30 分钟、最多 64 条）。
- 账号暂停：隧道连接失败时先探测 `GET /app/me`（5 秒超时）；返回 403 且 `_tag` 为 `capy/AccountSuspended` 时关闭现有设备、不重新配对，按账号退避 60 秒（`SUSPENDED_BACKOFF_MS`）；退避期内直接返回暂停错误；日志 `capy account suspended; backing off`。`createJam`/`getJam` 返回暂停时触发同一退避。
- `tool-session.mjs` 导出的 `watchDeviceStall` 包装无头设备的实时事件流，`ChatUseCase.watchDeviceStall` 保留委托入口并支持外部 `signal` 与可选独立 `deviceStallClock`（默认跟随 `Date.now()`，避免静态业务时钟锁死 `setTimeout` 轮询）。探测间隔为宽限期的三分之一向下取整，最短 20 毫秒、最长 5 秒。仅当 `device.peek(session)` 返回 `connected:false` 且有设备 `id` 时累计离线时长。恢复在线、缺少编号或探测抛错都会清零，流中收到事件也会重新计时。外部 `signal` 预取消或等待期间取消均立即抛出 `AbortError` 并清理定时器与监听；离线与静默都满宽限期（默认 30 秒，`MAGPIE_CAPY_DEVICE_OFFLINE_GRACE_MS`）时记录 `device_stall_aborted` 并产出 `upstream_unavailable`。退出时安全调用 `iterator.return()` 并收敛同步/异步关闭异常，线程中断由外层按原有条件处理。
- 入口短路（`/v1/invocations`）：开场探测（§5.11）与框架文件读取（§5.11）在进入 `ToolBridgeHub.hold()` 之前本地应答。`NativeToolGuard` 按 jam id 标记工具桥请求期间，无头设备隧道拒绝该线程未声明的原生机器工具（`worktree_ensure`/`worktree_list` 仍放行）。主轨使用通用拒绝文案，原生桥关闭时才在兼容文案中列出客户端工具名。

## 5. 工具桥（hold / settle）

### 5.1 主轨条件

- `legacy-tool-envelope.mjs` 的 `resolveToolTrackStrategy` 在复用判断前解析本轮工具。`nativeEnabled` 要求 `options.nativeBridgePrimary !== false` 且已装配 `toolBridge`。仅当实时客户端存在，且没有提供 `isAvailable()` 或该方法返回真时，`realtimeAvailable` 才为真。
- `nativeBridgePrimary` 还要求存在解析成功的客户端工具且实时通道可用。已启用原生桥、有工具且实时客户端暂时不可用时，抛出可重试的 `upstream_unavailable`。整体关闭实时通道时见 §5.12。
- 主轨的 `mcp_sync` 将额外客户端工具投影成 MCP 工具并常驻 `capy_bridge_call`，提示词不包含工具表。`delivery()` 单独计算 `toolBridgeActive` 和 `nativeBridgeEvents`，保证已交付的回填即使未重新声明工具也能走原桥核对。新调用仍按 §5.5 核对当前声明。`ToolBridgeHub.mcpSyncOverview()` 进程内记录是否处理过同步，以及真实会话是否已出现扩展工具。状态依次可为 `unknown`、`missing` 或 `synced`，只在额度卡片显示，不增加网络请求。

### 5.2 匹配

- `BRIDGEABLE = { bash, shell, read, write, edit, apply_patch, file_read, file_write, mcp_call }`（与 `PROXY_NATIVE_NAMES`、`LOCAL_PATH_TOOL_NAMES` 统一从 `CAPABILITY_SPECS` 派生）。
- `tool-mapping.mjs` 的 `CAPABILITY_SPECS` 描述 `shell`、`read`、`write`、`edit`、`patch`、`glob`、`grep`、`execute`、`image_read` 九种能力及其 `channel`、`resourceScope`、`operationEffect` 元数据；`describeClientTool` 生成冻结的 `ToolDescriptor`，`buildClientCall`/`buildProxyCall` 生成不可变 `CallPlan` 贯通入队、封存、交付复核与结果整形。能力表不扩大 `BRIDGEABLE` 的设备入口范围，搜索工具仍经 MCP 交付。
- `normalizeName` 先拆 camelCase 再转小写；关键词和排斥词按完整词元或下划线分隔词组匹配（`load` 不命中 `upload`，`read` 不命中 `thread`），`upload`/`download`/`reload`/`issue` 等非文件操作不能经关键词或纯签名承接本机读写。`parseClientTools` 同时接受扁平 `inputSchema` 与嵌套 `function.parameters`，`parameters` 优先。
- Chat 与 Responses 完成标准工具解析后，`restoreToolOutputFields` 以原始 `type: "function"` 的唯一名称匹配，优先取嵌套的 `function`，否则用扁平对象。跳过同名歧义和被协议过滤的工具，不按数组位置恢复。它与 `parseClientTools` 通过 `copyOutputFields` 把输出声明定义为不可枚举属性，供执行时读取，不进入工具提示、工具表哈希、发现清单或落盘 JSON。
- 恢复的字段包括 `capabilities`、`output`，以及 `outputSchema`、`resultSchema`、`outputMedia`、`mediaOutput`、`outputTypes`、`mediaTypes`、`supportsImages`、`canReadImages`、`imageOutput` 及各自的蛇形别名。请求级能力的来源和合并规则见 §7.2。
- `matchClientTool` 对普通原生调用排除图片专用、保留代理名及 `mcp__` 工具，按 `acceptsNativeArgs` 核对核心字段及类型。按精确名、依次枚举的规范化别名、名称或描述关键词、参数签名、可用的 `execute` 兜底顺序选择。首个命中层级若有多个候选就拒绝。Shell 别名也包含 `execute`。
- `matchesSignature` 要求声明的属性和必填项均能绑定，核心字段齐全且类型相容。排斥词、未知字段和易混淆字段会阻止纯签名推断。仅名为 `execute` 的工具可接收桥生成的代码。图片和 MCP 分别走专用匹配。
- `mcp_call` 的 `namedClientTool` 依次检查精确名、去 `serverKey`/`client.`/`dsh.` 前缀或 `server.tool` 对应的显式别名、规范化名。候选必须唯一，`mcp__<server>__load_tools` 可直接命中 DSH 装载器。
- 原生 `read` / `file_read` 读取 PNG、JPEG、WebP、GIF 时，`matchImageTool` 先拒绝远端附件和多路径，`selectImageTool` 优先检查参数兼容的 `read_image`、`readimage`、`view_image`、`image_read`，再查严格图片签名。只有该层唯一且未明确声明文本输出时才使用。无专用候选才进入通用 Read 协商，同层歧义时停止，不能转交 Shell。
- `mediaReadPathKey` 检查本地通用读取工具的名称、说明或读取签名，拒绝远端服务前缀、写入类能力、代理自身和 `execute`。对象参数须恰有一个可接收字符串的 `path`、`file_path` 或 `filePath`，不得有其他必填项。允许可选分页字段。`readMediaCandidate` 要求整个工具表只有一个这样的候选且原名唯一。原生读图只发路径，普通文本读取仍可传分页参数。
- `readMediaDeclaration` 先解释工具输出结构和按原名给出的请求能力（如 `capabilities.tools.Read.output`）。`mediaStateOf` 识别图片输出标志、MIME、输出类型及有限层次的 Schema 结构，裸 Schema 布尔 `true` 不授予图片能力。工具或请求明确为 `text` 时拒绝。没有结构化结论时，专用图片工具别名或严格图片读取签名默认按 `media` 处理，但仍受明确文本或否定声明约束；通用读取工具再兼容明确肯定的读图描述。否定只按指向读图、支持、返回、输出或处理图片的能力句判断，安装图片库、不生成缩略图等操作建议不算能力否定。仅文本、明确否定读图、转介其他工具或仅返回文件名和元数据的说明不能触发探测。
- 直接 MCP 和 `capy_bridge_call` 用 `checkClientRead` 在原始参数上核对远端附件、路径键和 `readMediaDecision`，不得改派其他工具。显式文件编号、已登记的附件编号、`.capy/attachments/`、`.capy/files/` 及 `capy://` 见 §7.4。

**通用 Read 的 `context.readMediaCapability`**

| 状态 | 条件与处理 |
|---|---|
| `unknown` | 新桥尚无证据。唯一兼容候选未声明媒体能力，路径字段有明确类型且允许探测时，`readMediaDecision` 返回 `kind="read"`、`mediaMode="probe"`。用实际读取调用探测一次。 |
| `probing` | `enqueue` 置 `pending.mediaProbe`，记录 `toolName/pathKey/clientRoot/probeCallId` 和 `source="probe"`。只允许原探测通过交付复核，禁止并行再探测。 |
| `media` | 明确声明或肯定说明可直接绑定（`source` 为 `explicit` 或 `description`）。探测须在结果无错、媒体结构合法、调用归属和最新声明均吻合后，由 `bindReadMediaCapability` 绑定。后续同一目标用 `pending.image`。 |
| `text` | 探测结束仍未确认图片时，`finish` 结束探测，普通文本按原 handler 结算。无新媒体声明不再探测。 |
| `withdrawn` | `refreshReadMediaCapability` 发现候选消失或不唯一、换名、路径键或目录变化、明确文本、原授权撤回时，阻止排队及后续通用读图。结构化声明撤回后不能靠旧说明补证。 |

- 绑定仅属当前 jam 的活动桥，`disposeContext` 清除能力和覆盖项，取消或同名 jam 重新建桥不从发现缓存恢复。已交付探测回填时沿用交付时的工具选择与并行限制，新限制只管新调用。待交付调用仍按 §5.5 核对最新声明和限制。
- `tool_choice`：`none` 拒绝所有桥接调用；指定工具名时拒绝其他工具；`parallel_tool_calls=false` 时第二个并发调用被拒绝（`context.pending.size > 0`）。
- `ToolBridgeHub.dispatch` 未匹配到工具时返回「客户端没有声明能承接 <handler> 的工具…」，不执行、不挂起。对 `read`、`file_read`、`write`、`file_write`、`edit`、`apply_patch`，分别用 `matchClientTool` 探测命令和补丁能力，提示实际匹配的名称并提醒不要重复尝试原调用。
- 主轨的 `bridgeContextBlockReason` 和 `nativeToolBlockReason` 保留「该工具未映射到客户端」。`NativeToolGuard` 拦截的调用返回 `MachineServer.Unavailable`。两处拒绝文案通过 `clientToolHint` 只列当前声明的简短工具名，去重后连同替代工具最多 16 个，超出标注剩余数量。拒绝文案不含描述、Schema 或 JSON 信封，主轨提示词不拼工具清单。

- 纯 Shell 回退只适用于文本 `read` / `file_read`。没有兼容读取候选、也没有声明独立读取工具别名时，`readShellFallback` 复用 `bash` 匹配，要求命令工具的 `parameters.type === "object"`。独立读取工具优先，歧义、读图和参数不兼容的独立工具不会转交 Shell。存在扩展工具但原生调用无法映射时，`tool_bridge_unmapped` 记录 handler、扩展工具数和是否观察到 MCP 同步。

### 5.3 参数映射（`buildArguments` / `buildClientCall`）

- `bindFields` 按能力描述符中 `fields.*.keys` 的顺序选取已声明字段。构造参数时才允许使用 `fallback` 输出键。`buildArguments` 按 `kind` 查表，用字段的 `value` 或整项 `adapt` 转换参数。MCP 直接提取对象型 `arguments`。`buildClientCall` 再检查必填项，失败时不交付调用。
- `bash`/`shell` 从 `command`、`cmd` 或 `script` 取命令。工作目录使用客户端声明的 `cwd`、`workdir` 等字段。`commandTimeoutMs` 优先读取 `timeoutMs`/`timeout_ms`，其次 `timeoutSeconds`/`timeout_seconds`，无单位的 `timeout` 保留原有推断（≤ 3600 按秒，更大按毫秒）。仅向声明了超时的工具传参，输出的秒字段换回秒，其余按毫秒。
- `description` 只在工具声明时传递。优先保留显式说明，否则直接使用包装前的真实命令摘要，不加 `Run shell command:` 前缀。摘要跳过固定 co-author guard，取第一个非空行并压缩空白，超过 120 字符加省略号。说明中的临时 worktree 根替换为客户端目录，缺少独立客户端目录时显示 `.`。空命令不会被 PowerShell 包装成非空脚本。
- Windows 上客户端只有 PowerShell 工具（如 DSH `pwsh`、Codex CLI Windows `exec_command`）时，`bash`/`shell` 自动包进 Git Bash（`C:\Program Files\Git\bin\bash.exe` 优先，其次 `usr\bin\bash.exe`、x86 目录）；客户端支持 `workdir`/`cwd` 时直接交给它设置工作目录，否则在包装命令里 `Set-Location`。注意 Codex Windows `exec_command` 不可传入 `shell: "...\\bash.exe"`（真机实测 Codex 会将其解析为 WSL `C:\Windows\system32\bash.exe`，导致慢启动与 Windows 路径失配），故保持由默认 PowerShell 调用 Git Bash；另 Codex Windows `-s workspace-write` 存在自身沙箱 helper `orchestrator_helper_exit_nonzero` 缺陷，`-s danger-full-access` 下可正常闭环。
- `toolGuardPolicy` 用 `coAuthorGuardPolicy` 依次取请求中精确指定工具的能力（如 `capabilities.tools.Bash.coAuthorGuard`）、请求通用能力、工具自身的 `capabilities` 和 `index.mjs` 读取的 `MAGPIE_CAPY_STRIP_COAUTHOR_GUARD` 兜底。识别 `coAuthorGuard`、`co_author_guard` 等键及 `parseable`、`canParse`、`supported` 等子字段。明确 `false`、`unparseable` 或 `cannot_parse` 选择剥离，明确支持可覆盖全局 `1`，未知值沿用下一级。
- 默认保留实际命令中的 Git 共同署名脚本，`summarizeShellCommand` 仅在卡片摘要中跳过。`selectShellCommand` 对原生 `bash`/`shell` 和明确指名的本地 Shell 调用（含直接 MCP 与 `buildProxyCall`）在路径重定向、PowerShell 包装或 `execute` 编码之前选择一次命令。剥离只移除从开头 `__capy_co_author=…` 到 `unset __capy_co_author` 的完整脚本，会失去该脚本添加的 `Co-authored-by` 尾注。保留原调用和防重签名，不按品牌推断，不因客户端拒绝、执行失败或结果未知而改写重跑。
- 独立 `read` 的 `limit` 上限为 10000，透传 `offset`。回退路径 `read_shell_fallback` 通过客户端 Shell 调用 `node -e`，路径经桥接根映射、worktree 重定向和单引号转义后作为独立参数传入。按 UTF-8 读取全文后切行，起始行从 1 算起，默认读 2000 行，起始行与行数均限制在 1–10000。沿用原命令工具的参数键、cwd 与 Windows Git Bash 包装。
- `write` / `file_write` / `edit` 有自有字段 `expected` 时优先传该值，否则取 `baseSha`。仅向目标 Schema 声明的首个匹配键传值，顺序为 `expected`、`expectedSha`、`expected_sha`、`baseSha`、`base_sha`。条件校验由客户端执行。
- `read`/`write`/`edit`/`file_read`/`file_write` 的相对路径按桥接根解析。已核实的内部转存按 §5.10.1 就地结算。其余交付客户端的路径仍沿用 `sanitizeCapySpoolPath`，Windows 下 `.capy/tool-outputs/` 文件名中的冒号换成下划线。
- `apply_patch`：补丁内 `*** Add File:` / `*** Update File:` / `*** Delete File:` / `*** Move to:` 的相对路径按桥接根改写为绝对路径，绝对路径原样保留。
- `mcp_call` 使用解码后的 `arguments` 对象。指名的本地 Shell 适用上面的命令选择，代理对已确认的本地别名另按 §5.6 处理路径。
- `mcp_call` 与 `capy_bridge_call` 的 `arguments` 参数最多解码两层 JSON 字符串，总大小上限 1 MiB（`PROXY_ARGUMENTS_MAX_BYTES`）；非法 JSON、非对象或超限都立即结算为失败结果，不入队、不挂起。

### 5.4 结果整形（`shapeClientResult`）

| handler | 结果形状 |
|---|---|
| `bash`/`shell` | `{ kind:"bash", stdout, stderr, exitCode, durationMs:0, timedOut:false, isError }`；`exitCode` 从末尾 `[exit code: N]` 解析，错误且无匹配时为 1；错误时 `stderr = text` |
| `read` | `{ kind:"read", content, offset, totalLines, isError }` |
| `write` | `{ kind:"write", path, bytes, sha256, isError:false }`；错误时 `failureResult` |
| `edit` | `{ kind:"edit", path, replacements:1, isError:false }`；错误时 `failureResult` |
| `apply_patch` | `{ kind:"apply_patch", added, modified, deleted, moved, isError:false }`；错误时 `failureResult` |
| `file_read` | 错误且文本匹配 `not found|no such file|missing` → `{ kind:"missing", isError:false }`；否则 `{ kind:"read", path, content:{text}, sha, isError }` |
| `file_write` | `{ kind:"written", sha, bytes, isError:false }`；错误时 `failureResult` |
| `mcp_call` | `{ kind:"result", content:[{type:"text", text}], isError }`。文本按 `truncateToolText` 截断，默认保留 120,000 个 UTF-16 码元。命中 `load_tools` 且成功时再追加直接调用指引 |
| `pending.image`（原生读取或 MCP） | `shapeImageResult` 取首张有非空数据的图片，且结果须无错误，返回 `{ kind:"media", mediaKind:"image", name, mediaType, bytes:<base64>, isError:false }`。缺图或错误返回 `failureResult` |
| `pending.mediaProbe` | `probeImageOf` 从归属本调用的图片或内联块中选取合法媒体。无错误且绑定成功才由 `shapeImageResult` 生成 `media`。有图但复核失败返回 `failureResult`，没有合法媒体则走普通结果整形。 |

探测接受 `image/png`、`image/jpeg`、`image/gif`、`image/webp`，缺省 MIME 按 PNG 处理。检查非空 Base64 的字符、末尾填充和长度为 4 的倍数，不完整解码图像。实际结果与追问的结算顺序见 §5.9。

- `tool-result-shaper.mjs` 的 `truncateToolText` 按 UTF-16 码元计数。入口只传正数配置，缺省使用 `DEFAULT_MCP_RESULT_MAX_CHARS`。直接传给函数的非有限值或非正数会使原文原样返回。其余先计算 `budget = Math.max(200, Math.floor(limit))`，原文长度不超过有效预算时直接返回，避免小预算下头尾重叠。
- 超限时先取 `headEnd = Math.floor(budget * 0.7)` 和 `tailStart = value.length - (budget - headEnd)`。`splitsSurrogatePair` 检查切点两侧是否依次为高、低代理项。若切入代理对，头部结束下标减一，尾部开始下标加一，各自独立调整。省略量为修正后的 `tailStart - headEnd`，省略说明和后续指引另计。
- Chat 的 `role:tool`、Responses 的 `function_call_output` 和工具消息识别布尔 `isError:true`、`is_error:true`。`inferToolError` 还识别末尾非零 `[exit code: N]` 和 `Error:` 等前缀。没有独立的审批计时或审批状态推断。
- 失败结果统一 `failureResult(text)`：`{ kind:"failure", message, isError:true }`。
- `ToolBridgeHub.settle` 优先读取 `content`，缺失时按成功或失败选择 `stdout` 或 `stderr`。显式非零整数退出码也标记失败。Shell 读取回退的结果去掉末尾 `[exit code: N]`，再按原读取 handler 整形。文件缺失返回 `kind:"missing"`，其他读取错误返回 `failureResult`。

### 5.5 工具表来源与落盘

- 有 jam 的 `mcp_sync` 只读取 `clientToolsForJam(jamId)`。活跃上下文 `context` 优先，即使工具表为空也不回退。上下文已注销时可用同 jam 的 `jam-cache`（默认最多 64 条，30 分钟内有效），其余返回 `none`，仅投影固定代理。仅无 jam 的设置页探测使用 `latestClientToolsInfo()`，依次查活跃、最近、落盘清单。`mcp_sync_bridged` 记录 `toolsSource`、可用时的 `cacheAgeSec` 和 `count`。
- 新上下文绝不从缓存取得执行权限。普通复用省略 `tools` 时清除该 jam 的发现缓存。匹配工具结果的续轮省略 `tools` 时沿用该 jam 活跃上下文。显式 `[]` 或 Responses 过滤后无可用函数时，保留旧结果结算并拒绝新调用。`nativeBridgeEvents` 使原生桥续轮仍忽略可桥接通知。
- `register` 原位刷新现有上下文。`enqueue` 只为名称唯一的目标保存 `deliverySemanticKey` 副本。`argumentContract` 沿已编码的实参递归投影对象字段和数组元素，核对类型、必填项、`const/enum` 和未声明属性限制。忽略标题、说明、示例、默认值及未使用的可选字段，类型和必填项排序后比较。`pattern`、组合约束和引用等断言保守保留，不能证明等价时拒绝。
- `callsForDelivery` 在队列交付和流结束刷新时用 `canDeliver` 按原生 handler、直接 MCP 或原代理目标重选唯一候选。比较原调用编号、名称、能力、编码参数与约束、PowerShell 方言、`clientRoot`、`tool_choice`、并行限制、读图或探测资格，以及带署名脚本命令的剥离策略。描述若影响能力或方言仍会改变结果。纯签名匹配因未用可选字段失配时可按实参重查整表，不能消除候选歧义。
- 复核通过只交付 `pending.call`，不重新构造。失败经 `finish` 以 `declaration_changed` 结算，不改派或重放，其他迟到并行调用仍可交付。
- `register`/`unregister` 收到非空工具表时更新内存并防抖 250ms 异步写 `client-tools.json`（串行链不重叠，不在请求关键路径同步写文件）。
- `isExtraClientTool` 过滤原生映射名和保留代理名。`mcp_sync` 带 jam 且请求了至少一个 server 时，`markToolsReported(jamId, names)` 记录本次响应列出的名字，并把进程同步观测标为 `synced`。无 jam 的同步路由也会标记该观测。`jamReportedNames` 最多保留 64 个 jam，跨 `unregister` 保留。这只说明已构造同步结果，不代表上游确认收到。注册含扩展工具的真实会话，或主轨因存在扩展工具而拒收未映射原生工具时，会把观测需求标为 `missing` 候选。落盘或最近工具清单不会单独触发该需求。

### 5.6 动态工具代理 `capy_bridge_call`

- `mcp_sync` 在投影客户端工具之外始终附带固定 MCP 工具 `capy_bridge_call`（`PROXY_TOOL_DEFINITION`），`params.arguments` 为 `{ name, describe?, arguments? }`。
- `holdProxyCall`：
  - `tool_choice=none` 或 `parallel_tool_calls=false` 且已有挂起 → 立即失败结果。
  - 目标名缺失或等于代理自身 → 失败。
  - 仅在 `context.clientTools` 中精确或唯一规范化匹配目标工具。找不到唯一匹配或目标不符合强制工具名时，查询与执行均拒绝。
  - `describe: true` → 立即返回 `{ kind:"result", content:[{type:"text", text: JSON.stringify({ name, description, inputSchema })}], isError:false }`。
  - 入参先经 `parseProxyArguments` 解码与校验；只有目标名是本机能力的完整别名（`read`/`write`/`edit`/`apply_patch`/`shell`/`image_read`/`glob`/`grep` 及其声明别名，排除 `execute`）时才解析 `path`/`file_path`/`workdir`/`cwd` 与改写 `patch`。带服务前缀的名称、关键词或纯签名推断只原样透传业务参数，不授权本机路径改写。
  - 构造客户端 `tool` 调用挂起（`handler: "mcp_call"`，`params: { name: target.name }`）。专用图片工具与通过 §5.2 核对的通用读图调用设置 `pending.image`，一次探测设置 `pending.mediaProbe`。两者的本机图片路径都支持 `filePath`。其余调用按 `mcp_call` 的 `{kind:"result"}` 整形回传。
- 它是注册在 MCP 列表里的正式工具，不是提示词 JSON 信封。

### 5.7 新工具通知（实际行为与限制）

- `settle` 对图片单独结算，标准工具直接图片也不会消耗通知。其余结果交给 `appendNewToolsNotice`，只处理 `content[0]` 为文本块的 MCP 结果，包括通过 `capy_bridge_call` 调用后回填的文本。`bash`、`read`、写入、编辑和补丁结果保持原形，均不消耗通知。
- 当前 jam 有同步记录时，按声明顺序取 `context.clientTools` 中尚未报告的额外工具名并去重。单次通知最多展示前 40 个名字和总数，附代理调用及参数查询方法。先追加到结果末尾，再仅将本次实际展示的名字加入 `reportedToolNames`（超出 40 个的留待下一批 MCP 文本结果续报），同批后续结果不重复附加。
- 没有合适的文本结果时不会另发消息。下一次同步会以实际列出的工具名更新记录。`describe:true` 直接返回参数说明，不经过 `settle`。

### 5.8 超时

- `ToolBridgeHub` 构造默认 `waitMs = 300000`；`index.mjs` 传入 `MAGPIE_CAPY_TOOL_WAIT_MS`，默认 `900000`（15 分钟）。
- `scheduleToolTimer`/`sweepToolTimeouts` 以 `pending.createdAt + waitMs` 计算各项截止时间。部分到期仅对到期项调用 `expireTool`，给设备的失败文案保留工具名和命令或路径摘要。全部到期走 `handleTimeout`，逐项结算、调用 `onTimeout` 尝试中断远端线程并关闭会话桥。显式 `handleTimeout(jamId)` 保持全量语义。两条路径都通过 `toolTimeoutMessage` 提供按秒和毫秒表示的等待上限、迟到风险及 `UNRETURNED_TOOL_CAUTION`。计时器回调捕获创建时的上下文和定时器句柄，触发前复核 `isActiveContext(context)` 且 `context.toolTimer === timer`（批量计时器同理），已清除或换代后的旧回调直接忽略。
- `expireTool` 仅给当前 `offeredCallIds` 中的调用标记 `timedOutAfterMs`。`InvocationRegistry.complete` 随原有内存结果保存该值，沿用 §5.9 的容量和有效期，不写入防重表。没有有效 `invocationId` 时没有这项缓存。已释放的工具结果正文不影响尚有效的超时标记。
- `verifyToolReturn` 在拒绝回填时才用 `timedOutWaitMs` 查本实例的结算记录。同一 jam 下，本批任一客户端调用号命中有效超时记录即可说明至少一项已超时。不能由此推断本地进程是否结束或超时发生在审批、执行还是网络传输阶段。重载、记录被淘汰或到期后不再认定超时。诊断不恢复挂起调用、不读取磁盘、不回显工具参数和结果。
- `ChatUseCase.offersByEntry` 以当前映射对象为弱键，在交付 held 工具时保存原桥、jam、代次、已发前缀摘要和条数、客户端目录、响应引用与本批全部编号。只在内存中使用。`InvocationRegistry.allTimedOut` 要求每个编号都在同一 jam 的有效超时记录中，且隧道没有尚未结算的预留调用。取消、普通失败、漏项或部分超时均不满足。等待上次中断结束期间由 `timeoutInterrupts` 阻止续聊。
- `batchMs` 默认 100ms（`scheduleBatch` 合并同一轮的 held 调用）。

### 5.9 failAll / unregister

- `ToolBridgeHub.delivery` 的 `bridge_delivery` 事件使用本桥实例随机 8 位十六进制 `host`、进程内请求和调用序号 `request/call`、设备连接序号 `connection`。各阶段按需带编号、数量或耗时。其中调用序号 `deliveryId` 随交付证明保存，不能单独作为跨宿主的调用标识。事件不含持久化标识、命令、参数、结果、路径或凭据。
- `queued` 表示调用已入桥队列，`offered` 表示在业务层准备交付，生成器仍可能被取消。`matchReturn` 对候选结果记 `returned`，首次核对失败记 `unconfirmed`。通过订阅后的复核才在结算前逐项记 `matched`。`finish` 记 `settled`，超时和失败结算也会经过这里。设备连接退役记 `dropped`。原 POST、等待或缓存 GET 等目标分别记录本地写入 `written` 或 `write_failed`。各阶段可能缺失或交错，`confirmed` 固定为 null，尚无逐笔上游确认。观测不触发额外探测或重试。
- `timeout_recovered` 仅在原线程的 `sendMessage` 返回成功后记录本次请求序号和旧批次数量。它表示新问题已投递，不证明原工具执行成功或新答复已完成。旧结果不产生第二次 `matched` 或 `settled`。

- `tool-session.mjs` 的 `createToolBridgeLifecycle` 为每次请求保存独立订阅。`openSession` 绑定取消监听，流退出时由 `detachAbort` 移除。已有订阅、已交付或已结束时重复打开会抛出 `unconfirmedToolResult()`（409）。`settleToolReturn` 只允许启动一次，等待订阅后先调用 `recheckReturn`，再核对订阅实例。
- `chat.mjs` 在回填有用户尾段时调用 `toolFollowUp`，从本批最后一项结果之后按 `isUserPrompt` 选取真实输入，返回原始 `indexes` 和按序的 `messages`。`prepareAttachments` 只取这些下标的附件，上传、流前暂停及订阅等待后复核原桥、批次和目录。匹配回填省略工作目录时可继承原活动桥的 `clientRoot`。
- `settleMatchedResults` 每项重新核对当前挂起对象，仅将自身文本、显式错误和按编号匹配的图片交给 `hub.settle`。追问独立返回，不能改动 Bash 的 `exitCode/isError`、文件摘要、媒体字节或结果缓存。纯回填不追加消息。
- 有追问时 `settleToolReturn` 等整批结果实际写回。`turn-stream.mjs` 的 `settleReturn` 用 `extractUserFollowupText`、`turnInstruction` 和 `fitPromptText` 构造独立消息。`postThreadMessage` 复核租约、磁盘、目录与交付归属，向原 jam 发送。活动流用 `delivery="steer"`。若旧队列已关闭且以 `done` 结束，`closeCompletedSession` 先退订并保留迟到并行调用，再用 `delivery="queue"` 发送并重新订阅。旧答复不能充当追问答复。换票沿用同一 `clientKey`，关闭该次发送的内层重试，失败不重建或重放。
- `finishBridge` 幂等收尾。释放前若又出现待办或隧道预留，撤销本轮整批结算标记。只退订本次实例，保留待办、已交付 held 工具或已有新订阅时不注销后续桥。中断未确认时保留 `guardSticky`。未配置桥时读取 `context` 返回 `undefined`，有有效 jam 且无需保留保护时仍解除设备限制。空 `jamId` 直接结束。
- `emitHeldCalls` 在释放会话锁前关闭本轮订阅，避免旧流收尾时关闭回填请求的新订阅。完成 `finalizeThread` 后、产出工具事件前，将这批通过 `callsForDelivery` 的编号记入原桥上下文的 `offeredCallIds`。原始集合只保留在内存。带交付上下文、账本且每项都有 `invocationId` 时，在发出工具卡片前调用 `recordDelivery` 登记整批证明。登记失败则清空交付集合，撤下 `offered` 并拒绝发出这批调用。入队、尝试交付、客户端返回、桥接结算和上游收到响应是独立环节。
- 回填从开始准备订阅时即设置 `preservePending`。等到 `JamSession.waitSubscribed` 确认、原订阅仍是当前对象且回填归属复核通过后才开始结算。总等待上限取确认时限（默认 5000 ms）与实时客户端 `connectTimeoutMs`（默认 12000 ms）中的较大值。未指定连接时限时沿用确认时限。`RealtimeClient.stream` 在连接打开并尝试发送订阅帧后通知 `onOpen`，此时启动确认计时，两项谁先到期就停止等待。只有 `subscribed` 才算确认，全程使用同一连接。
- 确认前收到错误或流提前结束会唤醒等待方，保留原 `CapyError` 的状态及退避值。其余未确认返回 `upstream_unavailable`。此时或此期间取消请求，仅关本次订阅，不中断原线程、不结算待办、不刷新调用截止时间。原工具已超时或被取消时仍按回填归属检查处理。`bridge_subscription_failed` 在归属复核通过但未获有效订阅时记录请求序号、回填数、等待毫秒及 `subscriptionFailureReason` 返回的本地枚举。区分 `connect_timeout`、`ack_timeout`、`connection_closed`、`auth_failed`、`connection_error`、`stream_ended`、`session_closed` 和 `upstream_error`。不记录原错误或关闭原因，主动取消不记作订阅故障。
- `ToolBridgeHub.closeSession(jamId, expected)` 可限定被关闭的订阅。队列中尚未消费且仍有待办的 `held_tool` 批次按顺序放回上下文，其他事件不转移。若实时队列已关闭但客户端尚未读到结束事件，`emitHeld` 将新批次保留在 `pendingEvents`。消费 `done` 时 `flushHeld` 通过 `includeQueued` 一并取出这些调用，再由 `callsForDelivery` 核对待办、声明与目录。
- `tool-recovery.mjs` 的 `verifyToolReturn` 核对同一 jam 的交付集合、挂起对象与全桥调用索引。仅有 `heldTool` 而原桥上下文已丢失时拒绝实时结算，仍可查询本批的超时诊断（§5.8）。在设备准备及可能的流前暂停之后、订阅等待之后再次核对。批内编号重复、夹带未交付调用或调用已失效时拒绝结算，保留其他待办。只有本次 assistant 回声中已验证的编号才参与未回传清理。设备连接更换不会清空原桥的交付集合，新进程不能用快照或防重表还原它。§8 的重载恢复只能核对已有回填。
- `InvocationRegistry.begin` 和 `wait` 以 `now()` 记录 `lastActivityAt`。接入真实响应回调后 `upstreamTracked` 为真。`hasLiveWaiter` 同时检查原 POST 的 `respond` 与重发 POST、GET 的 `waiters`。每个目标只能解绑一次，新挂载清零 `lastDroppedAt` 和 `lastPollExpiredAt`。
- `responseEmitter.poll` 在正常返回 `200 { status: "running" }` 前调用 `detach({ pollExpired: true })` 并更新活动时间，最后一个目标离开时记录 `lastPollExpiredAt`。异常断流或 reset 经 `target.detach` 调用 `detach()`，最后一个目标离开时记录 `lastDroppedAt`。仅重连设备不会重新挂载原请求。
- `isAbandoned` 只判定跟踪过上游、未结算、未交付且没有监听者的调用。断流满 `abandonedResetGraceMs = 10_000` 毫秒或轮询到期满 `abandonedPollGraceMs = 35_000` 毫秒后才成立。清理前的 GET 或同号重发可重新接回，`offered: true` 始终受保护。显式取消只结算仍挂起的桥接调用，已完成或设备直执行中的调用返回 409。取消不保证客户端进程已停止。
- `isActivePending` 只从 `clientState="queued"` 中排除已放弃项。`hasPending`、`pendingFor`、`pendingCount` 和注册表的 `hasPendingForJam` 共用该判据，尚未入桥的隧道预留仍计为在途。`turn-reuse.mjs` 的 `activitySnapshot` 选路时只读，检查当前有效租约对应的 jam 时可调用 `sweepAbandoned`。原桥上下文、交付证明和订阅仍独立检查。
- `callsForDelivery`、串行分派和自动超时扫描同样先调用 `sweepAbandoned`。它经 `finish` 逐项移除失联调用，结算为 `upstream_abandoned`，保留防重终态 `invocationState="cancelled"`、`offered=false`。这类记录不能授权显式取消后的迟到恢复。整批被过滤时继续消费实时事件，其他并行调用仍可交付。
- 客户端已回填但仍有结果尚未写回时，`watchUnwritten` 默认等待 30 秒。纯结果路径在全部写回或收到 `RESULT_PROGRESS` 中的事件时解除等待，心跳和用量不算进展。`unwritten_result_timeout` 出队时 `observeProgress` 再查写回状态。带追问时不能用正文进展代替写回。宽限期满仍未写回时，`unwrittenResultError` 返回不可自动重试的 409，保留核对提示。仅纯结果符合整批结算条件时才可记录 `toolRecovery.interrupted`，不自动重放。
- `src/capy/application/invocations.mjs` 中的 `InvocationRegistry` 由工具桥共享，无桥时由设备运行时持有。设备通过账号键、组织、设备生成内存作用域，索引再加 jam 和非空 `invocationId`。连接序号与流号不参与。指定 jam 的 GET 和取消只查精确匹配，省略 jam 时合并在途和已完成记录，仅接受该作用域唯一命中。缺失返回 404，歧义返回 409。
- `HeadlessDevice.handleStream` 在探测、MCP 同步、代理调用、普通桥接和本机直执行前调用 `begin`。工具桥的直接入口同样先判重。按 handler 和参数的规范化 JSON 摘要比较，对象键排序，保留数组顺序。同号同内容复用调用或缓存，不生成新 call ID，内容冲突返回 409。无有效编号的调用独立处理。
- `complete` 核对记录实例，在通知等待者前发布终态。批处理与 `ChatUseCase.stream` 交付前都过滤已经结算的调用。迟到结果不能覆盖已取消或已超时的结果。内存缓存按完成顺序保留最多 256 条，访问时清理满 30 分钟的记录。正文按 JSON 的 UTF-8 字节数合计最多 32 MiB，超限时从最早记录开始释放正文，保留防重签名并返回 `MachineServer.ResultUnavailable`。已在等待的请求仍可收到完整原结果。
- 生产入口的 `invocation-ledger.json` 沿用版本 1。`key` 摘要绑定作用域、jam 与调用编号，`lookupKey` 绑定作用域与编号，`signature` 绑定 handler 与规范化参数。保留 `nonce/state/at` 和内部转存可选的 `outputKey`（§5.10.1）。新记录增加 `jamHash/scopeHash`，隧道作用域由账号、组织和设备编号决定。摘要用 SHA-256。不保存原始调用编号、jam、路径、命令、参数、输出或凭据。旧记录缺代次时沿用 `key`，仍可防重。

**版本 1 交付证明（delivery manifest）**

- `InvocationRegistry.recordDelivery` 核对当前交付对象、核对点、`bridgeEpoch` 和批量计数。`InvocationLedger.offer` 在原 `pending` 占位上核对代次、签名、jam、作用域和有效期，逐项写入不可覆盖的 `delivery`，字段为 `version: 1`、`offered: true`、`batch`、`callHash`、`deliveryId`、`rootHash`、`startedAt`、`seal`。`callHash` 是客户端调用编号摘要，`rootHash` 是本次 invocation 的根目录摘要，`startedAt` 沿用原占位时间。
- `deliveryBatch` 从当前快照重算 `batch`。输入包括账号、组织、会话键、jam、模型、目标和工作区、会话与执行者摘要、`generation/revision/nodeId`、`prefixHash/sentCount`、`sentHistory.hash/coreHash`、`replyHash` 及核对点的 `scope/batchId/bridgeEpoch/ownerResponseHash/rootHash/batchHash/count`。这里的核对点 `rootHash` 绑定客户端目录。
- `deliverySeal` 对占位的 `key/lookupKey/signature/nonce/jamHash/scopeHash` 和前七个交付字段计算摘要。`validDelivery` 校验字段、时间与 `seal`。`offered` 记录交付尝试，不能证明工具执行成功或云端收到回填。
- `inspectDelivery` 只读预检与最终消费共用 `matchDelivery`。核对有效期、整批同作用域、调用摘要一一匹配、`deliveryId` 唯一，并对排序后的 `seal` 求摘要得到 `stamp`。同 jam 有其他在途记录、旧表有无法确认 jam 的在途记录，或证明不完整时均停止。
- `consumeDelivery` 在 `InvocationLedger.update` 的文件锁内重读、重算 `stamp`、复查活动状态和当前会话。整批一次写为 `state="completed"`，更新 `at` 并附同一个随机 `recovery` 回执。后续仅允许持本次回执的流程复核已消费记录。不会重建 pending、响应目标或结果缓存。重载入口和两种提交顺序见 §8。

- `InvocationRegistry.lookup` 同时核对内存与落盘记录。无 jam 的 GET 和取消按 `lookupKey` 合并，键不同或落盘有多条时返回 409。相同键只有代次一致才能使用内存结果或取消本机调用。重启后仅有摘要或已被另一代占用时，查询和同内容重发返回 `MachineServer.ResultUnavailable`。磁盘查询和争锁失败都不写进内存结果队列，清理内存缓存也不删除磁盘摘要。
- `InvocationLedger.update` 在同目录独占创建 `invocation-ledger.json.lock` 目录，用进程号和随机值命名空标记文件。取得锁后重读，写入 0600 临时文件，替换前复核标记。释放时仅删除自己的标记及空目录。锁目录超过 30 秒且为空，或唯一持有者经信号 0 确认已退出，才尝试回收。无法确认退出时保留锁。旧版空锁文件仍按 30 秒处理，缺少持有者信息，不能保证混用新旧版本的安全性。
- `claim` 按登记时间保留在途摘要，`complete` 从完成时刻重新计时。满 30 分钟失效，最多 256 条。优先淘汰最早完成的记录，全部在途时拒绝新占用。`release` 仅撤销未交付的在途占位。结算和释放核对代次，遇到争锁或读写失败，分别等待 25、100、400 毫秒，最多补写 3 次。只补写摘要，不重发响应或工具。补写耗尽或进程提前退出时，旧摘要可能仅保留到原期限。
- 有效路径上的争锁、读取失败、未知版本、损坏记录或写入失败会阻止未确认登记的新执行，后续请求重新核对。首次读取遇到路径类型不符（例如目标是目录）时保留进程内存防重，不能据此恢复旧批次。已见过账本后文件消失也按读取失败处理。每个登记表实例至多告警一次。缺少有效编号、摘要过期或被淘汰后不保证跨进程防重。
- `failAll(jamId, message)` 只结算仍挂起的调用，追加一次 `UNRETURNED_TOOL_CAUTION`（「工具可能仍在客户端运行，不要盲目原样重试。请先检查目标文件、输出文件或相关进程状态。」）。本轮已交付但缺失结果的并行调用仍按原规则失败结算，提示先核实是否执行。后到且尚未交付的调用继续保留。
- `unregister(jamId, message)` 先 `failAll`，清理计时器，标记 `closed`，并把非空工具表写入 `jamToolCache`。
- **ToolBridgeHub 三层清理与计时器代次守卫**：单调用 `finish` 只接受当前活跃上下文和同一挂起对象，先从 `pending`/`roundCalls`/`pendingEvents`/全局索引移除再执行回调，随后按剩余调用重新调度计时器；`finishPendingSet` 在开始时固定本批快照，回调重入或换桥不扩散到新调用。桥上下文 `disposeContext` 只在无 pending 时回收，清除两个计时器、标记 `closed` 与 `closeReason` 并删除上下文，同时把非空工具表写入缓存；`unregister` 先有界 `failAll` 再 `disposeContext`，`cancel` 先 `failAll`/`disposeContext`，成功后才关闭匹配会话；`closeSession(jamId, expected)` 只关闭传入的同一订阅实例，并把未消费且仍属当前 pending 的 held 批次放回队列。`register` 会把 `onTimeout` 包装为活跃上下文守卫，旧的显式回调引用不能在换桥后中断同名 jam；`handleTimeout` 以 `timingOut` 防止重入，`expireTool`/`sweepToolTimeouts`/`scheduleToolTimer` 同样核对上下文身份和 `jamId`，旧桥或已清除批次不能结算下一批。`finish` 在每个终态只记一次 `settled`，`failAll` 只处理快照内的待办，回调新增或已结算的调用不重复处理。
- **结算原因与有界终态**：`ToolBridgeHub.finish` 为每个终态记录本地枚举 `settlementReason`（`client_result`、`upstream_cancel`、`upstream_abandoned`、`tool_timeout`、`missing_result`、`declaration_changed`、`unregister`、`caller_abort`、`fail_all` 等，其他值归一化）；`bridge_delivery` 的 `settled` 事件附带 `settlementReason`、`offered`、`pendingCount` 等匿名计数。`InvocationRegistry` 在沿用 30 分钟 TTL、256 条和 32 MiB 正文容量的结果缓存上提供 `terminalOf(jamId, callId)` 与 `cancelledBatch(jamId, deliveries, { markLate })`，仅保存/返回本地状态字段（`deliveryId`、`generation`、`settlementReason`、`offered`、`settledAt`、`invocationState`、`clientState`、`delivered`/`accepted`），不持久化原始工具参数、命令或结果正文。`invocation-router` 对取消与带 `wait`/`hold` 的轮询输出脱敏 `invocation_cancel`、`invocation_poll`；`device_response_dropped` 可附 `cause` 枚举。
- **上游显式取消后的迟到回填恢复**：`tool-recovery.mjs` 的 `hasCancelledOffer` / `canResumeCancelledOffer` / `classifyLateToolReturn` 与 `turn-reuse.mjs` 的 `recoverCancelled` 处理整批已交付调用被上游 `POST /v1/invocations/\u003cid\u003e/cancel` 或逐项显式取消后的迟到回填。必须逐项核对原桥、generation、clientRoot、完整历史、交付集合与严格一一对应的真实回填（排除占位 `isSyntheticToolResult`），且本批全部处于 `upstream_cancel` 终态、无本批活跃 pending/订阅、后到 pending 保留不 `failAll`，且尚未消耗一次性恢复机会。纯迟到回填与 DSH 后台任务自动通知（`source.kind === "tool-jobs"` 等）只做本地确认（记录 `late_tool_return` 事件，响应 `LATE_RETURN_NOTICE` 与 `done`），不消费一次性提问机会、不续订/不关闭原桥、不重执行或转发结果；真实新追问须先只读探测确认原线程为 `idle` 或 `failed`，再认领独立的文字恢复分支（`recoveryTextOnly`），仅提交新增问题，不重放旧工具结果。显式取消终态不可被迟到结果覆盖，`tool-session` 在订阅确认后复核对象仍为当前有效 pending 才结算。与 `tool_timeout` 的本机超时恢复路径（`allTimedOut`/`canResumeOffer`）严格分离。

### 5.10 根目录选择与重定向

- `hold()` 的桥接根：`bridgeRoot = context.clientRoot || invocation.root`（`clientRoot` 优先，Capy worktree 根兜底）；`worktreeRoot = invocation.root`。
- 相对路径 `read`/`write`/`edit`/`file_read`/`file_write`、相对 `cwd`、默认 `workdir`、`apply_patch` 相对路径都按 `bridgeRoot` 解析；绝对路径与显式绝对 `cwd` 原样保留。
- 命令文本重定向：`redirectWorktreePathInCommand(command, worktreeRoot, clientRoot)` 只替换命令中出现的 `worktreeRoot`（反斜杠或正斜杠形式），且仅当 `worktreeRoot !== clientRoot` 且规范化后的 `worktreeRoot` 含 `/.capy/worktrees/`；用户自定义路径不动。
- 显式 `cwd`/`workdir` 仅在 `worktreeRoot` 为 Capy 临时目录、与 `clientRoot` 不同，且指定目录就是该根或其子目录时映射到 `clientRoot` 对应位置。普通工作区里的显式绝对路径不变。命令中的相似路径前缀（如同名根加 `_copy`）也不重定向。
- 有客户端目录时，`legacy-tool-envelope.mjs` 的 `cwdNote` 随新建线程的 `promptInstruction` 和复用线程的增量提示发送，说明实际执行根与临时 worktree 重定向。除非用户明确指定其他路径，引导模型优先在当前工作目录内新建脚本、中间产物和输出文件，避免写入 `~/.capy/work`。这句提示不改变工具路径映射或 `toolHash`。

#### 5.10.1 内部长输出的内存读写

- `InvocationRegistry` 持有 `ToolOutputCache`（`src/capy/application/tool-outputs.mjs`），同一注册表跨连接共享。调用必须经过 `begin` 并有有效编号。设备入口要求账号键、组织、设备和 jam 齐全。`ToolBridgeHub.dispatch` 在当前工具映射、选择限制、并行和必填参数检查后调用 `toolOutput`。设备直执行在 `machineRefusal` 检查原生工具保护和机器能力后调用同一方法。命中后同步调用 `complete`，不排队、不新增客户端调用或上游请求。普通文件仍按原路径处理。
- `outputPath` 接受 `~/.capy/tool-outputs/`（`relative`）、本机主目录下的 `.capy/tool-outputs/`（`home`）和本次临时 worktree 下的 `~/.capy/tool-outputs/`（`worktree`），兼容正反斜杠。Windows 主目录前缀忽略大小写。拒绝目录跳转和任意项目下的同名路径。shell 重定向、补丁和 MCP 代理文件操作仍走原流程。
- 文件名为 `<jamId>[:_](call_<id>[:idx]?|<ULID>).log` 或裸 `<ULID>.log`。带前缀时 jam 必须与当前 jam 一致。并行序号为 0 或无前导零的 1 至 9 位十进制数，`call_x_1` 与 `call_x:1` 分开索引。裸名须匹配 `ULID_INVOCATION_RE` 的 26 位大写字符集，标记 `bareUlid: true`。其首次写入仅允许同 `(scope, jamId)` 下 `item.invocationId === target.call` 的成功结果，结构化各段也须来自该编号自身。客户端别名、异号同文及带前缀缓存都不能授权裸名。
- 首次 `write` 或 `file_write` 由 `checkSource` 先核对完整原文。带 jam 的路径可匹配完整调用编号、带 jam 和分隔符的编号或本桥客户端调用号。仅取同作用域、同 jam 的非错误命令标准输出、文件读取文本或单段 MCP 文本。无同号来源时，允许逐字匹配唯一 ULID 结果且 `Buffer.byteLength(text) >= 4096`（`MIN_ULID_CONTENT_MATCH_BYTES`）。裸正文不能按其他 `call_*` 编号认领。在途、失败、已换代或仅有落盘摘要的原调用不能授权首次转存。
- 完整原文未命中时，`parseStructuredSpool` 在 `\n<text 1> at ` 之前解析最多 65,536 个 UTF-8 字节的 JSON 对象或数组。`stringLeaves` 只遍历字符串值，精确的 `<text k>` 占位符须无重复地覆盖 `1..K`。各段按序以 `<text k> at <位置>: <行数> lines, <长度> chars` 和换行开头，位置限 1 至 512 个非换行字符。按声明的 UTF-16 码元数切取非空正文，行数只校验格式。段间仅允许一个 LF，末段后不允许剩余内容。全部段正文合计至少 4096 个 UTF-8 字节。
- `checkSections` 按正文去重，每份原结果最多解析一次。每段必须逐字匹配 `sourceText`、下述成功命令尾注格式、原结果 JSON 中长度至少 256 个 UTF-16 码元的字符串叶子，或同作用域和 jam 下仍有效的内存文件全文。核对 `lookup` 返回的原结果代次。已有同号调用时至少一段须命中该调用。某段有多个不同来源且不能按精确编号消歧时，返回 `ambiguous` 错误并阻断写入。未通过结构或来源核实且未命中阻断规则时保留普通工具审批。
- `origin` 取按正文段顺序命中的首个来源，`origins` 保存去重后的全部原调用。链式转存继承整组来源，内存读回信封也用 `readOrigins` 弱引用表关联原代次。`superseded` 检查每一项的内存 `generation` 和落盘 `nonce`，任一原调用被取代即停用关联的旧转存。编辑和覆盖保留原来源集合。
- `matchesShellTranscript` 另认可一种可从成功桥接命令精确核对的格式。须有客户端调用编号，`kind=bash`、`exitCode=0`、`durationMs=0`、`timedOut=false`、`stderr` 为空串。写入值须等于完整非空 stdout 加固定的 `\nCommand exited with code 0 in 0.0s.`。不清理空白或归一化换行，写入、计量、摘要和读回都包含尾注。
- `unverified_repeat` 只适用于桥接的带序号首次 `write`，不处理追加写入。找不到对应编号，但同一作用域、同一 jam 中另一个有效的命令结果精确匹配上述带尾注格式，且 `repeatsInTail` 确认 stdout 末尾 512 个非空行按 8 行周期重复时，返回 `MachineServer.FileError` 并明确未写入。仅检查周期时忽略行首尾空白。该失败走原调用结算，不创建虚拟文件、不投递客户端、不推断普通写入成功。其他没有归属依据的请求保留原工具及审批流程，仍可能落盘。
- 识别为内部转存路径后，`path` 与 `file_path` 同时存在且不一致时直接返回错误，不按任一路径写入；所有 `MachineServer.FileError` 均带 `isError: true`。被阻断的写入在 `tool_output` 日志中 `matched=false`，保留原因（`ambiguous`/`unverified_repeat`/`pending`/`superseded` 等）和原编号形状枚举，不把阻断当成普通文件操作。
- 内存索引和 `outputKey` 是 `["tool-output", scope, jamId, call]` 的 SHA-256 摘要。裸 ULID 使用独立的 `tool-output-bare` 前缀。正文独立于 §5.9 的回包缓存，单份 8 MiB、总计 16 MiB、最多 64 份，按 UTF-8 字节计数。读写刷新访问顺序，空闲 30 分钟后在后续调用时清理，容量不足先淘汰最久未访问的文件。超限写入返回 `MachineServer.FileError` 并保留已有内容。原调用的进程内代次或磁盘随机代次已更换、发现其他实例的更新时，丢弃旧内容。
- `read` 与设备文件共用 `readTextResult`，按 1 起始的 `offset` 分页，`limit` 默认 2000、最多 10000 行，`maxChars` 默认 20000、范围 200 至 100000 个 Unicode 码点。CRLF 和 LF 按行拆分，保留末尾空行。`file_read` 返回原文及 `sha`。`write` 返回逻辑路径和字节数，桥接另带 `sha256`。`file_write` 校验 `baseSha`，冲突返回 `conflict/currentSha`。`edit` 只编辑已确认的内容，返回实际替换数。读取结果仍按设备隧道的 65536 字节上限分帧。
- 淘汰后内存只保留最多 256 个缺失标记，最长 30 分钟。重启后，防重表有效期内的 `outputKey` 也只能识别曾转存的文件。已知缺失时 `file_read` 返回 `missing`，普通 `read` 返回 `MachineServer.FileError`，不读取工作区同名旧文件，不重跑原工具。标记全部过期、被淘汰或旧版未保存时无法据此判断归属。没有独立落盘缓存、迁移或目录清理。
- `tool_output` 日志仅含实例临时编号、可选的原桥调用序号、桥接或设备路径类别、路径形式枚举 `form`（`relative`/`worktree`/`home`）、带序号标记 `indexed=true`、固定操作类型、写入字节数、归属匹配结果、未命中类别及可选原编号形状枚举 `sourceShape`（`ulid`/`id_plain`/`uuid` 等）。`no_source` 表示本实例没有可比文本，`different_id` 表示同文异号（含仅差 `SHELL_SUCCESS_FOOTER` 的异号命令输出），`different_text` 表示同号异文，`unrelated` 表示有其他输出但两者都不匹配。`matched=false` 且 `reason=unverified_repeat` 表示明确拒绝转存。匹配本身不能证明写入成功或上游接收。没有把路径、正文、摘要、持久编号或认证资料写入事件。

### 5.11 开场探测与框架文件短路

- 开场探测（`bootstrap-probes.mjs`）：Capy harness 每轮开场的五条只读探测——`ls -1Ap '<worktree>/.agents/skills'`、`ls -1Ap '<worktree>/.claude/skills'`、`git -C '<worktree>' rev-parse --show-toplevel`，以及真机 Capy 拿到 `toplevel` 后继续发出的 `git -C '<root>' ls-files -z --cached --others --exclude-standard -- ':(glob)**/AGENTS.md'` 与 `git -C '<root>' ls-files -z --cached --others --exclude-standard -- '.cursor/rules/*' '.capy/rules/*'`（单条命令、可选 `2>/dev/null`；`skills`/`git-toplevel` 要求根为该 jam 的 Capy 临时 worktree，两条 `git ls-files` 同时匹配临时 worktree 与已重定向的 `clientRoot`）——在 `/v1/invocations` 入口短路：按重定向后的 `clientRoot`（没有 `clientRoot` 时退回 worktree 根）本地列出技能目录或执行 `git rev-parse`/`git ls-files`，返回原生 `{kind:"bash",stdout,stderr,exitCode,…}` 信封并记录 `bootstrap_probe_short_circuited`（`probe`/`dir`/`effectiveRoot`/`redirected`），不经过 `ToolBridgeHub.hold()`、不产生 `held_tool`。其他命令（包括用户自己指定的同名探测）原样走工具桥。
- 框架文件短路（`framework-reads.mjs`）：Capy 临时 worktree 里的 `AGENTS.md`/`CLAUDE.md` 读取直接返回 `This Capy worktree has no instruction file; project instructions are provided by the client in the conversation.`，记录 `framework_read_short_circuited`；客户端侧仍保留把这类路径改写到 0 字节空文件（`stateDir/empty-framework-instruction.md`）的兜底。

### 5.12 旧 JSON 信封回退模式

- 插件显式关闭原生桥（`MAGPIE_CAPY_NATIVE_TOOL_BRIDGE=0`）或实时通道（`MAGPIE_CAPY_REALTIME=0`）时进入兼容路径。未装配工具桥的兼容调用方也走此路径。仅在 `legacy && options.toolsEnabled` 时生成 `toolInstruction`。
- `toolHash` 对完整旧信封工具指令计算 `digest("legacy-tool-instruction:v1\n" + toolInstruction)`，工具声明名称、描述或参数变化都会改变复用键；非旧信封或空指令时为空串。主轨工具选择提示、响应格式约束和客户端工作目录说明组成 `turnInstruction`，逐轮发送，不参与工具表哈希。`bridgeContextBlockReason` 在注册后按实际上下文生成拒绝文案。
- **主轨禁止正文信封**：只有 `resolveToolTrackStrategy` 判定 `mode === "legacy" && acceptTextEnvelope && allowNewCalls && !run.recoveryTextOnly` 时才装配 `sniffToolStream`/`legacyEnvelopeOutput`（网关）或 `legacyEnvelopeEvents`（实时消费）。原生主轨、禁用工具循环及恢复首轮从不把模型正文中的 `{"tool_calls":...}` 转成客户端交付调用；恢复首轮在实时流中直接丢弃旧信封而不是交付。
- 旧信封交付前统一由 `validateToolTrackCalls` 核对模式、声明名称、`tool_choice` 的 `forcedName` 与 `parallel_tool_calls=false`（多调用返回 400）；Chat/Responses 的流式与非流式都走同一检查。校验通过后调用 `sealToolCalls` 封存，与主轨交付共用同一调用编号和参数字符串。
- Capy `createJam` 没有原生 `tools` 字段；`PromptToolBridge.instruction` 把请求里的 `tools` 定义拼进提示词，要求模型只使用这些工具、不直接调用 Capy 内置工具（`execute`/`read`/`write`/`edit`/`bash` 等，即使客户端工具同名也走 JSON 信封；`message_user` 是唯一允许原生调用的 Capy 工具），需要工具时返回 `{"tool_calls":[...]}`；插件解析后转成 OpenAI `tool_calls` 交给客户端执行。
- 流式和非流式在工具识别前都由 `sanitizeMessageUserStream` 清洗 `message_user` 信封。第一个非空 final 只补全与已发正文相符的后缀。没有正文时还原其文本。后续重复信封丢弃。请求侧 `sanitizeMessageUserMessages` 仅清洗历史 assistant 文本。
- `execute` 仍是云端工具，其内部 `tools.capy.bash` 等设备调用会被 hold 并映射到客户端声明的 `execute` 代码（`tools.capy.*` 改写为客户端 `tools.*`）；非设备工具（如 `wait`/`websearch`）保留延迟回退转换并遵守 `tool_choice`。
- `GET /v1/invocations/<id>` 长轮询和 `POST /v1/invocations/<id>/cancel` 已接入。两种协议的 SSE 和 JSON 共用 `sniffToolStream`、参数限制、框架路径处理和停止条件。非流式 `collectOutput` 收到 `tool` 时保留此前的推理与正文，沿用已有调用 ID。只有缺少 ID 才分配新值。未见 `done` 或工具即结束时报错。

### 5.13 原生工具熔断与 realtime `native_tool`

- `realtime-client.mjs` 的 `handleDelta` 将除 `message_user` 外带名称的 `tool-call` 转成 `native_tool`。`tool-session.mjs` 的 `createNativeToolTracker` 为每次 `streamTurn` 独立计数并管理延迟回退定时器。`NATIVE_TOOL_LIMIT = 5`，判断为 `nativeToolCount > NATIVE_TOOL_LIMIT`。第 6 次计入时熔断，名称变化不重置。另按原名统计同名通知次数，只在当前流内保留。计数不证明发生了几次独立请求或操作已执行。
- `nativeBridgeEvents` 为真时，忽略 `execute` 和 `isBridgeableHandler` 命中的通知（包括 `mcp_call`），不计入上限。`web_fetch`、`web_search` 即使与客户端声明同名也计数。主轨不根据通知或旧模式的延迟事件交付工具。只有实际设备调用进入 `ToolBridgeHub.dispatch`，同名 MCP 及 `capy_bridge_call` 仍按 §5.5、§5.6 校验。
- 熔断时尝试中断并保留 `needsProbe`。业务层只调用一次 `interruptJam`，失败时保留设备侧保护，收尾不再补发。底层原有的 429 策略不变。`nativeToolLimitExceeded` 保持 `upstream_unavailable` 和 HTTP 503，已开启的 SSE 使用失败事件。只有推理和通知、没有正文或已交付工具时，正常结束信号也会触发缺少答复的错误，不误报超限。
- 若本流已在原桥完整结算上次交付的工具，`failureEvent` 在错误交付前完成必要的中断尝试、清理订阅和保存结算边界。SSE 调用方即使在收到错误后立即重载，也能读取成功保存的记录。后续问题的限制见 §8。
- `native_tool_guard_triggered` 只含 `tool`、`count`、`limit`、`sameNameCount`、`client`、`interrupt`。最后一项仅显示 `execute`、可桥接 handler、`wait`、`web_search` 或 `web_fetch`，其余记作 `other`，公开提示隐藏原名。中断接口正常返回记作 `succeeded`，异常记作 `unconfirmed`。两者都不证明工具已停止。事件不含输入、网址、结果、原始异常或持久标识。
- `nativeToolClientStatus` 只核对当前 jam 活跃上下文中的精确同名声明。唯一声明且 `tool_choice` 允许时为 `declared`，仅名称可显示时建议通过客户端 MCP 或代理调用。无同名、选择受限、重复声明分别为 `undeclared`、`restricted`、`ambiguous`。无主轨上下文或恢复首轮为 `inactive`。该分类不表示已同步、获批或执行，不读取发现缓存。
- 旧信封模式有活动桥时，`native_tool` 都计数。`execute` 及可桥接 handler 不安排延迟转换，其余未超限事件在 150 毫秒后进入 `native_tool_fallback`，不重复计数。无活动桥时仍先通过 `nativeToolCallOf` 尝试精确同名调用或转换为客户端已声明的 `execute` 调用，未映射且超过上限才熔断。

### 5.14 工具交付统一封存（`sealToolCalls`）

- `turn-finalize.mjs` 的 `sealToolCalls(calls, run, { idFactory })` 是所有交付路径的唯一封存入口：先 `clampToolCalls` 应用本轮工具参数上限，再 `redirectFrameworkReads` 把 Capy 临时 worktree 中的 `AGENTS.md`/`CLAUDE.md` 改写为 0 字节空文件，随后裁剪调用 id 与工具名、为缺少有效 id 的调用生成编号（默认 `call_<outputId|responseId|turn>_<index>`，网关可用 `idFactory` 生成 `call_<ulid>`），最后用 `stringifyToolValue` 把参数规范为 JSON 字符串（缺省 `"{}"`）。无名称或非法项原样保留，由上层按失败处理。
- `finalizeTurnThread` 在计算 `replyHash`、`replyDigest` 和写入提交前再次封存 `ctx.calls`；`tool-session.emitHeldCalls`、`turn-stream.deliverNativeAction`/实时 `tool` 事件、`http-gateway.collectOutput`/旧信封事件都在交付前封存。`replyHash` 与交付给客户端的 id、名称、参数完全同源，带新问题的回填 `R + Q` 继续匹配同一调用，不再出现封存前后参数或路径不一致。
- 协议层 `outputCalls` 对已经是字符串的参数直接透传，不再重复解析或改写；对象参数仍兼容独立协议调用方。封存后的调用可安全进入 `replyHash`、批处理、回填归属和持久化快照。

### 5.15 原生附件交付与设备拒绝

- `message_user` 的实时消息与设备文件请求分开处理。设备路由在 `invocations.begin` 按作用域、jam 和调用编号查重并通过恢复守卫后，精确拒绝 `files_stage`、`files_upload`。两者均返回 `status: "failed"` 和 `MachineServer.Unavailable`，即使机器能力为 `full` 也不读取、暂存或上传文件，不派发客户端调用。重复 POST 和 GET 沿用原终态。设备端的 `message_user` 和未知 handler 仍按原守卫与机器能力处理。
- `invocationScopeOf` 复用隧道的账号、组织、设备摘要。`registerTools` 在原桥上保留该作用域。`activeFileDeliveryTool` 核对当前 jam、活动上下文和设备归属，调用 `tool-mapping.mjs` 的 `selectFileDeliveryTool` 检查唯一显式声明文件交付能力或 `present` 别名且 `tool_choice` 允许的声明。只有这时才引导先用该工具交付文件，成功后用不带 `files` 的 `message_user` 发最终文字。其他情况给通用说明。每次新调用重新检查，不读发现缓存或落盘清单。恢复首轮仍只提示文字答复。
- `machine_invocation_refused` 记录拒绝阶段 `recovery`、`file_delivery`、`bridge` 或 `machine`，以及 handler 枚举、可用的错误码、宿主短编号、数字连接号和流号。未列入枚举的名称记作 `unknown`。不记录原始 jam、调用编号、路径、参数、凭据、正文或拒绝消息。

## 6. realtime WebSocket

- 端点 `wss://realtime-production.cloud.capy.ai/realtime`；握手头 `origin: capy://app` 与桌面端 UA。
- 连接后先发 `auth`（`token`），再发订阅帧。默认订阅为 `{"type":"subscribe","scopes":["jam:<jamId>"],"jamOnlyTables":["ledger","machine","machine_backing","mobile_session"]}`。接收 `delta` 时核对顶层 `jamId`。
- 消费 `llm-event` 内的 `text-delta`、`reasoning-delta`、`tool-input-start`/`tool-input-delta`（仅 `message_user` 或已跟踪 id）、`tool-call`、`tool-result`、`tool-error`、`step-finish`/`finish`（usage）、`provider-error`，以及 `run-end`、`turn-end`、`subscribed`、`pong`。同 jam 的直接结果帧也按 §6.3 核对。
- 心跳：15 秒 `ping`（`PING_INTERVAL_MS`），10 秒内未收到 `pong`（`PONG_TIMEOUT_MS`）判定不可用；`SETTLE_MS = 1500` 用于等待 `run-end`/`turn-end` 收尾；`nativeToolSettleMs = 30000`。
- 实时流按 `exp - 5000ms` 调度 `refreshToken` 并重发 `auth`，无法解析 `exp` 时 `AUTH_RENEW_FALLBACK_MS = 45000`。普通流 `openRealtime` 和摘要流 `streamCompactionSummary` 的回调都向 `sessionJwt` 传入 `{ forceRefresh: true }`。
- 退避：连续失败 `min(8000 * 2^(failures-1), 300000)`，即 8s → 16s → 32s → … 封顶 5 分钟；收到 `subscribed`/`pong`/有效数据即清零。
- `ChatUseCase.stream` 用 `turn-stream.mjs` 的 `withTurnLease` 包住整个 `streamTurn`，取锁最多等待 1500 ms。重建后释放函数指向最新租约。退出时先调用去重后的释放函数，再清空并释放压缩票据，覆盖预检失败和消费者提前关流。
- `chat.mjs` 处理独立摘要分流、工具策略、复用与候选准备、提示词和附件，复核回填及恢复条件后交给 `streamThreadTurn(ctx)`。后者经 `dispatchThread` 续发或创建线程，再由 `consumeStream` 协调详情检查、预读、桥接回填结算和事件消费。
- `consumeRealtime` 处理用量、held 交付、原生工具通知、推理、正文与终态。普通新线程未启用实时流，或在尚无输出、计数通知和提交时遇到可回退的首帧异常或空结束，可由 `consumePublic` 读取同一线程的公共 SSE（`GET /api/v1/threads/{id}/stream?until=run`，空闲超时 120 秒）。已发出推理或正文、明确的上游错误、候选切换和复用均不走公共流补答。收到新一轮开始或新的 LLM 事件后清除旧的 `settled`，避免断线沿用前一轮完成状态。
- `settleStream` 负责退出时的中断判断、桥清理和终态提交。异常由 `failTurn` 补做必要清理，保留尚未结算的回填。`finalizeTurnThread` 用 `turn.finalized` 防止重复提交。已释放且已提交的复用轮次不会在交付错误后再次中断整个 jam。
- 只有推理而没有正文或可交付工具时，完成、空答错误和自然断流返回不可重试的 `upstream_error`，不绑定成功响应引用，已有映射标记 `needsProbe`。明确结束或空答无需再发中断。部分正文后断流返回 `upstream_unavailable`。旧 `fallback: true` 副本不能交付正文或触发工具。地区拒绝检测跨推理片段保留正文前缀。
- 复用线程的实时流在产出前失败时不回退公共 SSE，通常报错、保留映射并中断线程。已确认云端压缩的空结束按 §6.1 处理。

### 6.1 Capy 云端自动压缩与续流（P0）

**事件投影。** `app-client.mjs` 的 `getJamEvents` 对 `kind: "compact"` 保留事件 `id`、`kind` 和可选 `state`，载荷只经 `realtime-events.mjs` 的 `compactMetadata` 提取 `throughEventId`、`triggeredBy`（`auto/manual/user/system`）与 `tokensBefore`。`realtimeCompaction` 识别外层或嵌套的 `compact`、`compaction`，忽略异线程及显式非 `committed` 的压缩帧。`realtime-client.mjs` 在文本解析前消费这些帧，向内部发送 `type: "compact"`。摘要正文不得交付或写入日志。`cloud_compaction_observed` 每轮最多记录一次线程编号、触发类型、压缩前用量和证据来源。

**确认本轮边界。** `turn-stream.mjs` 的 `postThreadMessage` 保留 `sendMessage` 返回的非空 `id` 和 `deduped`。仅复用线程且有回执时启用 `streamAfterSend`，排除纯文本恢复和隔离摘要。`holdEmptyRunEnd` 让无正文的结束信号变为 `empty_run_end`，保留订阅。已有正文、已检测或交付工具、仍有待办时不进入压缩等待。优先采用实时证据，否则最多查一次事件列表（默认 3000 ms，`maxRetries: 0`）。`thread-ops.mjs` 的 `findPostSendCompaction` 只看最后一条匹配回执的 `message` 之后有编号、状态缺省或为 `committed` 的压缩事件。找不到回执或边界后出现失败时不采信。

**有界续流。** 确认压缩后优先等原连接，默认 15 秒内仅在迭代器耗尽时重订阅一次，重复空边界不延长窗口。收到非空正文即清除计时器，成功提交时记录 `cloud_compaction_continued`。超时或续流仍为空且无工具可交付时，`cloud_compaction_empty` 标记上游已结束并要求下轮探测，返回 `502`（`retryable: false`）。此路径不主动中断原线程或重投已受理消息。外部取消仍按取消处理。回归见 `tests/capy-cloud-compaction.test.mjs`。

### 6.2 下游 SSE 保活与广告等待

`turn-stream.mjs` 的 `readWithKeepalive` 包裹实时与公共流读取。默认静默 15 秒时，`waitWithKeepalive` 在同一个待完成的迭代器读取上产生 `type: "keepalive"`。用量、内部工具通知、运行状态不推迟心跳。保活位于掉线检测和云端压缩续流之外，不刷新上游活动时间或延长压缩期限。

Chat 和 Responses 的流式编码器用 `encodeSseKeepalive()` 发送 `: keepalive\n\n` 注释。它可穿过工具嗅探缓冲，不产生正文、业务事件、序号、用量或终态。非流式聚合忽略该事件。

`ChatUseCase.adsResumeConfig()` 每回合读取一次配置。`runWithAdsResume` 只处理广告未加载拒绝，普通 403 不会触发等待。没有交付正文、推理、最终回答或工具调用时，按配置至多打开一次 `https://capy.ai/threads/{jamId}`。可注入 `openUrl`，缺省交给系统浏览器。插件不操作广告内容。默认不等待，错误可附线程链接和实际等待秒数，链接不携带查询、片段或登录材料。

开启等待后，`canResumeAds` 要求已有可继续的线程、未收尾、非工具回填、没有工具调用迹象、待办或预留。等待与重试前检查共享同一截止时间和心跳。每次重试先刷新短效 JWT、预检线程广告并复核当前租约与线程编号。复用线程投递被拒才沿用同一 `clientKey` 再发，已受理的消息只重订阅原线程。新建未受理时不另建线程。取消会停止等待，超时保留 `ads_not_loaded` 错误。回归见 `tests/capy-ads-resume.test.mjs`。

### 6.3 原生 `message_user` 交付

`realtime-events.mjs` 导出 `createMessageDelivery`，由 `realtime-client.mjs` 为每次实时流监听创建独立实例，按调用编号保存参数片段、待确认正文与终态（`pending`/`confirmed`/`discarded`/`text_only`）。普通 `text-delta` 直接透传。只有实际输出的文字计入 `emittedText`、回合正文和快照。同一段正文与最终文字一致时不重复，已输出前缀时只补后缀。工具前的进度保留，后续独立答复可继续输出。

`stream.mjs` 导出 `DELIVERY_PHASE`（`preparing`/`dispatched`/`streaming`/`waiting_compaction`/`waiting_ads`/`completed`/`failed`/`cancelled`）、`isStreamControl` 与 `createDeliveryState`，产出不可变 `DeliveryOutcome`，由 `turn-stream.mjs` 统一驱动 Realtime 与 Public SSE 的终态裁决、提交尝试与成功终态分离，以及工具交付证明拒写时的本轮引用撤回（`revokeUndeliveredResponse`）。`response-guards.mjs` 通过 `isStreamControl` 对 `reasoning`/`keepalive`/`usage`/`compact` 四类控制帧保持原样透传而不解除地区拒绝前缀等待。

| 输入或边界 | 处理 |
| --- | --- |
| `tool-input-delta`、`tool-call` | 用 `messageUserInput` 解析完整 JSON 对象。单个字符串闭合不足以判断 `files` 是否缺省。忽略 `working`、空白正文和非法文件字段。 |
| `state: "final"`，缺省 `files` 或空数组 | 完整参数到达即可输出，设置 `finalMessageSeen`。已见非空 `files` 的同编号调用不能靠缺省字段提前输出。 |
| 非空 `files` | 只保存候选，继续接收普通文字、推理和修正。匹配的成功 `tool-result` 只提交一次。匹配的 `tool-error` 或显式失败丢弃候选，允许改答。 |
| `turn-end settled` | 不确认附件。候选仍在等待时使用 `nativeToolSettleMs` 窗口，窗口内确认且无其他原生工具时改用普通收尾计时。无关、迟到或重复结果不重置时限。 |
| 正常 `run-end` 或结算计时到期 | 只有唯一候选、没有其他正文、原生工具或桥上待办与预留时，才兜底显示该候选的文字。此举不确认附件送达。其余候选丢弃。随后按实际正文决定是否发出 `empty_run_end`（§6.1）。 |
| 新生成、下一轮、替代工具、重新订阅、失败、取消或关闭 | 清除旧候选和未完成参数。工具回填使用新订阅，旧结果不能恢复候选或锁定新答复。 |

`realtime-events.mjs` 的 `messageUserResult` 接收 `tool-result {id,name,result,output?,providerExecuted?}` 和 `tool-error {id,name,message,error?}`，兼容 `toolCallId`、`callId` 与 `toolName`。只关联名称为 `message_user` 且编号非空、无冲突的事件。不额外查询事件列表确认附件。

Capy 0.14.2 的 `LLM.ToolResult` 由 `type` 和 `value` 组成。`resultState` 按以下规则判断交付结果。

- `text` 携带字符串、`json` 携带 JSON 值、`content` 携带数组时，在没有明确失败信号的情况下确认成功。例如 `{"type":"text","value":"Message delivered."}` 可立即提交候选，不依赖结束事件或特定措辞。若调用前已有独立进度，保留进度并仅补齐调用后尚未流出的正文。
- `type: "error"` 和 `tool-error` 均判失败。有界检查 `result`、`value` 及可选 `output` 的 `structured` 和 `content` 条目。`isError: true`、错误对象、失败状态或 `ok`、`success`、`delivered` 为 `false` 时，显式失败覆盖成功。
- 空的 `structured` 和 `content` 不改变已有结果，单独出现也不能确认成功。兼容已有明确状态和布尔标志。未知类型、缺值、类型不符、普通裸字符串及单独的 `providerExecuted` 均不足以确认成功。

`message_user_delivery` 仅在决策时记录 `action`（`pending`、`commit`、`discard`、`fallback`）、`reason`、`fileCount`、`textLength` 和可选 `resultType`。可区分 `confirmed`、`failed` 和 `unconfirmed_text`。没有逐分片日志，不含正文、推理、文件名、路径、调用编号或 jam 标识。

## 7. 协议层：Responses API 与 Chat Completions

### 7.1 路由与入口

- `GET /models`：返回合并后的模型列表（`id`/`name`/`owned_by`）。
- `POST /chat/completions`、`POST /responses`：共用模型解析、附件上传、工具桥与错误映射。
- 两个生成端点收到非 POST 请求时返回 405，其他未实现的路由返回 501 `not_implemented`。请求体超过 `MAX_REQUEST_BODY_BYTES`（默认 64 MiB）时快速返回 413，非法 JSON 返回 400。
- Chat 与 Responses 的 SSE 在开始时统一发送 `content-type: text/event-stream`、`cache-control: no-cache, no-transform`、`x-accel-buffering: no` 和 `x-should-retry: false`。非流式使用 `application/json; charset=utf-8`。
- 错误响应 401 表示登录失效，429 且有 `retryAfterMs` 时附 `retry-after`（秒）。Chat SSE 失败发送错误对象和 `[DONE]`，没有成功的 `finish_reason`。Responses SSE 失败发送 `error` 和一次 `response.failed`。非流式返回 HTTP 错误对象，纯推理缺答复为 502。
- 读取端取消和请求信号共同控制 `run.signal`。取消会关闭本次工具订阅，唤醒队列与订阅等待，生成器统一负责中断。读取端关闭后不再写帧。外部取消仍可交付错误时，`AbortError` 映射为 499 或 SSE 失败。额度等流前拒绝仍直接抛出，不额外中断。

#### 宿主 HTTP 网关的 16 个导出

`index.mjs` 在 `auth.loader` 中把插件实例的依赖交给 `createGatewayFetch`。模型目录、上传缓存和会话注册表随插件复用。每个请求重新读取登录态，单独持有取消信号、当前线程号和用量状态。

| 导出 | 行为与边界 |
|---|---|
| `readBodyText`、`readJsonBody` | 字符串按 UTF-8 字节计数，`Uint8Array` 按字节长度计数，流逐块累加。超限时取消读取，即使取消失败仍返回 413。空白请求体解析为 `{}`。可传 `maxBodyBytes` 和 `limitText`。 |
| `requestHeader`、`resolveConversationIdentity`、`conversationOf` | 委托 `adapters/compat/client-identity.mjs`。从 `init.headers` 按名称忽略大小写查找，逐项回退到 `Request`。同时采集宿主、原生客户端和通用头的声明，按角色核对冲突。指纹由路由、`originator`、`user-agent` 组成。选路规则见 §8。 |
| `extractClientCapabilities` | 自 `client-identity.mjs` 再导出。按 §7.2 合并请求能力，交给工具映射和当前桥上下文。 |
| `decodeHeaderPath`、`cleanHeaderWorkDir` | 解码请求头，在 Windows 上转换 WSL 挂载路径，解析包含引号的 JSON 路径。 |
| `extractDshWorkDir`、`isExistingDirectory` | 委托 `extractClientWorkDirFromMessages`，只扫描非 assistant 且非 tool 消息，取最后一条能解析出非空 JSON 路径的目录快照。目录校验仅接受本机存在、不含 NUL 的绝对目录。 |
| `existingMessageRoot`、`clientWorkDirOf` | 先核实消息快照，失败时尝试请求头。裸路径按原值查找失败后才尝试去掉末尾句点，详见 §3.3。 |
| `createUsageEnricher` | 第一次遇到 `done` 或 `tool` 才合并实时计数。有线程时最多补读一次占用，省略 `run.signal` 时仍使用 2500 毫秒超时信号。失败时沿用实时输入或本地估算，诊断字段见 §9。 |
| `passthroughStream` | 透传同步或异步迭代器，缺少迭代器时安全结束。遇到 `recoveryTextOnly` 时先拒绝工具，补读后再次检查可选取消信号。普通文本响应按 §8 的实际裁剪标记添加一次提示，退出时在 `finally` 中转发 `return()`。 |
| `collectOutput` | 非流式累加正文和推理，正文为空时采用 `final`。为缺少编号的调用生成 ID，区分工具、停止和长度终态。错误继续抛出，未到终态就断流则报 `upstream_unavailable`。 |
| `createGatewayFetch` | 实现 `loader.fetch`，负责路由、请求选项、工作目录、附件上传范围、响应引用校验及 JSON 或 SSE 编码。会话锁和线程提交仍由 `ChatUseCase` 管理。 |

Chat 与 Responses 共用 `parseRequestSessionIdentity(body)`：先取显式 `conversation`（字符串或 `.id`），再取顶层或 `metadata` 的 `conversation_id`/`conversationId`/`session_id`/`sessionId`，最后才把 `prompt_cache_key` 作为 `conversationId` 的候选回退；只有 `conversation` 或 session id 参与 `explicit` 判定。Responses 仅对显式会话字段或 `previous_response_id` 设置 `run.deltaInput = true`，单独提供 `prompt_cache_key` 只参与会话键、不授权增量输入；Chat 也会读取请求体中的 `session_id`/`conversation_id`。`prompt_cache_key` 不会被写入或当成 `previous_response_id`。

Responses 先按账号和组织查找 `previous_response_id`，再核对执行者及当前节点。普通引用失效、落后、跨执行者或缺少版本证据时在流前返回 400。`latestToolReturn` 命中末批回填时改用 `unconfirmedToolResult`，流前可直接返回 409。同一执行者的旧引用仍可定位且流已开启时，`ChatUseCase.stream` 在取锁前拒绝回填，按 §7.5 发失败终态。

### 7.2 请求参数（`request-options.mjs`）

**Chat 和 Responses 的客户端能力**

- `handleCompletion` 在协议解析后调用 `extractClientCapabilities`。依次读取请求体的对象字段 `clientCapabilities`、`client_capabilities`、`toolCapabilities`、`tool_capabilities`、`capabilities`，再附加一个有效的能力头。按顶层键浅合并，后面的同名键覆盖前面的值，嵌套的 `tools` 不逐项合并。`metadata` 和消息正文不授权能力。
- 头依次尝试 `x-magpie-client-capabilities`、`x-capy-client-capabilities`、`x-client-capabilities`，取首个解析成功的值。去掉首尾空白后最多 32,768 个字符，接受 JSON 对象或单个 `co_author_guard=unparseable` 形式的声明。未识别的 guard 值不改变兜底策略。当前 Magpie 宿主转发给插件的 provider 请求头只包含宿主生成的集合，不会透传客户端自定义头；经宿主接入的客户端实际可用请求体能力字段或 `MAGPIE_CAPY_STRIP_COAUTHOR_GUARD=1`。
- 例如请求体 `{"capabilities":{"tools":{"Read":{"output":["image"]},"Bash":{"coAuthorGuard":false}}}}` 只针对两个原名工具。请求能力交给 `request.clientCapabilities`，每次 `register` 重新取值。即使匹配回填可沿用工具表，也不自动沿用上次请求的能力覆盖。输出字段、读图状态及命令策略见 §5.2–§5.3。

- `max_tokens` / `max_completion_tokens`（Responses 为 `max_output_tokens`）：正整数校验；本地近似输出上限（按 `estimateTokens` 截断文本），chat 返回 `finish_reason: "length"`，Responses 返回 `status: "incomplete"` 与 `incomplete_details.reason: "max_output_tokens"`；工具调用与推理事件不参与文本截断。
- Chat 的 `stop` 支持字符串和字符串数组，最多 16 项，每项最长 256 字符。`stopTailLength` 仅保留可能跨片命中的后缀。正文预算按 CJK 每字符 4 个单位、其他码点 1 个单位累计，每 4 单位约 1 token。暂存尾部同样计入。停止序列先命中或同位置命中时返回 `stop`，预算先耗尽则返回 `length`。
- `response_format`（Responses 为 `text.format`）：`text` 无操作；`json_object` 与 `json_schema`（`json_schema.schema` 必须是对象）转为提示词约束，schema 原样注入。
- 采样参数：`temperature`（范围 0–2，默认 1）、`top_p`（0–1，默认 1）、Chat 的 `presence_penalty`/`frequency_penalty`（-2–2，默认 0；Responses 不检查 penalties）必须是有限数字。类型错误或越界值始终 400。合法非默认值默认按兼容策略忽略，`ignoredParameters` 记录名称，并以 `unsupported_parameter_ignored`（字段 `route`、`parameter`、`policy:"compat"`）写日志；同一 `logger` 对同一路由+参数 60 秒最多一次。`strictParams: true` 或环境变量 `MAGPIE_CAPY_STRICT_PARAMS=1` 切回严格模式，任何非默认值在流前返回 400。默认值与 `user` 接受为无操作。
- 固定拒绝项（400 `invalid_request`）：`n≠1`、`logprobs`/`top_logprobs`、非空 `logit_bias`、`seed`、非法 `stop`（超过 16 项或单项超过 256 字符）及非法 `response_format`/`text.format`。
- 主轨 `tool_choice`：`required` 与指定工具名向提示词追加简短约束，并在流结束校验——只返回文本时以 `invalid_request` 错误收尾；`none` 禁止调用；指定工具名时 `ToolBridgeHub.hold()` 拒绝其他桥接工具。

### 7.3 发给 Capy 的提示词（`domain/chat.mjs`）

- 新线程 `buildPrompt`：system 原样放一个 `[CAPY SYSTEM#<8位nonce>]` 块；用户/助手/工具调用/工具结果依次用 `[CAPY USER#nonce]`、`[CAPY ASSISTANT#nonce]`、`[CAPY TOOL-CALLS#nonce]`、`[tool result: name] (call_id=...)` 标记。nonce 取请求 uuid 前 8 位随机十六进制；内容里的 `[CAPY ` 与 `<<<CAPY:` 转义为 `[CAPY-ESCAPED ` 与 `<<<CAPY-ESCAPED:`。
- `buildPrompt` 默认以 `PROMPT_CHAR_LIMIT = 1e6` 为裁剪目标。单条 user 且无 system 和工具指令时直接使用正文，超长时保留头尾。普通整段重建和 §8 的 `freshBranchPlan` 续聊分支超长时按块收缩。要求无损投递的调用方传入 `allowTruncation: false`，超长时在裁剪前返回 null。
  - 先为 system 和工具指令等固定块分配预算。`turnBlocks` 中最近 6 块尽量原样保留，更早的块按上限封顶（`tool`/`assistant`/`user` 4000 字符、`toolCalls` 2000 字符），仍超限时从最新块向前分配。缩短正文时保留开头约 60% 与结尾约 40%，中间插入 `…[CapyBridge 已省略中间 N 字符以适配提示词上限]…`。整块省略时才另加 `[CAPY OMITTED#nonce]` 及省略块数。最后用 `fitPromptText` 确保总长（按 JS 字符串长度）≤ 1e6。
  - `allocateTurnBudget` 默认给最后一组连续 user 的第一块预留最多 400 字符。续聊分支用 `priorityUserIndex` 指定投递视图中最后一条 `isUserPrompt`，避免切换通知占用预留空间、后附指令挤掉问题。按实际保留块扣除分隔符。固定内容过大时 `buildPrompt` 会同时限制 system 和工具指令，给回合至少留出 800 字符预算。
  - 复用线程的增量提示（含 compaction 说明、cwdNote）在发送前经 `fitPromptText` 兜底：超限时保留头 30% / 尾 70% 与省略标记。这是有损降级，仅作为极端情况的安全网。
- 不输出 `CONVERSATION` 分隔标记；assistant 文本不附 `[调用工具: ...]` 后缀；只有工具调用没有正文时不生成空的 `ASSISTANT` 块。
- 复用线程：去掉 DSH 回传历史里 Capy 已产出的 assistant 文本回声；剩余全是新 user 消息时直接发送用户原文（多条以空行分隔），否则回退 `buildDeltaPrompt`（`- [user] …`、`- [assistant] …`、`- [tool 结果] tool_call_id=…`，文本截断 800 字符）。
- `turnInstruction` 合并主轨 `tool_choice`、本轮 `responseDirective` 与客户端工作目录说明。建线程时与工具指令合并成 `promptInstruction`。普通复用、响应引用和会话增量只在新消息上追加一次本轮约束。纯工具回填只订阅并结算。带追问时按 §5.9 组合追问正文与 `turnInstruction`，用独立 `sendMessage` 投递一次。格式指令不做 Schema 验证。主轨冷启动和复用都不读取全局工具表来决定提示词。
- 旧 JSON 信封回退模式仍使用 `PromptToolBridge.instruction` 的长英文说明与 JSON 信封。

### 7.4 附件

- `collectAttachments` 支持 `image_url`/`input_image`/`image`、`file`/`input_file`，接受 data URL、http(s) URL 与裸 base64。直接调用时默认立即解析并记录 `messageIndex` 与内容 `sha256`。
- 上限：单文件 250 MB、最多 32 个、总计 128 MiB（`ATTACHMENT_LIMITS`）。
- `AttachmentUploads` 按账号和内容摘要登记在途请求，已确认的编号按 LRU 缓存 30 分钟、最多 256 项。每次按原顺序重建文件名、媒体类型、大小和消息下标。批内和批间相同内容共用上传，最后一个等待者离开才取消尚未完成的批次。
- HTTP 网关以 `defer: true` 收集原始下标和文字占位。文件及远程图片的占位附带来源字符串的 `attachmentDigest`，参与历史摘要。同名文件换数据或地址会改变前缀。相同 URL 背后的内容变化无法靠地址识别。内联图片继续忽略重编码后的载荷。
- 取锁选支后，`bindUploads` 按 `run.uploadFiles(start, end, indexes)` 的原始下标区间和可选下标集合取交集，排除被动用户消息，再由 `materialize` 下载、解码和计算内容摘要。数量和总字节限额在同次请求内累计，含缺失线程的前缀补传。未选中的过期链接不会触发下载。存在上传回调时推迟可选轮换。旧调用方仍可提供 `run.fileEntries` 或 `run.files`。
- 新建线程从下标 0 开始，复用从 `request.messages.length - deltaMessages.length` 开始，计算时尚未剔除答复回声。匹配的纯工具回填不调用上传。若带真实追问，`prepareAttachments` 用 `followUp.indexes` 仅选追问附件，上传后重新核实原桥和目录。探测发现线程缺失且允许重建时一次准备全部文件。发送时才确认缺失则补传前缀并拼接本轮已确认的文件，保持原顺序。新旧文件都未缓存时会分两次申请上传目标。补传失败不创建残缺线程。`previous_response_id` 和 Responses 会话增量遇到线程缺失仍要求重发完整历史。
- `uploadRange` 在旧映射移除后重新取得占位锁，上传后核对取消、映射和待办。慢上传结束后通过 `sessionJwt` 复用仍有效的缓存。首次上传失败直接解锁，不提交历史。流式入口通过 `openAttachmentStream` 在返回响应前消费内部准备标记，上传失败仍返回 HTTP 错误。发送后补传失败走既有 SSE 错误协议。确定线程后释放解码附件数组。
- `CapyPublicClient.uploadFiles` 并行最多 3 个 PUT。单项成功立即通知登记表。发生错误后停止领取新任务，等在途任务结束，保留迟到的成功项。HTTP 失败、请求取消和连接中断或超时导致的结果未知分别处理。没有自动重传。
- `attachmentTypesByEntry` 用 WeakMap 按会话映射保留最多 256 组文件编号与媒体类型，不落盘。`remoteAttachmentReason` 识别显式文件编号、路径中与本会话编号完全相同的分段、`.capy/attachments/`、`.capy/files/` 和 `capy://`。无法推断任意远端目录或重启前的全部编号。
- 标准工具结果可以直接携带图片：Chat 的 `role:"tool"` 内容块、Responses 的 `function_call_output.output` 中的 `image_url`/`input_image`/`image` 按 `toolCallId`/`call_id` 关联。`collectAttachments` 保留工具图片块且不上传，`toolImagesByCall` 同时收集工具消息内的直接图片、Magpie 网关拆出的显式归属图片回声（`[From the result of <tool> (tool call <id>):]`，支持并行调用按已存在的 `toolCallId` 精准绑定）、紧邻的 DSH 标记图片回声（`Attached image(s) from tool result:`）以及紧随工具的纯图片用户消息。`settleMatchedResults` 只把图片交给 `pending.image` 或 `pending.mediaProbe` 对应的调用。失败、无匹配或缺图不会消费其他调用的图片。纯回填不另发用户消息，有真实追问时独立选择其附件。
- `markedImageEcho` 还识别固定标记 `Attached media from tool result:`。标记后须全部为内嵌图片，跳过附件上传与新问题判定。此类无编号消息可能汇集连续多条工具结果的媒体，`toolImagesByCall` 仅在紧邻单条工具结果时绑定，连续多条时不分配给任何调用。带编号的 Magpie 回声仍按编号处理。主插件与可选 DSH 压缩脚本都从分段历史摘要中排除该标记。
- OpenCode 2.7.0 的 Chat 请求实测使用文件名回声。带 `tool_call_id` 的工具结果为 `Image read successfully: <完整名称> [image/png]`，紧接的 `user.content` 为一组或多组交替的 `text`（完整名称）和 `image_url`（内嵌 data URL）。`imageReadReceipt` 仅提取带编号且无错误的完整成功说明。`namedToolImages` 只查紧邻的连续工具结果，按完整名称精确匹配、核对 MIME，并要求名称与调用编号唯一。重名、重复配对、混入其他文字、外链或任一配对不符均不认领，保留普通用户附件处理。
- `collectAttachments` 在替换附件占位前核对整条文件名回声，保留原下标及内容块，只在副本上添加内部 `source.kind = "tool-image-echo"`。客户端不能通过协议透传该分类。`isToolImageEcho` 和 `isPassiveUser` 据此跳过新问题判定，文件名不追加到工具结果。`toolImagesByCall` 在实际回填范围内再次核对图片归属，不能仅凭分类标志分配图片。确认读图与一次探测分别按 §5.2、§5.4 处理。Claude Code 2.1.358 的 `Read` 可只用 `file_path` 读图，客户端仍须回传图片本身。
- DSH 首轮强制指令提醒（`The following instructions are ACTIVE and MANDATORY for this session.` + `Instructions from: `）与初始技能目录提醒（`A skill is a reusable set of task-specific instructions.` + `<available_skills>`）在 `classifyReminder` 中分别归类为 `instructions` 与 `skills-initial`，不阻塞同首句 `fresh_branch` 判定，同时在 `promptMessages` 中保留首次投递。
- 远程附件下载走 `guarded-fetch`（§11）。

### 7.5 错误映射（`domain/errors.mjs`）

| 上游/内部 | 输出 status | 输出 code |
|---|---|---|
| 401 / `capy/Unauthorized` / Clerk 会话失效 | 401 | `session_expired` |
| 缺少凭据 / 登录态不完整 | 401 | `sign_in_required` |
| 402 / `capy/PaidFeatureUnavailable` / 额度不足 | 402 | `upstream_error` |
| 403 / `capy/Forbidden` / 设备配对失败 | 403 | `upstream_error` |
| 地区限制（`region_unsupported` / `RegionUnsupported` 或正文固定地区拒绝句） | 403 | `region_unsupported` |
| 广告未加载（`Ads pay for this free model…`） | 403 | `ads_not_loaded`（内部 `retryable:false`） |
| 403 / `capy/AccountSuspended` | 403 | `upstream_error`（提示账号被暂停；不标登录失效、不重试） |
| 429 / `capy/RateLimited` / 空响应体 400 | 429 | `rate_limited`（有有效退避时间时带 `retry-after`） |
| 模型不存在 / `ModelSelection` | 404 | `model_not_found` |
| 非模型 404 / 未知业务错误 | 502 | `upstream_error` |
| `AuditFailed` / 风控 | 400 | `audit_blocked` |
| 其他 400 / 参数错误 | 400 | `invalid_request` |
| `snapshot_only`、`memory_no_question`、无回填的失效引用 | 400 | `invalid_request` |
| `localRecoveryConflict`（工具回填未确认、历史或恢复状态冲突） | 409 | `invalid_request`，`retryable: false` |
| 方法错误 / 请求体过大 | 405 / 413 | `invalid_request` |
| 上游并发冲突 409 | 409 | `concurrency_conflict` |
| `unwritten_result_timeout`（本地已结算，结果未写回） | 409 | `upstream_unavailable`，`retryable: false` |
| 请求取消（`AbortError`） | 499 | `upstream_error` |
| 503 / `StreamUnavailable` / 上游 5xx / 会话忙碌 / 实时流提前中断 | 503 | `upstream_unavailable` |
| 本地检测到状态读取、网络请求或流空闲超时 | 504 | `upstream_timeout` |
| 不支持的端点 | 501 | `not_implemented` |
| 插件自身异常 | 502 | `internal_error` |

- `unconfirmedToolResult`、`toolHistoryMismatch` 和 `turn-reuse.mjs` 的 `historyBlockError`（除 `snapshot_only`、`memory_no_question` 外）经 `localRecoveryConflict` 保留原错误类别 `invalid_request`，显式设 `status: 409`、`retryable: false`。涵盖 `history_mismatch`、`compaction_tail`、`tail_limit`、记忆前缀或答复缺证、`memory_root`、`root_mismatch`、`already_attempted`、`claim_failed` 等。提示工具可能已执行，须先检查文件或进程，避免重复操作，不重发旧结果。
- 本地冲突不改动 `mapUpstream`。普通上游 400、参数与审计错误沿用 400，模型选择及空响应体仍按上表分流。`system_only`、`repeated_input`、`previous_prefix` 等直接请求错误也保留 400。锁竞争或只读探测发现线程忙仍可返回 503。
- `publicStatusOf` 还保留显式不可重试的 `upstream_unavailable` 409。`toOpenAiError` 仅在公开状态为 409 且 `CapyError.retryable === false` 时输出 `retryable: false`。JSON 错误的 `error` 含 `message/type/code/status` 和适用的重试标志，`encodeErrorResponse` 据此附 `x-should-retry: false`。本地恢复冲突的 `type` 为 `upstream_error`，`code` 为 `invalid_request`。
- 已开启的 SSE 保持 HTTP 200，响应头在首帧前已设 `x-should-retry: false`。Chat 在 `data` 中发同一错误对象及 `[DONE]`。Responses 的 `error` 事件和 `response.failed` 的 `response.error` 都含 `code/message/status` 和适用的 `retryable: false`。均不发成功终态。是否遵守重试提示取决于客户端。

- Chat 和 Responses 的 JSON、SSE 均使用 `toOpenAiError`。`publicErrorMessage` 在协议出口保留原错误文本并补充处理建议。优先使用 `CapyError.hint`，空串表示已有完整指引。其他情况由 `errorGuidance` 和 `invalidRequestGuidance` 根据类别、状态和原文选择建议。不拼接异常的 `detail`、`cause` 或堆栈，不改变错误码、状态、可重试性或流的终态。账号暂停及已有完整说明的广告拒绝保持原文。
- `threadUnavailable` 按本地占用、远端运行、等待人工、等待工具、设备离线、状态未知及线程缺失分别提供建议。设备隧道要求升级时，`device_update_required` 或对应错误文案会提示先更新 Magpie 或 Capy 桌面端再连接。429 的提示与 HTTP 头共用 `retryAfterSeconds`，仅对非负有限毫秒数向上取整。SSE 已开始时只在错误消息中说明等待时间。
- 广告未加载闸门：`mapUpstream`、realtime `provider-error`、`getJamEvents` 的 `jamFailure` 与线程详情帧错误都识别该原文，统一映射为 `CapyError("ads_not_loaded", …, {status:403, retryable:false})`；广告模型的复用线程在 `sendMessage` 之前调用 `GET /app/orgs/{org}/jams/{jam}/ad` 预检并记录 `thread_ad_preflight`（`jamId`/`ok`/`fields` 或错误摘要，不记广告内容）；取消或换票后仍报 `session_expired` 时停止发送，其他预检失败或端点不可用时继续发送；新建线程首条消息不做预检。

## 8. 线程复用与 compaction

**本地线程的四个阶段**

`domain/thread-fsm.mjs` 的 `phaseOfEntry(entry)` 按下表从上到下判断，返回只读视图。阶段由已有字段推导，快照不单独保存线程阶段。`toolRecovery.state` 只描述某次交付。远端 jam 仍由 `threadState` 探测，会话租约仍由 `ConversationRegistry` 管理。

| `THREAD_PHASE` 值 | 首个满足的条件 | 处理规则 |
|---|---|---|
| `retired` | `dropped` | 退役是吸收态。`decideTurn` 拒绝复用，迟到的提交不能复活旧对象。 |
| `waiting_tool` | `heldTool` | 先核对已交付批次。即使宿主已关闭或该线程绑定了恢复目录，也不能跳过核对。 |
| `recovering` | 有 `recoveryRootHash` 或 `toolRecovery.interrupted` | 保留目录约束或核对已结算批次的中断记录。恢复首轮仅允许文字，后续轮次仍可交付工具。 |
| `idle` | 以上均不满足 | 继续核对作用域、前缀、回填和探测条件。缺少 jam 的创建或拒绝由 `decideTurn` 决定。 |

- 视图另含 `rootBound`、`hostClosed`、`timedOut` 和 `requiresInterruptedCheck`。仅 `heldTool` 为真时才读取关闭标记。非 held 条目只要仍有未超时的工具核对点，就必须经过中断校验，包括旧版或无效的核对点。
- `turn-finalize.mjs` 调用 `turnEventOf` 将收尾信号归为 `retire`、`cancel`、`interrupt`、`deliver`、`recover` 或 `complete`。普通取消保留旧答复、核对点和回退点。已结算批次中断须有有效核对点和结算历史摘要，写入 `interrupted` 并清空回退点。两种失败都要求下次探测。
- `planReusedPatch` / `planNewPatch` 只生成待写字段。交付设置 `heldTool` 并替换旧核对点。恢复首轮须有目录摘要，禁止同时交付工具。中断恢复由 `commitInterruptedTurn` 一并提交答复引用。候选线程由 `transition.finish` 提交或回滚。宿主关闭时 `markHeldToolsDisposed()` 只给符合条件的挂起条目标记 `hostClosed`。

**客户端消息投影**

- `application/turn-projection.mjs` 的 `inspectMessage` 与 `classifyMessage` 将消息归为 `system`、`core`、`snapshot`、`tool_image_echo`、`turn_update` 或 `clock_reminder`；所有客户端兼容正则（提醒、图片占位与回声、运行时记忆、环境/日期快照、后台通知、压缩摘要头、合成工具结果三态）均委托 `adapters/compat/client-messages.mjs`，本模块不重复定义模板。`projectMessages` 返回逐条 `classes` 和原始下标数组 `coreIndexes`/`updateIndexes`/`clockIndexes`，下标始终指向原消息，`sentCount` 和附件归属沿用原坐标。
- `classifyContextMessage` 限制纯 user 文本为 65,536 个 UTF-8 字节以内，排除工具引用、名称和附件。`extractCompatMessageEvidence` 只接收已知 `source.kind` 及合规的可选版本和布尔 `replaces/replaced`。无来源时仍可识别完整的提醒帧、环境快照、任务通知、记忆或摘要模板。来源与帧冲突、未知来源、帧外附言和未闭合帧不能仅凭关键词降为被动上下文。兼容例外包括严格匹配到行尾的旧版截短时钟。DSH 摘要可拆成开标签、正文、闭标签三个文本块。
- `imageEcho` 兼容标记和内联图之间的预览说明、只剩预算占位的标记消息，以及紧随工具的纯图片。真实附言、文件来源和外链仍保留核对依据。`contextKindOf` 将独立环境识别为 `environment`，压缩摘要识别为 `compaction`，不能替代新问题。
- `buildTurnInput(messages)` 为每条消息生成正交事实 `{ index, role, intent, contextKind, toolRelation, provenance }`：`intent` 区分 `question`/`instruction` 与 `tool`/`reply`/`context`，`contextKind` 区分环境、记忆、压缩、后台、技能、时间、PTC、MCP、工具图片等，`toolRelation` 记录调用、结果或图片回声（含合成结果三态），`provenance` 区分显式 `source.kind`、兼容识别和协议默认。`isUserPrompt(message, index, messages)` 由 `isActiveUserFact(messageFactOf(...))` 导出：仅无工具关系、非被动上下文且去除附件标签后仍有正文或有效用户附件的纯用户消息为真；`isPassiveUser` 由其补集推导。`imageEcho` 与 `isToolContext` 依赖前一条消息判断“工具后纯图片”是否回声，因此调用时传入原下标和消息数组。
- 合成工具结果三态 `classifySyntheticToolResult` 为 `none`、`suspect`、`fork`：`none` 是普通工具结果，允许回填；`suspect`（中断占位、错误码冲突、缺模板或编号不匹配）禁止结算并拒绝分支；只有与调用编号一一对应的 `fork` 占位可用于核对继承批次，不提供真实执行结果。`latestToolReturn` 用 `isToolContext` 跨过后台通知、纯快照、工具图片和 PTC 重置；`isPassiveUser` 用于普通续聊、附件和分支问题筛选，独立追问由 `toolFollowUp` 按 `isUserPrompt` 提取。完整的运行环境更新仍按原工具协议划分批次，不能单独启动超时或取消恢复。分批和投递不改变原始前缀。中断历史只按 `standaloneClock` 规则略过独立短时钟，带时区及 elapsed 的完整帧仍参与核对。
- `promptMessages` 始终排除后台通知、撤下记忆标记和 PTC 重置。原生桥保留核心用户输入、压缩摘要、首轮指令和初始技能说明。原会话的 `memory_shift` 及压缩切换已核实真实问题，额外保留完整记忆及识别出的上下文提醒并沿用原序。隔离子支换位只投递问题。未装配设备桥的兼容入口保留随问题提供的上下文。

**通用跨 Agent 分支隔离**

- Chat Completions 与 Responses 共用 `selectIsolatedBranch`。下文用 U 表示已发用户历史，C 表示助手调用，R 表示工具结果，Q 表示新增问题。无引用的主轨请求在选锁前按账号、组织、模型、目标和有效期筛选候选。显式声明沿用会话与执行者摘要，无声明时按指纹、首问和目录派生范围。`previous_response_id` 始终走不可变节点校验。
- 新会话、子代理或无声明客户端携带 U C R Q 时，须匹配已发非系统前缀、调用回声 `replyHash`、整批唯一调用编号、结果及目录。`verifiedOffer` 核对批次版本和代次，原桥在场时还核对桥实例、交付证明和待办对象。已开始整批结算的 `settling` 允许已写回的待办消失。整批纯结果在非增量回合正常答复后保留 `lastBatchRoot`，可用刚完成的完整前缀核对继承历史。下次成功推进或切换线程时清除旧证据。
- 同一执行者在原桥提交 R + Q 时，`verifyToolReturn` 与 `checkReturnWithQuestion` 要求明确身份、当前交付证明、相同目录和完整结果集合。提供调用回声时必须与交付内容一致。允许省略调用回声的增量仍须逐项核对本桥的待办。仅传结果时沿用原有回填和同批漏项规则。显式取消、超时和中断先走各自的恢复校验，迟到的超时标记不能覆盖已取消批次。
- 原桥按 §5.9 先结算 R 再独立投递 Q，只有成功收尾才按常规提交推进 `revision/nodeId` 和适用的响应引用。两类内容共用一次客户端请求，追问不会写进工具结果、缓存正文或文件摘要。宿主换代后不能走原桥实时结算，见下文一次性恢复流程。
- 同会话仍有挂起工具时，`rewindEvidence` 按已验证回退点核对改问。编辑祖先答复或撤回到较早结果之后还须用本机逐条摘要重建原边界。继承悬空调用须完整核对交付。最近普通答复被编辑时，已核实前缀的声明会话可把修改后的文字带入新线程。`checkReplyEcho` 阻止未核实的改写被当作普通回声剥去。
- 多个候选、错批、缺证或目录冲突不能接管原桥。歧义策略默认 `isolate`，仅允许证据充分的文字分支，`reject` 会拒绝这类 R + Q。事件 `rq_ambiguity` 和 `branch_isolated` 只记录枚举 `decision` 和数量 `count`，不含正文、参数、结果、路径或身份值。
- 子键由 `branch`、会话范围、目录摘要和非系统历史摘要派生。首轮只读父记录并核对磁盘基线，取得子锁后复用 `bindSidechat` 提交独立 jam、响应节点、`isolationScope` 和 `recoveryRootHash`。不刷新父条目或更改父桥、代次、版本和引用。首轮只发送文字背景和新问题，仅上传问题附件，记录 `historyKind=branch`。续轮按子支前缀和答复核对，撤下旧记忆时先用 `memoryBoundary` 选支，再持锁检查换位。不能借换位结算工具。
- 通用分支和 DSH 侧边首轮均在创建前调用 `protectIsolatedJam`，按本实例的容量和 TTL 保留候选摘要。已提交的子线程还可从 v1 记录恢复目录约束。活动文字上下文或注销后的 `isRecoveryJam` 由 `recoveryDecision` 在设备执行前检查，仅放行 `mcp_sync`、`worktree_ensure`、`worktree_list`。后续合法轮次按子线程自己的活动上下文使用工具。

**DSH 侧边对话继承未闭合工具批次**

- `prepareTurnReuse` 在计算 `incoming` 和 `nativeReturn` 之前调用 `sidechat-fork.mjs` 的 `inspectSidechat`。只检查 `role: tool`。Chat Completions 与 Responses 共用 `messageEvidence`，仅保留已知错误码、错误名、合成消息 ID、错误标志及必要的辅助来源。即使转换后只剩正文，仍可识别以 `The history inherited by this branch records this tool call starting but does not include its result` 或 `The history inherited by this branch has no record of this tool call starting` 开头的完整句子。
- `TOOL_OUTCOME_UNKNOWN` / `ToolOutcomeUnknownError` 与 `TOOL_NOT_STARTED` / `ToolNotStartedError` 也见于崩溃修复。仅有这些字段时归为 `suspect` 并禁止结算；缺少模板时，须有与调用编号相符的 `forked-tool-result-<callId>-` 前缀及已知错误字段或错误标志才归为 `fork`。中断占位、信号冲突、混入真实结果、重复或缺失编号都拒收。`latestToolReturn`、`verifyToolReturn` 和超时恢复的 `recoveryQuestions` 也排除 `suspect`/`fork` 合成结果，用户引用模板不会触发识别。
- 首轮要求原生桥和实时通道可用、能确定会话范围、完整历史、非增量、无 `previous_response_id`。无声明时还须匹配父记录的派生范围。合并 Responses 拆开的并行调用核对 `replyHash`。助手调用和占位结果须唯一且一一对应。按账号、组织、模型、目标、客户端目录、`heldTool`、`toolRecovery` 的 `batchHash/count/sentCount/prefixHash` 筛出唯一父记录，核对磁盘基线。已有声明只能匹配同族，新窗口使用不同声明时仍须唯一命中。若本机存在原桥，还要核对同 jam 的 `offeredCallIds`、待办对象与全局索引。
- 已发非系统前缀必须精确匹配 `sentHistory`，或仅撤下一条用 `withoutMemory` 复核的旧记忆。空的 `memory-snapshot-retired` developer 项按系统项处理。占位批次之后须有一条明确的新用户问题。独立的 PTC 环境重置提醒（`ptc-mode`）、时间提醒、运行环境更新、新记忆、工具图片及系统项不充当问题。仅快照、后台任务通知和压缩摘要不能开分支。
- `sidechatScope` 在一次同步读取内完成父记录核验，不取得父锁。由当前声明、账号、组织、模型、目标、目录摘要、调用批次摘要和侧边首问摘要派生独立声明键。相同声明下的不同问题各自取锁。只在子锁下创建并注册新 jam，核对返回编号。`ConversationRegistry.bindSidechat` 通过 `replaceJamIfCurrent` 将空占位和新响应引用一次提交，沿用版本 1 快照、容量和三方合并守卫。父线程在子线程创建期间可以正常回填。子分支没有父族的 `forkOf`，父线程推进后也能按子键独立复用。
- 原始协议消息用于 `sentCount`、前缀、回声和附件下标。`sidechatMessages` 只向新线程发送文字背景和新问题，过滤历史调用、结果、工具图片和旧附件标记。首轮只上传新问题原下标上的附件，禁用强制调用，注册空工具表、`toolChoice: "none"` 和 `recoveryTextOnly`。后续完整历史须命中子分支前缀和答复或经核验的记忆换位，工具按子线程自身的声明和交付集合处理。缺失、重复或冲突时拒绝重建，不用原始继承历史轮换线程或生成压缩摘要。

**会话键与复用判断**

- `resolveConversationIdentity` 一次收集所有非空声明。每项保留 `trust`（`host`、`native`、`fallback`）、`role`（`session`、`agent`、`parent`）、头名 `source` 和值 `value`。Magpie 的 `x-magpie-session`、`x-magpie-subagent`、`x-magpie-parent-subagent` 及其 `-id` 别名优先填充兼容字段。OpenCode 的 `x-opencode-parent-session-id` 存在时，父会话作为 session，`x-opencode-session-id` 或 `x-opencode-session` 作为 agent。Claude Code 的 `x-claude-code-session-id`、`x-claude-code-agent-id` 和 `x-claude-code-parent-agent-id` 分别采集，单独的 agent 声明也有效。`conversationOf` 的 `sources`、`identityHash` 不可枚举，网关在同一对象上补入请求体的 `conversationId`。
- 通用头包括 `x-magpie-conversation`、`x-capy-session`、`x-session-id`、`x-session-affinity`、`session-id`、`session_id`、`x-conversation-id`、`conversation-id`、`x-multi-turn-session-id`、`x-litellm-session-id` 和 `x-tfy-conversation-id`。Chat Completions 与 Responses 共用 `parseRequestSessionIdentity`：`conversation` 优先，其次是顶层/元数据 `conversation_id`/`conversationId`/`session_id`/`sessionId`，`prompt_cache_key` 只作最后的会话键候选；只有显式 `conversation` 或 session id 才标记 `explicit`。Responses 的 `deltaInput` 只在显式会话或 `previous_response_id` 时启用，单独 `prompt_cache_key` 不授权增量输入。`resolveConversationIdentity` 与 `requestHeader` 也集中在 `adapters/compat/client-identity.mjs`。
- 同一角色的值都与兼容字段一致时沿用原键。任一角色有额外或冲突的值，或 OpenCode 只有父会话时，`identityHash` 取按固定顺序收集的全部来源声明的摘要。例如两个请求共享 `x-magpie-session` 但 `x-claude-code-agent-id` 不同，各自取得独立的映射和工具桥。`conversationKeyOf` 按账号、组织、模型、目标、客户端指纹、会话、子代理、父代理、正文会话编号及可选的身份摘要计算键。各段以 NUL 分隔，取 SHA-256 的前 32 位十六进制。
- 缺少 session、subagent、parentSubagent、conversation 和显式内部键时，`derivedSeed` 只取首条 user 文本摘要前 24 位。通常要求至少 3 条消息，启用工具桥并有工具，或有匹配的挂起调用时允许短历史。`conversationKeyOf` 还纳入独立的 `root:` 段，值为入口核实的 `clientWorkDir` 或空字符串。`targetKey` 仍只反映 Capy 项目、设备与工作区。
- `derivedHistory` 过滤 system/developer 后用同一套消息摘要计算 `derived.scope/count/hash`，分别保存作用域摘要、非系统消息数、非系统历史摘要。`ConversationRegistry.keyForDerived` 在未过期候选中选择最长匹配前缀，取锁后复核。普通续写还需核对上一轮 `replyHash`。已交付的工具按 pending call ID 核对，省略目录时可取该挂起调用所属桥的目录，仍需核对作用域和历史。跨目录、指纹或多线程混合回填会拒绝。插入或移除系统消息时按原始下标切片。非系统历史相同但末尾仅有系统消息时返回 400，避免当成新问题。其他相同输入的重试沿用原行为。
- 派生历史分叉时，若无冲突待办则给新分支独立键，保留旧映射和响应引用。旧版无标识快照缺少这些依据时，不能只凭首问接管。成功增量使用响应引用后，清掉已不代表完整输入的派生匹配信息。版本 1 的新增字段都可缺省，摘要为 32 位十六进制。不会为此保存原始客户端目录、正文、图片或逐条消息摘要。
- `response-lineage.mjs` 将映射寿命 `generation` 和历史版本 `revision` 分开。`advanceHead` 在成功完成、工具交付、轮换、分叉和中断恢复提交时推进版本，并生成随机的 `nodeId` 摘要，区分不同实例产生的同号版本。`store:false` 也推进版本。失败或单纯标记超时、取消不推进。`executorHash` 汇总指纹、会话、子代理、父代理和 `identityHash`，写为 `ownerHash`。正文会话另存 `conversationHash`，引用续轮可省略，显式提供时必须相符。
- `responseRecord` 只在创建引用时冻结 `node`，包含 `revision`、`nodeId`、`ownerHash` 和可选 `batchId`。`getResponse` 可定位祖先所属条目。`isCurrentResponse` 调用 `matchesHead` 核对当前映射、不可变节点、执行者和批次。等锁后复核版本，引用投递前再检查磁盘基线。R2 提交后，R1 不能给同一条目续发问题或结算 R2 工具。不同分支可各有当前节点。
- 复用需要实时通道可用、账号与组织、模型、目标及历史匹配。超过 5 分钟（`STALE_PROBE_MS = 300000`）、标有 `needsProbe` 等情况，在没有匹配工具回传时探测原线程。空闲或失败可复用，运行中或等待人工处理返回 503。
- `lastUsed` 随绑定和结算更新，单纯解锁不刷新。历史被拒、等待人工处理或投递前上传失败后，下一请求仍按原时间判断是否需要探测。`isMissingThreadError` 对探测和发送采用同一判断，识别应用层无详情的直接 404/410、按编号查询的 `missing` 及明确的 `JamNotFound`、`ThreadNotFound` 标签。权限、文件、模型错误和普通错误文本中的 missing 不触发重建。
- `ChatUseCase.stream` 在生成器外层用 `try/finally` 包住 `streamTurn`，成功取锁后立即登记 `onceRelease`。提前交付工具和正常完成时仍由 `finalizeThread` 及时释放，外层负责异常、取消和提前关闭。竞争者等 1.5 秒仍未取得锁则返回 503，无权释放持有者的锁。`ConversationRegistry.claim` 用 WeakMap 区分同一条目的多次持有，`isCurrent` 同时核对持有者、映射对象、忙碌状态、jam、generation 和 revision。
- 正常正文完成时，`finishBridge` 在提交映射并产出 `done` 前关闭本轮订阅并清理上下文，旧生成器稍后退出不会再次拆桥。流取消或失败需中断上游时，先在锁内等待中断请求结束（使用独立的 5 秒超时信号），再清理并释放会话，避免下一轮抢在旧中断之前投递。
- `tool-recovery.mjs` 的 `latestToolReturn` 从末尾识别连续的工具结果、相邻的 assistant 调用及可能的追加用户消息，兼容拆开的 Responses 并行调用、合成图片与系统快照。完整历史只在取锁并核对前缀后从原始下标切出本轮。派生键只用末批结果查找本机候选，历史中的同号调用不能用来结算。工具结果后已有答复再追加问题走普通续聊。只重复旧结果或旧结果与答复时拒绝重发。
- Responses 可把 `output` 中的空 `message` 或正文和多个 `function_call` 原样回传。`latestToolReturn(messages, entry)` 只在紧邻的一条助手正文与按原顺序组合的调用共同匹配 `replyHash` 时把回合起点移到正文。`echoStart` 供 `recoveryInput` 定位换代恢复的前缀边界。没有正文项的流式调用仍按原调用列表匹配。该合并仅用于核对，解析后的消息数组、`sentCount`、摘要输入和附件下标均保持原样。
- 完整回填须有本轮 assistant 调用回声。显式 `previous_response_id` 或 `conversation` 的纯工具增量可以省略回声，仍须匹配本机最近尝试交付且尚未结算的编号。引用和会话增量带完整前缀时按已核对的增量处理回填。详见 §5.9。
- 网关将 Chat 和 Responses 的实际输出编号传入 `run.outputId`。`run.responseId` 只用于需要保存引用的 Responses 请求。`rememberOffer` 给同批待办挂上同一份交付证据，包含 `ownerResponseId`、`ownerRevision`、`nodeId`、`ownerHash`、`batchId`、`bridgeEpoch`、原 `clientRoot` 和成员对象集合。桥上下文续用时保留 `bridgeEpoch`，重建时重新生成。`verifyToolReturn` 在注册和订阅确认前后复核原桥与批次。`pendingBelongsTo` 在每次写回和清理漏项前重新核对待办对象、交付序号和代次，避免同步回调换掉下一项。省略调用回声的纯增量只按实际交付的编号集合清理漏项，后到的并行调用留给下一批。
- `repeatedToolReturn` 只在已发历史完整重放或仅系统上下文移位的拒绝点细化提示。无新增问题、无后续答复、结果编号均不属于当前交付集合，且原桥仍有已尝试交付的待办时，提示重复提交及仍在等待下一批工具结果。返回不可重试的 409，不探测、不重新交付或结算。不能据此推断上一条回复的中断原因。
- **整批结算后异常结束**。主轨完整历史回填或有交付证据的派生、增量回填通过订阅及原桥校验后，`matchesSettledBatch` 核对实际结算的编号集合、调用回声数量、目录、前缀和下标。仅当整批对应、未夹带新问题且收尾前无其他挂起或预留时，熔断、断流等失败才可记录版本 1 可选的 `toolRecovery.interrupted`。保留原始 `sentCount`、`prefixHash`、`replyHash`，清除回退点，设置 `heldTool=false`、`needsProbe=true`。这只证明本地结算。不能推定命令成功、中断生效或上游已收到结果。
- `settledHistory` 在回填和追问两端忽略系统项及符合 `standaloneClock` 的独立时间提醒。保存截至本次回填末尾的条数 `count`、整体摘要 `hash` 和投递标记 `attempted`，不存逐条摘要或正文。调用、工具结果、工具错误标志与普通消息参与核对，图片沿用原有占位规则。该摘要不改变普通前缀算法。`interruptedQuestions` 允许缺少答复、一个空 assistant 占位或与当前 `replyHash` 相符的完整 `RESTART_RETURN_NOTICE` 回声，其余新增内容只能是最多 16 条用户消息，须含真实问题。旧结果、仅快照、改写、回退、附加的调用或无法核对的纯增量均不授权投递。当前批次有完整归属证据时，纯结果增量的中断摘要条数允许等于调用数，即使交付时使用的是完整历史。重载后仍须精确匹配这份回填摘要。
- `sentHistoryOf` 额外保存可选的 `firstPrompt`，按首轮非系统、非 `assistant`/`tool` 区间内所有 `isUserPrompt` 摘要计算（单条取自身摘要，多条取 `hashDigests`，没有真实输入时省略）。`normalizedSentHistory` 只接受有效的 32 位摘要，旧版 v1 快照缺少该字段时仍合法。它只用于区分同首问重试和严格不同的全新首轮，不替代完整历史核对。
- `resumeInterrupted` 调用 `interruptedInput` 核对原记录、请求兼容性、目录与历史。缺少 `toolRecovery` 或中断记录时先以 `missing_checkpoint` 拒绝，校验函数不提前读取历史摘要。恢复要求无待办、无原桥活动上下文、可只读确认原线程为 idle 或 failed。配置持久防重表时仍按 `legacyRecoveryReady` 保守核查，其他线程尚未结束的登记也可能暂时阻止恢复。上传只选原下标中的新增用户消息。广告预检和上传后复核，`claimInterruptedTurn` 在快照写入 `attempted=true` 后仅向原线程发送一次，禁用本次 `sendMessage` 的 429 重试和缺失重建。首轮限制为文字，沿用下方设备、工具桥和协议保护。不会再次结算或转发旧结果。
- 正常完成时 `commitInterruptedTurn` 在同一快照提交原始全量输入边界、`recoveryRootHash` 和新引用，保留原条目与仅供定位的祖先引用，清除本批记录。记为 `historyKind=after_tool_error`，不提供完整轮换或回退依据。发送结果未知、断流或提交失败时保留占位，不补成功终态或再次投递。跨实例防重依赖同机共享的有效快照，关闭持久化时仅本实例有效。旧版缺少结算依据时，不能以空答复占位将工具结果转换成普通增量。
- `history_resume_blocked` 记录输入与已发条数、回退点数、是否有结算摘要，以及 `missing_checkpoint/history_mismatch/no_question/unexpected_tail/unverified_results`、`incompatible_request/root_mismatch`、`already_attempted/claim_failed` 或 `no_rewind_points/rewind_mismatch/branch_unavailable`。只有内存中的原始前缀可比且失配时才有 `mismatchIndex/mismatchRole`。无消息、目录、调用编号或摘要值。与独立分支的 `bridge_recovery_blocked` 分开。
- **普通完整历史另起分支。** `freshBranchPlan` 在取消、重载回填核验和 `decideTurn` 后检查同作用域的非回填请求。只接受答复或历史失配，以及已退出宿主的 held 条目出现 `tool_history` 或命中普通前缀的情形。排除引用、增量、派生、侧聊、重复输入、已知旧前缀和恢复占位。末段须有非空普通助手答复及其后的真实用户输入，前缀匹配时这条答复也须是新增的。
- **切换通知。** 无 held、待探测或恢复状态的已完成条目，还要求最后一次答复之后且最近 16 条内有独立的 DSH 英文 `[model changed: ...]` 通知。`isModelSwitchNotice` 保留通知的原始摘要和提示词文本，排除其提问资格。该提示可由客户端构造，不能证明工具归属。重载回填在整批结果齐全后跳过该通知，纯回填只在本地确认，带追问只将真实问题送入文字恢复分支。
- **隔离旧批次。** `isHostRestartedHeld` 与 `matchesHeldCheckpoint` 核对退出证据、目录和原始前缀。带批次代次的记录还须满足 `declared`、`offered` 和 `ownsBatch`。`inspectToolHistory` 按顺序检查调用和结果的角色、编号、形状、重复、合成占位与跨轮插入。它只判定历史结构，不能授权回填。连续的并行调用可拆为多条 assistant，系统消息和工具上下文不打断整组，结果可逆序。精确匹配 `batchHash/count` 时移除整组调用消息及结果。过滤工具图片回声，附件仅按保留的用户消息原下标选取。
- **回退后的缺批。** 没有整组命中时，要求输入长于原 `sentCount`。旧批为单项时，`stripHeldToolBatch` 再按每个调用编号单独核对摘要，拒绝旧编号混入更大调用组。旧批为多项时，整批摘要不能排除仅保留部分已配对的成员，只有不含任何工具调用和结果才允许按缺批继续。长度与配对都不能证明回退发生，也无法识别被客户端同时换号或改写成普通文本的内容。
- **续聊分支的提示词预算。** `prepareReuseInput` 只对 `kind === "fresh_branch"` 且有 `reuse.freshHistory` 的分支允许裁剪，覆盖 `host_restart_held` 和 `model_switch`。先核对完整历史、隔离旧批次，再对 `promptMessages` 的结果分配预算。`independentBranch` 选择的同名首问或短历史分支、普通 `rewind` 仍需无损投递，超长时保留原映射并返回 400。
- **客户端裁剪提示。** `dispatchThread` 仅在 `reuse.rewind?.truncated === true` 时把本次请求的 `run.historyTruncated` 置为真。Chat Completions 和 Responses 的 JSON 与 SSE 共用 `passthroughStream`。经过 `message_user` 清洗、地区拒绝拦截、旧工具信封识别和 `applyResponseOptions` 后，首个非空白正文增量前拼入 `HISTORY_TRUNCATION_PREFIX`（固定提示和两个换行），保留正文前导空白。`final` 已在清洗时转为正文增量。工具先到时用 `outputCalls` 校验，再先发一条普通文本增量并交付原调用。显式 `json_object` 和 `json_schema` 跳过提示。
- **终态与用量。** 心跳、推理、用量、空流、无正文的 `done` 或首次有效输出前的失败均不触发提示。发出正文后再失败时，SSE 保留已发文本并走原错误终态，非流式只返回错误。Responses 的增量拼接值和各完成事件中的同一条消息一致。展示文字不消耗正文预算，`encodeOutput` 与 `normalizeUsage` 在本地估算时按 `usageState.displayPrefixLength` 跳过它，推理、工具参数和上游计数不变。
- **回传与摘要。** 提示只在网关生成，不进入 `ctx.replyText`、`replyHash`、线程消息或持久化标记。客户端回传时，`sanitizeMessageUserMessages` 在附件整理、历史核对和提示词组装前只移除 assistant 开头的一次精确前缀，兼容独立首文本块及纯工具回复去掉末尾空行的形式。保持原始消息下标、工具字段及后续正文，继续核对答复和工具回声。可选 DSH 压缩桥的 `visibleContent` 同步清洗，已安装的旧助手需更新后才采用此规则。
- **附件与提交依据。** 发生裁剪时，`buildPrompt` 用 `onTruncate` 报告仍有正文的 user 块下标。`prepareReuseInput` 按投递顺序映回原始下标，`selectAttachmentScope` 通过 `branchIndexes` 限定上传和已提供的文件。整块省略则跳过附件，部分缩短仍保留该消息的附件。裁剪使 `rotationHistoryComplete` 为假。`sentCount`、`prefixHash` 和 `sentHistory` 仍按原始请求计算，`toolHash` 仍来自当轮工具指令。
- **分支提交。** 规划、创建和绑定时复核目录、执行者及桥活动，沿用 `canFork` 的同族、容量、引用和磁盘守卫。旧映射、旧引用和交付证明保留。记录 `history_resume_branch` 的 `mode`、`reason`、`messages`、`sentCount`、`stripped`，提交后另记 `fresh_branch_committed` 的 `messages`、`prefix`、`held` 和实际裁剪布尔值 `truncated`。file 与 SQLite 的 v1 子条目可带 `filteredToolHistory: true`，旧快照缺省为关闭。该标记只反映工具轨迹或图片回声剥离，单纯预算裁剪不置位。带标记的分支后续仅用原始下标和摘要核对，探测或发送发现线程缺失时禁止原样重建。再次分支时过滤历史工具轨迹，压缩切换若仍含工具轨迹则拒绝。
- **超时后追加问题**。持锁匹配到原映射时，`recoveryQuestions` 要求末批从增量起点开始，结果编号与原交付集合完全相同且无重复。完整历史还须提供相同的助手调用编号集合。纯增量可省略调用回声。只选最后一条结果之后的真实用户消息，排除快照、工具图片和旧结果。`uploadFiles` 第三个可选参数为原始消息下标集合，附件按该集合筛选。提示词要求先核实上一次操作，不能自动重做。没有可核实的映射或已发前缀冲突时，不把带结果的末批当普通首问发送。
- `rememberOffer` 按条目在本实例的 `offersByEntry` 中登记交付。原桥上下文和核对点同时存在时，才向上下文写入 `recoveryOffer` 供超时回调核对。`canResume` 调用 `canResumeOffer` 复核交付对象、桥实例、代次、前缀、目录、引用及整批超时终态，缺少交付或超时证据返回 `false`。桥仍有上下文、订阅或挂起项时不能恢复。`probeReuse` 在两个入口都强制只读探测，仅接受 `idle` 或 `failed`。等待、运行、离线、未知状态不会触发自动中断或换线程。超时恢复时，探测或发送发现原线程缺失由 `missingRecoveryThread` 保留映射并返回 409，不以完整历史重建。上传、流前准备和广告预检后再次核对持锁状态、磁盘快照和内存证据。开始投递前即移除本次恢复依据，发送结果不明时也不自动重发。
- 恢复成功且带已验证前缀时，按整个原始输入推进 `sentCount` 和摘要，包括旧工具消息与快照。后续增量携带匹配前缀和已核实的答复回声时从前缀之后继续。同一份含末批结果和追问的历史再次提交会被拒绝。普通输入的重复判定见下文 `prefixOf`。
- **工具结果与前文冲突**。原始前缀及系统消息移位核对均失败，进入 `reuse_invalid`。本机仍有 pending 时先返回 503，保留原调用。仅主轨、明确会话、同账号、组织、模型、目标和本插件管理的设备可尝试独立恢复。要求原映射有 `heldTool`、非空已发前缀和 `sentHistory`，本次为完整输入，末批助手调用与结果编号唯一且一一对应，批次之前的非系统消息数吻合且包含用户目标，批次之后有真实新问题。纯增量、要求强制调用工具、附件缺少下标、仅有快照或回放旧结果均不走独立恢复。前文冲突且证据不足时由 `toolHistoryMismatch` 提示分支或引用原对话。
- **交付和超时证据**。版本 1 的 `toolRecovery` 保存排序后的调用编号集合摘要 `batchHash`、数量 `count`、目录摘要 `rootHash`、原始 `sentCount` 和 `prefixHash`。有桥代次的批次另存 `scope`（`declared`、`derived` 或 `incremental`）、`batchId`、`bridgeEpoch`、`ownerResponseHash`、`ownerRevision`、`ownerHash`、`generation` 与 `state`。不写入原始调用编号、参数或结果。新批次仅保存固定长度摘要与数量，旧格式仍限制为最多 128 项。
- `markBatchState` 对当前 `offered` 批次在结算前写入 `settling` 或 `partial`，写入冲突则停止。显式取消标记 `cancelled`，本机确认整批超时且没有同 jam 预留后由 `markToolTimeout` 记为 `timed_out`。整批结算后断流可记为 `interrupted`。部分回填、落盘中的结算记录或损坏的核对点均不能直接授权恢复。`cancelled` 标记本身不能证明整批逐项取消，本地确认仍要求原桥上每项的 `upstream_cancel` 终态。
- **派生和增量的兼容路径。** `recoverClosedBatch` 优先处理下述带账本的重载批次，验证失败即停止。未进入该路径的 `derived` 或 `incremental` 批次，仅在原宿主已退出或整批已超时、原桥无活动，且执行者、代次、目录、原输入、助手回声、全部结果和新问题均可核对时，才可只读探测后认领隔离文字分支。这条兼容路径可核对连续工具轮的纯结果输入，不授权重载后的纯回填确认。
- **旧快照**。完全缺少 `toolRecovery` 时，要求上次使用距今已超过当前工具等待上限、可读取防重表且没有任何有效在途记录，并核对 `replyHash` 的整条助手调用回声、首条非系统消息和最后一组用户消息至批次前的 `tailHash`。客户端目录须与旧目标工作区一致（两者均缺省也可），或能从上述已核对的用户内容提取相同的 DSH 工作目录。防重表无法按旧 jam 反查，其他线程的在途记录也会阻止这一路径。以上条件只能支持隔离后回答新问题，不能证明旧操作是否成功。
- **独立时间提醒**。仅在上述前文冲突路径、故障批次前的非系统条数比 `sentHistory.count` 多 1 时，`insertedClockIndex` 从后向前核对最多 16 个候选。只接受不带调用信息、最长 512 字符、由完整 `<system-reminder>` 包围的 `Time sampled while preparing turn …, step …` 时间行，内容为字符串或单个 `text/input_text` 块。去掉一条后须精确匹配原非系统历史整体摘要。旧快照仍需首尾与调用回声，整段核对成功时可用其中所有已核实的 user 消息查目录。候选提示词和上传集合排除这条提醒，分支前缀和附件下标仍按原输入计算。常规复用与工具结算不使用此规则。
- **恢复被拒的定位**。`bridge_recovery_blocked` 在返回历史冲突指引时记录首个未通过的检查、是否缺少新版记录及输入与已发条数。`history_count` 另记预期和实际非系统条数。旧记录的 `legacy_wait/ledger/reply/first/tail/root`（各项均有 `legacy_` 前缀）分别表示等待期、防重表、助手调用回声、首条、末轮和目录未通过。新版记录区分 `invalid_checkpoint`、`timeout_unconfirmed`、`root_mismatch` 和 `batch_mismatch`。另有输入不完整、设备限制、强制工具、分支不可用、`already_attempted` 和 `claim_failed` 等类别。事件不带持久编号、摘要、正文、目录或参数。已有待办、线程探测及上游错误仍走各自的处理分支。
- **前文冲突路径的首次投递**。`recoveryInput` 核对前文冲突的故障批次及对应的新旧快照证据。它保留更早的上下文，去掉故障批次的助手调用、结果、合成工具图片和尾部快照，按原下标选择用户附件。用 `buildPrompt(..., { allowTruncation: false })` 准备完整输入。只读探测仅允许 idle 或 failed。复核锁、磁盘、待办和设备，`claimRecovery` 在原条目写入候选编号摘要 `recoveryAttempt`，与原会话共用文件锁、基线比较及原子替换。失败即停止。随后只调用一次 `createJam`，禁用该次 429、空 400 重试和 minimal 回退，不再调用 `sendMessage`。尚未认领时取消可重新核对。开始创建后即使超时、取消、断流或提交失败也保留标记，不再自动为该批启动第二次恢复。保护范围限于有效映射，跨实例要求共用同机同版持久化快照。
- **阶段 10D 断线重连协议实探定案**：真机探针在 `POST /v1/invocations?wait=0&hold=25000` 挂起期间以同凭据建立第二条设备隧道触发 `4002 displaced`，证实云端会在新连接 `ready` 后约 1 秒发来 `GET /v1/invocations/<id>?wait=0`；但延迟 1.2 秒后再回应该 `GET` 并不能稳定推进 jam（持续 `working` 至 `interruptJam` 取消），且跨进程缓存原始工具结果违反 `InvocationLedger` 仅落盘摘要的隐私红线。因此同进程缓存重连维持现状，跨宿主不接管旧桥，重载时按下述交付证明核对回填。

**宿主重载后的一次性回填恢复**

Magpie 可能在旧宿主输出期间启动新宿主。旧宿主先保存会话，再在 `emitHeldCalls` 写入交付证明，最后才发工具卡片。收到完整回填时，交付记录应已存在，但新宿主启动时的内存快照可能更早。

- Bun 下的 Magpie 插件通过 `http-gateway.mjs` 的 `watchHostInput` 与 `RuntimeLifecycle` 协同：被动监听非终端 stdin 的 `end` 和 `close`（不读数据、不调用 `resume`、不结束进程），触发 `lifecycle.retireHost()` 时仅停止新预热、清空延迟清理定时器并通知 `conversations.retireHost()` 进入排空，绝不提前关闭 `conversationStore`/`device`/`compactionBridge`，确保在途长流和尾部工具交付正常收尾；宿主显式卸载时由幂等 `lifecycle.dispose()` 按序停止监听、中止预热、清空定时器、落盘关闭标记并关闭压缩桥、存储与设备连接。Node 和无可用 stdin 的宿主仍可依靠进程退出判定。
- `retireHost` 设置 `retiring`。网关 fetch 和 `withTurnLease` 分别用 `beginRequest` 记录在途请求和生成器，覆盖取锁前和 SSE 响应返回后的窗口。独立压缩摘要不访问主会话注册表。EOF 前已交付的批次要等在途请求结束，避免拆掉已接收到回填的原桥。EOF 后交付的新批次在流收尾时即可尝试退役，无需等待无关长流。只有已拆除本代句柄的 `offered` 批次才会因 EOF 标记 `hostClosed`。stdin 结束本身不能证明工具状态，退出也不依赖宿主调用 `dispose()`。
- `refreshReturnSnapshot` 在选支、取锁前检查原生回填。带 `previous_response_id` 时，网关在查询引用前执行同一检查，须能从磁盘响应行自己的 `node` 通过 `matchesHead`。同族刷新边界见下文。完整回声、执行者和交付证明命中但旧进程仍存活时，按 25、50、100、200、375、500、500、750 毫秒依次等待，可取消，累计等待预算 2.5 秒。等待不持有会话锁，每次重读目标行，期间只允许补写 `hostClosed`。缺行、未知 PID 和原桥实时回填均不等待。超时后仍须有退出证据，无法确认时维持不可自动重试的 409。
- `host_restart_snapshot` 只记录调用数量 `count` 与结果 `result`。取值为 `refreshed`（已刷新）、`exited`（等待后确认退出且基线已一致）、`live`（仍存活或同一进程）、`conflict`（冷刷新冲突）。这些事件均不代表已消费证明。

1. **原宿主退出。** `markHeldToolsDisposed` 跳过从磁盘加载的条目。对本代带账本的 `offered` 批次，须无人持有会话锁，且 `retireForRestart` 能核对桥代次、核对点、交付集合和全部待办。活跃订阅、追加等待者、其他预留或排队项会阻止标记。`retireDelivery` 只撤销本代执行和响应句柄，保留账本占位。上下文以 `host_restart_pending` 关闭后才标记 `hostClosed`，不经 `failAll` 写成已完成。
2. **新宿主判定。** `isHostRestartedHeld` 要求从磁盘加载的 `persistedHeld` 条目仍为 `heldTool`，核对点有效、未超时、未中断且无 `recoveryAttempt`。须有 `hostClosed` 或不同的 `ownerPid` 已确认退出。`activitySnapshot` 每次重查 `hasPending`、`hasReservation`、`timeoutInterrupting`、`hasOffer`、`hasContext` 和 `hasSession`，六项均无才可认定 `restarted`。空 hub 不能证明工具未执行。
3. **只读预检。** 持有会话锁后，`recoverClosedBatch` 对带 `batchId` 和账本的重载回填检查同一范围、执行者、无头设备、实时通道和响应归属，排除侧聊、无下标文件及强制工具调用。`hostRestartInput` 要求 `offered`、`ownsBatch`、完整非系统前缀与核心摘要、真实原问题、目录与工具选择一致。`classifyLateToolReturn` 核对完整 `replyHash`，包括助手正文及按序的调用编号、名称、参数，再逐项核对唯一且有内容字段的结果。拒绝纯增量片段、合成占位、错号和混批。
4. **准备消费。** `inspectDelivery` 用 §5.9 的交付单核对批次和设备作用域。冷启动可只读已有设备编号，不以重新配对取得旧批次。无设备作用域且无客户端目录时不能确认纯回填。`reuse.hostRestart.state` 在请求内置为 `host_restart_pending`，会话核对点仍是 `offered`。等待后由 `checkRecoverySource`、`checkRestart` 复核租约、原条目、目录、磁盘基线、设备、交付摘要和活动冲突。
5. **一次性消费。** `consumeRestart` 重算本次输入摘要，在账本锁内由 `consumeDelivery` 重读并复核整批，成功后才把请求内状态改为 `completed`。缺证、到期、已消费、错代次、错归属、原 jam 有活动冲突或账本不可用时，停止本次回填并提示 409。不会退到旧版追问路径、复活 pending、重放工具、转发旧结果或推定云端收到。一般取锁超时或原线程仍在运行按 §7.5 处理。

| 输入 | 消费与提交顺序 | 后续行为 |
|---|---|---|
| 纯回填（含被动通知） | `chat.mjs` 先取 `settledHistory`，消费后调用 `commitRestartReturn`。清除 `heldTool` 和回退点，置 `needsProbe`，保存 `toolRecovery.state="interrupted"`、`interrupted={count,hash,attempted:false}` 及确认答复摘要，推进响应节点。 | `historyKind=host_restart_return`，只输出 `RESTART_RETURN_NOTICE` 和 `done`。下一次真实追问按 `resumeInterrupted` 重核完整回填历史及目录，只读探测后认领原线程的一次文字投递。 |
| 回填带真实追问（R + Q） | `recoverQuestion` 只选整批结果之后的真实问题下标（最多 16 条），只读探测原线程为 `idle` 或 `failed`。创建前由 `checkTransition` 复核候选、消费证明，再用 `claimRecovery` 持久化 `recoveryAttempt`。 | 仅把新问题和选定的附件交给隔离线程。首轮 `recoveryTextOnly`，完成后按 `historyKind=recovered` 提交。 |

账本消费与会话快照提交是两次独立写入。若前者成功而后者失败，已消费记录仍然有效，不能再次认领，须先检查实际执行状态。

- **首轮执行限制**。恢复上下文使用空工具表、`toolChoice=none` 及 `recoveryTextOnly`。设备隧道在开场探测、代理和设备直执行前拒绝所有模型/文件/命令工具，仅放行 Capy 云端初始化新线程必需的基础设施握手（`mcp_sync`、`worktree_ensure`、`worktree_list`，`tool-bridge.mjs` 同步放行 `worktree_ensure`/`worktree_list` 给受限的 `runMachineTool`），避免新建隔离恢复分支因无法初始化空 worktree 而在云端挂起。桥接、实时工具事件及协议出口的 JSON 信封均无法交付工具。没有活动上下文时，`isRecoveryJam` 还会拦截已关闭宿主或从磁盘加载的 held 线程、已认领候选、中断及恢复分支的迟到操作。普通文字答复附核实提醒，有输出格式指令时不追加固定尾注。
- **提交和续轮**。收到非空正文与正常完成事件后，`replaceJamIfCurrent` 才提交独立分支与新引用，保留旧映射和旧引用。记录 `historyKind=recovered` 与 `bridge_recovery_committed`，失败记录 `bridge_recovery_failed`。按原始历史写入 `sentCount` 和前缀，分支用 `recoveryRootHash` 核对后续目录，禁用基于该份历史的轮换和回退重建。带旧结果的重复请求不能作为新问题投递。收到答复后再问同样文字可正常续聊。后续工具按当前声明重新授权，仍要求原桥匹配回填。
- `verifyRecoveryRoot` 对带 `recoveryRootHash` 的恢复分支和中断续聊核对目录。此处目录不符，或引用、增量输入完整重播已发历史时，直接返回 400。中断恢复中由 `historyBlockError` 处理的 `root_mismatch` 则为 409。`recoverStaleHeldTool` 仅供持锁者在条目标记 `heldTool` 时调用。存在 pending、隧道预留、订阅、带批次的活动桥或受账本保护的重启批次时不清理。先解除当前映射，再清理桥和原生工具保护。持锁者自身的 `entry.busy` 不代表工具仍在执行。
- `unconfirmedToolResult` 和 `toolHistoryMismatch` 均按 §7.5 返回不可自动重试的 409 `invalid_request`。能在本地判明的失联回填跳过设备连接、线程探测、附件上传、普通投递和线程重建，保留有效映射和引用。入口的登录、模型解析和附件解析仍可能发生。
- 普通 `previous_response_id` 请求需要探测时，在持锁后并行启动只读预取和设备准备。每次逻辑探测共用 6 秒取消信号和最多 3 次 `getJam` 读取，包括预取及等待恢复前的复核。探测关闭底层 429 重试，明确拒绝、额度不足和限流直接返回。网络错误可退避重试，取消打断等待，运行中间隔 200 毫秒。明确缺失才进入 missing 分支。空详情、未知状态、身份不符均不能当成空闲。
- `reuse_busy` 表示本地取锁失败。`reuse_probe` 记录本次探测的 `reads`、`elapsedMs`、`state` 和 `recovered`。读数按应用接口调用统计。状态包含 running、waiting、idle、failed、offline、unknown、missing、rate_limited、denied、timeout、aborted、read_error。两个状态字段中任一 running 或 working 优先于 failed。未引入跨请求缓存。
- `waiting` 只有在 `ask === null`、当前持锁、目标一致、无桥上下文且无 pending 时才允许恢复。预读看到该状态时再读取一次确认，并占用原探测次数。`recoverWaitingThread` 最多中断一次，使用请求取消信号和 5 秒超时，记录 `waiting_auto_interrupt`。成功按 idle 处理，失败保留 waiting。无锁、已取消、等待人工、ask 缺失和过期引用均不会触发自动中断。`idle/done/aborted/cancelled/canceled/interrupted` 与运行状态并存时不会判为空闲。
- `history-digest.mjs` 的 `messageDigestsOf` 为 `system`/`developer` 留常量 `"system"`，`prefixHash` 按原顺序计算，`sentCount` 是原始输入边界。非系统摘要包含角色、可见文本、名称、工具调用的 `id/name/arguments`、结果的 `toolCallId`、布尔 `isError` 和错误 `code/name`。可识别的显式上下文类别和带号图片回声的 `echoId` 也参与核对。分段用户文本中跳过无 `attachmentDigest` 的图片预算占位，忽略内联图片载荷。`reuse_invalid` 只记录原因、失配下标和角色，`msgDigests` 不落盘。
- `previous_response_id` 去重：客户端把全量历史连同 `previous_response_id` 一起发来且首段 `sentCount` 的前缀哈希匹配时，自动只取 `request.messages.slice(sentCount)` 作为 `deltaMessages`。
- 声明会话的历史对账由 `MAGPIE_CAPY_REUSE_ON_COMPACTION` 控制，默认开启。仅对普通全历史请求、元数据一致且前缀失配的情形生效。未命中 §8.4 的短线程切换时，普通对账在探测前后核对 pending，旧线程为 idle/failed 才发送末尾连续 1 至 16 条 user 和历史变化提示。日志沿用 `reuse_compaction_reconciled`，该名称不能证明压缩发生。明确缺失可以新建，运行、等待和未知返回可重试错误。发送失败不提交新前缀。
- `sentHistoryOf` 继续在版本 1 的 `sentHistory` 保存非系统消息的 `count/hash/first`。最后一组连续 user 之前还有非系统消息时，`tailHash` 覆盖该组开头至已发输入末尾。`historyProjectionOf` 另按原始下标产生三组投影，快照只保留计数与 32 位十六进制摘要，不保存逐条列表、路径、正文或媒体载荷。

| 投影 | `sentHistory` 字段 | 参与计算的内容 |
|---|---|---|
| 核心 | `coreCount`、`coreHash`、非空时的 `coreFirst` | 真实问题、助手答复和调用、工具结果，按原顺序计算。带显式调用编号的图片回声保留在核心。文件、远程来源及带 `attachmentDigest` 的媒体另合入去掉消息下标的媒体签名。 |
| 上下文 | `contextCount`、`contextHash` | 系统项、已识别的快照、提醒和无显式调用编号的工具图片回声。签名取 `index/role/kind` 及可用的 `sourceKind/version/replaces/replaced`。 |
| 媒体 | `mediaCount`、`mediaHash` | 工具图片回声标记与媒体块，记录原消息和块下标、角色、类型及可用的调用编号、名称、MIME、附件摘要和来源类别。文件和 URL 另取来源摘要，内联图片重编码时不比较字节。 |

- `normalizedSentHistory` 校验非系统计数和摘要，再按组接收有效扩展字段。核心需 `0 < coreCount <= count` 且有首条摘要，上下文要求 `contextCount + coreCount === sentCount`。旧快照仍可走原前缀核对。`contextHash` 和 `mediaHash` 不要求在上下文换位前后相等，也不能单独授权复用或结算。
- 原始前缀不符时，显式全历史用 `declaredHistory.offset`，引用和增量回填用 `shiftedHistoryOffset`，按非系统摘要定位新增消息的原始下标。仅系统项移位记为 `system_shift`，不为此额外探测。普通显式全历史即使原前缀命中，有核心证据时也要核对 `coreMatches`。可省略上次答复，但若带答复，必须是新增区间的第一条核心消息且匹配 `replyHash`。在答复前插入非系统上下文时可转入下述只读对齐。
- `memoryCount` 仅在识别到运行时记忆时保存。只有一条记忆时，`memoryCoreOffset` 记录它前面的核心条数。若该记忆的前一非系统消息为 user，或其下标已由本轮换位核实，`withoutMemory` 保存排除该条后的非系统摘要，工具失败标记参与计算。`hash`、`prefixHash` 和 `sentCount` 仍包含快照。缺少必要证据时，不能仅凭核心摘要推断旧记忆的位置。
- **选支与只读对齐。** `declaredHistory.select` 优先选最长的严格非系统前缀。可对账且无工具回填时，`projectedBoundary` 用 `coreFirst/coreCount/coreHash` 匹配核心前缀，要求有效的上下文摘要和计数，并核对紧随其后的无工具、无名称答复与 `replyHash`。原有记忆须有可移除证据和唯一位置，多条记忆或缺失对应快照拒绝对齐。没有适用的投影边界时仍可用 `memoryBoundary` 严格核对撤下一条记忆后的前缀和答复。多支命中不能任选，取锁后重新选支。
- **取锁后的决策**。`turn-decision.mjs` 的 `decideTurn` 读取当前条目、请求内历史、作用域匹配结果、回填证据和传入的时刻，不取锁、不写映射、不做网络调用。`prefixOf` 先核对原始前缀、移位和重复输入。普通全历史的动作有 `create/reuse/fork/reject/replace/compact_switch`。连续区间从 `start` 到原输入末尾，含可能被提示词省略的答复回声。换位的 `indexes` 同时限定正文和附件。拒绝返回 `reason`，前缀失配的诊断另存于 `invalid`，不代表必须拒绝。
- `probe` 的 `none` 跳过复用探测，`standard` 沿用普通等待恢复条件，`read_only` 禁止自动中断。普通命中要求 `needsProbe` 或超过 300000 毫秒才探测，对账要探测，记忆换位和编辑分叉只读探测。原桥回填的 `after_return` 等匹配及设备准备后复核，已匹配的回填不探测。只有明确缺失时才按 `missing` 决定是否允许重建。轮换预检独立复用已取得的结论。
- `resume_interrupted` 和 `recover_tools` 仅指定进入原有恢复校验的路径。工具批次、同组分支容量、锁、磁盘、工作目录、待办及设备仍由执行层按各自边界复核。响应引用不经过普通全历史选支，增量和派生历史也不启用记忆换位。
- `changed` 优先处理可核实的投影边界，`memoryTurn` 返回 `kind: "memory_shift"`，投影路径另带 `projected: true`。按原下标检查答复后最多 16 条非系统消息，计入移至答复前的记忆。必须有一个真实问题，可带已识别更新，拒绝额外答复、调用、结果、工具图片回声或压缩摘要。投影路径允许仅上下文变化而没有新记忆，旧的严格换位路径仍需一条新记忆。`indexes` 同时限定文字和附件，先只读探测再投递，缺失不重建。
- 投影对齐只适用于可对账的显式完整输入。`heldTool`、`toolRecovery` 或 `recoveryAttempt` 不得用此路径绕开工具核对。带 `recoveryRootHash` 的条目只允许已选中的隔离子支在严格 `memoryBoundary` 和投影指向同一答复时换位。核心前缀等长改写且仍带原答复时，拒绝借摘要变化切换线程。
- `sentHistoryOf` 收到 `clientRoot` 时保存 `rootHash`（包括空字符串）。`withToolChoice` 为非默认选择附加不可枚举的 `toolChoiceHash` 并由 `sentHistoryOf` 保存，缺省和 `auto` 不附加。两种摘要损坏时标为 `invalid`。普通全历史复用检查已绑定的目录，核心匹配时复核工具选择。`checkMemorySource` 另查分支、目录和选择，旧记录缺目录摘要且本轮有目录时须从答复前已核对的输入验证。换位禁用 `sendMessage` 内层重试，拒绝无法定位的附件、挂起工具、待探测及未结恢复。
- `history_resume_blocked` 新增归属原因 `branch_ambiguous/branch_unverified`，选支前只记录原因及输入条数。对账时分别记录 `memory_missing/memory_prefix/memory_reply`、`memory_no_question/memory_tail/memory_limit`、`memory_root/memory_unavailable`，另有 `snapshot_only/tail_limit`。只用计数和已知角色定位，不输出历史或摘要。
- 换位时本机已有同 jam 的隧道预留则在探测前返回 503。只读探测确认 idle 或 failed 后，`checkMemorySource` 核对锁、磁盘映射、桥接待办和隧道预留。附件上传、流前暂停及可选的广告预检结束后，在注册本轮工具桥和投递前再次核对。映射已变时不投递。原线程在探测或发送时缺失均返回 503，不补传历史附件、不另建线程。兼容模式撤下工具表时仍只续发尾部及本轮必要提示。成功记 `historyKind=memory_shift`，按完整新输入记录前缀，逐项复核回退点，必要时用 `sentHistory.shiftPoint` 保留新边界。存储事务或文件锁不覆盖网络请求，无法保证两个实例同时通过校验后仅有一个发送。
- 对账时若较短输入是已发前缀，或命中 `previousPrefixHash`，返回 400。`ambiguousHistoryChange` 拦截从原首条开始重投的连续 user 块。若只发尾部将跳过用户消息、工具结果或带工具调用的 assistant 消息，必须能用 `tailHash` 核对整段被跳过的非系统历史。允许末尾另带一条与 `replyHash` 一致的 assistant 回声。有核心摘要且无回退点时，若略过的非系统内容全为普通 assistant，只允许一条匹配 `replyHash` 的答复。无法原地接续时再判断能否独立分叉。用户正文中的摘要标签、历史变短和上游用量变化均不授权跳过编辑。
- **声明会话分叉**。版本 1 可选的 `rewindPoints` 最多 16 项，`[]` 表示从完整输入开始。后续前缀匹配且上次可见答复核对无误时，`advanceRewindPoints` 记录至该答复的非系统条数 `count`、整体摘要 `hash` 和下一组首条用户消息摘要 `question`。摘要各 32 位十六进制。已核对的原生工具回填保留既有记录；普通取消或流错误（`keepForError` 且未发生 `bridge.batchSettled`）未推进前缀时同样保留既有 `rewindPoints`，仅整批工具已结算后中断才清空。缺失、损坏、增量、历史整理、未核对的回声不提供新的分叉依据。首个请求内附带的历史不会被倒推为已核对的回合。
- `rewindPointOf` 要求末尾连续 1 至 16 条 user 之前的整段历史与核对点匹配，首条问题变化且非纯快照。还须无回填、无 pending、原映射未标记 held、同组无冲突或已知相同问题，映射及引用容量足够，完整提示词无需裁剪。只读探测确认 idle/failed 后，按当前完整输入从下标 0 准备附件并创建独立线程，`historyKind=rewind`。不向旧线程续发、不中断旧线程、不触发轮换清理。旧版快照、单纯回放或证据不足仍保留原映射并拒绝。
- `replaceJamIfCurrent` 的分叉模式在正常完成或首次交付 held 工具前保存新对象和引用，保留父映射与旧引用。失败回滚，记录 `rewind_failed` 或 `rewind_committed`。新键独立，`forkOf` 为初始会话键的摘要。`keyForDeclared` 按最长非系统前缀选支并在取锁后复核，也允许分支自身的已验证回合再次分叉。多支并存且无法判定归属时拒绝。分支或已记录核心摘要及答复的普通显式完整会话重复提交相同输入时，`prefixOf` 拒绝 `repeated_input`。分支跟随原 TTL 和容量限制。对于同 `declaredScope` 下的全新首轮提问（无 `assistant`/`tool` 历史且不命中精确 `previous_prefix`）或已退出前代宿主留下的死 `heldTool` 会话在完整历史答复后的无回填分支，允许经 `fresh_branch` / 安全 `rewind` 创建独立分支（死桥历史过滤旧工具调用与结果防重放）；`memory_shift` 通过可选 `sentHistory.shiftPoint` 重新核验本轮回退边界，避免盲目清空回退能力。
- `declaredHistory` 只把无工具回填、无 `assistant`/`tool` 历史且不含压缩摘要/图片回声的全 `user` 请求识别为首轮，并用 `openingPromptDigestOf` 与 `isDistinctOpening` 严格区分真实首轮指纹（跳过已识别的快照和更新，单个真实问题直接取摘要，有上下文帧时可合算最多 16 个真实 user 块，裸多条 user 仍走历史整理）。对无 `heldTool` 但停在 `toolRecovery`、`recoveryAttempt` 或 `recoveryRootHash` 的静默条目，只有首轮指纹严格不同、没有 `previousPrefix`、精确截断或 assistant/tool 历史时才允许 `fresh_branch`。同首轮重试、截断、改写、增量、派生请求和工具回填仍进入原恢复或拒绝路径。`select` 在候选全部满足首轮条件时优先选择没有这些恢复标记且没有 `heldTool` 的空闲条目。
- `decideTurn` 在 `requiresInterruptedCheck` 之前只对同作用域、非增量、非派生、非工具回填的严格不同首轮尝试 `fresh_branch`，并返回 `action: "fork"` 与完整失配分类。`turn-reuse.mjs` 的 `availableFor(plan)` 对每个同族候选独立复核 `heldTool`、pending、reservation、上下文和 session。只有 `fresh_branch` 且 `isDistinctOpening` 成立时，静默恢复标记才可以让该候选作为独立分支来源。原桥、在途工具和历史证据保护继续优先。
- `isContextOnly` 在复用探测和轮换前检查本轮增量，覆盖派生会话与 Responses 增量。失配尾部由 `declaredHistory.changed` 核对。只有快照或缺少真实问题的 `snapshot_only`、`memory_no_question` 返回 400。无法确定尾部边界的 `tail_limit`、`memory_limit`、`memory_tail` 等按 §7.5 返回 409。
- 普通增量通过 `POST /app/orgs/{orgId}/jams/{jamId}/message` 投递，载荷见 §9。去掉开头的纯文本答复回声后，连续 user 消息以空行合并，混合消息由 `buildDeltaPrompt` 整理。旧信封模式下工具提示词变化时追加新指令，从带工具切到无工具时 Chat Completions 可新建线程，Responses 增量模式追加「本轮没有提供工具」说明。带附件时同时发送上传后的 `files`。成功后更新完整输入的 `sentCount` 与前缀哈希，投递后失败或取消保留映射并标记 `needsProbe`（首次失败时绑定 `sentCount = messages.length - 1` 与前缀哈希）。仅 `prefixOf` 放行的 `repeated` 才取最后一条消息。主轨纯回填不调用 `sendMessage`，带追问时按 §5.9 另行投递。
- 普通续聊时，`sendMessage` 确认原线程缺失才丢弃映射。普通 Chat Completions 回退新建线程，`previous_response_id`/`conversation` 返回 400 并提示重发完整对话历史。记忆快照换位和前述工具恢复各自保留原线程保护。线程忙或等待时返回 503 且保留映射，线程 `failed` 复用同一线程重试。复用线程的实时流在产出前失败时不回退公共 SSE。
**按账户持久化与旧快照迁移**

- `index.mjs` 仅在 `MAGPIE_CAPY_THREAD_REUSE` 和 `MAGPIE_CAPY_THREAD_PERSIST` 均启用时调用 `createConversationStore`。关闭持久化时仅保留内存映射。释放插件时先执行 `markHeldToolsDisposed()`，再关闭会话存储。
- `store-factory.mjs` 的 `resolveStoreBackend` 接受 `auto`、`sqlite`、`file`，忽略大小写和首尾空白。未设置或未知值按 `auto`。Bun 默认 SQLite。Node 仅在有内置驱动且版本为 24.15 及以上的 24.x、25.7 及以上的 25.x 或 26+ 时自动使用 SQLite。Node 22 / 23 等实验版本默认用文件，显式选 `sqlite` 时可能输出 `ExperimentalWarning`。SQLite 初始化失败只发一次固定告警并返回文件后端，运行期提交失败不会切换后端。
- 文件和 SQLite 均沿用版本 1。条目可带 `revision`、`nodeId`、`ownerHash`、`conversationHash`，响应行在原有 `responseId`、`entryKey`、`lastUsed` 之外可带 `node`。加载和 `refreshColdFamily` 只读响应行自带的节点证据，不从可变条目补齐。旧引用缺证时只可定位，需去掉引用并携带完整历史重新核对。新交付不会给旧引用授予权限。
- `ConversationRegistry.savedAccounts` 记录本实例上次成功读写的基线，`loadedRows` 区分旧记录缺省字段和本机修改。普通显式会话只在取锁前允许 `matchesDisk` 经 `refreshColdFamily` 刷新已退役宿主的有效交付。持锁后和写入守卫只比较基线，不能刷新。
- 文件和 SQLite 的原生回填共用 `refreshForReturn`。先按会话族、派生范围或响应引用及整批调用摘要唯一定位版本 1 的 `offered` 行。仅在 `hostRestartInput` 和 `inspectDelivery` 预检通过、旧桥安全退役或异进程已退出时，才允许 `refreshColdFamily` 纳入这一行及随行新增的引用。同族有租约、原桥活动、未提交修改、其他变更行、引用删除或改绑，或条目损坏、代次倒退、容量不足时保留原基线。等待后要重查，已加载的交付若在本机被修改也不能认领。刷新不创建句柄、不消耗交付证明，持锁后仍执行上述完整恢复流程。
- **共享 `snapshot-reconciler.mjs`**：两个后端的 `commit(accountKey, base, next, guard, max)` 都调用同一 `reconcileSnapshot(base, next, disk, guard, max)`。先重读当前账户、核对 `guard`，只按 `key`（条目）和 `responseId`（响应）应用相对 `base` 的本地差异；修改引用须核对新旧目标行，改变 jam、代次或删除条目须核对原引用集合。未改动的旧行不会复活，合并后任一集合超限、引用失去目标、行冲突或基线不一致都抛错并拒绝整笔提交。文件后端再写整份快照，SQLite 只写入返回的 `changes`（增删改行，更新保留 `seq`）。`validSnapshot`、`indexBy`、`matchesSnapshot` 与 `planSnapshotEvictions` 也由该模块共享。
- **原子 `commitTurn` 与 `#commitBinding`**：`ConversationRegistry` 的新建、原地复用、轮换、分叉、中断恢复和响应绑定都收敛到私有 `#commitBinding`。候选先复制条目/响应映射并调用 `planSnapshotEvictions` 预裁容量，再通过 `persistAccount` 执行一次 `store.commit`（同一份 `base`/`next` 同时包含条目和响应引用）；关键提交（新建、`responseId`、`strict`、工具交付/恢复、轮换/分叉或条目 `heldTool`/`toolRecovery` 变化）遇拒写、冲突或异常时，内存条目、响应、代次、租约、`savedAccounts` 基线和淘汰通知均不变化，成功后只发布一次；普通非严格进度在拒写时可按原基线稍后重存，但不推进持久化基线。`commitTurn({ key, entry, patch, advance, responseId, strict, create })` 是无会话键首轮与已有会话统一的入口，`bind`/`bindIfCurrent`/`bindResponse`/`replaceJamIfCurrent`/`commitInterruptedTurn` 复用同一事务边界；`entrySections(entry)` 只读分组视图不改变扁平条目和版本 1 字段白名单。
- `persistAccount` 只在提交成功后更新 `savedAccounts` 并清理 `loadedRows`，显式返回 `false` 的存储适配器与抛错同等处理。失败告警并返回 `false`，`persistAccounts` 继续处理其余账号。存储层 `commit` 拒写或冲突时保留旧租约，可由原持锁者重试。事务和文件锁均不跨网络请求，无法保证两个宿主只投递一次。

**SQLite WAL 后端**

- `sqlite-adapter.mjs` 的 `detectSqliteRuntime` 只探测能力，`openSqliteDatabase` 打开时才经 `createRequire` 加载 `bun:sqlite` 的 `Database`，或经 `process.getBuiltinModule` 加载 `node:sqlite` 的 `DatabaseSync`。统一同步接口为 `exec/get/all/run/transaction/close`。仅向上层传递固定的驱动错误消息。
- 数据库为 `stateDir/conversations.sqlite`。目录按 0700 创建，非 Windows 主文件设为 0600。打开时设置 `busy_timeout=5000` 毫秒、`journal_mode=WAL`、`synchronous=NORMAL`、`temp_store=MEMORY`。并发首开时若日志切换直接返回 `SQLITE_BUSY`，只在超时预算内重试该 PRAGMA，并核实实际日志模式。业务事务不自动重放。
- `conversation_accounts(account_key, version)` 标记已导入或写入的账户。`conversation_rows(seq, account_key, kind, row_key, payload)` 按账户、类别和行键唯一，`kind` 为 `entries` 或 `responses`。`payload` 是单行 JSON，沿用版本 1 快照字段。读取用一次左连接，按 `seq` 还原插入顺序。已存在账户的普通读取无需申请写事务。
- `SqliteConversationStore.commit` 以 `BEGIN IMMEDIATE` 先取得写锁，再读、调用共享 `reconcileSnapshot` 校验/合并并写入变化行。更新时保留 `seq`，成功 `COMMIT`，异常 `ROLLBACK`。该后端不创建会话 `.lock`，也不靠 `renameSync` 替换整份快照，与文件后端共享同一合并与容量语义（回归见 `tests/m15-commit-contract.test.mjs`）。调用防重表仍独立使用文件锁（§5.9）。
- `loadAll()` 扫描 `threads-*.json`，跳过已有账户对应的文件，检查版本、账户、数组结构和规范文件名。`readAccount()` 和首次 `commit()` 也可按账户导入。导入前在写事务内复核账户，已存在时以数据库为准。空账户保留标记，避免重启后复活旧数据。损坏的账户在批量加载时单独告警跳过。旧文件保持原样，两种后端不双写，切回文件模式看不到仅提交到 SQLite 的进度。

**文件后端**

- `FileConversationStore` 使用 `stateDir/threads-<safeName(accountKey)>-<sha256(accountKey) 前 8 位>.json`，格式版本为 1。每个账户使用同目录独立的 `.lock`，通过 `StateFileLock` 取得独占锁。快照临时文件独占创建，写前复核锁标记，空快照在锁内删除。异常只清理本次暂存文件。
- Windows 上，目标文件的读句柄可能让 `renameSync` 返回 `EPERM`。外部 `readAccount` 和 `loadAll` 通过 `yieldToWriter` 在打开文件前检查对应账户的写锁。存在写锁时依次让行 1、2、4、8、16 ms，锁消失即结束，单调时钟的 64 ms 窗口耗尽后不再安排等待。即使锁一直存在，读者仍读取并验证磁盘快照，不接管锁或返回缓存值。其他平台直接读取。持锁的 `commit` 用 `#readSnapshot` 直接读取基线和重试前的快照，避免等待自己的锁。
- `conversation-store.mjs` 的 `replaceSnapshot` 在同目录临时文件关闭后执行 `renameSync`，始终持有同一代锁，不预删目标。仅 Windows 的 `EPERM`、`EBUSY`、`EACCES` 触发同步退避，依次等待 1、2、4、8、16 ms，最多重试 5 次。从首次可重试失败起以单调时钟控制 64 ms 重试窗口，已开始的系统调用不受此时限中断。
- 每次替换前及退避前后都用 `lock.owns(owner)` 确认锁归属。退避后重读账号快照，与本次锁内首次读取的完整快照深比较。丢锁、快照变化、损坏或逻辑冲突均停止写回。`SnapshotIOError` 仅保留固定操作名和过滤后的系统错误码，不携带原异常或路径，与逻辑冲突分开报告。
- 读者检查后仍可能出现新写者，外部程序也可能持有句柄，因此写者仍按原窗口重试。持续占用时保留原文件并报告替换失败。`tests/capy-conversation-store.test.mjs` 直接构造文件后端，两个进程各写 80 个键，独立读者逐次检查条目数量不回退、键唯一、内容完整与响应一一对应，最后核对全部 160 个键和目录清理。该用例在两种 `MAGPIE_CAPY_STORE` 设置下都会执行。

**容量与清理**

- 容量默认 TTL 6 小时，最多 256 条。淘汰和轮换回调延迟 15 秒清理，heldTool 或 needsProbe 直接跳过。`cleanupOwnedJam` 复核当前会话的组织、账号和对象身份，确认线程编号匹配、明确终止或空闲且 ask 为 null，删除前再查引用、挂起调用、桥上下文及订阅。缺失信息时保留线程。

**候选线程的提交和回滚**

- `thread-transition.mjs` 的 `beginThreadTransition` 捕获原线程、输入证据和本轮响应 ID。`finalizeThread` 把完成状态、答复和待交付批次交给 `finish`。只有正文正常完成或首次可交付的 held 工具才能提交。失败、取消、放弃或提前关闭走 `fail`。同一候选最多收尾一次，持久化成功后在解锁前登记新工具归属。
- `rotated` 替换原键、更新代次与冷却、移除旧引用。`rewind` 提交前再次执行 `canFork`，保留编辑点之前的核对点并记录新问题。`recovered` 要求候选与父条目的创建占位吻合，首轮禁止交付工具。`rewind` 和 `fresh_branch` 的绑定补丁在 `result` 之前清除父条目的 `recoveryRootHash`、`recoveryAttempt` 和 `hostClosed`，同时保留新结果自己的 `heldTool` 与 `toolRecovery`。独立分支保留父条目和原引用，恢复分支不继承已尝试标记或完整轮换依据。
- 创建前和收到候选后检查本机已知的线程归属。`ConversationRegistry.replaceJamIfCurrent` 在修改映射前再次核对线程编号和引用。分支不能复用已有响应 ID，轮换仅兼容原映射自身传入同一 ID。实际 Responses 入口逐次分配新 ID。保存失败恢复原映射及引用，已占用的线程不作为失败候选排队清理。此处的归属检查基于当前实例，落盘时在 SQLite 写事务或文件锁内核对基线，不保证跨宿主网络请求互斥。

### 8.1 可选线程轮换

- 默认关闭。正数 `MAGPIE_CAPY_CONTEXT_ROTATE_TOKENS` 独立启用并优先于其他配置。`MAGPIE_CAPY_CONTEXT_ROTATE=1` 时优先用 `compactAtTokens`，缺失才用窗口乘 `MAGPIE_CAPY_CONTEXT_ROTATE_RATIO`（默认 0.95）。成功后冷却 `MAGPIE_CAPY_CONTEXT_ROTATE_COOLDOWN_MS`，默认 60 秒。仅配置预警不会启动轮换。
- 未配置预警、绝对轮换值或轮换开关时跳过预检。单设轮换比例不启用预检。预警绝对值优先于窗口乘预警比例，比例默认 0.8。仅预警时，达到预警值即可记录 `context_usage_warning`，无需窗口或轮换阈值。轮换开启时达到轮换值转由轮换路径记录。窗口比例按乘积向下取整。
- 成功切换后保存 `rotationAwaitingLow: true` 和 `lastRotationAt`。同一高位区间内先按 `cooldown` 推迟，冷却到期仍按 `awaiting_low` 推迟。后续具备重建条件的预检读到低于当前阈值的有效占用时解除，下一次达到阈值仍须满足冷却。缺失值与终态补读不能解除保护。
- `prepareRotation` 要求非空已发前缀、原始前缀哈希匹配、上轮 assistant 回声紧跟其后且最后一条是 user。`replyDigest` 对清洗 `message_user` 后的正文及工具 ID、名称、参数计算 `replyHash`，不包含推理。回声不符、已知增量或缺口、附件、重复输入、整理或失败后，`rotationHistoryComplete` 不再视为真。旧快照缺少标记或回复摘要时也会推迟。`buildPrompt` 轮换时禁止裁剪，返回 null 就继续原线程。
- 挂起工具或 held 标记阻止轮换。用量和状态读取后重新核对锁与挂起调用。同一请求已探测过则复用结论，仅为轮换执行的探测不会中断等待。只接受 idle 或 failed。其他状态推迟并返回可重试错误，不创建也不发送。日志 `jam_rotation_deferred` 只写线程、固定原因及可用的用量、阈值或状态，`jam_rotation_start` 只写旧线程和数值。
- 新线程要收到正文和显式完成事件，或在首次交付 held 工具前完成绑定。后者先关闭当前订阅，保留 pending，下一轮可立即订阅并结算。`replaceJamIfCurrent` 复核当前条目，使用新对象和新代次，在同一快照中移除旧响应引用并绑定本轮响应。保存失败恢复原条目和引用。成功回调记录 `jam_rotation_committed`，注销旧桥并排队清理旧线程。
- 创建前异常、非设备线程、取消、首轮错误、提前断流、绑定失败或旧映射换主均不提交新线程。失败回调记录一次 `jam_rotation_failed`，只有已知的新线程才进入延迟清理。不会重发原问题或回退公共流。已经流出的部分文字无法撤回。普通线程同样禁止将纯推理当成正文，见 §6。

### 8.2 DSH 压缩协议离线回放

安装 DSH 0.4.0-rc.1 时可用 `node scripts/check-dsh-compaction.mjs "<DSH 安装目录>/resources/app/dsh"`。本机验证使用随附的 pi-ai 1.11.0。脚本加载 `BasicCompactionEngine`、`PiAiAdapter`、pi-ai 的模型集合及 Chat Completions 实现。会话、模型配置、计量和回复均为合成数据。SDK 生成 HTTP 请求后由内存 `fetch` 接收，以插件的 `encodeChatStream` 返回 SSE。没有启动 DSH 宿主、访问真实 Magpie 网关或调用 Capy。无需安装 DSH 的回归可运行 `node --test --test-name-pattern="双端压缩" tests/dsh-compaction*.test.mjs tests/capy-conversation.test.mjs tests/capy-responses-route.test.mjs`。

| 观察位置 | 已验证内容 | 证据边界 |
|---|---|---|
| DSH 生成摘要 | 手动 `compactNow` 和自动 `compactIfNeeded(..., "pressure", ...)` 都向模型传原会话标识和 `purpose=compaction`。可选用独立摘要模型。 | `llm-pi-ai/request-headers` 的上下文含 provider、model、baseURL、sessionId、purpose，没有压缩事务编号或提交结果。 |
| pi-ai HTTP 出口 | 合成的普通兼容端点未开启会话亲和或提示缓存键。默认回放没有插件可识别的会话标识和用途头。实验钩子显式设置 `x-session-id`，只给摘要请求加 `x-deepseek-harness-compact`，SDK 能带出这两项。 | 不代表用户的配置或网关透传。两组均未检出 `compactionId`。把检查点的来源改为普通 user 并保持内容不变，序列化后的请求体和所检查的路由字段完全相同。 |
| 插件解析 | 用 `conversationOf`、`parseChatRequest` 和 `conversationKeyOf` 对照。相同模型和首问的摘要可能与主请求同键。无显式标识时，替换后的首问变化可能使派生键改变。 | 保留或移除用途头不改变现有会话键。键相同不能证明使用了同一分支。多分支且归属不明时，两协议的 JSON、SSE 均保持拒绝，原分支可继续。 |

`scripts/experiments/dsh-compaction/evidence.mjs` 只供离线验证。`observeSummary` 在生成摘要前保留内存中的原始节点和本次调用，核对同一会话的 `compaction/start`、`compaction/summary`、`user/message` 和 `compaction/end`。核对事务编号、模型、输出、`shadowedRange`、`shadowedSeqs`、`surfaceOp`、`sourceEventSeqs` 和 `source.kind=compact-checkpoint`。从模型流的 `block-end` 收集输出，见到 `finish.reason.kind=stop` 才交给核对逻辑。手动保存失败和压力复测失败时，历史都可能已经缩短，结束事件也可能没有错误。

回放的 `localBranch` 使用测试进程直接取得的引擎结果作对照。`observer` 由 `createCommitProbe` 独立核对，不接收这个对照结果或外部覆盖计数。43 组回放包括 13 组单次对照、2 组连续压缩、8 组候选失败后续聊和 20 组 AgentLoop 失败轮次对照，分别使用以下入口。

| 入口 | 如何判断提交 | 不能确认的情况 |
|---|---|---|
| `manual` | 在合成命令表上调用本机 `CommandRuntime.execute` 和 `dsh-command-compact`。限定用户发起的 `command/run`、连续的四个压缩相关事件和 `command/done`。起止事件的 `turn` 都为 null，四处 `sourceCommandId` 与命令编号一致，完成状态为 success 且 `sourceEventSeq` 指向摘要事件。 | 保存失败、取消、截断、来源缺失、完成事件重复或错序。空历史可返回 success，但没有摘要来源，未调用模型。 |
| `pressure` | 由现有 `agent/pre-step` 处理器自动触发。脚本截取引擎 Promise 作对照。 | 当前版本普通同模型压力处理在成功和复测失败后均继续 `next()`。公开的 `compaction/summary-error` 用于失败恢复，未找到供旁观者获取最终成功结果的事件。观察者均返回 `not_completed`。 |
| `owned-pressure` | 合成实例不注册内置自动处理器，独立调用方直接等待 `compactIfNeeded(agent, "pressure", signal)`。同一会话对象同一时刻只允许一个调用，返回结果与原事务及所在轮次一致才核对下轮。 | 无返回值、复测失败、取消、重复在途。此对照未覆盖模型切换与溢出恢复，不能与内置处理器叠加。 |

每个摘要开始事件只登记一次，核对成功或失败后即失效。两次请求分别绑定本进程持有的调用对象。摘要可以用独立模型，按主模型重算其会话键，分别核对传输模型、会话、用途、两次消息投影及原分支。对象引用只存在于回放进程，经过 HTTP 不会随请求到达插件。相同正文、用途头或客户端填写的元数据都不能替代这一关联。

**跨进程核对。** `ipc: true` 表示合成回放通过 `scripts/experiments/dsh-compaction/relay.mjs` 独占的 Node 子进程通道登记了摘要。子进程运行 `scripts/experiments/dsh-compaction/inbox.mjs`，没有监听端口。信任前提是父进程既能观察 DSH 提交，又能在原调用中取得 SDK 请求。两端都用 `parseChatRequest`、`conversationOf` 和 `conversationKeyOf` 解析。SDK 请求头只保留 `user-agent`、`originator`、`x-session-id` 和实验用途头。无实验头组留在进程内，空历史组没有模型调用。

| IPC 操作 | 核对和生命周期 |
|---|---|
| `seed` | 用原轮 SDK 请求及完整停止的模拟流答复在子进程内建立分支基线。父进程只附原映射键及代次。子进程按实际会话键分组，用自己的注册表维护分支、代次、前缀和答复。重建同一分支会换代。 |
| `open` | 父进程先核对摘要的调用引用、会话、用途、模型、主作用域和消息。子进程复核路由、分支及父进程代次，保留原映射快照并返回一次性编号。同一作用域只保留一项，全通道最多 16 项。有效期 30 秒，按单调时间在收帧时清理。 |
| `finish` / `cancel` | 父进程在实际追问的 SDK 出口核对提交、投影和原分支。仅成功时由 `createCommitProbe` 回调提供覆盖和保留数量。子进程先消费编号，再用自己的原映射、两次请求和预期追问独立核对。未确认提交则撤销。操作、编号和计数均来自父进程通道，不从 HTTP 元数据提取。 |

单帧应答超时（默认 5 秒）或通道断开时，未决调用全部结束，不重连或重发。进程重启后旧编号无效。13 组单次对照中 10 组登记了跨进程摘要，2 组手动和 1 组独立压力成功核对。其余 7 组因提交证据不足或出错撤销。默认压力处理器仍无独立成功信号。

每次只核对一次无省略的纯文本替换。核对新节点序列、保留尾部和实际下轮输入后，`previousTurn` 将摘要请求覆盖的历史与下轮保留的旧消息按原序合并，核对原分支、代次、已发前缀和答复。手动压缩也覆盖提交后才追加问题的情况。子进程与 `localBranch` 只读核对原映射。只有父进程的合成实例尝试切换。

**隔离摘要与候选线程。** `scripts/experiments/dsh-compaction/trial.mjs` 的 `createReplayClient` 让原轮和切换后的追问经过 `ChatUseCase`，用内存设备、应用和实时流记录创建、探测和发送。摘要和候选首轮分别由专用模拟回调提供。脚本未接入插件入口或真实网络。

1. `open` 登记成功后，只把本次模型名和独立复制的文本消息交给 `summarize`。生成期间不持有原锁，主线程可以继续。必须在 SDK 收到完整停止的正文，且与生成结果、检查点及提交证据一致。生成失败、取消、通道失联、默认压力结果不明和同文来源对照均不创建候选。对照组为读完 SDK 流而返回的固定内容不会投递到模拟主线程。
2. 只有父子进程都核对成功时才进入 `runShortCandidate`。用相同的角色标签和末问比较两次 `buildPrompt`，禁用裁剪，任一超限或输入没有缩短即停止。加锁后、只读探测后、创建后及提交前核对原分支、代次、输入与答复、磁盘、待办、隧道预留、新响应编号、DSH 节点与下轮输入。首次要求原轮具备完整历史，短线程再次压缩另按下文核对。探测须返回原线程编号，状态限 `idle` 或 `failed`。生成、探测、创建和读取首轮各自默认等待上限 5 秒，迟到结果不再触发提交。
3. 复用 `beginThreadTransition` 的 `rotated` 原键替换语义，不读取或开启阈值轮换。模拟新设备线程须返回申请的编号。完整非空正文并显式 `stop`，或首批通过 `ToolBridgeHub.callsForDelivery` 的新工具，才允许 `replaceJamIfCurrent` 一次保存新映射和引用，再交付。旧响应引用失效。快照写入失败、创建结果不明、断流等保留原映射与旧引用，不自动重试。工具对照组由夹具单独声明新工具并经原工具桥回填。SDK 传输组仍拒绝带工具的请求。

各组分别使用独立临时目录。13 组单次对照中，有原轮的 12 组在 `simulation` 记录独立摘要次数、原线程追加数、候选创建数、占位文件数（`attempts`）和后续追问次数，并从版本 1 快照重载核对引用。10 组各隔离生成 1 次，原线程均追加 0 次。2 组手动和 1 组独立压力分别占位 1 次、创建 1 次、向短线程追问 1 次。手动两组提示词从 108642 缩至 800 字符，独立压力组保留最近一轮，缩至 11367 字符。模拟创建收到的完整输入与核验后的 SDK 投影构建结果一致，系统约束、保留事实与新问题各一次，旧首段消失。文本块序列化长度除以四逐条上取整的估算分别从 27177 降至 218、2860。引用预算仅用于覆盖不同形状。上述数字不能代表 Capy 实际占用。

**创建防重仅用于离线回放。** 同一通道重复调用 `finish` 返回 `consumed`。另一通道必须独立经过原轮、摘要、检查点及原支核对。父进程的 `createCommitProbe` 在全部吻合后计算事务摘要，包含压缩编号、命令来源、事件序号、覆盖序列、替换代次、节点及下轮角色和文本投影。该摘要不来自 HTTP，不转发到子进程。摘要生成本身不跨实例去重。

`creationGuard` 将账号、组织、主模型、目标、会话作用域、原分支键、持久代次、原 jam、已发条数、前缀和答复一起计算为固定长度摘要。同一原支在这个位置只能尝试一次。换响应编号或新开通道不能绕过占位。内存夹具使用 `WeakMap`，仅对当前条目有效。文件夹具在同机共享临时目录中使用 `trial-<原支摘要>.attempt`，内容仅为 32 个十六进制字符的事务摘要。沿用原版会话文件，不增加快照字段。

| 阶段 | 判定和退出 |
|---|---|
| 原线程探测前 | 检查磁盘原支、代次、前缀、答复及新响应编号。旧快照缺持久代次时不采用加载时补出的本机编号。已存在相同事务返回 `attempted`，同位置的不同事务返回 `conflict`，不再探测。占位不完整或读写失败返回 `reservation`。 |
| 探测通过后 | 再查占位，用 `wx` 独占创建，写入、同步并关闭文件后再复核原支和取消信号。快照文件锁不跨模型等待。已知没有进入创建回调时仅由创建占位的一方撤销。撤销失败时保留保护。 |
| 已进入创建回调 | 取消、超时、断流、进程退出和绑定失败均保留占位。成功也保留到测试目录清理，之后的新代次独立判断。原引用只在成功绑定时失效。候选工具仍由原桥交付、结算，其他实例不能接管。普通追问走原有会话逻辑。 |

两个文件没有原子提交关系。占位可能早于实际投递，例如刚写完就退出，此时宁可停止也不自动重发。占位只限制共用同一目录并遵守本协议的合成实例，不保证上游接收、真实宿主幂等或跨机器防重。无定时回收，也不从旧快照重建丢失的占位。生产插件不读写该文件。

**短线程再次压缩。** 首次切换在 `beginThreadTransition` 传入 `historyComplete: false`。普通追问和重载后 `rotationHistoryComplete` 仍为假。仅文件回放通过 `scripts/experiments/dsh-compaction/history.mjs` 单独核对已提交的短历史，通用轮换条件不变。

1. 父进程在摘要开始和提交时分别用 `captureSurface` 记录节点顺序、替换代次和消息投影。检查点还核对原命令、摘要、替换关系和结束事件。等待 IPC、探测和创建期间复核旧节点与新输入。响应正文完整且成功绑定后，`recordCheckpoint` 才在临时目录写入 `trial-<边界摘要>.proof`。首轮工具不建立这条记录。
2. `recordFollowUp` 仅接受合成客户端的 `matched` 普通续聊。须无工具表、向原线程只发一次新问题，返回一段正文和正常停止。用上轮输入及答复回声核对上一份记录，再将相同的检查点依据关联到新输入和答复。记录只含首次短输入条数、检查点和边界的摘要、最多 256 个已失效引用的摘要。摘要覆盖会话作用域、分支、线程、持久代次、输入、答复和有效引用集合。按边界独占写入，读取限 10 KiB。与会话文件分别提交，记录缺失或损坏只阻止后续切换，不能回滚已交付的答复。
3. 两端各自核对本次替换。`verifiedHistory` 还要求原检查点唯一、来源不变、事务编号不同，至少新增一个有完整答复的普通回合。核对上一轮前缀、原答复、内存与磁盘引用，禁止把已失效的响应编号改指新线程。无新回合返回 `no_turn`，检查点不符返回 `checkpoint`，无法核实记录返回 `history_record`，缺上轮边界返回 `previous_prefix`，复用旧编号返回 `retired_response`。保持原创建占位和回滚规则。

两组 `repeat` 对照在首次切换后分别通过 SDK 追问两次，重载会话注册表并用最后一轮重新建立子进程基线。第二次均独立摘要、探测、创建各 1 次，随后向第二条短线程追问 1 次。旧长段均消失，系统约束、保留事实与末问各一次。下表只计第二次压缩，保留数包含未答问题。工具历史、附件和真实 Capy 计量未覆盖。

| 入口 | 覆盖 / 保留节点 | DSH 合成估算 | 模拟创建提示词字符数 |
|---|---|---|---|
| 手动命令 | 7 / 1 | 25403 → 219 | 101519 → 803 |
| 独立压力入口，另用摘要模型 | 7 / 3 | 28045 → 2289 | 112086 → 9080 |

**候选失败后只带短历史续聊。** `afterFailure` 保留 DSH 已替换的节点，用同一个 SDK 取得重试与追加问题的输入。手动组在压缩结束后才提问，独立压力组保留最近一轮及未答问题。每组分别模拟原线程仍在运行而未创建、创建结果丢失、首轮缺少停止事件和绑定保存失败。原线程探测各 1 次，候选创建分别为 0、1、1、1 次，成功切换、原线程追加均为 0。旧引用仍归原线程。取 SDK 投影时返回的固定 SSE 不会作为成功答复写入历史。

先在独立的版本 1 快照上用 `ChatUseCase` 做普通全历史对照。各组只有原支，`keyForDeclared` 能选中它。以下每格的次数均按一次请求计算，候选失败原因不改变对照结果。

| 输入 | 手动，检查点后没有保留问答 | 独立压力，保留一轮问答 |
|---|---|---|
| 原问题重试 | `reconciled`，探测、发送和绑定新响应引用各 1 次，检查点及原问题一起发送 | `no_rewind_points`，探测前拒绝 |
| 追加一个用户节点 | `reconciled`，探测、发送和绑定各 1 次，还会带上检查点和原问题 | `no_rewind_points`，探测前拒绝 |
| 压缩前最后一次完整输入、答复及新增问题 | `matched`，无探测，只发送新增问题并绑定 1 次 | 同左 |

以下为引入 P1 前的对账对照（现行自动切换见 §8.4）。手动组从检查点开始全是连续 user，`declaredHistory.changed` 的尾部包含检查点。去掉 system 后，`ambiguousHistoryChange` 的已跳过区为空且首条摘要不同，因此允许原地对账。压力组跳过区含检查点，无法与已发尾部和答复一起对上，也无回退点。两种普通行为均不能判断候选投递状态。该对照没有改动生产判据。

仅合成实例的原观察者可调用 `resume`。父子两端完成提交和原支核对后，`runShortCandidate` 在原线程探测前准备分支与短历史依据。仅当探测到原线程运行中而尚未创建，或本次已进入创建回调却未成功切换时，原观察者才保留续聊入口。命中其他实例的创建占位、原通道失联、旧来源变化或存在工具表均不能取得或使用这一入口。没有新增 HTTP 头、IPC 操作或快照字段。

1. `scripts/experiments/dsh-compaction/resume.mjs` 的 `prepareResumption` 要求原父进程、同一会话对象、新的调用对象及对应 SDK 投影。可以重载注册表。重新核对模型、会话、替换代次、检查点来源、保留区、系统约束和原问题。上述 8 组不经 AgentLoop 的直接调用只接受完全相同的短历史或紧随其后的一个独立用户追加事件。追加不能带旧来源序号，不能有工具、附件或省略。等待期间重复检查调用、节点和消息。无需重新读被替换的长段。
2. 已进入创建的 6 组重试均为 `unconfirmed`，新增探测、创建和发送均为 0。确认尚未创建的 2 组由独立重试发送原问题。追加时只取新增用户节点，不向原线程投递检查点或未答问题，返回 `skipped: true`。在会话锁内复核磁盘、同组映射、代次、引用、待办及占位，只接受原编号和空闲状态。未创建时与候选竞争同一 `.attempt`，已创建时须保有本次占位。进入发送后即消耗本次资格，发送、断流或绑定失败均不重发。
3. 恢复回调只收原线程编号和单条文本。只有一段非空正文及显式 stop 才由 `bindAnswer` 同次保存短输入边界、答复和新引用。旧引用、线程和代次不变。完整性标记为假，不为本次恢复写入再次压缩的证明。8 组恢复各探测、发送、保存 1 次，再重载后普通追问各发送 1 次。新建线程、工具交付及结算均为 0。另有独立测试覆盖第二次压缩失败、竞争、迟到、改写和待办。

**失败轮次与下一请求。** `scripts/experiments/dsh-compaction/loop.mjs` 在内存 Cordis 上挂载本机 `AgentLoop` 和 `dsh-llm-retry`，用 `followup` 入队，等 `whenIdle` 后才发下一问。会话存储、投影容器、系统提示和模型仍为合成实现。失败时内存 SDK 返回 HTTP 400，pi-ai 报 `INVALID_REQUEST`。为单独观察 DSH 重试，指定组临时让该错误最多重试一次。该策略与真实供应商的配置无关。部分输出组在适配器流中插入文本增量或工具块开始帧，不执行工具。未提交的请求不会得到固定成功 SSE。

手动命令在用户入队前结束。独立压力入口在 `agent/pre-step` 取出用户输入后、写入 `step/start` 之前执行。两者的原问题都在替换后才成为可见节点。手动短输入有 3 条，压力短输入有 5 条。后者保留最近一问一答，`observeSummary` 从原节点和新增事件核实保留数为 2，把 `questionAfter: true` 附到专用 IPC 的 `finish.evidence`。仅在保留区非空且问题后到时需要此字段。两端 `compareBranch` 要求保留区以答复结束，另计新问题，并重新核对原分支。旧回放中保留区已经包含未答问题时仍计 3 条。没有新增 HTTP 字段。

| 位置 | 观察和判据 |
|---|---|
| 进入模型 | `isAgentLoopRequest` 核对模型收到的对象。`scripts/experiments/dsh-compaction/turns.mjs` 的 `observeTurn` 只在本进程按请求和取消信号跟踪调用，记录序号、是否仍在迭代及至多两帧。出现正文、推理、工具或未知帧即放弃该次恢复依据。 |
| 原轮失败 | `captureTurn` 先核对 `agent/inbox/spliced` 入队、`turn/start`、取出、可选的独立压力替换、`step/start`、`user/message` 及首次 `request/header`。完整失败的 `assistant/attempt` 仅有 usage 和 error finish。逐帧对照模型出口，要求 `step/end` 与 `turn/end` 的轮次、步骤和失败信息对应。取消时须有本次用户取消信号和相符的 aborted 终态。 |
| 同轮重试 | `llm/retry` 与 `llm/retry-started` 之间可以取消，此时不应再有模型调用。已经启动时核对重试编号、模型供应商、失败信息、同一取消信号、独立调用和第二次 `assistant/attempt`。不新增用户节点。同轮信号在 `resume` 返回 `retry`，即便已知候选尚未创建也不投递。 |
| 下一轮 | 只接受相邻轮次第一步的一条 `next-turn` 用户输入。入队消息与实际追加节点必须一致，消息编号须与上一问不同，模型请求必须正在原会话中迭代。原轮、事件间隔、短视图、磁盘及工具状态在等待期间复核。缺少观察依据时不退回普通对账。 |

手动、独立压力各 10 组。各有 5 组在模型报错、一次自动重试失败、尚未创建时自动重试、结束帧前取消或等待重试时取消后，只向原线程发送新问题。每组探测、发送、保存各一次，重载后再追问成功。另 5 组分别为取消时结束帧未记入会话、文本增量后报错、输出部分文字后取消、工具块开始后报错、失去原观察者。前四组返回 `projection`，最后一组返回 `no_origin`，均无恢复探测、发送和保存。部分文字后取消会新增带 `interrupted` 的 `assistant/message`，其余失败尝试不增加答复节点。20 组均无工具交付或结算。

上述恢复仅验证原线程仍保留上下文时的纯文本续聊，不能证明 Capy 历史已经缩短。多次自动重试、额外的上下文更新、跨父进程重启、真实工具执行状态及订阅转发均无此保证。生产入口不调用 `resume`。

另行测试 Magpie 0.1.7943 的独立临时网关，关闭账号发现，使用普通自定义兼容供应商和本机回环服务。8 次合成 Chat 请求全部返回 200，含重复、并发、不同会话、不同模型和省略字段。接收端未见实验会话头、用途头或自定义关联头，6 次附加的测试元数据均保留。临时订阅插件的两个模型未进入网关目录，请求返回 404，未到达该插件的 `loader.fetch`。普通供应商的结果不能外推到订阅插件。这项网关实验独立于上述离线脚本。

**订阅目录限制。** 同版 `magpie accounts discovery` 明确提示，关闭发现会同时停止提供订阅服务。独立临时配置下，合成插件已启用且 `plugin list --json` 显示两个模型，`magpie models` 和网关 `/v1/models` 均为空，Chat 请求在选路阶段返回 404。插件的 `chat.headers`、`loader`、`fetch` 均未调用。继续关闭账号发现时，这条路径无法测量请求头转发。

独立测试另在子进程中加入同文分支。`keyForDeclared` 复选时若多支吻合，即使父进程指定来源也返回 `branch`。更新不同前缀的其他分支不会覆盖原映射。生产路由未接入回放通道。尚未验证运行中的 DSH 与 Magpie 能否共同持有此通道，也未验证订阅插件转发、工具批次、实际投递或 Capy 计量。不能据此隔离线上摘要或自动切换线程。阈值轮换继续独立控制。

### 8.3 本机压缩桥接与短线程切换（阶段 15C）

`src/capy/application/compaction-bridge.mjs` 导出内存票据管理器 `CompactionBridge` 和本机 HTTP 服务 `startCompactionBridgeServer`。本节描述 CapyBridge 接收端。§8.2 的脚本仍只供离线回放，DSH 侧须另行提供可信的登记与提交信号。

**启用和发现。** `MAGPIE_CAPY_COMPACTION_BRIDGE` 默认为 `0`，同时在 `index.mjs` 的 `auth.options` 暴露默认关闭的 `compaction-bridge` 插件选项（Magpie UI 与 `magpie plugin options` 可运行期热开/热关）。环境值去掉首尾空白后匹配 `1`、`true` 或 `on`（忽略大小写）、构造选项 `compactionBridge === true` 或 `_ctx.magpie.option(providerId, "compaction-bridge") === true` 时启用；`syncCompactionBridge()` 在初始化、`provider.models()`、`auth.loader()`、每次网关 `fetch`、`chat.headers` 与 `dispose()` 中串行同步启停（启动失败记一次 `compaction_bridge_unavailable` 并停用重试直到选项关闭再重开）。关闭时不监听、不发布发现文件、不认领请求。启用后可用 `compactionBridgeServer: false` 单独关闭监听，保留内存模式。该开关与 §8.1 的通用阈值轮换、普通历史失配对账分别控制。

- 服务只绑定 `127.0.0.1:0`，由操作系统分配端口。每次启动生成 32 字节随机数，编码为 64 位小写十六进制令牌。请求使用 HTTP Bearer 鉴权，校验格式后用 `crypto.timingSafeEqual` 比较。持有令牌的本机进程能登记票据，须保护状态目录和发现文件。
- 监听成功后，在 `stateDir()` 下通过 `StateFileLock` 串行发布和清理 `compaction-bridge.json`。文件仅含 `version`（1）、`pid`、`port`、`token`、`startedAt`（毫秒）。目录模式为 `0700`，以 `0600` 独占创建同目录临时文件，写入并同步后原子改名。Windows 实际访问权限受文件系统 ACL 控制。关闭时只删除进程号与令牌都匹配的文件。
- 监听或发布失败时关闭服务，插件释放该桥接实例并记录 `compaction_bridge_unavailable`，普通聊天仍可用。插件销毁时关闭服务并清空内存票据。桥接告警仅用固定分类，禁止记录令牌、正文、提示词和本机路径。

**协议。** 四个端点只接受 POST 和 UTF-8 JSON 对象。非 POST 返回 405，缺少或错误鉴权返回 401，已鉴权的未知路径返回 404。定长和分块请求均限制为 256 KiB，超限返回 413。JSON 或字段无效返回 400，登记超出容量返回 429。HTTP 200 包含 `ok: true` 及下表的结果字段，调用方还须检查具体操作结果。

| 端点 | JSON 请求字段 | 结果与生命周期 |
|---|---|---|
| `/v1/compaction/summary/open` | `sessionId`、`compactionId`、`mainModel`、可选 `summaryModel`、`messageCount`、`messagesHash` | 返回 `ticketId`。有效期 60 秒，最多 16 个会话，同会话新票替换旧票 |
| `/v1/compaction/summary/close` | `ticketId` | `closed` 表示是否撤销未消费的摘要票据 |
| `/v1/compaction/commit` | `sessionId`、`compactionId`、`trigger`、`mainModel`、`originalCount`、`originalPrefixHash`、`originalReplyHash`、`checkpointCount`、`checkpointHash`、`shadowedCount`、`retainedCount` | `committed` 表示是否登记。有效期 5 分钟，最多 32 个会话，同会话新事务覆盖旧票。已消费或正在认领的相同事务返回 false |
| `/v1/compaction/abort` | `sessionId`、`compactionId` | `aborted` 表示是否撤销匹配的未消费提交，不能撤销已经发起的创建 |

`trigger` 仅接受 `manual`、`pressure`、`context-overflow`。消息数、原前缀数和检查点数为正安全整数。覆盖与保留数为非负安全整数，接收端只校验其格式。摘要登记和检查点提交相互独立。发送端负责确认压缩真正成功、替换范围正确和历史实际缩短，不能只凭摘要生成完毕或用途头提交。

**摘要隔离。** 哈希基于协议解析、消息清洗与附件整理后的消息，沿用 §8 的系统占位和图片规则。网关在查找旧响应引用前调用 `prepareCompaction`，直接调用 `ChatUseCase.stream` 时也在取锁前核对。仅当显式 `sessionId`、解析后的模型（优先 `summaryModel`，缺省用 `mainModel`）、条数和 `hashDigests(messageDigestsOf(messages))` 全部匹配时消费一次。摘要线程使用完整提示词，禁止裁剪，不取主锁、不读写主映射和响应引用、不注册工具桥或原生工具守卫，也不把形似工具信封的摘要正文转为调用。

`streamCompactionSummary` 记录 `historyKind=compaction_summary`，只交付文字与完成事件。与普通流共用 `recordUsage`，实时输入和缓存读取取最近一次报告值，输出、缓存写入和推理按样本累加。只有即将调用 `createJam` 时才设置 `createAttempted`。此后无论成功、创建结果不明、取消或断流，都通知 `onCompactionSummaryFinished`，由 `scheduleOwnedJamCleanup` 按既有归属和空闲条件延迟清理。提示词过长、鉴权或设备准备失败不会安排清理。

**短线程切换。**

1. 仅在普通显式全历史请求持锁选支后、历史失配对账前调用 `claimSwitch`。排除增量、工具回填、已丢弃条目、挂起工具、恢复记录、恢复占位、pending 和隧道预留。主模型必须一致。原始 `sentCount/prefixHash` 或非系统 `sentHistory.count/hash` 必须成对匹配，且 `replyHash` 必须等于 `originalReplyHash`。
2. `CompactionBridge.claimSwitch` 调用模块内的 `matchesCheckpoint`，按原始或非系统前缀成对核对 `checkpointCount/checkpointHash`，得到原始下标 `end`。支持 `UU`、`UAU`、`UAUAU`、`UUAU`（U 为 user，A 为 assistant）。若有追加，`end` 之后的非系统消息必须全是无工具字段的 user，且追加段本身含新问题。若检查点覆盖全部输入，只在末尾连续 user 段找问题，允许此前有 assistant 确认或保留问答。两种情况都经 `hasValidCompactionTail` 核对全历史工具配对。
3. 认领后标记在途，以本轮完整输入生成禁止裁剪的提示词。超限则释放票据，继续原逻辑。对旧线程只读探测一次，只接受 `idle` 或 `failed`。复核持锁者、分支、磁盘、工具状态和引用冲突。创建前出错或关闭生成器可释放认领，票据若已过期、被替换或撤销则不能确认。
4. 复用 `beginThreadTransition` 的原键替换流程，传入 `kind: "rotated"` 和 `historyComplete: false`。在调用 `createJam` 前执行 `confirm()`，禁用创建重试和 minimal 变体回退。流记录 `historyKind=compacted`。完整正文正常结束或首批有效工具即将交付时才提交新映射和新引用，使旧引用失效并排队清理旧线程。创建、断流或保存失败保留原映射和旧引用。

**防重边界。** 确认后按会话和事务编号的摘要保留消费记录，最多 256 条、5 分钟。`wasAttempted` 按会话、模型、原映射键和完整输入摘要拦截经普通对账或重建路径重复投递的请求。票据和消费记录只在本实例内存中，过期、重启或切换实例后没有这层防重保证。发现文件锁只协调文件归属。

**DSH Cordis 发送端（阶段 15D，可选）。** `scripts/setup-dsh-compaction-bridge.mjs` 仅管理 `DSH_HOME`（默认 `~/.dsh`）下的独立标记块 `# >>> capybridge-compaction-bridge` 与零外部依赖 CJS 插件 `capybridge-compaction-bridge.cjs`（`--uninstall` 精准移除并还原 BOM/CRLF/其他块）。插件声明 `inject: ["compaction"]`，并通过 `ctx.inject(["llm"], ...)` 动态绑定和热重载还原 `llm.stream`，对 `compactNow`（`manual`）与 `compactIfNeeded`（`pressure`、`context-overflow`）加会话级引用计数追踪：任何重叠或失去唯一归属时标记 `ambiguous`，立即撤回在途摘要票据或在提交后发 `abort`。投影 `projectMessages` 与 `conversation.mjs` / `tool-sniff.mjs` / `pi-ai` 保持摘要逐字符一致，遇到含图片工具结果等无法静态对齐的情形 fail-closed 停用本次桥接，绝不阻断 DSH 原有压缩。`compaction-bridge.mjs` 同时支持原始下标与非系统前缀计数/哈希成对核对（`matchSummary` 与 `matchesCheckpoint`）。2026-12-30 真机联调已验证 15C 环回服务端 + Magpie + Capy 云端闭环（`compaction_summary` 隔离、`compacted` 切换短线程、`realtimeInput` 从 40,701 实降至 23,114），以及 `dsh --profile headless --patch` 加载 15D 插件与安装/卸载幂等；DSH 桌面端界面交互 `/compact` 仍待按需核对。

生成的 CJS 由安装器直接从生产纯模块闭包（`observability/redact`、`domain/{errors,chat}`、`adapters/compat/client-messages`、`application/{turn-projection,history-digest,tools,tool-sniff}`）确定性内联打包生成，不再手工维护算法副本，天然与主插件保持 `classifyContextMessage`、`messageDigestsOf`、`historyProjectionOf`、`withToolChoice`、`sentHistoryOf`、`replyDigest` 及 `stripMessageUserEnvelopes` 逐字段等价。核对范围包括图片预览与带编号回声、核心/上下文/媒体三组计数与摘要、`coreFirst`、`firstPrompt`、`memoryCount`、`memoryCoreOffset`、`withoutMemory`、`rootHash`、`toolChoiceHash` 和 `tailHash`。这些是两端的本地计算字段，票据仍使用上表的协议字段。

`projectMessages` 模拟 pi-ai 的实际出口，对携带 `compactionId` 的 `compact-checkpoint` 用户消息移除内部 `source` 后再算摘要。`commitFields` 仍从原会话查找该检查点，核对 `compactionId`、`shadowedSeqs`、可选 `shadowedRange`、原节点和替换范围外的逐条摘要。不能仅凭压缩后条数减少提交。

**补丁文件还原。** 安装器 `install` 用 `null` 表示文件不存在，空串表示已有零字节文件。首次安装时，`patchText` 在起始标记下一行写入 `# patch-file: created` 或 `# patch-file: existing`，后续安装沿用原标记。旧块缺少来源标记时按已有文件处理。BOM 留在文件开头，块外空白和换行原样保留。已有正文无末尾换行时将块插在正文前，避免额外补换行。卸载仅在来源为 `created` 且去块后连 BOM 和空白都没有时删除补丁文件。已有文件即使还原为空也写回零字节，重复卸载不再改动补丁。

### 8.4 显式会话的跨客户端自动切换（P1）

`compaction-detect.mjs` 不做 I/O。`resolveCompactionSwitchMode` 去除首尾空白并忽略大小写，`true/1/on`、未设置或未知值按 `auto`，`false/0` 按 `off`。`index.mjs` 在 `auth.options` 暴露默认开启的布尔插件选项 `compaction-switch`（`default: true`，开为 `auto`、关为 `off`），`compactionSwitchMode` getter 依次读取环境变量 `MAGPIE_CAPY_COMPACTION_SWITCH`（支持 `auto`/`always`/`off`）、构造选项和 Magpie 的 `option(providerId, "compaction-switch")`。运行期修改从下一次决策生效，无需开启 15D。

1. **优先级。** 持锁复选分支后，`planConversation` 先尝试 §8.3 的 `claimCompaction`（`action: "compact"`）。无票时沿用 `decideTurn` 的退役、中断、工具回填和前缀检查。`previous_response_id` 引用、增量、派生会话、跨作用域或不可对账的历史均不走自动切换。`matched/system_shift/repeated`、DSH `memory_shift` 和已核验的 `rewind` 优先。标准摘要头的 `UU` 优先于原线程 `reconciled`。
2. **头部替换。** `turn-history.mjs` 的 `switchRequested` 要求旧 `sentHistory.count >= 2`，新历史首条非系统消息摘要与旧 `first` 不同。`auto` 统一调用 `compaction-detect.mjs` 的 `isCompactionSummaryMessage` 识别标准压缩摘要（支持有效压缩来源、闭合摘要帧及前 400 字符内的兼容引导句，同时排除非压缩来源、工具引用、署名与附件）。`always` 放宽文案，要求新非系统条数不超过旧值。`off` 保留票据和原有对账路径。若核心前缀等长改写而原答复仍在对应位置，`changed` 会在尝试切换前拒绝。
3. **安全守卫。** 拒绝 `heldTool/toolRecovery/recoveryAttempt/recoveryRootHash`。旧记忆消失且原答复紧跟被替换的首条消息时保留 `memory_prefix` 保护。`hasValidCompactionTail` 按调用编号核对整段历史，拒绝孤立结果、重复回填和未闭合调用。末段统一按 `isPassiveUser` 忽略 system/developer、被动更新、独立环境/日期快照与工具图片回声，须含真实用户问题；首条摘要本身和紧随其后的独立 Codex `<environment_context>` 或 Claude 日期快照不能代替问题，追加真实问题才通过。末段检查另用 `isCompactionSummaryMessage` 在首条纯文本的前 400 字符内识别兼容摘要头，不能据此单独授权切换。
4. **执行与提交。** `changedTurn` 返回 `compact_switch`（`start: 0`、`probe: "read_only"`、`missing: "replace"`）。`applyConversationPlan` 以 `checkSwitchSource` 复核租约、磁盘、分支、工具待办、隧道预留、中断和响应引用。完整提示词禁止裁剪，超限返回 400。只读探测一次，明确缺失时复核后用 `dropForRebuild` 重建，忙、运行、等待、离线或未知时保留原映射并返回 503。仅 `idle/failed` 复核通过后设置 `autoCompactionSwitch`，记录 `compaction_auto_switched`（原 jam 编号、模式、原发送条数与当前消息数）。
5. **原子边界。** `chat.mjs` 创建请求内的一次性认领，复用 §8.3 的 `beginThreadTransition("rotated")` 提交流程。`historyKind=compacted`，`historyComplete=false`。创建前和提交时再核对来源。正文完成或首批有效工具交付前才替换映射，随后排队清理旧线程。创建失败、断流、取消或保存失败保留原映射和旧引用。自动识别不提供票据的摘要隔离或 5 分钟消费记录。回归见 `tests/capy-cross-agent-compaction.test.mjs` 和 `tests/capy-compaction-bridge.test.mjs`。

## 9. 模型目录与额度

`provider.models` 与网关 `GET /models` 仅加载目录。热重载启动的新宿主不会因为枚举模型而调用 `device.ensure`，从而避免挤掉仍在输出的旧宿主设备连接。登录和刷新登录态保留可选预热。正常首轮仍在 `reuseConversation` 按需准备设备，连接、重连与掉线宽限期不变。未实现跨进程设备租约，两个宿主同时发起实际新对话或登录预热时仍可能发生 `4002 displaced`。

- 模型目录完全来自实时接口，不内置静态模型表：公共 `GET /api/v1/models`（`billing`：`Free`/`Capy API`、`reasoningModes`、`contextLimit`、`outputLimit`）+ 登录后 `GET /app/models?orgId=`（`efforts`、`limits.context/output`、`pricing`、`ads`、`byok`、`unavailable` 等）并合并 `GET /app/orgs/{org}/models/routing` 的免费 `-ads` 发现；同一 id 取并集（推理档并集、上限优先取 app 的 `limits`、`free`/`ads` 取并集），app 独有模型追加到末尾。
- 免费判定只按实时数据：公共目录 `billing === "Free"`，或 app 明确一方零消耗（`auth === "capy"`、非 `byok`、非 `unavailable`、`route` 非 locked/skipped、`pricing` 非空且 `input`/`output` 为 0，`cacheRead`/`cacheWrite` 若存在也必须为 0）；app 明确收费或 BYOK 的模型不会被 routing 再标免费；不再有硬编码免费名单。
- `extractRoutingFreeIds` 按 `credentials[].ticks[].models[]` 逐层筛选。`enabled === false` 的凭据、状态为 `auth_required`、`revoked`、`error`、`disabled`、`inactive`、`unavailable`、`expired` 或 `suspended` 的凭据，以及 `tick.ticked === false` 的分组均整组跳过，子项即使 `ticked: true` 也不能覆盖。状态去除首尾空白后忽略大小写，缺字段或状态未知时沿用旧目录行为。
- 通过父级校验后只收 `entryId`/`id` 以 `-ads` 结尾、`ticked !== false`、`ads !== false` 的子项。补录项固定使用 `reasoningModes: ["none","low","high","max"]`、`free: true`、`ads: true`。
- 续发使用 `POST JAM/message`，其中 `JAM` 为 `/app/orgs/{orgId}/jams/{jamId}`。`sendMessage` 保留 `text`、`mentions`（默认 `[]`）、`delivery`（默认 `"queue"`）与 `clientKey`。优先使用调用方传入的键，缺省时生成 UUID，同一投递的传输重试沿用原键。提供非空 `modelId` 时发送 `model`，按需包含 `reasoningMode` 和 `modes`。
- 仅非空附件数组写入 `files`。按输入保留 `editOf`、`switchTo`、`retryOf`（事件 ID 或 `{eventId, handoffId}`），无值时省略这些键，不发送 `null`。仅显式 `input.retry === true` 时发送 `retry: true`，与控制 HTTP 重试的选项分开。
- 多模态能力：实时接口不提供图片/PDF 能力字段；`VERIFIED_INPUT_CAPABILITIES` 只对 `deepseek/deepseek-v4.1-flash-1214-ads` 与 `deepseek/deepseek-v4.1-flash-ads` 标注 `image: true`，其余模型按纯文本处理不虚报；上下文/输出上限来自实时 `limits`，未知则不填（`limit.context` 回落 `128000`）。
- `provider.models` 每条模型写全 `capabilities.input` 五个布尔、`capabilities.output` 五个布尔、`toolcall`、`attachment`、`reasoning`、`temperature: false`、`interleaved: false`、`modalities`、`variants`；`free` 仅在 true 时写。
- `CatalogUseCase` 按 API 密钥摘要合并并发请求，完整公共目录缓存 10 分钟。`CapyPublicClient.listModels` 用 `partial` 标记解析时丢失的坏项，空表、坏 ID 和部分结果都不进正缓存。`AppFreeModelCache.loadResult` 按账号和组织合并并发请求，只有 App 列表和路由都完整才缓存 5 分钟。失败或部分刷新时仅用过期的上次成功条目补缺、保留 `complete: false` 且不续期，同时剔除本次 App 列表已明确标为 `unavailable`、`byok` 或非 `capy` 认证的旧模型，防止已下线免费模型在断网或路由失败时复活。
- `appModelRefresh` 分别处理两个 `Promise.allSettled` 结果。App 列表须有可用的第一方条目，路由须有可用、选中的模型记录。判断路由是否为空在筛选广告模型之前，因此完整目录可以合法删除最后一个广告模型。取票失败、任一请求被拒、空表、结构损坏或启用的路由来源报告 `error` / `unavailable` 都进入降级处理，即使另一来源返回了非空列表。
- `catalog.mjs` 的 `ModelCatalogService` 统一持有 `CatalogUseCase`、`AppFreeModelCache`、`ModelSnapshotStore` 与同账号可见目录，为 `provider.models`、网关 `GET /models` 和 Chat / Responses 的模型解析提供同一目录，并通过 `scope: "models" | "usage"` 区分证据等级。公共目录与 App 目录均完整时按本次结果替换可见目录和 `stateDir/model-catalog.json`，允许模型下线。两份正缓存均未变化且上次快照保存成功时复用已提交的结果。未登录时的声明来自最近完整快照，全新状态目录在首次成功刷新前没有预置模型。
- 降级时先用 App 当前明确排除的 `excludedIds` 过滤所有陈旧来源（防止已下线模型被磁盘快照或旧可见目录复活），再按 ID 合并本次有效条目、同账号上次可见目录、磁盘快照（仅 `scope: "models"`）与过期 App 条目。同名以本次声明为准。补齐后的结果只在内存保留，不写快照、不阻止下次刷新。公共源的 `isAuthError` 仍向上抛出，App 取票失败只影响 App 来源。无任何可用条目时网关返回上游错误。`model_catalog_degraded` 只记录用途（`models` / `usage`）、各源状态和计数，快照写入失败只记 `model_catalog_save_failed`。
- `auth.usage` 按 `uidOf(auth)` 使用 SWR 缓存，成功 60 秒、失败 5 秒，无旧值时等待上限 10 秒。`fetchUsage` 最多等 2 秒取得当前账号的合并目录（`scope: "usage"`），禁止读取共享磁盘快照及可能混入快照的 `visibleCatalogs`；若 Clerk 会话换票明确返回鉴权失效（`isAuthError`），立即清理该账号旧 App 缓存并向上返回 `signIn: "expired"`，避免多账号池向失效账号持续派流；瞬态网络/503/429 或超时不取消共享查询且照常读余额，额度接口自身的鉴权错误仍会报告登录失效。
- `freeModelIds` 只取 `free === true` 的模型，过滤空 ID 并去重。任一模型 `free !== true` 即设置 `hasPaidModels`。`UsageUseCase.load` 按账号密钥摘要缓存两项原始读数 60 秒，每次按传入目录调用 `buildUsage` 构造窗口。
- 余额依次取首个有效的 `remainingDollars`、`balanceDollars`、`availableDollars`、`creditsDollars`，再按同序尝试对应的 `*Cents` 并除以 100。只收有限数字与十进制数字字符串，零是有效读数。
  - 无限额度优先，显示 `plan: "Unlimited"` 与单个可路由余额窗口。正余额也只需一个 `used: 0` 的余额窗口。
  - 余额 ≤ 0 时，余额窗口为 `used: 100`。若有免费模型，该窗口加 `notModels: freeModelIds`，另建 `used: 0`、`models: freeModelIds` 的「免费模型」窗口，不继承余额的 `resetsAt`。
  - 无有效余额且有免费模型时显示 `plan: "Free (Ads)"` 和「免费/广告模型可用」。混合目录用 `models` 限定到免费模型。缺少免费依据时保留旧版「未返回余额 · 免费模型可用」余额窗口，`used: 0`。
- `Token` 与「无头设备」均为 `used: 0`、`aside: true`，不参与路由。提供目录信息时仅通过 `unit: "tokens"` 标明单位，旧调用保留显示文本后缀。未连接设备提示「未连接 · 对话时自动连接」。已连接设备在同步观测为 `synced` 时追加「MCP 已同步」，为 `missing` 时追加「未检测到 MCP 同步（请在 Capy 配 bridge 占位 MCP）」，`unknown` 或未传状态时保持旧文案。读取失败时不向空窗口列表追加设备提示。
- 签到与实时设备/配置状态：Capy 无每日签到，插件不暴露 `auth.checkin` 钩子。`fetchUsage` 在 2 秒上限内与目录/余额并发调用 `inspectCapySetup`（复用 `chat.sessionJwt` 短效缓存，失败静默省略），通过 `withSetupWindows` 仅对未配齐项在「无头设备」与 `Token` 前附加 `aside: true` 的「占位 MCP」/「压缩上限」提醒（配齐自动隐藏）。`auth.usage` 在 SWR 命中与回读之后按实时 `device.peek` 与 `toolBridge.mcpSyncOverview()` 将「无头设备」插入 `Token` 之前，避免设备或 MCP 同步状态变化在 60 秒缓存窗口内滞后，最终顺序为「余额/免费模型 → 未配齐项 → 无头设备 → Token」。
- usage 解析：realtime `step-finish`/`finish` 的 usage 解析 `inputTokens`/`outputTokens`/`cacheReadTokens`/`cacheWriteTokens`（兼容 `cacheWriteInputTokens`、`cache_creation_input_tokens`、`cache_write_tokens`、`cacheWrite` 等命名）/`reasoningTokens` 及常见别名，并以 `GET /app/orgs/{org}/jams/{jam}/events/context-usage` 的真实 `usedTokens` 覆盖 prompt tokens；Chat Completions 输出 `prompt_tokens_details.cached_tokens` / `cache_write_tokens` 与 `completion_tokens_details.reasoning_tokens`；Responses 输出 `input_tokens_details.cached_tokens` / `cache_write_tokens` 与 `output_tokens_details.reasoning_tokens`。
- `tokenCount` 接受非负安全整数和十进制整数字符串，区分真实 0 与缺字段、null、空白、布尔值等无效值。`usageFromRecord` 也接受仅含推理或缓存明细的记录。`RealtimeClient` 用 `generationUsage` 记录本次生成的步骤数、各字段出现次数和累计值，遇到 `start`、`turn-start`、`run-start` 或处理完 `finish` 后重置。`step-start` 不重置。每个有效 `step-finish` 立即上报，空步骤只计步骤数。
- `finish` 只补本次生成从未出现的字段。对部分步骤漏报的输出、缓存写入、推理，额外补合计超过已报总和的差额，不倒扣。已逐步完整上报的字段即使为零也不覆盖。非空补差作为独立 usage 事件计入 `realtimeSamples`。`recordUsage` 对输入和缓存读取保留最后一次有效值，对输出、缓存写入、推理累加。Chat 与 Responses 的流式和非流式共用 `http-gateway.mjs` 中 `createUsageEnricher` 返回的 `enrichUsage`，按终态线程占用、实时输入、本地估算依次选取，不叠加缓存读写。
- `context_usage_sample` 在 `passthroughStream` 首次遇到 done 或 tool 时生成。`boundary` 表示交付边界，`historyKind` 区分 new、matched、system_shift、repeated、retry、incremental、tool、reconciled、rotated。`source` 为 jam、realtime 或 estimate，同时记录 `estimatedInput`、`realtimeInput`、`realtimeOutput`、`realtimeSamples`。可选预检和终态补读分别用 `preflight`、`terminal` 表示 skipped、ok、missing 或 error。`reads` 仅统计该请求实际调用 `getContextUsage` 的次数，终态最多一次，超时预算 2500 毫秒。失败且未到达交付边界时没有此事件。
- `jamBefore`、`jamAfter` 缺失记 null。只有 `sameJam` 为真且两次读数有效时计算 `jamDelta`。窗口与上游阈值分别记录 `beforeWindowTokens`、`beforeCompactAtTokens`、`windowTokens`、`compactAtTokens`。不为观测另发请求，不在该事件中附加会话编号、路径、正文或原始错误。历史变化和占用下降分别记录，两者同时出现也无法证明客户端或上游执行了压缩。

- `getContextUsage` 和 `contextUsageSample` 从终态 `context-usage` 保留可选诊断字段。`defaultCompactAtTokens`、`threadCompactAtTokens` 经 `tokenCount` 校验，允许零。`compactMode` 须以 ASCII 字母开头，仅含字母、数字、下划线或连字符，最多 64 字符。这些字段不参与占用、预警或轮换计算。

## 10. 登录与凭据

### 10.1 本机导入（Windows）

读取 `%APPDATA%\Capy\session-credential.json`、`Local State` 与可选 `device-credentials.json`。`Local State` 的 `os_crypt.encrypted_key` 去掉 `DPAPI` 前缀后经 PowerShell DPAPI 解出 32 字节 AES key；`ciphertext` 为 `v10` + 12 字节 nonce + 密文 + 16 字节 tag，AES-256-GCM 解出 `clientJwt`。只读，不启动桌面端，不输出凭据。

### 10.2 浏览器登录

优先读取 `MAGPIE_CAPY_BROWSER`；未配置时优先探测系统默认浏览器（若为 Chromium 内核如 Edge / Chrome / Brave / Vivaldi / Arc / Opera 则直接使用），否则回退查找 Chrome / Edge / Chromium / Brave / Vivaldi，以临时 profile 启动 `--remote-debugging-port=0`（失败时回退随机空闲端口），通过 CDP 读取 `window.Clerk.session.id`、`window.Clerk.user.id`、`__client` Cookie 与已选组织；配置了代理时浏览器带 `--proxy-server`；结束后关闭浏览器并删除临时 profile。

### 10.3 两框 Cookie 登录

第一框粘贴发往 `clerk.capy.ai` 的完整 Cookie 请求头（必须含 `__client`），第二框粘贴 `__session` 值或 Clerk session id；支持 Cookie-Editor JSON 导出。Cookie 里没有 sessionId 时调用 Clerk `GET /v1/client?_is_native=1&__clerk_api_version=2026-08-20&_clerk_js_version=6.43.1` 取 active 会话。`x-capy-client-id` 不使用 Clerk `__client` JWT 的 `id`，而是每账号生成 32 位十六进制并持久化。

### 10.4 登录完成与刷新

- 登录完成后用 Clerk 换出的 session JWT 调 `/app/me`、`/app/organizations`，再 `POST /app/orgs/{orgId}/api-keys` 生成 API key（`capy_` 前缀）。
- 登录后配置实查、一键自动配置与 Magpie 原生登录向导（`setup-guide.mjs` + `app-client.mjs`）：三种登录方式 `instructions` 仅保留登录步骤与会话隔离提示。在 `auth.options` 顶部新增默认开启的 `setup-guide` 开关（受 `MAGPIE_CAPY_NO_SETUP_POPUP` / `MAGPIE_CAPY_SETUP_GUIDE` 覆盖）。`"local"` 与 `"browser"` 实现 Magpie 原生 `method.ask(inputs)` 向导（由 `createLoginSetupWizard` 编排）：先完成登录（`"browser"` 单步自动等待最多 45 秒，超时不中断后台浏览器并优雅切换至续等/重开步骤以避开 Magpie 60 秒单步超时），再并发只读调用 `GET /orgs/{orgId}/mcp-servers`、`GET /orgs/{orgId}/me/models/compact-at`、`GET /orgs/{orgId}/models/compact-at`（均 `maxRetries: 0`，5 秒上限）并由 `evaluateCapySetup` 核对 `bridge` 占位 stdio MCP（`enabled: true`、`transport: "stdio"`、`projectId: null`）与 `Compact at > 400_000`：两项均已配齐时直接返回 `null` 静默完成登录；任一项缺失时直接在 Magpie 登录弹窗内返回 `type: "select"` 原生引导步骤，存在可自动修复缺项时首位展示 `auto_configure`（「一键自动配置（推荐）」），其后为 `open_readme`（仅点击时打开 `CAPY_README_SETUP_URL`）、`recheck`（实时复查）与 `continue`（立即保存登录），并对同一 `inputs` 的重复调用做 Promise 级幂等缓存；仅在用户主动点击 `auto_configure` 时调用 `configureCapySetup`（15 秒上限，复用单张短效 JWT）：先并发预读 MCP 列表、个人/组织规则与 `listAppModels`，对 `bridge` 按需调用 `POST /orgs/{orgId}/mcp-servers`（`BRIDGE_MCP_PAYLOAD`）或 `POST /orgs/{orgId}/mcp-servers/{serverId}/enable`（遇 `wrong_transport` / `project_scoped` 冲突绝不覆盖），对免费长上下文模型（无匹配时最多回退 5 个其他合格模型）剥离供应商前缀为纯模型名后调用 `PUT /orgs/{orgId}/me/models/compact-at` 调高至 `limits.context`（绝不降配已有更高规则），随后同票复查三项只读接口，配齐则直接返回 `null` 完成登录；查询失败/未知时按组织哈希记录 `setup-guide-shown.json`（`version: 2`，向下兼容旧版 `version: 1`）最多兜底提示一次。完成后将 `session` 经 `takeSession`（120 秒 TTL、单次消费）交接给 `authorize()`，直接调用 `authorize()` 仍完全向后兼容；无头/CI/SSH、测试上下文（未注入 `openUrl`）、Cookie 登录与 `refresh` 均静默跳过；`dispose()` 立即中止在途登录、检测、自动配置与打开动作。
- `refresh` 先验证 Clerk 会话（`POST /v1/client/sessions/{id}/tokens?...`，校验 JWT `azp`），再验证 API key（`GET /api/v1/models`）；Clerk 响应带 `authorization: Bearer <rotated>` 时更新内存中的 `clientJwt`。Clerk 失效或 API key 401 时用存储的 `clientJwt`/`sessionId`/`orgId` 重新 mint API key；Clerk 暂时不可用（429/5xx）返回 `undefined` 等下次刷新。`refresh` 返回合并补丁时不带 `type`，避免覆盖宿主保存的 `auth.type: "oauth"`。同账号并发刷新用 `refreshLock` 单飞。`refreshLead = 24h`。

## 11. 安全边界

- 附件 URL（`guarded-fetch.mjs`）：只允许 http/https，禁止 userinfo、localhost、私网/链路本地/保留地址、非 80/443 端口；DNS 全部解析结果必须为公网（走代理时由代理侧解析，跳过本地 DNS 校验）；逐跳手动跟随重定向（默认 3 跳），跨主机丢弃 `authorization`/`cookie`/`proxy-authorization`。
- 预签名上传（`public-client.mjs`）：独立 guarded fetch，https:443、0 重定向、60 秒超时、跳过 DNS 检查（预签名 URL 由 Capy 返回）。
- 代理（`proxy-fetch.mjs` / `proxy-websocket.mjs`）：读取 `MAGPIE_CAPY_PROXY`、`HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY` 与 Windows 系统代理（注册表 `ProxyEnable`/`ProxyServer`，60 秒缓存）；`localhost`/`NO_PROXY` 直连；Bun 用 `proxy` 选项，Node 动态加载 `undici` `ProxyAgent`；默认 fail-closed，只有 `MAGPIE_CAPY_PROXY_FALLBACK=direct` 才允许直连兜底；日志只打印 `scheme://host:port`。WebSocket 通过 `ws` 构造器注入 `proxy`；Bun 下代理 WS 适配失败即 fail-closed。
- 脱敏（`observability/redact.mjs`）：`capydc_`、`capyd_`、`capy_`、Bearer、cookie、`__client`、`__session`、JWT、URL userinfo、预签名参数、`X-Api-Key`/AWS 等环境变量、Windows 用户路径；日志字段名像 secret 的整字段替换为 `[redacted]`。
- 请求体上限默认 64 MiB（`MAGPIE_CAPY_MAX_REQUEST_MB`，最小 1）；超限快速 413；流式错误帧带 `code` 与 `status`；流在完成前中断不会被包装成成功。
- 路径约束见 §4；工具桥根目录与重定向见 §5.10。

## 12. 环境变量与插件选项

| 变量 | 默认 | 作用 |
|---|---|---|
| `MAGPIE_CAPY_PROVIDER_ID` | `capy` | 覆盖 provider id |
| `MAGPIE_CAPY_PROJECT_ID` | — | 固定项目 id；设置后 `createJam` 走项目端点，不设时按 `x-magpie-work-dir` 自动匹配 |
| `MAGPIE_CAPY_DEVICE_ID` | — | 固定 `createJam` 的 `deviceId`（`device_...`，不是 `machine_...`）；指向非本插件拥有的设备时不再连接自己的无头设备 |
| `MAGPIE_CAPY_WORKSPACE` | — | 固定工作区：`linked:<绝对目录>`、`worktree[:repo1,repo2]` 或 JSON；不设时自动匹配 `linked`，匹配不到才用 `{ kind: "worktree" }` |
| `MAGPIE_CAPY_PROMPT_VARIANT` | `auto` | `auto`/`default` 不发 variant，`minimal` 显式尝试，普通 403 的回退条件见 §3.1 |
| `MAGPIE_CAPY_NATIVE_TOOL_BRIDGE` | `1` | 原生工具桥主轨；`0` 回退旧 JSON 信封提示词模式。实时通道已配置但暂不可用时返回 `upstream_unavailable` 可重试错误、不静默降级（`MAGPIE_CAPY_REALTIME=0` 整体关闭时才走旧信封） |
| `MAGPIE_CAPY_REALTIME` | `1` | `0` 关闭 realtime WS 加速（线程复用与原生工具桥主轨也关闭） |
| `MAGPIE_CAPY_WAIT_ON_ADS` | 随 `wait-on-ads`，默认关 | 广告未加载时等待并尝试同线程续跑 |
| `MAGPIE_CAPY_OPEN_ON_ADS` | 随等待开关 | 独立控制是否尝试打开线程网页 |
| `MAGPIE_CAPY_ADS_WAIT_MS` | `90000` | 广告等待总窗口，5000–600000 ms |
| `MAGPIE_CAPY_ADS_RETRY_MS` | `8000` | 每次广告拒绝后的重试间隔，1000–60000 ms |
| `MAGPIE_CAPY_ADS_KEEPALIVE_MS` | `10000` | 等待及重试前检查期间的保活间隔，1000–60000 ms |
| `MAGPIE_CAPY_THREAD_REUSE` | `1` | 多轮线程复用；`0` 关闭 |
| `MAGPIE_CAPY_THREAD_PERSIST` | `1` | 跨重启持久化线程与 `previous_response_id` 映射；`0` 仅内存 |
| `MAGPIE_CAPY_STORE` | `auto` | 线程持久化后端。`auto` 按运行时选择，`sqlite` 请求使用内置 SQLite WAL，`file` 使用版本 1 JSON 文件。选择、回退与单向迁移见 §8 |
| `MAGPIE_CAPY_THREAD_TTL_MS` | `21600000`（6h） | 复用条目保留时长 |
| `MAGPIE_CAPY_THREAD_MAX` | `256` | 复用条目最多条数 |
| `MAGPIE_CAPY_COMPACTION_SWITCH` | `auto` | 跨客户端压缩后自动切短线程，支持 `auto`、`always`、`off`。环境变量优先于插件选项 `compaction-switch`，见 §8.4 |
| `MAGPIE_CAPY_COMPACTION_BRIDGE` | `0` | 显式启用本机鉴权桥接、摘要隔离和检查点核验切换，见 §8.3 |
| `MAGPIE_CAPY_REUSE_ON_COMPACTION` | `1` | 声明会话的全历史失配时尝试尾部对账。`0` 关闭，普通请求可重建 |
| `MAGPIE_CAPY_RQ_AMBIGUITY` | `isolate` | 优先于插件选项 `rqAmbiguity`。`reject` 拒绝原本可隔离的歧义 R + Q，其他值沿用保守隔离。明确匹配的原桥回填不受影响 |
| `MAGPIE_CAPY_CONTEXT_WARN_TOKENS` / `MAGPIE_CAPY_CONTEXT_WARN_RATIO` | 未配置 | 任一正数启用预警。进入预检后未设比例按 0.8 算 |
| `MAGPIE_CAPY_CONTEXT_ROTATE` / `MAGPIE_CAPY_CONTEXT_ROTATE_TOKENS` | `0` / 未配置 | 开关或正数绝对阈值可启用轮换，绝对值优先 |
| `MAGPIE_CAPY_CONTEXT_ROTATE_RATIO` / `MAGPIE_CAPY_CONTEXT_ROTATE_COOLDOWN_MS` | `0.95` / `60000` | 无上游阈值时的比例及成功轮换后的冷却毫秒数 |
| `MAGPIE_CAPY_TOOL_WAIT_MS` | `900000`（15 分钟） | 工具桥等待客户端回传结果的单调用截止时限；部分超时只结算到期调用，其余并行工具继续等待（全部超时才关闭会话桥） |
| `MAGPIE_CAPY_MCP_RESULT_MAX_CHARS` | `120000` | `mcp_call` 原文保留预算，正数向下取整后至少 200 个 UTF-16 码元，按约 7:3 保留头尾并保护代理对 |
| `MAGPIE_CAPY_STRICT_PARAMS` | `0` | 设为 `1` 时采样参数（`temperature`/`top_p`/`presence_penalty`/`frequency_penalty`）的任何合法非默认值都返回 400；默认忽略并限频记录 `unsupported_parameter_ignored` |
| `MAGPIE_CAPY_STRIP_COAUTHOR_GUARD` | `0` | 宿主兜底，`1`/`true`/`on` 在命令包装前剥离 Capy 共同署名脚本，会失去脚本附加的 `Co-authored-by`。请求或工具明确声明支持时保留，优先级见 §5.3。 |
| `MAGPIE_CAPY_DEVICE_OFFLINE_GRACE_MS` | `30000` | 设备离线且实时流静默超过该时长后中止请求（避免云端挂起时无限等待） |
| `MAGPIE_CAPY_PREWARM_DEVICE` | `1` | 登录或刷新登录态时允许后台预热无头设备隧道，`0` 关闭。枚举模型不预连接。 |
| `MAGPIE_CAPY_PROXY` | 系统代理 | 指定代理 URL；`off`/`false`/`none` 强制直连 |
| `MAGPIE_CAPY_PROXY_FALLBACK` | — | 设为 `direct` 时允许代理不可用后退回直连（默认 fail-closed） |
| `MAGPIE_CAPY_MACHINE_TOOLS` | `files` | 无头设备的原生机器工具：`off` 全禁；`files` 仅文件类；`full` 才额外允许设备直接执行 `bash`（不推荐） |
| `MAGPIE_CAPY_MAX_REQUEST_MB` | `64` | 请求体大小上限（MiB，最小 1） |
| `MAGPIE_CAPY_STATE_DIR` | `%LOCALAPPDATA%\magpie-capy-desktop` | 状态目录（线程映射、工具表、调用防重摘要、模型快照、设备凭据、版本缓存） |
| `MAGPIE_CAPY_DEVICE_NAME` | 主机名 | 无头设备显示名 |
| `MAGPIE_CAPY_WORKTREE_BASE` | `~/.capy/worktrees` | 无头设备 worktree 根目录 |
| `MAGPIE_CAPY_BROWSER` | 自动查找 | 浏览器登录使用的浏览器可执行文件 |
| `MAGPIE_CAPY_SETUP_GUIDE` / `MAGPIE_CAPY_NO_SETUP_POPUP` | 随界面（默认开） / 未设 | 登录后配置实查与 Magpie 原生向导提醒控制；`MAGPIE_CAPY_NO_SETUP_POPUP=1` 强制关闭，`MAGPIE_CAPY_SETUP_GUIDE` 为 `0`/`false`/`off` 或 `1`/`true`/`on` 时优先于顶部开关 `setup-guide` |
| `MAGPIE_CAPY_BASH` | `bash` | `bash` 机器工具使用的 shell |

插件选项（Magpie 传入的 `_options`，优先于对应环境变量）：`providerId`、`toolsEnabled`、`projectId`、`deviceId`、`workspace`、`promptVariant`、`realtime`、`prewarmDevice`、`proxy`。

广告等待单独按环境变量、构造选项、Magpie 顶部布尔开关 `wait-on-ads`、默认关闭的顺序取值。入口接受 `waitOnAds` 或 `"wait-on-ads"`、`openOnAds`、`adsWaitMs`、`adsRetryMs`、`adsKeepaliveMs`，也可通过 `adsResume` 提供配置。`resolveAdsResumeConfig` 仅把 `1` 和 `true` 视为开启（忽略大小写及首尾空白）。时间值截为整数并限制在表内范围，空值和非有限值回落默认值。

## 13. 已知限制、文档口径与参考源

### 13.1 与旧版文档的差异（已按代码修正）

1. 请求体上限：旧版写 2MB → 代码默认 64 MiB（`http-gateway.mjs` 的 `REQUEST_BODY_LIMIT_MB`）。
2. realtime 退避：旧版写「连接失败退避 60 秒」→ 代码 8s 起指数退避封顶 5 分钟（`realtime-client.mjs` `UNAVAILABLE_BACKOFF_MS`/`MAX_UNAVAILABLE_BACKOFF_MS`）。
3. 地区限制：旧版表归为 `upstream_error` → 代码输出 `code:"region_unsupported"`、status 403（`errors.mjs`）。
4. 桥接根目录：旧版写 read/write/edit 与 apply_patch 相对路径「按 Capy worktree 根解析」→ 代码优先 `clientRoot`，worktree 根仅兜底（`tool-bridge.mjs` `hold()` 的 `bridgeRoot`）。
5. 新工具通知仅附在 MCP 文本结果上。其他类型的结果先到时保留通知（§5.7）。
6. 采样参数：旧版写 `temperature`/`top_p`/penalties 非默认一律 400 → 默认只对合法范围的这些值忽略并限频记录 `unsupported_parameter_ignored`，`MAGPIE_CAPY_STRICT_PARAMS=1` 才恢复严格 400；越界、非数字及其他不受支持参数仍 400（§7.2）。
7. 工具图片：旧版只识别 DSH 工具结果后的标记图片回声 → 现在同时解析 Chat `role:tool` 与 Responses `function_call_output` 内联图片并按 `tool_call_id`/`call_id` 归属（§7.4）。
8. 客户端工作目录：旧版只跳过 assistant 消息 → 现在同时跳过 `tool` 消息，工具输出中的 `Current working directory`/`<environment_context>` 不参与提取（§3.3）。

### 13.2 其他易误读的代码现状

- `NATIVE_TOOL_LIMIT = 5`，判断为 `nativeToolCount > NATIVE_TOOL_LIMIT`，第 6 次才熔断。
- routing 免费发现的 `-ads` 模型硬编码推理档 `["none","low","high","max"]`；`VERIFIED_INPUT_CAPABILITIES` 硬编码两个 `-ads` 模型 `image: true`。
- `tests/native-bridge-primary.test.mjs` 对 Codex 与 Cline 的通用会话头、OpenCode 父子会话、Claude Code 子代理、无会话头但指纹不同的请求做协议模拟。入口仅有 models、Chat Completions、Responses。没有验证这些客户端的真实界面或 Anthropic Messages 协议。同指纹不同目录的并行会话也有反序回填测试。无标识且目标、目录、首问和历史全部相同的任务仍不可区分。
- 默认沿用普通会话规则。只有启用 §8.3 并匹配显式登记的摘要票据才隔离摘要。正文关键词和用途头不能代替票据。
- `MAGPIE_CAPY_REALTIME=0` 同时关闭线程复用与原生工具桥主轨（回退旧 JSON 信封）。
- `ToolBridgeHub` 类默认 `waitMs = 300000`，但 `index.mjs` 传入默认 `900000`。
- CHANGELOG 0.4.1 的「621 pass / 45/45」是历史数字。当前离线全量 3388/3388 通过，含长历史新分支的裁剪提示与回传核对 20 项。新增专项包括 `capy-tool-delivery-semantics`、`capy-context-projection`、`capy-host-restart-recovery`，另有 Read、共同署名、专用读图声明和双协议错误响应回归。此前通用跨 Agent 分支矩阵（33 项）、阶段 2 身份/引用/工具批次与 Responses 回放（35 项）、DSH 侧边对话隔离（27 项）及显式取消终态/迟到回填恢复（26 项）继续保留，M0–M5 阶段 新增 114 项（`m1-delivery-contract`、`m1-tool-safety-and-params`、`m15-commit-contract`、`m2-turn-input-and-compat`、`m3-isolation-and-plan`、`m3-tool-bridge-lifecycle`、`m5-scripts-hygiene` 及既有回归扩充）。v1.1.0 新增 64 项回归，覆盖额度与自检、广告续跑与保活、工具回退和上游兼容处理。Capy Desktop `0.14.1` 定向适配新增 38 项回归，P0 云端压缩续流新增 32 项，P1 跨客户端压缩适配新增 55 项。短效 JWT 与原生工具阻断引导新增 35 项回归。R1–R4 在 2379 项基础上新增 114 项（线程状态与消息投影 52、设备帧与调用路由 9、流处理与工具映射 34、SQLite 存储 19）。阶段 21 后真机联调修复曾新增 2 项回归（`capy-device` ULID + 主目录回读、`capy-compaction-bridge` 运行期热开/热关），阶段 21 新增审查与直测 247 项（`capy-turn-reuse` 43 项、`capy-tool-session` +19 项、`capy-platform-audit` 101 项、`capy-domain-audit` 60 项、`capy-services-audit` 24 项），阶段 20 新增审查与直测 186 项（`capy-turn-prompt-rotation` 48 项、`capy-protocol-audit` 62 项、`capy-adapters-audit` 68 项、`capy-stage15-19-audit` 8 项），阶段 15C–19 新增测试 351 项。从 v0.4.1 至今删除了 29 个模板遗留测试文件。

### 13.3 参考源

- `baiz329/magpie-capy-server`（MIT）：主要协议实现来源，`src/capy/**` 由其 TypeScript 源码转写并修改。
- `baijiu666/magpie-Capy`（MIT）：上游项目。
- `miludeerforest/Capy2API`（未附许可证）：仅参考 Clerk `/v1/client` 会话发现与 `/app` 行为，未复制代码。
- `haohaomin/capy2api-go`（MIT）：参考 Responses API 映射、会话键/增量投递、线程复用与 side-thread 思路，未复制代码。
- `zuiyi233/capy2api`（未附许可证）：参考持久化会话/响应映射、客户端指纹、`runStatus` 空闲判断与 `/message` 显式 null 字段，未复制代码。
- `pingmike2/capy-magpie`（MIT）：参考 side-thread 每请求隔离、`jams/delete` 清理与协议笔记，未复制代码。
- `grokboot/magpie-capy`（MIT）：参考官方公开 API `/api/v1/threads/{id}/subagents`、`/api/v1/subagents/{id}/messages` 的子代理观测路径，未复制代码。
- `techysy/10router`（AGPL-3.0）：参考按凭据持久化 jam 与 404/400 失效重建，未复制代码。
- `B1NXiN/Capy-Proxy`（MIT）：参考 realtime 与 `/app` API 行为，未复制代码。
- `lvyunqi/capy2api-plugin`（MIT）：参考 side-thread + `jams/delete` 清理，未复制代码。
- `411304344/magpie-Capy` / `Johorion/magpie-Capy`（MIT）：参考 magpie 插件的公共 SSE 路径，未复制代码。
- `ThedoRap/free-riding-agent`（未附许可证）：参考 JS 版 Capy 协议移植与 side-thread 回合，未复制代码。

完整版权声明见 [NOTICE.md](../NOTICE.md)。
