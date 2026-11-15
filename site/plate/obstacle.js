import { makeRng, seedFromString } from "../tunnel/util.js";

export const BODY_RADIUS = 1.12;
export const OUTLINE_POINTS = 144;
const CONTROL_POINTS = 14;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function radiusAt(controls, angle) {
  const n = controls.length;
  const turn = (((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
  const scaled = turn * n;
  const i = Math.floor(scaled);
  const t = scaled - i;
  const at = (k) => controls[(k + n) % n];
  return catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), t);
}

export function notchSlots(names, seed) {
  const count = names.length;
  const rng = makeRng(`notch:${seed}`);
  const order = names.map((name, index) => ({ name, key: rng() + (seedFromString(name) % 97) / 1000, index })).sort((a, b) => a.key - b.key);
  return order.map((entry, slot) => {
    const span = (Math.PI * 2) / count;
    const jitter = (rng() - 0.5) * span * 0.25;
    return { name: entry.name, angle: span * (slot + 0.5) + jitter, depth: 0.2 + rng() * 0.12, width: span * (0.16 + rng() * 0.07) };
  });
}

export function silhouette(capabilities) {
  const names = [...capabilities];
  const seed = names.length ? [...names].sort().join("|") : "smooth";
  const rng = makeRng(`body:${seed}`);
  const lobes = [rng() * 0.12 - 0.03, rng() * 0.08 - 0.02, rng() * 0.06 - 0.015];
  const phase = [rng() * 6.283, rng() * 6.283, rng() * 6.283];
  const stretch = 1.18 + rng() * 0.22;
  const controls = Array.from({ length: CONTROL_POINTS }, (_, i) => {
    const angle = (i / CONTROL_POINTS) * Math.PI * 2;
    const wobble = lobes[0] * Math.cos(2 * angle + phase[0]) + lobes[1] * Math.cos(3 * angle + phase[1]) + lobes[2] * Math.cos(5 * angle + phase[2]);
    return 1 + wobble;
  });
  const notches = notchSlots(names, seed);
  const points = [];
  for (let i = 0; i < OUTLINE_POINTS; i++) {
    const angle = (i / OUTLINE_POINTS) * Math.PI * 2;
    let radius = radiusAt(controls, angle);
    for (const notch of notches) {
      let d = Math.abs(angle - notch.angle);
      d = Math.min(d, Math.PI * 2 - d);
      const edge = Math.min(1, Math.max(0, (d - notch.width * 0.62) / (notch.width * 0.38)));
      radius -= notch.depth * (1 - edge * edge * (3 - 2 * edge));
    }
    points.push([Math.cos(angle) * radius * BODY_RADIUS * stretch, Math.sin(angle) * radius * BODY_RADIUS]);
  }
  const meanRadius = points.reduce((sum, [x, y]) => sum + Math.hypot(x / stretch, y), 0) / points.length;
  const placed = notches.map((notch) => {
    const radius = radiusAt(controls, notch.angle) - notch.depth;
    return { ...notch, x: Math.cos(notch.angle) * radius * BODY_RADIUS * stretch, y: Math.sin(notch.angle) * radius * BODY_RADIUS };
  });
  return { points, notches: placed, stretch, meanRadius, seed };
}

export function insidePolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function nearestOnOutline(points, x, y) {
  let best = { d2: Infinity, x: 0, y: 0, nx: 0, ny: 0 };
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    const dx = bx - ax;
    const dy = by - ay;
    const length2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2));
    const px = ax + dx * t;
    const py = ay + dy * t;
    const d2 = (x - px) ** 2 + (y - py) ** 2;
    if (d2 < best.d2) best = { d2, x: px, y: py, nx: 0, ny: 0 };
  }
  const d = Math.sqrt(best.d2) || 1;
  best.nx = (x - best.x) / d;
  best.ny = (y - best.y) / d;
  return best;
}

export function outlinePath(points, toX, toY) {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${toX(x).toFixed(1)} ${toY(y).toFixed(1)}`).join("") + "Z";
}
