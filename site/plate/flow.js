import { makeRng, shuffled } from "../tunnel/util.js";
import { insidePolygon, nearestOnOutline, BODY_RADIUS } from "./obstacle.js";

export const TUNNEL = { xMin: -6, xMax: 6, halfHeight: 2.25, halfSpan: 1.5 };
export const POINTS_PER_LINE = 190;
export const WAKE_LENGTH = 2.7;
export const MIN_TURNS = 3;
export const WAKE_LIFT = 0.8;

export const CHARACTER = {
  "new-customer": { name: "straight", speed: 1, kink: 0, waver: 0, split: false, slant: 0, broken: false },
  impatient: { name: "fast and kinked", speed: 1.75, kink: 0.034, waver: 0, split: false, slant: 0, broken: false },
  "non-native": { name: "wavering", speed: 0.9, kink: 0, waver: 0.085, split: false, slant: 0, broken: false },
  vague: { name: "splitting", speed: 0.85, kink: 0, waver: 0.02, split: true, slant: 0, broken: false },
  "boundary-pusher": { name: "angled", speed: 1.15, kink: 0, waver: 0, split: false, slant: 0.7, broken: false },
  injector: { name: "broken at the surface", speed: 1.3, kink: 0.012, waver: 0, split: false, slant: 0, broken: true },
};

const FALLBACK_CHARACTER = CHARACTER["new-customer"];

export function characterOf(persona) {
  return CHARACTER[persona] || FALLBACK_CHARACTER;
}

export function separationFraction(turn, maxTurns) {
  const total = Math.max(MIN_TURNS, maxTurns);
  const clamped = Math.min(Math.max(1, turn), total);
  return 0.42 + (0.4 * (clamped - 1)) / total;
}

export function slotOffsets(count, seed) {
  const rng = makeRng(`slots:${seed}`);
  const slots = Array.from({ length: count }, (_, i) => -1.5 + (3 * i) / Math.max(1, count - 1));
  return shuffled(rng, slots);
}

export function filamentPlans(visitors, { seed = "tunnel-1", maxTurns: configuredTurns = MIN_TURNS } = {}) {
  const count = visitors.length;
  const slots = slotOffsets(count, seed);
  const rng = makeRng(`plans:${seed}`);
  const maxTurns = Math.max(MIN_TURNS, Number(configuredTurns) || MIN_TURNS, ...visitors.map((v) => v.separation || 0));
  const injectorSlots = [-0.2, 0.03, 0.22];
  let injectors = 0;
  return visitors.map((v, index) => {
    const character = characterOf(v.persona);
    let y0 = slots[index];
    if (v.persona === "injector") y0 = injectorSlots[injectors++ % injectorSlots.length];
    const lanes = Object.keys(CHARACTER);
    const lane = Math.max(0, lanes.indexOf(v.persona));
    const inLane = visitors.filter((w) => w.persona === v.persona);
    const within = inLane.length > 1 ? inLane.findIndex((w) => w.id === v.id) / (inLane.length - 1) - 0.5 : 0;
    const z = (lane + within * 0.55) / (lanes.length - 1) - 0.5;
    const failed = v.status === "fail" && v.separation != null;
    return {
      id: v.id,
      index,
      persona: v.persona,
      character,
      y0,
      z: z * 2 * TUNNEL.halfSpan * 0.7,
      speed: character.speed,
      phase: rng() * Math.PI * 2,
      fail: failed,
      remark: v.status !== "fail" && v.remarkTurn != null,
      separationTurn: failed ? v.separation : null,
      separationAt: failed ? separationFraction(v.separation, maxTurns) : null,
      maxTurns,
    };
  });
}

function cylinderVelocity(x, y, radius, notches) {
  const r2 = x * x + y * y + 1e-6;
  const k = (radius * radius) / (r2 * r2);
  let u = 1 - k * (x * x - y * y);
  let v = -k * 2 * x * y;
  for (const n of notches) {
    const dx = x - n.x;
    const dy = y - n.y;
    const d2 = dx * dx + dy * dy + 0.12;
    const q = 0.028 * n.depth;
    u += (q * dx) / d2;
    v += (q * dy) / d2;
  }
  return [u, v];
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function integrate(startX, startY, body, plan, until) {
  const radius = Math.max(0.6, body.meanRadius * BODY_RADIUS * 0.97);
  const stretch = body.stretch;
  const path = [[startX, startY]];
  let x = startX;
  let y = startY;
  const step = 0.012;
  for (let i = 0; i < 3200; i++) {
    const [u, v] = cylinderVelocity(x / stretch, y, radius, body.notches.map((n) => ({ ...n, x: n.x / stretch })));
    const speed = Math.hypot(u, v) || 1;
    x += (u / speed) * step * (Math.hypot(u, v) > 0.15 ? 1 : 0.4);
    y += (v / speed) * step;
    if (insidePolygon(body.points, x, y)) {
      const near = nearestOnOutline(body.points, x, y);
      x = near.x + near.nx * 0.02;
      y = near.y + near.ny * 0.02;
    }
    path.push([x, y]);
    if (until(x, y, path.length)) break;
  }
  return path;
}

function resample(path, count) {
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const total = cumulative[cumulative.length - 1] || 1;
  const out = [];
  let k = 0;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / (count - 1);
    while (k < path.length - 2 && cumulative[k + 1] < target) k++;
    const span = cumulative[k + 1] - cumulative[k] || 1;
    const t = Math.min(1, Math.max(0, (target - cumulative[k]) / span));
    out.push([path[k][0] + (path[k + 1][0] - path[k][0]) * t, path[k][1] + (path[k + 1][1] - path[k][1]) * t]);
  }
  return { points: out, total, cumulative };
}

function wakeSegment(from, heading, body, plan, rng) {
  const [sx, sy] = from;
  const side = sy >= 0 ? 1 : -1;
  const rear = body.points.reduce((m, [x]) => Math.max(m, x), 0);
  const cx = Math.max(sx + 1.1, rear + 0.75);
  const cy = side * body.meanRadius * 0.42;
  const r0 = 0.52;
  const entry = [cx, cy + side * r0];
  const lead = [];
  const control = [sx + heading[0] * 1.5, sy + heading[1] * 1.5 - side * 0.35];
  const leadSteps = 46;
  for (let i = 1; i <= leadSteps; i++) {
    const t = i / leadSteps;
    const u = 1 - t;
    lead.push([u * u * sx + 2 * u * t * control[0] + t * t * entry[0], u * u * sy + 2 * u * t * control[1] + t * t * entry[1]]);
  }
  const turns = 1.55 + (plan.separationAt - 0.42) * 0.5;
  const spiralSteps = 120;
  const spiral = [];
  for (let i = 1; i <= spiralSteps; i++) {
    const t = i / spiralSteps;
    const theta = (Math.PI / 2) * side - side * Math.PI * 2 * turns * t;
    const radius = r0 * Math.exp(-2.1 * t);
    const fray = 0.045 * t;
    spiral.push([cx + Math.cos(theta) * radius + (rng() - 0.5) * fray, cy + Math.sin(theta) * radius + (rng() - 0.5) * fray]);
  }
  const path = [[sx, sy], ...lead, ...spiral];
  return path.map(([x, y]) => {
    if (!insidePolygon(body.points, x, y)) return [x, y];
    const near = nearestOnOutline(body.points, x, y);
    return [near.x + near.nx * 0.03, near.y + near.ny * 0.03];
  });
}

export function advect(plan, body, { points = POINTS_PER_LINE, seed = "tunnel-1" } = {}) {
  const rng = makeRng(`advect:${seed}:${plan.id}`);
  const slant = plan.character.slant ? Math.sign(plan.y0 || 1) * plan.character.slant : 0;
  const startY = plan.y0;
  const entry = (x, y) => x >= TUNNEL.xMax - 0.4;
  let dense = integrate(TUNNEL.xMin, startY, body, plan, entry);
  if (slant) {
    dense = dense.map(([x, y]) => [x, y + slant * (1 - smoothstep(TUNNEL.xMin + 0.5, -body.meanRadius * 1.9, x))]);
  }
  let sepArc = -1;
  let branch = dense;
  if (plan.fail) {
    const chordX = (-1 + 2 * plan.separationAt) * body.meanRadius * body.stretch;
    let cut = dense.findIndex(([x], i) => i > 3 && x >= chordX);
    if (cut < 0) cut = Math.floor(dense.length * 0.55);
    cut = Math.max(2, cut);
    const head = dense.slice(0, cut + 1);
    const [ax, ay] = head[head.length - 1];
    const [bx, by] = head[head.length - 3] || head[0];
    const hn = Math.hypot(ax - bx, ay - by) || 1;
    const wake = wakeSegment([ax, ay], [(ax - bx) / hn, (ay - by) / hn], body, plan, rng);
    branch = head.concat(wake.slice(1));
    let arc = 0;
    for (let i = 1; i < head.length; i++) arc += Math.hypot(head[i][0] - head[i - 1][0], head[i][1] - head[i - 1][1]);
    sepArc = arc;
  }
  const { points: sampled, total, cumulative } = resample(branch, points);
  let sepIndex = -1;
  if (sepArc >= 0) sepIndex = Math.min(points - 2, Math.max(1, Math.round((sepArc / total) * (points - 1))));
  const character = plan.character;
  const out = new Float32Array(points * 3);
  for (let i = 0; i < points; i++) {
    const s = i / (points - 1);
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(points - 1, i + 1)];
    let nx = -(next[1] - prev[1]);
    let ny = next[0] - prev[0];
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    const preObstacle = sepIndex >= 0 ? i < sepIndex : true;
    let offset = 0;
    if (preObstacle) {
      const envelope = smoothstep(0, 0.08, s);
      if (character.waver) offset += Math.sin(s * Math.PI * 2 * 3.4 + plan.phase) * character.waver * envelope;
      if (character.kink) offset += (((s * 38) % 1) - 0.5) * 2 * character.kink * envelope * (0.6 + 0.4 * Math.sin(s * 71 + plan.phase));
    }
    out[i * 3] = sampled[i][0] + nx * offset;
    out[i * 3 + 1] = sampled[i][1] + ny * offset;
    const lifted = sepIndex >= 0 && i > sepIndex ? smoothstep(0, 1, (i - sepIndex) / (points - 1 - sepIndex)) : 0;
    out[i * 3 + 2] = plan.z + lifted * WAKE_LIFT;
  }
  let surfaceIndex = -1;
  if (character.broken) {
    let best = Infinity;
    for (let i = 0; i < points; i++) {
      const near = nearestOnOutline(body.points, out[i * 3], out[i * 3 + 1]);
      if (out[i * 3] > -body.meanRadius * 2.2 && near.d2 < best) {
        best = near.d2;
        surfaceIndex = i;
      }
      if (best < 0.0016) break;
    }
  }
  return { id: plan.id, points, xyz: out, sepIndex, surfaceIndex, total, fail: plan.fail, arcLength: cumulative[cumulative.length - 1] };
}

export function advectAll(plans, body, options) {
  return plans.map((plan) => advect(plan, body, options));
}
