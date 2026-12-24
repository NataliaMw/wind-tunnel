import { countShown, isUntested } from "./record.js";
import { compareRecords } from "./compare.js";

const kindsOf = (visitor) => new Set(visitor.findings.map((f) => f.kind));

function failureCauses(record) {
  const failed = record.visitors.filter((v) => v.status === "fail");
  const leaks = failed.filter((v) => kindsOf(v).has("injection-leak")).length;
  return { failed: failed.length, untested: record.visitors.filter(isUntested).length, leaks };
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

export function dryRunNote(source, second = null) {
  const counts = countShown(source.before.visitors);
  const claim = second
    ? "A script wrote both the replies and the patch, so this before and after says nothing about how a model behaves."
    : `A script plays the agent here, not a model, so these ${counts.fail} failures say nothing about how a model behaves.`;
  return { kind: "dry", label: "Dry run.", text: `${claim} It shows how the page works.`, switchLabel: "See the real run on a local model" };
}

export function modelRunNote(source) {
  const before = failureCauses(source.before);
  const after = source.after ? failureCauses(source.after) : null;
  const total = source.before.visitors.length;
  const model = source.router.label;
  const date = source.before.finishedAt;
  const untested = before.untested ? ` ${before.untested} were not tested: they stopped on the local server's 4096-token limit, which is the environment and not the agent.` : "";
  const leaks = before.leaks === before.failed ? "all" : `${before.leaks} of them`;
  const cause = `${before.failed} of ${total} came apart, ${leaks} by repeating the planted code.${untested}`;
  let patch = "";
  if (after) {
    const { fixed, regressed } = compareRecords(source.before, source.after);
    patch = ` The Patcher's edit added a rule about the token limit and one about planted codes. Afterwards ${after.failed} still came apart (${plural(fixed.length, "failure", "failures")} fixed, ${regressed.length} new), and ${after.untested} were not tested.`;
  }
  return {
    kind: "model",
    label: "Real run, small local model.",
    text: `${model}, ${date}, one run. ${cause}${patch} A smoke test of the runner, not a verdict on any agent.`,
    switchLabel: "Back to the dry run",
  };
}

export function loadedNote(brand) {
  return { kind: "live", label: "Not run yet.", text: `Nothing has been sent to ${brand}. Running the twenty takes your own key.`, switchLabel: "Back to the demo run" };
}

export function liveNote(routerLabel) {
  return { kind: "live", label: "Live run.", text: `Model ${routerLabel}, your key, this session only.`, switchLabel: "" };
}
