// Phase 5a — the real-time lighting rig (handoff_sim §6.3; handoff Phase 5 T5.2–T5.6). No bake.
//
// The light table, exactly:
//   Ceiling troughs ×4   RectAreaLight 1.20 × 0.30 m, every 3.0 m, 3000 K #FFB46B
//   Cove wash ×2         RectAreaLight, uplight along the LEFT wall, 2700 K #FFA957, low
//   End-window daylight  DirectionalLight, low afternoon angle, 5200 K #FFECE0 — the ONLY shadow caster
//   Window fill ×2       RectAreaLight at each aperture, matched to its emissive sky plane
//   Room task light      RectAreaLight over the couch position, 3000 K, low
//   Practicals           Emissive meshes: trough diffusers, window sky planes, exit sign. No light.
// Plus PMREM RoomEnvironment as scene.environment at low intensity (set in sceneRoot, which owns
// the renderer), never as scene.background.
//
// Shadows: exactly one caster. PCFSoftShadowMap was REMOVED in three r187 (the renderer warns and
// falls back to PCFShadowMap); PCFShadowMap now samples a Vogel disk scaled by shadow.radius, so
// "PCF soft, radius 4" is PCFShadowMap with radius 4. The shadow frustum is fitted to the building's
// bounding box in light space: everything outside a directional light's shadow camera is treated as
// LIT, so the frustum must also cover the room or the sun would reach its floor through solid walls.
//
// Area lights do not cast shadows and are not occluded. Intensities are kept low enough that what
// leaks through a wall (a corridor trough reaching the room floor at grazing angles) stays below
// what the room's own lights contribute.
//
// Invariant I4: nothing here is read by the simulation. View-only.

import {
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PlaneGeometry,
  RGBAFormat,
  RectAreaLight,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { CEILING_HEIGHT_M, ROOM_CEILING_HEIGHT_M, TROUGH_M, WALL_THICKNESS_M } from '../sim/constants.js'
import { rosToThree } from './frame.js'
import { roomRect } from './corridor.js'

// --- Colour temperatures (hex values from the light table) ---------------------------------------
export const KELVIN = Object.freeze({
  K3000: 0xffb46b,
  K2700: 0xffa957,
  K5200: 0xffece0,
})
/**
 * The old flat sky colour. No longer any light's colour (the fills are derived from the gradient each
 * window shows: windowFillColour). Kept as the reference the fill LEVEL was tuned at in 5a, so
 * re-matching the colour does not move the light level.
 */
export const SKY_HEX = 0xe6eef5
/** Exit sign practical (no legible text). */
export const EXIT_HEX = 0x2fbf71

// --- Levels. Checked against a rendered-frame histogram and reveal/wall/spawn pixel samples at 1080p
// (handoff_sim §9, 6.3 entry): 0 pure black, 0 clipped, reveal brighter than the wall beside it.
// Note: the environment carries most of the fill (I-9). Re-tune exposure when materials land.
export const LIGHT_LEVELS = Object.freeze({
  trough: 9.0,
  cove: 2.2,
  sun: 3.2,
  windowFill: 2.6,
  task: 3.5,
  environment: 0.32,
  diffuserEmissive: 3.0,
  exitEmissive: 1.2,
})
/**
 * Sun: low afternoon, from beyond the end window, swung toward −Y so its patch lands on the LEFT
 * wall. At +24° the patch lit the right wall beside the far jamb (+22.6 luma at 1.2 m) and made the
 * wall outshine the reveal. Changed 2026-11-22 with Mridhul's approval (handoff_sim §9).
 */
export const SUN = Object.freeze({ elevationDeg: 19, azimuthDeg: -24, distance: 25 })
// PCFSoftShadowMap is removed in r187; PCFShadowMap's Vogel-disk kernel consumes shadow.radius
// (shadowmap_pars_fragment: `vec2 radius = shadowRadius * texelSize`), so radius 4 is a real 4-texel
// penumbra. Recorded as a deviation from the §6.3 table in handoff_sim §9.
export const SHADOW = Object.freeze({ type: PCFShadowMap, mapSize: 2048, radius: 4, bias: -0.0004, normalBias: 0.025 })

/** The emissive practical for the trough and task-light diffusers. */
export function diffuserMaterial() {
  return new MeshStandardMaterial({ color: 0x000000, emissive: KELVIN.K3000, emissiveIntensity: LIGHT_LEVELS.diffuserEmissive, roughness: 1, metalness: 0 })
}

let rectLibReady = false
/** RectAreaLightUniformsLib.init() exactly once, before the first RectAreaLight. */
export function initRectAreaLights() {
  if (rectLibReady) return
  RectAreaLightUniformsLib.init()
  rectLibReady = true
}

const v3 = (p) => new Vector3(p.x, p.y, p.z)

/** A RectAreaLight at a ROS point facing along a Three.js direction. */
function rectLight({ name, color, intensity, width, height, at, facing, up = null }) {
  const l = new RectAreaLight(color, intensity, width, height)
  l.name = name
  const p = rosToThree(at)
  l.position.set(p.x, p.y, p.z)
  if (up) l.up.copy(up)
  l.lookAt(v3(p).add(facing))
  return l
}

/**
 * The window sky, bottom (v = 0) to top (v = 1) of the sky plane, as SCENE-LINEAR radiance. Warmer
 * and brightest just above the horizon, cooler and darker toward the top. The bloom threshold
 * (post.js, luminanceThreshold 0.90) is applied to scene-linear luminance before tone mapping, so the
 * horizon stop sits just ABOVE it (Rec.709 luminance 0.936) and everything else below: only the
 * hottest band blooms. The previous plane was a flat #E6EEF5 × 1.6 ≈ 1.36 everywhere: featureless,
 * and all of it over the threshold. The sky plane spans ap.height + 1.0, so head-on the aperture
 * shows v ≈ 0.21–0.79; the hot band lands in its lower third.
 *
 * A third element `true` marks a HORIZON stop: those, and only those, are multiplied by
 * SKY_HORIZON_GAIN. The shoulders at 0.22 and 0.36 sit below the threshold, so the band over it
 * stays narrow (v ≈ 0.22–0.38) however hot the horizon is made.
 */
export const SKY_STOPS = Object.freeze([
  [0.0, [0.5, 0.47, 0.42]], // ground haze
  [0.22, [0.84, 0.8, 0.72]], // lower shoulder, 0.80
  [0.27, [1.0, 0.93, 0.8], true], // horizon glow: luminance 0.936 × SKY_HORIZON_GAIN
  [0.31, [1.0, 0.93, 0.8], true],
  [0.36, [0.9, 0.86, 0.79]], // upper shoulder, 0.86
  [0.42, [0.86, 0.85, 0.82]], // 0.85
  [0.7, [0.62, 0.68, 0.76]], // 0.67
  [1.0, [0.36, 0.45, 0.58]], // 0.44, cool zenith
])
/** v at the middle of the horizon band (for tests and the encode scale). */
export const SKY_HORIZON_V = 0.29
/**
 * Highlights (handoff_sim §9, 27 Nov). At 1.0 (horizon luminance 0.936) the frame had no top decile:
 * > 229 luma was 0.000 in every pose, max 216. AgX compresses hard above ~1 and the warm grade's
 * 0.985 green gain caps luma near 216 for anything up to ~2.4 linear. Measured with look.js: 1.5,
 * 2.0, 2.6 → max 216; 4 → 226; 6 → 236–237 with > 229 at 0.2–0.3 % and any255 = 0. Only the horizon
 * stops are multiplied; everything the 5a lighting was tuned against stays put.
 */
export const SKY_HORIZON_GAIN = 6
/** The sky plane is the aperture plus these margins, so the reveals frame it at any angle. */
export const SKY_PLANE_MARGIN_M = Object.freeze({ width: 1.2, height: 1.0 })
export const luminance709 = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Linear radiance of the sky at v ∈ [0, 1] (piecewise linear between SKY_STOPS). */
export function skyAt(v, gain = SKY_HORIZON_GAIN) {
  const s = SKY_STOPS.map(([at, c, hot]) => [at, hot ? c.map((x) => x * gain) : c])
  const t = Math.min(1, Math.max(0, v))
  let k = 0
  while (k < s.length - 2 && t > s[k + 1][0]) k += 1
  const [v0, c0] = s[k]
  const [v1, c1] = s[k + 1]
  const u = (t - v0) / (v1 - v0)
  return c0.map((c, i) => c + (c1[i] - c) * u)
}

const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

/**
 * Largest linear channel any sky texel takes, over BOTH windows. Textures store sky / this; the
 * material multiplies it back. It has to cover the room window too (28 Nov): skyGradientTexture
 * clamps at 1 after dividing, so a room band hotter than the end window's peak would silently clip in
 * the stored 8 bits. Both textures share one scale, so this does not change what the end window shows.
 */
export const skyEncodeScale = () => Math.max(1, ...skyAt(SKY_HORIZON_V), roomSkyMax())

/**
 * Soft foliage for the ROOM window only (handoff T4.4: "sky and soft foliage only"): tree crowns
 * across the lower part of the view, hazed toward the sky behind them, no hard edges. Seeded, so
 * every build draws the same picture. Head-on the room window shows plane u 0.25–0.75 and
 * v ≈ 0.21–0.79. The crowns sit in v 0.25–0.6, over the horizon band, so the room window does not
 * carry the corridor window's hot glow; the sky above them stays clear.
 */
const FOLIAGE_BLOBS = (() => {
  let seed = 20261127
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
  return Array.from({ length: 30 }, () => ({ u: rnd() * 1.1 - 0.05, v: 0.34 + rnd() * 0.14, r: 0.06 + rnd() * 0.08, shade: rnd() }))
})()
const smoothstep01 = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }

/** [alpha, linear rgb] of the foliage at plane (u, v). */
export function foliageAt(u, v) {
  let f = (0.4 + 0.015 * Math.sin(u * 19) - v) / 0.12 // hedge line, over the horizon band
  let shade = 0.3
  for (const b of FOLIAGE_BLOBS) {
    const dv = v - b.v
    const k = 1 - Math.hypot(u - b.u, dv * (dv < 0 ? 0.5 : 1.15)) / b.r // crowns run down into the hedge: no sky pockets under them
    if (k > f) { f = k; shade = b.shade }
  }
  const lit = smoothstep01((v - 0.2) / 0.25) * 0.6 + shade * 0.4 // crown tops catch the light
  const leaf = [0.05 + 0.08 * lit, 0.09 + 0.14 * lit, 0.03 + 0.04 * lit]
  const haze = skyAt(v, 1)
  return [smoothstep01(f / 0.6), leaf.map((c, i) => c + (haze[i] - c) * 0.2)]
}

/**
 * The room window's bright sky band (I-23, closed 28 Nov). The pane already showed CLEAR sky above the
 * treeline — foliage alpha is measurably 0 from v = 0.5928 up — but `roomSkyAt` fed it through
 * `skyAt(v, 1)`, UNGAINED, so the brightest thing in the room pose reached luma 199 and the frame had
 * no top decile at all (> 229 = 0.000). The room read as frosted glass, and with no bright reference
 * anywhere in shot its walls read muddy — even though they are the corridor's own wall material at the
 * corridor's own frame mean (room 119.15 against mid 121.71, 27 Nov).
 *
 * The fix mirrors the end window's own mechanism rather than inventing one: a narrow gained band with
 * smooth shoulders, placed just above the measured foliage edge. The band starts at v0 = 0.60, clear of
 * the crowns, so the gain is exactly 1 everywhere foliage alpha can be non-zero and the soft crown
 * edges still cannot fringe — which is the property the ungained design was protecting.
 *
 * LEVEL. ROOM_SKY_GAIN is set so the band peaks at the END window's horizon radiance, which look.js
 * measured on 27 Nov as max luma 236, > 229 at 0.2–0.3 % and any255 = 0. That is the lowest rung of the
 * 27 Nov ladder known to clear the top decile with nothing clipped, so matching it IS that ladder's
 * answer rather than a fresh guess. The band is also narrower than the end window's hot band, so bloom
 * stays at least as confined. Confirm: node scripts/perf/look.js --shots --poses room,approach,mid
 */
export const ROOM_SKY_BAND = Object.freeze({ v0: 0.6, v1: 0.65, v2: 0.69, v3: 0.74 })
export const ROOM_SKY_GAIN = 8

/** The gain envelope across ROOM_SKY_BAND: 1 outside it, ROOM_SKY_GAIN on the plateau, smooth between. */
export function roomSkyGain(v) {
  const { v0, v1, v2, v3 } = ROOM_SKY_BAND
  if (v <= v0 || v >= v3) return 1
  const w = v < v1 ? smoothstep01((v - v0) / (v1 - v0)) : v <= v2 ? 1 : smoothstep01((v3 - v) / (v3 - v2))
  return 1 + (ROOM_SKY_GAIN - 1) * w
}

let roomSkyMaxCache = null
/**
 * Largest linear channel the room sky takes anywhere on its plane. The gained band sits where foliage
 * alpha is 0, so this is really a scan in v, but it samples u as well so the figure stays correct if
 * the crowns are ever moved. Memoised: skyEncodeScale() asks for it on every texture build.
 */
export function roomSkyMax(nv = 256, nu = 9) {
  if (roomSkyMaxCache !== null) return roomSkyMaxCache
  let m = 0
  for (let j = 0; j < nv; j += 1) {
    for (let i = 0; i < nu; i += 1) m = Math.max(m, ...roomSkyAt((i + 0.5) / nu, (j + 0.5) / nv))
  }
  roomSkyMaxCache = m
  return m
}

/**
 * Room window: the sky with the foliage composited over it. Linear radiance at plane (u, v). The sky
 * behind the trees stays UNGAINED (roomSkyGain is 1 there): the horizon is hidden by them, and the
 * soft crown edges would otherwise let the glow through as bright rims.
 */
export function roomSkyAt(u, v) {
  const [a, leaf] = foliageAt(u, v)
  const g = roomSkyGain(v)
  return skyAt(v, 1).map((c, i) => c * g + (leaf[i] - c * g) * a)
}

/**
 * A window sky texture, generated in code (no asset). A DataTexture rather than a 2D canvas so it
 * builds headless in the tests. Stored sRGB-encoded in 8 bits as sky / skyEncodeScale() and decoded
 * on sampling; skyMaterial sets the colour to that scale, so MeshBasicMaterial outputs exactly the
 * sky in scene-linear, above 1.0 where the horizon is. Grain (post) hides the 8-bit steps.
 * @param {{ rows?: number, cols?: number, at?: (u: number, v: number) => number[] }} [o]
 */
export function skyGradientTexture({ rows = 256, cols = 1, at = (u, v) => skyAt(v) } = {}) {
  const scale = skyEncodeScale()
  const data = new Uint8Array(rows * cols * 4)
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const c = at((i + 0.5) / cols, (j + 0.5) / rows)
      const k = (j * cols + i) * 4
      for (let ch = 0; ch < 3; ch += 1) data[k + ch] = Math.round(255 * linearToSrgb(Math.min(1, c[ch] / scale)))
      data[k + 3] = 255
    }
  }
  const t = new DataTexture(data, cols, rows, RGBAFormat)
  t.colorSpace = SRGBColorSpace
  t.wrapS = ClampToEdgeWrapping
  t.wrapT = ClampToEdgeWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearFilter
  t.name = 'sky_gradient'
  t.userData.encodeScale = scale
  t.needsUpdate = true
  return t
}

/** The practical for a sky texture: unlit, colour = the encode scale (a linear multiplier). */
export function skyMaterial(tex, name = 'sky_gradient') {
  const m = new MeshBasicMaterial({ map: tex })
  m.color.setScalar(tex.userData.encodeScale)
  m.name = name
  return m
}

/** Mean linear radiance of a sky over the part of its plane an aperture shows head-on. */
export function skyMean(at, ap, n = 48) {
  const du = ap.width / (ap.width + SKY_PLANE_MARGIN_M.width)
  const dv = ap.height / (ap.height + SKY_PLANE_MARGIN_M.height)
  const sum = [0, 0, 0]
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const c = at(0.5 + du * ((i + 0.5) / n - 0.5), 0.5 + dv * ((j + 0.5) / n - 0.5))
      for (let k = 0; k < 3; k += 1) sum[k] += c[k] / (n * n)
    }
  }
  return sum
}

/**
 * Linear tint on the window fill. The planes show the warm horizon, but most of the light a window
 * admits comes from the bluer sky above it. Set by eye, for a visible split against the 3000 K troughs.
 */
const SKYLIGHT_TINT = Object.freeze([0.42, 0.6, 1.0])

/**
 * Window fill, re-matched to the gradient (I-20). COLOUR: the chromaticity of what the aperture shows
 * (its mean linear radiance × SKYLIGHT_TINT, normalised to the largest channel). LEVEL: held at the luminous output
 * the 5a rig was tuned at (windowFill × luminance of the old flat SKY_HEX), for both windows. Scaling
 * by the sky's brightness instead would tie the room's light to the horizon gain (and drop the room
 * fill 2.6 → 1.5); levels are re-tuned by measurement, not as a side effect of the sky.
 * @returns {{ color: Color, intensity: number, mean: number[] }}
 */
export function windowFillColour(at, ap) {
  const mean = skyMean(at, ap)
  const cool = mean.map((c, k) => c * SKYLIGHT_TINT[k])
  const peak = Math.max(...cool)
  const color = new Color().setRGB(cool[0] / peak, cool[1] / peak, cool[2] / peak, LinearSRGBColorSpace)
  const old = new Color(SKY_HEX)
  const tuned = LIGHT_LEVELS.windowFill * luminance709([old.r, old.g, old.b])
  return { color, intensity: tuned / luminance709([color.r, color.g, color.b]), mean }
}

/** Soft radial-ish falloff texture for the jamb contact shadows: alpha = f(distance from the jamb line). */
function contactTexture() {
  const W = 64
  const H = 64
  const data = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j += 1) {
    const v = Math.abs((j + 0.5) / H - 0.5) * 2 // 0 at the centre line of the long axis
    const along = 1 - Math.max(0, v - 0.55) / 0.45 // fade the ends
    for (let i = 0; i < W; i += 1) {
      const u = Math.abs((i + 0.5) / W - 0.5) * 2 // 0 on the jamb line, 1 at the edge
      const a = Math.exp(-u * 4.5) * Math.max(0, along) * (1 - u)
      const k = (j * W + i) * 4
      data[k] = 255
      data[k + 1] = 255
      data[k + 2] = 255
      data[k + 3] = Math.round(255 * a)
    }
  }
  const t = new DataTexture(data, W, H, RGBAFormat)
  t.wrapS = ClampToEdgeWrapping
  t.wrapT = ClampToEdgeWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearFilter
  t.needsUpdate = true
  return t
}

/** The building's ground-plane extent plus height, in ROS. Used to fit the shadow frustum. */
export function buildingBox(world) {
  const room = roomRect(world)
  const t = WALL_THICKNESS_M
  return {
    x0: world.bounds.x0 - t,
    x1: world.bounds.x1 + t,
    y0: room.y0 - t,
    y1: (world.leg?.y1 ?? world.bounds.wallY) + t,
    z0: 0,
    z1: Math.max(CEILING_HEIGHT_M, ROOM_CEILING_HEIGHT_M) + TROUGH_M.depth + 0.02,
  }
}

/** Unit vector (Three.js) from the scene toward the sun. */
export function sunDirection() {
  const e = (SUN.elevationDeg * Math.PI) / 180
  const a = (SUN.azimuthDeg * Math.PI) / 180
  // ROS: from +X (beyond the end window), swung by the azimuth (positive toward +Y), raised by e.
  const ros = { x: Math.cos(e) * Math.cos(a), y: Math.cos(e) * Math.sin(a), z: Math.sin(e) }
  return v3(rosToThree(ros)).normalize()
}

/** Fit an orthographic shadow camera tightly around the building box, in light space. */
function fitShadowCamera(sun, world) {
  const b = buildingBox(world)
  const centre = rosToThree({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, z: (b.z0 + b.z1) / 2 })
  const dir = sunDirection()
  sun.position.copy(v3(centre).addScaledVector(dir, SUN.distance))
  sun.target.position.set(centre.x, centre.y, centre.z)
  sun.updateMatrixWorld(true)
  sun.target.updateMatrixWorld(true)
  const view = new Matrix4().lookAt(sun.position, sun.target.position, new Vector3(0, 1, 0))
  view.setPosition(sun.position)
  const inv = view.clone().invert()
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const x of [b.x0, b.x1]) {
    for (const y of [b.y0, b.y1]) {
      for (const z of [b.z0, b.z1]) {
        const p = v3(rosToThree({ x, y, z })).applyMatrix4(inv)
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
        minY = Math.min(minY, p.y)
        maxY = Math.max(maxY, p.y)
        minZ = Math.min(minZ, p.z)
        maxZ = Math.max(maxZ, p.z)
      }
    }
  }
  const pad = 0.05
  const cam = sun.shadow.camera
  cam.left = minX - pad
  cam.right = maxX + pad
  cam.bottom = minY - pad
  cam.top = maxY + pad
  cam.near = Math.max(0.1, -maxZ - pad)
  cam.far = -minZ + pad
  cam.updateProjectionMatrix()
}

/**
 * Build the light rig and practicals for a corridor group built by corridor.js.
 * @returns {{ lights: import('three').Light[], objects: import('three').Mesh[], sun: DirectionalLight, materials: import('three').Material[], textures: import('three').Texture[] }}
 */
export function buildLighting(world, corridor) {
  initRectAreaLights()
  const lights = []
  const objects = []
  const materials = []
  const textures = []
  const L = LIGHT_LEVELS
  const down = new Vector3(0, -1, 0)
  const housings = corridor.userData.housings

  // Ceiling troughs ×4, just below each diffuser, facing down. Width along the corridor (Three X).
  for (const h of housings.filter((x) => x.id.startsWith('trough_'))) {
    lights.push(rectLight({
      name: `${h.id}_light`, color: KELVIN.K3000, intensity: L.trough, width: h.x1 - h.x0, height: h.y1 - h.y0,
      at: { x: h.cx, y: h.cy, z: CEILING_HEIGHT_M + TROUGH_M.depth - 0.012 }, facing: down, up: new Vector3(0, 0, -1),
    }))
  }

  // Room task light, over the couch position. Its long side runs along ROS Y (Three Z).
  const task = housings.find((x) => x.id === 'room_task_light')
  lights.push(rectLight({
    name: `${task.id}_light`, color: KELVIN.K3000, intensity: L.task, width: task.x1 - task.x0, height: task.y1 - task.y0,
    at: { x: task.cx, y: task.cy, z: ROOM_CEILING_HEIGHT_M + TROUGH_M.depth - 0.012 }, facing: down, up: new Vector3(0, 0, -1),
  }))

  // Cove wash ×2: a concealed linear uplight high on the LEFT wall (+Y), aimed up and into the wall
  // so it washes the upper wall and the ceiling edge. Two runs, each half the corridor.
  const { x0, x1, wallY } = world.bounds
  const runLen = ((world.leg?.x0 ?? x1) - x0) / 2 // the left wall stops where the corner leg opens
  const coveFacing = v3(rosToThree({ x: 0, y: 0.55, z: 0.84 })).normalize() // toward +Y (wall) and up
  for (let i = 0; i < 2; i += 1) {
    lights.push(rectLight({
      name: `cove_${i}`, color: KELVIN.K2700, intensity: L.cove, width: runLen - 0.1, height: 0.12,
      at: { x: x0 + runLen * (i + 0.5), y: wallY - 0.16, z: 2.42 }, facing: coveFacing,
    }))
  }

  // Window fill ×2, in each aperture at the inner wall face, facing into the building, sized to the
  // aperture and coloured from the sky plane seen through it (windowFillColour). Practicals: the sky
  // planes themselves at fixed scene-linear radiance. The end window shows sky only; the room
  // window shows sky with soft foliage (T4.4).
  const skies = {
    end: { at: (u, v) => skyAt(v), tex: skyGradientTexture() },
    room: { at: roomSkyAt, tex: skyGradientTexture({ rows: 256, cols: 256, at: roomSkyAt }) },
  }
  for (const [key, ap] of Object.entries(corridor.userData.apertures)) {
    const { at, tex } = skies[key]
    textures.push(tex)
    const skyMat = skyMaterial(tex, `sky_${key}`)
    materials.push(skyMat)
    const inward = { x: -ap.outward.x, y: -ap.outward.y }
    const facing = v3(rosToThree({ ...inward, z: 0 })).normalize()
    const zc = ap.sill + ap.height / 2
    const fill = windowFillColour(at, ap)
    const light = rectLight({
      name: `window_fill_${key}`, color: 0xffffff, intensity: fill.intensity, width: ap.width, height: ap.height,
      at: { x: ap.centre.x + inward.x * 0.01, y: ap.centre.y + inward.y * 0.01, z: zc }, facing,
    })
    light.color.copy(fill.color)
    lights.push(light)
    // Sky plane: outside the glass line, larger than the aperture so the reveals frame it at any angle.
    const sky = new Mesh(new PlaneGeometry(ap.width + SKY_PLANE_MARGIN_M.width, ap.height + SKY_PLANE_MARGIN_M.height), skyMat)
    const back = ap.thickness + 0.35
    const sp = rosToThree({ x: ap.centre.x + ap.outward.x * back, y: ap.centre.y + ap.outward.y * back, z: zc })
    sky.position.set(sp.x, sp.y, sp.z)
    sky.lookAt(v3(sp).add(facing))
    sky.name = `sky_${key}`
    sky.castShadow = false // must never block the sun
    sky.receiveShadow = false
    sky.userData = { practical: true }
    objects.push(sky)
  }

  // Exit sign practical over the end window, flush-ish on the end wall, well above reach. No text.
  const exitMat = new MeshStandardMaterial({ color: 0x0a0a0a, emissive: EXIT_HEX, emissiveIntensity: L.exitEmissive, roughness: 0.6 })
  materials.push(exitMat)
  const exit = new Mesh(new PlaneGeometry(0.36, 0.15), exitMat)
  const end = corridor.userData.apertures.end
  const ep = rosToThree({ x: end.centre.x - 0.004, y: end.centre.y, z: end.head + 0.17 })
  exit.position.set(ep.x, ep.y, ep.z)
  exit.lookAt(ep.x - 1, ep.y, ep.z)
  exit.name = 'exit_sign'
  exit.userData = { practical: true }
  objects.push(exit)

  // Jamb contact shadows: a soft warm-dark decal at the foot of each jamb, so the opening reads as an
  // opening even with post-processing off (N8AO adds the general version in Phase 6).
  const tex = contactTexture()
  textures.push(tex)
  const contactMat = new MeshBasicMaterial({ color: 0x2a2420, alphaMap: tex, transparent: true, opacity: 0.55, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })
  materials.push(contactMat)
  for (const j of world.doorway.jambs) {
    const span = world.doorway.revealDepth + 0.36
    const m = new Mesh(new PlaneGeometry(0.26, span), contactMat)
    const c = rosToThree({ x: j.x, y: j.y - world.doorway.revealDepth / 2, z: 0.002 })
    m.position.set(c.x, c.y, c.z)
    m.rotation.x = -Math.PI / 2
    m.name = `contact_${j.x < world.doorway.centreX ? 'near' : 'far'}`
    m.renderOrder = 1
    m.userData = { contactShadow: true }
    objects.push(m)
  }

  // End-window daylight: the only shadow caster.
  const sun = new DirectionalLight(KELVIN.K5200, L.sun)
  sun.name = 'sun'
  sun.castShadow = true
  sun.shadow.mapSize.set(SHADOW.mapSize, SHADOW.mapSize)
  sun.shadow.radius = SHADOW.radius
  sun.shadow.bias = SHADOW.bias
  sun.shadow.normalBias = SHADOW.normalBias
  fitShadowCamera(sun, world)
  lights.push(sun)

  return { lights, objects, sun, materials, textures }
}

/** Shadow flags for the architecture: everything casts and receives except emissive practicals. */
export function applyShadowFlags(root) {
  root.traverse((o) => {
    if (!o.isMesh) return
    const practical = o.userData.diffuser || o.userData.practical || o.userData.contactShadow || o.isInstancedMesh
    o.castShadow = !practical
    o.receiveShadow = !o.userData.diffuser && !o.userData.practical
  })
}

/** Free what buildLighting allocated (geometries of its own meshes, materials, textures). */
export function disposeLighting(rig) {
  for (const o of rig.objects) o.geometry.dispose()
  for (const m of rig.materials) m.dispose()
  for (const t of rig.textures) t.dispose()
  for (const l of rig.lights) l.dispose?.()
}
