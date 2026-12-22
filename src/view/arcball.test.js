import { describe, expect, it } from 'vitest'
import { MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { Simulation } from '../sim/simulation.js'
import { AVATAR_HEIGHT_M, AVATAR_LENGTH_M, AVATAR_WIDTH_M } from '../sim/constants.js'
import { CORRIDOR_WORLD as W, createCorridorWorld } from '../sim/worldModel.js'
import { dragQuaternion, level, toSphere } from './arcball.js'
import { NEAR_M, ORBIT_MAX_M, ORBIT_MIN_M, createFollowRig, wallsBetween } from './cameraRig.js'
import { buildCorridor } from './corridor.js'
import { threeToRos } from './frame.js'

const CORNER = createCorridorWorld({ corner: true })
const angleBetween = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))))
/** Height of the camera's right vector: zero when there is no roll. */
const roll = (q) => new Vector3(1, 0, 0).applyQuaternion(q).y

/** Distance from the camera to the avatar's box, in the avatar's own frame. */
function toAvatar(camera, pose) {
  const p = threeToRos(camera.position)
  const c = Math.cos(pose.heading)
  const s = Math.sin(pose.heading)
  const f = (p.x - pose.x) * c + (p.y - pose.y) * s
  const l = -(p.x - pose.x) * s + (p.y - pose.y) * c
  return Math.hypot(Math.max(0, Math.abs(f) - AVATAR_LENGTH_M / 2), Math.max(0, Math.abs(l) - AVATAR_WIDTH_M / 2), Math.max(0, p.z - AVATAR_HEIGHT_M))
}

describe('arcball maths', () => {
  it('projects onto the unit sphere inside, and onto the silhouette outside', () => {
    expect(toSphere(0, 0).toArray()).toEqual([0, 0, 1])
    for (const [x, y] of [[0.3, 0.4], [1, 0], [3, -4], [1, 1]]) expect(toSphere(x, y).length()).toBeCloseTo(1, 12)
    expect(toSphere(3, 4).z).toBe(0)
  })

  it('carries v0 to v1, and never gives NaN when rounding pushes the dot product past 1', () => {
    const a = toSphere(0.2, 0.1)
    const b = toSphere(-0.4, 0.6)
    expect(a.clone().applyQuaternion(dragQuaternion(a, b)).distanceTo(b)).toBeLessThan(1e-9)
    const long = new Vector3(0, 0, 1 + 1e-9)
    for (const v of [long, new Vector3(1e-7, 0, 1 + 1e-9), a.clone().negate()]) {
      expect(dragQuaternion(long, v).toArray().every(Number.isFinite)).toBe(true)
    }
  })

  it('levelling removes roll and keeps the view direction', () => {
    const q = new Quaternion(0.2, -0.5, 0.4, 0.7).normalize()
    const z = new Vector3(0, 0, 1)
    expect(Math.abs(roll(q))).toBeGreaterThan(0.1)
    expect(Math.abs(roll(level(q)))).toBeLessThan(1e-9)
    expect(z.clone().applyQuaternion(level(q)).distanceTo(z.clone().applyQuaternion(q))).toBeLessThan(1e-9)
  })
})

describe('arcball rig', () => {
  const make = (world = W) => {
    const camera = new PerspectiveCamera()
    const walls = buildCorridor(world, new MeshStandardMaterial())
    return { camera, walls, rig: createFollowRig(camera, world, walls) }
  }

  it('gate: many full turns, both modes, several distances: outside the chair, finite, unit length', () => {
    const { camera, rig } = make(CORNER)
    const poses = [W.spawn, { x: 5, y: 0.6, heading: 0.4 }, { x: 7.5, y: -1.16, heading: -Math.PI / 2 }, { x: 10.1, y: 0.3, heading: 2 }]
    for (const attached of [true, false]) {
      if (rig.attached !== attached) rig.toggleAttached()
      for (const factor of [0.01, 1.6, 1.6, 100]) {
        rig.dolly(factor)
        for (const pose of poses) for (let k = 0; k < 120; k += 1) {
          rig.dragStart(-0.5, 0.1)
          rig.dragTo(0.5, k % 3 ? 0.1 : -0.7) // sideways turns, with a tilt every third drag
          rig.dragEnd()
          rig.update(pose)
          expect(Math.abs(rig.orientation.length() - 1)).toBeLessThan(1e-12)
          expect([...camera.position.toArray(), ...camera.quaternion.toArray()].every(Number.isFinite)).toBe(true)
          expect(toAvatar(camera, pose)).toBeGreaterThan(2 * NEAR_M)
          expect(camera.position.y).toBeGreaterThan(0.09)
          if (attached) expect(Math.abs(roll(camera.quaternion))).toBeLessThan(1e-6)
        }
      }
    }
  })

  it('a drag that returns to its start returns the exact view, however long it was', () => {
    const { rig } = make()
    for (const detached of [false, true]) {
      if (detached) rig.toggleAttached()
      const before = rig.orientation
      rig.dragStart(0.1, 0.1)
      for (let k = 0; k <= 5000; k += 1) rig.dragTo(0.1 + 0.6 * Math.sin(k), 0.1 + 0.6 * Math.sin(k * 1.7))
      rig.dragTo(0.1, 0.1)
      expect(angleBetween(rig.orientation, before)).toBeLessThan(1e-6)
    }
  })

  it('drags the scene with the pointer: right turns the camera left, from any angle', () => {
    const { camera, rig } = make()
    for (let k = 0; k < 8; k += 1) {
      rig.update({ x: 5, y: 0, heading: 0 })
      const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
      const before = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion)
      rig.dragStart(0, 0)
      rig.dragTo(0.5, 0)
      rig.dragEnd()
      rig.update({ x: 5, y: 0, heading: 0 })
      expect(new Vector3(0, 0, 1).applyQuaternion(camera.quaternion).sub(before).dot(right)).toBeLessThan(-0.2)
    }
  })

  it('attached turns with the chair; detached does not; both keep it centred', () => {
    const { camera, rig } = make()
    const at = (heading) => { rig.update({ x: 5, y: 0, heading }); return camera.quaternion.clone() }
    expect(angleBetween(at(0), at(1))).toBeCloseTo(1, 6)
    rig.toggleAttached()
    expect(angleBetween(at(0), at(1))).toBeCloseTo(0, 6)
    const ahead = new Vector3(5, 0.9, 0).sub(camera.position).normalize()
    expect(ahead.dot(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion))).toBeCloseTo(1, 9)
  })

  it('the key works both ways without moving a level view; re-attaching levels a rolled one', () => {
    const { camera, rig } = make()
    const pose = { x: 5, y: 0, heading: 0.7 }
    const view = () => { rig.update(pose); return camera.quaternion.clone() }
    const start = view()
    rig.toggleAttached()
    expect(angleBetween(start, view())).toBeLessThan(1e-6)
    rig.toggleAttached()
    expect(angleBetween(start, view())).toBeLessThan(1e-6)
    rig.toggleAttached()
    rig.dragStart(2, 0)
    rig.dragTo(0, 2) // round the silhouette: pure roll
    rig.dragEnd()
    expect(Math.abs(roll(view()))).toBeGreaterThan(0.5)
    rig.toggleAttached()
    expect(Math.abs(roll(view()))).toBeLessThan(1e-6)
  })

  it('dolly stays within 1.2–8 m', () => {
    const { rig } = make()
    rig.dolly(1e6)
    expect(rig.arm).toBe(ORBIT_MAX_M)
    rig.dolly(1e-9)
    expect(rig.arm).toBe(ORBIT_MIN_M)
  })

  it('a wall between the camera and the chair is always hidden, everywhere round the corner course', () => {
    const { camera, walls, rig } = make(CORNER)
    rig.dolly(100)
    let behind = 0
    for (const pose of [W.spawn, { x: 8.8, y: 0.6, heading: 0 }, { x: 9.5, y: 1.2, heading: 1 }, { x: 10.1, y: 6.4, heading: Math.PI / 2 }, { x: 7.5, y: -2, heading: -Math.PI / 2 }]) {
      for (let k = 0; k < 40; k += 1) {
        rig.dragStart(0, 0)
        rig.dragTo(0.3, 0)
        rig.dragEnd()
        rig.update(pose)
        if (camera.position.y > 2.7) continue
        for (const id of wallsBetween(CORNER, pose, threeToRos(camera.position))) {
          const meshes = []
          walls.traverse((o) => { if (o.isMesh && o.userData.segmentId === id) meshes.push(o) })
          if (meshes.length) behind += 1
          expect(meshes.every((o) => !o.visible), `${id} hidden`).toBe(true)
        }
      }
    }
    expect(behind).toBeGreaterThan(10)
  })

  it('hides the ceiling only while the camera is above it', () => {
    const { camera, walls, rig } = make()
    const ceiling = walls.getObjectByName('ceiling')
    rig.update({ x: 5, y: 0, heading: 0 })
    expect(ceiling.visible).toBe(true)
    rig.dolly(100)
    rig.dragStart(0, 0.4)
    rig.dragTo(0, -0.4)
    rig.update({ x: 5, y: 0, heading: 0 })
    expect(camera.position.y).toBeGreaterThan(2.7)
    expect(ceiling.visible).toBe(false)
  })

  it('is view-only: a run with the camera thrown about is identical to one without', () => {
    const run = (rig) => {
      const sim = new Simulation({ world: W, bootNonce: 1, unixNow: () => 1795276800000 })
      sim.finishStartup(); sim.setEstopPressed(false); sim.closeCutoff(); sim.connect()
      for (let i = 0; i < 600; i += 1) {
        if (i === 60) sim.requestArm()
        if (i === 120) sim.setDrive({ linear: 0.2, angular: 0.1 })
        sim.tick(16)
        if (!rig) continue
        rig.dragStart(0, 0); rig.dragTo(Math.sin(i), Math.cos(i)); rig.dragEnd()
        rig.dolly(1 + 0.3 * Math.sin(i))
        if (i % 50 === 0) rig.toggleAttached()
        rig.update(Object.freeze(sim.interpolatedPose()))
      }
      return { pose: sim.pose, clearance: sim.clearance, steps: sim.stepCount }
    }
    const plain = run(null)
    expect(plain.pose.x).toBeGreaterThan(0.5)
    expect(run(make().rig)).toEqual(plain)
  })
})
