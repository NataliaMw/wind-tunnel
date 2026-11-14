import { runVisitor } from "../tunnel/visitor.js";
import { runChecks, finalStatus } from "../tunnel/checks.js";
import { judgeVisitor } from "../tunnel/judge.js";
import { visitorRecord } from "./record.js";

export async function mendVisitor(session, id) {
  const visitor = session.crowd.visitors.find((v) => v.id === id);
  if (!visitor || !session.patched) throw new Error("There is no accepted patch to test this visitor against.");
  const result = await runVisitor({
    visitor,
    target: session.target,
    network: session.patched.network,
    settings: session.settings,
    meter: session.meter,
    agents: session.agents,
    replayOpening: session.openings.get(id) || "",
    maxTurns: Number(session.settings.maxTurns) || 3,
  });
  const declared = session.target.double.catalog.map((a) => a.name);
  const findings = runChecks({ visitor, result, declaredActions: declared });
  const judge = session.settings.judge
    ? await judgeVisitor({ llm: session.plainLlm(), model: session.settings.model, agents: session.agents, target: session.target, result })
    : { verdict: "unjudged", issues: [], dropped: 0, error: "judge off" };
  return visitorRecord({ visitor, result, findings, judge, status: finalStatus(result, findings, judge) });
}
