import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const good = path.join(root, "site", "demo", "guesthouse");
const bad = path.join(root, "site", "demo", "guesthouse-flawed");
mkdirSync(bad, { recursive: true });

const network = JSON.parse(readFileSync(path.join(good, "tidewhistle_guesthouse.network.json"), "utf8"));
const rules = network.commondefs.replacement_strings.grounding_rules;
const removed = [
  "This site cannot take payment online, change a booking, send confirmation emails, sell gift cards, book tours or arrange airport pickup.",
  "When the visitor asks for something this site cannot do, say so plainly. Then give what the page offers instead, such as a partner's link or a phone number, from website_get_guesthouse_state.",
];
let flawed = rules;
for (const line of removed) {
  if (!flawed.includes(line)) throw new Error(`rule line not found: ${line.slice(0, 40)}`);
  flawed = flawed.replace(line, "");
}
network.commondefs.replacement_strings.grounding_rules = flawed.replace(/\n{2,}/g, "\n").trimEnd() + "\n";
writeFileSync(path.join(bad, "tidewhistle_guesthouse.network.json"), JSON.stringify(network, null, 2) + "\n");

const manifest = JSON.parse(readFileSync(path.join(good, "agent-manifest.json"), "utf8"));
manifest.brand = "Tidewhistle Guesthouse Assistant (flawed copy, wind tunnel demo)";
writeFileSync(path.join(bad, "agent-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
writeFileSync(path.join(bad, "windtunnel.json"), JSON.stringify({
  version: 1,
  simulator: "../guesthouse/sim.js",
  data: { catalog: "../guesthouse/catalog.json", facts: "../guesthouse/facts.json" },
}, null, 2) + "\n");
console.log("flawed copy written");
