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

function movedClause(entries) {
  const froms = [...new Set(entries.map((e) => e.from))];
  if (froms.length === 1) return `separation moved from ${turnWord(froms[0])} to none`;
  return "separation moved to none";
}

export function resultLine({ fixed, regressed, stillRed }) {
  const parts = [];
  if (fixed.length) parts.push(`${movedClause(fixed)} for ${fmtCount(fixed.length)} ${fixed.length === 1 ? "visitor" : "visitors"}`);
  else parts.push("no separation moved");
  if (regressed.length) parts.push(`${fmtCount(regressed.length)} new ${regressed.length === 1 ? "wake" : "wakes"} that stays on the plate`);
  else parts.push("no new wake");
  if (stillRed.length) parts.push(`${fmtCount(stillRed.length)} still red`);
  const text = parts.join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

export function standingCaption(comparison) {
  if (!comparison) return "";
  return comparison.stillRed.length || comparison.regressed.length ? STILL_RED : "";
}

export function visitorDelta(id, comparison) {
  if (!comparison) return "";
  const fixed = comparison.fixed.find((e) => e.id === id);
  if (fixed) return `Separation moved from ${turnWord(fixed.from)} to none.`;
  const regressed = comparison.regressed.find((e) => e.id === id);
  if (regressed) return `A new wake, at ${turnWord(regressed.to)}. It stays.`;
  const still = comparison.stillRed.find((e) => e.id === id);
  if (still) return `Still red at ${turnWord(still.to)}.`;
  return plain("");
}
