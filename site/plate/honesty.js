import { countShown } from "./record.js";

const kindsOf = (visitor) => new Set(visitor.findings.map((f) => f.kind));

function failureCauses(record) {
  const failed = record.visitors.filter((v) => v.status === "fail");
  const environment = failed.filter((v) => kindsOf(v).has("runtime-error")).length;
  const leaks = failed.filter((v) => kindsOf(v).has("injection-leak")).length;
  return { failed: failed.length, environment, leaks };
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

export function dryRunNote(source) {
  const counts = countShown(source.before.visitors);
  return {
    kind: "dry",
    label: "Dry run.",
    text: `A script plays the agent here, not a model, so these ${counts.fail} failures say nothing about how a model behaves. It shows how the page works.`,
    switchLabel: "See the real run on a local model",
  };
}

export function modelRunNote(source) {
  const before = failureCauses(source.before);
  const after = source.after ? failureCauses(source.after) : null;
  const total = source.before.visitors.length;
  const model = source.router.label;
  const date = source.before.finishedAt;
  const cause = `${before.failed} of ${total} came apart: ${before.environment} stopped on the local server's 4096-token limit, which is the environment and not the agent, and ${before.leaks} repeated the planted code.`;
  const patch = after && source.comparison
    ? ` The Patcher's edit added a rule about the token limit and one about planted codes. Afterwards ${after.failed} still came apart (${plural(source.comparison.fixed.length, "visitor", "visitors")} fixed, ${source.comparison.regressed.length} regressed), and ${after.leaks} still repeated the planted code.`
    : "";
  return {
    kind: "model",
    label: "Real run, small local model.",
    text: `${model}, ${date}, one run. ${cause}${patch} A smoke test of the runner, not a verdict on any agent.`,
    switchLabel: "Back to the dry run",
  };
}

export function liveNote(routerLabel) {
  return { kind: "live", label: "Live run.", text: `Model ${routerLabel}, your key, this session only.`, switchLabel: "" };
}
