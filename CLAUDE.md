# Clearance — CS460 final project

A wheelchair doorway-traversal **measuring instrument** rendered in three.js.
Full plan: `clearance-plan-v2.md`. Hand-in **Thu 17 Dec 2026**, no late submissions.

---

## Hard rules

### Git — you do not run it

**Never run any git command. Not `status`, not `diff`, not `add`, not `commit`, not `push`, not `branch`, not `checkout`.**

At the end of a phase, print one fenced block containing the exact commands and the commit message for the human to run. That block is the only git output you produce. If you believe you need git state, ask for it — or read `.git/HEAD` and `.git/refs/heads/` directly, which is file reading, not git.

**The human's shell is PowerShell on Windows.** Never emit a bash heredoc (`<<'EOF'`): PowerShell rejects `<` and then runs the message body as commands. `;` and newline-separated commands are fine; `&&` works in PowerShell 7 only.

**No attribution trailers in commit messages.** No `Co-Authored-By:`, no `Claude-Session:`, no generated-with line. Commit messages describe the change and nothing else.

For a multi-paragraph commit message, write it to `.git/<phase>_MSG.txt` — anything inside `.git/` is untracked by definition — and hand over `git commit -F .git/<phase>_MSG.txt`.

### Branching

One branch per phase, `phase/<id>-<slug>` (e.g. `phase/a2-timestep`), branched from `main`.

### Code

- **Minimum lines that fulfil the objective.** No filler, no speculative abstraction, no configurability nobody asked for, no error handling for states that cannot occur.
- If you wrote 200 lines and 50 would do, rewrite it before handing over.
- Comments only where they carry what the code cannot. **One standing exception:** every sourced constant in `src/sim/constants.js` carries its citation inline. That is a project requirement, not clutter.
- Match existing style. Touch only what the task names. Do not tidy adjacent code.

### Architecture — breaking any of these invalidates the project

1. `src/sim/` never imports three.js, directly or transitively. `src/sim/importBoundary.test.js` enforces this — do not weaken or skip it.
2. Metrics derive only from the analytic 2D segment model. Never from meshes.
3. The view reads sim state. It never writes anything the sim reads.
4. Meshes are built *from* `worldModel.SEGMENTS`, never authored separately.
5. Visible and collision geometry agree within 1 mm.

### Simulation

- Fixed timestep 1/120 s, accumulator clamped at 0.25 s. **Never integrate a raw `requestAnimationFrame` delta** — the renderer interpolates, it never integrates.
- The footprint is an oriented rectangle. Never a capsule.
- Determinism holds: the same input fed in 1000 / 100 / 7 / 1 ms slices produces identical poses.
- Clamp `v` and `omega` inside the step function, not only upstream.

### Stack

- `three@0.187.0`, pinned exactly. React 19, Vite 8. Dependencies come from `package-lock.json` — install with `npm ci`, never `npm install`.
- Post-processing is pmndrs `postprocessing` with `n8ao`. Do not swap in three's `EffectComposer`.
- Hand-written camera rig. Never `OrbitControls`. The quaternion arcball replacing `cameraRig.js` is still outstanding.
- Pixel ratio capped at `min(devicePixelRatio, 1.5)`.
- `npm run build` outputs to `docs/`; GitHub Pages serves it from `main`, base path `/460final/`.

### Honesty

- ISO 7193 is the *historical origin* of the 650 mm figure, never a compliance claim — the standard is withdrawn and covers manual chairs.
- The emitted results object carries its own near-miss threshold and timestep.
- Never report a measurement you did not take. You cannot see a rendered scene: **list what you built but could not verify, every time.**

---

## Verification

A task is done when its gate passes, not when the code reads well.

- Any change → `npm test` green (26 vitest files, including the import-boundary check).
- View changes → `npm run build` must succeed, and state plainly what you could not check.

---

## Skills

Load with the Skill tool. Required on every coding task:

- `agent-protocols:karpathy-guidelines` — simplicity, surgical changes, surfaced assumptions.
- `agent-protocols:using-agent-skills` — routes to the right protocol for the phase.

| Work | Skill |
|---|---|
| Any implementation | `agent-protocols:incremental-implementation` |
| Writing tests | `agent-protocols:test-driven-development` |
| Something broke | `agent-protocols:debugging-and-error-recovery` |
| Before handoff | `agent-protocols:code-review-and-quality` |
| Code has grown | `agent-protocols:code-simplification` |
| Overlay and UI | `agent-protocols:frontend-ui-engineering` |
| Unsure of a three.js API | `agent-protocols:source-driven-development` |
| Report and README | `agent-protocols:documentation-and-adrs` |
| GLSL just written, not yet run | `parallax-threejs` → `shader-reviewer` agent |
| A render looks wrong at runtime | `parallax-threejs` → `visual-debugger` agent |
| Comparing a visual change | `parallax-threejs:checkpoint` then `parallax-threejs:diff` |

---

## Multi-agent workflow

Subagents are for work that is **file-disjoint** or **benefits from eyes that have not seen the implementation**. Do not spawn one for a task under roughly 150 lines: the handoff costs more than it saves.

**Every phase, in order:**

1. **Build** — main thread. One phase, one branch, nothing outside the phase's scope.
2. **Verify** — `test-engineer` subagent, handed *the phase gate only, not the implementation*. It tests the contract rather than the code it just watched being written.
3. **Review** — `code-reviewer` subagent. Blocking question: *does any change violate an architecture invariant above, and is anything longer than it needs to be?*
4. **Hand off** — the git block for the human.

**Parallel lanes — Milestone B only.** These touch disjoint files and can run as concurrent subagents:

- Lane 1 — `src/view/` surfaces: B1 → B2 → B3 → B4
- Lane 2 — `src/view/camera/`: B5 arcball, independent of Lane 1
- Lane 3 — `report/`: B8, continuous, started early

Never run two lanes that write the same file. Merge Lane 2 → Lane 1 → Lane 3.

**Rendering work has its own two agents** (parallax-threejs), and they are not interchangeable:

- `shader-reviewer` — **before** GLSL runs. Catches uniform/attribute mismatches and vertex/fragment declaration drift that a syntax check cannot see. Mandatory gate on B6.
- `visual-debugger` — **after** something renders wrong. Correlates scene graph, console, GL state and pixels into one diagnosis. Use it on B2–B4 instead of guessing at lighting.

Run `parallax-threejs:init` once at the start of Milestone B, not before: it scaffolds a debug and visual-regression harness, and those files are not worth carrying through Milestone A.

---

## Layout

```
index.html          Vite entry
src/main.jsx        mounts the simulation page and nothing else
src/components/     Simulator3D.jsx — the page
src/sim/            simulation and measurement — NO three.js
src/view/           three.js: corridor, lighting, materials, post, chair, intent cone
src/ui/             React panels and the top-down inset
src/contracts/      shared message/data contracts
docs/               built output, served by GitHub Pages
report/             LaTeX
```
