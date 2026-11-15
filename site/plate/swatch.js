import { canonicalJson, sha256Hex } from "../tunnel/util.js";
import { PALETTE } from "./palette.js";

export const SWATCH_SIZE = 16;

export function reportDigestInput(record) {
  return {
    network: record.networkHash,
    seed: record.seed,
    results: record.visitors.map((v) => [v.id, v.status, v.separation == null ? 0 : v.separation]),
  };
}

export function reportHash(record) {
  return sha256Hex(canonicalJson(reportDigestInput(record)));
}

function bitsOf(hash) {
  const clean = String(hash).toLowerCase().replace(/[^0-9a-f]/g, "");
  const padded = clean.padEnd(64, "0").slice(0, 64);
  const bits = [];
  for (const digit of padded) {
    const n = parseInt(digit, 16);
    for (let k = 3; k >= 0; k--) bits.push((n >> k) & 1);
  }
  return bits;
}

export function swatchCells(hash, size = SWATCH_SIZE) {
  const bits = bitsOf(hash);
  const warp = [];
  const weft = [];
  for (let i = 0; i < size; i++) {
    warp.push(bits[(i * 5) % 256] ? "ink" : "blue");
    weft.push(bits[(i * 7 + 3) % 256] ? "ink" : "blue");
  }
  const cells = [];
  for (let r = 0; r < size; r++) {
    const row = [];
    for (let c = 0; c < size; c++) {
      const plain = (r + c) % 2 === 0;
      const flip = bits[(r * size + c) % 256] === 1 && bits[(r * 13 + c * 29 + 11) % 256] === 1;
      row.push(plain !== flip);
    }
    cells.push(row);
  }
  return { size, hash: String(hash), warp, weft, cells };
}

export function swatchSvgInner(hash, x, y, cell) {
  const { size, warp, weft, cells } = swatchCells(hash);
  const colour = { ink: PALETTE.ink, blue: PALETTE.blue };
  const parts = [`<rect x="${x}" y="${y}" width="${size * cell}" height="${size * cell}" fill="${PALETTE.paper}"/>`];
  const thread = cell * 0.74;
  const pad = (cell - thread) / 2;
  for (let c = 0; c < size; c++) parts.push(`<rect x="${(x + c * cell + pad).toFixed(2)}" y="${y}" width="${thread.toFixed(2)}" height="${size * cell}" fill="${colour[warp[c]]}"/>`);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (cells[r][c]) continue;
      parts.push(`<rect x="${x + c * cell}" y="${(y + r * cell + pad).toFixed(2)}" width="${cell}" height="${thread.toFixed(2)}" fill="${colour[weft[r]]}"/>`);
    }
  }
  parts.push(`<rect x="${x + size * cell - cell * 2.4}" y="${y + size * cell - cell * 2.4}" width="${cell * 2.4}" height="${cell * 2.4}" fill="${PALETTE.aqua}" stroke="${PALETTE.paper}" stroke-width="${cell * 0.3}"/>`);
  parts.push(`<rect x="${x}" y="${y}" width="${size * cell}" height="${size * cell}" fill="none" stroke="${PALETTE.ink}" stroke-width="1"/>`);
  return parts.join("");
}

export function swatchSvg(hash, cell = 10) {
  const side = SWATCH_SIZE * cell + 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${side} ${side}" width="${side}" height="${side}" role="img" aria-label="Woven swatch derived from the report hash ${String(hash).slice(0, 12)}">${swatchSvgInner(hash, 0, 0, cell)}</svg>`;
}
