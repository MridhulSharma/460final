// Arcball maths: pointer → virtual unit sphere → quaternion. No camera, no state, no Euler angles.

import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'

const UP = new Vector3(0, 1, 0)
/** A levelled view stops ~6° short of straight up or down, where "level" stops meaning anything. */
const MIN_HORIZONTAL = 0.1

/** A point in NDC on the virtual unit sphere, or on its silhouette when the pointer is outside it. */
export function toSphere(x, y) {
  const r2 = x * x + y * y
  return r2 <= 1 ? new Vector3(x, y, Math.sqrt(1 - r2)) : new Vector3(x, y, 0).normalize()
}

/** The rotation carrying v0 to v1. acos is clamped: rounding can push the dot product past 1, giving NaN. */
export function dragQuaternion(v0, v1) {
  const axis = new Vector3().crossVectors(v0, v1)
  if (axis.lengthSq() < 1e-16) return new Quaternion() // no drag, no axis
  return new Quaternion().setFromAxisAngle(axis.normalize(), Math.acos(MathUtils.clamp(v0.dot(v1), -1, 1)))
}

/** Unrolled orientation whose local +Z, the side the camera sits on, is `dir`. */
export function lookFrom(dir) {
  const right = new Vector3().crossVectors(UP, dir).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, new Vector3().crossVectors(dir, right), dir))
}

/**
 * `q` with its roll removed and its view direction kept. `overPole`: q was reached by a drag from a
 * level view, so upside down means the drag went over the top, and it is held there.
 */
export function level(q, overPole = false) {
  const dir = new Vector3(0, 0, 1).applyQuaternion(q)
  const up = UP.clone().applyQuaternion(q)
  const flat = new Vector3(dir.x, 0, dir.z)
  // Close to vertical, or past it, the camera's own up vector still says which side it came from.
  if (flat.length() < MIN_HORIZONTAL || (overPole && up.y < 0)) flat.set(up.x, 0, up.z).multiplyScalar(-Math.sign(dir.y))
  flat.normalize()
  const h = Math.max(MIN_HORIZONTAL, dir.dot(flat))
  return lookFrom(flat.multiplyScalar(h).setY(Math.sign(dir.y) * Math.sqrt(Math.max(0, 1 - h * h))))
}
