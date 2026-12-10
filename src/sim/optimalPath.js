import { SPAWN_X, DOOR_X, DOOR_X0, WALL_Y, ROOM_Y, HALF_W, HALF_L } from './constants.js';

export const START = [SPAWN_X, 0];
export const GOAL = [DOOR_X, ROOM_Y + HALF_L + 0.10];     // footprint fully inside the room
export const VIA = [DOOR_X0 + HALF_W, WALL_Y - HALF_W];   // jamb corner inflated by half the footprint width
export const PATH = [START, VIA, GOAL];

const d = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
// Taut path for the footprint centre. Treating the inflated corner as a point rather than
// an arc biases this a few cm long; declared in the report's limitations.
export const OPTIMAL_LENGTH = d(START, VIA) + d(VIA, GOAL);
export const efficiency = travelled => travelled / OPTIMAL_LENGTH;
