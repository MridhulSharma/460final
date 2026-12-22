// The exit at the end of the ?corner=1 leg: a closed door with an EXIT sign over it, and the push
// plate of its powered opener on the side wall. VISUAL ONLY: the wall behind it is the collision
// surface and nothing here opens. The door is therefore flush with that wall to within 1 mm. Only
// parts above the avatar, or behind the handrail line, stand proud.

import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RingGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ARCHITRAVE_M, DOOR_LEAF_HEIGHT_M, DOOR_LEAF_M, FLUSH_TRIM_PROUD_M } from '../sim/constants.js'
import { EXIT_DOOR_OPENING_M, subSegment, wallBox } from './corridor.js'
import { rosToThree } from './frame.js'

/**
 * Push plate, centred 1.10 m up: above the crash rail, and inside the 380–1220 mm side-reach range
 * of ADA 2010 §308.3.1. `setback` from the door is a layout choice.
 */
export const PUSH_PLATE_M = Object.freeze({ size: 0.15, height: 1.1, setback: 1.0 })
const KICK_PLATE_TOP_M = 0.25
const GLASS_M = Object.freeze({ width: 0.2, z0: 1.15, z1: 1.85 }) // starts above the 1.058 m avatar
const SIGN_M = Object.freeze({ width: 0.4, height: 0.18, z: 2.38 })

/** A flat bar between two points in the XY plane: the strokes of the lettering and the symbol. */
function stroke([ax, ay], [bx, by], width) {
  const g = new PlaneGeometry(Math.hypot(bx - ax, by - ay) + width * 0.5, width)
  g.rotateZ(Math.atan2(by - ay, bx - ax))
  g.translate((ax + bx) / 2, (ay + by) / 2, 0)
  return g
}

/** EXIT, one unit tall, centred. Every letter is straight strokes. */
function exitLettering() {
  const w = 0.17
  const lines = [
    [[-1.3, -0.5], [-1.3, 0.5]], [[-1.3, 0.42], [-0.85, 0.42]], [[-1.3, 0], [-0.9, 0]], [[-1.3, -0.42], [-0.85, -0.42]], // E
    [[-0.55, -0.45], [0, 0.45]], [[-0.55, 0.45], [0, -0.45]], // X
    [[0.35, -0.45], [0.35, 0.45]], // I
    [[0.7, 0.42], [1.35, 0.42]], [[1.025, -0.45], [1.025, 0.42]], // T
  ]
  return mergeGeometries(lines.map(([a, b]) => stroke(a, b, w)))
}

/** A seated figure in a wheelchair, facing right, about one unit tall. */
function wheelchairSymbol() {
  const head = new CircleGeometry(0.09, 20)
  head.translate(-0.13, 0.42, 0)
  const wheel = new RingGeometry(0.24, 0.31, 32, 1, (115 * Math.PI) / 180, (225 * Math.PI) / 180)
  wheel.translate(-0.04, -0.18, 0)
  return mergeGeometries([
    head,
    wheel,
    stroke([-0.13, 0.24], [-0.09, -0.06], 0.11),
    stroke([-0.11, 0.12], [0.13, 0.12], 0.07),
    stroke([-0.09, -0.06], [0.17, -0.06], 0.09),
    stroke([0.17, -0.06], [0.29, -0.38], 0.09),
    stroke([0.29, -0.38], [0.39, -0.36], 0.07),
  ])
}

/** @param {object} world a world with a corner leg  @param {object} surfaces the shared surface set */
export function createExitDoor({ leg, segments }, surfaces) {
  const materials = {
    daylight: new MeshBasicMaterial({ color: 0xc4d3e0 }),
    exit: new MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x17804a, emissiveIntensity: 1, roughness: 0.6 }),
    blue: new MeshStandardMaterial({ color: 0x1450a0, emissive: 0x0a2a58, roughness: 0.5 }),
    white: new MeshBasicMaterial({ color: 0xe6e6e6 }),
  }
  const group = new Group()
  group.name = 'exit_door'
  const add = (parent, geometry, material, z, name) => {
    const m = new Mesh(geometry, material)
    m.position.z = z
    m.name = name
    parent.add(m)
    return m
  }

  // Door: flush panels side by side on the wall face, nothing stacked below the glass.
  const wall = segments.find((s) => s.id === 'leg_end_wall')
  const mid = (leg.x1 - leg.x0) / 2
  const intoLeg = { x: 0, y: -1 }
  const panel = (s0, s1, z0, z1, material, name, proud = FLUSH_TRIM_PROUD_M) => group.add(wallBox(subSegment(wall, mid + s0, mid + s1, name), intoLeg, proud, z0, z1, material, 'trim'))
  const half = DOOR_LEAF_M / 2
  const edge = EXIT_DOOR_OPENING_M / 2
  panel(-edge, -half, 0, DOOR_LEAF_HEIGHT_M, surfaces.frame, 'exit_frame_a')
  panel(half, edge, 0, DOOR_LEAF_HEIGHT_M, surfaces.frame, 'exit_frame_b')
  panel(-edge, edge, DOOR_LEAF_HEIGHT_M, DOOR_LEAF_HEIGHT_M + ARCHITRAVE_M.width, surfaces.frame, 'exit_frame_head')
  panel(-half, half, 0, KICK_PLATE_TOP_M, surfaces.frame, 'exit_kick_plate')
  panel(-half, half, KICK_PLATE_TOP_M, DOOR_LEAF_HEIGHT_M, surfaces.door, 'exit_leaf')
  panel(half - 0.12 - GLASS_M.width, half - 0.12, GLASS_M.z0, GLASS_M.z1, materials.daylight, 'exit_glass', 0.004)

  // Signs are drawn in their own XY plane facing +Z, then hung on a wall.
  const hang = (name, at, yaw) => {
    const sign = new Group()
    sign.name = name
    const p = rosToThree(at)
    sign.position.set(p.x, p.y, p.z)
    sign.rotation.y = yaw
    group.add(sign)
    return sign
  }
  const exit = hang('exit_door_sign', { x: leg.x0 + mid, y: leg.y1, z: SIGN_M.z }, 0)
  add(exit, new BoxGeometry(SIGN_M.width, SIGN_M.height, 0.02), materials.exit, 0.01, 'exit_door_sign_box')
  add(exit, exitLettering().scale(0.11, 0.11, 1), materials.white, 0.023, 'exit_lettering')

  const { size, height, setback } = PUSH_PLATE_M
  const button = hang('push_plate', { x: leg.x1, y: leg.y1 - setback, z: height }, -Math.PI / 2)
  add(button, new BoxGeometry(size, size, 0.012), surfaces.frame, 0.006, 'push_plate_backing')
  add(button, new CylinderGeometry(0.066, 0.066, 0.012, 40).rotateX(Math.PI / 2), materials.blue, 0.018, 'push_plate_disc')
  add(button, wheelchairSymbol().scale(0.095, 0.095, 1), materials.white, 0.027, 'push_plate_symbol')

  // Hide with the wall each part hangs on (cameraRig), and keep lit signs out of the shadow pass.
  group.traverse((o) => {
    if (!o.isMesh) return
    o.userData.host = o.parent === button ? 'face_leg_outer' : 'leg_end_wall'
    if (o.material === materials.daylight || o.material === materials.white || o.material === materials.exit) o.userData.practical = true
  })
  return { object: group, materials: Object.values(materials) }
}
