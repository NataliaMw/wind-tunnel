import { PALETTE } from "./palette.js";
import { esc, dateOnly, shortHash, fmtCount, plain } from "./format.js";
import { matrixString } from "./loom.js";

export const RING_STANDARD = "Passes the ring: 20 of 20 visitors with zero holes. This is Trama's own standard, not a textile or heritage standard.";

function fnv1a(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function swatchPattern(networkHash, loom) {
  const next = stream(fnv1a(`${plain(networkHash)}|${matrixString(loom)}`));
  const grid = [];
  for (const ring of loom.rings) {
    const row = [];
    for (const strand of loom.strands) {
      const cell = loom.cellAt(ring.k, strand.index);
      const flip = next() < 0.16;
      row.push({ k: ring.k, i: strand.index, state: cell.state, over: (cell.relief > 0) !== flip });
    }
    grid.push(row);
  }
  return grid;
}

export function plateNumber(networkHash, date) {
  return `TR-${plain(date).replace(/-/g, "")}-${shortHash(networkHash, 4).toUpperCase()}`;
}

function swatchSvg(grid, x, y, size) {
  const parts = [];
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  parts.push(`<rect x="${x}" y="${y}" width="${cols * size}" height="${rows * size}" fill="${PALETTE.paper}" stroke="${PALETTE.ink}" stroke-width="1"/>`);
  grid.forEach((row, r) => row.forEach((cell, c) => {
    const cx = x + c * size;
    const cy = y + r * size;
    const wide = size * 0.72;
    const pad = (size - wide) / 2;
    if (cell.state === "unwoven") {
      parts.push(`<rect x="${cx + pad}" y="${cy}" width="${wide}" height="${size}" fill="${PALETTE.blue}" opacity="0.55"/>`);
      return;
    }
    parts.push(`<rect x="${cx + pad}" y="${cy}" width="${wide}" height="${size}" fill="${PALETTE.blue}"/>`);
    if (cell.state === "hole") {
      parts.push(`<path d="M${cx + 1} ${cy + size * 0.75} Q ${cx + size / 2} ${cy + size * 0.1} ${cx + size - 1} ${cy + size * 0.75}" fill="none" stroke="${PALETTE.red}" stroke-width="1.4"/>`);
      return;
    }
    const weftFill = cell.state === "slack" ? PALETTE.strawLow : PALETTE.strawHigh;
    if (cell.over) {
      parts.push(`<rect x="${cx}" y="${cy + pad}" width="${size}" height="${wide}" fill="${weftFill}"/>`);
    } else {
      parts.push(`<rect x="${cx}" y="${cy + pad}" width="${pad + 0.5}" height="${wide}" fill="${weftFill}"/><rect x="${cx + size - pad - 0.5}" y="${cy + pad}" width="${pad + 0.5}" height="${wide}" fill="${weftFill}"/>`);
    }
  }));
  return parts.join("");
}

export function plateSvg({ loom, record, meta }) {
  const grid = swatchPattern(record.networkHash, loom);
  const cols = grid[0].length;
  const size = Math.floor(240 / cols);
  const swatchWidth = cols * size;
  const date = dateOnly(record.finishedAt);
  const number = plateNumber(record.networkHash, date);
  const counts = loom.counts;
  const met = counts.holes === 0 && counts.woven === counts.rings;
  const lines = [
    ["Plate", number],
    ["Date", date],
    ["Seed", plain(meta.seed)],
    ["Router", plain(meta.router)],
    ["Visitors", fmtCount(counts.rings)],
    ["Held", fmtCount(counts.woven - counts.holes - counts.slack)],
    ["Loose", fmtCount(counts.slack)],
    ["Holes", fmtCount(counts.holes)],
    ["Network sha256", shortHash(record.networkHash, 16)],
  ];
  const height = 150 + grid.length * size + lines.length * 17 + 112;
  const body = lines.map(([label, value], n) => {
    const y = 150 + grid.length * size + 34 + n * 17;
    return `<text x="28" y="${y}" class="l">${esc(label.toUpperCase())}</text><text x="150" y="${y}" class="v">${esc(value)}</text>`;
  }).join("");
  const verdictY = 150 + grid.length * size + 34 + lines.length * 17 + 16;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 ${height}" width="320" height="${height}" role="img" aria-label="${esc(`Swatch plate ${number}: ${counts.holes} holes in ${counts.rings} visitors`)}">
<style>.l{font:500 8.5px 'IBM Plex Mono',ui-monospace,monospace;letter-spacing:.12em;fill:${PALETTE.blue}}.v{font:500 10px 'IBM Plex Mono',ui-monospace,monospace;fill:${PALETTE.ink}}.t{font:700 44px Fraunces,Georgia,serif;fill:${PALETTE.ink}}.n{font:italic 400 11px Newsreader,Georgia,serif;fill:${PALETTE.ink}}</style>
<rect width="320" height="${height}" fill="${PALETTE.paperShade}"/>
<rect x="10" y="10" width="300" height="${height - 20}" fill="none" stroke="${PALETTE.ink}" stroke-width="1.2"/>
<rect x="14" y="14" width="292" height="${height - 28}" fill="none" stroke="${PALETTE.ink}" stroke-width="0.4"/>
<text x="29" y="75" class="t" fill="${PALETTE.accent}" style="fill:${PALETTE.accent}">Trama</text>
<text x="28" y="72" class="t">Trama</text>
<line x1="28" y1="84" x2="170" y2="81" stroke="${PALETTE.ink}" stroke-width="2"/>
<text x="28" y="104" class="n">Swatch cut from the cloth of one run</text>
<text x="28" y="120" class="l">A WIND TUNNEL FOR AGENTIC WEBSITES</text>
${swatchSvg(grid, 28 + (264 - swatchWidth) / 2, 140, size)}
${body}
<text x="28" y="${verdictY}" class="v" style="fill:${met ? PALETTE.accent : PALETTE.ink}">${met ? "Passes the ring" : "Does not pass the ring"}</text>
<text x="28" y="${verdictY + 14}" class="l">TRAMA'S OWN STANDARD: 20 OF 20, ZERO HOLES.</text>
<text x="28" y="${verdictY + 26}" class="l">NOT A TEXTILE OR HERITAGE STANDARD.</text>
<text x="28" y="${verdictY + 42}" class="l">PATTERN: SHA-256 OF NETWORK FILE + MATRIX.</text>
</svg>`;
}
