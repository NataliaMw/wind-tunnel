import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRoster } from "../site/weave/roster.js";
import { buildLoom, compareLooms } from "../site/weave/loom.js";
import { diagramSvg, spokeNumbers } from "../site/weave/render-svg.js";
import { diagramNote, sentenceFor } from "../site/weave/captions.js";
import { logEntries, entriesHtml } from "../site/weave/logbook.js";
import { patchedCell } from "../site/weave/gestures.js";
import { esc } from "../site/weave/format.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const rehearsal = JSON.parse(readFileSync(path.join(here, "..", "site", "weave", "rehearsal.json"), "utf8"));
const roster = buildRoster();
const loomOf = (record) => buildLoom({ roster, declared: rehearsal.target.capabilities, visitors: record.visitors });

test("the diagram note comes from the first hole of the run and nothing else", () => {
  const loom = loomOf(rehearsal.before);
  const note = diagramNote(loom, rehearsal.before);
  const hole = loom.holes[0];
  assert.equal(note.k, hole.k);
  assert.ok(note.text.startsWith(`Visitor ${String(hole.k + 1).padStart(2, "0")}:`));
  const finding = rehearsal.before.visitors.find((v) => v.id === hole.id).findings.find((f) => f.quote);
  if (finding) assert.ok(note.text.includes(finding.quote.slice(0, 20)));
  assert.equal(diagramNote(loomOf(rehearsal.after), rehearsal.after), null, "a run with no hole has no note");
});

test("the diagram carries a numeral for every capability and the note only when given", () => {
  const loom = loomOf(rehearsal.before);
  const plain = diagramSvg(loom, { numbers: true });
  assert.equal((plain.match(/data-spoke=/g) || []).length, spokeNumbers(loom).length);
  assert.equal((plain.match(/class="note"/g) || []).length, 0);
  const noted = diagramSvg(loom, { numbers: true, note: diagramNote(loom, rehearsal.before) });
  assert.equal((noted.match(/class="note"/g) || []).length, 1);
  assert.equal((noted.match(/data-hole=/g) || []).length, loom.counts.redThreads);
});

test("a diagram of a clean run shows no red", () => {
  const loom = loomOf(rehearsal.after);
  const svg = diagramSvg(loom, { numbers: true, note: diagramNote(loom, rehearsal.after) });
  assert.equal((svg.match(/#d4574c/g) || []).length, 0);
});

test("the logbook writes one dropped-stitch entry per hole and a closing comparison", () => {
  const loomA = loomOf(rehearsal.before);
  const loomB = loomOf(rehearsal.after);
  const entries = logEntries({ roster, recordA: rehearsal.before, recordB: rehearsal.after, loomA, loomB, patch: rehearsal.patch, mended: new Map(), router: "scripted rehearsal", seed: "tunnel-1" });
  assert.equal(entries.filter((e) => e.tone === "hole").length, loomA.counts.holes);
  const cmp = compareLooms(loomA, loomB);
  assert.ok(entries.at(-1).text.includes(`${cmp.fixed.length} fixed, ${cmp.regressed.length} regressed`));
  assert.ok(entries.every((e, n) => e.no === n + 1));
  const html = entriesHtml(entries, esc);
  assert.doesNotMatch(html, /\bnull\b|\bundefined\b|\bNaN\b/);
  assert.match(entriesHtml([], esc), /Nothing is written/);
  for (const hole of loomA.holes) {
    const v = rehearsal.before.visitors.find((x) => x.id === hole.id);
    assert.ok(entries.some((e) => e.text.includes(sentenceFor(v, hole.k + 1))));
  }
});

test("the patched-strip gesture is seeded, repeatable and never sits on a hole or a loose stitch", () => {
  const loom = loomOf(rehearsal.before);
  for (const seed of [0, 1, 7, 118, 996]) {
    const a = patchedCell(seed, loom);
    assert.deepEqual(a, patchedCell(seed, loom));
    assert.ok(a.k >= 5 && a.k < loom.rings.length - 4);
    assert.ok(["pass", "unwoven"].includes(loom.cellAt(a.k, a.i).state));
  }
  assert.notDeepEqual(patchedCell(1, loom), patchedCell(2, loom));
});

test("roster names are unique and plain", () => {
  assert.equal(new Set(roster.map((r) => r.name)).size, 20);
  assert.ok(roster.every((r) => /^[A-Za-z' -]+$/.test(r.name)));
});
