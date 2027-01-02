<div align="center">

<img src="./assets/capy-icon.png" alt="CapyBridge" width="88" height="88" />

# CapyBridge for Magpie

**Connect Capy AI's free 1M-context models to Claude Code, Codex, DSH, OpenCode, Cline, and any OpenAI-compatible coding agent**

Native Device Tunnel · Placeholder `bridge` MCP Tool Bridge · Cross-Agent Compaction · In-App Setup Wizard

<p>
  <a href="https://www.npmjs.com/package/magpie-capy-bridge"><img src="https://img.shields.io/npm/v/magpie-capy-bridge?label=npm&color=cb3837" alt="npm" /></a>
  <a href="https://www.npmjs.com/package/magpie-capy-bridge"><img src="https://img.shields.io/npm/dm/magpie-capy-bridge?label=downloads&color=0284c7" alt="npm downloads" /></a>
  <a href="https://github.com/y1297053372/magpie-capy-bridge/releases/tag/v1.3.1"><img src="https://img.shields.io/github/v/release/y1297053372/magpie-capy-bridge?label=release&color=2563eb" alt="Release" /></a>
  <a href="https://github.com/y1297053372/magpie-capy-bridge/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/tests-3%2C552%20passed-16a34a" alt="Tests" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-0f766e" alt="License" /></a>
  <a href="https://usemagpie.ai"><img src="https://img.shields.io/badge/Magpie-Plugin-7c3aed" alt="Magpie Plugin" /></a>
</p>

<p>
  <a href="./README.md">简体中文</a> · <strong>English</strong> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#3-required-capy-setup">Capy Setup</a> ·
  <a href="#key-configuration">Configuration</a> ·
  <a href="./CHANGELOG.md">Changelog</a> ·
  <a href="./docs/internals.md">Internals (ZH)</a>
</p>

</div>

---

**CapyBridge** integrates [Capy AI](https://capy.ai) into the [Magpie](https://usemagpie.ai) local gateway (current release **v1.3.1** · provider display name **Capy** · provider id `capy`). One login and setup works across **DSH, Claude Code, Codex, OpenCode, Cline**, and other OpenAI-compatible agents routed through Magpie, letting your coding agents invoke Capy models and local tools seamlessly.

> [!NOTE]
> This is an **unofficial community plugin** forked from [wengchengjian/magpie-capy-desktop](https://github.com/wengchengjian/magpie-capy-desktop) (MIT, 0.3.18) with priority optimization for DSH (see [NOTICE.md](./NOTICE.md)). Please review the [Account & Privacy Risks](#account--privacy-risks) before use — **never use your primary/paid account or send sensitive code**.

```mermaid
flowchart LR
  A["DSH / Claude Code / Codex / OpenCode / Cline"] -->|"OpenAI Chat / Responses"| B["Magpie Local Gateway<br/>Multi-Account Pool · Free Quota Routing"]
  B --> C["CapyBridge Plugin<br/>Native Device Tunnel · bridge MCP · 3-Layer Compaction · SQLite WAL"]
  C -->|"Realtime WebSocket + mcp_sync"| D["Capy AI Cloud<br/>1M Free/Ads Models · Native Tool Protocol"]
```

## Why CapyBridge?

| Dimension | Prompt-Injection / Code-Block Proxies | CapyBridge |
| --- | --- | --- |
| **Native Tools & Dynamic MCP** | Stuffs client tool schemas into system prompts or parses fake code blocks; brittle arguments & prompt bloat | **Native Device Tunnel + Native Tool Protocol + `bridge` Placeholder MCP** (`mcp_sync` / `capy_bridge_call`): core bash/read/edit/patch tools run natively, while all extended tools, subagents & custom MCPs pass through dynamically without polluting prompts |
| **Long Sessions & `/compact`** | Client `/compact` breaks thread prefix with `400`, cloud auto-compaction drops streams | **Full 3-Layer Bidirectional Compaction**: auto-detects `/compact` summaries across DSH / Claude Code / Codex / OpenCode and rotates to a clean short thread; waits safely on Capy cloud compaction; optional isolated DSH compaction bridge |
| **Onboarding & Config Check** | Missing `bridge` MCP or low `Compact at` fails silently until runtime | **In-App Magpie Login Wizard**: automatically inspects your Capy cloud config right after sign-in — silent pass when ready, actionable in-modal checklist when incomplete, plus on-demand status pills on the account row |
| **Multi-Account & Free Routing** | Zero paid credits can demote free models; desktop import shares sessions | **Free models stay routable at $0 balance**; isolated temporary browser login creates independent Clerk sessions for multi-account pooling |
| **Reliability & Restart Safety** | Host reloads or forked chats corrupt held tool calls or replay side effects | **SQLite WAL persistence**, cross-agent sidechat/fork isolation, one-time host-restart delivery manifests (never replays tools), and **3,552 offline regression tests** |

## Account & Privacy Risks

- This plugin reverse-engineers Capy's private `/app` API to emulate the desktop client, which may violate Terms of Service and can lead to account suspension. **Do not use a primary account, bound payment card, prepaid credits, or important repositories.** Use at your own risk.
- Ad-sponsored models (`-ads`) are region-restricted and do **not** guarantee Zero Data Retention (**No ZDR**). Never send credentials, tokens, private keys, or proprietary source code.
- Telemetry (`/telemetry/*`) and `/me/acquisition` are not sent, but conversation messages, attachments, tool schemas, and tool outputs still go to Capy cloud. Keep client command/write approvals enabled.

## Quick Start

### 1. Install

Install and start [Magpie](https://usemagpie.ai), then install CapyBridge from npm:

```bash
magpie plugin add magpie-capy-bridge
magpie plugin list
```

Verify `magpie-capy-bridge` is listed as `on`. You can also install from GitHub (`magpie plugin add github:y1297053372/magpie-capy-bridge#v1.3.1`), or via **Magpie Desktop → Plugins → Discover** (search `CapyBridge`) / **Add a plugin**.

### 2. Sign In to Capy

Open **Providers → Capy** in Magpie Desktop, or run `magpie plugin login capy`:

| Method | Best For |
| --- | --- |
| **Browser Login (Recommended)** | Launches an isolated temporary profile in your default Chromium browser (Edge/Chrome/Brave/Vivaldi) so every account gets an independent Clerk session — ideal for multi-account pools without kicking out Capy Desktop. |
| **Import from Capy Desktop (Windows)** | Fast read-only import from an already signed-in local Capy Desktop client. Shares the same Clerk session with the desktop app. |
| **Paste Cookie (Headless)** | Headless / server environments: paste the `clerk.capy.ai` Cookie header (containing `__client`) and the `__session` / Clerk session ID. |

**Automatic Post-Login Config Check**: After Browser or Local Desktop sign-in, CapyBridge automatically inspects your Capy organization's `bridge` MCP and `Compact at` settings. If both are configured, sign-in finishes silently with zero extra clicks; if either is missing, Magpie displays an in-window wizard with one-click README link, live re-check, and continue buttons (toggleable from the top **Capy** provider option or `MAGPIE_CAPY_SETUP_GUIDE=0`).

### 3. Required Capy Setup

To enable extended tools, subagents, web search, and custom client MCPs, add **one** placeholder STDIO MCP server in **Capy Desktop → Settings → MCP & plugins**:

| Field | Value |
| --- | --- |
| Name | `CapyBridge` |
| Key | **`bridge`** (exact) |
| Command / Arguments | `node` / `-e`, `0` (`node -e 0`) |
| Owner / Project | `Organization` / `All projects` |
| Transport | `STDIO` |
| Enabled | On |
| Variables | Empty |

![Add CapyBridge placeholder MCP in Capy](./docs/images/capy-mcp-add.png)

> Keep **only** `bridge` enabled on the Capy side (your local client MCPs stay untouched). Seeing `0 tools` right after saving is normal — once you send a chat turn through Magpie, CapyBridge handles `mcp_sync` directly on its headless device and Capy will display `Connected` with `capy_bridge_call` and synced tools:

![CapyBridge placeholder MCP connected](./docs/images/capy-mcp-connected.jpg)

Next, raise the cloud compaction threshold so 1M models do not compact prematurely at 400K:

- Open **Capy Desktop → Settings → Models → `Catalog` (top-right tab) → target model → `...` → Compact at (your threads)** and set it to `1,048,576` (or `950,000` to let your local agent compact first).
- Recommended: leave **Settings → Agent → Instructions** empty and disable overlapping Capy cloud skills to avoid conflicts with your local agent's prompts.

| Before (Default `400,000`) | After (`1,048,576`) |
| --- | --- |
| ![Default Compact at 400,000](./docs/images/capy-compact-before.jpg) | ![Raised Compact at 1,048,576](./docs/images/capy-compact-after.jpg) |

### 4. Connect Your Coding Agent

List available models (`free` badge indicates verified zero-cost models) and select one:

```bash
magpie provider models capy deepseek/deepseek-v4.1-flash-1214-ads
```

| Agent | Command |
| --- | --- |
| **DSH** | `magpie dsh capy/deepseek/deepseek-v4.1-flash-1214-ads` |
| **Claude Code** | `magpie claude capy/deepseek/deepseek-v4.1-flash-1214-ads` |
| **Codex** | `magpie codex capy/deepseek/deepseek-v4.1-flash-1214-ads` |
| **OpenCode / Cline / Others** | Point any OpenAI-compatible client (`/v1/chat/completions` or `/v1/responses`) to Magpie with model `capy/<model-id>` |

### 5. Self-Check (`doctor`)

Run the built-in read-only diagnostics from the plugin directory:

```bash
node scripts/doctor.mjs --offline
```

## Key Configuration

Common switches live directly on Magpie's **Capy** provider page (`setup-guide`, `session-header`, `compaction-switch`, `wait-on-ads`, `compaction-bridge`). Additional settings use environment variables (restart Magpie after changing):

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAGPIE_CAPY_PROXY` | Auto | Explicit proxy URL, or `off`/`none` for direct connection |
| `MAGPIE_CAPY_SETUP_GUIDE` | UI (`on`) | `0` to disable post-login setup check & wizard |
| `MAGPIE_CAPY_STORE` | `auto` | `sqlite` (SQLite WAL, default on Bun / Node ≥24.15) or `file` (JSON) |
| `MAGPIE_CAPY_COMPACTION_SWITCH` | `auto` | `auto` / `off` / `always` for cross-agent compaction rotation |
| `MAGPIE_CAPY_WAIT_ON_ADS` | UI (`off`) | `1` to open thread and wait for ads to load on `ads_not_loaded` |
| `MAGPIE_CAPY_STRIP_COAUTHOR_GUARD` | `0` | `1` to strip Capy's Git co-author wrapper for strict Bash parsers (e.g. Claude Code) |

For the complete environment reference, FAQ, known limits, and state/log paths, see the [Chinese README](./README.md) and [docs/internals.md](./docs/internals.md).

## Development & Verification

Requires Node.js `^22.19.0 || >=24.0.0`. Always isolate offline test state via `MAGPIE_CAPY_STATE_DIR`:

```bash
node --no-warnings scripts/privacy-scan.mjs
MAGPIE_CAPY_STATE_DIR="$(mktemp -d)" node --no-warnings scripts/check.mjs .
npm pack --dry-run
```

If CapyBridge helps your workflow, consider leaving a **Star** ⭐ or sharing feedback in [Discussions](https://github.com/y1297053372/magpie-capy-bridge/discussions) & [Issues](https://github.com/y1297053372/magpie-capy-bridge/issues).

## Attribution & License

- Derived from [wengchengjian/magpie-capy-desktop](https://github.com/wengchengjian/magpie-capy-desktop) (MIT, 0.3.18); original copyrights and notices are preserved in [LICENSE](./LICENSE) and [NOTICE.md](./NOTICE.md).
- Protocol implementation adapted under MIT from [baiz329/magpie-capy-server](https://github.com/baiz329/magpie-capy-server) alongside community references listed in [NOTICE.md](./NOTICE.md).
- All original additions in this repository are licensed under the [MIT License](./LICENSE).
