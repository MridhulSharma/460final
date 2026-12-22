// The ?corner=1 course: a second leg turning toward +Y. The benchmark world must not know it exists.

import { describe, expect, it } from 'vitest'
import { Box3, Mesh, Raycaster, Vector3 } from 'three'
import { checkPose, sweep } from '../sim/collision.js'
import { CORRIDOR_WORLD, createCorridorWorld } from '../sim/worldModel.js'
import { followCamera } from './cameraRig.js'
import { makeFreeSpace } from './corridor.js'
import { buildingBox } from './lighting.js'
import { PUSH_PLATE_M } from './exitDoor.js'
import { buildScene } from './sceneRoot.js'
import { AVATAR_HEIGHT_M, HANDRAIL_PROJECTION_M } from '../sim/constants.js'

const W = createCorridorWorld({ corner: true })
const { scene, corridor } = buildScene(W)
scene.updateMatrixWorld(true)
const byId = (w, id) => w.segments.find((s) => s.id === id)
const P = (x, y, z) => new Vector3(x, z, -y)

describe('the corner course', () => {
  it('is additive: the scored attempt is the benchmark one, and the result names the other world', () => {
    for (const k of ['spawn', 'footprint', 'bounds', 'doorway', 'room', 'optimalPath', 'optimalPathLength', 'inscribedRadius']) expect(W[k], k).toEqual(CORRIDOR_WORLD[k])
    for (const s of CORRIDOR_WORLD.segments) if (s.id !== 'rail_left') expect(byId(W, s.id)).toEqual(s)
    expect(CORRIDOR_WORLD.leg).toBeUndefined()
    expect(W.id).not.toBe(CORRIDOR_WORLD.id)
  })

  it('keeps 2.02 m between rail faces, and the inner rail turns the corner without a break', () => {
    expect(byId(W, 'rail_leg_outer').a.x - byId(W, 'rail_leg_inner').a.x).toBeCloseTo(2.02, 12)
    expect(byId(W, 'rail_leg_inner').a).toEqual(byId(W, 'rail_left').b)
  })

  it('can be driven round, and stops at the end of the leg', () => {
    const x = (W.leg.x0 + W.leg.x1) / 2
    const poses = [{ x: 8, y: 0, heading: 0 }, { x, y: 0, heading: 0 }, { x, y: 0, heading: Math.PI / 2 }, { x, y: 6, heading: Math.PI / 2 }]
    for (let i = 1; i < poses.length; i += 1) expect(sweep(poses[i - 1], poses[i], W).hit, `leg ${i}`).toBe(false)
    expect(sweep(poses[3], { ...poses[3], y: 7 }, W).segmentId).toBe('leg_end_wall')
    // The benchmark world still has a wall there.
    expect(checkPose({ x, y: 1.0, heading: Math.PI / 2 }, CORRIDOR_WORLD).penetration).toBeGreaterThan(0)
  })

  it('every new collision face lies on a visible surface within 1 mm', () => {
    for (const id of ['rail_leg_inner', 'rail_leg_outer', 'rail_leg_outer_return', 'leg_end_wall', 'rail_left']) {
      const s = byId(W, id)
      const b = new Box3().setFromObject(corridor.getObjectByName(id))
      const along = s.a.x === s.b.x ? 'z' : 'x'
      const across = along === 'z' ? 'x' : 'z'
      const [a, e] = [P(s.a.x, s.a.y, 0), P(s.b.x, s.b.y, 0)]
      expect(Math.min(Math.abs(b.min[across] - a[across]), Math.abs(b.max[across] - a[across])), `${id} face`).toBeLessThan(0.001)
      expect(b.min[along], `${id} start`).toBeCloseTo(Math.min(a[along], e[along]), 5)
      expect(b.max[along], `${id} end`).toBeCloseTo(Math.max(a[along], e[along]), 5)
    }
  })

  it('has floor below and ceiling above all the way round', () => {
    const ray = new Raycaster()
    const hit = (x, y, dir) => { ray.set(P(x, y, 2.0), new Vector3(0, dir, 0)); return ray.intersectObject(corridor, true)[0]?.object }
    for (let y = -0.95; y < W.leg.y1; y += 0.1) for (const x of [9.2, 10.23, 11.0]) {
      expect(hit(x, y, 1), `ceiling at ${x}, ${y}`).toBeInstanceOf(Mesh)
      expect(hit(x, y, -1)?.userData.floor, `floor at ${x}, ${y}`).toBe(true)
    }
  })

  it('is lit: two more troughs, no cove across the opening, still one shadow caster that covers the leg', () => {
    const lights = []
    scene.traverse((o) => { if (o.isLight) lights.push(o) })
    expect(lights.filter((l) => l.name.startsWith('trough_leg_'))).toHaveLength(2)
    expect(lights).toHaveLength(12)
    expect(lights.filter((l) => l.castShadow)).toHaveLength(1)
    for (const c of lights.filter((l) => l.name.startsWith('cove_'))) expect(c.position.x + c.width / 2).toBeLessThan(W.leg.x0)
    expect(buildingBox(W).y1).toBeGreaterThan(W.leg.y1)
  })

  it('ends in an exit door that never stands more than 1 mm into the space the chair can reach', () => {
    const exit = corridor.getObjectByName('exit_door')
    const parts = []
    exit.traverse((o) => { if (o.isMesh) parts.push([o.name, new Box3().setFromObject(o)]) })
    expect(parts.length).toBeGreaterThan(8)
    for (const [name, b] of parts) {
      if (name.startsWith('push_plate')) expect(W.leg.x1 - b.min.x, name).toBeLessThan(HANDRAIL_PROJECTION_M)
      else if (b.min.y < AVATAR_HEIGHT_M) expect(W.leg.y1 + b.max.z, name).toBeLessThan(0.001)
    }
    expect(buildScene(CORRIDOR_WORLD).corridor.getObjectByName('exit_door')).toBeUndefined()
  })

  it('has its push plate on the side wall, within the 0.38–1.22 m side-reach range', () => {
    const b = new Box3().setFromObject(corridor.getObjectByName('push_plate_backing'))
    expect(b.max.x).toBeCloseTo(W.leg.x1, 5)
    expect(b.min.y).toBeGreaterThan(0.38)
    expect(b.max.y).toBeLessThan(1.22)
    expect(-(b.min.z + b.max.z) / 2).toBeCloseTo(W.leg.y1 - PUSH_PLATE_M.setback, 5)
  })

  it('the follow camera stays inside the building up the leg', () => {
    const isFree = makeFreeSpace(W)
    for (let y = 0.8; y < 6.5; y += 0.2) {
      const { ground } = followCamera({ x: 10.1, y, heading: Math.PI / 2 }, isFree)
      expect(isFree(ground), `y=${y}`).toBe(true)
    }
  })
})
