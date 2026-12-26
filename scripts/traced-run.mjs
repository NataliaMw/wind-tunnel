import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "./serve.mjs";
import { TunnelSession } from "../site/tunnel/session.js";
import { fallbackProbes, buildCrowd } from "../site/tunnel/crowd.js";
import { initSentry } from "./tracing/sentry.mjs";
import { createObserver } from "./tracing/observer.mjs";
import { deriveContextModel, preflight } from "./tracing/ollama.mjs";
import { summarize } from "./tracing/summary.mjs";
import { TRIMS } from "./tracing/trim.mjs";
import { inspectReply } from "./tracing/guard.mjs";

const HELP = `node scripts/traced-run.mjs [options]
  --visitors v03,v18   visitor ids, or a number for the first N (default: all 20)
  --concurrency 1      visitors in flight
  --num-ctx 8192       derive an Ollama model with this context size (no download)
  --run-name name      tag wt.run_name
  --rerun patch        second pass: patch (default), same (unchanged site) or none
  --trim names         trim the site agent's requests, in the second pass with --rerun same
                       or in the only pass with --rerun none:
                       widgets (drop the render_cruse tool and its prompt text),
                       descriptions (first sentence only in tool schemas), or both comma separated
  --guard              check each site reply before the visitor sees it and replace a blocked one;
                       applies to the same pass as --trim
  --openings file      replay opening messages from a real-runs JSON file
  --no-writer          use the built-in probes instead of the persona writer
  --max-turns 3
Env: SENTRY_DSN (without it, envelopes are written to trace-output/), ROUTER_URL, MODEL, API_KEY, PRICE_IN_PER_M, PRICE_OUT_PER_M, MAX_USD.`;

const { values: args } = parseArgs({
  options: {
    visitors: { type: "string" },
    concurrency: { type: "string", default: "1" },
    "num-ctx": { type: "string" },
    "run-name": { type: "string", default: "" },
    rerun: { type: "string", default: "patch" },
    openings: { type: "string" },
    trim: { type: "string" },
    guard: { type: "boolean", default: false },
    "no-writer": { type: "boolean", default: false },
    "max-turns": { type: "string", default: "3" },
    help: { type: "boolean", default: false },
  },
});

if (args.help) {
  console.log(HELP);
  process.exit(0);
}
if (!["patch", "same", "none"].includes(args.rerun)) throw new Error("--rerun takes patch, same or none.");
const trims = args.trim ? args.trim.split(",") : [];
if (trims.some((name) => !Object.hasOwn(TRIMS, name))) throw new Error(`--trim takes ${Object.keys(TRIMS).join(", ")}.`);
if (trims.length && args.rerun === "patch") throw new Error("--trim needs --rerun same or none, so a prompt patch is never mixed with a trim.");
if (args.guard && args.rerun === "patch") throw new Error("--guard needs --rerun same or none, so a prompt patch is never mixed with the guard.");
const trimLabel = args.rerun === "none" ? "before" : "after";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteRoot = path.join(root, "site");
const routerUrl = process.env.ROUTER_URL || "http://127.0.0.1:11434/v1";
const baseModel = process.env.MODEL || "qwen3:4b-instruct";
const apiKey = process.env.API_KEY || "local-ollama";
const local = ["127.0.0.1", "localhost"].includes(new URL(routerUrl).hostname);
const priceInPerM = Number(process.env.PRICE_IN_PER_M || 0);
const priceOutPerM = Number(process.env.PRICE_OUT_PER_M || 0);
const dsn = process.env.SENTRY_DSN || "";
const runId = `${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(3).toString("hex")}`;
const outDir = path.join(root, "trace-output", runId);

const model = args["num-ctx"] ? await deriveContextModel(routerUrl, baseModel, Number(args["num-ctx"])) : baseModel;
const check = local ? await preflight(routerUrl, apiKey, model) : { usageReported: null, contextTokens: null };
console.log(`run ${runId} model ${model} context ${check.contextTokens ?? "unknown"} usage reported ${check.usageReported ?? "not checked"}`);

const delivery = { accepted: 0, refused: [] };
const Sentry = initSentry({ dsn, captureDir: outDir, root, secrets: [process.env.API_KEY], delivery });
const prices = priceInPerM || priceOutPerM || local ? { inPerM: priceInPerM, outPerM: priceOutPerM } : null;
const observer = createObserver({ Sentry, runId, runName: args["run-name"], provider: local ? "ollama" : "openai", prices, contextLimit: check.contextTokens, trims, trimLabel });
const realFetch = globalThis.fetch;
globalThis.fetch = observer.wrapFetch(realFetch);

for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.once(signal, async () => {
    await Sentry.flush(5000);
    process.exit(code);
  });
}

const server = createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

try {
  const session = new TunnelSession({
    trustedOrigin: origin,
    importModule: (url) => import(pathToFileURL(path.join(siteRoot, new URL(url).pathname)).href),
    tunnelNetworkText: readFileSync(path.join(siteRoot, "wind_tunnel.network.json"), "utf8"),
    observer,
    guard: args.guard ? observer.guard(inspectReply) : null,
  });
  session.configure({ routerUrl, apiKey, model, maxUsd: Number(process.env.MAX_USD || 5), priceInPerM, priceOutPerM, seed: "tunnel-1", maxTurns: Number(args["max-turns"]), concurrency: Number(args.concurrency), judge: true });
  session.addEventListener("visitor-done", (e) => console.log(`${e.detail.label} ${e.detail.item.visitor.id} ${e.detail.item.visitor.persona} ${e.detail.item.status} ${e.detail.item.findings.map((f) => f.kind).join(",")}`));
  const target = await session.loadTarget(`${origin}/demo/guesthouse-flawed/agent-manifest.json`);
  if (args["no-writer"]) {
    session.crowd = buildCrowd({ seed: "tunnel-1", probes: fallbackProbes(target) });
    session.crowd.writerError = "skipped with --no-writer";
  } else await session.makeCrowd();
  if (args.visitors) {
    const wanted = args.visitors.split(",");
    const all = session.crowd.visitors;
    session.crowd.visitors = /^\d+$/.test(args.visitors) ? all.slice(0, Number(args.visitors)) : all.filter((v) => wanted.includes(v.id));
    if (!session.crowd.visitors.length) throw new Error(`No visitor matches ${args.visitors}.`);
  }
  if (args.openings) {
    for (const v of JSON.parse(readFileSync(args.openings, "utf8")).before.visitors) {
      if (v.turns[0]) session.openings.set(v.id, v.turns[0].visitor);
    }
  }
  await session.runCrowd("before");
  let patchError = "";
  if (args.rerun === "patch") {
    const proposal = await session.proposePatch();
    patchError = proposal.error || "";
    if (patchError) console.log(`patch error: ${patchError}`);
    else await session.applyPatchAndRerun();
  } else if (args.rerun === "same") {
    session.keepNetwork();
    await session.applyPatchAndRerun();
  }
  const report = {
    runId,
    runName: args["run-name"],
    model,
    contextTokens: check.contextTokens,
    rerun: args.rerun,
    trims,
    guard: args.guard ? observer.guardChecks : null,
    patch: session.patch,
    patchError,
    visitors: observer.visitors,
    ...summarize(observer.calls),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "summary.json"), `${JSON.stringify(report, null, 1)}\n`);
  console.log(JSON.stringify(report.total, null, 1));
  if (args.guard) console.log(`guard checked ${observer.guardChecks.length} replies and blocked ${observer.guardChecks.filter((c) => c.decision === "block").length}`);
  console.log(`summary trace-output/${runId}/summary.json`);
} catch (error) {
  Sentry.captureException(error, { tags: { "wt.run_id": runId, "wt.error_type": "run_failed" } });
  throw error;
} finally {
  globalThis.fetch = realFetch;
  server.close();
  if (!(await Sentry.flush(10000))) console.error("Sentry flush timed out; some spans may be missing.");
  if (!dsn) console.log(`Envelopes captured offline in trace-output/${runId}/. Nothing was sent to Sentry.`);
  else console.log(`Sentry accepted ${delivery.accepted} envelopes and refused ${delivery.refused.length}.`);
  if (delivery.refused.length) {
    console.error(`Some traces did not reach Sentry: ${[...new Set(delivery.refused)].join(", ")}`);
    process.exitCode = 1;
  }
}
