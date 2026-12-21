// Clinician room interior (handoff Phase 4 T4.4). VISUAL ONLY.
//
// Nothing here is in worldModel or the collision world, and nothing under src/sim/ reads it
// (invariants I2, I4): the avatar can drive through a prop and no metric will notice. That is why
// the layout keeps the approach clear instead — see ROOM_KEEP_CLEAR below — and why the tests
// check every part against it. test:artless must stay byte-identical with or without this file.
//
// Layout (ROS; room x 5.70–9.30, y −1.22 → −5.42; door x 7.00–8.00 in the y = −1.22 wall):
//
//   y −1.22  ┌──[leaf]──┐ door ┌──────────────────┐   sanitiser on the near wall by the door
//            │ basin    │      │       sharps bin │   basin + splashback + towel dispenser (x 5.70)
//            │          │ KEEP │                  │   sharps bin on the far-side wall (x 9.30)
//            │ curtain ═╪═╗CLEAR                  │   curtain track: L around the couch, half-drawn
//            │ ┌──────┐ │ ║    │  stool    desk   │   desk + monitor (off) against x 9.30
//            │ │couch │ │ ║    │           +mon   │   BP monitor on the near wall at the couch head
//            │ └──────┘ │ ║    │                  │   exam lamp, wall-mounted, over the couch
//   y −5.42  └────────[window]──┴──────────────────┘   couch head to the far wall, under the task light
//
// Parts are merged per material (one draw call each), like chairView. Each part's bounding box is
// kept in userData.parts so the tests can check them individually after the merge.
//
// MATERIALS (28 Nov). The props were flat colour fills while the corridor had a material pass. They
// are now SURFACES entries (materials.js) backed by three PROCEDURAL map sets generated in code —
// vinyl grain, plain weave, moulded orange-peel — so the room gained texture at zero payload and
// without a new third-party asset. The desk top used to BE the door leaf's material instance; it has
// its own `deskTop` surface now, lighter and with the grain running the right way.

import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ROOM_CEILING_HEIGHT_M, ROOM_TASK_LIGHT } from '../sim/constants.js'
import { rosToThree } from './frame.js'
import { roomRect } from './corridor.js'
import { KELVIN } from './lighting.js'
import { createSurfaceMaterials } from './materials.js'

/**
 * Nothing may stand here, at any height below the door head: the avatar enters heading −Y on the
 * door centreline and must reach y ≤ −1.6425 (footprint fully inside) with room to turn. The zone
 * is the door width plus a swing radius each side, and 1.8 m deep — well past the 0.845 m it needs.
 */
export const ROOM_KEEP_CLEAR = Object.freeze({ x0: 6.75, x1: 8.25, y0: -3.05, y1: -1.22, z0: 0, z1: 2.1 })

/**
 * The prop surfaces now live in materials.js SURFACES (28 Nov), so they inherit mean-normalised maps,
 * the shader roughness floor, world-metre UVs, the anisotropy cap and the one all-or-nothing texture
 * fallback — the same guarantees the corridor has. These are the keys the props draw from there.
 */
export const PROP_SURFACE_KEYS = Object.freeze([
  'vinyl', 'paper', 'plastic', 'darkPlastic', 'screen', 'ceramic', 'sharps', 'sharpsLid', 'curtain',
])

/**
 * What CANNOT be a SURFACES entry. The texture pipeline is dielectric-only by design (`metalnessMap`
 * is never used; every set is dielectric), so the chrome fittings keep their own material here.
 */
export const PROP_SURFACES = Object.freeze({
  chrome: Object.freeze({ hex: 0xc8cbcf, roughness: 0.25, metalness: 1 }),
})
/** The exam lamp's diffuser: a soft practical. Low, so it reads as on without blooming. */
export const LAMP_EMISSIVE = 0.8

/** The two materials that are not surfaces: the chrome fittings and the lamp diffuser practical. */
export function createPropExtras() {
  const set = {}
  for (const [name, s] of Object.entries(PROP_SURFACES)) {
    set[name] = new MeshStandardMaterial({ color: s.hex, roughness: s.roughness, metalness: s.metalness ?? 0, ...(s.side === undefined ? {} : { side: s.side }) })
    set[name].name = `prop_${name}`
  }
  set.lamp = new MeshStandardMaterial({ color: 0x000000, emissive: KELVIN.K3000, emissiveIntensity: LAMP_EMISSIVE, roughness: 1 })
  set.lamp.name = 'prop_lamp'
  return set
}

/**
 * A complete, standalone prop material set. `buildScene` does NOT use this: it builds one shared
 * surface set for the whole scene and hands the props their slice of it, so there stays exactly one
 * material instance per surface type. This is for tests and for building props outside a scene.
 */
export function createPropMaterials() {
  return { ...createSurfaceMaterials(PROP_SURFACE_KEYS), ...createPropExtras() }
}

const UP = new Vector3(0, 1, 0)

/**
 * Build the room interior.
 * @param {object} world worldModel world (read for the room rectangle only)
 * @param {Record<string, import('three').Material>} mats createPropMaterials() plus `wood` and `frame`
 *        from the architectural set (desk top, couch frame, curtain track)
 */
export function buildRoomProps(world, mats) {
  const room = roomRect(world)
  const buckets = {}
  const parts = []
  const add = (mat, id, geo) => {
    geo.computeBoundingBox()
    parts.push({ id, mat, box: geo.boundingBox.clone() })
    ;(buckets[mat] ??= []).push(geo)
  }
  /** Axis-aligned box, ROS extents. */
  const box = (mat, id, x0, x1, y0, y1, z0, z1) => {
    const g = new BoxGeometry(x1 - x0, z1 - z0, y1 - y0)
    const c = rosToThree({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 })
    g.translate(c.x, c.y, c.z)
    add(mat, id, g)
  }
  /** Cylinder between two ROS points. */
  const tube = (mat, id, r, a, b, seg = 12) => {
    const pa = rosToThree(a)
    const pb = rosToThree(b)
    const d = new Vector3(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z)
    const g = new CylinderGeometry(r, r, d.length(), seg)
    g.applyMatrix4(new Matrix4().compose(
      new Vector3((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, (pa.z + pb.z) / 2),
      new Quaternion().setFromUnitVectors(UP, d.normalize()),
      new Vector3(1, 1, 1),
    ))
    add(mat, id, g)
  }
  /** Any geometry under a full matrix (Three space). */
  const put = (mat, id, g, m) => { g.applyMatrix4(m); add(mat, id, g) }

  // --- Exam couch, head to the far wall, under the task light -------------------------------------
  const cx = ROOM_TASK_LIGHT.x // 6.60: the light was placed over the couch position
  const hw = 0.32
  const foot = -3.48
  const hinge = -4.8
  const deck = 0.56
  const pad = 0.1
  box('frame', 'couch_base', cx - 0.24, cx + 0.24, -5.1, -3.75, 0, 0.05)
  box('darkPlastic', 'couch_column', cx - 0.16, cx + 0.16, -4.75, -4.15, 0.05, 0.5)
  box('frame', 'couch_frame', cx - hw + 0.02, cx + hw - 0.02, -5.34, foot - 0.02, 0.5, deck)
  box('vinyl', 'couch_seat', cx - hw, cx + hw, hinge, foot, deck, deck + pad)
  box('paper', 'couch_paper', cx - 0.24, cx + 0.24, hinge, foot + 0.004, deck + pad, deck + pad + 0.003)
  // Backrest raised 30°, hinged at the seat's head end. Built along local +Z (Three = ROS −Y).
  const tilt = (Math.PI / 180) * 30
  const back = 0.56
  const h = rosToThree({ x: cx, y: hinge, z: deck })
  const raise = new Matrix4().makeTranslation(h.x, h.y, h.z).multiply(new Matrix4().makeRotationX(-tilt))
  put('vinyl', 'couch_back', new BoxGeometry(2 * hw, pad, back).translate(0, pad / 2, back / 2), raise.clone())
  put('paper', 'couch_back_paper', new BoxGeometry(0.48, 0.003, back - 0.01).translate(0, pad + 0.0015, back / 2), raise.clone())
  for (const s of [-1, 1]) tube('frame', `couch_back_strut_${s}`, 0.012, { x: cx + s * 0.24, y: hinge - 0.08, z: deck }, { x: cx + s * 0.24, y: hinge - 0.34, z: deck + 0.17 })
  // Paper roll under the foot end, feeding up over it.
  const roll = new CylinderGeometry(0.05, 0.05, 0.52, 16)
  const rp = rosToThree({ x: cx, y: foot + 0.04, z: 0.47 })
  put('paper', 'couch_roll', roll, new Matrix4().makeTranslation(rp.x, rp.y, rp.z).multiply(new Matrix4().makeRotationZ(Math.PI / 2)))
  box('paper', 'couch_roll_feed', cx - 0.24, cx + 0.24, foot + 0.001, foot + 0.004, 0.5, deck + pad + 0.003)
  for (const s of [-1, 1]) box('frame', `couch_roll_bracket_${s}`, cx + s * 0.27 - 0.01, cx + s * 0.27 + 0.01, foot, foot + 0.09, 0.44, deck)

  // --- Exam lamp, wall-mounted on the near wall, head over the couch (geometry; the light exists) --
  const ly = -4.3
  box('plastic', 'lamp_plate', room.x0, room.x0 + 0.02, ly - 0.07, ly + 0.07, 1.55, 1.75)
  tube('chrome', 'lamp_arm_a', 0.012, { x: room.x0 + 0.02, y: ly, z: 1.65 }, { x: 6.05, y: ly, z: 1.95 })
  tube('chrome', 'lamp_arm_b', 0.012, { x: 6.05, y: ly, z: 1.95 }, { x: 6.42, y: ly, z: 1.86 })
  const shade = new CylinderGeometry(0.1, 0.13, 0.07, 24)
  const sp = rosToThree({ x: 6.45, y: ly, z: 1.83 })
  put('plastic', 'lamp_shade', shade, new Matrix4().makeTranslation(sp.x, sp.y, sp.z))
  const disc = new CylinderGeometry(0.115, 0.115, 0.004, 24)
  put('lamp', 'lamp_diffuser', disc, new Matrix4().makeTranslation(sp.x, sp.y - 0.036, sp.z))

  // --- BP monitor on the near wall at the couch head ------------------------------------------------
  const by = -4.95
  box('plastic', 'bp_housing', room.x0, room.x0 + 0.08, by - 0.13, by + 0.13, 1.22, 1.48)
  const dial = (mat, id, r, x0, len) => {
    const g = new CylinderGeometry(r, r, len, 28)
    const p = rosToThree({ x: x0 + len / 2, y: by, z: 1.37 })
    put(mat, id, g, new Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new Matrix4().makeRotationZ(Math.PI / 2)))
  }
  dial('darkPlastic', 'bp_bezel', 0.085, room.x0 + 0.08, 0.012)
  dial('ceramic', 'bp_face', 0.072, room.x0 + 0.092, 0.004) // white face, no markings
  box('darkPlastic', 'bp_needle', room.x0 + 0.096, room.x0 + 0.098, by - 0.004, by + 0.004, 1.37, 1.43)
  box('darkPlastic', 'bp_basket', room.x0, room.x0 + 0.1, by - 0.1, by + 0.1, 1.06, 1.16)
  tube('darkPlastic', 'bp_hose', 0.006, { x: room.x0 + 0.08, y: by + 0.05, z: 1.24 }, { x: room.x0 + 0.06, y: by + 0.07, z: 1.16 }, 6)

  // --- Washbasin, near wall, between the door and the curtain --------------------------------------
  const wy = -2.3
  const wx1 = room.x0 + 0.46
  box('ceramic', 'basin_splashback', room.x0, room.x0 + 0.008, wy - 0.32, wy + 0.32, 0.86, 1.3)
  box('ceramic', 'basin_bowl', room.x0, wx1, wy - 0.23, wy + 0.23, 0.74, 0.79)
  box('ceramic', 'basin_rim_front', wx1 - 0.04, wx1, wy - 0.23, wy + 0.23, 0.79, 0.86)
  box('ceramic', 'basin_rim_back', room.x0, room.x0 + 0.06, wy - 0.23, wy + 0.23, 0.79, 0.86)
  for (const s of [-1, 1]) box('ceramic', `basin_rim_${s}`, room.x0 + 0.06, wx1 - 0.04, wy + s * 0.23 - (s > 0 ? 0.04 : 0), wy + s * 0.23 + (s < 0 ? 0.04 : 0), 0.79, 0.86)
  tube('chrome', 'basin_drain', 0.02, { x: 5.95, y: wy, z: 0.79 }, { x: 5.95, y: wy, z: 0.794 }, 16)
  tube('chrome', 'tap_body', 0.022, { x: room.x0 + 0.035, y: wy, z: 0.86 }, { x: room.x0 + 0.035, y: wy, z: 1.0 }, 16)
  tube('chrome', 'tap_spout', 0.011, { x: room.x0 + 0.035, y: wy, z: 0.985 }, { x: 5.89, y: wy, z: 0.975 })
  tube('chrome', 'tap_nozzle', 0.011, { x: 5.89, y: wy, z: 0.98 }, { x: 5.89, y: wy, z: 0.95 })
  box('chrome', 'tap_lever', room.x0 + 0.03, room.x0 + 0.13, wy - 0.01, wy + 0.01, 1.0, 1.012)
  tube('chrome', 'basin_trap_down', 0.018, { x: 5.95, y: wy, z: 0.74 }, { x: 5.95, y: wy, z: 0.5 })
  tube('chrome', 'basin_trap_back', 0.018, { x: 5.95, y: wy, z: 0.5 }, { x: room.x0, y: wy, z: 0.5 })
  box('plastic', 'towel_dispenser', room.x0, room.x0 + 0.11, -3.0, -2.72, 1.15, 1.5)
  box('darkPlastic', 'towel_slot', room.x0 + 0.11, room.x0 + 0.112, -2.96, -2.76, 1.17, 1.19)

  // --- Hand sanitiser, near wall by the door ---------------------------------------------------------
  box('plastic', 'sanitiser', room.x0, room.x0 + 0.09, -1.86, -1.74, 1.05, 1.3)
  box('darkPlastic', 'sanitiser_nozzle', room.x0 + 0.05, room.x0 + 0.09, -1.82, -1.78, 1.02, 1.05)

  // --- Sharps bin on its bracket, far-side wall ------------------------------------------------------
  box('plastic', 'sharps_bracket', room.x1 - 0.03, room.x1, -2.87, -2.58, 0.95, 1.3)
  box('sharps', 'sharps_body', room.x1 - 0.2, room.x1 - 0.03, -2.85, -2.6, 0.98, 1.22)
  box('sharpsLid', 'sharps_lid', room.x1 - 0.21, room.x1 - 0.03, -2.86, -2.59, 1.22, 1.27)

  // --- Clinician desk against the far-side wall; monitor OFF ----------------------------------------
  const dx0 = room.x1 - 0.68
  const dy0 = -4.75
  const dy1 = -3.35
  box('wood', 'desk_top', dx0, room.x1 - 0.02, dy0, dy1, 0.71, 0.74)
  for (const [y, k] of [[dy1 - 0.02, 'a'], [dy0 + 0.02, 'b']]) box('frame', `desk_end_${k}`, dx0 + 0.03, room.x1 - 0.05, y - 0.012, y + 0.012, 0, 0.71)
  box('frame', 'desk_modesty', room.x1 - 0.08, room.x1 - 0.06, dy0 + 0.04, dy1 - 0.04, 0.25, 0.71)
  box('plastic', 'desk_pedestal', dx0 + 0.06, room.x1 - 0.1, dy0 + 0.05, dy0 + 0.47, 0.02, 0.68)
  const mx = room.x1 - 0.24
  const my = -4.05
  box('darkPlastic', 'monitor_foot', mx - 0.07, mx + 0.09, my - 0.1, my + 0.1, 0.74, 0.755)
  box('darkPlastic', 'monitor_neck', mx - 0.02, mx + 0.02, my - 0.02, my + 0.02, 0.755, 1.02)
  box('darkPlastic', 'monitor_housing', mx - 0.05, mx, my - 0.29, my + 0.29, 0.98, 1.33)
  box('screen', 'monitor_screen', mx - 0.053, mx - 0.05, my - 0.275, my + 0.275, 0.995, 1.315) // faces −X
  box('darkPlastic', 'keyboard', dx0 + 0.1, dx0 + 0.26, my - 0.22, my + 0.22, 0.74, 0.758)
  box('darkPlastic', 'mouse', dx0 + 0.16, dx0 + 0.22, my - 0.33, my - 0.27, 0.74, 0.772)

  // --- Wheeled stool between couch and desk ---------------------------------------------------------
  const st = { x: 8.1, y: -4.2 }
  const sc = rosToThree({ ...st, z: 0 })
  for (let k = 0; k < 5; k += 1) {
    const a = (k * 2 * Math.PI) / 5 + 0.3
    const arm = new BoxGeometry(0.26, 0.03, 0.04).translate(0.13, 0.08, 0)
    put('darkPlastic', `stool_arm_${k}`, arm, new Matrix4().makeTranslation(sc.x, sc.y, sc.z).multiply(new Matrix4().makeRotationY(a)))
    const castor = new SphereGeometry(0.028, 12, 8)
    put('darkPlastic', `stool_castor_${k}`, castor, new Matrix4().makeTranslation(sc.x + 0.25 * Math.cos(a), 0.028, sc.z - 0.25 * Math.sin(a)))
  }
  tube('darkPlastic', 'stool_shroud', 0.035, { ...st, z: 0.065 }, { ...st, z: 0.3 }, 16)
  tube('chrome', 'stool_column', 0.024, { ...st, z: 0.3 }, { ...st, z: 0.47 }, 16)
  tube('darkPlastic', 'stool_plate', 0.15, { ...st, z: 0.46 }, { ...st, z: 0.475 }, 20)
  tube('vinyl', 'stool_seat', 0.19, { ...st, z: 0.475 }, { ...st, z: 0.55 }, 28)

  // --- Curtain track (L around the couch) and a half-drawn curtain ----------------------------------
  const tz = 2.52
  const tx = 7.05
  const ty = -3.15
  box('frame', 'track_long', tx - 0.02, tx + 0.02, room.y0 + 0.03, ty + 0.02, tz, tz + 0.03)
  box('frame', 'track_cross', room.x0, tx + 0.02, ty - 0.02, ty + 0.02, tz, tz + 0.03)
  for (const [x, y, k] of [[tx, ty, 'corner'], [tx, -4.3, 'mid'], [tx, room.y0 + 0.1, 'end'], [6.3, ty, 'cross']]) {
    tube('frame', `track_rod_${k}`, 0.006, { x, y, z: tz + 0.03 }, { x, y, z: ROOM_CEILING_HEIGHT_M }, 6)
  }
  // Drawn along the cross leg only, from the near wall: it screens the foot of the couch from the
  // door; the long leg stays open so the window is never covered.
  const cw = 0.8
  const ch = tz - 0.3
  const curtain = new PlaneGeometry(cw, ch, 64, 1)
  const pos = curtain.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    const u = pos.getX(i) + cw / 2
    pos.setZ(i, 0.04 * Math.sin((2 * Math.PI * u) / 0.15) * (0.6 + 0.4 * Math.min(1, u / 0.3)))
  }
  curtain.computeVertexNormals()
  const cc = rosToThree({ x: room.x0 + 0.06 + cw / 2, y: ty, z: 0.3 + ch / 2 })
  put('curtain', 'curtain', curtain, new Matrix4().makeTranslation(cc.x, cc.y, cc.z))

  // --- Merge per material ---------------------------------------------------------------------------
  const group = new Group()
  group.name = 'room_props'
  const geometries = []
  for (const [mat, geos] of Object.entries(buckets)) {
    if (!mats[mat]) throw new Error(`room props: no material '${mat}'`)
    const g = mergeGeometries(geos)
    for (const p of geos) p.dispose()
    const mesh = new Mesh(g, mats[mat])
    mesh.name = `props_${mat}`
    mesh.userData = { prop: true, practical: mat === 'lamp' }
    group.add(mesh)
    geometries.push(g)
  }
  group.userData = { visualOnly: true, parts, geometries }
  return group
}

export function disposeRoomProps(group) {
  for (const g of group.userData.geometries ?? []) g.dispose()
}
