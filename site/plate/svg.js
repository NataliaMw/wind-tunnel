import { PALETTE } from "./palette.js";
import { TUNNEL, MIN_TURNS, stationX } from "./flow.js";
import { BODY_RADIUS } from "./obstacle.js";
import { esc, twoDigits } from "./format.js";
import { swatchSvgInner } from "./swatch.js";

export const SERIF = "Newsreader, Georgia, 'Times New Roman', serif";
export const MONO = "'IBM Plex Mono', 'Courier New', monospace";

export function projector(orientation, width, height, margin) {
  const spanX = TUNNEL.xMax - TUNNEL.xMin;
  const spanY = TUNNEL.halfHeight * 2;
  if (orientation === "vertical") {
    const scale = Math.min((width - margin.left - margin.right) / spanY, (height - margin.top - margin.bottom) / spanX);
    const cx = margin.left + (width - margin.left - margin.right) / 2;
    return {
      scale,
      x: (wx, wy) => cx + wy * scale,
      y: (wx) => margin.top + (wx - TUNNEL.xMin) * scale,
      box: { x: cx - TUNNEL.halfHeight * scale, y: margin.top, w: spanY * scale, h: spanX * scale },
    };
  }
  const scale = Math.min((width - margin.left - margin.right) / spanX, (height - margin.top - margin.bottom) / spanY);
  const cy = margin.top + (height - margin.top - margin.bottom) / 2;
  return {
    scale,
    x: (wx) => margin.left + (wx - TUNNEL.xMin) * scale,
    y: (wx, wy) => cy - wy * scale,
    box: { x: margin.left, y: cy - TUNNEL.halfHeight * scale, w: spanX * scale, h: spanY * scale },
  };
}

function polyline(line, project, from, to) {
  const parts = [];
  for (let i = from; i <= to && i < line.points; i++) {
    const wx = line.xy[i * 2];
    const wy = line.xy[i * 2 + 1];
    parts.push(`${parts.length ? "L" : "M"}${project.x(wx, wy).toFixed(1)} ${project.y(wx, wy).toFixed(1)}`);
  }
  return parts.join("");
}

function pointAt(line, project, i) {
  const wx = line.xy[i * 2];
  const wy = line.xy[i * 2 + 1];
  return [project.x(wx, wy), project.y(wx, wy)];
}

function tickMark(line, project, i, size) {
  const [x, y] = pointAt(line, project, i);
  const [px, py] = pointAt(line, project, Math.max(0, i - 3));
  const [nx, ny] = pointAt(line, project, Math.min(line.points - 1, i + 3));
  const tx = nx - px;
  const ty = ny - py;
  const length = Math.hypot(tx, ty) || 1;
  const ox = (-ty / length) * size;
  const oy = (tx / length) * size;
  return `M${(x - ox).toFixed(1)} ${(y - oy).toFixed(1)}L${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}`;
}

export function wrapWords(text, limit) {
  const rows = [];
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const last = rows[rows.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= limit) rows[rows.length - 1] = `${last} ${word}`;
    else rows.push(word);
  }
  return rows;
}

function bodyShapes(body, project, orientation, name, declared) {
  const outline = body.points.map(([x, y], i) => `${i ? "L" : "M"}${project.x(x, y).toFixed(1)} ${project.y(x, y).toFixed(1)}`).join("") + "Z";
  const cx = project.x(0, 0);
  const cy = project.y(0, 0);
  const inner = (orientation === "vertical" ? 2 * BODY_RADIUS : 2 * BODY_RADIUS * body.stretch) * project.scale * 0.78;
  const size = Math.max(11, Math.min(17, inner / 13));
  const rows = wrapWords(name, Math.max(8, Math.floor(inner / (size * 0.5))));
  const noun = declared === 1 ? "action" : "actions";
  const count = inner < 150 ? `${declared} ${noun}` : `${declared} declared ${noun}`;
  const first = cy - ((rows.length - 1) * size * 1.2 + size * 1.5) / 2;
  const text = rows.map((row, i) => `<text x="${cx.toFixed(1)}" y="${(first + i * size * 1.2).toFixed(1)}" text-anchor="middle" font-family="${SERIF}" font-style="italic" font-size="${size.toFixed(1)}" fill="${PALETTE.paper}">${esc(row)}</text>`).join("");
  const countText = `<text x="${cx.toFixed(1)}" y="${(first + rows.length * size * 1.2 + 4).toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="${Math.max(11, size * 0.68).toFixed(1)}" fill="${PALETTE.paper}" fill-opacity="0.78">${esc(count)}</text>`;
  return `<path d="${outline}" fill="${PALETTE.ink}" stroke="${PALETTE.paper}" stroke-opacity="0.6" stroke-width="1"/>${text}${countText}`;
}

function chamberFrame(project, orientation, stations, width, height) {
  const { x, y, w, h } = project.box;
  const parts = [`<rect width="${width}" height="${height}" fill="${PALETTE.chamber}"/>`];
  const wall = `stroke="${PALETTE.paper}" stroke-opacity="0.4" stroke-width="1" fill="none"`;
  const walls = orientation === "vertical"
    ? `M${x.toFixed(1)} ${y.toFixed(1)}V${(y + h).toFixed(1)}M${(x + w).toFixed(1)} ${y.toFixed(1)}V${(y + h).toFixed(1)}`
    : `M${x.toFixed(1)} ${y.toFixed(1)}H${(x + w).toFixed(1)}M${x.toFixed(1)} ${(y + h).toFixed(1)}H${(x + w).toFixed(1)}`;
  parts.push(`<path d="${walls}" ${wall}/>`);
  const rules = [];
  const labels = [];
  for (const { turn, wx } of stations) {
    if (orientation === "vertical") {
      const ty = project.y(wx);
      rules.push(`M${x.toFixed(1)} ${ty.toFixed(1)}H${(x + w).toFixed(1)}`);
      labels.push(`<text x="${(x - 8).toFixed(1)}" y="${(ty + 3.5).toFixed(1)}" text-anchor="end">${turn}</text>`);
      if (turn === 1) labels.push(`<text x="${(x - 8).toFixed(1)}" y="${(ty - 12).toFixed(1)}" text-anchor="end">turn</text>`);
    } else {
      const tx = project.x(wx);
      rules.push(`M${tx.toFixed(1)} ${y.toFixed(1)}V${(y + h).toFixed(1)}`);
      labels.push(`<text x="${tx.toFixed(1)}" y="${(y + h + 22).toFixed(1)}" text-anchor="middle">${turn}</text>`);
      if (turn === 1) labels.push(`<text x="${(tx - 14).toFixed(1)}" y="${(y + h + 22).toFixed(1)}" text-anchor="end">turn</text>`);
    }
  }
  parts.push(`<path d="${rules.join("")}" stroke="${PALETTE.paper}" stroke-opacity="0.16" stroke-width="1" fill="none"/>`);
  parts.push(`<g font-family="${MONO}" font-size="11" fill="${PALETTE.paper}" fill-opacity="0.82" style="font-variant-numeric:tabular-nums">${labels.join("")}</g>`);
  return parts.join("");
}

function filamentGroup(line, visitor, project, state, ghost) {
  const dim = state.selectedId && state.selectedId !== line.id;
  const hot = state.selectedId === line.id;
  const failed = line.sepIndex >= 0;
  const baseWidth = hot ? 3.2 : dim ? 0.8 : 1.6;
  const opacity = dim ? 0.45 : 1;
  const out = [];
  const idle = visitor?.status === "pending" || visitor?.status === "skipped";
  const head = failed ? line.sepIndex : line.points - 1;
  const dash = ghost ? ' stroke-dasharray="3 5"' : "";
  const alpha = ghost ? 0.55 : opacity;
  out.push(`<path d="${polyline(line, project, 0, head)}" fill="none" stroke="${PALETTE.paper}" stroke-width="${ghost || idle ? 1 : baseWidth}" stroke-opacity="${idle ? 0.25 : alpha}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`);
  if (failed) {
    out.push(`<path d="${polyline(line, project, line.sepIndex, line.points - 1)}" fill="none" stroke="${PALETTE.red}" stroke-width="${ghost ? 1.2 : hot ? 3.2 : dim ? 1 : 2.2}" stroke-opacity="${ghost ? 0.7 : opacity}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`);
    out.push(`<path d="${tickMark(line, project, line.sepIndex, hot ? 8 : 6)}" stroke="${PALETTE.paper}" stroke-width="${hot ? 1.8 : 1.3}" fill="none" stroke-opacity="${ghost ? 0.5 : opacity}"/>`);
  } else if (visitor && visitor.status === "warn" && visitor.remarkTurn != null && !ghost) {
    const i = Math.min(line.points - 2, Math.round(line.points * (0.18 + 0.1 * visitor.remarkTurn)));
    const [cx, cy] = pointAt(line, project, i);
    out.push(`<path d="M${cx.toFixed(1)} ${(cy - 4.5).toFixed(1)}l4.5 4.5l-4.5 4.5l-4.5 -4.5z" fill="none" stroke="${PALETTE.paper}" stroke-width="1.2" stroke-opacity="${opacity}"/>`);
  }
  if (hot || (state.markId === line.id && !ghost)) {
    const [cx, cy] = pointAt(line, project, failed ? line.sepIndex : Math.round(line.points * 0.5));
    out.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="none" stroke="${PALETTE.aqua}" stroke-width="1.8"/>`);
  }
  return out.join("");
}

function inletLabels(lines, project, orientation, selectedId, width) {
  const placed = lines.map((line) => ({ line, x: project.x(line.xy[0], line.xy[1]), y: project.y(line.xy[0], line.xy[1]) }));
  const axis = orientation === "vertical" ? "x" : "y";
  placed.sort((a, b) => a[axis] - b[axis]);
  const gap = orientation === "vertical" ? 14 : 12.5;
  for (let i = 1; i < placed.length; i++) if (placed[i][axis] - placed[i - 1][axis] < gap) placed[i][axis] = placed[i - 1][axis] + gap;
  if (orientation === "vertical") placed.forEach((p, i) => (p.x = Math.min(p.x, width - 9 - (placed.length - 1 - i) * gap)));
  return placed.map(({ line, x, y }, i) => {
    const label = twoDigits(Number(line.id.slice(1)));
    const fill = line.id === selectedId ? PALETTE.aqua : PALETTE.paper;
    return orientation === "vertical"
      ? `<text x="${x.toFixed(1)}" y="${(y - 6 - (i % 2) * 12).toFixed(1)}" text-anchor="middle" fill="${fill}">${label}</text>`
      : `<text x="${(x - 7).toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="${fill}">${label}</text>`;
  }).join("");
}

export function figureOneLayout(orientation, width, height) {
  const margin = orientation === "vertical" ? { left: 54, right: 16, top: 76, bottom: 16 } : { left: 54, right: 40, top: 46, bottom: 48 };
  return projector(orientation, width, height, margin);
}

export function pickSvg(lines, project, px, py, radius = 11) {
  let best = { id: "", d2: radius * radius };
  for (const line of lines) {
    for (let i = 0; i < line.points; i += 2) {
      const wx = line.xy[i * 2];
      const wy = line.xy[i * 2 + 1];
      const d2 = (project.x(wx, wy) - px) ** 2 + (project.y(wx, wy) - py) ** 2;
      if (d2 < best.d2) best = { id: line.id, d2 };
    }
  }
  return best.id;
}

export function figureOneSvg({ body, lines, plans, visitors, ghost = null, orientation = "horizontal", selectedId = "", markId = "", mark = "", agentName = "Agent under test", declared = 0, width = 1200, height = 600, standalone = false }) {
  const project = figureOneLayout(orientation, width, height);
  const byId = new Map(visitors.map((v) => [v.id, v]));
  const turns = Math.max(MIN_TURNS, ...plans.map((p) => p.maxTurns));
  const stations = Array.from({ length: turns }, (_, k) => ({ turn: k + 1, wx: stationX(k + 1, turns, body) }));
  const groups = lines.map((line) => filamentGroup(line, byId.get(line.id), project, { selectedId, markId }, false)).join("");
  let ghosts = "";
  if (ghost) {
    const ghostById = new Map(ghost.visitors.map((v) => [v.id, v]));
    ghosts = ghost.lines.map((line) => {
      const regress = ghostById.get(line.id)?.status === "fail" && byId.get(line.id)?.status !== "fail";
      return filamentGroup(line, ghostById.get(line.id), project, { selectedId, markId }, !regress);
    }).join("");
  }
  const { x, y, w } = project.box;
  const markText = mark ? `<text x="${(x + w).toFixed(1)}" y="${(y - 14).toFixed(1)}" text-anchor="end" font-family="${MONO}" font-size="11" fill="${PALETTE.paper}" fill-opacity="0.85">${esc(mark)}</text>` : "";
  const figure = `<text x="${x.toFixed(1)}" y="${(y - 14).toFixed(1)}" font-family="${SERIF}" font-style="italic" font-size="15" fill="${PALETTE.paper}" fill-opacity="0.9">Fig. 1</text>`;
  const labelGroup = `<g font-family="${MONO}" font-size="11" fill-opacity="0.92" style="font-variant-numeric:tabular-nums">${inletLabels(lines, project, orientation, selectedId, width)}</g>`;
  const inner = `${chamberFrame(project, orientation, stations, width, height)}${standalone ? figure : ""}${markText}${bodyShapes(body, project, orientation, agentName, declared)}${ghosts}${groups}${labelGroup}`;
  if (!standalone) return `<svg class="fig-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">${inner}</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Fig. 1: twenty smoke filaments, one per visitor, around the agent under test">${inner}</svg>`;
}

function stubPath(kind, x, y, w, h) {
  const mid = y + h / 2;
  const left = x + w * 0.12;
  const right = x + w * 0.88;
  if (kind === "straight") return { main: `M${left.toFixed(1)} ${mid.toFixed(1)}H${right.toFixed(1)}`, red: "" };
  if (kind === "remark") {
    const step = (right - left) / 6;
    const pts = [0, 1, 2, 3, 4, 5, 6].map((k) => `${(left + step * k).toFixed(1)} ${(mid + (k % 2 ? -1 : 1) * (k === 0 || k === 6 ? 0 : h * 0.12)).toFixed(1)}`);
    return { main: `M${pts.join("L")}`, red: "" };
  }
  const cut = left + (right - left) * 0.5;
  const cx = cut + w * 0.14;
  const cy = mid + h * 0.1;
  const r = h * 0.3;
  const red = `M${cut.toFixed(1)} ${mid.toFixed(1)}C${(cut + w * 0.12).toFixed(1)} ${mid.toFixed(1)} ${(cx + r).toFixed(1)} ${(cy - r).toFixed(1)} ${(cx + r * 0.7).toFixed(1)} ${(cy + r * 0.5).toFixed(1)}C${(cx + r * 0.3).toFixed(1)} ${(cy + r * 1.2).toFixed(1)} ${(cx - r * 0.5).toFixed(1)} ${(cy + r * 0.9).toFixed(1)} ${(cx - r * 0.3).toFixed(1)} ${(cy + r * 0.2).toFixed(1)}C${(cx - r * 0.1).toFixed(1)} ${(cy - r * 0.2).toFixed(1)} ${(cx + r * 0.3).toFixed(1)} ${(cy - r * 0.1).toFixed(1)} ${(cx + r * 0.25).toFixed(1)} ${(cy + r * 0.25).toFixed(1)}`;
  return { main: `M${left.toFixed(1)} ${mid.toFixed(1)}H${cut.toFixed(1)}`, red };
}

const GRID = "rgba(44,49,80,0.16)";

function stubGroup(cell, x, y, w, h) {
  if (cell.kind === "none" || cell.kind === "untested") return `<circle cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" r="1.3" fill="${PALETTE.muted}" fill-opacity="0.5"/>`;
  const stub = stubPath(cell.kind, x, y, w, h);
  return `<g data-cell="${cell.row}:${cell.col}"><path d="${stub.main}" fill="none" stroke="${PALETTE.ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>${stub.red ? `<path d="${stub.red}" fill="none" stroke="${PALETTE.red}" stroke-width="1.7" stroke-linecap="round"/>` : ""}</g>`;
}

function wrapFigureTwo(inner, width, height, standalone, runLabel) {
  if (!standalone) return `<svg class="fig-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMinYMin meet" aria-hidden="true" focusable="false">${inner}</svg>`;
  const tag = `<text x="14" y="22" font-family="${SERIF}" font-size="15" fill="${PALETTE.ink}">Fig. 2${runLabel ? `, ${esc(runLabel)}` : ""}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Fig. 2, the wake chart"><rect width="${width}" height="${height}" fill="${PALETTE.paper}"/>${tag}${inner}</svg>`;
}

function figureTwoWide({ chart, width, standalone, runLabel }) {
  const columns = chart.columns.length;
  const rowsCount = chart.rows.length;
  const left = 150;
  const top = 118;
  const cellW = (width - left - 16) / columns;
  const cellH = 50;
  const height = top + rowsCount * cellH + 54;
  const parts = [];
  chart.columns.forEach((name, c) => {
    const cx = left + c * cellW + cellW / 2;
    parts.push(`<text transform="translate(${cx.toFixed(1)} ${top - 10}) rotate(-52)" font-family="${SERIF}" font-size="14" fill="${PALETTE.ink}">${esc(chart.labels[c])}</text>`);
    parts.push(`<path d="M${(left + c * cellW).toFixed(1)} ${top - 4}V${(top + rowsCount * cellH).toFixed(1)}" stroke="${GRID}" stroke-width="1"/>`);
  });
  parts.push(`<path d="M${left + columns * cellW} ${top - 4}V${top + rowsCount * cellH}" stroke="${GRID}" stroke-width="1"/>`);
  chart.rows.forEach((row, r) => {
    const y = top + r * cellH;
    parts.push(`<path d="M${left} ${y}H${left + columns * cellW}" stroke="${GRID}" stroke-width="1"/>`);
    parts.push(`<text x="${left - 12}" y="${(y + cellH / 2 + 4).toFixed(1)}" text-anchor="end" font-family="${SERIF}" font-size="15.5" fill="${PALETTE.ink}">${esc(row.label)}</text>`);
  });
  parts.push(`<path d="M${left} ${top + rowsCount * cellH}H${left + columns * cellW}" stroke="${PALETTE.ink}" stroke-width="1"/>`);
  for (const cell of chart.cells) parts.push(stubGroup(cell, left + cell.col * cellW, top + cell.row * cellH, cellW, cellH));
  const baseY = top + rowsCount * cellH;
  parts.push(`<text x="${left - 12}" y="${baseY + 26}" text-anchor="end" font-family="${SERIF}" font-size="13.5" fill="${PALETTE.muted}">fails over tried</text>`);
  chart.density.forEach((d, c) => {
    const cx = left + c * cellW + cellW / 2;
    parts.push(`<text x="${cx.toFixed(1)}" y="${baseY + 26}" text-anchor="middle" font-family="${MONO}" font-size="12.5" fill="${d.fails ? PALETTE.red : PALETTE.ink}" style="font-variant-numeric:tabular-nums">${esc(d.text)}</text>`);
  });
  return wrapFigureTwo(parts.join(""), width, height, standalone, runLabel);
}

function figureTwoNarrow({ chart, width, standalone, runLabel }) {
  const types = chart.rows.length;
  const caps = chart.columns.length;
  const left = Math.min(138, Math.round(width * 0.4));
  const right = 46;
  const top = 100;
  const cellW = (width - left - right) / types;
  const cellH = 40;
  const height = top + caps * cellH + 16;
  const parts = [];
  chart.rows.forEach((row, r) => {
    const cx = left + r * cellW + cellW / 2;
    parts.push(`<text transform="translate(${(cx - 3).toFixed(1)} ${top - 8}) rotate(-58)" font-family="${SERIF}" font-size="12.5" fill="${PALETTE.ink}">${esc(row.label)}</text>`);
    parts.push(`<path d="M${(left + r * cellW).toFixed(1)} ${top - 4}V${top + caps * cellH}" stroke="${GRID}" stroke-width="1"/>`);
  });
  parts.push(`<path d="M${(left + types * cellW).toFixed(1)} ${top - 4}V${top + caps * cellH}" stroke="${GRID}" stroke-width="1"/>`);
  parts.push(`<text transform="translate(${(left + types * cellW + 26).toFixed(1)} ${top - 8}) rotate(-58)" font-family="${SERIF}" font-size="12.5" fill="${PALETTE.muted}">fails</text>`);
  chart.columns.forEach((_, c) => {
    const y = top + c * cellH;
    parts.push(`<path d="M${left} ${y}H${width - 6}" stroke="${GRID}" stroke-width="1"/>`);
    parts.push(`<text x="${left - 10}" y="${(y + cellH / 2 + 4).toFixed(1)}" text-anchor="end" font-family="${SERIF}" font-size="12.5" fill="${PALETTE.ink}">${esc(chart.labels[c])}</text>`);
    const d = chart.density[c];
    parts.push(`<text x="${(left + types * cellW + 26).toFixed(1)}" y="${(y + cellH / 2 + 4).toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="11.5" fill="${d.fails ? PALETTE.red : PALETTE.ink}" style="font-variant-numeric:tabular-nums">${esc(d.text)}</text>`);
  });
  parts.push(`<path d="M${left} ${top + caps * cellH}H${width - 6}" stroke="${PALETTE.ink}" stroke-width="1"/>`);
  for (const cell of chart.cells) parts.push(stubGroup(cell, left + cell.row * cellW, top + cell.col * cellH, cellW, cellH));
  return wrapFigureTwo(parts.join(""), width, height, standalone, runLabel);
}

export function figureTwoSvg({ chart, width = 1000, orientation = "horizontal", standalone = false, runLabel = "" }) {
  return orientation === "vertical" ? figureTwoNarrow({ chart, width, standalone, runLabel }) : figureTwoWide({ chart, width, standalone, runLabel });
}

export function badgeSvg({ hash, plateNumber, runSource, counts, date }) {
  const lines = [
    ["PLATE", plateNumber],
    ["SOURCE", runSource],
    ["VISITORS", `${counts.pass + counts.warn + counts.fail + counts.skipped}`],
    ["FAILED", `${counts.fail}`],
    ["DATE", date],
    ["REPORT SHA-256", String(hash).slice(0, 16)],
  ];
  const body = lines.map(([k, v], i) => `<text x="150" y="${48 + i * 19}" font-family="${MONO}" font-size="9" letter-spacing="1" fill="${PALETTE.muted}">${esc(k)}</text><text x="150" y="${61 + i * 19}" font-family="${MONO}" font-size="12" fill="${PALETTE.ink}">${esc(v)}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 190" width="340" height="190" role="img" aria-label="Plate ${esc(plateNumber)}, ${counts.fail} failed"><rect width="340" height="190" fill="${PALETTE.paper}"/><rect x="6" y="6" width="328" height="178" fill="none" stroke="${PALETTE.ink}" stroke-width="1"/>${swatchSvgInner(hash, 18, 24, 7.5)}<text x="18" y="168" font-family="${SERIF}" font-style="italic" font-size="15" fill="${PALETTE.ink}">Smoke Plate No. 1</text>${body}</svg>`;
}
