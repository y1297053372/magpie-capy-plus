<div align="center">

<img src="./assets/capy-icon.png" alt="CapyBridge" width="88" height="88" />

# CapyBridge for Magpie

**Connect Capy AI's free 1M-context models to Claude Code, Codex, DSH, OpenCode, Cline, and any OpenAI-compatible coding agent**

Native Device Tunnel · Placeholder `bridge` MCP Tool Bridge · Cross-Agent Compaction · 1-Click Auto-Setup Wizard

<p>
  <a href="https://www.npmjs.com/package/magpie-capy-bridge"><img src="https://img.shields.io/npm/v/magpie-capy-bridge?label=npm&color=cb3837" alt="npm" /></a>
  <a href="https://www.npmjs.com/package/magpie-capy-bridge"><img src="https://img.shields.io/npm/dm/magpie-capy-bridge?label=downloads&color=0284c7" alt="npm downloads" /></a>
  <a href="https://github.com/y1297053372/magpie-capy-bridge/releases/tag/v1.3.2"><img src="https://img.shields.io/github/v/release/y1297053372/magpie-capy-bridge?label=release&color=2563eb" alt="Release" /></a>
  <a href="https://github.com/y1297053372/magpie-capy-bridge/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/tests-3%2C566%20passed-16a34a" alt="Tests" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-0f766e" alt="License" /></a>
  <a href="https://usemagpie.ai"><img src="https://img.shields.io/badge/Magpie-Plugin-7c3aed" alt="Magpie Plugin" /></a>
</p>

<p>
  <a href="./README.md">简体中文</a> · <strong>English</strong> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#3-manual-capy-setup-fallback--recommended-tweaks">Capy Setup</a> ·
  <a href="./docs/configuration.md">Configuration (ZH)</a> ·
  <a href="./docs/troubleshooting.md">FAQ &amp; Limits (ZH)</a> ·
  <a href="./CHANGELOG.md">Changelog</a>
</p>

</div>

```bash
magpie plugin add magpie-capy-bridge
```

**CapyBridge** integrates [Capy AI](https://capy.ai) into the [Magpie](https://usemagpie.ai) local gateway (current release **v1.3.2** · provider display name **Capy** · provider id `capy`). Verified end-to-end with **DSH, Claude Code, Codex, and OpenCode**, and compatible with Cline and any other OpenAI-compatible agent routed through Magpie.

> [!NOTE]
> This is an **unofficial community plugin** forked from [wengchengjian/magpie-capy-desktop](https://github.com/wengchengjian/magpie-capy-desktop) (MIT, 0.3.18) with priority optimization for DSH (see [NOTICE.md](./NOTICE.md)). Review [Account & Privacy Risks](#account--privacy-risks) before use — **never use your primary/paid account or send sensitive code**.

```mermaid
flowchart LR
  A["DSH / Claude Code / Codex / OpenCode / Cline"] -->|"OpenAI Chat / Responses"| B["Magpie Local Gateway<br/>Multi-Account Pool · Free Quota Routing"]
  B --> C["CapyBridge Plugin<br/>Native Device Tunnel · bridge MCP · 3-Layer Compaction · SQLite WAL"]
  C -->|"Realtime WebSocket + mcp_sync"| D["Capy AI Cloud<br/>1M Free/Ads Models · Native Tool Protocol"]
```

## Why CapyBridge?

| Dimension | Prompt-Injection / Code-Block Proxies | CapyBridge |
| --- | --- | --- |
| **Native Tools & Dynamic MCP** | Stuffs client tool schemas into system prompts or parses fake code blocks; brittle arguments & prompt bloat | **Native Device Tunnel + Native Tool Protocol + `bridge` Placeholder MCP** (`mcp_sync` / `capy_bridge_call`): core bash/read/edit/patch tools run natively, while extended tools, subagents & custom MCPs pass through dynamically |
| **Long Sessions & `/compact`** | Client `/compact` breaks thread prefix with `400`, cloud auto-compaction drops streams | **Full 3-Layer Bidirectional Compaction**: auto-detects `/compact` summaries across DSH / Claude Code / Codex / OpenCode and rotates to a clean short thread; waits safely on Capy cloud compaction; optional isolated DSH compaction bridge |
| **Zero-Friction Onboarding** | Manual multi-screen setup; missing `bridge` MCP or low `Compact at` fails silently | **In-App Login Wizard with 1-Click Auto-Setup**: inspects your Capy cloud config right after sign-in — silent pass when ready, or click **1-Click Auto-Configure** to create/enable `bridge` MCP and raise personal `Compact at` on free 1M models in seconds (never writes silently) |
| **Multi-Account & Free Routing** | Zero paid credits demote free models; desktop import shares sessions | **Free models stay routable at $0 balance**; isolated temporary browser login creates independent Clerk sessions for multi-account pooling |
| **Reliability & Restart Safety** | Host reloads or forked chats corrupt held tools or replay side effects | **SQLite WAL persistence**, cross-agent sidechat/fork isolation, one-time host-restart delivery manifests, and **3,566 offline regression tests** |

---

## Quick Start

### 1. Install

Install and start [Magpie](https://usemagpie.ai), then install CapyBridge from npm:

```bash
magpie plugin add magpie-capy-bridge
magpie plugin list
```

Verify `magpie-capy-bridge` is listed as `on`. You can also install via **Magpie Desktop → Plugins → Discover** (search `CapyBridge`) or pinned from GitHub (`magpie plugin add github:y1297053372/magpie-capy-bridge#v1.3.2`).

### 2. Sign In & 1-Click Auto-Setup

Open **Providers → Capy** in Magpie Desktop, or run `magpie plugin login capy`:

| Method | Best For |
| --- | --- |
| **Browser Login (Recommended)** | Launches an isolated temporary profile in your default Chromium browser (Edge/Chrome/Brave/Vivaldi) so every account gets an independent Clerk session — ideal for multi-account pools without kicking out Capy Desktop. |
| **Import from Capy Desktop (Windows)** | Fast read-only import from an already signed-in local Capy Desktop client. Shares the same Clerk session with the desktop app. |
| **Paste Cookie (Headless)** | Headless / server environments: paste the `clerk.capy.ai` Cookie header (`__client`) and `__session` / Clerk session ID. |

**Post-Login Check & 1-Click Auto-Configure**: After Browser or Desktop sign-in, CapyBridge checks your Capy `bridge` MCP and `Compact at` rules read-only. If already ready, sign-in finishes with zero extra clicks; if incomplete, click **1-Click Auto-Configure (Recommended)** inside Magpie's login modal to create/enable `bridge` MCP and raise personal `Compact at` to context max (e.g. `1,048,576`) on free long-context models, then auto-verify and complete sign-in. It never writes silently, never overwrites conflicting custom `bridge` configs, and never lowers existing thresholds.

### 3. Manual Capy Setup (Fallback & Recommended Tweaks)

> [!TIP]
> If you used **1-Click Auto-Configure** during sign-in, you can skip the manual forms below and jump straight to [Step 4](#4-connect-your-coding-agent).

1. **Placeholder STDIO MCP** (**Capy → Settings → MCP & plugins**, keep only `bridge` enabled on Capy):
   - Name: `CapyBridge` · Key: **`bridge`** · Command/Args: `node` / `-e`, `0` · Owner/Project: `Organization` / `All projects` · Transport: `STDIO` · Enabled: On.
   - Showing `0 tools` right after saving is normal; once Magpie sends a chat turn, Capy updates to `Connected` with `capy_bridge_call` and synced tools.

![Add CapyBridge placeholder MCP in Capy](./docs/images/capy-mcp-add.png)
![CapyBridge placeholder MCP connected](./docs/images/capy-mcp-connected.jpg)

2. **Raise `Compact at`** (**Capy → Settings → Models → `Catalog` → model → `...` → Compact at (your threads)**): raise from `400,000` to `1,048,576` (or `950,000`).
3. **Recommended**: leave **Settings → Agent → Instructions** empty and disable overlapping Capy cloud skills.

| Before (`400,000`) | After (`1,048,576`) |
| --- | --- |
| ![Default Compact at 400,000](./docs/images/capy-compact-before.jpg) | ![Raised Compact at 1,048,576](./docs/images/capy-compact-after.jpg) |

### 4. Connect Your Coding Agent

Expose a verified `free` model in Magpie and point your agent to `capy/<model-id>`:

```bash
magpie provider models capy deepseek/deepseek-v4.1-flash-1214-ads
```

| Agent | Command |
| --- | --- |
| **DSH** | `magpie dsh capy/deepseek/deepseek-v4.1-flash-1214-ads` |
| **Claude Code** | `magpie claude capy/deepseek/deepseek-v4.1-flash-1214-ads` |
| **Codex** | `magpie codex capy/deepseek/deepseek-v4.1-flash-1214-ads` |
| **OpenCode / Cline / Others** | Point any OpenAI-compatible client (`/v1/chat/completions` or `/v1/responses`) to Magpie with `capy/<model-id>` |

Run `node scripts/doctor.mjs --offline` in the plugin folder anytime for read-only diagnostics.

---

## Account & Privacy Risks

- This plugin reverse-engineers Capy's private `/app` API to emulate the desktop client, which may violate Terms of Service and can lead to account suspension. **Do not use a primary account, bound payment card, prepaid credits, or important repositories.** Use at your own risk.
- Ad-sponsored models (`-ads`) are region-restricted and do **not** guarantee Zero Data Retention (**No ZDR**). Never send credentials, tokens, private keys, or proprietary source code.
- Telemetry (`/telemetry/*`) and `/me/acquisition` are not sent, but conversation messages, attachments, tool schemas, and tool outputs still go to Capy cloud. Keep client command/write approvals enabled.

## Documentation

- [Configuration, Env Vars & DSH Extensions (ZH)](./docs/configuration.md)
- [Troubleshooting FAQ & Known Limits (ZH)](./docs/troubleshooting.md)
- [Protocol & State-Machine Internals (ZH)](./docs/internals.md)
- [Changelog](./CHANGELOG.md)

If CapyBridge helps your workflow, consider leaving a **Star** ⭐ or joining [Discussions](https://github.com/y1297053372/magpie-capy-bridge/discussions) & [Issues](https://github.com/y1297053372/magpie-capy-bridge/issues).

## Attribution & License

- Derived from [wengchengjian/magpie-capy-desktop](https://github.com/wengchengjian/magpie-capy-desktop) (MIT, 0.3.18); original copyrights and notices are preserved in [LICENSE](./LICENSE) and [NOTICE.md](./NOTICE.md).
- Protocol implementation adapted under MIT from [baiz329/magpie-capy-server](https://github.com/baiz329/magpie-capy-server) alongside community references listed in [NOTICE.md](./NOTICE.md).
- All original additions in this repository are licensed under the [MIT License](./LICENSE).
