import { PALETTE } from "./palette.js";
import { esc, dateOnly, plain } from "./format.js";
import { SERIF, MONO } from "./svg.js";

export const HASH_RECIPE = "Hash the canonical JSON (sorted keys) of {network, seed, results} with SHA-256, where results is a list of [visitor id, status, separation turn or 0]. Read the 64 hex digits as 256 bits. Start from plain weave over and under, and flip a cell where two chosen bits are both set. The code is site/plate/swatch.js.";

function runSummary(record) {
  if (!record) return null;
  return {
    label: record.label,
    networkSha256: record.networkHash,
    finishedOn: record.finishedAt,
    counts: record.counts,
    visitors: record.visitors,
  };
}

export function buildPlateReport({ router, seed, target, before, after, patch, comparison, reportHash, spend }) {
  return {
    tool: "smoke plate, a wind tunnel for agentic websites",
    reportVersion: 3,
    runSource: router,
    seed,
    target,
    spend: spend ? { calls: spend.calls, totalTokens: spend.totalTokens, costUsd: Number(spend.costUsd.toFixed(4)) } : null,
    first: runSummary(before),
    patch,
    second: runSummary(after),
    comparison: comparison ? { fixed: comparison.fixed, regressed: comparison.regressed, stillRed: comparison.stillRed, line: comparison.line } : null,
    reportSha256: reportHash,
    swatchRecipe: HASH_RECIPE,
    note: "Only pass, fail and the turn of separation on the plate come from the run. The paths are drawn, not measured.",
  };
}

function nest(svg, x, y, width, height) {
  return svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${width}" height="${height}" `);
}

export function plateSvgDocument({ body, agentName, declared, before, after, chart, mark, hash, record, runLabel, figureOne, figureTwo, badge }) {
  const width = 1200;
  const oneH = 560;
  const one = figureOne({ body, agentName, declared, lines: before.lines, plans: before.plans, visitors: before.visitors, ghost: after ? { lines: after.lines, visitors: after.visitors } : null, orientation: "horizontal", mark, width, height: oneH });
  const two = figureTwo({ chart, width: 1000, orientation: "horizontal", runLabel });
  const twoHeight = 118 + chart.rows.length * 50 + 74;
  const top = 96;
  const counts = record.counts;
  const bad = badge({ hash, plateNumber: `SP-${plain(hash).slice(0, 6).toUpperCase()}`, runSource: mark, counts, date: dateOnly(record.finishedAt) });
  const total = top + oneH + 30 + twoHeight + 40 + 210;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${total}" width="${width}" height="${total}" role="img" aria-label="Smoke Plate No. 1"><rect width="${width}" height="${total}" fill="${PALETTE.paper}"/>
<text x="24" y="70" font-family="${SERIF}" font-style="italic" font-weight="300" font-size="64" fill="${PALETTE.ink}">Smoke Plate No. 1</text>
<text x="${width - 24}" y="30" text-anchor="end" font-family="${MONO}" font-size="10" letter-spacing="1.4" fill="${PALETTE.muted}">${esc(mark.toUpperCase())}</text>
${nest(one, 0, top, width, oneH)}
${nest(two, 24, top + oneH + 30, 1000, twoHeight)}
${nest(bad, 24, top + oneH + 30 + twoHeight + 24, 340, 190)}
<text x="400" y="${top + oneH + 30 + twoHeight + 60}" font-family="${SERIF}" font-style="italic" font-size="15" fill="${PALETTE.ink}">Only pass, fail and the turn of separation come from the run. The paths are drawn.</text>
</svg>`;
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
