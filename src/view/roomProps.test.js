// Clinician room interior (handoff T4.4). These props are VISUAL ONLY: the tests hold that they stay
// inside the room, stay out of the door approach the avatar needs, and never reach the world model.
import { describe, expect, it } from 'vitest'
import { CORRIDOR_WORLD as W } from '../sim/worldModel.js'
import { AVATAR_LENGTH_M, AVATAR_WIDTH_M, ROOM_CEILING_HEIGHT_M, SWING_RADIUS_M } from '../sim/constants.js'
import { buildScene } from './sceneRoot.js'
import { roomRect } from './corridor.js'
import { ROOM_KEEP_CLEAR, buildRoomProps, createPropMaterials } from './roomProps.js'

const MM = 0.001
/** Part box (Three) → ROS box. */
const ros = (b) => ({ x0: b.min.x, x1: b.max.x, y0: -b.max.z, y1: -b.min.z, z0: b.min.y, z1: b.max.y })
const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0 && a.z0 < b.z1 && a.z1 > b.z0
const props = buildScene(W).props
const parts = props.userData.parts.map((p) => ({ ...p, r: ros(p.box) }))

describe('room props (T4.4), visual only', () => {
  it('has every item on the list', () => {
    const ids = parts.map((p) => p.id)
    for (const want of ['couch_seat', 'couch_back', 'couch_paper', 'desk_top', 'monitor_screen', 'stool_seat', 'stool_castor_0', 'basin_bowl', 'tap_spout', 'bp_face', 'sharps_body', 'sanitiser', 'track_long', 'curtain', 'lamp_shade', 'lamp_diffuser']) {
      expect(ids, want).toContain(want)
    }
  })

  it('every part is inside the room: within its walls, on or above the floor, under the ceiling', () => {
    const room = roomRect(W)
    for (const { id, r } of parts) {
      expect(r.x0, id).toBeGreaterThanOrEqual(room.x0 - MM)
      expect(r.x1, id).toBeLessThanOrEqual(room.x1 + MM)
      expect(r.y0, id).toBeGreaterThanOrEqual(room.y0 - MM)
      expect(r.y1, id).toBeLessThanOrEqual(room.y1 + MM)
      expect(r.z0, id).toBeGreaterThanOrEqual(-MM)
      expect(r.z1, id).toBeLessThanOrEqual(ROOM_CEILING_HEIGHT_M + MM)
    }
  })

  it('nothing stands in the keep-clear zone in front of the door', () => {
    for (const { id, r } of parts) expect(overlaps(r, ROOM_KEEP_CLEAR), id).toBe(false)
  })

  it('the keep-clear zone holds the completion pose and a turn in place inside the room', () => {
    const z = ROOM_KEEP_CLEAR
    const [jA, jB] = W.doorway.jambs
    expect(z.x0).toBeLessThanOrEqual(jA.x)
    expect(z.x1).toBeGreaterThanOrEqual(jB.x)
    expect(z.y1).toBeCloseTo(roomRect(W).y1, 9) // starts at the door wall
    // Completion: heading −Y on the door centreline with the whole footprint inside the room.
    const goal = { x: W.doorway.centreX, y: roomRect(W).y1 - AVATAR_LENGTH_M / 2 }
    expect(goal.y).toBeCloseTo(-1.6425, 9)
    expect(goal.x - AVATAR_WIDTH_M / 2).toBeGreaterThanOrEqual(z.x0)
    expect(goal.x + AVATAR_WIDTH_M / 2).toBeLessThanOrEqual(z.x1)
    expect(goal.y - AVATAR_LENGTH_M / 2).toBeGreaterThanOrEqual(z.y0)
    // A full turn in place one step further in sweeps the swing radius: still clear.
    const turn = { x: W.doorway.centreX, y: goal.y - 0.5 }
    expect(turn.x - SWING_RADIUS_M).toBeGreaterThanOrEqual(z.x0)
    expect(turn.x + SWING_RADIUS_M).toBeLessThanOrEqual(z.x1)
    expect(turn.y - SWING_RADIUS_M).toBeGreaterThanOrEqual(z.y0)
  })

  it('never touches the world model: building the scene leaves the world byte-identical', () => {
    const before = JSON.stringify(W)
    buildScene(W)
    buildRoomProps(W, { ...createPropMaterials(), wood: createPropMaterials().plastic, frame: createPropMaterials().plastic })
    expect(JSON.stringify(W)).toBe(before)
    const segIds = new Set(W.segments.map((s) => s.id))
    for (const { id } of parts) expect(segIds.has(id), id).toBe(false)
  })

  it('the monitor is OFF: a flat, unlit, untextured neutral grey', () => {
    const m = createPropMaterials().screen
    expect(m.map).toBeNull()
    expect(m.emissive.getHex()).toBe(0)
    const { r, g, b } = m.color
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.02)
  })

  it('props cast and receive shadows; the lamp diffuser is a practical and casts none', () => {
    for (const mesh of props.children) {
      if (mesh.userData.practical) expect(mesh.castShadow, mesh.name).toBe(false)
      else expect(mesh.castShadow && mesh.receiveShadow, mesh.name).toBe(true)
    }
    expect(props.children.find((m) => m.userData.practical).name).toBe('props_lamp')
  })
})
