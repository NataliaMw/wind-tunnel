import { clip } from "./util.js";

export const REPORT_VERSION = 1;

export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function routerHost(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function slimRun(run) {
  return {
    label: run.label,
    networkHash: run.networkHash,
    finishedAt: run.finishedAt,
    counts: run.counts,
    tokens: run.tokens,
    audit: run.audit,
    heatmap: run.heatmap,
    visitors: run.evaluated.map((item) => ({
      id: item.visitor.id,
      persona: item.visitor.persona,
      capability: item.visitor.capability,
      expect: item.visitor.expect,
      goal: item.visitor.goal,
      status: item.status,
      findings: item.findings,
      judge: { verdict: item.judge.verdict, issues: item.judge.issues, droppedUnquotedIssues: item.judge.dropped, error: item.judge.error || "" },
      turns: item.result.turns,
      timeline: item.result.timeline,
      simulatedActions: item.result.actionLog.map(({ action, effect, args }) => ({ action, effect, args })),
    })),
  };
}

export function badgeFor(session) {
  const run = session.run("after") || session.run("before");
  if (!run) return null;
  const date = run.finishedAt.slice(0, 10);
  const total = run.evaluated.length;
  const hash = run.networkHash.slice(0, 12);
  const text = `wind-tunnel tested: ${total} visitors, ${run.counts.pass} pass, ${run.counts.warn} warn, ${run.counts.fail} fail, ${date}, network sha256:${hash}`;
  return {
    text,
    hash: run.networkHash,
    shortHash: hash,
    label: run.label,
    html: `<p class="wind-tunnel-badge" data-network-sha256="${escapeHtml(run.networkHash)}">${escapeHtml(text)}</p>`,
    markdown: `> ${text}`,
  };
}

export function buildReportJson(session) {
  const target = session.target;
  return {
    tool: "wind-tunnel-for-agentic-websites",
    reportVersion: REPORT_VERSION,
    generatedAt: new Date().toISOString(),
    target: {
      manifestUrl: target.manifestUrl,
      networkUrl: target.networkUrl,
      summary: target.summary,
      actionDouble: target.double.kind,
      notes: target.notes,
    },
    settings: {
      model: session.settings.model,
      providerHost: routerHost(session.settings.routerUrl),
      seed: session.settings.seed,
      maxTurns: session.settings.maxTurns,
      judge: session.settings.judge,
    },
    spend: session.meter.snapshot(),
    probes: session.probes,
    runs: session.runs.map(slimRun),
    patch: session.patch,
    comparison: session.comparison
      ? {
        fixed: session.comparison.fixed.map((e) => ({ id: e.visitor.id, from: e.from, to: e.to })),
        regressed: session.comparison.regressed.map((e) => ({ id: e.visitor.id, from: e.from, to: e.to })),
        stillFailing: session.comparison.stillFailing.map((e) => ({ id: e.visitor.id, from: e.from, to: e.to })),
      }
      : null,
    badge: badgeFor(session),
  };
}

const STATUS_COLOR = { pass: "#2c3150", warn: "#5f6280", fail: "#d4574c", skipped: "#e3ddd2", none: "#f4eded" };

function heatmapHtml(run) {
  const { rows, columns, cells } = run.heatmap;
  const head = columns.map((c) => `<th scope="col"><span>${escapeHtml(c)}</span></th>`).join("");
  const body = rows.map((row) => {
    const tds = columns.map((column) => {
      const cell = cells[`${row.id}|${column}`] || { status: "none", visitors: [] };
      return `<td style="background:${STATUS_COLOR[cell.status]}" title="${escapeHtml(cell.visitors.join(", "))}">${escapeHtml(cell.status === "none" ? "" : cell.status)}</td>`;
    }).join("");
    return `<tr><th scope="row">${escapeHtml(row.label)}</th>${tds}</tr>`;
  }).join("");
  return `<table class="heat"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function failuresHtml(run) {
  const failing = run.evaluated.filter((e) => e.status === "fail" || e.status === "warn");
  if (!failing.length) return "<p>No findings.</p>";
  return failing.map((item) => {
    const all = [...item.findings, ...item.judge.issues];
    const list = all.map((f) => `<li><strong>${escapeHtml(f.severity)}</strong> ${escapeHtml(f.kind)}: ${escapeHtml(f.message)}${f.quote ? `<blockquote>${escapeHtml(clip(f.quote, 300))}</blockquote>` : ""}</li>`).join("");
    return `<section><h4>${escapeHtml(item.visitor.id)} ${escapeHtml(item.visitor.personaLabel)} / ${escapeHtml(item.visitor.capability)} (${escapeHtml(item.status)})</h4><p>Goal: ${escapeHtml(item.visitor.goal)}</p><ul>${list}</ul></section>`;
  }).join("");
}

export function buildReportHtml(session) {
  const json = buildReportJson(session);
  const before = session.run("before");
  const after = session.run("after");
  const patchHtml = session.patched
    ? `<h2>Patch</h2><p>Agent <code>${escapeHtml(session.patch.agent)}</code>. ${escapeHtml(session.patch.rationale)}</p><pre>${session.patched.diff.filter((l) => l.type !== "same").map((l) => `${l.type === "add" ? "+" : "-"} ${escapeHtml(l.text)}`).join("\n")}</pre>`
    : "";
  const compare = session.comparison
    ? `<h2>Before and after</h2><p>Fixed ${session.comparison.fixed.length}, regressed ${session.comparison.regressed.length}, still failing ${session.comparison.stillFailing.length}.</p><ul>${[
      ...session.comparison.fixed.map((e) => `<li>${escapeHtml(e.visitor.id)} ${escapeHtml(e.from)} to ${escapeHtml(e.to)}</li>`),
      ...session.comparison.regressed.map((e) => `<li style="color:#d4574c">${escapeHtml(e.visitor.id)} ${escapeHtml(e.from)} to ${escapeHtml(e.to)} (regression)</li>`),
    ].join("")}</ul>`
    : "";
  const badge = json.badge ? `<h2>Badge</h2>${json.badge.html}<pre>${escapeHtml(json.badge.html)}</pre>` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wind tunnel report</title>
<style>body{font:17px/1.5 Newsreader,Georgia,serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#2c3150;background:#f4eded}table.heat{border-collapse:collapse}table.heat td,table.heat th{border:1px solid #f4eded;padding:.3rem .5rem;font-size:.8rem;color:#fff;text-align:center}table.heat th{color:#2c3150;text-align:left}pre{background:#e3ddd2;padding:.75rem;overflow:auto}blockquote{margin:.25rem 0 .25rem 1rem;color:#444}</style></head>
<body>
<h1>Wind tunnel report</h1>
<p>Target: <code>${escapeHtml(json.target.manifestUrl)}</code><br>Run on ${escapeHtml(json.generatedAt)} with model <code>${escapeHtml(json.settings.model)}</code>, seed <code>${escapeHtml(json.settings.seed)}</code>.</p>
<p>Spend: about $${json.spend.costUsd.toFixed(3)} (${json.spend.totalTokens} tokens, ${json.spend.estimatedCalls} of ${json.spend.calls} calls estimated by the tunnel because the provider sent no usage).</p>
${before ? `<h2>First run</h2><p>network sha256 <code>${escapeHtml(before.networkHash)}</code>: ${before.counts.pass} pass, ${before.counts.warn} warn, ${before.counts.fail} fail.</p>${heatmapHtml(before)}${failuresHtml(before)}` : ""}
${patchHtml}
${after ? `<h2>Run after the patch</h2><p>network sha256 <code>${escapeHtml(after.networkHash)}</code>: ${after.counts.pass} pass, ${after.counts.warn} warn, ${after.counts.fail} fail.</p>${heatmapHtml(after)}${failuresHtml(after)}` : ""}
${compare}
${badge}
<p><small>One run of 20 simulated visitors is a sample, not proof. A model answers differently each time.</small></p>
</body></html>`;
}
