// Quaternion arcball around the avatar, read from the INTERPOLATED pose. View-only: it reads the pose
// and the world, and writes nothing the simulation reads.
//
// The camera sits at target + orientation · (0, 0, arm). `orientation` is one accumulated quaternion,
// never taken through Euler angles, and renormalised after every drag and every RENORMALISE_FRAMES.
//
// TWO MODES. Attached: the orientation lives in the avatar's frame, so the chosen angle holds as the
// chair turns. Detached: it lives in the world frame, so the view stops turning with the chair, though
// it still follows the chair's position.
//
// ROLL is locked when attached and free when detached. A true arcball rolls, which is right for
// inspecting an object and disorienting for driving one: with the horizon tilted, "left" on the keys is
// no longer left on the screen.
//
// OCCLUSION. The arm is sphere-cast against the world model, not the meshes, with the distance function
// the simulation uses. If a wall leaves less than ORBIT_MIN_M, the camera goes behind it and the walls
// in between are hidden for that frame: clipping through a wall is preferred to clipping the subject.
// Above the ceiling, the ceiling is hidden.

import { MathUtils, Quaternion, Vector3 } from 'three'
import { pointSegmentDistance } from '../sim/collision.js'
import { CEILING_HEIGHT_M, SWING_RADIUS_M } from '../sim/constants.js'
import { dragQuaternion, level, lookFrom, toSphere } from './arcball.js'
import { rosToThree, threeToRos, yawToThree } from './frame.js'

export const ARM_BACK_M = 2.6
export const ARM_UP_M = 1.8
export const LOOK_UP_M = 0.9
export const FOV_DEG = 55
export const NEAR_M = 0.05
/** Swing radius + 0.17 m: outside the footprint at any heading, with room for the near plane. */
export const ARM_MIN_M = SWING_RADIUS_M + 0.17
const ARM_MARGIN_M = 0.1
const MARCH_M = 0.01
/**
 * Dolly range. The chair's farthest point, a floor corner, is 1.05 m from the look-at point, so at
 * 1.2 m the camera is outside every part of it at any orientation, not only in plan.
 */
export const ORBIT_MIN_M = 1.2
export const ORBIT_MAX_M = 8
const FLOOR_CLEAR_M = 0.1
const RENORMALISE_FRAMES = 60
const Y = new Vector3(0, 1, 0)

/** Proper intersection of ground segments p–q and a–b. */
function crosses(p, q, a, b) {
  const d = (u, v, w) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x)
  const d1 = d(a, b, p)
  const d2 = d(a, b, q)
  const d3 = d(p, q, a)
  const d4 = d(p, q, b)
  return d1 * d2 < 0 && d3 * d4 < 0
}

/**
 * Wall meshes whose face the ground segment from the avatar to the camera crosses. Mesh names in
 * corridor.js are the world segment ids, so these ids are directly the meshes to hide.
 */
export function wallsBetween(world, from, to) {
  const faces = [...world.wallFaces, ...world.segments.filter((s) => s.kind === 'wall')]
  return faces.filter((s) => crosses(from, to, s.a, s.b)).map((s) => s.id)
}

/** Camera placement for a ROS pose: { arm, freeArm, position, target, ground } (Three.js coords). */
export function followCamera(pose, isFree) {
  const bx = -Math.cos(pose.heading)
  const by = -Math.sin(pose.heading)
  const at = (d) => ({ x: pose.x + bx * d, y: pose.y + by * d })

  // Longest arm, out to ARM_BACK_M, whose probe (arm + margin) is still inside the building.
  let freeArm = 0
  for (let d = 0; d <= ARM_BACK_M + 1e-9; d += MARCH_M) {
    if (!isFree(at(d + ARM_MARGIN_M))) break
    freeArm = d
  }
  const arm = Math.max(ARM_MIN_M, Math.min(ARM_BACK_M, freeArm))
  const ground = at(arm)
  return {
    arm,
    freeArm,
    ground,
    position: rosToThree({ x: ground.x, y: ground.y, z: ARM_UP_M }),
    target: rosToThree({ x: pose.x, y: pose.y, z: LOOK_UP_M }),
  }
}

/**
 * Sphere-cast from the target along `dir` (both ROS, 3D): how far a sphere of ARM_MARGIN_M travels, up
 * to `want`, before a wall stops it. Walls end at the ceiling, so a ray that clears them runs on.
 */
export function freeArm(world, target, dir, want) {
  const faces = [...world.wallFaces, ...world.segments.filter((s) => s.kind === 'wall' || s.kind === 'jamb')]
  const flat = Math.hypot(dir.x, dir.y)
  let t = 0
  while (t < want) {
    if (target.z + dir.z * t >= CEILING_HEIGHT_M) return want
    const p = { x: target.x + dir.x * t, y: target.y + dir.y * t }
    const gap = Math.min(...faces.map((s) => pointSegmentDistance(p, s.a, s.b))) - ARM_MARGIN_M
    if (gap <= 0) return t
    // No wall is nearer than `gap` in plan, so the ray may advance that far in plan.
    t += Math.min(Math.max(gap / Math.max(flat, 1e-6), MARCH_M), MARCH_M * 25)
  }
  return want
}

/**
 * @param {import('three').PerspectiveCamera} camera
 * @param {object} world
 * @param {import('three').Object3D} [walls] group whose children are named by segment id
 */
export function createFollowRig(camera, world, walls = null) {
  const ceiling = walls?.getObjectByName('ceiling')
  const yaw = new Quaternion()
  // The opening view: behind the avatar and above it, ARM_BACK_M and ARM_UP_M as before.
  let orientation = lookFrom(new Vector3(-ARM_BACK_M, ARM_UP_M - LOOK_UP_M, 0).normalize())
  let attached = true
  let arm = Math.hypot(ARM_BACK_M, ARM_UP_M - LOOK_UP_M)
  let distance = arm
  let drag = null
  let frames = 0
  let hidden = []

  return {
    get attached() { return attached },
    /** The arm asked for by the wheel, and the arm in use after occlusion. */
    get arm() { return arm },
    get distance() { return distance },
    get orientation() { return orientation.clone() },

    /** Pointer positions in NDC. */
    dragStart(x, y) {
      drag = { v0: toSphere(x, y), from: orientation.clone() }
    },
    dragTo(x, y) {
      if (!drag) return
      const q = dragQuaternion(drag.v0, toSphere(x, y))
      if (attached) { q.z = 0; q.normalize() } // no twist about the line of sight
      // orientation = q · orientation, with q's axis carried from the screen into the orientation's own
      // frame (from · q⁻¹ · from⁻¹), and inverted because the camera moves rather than the subject. That
      // product reduces to from · q⁻¹. Always from the drag's start, so a closed drag leaves no drift.
      orientation = drag.from.clone().multiply(q.invert()).normalize()
      if (attached) orientation = level(orientation, true)
    },
    dragEnd() {
      drag = null
    },
    dolly(factor) {
      arm = MathUtils.clamp(arm * factor, ORBIT_MIN_M, ORBIT_MAX_M)
    },
    /** Swap frames without moving the view; re-attaching levels any roll. */
    toggleAttached() {
      drag = null
      orientation = attached ? yaw.clone().multiply(orientation) : level(yaw.clone().invert().multiply(orientation))
      attached = !attached
    },

    update(pose) {
      frames += 1
      if (frames % RENORMALISE_FRAMES === 0) orientation.normalize()
      yaw.setFromAxisAngle(Y, yawToThree(pose.heading))
      camera.quaternion.copy(orientation)
      if (attached) camera.quaternion.premultiply(yaw)
      const dir = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion)
      const targetRos = { x: pose.x, y: pose.y, z: LOOK_UP_M }

      const free = freeArm(world, targetRos, threeToRos(dir), arm)
      distance = Math.max(ORBIT_MIN_M, free)
      // Never under the floor: slide round the sphere until the camera is just above it.
      const lowest = (FLOOR_CLEAR_M - LOOK_UP_M) / distance
      if (dir.y < lowest) {
        const up = Y.clone().applyQuaternion(camera.quaternion)
        const flat = Math.hypot(dir.x, dir.z) > 1e-3 ? new Vector3(dir.x, 0, dir.z) : new Vector3(up.x, 0, up.z)
        const raised = flat.normalize().multiplyScalar(Math.sqrt(1 - lowest * lowest)).setY(lowest)
        camera.quaternion.premultiply(new Quaternion().setFromUnitVectors(dir, raised))
        dir.copy(raised)
      }
      const target = rosToThree(targetRos)
      camera.position.set(target.x, target.y, target.z).addScaledVector(dir, distance)

      if (!walls) return
      for (const o of hidden) o.visible = true
      hidden = []
      if (ceiling) ceiling.visible = camera.position.y < CEILING_HEIGHT_M
      if (distance <= free) return
      const ids = new Set(wallsBetween(world, pose, threeToRos(camera.position)))
      if (!ids.size) return
      // The wall's own meshes (an aperture wall is several) and every trim hosted on it.
      walls.traverse((o) => {
        if (o.isMesh && (ids.has(o.userData.segmentId) || ids.has(o.userData.host))) { o.visible = false; hidden.push(o) }
      })
    },
  }
}
