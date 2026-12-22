# Sojourner Sim — a wheelchair doorway-traversal instrument

A photorealistic clinic corridor rendered in the browser with three.js, and a wheelchair
driven through a standard doorway at true scale. It looks like an architectural walkthrough.
It is a measuring instrument.

**Live:** https://mridhulsharma.github.io/460final/

CS460 Computer Graphics, UMass Boston — final project.

---

## The task, and why 82.5 mm

| | | |
|---|---|---|
| Doorway clear width | **815 mm** | ADA 2010 Standards for Accessible Design §404.2.3 — 32 in (815 mm) minimum, measured between the face of the door and the stop with the door open 90°. ADA's own metric figure, not the 32 in → 812.8 mm conversion. |
| Wheelchair width | **650 mm** | ISO 7193:1985, *Wheelchairs — Maximum overall dimensions*, indoor use: 700 mm maximum, widths generally 600–700 mm. 650 mm is the midpoint. **This standard is withdrawn — cited as the historical source of the figure, never as a compliance claim.** |
| Clearance per side | **82.5 mm** | The benchmark. |

ISO 7193 also asks for at least 50 mm, preferably 100 mm, of free space either side of the
handrims. 82.5 mm sits deliberately between the minimum and the preferred figure, so the
doorway is neither trivial nor non-compliant. That is what makes it a measure rather than a
formality.

Clearing a doorway is an item in the Wheelchair Skills Test, the clinical standard for
assessing wheelchair skills — a hinged doorway is on its required-equipment list. But the
test is scored by a trained evaluator watching. This project is the version that emits
numbers.

## The central architectural claim

> **The rendering layer is structurally incapable of changing a measurement.**

Geometry lives twice: once as analytic 2D segments under `src/sim/`, which every metric
derives from, and once as meshes built *from* those segments under `src/view/`. Lighting,
materials, post-processing and the camera have no path to a number. `src/sim/` never imports
three.js.

## Benchmark and practice mode

The benchmark opening is **fixed at 815 mm and is not adjustable** — an instrument whose
reference value can be dialled is not an instrument.

`?door=<metres>` widens the opening for driving practice, clamped to the footprint diagonal
(1.0661 m), past which the chair can rotate inside the opening without ever reaching a jamb
and the clearance metric would measure nothing. Practice attempts are badged on screen and
the width travels with every emitted result, so a 175 mm run can never be read as an 82.5 mm
one.

## Clearance field

Press `F`, or *Heatmap* under the 3D view. The floor becomes a heatmap of the distance to the nearest surface: red at contact, blue
where there is room. The white line is 0.325 m, half the chair's width. If the chair's centre is on
the wall side of it, no heading fits.

It is a hand-written GLSL shader reading the same segments the simulation measures against, and it
agrees with the simulation to within 0.001 mm at every point sampled.

## Corner course

**Press *Corner course* under the 3D view, or open it with [`?corner=1`](https://mridhulsharma.github.io/460final/?corner=1&field=1).** A second
corridor turns left at the end of the first and finishes at an exit door. The scored doorway is
unchanged, but attempts here are badged as practice and carry their own `world_id`.

For the best view, zoom all the way out and drag down until you are looking from above. The ceiling
hides itself.

## Controls

| | |
|---|---|
| Drive | `W` / `S`, or ↑ / ↓ |
| Turn | `A` / `D`, or ← / → |
| Orbit the camera | Drag on the 3D view |
| Zoom | Mouse wheel, 1.2–8 m |
| Detach or attach the camera | `C` |
| Show or hide the clearance field | `F` |

Click *Prepare rover*, then *Arm*, then the 3D view. 0.26 m/s linear, 0.60 rad/s yaw.

## Query flags

| Flag | Effect |
|---|---|
| `?field=1` | Start with the clearance field showing |
| `?corner=1` | The corner course: a second corridor at right angles (badged, non-benchmark) |
| `?door=0.95` | Practice mode at a wider opening (badged, non-benchmark) |
| `?grey=1` | Skip every surface map — the flat untextured scene |
| `?post=0` | Disable the post-processing chain |

## What each attempt records

Emitted as a structured object carrying its own thresholds, timestep, world frame and
provenance, so the result documents how it was produced:

- `world_id`, `doorway_clear_width_m` — which building, and which opening
- `time_to_clear_s` — first non-zero command to the footprint fully inside the room
- `collisions`, `near_misses` — de-bounced, so one scrape is one event
- `min_clearance_m`, `max_penetration_m` — the inputs a reader needs to check the above
- `distance_m`, `optimal_path_m`, `path_efficiency` — travelled over the taut optimal path
- `cues`, `cues_per_m`
- `hesitation_s`, `hesitation_median_s`

## Running locally

```bash
npm ci
npm run dev      # http://localhost:5173/460final/
npm run build    # builds into docs/ for GitHub Pages
npm test
```

## Stack

three.js r187 (`WebGLRenderer`, not WebGPU — unknown presentation hardware), React 19, Vite 8.
Post-processing via pmndrs `postprocessing` with `n8ao`. Lighting is a real-time
`RectAreaLight` rig with exactly one shadow caster and a PMREM environment; no bake.
Materials are mean-normalised — a shader patch divides each map by its measured linear mean,
so a texture contributes variation while the surface still averages its flat fallback.

Wall, floor and timber textures are CC0 sets from [Poly Haven](https://polyhaven.com):
`terrazzo_tiles`, `beige_wall_001`, `beige_wall_002`, `okoume_veneer`, `oak_veneer_03` and
`teak_veneer`. The consult-room fabrics and plastics are generated in code.

## Declared limitations

- **The avatar is chair-width but short.** 845 mm long against ISO 7193's typical 1100–1200 mm
  for a real chair, because uniform scaling to chair *width* does not yield chair *length*.
  Swing and path geometry therefore differ from a real wheelchair: metrics are comparable
  across attempts on this rig, but not directly comparable to published wheelchair figures.
- **650 mm sits at the narrow end** for a powered chair, which makes the task easier than
  reality.
- **The taut optimal path treats the inflated jamb corner as a point rather than an arc**,
  which biases the path-efficiency denominator a few centimetres long.
- **Contact is idealised.** The chair stalls within 1 mm of the surface and a collision is
  recorded. It does not slide or rebound.
- **The clearance field is optimistic.** It is drawn for the chair's inscribed circle, not the full
  rectangle, so a heading can still collide on the open side of the white line.
- **A single doorway geometry is not a validated instrument.**

## Provenance

Dimensional constants carry their sources in `src/sim/constants.js`. Design decisions are
dated and recorded — the doorway width, the handrail treatment and the pivot choice were
settled on 22 November 2026. The simulation page originates in Sojourner, my
head-pose-driven assistive mobility project, and was developed through the semester against
CS460 material.
