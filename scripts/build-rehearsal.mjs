import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRehearsal } from "./rehearsal-lib.mjs";

const target = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "site", "plate", "rehearsal.json");
const rehearsal = await buildRehearsal();
writeFileSync(target, JSON.stringify(rehearsal, null, 1) + "\n");
console.log(`Wrote ${target}: before ${JSON.stringify(rehearsal.before.counts)}, after ${JSON.stringify(rehearsal.after.counts)}, fixed ${rehearsal.comparison.fixed.length}, regressed ${rehearsal.comparison.regressed.length}`);
