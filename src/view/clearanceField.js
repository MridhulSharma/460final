// The clearance field: at every floor point, the distance to the nearest collision segment, drawn
// as a heatmap with a contour at the footprint's inscribed radius.
//
// A picture of simulation data, never a second source of truth. The segments are packed from the
// world object the caller is simulating, so ?door= cannot draw one doorway over another, and where
// this disagrees with pointSegmentDistance (sim/collision.js) this is wrong.
//
// It is a distance field for a POINT, so it speaks for the inscribed circle, not the oriented
// rectangle. The rectangle contains that circle: outside the contour no heading is legal, inside it
// some headings may still collide.

import { BufferAttribute, DataTexture, FloatType, Group, RGBAFormat, ShaderMaterial } from 'three'
import { horizontalPlane } from './corridor.js'

/** Between the floor seam (1.5 mm) and the intent cone (4 mm). */
export const FIELD_LIFT_M = 0.003

/** `?field=1` starts with the field showing. */
export const fieldFromSearch = (search = globalThis.location?.search ?? '') => new URLSearchParams(search).get('field') === '1'

/** The distance function on its own, so the gate can sample exactly what is drawn. */
export const CLEARANCE_GLSL = /* glsl */ `
uniform sampler2D uSegments; // one texel per segment: a.xy, b.xy in ROS metres
uniform int uSegCount;

float clearanceAt(vec2 p) {
  float d2 = 1e6;
  for (int i = 0; i < uSegCount; i++) {
    vec4 s = texelFetch(uSegments, ivec2(i, 0), 0);
    vec2 ab = s.zw - s.xy;
    vec2 ap = p - s.xy;
    vec2 r = ap - ab * clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    d2 = min(d2, dot(r, r));
  }
  return sqrt(d2);
}
`

const VERTEX = /* glsl */ `
attribute vec2 aGround;
varying vec2 vGround;

void main() {
  vGround = aGround;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// Colours are scene-linear and stay under the 0.90 bloom threshold.
const FRAGMENT = /* glsl */ `
${CLEARANCE_GLSL}
uniform float uInscribedRadius;
uniform float uOpacity;
varying vec2 vGround;

void main() {
  float d = clearanceAt(vGround);
  vec3 contact = vec3(0.60, 0.02, 0.02);
  vec3 limit = vec3(0.85, 0.38, 0.03);
  vec3 roomy = vec3(0.02, 0.16, 0.55);
  vec3 heat = d < uInscribedRadius
    ? mix(contact, limit, d / uInscribedRadius)
    : mix(limit, roomy, smoothstep(uInscribedRadius, 1.0, d));
  float halfWidth = max(0.008, fwidth(d)); // 16 mm, never thinner than two pixels
  float contour = 1.0 - smoothstep(halfWidth, 2.0 * halfWidth, abs(d - uInscribedRadius));
  gl_FragColor = vec4(mix(heat, vec3(0.85), contour), mix(uOpacity, 1.0, contour));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/**
 * @param {object} world the world the simulation is using
 * @param {import('three').Object3D} scene the built scene; the field covers its floor meshes
 */
export function createClearanceField(world, scene) {
  const texels = Float32Array.from(world.segments.flatMap(({ a, b }) => [a.x, a.y, b.x, b.y]))
  const segments = new DataTexture(texels, world.segments.length, 1, RGBAFormat, FloatType)
  segments.needsUpdate = true
  const material = new ShaderMaterial({
    uniforms: {
      uSegments: { value: segments },
      uSegCount: { value: world.segments.length },
      uInscribedRadius: { value: world.inscribedRadius },
      uOpacity: { value: 0.65 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
  })

  const object = new Group()
  object.name = 'clearanceField'
  scene.traverse(({ userData: { floor, rect } }) => {
    if (!floor) return
    const plane = horizontalPlane(rect, FIELD_LIFT_M, true, material, 'clearance_field')
    // horizontalPlane lays local (x, y) along ROS (x, y) about the rect's centre.
    const { position } = plane.geometry.attributes
    const ground = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i += 1) {
      ground[2 * i] = (rect.x0 + rect.x1) / 2 + position.getX(i)
      ground[2 * i + 1] = (rect.y0 + rect.y1) / 2 + position.getY(i)
    }
    plane.geometry.setAttribute('aGround', new BufferAttribute(ground, 2))
    plane.renderOrder = -1 // under the intent cone, which is also transparent
    object.add(plane)
  })

  return {
    object,
    dispose() {
      for (const plane of object.children) plane.geometry.dispose()
      material.dispose()
      segments.dispose()
    },
  }
}
