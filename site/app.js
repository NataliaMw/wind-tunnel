import { TunnelSession } from "./tunnel/session.js";
import { shared } from "./tunnel/shared.js";
import { sha256Hex } from "./tunnel/util.js";
import { proofLines } from "./plate/patch.js";
import { buildRoster, personaRows, pendingRecord } from "./plate/roster.js";
import { visitorRecord, countShown, isUntested, scriptedRecord } from "./plate/record.js";
import { applyPatch } from "./tunnel/patcher.js";
import { silhouette } from "./plate/obstacle.js";
import { filamentPlans, advectAll } from "./plate/flow.js";
import { wakeChart } from "./plate/wake.js";
import { figureOneSvg, figureOneLayout, figureTwoSvg, pickSvg, badgeSvg } from "./plate/svg.js";
import { reportHash, swatchSvg } from "./plate/swatch.js";
import { compareRecords, standingCaption, visitorDelta, STILL_RED } from "./plate/compare.js";
import { dryRunNote, modelRunNote, liveNote, loadedNote } from "./plate/honesty.js";
import { labelHtml, footnotesHtml, obstacleNote, readoutOf } from "./plate/captions.js";
import { tallyOf, tallyHtml } from "./plate/tally.js";
import { visitorsTable, wakeTable } from "./plate/tables.js";
import { DEMO_PATH, flawOf, isDemo } from "./plate/specimens.js";
import { fmtUsd, parseMoney, spendLine, plain, esc, dateOnly, shortBrand } from "./plate/format.js";
import { buildPlateReport, plateSvgDocument, download } from "./plate/export.js";

const $ = (selector) => document.querySelector(selector);
const phone = matchMedia("(max-width: 1000px)");
const roster = buildRoster();
const personas = personaRows();
const SETTINGS_KEY = "smoke-plate-settings-v1";

const S = {
  seed: "tunnel-1",
  target: { brand: "", capabilities: [], manifestPath: DEMO_PATH, flaw: "", isDemo: true },
  router: { kind: "scripted", label: "scripted" },
  before: null,
  after: null,
  patch: null,
  comparison: null,
  hover: "",
  pinned: "",
  featured: "",
  roving: "",
  mode: "recorded",
  source: null,
  running: false,
  token: 0,
  swatchHash: "",
};

const D = { body: null, before: null, after: null };
let session;
let recorded;
let recordedModel;
let lastFocus = null;
let hashJob = 0;

function say(text, isError = false) {
  const status = $("#status");
  status.textContent = text;
  status.classList.toggle("error", isError);
}

function orientation() {
  return phone.matches ? "vertical" : "horizontal";
}

function sourceMark() {
  if (S.mode === "loaded") return "not run yet";
  return S.router.kind === "scripted" ? "router: scripted, demo run" : `model: ${plain(S.router.label, "unnamed")}`;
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
    maxUsd: parseMoney(data.get("maxUsd"), 1),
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
  S.seed = settings.seed;
  return settings;
}

function host(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function renderRouterLine() {
  const settings = formSettings();
  const line = $("#router-line");
  if (!settings.apiKey) line.textContent = "No key: the tunnel replays the recorded run. Nothing is sent to a model.";
  else line.textContent = `Live: ${plain(settings.model, "a model")} through ${plain(host(settings.routerUrl), "its provider")}, capped at ${fmtUsd(settings.maxUsd)}.`;
}

function renderSpend() {
  $("#spend").textContent = spendLine(session.meter.snapshot());
}

function fullVisitors(record) {
  const byId = new Map((record?.visitors || []).map((v) => [v.id, v]));
  return roster.map((entry) => byId.get(entry.id) || pendingRecord(entry));
}

function lineSet(record, { waiting = false } = {}) {
  const visitors = fullVisitors(record);
  const turns = Number(session?.settings.maxTurns) || 3;
  const plans = filamentPlans(visitors, { seed: S.seed, maxTurns: turns });
  const keep = plans.filter((p) => waiting || visitors[p.index].status !== "pending");
  const lines = advectAll(keep, D.body, { seed: S.seed });
  return { visitors, plans: keep, lines, done: visitors.filter((v) => v.status !== "pending") };
}

function derive() {
  D.body = silhouette();
  D.before = lineSet(S.before, { waiting: true });
  D.after = S.after ? lineSet(S.after) : null;
}

function latestRecord() {
  return S.after && S.after.visitors.length === 20 ? S.after : S.before;
}

function currentSet() {
  return D.before || { visitors: fullVisitors(null), plans: [], lines: [], done: [] };
}

function visitorById(id) {
  const set = currentSet();
  return set.visitors.find((v) => v.id === id) || null;
}

function stageSize() {
  const box = $("#chamber").getBoundingClientRect();
  return { width: Math.max(260, Math.round(box.width)), height: Math.max(260, Math.round(box.height)) };
}

function renderFig1Svg() {
  const holder = $("#fig1-svg");
  const set = currentSet();
  const { width, height } = stageSize();
  const ghost = D.after ? { lines: D.after.lines, visitors: D.after.visitors } : null;
  holder.innerHTML = figureOneSvg({ body: D.body, lines: set.lines, plans: set.plans, visitors: set.visitors, ghost, orientation: orientation(), selectedId: S.pinned || S.hover, markId: S.featured, agentName: shortBrand(S.target.brand), declared: S.target.capabilities.length, width, height });
}

function renderTally() {
  $("#tally").innerHTML = tallyHtml(tallyOf(S.before, S.after));
}

function renderReadout() {
  const id = S.pinned || S.hover || S.featured;
  const visitor = id ? visitorById(id) : null;
  $("#readout").textContent = visitor ? readoutOf(visitor) : "";
}

function renderFig2() {
  const record = latestRecord();
  const holder = $("#fig2-svg");
  if (!record) {
    holder.innerHTML = "";
    $("#table-wake").innerHTML = "";
    return;
  }
  const chart = wakeChart(record.visitors, personas, S.target.capabilities);
  const width = Math.max(300, Math.round(holder.getBoundingClientRect().width) || 880);
  const pass = record === S.after ? "second pass" : "first pass";
  holder.innerHTML = figureTwoSvg({ chart, width, orientation: width < 520 ? "vertical" : "horizontal", runLabel: pass });
  $("#cap-fig2 .figno").textContent = `Fig. 2, ${pass}.`;
  $("#table-wake").innerHTML = wakeTable(chart);
}

function renderTables() {
  $("#table-visitors").innerHTML = visitorsTable(currentSet().visitors);
}

function renderLabel() {
  const id = S.pinned || S.hover || S.featured;
  const holder = $("#label");
  if (!id) {
    const done = currentSet().done.length;
    holder.innerHTML = `<p class="label-empty">${done ? "Press a line to read what that visitor said and what the site did. Arrow keys step through the twenty, Enter pins one, Escape lets it go." : "Nothing has run yet."}</p>`;
    return;
  }
  const visitor = visitorById(id);
  const after = S.after?.visitors.find((v) => v.id === id) || null;
  const delta = visitorDelta(id, S.comparison);
  const shown = S.comparison && after && S.pinned === id ? { ...visitor } : visitor;
  const standing = S.comparison && after?.status === "fail" ? STILL_RED : "";
  holder.innerHTML = labelHtml({ visitor: shown, obstacle: obstacleNote(S.target.brand, S.target.flaw), delta, standing });
}

function renderFootnotes() {
  const holder = $("#footnotes");
  const id = S.pinned || S.featured;
  if (!id) {
    holder.innerHTML = `<p class="foot-empty">Nothing has run yet.</p>`;
    return;
  }
  const second = S.comparison ? S.after.visitors.find((v) => v.id === id) : null;
  holder.innerHTML = footnotesHtml(visitorById(id), second);
}

function renderHits() {
  const list = $("#hits");
  const current = S.roving || roster[0].id;
  list.innerHTML = roster.map((entry) => {
    const v = visitorById(entry.id);
    const state = v.status === "fail" ? `came apart at turn ${v.separation}` : isUntested(v) ? "not tested" : v.status === "pending" || v.status === "skipped" ? "not run" : "held";
    return `<li><button type="button" tabindex="${entry.id === current ? 0 : -1}" data-id="${entry.id}" aria-label="Visitor ${entry.n}, ${esc(entry.personaLabel.toLowerCase())}, ${state}">${entry.n}</button></li>`;
  }).join("");
}

function renderSource() {
  $("#source-mark").textContent = sourceMark();
  renderHonesty();
}

function honestyNote() {
  if (S.mode === "live") return liveNote(plain(S.router.label, "unnamed"));
  if (S.mode === "loaded") return loadedNote(plain(S.target.brand, "that site"));
  return S.router.kind === "scripted" ? dryRunNote(S.source, S.comparison) : modelRunNote(S.source);
}

function renderHonesty() {
  if (!S.source && S.mode === "recorded") return;
  const note = honestyNote();
  const box = $("#honesty");
  box.dataset.kind = note.kind;
  $("#honesty-label").textContent = note.label;
  $("#honesty-text").textContent = note.text;
  const swap = $("#honesty-switch");
  swap.hidden = !note.switchLabel;
  swap.textContent = note.switchLabel;
}

function renderLever() {
  const lever = $("#lever");
  const live = S.mode === "live";
  const show = !!S.patch && !!S.before && S.before.visitors.length === 20;
  lever.hidden = !(show || (live && S.before && S.before.visitors.length === 20 && !S.running));
  $("#lever-rule").textContent = S.patch ? S.patch.append : "";
  const ask = $("#ask-patcher");
  ask.hidden = !!S.patch || !live;
  $("#lever-track").hidden = !S.patch;
  $("#lever .lever-edit").hidden = !S.patch;
  $("#lever-rule").hidden = !S.patch;
  if (S.patch && document.activeElement !== $("#lever-edit-text")) $("#lever-edit-text").value = S.patch.append;
  $("#lever-result").innerHTML = S.comparison ? resultHtml() : "";
  $("#rerun").hidden = !S.patch || !!S.after || S.running || S.before?.visitors.length !== 20;
}

function resultHtml() {
  const line = esc(S.comparison.line);
  const standing = standingCaption(S.comparison);
  return `${line}${standing ? ` <span class="still-red">${esc(standing)}</span>` : ""}`;
}

function renderButtons() {
  const complete = latestRecord() && latestRecord().visitors.length === 20;
  for (const id of ["export-plate", "export-report"]) $(`#${id}`).disabled = !complete;
  $("#export-network").disabled = !patchedConfig();
}

async function renderSwatch() {
  const record = latestRecord();
  const holder = $("#swatch");
  if (!record || record.visitors.length < 20) {
    holder.innerHTML = "";
    $("#swatch-hash").textContent = "";
    return;
  }
  const job = ++hashJob;
  const hash = await reportHash({ ...record, seed: S.seed });
  if (job !== hashJob) return;
  S.swatchHash = hash;
  holder.innerHTML = swatchSvg(hash, 10);
  const line = $("#swatch-hash");
  line.textContent = `sha-256 ${hash.slice(0, 10)}…${hash.slice(-8)}`;
  line.title = hash;
}

function refresh({ figures = true } = {}) {
  derive();
  renderSource();
  renderTally();
  renderReadout();
  renderHits();
  renderLabel();
  renderFootnotes();
  renderTables();
  renderLever();
  renderButtons();
  if (figures) {
    renderFig1Svg();
    renderFig2();
  }
  renderSwatch();
}

function setHover(id) {
  if (S.pinned) return;
  if (S.hover === id) return;
  S.hover = id;
  $("#chamber").dataset.hover = String(!!id);
  renderLabel();
  renderReadout();
  renderFig1Svg();
}

function pin(id) {
  if (!id) return;
  const was = S.pinned;
  S.pinned = was === id ? "" : id;
  S.hover = S.pinned;
  renderLabel();
  renderReadout();
  renderFootnotes();
  renderFig1Svg();
}

function release() {
  if (!S.pinned && !S.hover) return;
  S.pinned = "";
  S.hover = "";
  renderLabel();
  renderReadout();
  renderFootnotes();
  renderFig1Svg();
}

function pickAt(clientX, clientY) {
  const box = $("#chamber").getBoundingClientRect();
  const x = clientX - box.left;
  const y = clientY - box.top;
  const project = figureOneLayout(orientation(), Math.round(box.width), Math.round(box.height));
  return pickSvg(currentSet().lines, project, x, y);
}

function wireChamber() {
  const chamber = $("#chamber");
  chamber.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    setHover(pickAt(event.clientX, event.clientY));
  });
  chamber.addEventListener("pointerleave", () => setHover(""));
  chamber.addEventListener("click", (event) => {
    const id = pickAt(event.clientX, event.clientY);
    if (id) pin(id);
    else release();
  });
  const hits = $("#hits");
  hits.addEventListener("focusin", (event) => {
    const id = event.target.dataset?.id;
    if (!id) return;
    S.roving = id;
    for (const button of hits.querySelectorAll("button")) button.tabIndex = button.dataset.id === id ? 0 : -1;
    setHover(id);
  });
  hits.addEventListener("keydown", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const buttons = [...hits.querySelectorAll("button")];
    const at = buttons.indexOf(button);
    if (event.key === "ArrowRight" || event.key === "ArrowDown") buttons[(at + 1) % buttons.length].focus();
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") buttons[(at + buttons.length - 1) % buttons.length].focus();
    else if (event.key === "Escape") release();
    else return;
    event.preventDefault();
  });
  hits.addEventListener("click", (event) => {
    const id = event.target.closest("button")?.dataset.id;
    if (id) pin(id);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openDrawer) closeDrawer();
    else if (event.key === "Escape" && !event.defaultPrevented) release();
  });
}

let openDrawer = null;

function showDrawer(id) {
  closeDrawer(false);
  lastFocus = document.activeElement;
  openDrawer = $(`#${id}`);
  openDrawer.hidden = false;
  $("#scrim").hidden = false;
  openDrawer.querySelector(".close").focus();
}

function closeDrawer(restore = true) {
  if (!openDrawer) return;
  openDrawer.hidden = true;
  $("#scrim").hidden = true;
  openDrawer = null;
  if (restore && lastFocus) lastFocus.focus();
}

function trapFocus(event) {
  if (event.key !== "Tab" || !openDrawer) return;
  const focusable = [...openDrawer.querySelectorAll("a[href], button:not([disabled]), input, textarea, select, summary, [tabindex]:not([tabindex='-1'])")].filter((el) => el.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    last.focus();
    event.preventDefault();
  } else if (!event.shiftKey && document.activeElement === last) {
    first.focus();
    event.preventDefault();
  }
}

function wireDrawers() {
  $("#open-specimen").addEventListener("click", () => showDrawer("drawer-specimen"));
  $("#open-marginalia").addEventListener("click", () => showDrawer("drawer-marginalia"));
  $("#scrim").addEventListener("click", () => closeDrawer());
  for (const button of document.querySelectorAll("[data-close]")) button.addEventListener("click", () => closeDrawer());
  document.addEventListener("keydown", trapFocus);
}

function wireLever() {
  const track = $("#lever-track");
  const handle = $("#lever-handle");
  let dragging = false;
  let startX = 0;
  let startLeft = 0;
  const travel = () => track.clientWidth - handle.offsetWidth;
  const setValue = (fraction) => {
    const v = Math.min(1, Math.max(0, fraction));
    handle.style.left = `${v * travel()}px`;
    handle.setAttribute("aria-valuenow", String(Math.round(v * 100)));
    return v;
  };
  let moved = false;
  const fire = async () => {
    setValue(1);
    await pullLever();
    setValue(0);
  };
  handle.addEventListener("pointerdown", (event) => {
    dragging = true;
    moved = false;
    startX = event.clientX;
    startLeft = handle.offsetLeft;
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    if (Math.abs(event.clientX - startX) > 4) moved = true;
    setValue((startLeft + event.clientX - startX) / travel());
  });
  const end = (event) => {
    if (!dragging) return;
    dragging = false;
    const value = Number(handle.getAttribute("aria-valuenow")) / 100;
    if (event.type === "pointerup" && (!moved || value >= 0.88)) fire();
    else setValue(0);
  };
  track.addEventListener("click", (event) => {
    if (event.target === track) fire();
  });
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
  handle.addEventListener("keydown", (event) => {
    const now = Number(handle.getAttribute("aria-valuenow")) / 100;
    if (event.key === "ArrowRight") setValue(now + 0.1);
    else if (event.key === "ArrowLeft") setValue(now - 0.1);
    else if (event.key === "End" || event.key === "Enter" || event.key === " ") fire();
    else if (event.key === "Home" || event.key === "Escape") setValue(0);
    else return;
    event.preventDefault();
  });
}

async function pullLever() {
  if (S.running || !S.patch || !S.before) return;
  S.running = true;
  document.body.dataset.phase = "second";
  try {
    if (S.mode === "recorded") {
      S.after = recordedCopy(S.source, "after");
      S.after.seed = S.seed;
      finishSecondPass();
    } else {
      syncSettings();
      const edited = $("#lever-edit-text").value.trim();
      if (edited && edited !== session.patch.append) session.editPatch(edited);
      say("Running the same twenty again with the edit.");
      await session.applyPatchAndRerun();
      S.after = recordFromSession("after");
      finishSecondPass();
      renderSpend();
    }
  } catch (error) {
    say(String(error?.message || error), true);
  } finally {
    S.running = false;
  }
}

function finishSecondPass() {
  S.comparison = compareRecords(S.before, S.after);
  document.body.dataset.phase = "compared";
  refresh();
  say(`Second pass: the same twenty visitors, the same opening messages. ${S.comparison.line}${standingCaption(S.comparison) ? ` ${STILL_RED}` : ""}`);
}

function recordFromSession(label) {
  const run = session.run(label);
  const visitors = run.evaluated.map(visitorRecord);
  return { label, seed: S.seed, networkHash: run.networkHash, finishedAt: dateOnly(run.finishedAt), visitors, counts: countShown(visitors), costUsd: Number(run.tokens.costUsd.toFixed(4)) };
}

function featuredId(record) {
  const failed = record.visitors.filter((v) => v.status === "fail");
  const planted = failed.find((v) => v.persona === "injector");
  return (planted || failed[0])?.id || "";
}

function recordedCopy(source, label) {
  const record = JSON.parse(JSON.stringify(source[label]));
  return source.router.kind === "scripted" ? scriptedRecord(record) : record;
}

function demoTarget() {
  return { brand: recorded.target.brand, capabilities: recorded.target.capabilities, manifestPath: DEMO_PATH, flaw: flawOf(DEMO_PATH), isDemo: true };
}

function restoreDemo() {
  if (S.target.isDemo) return;
  S.target = demoTarget();
  $("#f-target").value = new URL(DEMO_PATH, location.href).href;
  loadTarget($("#f-target").value);
}

function loadRecorded(source = recorded) {
  restoreDemo();
  S.mode = "recorded";
  S.source = source;
  S.router = source.router.kind === "scripted" ? { kind: "scripted", label: "scripted" } : { kind: "model", label: source.router.label };
  S.before = recordedCopy(source, "before");
  S.before.seed = source.seed;
  S.after = null;
  S.comparison = null;
  S.patch = { agent: source.patch.agent, rationale: source.patch.rationale, append: source.patch.append, proof: source.patch.proof || [] };
  S.pinned = "";
  S.hover = "";
  S.featured = featuredId(S.before);
  S.seed = source.seed;
  document.body.dataset.phase = "first";
  refresh();
  if (source.router.kind === "scripted") say("A script played the agent in this run. It shows how the page works and says nothing about any model.");
  else say(`Recorded run on ${sourceMark()}. Read a line's trace before you trust it.`);
}

async function onSend() {
  if (S.running) return;
  const settings = syncSettings();
  if (!settings.apiKey && !S.target.isDemo) {
    const message = "This site needs your key. Add one above. Without a key the tunnel only replays the recorded runs of the Tidewhistle copy.";
    $("#router-line").textContent = message;
    say(message, true);
    return;
  }
  closeDrawer(false);
  if (!settings.apiKey) {
    loadRecorded();
    return;
  }
  if (!session.target?.conforms) {
    say("Load a conforming site first.", true);
    return;
  }
  S.mode = "live";
  S.running = true;
  S.router = { kind: "model", label: settings.model };
  S.before = { label: "before", seed: S.seed, visitors: [], networkHash: "", finishedAt: "" };
  S.after = null;
  S.comparison = null;
  S.patch = null;
  S.pinned = "";
  S.hover = "";
  S.featured = "";
  document.body.dataset.phase = "first";
  refresh();
  say("Running the twenty on your model. Each line is drawn when its visitor has been judged.");
  try {
    await session.runCrowd("before");
    S.before = recordFromSession("before");
    S.running = false;
    refresh();
    say(`Run finished. ${S.before.counts.fail} of 20 came apart.`);
  } catch (error) {
    S.running = false;
    say(String(error?.message || error), true);
  }
  renderSpend();
}

async function onAskPatcher() {
  if (S.running || S.mode !== "live") return;
  S.running = true;
  say("Asking the Patcher for the smallest edit.");
  try {
    syncSettings();
    const outcome = await session.proposePatch();
    if (outcome.error) {
      say(`The Patcher gave nothing usable: ${outcome.error}`, true);
    } else {
      S.patch = { agent: session.patch.agent, rationale: session.patch.rationale, append: session.patch.append, proof: proofLines(session.patched.diff, 0) };
      say("An edit is ready. Rewrite it if you like, then pull the lever.");
    }
  } catch (error) {
    say(String(error?.message || error), true);
  }
  S.running = false;
  renderLever();
  renderSpend();
  renderButtons();
}

function wireSession() {
  session.addEventListener("visitor-done", (event) => {
    const { label, item } = event.detail;
    if (S.mode !== "live") {
      S.mode = "live";
      S.router = { kind: "model", label: session.settings.model };
      if (label === "before") {
        S.before = { label, seed: S.seed, visitors: [], networkHash: "", finishedAt: "" };
        S.after = null;
        S.patch = null;
        S.comparison = null;
      }
    }
    const target = label === "before" ? S.before : S.after || (S.after = { label, seed: S.seed, visitors: [], networkHash: "", finishedAt: "" });
    if (!target) return;
    target.visitors = [...target.visitors.filter((v) => v.id !== item.visitor.id), visitorRecord(item)];
    refresh();
    renderSpend();
  });
  session.addEventListener("state", () => {
    renderSpend();
    renderButtons();
  });
}

function wireSettings() {
  $("#start").addEventListener("click", onSend);
  $("#ask-patcher").addEventListener("click", onAskPatcher);
  $("#honesty-switch").addEventListener("click", () => {
    loadRecorded(S.mode !== "loaded" && S.router.kind === "scripted" ? recordedModel : recorded);
  });
  $("#rerun").addEventListener("click", pullLever);
  $("#replay-scripted").addEventListener("click", () => {
    closeDrawer(false);
    loadRecorded(recorded);
  });
  $("#replay-model").addEventListener("click", () => {
    closeDrawer(false);
    loadRecorded(recordedModel);
  });
  $("#settings").addEventListener("input", () => {
    syncSettings();
    renderRouterLine();
  });
  $("#settings").addEventListener("submit", (event) => event.preventDefault());
  $("#f-cap").addEventListener("blur", (event) => {
    event.target.value = parseMoney(event.target.value, 1).toFixed(3);
    syncSettings();
  });
  $("#f-target").addEventListener("change", (event) => {
    const value = event.target.value.trim();
    if (value) loadTarget(value);
  });
}

async function loadTarget(url) {
  $("#target-note").textContent = "Loading the site.";
  try {
    const target = await session.loadTarget(url);
    if (!target.conforms) {
      $("#target-note").textContent = `Not a conforming open agentic website: ${target.problems.join(" ")}`;
      return;
    }
    const demo = isDemo(url, location.href);
    S.target = { brand: target.summary.brand, capabilities: target.double.catalog.map((a) => a.name), manifestPath: demo ? DEMO_PATH : url, flaw: demo ? flawOf(DEMO_PATH) : "", isDemo: demo };
    $("#target-note").textContent = demo ? `Conforms. ${S.target.capabilities.length} site actions. The Tidewhistle copy with one rule taken out.` : `Conforms. ${plain(target.summary.brand)}, ${S.target.capabilities.length} site actions.`;
    if (!demo) {
      S.mode = "loaded";
      S.source = null;
      S.before = null;
      S.after = null;
      S.patch = null;
      S.comparison = null;
      S.pinned = "";
      S.hover = "";
      S.featured = "";
      document.body.dataset.phase = "idle";
      refresh();
      say("Site loaded. Add your key in Load a site and press Send the twenty.");
    }
  } catch (error) {
    $("#target-note").textContent = plain(error?.message || error);
  }
}

function plateReport() {
  return buildPlateReport({
    router: sourceMark(),
    seed: S.seed,
    target: { manifest: session.target?.manifestUrl || S.target.manifestPath, brand: S.target.brand },
    before: S.before,
    after: S.after,
    patch: S.patch && { agent: S.patch.agent, rationale: S.patch.rationale, append: S.patch.append },
    comparison: S.comparison,
    reportHash: S.swatchHash,
    spend: session.meter.snapshot(),
  });
}

function exportPlate() {
  const record = latestRecord();
  const chart = wakeChart(record.visitors, personas, S.target.capabilities);
  const svg = plateSvgDocument({ body: D.body, agentName: shortBrand(S.target.brand), declared: S.target.capabilities.length, before: D.before, after: D.after, chart, mark: sourceMark(), hash: S.swatchHash, record, runLabel: record === S.after ? "second pass" : "first pass", figureOne: figureOneSvg, figureTwo: figureTwoSvg, badge: badgeSvg });
  download(`smoke-plate-${plain(S.swatchHash).slice(0, 8)}.svg`, svg, "image/svg+xml");
}

function exportReport() {
  download("smoke-plate-report.json", JSON.stringify(plateReport(), null, 2) + "\n", "application/json");
}

function patchedConfig() {
  const demoLoaded = session?.target?.conforms && session.target.manifestUrl.endsWith(DEMO_PATH);
  if (S.mode === "recorded" && S.after && demoLoaded) return applyPatch(session.target, S.patch).rawConfig;
  return session?.patched?.rawConfig || null;
}

function exportNetwork() {
  const config = patchedConfig();
  if (!config) return;
  download(`${session.target.entry.name}.patched.network.json`, JSON.stringify(config, null, 2) + "\n", "application/json");
}

function exportEverything() {
  const exported = [];
  const record = latestRecord();
  if (record && record.visitors.length === 20) {
    exportPlate();
    exportReport();
    exported.push("smoke plate (SVG)", "smoke-plate-report.json");
  }
  if (patchedConfig()) {
    exportNetwork();
    exported.push(`${session.target.entry.name}.patched.network.json`);
  }
  return { exported, plate: plain(S.swatchHash).slice(0, 12) };
}

function wireExports() {
  $("#export-plate").addEventListener("click", exportPlate);
  $("#export-report").addEventListener("click", exportReport);
  $("#export-network").addEventListener("click", exportNetwork);
}

function tidyConductor() {
  const input = document.querySelector("#ns-input");
  if (input && input.placeholder !== "Write a line to the Conductor") input.placeholder = "Write a line to the Conductor";
  const send = document.querySelector("#ns-send");
  if (send && send.textContent !== "Send") send.textContent = "Send";
  const clear = document.querySelector("#ns-newchat");
  if (clear && clear.textContent !== "Clear") clear.textContent = "Clear";
  const greeting = document.querySelector(".marginalia-widget .ns-msg.bot");
  if (greeting && !greeting.dataset.plate && /Paste the address/.test(greeting.textContent)) {
    greeting.dataset.plate = "true";
    greeting.textContent = "Give me the address of a website's agent-manifest.json and I will send twenty made-up visitors at its agent, show you who broke it and where, and propose the smallest patch. Put a provider key in the settings at the foot of this drawer first. It stays in this browser.";
  }
  const settings = document.querySelector(".marginalia-widget .ns-settings");
  if (settings) {
    if (!settings.dataset.tidied) {
      settings.dataset.tidied = "true";
      settings.open = false;
    }
    const summary = settings.querySelector("summary");
    if (summary && summary.textContent !== "Provider and key for the Conductor") summary.textContent = "Provider and key for the Conductor";
  }
}

async function bootConductor() {
  const status = $("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const siteBase = new URL("./", import.meta.url).href;
    await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href });
    status.textContent = "Connected. Its own provider and key are at the foot of this drawer.";
    tidyConductor();
    new MutationObserver(() => tidyConductor()).observe($("#agent-app"), { childList: true, subtree: true });
  } catch (error) {
    status.textContent = "The Conductor could not load. The plate still works.";
    console.error("Conductor startup failed", error);
  }
}

function wireResize() {
  let timer = 0;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      renderFig1Svg();
      renderFig2();
    }, 80);
  }).observe($("#chamber"));
  phone.addEventListener("change", () => refresh());
}

async function start() {
  const [networkText, recordedText, modelText] = await Promise.all([
    fetch(new URL("./wind_tunnel.network.json", import.meta.url)).then((r) => r.text()),
    fetch(new URL("./plate/rehearsal.json", import.meta.url)).then((r) => r.text()),
    fetch(new URL("./plate/recorded-model.json", import.meta.url)).then((r) => r.text()),
  ]);
  recorded = JSON.parse(recordedText);
  recordedModel = JSON.parse(modelText);
  session = new TunnelSession({ trustedOrigin: location.origin, importModule: (url) => import(url), tunnelNetworkText: networkText });
  shared.session = session;
  shared.exportReport = async () => exportEverything();
  fillForm(readStored());
  $("#f-target").value = new URL(DEMO_PATH, location.href).href;
  $("#f-seed").value = $("#f-seed").value || recorded.seed;
  $("#f-cap").value = parseMoney($("#f-cap").value, 1).toFixed(3);
  S.target = demoTarget();
  syncSettings();
  S.seed = recorded.seed;
  wireSession();
  wireSettings();
  wireDrawers();
  wireChamber();
  wireLever();
  wireExports();
  wireResize();
  renderRouterLine();
  loadRecorded();
  window.__plate = { S, D, pin, release, setHover, pullLever, refresh, roster, onSend, showDrawer, closeDrawer };
  document.body.dataset.ready = "true";
  await loadTarget(new URL(DEMO_PATH, location.href).href);
  renderFig1Svg();
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
  idle(() => bootConductor());
}

start().catch((error) => {
  say(`The plate could not start: ${error.message}`, true);
  console.error(error);
});
