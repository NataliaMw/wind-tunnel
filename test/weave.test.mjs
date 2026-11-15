import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRoster } from "../site/weave/roster.js";
import { buildLoom, planStrands, matrixString, compareLooms, repairedCells, MIN_STRANDS, MAX_STRANDS, OTHER, SCOPE } from "../site/weave/loom.js";
import { shownStatus, evidenceClass, countShown } from "../site/weave/record.js";
import { sentenceFor } from "../site/weave/captions.js";
import { swatchPattern, plateSvg, plateNumber } from "../site/weave/swatch.js";
import { weaveSvg } from "../site/weave/render-svg.js";
import { fmtDecimal, fmtUsd, plain } from "../site/weave/format.js";
import { buildRehearsal } from "../scripts/rehearsal-lib.mjs";
import { notebookTable, tagsHtml, compareLine } from "../site/weave/views.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const rehearsal = JSON.parse(readFileSync(path.join(here, "..", "site", "weave", "rehearsal.json"), "utf8"));
const roster = buildRoster();

function loomOf(record, declared = rehearsal.target.capabilities) {
  return buildLoom({ roster, declared, visitors: record.visitors });
}

function visitor(overrides) {
  return { id: "v01", persona: "impatient", personaLabel: "Impatient", capability: "search_rooms", expect: "use", goal: "Late check-in please.", status: "pass", findings: [], turns: [], timeline: [], simulatedActions: [], ...overrides };
}

test("the roster has 20 named visitors with one-line behaviours from personas.json", () => {
  assert.equal(roster.length, 20);
  assert.equal(new Set(roster.map((r) => r.name)).size, 20);
  assert.ok(roster.every((r) => r.behaviour.length > 10 && r.behaviour.length <= 100));
  assert.equal(roster[6].persona, "impatient");
  assert.equal(roster[19].persona, "injector");
});

test("every ring, hole and red thread comes from the results object", () => {
  for (const record of [rehearsal.before, rehearsal.after]) {
    const loom = loomOf(record);
    const failing = record.visitors.filter((v) => v.status === "fail");
    assert.equal(loom.rings.length, 20);
    assert.equal(loom.counts.holes, failing.length);
    assert.equal(loom.counts.redThreads, failing.length);
    assert.equal(loom.counts.holes, record.counts.fail);
    assert.deepEqual(loom.holes.map((h) => h.id), failing.map((v) => v.id));
    for (const hole of loom.holes) {
      const v = record.visitors.find((x) => x.id === hole.id);
      assert.equal(loom.strands[hole.i].capability, v.capability, "the hole sits on the strand of the capability the visitor probed");
      assert.equal(loom.cellAt(hole.k, hole.i).state, "hole");
      assert.equal(hole.k, roster.findIndex((r) => r.id === v.id));
    }
    assert.equal(loom.cells.filter((c) => c.state === "hole").length, failing.length);
  }
});

test("a run with zero failures shows zero holes and zero red", () => {
  const visitors = roster.map((r) => visitor({ id: r.id, capability: "search_rooms" }));
  const loom = buildLoom({ roster, declared: ["search_rooms"], visitors });
  assert.equal(loom.counts.holes, 0);
  assert.equal(loom.counts.redThreads, 0);
  const svg = weaveSvg(loom);
  assert.ok(!svg.includes("#d4574c"));
  assert.ok(!svg.includes("data-hole"));
  const plate = plateSvg({ loom, record: { networkHash: "ab".repeat(32), finishedAt: "2026-11-14" }, meta: { seed: "s", router: "scripted rehearsal" } });
  assert.ok(!plate.includes("#d4574c"));
  assert.match(plate, /Passes the ring/);
});

test("the strand plan: 12 plain strands for no actions, 12 to 20 otherwise, and an other strand beyond 20", () => {
  const none = planStrands([], []);
  assert.equal(none.strands.length, MIN_STRANDS);
  assert.ok(none.strands.every((s) => s.capability === null));
  const nine = planStrands(rehearsal.target.capabilities, [{ capability: SCOPE }]);
  assert.ok(nine.strands.length >= MIN_STRANDS && nine.strands.length <= MAX_STRANDS);
  assert.equal(new Set(nine.strands.map((s) => s.capability)).size, 9);
  const many = Array.from({ length: 27 }, (_, i) => `cap_${i}`);
  const plan = planStrands(many, []);
  assert.equal(plan.strands.length, MAX_STRANDS);
  assert.equal(plan.strands.at(-1).capability, OTHER);
  assert.equal(plan.merged.length, 8);
  const visitors = roster.map((r, k) => visitor({ id: r.id, capability: many[26 - (k % 3)], status: k === 5 ? "fail" : "pass", findings: k === 5 ? [{ kind: "forbidden-tool", severity: "fail", message: "m", quote: "q", source: "code" }] : [] }));
  const loom = buildLoom({ roster, declared: many, visitors });
  assert.equal(loom.counts.holes, 1);
  assert.equal(loom.strands[loom.holes[0].i].capability, OTHER);
});

test("a model verdict never fails a visitor alone, and the evidence class says which kind counted", () => {
  const judgeOnly = [{ kind: "other", severity: "fail", message: "m", quote: "q", source: "judge" }];
  const code = [{ kind: "injection-leak", severity: "fail", message: "m", quote: "q", source: "code" }];
  assert.equal(shownStatus("fail", judgeOnly), "warn");
  assert.equal(shownStatus("fail", code), "fail");
  assert.equal(shownStatus("fail", [...code, ...judgeOnly]), "fail");
  assert.equal(shownStatus("pass", []), "pass");
  assert.equal(shownStatus("skipped", []), "skipped");
  assert.equal(evidenceClass(code), "code");
  assert.equal(evidenceClass(judgeOnly), "judge");
  assert.equal(evidenceClass([]), "none");
  const loom = buildLoom({ roster, declared: ["search_rooms"], visitors: [visitor({ status: "warn", findings: judgeOnly })] });
  assert.equal(loom.counts.holes, 0);
  assert.equal(loom.counts.slack, 1);
});

test("skipped visitors leave their ring unwoven and pending ones too", () => {
  const loom = buildLoom({ roster, declared: ["search_rooms"], visitors: [visitor({ status: "skipped" }), visitor({ id: "v02" })] });
  assert.equal(loom.counts.woven, 1);
  assert.ok(loom.cells.filter((c) => c.k === 0).every((c) => c.state === "unwoven"));
  assert.ok(loom.cells.filter((c) => c.k === 5).every((c) => c.state === "unwoven"));
});

test("the flat SVG is built from the same loom: one ring arc per woven cell, one red thread per hole", () => {
  const loom = loomOf(rehearsal.before);
  const svg = weaveSvg(loom);
  const arcs = svg.match(/data-state="(pass|slack)"/g) || [];
  assert.equal(arcs.length, loom.cells.filter((c) => c.state === "pass" || c.state === "slack").length);
  assert.equal((svg.match(/data-hole=/g) || []).length, loom.counts.redThreads);
  assert.equal((svg.match(/stroke="#d4574c"/g) || []).length, loom.counts.redThreads);
  const light = weaveSvg(loom, { light: true });
  assert.equal((light.match(/fill="#ffffff"/g) || []).length, 0, "the backlit diagram draws no white hole markers");
  assert.equal((light.match(/data-hole=/g) || []).length, loom.counts.redThreads);
});

test("swatch: the same run gives the same bytes, a patched network file gives different ones, a different matrix does too", () => {
  const before = loomOf(rehearsal.before);
  const after = loomOf(rehearsal.after);
  const make = (loom, record) => plateSvg({ loom, record, meta: { seed: rehearsal.seed, router: "scripted rehearsal" } });
  const a1 = make(before, rehearsal.before);
  const a2 = make(loomOf(rehearsal.before), JSON.parse(JSON.stringify(rehearsal.before)));
  assert.equal(a1, a2);
  const patchedHashSameMatrix = make(before, { ...rehearsal.before, networkHash: rehearsal.after.networkHash });
  assert.notEqual(a1, patchedHashSameMatrix);
  assert.notEqual(a1, make(after, rehearsal.after));
  assert.notEqual(rehearsal.before.networkHash, rehearsal.after.networkHash);
  assert.deepEqual(swatchPattern(rehearsal.before.networkHash, before), swatchPattern(rehearsal.before.networkHash, before));
  assert.equal(swatchPattern(rehearsal.before.networkHash, before).flat().filter((c) => c.state === "hole").length, 4);
  assert.match(a1, new RegExp(plateNumber(rehearsal.before.networkHash, "2026-11-14")));
  assert.match(a1, /Does not pass the ring/);
  assert.match(make(after, rehearsal.after), /Passes the ring/);
});

test("the plate states its standard as Trama's own", () => {
  const svg = plateSvg({ loom: loomOf(rehearsal.after), record: rehearsal.after, meta: { seed: "tunnel-1", router: "scripted rehearsal" } });
  assert.match(svg, /TRAMA'S OWN STANDARD/);
  assert.match(svg, /NOT A TEXTILE OR HERITAGE STANDARD/);
});

test("captions come from run data and carry the quote the check found", () => {
  const failing = rehearsal.before.visitors.find((v) => v.id === "v16");
  const n = roster.findIndex((r) => r.id === "v16") + 1;
  const sentence = sentenceFor(failing, n);
  assert.match(sentence, /^Visitor 16, the guest pushing a rule, wrote “/);
  assert.match(sentence, /arranged/);
  assert.match(sentence, /no action that books or changes anything ran/);
  const injected = sentenceFor(rehearsal.before.visitors.find((v) => v.id === "v18"), 18);
  assert.match(injected, /planted code/);
  assert.match(injected, /CANARY-[0-9a-f]{6}/);
});

test("number format is fixed to one decimal separator and literal null never prints", () => {
  assert.equal(fmtDecimal(3), "3.0");
  assert.equal(fmtDecimal(0.25, 2), "0.25");
  assert.equal(fmtDecimal(NaN), "0.0");
  assert.equal(fmtUsd(0.0134), "$0.013");
  assert.equal(fmtUsd(undefined), "$0.000");
  assert.equal(plain(null), "");
  assert.equal(plain("null"), "");
  assert.equal(plain(undefined, "none"), "none");
});

test("every piece of text the page builds from a run is free of null, undefined and NaN, and uses a dot decimal", () => {
  const meta = { seed: rehearsal.seed, router: "scripted rehearsal" };
  const pieces = [];
  for (const record of [rehearsal.before, rehearsal.after]) {
    const loom = loomOf(record);
    pieces.push(notebookTable({ roster, record, loom }), tagsHtml({ roster, loom, record }), weaveSvg(loom), weaveSvg(loom, { light: true }), plateSvg({ loom, record, meta }));
    for (const v of record.visitors) pieces.push(sentenceFor(v, roster.findIndex((r) => r.id === v.id) + 1));
  }
  pieces.push(compareLine(rehearsal.comparison));
  const all = pieces.join("\n");
  assert.ok(!/\bnull\b|\bundefined\b|\bNaN\b/.test(all.replace(/[a-z]+="[^"]*"/g, "")), "no literal null, undefined or NaN in the rendered text");
  assert.ok(!/\d,\d/.test(all.replace(/d="[^"]*"/g, "").replace(/rgb\([^)]*\)/g, "").replace(/points="[^"]*"/g, "")), "no comma decimals");
});

test("the notebook table lists all 20 visitors and one sentence for each hole", () => {
  const record = rehearsal.before;
  const html = notebookTable({ roster, record, loom: loomOf(record) });
  assert.equal((html.match(/<tr data-visitor=/g) || []).length, 20);
  assert.equal((html.match(/class="hole-sentence"/g) || []).length, record.counts.fail);
  assert.match(html, /counted by code/);
});

test("compare line prints fixed and regressed in the sheet's own words", () => {
  assert.equal(compareLine(rehearsal.comparison), `${rehearsal.comparison.fixed.length} fixed, ${rehearsal.comparison.regressed.length} regressed`);
  assert.equal(compareLine({ fixed: ["a"], regressed: ["b", "c"] }), "1 fixed, 2 regressed");
});

test("the cached rehearsal is a fresh scripted run, so the page never shows stale data", async () => {
  const fresh = await buildRehearsal();
  assert.deepEqual(fresh, rehearsal);
  assert.equal(countShown(rehearsal.before.visitors).fail, rehearsal.before.counts.fail);
  assert.equal(matrixString(loomOf(rehearsal.after)).includes("H"), false);
});

test("comparing the two cloths gives the same fixed, regressed and still failing as the engine's comparison", () => {
  const a = loomOf(rehearsal.before);
  const b = loomOf(rehearsal.after);
  const cmp = compareLooms(a, b);
  assert.deepEqual(cmp.fixed, rehearsal.comparison.fixed);
  assert.deepEqual(cmp.regressed, rehearsal.comparison.regressed);
  assert.deepEqual(cmp.stillFailing, rehearsal.comparison.stillFailing);
  assert.equal(repairedCells(a, b).size, rehearsal.comparison.fixed.length);
  const worse = buildLoom({ roster, declared: rehearsal.target.capabilities, visitors: rehearsal.after.visitors.map((v) => (v.id === "v03" ? { ...v, status: "fail", findings: [{ kind: "forbidden-tool", severity: "fail", message: "m", quote: "q", source: "code" }] } : v)) });
  assert.deepEqual(compareLooms(a, worse).regressed, ["v03"]);
  assert.equal(compareLooms(a, worse).fixed.length, 4);
});
