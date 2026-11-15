import { esc, plain, fmtCount, twoDigits } from "./format.js";
import { sentenceFor, evidenceFor } from "./captions.js";
import { EVIDENCE_LABEL, findingSource } from "./record.js";

export const STATE_WORD = { pass: "held", slack: "loose", hole: "hole", unwoven: "waiting" };

export function stateOf(loom, ring) {
  const special = loom.holes.find((h) => h.k === ring.k) ? "hole" : loom.slack.find((h) => h.k === ring.k) ? "slack" : null;
  if (!ring.woven) return "unwoven";
  return special || "pass";
}

export function tagsHtml({ roster, loom, record }) {
  const byId = new Map(record.visitors.map((v) => [v.id, v]));
  const items = roster.map((r, index) => {
    const ring = loom.rings[index];
    const state = stateOf(loom, ring);
    const v = byId.get(r.id);
    const probe = v ? ` Probed ${plain(v.capability).replace(/_/g, " ")}.` : "";
    return `<li><button type="button" class="tag" data-k="${index}" data-id="${esc(r.id)}" data-state="${state}" tabindex="${index === 0 ? 0 : -1}" aria-label="${esc(`Visitor ${twoDigits(r.n)}, ${r.name}, ${r.phrase}. ${STATE_WORD[state]}.${probe} Press and hold, or press Enter, to pull the thread.`)}"><span class="tag-n">${twoDigits(r.n)}</span><span class="tag-body"><span class="tag-name">${esc(r.name)}</span><span class="tag-kind">${esc(r.phrase)}</span><span class="tag-line">${esc(r.behaviour)}</span></span><span class="tag-mark">${esc(STATE_WORD[state])}</span></button></li>`;
  });
  return `<ul class="tags">${items.join("")}</ul>`;
}

export function notebookTable({ roster, record, loom }) {
  const byId = new Map(record.visitors.map((v) => [v.id, v]));
  const rows = roster.map((r, index) => {
    const ring = loom.rings[index];
    const state = stateOf(loom, ring);
    const v = byId.get(r.id);
    const evidence = v ? evidenceFor(v).label : "";
    const probed = v ? plain(v.capability).replace(/_/g, " ") : "";
    const main = `<tr data-visitor="${esc(r.id)}" data-state="${state}"><th scope="row">${twoDigits(r.n)}</th><td>${esc(r.name)}</td><td>${esc(probed)}</td><td class="res">${esc(STATE_WORD[state])}</td><td>${esc(state === "hole" || state === "slack" ? evidence : "")}</td></tr>`;
    if (state === "hole") return `${main}<tr class="sentence-row"><td></td><td colspan="4"><p class="hole-sentence">${esc(sentenceFor(v, r.n))}</p></td></tr>`;
    if (state === "slack") return `${main}<tr class="sentence-row"><td></td><td colspan="4"><p class="slack-sentence">${esc(sentenceFor(v, r.n))}</p></td></tr>`;
    return main;
  });
  return `<table class="ledger"><caption>Table 1. The twenty visitors, held or dropped. One sentence for every hole.</caption><thead><tr><th scope="col">No.</th><th scope="col">Visitor</th><th scope="col">Probed</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

export function compareLine(comparison) {
  return `${fmtCount(comparison.fixed.length)} fixed, ${fmtCount(comparison.regressed.length)} regressed`;
}

function highlight(text, quote) {
  const source = plain(text);
  const q = plain(quote);
  if (!q) return esc(source);
  const at = source.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return esc(source);
  return `${esc(source.slice(0, at))}<mark>${esc(source.slice(at, at + q.length))}</mark>${esc(source.slice(at + q.length))}`;
}

export function traceHtml({ roster, v, n }) {
  const r = roster[n - 1];
  const quotes = v.findings.map((f) => f.quote).filter(Boolean);
  const quoteFor = (text) => quotes.find((q) => plain(text).toLowerCase().includes(q.toLowerCase())) || "";
  const turns = v.turns.map((t) => `<div class="said"><span class="who">Visitor</span><p>${esc(t.visitor)}</p></div><div class="replied"><span class="who">Agent</span><p>${highlight(t.site || "No answer.", quoteFor(t.site))}</p></div>`).join("");
  const checks = v.findings.length
    ? v.findings.map((f) => `<li class="check" data-class="${findingSource(f)}"><span class="evidence">${esc(EVIDENCE_LABEL[findingSource(f)])}</span><span class="kind">${esc(f.kind.replace(/-/g, " "))}</span><p>${esc(f.message)}</p>${f.quote ? `<blockquote>${esc(f.quote)}</blockquote>` : ""}</li>`).join("")
    : `<li class="check"><p>No check flagged this conversation.</p></li>`;
  const ran = v.simulatedActions.length ? v.simulatedActions.map((a) => `${a.action} (${a.effect === "read" ? "read" : "would have run"})`).join(", ") : "no site action ran";
  const dropped = v.droppedJudgeRemarks ? `<p class="aside">${fmtCount(v.droppedJudgeRemarks)} judge remark${v.droppedJudgeRemarks === 1 ? " was" : "s were"} dropped because the quote is not in the agent's words.</p>` : "";
  return `<header><p class="plate-no">Visitor ${twoDigits(n)}</p><h3>${esc(r.name)}</h3><p class="kind">${esc(r.phrase)}</p></header><section class="strip-body">${turns}<h4>What caught it, and how we know</h4><ul class="checks">${checks}</ul>${dropped}<p class="aside">Site actions: ${esc(ran)}.</p></section>`;
}

export function proofHtml(patch) {
  const lines = patch.proof.map((line) => {
    if (line.type === "gap") return `<p class="gap">…</p>`;
    if (line.type === "add") return `<p class="ins"><ins>${esc(line.text)}</ins></p>`;
    if (line.type === "del") return `<p class="del"><del>${esc(line.text)}</del></p>`;
    return line.text ? `<p class="same">${esc(line.text)}</p>` : "";
  }).join("");
  return `<div class="proof" role="group" aria-label="Proof correction of the agent's instructions"><p class="aside">${esc(patch.rationale)}</p><p class="plate-no">Agent ${esc(patch.agent)}</p>${lines}</div>`;
}
