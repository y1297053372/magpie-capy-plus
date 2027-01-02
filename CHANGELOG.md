# 更新记录

> 每个版本一节，**一条一行**，说用户能感知的变化。
> 每个版本记录新增、修复与升级注意；历史条目保留当时名称。

## 1.3.2 — 2027-01-03

- **Magpie 登录向导新增「一键自动配置 Capy 端」与文档结构重构**（file 与 SQLite 双后端全量语义测试均达 **3,566 项**通过，较 1.3.1 新增 14 项）：
  - `src/capy/adapters/capy/app-client.mjs` 新增 3 个零重试写入方法：`createMcpServer`（`POST /orgs/:orgId/mcp-servers`）、`enableMcpServer`（`POST /orgs/:orgId/mcp-servers/:serverId/enable`）与 `upsertMyCompactAt`（`PUT /orgs/:orgId/me/models/compact-at`）；
  - `src/capy/application/setup-guide.mjs` 新增 `BRIDGE_MCP_PAYLOAD` 与 `configureCapySetup`：仅在用户于 Magpie 登录弹窗内主动点击 **「一键自动配置（推荐）」** 后才执行写入（绝不静默写入），自动创建或启用 `bridge`（STDIO / All projects）占位 MCP，并将账号目录中免费长上下文模型的个人 `Compact at`（自动剥离供应商前缀为纯模型名）调高至模型上下文上限（如 `1,048,576`），不覆盖冲突的同名配置、不降低已有更高阈值；写完用同一短效 JWT 立即复查，配齐直接自动完成登录，保留 Magpie 双调幂等保护与 `dispose()` 立即中止；
  - `scripts/publish-npm.mjs` 固定向官方源 `https://registry.npmjs.org` 发布并在本地运行时透传交互终端（支持 2FA OTP）；
  - 精简重构 `README.md` 与 `README_EN.md`，将完整配置/环境变量/DSH 扩展与排障/已知限制拆分至独立文档 `docs/configuration.md` 与 `docs/troubleshooting.md`，并新增 GitHub Issue/PR 模板与 Social Preview 封面图。

## 1.3.1 — 2027-01-02

- **重构 Capy 登录后配置检测与 Magpie 窗口内原生引导**（file 与 SQLite 双后端全量语义测试均达 **3,552 项**通过，较 1.3.0 新增 28 项）：
  - 移除三种登录方式 `instructions` 中的冗长配置提醒，登录过程专注登录步骤与会话隔离说明；
  - 新增 `CapyAppClient` 三个只读配置查询接口（`listMcpServers`、`listMyCompactAt`、`listCompactAt`）与 `src/capy/application/setup-guide.mjs`（`createLoginSetupWizard` + Magpie 原生 `method.ask`）：通过「本机导入」或「浏览器登录」（45 秒无缝自动等待 + 慢登录优雅续等防 60 秒超时）完成登录后，自动核对当前账号/组织的 `bridge` 占位 stdio MCP 与模型 `Compact at`（`> 400,000`）；两项均已配齐时零额外步骤直接完成登录，缺失时直接在 **Magpie 原生登录弹窗内** 展示实时检测状态、缺失原因与 3 个原生按钮（「前往 GitHub README 查看图文步骤 ↗」仅在点击时打开浏览器、「我已配好，重新检测」、「稍后配置，直接完成登录」）；查询超时等未知状态按组织最多兜底提示一次（`setup-guide-shown.json` v2），自动跳过无头/CI/SSH/测试/Cookie 登录与刷新，保留直接调用 `authorize()` 的向后兼容并接入 `dispose()` 立即中止在途任务；
  - 在 Magpie 的 Capy 供应商顶部选项新增默认开启的「登录后自动检测 Capy 端配置并提醒」（`setup-guide`）开关，同时支持环境变量 `MAGPIE_CAPY_SETUP_GUIDE=0` 覆盖关闭；
  - 优化登录收尾延迟：`browser-login.mjs` 临时浏览器配置目录改用异步延迟清理（消除 Windows `EBUSY` 同步卡顿 ~600–1000ms），`login.mjs` 并行拉取 `/me` 与 `/organizations` 并以内存 `WeakMap`（`loginJwtOf`）把刚换出的短效 JWT 复用给紧随其后的配置实查，省去二次 Clerk 换票往返。
  - 优化 `auth.usage` 账号状态展示：调整顺序为「余额/免费模型 → 未配齐提醒 → 无头设备 → Token」（长串 Token 放末尾），仅在缺失时按需展示「占位 MCP」/「压缩上限」提醒、配齐后自动隐藏保持多账号列表清爽（与余额并发只读核对、2 秒限时、查询失败静默省略）；并将「无头设备」窗口装配移至 SWR 缓存读取之后，设备连接与 MCP 同步状态变化可即时刷新。

## 1.3.0 — 2027-01-02

- **Phase 0–3 架构收敛与多 Agent 真机联调**（file 与 SQLite 双后端全量语义测试均达 **3,524 项**通过，较 1.2.1 新增 136 项）：
- 统一消息事实层（`CanonicalTurnInput`）：网关在附件预处理后一次性生成规范化只读消息事实（`run.turnInput`），工作目录、合成工具结果、分支隔离、压缩尾部、历史投影、模型切换窗口与工具恢复全链路复用同一事实源，消除各层重复解析与判据漂移；下沉纯图片回声与截短记忆快照判据至兼容层，解除 `turn-projection` 对 `attachments` 的依赖。
- 消除 `scripts/setup-dsh-compaction-bridge.mjs` 中 658 行手工复制的主桥算法副本，改为安装期直接从 8 个纯生产 `.mjs` 模块确定性内联打包生成独立零依赖 CJS，彻底根除压缩桥与主插件双端摘要漂移。
- 收敛工具能力契约与不可变调用计划（`ToolDescriptor` / `CallPlan`）：从 `CAPABILITY_SPECS` 单源派生工具名单，修复 Shell 方言否定描述与图片文本化描述（UTF-8/Base64）误判，严格图片签名在直接 MCP/代理中共用输出约束，新工具超 40 个按批次续报不再吞漏，并以通用文件交付能力选择替代对 `present` 名称的硬编码。
- 收敛回合决策器与状态迁移（不可变冻结 `TurnPlan`）：宿主关闭状态迁移唯一收口至 `thread-fsm.mjs` 的 `planReusedPatch`，移除 `turn-reuse.mjs` 依据错误字符串反推分支授权的 `BRANCH_MISMATCHES` 改判，显式拆分 `branchReason` 与 `allowTrim`，并统一单根与存在无关兄弟分支时的切模型选支行为。
- 收敛双流交付状态机与控制面生命周期：`stream.mjs` 导出显式八阶段交付状态机（`DELIVERY_PHASE` / `createDeliveryState`）与不可变 `DeliveryOutcome`，由 `turn-stream.mjs` 统一 Realtime 与 Public SSE 的正文、工具、广告续订、压缩等待、失败与取消终态裁决，并补齐工具交付证明拒写时的本轮引用撤回；`response-guards.mjs` 对四类控制帧（`reasoning`/`keepalive`/`usage`/`compact`）保持透传不解除地区拒绝前缀等待；`realtime-events.mjs` 抽离 `createMessageDelivery` 解耦 `message_user` 交付状态机；`catalog.mjs` 抽离 `ModelCatalogService` 显式区分 `models`/`usage` 证据分级并阻止磁盘快照或旧可见缓存复活已下线模型；`http-gateway.mjs` 抽离 `RuntimeLifecycle` 与 `decorateHistoryTruncated`，集中管理宿主热重载排空（不提前关闭在途资源）、幂等 `dispose()`、延迟清理定时器清理及历史裁剪展示装饰。
- 真机联调修复：修复 `auth.usage`（`scope: "usage"`）吞掉 Clerk 换票 401 导致多账号池持续向失效账号派流的问题（现在明确 `isAuthError` 立即清理旧缓存并上报 `signIn: "expired"`，瞬态 503/429 仍正常查余额）；`history-digest.mjs` 规范化有效 JSON 工具实参对象键顺序、`tool-mapping.mjs` 对声明了 `replace_all` 的 `edit` 工具补齐默认 `false`，修复 Anthropic/Go 网关重排 JSON 键序与 Claude Code Zod 默认值在带尾随消息回填时触发误报 `409 echo_mismatch` 的问题。
- 在插件登录界面与 README 中补充三种登录方式的会话隔离说明：明确「浏览器登录」使用独立临时配置窗口生成独立 Clerk 会话、适合多账号共存不互顶，「本机导入」和「Cookie 登录」与来源端共用会话、在原端退出/切号会同步令导入账号 401。
- 修复普通用户正文夹带 `<environment_context><cwd>` 或目录文本覆盖有效工作目录头、工具结果后紧邻远程图片或附带追问图片回声被误丢、覆盖写误匹配追加工具、`from/to` 分页范围倒挂、Shell 读回退遗漏 `filePath` 与假全文件摘要、`apply_patch` 缺 `input` 解析、显式 `isError: false` 被正文错误模板推翻、工具结果尾随切模型通知断流失去恢复资格、旧快照缺 `firstPrompt` 误开分支、带前置客户端提示的 Claude 压缩摘要未命中 `auto` 切换、公开流累计短帧回退重复正文、以及 `setup-dsh-mcp-on-demand.mjs` 无 `yaml` 依赖环境解析兜底等问题。

## 1.2.1 — 2027-01-02

- 新分支续聊时若确实省略了较早的上下文，助手会在首轮正文或工具调用前提示一次。Chat Completions 和 Responses 的流式与非流式回复均支持，显式要求结构化 JSON 时保留原格式。
- 修复 DSH 长会话切回 Capy 时，新线程可能因提示词超过 100 万字符而持续返回 400 的问题。现在优先保留最新问题和近期上下文，跳过整条省略消息的附件。
- 修复 DSH 回退后切回 Capy 模型可能持续返回 409 的问题。确认旧宿主退出、工具桥空闲且能隔离旧批次或排除残留调用时，可另开线程继续新问题。旧工具结果和附件不会随分支重建再次发送，无法核实的并行批次仍保留现场。
- 修复热重载期间旧宿主刚交付工具、新宿主立即收到结果时，可能因快照落后而误报 409 的问题。完整回填可短暂等待旧桥安全退役，核验后只确认一次。
- 枚举模型时不再预连接设备，减少热重载时新旧宿主争用同一设备导致的断线。首轮对话仍会按需连接。
- 修复 Capy 已确认附件消息后仍需等待回合结束才能看到正文的问题，保留交付前的进度文字。
- 修复原生附件尚未交付就提前显示正文的问题，避免文件交付失败后出现两份答复或吞掉后续修正。
- 原生附件上传不受支持时明确拒绝，当前客户端允许使用 `present` 时提示模型先交付文件，再发送最终文字。
- 排队中的工具调用按实际参数、执行约束和当前能力复核。仅修改标题、说明或未用可选字段时仍可交付原调用，目标不唯一、目录或权限变化时停止交付。
- 修复工具回填带追问时 Bash 非零退出码被误判、图片结果丢失追问的问题。写回工具结果后，在原线程独立发送新问题和对应附件。
- 支持在核心历史和上次答复一致时只读核对时钟、运行环境、记忆及媒体占位变化。同步 DSH 压缩桥的分类和摘要，保留真实问题、工具记录和文件来源校验。
- 工具结果未确认、历史核对失败或恢复机会已使用等本地冲突返回不可自动重试的 409，提示先检查文件和进程。仅有快照、缺少问题和普通上游参数错误仍返回 400。
- 宿主重载后可凭交付证明、完整历史和整批调用回声一次性核对回填。纯回填只做本地确认，带追问时只在隔离文字分支发送新问题，不重新执行工具或转发旧结果。
- 通用 Read 支持显式声明图片输出。无声明时，当前工具桥可用唯一兼容的读取工具探测一次，收到有效图片后确认能力。仅返回文本时不重复探测。
- 支持按请求或指定工具声明 Bash 共同署名脚本的解析能力，优先于宿主开关。默认保留 `Co-authored-by`，剥离会失去脚本添加的署名，执行失败不会改写重跑。
- 修复 Claude Code、OpenCode 等客户端明确支持图片的通用读取工具被误拒的问题。专用读图工具仍优先，文本工具不能读图。专用读图工具描述中的安装图片库、不生成缩略图等操作建议不再被误判为能力否定。
- 修复 OpenCode 等客户端读图成功后模型仍看不到图片的问题。紧跟工具结果发送的文件名和图片会按完整名称、图片类型与调用编号配对，支持多张图片合并回传。归属不明确时不猜测。
- 在 README 已知限制中说明部分客户端会拒绝 Capy 的 Bash 共同署名脚本，以及关闭该脚本对 Git 署名的影响。默认行为不变。
- 修复 Windows 文件后端在多个进程同时保存、频繁读取会话时偶发的快照替换失败。读者检测到写锁后会短暂等待，减少因文件被占用而丢失保存进度的情况。
- 修复模型接口短暂失败、部分返回或空表导致免费 `-ads` 等模型从列表消失、聊天报 404 的问题。降级时保留已有模型和完整快照，下次请求立即重试，完整刷新后正常移除已下线模型。
- 修复同一工作区中静默的中断、超时或恢复标记长期拦截全新首轮的问题。只有严格不同的真实首轮且没有在途工具时才创建独立分支，兼容客户端与插件附带的额外上下文消息，原会话的恢复、历史和工具安全核对继续生效。
- 跳过上游断流或轮询到期后长期无人接收、尚未交付的工具调用，避免阻塞同一会话的后续操作。已经交付的工具仍可回填。
- 工具已在本地结算但结果送达超时时，网关返回不可重试的 409 并保留核对提示，避免自动重试掩盖原始错误。
- 支持在内存中转存经核验的裸 ULID 日志、结构化长输出和多段并行结果。任一原调用换代后，关联转存随之失效。
- 引导模型优先在当前工作目录创建脚本、中间产物和输出文件，保留用户明确指定的路径。

## 1.2.0 — 2027-01-01

- **M0–M5 根源性架构重构**：新增 `adapters/compat/{client-messages,client-identity}.mjs` 与 `adapters/capy/snapshot-reconciler.mjs`，统一客户端消息方言、Chat/Responses 会话身份与客户端目录提取，并让文件与 SQLite 两个会话后端共享版本 1 快照校验、容量淘汰和三方合并规则；删除各层重复的兼容正则、身份解析、快照合并和工具交付代码。
- 工具交付统一经 `sealToolCalls` 封存：先限幅工具参数、改写临时 worktree 中的框架文件路径、补齐调用编号并规范参数序列化，再计算 `replyHash` 和提交；Chat/Responses 流式与非流式共用同一封存点，工具结果带新问题的回填沿用同一调用。
- 主轨不再把模型正文中的工具 JSON 信封转为交付调用；只有显式关闭原生桥或实时的旧信封回退模式才启用嗅探与解析，并在交付前核对 `tool_choice`、声明名称和 `parallel_tool_calls`，旧信封 `toolHash` 按完整工具声明生成。
- 压缩尾部统一按被动更新判据识别真实问题；摘要本身及紧随其后的 Codex/Claude 独立环境或日期快照不再算新问题，必须另有真实用户问题才允许切换。
- 压缩与隔离相关实现继续收敛：`turn-projection.mjs` 提供正交的 `TurnInput` 事实与 `isUserPrompt` 判据，合成工具结果严格区分 `none`/`suspect`/`fork` 三态；`turn-reuse.mjs` 用统一的 `activitySnapshot` 在每次等待边界复核六类本机活动与宿主重启恢复条件；`buildProxyCall` 只对本机能力的完整工具别名改写路径，不再按服务前缀、关键词或签名猜测。
- 会话提交改为原子 `commitTurn`：新建、复用、轮换和分叉都在一次存储提交中同时写入条目与响应引用，拒写或冲突时条目、响应、代次、租约和淘汰通知全部回滚；`bind`、`bindResponse`、`replaceJamIfCurrent` 与 `commitInterruptedTurn` 统一复用该边界。
- 工具桥清理分为单调用 `finish`、桥上下文 `disposeContext` 与会话订阅 `closeSession` 三层；计时器回调携带上下文身份与定时器句柄守卫，迟到的超时、批量或 `onTimeout` 回调不能影响已换代的新桥或下一批调用。
- 内部长输出转存遇到多个同内容 ULID 来源时直接阻断写入并返回明确错误，不再任选其一；`unverified_repeat`、路径字段冲突与来源核验失败统一带 `isError: true`，避免被当作普通文件写入或非错误结果。
- 标准工具结果支持直接图片：Chat `role: "tool"` 与 Responses `function_call_output` 携带的图片按 `tool_call_id`/`call_id` 归属对应图片工具调用，不进入用户附件上传；同步兼容 Magpie 网关拆出的 `[From the result of <tool> (tool call <id>):]` 单条及并行图片回声，以及工具消息后的 DSH 图片回声。
- 真机联调修复：修复 `read_shell_fallback` 的 `shellQuote` 多余反斜杠导致纯 shell 客户端（如 Codex）在 Windows/POSIX 下 `require('"node:fs"')` 报 `MODULE_NOT_FOUND` 的缺陷（改用无双引号 POSIX `'\''` 转义）；将 DSH 首轮强制指令与初始 `<available_skills>` 提醒识别为被动上下文（同时保留进首轮提示词），修复同首句另开新 DSH 会话无法触发 `fresh_branch` 被 400 拦截的问题。
- 真机边界修复：普通助手答复后仅携带时钟、后台通知、记忆或快照等被动尾消息的请求，在新建线程、实时连接短暂退避或关闭线程复用路径下此前会静默新建线程；新增 `hasPassiveOnlyTail` 在 `decideTurn` 与 `turn-reuse` 的未命中复用分支统一拦截并返回 400 `snapshot_only`，原会话保持不变。
- 真机联调修复（OpenCode 原生 2 轮端到端）：`tool-mapping.mjs` 的 `isPowerShellTool` 此前仅匹配 `/powershell/iu`，漏掉描述中声明 Windows 下使用 `pwsh` 的 `shell` 工具（OpenCode），导致 Capy 原生 `bash` 注入的 POSIX 语法直接落入 `pwsh` 报 ParserError；现按平台识别描述中的 `\b(?:powershell|pwsh)\b`（Windows 下包装进 Git Bash，非 Windows 下描述仅限 `on Windows` 时不误包，且不误伤 `bash`/`sh` 工具）。
- Chat 与 Responses 共用请求体会话身份解析：显式 `conversation`/`session_id` 才授权增量输入，单独的 `prompt_cache_key` 只保留为候选会话标识，不再被 Responses 当作增量续聊依据；客户端工作目录提取同时排除 `tool` 输出，避免工具打印的目录快照污染工作目录。
- 客户端 HTTP 参数兼容默认放宽：`temperature`、`top_p` 及 Chat 的 `presence_penalty`/`frequency_penalty` 为合法范围内的非默认值时忽略并限频记录 `unsupported_parameter_ignored`，不再返回 400；设置 `MAGPIE_CAPY_STRICT_PARAMS=1` 可恢复严格拒绝，越界值、非法类型及其他不受支持的参数仍返回 400。
- **M5 脚本卫生**：8 个 DSH 压缩离线实验模块归档至 `scripts/experiments/dsh-compaction/{evidence,history,inbox,loop,relay,resume,trial,turns}.mjs`；`setup-dsh-mcp-on-demand.mjs` 去除本机硬编码路径，支持 `--dsh-dir`、`DSH_APP_DIR` 并保持 BOM/CRLF/无末尾换行往返还原；生成的压缩桥与生产消息摘要及 `message_user` 清洗算法保持一致。
- 新增 118 项离线回归（含 `m1-delivery-contract`、`m1-tool-safety-and-params`、`m15-commit-contract`、`m2-turn-input-and-compat`、`m3-isolation-and-plan`、`m3-tool-bridge-lifecycle`、`m5-scripts-hygiene` 及真机发现的 5 项回归），file 与 SQLite 双后端全量语义测试均为 3062 项通过。

## 1.1.6 — 2027-01-01

- Claude Code、Codex、OpenCode、DSH 及无会话头的客户端带着完整工具历史另开对话时，可在独立线程提问。首轮只用文字回答，原会话仍能接收自己的工具结果。
- 工具仍在执行时，可从已核实的历史位置撤回或改问。编辑最近的助手答复后，插件会保留改写另开分支，无法核对时提示用户。
- 同一请求同时带工具结果和新问题时，明确匹配的回填照常结算。归属有歧义时默认隔离或拒收，可设置 `MAGPIE_CAPY_RQ_AMBIGUITY=reject` 拒绝歧义请求。
- 后台任务通知和单独快照不会触发追问。正常记忆换位和压缩切换仍会随问题发送已核实的最新记忆与环境更新。
- 仅下载本轮需要的附件。过期的历史链接不再阻塞独立分支，同名文件更换内容或地址时会重新核对历史。
- 修复多个子代理共享 Magpie 会话头时串用线程或工具结果的问题。保留客户端原生身份，单独使用原有会话头的方式不变。
- Responses 的 `previous_response_id` 只允许对应执行者续接当前历史节点。旧编号不能提交新问题或结算后续工具。升级后如旧引用缺少版本记录，请去掉引用并重发完整历史。
- 补齐无会话头和 Responses 增量请求的工具批次核对。回填逐项核对交付归属，取消、超时或断流后仅在证据充分时恢复追问，避免重放旧操作。
- 修复 Responses 原样回传完整 `output` 时因空 `message` 和后续 `function_call` 分开而误报 400 的问题。并行工具和附件保留原始消息位置。
- 新增 68 项离线回归测试（跨 Agent 分支矩阵 33 项、不可变响应引用与阶段 2 基础加固 35 项），file 与 SQLite 双后端全量语义测试均为 2,944 项通过。

## 1.1.5 — 2027-01-01

- 修复 DSH 主会话工具仍在执行时打开侧边对话遇到 503 或误回填主线程的问题。核验完整历史和继承占位结果后，侧边对话使用独立线程，首轮只做文字答复，后续可正常使用工具。
- 修复上游逐调用显式取消过长等待工具（约 146–148 秒）后，客户端真实回填或后台任务通知持续返回 400「找不到对应的待处理调用」并形成死循环的问题：桥内区分 `settlementReason`（`client_result`/`upstream_cancel`/`tool_timeout`/`missing_result`/`declaration_changed`/`unregister`/`caller_abort`/`fail_all`）并保留有界终态记录；纯迟到回填和后台通知仅做本地确认（不重执行/不覆写取消终态），真实新追问经只读探测后创建独立文字恢复分支；后到 pending 保留不误杀；新增脱敏观测 `invocation_cancel` / `invocation_poll` / `late_tool_return` 及 `settled` 的 `settlementReason`；新增 53 项离线回归测试，file 与 SQLite 双后端全量语义测试均为 2,875 项通过。

## 1.1.4 — 2027-01-01

- 修复无独立窗口 UUID 客户端（如 DSH 经 Magpie 按首句合成 `x-magpie-session`）用相同首句开全新首轮对话时撞上旧会话键被 400 拦死的问题：无 `assistant`/`tool` 历史且非精确回退前缀（或命中前代已退出宿主死记录）时，自动在同 `declaredScope` 下创建独立新分支线程，保留旧会话不覆盖且后续续聊按前缀精准路由。
- 修复「在新对话中分支」在长会话或故障 `heldTool` 会话上被拦死的问题：经历 `memory_shift` 后通过 `sentHistory.shiftPoint` 重新核验并保留合法回退边界，不再清空 `rewindPoints`；对前代已退出宿主留下的死 `heldTool` 记录，在无工具回填、无本机在途待办/预留且从完整答复后分叉时允许创建独立分支线程（并过滤旧工具调用参数/结果防止重放）。
- 修复热重载短暂重叠写入导致新宿主永久报「此实例的会话记录与本机快照不一致」的问题：仅在确凿核实磁盘差异来自已退出的前代宿主进程且本机该分支族无未落盘活跃状态时自动刷新冷基线，存活异进程并发修改仍严格拦截。
- 将默认工具等待上限 `MAGPIE_CAPY_TOOL_WAIT_MS` 由 10 分钟（`600000` 毫秒）提高至 15 分钟（`900000` 毫秒），避免与 DSH 等客户端默认 600 秒自动转后台阈值同点撞车导致回传晚数秒触发超时 400；同时将 `/v1/invocations` 长轮询单次 `wait`/`hold` 上限由 60 秒收紧至 30 秒（`INVOCATION_MAX_WAIT_MS = 30000`），避开 60 秒网关断流边界；新增 59 项离线回归测试，file 与 SQLite 双后端全量语义测试均为 2,822 项通过。

## 1.1.3 — 2026-12-31

- 对齐 Capy 官方 `/v1/invocations` 长轮询协议，支持 `POST`/`GET` 的 `wait` 与 `hold` 查询参数：工具在窗口内未完成时按时返回 `HTTP 200 { status: "running" }`，彻底消除长耗时客户端工具（超过约 3 分钟）每 35 秒触发一次 `device_response_dropped` 并在 5 次后被云端放弃的问题。
- 新增无活跃响应流兜底看门狗：工具回填结算时若已无存活轮询流，在宽限期（默认 30 秒）内既未被云端新 `GET` 取走也无实时流推进事件时，主动以明确错误结束，不再靠 15 秒 SSE 保活无限挂起。
- 修复 `RealtimeClient` 收到 `turn-end/settled` 后若紧跟缺省/未知 `status` 的 `run-end` 误清结束计时器导致流挂起的问题；`provider-error` 优先识别官方结构化 `classification: "ad-required"`（含嵌套 `error.classification`）。
- 修复 `mcp_sync` 忽略 `params.jamId` 导致无外层头时误退回全局工具清单的问题（外层与参数冲突时直接拒绝）；修复设备隧道流 `reset` 后迟到二进制分片未归还连接级 `streamId: 0` credit 的窗口泄漏问题。
- 修复多项应用编排与网关可靠性边界：工具超时中断增加有界 `AbortSignal` 超时（默认 5 秒）防止永久锁死 jam；`recoverStaleHeldTool` 自愈补齐隧道预留核对；网关 POST 请求体读取响应 `AbortSignal` 取消，鉴权加载失败纳入统一错误响应编码；复用线程二次订阅普通等待接入 `untilAbort`。
- 新增 42 项离线回归测试，file 与 SQLite 双后端全量语义测试均为 2,763 项通过。

## 1.1.2 — 2026-12-31

- 浏览器登录在未设置 `MAGPIE_CAPY_BROWSER` 时优先探测并使用系统默认 Chromium 系浏览器（如 Windows 默认 Edge / Chrome / Brave / Vivaldi 等），非 Chromium 默认浏览器时安全回退到候选列表。
- 优化 Magpie 四个插件选项的标题与说明，改用更直白的中文并明确标出「默认开启 / 默认关闭」与适用人群，区分通用压缩切换与 DSH 专用压缩桥接。
- 在 `README.md` 的 Capy 端设置章节补充 4 张配置图文截图（添加 `bridge` 占位 MCP、连接成功状态，以及调高模型 `Compact at` 前后对比），并在 README、登录提醒与 `doctor` 自检清单中明确标注 `Settings → Models → 右上角 Catalog` 入口路径。
- 补齐 GitHub Release `v1.0.1` 页面中 `v1.0.0` 里程碑大版本完整更新日志；file 与 SQLite 双后端全量语义测试均为 2,721 项通过。

## 1.1.1 — 2026-12-31

- 精简 Magpie 市场简介，在卡片前段说明通用 Agent 适配、Capy 免费模型与工具桥接、`bridge` MCP 配置和压缩阈值设置。
- 合并 `ads_not_loaded` 的重复引导，保留线程链接和等待时长，并在已有中文操作指引时停止追加重复文案。
- 在 Magpie 额度卡片显示无头设备的 MCP 同步状态，区分已同步、未检测到同步和尚未需要同步。
- 润色四个插件开关和三种登录引导，说明 `node -e 0` 占位 MCP 的用途与 `Compact at` 上限设置。
- 移除空壳 `auth.checkin` 钩子（Capy 无每日签到），避免 Magpie 供应商页面显示无效的签到开关与按钮。
- file 与 SQLite 双后端全量语义测试均为 2,720 项通过。

## 1.1.0 — 2026-12-31

- 仓库与包名由 `magpie-capy-plus` 正式更名为 `magpie-capy-bridge`（与品牌名 `CapyBridge` 统一）；GitHub 自动重定向旧仓库地址，`provider id`（`capy`）、环境变量前缀与状态目录保持不变，老用户无需迁移凭据或会话。
- 混合账号的付费余额耗尽后，当前账号目录确认的免费模型仍可正常参与路由。额度卡片兼容多种美元与美分余额字段，并单独显示免费模型状态。
- 新增一键自检 `node scripts/doctor.mjs`，可离线检查运行时、存储、缓存、Git Bash 和代理配置，并核对 Capy 端设置。
- Chat 和 Responses 流在长时间无输出时发送 SSE 保活注释。新增默认关闭的广告等待开关，遇到广告未加载时可打开原线程网页并在同一线程尝试续跑。
- 仅提供 Shell 的客户端可通过 Node 读取文本文件。写入和编辑会按客户端声明传递版本条件，减少覆盖并发修改的风险。
- 创建线程缺少机器信息时补查一次详情，补充上下文压缩诊断信息，并改进广告拦截和设备升级提示。
- 新增 64 项离线回归测试，合计 2,717 项。

## 1.0.1 — 2026-12-31

- 为 v1.0.1 重写 `README.md`，整理安装与登录步骤、Capy 端设置、客户端接入指南和常见问题。
- 对齐 Capy Desktop `0.14.1` 的设备隧道关闭码。收到 4000（拒绝连接）或 4001（要求升级）时退避 60 秒，保留原配对。4001 还会触发版本探测。
- 设备隧道按每流 256 KiB、每连接 2 MiB 的窗口收发数据。收到 `credit` 后继续发送，收到 `reset` 后停止该流回包，避免迟到响应和工具重放。
- 从 routing 补录免费模型时跳过已禁用或失效的凭据及未勾选的模型组，兼容缺少这些字段的旧目录。
- 续发消息时省略空附件和无值的编辑、切换及重试字段，保留显式选项，同一投递的重试沿用原 `clientKey`。
- 将桌面端冷启动及探测失败时的默认回退版本更新至 `0.14.1`，Chromium 和 Electron 版本保持不变。
- 新增 38 项离线回归测试，合计 2,653 项。

## 1.0.0 — 2026-12-31

**里程碑正式版：核心架构重构、SQLite WAL 持久化、短效 JWT 自动续票、Capy 云端自动压缩续流韧性、全客户端跨 Agent 压缩切换、宿主换代安全恢复与全链路安全深审**

> 升级提示：`provider id` 仍为 `capy`，环境变量、协议头与状态目录完全兼容 `0.5.0`。在支持内置 SQLite 的运行时（如 Magpie Bun / Node 24+）下会自动无损导入旧 `threads-*.json` 到 SQLite WAL 存储；新增默认开启的 Magpie 布尔插件选项 `compaction-switch`（跨客户端压缩自动切短线程）。建议按 README「Capy 端必配与推荐设置」检查占位 MCP Server 与 `Compact at` 上限设置。

- P0 修复 Capy 云端自动压缩后已受理消息被误中断或重复投递的问题。实时流和 `getJamEvents` 仅提取 `kind: "compact"` 的白名单元数据，不输出或记录摘要正文。保留 `sendMessage` 回执，确认压缩后限时等待续流。新增 32 项回归测试。
- P1 扩展 `CompactionBridge` 检查点匹配，兼容 `UU`、`UAU`、`UAUAU`、`UUAU`。`compaction-detect.mjs` 识别跨客户端压缩摘要，核对工具状态、记忆换位与编辑回退后安全切换短线程。Magpie 布尔插件选项 `compaction-switch` 默认开启（`auto`/`off`），环境变量 `MAGPIE_CAPY_COMPACTION_SWITCH` 优先并支持 `auto`、`always`、`off`。新增 55 项回归测试，合计 2615 项；同步补充 `README.md` 的 Capy 端质量调优设置指南。
- 修复排队或广告预检耗时较长时误报「Capy 登录已失效」。短效 Clerk JWT 最多缓存 35 秒，并在 `exp` 前 20 秒停止复用。会话链路遇到 401 鉴权失效时自动换票重试一次，普通和摘要实时流续期时强制换票。
- 继续严格阻断未映射的 Capy 原生工具。拒绝消息最多列出 16 个当前客户端工具名，文件操作优先提示已声明的命令和补丁工具。两项修复共新增 35 项回归测试。
- R1 新增 `src/capy/domain/thread-fsm.mjs` 四态线程状态机和 `src/capy/application/turn-projection.mjs` 统一消息投影。取消时保留已核对的回退点，工具回填与历史对账各自按原始消息下标校验，新增 52 项测试。
- R2 将 `device-tunnel.mjs` 从 1139 行精简到 583 行。连接与流管理留在传输层，`device-tunnel-frame.mjs` 负责分帧，`invocation-router.mjs` 统一处理调用、取消、恢复限制与工具分发，新增 9 项测试。
- R3 将 `chat.mjs` 从 875 行精简到 314 行。`turn-stream.mjs` 统一投递、实时流与公开流收尾，`legacy-tool-envelope.mjs` 隔离旧信封策略，`tool-mapping.mjs` 用声明式能力表 `CAPABILITY_SPECS` 统一工具匹配和参数转换，新增 34 项测试。
- R4 新增零第三方依赖的 SQLite WAL 会话存储。`sqlite-adapter.mjs` 按需加载 `bun:sqlite` 或 `node:sqlite`，`store-factory.mjs` 选择后端，`sqlite-conversation-store.mjs` 无损导入旧 `threads-*.json` 并按行更新。Magpie Bun 默认启用，真机热重载已验证。Windows 双进程写入 160/160，零 `EPERM`，新增 19 项测试。
- 修复 Windows 上并行读取时短暂占用导致会话快照保存失败的问题（F1）。替换前核对锁，短暂失败后有界退避并复核磁盘基线。
- 修复 MCP 工具结果截断时拆开 UTF-16 代理对的问题（F2）。头尾完整保留字符，按实际切点计算省略量。
- 修复 MCP 文本预算小于 200 时重复拼接原文的问题（F3）。先应用 200 的最低有效预算，未超限时原样返回。
- 修复卸载 DSH 压缩桥接时误删既有空文件、纯空白文件或纯 BOM 文件的问题（F4）。重复安装后仍可逐字节还原。
- 新增 57 项永久回归，覆盖并发保存、取消与恢复、隧道分帧和双 jam 工具隔离，含 12 组 15C + 15D 压缩提交后紧接动态环境更新与新问题的双端环回回放。
- 修复普通取消（499）或网络断流（`keepForError` 且未发生已结算工具批中断）误清空 `rewindPoints` 导致后续同长度改问或附带提示词建议后报 400 `no_rewind_points` 的问题（Codex / Claude Code 真机复现确认，+1 项回归）；同步将面向模型的 4 处工具/目录文案去 DSH 硬编码（`Client tools bridged by CapyBridge`、通用 `capy_bridge_call` 描述与工作目录说明，新工具通知按当次 `mcp_sync` 实际 `serverKey` 动态显示 `tools.<serverKey>.capyBridgeCall`）。
- 路线 0 宿主换代安全隔离恢复与 Codex CLI Windows 适配闭环（真机全通，+6 项离线回归）：① 完成阶段 10D 断线重连协议实探——`4002 displaced` 重连后云端虽会向新连接发 `GET /v1/invocations/<id>?wait=0`，但跨进程延迟回包无法稳定推进 jam 且违反防重表仅落盘摘要的隐私边界，定案不跨进程接管原桥；② 实现「宿主换代安全隔离恢复分支」：`ConversationRegistry` 为挂起工具落盘 `ownerPid` 并在 `dispose()` 落盘 `hostClosed: true`，新宿主确认旧宿主已退出或正常关闭、本实例无 pending/预留且原线程只读探测为 `idle`/`failed` 时，裸回填旧结果仍拒收 400，而在用户追加具体新问题后进入首轮纯文字隔离恢复分支（记录 `host_restart_recovery` 与 `recoveryAttempt`，绝不重放旧工具）；同时修复 `recoveryTextOnly` 拦截新建恢复线程必需的 `worktree_ensure`/`worktree_list` 导致云端挂起的真机缺陷；③ `http-gateway.mjs` 的 `extractDshWorkDir` 新增解析 Codex CLI `<environment_context><cwd>...</cwd></environment_context>`，`tool-mapping.mjs` 明确锁定 Windows `exec_command` 走 Git Bash 经 PowerShell 包装而不传 `shell`（实测传 Git `bash.exe` 会被 Codex 映射至 WSL `system32\bash.exe`），在 `-s danger-full-access` 下跑通 `codex exec` + `codex exec resume` 两轮同 jam 读写闭环。
- 真机联调修复与补强（套件 A–E 全通，+2 项离线回归）：① `bootstrap-probes.mjs` 补齐 Capy 新增的两条只读 `git ls-files` 开场探针（`AGENTS.md` 与 `.cursor/rules/*`/`.capy/rules/*`），同时匹配 Capy 临时 worktree 与已重定向的 `clientRoot`，消除首轮探针泄漏；② 修复阶段 11 `~/.capy/tool-outputs` 两处真机不匹配——在严格核对同设备+同 jam+已成功结算 26 位 ULID 源+精确正文（含固定命令成功尾注）且 ≥4 KiB（先经异号重复保护）时认领进内存，同时识别 Windows 下模型回读日志时展开的本机主目录路径（`form: "home"`），实现 136 KiB 大输出全内存转存与 `read` 分页回读且项目目录零新增 `~`；③ Magpie 插件选项新增默认关闭的 `compaction-bridge`，支持运行期热开/热关并自动同步本机环回接收端与发现文件，真机实测 15C 双向压缩使 Capy 云端输入从 40,701 实降至 23,114（净降 17,587 tokens）。
- 阶段 21D 完成认证、附件、目录与工具服务层共 18 个生产模块防御性深审（新增 24 项审计回归），加固附件并发去重与畸形/空 data URL 校验、目录去重与免费优先、用量/登录/Clerk/Cookie/JWT 结构校验与凭据零回显、工具信封流式解析与 64 KiB 上限、工具输出分页与 TTL 过期回收、Jam 订阅并发等待与提前关闭清理、CDP abort 监听器释放及损坏模型快照降级恢复。
- 阶段 21C 完成领域层与通用工具共 11 个生产模块防御性深审（新增 60 项审计回归），修复 `domain/chat` 裁剪拆断 UTF-16 代理对/破坏并行工具配对/孤立结果与极小预算空串、`domain/errors` 非法状态回退与出口脱敏（保留 MCP 名称与 409 语义）、`domain/model` 匹配优先级与歧义拒绝、`domain/account` 分隔符碰撞、`domain/context-usage`/`net`/`workspace` 边界校验，以及 `credential` 对象键规范化指纹、`quota` 日历/数值校验、`refresh-lock` 异常时钟/零回放和 `usage-cache` 迟到回写隔离。
- 阶段 21B 完成平台与脱敏安全底层 9 个模块防御性深审（新增 101 项审计回归），修复 `proxy-fetch`/`proxy-websocket` 并发初始化竞态、Windows 代理映射与 `NO_PROXY` 端口/IPv6 匹配、`guarded-fetch` 跨源凭据/请求体拦截、DNS 超时与流后取消监听器即时释放、`http` 超时释放流、长 `Retry-After` 重试与 16 MiB/64 KiB 响应上限及脱敏、`dpapi` 零回显与 1 MiB/CRLF 边界、`state-file-lock` 异常空锁清理、`memory-cache` 特殊键/容量/时钟边界、`token-estimate` 异常输入防崩溃及 `redact` 漏脱敏与循环对象防护。
- 阶段 21A 将 `chat.mjs`（1451 → 875 行）中的会话引用复用、选支、探测、来源复核与工具恢复逻辑抽离至 `turn-reuse.mjs`（714 行，100% 行/函数覆盖），修复自愈争锁、无附件重建重取锁、补传前租约校验与压缩票据重复释放；为 `tool-session.mjs` 的 `watchDeviceStall` 增加外部 `AbortSignal` 立即退出、可选独立 `deviceStallClock` 与迭代器安全收尾（新增 62 项直测）。
- 阶段 20D 完成阶段 15C–17 六大核心模块交叉审计，修复 `finishBridge` 并发误注销他人新桥及无桥空引用、`thread-transition` `hasJam` 抛错漏释锁、`compaction-bridge` Bearer 大小写敏感、`http-gateway` 非法 UTF-8 静默替换与外部日志器异常外泄，以及 `iterator.return()` 异步拒绝未捕获共 7 处缺陷。
- 阶段 20C 完成 Capy 适配层与持久化可靠性审查，修复 `client-version` 原子落盘/串行写入/超时释锁/版本解析与告警回显、`app-client` 与 `public-client` 取消语义与 `Retry-After` 保留、`ads_not_loaded` 误分类、空 NDJSON 遮蔽、`conversation-store` 批量校验与异常脱敏及 `machine-path` 容量/TTL 边界共 17 处缺陷。
- 阶段 20B 完成协议层与请求选项深度审查，修复并行工具参数序列化失败部分交付、Responses 超长消息栈溢出、空 `delta` 吞 `final`、多模态附件丢失、用量归一化与估算字符串拼接、UTF-16 代理对撕裂、4 处 SSE 分片 bug、Responses 标准扁平 `text.format` 兼容及超安全整数令牌上限共 15 处缺陷。
- 阶段 20A 继续深挖 `chat.mjs`（1710 → 1451 行），拆出 `context-rotation.mjs`、`turn-prompt.mjs` 与 `turn-finalize.mjs`（3 模块均达 100% 行/分支/函数覆盖），并修复提交异常延迟解锁、工具绑定冲突后旧流误中断下一轮及新建线程工具提交异常误入公开流 3 处并发缺陷。
- 阶段 19C 将无状态消息摘要、图片占位过滤、运行时记忆识别与历史偏移核对纯函数从 `conversation.mjs` 拆至 `history-digest.mjs`，保留原全部 20 个导出引用一致。
- 阶段 19B 将实时事件帧解析、错误映射、半截 JSON 提取与多步用量统计从 `realtime-client.mjs` 拆至 `realtime-events.mjs`，修复畸形 `llm-event` 提前清除结算计时器、跨轮未清 `messageInputs` 缓冲及 `mapProviderError` 非法输入抛错问题。
- 阶段 19A 将远端线程探测、错误映射、JWT 缓存与压缩摘要流从 `chat.mjs` 拆至 `thread-ops.mjs`，修复 `waitForIdle` 等待不响应取消、`preflightThreadAd` 漏抛非 `DOMException` 取消错误及摘要清理回调异常掩盖主错误的问题。
- 阶段 18B 将工具映射、路径改写与结果整形从 `tool-bridge.mjs` 拆至 `tool-mapping.mjs` 与 `tool-result-shaper.mjs`，补齐代理路径 Windows spool 清洗、参数快照隔离与空白图片过滤。
- 阶段 18A 将宿主硬件探测、`FileSecretStore` 与无头机器工具从 `device-tunnel.mjs` 拆至 `device-host-info.mjs` 与 `device-machine-tools.mjs`，修复命令审计缺少 `redact` 导入、凭据保存失败残留临时文件及 `file_read` 目录守卫。
- 阶段 15D 新增可选、可一键卸载的 DSH 压缩桥接脚本 `scripts/setup-dsh-compaction-bridge.mjs`（生成独立 Cordis 插件），自动跟踪手动/压力/溢出压缩的摘要隔离与检查点提交，具备并发引用计数保护与 `llm` 动态重载绑定，默认不安装。
- 阶段 15C 新增默认关闭的本机鉴权压缩桥接接收端，支持隔离已登记的摘要请求，核验提交的检查点后切换到短线程。

- 阶段 17 精简 `index.mjs`，将宿主 HTTP 网关抽到 `http-gateway.mjs`，修复省略取消信号时用量补读失败和事件流报错的问题。
- 阶段 16B 将工具桥订阅、一次结算、流内工具交付与掉线探测集中到 `tool-session.mjs`，修复未配置工具桥时读取上下文报错的问题。
- 阶段 16A 将工具回填校验与故障恢复判定集中到 `tool-recovery.mjs`，补齐核对点缺失和交付证据不足时的拒绝检查，保留原桥一次结算与迟到调用保护。
- DSH 离线回放增加模型失败、自动重试和取消对照。能核实新一轮来源时只发送新问题，已有部分输出或失去原观察者时停止恢复。线上行为保持不变。
- DSH 离线回放新增切换失败后的短历史续聊对照。模拟线程会拦下结果不明的原问题重试，核对来源后只发送追加的新问题。线上行为保持不变。
- DSH 离线回放增加连续两次压缩的验证。纯文本会话追问并重载后，可核对第二次压缩的输入、保留内容和答复归属。未启用线上切换。
- DSH 离线回放增加跨实例创建防重验证。模拟创建结果不明时，重启后不会重复创建，原线程仍可接收普通追问。生产切换保持关闭。
- DSH 离线回放可检查摘要是否影响原会话、缩短后的线程能否继续追问并回填新工具，以及切换失败后原会话能否继续使用。实际插件尚未启用压缩切换。
- DSH 离线回放新增跨进程核对，可检查并发摘要、重放、断线和重启后是否误用其他请求的结果。线上压缩行为保持不变。
- DSH 离线回放可区分手动压缩成功、没有可压缩历史和保存失败，并对照自动压缩复测结果，检查重复请求或其他会话的结果是否会被误用。
- 扩展 DSH 压缩离线回放，可检查 SDK 发出的请求、替换范围、保留尾部与原会话分支，并复现保存失败和替换后仍超阈值的情况。未启用自动切换。
- 修复线程切换可能误用已有线程或覆盖其他会话响应 ID 的问题。遇到冲突时保留原映射并返回失败，工具恢复已发起时仍保留防重复创建记录。
- 修复 DSH 撤下旧记忆后，追问同时附带新记忆、运行环境等更新时可能误报历史回退的问题。插件核对分支、前文、答复与工作目录后按原序续发。仅收到已识别的更新或重复提交同一记忆回合时不再发送。
- 增加可选的 DSH 手动及自动压缩离线回放，检查用途传递、历史替换和候选输入大小。默认线程切换策略保持不变。
- DSH 更新记忆快照后，能唯一核对历史和答复的分支可继续追问。若原线程消失、会话映射已变或仍有在途工具，插件会停止本次续聊，避免向新线程重发历史。
- 修复 DSH 更新带注释记忆快照后，正常追问可能被误判为历史回退的问题。新记录可核对剩余历史及上一条答复，单独的快照不再作为问题发送。
- 修复带序号和命令成功尾注的内部转存漏判。能核对的结果在内存中完整读写。编号不明且命中重复长输出保护时，明确报告未写入，避免将相同内容再次交给客户端。
- 重试旧工具结果时，若原桥确实还在等待下一批结果，提示检查上一条回复是否中断。旧结果不会再次结算。
- 整批工具结果在本地结算后遇到内置工具熔断或实时流中断，保留完整历史并在原目录追加问题时，插件可核对记录后在原线程恢复。首轮只回答文字，不重发旧工具结果。恢复问题已尝试发送但答复记录未保存时，插件会提示核实，不自动重投。
- Capy 内置工具通知超限时，提示会区分累计次数、最后一项的同名次数和中断请求结果，并根据当前客户端的声明与调用限制给出指引。插件不会因收到网页工具通知再发起同名调用，中断请求失败后也不会在收尾时重复中断。
- 回传工具结果时，实时连接握手可以使用原有的 12 秒连接时限。订阅确认最多等 5 秒，两段合计最多 12 秒。连接慢时无需提前重试回填。
- 旧工具批次前多出一条独立的 DSH 时间提醒时，若去掉该提醒能核对完整的原历史，插件可继续检查能否在原对话恢复。其他消息和附件仍按原位置处理。
- 原 DSH 对话带着冲突历史、旧工具结果和新问题时，可在核对通过后自动切换 Capy 内部线程。恢复首轮只用文字答复，旧调用不重放，后续可正常追问和使用工具。
- 创建恢复线程前在会话快照中登记本批次的尝试。并发请求、重载和创建结果不明时不重复创建，保留原线程和响应引用。
- 工具结果随附的前文与原会话记录不符时，错误提示会说明重复追问为何无效，并给出从完整答复分支或在新对话中引用原对话的办法。
- 修复快速追问时旧响应可能关闭新订阅、取消时误中断下一轮，以及多批并行工具排队时遗漏后续调用的问题。工具回填会先确认实时订阅，连接失败时保留尚未超时的待办。
- 工具等待超时后，在原对话追加新问题时，插件可在确认整批调用都已超时且原线程可用后只发送新问题。旧结果不会再次结算，重复提交同一份历史也不会再次发送问题。
- 工具结果迟到时，能核实超时的调用会显示本地等待上限和检查步骤。原因不明时保留风险提示，缺少并行工具结果时不再要求直接重跑。
- 常见错误会提示具体处理方法，区分会话忙碌、待审批、设备离线、历史冲突、参数拒绝、附件失败和账号限制。上游指定限流等待时间时会显示秒数。
- 能核对原调用和正文的 Capy 内部长输出改用内存转存，支持分页读回，避免在项目中创建 `~/.capy/tool-outputs`。未核实的文件操作仍走原流程，已有目录不变。
- DSH 命令卡片自动生成的说明直接显示命令摘要，去掉 `Run shell command:` 前缀。
- 修复新会话回退改问后持续返回 400 的问题。能核对历史与原答复时保留原会话并另建分支。旧记录缺少依据时仍会提示如何恢复。
- 修复多个插件实例保存同一账号的不同会话时可能覆盖新进度、丢失响应引用或恢复已删除映射的问题。新增脱敏工具交付日志，便于区分连接切换和回填失败。
- 修复宿主切换、超时或取消后，工具结果可能反复触发会话忙碌错误或被当作新消息发送的问题。无法确认结果时提示先核实执行状态，避免重复操作。
- 工具调用防重摘要写入状态目录，重启后仍能识别有效期内的同号调用。落盘内容不含调用参数、结果或认证资料。
- 修复多个进程争用时可能重复执行工具、误取消其他会话调用或返回旧结果的问题。无法安全登记新调用时返回结果未知。
- 续聊只上传本轮附件，缓存过期后也跳过历史文件。原线程缺失而需要完整重建时，按原顺序补齐历史附件。
- 修复等待人工确认后再次请求可能跳过状态检查的问题。权限或文件缺失也不会再触发补传历史和重建线程。
- 修复重启或多处改写历史后只发最后一个问题、静默漏掉编辑的问题。无法核对前文时保留原会话，提示恢复历史或另开会话。
- 续聊时不再把单独的 DSH 时间或记忆快照发成用户问题。仅移动系统消息后仍可定位新增附件和回填工具。
- 修复实时步骤缺少部分用量时漏报输出、推理或缓存读写的问题。Chat Completions 和 Responses 的流式、非流式输出均按字段补缺。
- 修复缺失用量被当成零、实时空步骤漏记总用量的问题。新增脱敏对账日志，沿用原用量优先级和查询次数。
- 无会话标识的请求按目录、历史和上轮回复核对，同首问分支可在重启后分别续聊。旧缓存缺少依据时可能首次重建。
- 整理后的消息发送失败时保留原前缀。识别出回退或只剩快照时提示补充问题。超长提示词优先为本轮问题留出空间。
- 可选轮换会核对上一轮答复。持续处于阈值以上时，冷却到期也不会反复重建。
- 补充宿主切换组合回归，确认新实例拒绝无法核对的旧工具回填，仅允许带有效响应引用的增量追问进入自愈，旧桥未交付调用保持挂起。

- 原生工具桥冷启动时也通过 MCP 提供额外工具，避免首轮混入旧 JSON 信封。命令、文件或图片先返回时，新工具通知保留到下一条 MCP 文本结果。
- 修复并行会话和重启后借用其他会话工具表的问题。显式清空工具表仍可回填旧结果，排队调用交付前重新核对声明、参数和目录。
- 关键词或规范化名称匹配到多个工具时拒绝猜测。保留客户端明确的工具失败标记、显式超时单位和非临时工作区的绝对工作目录。

- 纯推理结束时提示未收到最终答复，断流不再误报完成。两种协议的流式和非流式都保留工具调用前的正文和推理。
- 修复复用会话时遗漏 JSON 格式要求、跨分片长度计算不一致和取消时重复中断的问题。
- 并发上传相同附件可共用传输，部分失败后复用已确认文件。并行读图按调用编号回填，已识别的远端附件不再派给本机文本读取工具。

- 区分本地占用、远端运行、设备离线和状态未知。会话探测共用重试预算，遇到限流立即返回退避提示。历史整理时不会抢占仍在运行的线程，延迟清理前会重新核对账号和待办。

- 修复会话状态检查异常后持续报忙的问题。排队时取消不再发送消息，旧请求也不会解开新请求的锁或根据过期的等待状态中断线程。

- 修复重连后同一工具请求可能被重复执行的问题，隔离不同会话的查询与取消，避免已取消或超时的调用再次交付。

- 修复设备断线后旧工具结果误发到新连接的问题。重连后仍可查询原调用结果，明确报告未知流的 4003 最多自动重连 3 次。
- 显式配置 `MAGPIE_CAPY_CONTEXT_WARN_RATIO` 或 `MAGPIE_CAPY_CONTEXT_WARN_TOKENS` 可单独启用预警。只有绝对预警值、缺少窗口或已超过服务端阈值时也能记录。仅开启轮换时，预警比例默认取 0.8。
- 修复可选线程轮换开启日志时的异常。轮换默认关闭，正数绝对阈值可独立启用。增量、历史不完整或有工具待回填时推迟轮换。新线程正常完成或首次交付挂起工具后使用最新响应 ID 续聊，旧 ID 失效。创建、执行或绑定失败保留原映射。
- 修复 Capy 自动压缩后线程卡在 `waiting`、复用一直 503「会话正在等待人工处理」的循环：`threadState` 遇到 `waiting` 且 `ask === null`（不是等人工，而是等后台操作，例如原生 `execution:"background"` + `wait`）并且该 jam 已无工具桥上下文时，自动 `interruptJam` 一次并按可复用返回（日志 `waiting_auto_interrupt`），下一次复用重新挂上工具桥继续；`ask` 为对象（真正等人工）、`ask` 缺省（未知）或工具桥仍在时保持原行为不打断。新增三条回归测试（自动中断可复用、工具桥在/中断失败不误伤、复用探测遇到孤儿 waiting 直接续用同一 jam）。
- 原生工具桥主轨的守卫拒绝文案补充：不要使用 `execution:"background"`/`"detached"` 或 `wait`；若客户端工具桥当前不可用，请直接结束回答等待客户端重试，不要反复更换参数重试工具。
- 修复长会话死锁：历史超过 `PROMPT_CHAR_LIMIT`（1e6 字符）时不再返回 400「提示词超过 1000000 字符上限，请缩短对话历史后重试」，而是分块裁剪较早内容——保留 system、工具指令与最近 6 条消息，旧工具结果/助手与用户文本按块收缩并插入省略标记（工具结果/文本封顶 4000 字符、工具调用 2000 字符），仍超限再从新到旧分配预算；单条超长 user 消息与复用线程的超长增量提示（`fitPromptText`）也改为保留头尾并省略中间。修复后聊天、`/compact`、Timeline 摘要请求在历史超限时仍能继续。
- 修复无声明会话头时线程复用键随 system 文本漂移：`derivedSeed` 改为只用首条 user 消息派生（不再拼 system/developer），DSH 中途追加或改写 system（搜索指南、Timeline 计划、记忆快照等）不再换键、不再整段重建 1.2M 字符提示词；新会话首条消息与历史前缀哈希校验保持不变。
- 修复 DSH `pwsh` 命令卡片的说明：`description` 改为从重定向后的真实命令合成（跳过 Capy 云端前置的 `__capy_co_author` git guard、取首个非空行、压空白、超长用省略号），不再显示 `__capy_co_author=…` 或从未被使用的 Capy worktree 路径；超时提示里的命令摘要同步清洗。
- Capy 每轮开场的三条只读环境探测（`ls -1Ap '<worktree>/.agents/skills'`、`ls -1Ap '<worktree>/.claude/skills'`、`git -C '<worktree>' rev-parse --show-toplevel`）在设备隧道 `/v1/invocations` 入口本地短路：按重定向后的客户端目录返回真实结果（`ls` 目录列表或 `git` 退出码），记录 `bootstrap_probe_short_circuited`，不再每轮产生三张失败的 `pwsh` 卡片；普通命令照常走工具桥。
- 新增可选 `MAGPIE_CAPY_STRIP_COAUTHOR_GUARD=1`（默认关）：剥离 Capy 前置的 git co-author guard，命令更干净，但经桥接执行的 `git commit` 不再自动追加 `Co-authored-by: capy-ai[bot]` 尾注。
- 广告赞助模型的复用线程在发送新消息前先 `GET /app/orgs/{org}/jams/{jam}/ad` 预检一次线程广告（尽力而为、失败不阻断，只记 `thread_ad_preflight` 日志，不记录广告内容）；用于验证「客户端加载广告」能否避免上游的广告未加载拦截。
- 识别 Capy 广告未加载拦截（`Ads pay for this free model… has not loaded them for your recent messages`）：映射为 `ads_not_loaded`（HTTP 403、不可重试）的中文提示，引导用官方 Capy 网页/桌面端打开该线程看到广告卡片，或改用非广告模型；不再以 502 触发 Magpie 对同一线程的自动重试。

## 0.5.0 — 2026-12-27

**CapyBridge 定稿：新品牌与原生图标、动态工具桥、长会话/设备隧道稳定性、额度卡片可读性**

> 升级提示：`provider id` 仍为 `capy`，环境变量、协议头与状态目录不变。显示名/图标已改为 Capy 原生形态；Magpie 侧自定义的模型显示名保存在 `settings.json`，不受影响。

### 品牌与界面

- 插件名改为 `CapyBridge`，供应商卡片显示名改为 `Capy`；图标改用 Capy 桌面端原生 `resources/icon.png`（512×512 PNG，内嵌 PNG data URI），替换临时自绘的「桥拱 + 加号」SVG。`magpie.icon` 与 `index.mjs` 的 `ICON` 保持一致。
- 额度卡片可读性：Capy 对纯免费/广告模型账号的 `/usage/balance` 返回全空金额字段（实测 `remainingDollars:null, grantedDollars:null, usedDollars:null`），旧版画成「余额 100% (余额未知)」像余额耗尽；改为 `used:0` + `未返回余额 · 免费模型可用`（仍保留可路由窗口）。「无头设备」未连接不再显示「无头设备 100%」，固定 `used:0` + `aside:true`，只用文本显示「已连接 · 设备名 / 未连接（点击对话后自动连接）」。
- `Token` 额度窗口显示统计起点与缓存读写（实测 `from=2026-12-01`，显示如 `自 12/01 输入 183.3M（缓存读 168.2M / 写 202.4k） / 输出 1.1M tokens`）；`resetsAt` 统一 ISO，`aside` 窗口不写 `amount`/`limit`。

### 工具桥与提示词

- 原生工具桥主轨（默认 `MAGPIE_CAPY_NATIVE_TOOL_BRIDGE=1`）：让 Capy 直接使用它自己的原生工具（`read`/`bash`/`write`/`edit`/`apply_patch` 等），由设备隧道 `/v1/invocations` → `ToolBridgeHub.hold()` 映射成客户端（DSH 等）工具调用，结果再经 `settle()` 整形回 Capy 原生信封；不再把客户端工具表以 JSON 信封提示词注入。`0` 可回退旧 JSON 信封模式。Windows 上只有 PowerShell 工具时 `bash` 自动包进 Git Bash 并映射 `workdir`/`timeoutMs`。
- 动态工具代理：`mcp_sync` 常驻投影桥接代理 `capy_bridge_call`（支持 `describe:true` 查参数与按名执行任意当前 DSH 工具）。Capy 云端只在新 run 开局同步一次 MCP 工具表，BCDP lazy 解锁或 `load_tools` 中途装载的新工具默认进不去；现在模型可在会话中途经代理调用新工具，不再卡在反复 `bcdp_help` 的死循环。
- 新工具通知：`mcp_sync` 记录已报告工具名；每次 `settle` 回传非媒体结果时把新解锁/装载的工具名一次性附在结果末尾（最多 40 个名字 + 总数）。`newToolsNotice` 的 `capy_bridge_call` 提示同时注明在 Capy 工具面板里通常显示为 `tools.dsh.capyBridgeCall`。
- 工作目录对齐：工具桥默认根目录优先取 DSH 会话目录 `clientRoot`（从工作目录快照精确提取，`x-magpie-work-dir` 兜底）；Capy 临时 worktree（`/.capy/worktrees/<jam>`）的绝对路径在 bash 命令、`cwd`/`workdir` 与 `apply_patch` 补丁路径中重定向到 `clientRoot`；绝对路径与显式 cwd 不覆盖。新建线程的 `promptInstruction` 与复用线程的增量提示都附「工作目录说明」，告诉模型实际执行根是 `clientRoot`、Capy 环境说明里的临时 worktree 根已被重定向。
- `mcp_sync` 工具表按 jam 隔离回退（当前 jam 上下文 → 该 jam 缓存 → 其他活跃上下文 → 最近/落盘快照），并发会话不再互相串表；`client-tools.json` 防抖异步落盘，日志 `mcp_sync_bridged` 带 `toolsSource`/`cacheAgeSec`/计数。`mcp_call` 回传文本默认上限 120000 字符（`MAGPIE_CAPY_MCP_RESULT_MAX_CHARS`），超出保留头尾并标注省略。
- 工具桥挂起调用被失败/超时/关闭结算时，统一附加「命令可能已在客户端本地继续运行，不要盲目原样重试，先检查文件或进程」；自动超时改为按各挂起调用的截止时间分别判断，部分超时只结算到期项，其余并行工具继续等待；工具等待总超时 `MAGPIE_CAPY_TOOL_WAIT_MS` 默认 10 分钟可调。
- 原生工具 `read` 命中图片（`.png/.jpg/.jpeg/.webp/.gif`）且客户端声明 `read_image` 时改走 DSH `read_image`；DSH 回传的合成图片消息不当作附件上传，而是还原为 Capy `kind:"media"`（`mediaKind:"image"`、`bytes` base64），模型能真正看到图片。
- 主轨 `tool_choice`：`required` 与指定工具名向提示词追加简短约束并在流结束时校验（只返回文本报 `invalid_request`）；`none` 禁止调用；指定工具名时桥拒绝其他工具。
- 请求参数不再静默丢弃：`max_tokens`/`max_completion_tokens`/`max_output_tokens` 做本地近似输出上限（`finish_reason:"length"` / Responses `incomplete`）；`stop` 本地跨分片截断；`response_format` 支持 JSON 输出；非默认采样参数（`temperature`/`top_p`/`n>1`）返回 400。
- 附件不再每轮重复上传：按内容 sha256 做 30 分钟/256 条 LRU 上传去重；新线程带全部附件，复用线程只挂本轮新增消息的附件。usage 补齐 `cache_write_tokens` 与 `reasoning_tokens`。
- 精简发给 Capy 的提示词：角色标签改为 `[CAPY USER#8位nonce]` 紧凑格式（去 UUID 重复与 `CONVERSATION` 标记）；复用线程新用户消息直接发原文；主轨未映射工具阻断语与 hold 拒绝语更短；前缀哈希不纳入 `system`/`developer` 消息。

### 长会话、线程复用与连接稳定性

- 线程复用 TTL 从 30 分钟延长到 6 小时（`MAGPIE_CAPY_THREAD_TTL_MS`），状态探测间隔放宽到 5 分钟，`previous_response_id` 的探测与 `device.ensure`/会话锁并行；`/responses` + `previous_response_id` 在客户端传全量历史时只发增量。
- Compaction 原地接续：DSH 压缩/裁剪历史导致前缀失配且线程空闲、无待回填挂起工具时，保留原 jam、只发最新用户回合并前置「客户端已压缩整理上下文」说明（`MAGPIE_CAPY_REUSE_ON_COMPACTION=0` 可关闭）。
- 修复 compaction 对账把真实用户问题截掉的缺陷（实测 `session-d25f57bf` 第 2 轮「bcdp浏览器可以正常使用吗」被答成上一轮自检完成总结）：原先用 `findLastIndex(role==="user")` 只取最后一条，而 DSH 会在真实问题后追加 time-context、MNEMON 记忆等合成 user 快照，只把记忆快照发给 Capy；现改为取末尾连续整块 user 消息（真实问题 + 快照）。
- 修复 `recoverStaleHeldTool` 被 `entry.busy` 守卫堵死导致重载后持续 503；修复并行工具调用后到被误 fail；前缀哈希忽略 DSH 图片降采样/卸载占位，线程复用不再反复换 jam。
- 设备隧道：修复建连后断线不再自动重连的缺陷（`close` 处理器在 `readyResolve` 已清空时提前 return，跳过 `scheduleReconnect()`）：此后按 2s→4s→8s→16s→30s 退避重连，并记录 `capy device tunnel closed` / `device_tunnel_reconnected`。另加心跳自检：25 秒收不到云端任何控制帧主动关闭重连，防代理静默断开造成 TCP 半开。
- 设备离线看门狗：Capy 判定设备掉线后把线程挂起、realtime 既无事件也无 `turn-end`/`run-end`（实测挂 11 分钟到用户取消、网关记 499）；设备确认离线且实时流静默超过 30 秒（`MAGPIE_CAPY_DEVICE_OFFLINE_GRACE_MS` 可调）后插件以明确错误结束本次请求并中断云端挂起线程；设备在线或模型回复慢不误判。
- 修复设备隧道响应体单帧超过 64KB 被 Capy 服务端判协议违规（大图/长输出 404）：按 65536 字节分帧。
- 去掉插件自带的 200 条 messages 上限；请求体上限从 2MiB 放宽到默认 64MiB（`MAGPIE_CAPY_MAX_REQUEST_MB` 可调）。
- realtime 连续失败改为指数退避（8s→16s→…→封顶 5 分钟），收到 subscribed/pong/数据后清零；孤儿 jam 在 TTL 过期、LRU 淘汰或解绑后按「无引用、无挂起、非运行中」校验后台 `jams/delete` 清理。
- 桌面端版本探测修复 manifest 与下载页共用 6 秒超时导致第二个请求立即 abort 的问题；成功版本持久化到 `desktop-version.json`。版本探测成功后同步更新所有 HTTP/Clerk/公共 API/realtime/设备隧道的 UA 与 `clientVersion`。

### 模型目录、协议与安全

- 模型目录完全来自实时接口，不内置静态模型表：公共 `/api/v1/models`（`billing`/`reasoningModes`）与登录后 `/app/models`（`efforts`/`limits`/`pricing`/`ads`）合并，再叠加 routing 的 `-ads` 免费发现；最近成功快照写入 `model-catalog.json` 仅作未登录声明与接口失败兜底。
- 免费判定只按实时数据：公共目录 `billing === "Free"` 或 app 明确零消耗（`auth=capy`、非 `byok`、非不可用、`pricing` 非空且各项为 0）；app 明确收费/BYOK 的模型不会被 routing 或静态兜底洗白成免费。
- 模型能力只按已验证元数据声明：1214-ads 等已验证图片输入与 1M 上下文；未知模型默认纯文本、128K 上下文，不再虚报 PDF/图片。
- 防封加固：`Retry-After` 超过客户端等待上限时直接返回 429 不再截断后提前重发；`threadState` 不再把 429/401/403 吞成 busy；直连附件恢复 DNS 解析校验；脱敏规则补 `X-Api-Key`/AWS 等环境变量与 Windows 用户路径；`machine_audit` 记录先脱敏。
- 浏览器登录继承同一代理（Chromium `--proxy-server`）；远程附件下载与 WebSocket 也必须走同一代理出口，Magpie Bun 下代理 WS 适配失败即 fail-closed。

## 0.4.1 — 2026-12-26

**修复真实 DSH 工具链中的会话锁卡死与参数错误死循环（PR #1，含 3 轮独立审查加固）**

- 修复流式编码器在 `done` / `tool` / `error` 终止时未调用 `iterator.return()` 导致会话锁永久卡住、连续 503「会话正在处理中」的根因；`passthroughStream` / `guardRegionRefusalStream` / `clampToolCallStream` 全部转发 `return()`。
- 修复 `heldTool` 僵死自愈路径的空指针与误杀在途请求竞态：仅在 `!entry.busy && !toolBridge.hasPending(jamId)` 时自愈，先安全解绑再清理桥上下文。
- 新增错误文本驱动的工具参数上限学习与重复超限自动夹紧（兼容 Chat Completions 与 Responses API；只学明确报错句式，不写死任何客户端常量），打断 `read.limit > 20000` 死循环。
- 补回流式工具调用路径的真实 usage 补拉；地区拒绝假正文拦截覆盖 `final` 事件。
- 远程附件下载与 WebSocket 统一走同一代理出口；Magpie Bun 运行时下 WS 代理适配失败即 fail-closed，杜绝直连暴露本机 IP。
- 免费模型目录两源全失败时不再用空结果覆盖缓存；`owned_jam_cleaned` 增加 `heldTool`/`needsProbe` 守卫。
- 新增 4 组回归测试（621 pass / 0 fail，`scripts/check.mjs` 45/45）。

## 0.4.0 — 2026-12-26

**Capy Plus 首个社区增强开源版：1214 免费模型、多轮工具链修复与全链路代理对齐**

- 解锁并默认支持 `deepseek/deepseek-v4.1-flash-1214-ads` 免费模型，改为 `/app/models` 与 `/models/routing` 双源动态发现零消耗模型（严格非空 pricing 判 0，防止误扣费）。
- 桌面端协议画像升级到官方 0.14.0（版本探测改用 CDN `latest.yml` 并统一隧道与 HTTP UA 版本源）。
- 修复文本 JSON 工具信封提前关闭流导致会话锁不释放的多轮 503 问题，会话锁释放幂等化，建线程重试固定幂等 ID。
- 接入 realtime step usage 与官方 `context-usage` 真实上下文占用，OpenAI `usage` 不再只报增量估算值。
- WebSocket（realtime 与设备隧道）改用支持代理的构造器强制跟随 HTTP 代理出口；默认本机设备权限设为 `files`。
- 识别并内部退避「429 与建线程空响应体 400」限流；拦截伪装成 200 正文的广告地区拒绝并返回 403 `region_unsupported`；被淘汰的插件自建线程后台安全回收。

## 0.3.18 — 2026-12-23

**工具等待超时与原生工具后流报错也保留线程映射，重试复用同一线程**

- 修复工具调用等待超时后插件丢弃线程映射、客户端回传工具结果或重试时新建线程的问题：超时仍失败 pending 并 `interrupt` 当前轮次，但保留线程映射并标记 `needsProbe`，下一次请求复用同一 jam 并把迟到的工具结果作为增量发给模型。
- 修复原生工具调用后流报错（非工具桥路径与延迟回退路径）时 `abandonThread` 仍丢弃线程映射的问题：错误分支改为保留映射并标记 `needsProbe`，正常完成时仍按原行为丢弃。
- 更新工具等待超时回归测试（验证映射保留与带工具结果重试复用同一 jam），新增原生工具后流报错、原生工具回退后流报错两条回归测试。

## 0.3.17 — 2026-12-23

**原生工具连续调用超限后保留线程映射，重试复用同一线程**

- 修复模型连续调用 Capy 内置工具超过 5 次时插件丢弃线程映射、客户端重试就新建线程的问题：现在只中止当前轮次并报错，保留线程映射并标记 `needsProbe`，下一次重试复用同一 jam；显式 `interrupt` 成功后收尾不再重复中断。
- 新增回归测试：原生工具连续调用超限后保留映射，重试复用同一线程。

## 0.3.16 — 2026-12-23

> 版本号跳过 0.3.1–0.3.15：本地仓库带有模板遗留的同名 tag，避免 tag 冲突。

**会话中途出错不再新建线程：保留映射、重试同一线程、并发忙返回 503**

- 修复会话中途出现一次错误就新建 Capy 线程的问题：实时流失败、`sendMessage` 失败、线程 `failed`、读取线程详情失败等错误现在保留线程映射并标记 `needsProbe`，下一次重试复用同一 jam；首次请求中途失败也会绑定线程（`sentCount = messages.length - 1`），重试不再新建线程。
- 修复并发重试瞬间产生大量重复会话的问题：同一会话键被占用时，Chat Completions 也返回 503 `upstream_unavailable`（可重试）而不是新建线程；线程探测为忙/等待人工处理时返回 503 且保留映射；同一会话的重复请求（消息完全一致）复用同一线程并重发最后一条消息。
- 线程探测新增 `threadState`：区分 `idle`/`failed`/`waiting`/`missing`/`busy`/`aborted`；`failed` 允许复用同一线程重试，`missing`（404/410/missing）才丢弃映射（Chat Completions 新建线程，`previous_response_id`/`conversation` 返回 400）。
- `previous_response_id`/`conversation` 线程 `failed` 时改为复用同一线程重试，不再直接返回 400；线程不存在时仍返回 400 并丢弃映射；失败请求不绑定新响应 id。
- 修复 `sendMessage` 返回模型 404（`model_not_found`）被误判为线程丢失、丢弃映射并新建线程的问题。
- 修复 `sendMessage` 失败时 `thread` 尚未赋值导致收尾访问 `thread.id` 的问题；外层错误路径也会清理工具桥上下文与 `NativeToolGuard`。
- 新增回归测试覆盖：首次请求失败重试复用、复用线程失败重试复用、并发占用 503、重复请求复用、`threadState` 分类、忙/缺失探测、`previous_response_id`/`conversation` 失败复用与缺失 400、模型 404 保留映射。

## 0.3.0 — 2026-12-23

**hold/settle 工具桥：同一 jam 续轮，不再 interrupt 重建线程**

- 设备隧道 `/v1/invocations` 改为 hold/settle：模型调用 `bash`/`read`/`write`/`edit`/`apply_patch`/`file_read`/`file_write`/`mcp_call` 时，插件挂起设备调用并把它映射成客户端 `tool_calls` 返回；下一轮客户端回传 `role: tool` 结果后，插件把结果整形为 Capy 设备 handler 的真实 schema 并回填给挂起的调用，同一个 jam 继续执行，不再 `interrupt` 线程、不再丢弃复用绑定。
- 新增 `ToolBridgeHub` 与 `JamSession`：按 jam 维护客户端工具、`tool_choice`、`parallel_tool_calls` 与 pending 调用；`tool_choice=none`、指定工具不匹配、`parallel_tool_calls=false` 的第二个调用、缺少必需参数、客户端未声明可承接工具时返回明确的失败结果；等待超时自动失败 pending、丢弃线程并 `interrupt`。
- 工具名/参数/结果映射：支持精确名、常见别名、关键词与 `execute` 兜底；`bash`/`read`/`write`/`edit`/`apply_patch`/`file_read`/`file_write`/`mcp_call` 的参数按客户端 schema 映射；结果按 Capy 设备 handler 形状整形（`bash`/`read`/`write`/`edit`/`apply_patch`/`file_read`/`file_write`/`mcp_call`）。
- `execute` 仍是云端工具：模型调用 `execute` 时不再直接外抛；其内部 `tools.capy.bash` 等设备调用会被 hold 并映射到客户端声明的 `execute` 代码（`tools.capy.*` 改写为客户端 `tools.*`）。非设备工具（如 `wait`/`websearch`）保留延迟回退转换，并遵守 `tool_choice`。
- 设备隧道识别 `x-capy-thread` 作为 jam id；`GET /v1/invocations/<id>` 长轮询与 `POST /v1/invocations/<id>/cancel` 已接入；`call.id` 在 Chat Completions、Responses 流式/非流式与 `sniffToolPrefix` 路径中保留，下一轮 `role: tool` 能精确匹配挂起的调用。
- 线程复用条目新增 `heldTool` 并持久化；工具调用首轮即使对话只有 system+user 也会绑定短会话键，下一轮 `role: tool` 能复用同一 jam；续轮完成或失败后清理工具桥上下文与 `NativeToolGuard`。
- 新增 `tests/capy-tool-bridge.test.mjs`（11 条）：工具映射/参数/结果整形、`tool_choice`/`parallel`/缺参拒绝、超时清理、`JamSession`、设备隧道 hold/settle/GET/cancel/refusal、ChatUseCase 首轮 hold 与下一轮 settle 同一 jam 续轮、`execute` 映射、`tool_choice=none` 文本继续。

## 0.2.10 — 2026-12-23

**非流式原生工具调用修复**

- 修复非流式请求（`stream: false`）里原生工具转换出的 `tool` 事件被 `sniffToolPrefix` 当成普通文本的问题：现在 `sniffToolPrefix` 直接识别 `tool` 事件并返回 `{ kind: "tool", calls }`，非流式 `/chat/completions` 与 `/responses` 也能正确返回 `tool_calls` / `function_call`。

## 0.2.9 — 2026-12-23

**原生工具调用与思考拼接修复**

- 修复 opencode 等客户端看不到工具输出、只看到思考内容拼在一起的问题：realtime 流现在识别非 `message_user` 的原生 `tool-call`（`execute`/`read`/`edit`/`write`/`bash`/`wait` 等），不再把它当成「只有思考」而回落正文；原生工具调用会转成客户端工具调用（`execute` 保留代码并把 `tools.capy.*` 改写为客户端 `tools.*`，`bash`/`shell` 映射为 `tools.shell`；`read`/`edit`/`write`/`bash` 等转成客户端 `execute` 代码），同时立即 `interrupt` 当前 Capy 线程并丢弃该线程的复用绑定，下一轮用完整对话新建线程。
- 工具桥请求期间，无头设备隧道拒绝该线程的 Capy 原生机器工具（`bash`/`read`/`write`/`edit`/`file_*`），返回明确提示要求模型改用 JSON 信封；`worktree_ensure`/`worktree_list` 仍放行，避免影响线程工作区初始化。
- 工具提示词在开头和结尾都强调 Capy 原生工具已禁用并列出客户端工具；复用线程每轮追加 JSON 信封提醒。原生工具调用后不再回落思考正文；连续 5 次原生工具调用会中止线程并报错。

## 0.2.8 — 2026-12-23

**取消与孤立线程修复**

- 修复 opencode 停止/断开请求后 Capy 线程仍在运行的问题：`chat.stream` 收尾不再用已经中止的 `run.signal` 调用 `interruptJam`，改用独立的 5 秒超时信号；请求中止或响应流取消时立即取消当前线程；线程创建后若请求已中止，也会立即 `interrupt` 并抛出 `AbortError`。
- 修复取消发生在 `createJam` 返回之前时 `activeThreadId` 尚为空、无法取消的竞态：`onThread` 记住取消标记，线程一旦创建就补发 `chat.cancel`。
- 0.2.6 的空回复重试循环会让 opencode 每次重试都新建一个 Capy 线程（重试时历史只有 system+user，无法派生会话键）；0.2.7 的 reasoning-only 回落已阻止重试，0.2.8 补齐取消路径，确保用户停止后不再留下运行中的线程。

## 0.2.7 — 2026-12-23

**思考循环与空回复修复**

- 修复 opencode 等客户端里模型只输出思考、没有正文/工具调用时反复重试的问题：realtime 流在只有 `reasoning`、随后收到 Capy 的 `empty reply`（或 `done`/`failed`）时，把已累计的思考文本作为正文回落输出，不再把空回复错误抛给客户端触发重试；已有正文或工具调用时不触发。
- 工具提示词明确禁止直接调用 Capy 内置工具（`execute`/`read`/`write`/`edit`/`bash` 等），即使客户端工具同名也走 JSON 信封；`message_user` 仍是唯一允许原生调用的 Capy 工具，避免模型在「用原生工具」和「用客户端工具」之间反复思考。
- 回落正文带 `fallback` 标记，工具嗅探与 `message_user` 清洗不会把它误判成工具信封；回落来自错误时线程标记 `needsProbe`，下次复用前先探测。

## 0.2.6 — 2026-12-23

**请求侧历史清洗**

- 发给 Capy 前清洗 assistant 历史消息里的 `message_user` 工具桥信封：正文 + 信封时删除信封保留正文，只有信封时用 `state: "final"` 文本替换；只采用第一个 final 信封，避免旧历史或模型模仿把 JSON 再带回 prompt。
- 只处理 assistant 的文本 content，不改 user/system/tool 消息，不改 `toolCalls` 与非文本 part；清洗在 `chat.stream` 之前确定性执行，线程复用的 prefix hash / `sentCount` 保持一致。

## 0.2.5 — 2026-12-23

**流式首字延迟与输出清洗**

- 带工具嗅探时 `reasoning` 事件立即产出，不再等正文或工具判定；非工具 JSON 文本在首键不是 `tool_calls` 时立即透传；工具调用在 reasoning 之后以 `tool` 事件进入同一 SSE 流（Chat Completions 发 `tool_calls`，Responses 发 `function_call` 输出项）。
- 清洗模型把 `message_user` 用工具桥 JSON 信封输出的情况：正文已输出则丢弃信封，只有信封则还原其中的 `state: "final"` 文本；工具提示词明确禁止把 `message_user` 放进 JSON 信封。
- 新建线程时 realtime 连接与 `getJam` 检查并行启动；登录/模型列表时后台预热模型目录；SSE 响应带 `cache-control: no-cache, no-transform` 与 `x-accel-buffering: no`。
- 机器工具拒绝消息带上当前模式、允许的文件工具列表和「不要重试」提示，避免模型反复重试被禁用的 `bash`。

## 0.2.4 — 2026-12-23

**机器工具默认开启全部特性**

- 机器工具默认从 `files` 改为 `full`：默认启用 `bash` 等全部机器工具，避免默认配置下工具不可用；需要限制时设 `MAGPIE_CAPY_MACHINE_TOOLS=files`（仅文件类）或 `off`（全部禁用）。`full` 会允许远端下发任意 shell 命令，启动时会打印安全提醒。

## 0.2.3 — 2026-12-23

**附件复用与线程复用边界修复**

- 带图片/文件的请求不再强制新建线程：`/chat/completions` 与 `/responses`（含 `previous_response_id`、`conversation`）中途发附件时继续复用原 Capy 线程，上传后的 `files` 随 `sendMessage` 一起发送；0.2.1 的「Responses 会话复用带附件返回 400」限制已移除。
- 修复 `waitForIdle` 在 `status=idle` 但 `runStatus=failed/waiting` 时误判为空闲的问题，并接受 `runStatus=done`；`previous_response_id` 复用前会先检查线程占用与空闲状态。
- `previous_response_id` 线程忙时返回 503 `upstream_unavailable`（可重试），线程失效/失败时返回 400 `invalid_request` 并提示重发完整对话历史，不再静默新建线程导致上下文丢失；`conversation` 复用失败同样返回明确错误。
- realtime 不可用（`RealtimeClient.isAvailable()` 为 false 或缺少 WebSocket）时禁用线程复用，避免复用请求反复失败；缺少 WebSocket 会标记 60 秒退避。
- 会话头补充 `x-capy-session`、`x-opencode-session`、`session-id`、`session_id`、`x-conversation-id`、`conversation-id`、`x-multi-turn-session-id`、`x-litellm-session-id`、`x-tfy-conversation-id`；`/chat/completions` 也支持 body 的 `conversation`/`conversation_id`/`session_id`/`prompt_cache_key`/`metadata` 会话键。
- 线程复用 `release` 不再每次同步写持久化文件，减少请求结束时的磁盘写入。

## 0.2.2 — 2026-12-23

**线程复用持久化与参考实现对齐**

- 线程复用与 `previous_response_id` 映射按账号持久化到状态目录（`threads-<account>.json`，目录 0700 / 文件 0600，原子替换）；插件重启后仍可继续复用原 Capy 线程与响应 id，过期条目自动丢弃。`MAGPIE_CAPY_THREAD_PERSIST=0` 可关闭持久化。
- 会话键加入客户端指纹（路由 + `Originator` + `User-Agent`），不同客户端即使共用同一个会话头也不会串到同一条 Capy 线程；`previous_response_id` 查询增加账号/组织范围校验。
- 线程空闲判断同时检查 `status` 与 `runStatus`（`status=idle` 但 `runStatus=running` 时继续等待），`jamFailure` 也识别 `runStatus=failed`。
- `POST /app/orgs/{orgId}/jams/{jamId}/message` 载荷对齐真实客户端：显式发送 `mentions: []`、`model: null`、`files: null`、`editOf: null`、`switchTo: null`、`retryOf: null`，并在缺少 `clientKey` 时生成 UUID。
- 参考实现对照：`zuiyi233/capy2api`（持久化会话/响应映射、客户端指纹、`runStatus` 空闲判断、显式 null 字段）、`pingmike2/capy-magpie`（side-thread 与 `jams/delete`）、`grokboot/magpie-capy`（官方公开 API 子代理观测路径）、`techysy/10router`（按凭据持久化 jam 与失效重建）；仅参考行为，未复制代码，详见 `NOTICE.md` 与 `docs/internals.md`。

## 0.2.1 — 2026-12-23

**Responses 会话复用附件保护**

- `/responses` 使用 `previous_response_id` 或 `conversation` 且请求带图片/PDF 附件时，明确返回 400 `invalid_request`（`Responses 会话复用暂不支持带附件的请求`），不再静默新建线程导致上下文丢失；普通 `/responses` 请求、`/chat/completions` 附件与线程复用行为不变。需要带附件继续对话时，请改用完整历史输入或先上传附件后再发起新的会话。

## 0.2.0 — 2026-12-23

**Responses API 与线程复用**

- 新增 OpenAI Responses API 适配：`POST /responses` 支持字符串/数组 `input`、`instructions`、`function` 工具与 `tool_choice`、`reasoning.effort`、`previous_response_id`、`conversation`/`metadata`/`prompt_cache_key` 会话键；非流式返回 `response` 对象，流式输出 `response.created`/`response.output_text.delta`/`response.reasoning_summary_text.delta`/`response.function_call_arguments.delta`/`response.completed` 等事件，工具调用映射为 `function_call` 输出项。
- 新增 Capy 线程复用：同一账号/组织/模型/目标工作区下，按 `x-magpie-session`、`x-magpie-subagent`、`x-magpie-parent-subagent`（以及 `x-opencode-*`、`x-claude-code-*`、`x-session-id` 等回退头）隔离会话；lead 与每个子代理、嵌套子代理各自复用独立线程，历史前缀不匹配、线程忙、附件请求或实时流不可用时自动回退新建线程。
- 复用线程时只发送新增消息（工具请求发送 delta prompt，普通请求发送最后一条 user 文本），通过 `POST /app/orgs/{orgId}/jams/{jamId}/message` 投递；`previous_response_id` 映射到同一线程，`store: false` 不保存响应映射；线程 TTL 默认 30 分钟、最多 256 条，可用 `MAGPIE_CAPY_THREAD_REUSE=0`、`MAGPIE_CAPY_THREAD_TTL_MS`、`MAGPIE_CAPY_THREAD_MAX` 调整。
- 新增 `src/capy/application/conversation.mjs`、`src/capy/protocol/responses.mjs` 与对应测试；`CapyAppClient` 增加 `sendMessage`；`ChatUseCase` 在复用线程时只走 realtime，避免公共 SSE 回放旧事件。

## 0.1.8 — 2026-12-23

**工具桥约束**

- 工具提示词明确要求模型只使用请求里列出的工具，不调用 Capy 内置工具（`execute`/`read`/`write`/`edit`/`bash` 等），需要工具时返回 JSON 信封由客户端执行；避免 Capy 自己跑工具绕过 opencode 的权限、MCP、子代理与技能管理。

## 0.1.7 — 2026-12-23

**思考与输出流适配**

- realtime 消费 Capy 的 `reasoning-start`/`reasoning-delta`/`reasoning-end`，把思考内容转成 OpenAI 兼容的 `delta.reasoning_content`，magpie 里能实时看到思考过程，不再只显示「工作中」。
- `message_user` 支持 `tool-input-start`/`tool-input-delta` 提前解析 `state: "final"` 的文本，并在 `tool-call` 时去重补齐；`tool-input-delta` 的 `input` 也兼容 JSON 字符串。
- 工具前缀嗅探忽略 `reasoning` 事件，带思考的模型仍能正常识别 magpie 工具调用；非流式响应把思考写入 `message.reasoning_content`。

## 0.1.6 — 2026-12-23

**自动项目与工作区**

- 未设置固定环境变量时，按 magpie 请求头 `x-magpie-work-dir` 自动匹配 Capy 项目与设备工作区：读取 `/projects` 与 `/devices`，用最长目录前缀匹配本机已链接的文件夹，再按仓库（或项目名）匹配项目，优先选择已连接的本机桌面端设备并发送 `linked` 工作区；匹配不到时退回无项目线程。
- 无头设备连接前会镜像其他设备上、且本机真实存在的 linked 工作区，支持多个 linked 根目录；`worktree_ensure` 按请求 root 匹配，`createJam` 前按 jam id 绑定工作区根目录，机器工具不再被钉死在空 worktree。
- 固定 `MAGPIE_CAPY_PROJECT_ID`/`MAGPIE_CAPY_WORKSPACE`/`MAGPIE_CAPY_DEVICE_ID` 仍可覆盖自动模式；登录/刷新/模型列表时后台预热项目与设备工作区缓存。

## 0.1.5 — 2026-12-23

**项目与设备工作区**

- `createJam` 支持项目与自定义 `device.workspace`：设置 `MAGPIE_CAPY_PROJECT_ID` 时走桌面端的项目端点 `POST /app/orgs/{orgId}/projects/{projectId}/jams`，不设时走无项目端点；新增 `MAGPIE_CAPY_DEVICE_ID`、`MAGPIE_CAPY_WORKSPACE`（`linked:<目录>`、`worktree[:repo1,repo2]` 或 JSON），默认仍为 `{ kind: "worktree" }`。
- 无头设备配置 `linked` 工作区时，在 `hello` 与 `workspaces-changed` 上报该目录，并把 `worktree_ensure` 与机器工具根目录切到该目录，修复线程落在空 worktree、文件工具被钉死在空目录的问题。
- 设置 `MAGPIE_CAPY_DEVICE_ID` 指向其他设备（例如已登录的 Capy 桌面端设备）时，不再连接插件自己的无头设备。

## 0.1.4 — 2026-12-22

**发布自动化与 CI 修复**

- `release.yml` 改用 npm Trusted Publishing（OIDC，`id-token: write`）并升级到 Node 24，推 `v*` tag 后自动创建 GitHub Release 并发布 npm，不再依赖长期 `NPM_TOKEN`。
- 修复 realtime 测试在 Node 22 CI 下因 `settleTimer` 被 `unref` 导致事件循环提前退出、测试被取消的问题；本地与 CI 均稳定通过。

## 0.1.2 — 2026-12-22

**性能优化**

- 桌面版本探测改为后台进行，首个 `/app` 请求不再等待下载页探测超时（回退 `0.13.1`，探测完成后自动更新后续请求 UA）。
- `createJam` 已返回 `ask` 时跳过额外的 `getJam` 请求，减少一次串行往返并降低 realtime 订阅延迟。
- 登录/刷新/模型列表时后台预热无头设备隧道（`MAGPIE_CAPY_PREWARM_DEVICE=0` 可关闭），首次对话不再等待设备连接与 `connected` 轮询；`dispose` 会中止预热中的连接并关闭待连接设备，避免后台连接挂住进程。
- realtime 识别 `message_user` 的 `state: "final"` 文本并补齐最终回答，同时与 `text-delta` 去重，避免模型只发工具调用时回退公共 SSE 的额外等待。

## 0.1.1 — 2026-12-22

**真实账号联调修复**

- Clerk 会话换票的 `azp` 同时接受桌面端 `capy://app` 与网页 `https://capy.ai`，修复本机导入登录被误判为会话失效。
- `refresh` 返回合并补丁时不再带 `type: "success"`，避免覆盖宿主保存的 `auth.type: "oauth"` 导致 `loader` / `provider.models` 失效。
- realtime 未产出任何文本就结束时回退公共 API SSE，避免订阅晚于运行时返回空内容。
- 真实联调验证：本机导入登录、`refresh`、live models（75 条）、`loader /models`、usage 窗口、非流式与流式对话（realtime 优先 + 公共 SSE 回退）均通过。

## 0.1.0 — 2026-12-22

**初始版本：Capy Desktop 助手（provider id `capy`）**

- 基于 `magpie-plugin-scaffold` 的九钩子结构实现 Capy provider：`config`、三种登录方式、`refresh`、`loader`、`usage`、`checkin`、`provider.models`、`chat.headers` 与 `dispose`。
- 登录：Windows 本机 Capy 客户端导入（DPAPI + AES-256-GCM 解密，只读凭据）、浏览器 CDP 登录（Chrome / Edge / Chromium / Brave）、两框 Cookie 登录（支持 Cookie-Editor JSON、`__client` + `__session`，缺 sessionId 时自动调用 Clerk `/v1/client` 发现 active 会话）。Clerk 换票与发现请求对齐桌面端原生客户端：`_is_native=1`、`__clerk_api_version=2026-08-20`、`_clerk_js_version=6.43.1`、`authorization: Bearer <clientJwt>`、`priority: u=4, i`。
- 按 Capy 桌面端 0.13.1 逆向结论对齐协议：UA 为 `Capy/0.13.1 Chrome/156.0.8078.100 Electron/45.3.3`；`x-capy-client-features` 始终发送完整五项 `message-edit,visual,ads-models,needs-you,tolerant-models`；`x-capy-client-id` 为每账号持久化的 32 位十六进制 UUID；`x-capy-client-timezone` 使用 IANA 时区；`x-capy-client-surface: desktop`；每个 `/app` 请求带随机 `traceparent`；`/events` 等 store worker 端点使用 `x-capy-timezone` 且不带 client-id/sec-ch-ua，与桌面端两套请求头一致。
- `createJam` 载荷对齐当前桌面端：只发送有值字段（不显式 null）、`clientKey` 默认等于 `requestId`（ULID）、`model` 只带 `modelId` 与可选 `reasoningMode`/`modes`、`device` 为 `{ deviceId, workspace: { kind: "worktree" } }`；`promptVariant` 默认不发（桌面端默认 `default`），`MAGPIE_CAPY_PROMPT_VARIANT=minimal` 才显式尝试并在 403 时回退。生产版 0.13.1 不发送 `deviceGrant`，本插件同样不实现。
- 无头设备隧道：WebSocket 握手带 `x-capy-device-sso-refusal: 1`；hello 使用 `clientVersion: "desktop 0.13.1"`、`desktop: true`、持久化 `installId` 与本机 `hardware` 信息（Windows 下探测 `formFactor`/`vendor`/`model`/`modelIdentifier` 及 CPU/内存/OS）；支持 `session-config`、`workspaces-changed`、`ready`、`ping`/`pong` 与 10 秒客户端 ping；设备 token 在 Windows 用 DPAPI 加密，其他平台 0600；机器工具默认 `files`，`MAGPIE_CAPY_MACHINE_TOOLS=full` 才启用 `bash`，`off` 全部禁用。
- 线程详情改为 `POST /app/orgs/{orgId}/jams/by-id` + store worker 请求头，body 为 `{ shapes: { detail: [jamId] } }`，解析 NDJSON/JSON 帧与 `missing`/错误帧。
- realtime WebSocket 优先：连接 `wss://realtime-production.cloud.capy.ai/realtime`，发送 `auth` 与 `subscribe`，消费 `text-delta`、`run-end`、`turn-end` 与 `provider-error`；未产出文本前失败回退公共 API SSE，已产出文本后断开直接报错并中断线程；连接失败退避 60 秒，`MAGPIE_CAPY_REALTIME=0` 可关闭。
- 账号暂停识别与退避：识别 `capy/AccountSuspended`（App 层 403），返回明确提示且不标成登录失效；设备隧道被拒时探测 `/app/me`，确认暂停后不重新配对，并按账号退避 60 秒再试；`promptVariant` 回退不会对暂停账号重复请求。
- OpenAI 兼容层：`/models`、`/chat/completions`、原生 SSE 归一化、工具调用前缀嗅探与严格 JSON 信封、图片/PDF 附件上传、模型目录（62 条静态快照 + 2 条免费广告模型，免费仅按厂商声明）、余额/Token/无头设备额度窗口、错误码词表映射与 `x-magpie-sign-in` / `retry-after` 头。
- 安全：附件 URL SSRF 防护（DNS/私网/端口/userinfo/逐跳重定向）、预签名上传独立约束、代理默认 fail-closed、日志与错误脱敏、路径约束防符号链接与 Windows UNC/设备路径逃逸、请求体 2MB 上限。
- 参考源：`baiz329/magpie-capy-server`（MIT）协议实现转写；`miludeerforest/Capy2API` 仅作 Clerk 会话发现等协议行为参考；完整声明见 [NOTICE.md](./NOTICE.md)。
