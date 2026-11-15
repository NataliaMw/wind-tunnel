import { PALETTE } from "./palette.js";
import { esc } from "./format.js";

export const GEOMETRY = { size: 1000, center: 500, inner: 30, outer: 470, margin: 320 };

function pitch(loom) {
  return (GEOMETRY.outer - GEOMETRY.inner) / (loom.rings.length + 1);
}

export function ringRadius(loom, k, i) {
  return GEOMETRY.inner + (k + i / loom.strands.length + 0.5) * pitch(loom);
}

export function strandAngle(loom, i) {
  return -Math.PI / 2 + (2 * Math.PI * i) / loom.strands.length;
}

function polar(r, a) {
  return [GEOMETRY.center + r * Math.cos(a), GEOMETRY.center + r * Math.sin(a)];
}

function f(n) {
  return n.toFixed(1);
}

function jitter(k, i) {
  const h = Math.imul(k * 31 + i * 17 + 7, 2654435761) >>> 0;
  return (h % 1000) / 1000;
}

function strawColor(k, i, state) {
  if (state === "slack") return PALETTE.strawLow;
  const t = 0.18 + 0.5 * jitter(k, i);
  const hi = [233, 217, 166];
  const lo = [196, 168, 92];
  const mix = hi.map((v, n) => Math.round(v * (1 - t) + lo[n] * t));
  return `rgb(${mix.join(",")})`;
}

function lightStraw(k, i) {
  const t = 0.35 + 0.4 * jitter(k, i);
  const hi = [214, 163, 52];
  const lo = [168, 120, 24];
  return `rgb(${hi.map((v, n) => Math.round(v * (1 - t) + lo[n] * t)).join(",")})`;
}

export function weaveGroup(loom, { light = false, selected = -1, tint = new Set(), prefix = "" } = {}) {
  const T = loom.strands.length;
  const dr = pitch(loom);
  const half = (Math.PI / T) * 0.82;
  const out = [];
  const outerEdge = GEOMETRY.inner + (loom.rings.length + 1) * dr;
  if (light) out.push(`<circle cx="${GEOMETRY.center}" cy="${GEOMETRY.center}" r="${f(outerEdge + 14)}" fill="${PALETTE.light}"/>`);
  for (let i = 0; i < T; i++) {
    const a = strandAngle(loom, i);
    const [x1, y1] = polar(GEOMETRY.inner * 0.4, a);
    const [x2, y2] = polar(outerEdge + 6, a);
    out.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${PALETTE.ink}" stroke-width="3.4" stroke-linecap="round" opacity="0.92"/>`);
  }
  const weft = [];
  const warpOver = [];
  const ties = [];
  for (const ring of loom.rings) {
    for (const strand of loom.strands) {
      const cell = loom.cellAt(ring.k, strand.index);
      if (cell.state === "unwoven") continue;
      const a = strandAngle(loom, strand.index);
      const r = ringRadius(loom, ring.k, strand.index);
      const key = `${ring.k}:${strand.index}`;
      if (cell.state === "hole") {
        const [ax, ay] = polar(r, a - half);
        const [bx, by] = polar(r, a + half);
        const [mx, my] = polar(r + dr * 0.55, a);
        ties.push(`<path d="M${f(ax)} ${f(ay)} Q ${f(mx)} ${f(my)} ${f(bx)} ${f(by)}" fill="none" stroke="${PALETTE.red}" stroke-width="2.4" stroke-linecap="round" data-hole="${esc(key)}" data-k="${ring.k}"/>`);
        continue;
      }
      const [ax, ay] = polar(r, a - half);
      const [bx, by] = polar(r, a + half);
      const repaired = tint.has(key);
      const color = repaired ? PALETTE.accent : light ? lightStraw(ring.k, strand.index) : strawColor(ring.k, strand.index, cell.state);
      const opacity = 1;
      weft.push(`<path d="M${f(ax)} ${f(ay)} A ${f(r)} ${f(r)} 0 0 1 ${f(bx)} ${f(by)}" fill="none" stroke="${color}" stroke-width="${f(dr * 0.74)}" stroke-linecap="butt" opacity="${opacity}" data-k="${ring.k}" data-i="${strand.index}" data-state="${cell.state}"/>`);
      if (cell.relief < 0) {
        const [p1x, p1y] = polar(r - dr * 0.4, a);
        const [p2x, p2y] = polar(r + dr * 0.4, a);
        warpOver.push(`<line x1="${f(p1x)}" y1="${f(p1y)}" x2="${f(p2x)}" y2="${f(p2y)}" stroke="${PALETTE.ink}" stroke-width="3.4" stroke-linecap="butt" opacity="0.95" data-k="${ring.k}"/>`);
      }
    }
  }
  out.push(...weft, ...warpOver, ...ties);
  if (selected >= 0) {
    const ring = loom.rings[selected];
    const arcs = [];
    for (const strand of loom.strands) {
      const a = strandAngle(loom, strand.index);
      const r = ringRadius(loom, ring.k, strand.index);
      const [ax, ay] = polar(r, a - half);
      const [bx, by] = polar(r, a + half);
      arcs.push(`<path d="M${f(ax)} ${f(ay)} A ${f(r)} ${f(r)} 0 0 1 ${f(bx)} ${f(by)}" fill="none" stroke="${PALETTE.accent}" stroke-width="${f(dr * 0.86)}" opacity="0.38"/>`);
    }
    out.push(...arcs);
  }
  return `<g class="${prefix}weave">${out.join("")}</g>`;
}

export function weaveSvg(loom, options = {}) {
  const s = GEOMETRY.size;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" class="weave-svg" role="img" aria-label="${esc(`Flat weave diagram: ${loom.counts.woven} of ${loom.counts.rings} rings woven, ${loom.counts.holes} holes`)}">${weaveGroup(loom, options)}</svg>`;
}


export function spokeNumbers(loom) {
  const seen = [];
  for (const strand of loom.strands) if (!seen.some((x) => x.capability === strand.capability)) seen.push({ capability: strand.capability, label: strand.label, index: strand.index });
  return seen.map((entry, n) => ({ ...entry, n: n + 1 }));
}

function numeralGroup(loom, light) {
  const outerEdge = GEOMETRY.inner + (loom.rings.length + 1) * pitch(loom);
  const color = light ? PALETTE.light : PALETTE.blue;
  return spokeNumbers(loom).map((entry) => {
    const a = strandAngle(loom, entry.index);
    const [x, y] = polar(outerEdge + 26, a);
    return `<text x="${f(x)}" y="${f(y + 6)}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="19" font-weight="500" fill="${color}" data-spoke="${entry.n}">${entry.n}</text>`;
  }).join("");
}

function wrapLines(text, width) {
  const words = String(text).split(/\s+/);
  const lines = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && (last + " " + word).length <= width) lines[lines.length - 1] = last + " " + word;
    else lines.push(word);
  }
  return lines;
}

function noteGroup(loom, note, light) {
  const hole = loom.holes.find((h) => h.k === note.k);
  if (!hole) return "";
  const a = strandAngle(loom, hole.i);
  const r = ringRadius(loom, hole.k, hole.i);
  const [hx, hy] = polar(r, a);
  const right = Math.cos(a) >= 0;
  const tx = right ? GEOMETRY.size + 56 : -56;
  const lines = wrapLines(note.text, 21);
  const ty = Math.min(940, Math.max(80, hy - 40));
  const anchor = right ? "start" : "end";
  const ink = light ? PALETTE.light : PALETTE.ink;
  const wob = jitter(hole.k, hole.i) * 14 - 7;
  const sx = right ? tx - 12 : tx + 12;
  const sy = ty + lines.length * 12;
  const path = `M${f(sx)} ${f(sy)} C ${f(sx + (hx - sx) * 0.35)} ${f(sy + wob)} ${f(sx + (hx - sx) * 0.7)} ${f(hy + 24 - wob)} ${f(hx + (right ? 16 : -16))} ${f(hy)}`;
  const head = right ? [[hx + 16, hy, hx + 30, hy - 9], [hx + 16, hy, hx + 31, hy + 8]] : [[hx - 16, hy, hx - 30, hy - 9], [hx - 16, hy, hx - 31, hy + 8]];
  const text = lines.map((line, n) => `<tspan x="${tx}" dy="${n === 0 ? 0 : 28}">${esc(line)}</tspan>`).join("");
  return `<g class="note" fill="${ink}" stroke="${ink}"><text x="${tx}" y="${f(ty)}" text-anchor="${anchor}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="25" stroke="none">${text}</text><path d="${path}" fill="none" stroke-width="2" stroke-linecap="round"/>${head.map(([x1, y1, x2, y2]) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke-width="2" stroke-linecap="round"/>`).join("")}</g>`;
}

export function diagramSvg(loom, { light = false, selected = -1, tint = new Set(), prefix = "", note = null, numbers = false, layer = "a", label = "" } = {}) {
  const s = GEOMETRY.size;
  const m = GEOMETRY.margin;
  const extras = (numbers ? numeralGroup(loom, light) : "") + (note ? noteGroup(loom, note, light) : "");
  const aria = layer === "a" ? ` role="img" aria-label="${esc(label)}"` : ` aria-hidden="true"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} -10 ${s + 2 * m} ${s + 20}" class="weave-svg" data-layer="${layer}"${aria}>${weaveGroup(loom, { light, selected, tint, prefix })}${extras}</svg>`;
}
