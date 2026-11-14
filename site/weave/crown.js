export const CONTROL_POINTS = [
  [0, 1.0], [0.3, 0.985], [0.58, 0.92], [0.78, 0.78], [0.9, 0.55],
  [0.95, 0.3], [0.98, 0.1], [1.12, 0.03], [1.5, 0.0], [1.85, 0.05], [2.1, 0.16],
];

export const BRIM_RADIUS = 2.1;
export const CROWN_HEIGHT = 1.0;
export const FIRST_RING = 0.015;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export function sampleProfile(samples = 480) {
  const pts = CONTROL_POINTS;
  const dense = [];
  for (let seg = 0; seg < pts.length - 1; seg++) {
    const p0 = pts[Math.max(0, seg - 1)];
    const p1 = pts[seg];
    const p2 = pts[seg + 1];
    const p3 = pts[Math.min(pts.length - 1, seg + 2)];
    for (let n = 0; n < 40; n++) {
      const t = n / 40;
      dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  dense.push(pts[pts.length - 1]);
  const cumulative = [0];
  for (let i = 1; i < dense.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const length = cumulative.at(-1);
  const r = new Float32Array(samples + 1);
  const z = new Float32Array(samples + 1);
  let j = 0;
  for (let n = 0; n <= samples; n++) {
    const target = (n / samples) * length;
    while (j < cumulative.length - 2 && cumulative[j + 1] < target) j++;
    const span = cumulative[j + 1] - cumulative[j] || 1;
    const t = (target - cumulative[j]) / span;
    r[n] = dense[j][0] + (dense[j + 1][0] - dense[j][0]) * t;
    z[n] = dense[j][1] + (dense[j + 1][1] - dense[j][1]) * t;
  }
  return { r, z, length, samples };
}

export function at(profile, s) {
  const f = Math.min(1, Math.max(0, s)) * profile.samples;
  const i = Math.min(profile.samples - 1, Math.floor(f));
  const t = f - i;
  const r = profile.r[i] + (profile.r[i + 1] - profile.r[i]) * t;
  const z = profile.z[i] + (profile.z[i + 1] - profile.z[i]) * t;
  const dr = profile.r[i + 1] - profile.r[i];
  const dz = profile.z[i + 1] - profile.z[i];
  const norm = Math.hypot(dr, dz) || 1;
  return { r, z, dr: dr / norm, dz: dz / norm };
}

export function cellFrame(profile, { k, i, rings, strands }) {
  const pitch = (1 - FIRST_RING) / (rings + 1);
  const s = FIRST_RING + (k + i / strands + 0.5) * pitch;
  const theta = (2 * Math.PI * i) / strands;
  const p = at(profile, s);
  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  const P = [p.r * c, p.z, p.r * sn];
  const T = [-sn, 0, c];
  const W = [p.dr * c, p.dz, p.dr * sn];
  const N = [
    T[1] * W[2] - T[2] * W[1],
    T[2] * W[0] - T[0] * W[2],
    T[0] * W[1] - T[1] * W[0],
  ];
  const nl = Math.hypot(...N) || 1;
  const pitchReal = pitch * profile.length;
  const arc = (2 * Math.PI * Math.max(p.r, 0.05)) / strands;
  return { P, T, W, N: N.map((v) => v / nl), pitchReal, arc, s, theta, geo: [p.r, p.z, p.dr, p.dz] };
}
