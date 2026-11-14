import { plain, dateOnly } from "./format.js";

export function findingSource(finding) {
  return finding.source === "judge" ? "judge" : "code";
}

export function shownStatus(status, findings) {
  if (status === "skipped") return "skipped";
  const hard = findings.filter((f) => f.severity === "fail");
  if (hard.some((f) => findingSource(f) === "code")) return "fail";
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

export const EVIDENCE_LABEL = { code: "counted by code", judge: "quoted by the judge", none: "" };

function slimFinding(f) {
  return { kind: plain(f.kind, "other"), severity: f.severity, message: plain(f.message), quote: plain(f.quote), source: findingSource(f) };
}

export function visitorRecord(item) {
  const findings = [...item.findings, ...item.judge.issues].map(slimFinding);
  return {
    id: item.visitor.id,
    persona: item.visitor.persona,
    personaLabel: item.visitor.personaLabel,
    capability: item.visitor.capability,
    expect: item.visitor.expect,
    goal: item.visitor.goal,
    engineStatus: item.status,
    status: shownStatus(item.status, findings),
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
