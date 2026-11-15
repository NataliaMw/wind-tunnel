import { TunnelSession } from "./tunnel/session.js";
import { shared } from "./tunnel/shared.js";
import { sha256Hex } from "./tunnel/util.js";
import { proofLines } from "./weave/proof.js";
import { buildRoster } from "./weave/roster.js";
import { buildLoom, compareLooms, repairedCells, holeStrand, strandKey, SCOPE } from "./weave/loom.js";
import { visitorRecord, countShown } from "./weave/record.js";
import { diagramSvg, spokeNumbers, GEOMETRY } from "./weave/render-svg.js";
import { logEntries, entriesHtml } from "./weave/logbook.js";
import { notebookTable, tagsHtml, stateOf, STATE_WORD, traceHtml, proofHtml, compareLine } from "./weave/views.js";
import { plateSvg, plateNumber } from "./weave/swatch.js";
import { buildTramaReport, download } from "./weave/export.js";
import { mendVisitor } from "./weave/live.js";
import { fmtUsd, fmtDecimal, plain, twoDigits, esc } from "./weave/format.js";
import { sentenceFor, diagramNote } from "./weave/captions.js";

const $ = (selector) => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const roster = buildRoster();
const SETTINGS_KEY = "trama-settings-v1";
const DEMO_PATH = "demo/guesthouse-flawed/agent-manifest.json";

const S = {
  mode: "rehearsal",
  running: false,
  token: 0,
  recordA: { visitors: [] },
  recordB: null,
  loomA: null,
  loomB: null,
  patch: null,
  patchAccepted: false,
  proofOpen: false,
  selected: -1,
  pinned: false,
  light: false,
  view: "cloth",
  sheet: 0.46,
  mended: new Map(),
  layoutKey: "",
  targetIsDemo: true,
  seen: { before: new Set(), after: new Set() },
};

let session;
let rehearsal;
let cloth = null;
let clothFailed = false;

function say(text, isError = false) {
  const status = $("#status");
  status.textContent = text;
  status.classList.toggle("error", isError);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readStored() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  } catch {
    return {};
  }
}

function store(settings) {
  const { apiKey, ...rest } = settings;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(rest));
  } catch {}
}

function formSettings() {
  const form = $("#settings");
  const data = new FormData(form);
  return {
    routerUrl: String(data.get("routerUrl") || "").trim().replace(/\/$/, ""),
    model: String(data.get("model") || "").trim(),
    apiKey: String(data.get("apiKey") || "").trim(),
    maxUsd: Number(String(data.get("maxUsd")).replace(",", ".")) || 1,
    priceInPerM: Number(data.get("priceInPerM")) || 0.1,
    priceOutPerM: Number(data.get("priceOutPerM")) || 0.4,
    seed: String(data.get("seed") || "tunnel-1").trim() || "tunnel-1",
    maxTurns: Math.min(5, Math.max(1, Number(data.get("maxTurns")) || 3)),
    judge: form.elements.judge.checked,
  };
}

function fillForm(values) {
  const form = $("#settings");
  for (const [name, value] of Object.entries(values)) {
    const field = form.elements[name];
    if (!field || value == null) continue;
    if (field.type === "checkbox") field.checked = !!value;
    else field.value = value;
  }
}

function syncSettings() {
  const settings = formSettings();
  session.configure(settings);
  store(settings);
  return settings;
}

function host(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function routerLabel(settings = formSettings()) {
  if (!settings.apiKey) return rehearsal.router.label;
  return `${plain(settings.model, "a model")} via ${plain(host(settings.routerUrl), "its provider")}`;
}

function renderRouter() {
  const settings = formSettings();
  const line = $("#router-line");
  if (!settings.apiKey) {
    line.innerHTML = `Router: <b>scripted rehearsal</b>. No model is called and the replies come from a script.`;
  } else {
    line.innerHTML = `Router: <b>${esc(routerLabel(settings))}</b>. A live run on your key, capped at ${esc(fmtUsd(settings.maxUsd))}.`;
  }
  $("#own-glance").textContent = settings.apiKey ? `live, ${fmtUsd(settings.maxUsd)} cap` : "no key, rehearsal";
}

function renderSpend() {
  const spend = session.meter.snapshot();
  $("#spend").textContent = spend.calls ? `Spent ${fmtUsd(spend.costUsd)} of ${fmtUsd(spend.maxUsd)}, ${spend.totalTokens} tokens${spend.estimatedCalls ? `, ${spend.estimatedCalls} of ${spend.calls} calls estimated` : ""}.` : "";
}

function declaredNames() {
  const target = session.target;
  const names = target?.conforms ? target.double.catalog.map((a) => a.name) : rehearsal.target.capabilities;
  return names.length ? [...names, SCOPE] : [];
}

function loomFor(record) {
  return buildLoom({ roster, declared: declaredNames(), visitors: record.visitors });
}

function latestRecord() {
  return S.recordB && S.recordB.visitors.length ? S.recordB : S.recordA;
}

function latestLoom() {
  return S.recordB && S.recordB.visitors.length ? S.loomB : S.loomA;
}

function ensureRecordMeta(record, label) {
  if (!record.networkHash || !record.finishedAt) {
    const done = record.visitors.length === 20;
    record.finishedAt = record.finishedAt || (done ? new Date().toISOString().slice(0, 10) : "");
  }
  record.label = record.label || label;
}

function renderTags() {
  const holder = $("#tags");
  const record = latestRecord();
  const loom = latestLoom();
  if (!holder.firstChild) {
    holder.innerHTML = tagsHtml({ roster, loom, record });
    holder.addEventListener("keydown", onTagKey);
    for (const button of holder.querySelectorAll(".tag")) bindPress(button, () => Number(button.dataset.k));
    for (const button of holder.querySelectorAll(".tag")) {
      button.addEventListener("focus", () => museum(Number(button.dataset.k)));
      button.addEventListener("mouseenter", () => museum(Number(button.dataset.k)));
    }
    return;
  }
  const byId = new Map(record.visitors.map((v) => [v.id, v]));
  for (const button of holder.querySelectorAll(".tag")) {
    const k = Number(button.dataset.k);
    const ring = loom.rings[k];
    const state = stateOf(loom, ring);
    const r = roster[k];
    button.dataset.state = state;
    button.querySelector(".tag-mark").textContent = STATE_WORD[state];
    const v = byId.get(r.id);
    const probe = v ? ` Probed ${plain(v.capability).replace(/_/g, " ")}.` : "";
    button.setAttribute("aria-label", `Visitor ${twoDigits(r.n)}, ${r.name}, ${r.phrase}. ${STATE_WORD[state]}.${probe} Press and hold, or press Enter, to pull the thread.`);
    button.classList.toggle("is-pulled", k === S.selected && (S.pinned || S.holding));
  }
}

function renderLedger() {
  const record = latestRecord();
  const loom = latestLoom();
  $("#ledger-table").innerHTML = notebookTable({ roster, record, loom });
}

function museum(k) {
  const loom = latestLoom();
  const ring = loom.rings[k];
  const r = roster[k];
  $("#museum-label").textContent = `Visitor ${twoDigits(r.n)}, ${r.name}: ${STATE_WORD[stateOf(loom, ring)]}`;
}

function glance() {
  const loom = S.loomA;
  const woven = loom.counts.woven;
  let text = `${woven} of 20 run, ${loom.counts.holes} ${loom.counts.holes === 1 ? "hole" : "holes"}`;
  if (S.recordB && S.loomB && S.recordB.visitors.length === 20) text = `Second run: ${compareLine(compareLooms(S.loomA, S.loomB))}`;
  if (woven === 0) text = "20 visitors, none run yet";
  $("#notebook-glance").textContent = text;
}

function clipPx(svgBox, stageBox) {
  return stageBox.left + stageBox.width * S.sheet - svgBox.left;
}

function renderFlat() {
  const holder = $("#flat");
  const tint = S.recordB && S.loomB ? repairedCells(S.loomA, S.loomB) : new Set();
  const label = `Flat weave diagram: ${S.loomA.counts.woven} of 20 rings woven, ${S.loomA.counts.holes} holes`;
  const base = diagramSvg(S.loomA, { light: S.light, selected: S.selected, note: diagramNote(S.loomA, S.recordA), numbers: true, label, layer: "a" });
  const over = S.recordB && S.loomB && S.loomB.counts.woven > 0
    ? diagramSvg(S.loomB, { light: S.light, tint, prefix: "b-", layer: "b" })
    : "";
  holder.innerHTML = base + over;
  renderLegend();
  clipFlat();
}

function renderLegend() {
  const legend = $("#legend");
  const spokes = spokeNumbers(S.loomA);
  const hasMend = !!(S.recordB && S.recordB.visitors.length);
  legend.hidden = false;
  legend.innerHTML = `<h3>Fig. 2. How to read it</h3><p class="aside">Each ring is one visitor, first at the centre. Each numbered spoke is one thing the site says it can do.</p><ol>${spokes.map((e) => `<li><b>${e.n}</b><span>${esc(e.label)}</span></li>`).join("")}</ol><dl><dt class="key-held"></dt><dd>held</dd><dt class="key-loose"></dt><dd>loose, not failed</dd><dt class="key-hole"></dt><dd>dropped stitch, tied off in red</dd>${hasMend ? `<dt class="key-mend"></dt><dd>repaired on the second run</dd>` : ""}</dl>`;
}

function clipFlat() {
  const layer = document.querySelector('#flat svg[data-layer="b"]');
  if (!layer) return;
  const svgBox = layer.getBoundingClientRect();
  const stageBox = $("#stage").getBoundingClientRect();
  const px = Math.max(0, Math.min(svgBox.width, clipPx(svgBox, stageBox)));
  layer.style.clipPath = `inset(0 ${svgBox.width - px}px 0 0)`;
}

function renderSheet() {
  const sheet = $("#sheet");
  const show = !!(S.recordB && S.recordB.visitors.length);
  sheet.hidden = !show;
  if (!show) {
    cloth?.setSheet(null);
    return;
  }
  sheet.style.width = `${S.sheet * 100}%`;
  sheet.dataset.side = S.sheet < 0.55 ? "out" : "in";
  const grip = $("#sheet-handle");
  grip.setAttribute("aria-valuenow", String(Math.round(S.sheet * 100)));
  const complete = S.recordB.visitors.length === 20;
  $("#sheet-label").textContent = complete ? compareLine(compareLooms(S.loomA, S.loomB)) : `second run, ${S.recordB.visitors.length} of 20`;
  cloth?.setSheet(S.sheet);
  clipFlat();
}

function renderPlate() {
  const record = latestRecord();
  const loom = latestLoom();
  const figure = $("#plate-figure");
  const done = record.visitors.length === 20 && record.networkHash;
  if (!done) {
    figure.innerHTML = "";
    for (const id of ["#export-plate", "#export-report"]) $(id).disabled = true;
    return;
  }
  figure.innerHTML = plateSvg({ loom, record, meta: { seed: session.settings.seed, router: routerLabel() } });
  for (const id of ["#export-plate", "#export-report"]) $(id).disabled = false;
  $("#export-network").disabled = !session.patched;
  const number = plateNumber(record.networkHash, record.finishedAt);
  $("#plate-text").textContent = `Plate ${number}. A swatch is cut from the cloth when a run is finished. Its over and under pattern is computed from the sha-256 of the network file that was tested, ${record.networkHash.slice(0, 12)}, and from the pass and fail matrix, so anyone can recompute it from the patched file and check that it is the same.`;
}

function renderButtons() {
  const busy = S.running;
  $("#start").disabled = busy;
  $("#start").textContent = busy ? "Running" : S.loomA.counts.woven ? "Start over" : "Run the 20 visitors";
  $("#again").disabled = busy || !S.patchAccepted || S.loomA.counts.woven < 20;
  $("#export-network").disabled = !session.patched;
}

function renderEntries() {
  const entries = logEntries({ roster, recordA: S.recordA, recordB: S.recordB, loomA: S.loomA, loomB: S.loomB, patch: S.patch, mended: S.mended, router: routerLabel(), seed: session.settings.seed });
  $("#entries").innerHTML = entriesHtml(entries, esc);
}

function layoutKeyOf(loom) {
  return loom.strands.map((s) => s.capability).join("|");
}

function refresh() {
  ensureRecordMeta(S.recordA, "before");
  if (S.recordB) ensureRecordMeta(S.recordB, "after");
  S.loomA = loomFor(S.recordA);
  S.loomB = S.recordB ? loomFor(S.recordB) : null;
  renderTags();
  renderLedger();
  glance();
  renderPlate();
  renderButtons();
  renderSheet();
  renderFlat();
  renderEntries();
  if (cloth) {
    const key = layoutKeyOf(S.loomA);
    if (key !== S.layoutKey) {
      S.layoutKey = key;
      cloth.setLoom(S.loomA, S.loomB, session.settings.seed);
      if (reducedMotion) cloth.settleAll();
    } else {
      cloth.update(S.loomA, S.loomB);
      if (reducedMotion) cloth.settleAll();
    }
    for (const [id, entry] of S.mended) {
      const k = roster.findIndex((r) => r.id === id);
      const hole = S.loomA.holes.find((h) => h.k === k);
      if (hole && entry.holds) cloth.mend(hole.k, hole.i, true);
    }
  }
  if (S.selected >= 0) renderStrip();
  updateLeader();
}

function resetRun() {
  S.token += 1;
  S.recordA = { visitors: [] };
  S.recordB = null;
  S.patch = null;
  S.patchAccepted = false;
  S.proofOpen = false;
  S.mended.clear();
  S.seen = { before: new Set(), after: new Set() };
  S.selected = -1;
  S.pinned = false;
  cloth?.setPull(null);
  cloth?.resetWeaving();
  cloth?.setLoom && S.loomA && cloth.setLoom(loomFor({ visitors: [] }), null, session.settings.seed);
  S.layoutKey = "";
  $("#strip").hidden = true;
  $("#plate-text").textContent = "A swatch is cut from the cloth when a run is finished. Its over and under pattern is computed from the sha-256 of the network file that was tested and from the pass and fail matrix, so anyone can recompute it from the patched file and check that it is the same.";
  document.body.dataset.phase = "idle";
}

function addVisitor(label, record) {
  const target = label === "before" ? S.recordA : (S.recordB ||= { visitors: [] });
  target.visitors = target.visitors.filter((v) => v.id !== record.id);
  target.visitors.push(record);
  target.visitors.sort((a, b) => a.id.localeCompare(b.id));
  if (target.visitors.length === 20) {
    const source = label === "before" ? (rehearsalMode() ? rehearsal.before : null) : (rehearsalMode() ? rehearsal.after : null);
    if (source) {
      target.networkHash = source.networkHash;
      target.finishedAt = source.finishedAt;
    }
  }
}

function rehearsalMode() {
  return S.mode === "rehearsal";
}

function finishNote() {
  const loomA = S.loomA;
  if (S.recordB && S.recordB.visitors.length === 20) {
    const cmp = compareLooms(S.loomA, S.loomB);
    return `Second run done: ${compareLine(cmp)}${cmp.stillFailing.length ? `, ${cmp.stillFailing.length} still open` : ""}. Drag the clear overlay across the first run.`;
  }
  const holes = loomA.counts.holes;
  const prefix = rehearsalMode() ? "Rehearsal finished" : "Run finished";
  return holes ? `${prefix}: ${holes} of ${loomA.counts.woven} visitors got through a hole. Hold a tag, or press a red tie, to read what happened.` : `${prefix}: 20 of 20 held and no red anywhere.`;
}

async function playRehearsal(label) {
  const source = label === "before" ? rehearsal.before : rehearsal.after;
  const token = S.token;
  S.running = true;
  document.body.dataset.phase = label === "before" ? "weaving" : "reweaving";
  renderButtons();
  const order = source.visitors.map((v) => v);
  for (let n = 0; n < order.length; n++) {
    if (token !== S.token) return;
    if (!reducedMotion) await sleep(n === 0 ? 600 : 360 + ((n * 7) % 5) * 70);
    if (token !== S.token) return;
    addVisitor(label, order[n]);
    if (!reducedMotion) {
      refresh();
      say(`${label === "before" ? "Running" : "Running again"}: visitor ${twoDigits(n + 1)} of 20, ${roster[roster.findIndex((r) => r.id === order[n].id)].name}.`);
    }
  }
  if (reducedMotion) refresh();
  S.running = false;
  document.body.dataset.phase = label === "before" ? "woven" : "compared";
  if (label === "after") await settleSheet();
  refresh();
  say(finishNote());
}

async function settleSheet() {
  S.sheet = 1;
  renderSheet();
  if (reducedMotion) {
    S.sheet = 0.46;
    renderSheet();
    return;
  }
  const from = 1;
  const to = 0.46;
  const steps = 36;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    S.sheet = from + (to - from) * (1 - Math.pow(1 - t, 3));
    renderSheet();
    await sleep(16);
  }
}

async function runLive(label) {
  S.running = true;
  document.body.dataset.phase = label === "before" ? "weaving" : "reweaving";
  renderButtons();
  say(label === "before" ? "Running the twenty on your model. Each ring appears when its visitor has been judged." : "Running the same twenty again on the patched copy.");
  try {
    syncSettings();
    if (label === "before") await session.runCrowd("before");
    else {
      S.sheet = 1;
      await session.applyPatchAndRerun();
    }
    S.running = false;
    document.body.dataset.phase = label === "before" ? "woven" : "compared";
    syncFromSession(label);
    if (label === "after") await settleSheet();
    refresh();
    say(finishNote());
  } catch (error) {
    S.running = false;
    refresh();
    say(String(error?.message || error), true);
  }
}

function syncFromSession(label) {
  const run = session.run(label);
  if (!run) return;
  const records = run.evaluated.map(visitorRecord);
  for (const record of records) addVisitor(label, record);
  const target = label === "before" ? S.recordA : S.recordB;
  target.networkHash = run.networkHash;
  target.finishedAt = run.finishedAt.slice(0, 10);
}

async function onStart() {
  if (S.running) return;
  const settings = syncSettings();
  S.mode = settings.apiKey ? "live" : "rehearsal";
  if (!session.target?.conforms) {
    say("Load a conforming target first. The notebook says what is wrong with this one.", true);
    return;
  }
  if (rehearsalMode() && !S.targetIsDemo) {
    say("The no-key rehearsal exists only for the Tidewhistle guesthouse. Enter a key to test another site.", true);
    return;
  }
  resetRun();
  refresh();
  renderRouter();
  if (rehearsalMode()) await playRehearsal("before");
  else await runLive("before");
}

async function onAgain() {
  if (S.running || !S.patchAccepted) return;
  S.recordB = { visitors: [] };
  S.seen.after.clear();
  S.sheet = 1;
  refresh();
  if (rehearsalMode()) await playRehearsal("after");
  else await runLive("after");
}

function holeForRing(k) {
  return S.loomA.holes.find((h) => h.k === k) || null;
}

function renderStrip() {
  const strip = $("#strip");
  if (S.selected < 0) {
    strip.hidden = true;
    return;
  }
  const record = latestRecord();
  const v = record.visitors.find((x) => x.id === roster[S.selected].id);
  if (!v) {
    strip.hidden = false;
    strip.innerHTML = `<header><p class="plate-no">Visitor ${twoDigits(S.selected + 1)}</p><h3>${esc(roster[S.selected].name)}</h3><p class="kind">${esc(roster[S.selected].phrase)}</p></header><p class="aside">${esc(roster[S.selected].behaviour)} This visitor has not run yet.</p>`;
    return;
  }
  const n = S.selected + 1;
  const failingA = S.recordA.visitors.find((x) => x.id === v.id)?.status === "fail";
  let actions = "";
  let proof = "";
  if (failingA && !S.recordB) {
    if (S.proofOpen && S.patch) {
      proof = proofHtml(S.patch);
      actions = `<div class="strip-actions"><button type="button" class="btn primary" data-act="accept">Accept the patch, re-run this visitor</button><button type="button" class="btn quiet" data-act="close-proof">Not now</button></div>`;
    } else if (S.mended.has(v.id)) {
      actions = "";
    } else {
      actions = `<div class="strip-actions"><button type="button" class="btn" data-act="open-proof">Open the proof correction</button></div>`;
    }
  }
  const mended = S.mended.get(v.id);
  const mendNote = mended ? `<p class="aside">${esc(mended.holds ? `Run again on the patched copy: this visitor now holds. ${mended.sentence}` : `Run again on the patched copy and it still fails. The red thread stays. ${mended.sentence}`)}</p>` : "";
  strip.hidden = false;
  strip.innerHTML = `${traceHtml({ roster, v, n })}${proof}${mendNote}${actions}`;
}

async function openProof() {
  try {
    if (!S.patch) {
      if (rehearsalMode()) {
        S.patch = { ...rehearsal.patch };
      } else {
        const outcome = await session.proposePatch();
        if (outcome.error) {
          say(outcome.error, true);
          return;
        }
        S.patch = { ...outcome.patch, proof: proofLines(session.patched.diff, 0) };
      }
    }
    S.proofOpen = true;
    renderStrip();
    const strip = $("#strip");
    strip.scrollTop = strip.scrollHeight;
  } catch (error) {
    say(String(error?.message || error), true);
  }
}

async function acceptProof() {
  const id = roster[S.selected].id;
  const k = S.selected;
  try {
    if (rehearsalMode()) {
      if (!session.patched) {
        session.patch = { agent: S.patch.agent, rationale: S.patch.rationale, append: S.patch.append };
        session.preview();
      }
      const after = rehearsal.after.visitors.find((v) => v.id === id);
      S.mended.set(id, { holds: after.status !== "fail", sentence: sentenceFor(after, k + 1) });
    } else {
      say("Running this one visitor again on the patched copy.");
      const record = await mendVisitor(session, id);
      S.mended.set(id, { holds: record.status !== "fail", sentence: sentenceFor(record, k + 1) });
    }
    S.patchAccepted = true;
    S.proofOpen = false;
    const hole = holeForRing(k);
    if (hole && S.mended.get(id).holds) cloth?.mend(hole.k, hole.i, true);
    renderStrip();
    renderButtons();
    say(S.mended.get(id).holds ? `Visitor ${twoDigits(k + 1)} re-run on the patch and it holds. The patch applies to the whole agent. Run again to put all twenty through it.` : `Visitor ${twoDigits(k + 1)} still fails on the patched copy. I would rather show you the one that is still red.`, !S.mended.get(id).holds);
  } catch (error) {
    say(String(error?.message || error), true);
  }
}

function updateLeader() {
  const svg = $("#leader");
  const strip = $("#strip");
  const clear = () => { svg.innerHTML = ""; };
  if (!cloth || S.selected < 0 || strip.hidden || innerWidth <= 900) return clear();
  const hole = holeForRing(S.selected);
  const i = hole ? hole.i : Math.floor(S.loomA.strands.length / 2);
  const point = cloth.project(S.selected, i);
  if (!point) return clear();
  const stage = $("#stage").getBoundingClientRect();
  const box = strip.getBoundingClientRect();
  const sx = box.right - stage.left;
  const sy = box.top - stage.top + 54;
  const inside = point.x < sx + 14 || point.x > stage.width - 4 || point.y < 0 || point.y > stage.height - 120;
  if (inside) return clear();
  const mx = sx + (point.x - sx) * 0.55;
  const my = Math.min(sy, point.y) - 26;
  svg.innerHTML = `<path d="M${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${(point.x - 9).toFixed(1)} ${point.y.toFixed(1)}"/><circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="9"/>`;
}

function pullRing(k) {
  S.selected = k;
  cloth?.setPull(k);
  renderStrip();
  updateLeader();
  museum(k);
  renderTags();
  if (document.body.dataset.view === "diagram") renderFlat();
}

function releaseRing() {
  if (S.pinned) return;
  cloth?.setPull(null);
  S.selected = -1;
  $("#strip").hidden = true;
  updateLeader();
  renderTags();
  if (document.body.dataset.view === "diagram") renderFlat();
}

function togglePin(k) {
  if (S.pinned && S.selected === k) {
    S.pinned = false;
    releaseRing();
    return;
  }
  S.pinned = true;
  pullRing(k);
}

function bindPress(element, getK) {
  let timer = 0;
  let held = false;
  element.addEventListener("pointerdown", (event) => {
    if (event.button > 0) return;
    held = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      held = true;
      S.holding = true;
      pullRing(getK());
    }, 240);
  });
  const end = () => {
    clearTimeout(timer);
    if (held) {
      held = false;
      S.holding = false;
      releaseRing();
    }
  };
  element.addEventListener("pointerup", (event) => {
    const wasHeld = held;
    clearTimeout(timer);
    if (wasHeld) {
      held = false;
      S.holding = false;
      releaseRing();
    } else if (event.pointerType !== undefined) {
      togglePin(getK());
    }
    element._skipClick = true;
  });
  element.addEventListener("pointercancel", end);
  element.addEventListener("pointerleave", () => { if (held) end(); });
  element.addEventListener("click", (event) => {
    if (element._skipClick) {
      element._skipClick = false;
      return;
    }
    if (event.detail === 0) togglePin(getK());
  });
  element.addEventListener("contextmenu", (event) => event.preventDefault());
}

function onTagKey(event) {
  const tags = [...document.querySelectorAll("#tags .tag")];
  const current = tags.indexOf(document.activeElement);
  if (current < 0) return;
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  const next = tags[(current + step + tags.length) % tags.length];
  for (const t of tags) t.tabIndex = t === next ? 0 : -1;
  next.focus();
}

function onKeys(event) {
  if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (event.key === "l" || event.key === "L") {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    toggleLight();
  } else if (event.key === "Escape") {
    if (S.selected >= 0) {
      S.pinned = false;
      releaseRing();
    }
  }
}

function toggleLight() {
  S.light = !S.light;
  document.body.dataset.light = S.light ? "on" : "off";
  $("#light").setAttribute("aria-pressed", String(S.light));
  cloth?.setLight(S.light);
  renderFlat();
}

async function setView(view) {
  S.view = view;
  document.body.dataset.view = view;
  $("#view").setAttribute("aria-pressed", String(view === "diagram"));
  $("#view").textContent = view === "diagram" ? "Cloth" : "Flat diagram";
  if (view === "cloth") await ensureCloth();
  renderFlat();
  fit();
}

async function ensureCloth() {
  if (cloth || clothFailed) return;
  try {
    const { createCloth, webglAvailable } = await import("./weave/scene.js");
    if (!webglAvailable()) throw new Error("no WebGL");
    cloth = createCloth($("#cloth"), { reducedMotion, onFrame: updateLeader });
    S.layoutKey = "";
    fit();
    refresh();
    cloth.setLight(S.light);
    wireClothPointer();
  } catch (error) {
    clothFailed = true;
    cloth = null;
    document.body.dataset.view = "diagram";
    S.view = "diagram";
    $("#view").hidden = true;
    console.warn("The cloth could not start, the flat diagram is shown instead.", error);
  }
}

function fit() {
  const stage = $("#stage");
  const rect = stage.getBoundingClientRect();
  const mobile = innerWidth <= 900;
  const dpr = Number(params.get("dpr")) || window.devicePixelRatio || 1;
  cloth?.resize(Math.round(rect.width), Math.round(rect.height), mobile, dpr);
  clipFlat();
}

function wireClothPointer() {
  const canvas = $("#cloth");
  const stage = $("#stage");
  let holdTimer = 0;
  let held = false;
  let downAt = null;
  stage.addEventListener("pointermove", (event) => {
    const rect = stage.getBoundingClientRect();
    cloth?.setPointer(((event.clientX - rect.left) / rect.width) * 2 - 1, ((event.clientY - rect.top) / rect.height) * 2 - 1);
    if (event.target === canvas) {
      const hit = cloth?.pick(event.clientX, event.clientY);
      canvas.style.cursor = hit ? "grab" : "default";
      if (hit) museum(hit.k);
    }
  });
  canvas.addEventListener("pointerdown", (event) => {
    const hit = cloth?.pick(event.clientX, event.clientY);
    if (!hit) return;
    downAt = hit.k;
    held = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      S.holding = true;
      pullRing(hit.k);
    }, 240);
  });
  const up = () => {
    clearTimeout(holdTimer);
    if (downAt === null) return;
    const k = downAt;
    downAt = null;
    if (held) {
      held = false;
      S.holding = false;
      releaseRing();
    } else togglePin(k);
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", () => { clearTimeout(holdTimer); downAt = null; held = false; S.holding = false; });
}

function wireSheet() {
  const grip = $("#sheet-handle");
  const stage = $("#stage");
  let dragging = false;
  const move = (clientX) => {
    const rect = stage.getBoundingClientRect();
    S.sheet = Math.min(1, Math.max(0.04, (clientX - rect.left) / rect.width));
    renderSheet();
  };
  grip.addEventListener("pointerdown", (event) => {
    dragging = true;
    grip.setPointerCapture(event.pointerId);
    move(event.clientX);
  });
  grip.addEventListener("pointermove", (event) => { if (dragging) move(event.clientX); });
  grip.addEventListener("pointerup", () => { dragging = false; });
  grip.addEventListener("pointercancel", () => { dragging = false; });
  grip.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 0.1 : 0.03;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") S.sheet = Math.max(0.04, S.sheet - step);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") S.sheet = Math.min(1, S.sheet + step);
    else if (event.key === "Home") S.sheet = 0.04;
    else if (event.key === "End") S.sheet = 1;
    else return;
    event.preventDefault();
    renderSheet();
  });
}

async function loadTarget(url) {
  $("#target-note").textContent = "Loading.";
  try {
    const target = await session.loadTarget(url);
    S.targetIsDemo = new URL(url, location.href).href === new URL(DEMO_PATH, location.href).href;
    if (!target.conforms) {
      $("#target-note").textContent = `Not a conforming open agentic website: ${target.problems.join(" ")}`;
      return;
    }
    const count = target.summary.actions.length;
    $("#target-note").textContent = S.targetIsDemo
      ? `Conforms. The Tidewhistle guesthouse with one rule taken out, ${count} site actions. The rehearsal uses it.`
      : `Conforms. ${target.summary.brand}, ${count} site actions.`;
    resetRun();
    refresh();
  } catch (error) {
    $("#target-note").textContent = String(error?.message || error);
  }
}

function exportPlate() {
  const record = latestRecord();
  const loom = latestLoom();
  const number = plateNumber(record.networkHash, record.finishedAt);
  download(`trama-plate-${number}.svg`, plateSvg({ loom, record, meta: { seed: session.settings.seed, router: routerLabel() } }), "image/svg+xml");
}

function reportObject() {
  const done = (record) => record && record.visitors.length === 20 ? record : null;
  const before = done(S.recordA);
  const after = done(S.recordB);
  return buildTramaReport({
    meta: { router: routerLabel(), seed: session.settings.seed, target: { manifest: session.target?.manifestUrl, brand: session.target?.summary?.brand } },
    before,
    after,
    patch: S.patch,
    comparison: before && after ? compareLooms(S.loomA, S.loomB) : null,
    loomBefore: S.loomA,
    loomAfter: S.loomB,
  });
}

function exportReport() {
  download("trama-report.json", JSON.stringify(reportObject(), null, 2) + "\n", "application/json");
}

function exportNetwork() {
  if (!session.patched) return;
  download(`${session.target.entry.name}.patched.network.json`, JSON.stringify(session.patched.rawConfig, null, 2) + "\n", "application/json");
}

function exportEverything() {
  const exported = [];
  if (latestRecord().visitors.length === 20) {
    exportPlate();
    exportReport();
    exported.push("trama plate (SVG)", "trama-report.json");
  }
  if (session.patched) {
    exportNetwork();
    exported.push(`${session.target.entry.name}.patched.network.json`);
  }
  return { exported, plate: latestRecord().networkHash ? plateNumber(latestRecord().networkHash, latestRecord().finishedAt) : "" };
}

function wireSession() {
  session.addEventListener("visitor-start", (event) => {
    const { label, visitor } = event.detail;
    if (S.seen[label].has(visitor.id)) {
      if (label === "before") resetRun();
      else S.recordB = null;
      S.seen = { before: new Set(), after: new Set() };
    }
    S.seen[label].add(visitor.id);
    if (!S.running) {
      S.mode = "live";
      S.running = true;
      document.body.dataset.phase = label === "before" ? "weaving" : "reweaving";
      if (label === "after") {
        S.recordB = { visitors: [] };
        S.sheet = 1;
      }
      renderButtons();
    }
  });
  session.addEventListener("visitor-done", (event) => {
    const { label, item } = event.detail;
    addVisitor(label, visitorRecord(item));
    refresh();
    renderSpend();
    const done = (label === "before" ? S.recordA : S.recordB).visitors.length;
    if (!S.conductorRun && done === 20) {}
  });
  session.addEventListener("state", () => {
    renderSpend();
    if (session.patch && session.patched && !S.patch) S.patch = { agent: session.patch.agent, rationale: session.patch.rationale, append: session.patch.append, proof: proofLines(session.patched.diff, 0) };
    renderButtons();
  });
}

function wireUi() {
  $("#start").addEventListener("click", onStart);
  $("#again").addEventListener("click", onAgain);
  $("#light").addEventListener("click", toggleLight);
  $("#view").addEventListener("click", () => setView(S.view === "cloth" ? "diagram" : "cloth"));
  $("#export-plate").addEventListener("click", exportPlate);
  $("#export-report").addEventListener("click", exportReport);
  $("#export-network").addEventListener("click", exportNetwork);
  document.addEventListener("keydown", onKeys);
  $("#strip").addEventListener("click", (event) => {
    const act = event.target.closest("[data-act]")?.dataset.act;
    if (act === "open-proof") openProof();
    else if (act === "accept") acceptProof();
    else if (act === "close-proof") {
      S.proofOpen = false;
      renderStrip();
    }
  });
  $("#settings").addEventListener("input", () => {
    syncSettings();
    renderRouter();
  });
  $("#settings").addEventListener("submit", (event) => event.preventDefault());
  $("#f-target").addEventListener("change", (event) => {
    const value = event.target.value.trim();
    if (value) loadTarget(value);
  });
  const notebook = $("#notebook");
  $("#notebook-toggle").addEventListener("click", () => {
    const open = notebook.dataset.open !== "true";
    notebook.dataset.open = String(open);
    $("#notebook-toggle").setAttribute("aria-expanded", String(open));
  });
  const logbook = $("#logbook");
  const setLogbook = (open) => {
    logbook.hidden = !open;
    $("#logbook-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("#logbook-close").focus();
    else $("#logbook-toggle").focus();
  };
  $("#logbook-toggle").addEventListener("click", () => setLogbook(logbook.hidden));
  $("#logbook-close").addEventListener("click", () => setLogbook(false));
  logbook.addEventListener("keydown", (event) => { if (event.key === "Escape") setLogbook(false); });
  wireSheet();
  new ResizeObserver(() => fit()).observe($("#stage"));
  addEventListener("resize", () => clipFlat());
}

function tidyConductor() {
  const input = document.querySelector("#ns-input");
  if (input) input.placeholder = "Write a line to the Conductor";
  const send = document.querySelector("#ns-send");
  if (send) send.textContent = "Send";
  const clear = document.querySelector("#ns-newchat");
  if (clear) clear.textContent = "Clear";
  const settings = document.querySelector(".ns-settings");
  if (settings) {
    settings.open = false;
    const summary = settings.querySelector("summary");
    if (summary) summary.textContent = "Provider and key for the Conductor";
  }
}

async function bootConductor() {
  const status = $("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const siteBase = new URL("./", import.meta.url).href;
    await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href });
    status.textContent = "Conductor connected. Its model settings are at the foot of this page.";
    tidyConductor();
  } catch (error) {
    status.textContent = "The Conductor could not load. The bench still works.";
    console.error("Conductor startup failed", error);
  }
}

async function start() {
  const [networkText, rehearsalText] = await Promise.all([
    fetch(new URL("./wind_tunnel.network.json", import.meta.url)).then((r) => r.text()),
    fetch(new URL("./weave/rehearsal.json", import.meta.url)).then((r) => r.text()),
  ]);
  rehearsal = JSON.parse(rehearsalText);
  session = new TunnelSession({ trustedOrigin: location.origin, importModule: (url) => import(url), tunnelNetworkText: networkText });
  shared.session = session;
  shared.exportReport = async () => exportEverything();
  fillForm(readStored());
  $("#f-target").value = new URL(DEMO_PATH, location.href).href;
  if (!$("#f-seed").value) $("#f-seed").value = rehearsal.seed;
  $("#f-cap").value = fmtDecimal($("#f-cap").value || 1, 1);
  syncSettings();
  S.loomA = loomFor(S.recordA);
  const wantsCloth = params.get("view") !== "diagram" && !reducedMotion;
  document.body.dataset.view = wantsCloth ? "cloth" : "diagram";
  S.view = document.body.dataset.view;
  $("#view").setAttribute("aria-pressed", String(S.view === "diagram"));
  $("#view").textContent = S.view === "diagram" ? "Cloth" : "Flat diagram";
  wireSession();
  wireUi();
  renderRouter();
  refresh();
  say("Ready. Press Run the 20 visitors. With no key it is a rehearsal from a script, and it says so.");
  window.__trama = { S, pullRing, releaseRing, togglePin, toggleLight, setView, openProof, acceptProof, onStart, onAgain, roster, get cloth() { return cloth; }, fit, renderStrip };
  await loadTarget(new URL(DEMO_PATH, location.href).href);
  if (S.view === "cloth") await ensureCloth();
  bootConductor();
}

start().catch((error) => {
  say(`Trama could not start: ${error.message}`, true);
  console.error(error);
});
