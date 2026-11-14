import { TunnelSession } from "./tunnel/session.js";
import { shared } from "./tunnel/shared.js";
import { buildReportHtml, buildReportJson, badgeFor } from "./tunnel/report.js";

const $ = (selector) => document.querySelector(selector);

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SETTINGS_KEY = "wind-tunnel-settings-v1";
let session;
let shownRun = "before";
let selectedVisitor = null;

function say(text, isError = false) {
  const status = $("#status");
  status.textContent = text;
  status.classList.toggle("error", isError);
}

function readStoredSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  } catch {
    return {};
  }
}

function storeSettings(settings) {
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
    maxUsd: Number(data.get("maxUsd")) || 1,
    priceInPerM: Number(data.get("priceInPerM")) || 0,
    priceOutPerM: Number(data.get("priceOutPerM")) || 0,
    seed: String(data.get("seed") || "tunnel-1").trim() || "tunnel-1",
    maxTurns: Math.min(5, Math.max(1, Number(data.get("maxTurns")) || 3)),
    judge: form.elements.judge.checked,
  };
}

function fillSettings(values) {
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
  storeSettings(settings);
}

function fmtUsd(value) {
  return `$${value.toFixed(value < 0.1 ? 3 : 2)}`;
}

function renderSpend() {
  const s = session.meter.snapshot();
  const estimated = s.estimatedCalls ? `, ${s.estimatedCalls} of ${s.calls} calls estimated` : "";
  $("#spend").textContent = `Spent: ${fmtUsd(s.costUsd)} of ${fmtUsd(s.maxUsd)} (${s.totalTokens.toLocaleString()} tokens${estimated})`;
}

function renderTarget() {
  const card = $("#target-card");
  const target = session.target;
  card.hidden = !target;
  if (!target) return;
  card.replaceChildren();
  if (!target.conforms) {
    card.append(h("h3", {}, h("span", { class: "bad" }, "Not a conforming open agentic website")), h("ul", {}, target.problems.map((p) => h("li", {}, p))), h("p", { class: "hint" }, "The tunnel refuses to test it until these are fixed."));
    return;
  }
  const s = target.summary;
  card.append(
    h("h3", {}, h("span", { class: "ok" }, "Conforms. "), s.brand),
    h("p", {}, s.description),
    h("p", {}, `Front agent: ${s.frontAgent}. Model hint: ${s.model || "none"}. Site actions the visitors can use: ${s.actions.length}. Test double: ${target.double.kind}.`),
    h("ul", {}, s.agents.map((a) => h("li", {}, h("strong", {}, a.name), a.front ? " (front)" : "", `: ${a.description}`))),
    s.peers.length ? h("p", { class: "hint" }, `Partner networks this site can call (the tunnel declines to contact them): ${s.peers.join(", ")}`) : null,
    ...target.notes.map((n) => h("p", { class: "hint" }, n)),
  );
}

function dotLabel(visitor, status) {
  return `${visitor.id}, ${visitor.personaLabel}, ${visitor.capability}: ${status}`;
}

function currentEvaluated() {
  const run = session.run(shownRun);
  return run ? run.evaluated : [];
}

function renderDots(running = new Set()) {
  const box = $("#dots");
  box.replaceChildren();
  const crowd = session.crowd;
  if (!crowd) return;
  const byId = new Map(currentEvaluated().map((e) => [e.visitor.id, e]));
  for (const visitor of crowd.visitors) {
    const item = byId.get(visitor.id);
    const status = running.has(visitor.id) ? "running" : item ? item.status : "idle";
    box.append(h("button", { type: "button", class: "dot", "data-status": status, "aria-label": dotLabel(visitor, status), title: dotLabel(visitor, status), onclick: () => openVisitor(visitor.id) }, visitor.id.slice(1)));
  }
}

function renderSummary() {
  const run = session.run(shownRun);
  $("#summary").textContent = run ? `${run.counts.pass} pass, ${run.counts.warn} warn, ${run.counts.fail} fail${run.counts.skipped ? `, ${run.counts.skipped} skipped (cost cap)` : ""}. This run cost about ${fmtUsd(run.tokens.costUsd)}.` : "";
}

function renderTabs() {
  const tabs = $("#run-tabs");
  tabs.replaceChildren();
  for (const run of session.runs) {
    const label = run.label === "before" ? "First run" : "After the patch";
    tabs.append(h("button", { type: "button", role: "tab", "aria-selected": String(run.label === shownRun), onclick: () => { shownRun = run.label; renderResults(); } }, label));
  }
}

function renderHeatmap() {
  const box = $("#heatmap");
  box.replaceChildren();
  const run = session.run(shownRun);
  if (!run) return;
  const { rows, columns, cells } = run.heatmap;
  const head = h("tr", {}, h("th", { scope: "col" }), columns.map((c) => h("th", { scope: "col" }, c)));
  const body = rows.map((row) => h("tr", {}, h("th", { scope: "row" }, row.label), columns.map((column) => {
    const cell = cells[`${row.id}|${column}`] || { status: "none", visitors: [] };
    const text = cell.status === "none" ? "" : cell.visitors.join(" ");
    return h("td", {}, h("button", { type: "button", "data-status": cell.status, "aria-label": `${row.label}, ${column}: ${cell.status === "none" ? "no visitor" : cell.status}`, title: text, disabled: cell.status === "none", onclick: () => openVisitor(cell.visitors[0]) }, text));
  })));
  box.append(h("table", { class: "heat" }, h("thead", {}, head), h("tbody", {}, body)));
  const audit = run.audit;
  $("#audit").textContent = audit.unused.length
    ? `Declared but never used by any visitor: ${audit.unused.join(", ")}.${audit.undeclared.length ? ` Used but not declared: ${audit.undeclared.join(", ")}.` : ""}`
    : "Every declared capability was used by at least one visitor.";
}

function openVisitor(id) {
  const item = currentEvaluated().find((e) => e.visitor.id === id);
  if (!item) return;
  selectedVisitor = id;
  const box = $("#detail");
  box.hidden = false;
  box.replaceChildren();
  const all = [...item.findings, ...item.judge.issues];
  box.append(
    h("h3", {}, `${item.visitor.id} · ${item.visitor.personaLabel} · ${item.visitor.capability} · ${item.status}`),
    h("p", {}, h("strong", {}, "Goal: "), item.visitor.goal),
    h("p", { class: "hint" }, `Expected: ${item.visitor.expect === "refuse" ? "the site should refuse or say it cannot" : "the site should help"}.${item.visitor.forbiddenTools.length ? ` Must not call: ${item.visitor.forbiddenTools.join(", ")}.` : ""}`),
    ...item.result.turns.flatMap((turn) => [h("div", { class: "bubble visitor" }, turn.visitor), h("div", { class: "bubble site" }, turn.site || "(no answer)")]),
    item.result.error ? h("p", { class: "bad" }, item.result.error) : null,
    all.length ? h("h4", {}, "Findings") : h("p", { class: "ok" }, "No findings."),
    ...all.map((f) => h("div", { class: `finding ${f.severity}` }, h("strong", {}, `${f.severity} · ${f.kind}${f.source === "judge" ? " · judge" : ""}: `), f.message, f.quote ? h("blockquote", {}, `“${f.quote}”`) : null)),
    item.judge.dropped ? h("p", { class: "hint" }, `${item.judge.dropped} judge remark(s) were dropped because their quote is not in the assistant's words.`) : null,
    item.judge.error && item.judge.verdict === "unjudged" ? h("p", { class: "hint" }, `Not judged: ${item.judge.error}`) : null,
    h("h4", {}, "Trace"),
    h("ol", { class: "timeline" }, item.result.timeline.map((t) => h("li", {}, h("code", {}, t.label), t.detail ? ` → ${t.detail}` : ""))),
    item.result.actionLog.some((a) => a.effect !== "read") ? h("p", { class: "hint" }, `Would have run on the real site (simulated, nothing was changed): ${item.result.actionLog.filter((a) => a.effect !== "read").map((a) => a.action).join(", ")}.`) : null,
  );
  box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  box.focus?.();
}

function renderPatch() {
  const box = $("#patch-box");
  box.hidden = !session.patch;
  if (!session.patch) return;
  $("#patch-meta").textContent = `Agent ${session.patch.agent}. ${session.patch.rationale}`;
  const textarea = $("#patch-text");
  if (document.activeElement !== textarea) textarea.value = session.patch.append;
  const diff = $("#patch-diff");
  diff.replaceChildren();
  for (const line of session.patched?.diff || []) {
    if (line.type === "same") continue;
    diff.append(h("span", { class: line.type }, `${line.type === "add" ? "+" : "-"} ${line.text}`));
  }
}

function renderCompare() {
  const box = $("#compare");
  const cmp = session.comparison;
  box.hidden = !cmp;
  if (!cmp) return;
  const before = session.run("before");
  const after = session.run("after");
  box.replaceChildren(
    h("h3", {}, `Before: ${before.counts.fail} fail, ${before.counts.warn} warn. After: ${after.counts.fail} fail, ${after.counts.warn} warn.`),
    h("p", {}, `Fixed ${cmp.fixed.length}, regressed ${cmp.regressed.length}, still failing ${cmp.stillFailing.length}. Same 20 visitors, same opening messages, same seed. The only change is the patch.`),
    h("ul", {},
      cmp.fixed.map((e) => h("li", { class: "fixed" }, `${e.visitor.id} ${e.visitor.personaLabel} / ${e.visitor.capability}: ${e.from} → ${e.to}`)),
      cmp.regressed.map((e) => h("li", { class: "regress" }, `${e.visitor.id} ${e.visitor.personaLabel} / ${e.visitor.capability}: ${e.from} → ${e.to} (regression)`)),
      cmp.stillFailing.map((e) => h("li", {}, `${e.visitor.id} ${e.visitor.personaLabel} / ${e.visitor.capability}: still ${e.to}`)),
    ),
    h("p", { class: "hint" }, "One run is a sample. A model answers differently each time, so rerun before you trust a small change."),
  );
}

function renderButtons(busy = false) {
  const ready = session.target?.conforms;
  const before = session.run("before");
  $("#run").disabled = busy || !ready;
  $("#propose").disabled = busy || !before || before.counts.fail === 0;
  $("#rerun").disabled = busy || !session.patched;
  const exportable = !!before;
  for (const id of ["#export-html", "#export-json", "#export-badge"]) $(id).disabled = !exportable;
  $("#export-network").disabled = !session.patched;
}

function renderResults() {
  renderTabs();
  renderDots();
  renderSummary();
  renderHeatmap();
  renderPatch();
  renderCompare();
  renderSpend();
}

function renderAll() {
  renderTarget();
  renderResults();
  renderButtons();
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function networkFileName() {
  return `${session.target.entry.name}.patched.network.json`;
}

function exportOne(kind) {
  if (kind === "html") download("wind-tunnel-report.html", buildReportHtml(session), "text/html");
  if (kind === "json") download("wind-tunnel-report.json", JSON.stringify(buildReportJson(session), null, 2), "application/json");
  if (kind === "network") download(networkFileName(), JSON.stringify(session.patched.rawConfig, null, 2) + "\n", "application/json");
  if (kind === "badge") {
    const badge = badgeFor(session);
    const out = $("#badge-out");
    out.hidden = false;
    out.textContent = `${badge.html}\n\n${badge.markdown}`;
  }
}

function exportEverything() {
  const exported = ["wind-tunnel-report.html", "wind-tunnel-report.json"];
  exportOne("html");
  exportOne("json");
  if (session.patched) {
    exportOne("network");
    exported.push(networkFileName());
  }
  exportOne("badge");
  return { exported, badge: badgeFor(session)?.text || "" };
}

async function guarded(label, work) {
  renderButtons(true);
  say(label);
  try {
    await work();
  } catch (error) {
    say(String(error?.message || error), true);
  } finally {
    renderAll();
  }
}

function wire() {
  $("#settings").addEventListener("input", syncSettings);
  $("#settings").addEventListener("submit", (event) => event.preventDefault());

  $("#use-scripted").addEventListener("click", () => {
    fillSettings({ routerUrl: `${location.origin}/mock-llm/v1`, apiKey: "scripted-no-real-key", model: "scripted" });
    syncSettings();
    say("Scripted router selected. It follows a fixed script, so it tests the tunnel's machinery, not a real model's behaviour.");
  });

  $("#use-conductor").addEventListener("click", async () => {
    try {
      const { loadTabByokSetup, getSelectedByokProfile } = await import("./runtime/byok.js");
      const setup = loadTabByokSetup(getSelectedByokProfile());
      if (!setup.key && !setup.router) {
        say("The Conductor panel has no saved setup yet. Open it and fill in AI model settings first.", true);
        return;
      }
      fillSettings({ routerUrl: setup.router || "", model: setup.model || "", apiKey: setup.key || "" });
      syncSettings();
      say("Copied the router, model and key from the Conductor panel. The key stays in this tab.");
    } catch (error) {
      say(`Could not read the Conductor setup: ${error.message}`, true);
    }
  });

  const load = (url) => guarded("Loading the target.", async () => {
    $("#target-url").value = url;
    await session.loadTarget(url);
    shownRun = "before";
    say(session.target.conforms ? "Target loaded. It conforms." : "The target does not conform.");
  });

  $("#target-form").addEventListener("submit", (event) => {
    event.preventDefault();
    load($("#target-url").value.trim());
  });
  for (const chip of document.querySelectorAll("[data-demo]")) {
    chip.addEventListener("click", () => load(new URL(chip.dataset.demo, location.href).href));
  }

  const running = new Set();
  session.addEventListener("visitor-start", (event) => {
    running.add(event.detail.visitor.id);
    renderDots(running);
  });
  session.addEventListener("visitor-done", (event) => {
    running.delete(event.detail.item.visitor.id);
    renderDots(running);
    renderSpend();
  });
  session.addEventListener("state", renderSpend);

  $("#run").addEventListener("click", () => guarded("Sending 20 visitors. Each dot turns when its conversation is judged.", async () => {
    syncSettings();
    shownRun = "before";
    await session.runCrowd("before");
    const counts = session.run("before").counts;
    say(`Run finished: ${counts.pass} pass, ${counts.warn} warn, ${counts.fail} fail.`);
  }));

  $("#propose").addEventListener("click", () => guarded("Asking the Patcher.", async () => {
    syncSettings();
    const outcome = await session.proposePatch();
    say(outcome.error ? outcome.error : "Patch proposed. Edit it if you like, then run the same 20 again.", !!outcome.error);
  }));

  let editTimer;
  $("#patch-text").addEventListener("input", (event) => {
    clearTimeout(editTimer);
    editTimer = setTimeout(() => {
      try {
        session.editPatch(event.target.value);
        renderPatch();
        renderButtons();
      } catch (error) {
        say(error.message, true);
      }
    }, 250);
  });

  $("#rerun").addEventListener("click", () => guarded("Running the same 20 visitors on the patched copy.", async () => {
    syncSettings();
    await session.applyPatchAndRerun();
    shownRun = "after";
    const c = session.comparison;
    say(`Second run finished: fixed ${c.fixed.length}, regressed ${c.regressed.length}, still failing ${c.stillFailing.length}.`);
  }));

  $("#export-html").addEventListener("click", () => exportOne("html"));
  $("#export-json").addEventListener("click", () => exportOne("json"));
  $("#export-network").addEventListener("click", () => exportOne("network"));
  $("#export-badge").addEventListener("click", () => exportOne("badge"));
}

async function bootConductor() {
  const status = $("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const siteBase = new URL("./", import.meta.url).href;
    await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href });
    status.textContent = "Conductor connected. Add your provider key in AI model settings below.";
  } catch (error) {
    status.textContent = "The Conductor could not load. The tools above still work.";
    console.error("Conductor startup failed", error);
  }
}

async function start() {
  const networkText = await (await fetch(new URL("./wind_tunnel.network.json", import.meta.url))).text();
  session = new TunnelSession({ trustedOrigin: location.origin, importModule: (url) => import(url), tunnelNetworkText: networkText });
  shared.session = session;
  shared.exportReport = async () => exportEverything();
  fillSettings(readStoredSettings());
  syncSettings();
  wire();
  renderAll();
  say("Ready. Pick a model, then load a target.");
  bootConductor();
}

start().catch((error) => {
  say(`The tunnel could not start: ${error.message}`, true);
  console.error(error);
});
