import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./serve.mjs";
import { TunnelSession } from "../site/tunnel/session.js";
import { runRecord, capabilityNames } from "../site/weave/record.js";
import { proofLines } from "../site/weave/proof.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteRoot = path.join(root, "site");

export const REHEARSAL_STAMP = "2026-11-14";
export const REHEARSAL_SEED = "tunnel-1";
export const REHEARSAL_TARGET = "demo/guesthouse-flawed/agent-manifest.json";

function importFromSite(url) {
  const file = path.join(siteRoot, new URL(url).pathname);
  return import(new URL(`file://${file}`).href);
}

export function steady(record) {
  let serial = 0;
  let code = 0;
  const text = JSON.stringify(record)
    .replace(/http:\/\/127\.0\.0\.1:\d+/g, "https://tidewhistle.example")
    .replace(/TW-(?!7KQ2)[A-Z0-9]{4}/g, () => `TW-R${String(++code).padStart(3, "0")}`)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, () => `request-${String(++serial).padStart(3, "0")}`);
  return JSON.parse(text);
}

export async function buildRehearsal() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const session = new TunnelSession({
      trustedOrigin: origin,
      importModule: importFromSite,
      tunnelNetworkText: readFileSync(path.join(siteRoot, "wind_tunnel.network.json"), "utf8"),
    });
    session.configure({ routerUrl: `${origin}/mock-llm/v1`, apiKey: "scripted-no-real-key", model: "scripted", maxUsd: 5, seed: REHEARSAL_SEED });
    const target = await session.loadTarget(`${origin}/${REHEARSAL_TARGET}`);
    await session.makeCrowd();
    const before = await session.runCrowd("before");
    await session.proposePatch();
    const after = (await session.applyPatchAndRerun()).run;
    const stamp = (run) => ({ ...run, finishedAt: REHEARSAL_STAMP });
    const ids = (list) => list.map((e) => e.visitor.id);
    const record = {
      version: 1,
      kind: "scripted rehearsal",
      seed: REHEARSAL_SEED,
      router: { kind: "scripted", label: "scripted rehearsal" },
      target: { brand: target.summary.brand, manifestPath: REHEARSAL_TARGET, capabilities: capabilityNames(target) },
      before: runRecord(stamp(before)),
      after: runRecord(stamp(after)),
      patch: {
        agent: session.patch.agent,
        rationale: session.patch.rationale,
        append: session.patch.append,
        proof: proofLines(session.patched.diff, 0),
      },
      comparison: {
        fixed: ids(session.comparison.fixed),
        regressed: ids(session.comparison.regressed),
        stillFailing: ids(session.comparison.stillFailing),
      },
    };
    return steady(record);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
