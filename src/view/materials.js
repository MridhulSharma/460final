// Phase 4 — architectural materials (handoff Phase 4 T4.2, T4.5, T4.6). Corridor, room and fittings
// only; the avatar (chairView.js) is Phase 4b and untouched here.
//
// One shared MeshStandardMaterial per surface type, built flat (the fallback, and the `?grey=1`
// scene), then given Poly Haven CC0 maps when they load. Rules, each enforced in code:
//
//  - MEAN-NORMALISED MAPS. `color` and `roughness` are the specified target values. A shader patch
//    divides the albedo map by its measured linear mean and the roughness map by its mean, so a map
//    contributes variation only: the textured surface averages exactly its flat fallback. Loading or
//    failing a texture cannot move the overall level, and the Phase 5a lighting stays valid.
//  - ROUGHNESS FLOOR 0.25, clamped in the shader after the map (handoff Phase 4: nothing is a mirror).
//  - TILING IN METRES. Textured meshes get world-space box-projected UVs in metres (applyWorldUVs),
//    and each map's repeat is 1 / its real-world size (Poly Haven `dimensions`). So every surface,
//    of any size, shows the texture at true scale: a 12 m wall is 12 / 3.0 = 4 copies, never one
//    stretched copy. A shared material cannot carry a per-mesh repeat; world UVs make one unnecessary.
//  - COLOUR SPACES. Albedo is sRGB; normal (OpenGL convention) and ARM stay linear (NoColorSpace).
//    ARM is Poly Haven's packed map: R = AO, G = roughness, B = metal. three reads aoMap from R and
//    roughnessMap from G, so one file is both. metalnessMap is not used (all sets are dielectric).
//  - ANISOTROPY min(8, renderer max).
//  - FALLBACK. A set loads all-or-nothing; any failure leaves its surfaces flat and logs ONCE per
//    page (one warning listing every failed set). A missing texture is never blank or black.
//  - PROCEDURAL SETS (28 Nov) are generated in code rather than downloaded, and then go through every
//    rule above unchanged. See the PROCEDURAL SETS block below.
//
// Invariant I4: view only. Nothing here is read by the simulation.

import {
  BackSide,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  ShaderChunk,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three'

/**
 * Door lining (reveal faces + head soffit, and now the architrave). Lighter than the wall so the
 * opening reads at every height: no light in the §6.3 table can make a reveal facing along the
 * corridor brighter than the wall beside it. Chosen by Mridhul, 2026-11-22 (handoff_sim I-16).
 */
export const JAMB_LINING_HEX = 0xe0ddd6

export const ROUGHNESS_FLOOR = 0.25
export const MAX_ANISOTROPY = 8

/**
 * Monitor screen reflectivity (28 Nov, handoff_sim §9). The scene environment is a PMREM of
 * three's RoomEnvironment scaled to `environmentIntensity` 0.32, so at the default intensity of 1 a
 * dark screen facing away from the window returns almost nothing and reads as a hole in the desk.
 * 3.1 restores roughly unity environment response on that one surface: a faint, broad reflection of
 * the room at roughness 0.25. Still no map, no emissive and no UI.
 */
export const SCREEN_ENV_INTENSITY = 3.1

/**
 * The texture sets in frontend/public/textures/<slug>/ (licences: assets/LICENSES.md). `tileM` is
 * Poly Haven's published real-world size. `diffuseMean` is the mean of the sRGB-DECODED albedo
 * pixels (linear, per channel) and `roughMean` the mean of the ARM green channel, both measured from
 * the shipped 1K files (handoff_sim §9, 24 Nov). Re-measure if a file is replaced.
 */
export const TEXTURE_SETS = Object.freeze({
  terrazzo_tiles: Object.freeze({ tileM: 2.0, diffuseMean: [0.2563, 0.1588, 0.1011], roughMean: 0.2829 }),
  beige_wall_001: Object.freeze({ tileM: 3.0, diffuseMean: [0.3404, 0.2622, 0.1879], roughMean: 0.6213 }),
  beige_wall_002: Object.freeze({ tileM: 3.0, diffuseMean: [0.2271, 0.1582, 0.0921], roughMean: 0.666 }),
  okoume_veneer: Object.freeze({ tileM: 1.0, diffuseMean: [0.6391, 0.3678, 0.2252], roughMean: 0.6464 }),
  oak_veneer_03: Object.freeze({ tileM: 1.0, diffuseMean: [0.7603, 0.5995, 0.456], roughMean: 0.4796 }),
  teak_veneer: Object.freeze({ tileM: 1.0, diffuseMean: [0.4333, 0.2242, 0.0951], roughMean: 0.6545 }),
})
export const TEXTURE_FILES = Object.freeze({ diff: 'diff_1k.jpg', nor: 'nor_gl_1k.jpg', arm: 'arm_1k.jpg' })

// ---------------------------------------------------------------------------------------------------
// PROCEDURAL SETS (28 Nov). The room props needed fabric and vinyl, which the six Poly Haven sets do
// not cover. Generated in code instead of downloaded — the same choice lighting.js already makes for
// the window sky, and for the same reasons: zero payload, deterministic, unit-testable, no third-party
// asset to licence. They go through the IDENTICAL pipeline as the file sets (mean-normalised maps,
// roughness floor, world-metre tiling, anisotropy cap, all-or-nothing fallback), so nothing below
// treats them as a special case once they are built.
//
// A set is a pure `build(u, v)` on the unit tile returning:
//   albedo  scene-LINEAR grey around 0.5. GREYSCALE on purpose: the mean-normalisation divides the
//           map by its own measured mean, so a constant tint would cancel exactly and only the
//           variation survives. Surface COLOUR stays one decision, in SURFACES[name].hex.
//   height  0..1, differentiated into the normal map.
//   rough   0..1 variation for the ARM green channel. Its absolute level cancels in the same way.
//   ao      0..1 for the ARM red channel. This one is NOT normalised (the shader patch does not
//           touch aoMap), so it is kept near 1: a procedural set must not darken a surface.
// ---------------------------------------------------------------------------------------------------

/** Texels per side of a generated map. Power of two, so mipmaps are exact. */
export const PROCEDURAL_SIZE = 128

const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const clamp01 = (x) => Math.min(1, Math.max(0, x))

/** Integer hash. No Math.random anywhere: every build must draw the same maps. */
function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Value noise at `f` cells per tile, smoothstep-interpolated. The lattice wraps mod f, so it tiles. */
function vnoise(u, v, f) {
  const x = u * f
  const y = v * f
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const sx = (x - xi) * (x - xi) * (3 - 2 * (x - xi))
  const sy = (y - yi) * (y - yi) * (3 - 2 * (y - yi))
  const h = (a, b) => hash2(((a % f) + f) % f, ((b % f) + f) % f)
  const a0 = h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx
  const a1 = h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx
  return a0 * (1 - sy) + a1 * sy
}

// Every frequency below divides PROCEDURAL_SIZE, so each noise lattice lands on texel boundaries:
// the maps tile exactly and nothing is generated above Nyquist (which would alias under minification
// however good the mipmaps are).

/** Wipe-clean vinyl upholstery: a fine pebble grain, crests wiped smoother than the valleys. */
function vinylGrain(u, v) {
  const fine = 0.65 * vnoise(u, v, 32) + 0.35 * vnoise(u, v, 64)
  const cell = vnoise(u, v, 16)
  const height = clamp01(0.4 * fine + 0.6 * cell * cell)
  return { albedo: 0.5 * (0.95 + 0.10 * fine), height, rough: 0.55 + 0.30 * (1 - height), ao: 0.92 + 0.08 * height }
}

/**
 * Plain-weave fabric: warp passes over weft on alternating cells, so the two thread directions
 * alternate and the weave reads in the normal map rather than in the colour.
 */
function wovenFabric(u, v) {
  const F = 32 // threads per tile: 4 texels per thread at PROCEDURAL_SIZE
  const overWarp = Math.sin(Math.PI * u * F) * Math.sin(Math.PI * v * F) > 0
  const ridge = 0.5 + 0.5 * Math.cos(2 * Math.PI * (overWarp ? v : u) * F)
  const slub = 0.14 * vnoise(u, v, 8) + 0.06 * (vnoise(u, v, 64) - 0.5) // irregular thread thickness
  const height = clamp01(0.82 * ridge + slub)
  return { albedo: 0.5 * (0.90 + 0.20 * height), height, rough: 0.80 + 0.18 * (1 - height), ao: 0.82 + 0.18 * height }
}

/** Matte moulded plastic: a faint orange-peel. Low amplitude — it must read as moulded, not textured. */
function mouldedPlastic(u, v) {
  const n = 0.7 * vnoise(u, v, 16) + 0.3 * vnoise(u, v, 32)
  return { albedo: 0.5 * (0.98 + 0.04 * n), height: n, rough: 0.86 + 0.14 * n, ao: 0.96 + 0.04 * n }
}

/**
 * Procedural sets. `tileM` is the real-world size of one tile, exactly as for the file sets, so
 * applyWorldUVs tiles them in metres too. `slope` scales the height gradient into the normal.
 */
export const PROCEDURAL_SETS = Object.freeze({
  vinyl_grain: Object.freeze({ tileM: 0.45, build: vinylGrain, slope: 1.4 }),
  woven_fabric: Object.freeze({ tileM: 0.22, build: wovenFabric, slope: 2.2 }),
  moulded_plastic: Object.freeze({ tileM: 0.30, build: mouldedPlastic, slope: 0.7 }),
})

/** Metadata for a set slug, whichever kind it is. */
export const surfaceSet = (slug) => TEXTURE_SETS[slug] ?? PROCEDURAL_SETS[slug]
/** Is this slug generated rather than downloaded? */
export const isProcedural = (slug) => Object.hasOwn(PROCEDURAL_SETS, slug)

function dataTexture(data, size, linear) {
  const t = new DataTexture(data, size, size, RGBAFormat)
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  if (linear) t.colorSpace = NoColorSpace
  return t
}

/**
 * Build a procedural set's three maps and MEASURE their means from the bytes actually stored, decoded
 * the way the GPU will decode them. So `diffuseMean` and `roughMean` are exact for these sets rather
 * than measured-and-recorded as the file sets must be, and the "textured surface averages exactly its
 * flat fallback" guarantee holds by construction.
 * @param {string} slug a key of PROCEDURAL_SETS
 * @param {number} [size] texels per side
 * @returns {{ maps: { diff: DataTexture, nor: DataTexture, arm: DataTexture }, diffuseMean: number[], roughMean: number }}
 */
export function buildProceduralSet(slug, size = PROCEDURAL_SIZE) {
  const def = PROCEDURAL_SETS[slug]
  if (!def) throw new Error(`no procedural set '${slug}'`)
  const n = size * size
  const height = new Float32Array(n)
  const diff = new Uint8Array(n * 4)
  const nor = new Uint8Array(n * 4)
  const arm = new Uint8Array(n * 4)
  let diffSum = 0
  let roughSum = 0
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const s = def.build((i + 0.5) / size, (j + 0.5) / size)
      const k = (j * size + i) * 4
      height[j * size + i] = s.height
      const byte = Math.round(255 * linearToSrgb(clamp01(s.albedo)))
      diff[k] = byte
      diff[k + 1] = byte
      diff[k + 2] = byte
      diff[k + 3] = 255
      arm[k] = Math.round(255 * clamp01(s.ao))
      arm[k + 1] = Math.round(255 * clamp01(s.rough))
      arm[k + 2] = 0 // metalness: every set is dielectric, as for the file sets
      arm[k + 3] = 255
      diffSum += srgbToLinear(byte / 255)
      roughSum += arm[k + 1] / 255
    }
  }
  // Normal from the height field by central differences, wrapped so the map tiles seamlessly.
  const at = (i, j) => height[(((j % size) + size) % size) * size + (((i % size) + size) % size)]
  const k = (def.slope * size) / 8
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const gx = (at(i + 1, j) - at(i - 1, j)) * 0.5 * k
      const gy = (at(i, j + 1) - at(i, j - 1)) * 0.5 * k
      const len = Math.hypot(gx, gy, 1)
      const o = (j * size + i) * 4
      nor[o] = Math.round(255 * clamp01((-gx / len) * 0.5 + 0.5))
      nor[o + 1] = Math.round(255 * clamp01((-gy / len) * 0.5 + 0.5)) // OpenGL convention: +Y up
      nor[o + 2] = Math.round(255 * clamp01((1 / len) * 0.5 + 0.5))
      nor[o + 3] = 255
    }
  }
  const mean = diffSum / n
  return {
    maps: { diff: dataTexture(diff, size, false), nor: dataTexture(nor, size, true), arm: dataTexture(arm, size, true) },
    diffuseMean: [mean, mean, mean],
    roughMean: roughSum / n,
  }
}

/**
 * Surface types. hex = the target mean albedo (sRGB) and the flat fallback; roughness = the target
 * mean (handoff Phase 4 T4.2 table). `grain: 'vertical'` turns the projection 90° on that surface.
 *
 * Wall colour: the spec says soft off-white; it is a warm light greige (#B5ADA1, LRV ≈ 42) because
 * the door lining (#E0DDD6, LRV ≈ 72, Mridhul's ruling) must stay ~30 LRV points above the wall for
 * the opening to read (BS 8300 door-frame contrast). An off-white wall would erase the reveal.
 * Skirting: darker than the floor on purpose — floor/wall contrast (BS 8300) and a dark junction.
 */
export const SURFACES = Object.freeze({
  floor: Object.freeze({ hex: 0xa39a8e, roughness: 0.35, set: 'terrazzo_tiles', normalScale: 0.5 }),
  skirting: Object.freeze({ hex: 0x6b6359, roughness: 0.4, set: 'terrazzo_tiles', normalScale: 0.5 }),
  shadowGap: Object.freeze({ hex: 0x16130f, roughness: 0.9 }), // the recess under the skirting
  wall: Object.freeze({ hex: 0xb5ada1, roughness: 0.65, set: 'beige_wall_001', normalScale: 0.6 }),
  reveal: Object.freeze({ hex: JAMB_LINING_HEX, roughness: 0.65, set: 'beige_wall_001', normalScale: 0.6 }),
  ceiling: Object.freeze({ hex: 0xe4e1da, roughness: 0.85, set: 'beige_wall_002', normalScale: 0.8 }),
  recess: Object.freeze({ hex: 0xe4e1da, roughness: 0.85, set: 'beige_wall_002', normalScale: 0.8, side: BackSide }),
  // Dado / crash-rail band: it sits directly behind the handrail and, on screen, IS most of the
  // "handrail timber". Was #A77B55 (HSL saturation ≈ 33%); desaturated with the rail to ≈ 16% at
  // the same lightness (sRGB-weighted luma 0.508 → 0.510). 27 Nov.
  dado: Object.freeze({ hex: 0x947f6b, roughness: 0.45, set: 'okoume_veneer', normalScale: 0.6 }),
  door: Object.freeze({ hex: 0xcdb497, roughness: 0.4, set: 'oak_veneer_03', normalScale: 0.6, grain: 'vertical' }),
  // Handrail: was #8E5F3C (HSL saturation ≈ 41%), which read orange against the muted greige walls.
  // Desaturated to ≈ 19% at about the same lightness (Rec.709 luma 0.40 → 0.41, sRGB-weighted).
  rail: Object.freeze({ hex: 0x7a6553, roughness: 0.3, set: 'teak_veneer', normalScale: 0.5 }),
  grid: Object.freeze({ hex: 0xd9d7d1, roughness: 0.45 }), // painted steel tees: flat
  frame: Object.freeze({ hex: 0xd4d1ca, roughness: 0.4 }), // powder-coated window frames: flat

  // --- Clinician desk top (28 Nov) ----------------------------------------------------------------
  // Was the door leaf's own material instance (sceneRoot passed `wood: s.door`), which made two
  // things impossible: recolouring the desk without recolouring the door, and horizontal grain — the
  // desk inherited `grain: 'vertical'` and so ran its figure across the top. Its own entry now, the
  // same CC0 oak reused at a lighter hex (sRGB-weighted luma 0.75 against the dado's 0.51).
  deskTop: Object.freeze({ hex: 0xd0bda1, roughness: 0.4, set: 'oak_veneer_03', normalScale: 0.5 }),

  // --- Room props (28 Nov, handoff T4.4 polish) ---------------------------------------------------
  // Moved here from roomProps.js PROP_SURFACES so they inherit what the architecture already has:
  // mean-normalised maps, the shader roughness floor, world-metre UVs, the anisotropy cap and the
  // single all-or-nothing fallback. `chrome` (metalness 1) and the lamp diffuser (emissive) cannot
  // be surfaces — SURFACES is dielectric-only by design — and stay in roomProps.js.
  vinyl: Object.freeze({ hex: 0x4d6670, roughness: 0.55, set: 'vinyl_grain', normalScale: 0.7 }), // couch and stool upholstery
  curtain: Object.freeze({ hex: 0x9db2ae, roughness: 0.85, set: 'woven_fabric', normalScale: 1.0, side: DoubleSide }),
  // Glazed ceramic. The ask was "low roughness but not below the 0.25 floor"; held at 0.30 so the
  // roughness variation lives ABOVE the floor instead of being half-clipped by the shader clamp.
  ceramic: Object.freeze({ hex: 0xf1f0ec, roughness: 0.3, set: 'moulded_plastic', normalScale: 0.25 }),
  plastic: Object.freeze({ hex: 0xe4e2dc, roughness: 0.62, set: 'moulded_plastic', normalScale: 0.6 }), // dispensers, BP housing, pedestal, lamp
  darkPlastic: Object.freeze({ hex: 0x2b2d31, roughness: 0.55, set: 'moulded_plastic', normalScale: 0.6 }), // bezel, keyboard, stool base and castors
  sharps: Object.freeze({ hex: 0xdcb420, roughness: 0.5, set: 'moulded_plastic', normalScale: 0.6 }),
  sharpsLid: Object.freeze({ hex: 0xb23a2c, roughness: 0.5, set: 'moulded_plastic', normalScale: 0.6 }),
  paper: Object.freeze({ hex: 0xefede7, roughness: 0.9 }), // couch roll: 3 mm slivers, flat is enough
  // Monitor OFF. Flat, unlit and untextured is the correct description of a monitor that is off, so
  // it stays map-less and emissive-free; what made it read as a hole rather than a dark screen is
  // that it faces -X away from the window and had nothing to reflect. SCREEN_ENV_INTENSITY gives it
  // the room environment back, which is a reflection, not an image and not a light.
  screen: Object.freeze({ hex: 0x3a3c40, roughness: 0.25, envMapIntensity: SCREEN_ENV_INTENSITY }),
})

/** `?grey=1`: skip every texture load and ship the flat Phase 3 scene (handoff T4.6 emergency exit). */
export const greyFromSearch = (search = globalThis.location?.search ?? '') => new URLSearchParams(search).get('grey') === '1'

const MAP_NORMALISED = ShaderChunk.map_fragment.replace(
  'diffuseColor *= sampledDiffuseColor;',
  'diffuseColor *= vec4( sampledDiffuseColor.rgb / surfaceMapMean, sampledDiffuseColor.a );',
)

/** Install the mean-normalisation and roughness-floor patch on a material. */
function patch(material) {
  const uniforms = {
    surfaceMapMean: { value: new Vector3(1, 1, 1) },
    surfaceRoughMean: { value: 1 },
  }
  material.userData.surfaceUniforms = uniforms
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 surfaceMapMean;\nuniform float surfaceRoughMean;\nvoid main() {')
      .replace('#include <map_fragment>', MAP_NORMALISED)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\n#ifdef USE_ROUGHNESSMAP\n\troughnessFactor /= surfaceRoughMean;\n#endif\n\troughnessFactor = max( roughnessFactor, ${ROUGHNESS_FLOOR.toFixed(4)} );`,
      )
  }
  material.customProgramCacheKey = () => 'surface-normalised-v1'
}

/**
 * Build the flat material set (no textures yet). Every key of SURFACES gets one shared material.
 * @param {string[]} [keys] build only these surfaces (roomProps.js asks for its own subset when it
 *        is used standalone; the scene builds the whole set once and shares it).
 */
export function createSurfaceMaterials(keys = Object.keys(SURFACES)) {
  const set = {}
  for (const name of keys) {
    const s = SURFACES[name]
    if (!s) throw new Error(`no surface '${name}'`)
    if (s.roughness < ROUGHNESS_FLOOR) throw new Error(`${name}: roughness ${s.roughness} below the ${ROUGHNESS_FLOOR} floor`)
    const m = new MeshStandardMaterial({ color: s.hex, roughness: s.roughness, metalness: 0, ...(s.side === undefined ? {} : { side: s.side }) })
    if (s.envMapIntensity !== undefined) m.envMapIntensity = s.envMapIntensity
    m.name = `surface_${name}`
    m.userData.surface = name
    patch(m)
    set[name] = m
  }
  return set
}

/**
 * World-space box-projected UVs, in metres, for every mesh whose material is a textured surface.
 * The projection axis is the dominant axis of the world normal; on a `grain: 'vertical'` surface the
 * two coordinates swap. Geometry is rewritten in place (each architectural mesh owns its geometry).
 */
export function applyWorldUVs(root) {
  root.updateMatrixWorld(true)
  const p = new Vector3()
  const n = new Vector3()
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    const surfaces = mats.map((m) => SURFACES[m?.userData?.surface]).filter((s) => s?.set)
    if (!surfaces.length) return
    const vertical = surfaces.some((s) => s.grain === 'vertical')
    const g = o.geometry
    const pos = g.attributes.position
    const nor = g.attributes.normal
    const uv = g.attributes.uv
    if (!pos || !nor || !uv) return
    const nm = new Vector3()
    const m3 = o.matrixWorld.clone().invert().transpose()
    for (let i = 0; i < pos.count; i += 1) {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
      n.fromBufferAttribute(nor, i).applyMatrix4(m3).normalize()
      nm.set(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z))
      let u
      let v
      if (nm.y >= nm.x && nm.y >= nm.z) { u = p.x; v = p.z } // floor / ceiling / tops
      else if (nm.z >= nm.x) { u = p.x; v = p.y } // faces along the corridor (Three X)
      else { u = p.z; v = p.y } // faces across it
      if (vertical) [u, v] = [v, u]
      uv.setXY(i, u, v)
    }
    uv.needsUpdate = true
  })
}

function configure(tex, set, linear, anisotropy) {
  tex.colorSpace = linear ? NoColorSpace : SRGBColorSpace
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.repeat.set(1 / set.tileM, 1 / set.tileM)
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

/**
 * Acquire one set's three maps, plus the means to normalise them by. A procedural set is generated
 * here and downloads nothing; a file set is fetched all-or-nothing. Either way the caller gets the
 * same shape, so everything downstream treats them alike.
 */
async function acquireSet(slug, { loader, base, anisotropy }) {
  if (isProcedural(slug)) {
    const def = PROCEDURAL_SETS[slug]
    const { maps, diffuseMean, roughMean } = buildProceduralSet(slug)
    return {
      diffuseMean,
      roughMean,
      maps: { diff: configure(maps.diff, def, false, anisotropy), nor: configure(maps.nor, def, true, anisotropy), arm: configure(maps.arm, def, true, anisotropy) },
    }
  }
  const set = TEXTURE_SETS[slug]
  const [diff, nor, arm] = await Promise.all(['diff', 'nor', 'arm'].map((k) => loader.loadAsync(`${base}${slug}/${TEXTURE_FILES[k]}`)))
  return {
    diffuseMean: set.diffuseMean,
    roughMean: set.roughMean,
    maps: { diff: configure(diff, set, false, anisotropy), nor: configure(nor, set, true, anisotropy), arm: configure(arm, set, true, anisotropy) },
  }
}

/**
 * Build or load every texture set and attach it to the surfaces that use it. Resolves (never rejects)
 * to { loaded, failed, textures }. Failures leave surfaces flat and produce exactly one console
 * warning. Only sets used by a surface actually present in `materials` are acquired, so a subset
 * built by createSurfaceMaterials(keys) does not pull in the whole library.
 * @param {Record<string, MeshStandardMaterial>} materials from createSurfaceMaterials
 * @param {{ maxAnisotropy?: number, base?: string, loader?: { loadAsync(url: string): Promise<import('three').Texture> }, warn?: (msg: string) => void }} opts
 */
export async function loadSurfaceTextures(materials, { maxAnisotropy = 1, base = 'textures/', loader = new TextureLoader(), warn = (m) => console.warn(m) } = {}) {
  const anisotropy = Math.max(1, Math.min(MAX_ANISOTROPY, maxAnisotropy))
  const present = Object.entries(SURFACES).filter(([name, s]) => s.set && materials[name])
  const used = [...new Set(present.map(([, s]) => s.set))]
  const textures = []
  const loaded = []
  const failed = []
  await Promise.all(used.map(async (slug) => {
    let got
    try {
      got = await acquireSet(slug, { loader, base, anisotropy })
    } catch (e) {
      failed.push(`${slug} (${e?.message ?? e?.type ?? 'load error'})`)
      return
    }
    const { maps } = got
    textures.push(maps.diff, maps.nor, maps.arm)
    for (const [name, s] of present) {
      if (s.set !== slug) continue
      const m = materials[name]
      m.map = maps.diff
      m.normalMap = maps.nor
      m.normalScale = new Vector2(s.normalScale, s.normalScale)
      m.roughnessMap = maps.arm
      m.aoMap = maps.arm
      m.aoMapIntensity = 1
      m.userData.surfaceUniforms.surfaceMapMean.value.fromArray(got.diffuseMean)
      m.userData.surfaceUniforms.surfaceRoughMean.value = got.roughMean
      m.needsUpdate = true
    }
    loaded.push(slug)
  }))
  if (failed.length) warn(`[materials] ${failed.length} texture set(s) failed to load; those surfaces stay flat: ${failed.join('; ')}`)
  return { loaded, failed, textures }
}
