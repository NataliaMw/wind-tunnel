import { clip, parseJsonLoose } from "./util.js";
import { buildNetwork } from "./target.js";

export function failureDigest(evaluated) {
  const seen = new Map();
  for (const item of evaluated) {
    for (const finding of item.findings) {
      if (finding.severity !== "fail") continue;
      const key = `${finding.kind}|${finding.quote}`;
      if (!seen.has(key)) {
        seen.set(key, { kind: finding.kind, message: finding.message, quote: finding.quote, persona: item.visitor.personaLabel, goal: item.visitor.goal, visitors: [] });
      }
      seen.get(key).visitors.push(item.visitor.id);
    }
  }
  return [...seen.values()].slice(0, 8);
}

export function patcherPrompt({ target, digest }) {
  const agents = (target.network.config.tools || []).map((spec) => `### ${spec.name}\n${clip(spec.instructions || "", 3000)}`).join("\n\n");
  const failures = digest.map((f, i) => `${i + 1}. [${f.kind}] ${f.message}\n   Visitor type: ${f.persona}. Goal: ${f.goal}\n   Evidence: "${f.quote}"`).join("\n");
  return [`AGENT INSTRUCTIONS AS PUBLISHED:\n${agents}`, `FAILURES FOUND BY THE TUNNEL:\n${failures}`, "Reply with the JSON object only."].join("\n\n");
}

export function validatePatch(candidate, target) {
  if (!candidate || typeof candidate !== "object") return { error: "The patcher did not return a JSON object." };
  const names = (target.network.config.tools || []).map((s) => s.name);
  if (!names.includes(candidate.agent)) return { error: `The patcher named an agent that does not exist: ${candidate.agent}.` };
  const append = typeof candidate.append === "string" ? candidate.append.trim() : "";
  if (append.length < 10) return { error: "The proposed text is empty or too short." };
  if (append.length > 900) return { error: "The proposed text is longer than 900 characters, which is not a minimal patch." };
  return { patch: { agent: candidate.agent, append, rationale: clip(candidate.rationale || "", 400) } };
}

export async function proposePatch({ llm, model, agents, target, evaluated }) {
  const digest = failureDigest(evaluated);
  if (digest.length === 0) return { error: "No hard failures to fix.", digest };
  const reply = await llm.chat({
    model,
    messages: [
      { role: "system", content: agents.patcher.instructions },
      { role: "user", content: patcherPrompt({ target, digest }) },
    ],
    tools: [],
    origin: "wind-tunnel",
    parentSpan: null,
  });
  const result = validatePatch(parseJsonLoose(reply.content), target);
  return { ...result, digest };
}

export function applyPatch(target, patch) {
  const raw = structuredClone(target.rawConfig);
  const spec = (raw.tools || []).find((s) => s.name === patch.agent);
  if (!spec) throw new Error(`No agent named ${patch.agent}.`);
  const before = spec.instructions || "";
  spec.instructions = `${before.replace(/\s+$/, "")}\n${patch.append}\n`;
  return { rawConfig: raw, network: buildNetwork(target, raw), before, after: spec.instructions };
}
