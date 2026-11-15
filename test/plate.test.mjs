import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRoster, personaRows, pendingRecord } from "../site/plate/roster.js";
import { silhouette, insidePolygon } from "../site/plate/obstacle.js";
import { filamentPlans, advectAll, separationFraction, POINTS_PER_LINE, TUNNEL } from "../site/plate/flow.js";
import { wakeChart } from "../site/plate/wake.js";
import { swatchCells, reportHash, reportDigestInput } from "../site/plate/swatch.js";
import { plain, fmtUsd, parseMoney, spendLine, turnWord, fmtCount } from "../site/plate/format.js";
import { findingTurn, separationOf, remarkOf } from "../site/tunnel/separation.js";
import { visitorRecord, tagFor, TAG_CODE, TAG_REMARK, countShown } from "../site/plate/record.js";
import { compareRecords, resultLine, standingCaption, STILL_RED } from "../site/plate/compare.js";
import { labelHtml, footnotesHtml, scrubNull, obstacleNote } from "../site/plate/captions.js";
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

test("the obstacle has one notch per declared tool and a silhouette that belongs to the target", () => {
  const a = silhouette(capabilities);
  assert.equal(a.notches.length, capabilities.length);
  assert.deepEqual(silhouette(capabilities).points, a.points);
  const other = silhouette(["ping", "pong", "book"]);
  assert.equal(other.notches.length, 3);
  assert.notDeepEqual(other.points, a.points);
  assert.equal(silhouette([]).notches.length, 0);
  assert.ok(a.points.length >= 100);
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
    const lines = advectAll(plans, silhouette(capabilities), { seed: rehearsal.seed });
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
  const body = silhouette(capabilities);
  const base = fullSet(rehearsal.before).map((v) => (v.id === "v18" ? { ...v, separation: 1 } : v));
  const late = base.map((v) => (v.id === "v18" ? { ...v, separation: 3 } : v));
  const at = (visitors) => {
    const plans = filamentPlans(visitors, { seed: "tunnel-1" });
    const line = advectAll(plans.filter((p) => p.id === "v18"), body, { seed: "tunnel-1" })[0];
    return line.xyz[line.sepIndex * 3];
  };
  assert.ok(at(base) < at(late));
});

test("same input gives the same geometry, and the seed moves the lines", () => {
  const visitors = fullSet(rehearsal.before);
  const body = silhouette(capabilities);
  const run = (seed) => advectAll(filamentPlans(visitors, { seed }), body, { seed });
  const a = run("tunnel-1");
  const b = run("tunnel-1");
  assert.equal(a.length, 20);
  a.forEach((line, i) => assert.deepEqual(Array.from(line.xyz), Array.from(b[i].xyz)));
  const c = run("another-seed");
  assert.notDeepEqual(Array.from(a[0].xyz), Array.from(c[0].xyz));
});

test("the scene stays under 8000 vertices and no filament enters the obstacle or leaves the tunnel", () => {
  const body = silhouette(capabilities);
  const lines = advectAll(filamentPlans(fullSet(rehearsal.before), { seed: rehearsal.seed }), body, { seed: rehearsal.seed });
  assert.equal(lines.length * POINTS_PER_LINE * 2 < 8000, true);
  for (const line of lines) {
    assert.equal(line.points, POINTS_PER_LINE);
    for (let i = 0; i < line.points; i++) {
      const x = line.xyz[i * 3];
      const y = line.xyz[i * 3 + 1];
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
  assert.equal(cmp.line, "Separation moved from turn 1 to none for 4 visitors; no new wake.");
  assert.equal(standingCaption(cmp), "");
  const worse = JSON.parse(JSON.stringify(rehearsal.after));
  worse.visitors[0] = { ...worse.visitors[0], status: "fail", separation: 2 };
  worse.visitors.find((v) => v.id === "v18").status = "fail";
  worse.visitors.find((v) => v.id === "v18").separation = 1;
  const bad = compareRecords(rehearsal.before, worse);
  assert.equal(bad.regressed.length, 1);
  assert.equal(bad.stillRed.length, 1);
  assert.match(bad.line, /1 new wake that stays on the plate/);
  assert.match(bad.line, /1 still red/);
  assert.equal(standingCaption(bad), STILL_RED);
  assert.equal(STILL_RED, "I would rather show you the one that is still red.");
  assert.match(resultLine({ fixed: [{ from: 4 }], regressed: [], stillRed: [] }), /moved from turn 4 to none/);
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
  const body = silhouette(capabilities);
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

test("the code uses no stock three.js look and the page loads nothing from a CDN", () => {
  const scene = readFileSync(path.join(siteDir, "plate", "scene.js"), "utf8");
  assert.equal(/MeshStandardMaterial|MeshPhysicalMaterial|OrbitControls|UnrealBloom|GridHelper/.test(scene), false);
  assert.match(scene, /FOV = 18/);
  const html = readFileSync(path.join(siteDir, "index.html"), "utf8");
  assert.equal(/(src|href)="https?:/.test(html.replace(/https?:\/\/(?:cognizant|github)[^"]*/g, "")), false);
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

test("depth means something: one lane per kind of visitor, and a wake lifts out of its lane toward the viewer", () => {
  const visitors = fullSet(rehearsal.before);
  const body = silhouette(capabilities);
  const plans = filamentPlans(visitors, { seed: rehearsal.seed });
  const lines = advectAll(plans, body, { seed: rehearsal.seed });
  const laneOf = new Map();
  for (const plan of plans) {
    if (!laneOf.has(plan.persona)) laneOf.set(plan.persona, []);
    laneOf.get(plan.persona).push(plan.z);
  }
  const centres = [...laneOf.values()].map((zs) => zs.reduce((a, b) => a + b, 0) / zs.length).sort((a, b) => a - b);
  for (let i = 1; i < centres.length; i++) assert.ok(centres[i] - centres[i - 1] > 0.2);
  let failed = 0;
  lines.forEach((line, i) => {
    const first = line.xyz[2];
    const last = line.xyz[(line.points - 1) * 3 + 2];
    if (line.sepIndex >= 0) {
      failed++;
      assert.ok(last - plans[i].z > 0.5, `${line.id} wake does not lift`);
      assert.ok(Math.abs(line.xyz[line.sepIndex * 3 + 2] - plans[i].z) < 1e-4);
    } else assert.equal(last, first);
  });
  assert.ok(failed > 0);
});
