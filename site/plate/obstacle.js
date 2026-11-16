export const BODY_RADIUS = 1.12;
export const BODY_STRETCH = 1.25;
export const OUTLINE_POINTS = 144;

export function silhouette() {
  const points = Array.from({ length: OUTLINE_POINTS }, (_, i) => {
    const angle = (i / OUTLINE_POINTS) * Math.PI * 2;
    return [Math.cos(angle) * BODY_RADIUS * BODY_STRETCH, Math.sin(angle) * BODY_RADIUS];
  });
  return { points, stretch: BODY_STRETCH, meanRadius: BODY_RADIUS };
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
