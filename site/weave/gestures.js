function hashOf(seed, a, b) {
  let h = (Math.imul(seed + 17, 2654435761) ^ Math.imul(a + 3, 40503) ^ Math.imul(b + 11, 69069)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return h;
}

export function patchedCell(seed, loom) {
  const rings = loom.rings.length;
  const strands = loom.strands.length;
  const k = 5 + (hashOf(seed, 1, 2) % Math.max(1, rings - 9));
  const start = hashOf(seed, 3, 4) % strands;
  for (let step = 0; step < strands; step++) {
    const i = (start + step) % strands;
    const state = loom.cellAt(k, i).state;
    if (state === "pass" || state === "unwoven") return { k, i };
  }
  return { k, i: start };
}
