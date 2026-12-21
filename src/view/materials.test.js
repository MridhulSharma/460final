// Phase 4 materials and the window/contrast fixes (handoff_sim §9, 24 Nov). Headless: no GPU.
import { describe, expect, it, vi } from 'vitest'
import { Box3, NoColorSpace, SRGBColorSpace, ShaderChunk, Texture, Vector3 } from 'three'
import { CORRIDOR_WORLD as W } from '../sim/worldModel.js'
import { END_WINDOW_M, ROOM_WINDOW_M, WALL_THICKNESS_M } from '../sim/constants.js'
import { buildScene } from './sceneRoot.js'
import { MAX_ANISOTROPY, PROCEDURAL_SETS, PROCEDURAL_SIZE, ROUGHNESS_FLOOR, SCREEN_ENV_INTENSITY, SURFACES, TEXTURE_FILES, TEXTURE_SETS, buildProceduralSet, createSurfaceMaterials, greyFromSearch, isProcedural, loadSurfaceTextures, surfaceSet } from './materials.js'
import { ROOM_SKY_BAND, ROOM_SKY_GAIN, SKY_HORIZON_GAIN, SKY_HORIZON_V, foliageAt, luminance709, roomSkyAt, roomSkyGain, roomSkyMax, skyAt, skyEncodeScale, skyGradientTexture, skyMaterial } from './lighting.js'
import { POST } from './post.js'


const okLoader = () => ({ loadAsync: vi.fn(async (url) => { const t = new Texture(); t.name = url; return t }) })

describe('surface materials', () => {
  it('every surface holds the 0.25 roughness floor and starts flat at its target colour', () => {
    const set = createSurfaceMaterials()
    for (const [name, s] of Object.entries(SURFACES)) {
      expect(s.roughness, name).toBeGreaterThanOrEqual(ROUGHNESS_FLOOR)
      expect(set[name].roughness).toBe(s.roughness)
      expect(set[name].color.getHex(), name).toBe(s.hex)
      expect(set[name].map, name).toBeNull()
    }
  })

  it('the shader patch normalises the maps by their mean and clamps roughness at the floor', () => {
    const m = createSurfaceMaterials().wall
    const shader = { uniforms: {}, fragmentShader: 'void main() {\n#include <map_fragment>\n#include <roughnessmap_fragment>\n}' }
    m.onBeforeCompile(shader)
    expect(shader.fragmentShader).toContain('sampledDiffuseColor.rgb / surfaceMapMean')
    expect(shader.fragmentShader).not.toContain('#include <map_fragment>')
    expect(shader.fragmentShader).toContain('roughnessFactor /= surfaceRoughMean')
    expect(shader.fragmentShader).toContain('max( roughnessFactor, 0.2500 )')
    expect(shader.uniforms.surfaceMapMean).toBe(m.userData.surfaceUniforms.surfaceMapMean)
    // The replaced line really exists in this three version, or the patch would silently do nothing.
    expect(ShaderChunk.map_fragment).toContain('diffuseColor *= sampledDiffuseColor;')
  })

  it('one shared material instance per surface type across the whole architecture', () => {
    const { corridor, surfaces } = buildScene(W)
    const floors = []
    const used = new Set()
    corridor.traverse((o) => {
      if (!o.isMesh) return
      for (const m of [o.material].flat()) used.add(m)
      if (o.userData.floor) floors.push(o.material)
    })
    expect(floors.length).toBe(3)
    expect(new Set(floors).size).toBe(1)
    expect(floors[0]).toBe(surfaces.floor)
    expect(used.size).toBeLessThanOrEqual(Object.keys(SURFACES).length + 1) // + the diffuser practical
  })

  it('draw calls stay under 150 (meshes × material groups, main pass)', () => {
    const { scene } = buildScene(W)
    let calls = 0
    scene.traverse((o) => {
      if (!(o.isMesh && o.visible)) return
      calls += Array.isArray(o.material) ? o.geometry.groups.length : 1
    })
    expect(calls).toBeLessThan(150)
  })
})

describe('tiling in metres', () => {
  const span = (mesh, k) => {
    const uv = mesh.geometry.attributes.uv
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < uv.count; i += 1) { const v = k ? uv.getY(i) : uv.getX(i); lo = Math.min(lo, v); hi = Math.max(hi, v) }
    return hi - lo
  }

  it('UVs are world metres: the corridor floor spans 12 m, so a 2 m terrazzo patch repeats 6 times', () => {
    const { corridor } = buildScene(W)
    const floor = corridor.getObjectByName('floor_corridor')
    expect(span(floor, 0)).toBeCloseTo(W.bounds.x1 - W.bounds.x0, 6)
    expect(span(floor, 1)).toBeCloseTo(2 * W.bounds.wallY, 6)
    expect(span(floor, 0) * (1 / TEXTURE_SETS.terrazzo_tiles.tileM)).toBeCloseTo(6, 6)
  })

  it('a long corridor wall is not one stretched copy: ≥ 3 repeats of the 3 m plaster', () => {
    const { corridor } = buildScene(W)
    let longest = null
    corridor.traverse((o) => { if (o.isMesh && o.userData.solid && o.geometry.parameters?.width > (longest?.geometry.parameters.width ?? 0)) longest = o })
    const copies = span(longest, 0) / TEXTURE_SETS.beige_wall_001.tileM
    expect(copies).toBeGreaterThanOrEqual(3)
  })

  it('the door leaf grain runs vertically (its UVs are swapped)', () => {
    const { corridor } = buildScene(W)
    const leaf = corridor.getObjectByName('door_leaf')
    leaf.updateWorldMatrix(true, false)
    // On the leaf's two broad faces (world normal ±Z), u must be world height: grain runs up the door.
    const g = leaf.geometry
    const p = new Vector3()
    const n = new Vector3()
    let checked = 0
    for (let i = 0; i < g.attributes.position.count; i += 1) {
      n.fromBufferAttribute(g.attributes.normal, i).transformDirection(leaf.matrixWorld)
      if (Math.abs(n.z) < 0.99) continue
      p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(leaf.matrixWorld)
      expect(g.attributes.uv.getX(i)).toBeCloseTo(p.y, 5)
      checked += 1
    }
    expect(checked).toBe(8)
  })
})

describe('texture loading', () => {
  it('albedo sRGB, normal and ARM linear, repeat = 1 / real size, anisotropy capped at 8', async () => {
    const set = createSurfaceMaterials()
    const loader = okLoader()
    const r = await loadSurfaceTextures(set, { loader, maxAnisotropy: 16, base: 't/', warn: () => {} })
    expect(r.failed).toEqual([])
    expect(r.loaded.sort()).toEqual([...Object.keys(TEXTURE_SETS), ...Object.keys(PROCEDURAL_SETS)].sort())
    for (const [name, s] of Object.entries(SURFACES)) {
      const m = set[name]
      if (!s.set) { expect(m.map).toBeNull(); continue }
      expect(m.map.colorSpace).toBe(SRGBColorSpace)
      expect(m.normalMap.colorSpace).toBe(NoColorSpace)
      expect(m.roughnessMap.colorSpace).toBe(NoColorSpace)
      expect(m.aoMap).toBe(m.roughnessMap) // the packed ARM map: AO from R, roughness from G
      expect(m.map.repeat.x, name).toBeCloseTo(1 / surfaceSet(s.set).tileM, 12)
      expect(m.map.anisotropy).toBe(MAX_ANISOTROPY)
      // A procedural set measures its own means from the bytes it wrote; a file set carries recorded
      // ones. Either way the normalisation uniform is the mean of the map actually bound.
      if (isProcedural(s.set)) {
        const [mean] = m.userData.surfaceUniforms.surfaceMapMean.value.toArray()
        expect(mean, name).toBeCloseTo(buildProceduralSet(s.set).diffuseMean[0], 12)
        expect(m.map.name).toBe('') // nothing was fetched
      } else {
        expect(m.userData.surfaceUniforms.surfaceMapMean.value.toArray()).toEqual(TEXTURE_SETS[s.set].diffuseMean)
        expect(m.map.name).toBe(`t/${s.set}/${TEXTURE_FILES.diff}`)
      }
    }
    // Each FILE set is fetched once (3 files), however many surfaces share it; procedural sets add
    // no requests at all, which is the whole point of them.
    expect(loader.loadAsync).toHaveBeenCalledTimes(3 * Object.keys(TEXTURE_SETS).length)
  })

  it('procedural sets are deterministic, tileable, dielectric and level-preserving', () => {
    for (const slug of Object.keys(PROCEDURAL_SETS)) {
      const a = buildProceduralSet(slug)
      const b = buildProceduralSet(slug)
      // Deterministic: no Math.random, so two builds are byte-identical.
      expect(a.maps.diff.image.data, slug).toEqual(b.maps.diff.image.data)
      expect(a.maps.nor.image.data, slug).toEqual(b.maps.nor.image.data)
      expect(a.maps.arm.image.data, slug).toEqual(b.maps.arm.image.data)
      expect(a.maps.diff.image.width).toBe(PROCEDURAL_SIZE)
      // The albedo map is greyscale, so the surface's COLOUR stays SURFACES[name].hex alone, and the
      // measured mean is a level the normalisation divides straight back out.
      const d = a.maps.diff.image.data
      for (let i = 0; i < d.length; i += 4) { expect(d[i]).toBe(d[i + 1]); expect(d[i]).toBe(d[i + 2]) }
      expect(a.diffuseMean[0], slug).toBeCloseTo(0.5, 1)
      expect(a.diffuseMean[0]).toBe(a.diffuseMean[2])
      expect(a.roughMean, slug).toBeGreaterThan(0)
      expect(a.roughMean).toBeLessThanOrEqual(1)
      // Dielectric: the ARM blue channel is metalness and every set is non-metal, as for the files.
      const arm = a.maps.arm.image.data
      for (let i = 2; i < arm.length; i += 4) expect(arm[i]).toBe(0)
      // AO stays near 1: a generated map must add variation, never darken the surface.
      let aoMin = 255
      for (let i = 0; i < arm.length; i += 4) aoMin = Math.min(aoMin, arm[i])
      expect(aoMin / 255, slug).toBeGreaterThan(0.6)
      // Tileable: the seam is no worse than the texture's own interior. A normal map is a derivative,
      // so neighbouring texels legitimately differ; what must not happen is a step ACROSS the wrap
      // that is bigger than the largest step inside. Measured on the green channel (the v slope).
      const n = a.maps.nor.image.data
      const S = PROCEDURAL_SIZE
      const g = (i, j) => n[(j * S + i) * 4 + 1]
      let interior = 0
      let seam = 0
      for (let j = 0; j < S; j += 1) {
        for (let i = 1; i < S; i += 1) interior = Math.max(interior, Math.abs(g(i, j) - g(i - 1, j)), Math.abs(g(j, i) - g(j, i - 1)))
        seam = Math.max(seam, Math.abs(g(0, j) - g(S - 1, j)), Math.abs(g(j, 0) - g(j, S - 1)))
      }
      expect(seam, `${slug} seam ${seam} vs interior ${interior}`).toBeLessThanOrEqual(interior)
    }
  })

  it('the desk top is its own surface: lighter than the dado, and the grain is not the door leaf\'s', () => {
    const luma = (hex) => (0.2126 * ((hex >> 16) & 255) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255)) / 255
    expect(luma(SURFACES.deskTop.hex)).toBeGreaterThan(luma(SURFACES.dado.hex))
    expect(SURFACES.deskTop.set).toBe(SURFACES.door.set) // the same CC0 oak, reused
    expect(SURFACES.door.grain).toBe('vertical')
    expect(SURFACES.deskTop.grain).toBeUndefined() // a desk top is not a door on its side
  })

  it('the monitor is off but not a hole: no map, no emissive, and an environment reflection', () => {
    const m = createSurfaceMaterials(['screen']).screen
    expect(m.map).toBeNull()
    expect(m.emissive.getHex()).toBe(0)
    expect(m.envMapIntensity).toBe(SCREEN_ENV_INTENSITY)
    expect(SCREEN_ENV_INTENSITY).toBeGreaterThan(1)
    expect(SURFACES.screen.set).toBeUndefined()
  })

  it('failure: the failed sets stay flat, the rest load, and it warns exactly once', async () => {
    const set = createSurfaceMaterials()
    const loader = { loadAsync: vi.fn(async (url) => { if (/terrazzo|teak/.test(url)) throw new Error('404'); return new Texture() }) }
    const warn = vi.fn()
    const r = await loadSurfaceTextures(set, { loader, warn })
    expect(r.failed).toHaveLength(2)
    expect(warn).toHaveBeenCalledTimes(1)
    for (const k of ['floor', 'skirting', 'rail']) {
      expect(set[k].map, k).toBeNull()
      expect(set[k].color.getHex()).toBe(SURFACES[k].hex) // flat colour, never blank or black
    }
    expect(set.wall.map).not.toBeNull()
  })

  it('?grey=1 is read from the query string', () => {
    expect(greyFromSearch('?grey=1')).toBe(true)
    expect(greyFromSearch('?post=0')).toBe(false)
    expect(greyFromSearch('')).toBe(false)
  })
})

describe('window', () => {
  it('sky: only a narrow horizon band exceeds the 0.90 bloom threshold; the top is cooler and darker', () => {
    const n = 1000
    const vs = Array.from({ length: n }, (_, i) => i / (n - 1))
    const L = vs.map((v) => luminance709(skyAt(v)))
    const peak = Math.max(...L)
    // The horizon is gained in linear so the window reaches the top decile through AgX (27 Nov).
    expect(peak).toBeCloseTo(0.9355 * SKY_HORIZON_GAIN, 3)
    const hot = vs.filter((v, i) => L[i] > POST.bloom.luminanceThreshold)
    expect(hot.length / n).toBeLessThan(0.2)
    expect(Math.min(...hot)).toBeGreaterThan(0.2) // one band, in the lower part of the view
    expect(Math.max(...hot)).toBeLessThan(0.4)
    const top = skyAt(1)
    const horizon = skyAt(SKY_HORIZON_V)
    expect(luminance709(top)).toBeLessThan(0.6 * luminance709(horizon))
    expect(top[2] / top[0]).toBeGreaterThan(1) // blue over red: cool
    expect(horizon[0] / horizon[2]).toBeGreaterThan(1) // warm
  })

  it('the gradient texture is sRGB-encoded and scaled, so texel × material colour = the sky in linear, above 1', () => {
    const t = skyGradientTexture()
    expect(t.colorSpace).toBe(SRGBColorSpace)
    expect(t.image.height).toBe(256)
    const scale = skyEncodeScale()
    expect(scale).toBeGreaterThan(1)
    expect(skyMaterial(t).color.r).toBeCloseTo(scale, 9)
    const decode = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
    for (const v of [0.05, 0.25, SKY_HORIZON_V, 0.5, 0.95]) {
      const j = Math.floor(v * 256)
      const want = skyAt((j + 0.5) / 256)
      for (let k = 0; k < 3; k += 1) expect(decode(t.image.data[j * 4 + k]) * scale).toBeCloseTo(want[k], 1)
    }
  })

  it('room window: the gained band sits ABOVE every crown, so no crown edge can fringe', () => {
    // The measured foliage edge. The band must start clear of it, or the 8x gain leaks through the
    // soft crown tops as bright rims - exactly what the original ungained design was avoiding.
    let edge = 0
    for (let j = 0; j < 4000; j += 1) {
      const v = (j + 0.5) / 4000
      let a = 0
      for (let i = 0; i < 200; i += 1) a = Math.max(a, foliageAt(i / 199, v)[0])
      if (a > 0) edge = v
    }
    expect(edge).toBeLessThan(ROOM_SKY_BAND.v0)
    // And the stronger statement: the gain is exactly 1 at every v where foliage can be non-zero.
    for (let j = 0; j < 4000; j += 1) {
      const v = (j + 0.5) / 4000
      let a = 0
      for (let i = 0; i < 200; i += 1) a = Math.max(a, foliageAt(i / 199, v)[0])
      if (a > 0) expect(roomSkyGain(v), `v=${v}`).toBe(1)
    }
    expect(roomSkyGain(0)).toBe(1)
    expect(roomSkyGain(1)).toBe(1)
    expect(roomSkyGain((ROOM_SKY_BAND.v1 + ROOM_SKY_BAND.v2) / 2)).toBeCloseTo(ROOM_SKY_GAIN, 9)
  })

  it('room window: the band matches the end window radiance measured safe on 27 Nov, in a narrower band', () => {
    const peak = (f) => { let m = 0; for (let j = 0; j < 4000; j += 1) m = Math.max(m, luminance709(f(0.5, (j + 0.5) / 4000))); return m }
    const hot = (f) => { let n = 0; for (let j = 0; j < 4000; j += 1) if (luminance709(f(0.5, (j + 0.5) / 4000)) > POST.bloom.luminanceThreshold) n += 1; return n / 4000 }
    const end = (u, v) => skyAt(v)
    // The 27 Nov ladder measured the end horizon at max luma 236, > 229 at 0.2-0.3 %, any255 = 0.
    // Matching it is that ladder's answer for the room, not a new guess.
    expect(peak(roomSkyAt) / peak(end)).toBeCloseTo(1, 1)
    expect(Math.abs(peak(roomSkyAt) / peak(end) - 1)).toBeLessThan(0.05)
    // Narrower than the end window's hot band, so bloom stays at least as confined.
    expect(hot(roomSkyAt)).toBeLessThanOrEqual(hot(end))
    expect(hot(roomSkyAt)).toBeLessThan(0.2)
  })

  it('the encode scale covers BOTH skies, so neither stored texture loses its peak', () => {
    const scale = skyEncodeScale()
    expect(scale).toBeGreaterThanOrEqual(roomSkyMax())
    expect(scale).toBeGreaterThanOrEqual(Math.max(...skyAt(SKY_HORIZON_V)))
    const decode = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
    for (const [name, at, cols] of [['end', (u, v) => skyAt(v), 1], ['room', roomSkyAt, 256]]) {
      const t = skyGradientTexture({ rows: 256, cols, at })
      let stored = 0
      for (let i = 0; i < t.image.data.length; i += 4) for (let c = 0; c < 3; c += 1) stored = Math.max(stored, decode(t.image.data[i + c]) * scale)
      let want = 0
      for (let j = 0; j < 256; j += 1) for (let i = 0; i < cols; i += 1) want = Math.max(want, ...at((i + 0.5) / cols, (j + 0.5) / 256))
      expect(stored / want, name).toBeCloseTo(1, 1) // round-trips: the band is not clipped away
    }
  })

  it('room window: soft foliage over the horizon band, clear sky above, deterministic', () => {
    // Head-on the room window shows plane v ≈ 0.21–0.79 (aperture 1.4 m in a 2.4 m plane).
    const mean = (f) => { let s = 0; for (let i = 0; i < 64; i += 1) s += f(0.25 + (0.5 * (i + 0.5)) / 64); return s / 64 }
    const aBand = mean((u) => foliageAt(u, SKY_HORIZON_V)[0])
    expect(aBand).toBeGreaterThan(0.85) // the hot horizon is behind trees in the room
    expect(mean((u) => foliageAt(u, 0.7)[0])).toBe(0) // sky above
    expect(luminance709(roomSkyAt(0.5, SKY_HORIZON_V))).toBeLessThan(POST.bloom.luminanceThreshold)
    const leaf = foliageAt(0.5, 0.3)[1]
    expect(leaf[1]).toBeGreaterThan(leaf[0]) // green over red
    // Soft: no alpha step above 0.2 between neighbouring texels of the 256² room texture.
    let step = 0
    for (let j = 0; j < 255; j += 1) for (let i = 0; i < 255; i += 1) {
      const a = foliageAt((i + 0.5) / 256, (j + 0.5) / 256)[0]
      step = Math.max(step, Math.abs(a - foliageAt((i + 1.5) / 256, (j + 0.5) / 256)[0]), Math.abs(a - foliageAt((i + 0.5) / 256, (j + 1.5) / 256)[0]))
    }
    expect(step).toBeLessThan(0.2)
    expect(foliageAt(0.3, 0.3)).toEqual(foliageAt(0.3, 0.3))
  })

  it('frames and mullions sit in each aperture, inside the wall thickness, above the sill', () => {
    const { corridor } = buildScene(W)
    for (const [id, ap, mullions] of [['end_wall', END_WINDOW_M, 2], ['room_wall_back', ROOM_WINDOW_M, 1]]) {
      const frames = corridor.getObjectByName(id).children.filter((m) => m.userData.frame)
      expect(frames.filter((m) => m.name.includes('mullion'))).toHaveLength(mullions)
      expect(frames).toHaveLength(4 + mullions)
      for (const f of frames) {
        const b = new Box3().setFromObject(f)
        expect(b.min.y).toBeGreaterThanOrEqual(ap.sill - 1e-9)
        expect(b.max.y).toBeLessThanOrEqual(ap.sill + ap.height + 1e-9)
        const depth = id === 'end_wall' ? b.max.x - b.min.x : b.max.z - b.min.z
        expect(depth).toBeLessThan(WALL_THICKNESS_M)
      }
    }
  })
})

describe('contrast fix', () => {
  it('N8AO outputs linear: gammaCorrection off (it defaults on in N8AOPostPass)', () => {
    expect(POST.ao.gammaCorrection).toBe(false)
  })
})
