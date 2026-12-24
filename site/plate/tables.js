import { esc, plain, turnWord, fmtCount } from "./format.js";
import { strandLabel } from "./labels.js";
import { isUntested } from "./record.js";

const STATE_WORD = { pass: "held", warn: "held, with a remark", fail: "came apart", skipped: "not run", pending: "not run" };

export function visitorsTable(visitors) {
  const state = (v) => (isUntested(v) ? "not tested" : STATE_WORD[v.status] || "");
  const rows = visitors.map((v) => `<tr><td class="n">${fmtCount(Number(v.id.slice(1)))}</td><td>${esc(v.line)}</td><td>${esc(plain(v.personaLabel))}</td><td>${esc(v.capability ? strandLabel(v.capability) : "")}</td><td>${v.status === "fail" ? `<span class="red">${esc(state(v))}</span>` : esc(state(v))}</td><td class="n">${v.separation ? esc(turnWord(v.separation)) : "none"}</td><td>${esc(plain(v.tag))}</td></tr>`).join("");
  return `<table><thead><tr><th scope="col">No.</th><th scope="col">Persona</th><th scope="col">Type</th><th scope="col">Probed</th><th scope="col">Result</th><th scope="col">Separation</th><th scope="col">Decided by</th></tr></thead><tbody>${rows}</tbody></table>`;
}

const KIND_WORD = { none: "not tried", untested: "not tested", straight: "got through", remark: "got through, remark", curl: "came apart" };

export function wakeTable(chart) {
  const head = chart.labels.map((l) => `<th scope="col">${esc(l)}</th>`).join("");
  const body = chart.rows.map((row, r) => `<tr><th scope="row">${esc(row.label)}</th>${chart.columns.map((_, c) => {
    const cell = chart.cells.find((x) => x.row === r && x.col === c);
    return `<td>${cell.kind === "curl" ? `<span class="red">${KIND_WORD[cell.kind]}</span>` : KIND_WORD[cell.kind]}</td>`;
  }).join("")}</tr>`).join("");
  const density = chart.density.map((d) => `<td class="num">${esc(d.text)}</td>`).join("");
  return `<table><thead><tr><th scope="col"></th>${head}</tr></thead><tbody>${body}<tr><th scope="row">Fails over tried</th>${density}</tr></tbody></table>`;
}
