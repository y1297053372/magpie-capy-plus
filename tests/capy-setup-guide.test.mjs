import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { CapyAppClient } from "../src/capy/adapters/capy/app-client.mjs";
import { LoginUseCase, loginJwtOf } from "../src/capy/application/login.mjs";
import {
  CAPY_README_SETUP_URL, DEFAULT_COMPACT_AT_FLOOR, createLoginSetupWizard, evaluateCapySetup,
  BRIDGE_MCP_PAYLOAD, configureCapySetup, inspectCapySetup, formatSetupPromptMessage,
} from "../src/capy/application/setup-guide.mjs";

const signedIn = { accountId: "demo offline", orgId: "first-org" };
const desktop = { DISPLAY: ":0", NODE_TEST_CONTEXT: "child" };
const bridge = { serverKey: " Bridge ", transport: " StDiO ", projectId: null, enabled: true };
const raised = [{ model: "demo", compactAt: 1_048_576 }];
const complete = evaluateCapySetup({ mcpServers: [bridge], myCompactAt: raised });
const missing = evaluateCapySetup({ mcpServers: [], orgCompactAt: [] });
const session = { orgId: "sample / org", clientId: "offline", clerk: {} };

test("LoginUseCase 并行拉取 me/organizations，且登录实查复用刚换出的短效 JWT 不重复换票", async () => {
  const order = [];
  let jwtCalls = 0;
  const meGate = Promise.withResolvers();
  const orgGate = Promise.withResolvers();
  const app = {
    async sessionJwt() { jwtCalls++; return "fresh-jwt"; },
    async me() { order.push("me"); meGate.resolve(); await orgGate.promise; return { id: "u1", email: "demo@example.com" }; },
    async organizations() { order.push("orgs"); orgGate.resolve(); await meGate.promise; return [{ id: "org-1" }]; },
    async mintApiKey() { return { plaintext: "capy_demo_key", keyId: "k1" }; },
    async listMcpServers(jwt) { assert.equal(jwt, "fresh-jwt"); return [bridge]; },
    async listMyCompactAt(jwt) { assert.equal(jwt, "fresh-jwt"); return raised; },
    async listCompactAt(jwt) { assert.equal(jwt, "fresh-jwt"); return []; },
  };
  const useCase = new LoginUseCase({ app, sources: {} });
  const session = await useCase.complete({ clientJwt: "client", sessionId: "sess-1", source: "browser" });
  assert.deepEqual(order.sort(), ["me", "orgs"]);
  assert.equal(loginJwtOf(session), "fresh-jwt");
  const inspection = await inspectCapySetup({
    app, session, sessionJwt: s => loginJwtOf(s) || app.sessionJwt(s.clerk),
  });
  assert.equal(inspection.outcome, "complete");
  assert.equal(jwtCalls, 1);
});

test("配置接口只读、零重试，兼容 items 和裸数组，丢弃无效规则与无关字段", async t => {
  const app = new CapyAppClient(assert.fail);
  const signal = new AbortController().signal;
  let body;
  const json = t.mock.method(app, "json", async () => body);
  for (const wrap of [items => items, items => ({ items })]) {
    for (const [method, suffix] of [
      ["listMcpServers", "mcp-servers"], ["listCompactAt", "models/compact-at"], ["listMyCompactAt", "me/models/compact-at"],
    ]) {
      body = wrap(method === "listMcpServers" ? [
        { ...bridge, id: "one", displayName: "CapyBridge", command: "node", args: ["-e", "0", null], extra: "ignore" },
        { serverKey: "other", projectId: "one", enabled: "true" }, null, {},
      ] : [
        { ...raised[0], model: " demo ", extra: "ignore" }, { model: " ", compactAt: 22 }, null, {},
        ...[0, -1, NaN, Infinity, "800000", null].map(compactAt => ({ model: "invalid", compactAt })),
      ]);
      const result = await app[method]("offline", session.orgId, signal, session.clientId);
      assert.deepEqual(json.mock.calls.at(-1).arguments, [
        "offline", "/orgs/sample%20%2F%20org/" + suffix, { method: "GET", signal }, {}, { maxRetries: 0 }, session.clientId,
      ]);
      assert.deepEqual(result, method === "listMcpServers" ? [
        { id: "one", serverKey: "Bridge", displayName: "CapyBridge", transport: "StDiO",
          projectId: null, enabled: true, command: "node", args: ["-e", "0"] },
        { id: "", serverKey: "other", displayName: "", transport: "", projectId: "one", enabled: false, command: "", args: [] },
      ] : raised);
    }
  }
  body = { items: null };
  await assert.rejects(app.listMcpServers("offline", session.orgId), /列表格式无效/u);
});

test("配置写接口精确编码路径，仅提交规定字段，透传信号和客户端且禁止重试", async t => {
  const app = new CapyAppClient(assert.fail);
  const signal = new AbortController().signal;
  const json = t.mock.method(app, "json", async () => ({}));
  const payload = { owner: "organization", serverKey: "bridge", displayName: "CapyBridge", placement: "machine",
    transport: "stdio", command: "node", args: ["-e", "0"], auth: "none" };
  assert.deepEqual(BRIDGE_MCP_PAYLOAD, payload);
  assert.ok(Object.isFrozen(BRIDGE_MCP_PAYLOAD) && Object.isFrozen(BRIDGE_MCP_PAYLOAD.args));
  for (const [name, argument, method, suffix, expected] of [
    ["createMcpServer", payload, "POST", "mcp-servers", payload],
    ["enableMcpServer", "a /?#", "POST", "mcp-servers/a%20%2F%3F%23/enable", {}],
    ["upsertMyCompactAt", { ...raised[0], unused: true }, "PUT", "me/models/compact-at", raised[0]],
  ]) {
    await app[name]("offline", session.orgId, argument, signal, session.clientId);
    assert.deepEqual(json.mock.calls.at(-1).arguments, [
      "offline", "/orgs/sample%20%2F%20org/" + suffix, { method, body: JSON.stringify(expected), signal },
      {}, { maxRetries: 0 }, session.clientId,
    ]);
  }
});

test("bridge 逐项区分缺失原因，任一已启用的全项目 stdio 即可，另计其余启用项", () => {
  const other = { ...bridge, serverKey: "other" };
  const disabled = { ...bridge, enabled: false };
  const remote = { ...bridge, transport: "HTTP" };
  const scoped = { ...bridge, projectId: "project" };
  for (const [mcpServers, reason] of [
    [[other], "not_found"], [[disabled], "disabled"], [[disabled, remote], "wrong_transport"],
    [[disabled, remote, scoped], "project_scoped"],
  ]) {
    const inspection = evaluateCapySetup({ mcpServers });
    assert.deepEqual(inspection.mcp, { status: "missing", reason });
    assert.equal(inspection.outcome, "missing");
    assert.equal(inspection.missing, true);
    assert.equal(inspection.complete, false);
  }
  const { mcp } = evaluateCapySetup({ mcpServers: [disabled, other, remote, scoped, { ...bridge, projectId: "" }] });
  assert.deepEqual(mcp, { status: "configured", extraEnabledCount: 3 });
  assert.deepEqual(complete, {
    mcp: { status: "configured", extraEnabledCount: 0 },
    compactAt: { status: "configured", maxCompactAt: 1_048_576 },
    complete: true, missing: false, outcome: "complete",
  });
});

test("Compact at 合并个人和组织的最高值，严格超过 400,000 才算调高，区分空列表和未查到", () => {
  assert.equal(DEFAULT_COMPACT_AT_FLOOR, 400_000);
  assert.deepEqual(evaluateCapySetup({ mcpServers: null, myCompactAt: null, orgCompactAt: null }), {
    mcp: { status: "unknown", reason: "unavailable" },
    compactAt: { status: "unknown", reason: "unavailable", maxCompactAt: 0 },
    complete: false, missing: false, outcome: "unknown",
  });
  const floor = [{ model: "low", compactAt: 400_000 }];
  for (const rules of [{ myCompactAt: [], orgCompactAt: null }, { myCompactAt: null, orgCompactAt: [] }])
    assert.deepEqual(evaluateCapySetup(rules).compactAt, { status: "missing", reason: "not_set", maxCompactAt: 0 });
  assert.deepEqual(evaluateCapySetup({ orgCompactAt: floor }).compactAt,
    { status: "missing", reason: "not_raised", maxCompactAt: 400_000 });
  assert.deepEqual(evaluateCapySetup({ myCompactAt: [{ model: "high", compactAt: 400_001 }] }).compactAt,
    { status: "configured", maxCompactAt: 400_001 });
  for (const [myCompactAt, orgCompactAt] of [[floor, raised], [raised, floor]])
    assert.deepEqual(evaluateCapySetup({ mcpServers: [bridge], myCompactAt, orgCompactAt }), complete);
  assert.equal(evaluateCapySetup({ orgCompactAt: raised }).outcome, "unknown");
  assert.equal(evaluateCapySetup({ mcpServers: [bridge] }).outcome, "unknown");
});

test("取票后并发实查，单接口抛错或超时仍保留已返回的检测结果", async () => {
  const probes = [];
  const started = Promise.withResolvers();
  const app = {
    sessionJwt(clerk, signal) {
      assert.equal(clerk, session.clerk);
      probes.push(signal);
      return "offline";
    },
    listMcpServers(...args) { probes.push(args); return started.promise; },
    listMyCompactAt(...args) { probes.push(args); throw new Error("offline"); },
    listCompactAt(...args) { probes.push(args); started.resolve([bridge]); return raised; },
  };
  assert.deepEqual(await inspectCapySetup({ app, session }), complete);
  assert.equal(probes.length, 4);
  for (const args of probes.slice(1)) {
    assert.deepEqual(args, ["offline", session.orgId, probes[0], session.clientId]);
    assert.equal(args[2], probes[0]);
  }
  const never = () => new Promise(() => {});
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const partial = await inspectCapySetup({ app: { ...app, listMcpServers: never }, session, timeoutMs: 20 });
    assert.deepEqual(partial, evaluateCapySetup({ orgCompactAt: raised }));
    assert.equal(probes.at(-1)[2].aborted, true);
    const timeout = await inspectCapySetup({ app: { sessionJwt: never }, session, timeoutMs: 20 });
    assert.deepEqual(timeout, evaluateCapySetup());
  } finally { clearTimeout(keepAlive); }
});

test("实查校验会话并服从外部取消，取票失败时不发起配置请求", async t => {
  const start = Promise.withResolvers();
  const app = { sessionJwt: t.mock.fn((_, signal) => {
    start.resolve(signal);
    return new Promise(() => {});
  }), listMcpServers: t.mock.fn() };
  for (const input of [null, {}, { orgId: "demo" }, { orgId: "  ", clerk: {} }])
    assert.deepEqual(await inspectCapySetup({ app, session: input }), evaluateCapySetup());
  assert.deepEqual(await inspectCapySetup({ app, session, signal: AbortSignal.abort() }), evaluateCapySetup());
  assert.equal(app.sessionJwt.mock.callCount(), 0);
  const controller = new AbortController();
  const pending = inspectCapySetup({ app, session, signal: controller.signal });
  const signal = await start.promise;
  controller.abort();
  assert.deepEqual(await pending, evaluateCapySetup());
  assert.equal(signal.aborted, true);
  app.sessionJwt = async () => { throw new Error("offline"); };
  assert.deepEqual(await inspectCapySetup({ app, session }), evaluateCapySetup());
  assert.equal(app.listMcpServers.mock.callCount(), 0);
});

const longModel = { id: "demo", auth: "capy", limits: { context: 1_048_576 }, pricing: { input: 0, output: 0 } };

function setupCloud({ servers = [], personal = [], org = [], models = [longModel] } = {}) {
  const reads = [], writes = [], tickets = [];
  const app = {
    sessionJwt(...args) { tickets.push(args); return "offline"; },
    listMcpServers(...args) { reads.push(["servers", ...args]); return servers; },
    listMyCompactAt(...args) { reads.push(["personal", ...args]); return personal; },
    listCompactAt(...args) { reads.push(["org", ...args]); return org; },
    listAppModels(...args) { reads.push(["models", ...args]); return models; },
    createMcpServer(...args) { writes.push(["create", ...args]); servers = [...servers, bridge]; },
    enableMcpServer(...args) {
      writes.push(["enable", ...args]);
      servers = servers.map(m => m.id === args[2] ? { ...m, enabled: true } : m);
    },
    upsertMyCompactAt(...args) { writes.push(["compact", ...args]); personal = [...personal, args[2]]; },
  };
  return { app, reads, writes, tickets, run: options => configureCapySetup({ app, session, ...options }) };
}

test("一次取票并行预读四项，创建 bridge 与个人规则后用原票复查三项", async t => {
  const f = setupCloud({ servers: [{ ...bridge, serverKey: "other" }] });
  const gate = Promise.withResolvers();
  const original = f.app.listMcpServers;
  f.app.listMcpServers = async (...args) => {
    const result = original(...args);
    await gate.promise;
    return result;
  };
  const sessionJwt = t.mock.fn(() => "shared");
  const pending = f.run({ sessionJwt });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.reads.length, 4);
  assert.equal(f.writes.length, 0);
  gate.resolve();
  const result = await pending;
  assert.equal(sessionJwt.mock.callCount(), 1);
  assert.equal(f.tickets.length, 0);
  const [target, signal] = sessionJwt.mock.calls[0].arguments;
  assert.equal(target, session);
  assert.deepEqual(f.reads.map(([name]) => name), ["servers", "personal", "org", "models", "servers", "personal", "org"]);
  for (const [, ...args] of f.reads) assert.deepEqual(args, ["shared", session.orgId, signal, session.clientId]);
  assert.deepEqual(f.writes, [
    ["create", "shared", session.orgId, BRIDGE_MCP_PAYLOAD, signal, session.clientId],
    ["compact", "shared", session.orgId, raised[0], signal, session.clientId],
  ]);
  assert.equal(result.mcp.status, "created");
  assert.equal(result.compactAt.updated, 1);
  assert.equal(result.inspection.outcome, "complete");
  assert.equal(result.configured, true);
});

test("只启用同名全项目 stdio，已有可用项优先，冲突或无编号不覆盖", async () => {
  const disabled = { ...bridge, id: "match", enabled: false };
  const other = { ...disabled, id: "other", serverKey: "other" };
  const scoped = { ...disabled, id: "scoped", projectId: "p" };
  const remote = { ...disabled, id: "remote", transport: "http" };
  for (const [servers, status, reason] of [
    [[other, scoped, remote, disabled], "enabled"],
    [[disabled, bridge], "already_configured"],
    [[other, scoped], "conflict", "project_scoped"],
    [[{ ...remote, enabled: true }], "conflict", "wrong_transport"],
    [[{ ...disabled, id: "" }], "conflict", "missing_id"],
  ]) {
    const f = setupCloud({ servers, org: raised });
    const result = await f.run();
    assert.equal(result.mcp.status, status);
    assert.equal(result.mcp.reason, reason);
    assert.equal(result.configured, status !== "conflict");
    assert.equal(result.compactAt.status, "already_configured");
    assert.equal(f.tickets.length, 1);
    assert.deepEqual(f.writes.map(([method, , , id]) => [method, id]), status === "enabled" ? [["enable", "match"]] : []);
  }
});

test("读取失败跳过对应写入，未确认的个人规则不能覆盖，已调高的规则不降配", async () => {
  for (const [method, field, expected] of [
    ["listMcpServers", "mcp", "compact"], ["listMyCompactAt", "compactAt", "create"],
    ["listAppModels", "compactAt", "create"],
  ]) {
    const f = setupCloud();
    f.app[method] = () => { throw new Error("offline"); };
    const result = await f.run();
    assert.equal(result[field].status, "skipped");
    assert.deepEqual(f.writes.map(([name]) => name), [expected]);
    assert.equal(result.configured, false);
  }
  const f = setupCloud({ servers: [bridge], personal: [{ model: "demo", compactAt: 2_000_000 }] });
  const result = await f.run();
  assert.equal(result.compactAt.status, "already_configured");
  assert.equal(result.configured, true);
  assert.deepEqual(f.writes, []);
});

test("仅调高可用免费或广告长上下文模型，剥离供应商前缀且失败隔离脱敏，最终以复查为准", async () => {
  const paid = { ...longModel, id: "paid/paid-model", pricing: null };
  const prefixed = { ...longModel, id: "deepseek/demo" };
  const ads = { ...paid, ads: true, id: "zai/ads", limits: { context: 500_000 } };
  const models = [paid, prefixed, ads, { ...ads, id: "mirror/ads" }, { ...longModel, id: "vendor/" + "x".repeat(64) },
    ...[{ auth: "other" }, { byok: true }, { unavailable: "offline" }, { id: "" }, { id: "vendor/" + "x".repeat(65) },
      { id: "vendor/bad_slug!" }, { limits: { context: 400_000 } }, { limits: { context: 700_000.5 } }, { limits: {} }]
      .map((patch, i) => ({ ...ads, id: "invalid-" + i, ...patch }))];
  const f = setupCloud({ models, personal: [{ model: "ads", compactAt: 250_000 }] });
  const original = f.app.upsertMyCompactAt;
  const attempted = [];
  f.app.upsertMyCompactAt = (...args) => {
    attempted.push(args[2]);
    if (args[2].model === "demo") throw new Error("private failure");
    original(...args);
  };
  const result = await f.run();
  assert.deepEqual(attempted, [raised[0], { model: "ads", compactAt: 500_000 }, { ...raised[0], model: "x".repeat(64) }]);
  assert.equal(result.compactAt.status, "partial");
  assert.equal(result.compactAt.updated, 2);
  assert.equal(result.compactAt.errors.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /private failure/u);
  assert.equal(result.configured, true);
});

test("没有免费候选时最多调高前五个可用模型，找不到目标或复查未生效仍不自动通过", async () => {
  const models = Array.from({ length: 7 }, (_, i) => ({ ...longModel, id: "m" + i, pricing: null }));
  const f = setupCloud({ models, servers: [bridge] });
  f.app.listMyCompactAt = () => [];
  const result = await f.run();
  assert.deepEqual(f.writes.map(row => row[3].model), ["m0", "m1", "m2", "m3", "m4"]);
  assert.equal(result.configured, false);
  const empty = setupCloud({ models: [{ ...longModel, limits: { context: 400_000 } }], servers: [bridge] });
  assert.equal((await empty.run()).compactAt.status, "no_target");
  assert.deepEqual(empty.writes, []);
});

test("MCP 和个人规则均写入失败仍执行复查，不传递原始错误", async () => {
  const f = setupCloud();
  f.app.createMcpServer = f.app.upsertMyCompactAt = () => { throw new Error("private failure"); };
  const result = await f.run();
  assert.equal(result.mcp.status, "failed");
  assert.equal(result.compactAt.status, "failed");
  assert.equal(result.compactAt.updated, 0);
  assert.equal(result.configured, false);
  assert.equal(f.reads.length, 7);
  assert.doesNotMatch(JSON.stringify(result), /private failure/u);
});

test("校验登录信息，超时或取消中止在途操作，不再写入或复查", async () => {
  const f = setupCloud();
  for (const invalid of [null, {}, { orgId: " ", clerk: {} }, { orgId: "org" }])
    await assert.rejects(f.run({ session: invalid }), /登录信息不完整/u);
  await assert.rejects(f.run({ signal: AbortSignal.abort() }), { name: "AbortError" });
  await assert.rejects(f.run({ sessionJwt: () => "" }), /登录状态/u);
  assert.equal(f.tickets.length, 0);
  assert.equal(f.reads.length, 0);
  for (const method of ["listMcpServers", "createMcpServer", "upsertMyCompactAt"]) {
    const cloud = setupCloud();
    const controller = new AbortController();
    const start = Promise.withResolvers();
    cloud.app[method] = (...args) => {
      start.resolve(args.at(-2));
      return new Promise(() => {});
    };
    const timeout = method === "createMcpServer";
    const pending = cloud.run({ signal: controller.signal, timeoutMs: timeout ? 10 : 15_000 });
    const signal = await start.promise;
    if (!timeout) controller.abort();
    await assert.rejects(pending, { name: timeout ? "TimeoutError" : "AbortError" });
    assert.equal(signal.aborted, true);
    assert.ok(cloud.reads.length <= 4);
    assert.equal(cloud.writes.length, method === "upsertMyCompactAt" ? 1 : 0);
  }
});

function fixture(t) {
  const stateDir = mkdtempSync(path.join(tmpdir(), "capy-guide-"));
  const marker = path.join(stateDir, "setup-guide-shown.json");
  const opened = [];
  const guides = [];
  const login = { login: t.mock.fn(async () => signedIn) };
  t.after(async () => {
    try { await Promise.all(guides.map(guide => guide.close())); }
    finally { rmSync(stateDir, { recursive: true, force: true }); }
  });
  function create(options = {}) {
    const guide = createLoginSetupWizard({
      stateDir, login, env: desktop, platform: "linux", openUrl: url => opened.push(url), ...options,
    });
    guides.push(guide);
    return guide;
  }
  return { marker, opened, login, create };
}

test("弹窗文案采用无换行精简短句，明确账号与具体缺项原因", () => {
  for (const [server, reason] of [
    [null, "尚未创建 bridge"], [{ ...bridge, enabled: false }, "bridge 未启用"],
    [{ ...bridge, transport: "http" }, "传输方式应为 STDIO"], [{ ...bridge, projectId: "one" }, "仅对单个项目生效"],
  ]) {
    const inspection = evaluateCapySetup({ mcpServers: server ? [server] : [], orgCompactAt: raised });
    const message = formatSetupPromptMessage({ accountId: signedIn.accountId, inspection });
    assert.ok(!message.includes("\n"), "Magpie 登录框会折叠换行，应输出单段精简短句");
    assert.ok(message.includes(signedIn.accountId));
    assert.ok(message.includes("模型压缩上限已调高"));
    assert.ok(message.includes("占位 MCP（" + reason + "）"));
    assert.ok(message.length < 130);
    const noted = formatSetupPromptMessage({ accountId: signedIn.accountId, inspection, note: "✓ 已打开 README。" });
    assert.ok(noted.startsWith("✓ 已打开 README。"));
    assert.ok(noted.includes(reason));
  }
  const bothMissing = formatSetupPromptMessage({ accountId: signedIn.accountId, inspection: missing });
  assert.match(bothMissing, /还缺 2 项必配.*占位 MCP（尚未创建 bridge）.*模型 Compact at（尚未设置）/u);
  assert.match(bothMissing, /一键自动配置.*免费模型.*5 个其他模型/u);
  assert.ok(!bothMissing.includes("\n") && bothMissing.length < 140);

  const inspection = evaluateCapySetup({ mcpServers: [bridge], orgCompactAt: [{ compactAt: 350_000 }] });
  const message = formatSetupPromptMessage({ inspection });
  assert.match(message, /占位 MCP 已就绪/u);
  assert.match(message, /模型 Compact at（当前最高 350,000）/u);
  assert.doesNotMatch(message, /undefined/u);
  assert.match(formatSetupPromptMessage(), /未能确认.*查询失败或超时/u);
});

for (const method of ["local", "browser"]) {
  test(method + " 配齐直接完成，缺项只展示原生步骤，交接会话一次", async t => {
    const { create, login, marker, opened } = fixture(t);
    const listen = t.mock.method(Server.prototype, "listen", assert.fail);
    let inspection = complete;
    const inspect = t.mock.fn(() => inspection);
    const guide = create({ inspect });
    assert.equal(await guide.ask(method, {}), null);
    assert.equal(guide.takeSession(method), signedIn);
    assert.equal(guide.takeSession(method), undefined);
    inspection = missing;
    const step = await guide.ask(method, {});
    assert.equal(step.type, "select");
    assert.equal(step.key, "setup_1");
    assert.equal(guide.takeSession(method), undefined);
    assert.deepEqual(step.options, [
      { label: "查看 README 配置指南 ↗", value: "open_readme", hint: "在默认浏览器打开 GitHub README 图文配置章节" },
      { label: "我已配好，重新检测", value: "recheck", hint: "重新核对 Capy 云端配置" },
      { label: "稍后配置，完成登录", value: "continue", hint: "先保存登录，稍后再配置" },
    ]);
    assert.deepEqual(opened, []);
    for (let i = 0; i < 2; i++) assert.equal(await guide.ask(method, { setup_1: "continue" }), null);
    assert.equal(guide.takeSession(method), signedIn);
    assert.equal(login.login.mock.callCount(), 2);
    assert.equal(inspect.mock.callCount(), 2);
    assert.equal(inspect.mock.calls[0].arguments[0].timeoutMs, 5000);
    assert.equal(existsSync(marker), false);
    assert.equal(listen.mock.callCount(), 0);
  });
}

test("仅已确认可修复的缺项显示首个自动配置按钮，其他步骤均不写入", async t => {
  const { create } = fixture(t);
  const configure = t.mock.fn(assert.fail);
  const manual = ["open_readme", "recheck", "continue"];
  const conflict = { ...bridge, transport: "http" };
  for (const [servers, personal, automatic] of [
    [[], raised, true], [[{ ...bridge, enabled: false }], raised, true], [[bridge], [], true],
    [[conflict], [], true], [[conflict], raised, false], [[{ ...bridge, projectId: "p" }], raised, false],
    [null, null, false],
  ]) {
    const inspect = () => evaluateCapySetup({ mcpServers: servers, myCompactAt: personal });
    const guide = create({ inspect, configure });
    const step = await guide.ask("local", {});
    assert.deepEqual(step.options.map(o => o.value), automatic ? ["auto_configure", ...manual] : manual);
    assert.equal(step.message.includes("一键自动配置"), automatic);
    assert.equal(step.message.includes("5 个其他模型"), automatic && personal.length === 0);
    assert.doesNotMatch(step.message, /[\r\n]/u);
    if (!automatic) await assert.rejects(guide.ask("local", { setup_1: "auto_configure" }), /无效/u);
    await guide.ask("local", { setup_1: "open_readme" });
    await guide.ask("local", { setup_2: "recheck" });
    assert.equal(await guide.ask("local", { setup_3: "continue" }), null);
  }
  const manualOnly = create({ inspect: () => missing });
  assert.doesNotMatch((await manualOnly.ask("local", {})).message, /一键自动配置/u);
  await assert.rejects(manualOnly.ask("local", { setup_1: "auto_configure" }), /无效/u);
  assert.equal(await create({ inspect: () => complete, configure }).ask("browser", {}), null);
  assert.equal(configure.mock.callCount(), 0);
});

test("主动点击才写入，重复与并发回答共用一次配置，复查配齐立即结束", async t => {
  const { create, login, opened } = fixture(t);
  const gate = Promise.withResolvers();
  const configure = t.mock.fn(() => gate.promise);
  const guide = create({ inspect: () => missing, configure });
  const step = await guide.ask("browser", {});
  assert.deepEqual(step.options[0], {
    label: "一键自动配置（推荐）", value: "auto_configure", hint: "自动创建/启用 bridge 占位 MCP 并调高免费长上下文模型 Compact at",
  });
  assert.equal(configure.mock.callCount(), 0);
  const click = () => guide.ask("browser", { setup_1: "auto_configure" });
  const pending = Promise.all([click(), click()]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(configure.mock.callCount(), 1);
  const [input] = configure.mock.calls[0].arguments;
  assert.equal(input.method, "browser");
  assert.equal(input.session, signedIn);
  assert.equal(input.orgId, signedIn.orgId);
  assert.equal(input.accountId, signedIn.accountId);
  assert.equal(input.timeoutMs, 15_000);
  assert.equal(input.signal.aborted, false);
  assert.equal(guide.takeSession("browser"), undefined);
  gate.resolve({ inspection: complete, configured: true });
  assert.deepEqual(await pending, [null, null]);
  assert.equal(await click(), null);
  assert.equal(guide.takeSession("browser"), signedIn);
  assert.equal(configure.mock.callCount(), 1);
  assert.equal(login.login.mock.callCount(), 1);
  assert.deepEqual(opened, []);
});

test("配置结果以复查为准，冲突显示剩余缺口，移除不适用的按钮，失败不泄露原始错误", async t => {
  const { create } = fixture(t);
  const inspection = evaluateCapySetup({ mcpServers: [{ ...bridge, projectId: "scope" }], myCompactAt: raised });
  const configure = t.mock.fn(() => ({
    configured: true, inspection, mcp: { status: "conflict", reason: "project_scoped" },
    compactAt: { status: "partial", updated: 2, errors: ["private failure"] },
  }));
  const guide = create({ inspect: () => missing, configure });
  await guide.ask("local", {});
  const answers = { setup_1: "auto_configure" };
  const next = await guide.ask("local", answers);
  assert.equal(await guide.ask("local", { ...answers }), next);
  assert.equal(configure.mock.callCount(), 1);
  assert.equal(next.key, "setup_2");
  assert.match(next.message, /未改动.*调高 2 个模型.*部分模型写入失败.*仅对单个项目生效/u);
  assert.doesNotMatch(next.message, /private failure|[\r\n]/u);
  assert.equal(next.options.length, 3);
  assert.equal(await guide.ask("local", { ...answers, setup_2: "continue" }), null);
  const failed = create({ inspect: () => missing, configure() { throw new Error("private failure"); } });
  await failed.ask("local", {});
  const retry = await failed.ask("local", answers);
  assert.match(retry.message, /自动配置未完成.*重新检测/u);
  assert.doesNotMatch(retry.message, /private failure/u);
  assert.equal(failed.takeSession("local"), undefined);
});

test("自动配置回调不响应取消时，15 秒截止仍能返回原生步骤", async t => {
  const { create } = fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const started = Promise.withResolvers();
  const guide = create({ inspect: () => missing, configure({ signal }) {
    started.resolve(signal);
    return new Promise(() => {});
  } });
  await guide.ask("local", {});
  const result = guide.ask("local", { setup_1: "auto_configure" });
  const signal = await started.promise;
  t.mock.timers.tick(15_000);
  assert.match((await result).message, /请求超时/u);
  assert.equal(signal.aborted, true);
  assert.equal(guide.takeSession("local"), undefined);
});

test("同一回答并发和连续重复均复用结果，按新 key 可以再次打开或实查", async t => {
  const { create, login, opened } = fixture(t);
  let inspection = missing;
  const inspect = t.mock.fn(async () => inspection);
  const guide = create({ inspect });
  const inputs = {};
  let step = await guide.ask("local", inputs);
  async function click(value) {
    inputs[step.key] = value;
    const copy = Object.fromEntries(Object.entries(inputs).reverse());
    const first = guide.ask("local", inputs);
    const duplicate = guide.ask("local", copy);
    const result = await first;
    assert.equal(await duplicate, result);
    assert.equal(await guide.ask("local", copy), result);
    step = result;
  }
  await click("open_readme");
  assert.equal(step.key, "setup_2");
  assert.match(step.message, /^✓ 已在浏览器打开 GitHub README/u);
  assert.deepEqual(opened, [CAPY_README_SETUP_URL]);
  assert.match(opened[0], /^https:\/\/github\.com\/.+#3-/u);
  await click("open_readme");
  assert.equal(opened.length, 2);
  assert.equal(inspect.mock.callCount(), 1);
  inspection = evaluateCapySetup({ mcpServers: [bridge], myCompactAt: [] });
  await click("recheck");
  assert.equal(step.key, "setup_4");
  assert.match(step.message, /占位 MCP 已就绪/u);
  assert.match(step.message, /模型 Compact at（尚未设置）/u);
  assert.equal(inspect.mock.callCount(), 2);
  inspection = complete;
  await click("recheck");
  assert.equal(step, null);
  assert.equal(guide.takeSession("local"), signedIn);
  assert.equal(login.login.mock.callCount(), 1);
  assert.equal(inspect.mock.callCount(), 3);
});

test("打开 README 失败仍可继续登录，错误信息不泄露给弹窗", async t => {
  const { create } = fixture(t);
  const openUrl = t.mock.fn(() => { throw new Error("private failure"); });
  const guide = create({ inspect: () => missing, openUrl, readmeUrl: CAPY_README_SETUP_URL });
  await guide.ask("local", {});
  const step = await guide.ask("local", { setup_1: "open_readme" });
  assert.match(step.message, /未能自动打开浏览器/u);
  assert.doesNotMatch(step.message, /private failure/u);
  assert.equal(openUrl.mock.callCount(), 1);
  assert.equal(await guide.ask("local", { setup_2: "continue" }), null);
});

test("浏览器每次等待上限 45 秒，超时保持后台登录，继续时不重开且自动检测", async t => {
  const { create, opened } = fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = Promise.withResolvers();
  const login = { login: t.mock.fn(() => pending.promise) };
  const inspect = t.mock.fn(() => missing);
  const guide = create({ login, inspect });
  let returned = false;
  const first = guide.ask("browser", {}).then(step => { returned = true; return step; });
  await new Promise(resolve => setImmediate(resolve));
  const [method, signal] = login.login.mock.calls[0].arguments;
  assert.equal(method, "browser");
  t.mock.timers.tick(44_999);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(returned, false);
  t.mock.timers.tick(1);
  const wait = await first;
  assert.equal(wait.key, "wait_1");
  assert.match(wait.message, /独立浏览器窗口.*无需重开/u);
  assert.deepEqual(wait.options.map(o => o.value), ["wait", "reopen"]);
  const again = guide.ask("browser", { wait_1: "wait" });
  t.mock.timers.tick(45_000);
  const second = await again;
  assert.equal(second.key, "wait_2");
  assert.equal(await guide.ask("browser", { wait_1: "wait" }), second);
  assert.equal(signal.aborted, false);
  assert.equal(inspect.mock.callCount(), 0);
  pending.resolve(signedIn);
  const answers = { wait_1: "wait", wait_2: "wait" };
  const step = await guide.ask("browser", answers);
  assert.equal(step.key, "setup_1");
  assert.equal(await guide.ask("browser", answers), step);
  assert.equal(login.login.mock.callCount(), 1);
  assert.equal(inspect.mock.callCount(), 1);
  assert.deepEqual(opened, []);
});

test("重开先中止旧浏览器，同一重开回答只发起一次，忽略旧窗口的迟到结果", async t => {
  const { create } = fixture(t);
  const old = Promise.withResolvers();
  const attempts = [];
  const login = { login(method, signal) {
    if (attempts.length) assert.equal(attempts[0].aborted, true);
    attempts.push(signal);
    return attempts.length === 1 ? old.promise : signedIn;
  } };
  const guide = create({ login, browserWaitMs: 5, inspect: () => complete });
  assert.equal((await guide.ask("browser", {})).key, "wait_1");
  const reopen = () => guide.ask("browser", { wait_1: "reopen" });
  assert.deepEqual(await Promise.all([reopen(), reopen()]), [null, null]);
  assert.equal(await reopen(), null);
  assert.equal(attempts.length, 2);
  old.resolve({ orgId: "old" });
  assert.equal(guide.takeSession("browser"), signedIn);
});

test("关闭浏览器或导入失败由 ask 抛出，空输入可重试，等待期间的失败也能显示", async t => {
  const { create } = fixture(t);
  const deferred = Promise.withResolvers();
  const inspect = t.mock.fn(() => complete);
  const guide = create({ browserWaitMs: 5, inspect, login: { login(method) {
    if (method === "browser") return deferred.promise;
    throw new Error("本机尚未登录");
  } } });
  await assert.rejects(guide.ask("local", {}), /导入失败.*本机尚未登录/u);
  assert.equal((await guide.ask("browser", {})).key, "wait_1");
  deferred.reject(new Error("登录浏览器已关闭"));
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(guide.ask("browser", { wait_1: "wait" }), /登录失败.*浏览器已关闭/u);
  await assert.rejects(guide.ask("browser", {}), /登录失败/u);
  assert.equal(guide.takeSession("browser"), undefined);
  assert.equal(inspect.mock.callCount(), 0);
});

test("查询超时只中止检测，同组织未知态仅提醒一次，缺项始终提醒，配齐直接完成", async t => {
  const { create, marker, opened } = fixture(t);
  let signal;
  const guide = create({ inspectTimeoutMs: 5, inspect: input => {
    signal = input.signal;
    return new Promise(() => {});
  } });
  assert.match((await guide.ask("local", {})).message, /查询失败或超时/u);
  assert.equal(signal.aborted, true);
  assert.equal(await guide.ask("local", { setup_1: "continue" }), null);
  assert.equal(guide.takeSession("local"), signedIn);
  const raw = readFileSync(marker, "utf8");
  const data = JSON.parse(raw);
  assert.equal(data.version, 2);
  assert.match(Object.keys(data.orgs)[0], /^[a-f0-9]{64}$/u);
  assert.equal(raw.includes(signedIn.orgId) || raw.includes(signedIn.accountId), false);
  let inspection;
  const other = create({ inspect() {
    if (!inspection) throw new Error("offline");
    return inspection;
  } });
  assert.equal(await other.ask("browser", {}), null);
  inspection = missing;
  for (let i = 0; i < 2; i++) assert.equal((await other.ask("browser", {})).key, "setup_1");
  inspection = complete;
  assert.equal(await other.ask("browser", {}), null);
  assert.equal(readFileSync(marker, "utf8"), raw);
  assert.deepEqual(opened, []);
});

test("旧标记仅迁给首次未知的组织，多实例并发兜底按组织去重且不覆盖", async t => {
  const { create, marker } = fixture(t);
  const legacy = { method: "local", shownAt: new Date().toISOString() };
  writeFileSync(marker, JSON.stringify({ version: 1, ...legacy }));
  assert.equal((await create({ inspect: () => missing }).ask("local", {})).key, "setup_1");
  assert.equal(JSON.parse(readFileSync(marker, "utf8")).version, 1);
  assert.equal(await create().ask("local", {}), null);
  assert.deepEqual(Object.values(JSON.parse(readFileSync(marker, "utf8")).orgs), [legacy]);
  const outcomes = await Promise.all(["a", "a", "b"].map(orgId =>
    create({ login: { login: () => ({ orgId }) } }).ask("browser", {})));
  assert.equal(outcomes.filter(Boolean).length, 2);
  assert.equal(Object.keys(JSON.parse(readFileSync(marker, "utf8")).orgs).length, 3);
});

test("禁弹优先，显式开启覆盖界面开关，动态关闭、无头、CI、SSH、测试环境跳过查询", async t => {
  const { create, marker, opened } = fixture(t);
  const inspect = t.mock.fn(() => missing);
  const flag = { ...desktop, MAGPIE_CAPY_SETUP_GUIDE: " ON " };
  for (const options of [
    { enabled: false }, { env: {} }, { openUrl: undefined }, { openUrl: undefined, isTest: true },
    ...["CI", "SSH_CONNECTION", "SSH_TTY"].map(key => ({ env: { ...flag, [key]: "1" } })),
    ...["0", " false ", "OFF"].map(value => ({ env: { ...desktop, MAGPIE_CAPY_SETUP_GUIDE: value } })),
    ...["1", " true ", "ON"].map(value => ({ env: { ...flag, MAGPIE_CAPY_NO_SETUP_POPUP: value } })),
  ]) {
    const guide = create({ inspect, ...options });
    assert.equal(await guide.ask("local", {}), null);
    assert.equal(guide.takeSession("local"), signedIn);
  }
  let enabled = false;
  const guide = create({ inspect, isEnabled: () => enabled });
  assert.equal(await guide.ask("browser", {}), null);
  assert.equal(inspect.mock.callCount(), 0);
  enabled = true;
  assert.equal((await guide.ask("local", {})).key, "setup_1");
  const forced = create({ inspect, enabled: false, isEnabled: () => false, env: flag });
  assert.equal((await forced.ask("local", {})).key, "setup_1");
  assert.equal(inspect.mock.callCount(), 2);
  assert.deepEqual(opened, []);
  assert.equal(existsSync(marker), false);
});

test("新空输入中止未完成的旧登录，已就绪会话按方式隔离且 120 秒后失效", async t => {
  const { create } = fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const started = Promise.withResolvers();
  const current = { ...signedIn, accountId: "new" };
  const guide = create({ inspect: () => complete, login: { login(method, signal) {
    if (method === "local") return signedIn;
    if (started.signal) return current;
    started.signal = signal;
    started.resolve();
    return new Promise(() => {});
  } } });
  const old = guide.ask("browser", {});
  await started.promise;
  assert.equal(await guide.ask("browser", {}), null);
  await assert.rejects(old, { name: "AbortError" });
  assert.equal(started.signal.aborted, true);
  assert.equal(await guide.ask("local", {}), null);
  assert.equal(guide.takeSession("browser"), current);
  t.mock.timers.tick(120_000);
  assert.equal(guide.takeSession("local"), undefined);
});

for (const stage of ["login", "inspect", "open_readme"]) {
  test("close 中止在途 " + stage + "，迟到结果不能交接会话或写入兜底记录", async t => {
    const { create, marker } = fixture(t);
    const start = Promise.withResolvers();
    const late = Promise.withResolvers();
    const hang = signal => { start.resolve(signal); return late.promise; };
    const guide = create({
      login: { login: (_, signal) => stage === "login" ? hang(signal) : signedIn },
      inspect: ({ signal }) => stage === "inspect" ? hang(signal) : missing,
      openUrl: () => hang(),
    });
    let pending = guide.ask("browser", {});
    if (stage === "open_readme") {
      await pending;
      pending = guide.ask("browser", { setup_1: "open_readme" });
    }
    const signal = await start.promise;
    const cancelled = assert.rejects(pending, { name: "AbortError" });
    await guide.close();
    await cancelled;
    if (signal) assert.equal(signal.aborted, true);
    late.resolve(stage === "login" ? signedIn : missing);
    await assert.rejects(guide.ask("browser", {}), /已关闭/u);
    assert.equal(guide.takeSession("browser"), undefined);
    assert.equal(existsSync(marker), false);
  });
}

