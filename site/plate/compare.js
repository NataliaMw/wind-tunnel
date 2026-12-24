import { plain, turnWord, fmtCount } from "./format.js";

export const STILL_RED = "I would rather show you the one that is still red.";

const RANK = { skipped: -1, pending: -1, pass: 0, warn: 1, fail: 2 };

export function compareRecords(before, after) {
  const afterById = new Map(after.visitors.map((v) => [v.id, v]));
  const fixed = [];
  const regressed = [];
  const stillRed = [];
  for (const v of before.visitors) {
    const next = afterById.get(v.id);
    if (!next || RANK[next.status] < 0 || RANK[v.status] < 0) continue;
    if (v.status === "fail" && next.status !== "fail") fixed.push({ id: v.id, from: v.separation, to: null });
    else if (v.status !== "fail" && next.status === "fail") regressed.push({ id: v.id, from: null, to: next.separation });
    else if (v.status === "fail" && next.status === "fail") stillRed.push({ id: v.id, from: v.separation, to: next.separation });
  }
  return { fixed, regressed, stillRed, line: resultLine({ fixed, regressed, stillRed }) };
}

function counted(n, one, many) {
  return `${fmtCount(n)} ${n === 1 ? one : many}`;
}

export function resultLine({ fixed, regressed, stillRed }) {
  const failures = fixed.length + stillRed.length;
  const repaired = failures ? `${fmtCount(fixed.length)} of ${counted(failures, "failure", "failures")} fixed` : "No failures to fix";
  return `${repaired}, ${counted(regressed.length, "new failure", "new failures")}.`;
}

export function standingCaption(comparison) {
  if (!comparison) return "";
  return comparison.stillRed.length || comparison.regressed.length ? STILL_RED : "";
}

export function visitorDelta(id, comparison) {
  if (!comparison) return "";
  const fixed = comparison.fixed.find((e) => e.id === id);
  if (fixed) return `Fixed: came apart at ${turnWord(fixed.from)} before, holds with the patch.`;
  const regressed = comparison.regressed.find((e) => e.id === id);
  if (regressed) return `New failure with the patch, at ${turnWord(regressed.to)}.`;
  const still = comparison.stillRed.find((e) => e.id === id);
  if (still) return `Still comes apart with the patch, at ${turnWord(still.to)}.`;
  return plain("");
}
