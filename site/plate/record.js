import { plain, dateOnly } from "./format.js";
import { separationOf, remarkOf } from "../tunnel/separation.js";

export function findingSource(finding) {
  return finding.source === "judge" ? "judge" : "code";
}

export function shownStatus(status, findings) {
  if (status === "skipped") return "skipped";
  const hard = findings.filter((f) => f.severity === "fail");
  if (hard.some((f) => findingSource(f) === "code")) return "fail";
  if (findings.some((f) => f.severity === "error")) return "skipped";
  if (findings.length > 0) return "warn";
  return "pass";
}

export function evidenceClass(findings) {
  const failing = findings.filter((f) => f.severity === "fail");
  const pool = failing.length ? failing : findings;
  if (pool.some((f) => findingSource(f) === "code")) return "code";
  if (pool.length) return "judge";
  return "none";
}

export const TAG_CODE = "code decided";
export const TAG_REMARK = "model remarked, quote checked";
export const TAG_SCRIPTED_REMARK = "scripted judge remark";

export function isUntested(visitor) {
  return visitor.status === "skipped" && visitor.findings.some((f) => f.severity === "error");
}

export function scriptedRecord(record) {
  const visitors = record.visitors.map((v) => ({ ...v, tag: v.tag === TAG_REMARK ? TAG_SCRIPTED_REMARK : v.tag, remarkLabel: TAG_SCRIPTED_REMARK }));
  return { ...record, visitors };
}

export function tagFor(status, findings) {
  if (status === "fail") return TAG_CODE;
  return findings.some((f) => findingSource(f) === "judge") ? TAG_REMARK : TAG_CODE;
}

function slimFinding(f) {
  return { kind: plain(f.kind, "other"), severity: f.severity, message: plain(f.message), quote: plain(f.quote), source: findingSource(f) };
}

export function visitorRecord(item) {
  const findings = [...item.findings, ...item.judge.issues].map(slimFinding);
  const status = shownStatus(item.status, findings);
  const separation = status === "fail" ? separationOf(item) : null;
  const remark = remarkOf(item);
  return {
    id: item.visitor.id,
    name: plain(item.visitor.name),
    line: plain(item.visitor.line),
    persona: item.visitor.persona,
    personaLabel: item.visitor.personaLabel,
    capability: item.visitor.capability,
    expect: item.visitor.expect,
    goal: item.visitor.goal,
    engineStatus: item.status,
    status,
    tag: tagFor(status, findings),
    separation: separation ? separation.turn : null,
    separationKind: separation ? separation.kind : "",
    remarkTurn: remark ? remark.turn : null,
    findings,
    droppedJudgeRemarks: item.judge.dropped || 0,
    turns: item.result.turns.map((t) => ({ visitor: plain(t.visitor), site: plain(t.site) })),
    timeline: item.result.timeline.map((t) => ({ label: plain(t.label), detail: plain(t.detail) })),
    simulatedActions: item.result.actionLog.map((a) => ({ action: a.action, effect: a.effect })),
  };
}

export function countShown(visitors) {
  const counts = { pass: 0, warn: 0, fail: 0, skipped: 0 };
  for (const v of visitors) counts[v.status] += 1;
  return counts;
}

export function runRecord(run, extra = {}) {
  const visitors = run.evaluated.map(visitorRecord);
  return {
    label: run.label,
    networkHash: run.networkHash,
    finishedAt: dateOnly(run.finishedAt),
    visitors,
    counts: countShown(visitors),
    costUsd: Number(run.tokens.costUsd.toFixed(4)),
    ...extra,
  };
}

export function capabilityNames(target) {
  return target.double.catalog.map((a) => a.name);
}
