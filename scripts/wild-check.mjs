import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTarget } from "../site/tunnel/target.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const challengeDir = process.env.CHALLENGE_DIR;
const count = Number(process.env.COUNT || 10);
const origin = process.env.CALLER_ORIGIN || "https://nataliamw.github.io";
if (!challengeDir) throw new Error("Set CHALLENGE_DIR to a clone of cognizant-ai-labs/agentic-web.");

const listText = readFileSync(path.join(challengeDir, "docs", "agentic_websites.md"), "utf8");
const listed = listText.split("\n").filter((line) => /^\|https?:\/\//.test(line));
const rows = listed.slice(0, count);
const sites = rows.map((line) => {
  const cells = line.split("|").map((c) => c.trim());
  return { url: cells[1], name: cells[2] };
});

const seen = [];
const fetchWithOrigin = async (url, options = {}) => {
  const response = await fetch(url, { ...options, headers: { origin }, signal: AbortSignal.timeout(20000) });
  seen.push({ url: String(url), status: response.status, allowOrigin: response.headers.get("access-control-allow-origin"), contentType: response.headers.get("content-type") });
  return response;
};

async function head(url) {
  try {
    const response = await fetch(url, { headers: { origin }, signal: AbortSignal.timeout(20000) });
    await response.arrayBuffer();
    return { status: response.status, allowOrigin: response.headers.get("access-control-allow-origin") };
  } catch (error) {
    return { error: error.message };
  }
}

async function bridgeSharesActions(target, base) {
  const bridge = target.manifest.actions?.bridge;
  if (!bridge) return null;
  try {
    const url = new URL("agent-manifest.json", new URL(bridge, `${base}/`)).href;
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) return null;
    const manifest = await response.json();
    return Boolean(manifest.actions?.module);
  } catch {
    return null;
  }
}

function conformance(base, networkName) {
  const script = path.join(challengeDir, "skills", "agentify-website", "scripts", "check_partner.mjs");
  const result = spawnSync("node", [script, `${base}/${networkName}`, "--origin", origin], { encoding: "utf8", timeout: 60000 });
  const lines = `${result.stdout}${result.stderr}`.split("\n");
  return {
    exitCode: result.status,
    errors: lines.filter((l) => l.startsWith("ERROR:")).map((l) => l.slice(6).trim()),
    warnings: lines.filter((l) => l.startsWith("WARNING:")).map((l) => l.slice(8).trim()),
    verdict: lines.filter((l) => /^(OK:|FAILED)/.test(l)).join(" "),
  };
}

const results = [];
for (const site of sites) {
  seen.length = 0;
  const base = site.url.replace(/\/+$/, "");
  const entry = { name: site.name, url: site.url };
  try {
    const target = await loadTarget(`${base}/agent-manifest.json`, { fetchImpl: fetchWithOrigin });
    entry.manifest = seen.find((s) => s.url.endsWith("agent-manifest.json")) || null;
    if (!target.conforms) {
      entry.loads = false;
      entry.problems = target.problems;
    } else {
      entry.loads = true;
      entry.network = target.entry.name;
      entry.networkFile = seen.find((s) => s.url === target.networkUrl) || null;
      entry.agents = target.summary.agents.length;
      entry.frontAgent = target.summary.frontAgent;
      entry.model = target.summary.model;
      entry.partnerNetworks = target.summary.peers.length;
      entry.mcps = target.summary.mcps.length;
      entry.declaredActions = target.manifest.actions?.agentTools || [];
      entry.hasBridge = Boolean(target.manifest.actions?.bridge);
      entry.bridge = target.manifest.actions?.bridge ? await head(new URL(target.manifest.actions.bridge, `${base}/`).href) : null;
      entry.bridgeSharesActions = await bridgeSharesActions(target, base);
      entry.links = await head(`${base}/links.json`);
      entry.conformance = conformance(base, target.entry.name);
    }
  } catch (error) {
    entry.loads = false;
    entry.error = error.message;
  }
  results.push(entry);
  console.log(`${site.name}: loads=${entry.loads}${entry.error ? ` error=${entry.error}` : ""}`);
}

const outDir = path.join(root, "docs", "wild");
mkdirSync(outDir, { recursive: true });
const date = process.env.CHECK_DATE || new Date().toISOString().slice(0, 10);
const document = {
  checkedOn: date,
  callerOrigin: origin,
  source: `${rows.length} of ${listed.length} rows of docs/agentic_websites.md in cognizant-ai-labs/agentic-web`,
  checks: ["manifest fetch with CORS header", "network file fetch with CORS header", "the tunnel's own loader: parse and validate with the runtime", "site actions declared in the manifest", "action bridge, whether it shares actions, and links.json reachable", "check_partner.mjs from the challenge repo"],
  results,
};
writeFileSync(path.join(outDir, `${date}.json`), `${JSON.stringify(document, null, 2)}\n`);
