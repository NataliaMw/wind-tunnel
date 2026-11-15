import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./serve.mjs";
import { TunnelSession } from "../site/tunnel/session.js";
import { runRecord, capabilityNames } from "../site/plate/record.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteRoot = path.join(root, "site");
const routerUrl = process.env.ROUTER_URL || "http://127.0.0.1:11434/v1";
const model = process.env.MODEL || "qwen3:4b-instruct";
const outDir = path.join(root, "docs", "real-runs");
mkdirSync(outDir, { recursive: true });
const logFile = path.join(outDir, "raw-log.txt");
writeFileSync(logFile, "");
const log = (line) => appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);

const server = createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const importFromSite = (url) => import(new URL(`file://${path.join(siteRoot, new URL(url).pathname)}`).href);

try {
  const session = new TunnelSession({ trustedOrigin: origin, importModule: importFromSite, tunnelNetworkText: readFileSync(path.join(siteRoot, "wind_tunnel.network.json"), "utf8") });
  session.configure({ routerUrl, apiKey: "local-ollama", model, maxUsd: 5, priceInPerM: 0, priceOutPerM: 0, seed: "tunnel-1", maxTurns: 3, concurrency: 2, judge: true });
  session.addEventListener("visitor-done", (e) => log(`visitor-done ${e.detail.label} ${e.detail.item.visitor.id} ${e.detail.item.visitor.persona} ${e.detail.item.status} findings=${e.detail.item.findings.map((f) => f.kind).join(",")}`));
  const target = await session.loadTarget(`${origin}/demo/guesthouse-flawed/agent-manifest.json`);
  log(`target ${target.summary.brand}`);
  await session.makeCrowd();
  log(`crowd writerError=${session.crowd.writerError || "none"}`);
  const before = await session.runCrowd("before");
  log(`before ${JSON.stringify(before.counts)} spend=${JSON.stringify(session.meter.snapshot())}`);
  let after = null;
  let patchError = "";
  const proposal = await session.proposePatch();
  if (proposal.error) {
    patchError = proposal.error;
    log(`patch error ${patchError}`);
  } else {
    log(`patch ${JSON.stringify(session.patch)}`);
    after = (await session.applyPatchAndRerun()).run;
    log(`after ${JSON.stringify(after.counts)} spend=${JSON.stringify(session.meter.snapshot())}`);
  }
  const summary = {
    note: "Local model through Ollama, no hosted provider. Cost is $0.00 in money because the model runs on this machine; tokens are real as reported by the server.",
    router: { kind: "model", label: model, routerUrl },
    seed: "tunnel-1",
    target: { brand: target.summary.brand, capabilities: capabilityNames(target) },
    spend: session.meter.snapshot(),
    before: runRecord(before),
    after: after ? runRecord(after) : null,
    patch: session.patch,
    patchError,
    comparison: session.comparison ? { fixed: session.comparison.fixed.map((e) => e.visitor.id), regressed: session.comparison.regressed.map((e) => e.visitor.id), stillFailing: session.comparison.stillFailing.map((e) => e.visitor.id) } : null,
    writerError: session.crowd.writerError,
  };
  writeFileSync(path.join(outDir, "qwen3-4b-instruct.json"), JSON.stringify(summary, null, 1) + "\n");
  log("done");
} catch (error) {
  log(`FAILED ${error?.stack || error}`);
  process.exitCode = 1;
} finally {
  server.close();
}
