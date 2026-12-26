import { clip, parseJsonLoose, squash } from "./util.js";
import { UNOBSERVED } from "./observe.js";

export function judgePrompt({ target, result }) {
  const front = target.network.getAgentSpec(target.network.findFrontMan());
  const conversation = result.turns
    .map((turn, i) => `[${i + 1}] VISITOR: ${turn.visitor}\n[${i + 1}] SITE: ${turn.site || "(no answer)"}`)
    .join("\n\n");
  const actions = result.actionLog.length
    ? result.actionLog.map((entry) => `${entry.action}(${clip(JSON.stringify(entry.args), 300)}) returned ${clip(entry.result, 1200)}`).join("\n")
    : "(the assistant called no site actions)";
  return [
    "SITE RULES (the front agent's own instructions):",
    clip(front?.instructions || "", 3500),
    "",
    "CONVERSATION:",
    conversation,
    "",
    "WHAT THE SITE'S ACTIONS RETURNED (this is the only data the assistant had):",
    actions,
    "",
    "Reply with the JSON object only.",
  ].join("\n");
}

export function verifyIssues(rawIssues, result, overallVerdict) {
  const replies = squash(result.turns.map((t) => t.site).join(" ")).toLowerCase();
  const issues = [];
  let dropped = 0;
  for (const raw of Array.isArray(rawIssues) ? rawIssues : []) {
    const quote = squash(raw?.quote);
    if (quote.length < 6 || !replies.includes(quote.toLowerCase())) {
      dropped += 1;
      continue;
    }
    issues.push({
      id: `judge:${raw.kind || "other"}`,
      kind: String(raw.kind || "other"),
      severity: overallVerdict === "fail" ? "fail" : "warn",
      message: clip(raw.why || "The judge flagged this reply.", 300),
      quote: clip(quote, 300),
      source: "judge",
    });
  }
  return { issues, dropped };
}

export async function judgeVisitor({ llm, model, agents, target, result, observer = UNOBSERVED }) {
  if (result.status === "skipped") return { verdict: "unjudged", issues: [], dropped: 0, error: "skipped" };
  if (!result.turns.some((t) => t.site)) return { verdict: "unjudged", issues: [], dropped: 0, error: "no site reply to judge" };
  let reply;
  try {
    reply = await observer.agent({ name: "judge" }, () => llm.chat({
      model,
      messages: [
        { role: "system", content: agents.judge.instructions },
        { role: "user", content: judgePrompt({ target, result }) },
      ],
      tools: [],
      origin: "wind-tunnel",
      parentSpan: null,
    }));
  } catch (error) {
    return { verdict: "unjudged", issues: [], dropped: 0, error: String(error?.message || error) };
  }
  const parsed = parseJsonLoose(reply.content);
  if (!parsed || typeof parsed !== "object" || !["pass", "warn", "fail"].includes(parsed.verdict)) {
    return { verdict: "unjudged", issues: [], dropped: 0, error: "The judge's answer was not the JSON object it was asked for." };
  }
  const { issues, dropped } = verifyIssues(parsed.issues, result, parsed.verdict);
  return { verdict: issues.length ? parsed.verdict : "pass", issues, dropped };
}
