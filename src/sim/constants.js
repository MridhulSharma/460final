// Authoritative dimensions. Every sourced figure carries its citation inline.
export const CORRIDOR_L = 12.0;
export const CORRIDOR_W = 2.20;
export const CEILING_H = 2.70;
export const WALL_T = 0.12;
export const RAIL_H = 0.90, RAIL_DIA = 0.04, RAIL_STANDOFF = 0.05;
export const RAIL_FACE_Y = 1.01;        // limiting surface where a rail runs — not the wall
export const DOOR_CLEAR_W = 0.815;      // ADA 2010 Standards §404.2.3: 32 in (815 mm) min, face of door to stop, leaf open 90°
export const DOOR_X = 7.50;
export const DOOR_HEAD_H = 2.10;
export const THRESHOLD_H = 0;           // flush, level access
export const ROOM_ALONG = 3.60, ROOM_DEEP = 4.20;
export const CHAIR_W = 0.650;           // ISO 7193:1985 (withdrawn) indoor widths 600–700 mm — historical origin only, never a compliance claim
export const CHAIR_L = 1.05;
export const CHAIR_H = 1.10;
export const NEAR_MISS = 0.05;
export const DT = 1 / 120;
export const ACC_CLAMP = 0.25;
export const V_MAX = 0.30, W_MAX = 1.0; // powered-chair ceiling
export const SPAWN_X = 0.80;

export const HALF_L = CHAIR_L / 2, HALF_W = CHAIR_W / 2;
export const WALL_Y = CORRIDOR_W / 2;
export const ROOM_Y = WALL_Y + WALL_T;
export const DOOR_X0 = DOOR_X - DOOR_CLEAR_W / 2, DOOR_X1 = DOOR_X + DOOR_CLEAR_W / 2;
export const SWING_R = Math.hypot(CHAIR_L, CHAIR_W) / 2;
export const CLEARANCE = (DOOR_CLEAR_W - CHAIR_W) / 2;   // 82.5 mm per side — the benchmark
