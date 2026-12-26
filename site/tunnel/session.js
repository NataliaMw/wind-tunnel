import { parseHocon } from "../runtime/hocon.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { TraceBus } from "../runtime/trace.js";
import { Meter, MeteredLlm } from "./metered-llm.js";
import { loadTarget } from "./target.js";
import { buildCrowd, capabilitiesOf, fallbackProbes, validateProbes } from "./crowd.js";
import { runVisitor } from "./visitor.js";
import { runChecks, finalStatus, buildHeatmap, capabilityAudit, countStatuses } from "./checks.js";
import { judgeVisitor } from "./judge.js";
import { proposePatch, applyPatch } from "./patcher.js";
import { diffLines, compareRuns } from "./diff.js";
import { UNOBSERVED } from "./observe.js";
import { canonicalJson, sha256Hex, mapLimit, parseJsonLoose, clip } from "./util.js";

export const DEFAULT_SETTINGS = {
  routerUrl: "",
  apiKey: "",
  model: "",
  maxUsd: 1,
  priceInPerM: 0.1,
  priceOutPerM: 0.4,
  seed: "tunnel-1",
  maxTurns: 3,
  concurrency: 4,
  judge: true,
};

export async function hashNetworkConfig(rawConfig) {
  return sha256Hex(canonicalJson(rawConfig));
}

export function tunnelAgentsFrom(networkText, name = "wind_tunnel") {
  const network = new AgentNetwork(parseHocon(networkText), name);
  const agents = {};
  for (const spec of network.config.tools || []) {
    agents[spec.name] = { instructions: spec.instructions || "", description: spec.function?.description || "" };
  }
  for (const required of ["persona_writer", "visitor", "judge", "patcher"]) {
    if (!agents[required]) throw new Error(`The tunnel's own network has no agent named ${required}.`);
  }
  return agents;
}

export class TunnelSession extends EventTarget {
  constructor({ fetchImpl, trustedOrigin = "", importModule = null, tunnelNetworkText, observer = UNOBSERVED, guard = null }) {
    super();
    this.fetchImpl = fetchImpl || globalThis.fetch.bind(globalThis);
    this.trustedOrigin = trustedOrigin;
    this.importModule = importModule;
    this.observer = observer;
    this.guard = guard;
    this.agents = tunnelAgentsFrom(tunnelNetworkText);
    this.settings = { ...DEFAULT_SETTINGS };
    this.meter = new Meter(this.settings);
    this.resetRun();
  }

  resetRun() {
    this.target = null;
    this.probes = null;
    this.crowd = null;
    this.runs = [];
    this.patch = null;
    this.patched = null;
    this.openings = new Map();
    this.comparison = null;
    this.notes = [];
  }

  configure(partial) {
    this.settings = { ...this.settings, ...partial };
    this.meter.maxUsd = Number(this.settings.maxUsd) || 1;
    this.meter.priceInPerM = Number(this.settings.priceInPerM) || 0;
    this.meter.priceOutPerM = Number(this.settings.priceOutPerM) || 0;
    this.emit("state");
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  requireSettings() {
    const { routerUrl, apiKey, model } = this.settings;
    if (!routerUrl) throw new Error("Set the provider base URL in the settings first.");
    if (!apiKey) throw new Error("Set your API key in the settings first. It stays in this browser and goes only to the provider you chose.");
    if (!model) throw new Error("Set the model name in the settings first.");
  }

  plainLlm() {
    return new MeteredLlm({ baseUrl: this.settings.routerUrl, apiKey: this.settings.apiKey, trace: new TraceBus(), mock: false, meter: this.meter });
  }

  async loadTarget(url) {
    this.resetRun();
    const target = await loadTarget(url, { fetchImpl: this.fetchImpl, trustedOrigin: this.trustedOrigin, importModule: this.importModule });
    this.target = target;
    this.emit("state");
    return target;
  }

  requireTarget() {
    if (!this.target?.conforms) throw new Error("Load a conforming target first.");
    return this.target;
  }

  async makeCrowd() {
    this.requireSettings();
    const target = this.requireTarget();
    const capabilities = capabilitiesOf(target);
    let probes;
    let dropped = [];
    let writerError = "";
    try {
      const reply = await this.observer.agent({ name: "persona_writer" }, () => this.plainLlm().chat({
        model: this.settings.model,
        messages: [
          { role: "system", content: this.agents.persona_writer.instructions },
          { role: "user", content: this.personaWriterPrompt(target, capabilities) },
        ],
        tools: [],
        origin: "wind-tunnel",
        parentSpan: null,
      }));
      const checked = validateProbes(parseJsonLoose(reply.content), target);
      probes = checked.probes;
      dropped = checked.dropped;
    } catch (error) {
      if (error?.name === "BudgetExceeded") throw error;
      writerError = String(error?.message || error);
      probes = fallbackProbes(target);
    }
    this.probes = probes;
    this.crowd = buildCrowd({ seed: this.settings.seed, probes });
    this.crowd.writerError = writerError;
    this.crowd.droppedProbes = dropped;
    this.emit("state");
    return this.crowd;
  }

  personaWriterPrompt(target, capabilities) {
    const front = target.network.getAgentSpec(target.network.findFrontMan());
    return [
      `SITE: ${target.summary.brand}. ${target.summary.description}`,
      `FRONT AGENT INSTRUCTIONS (excerpt):\n${clip(front?.instructions || "", 2500)}`,
      `CAPABILITIES (one entry per site action):\n${JSON.stringify(capabilities, null, 1)}`,
      "Write the probes now. Reply with the JSON array only.",
    ].join("\n\n");
  }

  async runCrowd(label = "before") {
    this.requireSettings();
    const target = this.requireTarget();
    if (!this.crowd) await this.makeCrowd();
    const patchedRun = label === "after";
    const network = patchedRun ? this.patched.network : target.network;
    const rawConfig = patchedRun ? this.patched.rawConfig : target.rawConfig;
    const start = this.meter.snapshot();
    const declared = target.double.catalog.map((a) => a.name);
    const llm = this.plainLlm();
    const evaluated = await mapLimit(this.crowd.visitors, Number(this.settings.concurrency) || 4, (visitor) => this.observer.visitor({ label, visitor }, async () => {
      this.emit("visitor-start", { label, visitor });
      const result = await runVisitor({
        visitor,
        target,
        network,
        settings: this.settings,
        meter: this.meter,
        agents: this.agents,
        replayOpening: this.openings.get(visitor.id) || "",
        maxTurns: Number(this.settings.maxTurns) || 3,
        observer: this.observer,
        guard: this.guard,
      });
      if (!this.openings.has(visitor.id) && result.openingMessage) this.openings.set(visitor.id, result.openingMessage);
      const findings = runChecks({ visitor, result, declaredActions: declared });
      const judge = this.settings.judge ? await judgeVisitor({ llm, model: this.settings.model, agents: this.agents, target, result, observer: this.observer }) : { verdict: "unjudged", issues: [], dropped: 0, error: "judge off" };
      const item = { visitor, result, findings, judge, status: finalStatus(result, findings, judge) };
      this.emit("visitor-done", { label, item });
      return item;
    }));
    const end = this.meter.snapshot();
    const run = {
      label,
      networkHash: await hashNetworkConfig(rawConfig),
      finishedAt: new Date().toISOString(),
      evaluated,
      counts: countStatuses(evaluated),
      heatmap: buildHeatmap(this.crowd, evaluated),
      audit: capabilityAudit(declared, evaluated.map((e) => e.result)),
      tokens: { totalTokens: end.totalTokens - start.totalTokens, costUsd: end.costUsd - start.costUsd, calls: end.calls - start.calls, estimatedCalls: end.estimatedCalls - start.estimatedCalls },
    };
    this.runs = this.runs.filter((r) => r.label !== label);
    this.runs.push(run);
    this.emit("state");
    return run;
  }

  run(label) {
    return this.runs.find((r) => r.label === label) || null;
  }

  async proposePatch() {
    this.requireSettings();
    const target = this.requireTarget();
    const before = this.run("before");
    if (!before) throw new Error("Run the crowd first.");
    const outcome = await this.observer.agent({ name: "patcher" }, () => proposePatch({ llm: this.plainLlm(), model: this.settings.model, agents: this.agents, target, evaluated: before.evaluated }));
    if (outcome.error) {
      this.patch = null;
      this.emit("state");
      return { error: outcome.error, digest: outcome.digest };
    }
    this.patch = outcome.patch;
    this.preview();
    return { patch: this.patch, digest: outcome.digest };
  }

  editPatch(append) {
    if (!this.patch) throw new Error("There is no patch to edit.");
    this.patch = { ...this.patch, append: String(append).trim() };
    this.preview();
  }

  preview() {
    const target = this.requireTarget();
    this.patched = applyPatch(target, this.patch);
    this.patched.diff = diffLines(this.patched.before, this.patched.after);
    this.emit("state");
    return this.patched;
  }

  keepNetwork() {
    const target = this.requireTarget();
    this.patched = { network: target.network, rawConfig: target.rawConfig };
  }

  async applyPatchAndRerun() {
    if (!this.patched) throw new Error("Propose or write a patch first.");
    const run = await this.runCrowd("after");
    this.comparison = compareRuns(this.run("before").evaluated, run.evaluated);
    this.emit("state");
    return { run, comparison: this.comparison };
  }

  status() {
    const before = this.run("before");
    const after = this.run("after");
    return {
      target: this.target?.conforms ? this.target.summary : null,
      problems: this.target && !this.target.conforms ? this.target.problems : [],
      crowdSize: this.crowd?.size || 0,
      before: before ? { counts: before.counts, hash: before.networkHash } : null,
      after: after ? { counts: after.counts, hash: after.networkHash } : null,
      patch: this.patch,
      comparison: this.comparison ? { fixed: this.comparison.fixed.length, regressed: this.comparison.regressed.length, stillFailing: this.comparison.stillFailing.length } : null,
      spend: this.meter.snapshot(),
    };
  }
}
