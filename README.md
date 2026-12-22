# Clearance — a wheelchair doorway-traversal instrument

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

## Controls

| | |
|---|---|
| Drive | `W` / `S`, or ↑ / ↓ |
| Turn | `A` / `D`, or ← / → |
| Orbit the camera | Drag on the 3D view |
| Zoom | Mouse wheel, 1.2–8 m |
| Detach or attach the camera | `C` |

Focus the stage first. 0.20 m/s linear, 0.60 rad/s yaw.

## Query flags

| Flag | Effect |
|---|---|
| `?door=0.95` | Practice mode at a wider opening (badged, non-benchmark) |
| `?grey=1` | Skip every texture load — the flat untextured scene |
| `?post=0` | Disable the post-processing chain |

## What each attempt records

Emitted as a structured object carrying its own thresholds, timestep, world frame and
provenance, so the result documents how it was produced:

- `time_to_clear_s` — first non-zero command to the footprint fully inside the room
- `collisions`, `near_misses` — de-bounced, so one scrape is one event
- `min_clearance_m`, `max_penetration_m` — the inputs a reader needs to check the above
- `distance_m`, `optimal_path_m`, `path_efficiency` — travelled over the taut optimal path
- `cues`, `cues_per_m`
- `hesitation_s`, `hesitation_median_s`

## Running locally

```bash
npm ci
npm run dev      # http://localhost:5173
npm run build    # builds into docs/ for GitHub Pages
npm test
```

## Stack

three.js r187 (`WebGLRenderer`, not WebGPU — unknown presentation hardware), React 19, Vite 8.
Post-processing via pmndrs `postprocessing` with `n8ao`. Lighting is a real-time
`RectAreaLight` rig with exactly one shadow caster and a PMREM environment; no bake.
Materials are mean-normalised — a shader patch divides each map by its measured linear mean,
so a texture contributes variation while the surface still averages its flat fallback.

## Declared limitations

- **The avatar is chair-width but short.** 845 mm long against ISO 7193's typical 1100–1200 mm
  for a real chair, because uniform scaling to chair *width* does not yield chair *length*.
  Swing and path geometry therefore differ from a real wheelchair: metrics are comparable
  across attempts on this rig, but not directly comparable to published wheelchair figures.
- **650 mm sits at the narrow end** for a powered chair, which makes the task easier than
  reality.
- **The taut optimal path treats the inflated jamb corner as a point rather than an arc**,
  which biases the path-efficiency denominator a few centimetres long.
- **Walls do not stop the chair.** Collision is a measurement, not a constraint — contacts are
  recorded as faults, the way the Wheelchair Skills Test records them.
- **A single doorway geometry is not a validated instrument.**

## Provenance

Dimensional constants carry their sources in `src/sim/constants.js`. Design decisions are
dated and recorded — the doorway width, the handrail treatment and the pivot choice were
settled on 22 November 2026. The simulation page originates in Sojourner, my
head-pose-driven assistive mobility project, and was developed through the semester against
CS460 material.
