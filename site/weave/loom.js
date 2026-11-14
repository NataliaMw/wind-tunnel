import { twoDigits } from "./format.js";

export const MIN_STRANDS = 12;
export const MAX_STRANDS = 20;
export const OTHER = "other";
export const SCOPE = "out_of_scope";

const LABELS = { [SCOPE]: "the edge of the site", [OTHER]: "other capabilities" };

export function strandLabel(name) {
  if (name === null) return "plain warp";
  return LABELS[name] || String(name).replace(/[_-]+/g, " ");
}

export function capabilityOrder(declared, visitors) {
  const names = [];
  for (const name of declared) if (!names.includes(name)) names.push(name);
  for (const v of visitors) if (v.capability && !names.includes(v.capability)) names.push(v.capability);
  return names;
}

export function planStrands(declared, visitors = []) {
  const names = capabilityOrder(declared, visitors);
  if (declared.length === 0) {
    return { strands: Array.from({ length: MIN_STRANDS }, (_, i) => ({ index: i, capability: null, label: strandLabel(null), sub: 0 })), capabilities: [], merged: [] };
  }
  let kept = names;
  let merged = [];
  if (names.length > MAX_STRANDS) {
    kept = [...names.slice(0, MAX_STRANDS - 1), OTHER];
    merged = names.slice(MAX_STRANDS - 1);
  }
  const total = Math.min(MAX_STRANDS, Math.max(MIN_STRANDS, kept.length * 2));
  const base = Math.floor(total / kept.length);
  const extra = total % kept.length;
  const strands = [];
  kept.forEach((name, c) => {
    const threads = base + (c < extra ? 1 : 0);
    for (let sub = 0; sub < threads; sub++) strands.push({ index: strands.length, capability: name, label: strandLabel(name), sub });
  });
  return { strands, capabilities: kept, merged };
}

export function strandKey(capability, merged) {
  return merged.includes(capability) ? OTHER : capability;
}

export function holeStrand(strands, capabilityKey, k) {
  const own = strands.filter((s) => s.capability === capabilityKey);
  if (own.length === 0) return strands[k % strands.length].index;
  return own[k % own.length].index;
}

export function buildLoom({ roster, declared, visitors }) {
  const finished = new Map(visitors.map((v) => [v.id, v]));
  const probed = roster.map((r) => finished.get(r.id)).filter(Boolean);
  const { strands, capabilities, merged } = planStrands(declared, probed);
  const rings = roster.map((r, k) => {
    const v = finished.get(r.id) || null;
    const status = v ? v.status : "pending";
    return { k, id: r.id, status, woven: !!v && status !== "skipped" };
  });
  const cells = [];
  const holes = [];
  const slack = [];
  for (const ring of rings) {
    const v = finished.get(ring.id) || null;
    let special = -1;
    if (v && (ring.status === "fail" || ring.status === "warn")) special = holeStrand(strands, strandKey(v.capability, merged), ring.k);
    for (const strand of strands) {
      let state = "unwoven";
      if (ring.woven) state = "pass";
      if (strand.index === special) state = ring.status === "fail" ? "hole" : "slack";
      cells.push({ k: ring.k, i: strand.index, state, relief: (ring.k + strand.index) % 2 === 0 ? 1 : -1 });
    }
    if (special >= 0) (ring.status === "fail" ? holes : slack).push({ k: ring.k, i: special, id: ring.id });
  }
  return {
    strands,
    capabilities,
    merged,
    rings,
    cells,
    holes,
    slack,
    cellAt: (k, i) => cells[k * strands.length + i],
    counts: {
      rings: rings.length,
      woven: rings.filter((r) => r.woven).length,
      holes: holes.length,
      redThreads: holes.length,
      slack: slack.length,
    },
  };
}

export function matrixString(loom) {
  const symbol = { pass: "P", slack: "S", hole: "H", unwoven: "." };
  return loom.rings.map((ring) => loom.strands.map((s) => symbol[loom.cellAt(ring.k, s.index).state]).join("")).join("/");
}

export function ringLabel(ring) {
  return `Ring ${twoDigits(ring.k + 1)}`;
}

export function compareLooms(loomA, loomB) {
  const holesA = new Set(loomA.holes.map((h) => loomA.rings[h.k].id));
  const holesB = new Set(loomB.holes.map((h) => loomB.rings[h.k].id));
  const wovenB = new Set(loomB.rings.filter((r) => r.woven).map((r) => r.id));
  const fixed = [...holesA].filter((id) => !holesB.has(id) && wovenB.has(id));
  const regressed = [...holesB].filter((id) => !holesA.has(id));
  const stillFailing = [...holesA].filter((id) => holesB.has(id));
  return { fixed, regressed, stillFailing };
}

export function repairedCells(loomA, loomB) {
  const keys = new Set();
  for (const hole of loomA.holes) {
    if (loomB.cellAt(hole.k, hole.i).state !== "hole" && loomB.rings[hole.k].woven) keys.add(`${hole.k}:${hole.i}`);
  }
  return keys;
}
