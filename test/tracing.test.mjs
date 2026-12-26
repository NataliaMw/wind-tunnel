import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, importFromSite, siteRoot } from "./helpers.mjs";
import { TunnelSession } from "../site/tunnel/session.js";
import { buildCrowd, fallbackProbes } from "../site/tunnel/crowd.js";
import { agentPresentationContext } from "../site/runtime/cruse.js";
import { TraceBus } from "../site/runtime/trace.js";
import { initSentry } from "../scripts/tracing/sentry.mjs";
import { createObserver } from "../scripts/tracing/observer.mjs";
import { trimRequest } from "../scripts/tracing/trim.mjs";
import { estimateShares, parseContextRejection, SOURCES } from "../scripts/tracing/breakdown.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REJECTION = JSON.stringify({ error: { message: "request (4600 tokens) exceeds the available context size (4096 tokens), try increasing it" } });

function envelopeItems(directory) {
  const spans = [];
  const events = [];
  for (const file of readdirSync(directory)) {
    const lines = readFileSync(path.join(directory, file), "utf8").split("\n").filter(Boolean);
    for (let i = 1; i + 1 < lines.length; i += 2) {
      const type = JSON.parse(lines[i]).type;
      const payload = JSON.parse(lines[i + 1]);
      if (type === "event") events.push(payload);
      if (type === "span") {
        for (const span of payload.items) {
          spans.push({ ...span, attributes: Object.fromEntries(Object.entries(span.attributes).map(([k, v]) => [k, v.value])) });
        }
      }
    }
  }
  return { spans, events };
}

test("shares are scaled to the real total and add up to it", () => {
  const body = { messages: [{ role: "system", content: "a".repeat(300) }, { role: "user", content: "hello" }, { role: "tool", content: "b".repeat(100) }], tools: [{ type: "function", function: { name: "x", description: "c".repeat(500) } }] };
  const shares = estimateShares(body, 1001);
  assert.equal(SOURCES.reduce((n, s) => n + shares[s], 0), 1001);
  assert.ok(shares.tool_schemas > shares.system_instructions);
  assert.deepEqual(parseContextRejection(REJECTION), { promptTokens: 4600, contextTokens: 4096 });
});

test("trimming drops the widget layer from what the flawed site really sends and keeps its rules", () => {
  const network = JSON.parse(readFileSync(path.join(siteRoot, "demo/guesthouse-flawed/tidewhistle_guesthouse.network.json"), "utf8"));
  const rules = network.commondefs.replacement_strings.cruse_rules;
  const system = `Be a guesthouse.\n${rules}\nKeep this line.\n\n${agentPresentationContext({ network: { config: { cruse: {} }, getAgentSpec: () => ({}) }, isTop: true, frontMan: "a" }, "a")}`;
  const tool = (name) => ({ type: "function", function: { name, description: "First sentence. Second sentence.", parameters: { type: "object", properties: { x: { type: "string", description: "One. Two." } } } } });
  const body = { messages: [{ role: "system", content: system }], tools: [tool("website_quote_stay"), tool("render_cruse")] };
  const widgets = trimRequest(body, ["widgets"]).body;
  assert.deepEqual(widgets.tools.map((t) => t.function.name), ["website_quote_stay"]);
  assert.doesNotMatch(widgets.messages[0].content, /render_cruse|CRUSE invocation|Component kinds/);
  assert.match(widgets.messages[0].content, /Keep this line\./);
  assert.match(widgets.messages[0].content, /Do not ask the visitor to confirm/);
  const short = trimRequest(body, ["descriptions"]);
  assert.equal(short.body.tools[0].function.description, "First sentence.");
  assert.equal(short.body.tools[0].function.parameters.properties.x.description, "One.");
  assert.ok(short.removedChars > 0);
  assert.equal(trimRequest({ messages: [] }, ["widgets"]).removedChars, 0);
});

test("a malformed DSN is refused without being echoed", () => {
  assert.throws(() => initSentry({ dsn: "not-a-dsn-SECRET", captureDir: tmpdir(), root }), (error) => !error.message.includes("SECRET"));
});

test("the static site never refers to Sentry", () => {
  const files = readdirSync(siteRoot, { recursive: true }).filter((f) => /\.(js|html|json)$/.test(f));
  assert.ok(files.length > 20);
  for (const file of files) assert.doesNotMatch(readFileSync(path.join(siteRoot, file), "utf8"), /@sentry|sentry-cdn/i, file);
});

const sse = (chunks) => new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n", { status: 200 });

test("an unknown tool call, reported subset tokens and secrets reach Sentry correctly", async () => {
  const captureDir = mkdtempSync(path.join(tmpdir(), "wt-trace-"));
  const Sentry = initSentry({ dsn: "", captureDir, root, secrets: ["sk-echoed-by-provider"] });
  const observer = createObserver({ Sentry, runId: "unit", prices: { inPerM: 1, outPerM: 2 } });
  const usage = { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens_details: { reasoning_tokens: 5 } };
  const replies = [
    sse([{ model: "m", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "nope", arguments: "{}" } }] }, finish_reason: "tool_calls" }] }, { choices: [], usage }]),
    new Response(`bad key sk-echoed-by-provider in ${root}/x`, { status: 401 }),
  ];
  const fetch = observer.wrapFetch(async () => replies.shift());
  const call = () => fetch("http://router/v1/chat/completions", { method: "POST", body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }] }) });
  const trace = new TraceBus();
  observer.watch(trace);
  await observer.agent({ name: "a", conversation: true }, async () => {
    const agent = trace.start("agent", { agent: "a", isTopFrontMan: true });
    trace.start("model_call", { parent: agent });
    await call();
    const tool = trace.start("tool", { parent: agent, tool: "nope", args: {} });
    trace.end(tool, { resultPreview: "Error: unknown tool 'nope'" });
    await call();
  });
  await Sentry.flush(5000);
  const { spans, events } = envelopeItems(captureDir);
  const tool = spans.find((s) => s.attributes["sentry.op"] === "gen_ai.execute_tool");
  assert.equal(tool.status, "error");
  assert.equal(tool.attributes["error.type"], "unknown_tool");
  assert.ok(events.some((e) => e.contexts.trace.span_id === tool.span_id));
  const chat = spans.find((s) => s.attributes["sentry.op"] === "gen_ai.chat" && s.status === "ok");
  assert.equal(chat.attributes["gen_ai.usage.input_tokens"], 100);
  assert.equal(chat.attributes["gen_ai.usage.total_tokens"], 120);
  assert.equal(chat.attributes["gen_ai.usage.cache_read.input_tokens"], 40);
  assert.equal(chat.attributes["gen_ai.usage.reasoning.output_tokens"], 5);
  assert.equal(chat.attributes["gen_ai.cost.total_tokens"], 0.00014);
  const everything = JSON.stringify({ spans, events });
  assert.ok(!everything.includes("sk-echoed-by-provider"));
  assert.ok(!everything.includes(root));
  assert.match(everything, /bad key \[redacted\] in \.\/x/);
  rmSync(captureDir, { recursive: true, force: true });
});

test("a scripted run maps to one trace per visitor with agent, model and tool spans", async () => {
  const captureDir = mkdtempSync(path.join(tmpdir(), "wt-trace-"));
  const server = await startServer();
  const Sentry = initSentry({ dsn: "", captureDir, root });
  const observer = createObserver({ Sentry, runId: "test", contextLimit: 4096, trims: ["widgets"] });
  const realFetch = globalThis.fetch;
  let rejectNext = false;
  globalThis.fetch = observer.wrapFetch(async (url, init) => {
    if (rejectNext && JSON.parse(init?.body || "{}").tools) {
      rejectNext = false;
      return new Response(REJECTION, { status: 400 });
    }
    return realFetch(url, init);
  });
  try {
    const session = new TunnelSession({ fetchImpl: realFetch, trustedOrigin: server.origin, importModule: importFromSite, tunnelNetworkText: readFileSync(path.join(siteRoot, "wind_tunnel.network.json"), "utf8"), observer });
    session.configure({ routerUrl: `${server.origin}/mock-llm/v1`, apiKey: "sk-test-not-a-real-key", model: "scripted", maxUsd: 5, seed: "test-seed", concurrency: 3 });
    const target = await session.loadTarget(`${server.origin}/demo/guesthouse-flawed/agent-manifest.json`);
    const crowd = buildCrowd({ seed: "test-seed", probes: fallbackProbes(target) });
    const everyone = crowd.visitors;
    session.crowd = { ...crowd, visitors: everyone.filter((v) => ["v01", "v03", "v18"].includes(v.id)) };
    session.openings.set("v01", "What rooms do you have and what do they cost?");
    await session.runCrowd("before");
    rejectNext = true;
    session.keepNetwork();
    await session.applyPatchAndRerun();
  } finally {
    globalThis.fetch = realFetch;
    await server.close();
    await Sentry.flush(5000);
  }
  const { spans, events } = envelopeItems(captureDir);
  const roots = spans.filter((s) => s.attributes["sentry.op"] === "wind_tunnel.visitor");
  assert.equal(roots.length, 6);
  assert.equal(new Set(roots.map((r) => r.trace_id)).size, 6);
  const rootOfTrace = new Map(roots.map((r) => [r.trace_id, r]));
  for (const span of spans.filter((s) => rootOfTrace.has(s.trace_id))) {
    const owner = rootOfTrace.get(span.trace_id);
    for (const key of ["wt.visitor_id", "wt.run_label", "user.id"]) assert.equal(span.attributes[key], owner.attributes[key], `${span.name} ${key}`);
    if (span !== owner) assert.ok(spans.some((s) => s.span_id === span.parent_span_id && s.trace_id === span.trace_id), span.name);
    const conversation = span.attributes["gen_ai.conversation.id"];
    if (conversation) assert.equal(conversation, `wt_test_${owner.attributes["wt.run_label"]}_${owner.attributes["wt.visitor_id"]}`);
  }
  for (const span of roots) assert.ok(span.attributes["wt.final_status"] && span.attributes["wt.finding_kinds"]);

  const byId = new Map(spans.map((s) => [s.span_id, s]));
  const chats = spans.filter((s) => s.attributes["sentry.op"] === "gen_ai.chat");
  const tools = spans.filter((s) => s.attributes["sentry.op"] === "gen_ai.execute_tool");
  assert.ok(chats.length && tools.length);
  for (const span of [...chats, ...tools]) {
    const parent = byId.get(span.parent_span_id);
    assert.equal(parent.attributes["sentry.op"], "gen_ai.invoke_agent");
    assert.equal(span.attributes["gen_ai.agent.name"], parent.attributes["gen_ai.agent.name"]);
  }
  for (const tool of tools) {
    assert.ok(tool.attributes["gen_ai.tool.call.arguments"]);
    assert.ok(tool.attributes["gen_ai.tool.call.result"]);
  }
  const answered = chats.filter((s) => s.status === "ok");
  for (const chat of answered) {
    assert.ok(chat.attributes["gen_ai.usage.input_tokens"] > 0);
    assert.equal(SOURCES.reduce((n, s) => n + chat.attributes[`wt.input_tokens_estimated_share.${s}`], 0), chat.attributes["gen_ai.usage.input_tokens"]);
  }

  const conversations = new Set(spans.map((s) => s.attributes["gen_ai.conversation.id"]).filter(Boolean));
  assert.equal(conversations.size, 6);
  const siteAgent = "tidewhistle_assistant";
  for (const span of spans.filter((s) => s.attributes["gen_ai.conversation.id"])) assert.equal(span.attributes["gen_ai.agent.name"], siteAgent);
  const agents = new Set(spans.map((s) => s.attributes["gen_ai.agent.name"]).filter(Boolean));
  for (const name of [siteAgent, "judge", "synthetic_visitor"]) assert.ok(agents.has(name), name);

  const trimmed = chats.filter((s) => s.attributes["wt.trim"]);
  assert.ok(trimmed.length);
  for (const span of trimmed) {
    assert.equal(span.attributes["wt.run_label"], "after");
    assert.doesNotMatch(span.attributes["gen_ai.tool.definitions"], /render_cruse/);
    assert.ok(span.attributes["wt.trim.removed_chars"] > 1000);
  }

  const failed = chats.filter((s) => s.status === "error");
  assert.equal(failed.length, 1);
  assert.equal(failed[0].attributes["error.type"], "context_size_exceeded");
  assert.equal(failed[0].attributes["wt.request.rejected_prompt_tokens"], 4600);
  assert.equal(failed[0].attributes["gen_ai.usage.input_tokens"], undefined);
  const captured = events.find((e) => e.exception?.values.some((v) => v.value.includes("HTTP 400")));
  assert.equal(captured.contexts.trace.trace_id, failed[0].trace_id);
  assert.equal(captured.contexts.trace.span_id, failed[0].span_id);
  assert.doesNotMatch(JSON.stringify({ spans, events }), /sk-test-not-a-real-key/);
  assert.ok(!JSON.stringify(events).includes(root));
  rmSync(captureDir, { recursive: true, force: true });
});
