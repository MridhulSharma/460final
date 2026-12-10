import * as C from './constants.js';
import { SEGMENTS } from './worldModel.js';
import { probe } from './collision.js';
import { OPTIMAL_LENGTH, VIA, GOAL } from './optimalPath.js';

// Expected values come from the standards and the dimension table, never from the code under test.
export function run(log) {
  let fail = 0;
  const check = (ok, msg, detail = '') => { if (!ok) fail++; log(ok, msg, detail); };
  const near = (msg, got, want, tol = 1e-4) =>
    check(Math.abs(got - want) <= tol, `${msg} = ${got.toFixed(6)}`, `want ${want} ±${tol}`);

  near('clearance per side', C.CLEARANCE, 0.0825);
  near('swing radius', C.SWING_R, 0.617454, 1e-5);

  // Aperture for the footprint CENTRE, swept through the collision test and the world model —
  // deliberately not read off the constants. This assertion catches most geometry errors.
  const yDoor = (C.WALL_Y + C.ROOM_Y) / 2, step = 1e-4;
  let lo = NaN, hi = NaN;
  for (let i = 0; i <= 6000; i++) {
    const x = C.DOOR_X - 0.3 + i * step;
    if (probe({ x, y: yDoor, yaw: Math.PI / 2 }, SEGMENTS).penetration === 0) { if (isNaN(lo)) lo = x; hi = x; }
  }
  near('doorway aperture for the footprint centre', hi - lo, 2 * 0.0825, 3 * step);
  near('clearance driving the door centre', probe({ x: C.DOOR_X, y: yDoor, yaw: Math.PI / 2 }, SEGMENTS).minDist, 0.0825);

  let worst = Infinity, hits = 0;
  for (let i = 0; i < 720; i++) {
    const p = probe({ x: C.SPAWN_X, y: 0, yaw: i * Math.PI / 360 }, SEGMENTS);
    worst = Math.min(worst, p.minDist);
    if (p.penetration > 0) hits++;
  }
  check(hits === 0, 'spawn survives a full turn in place without contact', `${hits} contacts`);
  near('worst spawn clearance over a full turn', worst, C.SPAWN_X - C.SWING_R, 2e-3);
  check(worst > C.NEAR_MISS, `spawn clearance ${worst.toFixed(4)} m clears the ${C.NEAR_MISS} m near-miss threshold`);

  const t = (C.WALL_Y - VIA[1]) / (GOAL[1] - VIA[1]), xc = VIA[0] + t * (GOAL[0] - VIA[0]);
  check(xc > C.DOOR_X0 + C.HALF_W && xc < C.DOOR_X1 - C.HALF_W,
    `optimal path crosses the wall line at x = ${xc.toFixed(4)}, inside the centre aperture`,
    `aperture (${(C.DOOR_X0 + C.HALF_W).toFixed(4)}, ${(C.DOOR_X1 - C.HALF_W).toFixed(4)})`);
  near('optimal path length', OPTIMAL_LENGTH, 7.735903, 1e-5);

  check(probe({ x: 3, y: 1.30, yaw: 0 }, SEGMENTS).penetration > 0, 'a pose buried in the north wall reports penetration');
  check(probe({ x: 3, y: 0, yaw: 0 }, SEGMENTS).penetration === 0, 'mid-corridor is clear');

  return fail;
}
