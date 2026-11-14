import { PALETTE } from "./palette.js";
import { plateNumber } from "./swatch.js";

export function buildTramaReport({ meta, before, after, patch, comparison, loomBefore, loomAfter }) {
  const run = (record, loom) => record && {
    label: record.label,
    networkSha256: record.networkHash,
    finishedOn: record.finishedAt,
    counts: record.counts,
    holes: loom.holes.map((h) => ({ visitor: h.id, ring: h.k + 1, strand: loom.strands[h.i].capability })),
    visitors: record.visitors,
  };
  return {
    tool: "trama, a wind tunnel for agentic websites",
    reportVersion: 2,
    router: meta.router,
    seed: meta.seed,
    plate: before ? plateNumber((after || before).networkHash, (after || before).finishedAt) : null,
    standard: "Passes the ring: 20 of 20 visitors with zero holes. Trama's own standard, not a textile or heritage standard.",
    target: meta.target,
    first: run(before, loomBefore),
    patch: patch && { agent: patch.agent, rationale: patch.rationale, append: patch.append },
    second: run(after, loomAfter),
    comparison,
    palette: PALETTE,
  };
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
