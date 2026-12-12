import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseHocon } from "../site/runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../site/runtime/kernel.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "site", "wind_tunnel.hocon");
const manifestPath = path.join(root, "site", "agent-manifest.json");
const output = path.join(root, "site", "wind_tunnel.network.json");
const WEBSITE_PREFIX = "website_";

function unlistedNames(tools) {
  const internal = new Set(tools.filter((entry) => typeof entry?.name === "string").map((entry) => entry.name));
  const names = [];
  for (const entry of tools) {
    for (const tool of Array.isArray(entry?.tools) ? entry.tools : []) {
      if (typeof tool !== "string" || /^https?:\/\//i.test(tool) || tool.startsWith("/")) continue;
      if (!internal.has(tool) && !names.includes(tool)) names.push(tool);
    }
  }
  return names;
}

export function addToolboxAgents(config, manifest) {
  const agentTools = manifest.actions?.agentTools ?? [];
  const resolved = new AgentNetwork(config, "wind_tunnel").config;
  const added = unlistedNames(resolved.tools).filter((name) => name.startsWith(WEBSITE_PREFIX) && agentTools.includes(name.slice(WEBSITE_PREFIX.length)));
  const result = structuredClone(config);
  for (const name of added) result.tools.push({ name, toolbox: name });
  return result;
}

export function buildNetworkConfig() {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  return addToolboxAgents(parseHocon(readFileSync(source, "utf8")), manifest);
}

function main() {
  const config = buildNetworkConfig();
  const network = new AgentNetwork(config, "wind_tunnel");
  const { errors } = validateNetwork(network);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  writeFileSync(output, JSON.stringify(config, null, 2) + "\n");
  console.log(`wrote ${path.relative(root, output)}; front agent ${network.findFrontMan()}; agents ${config.tools.map((t) => t.name).join(", ")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
