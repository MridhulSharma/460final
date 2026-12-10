import { CORRIDOR_L, RAIL_FACE_Y, DOOR_X, DOOR_X0, DOOR_X1, ROOM_Y, ROOM_ALONG, ROOM_DEEP } from './constants.js';

export const RX0 = DOOR_X - ROOM_ALONG / 2, RX1 = DOOR_X + ROOM_ALONG / 2, RY1 = ROOM_Y + ROOM_DEEP;
const seg = (ax, ay, bx, by) => ({ a: [ax, ay], b: [bx, by] });

// Ground-plane collision segments. Analytic only — nothing here knows what a mesh is.
// Jamb segments run from the rail face to the room face: rail end cap plus reveal on one line.
export const SEGMENTS = [
  seg(0, -RAIL_FACE_Y, CORRIDOR_L, -RAIL_FACE_Y),
  seg(0, RAIL_FACE_Y, DOOR_X0, RAIL_FACE_Y),
  seg(DOOR_X1, RAIL_FACE_Y, CORRIDOR_L, RAIL_FACE_Y),
  seg(DOOR_X0, RAIL_FACE_Y, DOOR_X0, ROOM_Y),
  seg(DOOR_X1, RAIL_FACE_Y, DOOR_X1, ROOM_Y),
  seg(0, -RAIL_FACE_Y, 0, RAIL_FACE_Y),
  seg(CORRIDOR_L, -RAIL_FACE_Y, CORRIDOR_L, RAIL_FACE_Y),
  seg(RX0, ROOM_Y, DOOR_X0, ROOM_Y),
  seg(DOOR_X1, ROOM_Y, RX1, ROOM_Y),
  seg(RX0, ROOM_Y, RX0, RY1),
  seg(RX1, ROOM_Y, RX1, RY1),
  seg(RX0, RY1, RX1, RY1),
];

export const ROOM_POLY = [[RX0, ROOM_Y], [RX1, ROOM_Y], [RX1, RY1], [RX0, RY1]];
