import { HALF_L, HALF_W } from './constants.js';

const CORNERS = [[HALF_L, HALF_W], [HALF_L, -HALF_W], [-HALF_L, -HALF_W], [-HALF_L, HALF_W]];
const toLocal = (p, x, y, c, s) => [(p[0] - x) * c + (p[1] - y) * s, (p[1] - y) * c - (p[0] - x) * s];

function segPointDist(a, b, p) {
  const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
}

const ptBoxDist = p => Math.hypot(Math.max(0, Math.abs(p[0]) - HALF_L), Math.max(0, Math.abs(p[1]) - HALF_W));

// SAT over the box axes and the segment normal, returning the minimum translation distance.
// Use the MTD, not the intersection length: on its own normal the segment projects to a
// single point, whose intersection length with the box is always zero even when inside.
function depth(a, b) {
  const nx = a[1] - b[1], ny = b[0] - a[0], L = Math.hypot(nx, ny) || 1;
  let min = Infinity;
  for (const [ux, uy] of [[1, 0], [0, 1], [nx / L, ny / L]]) {
    const r = HALF_L * Math.abs(ux) + HALF_W * Math.abs(uy);
    const pa = a[0] * ux + a[1] * uy, pb = b[0] * ux + b[1] * uy;
    const lo = Math.min(pa, pb), hi = Math.max(pa, pb);
    if (hi < -r || lo > r) return 0;
    min = Math.min(min, r - lo, hi + r);
  }
  return min;
}

const boxSegDist = (a, b) => Math.min(ptBoxDist(a), ptBoxDist(b), ...CORNERS.map(c => segPointDist(a, b, c)));

// Oriented-rectangle footprint against the segment list. Never a capsule: the test is 82.5 mm a side.
export function probe(pose, segments) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  let minDist = Infinity, penetration = 0, nearest = null;
  for (const sg of segments) {
    const a = toLocal(sg.a, pose.x, pose.y, c, s), b = toLocal(sg.b, pose.x, pose.y, c, s);
    const d = depth(a, b);
    if (d > 0) { if (d > penetration) { penetration = d; nearest = sg; } continue; }
    if (penetration) continue;
    const m = boxSegDist(a, b);
    if (m < minDist) { minDist = m; nearest = sg; }
  }
  return { minDist: penetration ? 0 : minDist, penetration, nearest };
}

export function corners(pose) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  return CORNERS.map(([u, v]) => [pose.x + u * c - v * s, pose.y + u * s + v * c]);
}
