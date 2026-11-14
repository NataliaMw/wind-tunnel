import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseHocon } from "../site/runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../site/runtime/kernel.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "site", "wind_tunnel.hocon");
const output = path.join(root, "site", "wind_tunnel.network.json");

const config = parseHocon(readFileSync(source, "utf8"));
const network = new AgentNetwork(config, "wind_tunnel");
const { errors } = validateNetwork(network);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
writeFileSync(output, JSON.stringify(config, null, 2) + "\n");
console.log(`wrote ${path.relative(root, output)}; front agent ${network.findFrontMan()}; agents ${config.tools.map((t) => t.name).join(", ")}`);
