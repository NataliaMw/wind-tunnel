import { shared } from "./tunnel/shared.js";
import { clip } from "./tunnel/util.js";

function session() {
  if (!shared.session) throw new Error("The tunnel page has not finished loading.");
  return shared.session;
}

function findingsOf(run, limit = 12) {
  const out = [];
  for (const item of run.evaluated) {
    if (item.status !== "fail" && item.status !== "warn" && !item.findings.some((f) => f.severity === "error")) continue;
    const all = [...item.findings, ...item.judge.issues];
    out.push({
      visitor: item.visitor.id,
      persona: item.visitor.personaLabel,
      capability: item.visitor.capability,
      status: item.status,
      findings: all.slice(0, 3).map((f) => ({ kind: f.kind, quote: clip(f.quote || f.message, 160) })),
    });
  }
  return out.slice(0, limit);
}

function runSummary(run) {
  return { counts: run.counts, networkSha256: run.networkHash.slice(0, 12), costUsd: Number(run.tokens.costUsd.toFixed(4)), problems: findingsOf(run) };
}

function emptyInput() {
  return { type: "object", properties: {}, additionalProperties: false };
}

export function registerActions(actions) {
  actions.register({
    name: "load_target",
    description: "Fetch a target site's agent-manifest.json and network file, validate them and summarize its agents and actions. The address may be the manifest URL or the site folder. It contacts that site, so the page asks first.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["manifestUrl"],
      properties: { manifestUrl: { type: "string", minLength: 8, maxLength: 500, description: "Address of the target's agent-manifest.json." } },
    },
    execute: async ({ manifestUrl }) => {
      const target = await session().loadTarget(manifestUrl);
      if (!target.conforms) return { conforms: false, problems: target.problems };
      return { conforms: true, summary: target.summary, notes: target.notes, actionDouble: target.double.kind };
    },
  });

  actions.register({
    name: "get_status",
    description: "Read the current state: the loaded target, crowd size, run counts, the pending patch and the spend so far.",
    effect: "read",
    inputSchema: emptyInput(),
    execute: async () => session().status(),
  });

  actions.register({
    name: "run_crowd",
    description: "Send the 20 synthetic visitors at the loaded target and judge each conversation. Spends the owner's tokens up to their cost cap.",
    effect: "irreversible",
    inputSchema: emptyInput(),
    execute: async () => runSummary(await session().runCrowd("before")),
  });

  actions.register({
    name: "propose_patch",
    description: "Ask the Patcher for the smallest change to one agent's instructions that closes the hard failures of the first run.",
    effect: "write",
    inputSchema: emptyInput(),
    execute: async () => {
      const outcome = await session().proposePatch();
      if (outcome.error) return { ok: false, reason: outcome.error };
      return { ok: true, agent: outcome.patch.agent, append: outcome.patch.append, rationale: outcome.patch.rationale };
    },
  });

  actions.register({
    name: "apply_patch_and_rerun",
    description: "Apply the pending patch to an in-memory copy of the target's network and run the same 20 visitors again. Spends the owner's tokens.",
    effect: "irreversible",
    inputSchema: emptyInput(),
    execute: async () => {
      const { run, comparison } = await session().applyPatchAndRerun();
      return {
        ...runSummary(run),
        fixed: comparison.fixed.map((e) => e.visitor.id),
        regressed: comparison.regressed.map((e) => e.visitor.id),
        stillFailing: comparison.stillFailing.map((e) => e.visitor.id),
      };
    },
  });

  actions.register({
    name: "export_report",
    description: "Download the plate (SVG), the report (JSON) and, once a patch exists, the patched network file.",
    effect: "write",
    inputSchema: emptyInput(),
    execute: async () => {
      if (!shared.exportReport) throw new Error("Export is not available on this page.");
      return shared.exportReport();
    },
  });
}
