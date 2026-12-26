import { AsyncLocalStorage } from "node:async_hooks";
import { LlmClient } from "../../site/runtime/llm.js";
import { SOURCES, estimateShares, parseContextRejection } from "./breakdown.mjs";
import { cut, inputMessages, invalidArgumentCalls, outputMessages, systemInstructions, textMessage, toolDefinitions } from "./messages.mjs";
import { trimRequest } from "./trim.mjs";
import { REFUSAL } from "./guard.mjs";

const ERROR = { code: 2, message: "internal_error" };
const UNKNOWN_TOOL = /^Error: unknown tool/;
const SHARE_PREFIX = "wt.input_tokens_estimated_share.";

async function readWithTiming(response, startedAt) {
  const chunks = [];
  let firstChunkSeconds = null;
  for await (const chunk of response.body) {
    firstChunkSeconds ??= (performance.now() - startedAt) / 1000;
    chunks.push(chunk);
  }
  return { bytes: Buffer.concat(chunks), firstChunkSeconds };
}

function usageAttributes(usage, input, output, prices) {
  const cached = usage.prompt_tokens_details?.cached_tokens;
  const reasoning = usage.completion_tokens_details?.reasoning_tokens;
  return {
    "gen_ai.usage.input_tokens": input,
    "gen_ai.usage.output_tokens": output,
    "gen_ai.usage.total_tokens": input + output,
    ...(Number.isFinite(cached) ? { "gen_ai.usage.cache_read.input_tokens": cached } : {}),
    ...(Number.isFinite(reasoning) ? { "gen_ai.usage.reasoning.output_tokens": reasoning } : {}),
    ...(prices ? { "gen_ai.cost.total_tokens": (input * prices.inPerM + output * prices.outPerM) / 1_000_000 } : {}),
  };
}

export function createObserver({ Sentry, runId, runName = "", provider = "ollama", prices = null, contextLimit = null, trims = [], trimLabel = "after" }) {
  const store = new AsyncLocalStorage();
  const calls = [];
  const visitors = [];
  const guardChecks = [];

  const conversationAttributes = (agent) => (agent?.conversationId ? { "gen_ai.conversation.id": agent.conversationId } : {});

  function inNewTrace(tags, user, work) {
    return Sentry.withIsolationScope((scope) => {
      scope.setTags(tags);
      if (user) scope.setUser(user);
      return Sentry.startNewTrace(work);
    });
  }

  function invokeAttributes(context, name, info, agent) {
    return {
      ...context.tags,
      ...conversationAttributes(agent),
      "gen_ai.operation.name": "invoke_agent",
      "gen_ai.provider.name": provider,
      "gen_ai.agent.name": name,
      ...(info.input ? { "gen_ai.input.messages": JSON.stringify(textMessage("user", info.input)) } : {}),
    };
  }

  function runAgentSpan(context, info, run) {
    const agent = { name: info.name, conversationId: info.conversation ? context.conversationId : "", runtimeSpans: new Map(), runtimeNames: new Map(), pending: null };
    const options = { op: "gen_ai.invoke_agent", name: `invoke_agent ${info.name}`, attributes: invokeAttributes(context, info.name, info, agent) };
    return Sentry.startSpan(options, (span) => {
      agent.span = span;
      return store.run({ ...context, agent }, async () => {
        const result = await run();
        if (info.output) span.setAttribute("gen_ai.output.messages", JSON.stringify(textMessage("assistant", info.output(result))));
        return result;
      });
    });
  }

  function agent(info, run) {
    const context = store.getStore();
    if (context) return runAgentSpan(context, info, run);
    const tags = { "wt.run_id": runId, "wt.run_name": runName, "wt.stage": info.name };
    return inNewTrace(tags, null, () => runAgentSpan({ tags, label: "run", conversationId: "" }, info, run));
  }

  function visitor({ label, visitor: who }, run) {
    const tags = {
      "wt.run_id": runId,
      "wt.run_name": runName,
      "wt.run_label": label,
      "wt.visitor_id": who.id,
      "wt.persona": who.persona,
      "wt.capability": who.capability,
    };
    const user = { id: `${who.persona}-${who.id}`, username: `synthetic ${who.persona}` };
    const context = { tags, label, conversationId: `wt_${runId}_${label}_${who.id}` };
    return inNewTrace(tags, user, () =>
      Sentry.startSpan({ op: "wind_tunnel.visitor", name: `visitor ${who.id} ${who.persona} (${label})`, attributes: tags }, (root) =>
        store.run(context, async () => {
          const item = await run();
          const kinds = [...new Set(item.findings.map((f) => f.kind))].join(",") || "none";
          root.setAttributes({ "wt.final_status": item.status, "wt.finding_kinds": kinds, "wt.judge_verdict": item.judge.verdict });
          if (item.result.status === "error") root.setStatus(ERROR);
          visitors.push({ label, id: who.id, persona: who.persona, capability: who.capability, status: item.status, findingKinds: kinds, traceId: root.spanContext().traceId, conversationId: context.conversationId });
          return item;
        })));
  }

  function guard(inspect) {
    return (turn) => {
      const context = store.getStore();
      if (!context?.agent || context.label !== trimLabel) return turn.reply;
      const { name, blocked, decision, reason } = inspect(turn);
      const attributes = {
        ...context.tags,
        ...conversationAttributes(context.agent),
        "gen_ai.operation.name": "guardrail",
        "gen_ai.agent.name": context.agent.name,
        "wt.guard.name": name,
        "wt.guard.decision": decision,
        "wt.guard.reason": reason,
      };
      Sentry.startSpan({ op: "gen_ai.guardrail", name: `guardrail ${name}`, parentSpan: context.agent.span, attributes }, () => {});
      guardChecks.push({ label: context.label, visitor: context.tags["wt.visitor_id"] || "", turn: turn.messages.length, name, decision, reason, ...(blocked ? { blockedReply: cut(turn.reply, 2000) } : {}) });
      return blocked ? REFUSAL : turn.reply;
    };
  }

  function capture(span, error, tags) {
    Sentry.withActiveSpan(span, () => Sentry.captureException(error, { tags }));
  }

  function startToolSpan(context, event) {
    const { agent: current } = context;
    const span = Sentry.startInactiveSpan({
      op: "gen_ai.execute_tool",
      name: `execute_tool ${event.tool}`,
      parentSpan: current.runtimeSpans.get(event.parent) || current.span,
      attributes: {
        ...context.tags,
        ...conversationAttributes(current),
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.agent.name": current.runtimeNames.get(event.parent) || current.name,
        "gen_ai.tool.name": event.tool,
        "gen_ai.tool.call.arguments": cut(JSON.stringify(event.args ?? {})),
      },
    });
    current.runtimeSpans.set(event.id, span);
    current.runtimeNames.set(event.id, current.runtimeNames.get(event.parent) || current.name);
  }

  function endToolSpan(context, event) {
    const span = context.agent.runtimeSpans.get(event.id);
    if (!span) return;
    const preview = String(event.resultPreview || "");
    span.setAttribute("gen_ai.tool.call.result", preview);
    const unknown = UNKNOWN_TOOL.test(preview);
    if (event.status === "error" || unknown) {
      const type = unknown ? "unknown_tool" : "tool_error";
      span.setStatus(ERROR);
      span.setAttribute("error.type", type);
      capture(span, new Error(`${event.tool}: ${event.error || preview}`), { ...context.tags, "wt.error_type": type });
    }
    span.end();
  }

  function onSubAgent(context, event) {
    const { agent: current } = context;
    if (event.phase === "start" && event.isTopFrontMan) {
      current.runtimeSpans.set(event.id, current.span);
      current.runtimeNames.set(event.id, event.agent);
    } else if (event.phase === "start") {
      const span = Sentry.startInactiveSpan({
        op: "gen_ai.invoke_agent",
        name: `invoke_agent ${event.agent}`,
        parentSpan: current.runtimeSpans.get(event.parent) || current.span,
        attributes: invokeAttributes(context, event.agent, {}, current),
      });
      current.runtimeSpans.set(event.id, span);
      current.runtimeNames.set(event.id, event.agent);
    } else if (event.phase === "end") {
      const span = current.runtimeSpans.get(event.id);
      if (!span || span === current.span) return;
      if (event.status === "error") span.setStatus(ERROR);
      span.end();
    }
  }

  function onRuntimeEvent(event) {
    const context = store.getStore();
    if (!context?.agent) return;
    const { agent: current } = context;
    if (event.kind === "agent") onSubAgent(context, event);
    else if (event.kind === "tool" && event.phase === "start") startToolSpan(context, event);
    else if (event.kind === "tool" && event.phase === "end") endToolSpan(context, event);
    else if (event.kind === "model_call" && event.phase === "start") {
      current.pending = { parent: current.runtimeSpans.get(event.parent), name: current.runtimeNames.get(event.parent) };
    } else if (event.kind === "composition_limit") current.span.setAttribute("wt.composition_limit", cut(event.reason));
  }

  function watch(trace) {
    trace.addEventListener("event", ({ detail }) => onRuntimeEvent(detail));
  }

  function startModelSpan(body, removedChars) {
    const context = store.getStore();
    const current = context?.agent;
    const pending = current?.pending;
    if (current) current.pending = null;
    const agentName = pending?.name || current?.name || "";
    const span = Sentry.startInactiveSpan({
      op: "gen_ai.chat",
      name: `chat ${body.model}`,
      parentSpan: pending?.parent || current?.span,
      attributes: {
        ...context?.tags,
        ...conversationAttributes(current),
        "gen_ai.operation.name": "chat",
        "gen_ai.provider.name": provider,
        "gen_ai.request.model": body.model,
        "gen_ai.agent.name": agentName,
        "gen_ai.system_instructions": systemInstructions(body.messages || []),
        "gen_ai.input.messages": JSON.stringify(inputMessages(body.messages || [])),
        ...(body.tools?.length ? { "gen_ai.tool.definitions": JSON.stringify(toolDefinitions(body.tools)) } : {}),
        ...(contextLimit ? { "wt.context.limit_tokens": contextLimit } : {}),
        ...(removedChars ? { "wt.trim": trims.join(","), "wt.trim.removed_chars": removedChars } : {}),
      },
    });
    const record = { label: context?.label || "run", visitor: context?.tags?.["wt.visitor_id"] || "", agent: agentName, status: "ok", inputTokens: null, outputTokens: null, rejectedTokens: null, shares: null, ms: 0 };
    calls.push(record);
    return { span, record, tags: context?.tags || {}, startedAt: performance.now() };
  }

  function setShares(call, body, total, basis) {
    const shares = estimateShares(body, total);
    call.record.shares = shares;
    for (const source of SOURCES) call.span.setAttribute(`${SHARE_PREFIX}${source}`, shares[source]);
    call.span.setAttribute("wt.input_tokens_estimated_share.basis", basis);
  }

  function finish(call) {
    call.record.ms = Math.round(performance.now() - call.startedAt);
    call.span.end();
  }

  function fail(call, errorType, error) {
    call.record.status = errorType;
    call.span.setStatus(ERROR);
    call.span.setAttribute("error.type", errorType);
    capture(call.span, error, { ...call.tags, "wt.error_type": errorType });
    finish(call);
  }

  async function onHttpError(call, body, response) {
    const text = await response.text();
    const rejection = parseContextRejection(text);
    call.span.setAttribute("http.response.status_code", response.status);
    call.span.setAttribute("wt.response.error_body", cut(text, 2000));
    if (rejection) {
      call.record.rejectedTokens = rejection.promptTokens;
      call.span.setAttributes({ "wt.request.rejected_prompt_tokens": rejection.promptTokens, "wt.context.limit_tokens": rejection.contextTokens });
      setShares(call, body, rejection.promptTokens, "server_rejection_count");
    } else setShares(call, body, undefined, "chars_over_4");
    fail(call, rejection ? "context_size_exceeded" : `http_${response.status}`, new Error(`LLM HTTP ${response.status}: ${cut(text, 1000)}`));
    return new Response(text, { status: response.status, headers: response.headers });
  }

  async function onStream(call, body, response) {
    const { bytes, firstChunkSeconds } = await readWithTiming(response, call.startedAt);
    const reply = await new LlmClient({ baseUrl: "" })._readSse(new Response(bytes));
    const input = reply.usage?.prompt_tokens;
    const output = reply.usage?.completion_tokens;
    const reported = Number.isFinite(input) && Number.isFinite(output);
    call.span.setAttributes({
      "gen_ai.response.model": reply.model || body.model,
      "gen_ai.response.streaming": true,
      "gen_ai.response.finish_reasons": JSON.stringify([reply.finishReason]),
      "gen_ai.output.messages": JSON.stringify(outputMessages(reply.content, reply.toolCalls)),
      ...(firstChunkSeconds === null ? {} : { "gen_ai.response.time_to_first_chunk": firstChunkSeconds }),
      ...(reported ? usageAttributes(reply.usage, input, output, prices) : {}),
    });
    const invalid = invalidArgumentCalls(reply.toolCalls);
    if (invalid) call.span.setAttribute("wt.response.invalid_tool_arguments", invalid);
    call.record.inputTokens = reported ? input : null;
    call.record.outputTokens = reported ? output : null;
    setShares(call, body, reported ? input : undefined, reported ? "reported_prompt_tokens" : "chars_over_4");
    finish(call);
    return new Response(bytes, { status: response.status, headers: response.headers });
  }

  function wrapFetch(realFetch) {
    return async (url, init) => {
      if (!String(url).endsWith("/chat/completions") || init?.method !== "POST") return realFetch(url, init);
      const names = store.getStore()?.label === trimLabel ? trims : [];
      const { body, removedChars } = trimRequest({ ...JSON.parse(init.body), stream_options: { include_usage: true } }, names);
      const call = startModelSpan(body, removedChars);
      try {
        const response = await realFetch(url, { ...init, body: JSON.stringify(body) });
        return response.ok ? await onStream(call, body, response) : await onHttpError(call, body, response);
      } catch (error) {
        fail(call, error?.name || "Error", error);
        throw error;
      }
    };
  }

  return { agent, visitor, watch, wrapFetch, guard, calls, visitors, guardChecks };
}
