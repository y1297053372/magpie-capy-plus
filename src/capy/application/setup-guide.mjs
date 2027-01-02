import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { redact } from "../observability/redact.mjs";
import path from "node:path";
import { withSignal } from "../adapters/platform/http.mjs";
import { isZeroCostFirstParty } from "./app-free-models.mjs";

export const CAPY_README_SETUP_URL = "https://github.com/y1297053372/magpie-capy-bridge#3-capy-%E7%AB%AF%E5%BF%85%E9%85%8D%E4%B8%8E%E6%8E%A8%E8%8D%90%E8%AE%BE%E7%BD%AE";
export const DEFAULT_COMPACT_AT_FLOOR = 400_000;
export const BRIDGE_MCP_PAYLOAD = Object.freeze({
  owner: "organization", serverKey: "bridge", displayName: "CapyBridge", placement: "machine",
  transport: "stdio", command: "node", args: Object.freeze(["-e", "0"]), auth: "none",
});

const normalized = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const isBridge = server => normalized(server?.serverKey) === "bridge";
const isStdio = server => normalized(server.transport) === "stdio";
const allProjects = server => server.projectId == null || server.projectId === "";

function evaluateMcp(servers) {
  if (!Array.isArray(servers)) return { status: "unknown", reason: "unavailable" };
  const bridges = servers.filter(isBridge);
  if (!bridges.length) return { status: "missing", reason: "not_found" };
  const enabled = bridges.filter(server => server.enabled === true);
  const stdio = (enabled.length ? enabled : bridges).filter(isStdio);
  if (!stdio.length) return { status: "missing", reason: "wrong_transport" };
  if (!stdio.some(allProjects))
    return { status: "missing", reason: "project_scoped" };
  if (!enabled.length) return { status: "missing", reason: "disabled" };
  return { status: "configured", extraEnabledCount: servers.filter(server => server?.enabled === true).length - 1 };
}

function evaluateCompactAt(myRules, orgRules) {
  if (!Array.isArray(myRules) && !Array.isArray(orgRules))
    return { status: "unknown", reason: "unavailable", maxCompactAt: 0 };
  const rules = [myRules, orgRules].filter(Array.isArray).flat();
  const maxCompactAt = rules.reduce((max, rule) =>
    Number.isFinite(rule?.compactAt) ? Math.max(max, rule.compactAt) : max, 0);
  return maxCompactAt > DEFAULT_COMPACT_AT_FLOOR
    ? { status: "configured", maxCompactAt }
    : { status: "missing", reason: rules.length ? "not_raised" : "not_set", maxCompactAt };
}

export function evaluateCapySetup({ mcpServers, myCompactAt, orgCompactAt } = {}) {
  const mcp = evaluateMcp(mcpServers);
  const compactAt = evaluateCompactAt(myCompactAt, orgCompactAt);
  const complete = mcp.status === "configured" && compactAt.status === "configured";
  const missing = mcp.status === "missing" || compactAt.status === "missing";
  return { mcp, compactAt, complete, missing, outcome: complete ? "complete" : missing ? "missing" : "unknown" };
}

// 每项独立响应取消，保留其他接口已经返回的结果。查询失败与已核实的空列表必须区分。
async function readSetup(app, session, jwt, signal, includeModels = false) {
  const methods = ["listMcpServers", "listMyCompactAt", "listCompactAt"];
  if (includeModels) methods.push("listAppModels");
  const results = await Promise.allSettled(methods.map(method =>
    withSignal(signal, () => app[method](jwt, session.orgId, signal, session.clientId))));
  const [mcpServers, myCompactAt, orgCompactAt, models] = results.map(result =>
    result.status === "fulfilled" && Array.isArray(result.value) ? result.value : null);
  return { mcpServers, myCompactAt, orgCompactAt, models };
}

export async function inspectCapySetup({ app, session, signal, timeoutMs = 6000, sessionJwt } = {}) {
  let timer;
  try {
    if (!session?.orgId?.trim() || !session.clerk) return evaluateCapySetup();
    const timeoutController = new AbortController();
    timer = setTimeout(() => timeoutController.abort(new DOMException("Timeout", "TimeoutError")), timeoutMs);
    timer.unref?.();
    const probeSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
    const loadJwt = typeof sessionJwt === "function"
      ? () => sessionJwt(session, probeSignal)
      : () => app.sessionJwt(session.clerk, probeSignal);
    const jwt = await withSignal(probeSignal, loadJwt);
    if (!jwt) return evaluateCapySetup();
    return evaluateCapySetup(await readSetup(app, session, jwt, probeSignal));
  } catch {
    return evaluateCapySetup();
  } finally {
    clearTimeout(timer);
  }
}

// 只保留错误类别，不把响应正文、组织信息或请求头带进向导。
function writeError(error) {
  if (error?.status === 403) return "权限不足";
  if (error?.status === 401) return "登录已过期";
  if (error?.name === "TimeoutError") return "请求超时";
  return "写入失败";
}

async function configureBridge(servers, write) {
  const current = evaluateMcp(servers);
  if (current.status === "unknown") return { status: "skipped", reason: "unavailable" };
  if (current.status === "configured") return { status: "already_configured" };
  try {
    if (current.reason === "not_found") {
      await write("createMcpServer", BRIDGE_MCP_PAYLOAD);
      return { status: "created" };
    }
    const disabled = servers.find(server => isBridge(server) && server.enabled === false && isStdio(server)
      && allProjects(server) && typeof server.id === "string" && server.id.trim());
    if (!disabled) return { status: "conflict", reason: current.reason === "disabled" ? "missing_id" : current.reason };
    await write("enableMcpServer", disabled.id);
    return { status: "enabled" };
  } catch (error) {
    return { status: "failed", error: writeError(error) };
  }
}

function compactAtModelName(id) {
  if (typeof id !== "string") return "";
  const trimmed = id.trim();
  if (!trimmed) return "";
  const slash = trimmed.lastIndexOf("/");
  const bare = (slash >= 0 ? trimmed.slice(slash + 1) : trimmed).trim().toLowerCase();
  return bare && bare.length <= 64 && /^[a-z0-9][a-z0-9.-]*$/u.test(bare) ? bare : "";
}

async function configureCompactAt({ myCompactAt, orgCompactAt, models }, write, signal) {
  if (evaluateCompactAt(myCompactAt, orgCompactAt).status === "configured") return { status: "already_configured" };
  // 个人规则不可读时，不能证明覆盖写入只会调高阈值。
  if (!myCompactAt || !models) return { status: "skipped", reason: "unavailable" };
  const candidates = [];
  for (const m of models) {
    if (m?.auth !== "capy" || m.byok || m.unavailable) continue;
    const model = compactAtModelName(m.id);
    if (!model || !Number.isInteger(m.limits?.context) || m.limits.context <= DEFAULT_COMPACT_AT_FLOOR) continue;
    candidates.push({ model, context: m.limits.context, free: isZeroCostFirstParty(m) || m.ads === true });
  }
  const free = candidates.filter(m => m.free);
  const targets = new Map();
  for (const m of free.length ? free : candidates) {
    if (!free.length && targets.size >= 5) break;
    if (!targets.has(m.model)) targets.set(m.model, m.context);
  }
  if (!targets.size) return { status: "no_target" };
  const current = new Map();
  for (const { model, compactAt } of myCompactAt) {
    const key = compactAtModelName(model);
    if (key) current.set(key, Math.max(current.get(key) ?? 0, compactAt));
  }
  let updated = 0;
  const errors = [];
  for (const [model, compactAt] of targets) {
    signal.throwIfAborted();
    if (current.get(model) >= compactAt) continue;
    try {
      await write("upsertMyCompactAt", { model, compactAt });
      updated++;
    } catch (error) {
      signal.throwIfAborted();
      errors.push(writeError(error));
    }
  }
  return { status: errors.length ? (updated ? "partial" : "failed") : "updated", updated, errors };
}

export async function configureCapySetup({ app, session, signal, timeoutMs = 15_000, sessionJwt } = {}) {
  signal?.throwIfAborted();
  if (!session?.orgId?.trim() || !session.clerk) throw new Error("Capy 登录信息不完整，请重新登录");
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(new DOMException("Timeout", "TimeoutError")), timeoutMs);
  const active = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  try {
    const jwt = await withSignal(active, () => sessionJwt ? sessionJwt(session, active) : app.sessionJwt(session.clerk, active));
    if (!jwt) throw new Error("无法确认 Capy 登录状态，请重新登录");
    const before = await readSetup(app, session, jwt, active, true);
    active.throwIfAborted();
    const write = (method, value) => withSignal(active, () => app[method](jwt, session.orgId, value, active, session.clientId));
    const mcp = await configureBridge(before.mcpServers, write);
    active.throwIfAborted();
    const compactAt = await configureCompactAt(before, write, active);
    active.throwIfAborted();
    const inspection = evaluateCapySetup(await readSetup(app, session, jwt, active));
    active.throwIfAborted();
    return { mcp, compactAt, inspection, configured: inspection.outcome === "complete" };
  } finally {
    clearTimeout(timer);
  }
}

const mcpReasons = {
  not_found: "尚未创建 bridge", disabled: "bridge 未启用",
  wrong_transport: "传输方式应为 STDIO", project_scoped: "仅对单个项目生效",
  missing_id: "缺少可启用的服务器编号",
};

function missingSummary({ mcp, compactAt }) {
  const parts = [];
  if (mcp?.status === "missing") parts.push("占位 MCP（" + (mcpReasons[mcp.reason] ?? "请检查 bridge") + "）");
  if (compactAt?.status === "missing") {
    const detail = compactAt.reason === "not_raised"
      ? "当前最高 " + (compactAt.maxCompactAt ?? 0).toLocaleString("en-US") : "尚未设置";
    parts.push("模型 Compact at（" + detail + "）");
  }
  return parts;
}

function canConfigure({ outcome, mcp, compactAt } = {}) {
  return outcome === "missing" && ((mcp?.status === "missing" && ["not_found", "disabled"].includes(mcp.reason))
    || compactAt?.status === "missing");
}

function configurationNote({ mcp, compactAt, inspection }) {
  const parts = [];
  if (mcp?.status === "created") parts.push("已创建 bridge");
  if (mcp?.status === "enabled") parts.push("已启用 bridge");
  if (mcp?.status === "conflict") parts.push("已有 bridge 未改动，请手动检查");
  if (mcp?.status === "failed") parts.push("bridge 写入失败");
  if (mcp?.status === "skipped") parts.push("未查到 MCP 列表，已跳过");
  if (compactAt?.updated > 0) parts.push("已调高 " + compactAt.updated + " 个模型的 Compact at");
  if (compactAt?.status === "no_target") parts.push("没有可调高的长上下文模型");
  if (compactAt?.status === "skipped") parts.push("模型或个人规则查询失败，已跳过");
  if (compactAt?.status === "partial") parts.push("部分模型写入失败");
  if (compactAt?.status === "failed") parts.push("模型阈值写入失败");
  if (inspection?.outcome === "unknown") parts.push("复查未能确认结果");
  return (parts.length ? parts.join("，") : "配置尚未完成") + "。请重新检测或查看 README 手动配置。";
}

export function formatSetupPromptMessage({ accountId, inspection = evaluateCapySetup(), note, automatic = canConfigure(inspection) } = {}) {
  const { mcp, compactAt } = inspection;
  const missing = missingSummary({ mcp, compactAt });
  // Magpie 登录提示使用普通 <span>（white-space: normal 会把换行折叠成空格），
  // 因此输出单段克制短句，详细图文步骤交给 README 按钮直达。
  if (note) {
    note = redact(note).replace(/\s+/gu, " ").trim();
    return missing.length
      ? `${note} 当前缺项：${missing.join("、")}。`
      : note;
  }
  const account = String(accountId ?? "").replace(/\s+/gu, " ").trim().slice(0, 120);
  const head = account ? `已登录 Capy（${account}）` : "已登录 Capy";
  const guide = !automatic ? "请查看 README，配好后点「重新检测」。"
    : "可点「一键自动配置」或查看 README 手动配置。"
      + (compactAt?.status === "missing" ? "优先调高免费模型，无匹配时最多调高 5 个其他模型。" : "");
  if (missing.length === 2) {
    return `${head}，还缺 2 项必配：${missing[0]}、${missing[1]}。${guide}`;
  }
  if (missing.length === 1) {
    const okPart = mcp?.status === "configured" ? "占位 MCP 已就绪，"
      : compactAt?.status === "configured" ? "模型压缩上限已调高，" : "";
    return `${head}，${okPart}还差 1 项必配：${missing[0]}。${guide}`;
  }
  return `${head}，暂未能确认云端配置（查询失败或超时）。如尚未在 Capy 桌面端配置 bridge 占位 MCP 与模型 Compact at，建议先查看 README。`;
}

function defaultOpenUrl(url, platform) {
  const command = platform === "win32" ? "rundll32.exe" : platform === "darwin" ? "open" : "xdg-open";
  const args = platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  const child = spawn(command, args, { shell: false, stdio: "ignore", detached: true, windowsHide: true });
  child.unref();
  // 找不到打开命令时，spawn 通过异步 error 事件报告失败。
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", resolve);
  });
}

function headless(env, platform) {
  if (env.CI || env.SSH_CONNECTION || env.SSH_TTY) return true;
  return platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY;
}

// 同进程串行认领未知状态提示，避免并发登录时重复提醒或覆盖其他组织的记录。
let markerQueue = Promise.resolve();
function claimFallback(file, orgKey, method, signal) {
  const operation = markerQueue.then(async () => {
    signal.throwIfAborted();
    let data;
    try { data = JSON.parse(await readFile(file, { encoding: "utf8", signal })); }
    catch (error) {
      if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    }
    const orgs = data?.version === 2 && data.orgs && typeof data.orgs === "object" && !Array.isArray(data.orgs)
      ? data.orgs : {};
    if (orgs[orgKey]) return false;
    // 旧版已展示过的标记只归给第一个需要兜底的组织。
    const legacy = data?.version === 1;
    orgs[orgKey] = legacy ? { shownAt: data.shownAt, method: data.method }
      : { shownAt: new Date().toISOString(), method };
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    signal.throwIfAborted();
    await writeFile(file, JSON.stringify({ version: 2, orgs }), { mode: 0o600 });
    return !legacy;
  });
  markerQueue = operation.catch(() => {});
  return operation;
}

function guideEnabled(env, enabled, isEnabled) {
  if (/^(1|true|on)$/i.test(String(env.MAGPIE_CAPY_NO_SETUP_POPUP).trim())) return false;
  const value = String(env.MAGPIE_CAPY_SETUP_GUIDE).trim();
  if (/^(0|false|off)$/i.test(value)) return false;
  if (/^(1|true|on)$/i.test(value)) return true;
  if (enabled === false) return false;
  return typeof isEnabled !== "function" || Boolean(isEnabled());
}

const setupOptions = [
  { label: "查看 README 配置指南 ↗", value: "open_readme", hint: "在默认浏览器打开 GitHub README 图文配置章节" },
  { label: "我已配好，重新检测", value: "recheck", hint: "重新核对 Capy 云端配置" },
  { label: "稍后配置，完成登录", value: "continue", hint: "先保存登录，稍后再配置" },
];
const automaticOptions = [
  { label: "一键自动配置（推荐）", value: "auto_configure", hint: "自动创建/启用 bridge 占位 MCP 并调高免费长上下文模型 Compact at" },
  ...setupOptions,
];
const waitOptions = [
  { label: "我已完成登录，继续", value: "wait" },
  { label: "重新打开登录窗口", value: "reopen" },
];
const SESSION_TTL_MS = 120_000;
const WAITING = Symbol("waiting");

export function createLoginSetupWizard({
  stateDir, login, inspect, configure, openUrl, isEnabled, logger, env = process.env, isTest = false, platform = process.platform,
  enabled = true, browserWaitMs = 45_000, inspectTimeoutMs = 5_000, readmeUrl = CAPY_README_SETUP_URL,
} = {}) {
  const marker = stateDir && path.join(stateDir, "setup-guide-shown.json");
  const open = openUrl ?? (url => defaultOpenUrl(url, platform));
  const flows = new Map();
  const shown = new Set();
  let closed = false;

  function warn() {
    try { logger?.warn?.("setup_guide_unavailable"); } catch {}
  }

  function discard(method) {
    const flow = flows.get(method);
    if (!flow) return;
    flows.delete(method);
    clearTimeout(flow.timer);
    flow.controller.abort();
    flow.session = flow.probe = undefined;
  }

  function finish(flow) {
    flow.controller.signal.throwIfAborted();
    flow.ready = true;
    flow.timer = setTimeout(() => discard(flow.method), SESSION_TTL_MS);
    flow.timer.unref?.();
    return null;
  }

  function takeSession(method) {
    const flow = flows.get(method);
    if (!flow?.ready) return;
    const session = flow.session;
    discard(method);
    return session;
  }

  function prompt(flow, note) {
    const waiting = !flow.session;
    const automatic = !waiting && typeof configure === "function" && canConfigure(flow.inspection);
    const key = waiting ? "wait_" + ++flow.waitStep : "setup_" + ++flow.setupStep;
    const message = waiting ? "仍在独立浏览器窗口等待 Capy 登录（无需重开），完成后点击下方继续。"
      : formatSetupPromptMessage({ accountId: flow.session.accountId, inspection: flow.inspection, note, automatic });
    flow.prompt = { type: "select", key, message, options: waiting ? waitOptions : automatic ? automaticOptions : setupOptions };
    return flow.prompt;
  }

  function canInspect() {
    if (headless(env, platform)) return false;
    if (typeof openUrl !== "function" && (isTest || env.NODE_TEST_CONTEXT || process.env.NODE_TEST_CONTEXT
      || process.execArgv.some(arg => arg === "--test" || arg.startsWith("--test-")))) return false;
    return guideEnabled(env, enabled, isEnabled);
  }

  async function check(flow) {
    const { method, session, controller: { signal } } = flow;
    const deadline = new AbortController();
    const probeSignal = AbortSignal.any([signal, deadline.signal]);
    let timer;
    try {
      if (!canInspect()) return finish(flow);
      flow.inspection = await withSignal(probeSignal, () => {
        const result = inspect?.({ method, session, orgId: session.orgId, accountId: session.accountId,
          signal: probeSignal, timeoutMs: inspectTimeoutMs });
        // 内置检测先到期，可保留已返回的部分结果。外层也约束不响应取消的注入实现。
        timer = setTimeout(() => deadline.abort(), inspectTimeoutMs);
        return result;
      });
    } catch {
      signal.throwIfAborted();
      flow.inspection = undefined;
      warn();
    } finally {
      clearTimeout(timer);
    }
    signal.throwIfAborted();
    flow.inspection ??= evaluateCapySetup();
    if (flow.inspection.outcome === "complete") return finish(flow);
    if (flow.inspection.outcome !== "missing" && !flow.setupStep) {
      const key = createHash("sha256").update(String(session.orgId ?? "").trim()).digest("hex");
      if (shown.has(key)) return finish(flow);
      try {
        if (marker && !await claimFallback(marker, key, method, signal)) return finish(flow);
      } catch {
        signal.throwIfAborted();
        warn();
      }
      signal.throwIfAborted();
      shown.add(key);
    }
    return prompt(flow);
  }

  async function advance(flow, action) {
    if (action === "continue") return finish(flow);
    if (action === "recheck") return check(flow);
    if (action === "reopen") {
      flow.controller.abort();
      flow.controller = new AbortController();
      flow.probe = undefined;
    }
    const { method, controller: { signal } } = flow;
    if (action === "auto_configure") {
      const { session } = flow;
      const timeoutMs = 15_000;
      const deadline = new AbortController();
      const active = AbortSignal.any([signal, deadline.signal]);
      const timer = setTimeout(() => deadline.abort(new DOMException("Timeout", "TimeoutError")), timeoutMs);
      try {
        const result = await withSignal(active, () => configure({
          method, session, orgId: session.orgId, accountId: session.accountId, signal: active, timeoutMs,
        }));
        signal.throwIfAborted();
        flow.inspection = result?.inspection ?? evaluateCapySetup();
        if (flow.inspection.outcome === "complete") return finish(flow);
        return prompt(flow, configurationNote(result ?? {}));
      } catch (error) {
        signal.throwIfAborted();
        warn();
        return prompt(flow, "自动配置未完成（" + writeError(error) + "）。请先重新检测，或查看 README 手动配置。");
      } finally {
        clearTimeout(timer);
      }
    }
    if (action === "open_readme") {
      let opened = false;
      try {
        const dispatch = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
        opened = await withSignal(dispatch, () => open(readmeUrl)) !== false;
      } catch {
        signal.throwIfAborted();
        warn();
      }
      signal.throwIfAborted();
      return prompt(flow, opened ? "✓ 已在浏览器打开 GitHub README 配置章节，配好后点「重新检测」或直接完成登录。"
        : "未能自动打开浏览器，请手动访问 GitHub README 配置章节：" + readmeUrl);
    }

    // 超时只结束本次 prompt 的等待。后续 wait 沿用同一个登录任务和同一个浏览器。
    flow.probe ??= withSignal(signal, () => login.login(method, signal));
    let timer;
    try {
      const session = method === "browser" ? await Promise.race([
        flow.probe, new Promise(resolve => { timer = setTimeout(() => resolve(WAITING), browserWaitMs); }),
      ]) : await flow.probe;
      signal.throwIfAborted();
      if (session === WAITING) return prompt(flow);
      if (!session) throw new Error("未获取到登录会话，请重试");
      flow.session = session;
      flow.probe = undefined;
    } catch (error) {
      signal.throwIfAborted();
      const reason = redact(error?.message || "请重新登录");
      throw new Error((method === "browser" ? "Capy 浏览器登录失败，" : "Capy 本机导入失败，") + reason);
    } finally {
      clearTimeout(timer);
    }
    return check(flow);
  }

  async function ask(method, inputs = {}) {
    if (closed) throw new Error("Capy 登录向导已关闭");
    if (method !== "local" && method !== "browser") return null;
    if (!inputs || !Object.keys(inputs).length) {
      discard(method);
      const flow = { method, controller: new AbortController(), waitStep: 0, setupStep: 0 };
      flows.set(method, flow);
      return advance(flow);
    }
    const flow = flows.get(method);
    // Magpie 提交选择后立即用相同 inputs 再询问。步骤 key 每次递增，缓存进行中及已完成的结果（包括 null）。
    const step = flow?.prompt;
    if (!step || !Object.hasOwn(inputs, step.key)) {
      const last = flow?.last;
      if (last && inputs[last.key] === last.value) return last.result;
      throw new Error("Capy 登录步骤已失效，请重新登录");
    }
    const value = inputs[step.key];
    if (!step.options.some(option => option.value === value)) throw new Error("无效的 Capy 登录选项");
    flow.prompt = undefined;
    flow.last = { key: step.key, value, result: advance(flow, value) };
    return flow.last.result;
  }

  async function close() {
    closed = true;
    for (const method of flows.keys()) discard(method);
    await markerQueue;
  }

  return { ask, takeSession, close };
}
