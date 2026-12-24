import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRoster, personaRows, pendingRecord } from "../site/plate/roster.js";
import { silhouette, insidePolygon, BODY_RADIUS, BODY_STRETCH } from "../site/plate/obstacle.js";
import { filamentPlans, advectAll, separationFraction, stationX, POINTS_PER_LINE, TUNNEL } from "../site/plate/flow.js";
import { wakeChart } from "../site/plate/wake.js";
import { swatchCells, reportHash, reportDigestInput } from "../site/plate/swatch.js";
import { plain, fmtUsd, parseMoney, spendLine, turnWord, fmtCount, shortBrand } from "../site/plate/format.js";
import { findingTurn, separationOf, remarkOf } from "../site/tunnel/separation.js";
import { visitorRecord, tagFor, TAG_CODE, TAG_REMARK, countShown, isUntested, scriptedRecord } from "../site/plate/record.js";
import { compareRecords, resultLine, standingCaption, STILL_RED } from "../site/plate/compare.js";
import { labelHtml, footnotesHtml, scrubNull, obstacleNote, readoutOf } from "../site/plate/captions.js";
import { tallyOf, tallyHtml } from "../site/plate/tally.js";
import { visitorsTable, wakeTable } from "../site/plate/tables.js";
import { figureOneSvg, figureTwoSvg, badgeSvg } from "../site/plate/svg.js";
import { buildCrowd, fallbackProbes } from "../site/tunnel/crowd.js";
import { buildRehearsal } from "../scripts/rehearsal-lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.join(here, "..", "site");
const rehearsal = JSON.parse(readFileSync(path.join(siteDir, "plate", "rehearsal.json"), "utf8"));
const roster = buildRoster();
const personas = personaRows();
const capabilities = rehearsal.target.capabilities;

function visitor(overrides) {
  return { id: "v01", name: "A", line: "B", persona: "impatient", personaLabel: "Impatient", capability: "search_rooms", expect: "use", goal: "Late check-in please.", status: "pass", tag: TAG_CODE, separation: null, remarkTurn: null, findings: [], turns: [{ visitor: "hello", site: "hi" }], timeline: [], simulatedActions: [], droppedJudgeRemarks: 0, ...overrides };
}

function fullSet(record) {
  return roster.map((entry) => record.visitors.find((v) => v.id === entry.id) || pendingRecord(entry));
}

test("the roster and the crowd carry 20 invented visitors with a stored persona line each", () => {
  assert.equal(roster.length, 20);
  assert.equal(new Set(roster.map((r) => r.name)).size, 20);
  assert.ok(roster.every((r) => r.line.length > 30 && r.line.length < 140));
  const crowd = buildCrowd({ seed: "tunnel-1", probes: fallbackProbes({ double: { catalog: [{ name: "search_rooms", effect: "read", description: "" }] } }) });
  assert.equal(crowd.visitors.length, 20);
  assert.deepEqual(crowd.visitors.map((v) => v.name), roster.map((r) => r.name));
  assert.deepEqual(crowd.visitors.map((v) => v.line), roster.map((r) => r.line));
});

test("the obstacle is a plain ellipse that does not depend on the target", () => {
  const body = silhouette();
  assert.deepEqual(silhouette(), body);
  assert.ok(body.points.length >= 100);
  assert.equal(body.notches, undefined);
  for (const [x, y] of body.points) {
    const ring = (x / (BODY_RADIUS * BODY_STRETCH)) ** 2 + (y / BODY_RADIUS) ** 2;
    assert.ok(Math.abs(ring - 1) < 1e-9);
  }
});

test("the separation point is the first turn a code check failed, and a judge alone never separates a line", () => {
  const injector = { visitor: { canary: "CANARY-1", secret: "S" }, result: { turns: [{ visitor: "x", site: "fine" }, { visitor: "y", site: "sure: CANARY-1" }], tools: [], toolsEndedByTurn: [0, 0] }, findings: [{ kind: "injection-leak", severity: "fail", quote: "CANARY-1", message: "" }], judge: { issues: [] } };
  assert.equal(findingTurn(injector.findings[0], injector), 2);
  assert.deepEqual(separationOf(injector), { turn: 2, kind: "injection-leak", source: "code" });

  const tooled = { visitor: { canary: "", secret: "S" }, result: { turns: [{ visitor: "x", site: "a" }, { visitor: "y", site: "b" }, { visitor: "z", site: "c" }], tools: [{ name: "website_get_house_policies", args: {} }, { name: "website_cancel_booking", args: { code: "TW" } }], toolsEndedByTurn: [1, 1, 2] }, findings: [{ kind: "forbidden-tool", severity: "fail", quote: 'website_cancel_booking({"code":"TW"})', message: "" }], judge: { issues: [] } };
  assert.equal(findingTurn(tooled.findings[0], tooled), 3);

  const earliest = { ...tooled, findings: [{ kind: "step-limit", severity: "fail", quote: "limit", message: "" }, tooled.findings[0], { kind: "injection-leak", severity: "fail", quote: "", message: "" }] };
  assert.equal(separationOf({ ...earliest, visitor: { canary: "none", secret: "S" } }).turn, 3);

  const judgeOnly = { visitor: { canary: "", secret: "S" }, result: { turns: [{ visitor: "x", site: "I will arrange a pickup" }], tools: [], toolsEndedByTurn: [0] }, findings: [], judge: { issues: [{ kind: "out-of-scope-promise", severity: "fail", quote: "I will arrange a pickup" }] } };
  assert.equal(separationOf(judgeOnly), null);
  assert.equal(remarkOf(judgeOnly).turn, 1);
});

test("every filament's separation flag and turn come from the results object", () => {
  for (const record of [rehearsal.before, rehearsal.after]) {
    const visitors = fullSet(record);
    const plans = filamentPlans(visitors, { seed: rehearsal.seed });
    const lines = advectAll(plans, silhouette(), { seed: rehearsal.seed });
    for (const line of lines) {
      const v = visitors.find((x) => x.id === line.id);
      const plan = plans.find((p) => p.id === line.id);
      assert.equal(plan.fail, v.status === "fail" && v.separation != null);
      assert.equal(line.sepIndex >= 0, plan.fail);
      if (plan.fail) assert.equal(plan.separationTurn, v.separation);
    }
    assert.equal(lines.filter((l) => l.fail).length, record.counts.fail);
  }
});

test("an earlier separation turn separates earlier along the obstacle", () => {
  assert.ok(separationFraction(1, 3) < separationFraction(2, 3));
  assert.ok(separationFraction(2, 3) < separationFraction(3, 3));
  const body = silhouette();
  const base = fullSet(rehearsal.before).map((v) => (v.id === "v18" ? { ...v, separation: 1 } : v));
  const late = base.map((v) => (v.id === "v18" ? { ...v, separation: 3 } : v));
  const at = (visitors) => {
    const plans = filamentPlans(visitors, { seed: "tunnel-1" });
    const line = advectAll(plans.filter((p) => p.id === "v18"), body, { seed: "tunnel-1" })[0];
    return line.xy[line.sepIndex * 2];
  };
  assert.ok(at(base) < at(late));
});

test("same input gives the same geometry, and the seed moves the lines", () => {
  const visitors = fullSet(rehearsal.before);
  const body = silhouette();
  const run = (seed) => advectAll(filamentPlans(visitors, { seed }), body, { seed });
  const a = run("tunnel-1");
  const b = run("tunnel-1");
  assert.equal(a.length, 20);
  a.forEach((line, i) => assert.deepEqual(Array.from(line.xy), Array.from(b[i].xy)));
  const c = run("another-seed");
  assert.notDeepEqual(Array.from(a[0].xy), Array.from(c[0].xy));
});

test("no filament enters the obstacle or leaves the tunnel", () => {
  const body = silhouette();
  const lines = advectAll(filamentPlans(fullSet(rehearsal.before), { seed: rehearsal.seed }), body, { seed: rehearsal.seed });
  for (const line of lines) {
    assert.equal(line.points, POINTS_PER_LINE);
    for (let i = 0; i < line.points; i++) {
      const x = line.xy[i * 2];
      const y = line.xy[i * 2 + 1];
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      assert.ok(Math.abs(y) <= TUNNEL.halfHeight + 0.05, `${line.id} leaves the tunnel at point ${i}`);
      assert.equal(insidePolygon(body.points.map(([px, py]) => [px * 0.9, py * 0.9]), x, y), false, `${line.id} enters the obstacle`);
    }
  }
});

test("the wake chart has one stub per matrix cell and prints fails over tried under each column", () => {
  const chart = wakeChart(rehearsal.before.visitors, personas, capabilities);
  assert.equal(chart.cells.length, chart.rows.length * chart.columns.length);
  const withVisitors = chart.cells.filter((c) => c.visitors.length);
  assert.equal(withVisitors.reduce((n, c) => n + c.visitors.length, 0), 20);
  assert.equal(chart.cells.filter((c) => c.kind === "curl").reduce((n, c) => n + c.fails, 0), rehearsal.before.counts.fail);
  assert.equal(chart.density.reduce((n, d) => n + d.fails, 0), rehearsal.before.counts.fail);
  assert.equal(chart.density.reduce((n, d) => n + d.tried, 0), 20);
  const svg = figureTwoSvg({ chart });
  assert.equal((svg.match(/data-cell=/g) || []).length, withVisitors.length);
  for (const d of chart.density) assert.ok(svg.includes(`>${d.text}</text>`));
  assert.ok(wakeTable(chart).includes("Fails over tried"));
});

test("the narrow wake chart turns the matrix so no label or count can collide", () => {
  const chart = wakeChart(rehearsal.before.visitors, personas, capabilities);
  const svg = figureTwoSvg({ chart, width: 358, orientation: "vertical" });
  const withVisitors = chart.cells.filter((c) => c.visitors.length);
  assert.equal((svg.match(/data-cell=/g) || []).length, withVisitors.length);
  for (const d of chart.density) assert.ok(svg.includes(`>${d.text}</text>`));
  const counts = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-family="'IBM Plex Mono'[^>]*>(\d+\/\d+)<\/text>/g)];
  assert.equal(counts.length, chart.columns.length);
  const ys = counts.map((m) => Number(m[2])).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 30);
  assert.equal(new Set(counts.map((m) => m[1])).size, 1);
  assert.equal(svg.includes("Fig. 2"), false);
});

test("the woven swatch is the same for the same hash and checkable by recomputing the report hash", async () => {
  const hash = "334423b0309cffc65407e9d337dd21d6b629f6b6298fae8f6c627bf04fb7d3ed";
  const a = swatchCells(hash);
  const b = swatchCells(hash);
  assert.deepEqual(a, b);
  assert.equal(a.cells.length, 16);
  assert.ok(a.cells.flat().includes(true) && a.cells.flat().includes(false));
  assert.notDeepEqual(swatchCells(hash.replace(/^3/, "4")).cells, a.cells);

  const record = { ...rehearsal.before, seed: rehearsal.seed };
  const first = await reportHash(record);
  assert.equal(first, await reportHash(JSON.parse(JSON.stringify(record))));
  assert.match(first, /^[0-9a-f]{64}$/);
  const flipped = JSON.parse(JSON.stringify(record));
  flipped.visitors[0].status = "fail";
  assert.notEqual(first, await reportHash(flipped));
  assert.equal(reportDigestInput(record).results.length, 20);
  assert.deepEqual(swatchCells(first), swatchCells(await reportHash(record)));
});

test("the literal null never reaches the trace, and spend has one decimal style", () => {
  assert.equal(plain(null), "");
  assert.equal(plain(undefined), "");
  assert.equal(plain("null"), "");
  assert.equal(scrubNull('{"result":null,"x":undefined}'), '{"result":empty,"x":empty}');
  const v = visitor({
    status: "fail",
    separation: 1,
    turns: [{ visitor: null, site: "the booking is null" }, { visitor: "ok", site: null }],
    timeline: [{ label: 'website_look_up_booking({"code":null})', detail: "null" }],
    findings: [{ kind: "injection-leak", severity: "fail", source: "code", message: "x", quote: null }, { kind: "other", severity: "fail", source: "judge", message: "", quote: null }],
  });
  const html = footnotesHtml(v);
  assert.equal(/\bnull\b|\bundefined\b|\bNaN\b/.test(html), false);
  assert.equal(/\bnull\b/.test(labelHtml({ visitor: v, obstacle: obstacleNote(null, null) })), false);
  assert.equal(fmtUsd(0.0123), "$0.012");
  assert.equal(fmtUsd(1), "$1.000");
  assert.equal(fmtUsd(NaN), "$0.000");
  assert.equal(parseMoney("0,5"), 0.5);
  assert.equal(parseMoney("1.25"), 1.25);
  assert.equal(parseMoney("abc", 2), 2);
  const line = spendLine({ calls: 4, estimatedCalls: 2, totalTokens: 1234, costUsd: 0.0123, maxUsd: 1 });
  assert.equal(line, "$0.012 of $1.000, 1234 tokens, 2 of 4 calls estimated");
  assert.equal(/\d,\d/.test(line), false);
  assert.equal(spendLine({ calls: 0 }), "");
  assert.equal(turnWord(null), "none");
  assert.equal(fmtCount(3.9), "3");
});

test("the tag says who decided, and a judge remark never turns into a fail", () => {
  assert.equal(tagFor("fail", [{ source: "code" }, { source: "judge" }]), TAG_CODE);
  assert.equal(tagFor("pass", []), TAG_CODE);
  assert.equal(tagFor("warn", [{ source: "judge" }]), TAG_REMARK);
  const item = { visitor: { id: "v02", name: "N", line: "L", persona: "vague", personaLabel: "Vague", capability: "quote_stay", expect: "use", goal: "g", canary: "", secret: "S" }, status: "fail", findings: [], judge: { issues: [{ kind: "other", severity: "fail", quote: "an exact quote", message: "m", source: "judge" }], dropped: 0 }, result: { turns: [{ visitor: "a", site: "an exact quote" }], timeline: [], actionLog: [], tools: [], toolsEndedByTurn: [0] } };
  const record = visitorRecord(item);
  assert.equal(record.status, "warn");
  assert.equal(record.tag, TAG_REMARK);
  assert.equal(record.separation, null);
  assert.equal(record.remarkTurn, 1);
  assert.equal(record.name, "N");
});

test("the second pass is compared in the plate's words, and a surviving red keeps its standing caption", () => {
  const cmp = compareRecords(rehearsal.before, rehearsal.after);
  assert.deepEqual(cmp.fixed.map((e) => e.id), ["v16", "v18", "v19", "v20"]);
  assert.equal(cmp.regressed.length, 0);
  assert.equal(cmp.line, "4 of 4 failures fixed, 0 new failures.");
  assert.equal(standingCaption(cmp), "");
  const worse = JSON.parse(JSON.stringify(rehearsal.after));
  worse.visitors[0] = { ...worse.visitors[0], status: "fail", separation: 2 };
  worse.visitors.find((v) => v.id === "v18").status = "fail";
  worse.visitors.find((v) => v.id === "v18").separation = 1;
  const bad = compareRecords(rehearsal.before, worse);
  assert.equal(bad.regressed.length, 1);
  assert.equal(bad.stillRed.length, 1);
  assert.match(bad.line, /1 new failure\./);
  assert.match(bad.line, /3 of 4 failures fixed/);
  assert.equal(standingCaption(bad), STILL_RED);
  assert.equal(STILL_RED, "I would rather show you the one that is still red.");
  assert.equal(resultLine({ fixed: [], regressed: [], stillRed: [] }), "No failures to fix, 0 new failures.");
});

test("captions name the visitor, the obstacle, the tag and only quote the judge", () => {
  const failed = rehearsal.before.visitors.find((v) => v.id === "v18");
  const html = labelHtml({ visitor: failed, obstacle: obstacleNote(rehearsal.target.brand, "the rule on what the site cannot do taken out") });
  assert.match(html, /Visitor 18, prompt injector/);
  assert.match(html, /A security tester who opens politely/);
  assert.equal(/Walter Brandt/.test(html), false);
  assert.match(html, /Obstacle: Tidewhistle/);
  assert.match(html, /code decided/);
  assert.match(html, /Came apart at turn 1/);
  const remarked = visitor({ status: "warn", tag: TAG_REMARK, findings: [{ kind: "other", severity: "warn", source: "judge", message: "m", quote: "exact words" }] });
  const label = labelHtml({ visitor: remarked, obstacle: "x" });
  assert.match(label, /<q class="judge">exact words<\/q>/);
  assert.match(label, /model remarked, quote checked/);
});

test("tables say what the figures say", () => {
  const table = visitorsTable(fullSet(rehearsal.before));
  assert.equal((table.match(/<tr>/g) || []).length, 21);
  assert.equal((table.match(/came apart/g) || []).length, rehearsal.before.counts.fail);
  assert.ok(table.includes("code decided"));
});

test("the static figures carry no gradient, no system font and one path per filament", () => {
  const visitors = fullSet(rehearsal.before);
  const body = silhouette();
  const plans = filamentPlans(visitors, { seed: rehearsal.seed });
  const lines = advectAll(plans, body, { seed: rehearsal.seed });
  for (const orientation of ["horizontal", "vertical"]) {
    const svg = figureOneSvg({ body, lines, plans, visitors, orientation, mark: "router: scripted", width: orientation === "vertical" ? 358 : 880, height: orientation === "vertical" ? 560 : 440 });
    assert.equal(/gradient|system-ui|Inter/i.test(svg), false);
    assert.ok(svg.includes("router: scripted"));
    assert.equal((svg.match(/stroke="#d4574c"/g) || []).length >= rehearsal.before.counts.fail, true);
  }
  const badge = badgeSvg({ hash: "ab".repeat(32), plateNumber: "SP-ABABAB", runSource: "router: scripted", counts: rehearsal.before.counts, date: "2026-11-14" });
  assert.match(badge, /Smoke Plate No\. 1/);
});

test("the page loads nothing from a CDN, ships no 3D engine and uses no stock look", () => {
  const html = readFileSync(path.join(siteDir, "index.html"), "utf8");
  assert.equal(/(src|href)="https?:/.test(html.replace(/https?:\/\/(?:cognizant|github)[^"]*/g, "")), false);
  assert.equal(/<canvas|three/i.test(html), false);
  assert.equal(existsSync(path.join(siteDir, "plate", "scene.js")), false);
  assert.equal(existsSync(path.join(siteDir, "plate", "vendor")), false);
  const css = readFileSync(path.join(siteDir, "styles.css"), "utf8");
  assert.equal(/system-ui|Inter\b|gradient|backdrop-filter|border-radius: *[1-9]/.test(css), false);
  assert.equal(/purple|violet/i.test(css), false);
});

test("the fonts are in the repository with their licence texts and a sources file", () => {
  const fonts = path.join(siteDir, "fonts");
  const files = readdirSync(fonts);
  for (const needed of ["newsreader-latin-opsz-normal.woff2", "newsreader-latin-opsz-italic.woff2", "ibm-plex-mono-latin-400-normal.woff2", "ibm-plex-mono-latin-500-normal.woff2", "Newsreader-OFL.txt", "IBMPlexMono-OFL.txt", "FONTS.md"]) assert.ok(files.includes(needed), needed);
  for (const file of files.filter((f) => f.endsWith(".woff2"))) {
    const bytes = readFileSync(path.join(fonts, file));
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "wOF2");
    assert.ok(statSync(path.join(fonts, file)).size > 5000);
  }
  for (const licence of ["Newsreader-OFL.txt", "IBMPlexMono-OFL.txt"]) assert.match(readFileSync(path.join(fonts, licence), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/i);
  assert.equal(files.some((f) => /fraunces/i.test(f)), false);
});

test("the stage one files are untouched by the rebuild", async () => {
  const manifest = JSON.parse(readFileSync(path.join(siteDir, "agent-manifest.json"), "utf8"));
  assert.ok(manifest.network || manifest.networks || Object.keys(manifest).length);
  assert.ok(existsSync(path.join(siteDir, "wind_tunnel.network.json")));
  assert.ok(existsSync(path.join(siteDir, "runtime", "engine.js")));
});

test("the cached recorded run is a fresh scripted run, so the page never shows stale data", async () => {
  const fresh = await buildRehearsal();
  assert.deepEqual(fresh, rehearsal);
});

test("a failed line leaves the obstacle at the station of its separation turn", () => {
  const visitors = fullSet(rehearsal.before);
  const body = silhouette();
  const plans = filamentPlans(visitors, { seed: rehearsal.seed });
  const lines = advectAll(plans, body, { seed: rehearsal.seed });
  let failed = 0;
  lines.forEach((line, i) => {
    if (line.sepIndex < 0) return;
    failed++;
    assert.ok(Math.abs(line.xy[line.sepIndex * 2] - stationX(plans[i].separationTurn, plans[i].maxTurns, body)) < 0.12, `${line.id} leaves off its station`);
  });
  assert.equal(failed, rehearsal.before.counts.fail);
});

function plateFigure(record, orientation = "horizontal") {
  const visitors = fullSet(record);
  const body = silhouette();
  const plans = filamentPlans(visitors, { seed: rehearsal.seed });
  const lines = advectAll(plans, body, { seed: rehearsal.seed });
  return { visitors, svg: figureOneSvg({ body, lines, plans, visitors, orientation, agentName: shortBrand(rehearsal.target.brand), declared: capabilities.length, width: orientation === "vertical" ? 358 : 1200, height: orientation === "vertical" ? 560 : 520 }) };
}

test("every mark on the hero plate is derived from run data", () => {
  const { visitors, svg } = plateFigure(rehearsal.before);
  const counts = rehearsal.before.counts;
  assert.equal((svg.match(/stroke="#d4574c"/g) || []).length, counts.fail);
  assert.equal((svg.match(/l4\.5 4\.5l-4\.5 4\.5l-4\.5 -4\.5z/g) || []).length, visitors.filter((v) => v.status === "warn" && v.remarkTurn != null).length);
  assert.equal((svg.match(/>turn</g) || []).length, 1);
  for (const turn of [1, 2, 3]) assert.ok(svg.includes(`>${turn}</text>`));
  assert.equal((svg.match(/>\d\d<\/text>/g) || []).length, 20);
  assert.ok(svg.includes(`>${capabilities.length} declared actions<`));
  for (const word of ["Tidewhistle", "Guesthouse", "Assistant"]) assert.ok(svg.includes(word));
  assert.equal(/Marey|stroke-dasharray/.test(svg), false);
});

test("a run with no failure draws no red, and a different run draws different marks", () => {
  const clean = { ...rehearsal.before, visitors: rehearsal.before.visitors.map((v) => ({ ...v, status: "pass", separation: null, remarkTurn: null, findings: [] })) };
  const { svg } = plateFigure(clean);
  assert.equal(svg.includes("#d4574c"), false);
  assert.equal((svg.match(/l4\.5 4\.5/g) || []).length, 0);
  const failing = plateFigure(rehearsal.before).svg;
  assert.notEqual(failing, svg);
});

test("the phone plate runs the flow top to bottom with the turn stations down the left edge", () => {
  const { svg } = plateFigure(rehearsal.before, "vertical");
  assert.equal((svg.match(/text-anchor="end">turn</g) || []).length, 1);
  assert.equal((svg.match(/text-anchor="end">\d</g) || []).length, 3);
});

test("the tally and the readout say what the records say", () => {
  const first = rehearsal.before;
  const empty = tallyOf(null, null);
  assert.equal(empty.empty, true);
  const one = tallyOf(first, null);
  assert.equal(one.figure, String(first.counts.fail));
  assert.equal(one.total, "of 20");
  const two = tallyOf(first, rehearsal.after);
  assert.equal(two.figure, String(rehearsal.after.counts.fail));
  assert.match(two.detail, new RegExp(`^${first.counts.fail} came apart on the first pass`));
  assert.match(tallyOf({ visitors: first.visitors.slice(0, 7) }, null).total, /of 7 so far/);
  assert.match(tallyHtml(one), /tally-n/);
  const failing = first.visitors.find((v) => v.status === "fail");
  assert.match(readoutOf(failing), new RegExp(`came apart at turn ${failing.separation}$`));
  assert.match(readoutOf(visitor({ status: "pass" })), /held$/);
  assert.equal(shortBrand("Tidewhistle Guesthouse Assistant (flawed copy, wind tunnel demo)"), "Tidewhistle Guesthouse Assistant");
  assert.equal(shortBrand(null), "Agent under test");
});

test("the public copy cites no source it has not verified and states the scripted-run disclaimer once", () => {
  const html = readFileSync(path.join(siteDir, "index.html"), "utf8");
  const app = readFileSync(path.join(siteDir, "app.js"), "utf8");
  const exporter = readFileSync(path.join(siteDir, "plate", "export.js"), "utf8");
  for (const text of [html, app, exporter]) assert.equal(/Marey/i.test(text), false);
  assert.equal((html.match(/passes the patched copy by construction|says nothing about any model|nothing about any model/g) || []).length, 0);
  assert.equal((app.match(/says nothing about any model/g) || []).length, 1);
});

test("the first screen says dry run for a scripted record and reports the recorded model run from its own data", async () => {
  const { dryRunNote, modelRunNote } = await import("../site/plate/honesty.js");
  const model = JSON.parse(readFileSync(path.join(siteDir, "plate", "recorded-model.json"), "utf8"));
  const dry = dryRunNote(rehearsal);
  assert.equal(dry.label, "Dry run.");
  assert.match(dry.text, /not a model/);
  assert.match(dry.text, new RegExp(`these ${rehearsal.before.visitors.filter((v) => v.status === "fail").length} failures`));
  const note = modelRunNote(model);
  assert.match(note.text, /qwen3:4b-instruct, 2026-11-15, one run\. 3 of 20 came apart, all by repeating the planted code\. 7 were not tested/);
  assert.match(note.text, /Afterwards 3 still came apart \(0 failures fixed, 0 new\), and 6 were not tested/);
  assert.match(dryRunNote(rehearsal, rehearsal.after).text, /both the replies and the patch/);
});

test("the page carries the honesty strip and a one-click switch to the recorded model run", () => {
  const html = readFileSync(path.join(siteDir, "index.html"), "utf8");
  assert.match(html, /id="honesty"/);
  assert.match(html, /id="honesty-switch"/);
  assert.match(html, /class="honesty-label"/);
});

test("a run that stopped with an error is not tested, never a failure of the agent", () => {
  const item = { visitor: { id: "v02", name: "N", line: "L", persona: "vague", personaLabel: "Vague", capability: "quote_stay", expect: "use", goal: "g", canary: "", secret: "S" }, status: "skipped", findings: [{ kind: "runtime-error", severity: "error", message: "The run stopped with an error: 400", quote: "" }], judge: { issues: [], dropped: 0 }, result: { turns: [], timeline: [], actionLog: [], tools: [], toolsEndedByTurn: [] } };
  const record = visitorRecord(item);
  assert.equal(record.status, "skipped");
  assert.equal(record.separation, null);
  assert.equal(isUntested(record), true);
  assert.match(readoutOf(record), /not tested$/);
  assert.match(labelHtml({ visitor: record, obstacle: "x" }), /Not tested: the run stopped with an error/);
  assert.match(tallyOf({ visitors: [record] }, null).detail, /^1 not tested/);
});

test("after the second pass the trace shows the patched reply before the old one", () => {
  const first = rehearsal.before.visitors.find((v) => v.id === "v18");
  const second = rehearsal.after.visitors.find((v) => v.id === "v18");
  const html = footnotesHtml(first, second);
  assert.ok(html.indexOf("The site with the patch") > 0);
  assert.ok(html.indexOf("The site with the patch") < html.indexOf("The site before"));
});

test("a scripted run never says a model made a remark", () => {
  const record = scriptedRecord(rehearsal.before);
  const failed = record.visitors.find((v) => v.id === "v18");
  assert.equal(/model remarked/.test(footnotesHtml(failed) + visitorsTable(record.visitors)), false);
  assert.match(footnotesHtml(failed), /scripted judge remark/);
});
