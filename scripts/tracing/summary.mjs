import { SOURCES } from "./breakdown.mjs";

const sum = (items, pick) => items.reduce((n, item) => n + (pick(item) || 0), 0);

function totals(calls) {
  return {
    calls: calls.length,
    failedCalls: calls.filter((c) => c.status !== "ok").length,
    callsWithoutReportedUsage: calls.filter((c) => c.status === "ok" && c.inputTokens === null).length,
    inputTokens: sum(calls, (c) => c.inputTokens),
    outputTokens: sum(calls, (c) => c.outputTokens),
    rejectedPromptTokens: sum(calls, (c) => c.rejectedTokens),
    modelSeconds: Math.round(sum(calls, (c) => c.ms) / 100) / 10,
    estimatedInputShares: Object.fromEntries(SOURCES.map((s) => [s, sum(calls, (c) => c.shares?.[s])])),
  };
}

export function summarize(calls) {
  const groups = {};
  for (const call of calls) (groups[`${call.label} ${call.agent}`] ||= []).push(call);
  return {
    total: totals(calls),
    byRunAndAgent: Object.fromEntries(Object.entries(groups).map(([key, group]) => [key, totals(group)])),
  };
}
