# 配置、扩展与运维参考

> 返回主文档：[README.md](../README.md) · 故障排查与已知限制：[troubleshooting.md](./troubleshooting.md) · 协议与状态机：[internals.md](./internals.md)

---

## 1. Magpie 插件面板选项（Capy 卡片中的布尔开关）

Magpie 供应商面板目前仅支持布尔开关，全部 5 项均位于 **Capy** 卡片顶部，改动实时生效：

| 选项（Key） | 默认 | 作用 |
| --- | :---: | --- |
| 附带会话头（多轮续聊同一线程） `session-header` | 开启 | 给请求附带 `x-capy-session`（最多 128 字符），让多轮对话自动接着同一线程回答。仅排查缓存问题时关闭。 |
| 对话压缩后自动换短线程（通用） `compaction-switch` | 开启 | 开对应 `auto`，关对应 `off`。适配 DSH、Claude Code、Codex、OpenCode 等所有客户端，无需额外脚本。 |
| 广告拦截时等待并自动续跑 `wait-on-ads` | 关闭 | 遇到广告未加载拦截且尚无输出时，自动打开原线程网页并保持 SSE 连接等待广告加载，随后在原线程重试。每回合读取一次。 |
| DSH 专用压缩桥接（需装扩展脚本） `compaction-bridge` | 关闭 | 仅配合可选的 DSH 压缩桥接脚本使用，启动带鉴权的本机环回接收端隔离摘要并核对检查点。未安装脚本时保持关闭。支持运行时开关。 |
| 登录后自动检测 Capy 端配置并提醒 `setup-guide` | 开启 | 登录后只读检测 `bridge` 占位 MCP 与模型 `Compact at`。缺项时在 Magpie 登录弹窗提供「一键自动配置」或 GitHub README 手动指引（仅主动点击自动配置后才写入）。 |

---

## 2. 常用环境变量

在启动 Magpie 的环境中设置，改完重启宿主。下表用 `1` 表示开启、`0` 表示关闭，`_MS` 的单位为毫秒。「未设」表示默认不指定该值。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `MAGPIE_CAPY_PROXY` | 自动 | 指定代理 URL，`off`、`false` 或 `none` 强制直连。 |
| `MAGPIE_CAPY_BROWSER` | 自动查找 | 指定浏览器登录用的可执行文件路径。 |
| `MAGPIE_CAPY_SETUP_GUIDE` | 随界面，默认开 | `0`/`false`/`off` 强制关闭登录后配置检测与 Magpie 弹窗引导，`1`/`true`/`on` 强制开启；设置后优先于 Magpie 顶部开关。 |
| `MAGPIE_CAPY_WAIT_ON_ADS` | 随界面，默认关 | `1` 开启广告等待，`0` 强制关闭。设置后优先于界面。 |
| `MAGPIE_CAPY_OPEN_ON_ADS` | 随广告等待开关 | `0` 禁止自动打开网页，适合无头环境。`1` 可单独启用浏览器提示，每轮至多一次。 |
| `MAGPIE_CAPY_ADS_WAIT_MS` | `90000` | 广告等待窗口，范围 5000–600000 毫秒。 |
| `MAGPIE_CAPY_ADS_RETRY_MS` | `8000` | 广告拦截后再次尝试前的等待时间，范围 1000–60000 毫秒。 |
| `MAGPIE_CAPY_ADS_KEEPALIVE_MS` | `10000` | 广告等待期间的 SSE 保活间隔，范围 1000–60000 毫秒。 |
| `MAGPIE_CAPY_COMPACTION_SWITCH` | 随界面，默认 `auto` | 设置后优先于界面。`auto` 识别标准摘要，`off` 关闭自动切换，`always` 放宽到首条非系统消息已替换且非系统消息数未增加的历史，可能误判普通编辑。 |
| `MAGPIE_CAPY_COMPACTION_BRIDGE` | `0` | 设为 `1` 可强制开启 DSH 接收端。设为 `0` 仍允许界面开启。 |
| `MAGPIE_CAPY_THREAD_REUSE` | `1` | 复用 Capy 线程，依赖实时通道。 |
| `MAGPIE_CAPY_THREAD_PERSIST` | `1` | 持久化线程和响应引用。`0` 仅在内存保留这些映射。 |
| `MAGPIE_CAPY_STORE` | `auto` | 自动选存储，也可指定 `sqlite`（内置 SQLite WAL）或 `file`（JSON）。 |
| `MAGPIE_CAPY_TOOL_WAIT_MS` | `900000` | 每个工具从排队起独立计时，默认 15 分钟（高于 DSH 等客户端 10 分钟自动转后台阈值），含审批、执行和回传，最短 1 秒。 |
| `MAGPIE_CAPY_MCP_RESULT_MAX_CHARS` | `120000` | 单条 MCP 文本保留的 UTF-16 码元数。正数最低按 200 处理，超长约按 7∶3 保留头尾。 |
| `MAGPIE_CAPY_MAX_REQUEST_MB` | `64` | 请求体上限，单位 MiB。至少为 1，向下取整，无效时用 64。 |
| `MAGPIE_CAPY_STRICT_PARAMS` | `0` | 设为 `1` 时，`temperature`、`top_p`、`presence_penalty`、`frequency_penalty` 的合法非默认值改回返回 400；默认忽略这些非默认值并限频记录日志。 |
| `MAGPIE_CAPY_RQ_AMBIGUITY` | `isolate` | 工具结果同时带新问题且归属有歧义时的策略：默认 `isolate` 在证据齐全时隔离为纯文字分支并保留父桥，设为 `reject` 直接拒绝。 |
| `MAGPIE_CAPY_STRIP_COAUTHOR_GUARD` | `0` | 设为 `1` 时，未声明解析能力的桥接 Bash 命令会移除共同署名脚本，失去脚本添加的 Git 署名（Claude Code 等严格解析器遇拦时可开启）。请求或工具的明确声明优先。 |
| `MAGPIE_CAPY_STATE_DIR` | 随系统 | 覆盖[状态目录](#5-状态目录与日志)。使用 DSH 压缩桥接时两端须指向同一目录。 |

未指定插件代理时，依次查找 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY`（也识别对应小写名），再查 Windows 系统代理。HTTP 和 WebSocket 对本机地址及 `NO_PROXY` / `no_proxy` 匹配项直连。请让 `*.capy.ai` 使用同一稳定出口，避免跨地区切换。

---

## 3. 进阶与排障环境变量

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `MAGPIE_CAPY_REALTIME` | `1` | `0` 关闭实时 WebSocket，同时停用线程复用和原生工具桥，工具改用旧 JSON 信封。 |
| `MAGPIE_CAPY_NATIVE_TOOL_BRIDGE` | `1` | `0` 仅切换到旧 JSON 信封工具模式。实时通道临时故障不会自动切换。 |
| `MAGPIE_CAPY_PREWARM_DEVICE` | `1` | 未固定设备时，允许登录或刷新登录态后后台预连接无头设备。查看模型列表不会连接设备。 |
| `MAGPIE_CAPY_DEVICE_OFFLINE_GRACE_MS` | `30000` | 确认无头设备离线且响应流持续静默达到此时长后中止请求。 |
| `MAGPIE_CAPY_PROXY_FALLBACK` | 未设 | 默认代理失败时报错。`direct` 允许部分 HTTP 代理故障时直连，可能暴露本机出口。Bun 的 WebSocket 代理适配失败仍拒绝直连。 |
| `MAGPIE_CAPY_MACHINE_TOOLS` | `files` | 无头设备直接执行的机器工具。`files` 允许工作区和文件操作，`off` 禁用，`full` 还允许远程下发 Bash 命令，风险高。此项不限制客户端工具桥。 |
| `MAGPIE_CAPY_BASH` | `bash` | 设备直接执行 Bash 命令时用的 shell。 |
| `MAGPIE_CAPY_DEVICE_NAME` | 主机名 | 无头设备显示名，最长 80 个字符。主机名不可用时尝试用户名，再用 `capy-headless`。 |
| `MAGPIE_CAPY_WORKTREE_BASE` | `~/.capy/worktrees` | 无头设备临时工作区的根目录。 |
| `MAGPIE_CAPY_PROVIDER_ID` | `capy` | 覆盖供应商标识。建议保留默认值，文档命令均使用 `capy`。 |
| `MAGPIE_CAPY_PROJECT_ID` | 未设 | 固定新线程所在的 Capy 项目。 |
| `MAGPIE_CAPY_DEVICE_ID` | 未设 | 指定设备。指向其他设备时，该回合不连接插件自己的无头设备。 |
| `MAGPIE_CAPY_WORKSPACE` | 未设 | 固定工作区，接受 `linked:<绝对目录>`、`worktree`、`worktree:repo1,repo2` 或 JSON 对象。 |
| `MAGPIE_CAPY_PROMPT_VARIANT` | `auto` | `auto` 和 `default` 不指定变体。`minimal` 显式尝试精简版，普通新建线程遇 403 可退回默认。 |
| `MAGPIE_CAPY_THREAD_TTL_MS` | `21600000` | 复用记录默认保留 6 小时。 |
| `MAGPIE_CAPY_THREAD_MAX` | `256` | 线程复用记录数量上限。 |
| `MAGPIE_CAPY_REUSE_ON_COMPACTION` | `1` | 允许有明确标识的会话核对变更后的完整历史。`0` 也会关闭依赖这项核对的自动摘要识别，普通失配请求可能重建线程。 |
| `MAGPIE_CAPY_CONTEXT_WARN_RATIO` | 未设 | 正数启用按窗口比例预警。启用轮换后，未指定比例时采用 `0.8`。 |
| `MAGPIE_CAPY_CONTEXT_WARN_TOKENS` | 未设 | 正数启用绝对 token 数预警，优先于比例，记录 `context_usage_warning`。 |
| `MAGPIE_CAPY_CONTEXT_ROTATE` | `0` | 设为 `1` 开启按用量轮换，优先用服务端压缩阈值，缺失时才按窗口比例计算。 |
| `MAGPIE_CAPY_CONTEXT_ROTATE_TOKENS` | 未设 | 正数可独立启用轮换，优先于服务端阈值。要完全关闭轮换，须同时清除此值并关闭轮换开关。 |
| `MAGPIE_CAPY_CONTEXT_ROTATE_RATIO` | `0.95` | 轮换的备用窗口比例，单设此项不会开启轮换。 |
| `MAGPIE_CAPY_CONTEXT_ROTATE_COOLDOWN_MS` | `60000` | 成功轮换后的最短间隔。还须先观察到用量回落，再次达到阈值才会轮换。 |

项目、设备和工作区三项只要指定一项，就跳过整组自动匹配。全部留空时，插件按 `x-magpie-work-dir` 尝试匹配关联项目和目录，匹配不到时使用临时工作区。

<details><summary>自定义宿主直接加载插件时的初始化参数</summary>

- 直接调用 `CapyAuthPlugin` 时，第二个参数可指定 `providerId`、`projectId`、`deviceId`、`workspace`、`promptVariant`、`proxy`，未指定时按上表解析。`toolsEnabled`、`realtime`、`prewarmDevice` 默认开启，后两项也可由对应环境变量关闭。
- 自动切换依次读取环境变量、`compactionSwitchMode`、`compaction-switch`、界面开关，最后默认 `auto`。`compactionBridge` 或 `compaction-bridge` 为 `true` 可主动启用桥接，默认不强制开启。启用后默认启动监听，将 `compactionBridgeServer` 设为 `false` 可只保留内存处理。

</details>

---

## 4. DSH 可选扩展脚本

普通压缩切换无需安装。需要下列进阶能力时，在源码根目录运行对应脚本（两者默认均未安装）：

- **隔离摘要请求**：先打开面板开关 `compaction-bridge`，再运行 `node scripts/setup-dsh-compaction-bridge.mjs`。DSH 在手动、压力或溢出压缩时登记摘要并提交检查点，只隔离登记且匹配的请求；接收端不可用、超时或无法核对工具图片时，DSH 仍按原流程压缩。
- **按需加载 MCP**：运行 `node scripts/setup-dsh-mcp-on-demand.mjs`，将 Magpie 托管的 `magpie-mcp-*` 改为按需加载，常驻 `load_tools`。可用 `DSH_MCP_PROFILE` 指定配置（默认 `desktop`），用 `--dsh-dir <目录>` 或 `DSH_APP_DIR` 指定 DSH 应用目录。

脚本在 `DSH_HOME`（默认 `~/.dsh`）的 `cordis.patch.yml` 写入独立标记块，并分别生成 `capybridge-compaction-bridge.cjs` 或 `mcp-on-demand-patch.cjs`。在原命令后加 `--uninstall` 可卸载。安装和卸载后均需重启 DSH。

---

## 5. 状态目录与日志

| 系统 | 默认状态目录 |
| --- | --- |
| Windows | `%LOCALAPPDATA%\magpie-capy-desktop` |
| macOS | `~/Library/Application Support/magpie-capy-desktop` |
| Linux 等 | `$XDG_STATE_HOME/magpie-capy-desktop`，未设时为 `~/.local/state/magpie-capy-desktop` |

**从旧版升级时沿用原状态目录。** `auto` 在 Bun 中使用 SQLite WAL；Node.js 需具备内置 SQLite 且满足对应版本要求（24.x 从 24.15 起，25.x 从 25.7 起，26.x 及更高版本均可），其他运行时（含 Node 22）默认使用 JSON。仅在 SQLite 初始化失败时告警并回退 JSON，运行中写入失败不会切换后端。

- SQLite 按账号一次性导入有效的 `threads-*.json`，保留原件。后续进度只写 `conversations.sqlite`，切回 `file` 只能看到 JSON 中的进度。请勿单独删除 `-wal` 或 `-shm` 文件。
- `model-catalog.json`、`client-tools.json` 和 `desktop-version.json` 分别缓存模型、工具清单和桌面端版本。`invocation-ledger.json` 保存防重摘要、交付证明和一次性恢复标记，不保存原始命令、参数或输出。
- **请勿外发状态目录。** `headless-*.json` 保存设备凭据，Windows 使用 DPAPI 保护令牌，其他平台以明文保存。启用本机桥接后，`compaction-bridge.json` 含临时访问令牌。清空状态会丢失会话映射和设备配对。

Windows 日志位于 `%LOCALAPPDATA%\Magpie\logs\app.log`。按插件 `capy` 和下列事件名查找，分享前请再次脱敏：

| 排查目标 | 事件名 |
| --- | --- |
| 工具同步、线程复用 | `mcp_sync_bridged`、`reuse_continue`、`reuse_compaction_reconciled` |
| 压缩识别、切换提交、用量 | `compaction_auto_switched`、`jam_rotation_committed`、`context_usage_sample` |
| 云端压缩与续流 | `cloud_compaction_observed`、`cloud_compaction_continued` |
| 设备和宿主恢复 | `device_stall_aborted`、`device_tunnel_reconnected`、`host_restart_recovery` |

---

## 6. 一键自检与开发验证

### 一键自检（`doctor`）

在源码根目录运行 `node scripts/doctor.mjs` 或 `npm run doctor`，只读检查 Node 版本、SQLite 驱动、状态目录、缓存时间、Windows Git Bash 和代理配置，并核对 Capy 端必配清单。

```bash
node scripts/doctor.mjs --offline          # 离线检查（不请求公开版本清单）
npm run --silent doctor -- --offline --json # 输出结构化 JSON 报告
```

### 离线测试与门禁

需要 Node.js `^22.19.0 || >=24.0.0`，务必通过独立临时 `MAGPIE_CAPY_STATE_DIR` 隔离真实状态：

```bash
# Bash
node --no-warnings scripts/privacy-scan.mjs
MAGPIE_CAPY_STATE_DIR="$(mktemp -d)" node --no-warnings scripts/check.mjs .
MAGPIE_CAPY_STATE_DIR="$(mktemp -d)" node --test tests/*.test.mjs
npm pack --dry-run
```

```powershell
# PowerShell
$state = Join-Path ([System.IO.Path]::GetTempPath()) ("capy-offline-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $state | Out-Null
$exitCode = 0
try {
  $env:MAGPIE_CAPY_STATE_DIR = $state
  node --no-warnings scripts/check.mjs .
  $exitCode = $LASTEXITCODE
} finally {
  Remove-Item Env:\MAGPIE_CAPY_STATE_DIR -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $state -Recurse -Force -ErrorAction SilentlyContinue
}
exit $exitCode
```

`check.mjs` 包含 9 项品牌与元数据检查及全量语义测试（当前 **3,566 项**）。维护约定见 [AGENTS.md](../AGENTS.md)。
