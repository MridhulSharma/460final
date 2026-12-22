import { Mesh } from 'three'
import { describe, expect, it } from 'vitest'
import { createCorridorWorld } from '../sim/worldModel.js'
import { FIELD_LIFT_M, createClearanceField, fieldFromSearch } from './clearanceField.js'
import { RIBBON_LIFT_M } from './intentCone.js'
import { buildScene } from './sceneRoot.js'

// The GLSL itself is checked in the browser against pointSegmentDistance; vitest has no GPU.
describe('clearance field', () => {
  const world = createCorridorWorld({ doorwayClearWidth: 1.0 })
  const { scene } = buildScene(world)
  const { object } = createClearanceField(world, scene)
  const { uniforms } = object.children[0].material

  it('packs the segments of the world it is given, not the benchmark (the drift bug)', () => {
    expect(uniforms.uSegCount.value).toBe(world.segments.length)
    expect([...uniforms.uSegments.value.image.data]).toEqual(world.segments.flatMap(({ a, b }) => [a.x, a.y, b.x, b.y].map(Math.fround)))
    expect(uniforms.uInscribedRadius.value).toBe(world.inscribedRadius)
  })

  it('covers every floor mesh, and each vertex carries its own ROS ground position', () => {
    const floors = []
    scene.traverse((o) => { if (o instanceof Mesh && o.userData.floor) floors.push(o) })
    expect(object.children).toHaveLength(floors.length)
    for (const plane of object.children) {
      plane.updateMatrixWorld()
      const { position, aGround } = plane.geometry.attributes
      for (let i = 0; i < position.count; i += 1) {
        const p = plane.position.clone().fromBufferAttribute(position, i).applyMatrix4(plane.matrixWorld)
        expect(p.x).toBeCloseTo(aGround.getX(i), 5)
        expect(-p.z).toBeCloseTo(aGround.getY(i), 5)
        expect(p.y).toBeCloseTo(FIELD_LIFT_M, 5)
      }
    }
  })

  it('lies between the floor seam and the intent cone', () => {
    expect(FIELD_LIFT_M).toBeGreaterThan(0.0015)
    expect(FIELD_LIFT_M).toBeLessThan(RIBBON_LIFT_M)
  })

  it('is off unless ?field=1', () => {
    expect(fieldFromSearch('')).toBe(false)
    expect(fieldFromSearch('?field=0')).toBe(false)
    expect(fieldFromSearch('?door=1.0&field=1')).toBe(true)
  })
})
