import { sentenceFor } from "./captions.js";
import { compareLooms } from "./loom.js";
import { compareLine } from "./views.js";
import { plain, twoDigits, fmtCount } from "./format.js";

function clip(text, limit) {
  const flat = plain(text);
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1).trimEnd()}…`;
}

export function logEntries({ roster, recordA, recordB, loomA, loomB, patch, mended, router, seed }) {
  const entries = [];
  const add = (tone, text) => entries.push({ no: entries.length + 1, tone, text });
  if (!recordA.visitors.length) return entries;
  add("plain", `Run opened with ${plain(router, "a router")}, seed ${plain(seed, "unset")}.`);
  const byId = new Map(recordA.visitors.map((v) => [v.id, v]));
  for (const hole of loomA.holes) {
    const v = byId.get(hole.id);
    add("hole", `Dropped stitch. ${sentenceFor(v, hole.k + 1)}`);
  }
  for (const slack of loomA.slack) {
    const v = byId.get(slack.id);
    add("slack", `Loose, not failed. ${sentenceFor(v, slack.k + 1)}`);
  }
  if (loomA.counts.woven === roster.length) {
    add("plain", `All ${fmtCount(roster.length)} visitors are in: ${fmtCount(loomA.counts.holes)} dropped, ${fmtCount(loomA.counts.slack)} loose.`);
  }
  if (patch) add("plain", `The patcher proposes a change to ${plain(patch.agent, "one agent")}: ${clip(patch.rationale, 150)}`);
  for (const [id, entry] of mended) {
    const k = roster.findIndex((r) => r.id === id);
    add(entry.holds ? "mend" : "hole", `Visitor ${twoDigits(k + 1)} run again on the patch, and ${entry.holds ? "it holds" : "it still fails"}.`);
  }
  if (recordB && loomB && recordB.visitors.length === roster.length) {
    const cmp = compareLooms(loomA, loomB);
    add("mend", `Second run of the same ${fmtCount(roster.length)}: ${compareLine(cmp)}${cmp.stillFailing.length ? `, ${fmtCount(cmp.stillFailing.length)} still open` : ""}.`);
  }
  return entries;
}

export function entriesHtml(entries, esc) {
  if (!entries.length) return `<p class="entries-empty">Nothing is written here until a run starts.</p>`;
  return `<ol class="entries">${entries.map((e) => `<li data-tone="${e.tone}"><span class="no">${twoDigits(e.no)}</span><p>${esc(e.text)}</p></li>`).join("")}</ol>`;
}
