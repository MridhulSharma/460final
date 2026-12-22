import { useEffect, useId, useRef, useState } from 'react'
import { Simulation } from '../sim/simulation.js'
import { CORRIDOR_WORLD, createCorridorWorld } from '../sim/worldModel.js'
import { DOORWAY_CLEAR_WIDTH_M, PRACTICE_DOORWAY_MAX_M } from '../sim/constants.js'
import { createSceneRoot } from '../view/sceneRoot.js'
import { createFrameLoop } from '../view/frameLoop.js'
import TopDownInset from '../ui/TopDownInset.jsx'
import { KEYS, combine } from '../ui/driveKeys.js'
import ConfidenceRing from '../ui/ConfidenceRing.jsx'
import SessionMetricsPanel from '../ui/SessionMetricsPanel.jsx'
import TaskStateBadge from '../ui/TaskStateBadge.jsx'
import { coneVisible, createConeScheduler, createIntentCone, predictPath } from '../view/intentCone.js'
import { createClearanceField, fieldFromSearch } from '../view/clearanceField.js'
import './Simulator3D.css'

// Phase 2 grey-box 3D simulator. One corridor simulation, driven through the existing drill path
// (DrillSender → MotorReceiver), exactly as the 2D simulator is. The frame loop banks real elapsed
// time into the simulation's fixed-step clock, then draws the pose the simulation interpolates
// between its last two steps. The view never integrates (invariant I3) and never writes back (I1).

// The frame loop (src/view/frameLoop.js) re-registers and ticks the simulation BEFORE rendering, and
// catches render errors: a render error never stops the simulation (invariant I8). It also
// caps each frame's elapsed time (MAX_FRAME_MS, 250 ms) so a hidden tab cannot dump a long stall into one frame.
// The DOM readout refreshes at this period; the canvas draws every frame.
const READOUT_MS = 33

// Attempts driven from the in-browser drill are not hardware-derived (answers §4).
const PROVENANCE = Object.freeze({
  source: 'synthetic',
  derived_from: 'contracts.md §3',
  generated: new Date().toISOString().slice(0, 10),
  generator: 'src/sim/drillSender.js (in-browser drill, keyboard drive)',
})

const f = (v, digits, width) => (v >= 0 ? '+' : '') + v.toFixed(digits).padStart(width)
const deg = (rad) => (rad * 180) / Math.PI

function readout(view, pose, camera) {
  const rej = view.lastRejection
  const c = view.clearance
  return [
    `task_state    ${view.taskState}`,
    `halted        ${view.haltReason ?? '—'}`,
    `last refused  ${rej ? `${rej.reason}  (${rej.source}, t ${(rej.timeMs / 1000).toFixed(2)} s)` : '—'}`,
    `output        ${f(view.output.linear, 3, 6)} m/s   ${f(view.output.angular, 3, 6)} rad/s`,
    `pose          x ${f(pose.x, 3, 7)} m   y ${f(pose.y, 3, 7)} m   yaw ${f(deg(pose.heading), 1, 6)}°`,
    `clearance     ${c ? `${c.clearance.toFixed(3)} m  (${c.nearestId})` : '—'}`,
    `contact       ${view.contact ?? '—'}`,
    `attempt       ${view.attemptState}${view.attemptResult ? `  (ended by ${view.attemptResult.ended_by})` : ''}`,
    `camera        ${camera ?? '—'}`,
    `sim time      ${(view.timeMs / 1000).toFixed(2)} s`,
  ].join('\n')
}

// Phase 8 overlay mount points (PR #29): camera and profile feed the confidence ring around the
// task_state badge; the session metrics panel follows the simulator; the intent cone is in the scene.
// Benchmark geometry unless ?door=<metres> asks for practice, clamped to a width where
// a jamb is still reachable. Practice attempts are badged; the width travels with every
// emitted result, so a 175 mm run cannot be read as an 82.5 mm one.
const params = new URLSearchParams(globalThis.location?.search ?? '')
const asked = Number.parseFloat(params.get('door'))
const DOORWAY_WIDTH_M = Number.isFinite(asked)
  ? Math.min(Math.max(asked, DOORWAY_CLEAR_WIDTH_M), PRACTICE_DOORWAY_MAX_M)
  : DOORWAY_CLEAR_WIDTH_M
// ?corner=1 adds the corner leg. The scored doorway does not move, but the building is not the benchmark's.
const CORNER = params.get('corner') === '1'
// The world is built once per page load, so switching course is a reload. Other flags carry over.
const switchCourse = () => {
  if (CORNER) params.delete('corner')
  else params.set('corner', '1')
  window.location.search = params
}
const IS_BENCHMARK = DOORWAY_WIDTH_M === DOORWAY_CLEAR_WIDTH_M && !CORNER
const WORLD = IS_BENCHMARK ? CORRIDOR_WORLD : createCorridorWorld({ doorwayClearWidth: DOORWAY_WIDTH_M, corner: CORNER })

export default function Simulator3D({ camera = null, profile = null } = {}) {
  const headingId = useId()
  const canvasRef = useRef(null)
  const stageRef = useRef(null)
  const panelRef = useRef(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [sim] = useState(() => new Simulation({
    world: WORLD,
    provenance: PROVENANCE,
    // Structured object for the backend (T8.5 wires the transport). Never shown as on-screen text.
    onAttemptEmit: (result) => console.info('attempt metrics', result),
  }))
  const [snapshot, setSnapshot] = useState(() => ({ view: sim.view(), pose: sim.interpolatedPose() }))
  const [webglError, setWebglError] = useState(null)
  const [fieldOn, setFieldOn] = useState(() => fieldFromSearch())
  const fieldRef = useRef(null)
  const rigRef = useRef(null)
  const pressed = useRef(new Set())

  useEffect(() => {
    let root = null
    try {
      root = createSceneRoot({ canvas: canvasRef.current, world: WORLD })
    } catch (err) {
      console.warn('3D view unavailable; showing the 2D plan instead.', err)
      setWebglError(String(err?.message ?? err)) // eslint-disable-line react-hooks/set-state-in-effect -- one-time capability probe
    }
    // Dev-only inspection hook (pose the view, read pixels for histograms). Stripped from builds.
    if (import.meta.env.DEV && root) window.__sim3d = { sim, root }
    const stage = stageRef.current
    const rig = root?.rig ?? null
    rigRef.current = rig
    // React's own wheel listener is passive, so it cannot stop the page scrolling.
    const canvas = canvasRef.current
    const onWheel = (e) => {
      e.preventDefault()
      rig.dolly(Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.001)))
    }
    if (rig) canvas.addEventListener('wheel', onWheel, { passive: false })
    const observer = root ? new ResizeObserver(() => root.resize(stage.clientWidth, stage.clientHeight)) : null
    if (observer) {
      observer.observe(stage)
      root.resize(stage.clientWidth, stage.clientHeight)
    }

    // Intent cone (src/view/intentCone.js): the predicted 2 s path of the applied command, from the
    // simulation's own stepPose, recomputed at the command rate, hidden in hold and every stop.
    const cone = root ? createIntentCone({ width: WORLD.footprint.width }) : null
    if (cone) root.scene.add(cone.object)
    const field = root ? createClearanceField(WORLD, root.scene) : null
    if (field) root.scene.add(field.object)
    fieldRef.current = field
    const coneScheduler = createConeScheduler()
    const updateCone = (pose) => {
      if (!cone) return
      const applied = { taskState: sim.taskState, output: { linear: sim.receiver.linearMps, angular: sim.receiver.angularRadS } }
      const visible = coneVisible(applied)
      cone.setVisible(visible)
      if (visible) cone.update(coneScheduler.pathAt(sim.timeMs, applied.output, () => predictPath(pose, applied.output, WORLD)))
      else coneScheduler.reset()
    }

    let lastReadout = -Infinity
    const loop = createFrameLoop({
      sim,
      onFrame: (pose, now) => {
        if (now - lastReadout < READOUT_MS) return
        lastReadout = now
        setSnapshot({ view: sim.view(), pose, camera: rig && `${rig.attached ? 'attached, roll locked' : 'detached, roll free'}  ${rig.distance.toFixed(2)} m  (C)` })
      },
      render: (pose) => {
        if (!root) return
        updateCone(pose)
        root.frame(pose)
      },
    })
    loop.start()
    return () => {
      loop.stop()
      observer?.disconnect()
      canvas?.removeEventListener('wheel', onWheel)
      if (cone) {
        root.scene.remove(cone.object)
        cone.dispose()
        root.scene.remove(field.object)
        field.dispose()
      }
      root?.dispose()
    }
  }, [sim])

  useEffect(() => {
    if (fieldRef.current) fieldRef.current.object.visible = fieldOn
  }, [fieldOn])

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === panelRef.current)
      stageRef.current.focus({ preventScroll: true }) // the drive keys work at once, either way
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : panelRef.current.requestFullscreen())

  const setKey = (key, down) => {
    const name = KEYS[key]
    if (!name) return false
    if (down) pressed.current.add(name)
    else pressed.current.delete(name)
    sim.setDrive(combine(pressed.current))
    return true
  }
  const releaseAll = () => {
    pressed.current.clear()
    sim.setDrive(null)
  }

  // Arcball. A press keeps keyboard focus on the stage, so a drag never stops the drive.
  const ndc = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]
  }
  const onPointerDown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    stageRef.current.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    rigRef.current?.dragStart(...ndc(e))
  }

  const { view, pose, camera: cameraLine } = snapshot
  const prepare = () => {
    sim.finishStartup()
    sim.setEstopPressed(false)
    sim.closeCutoff()
    sim.connect()
  }

  const commandActive = view.output.linear !== 0 || view.output.angular !== 0

  return (
    <>
    <section ref={panelRef} className="panel panel--wide sim3d" aria-labelledby={headingId}>
      <header className="panel__header">
        <h2 id={headingId}>Sojourner Sim</h2>
        {!IS_BENCHMARK && (
          <p className="sim3d__practice">
            Practice · {Math.round(DOORWAY_WIDTH_M * 1000)} mm opening{CORNER && ' · corner course'} · not comparable to benchmark attempts
          </p>
        )}
        <ConfidenceRing camera={camera} profile={profile} commandActive={commandActive}>
          <TaskStateBadge view={view} />
        </ConfidenceRing>
      </header>
      <div
        ref={stageRef}
        className="sim3d__stage"
        tabIndex={0}
        aria-label="3D corridor. Focus here and use the arrow keys or W A S D to drive."
        onKeyDown={(e) => {
          if (e.key.toLowerCase() === 'f' && !e.repeat && !e.ctrlKey && !e.metaKey) setFieldOn((on) => !on)
          else if (e.key.toLowerCase() === 'c' && !e.repeat && !e.ctrlKey && !e.metaKey) rigRef.current?.toggleAttached()
          else if (setKey(e.key, true)) e.preventDefault()
        }}
        onKeyUp={(e) => { if (setKey(e.key, false)) e.preventDefault() }}
        onBlur={releaseAll}
      >
        {webglError
          ? <TopDownInset world={WORLD} pose={pose} clearance={view.clearance?.clearance} large />
          : (
            <canvas
              ref={canvasRef}
              className="sim3d__canvas"
              onPointerDown={onPointerDown}
              onPointerMove={(e) => rigRef.current?.dragTo(...ndc(e))}
              onLostPointerCapture={() => rigRef.current?.dragEnd()}
            />
          )}
        <pre className="sim3d__readout" aria-live="polite">{readout(view, pose, cameraLine)}</pre>
        {!webglError && fieldOn && (
          <p className="sim3d__field">
            Clearance field: distance from each floor point to the nearest surface. White line: {WORLD.inscribedRadius.toFixed(3)} m, half
            the chair&apos;s width. If the chair&apos;s centre is on the wall side of it, no heading fits. On the open side some headings can
            still collide: this is the inscribed circle, not the full rectangle.
          </p>
        )}
        {!webglError && (
          <div className="sim3d__inset">
            <TopDownInset world={WORLD} pose={pose} clearance={view.clearance?.clearance} />
          </div>
        )}
      </div>
      <div className="button-row sim3d__controls">
        <button type="button" className="button" onClick={prepare}>Prepare rover</button>
        <button type="button" className="button" onClick={() => sim.requestArm()} disabled={!view.senderEnabled}>Arm</button>
        <button type="button" className="button button--danger" onClick={() => sim.softwareEstop()} disabled={!view.senderEnabled}>Software e-stop</button>
        {view.senderEnabled
          ? <button type="button" className="button" onClick={() => { releaseAll(); sim.disconnect() }}>Drop link</button>
          : <button type="button" className="button" onClick={() => sim.connect()}>Restore link</button>}
        <button type="button" className="button" onClick={() => sim.inject('stale')}>Inject stale challenge</button>
        <button type="button" className="button" onClick={() => sim.inject('badmac')}>Inject forged MAC</button>
        <button type="button" className="button" onClick={() => sim.resetAttempt()}>Reset attempt</button>
        <button type="button" className="button" aria-pressed={fieldOn} onClick={() => { setFieldOn((on) => !on); stageRef.current.focus({ preventScroll: true }) }}>Heatmap</button>
        <button type="button" className="button" onClick={switchCourse}>{CORNER ? 'Main corridor' : 'Corner course'}</button>
        <button type="button" className="button" onClick={toggleFullscreen}>{fullscreen ? 'Exit full screen' : 'Full screen'}</button>
      </div>
      <p className="hint">
        Drill sender, not hardware. Prepare, then Arm, then focus the view and drive with the arrow keys. F shows the clearance field.
        Drag to orbit, scroll to zoom, C to detach the camera from the chair&apos;s heading.
        Drop link stops the datagrams: the receiver&apos;s watchdog halts the rover. {webglError ? `WebGL 2 unavailable (${webglError}); showing the 2D plan.` : ''}
      </p>
    </section>
    <SessionMetricsPanel result={view.attemptResult} />
    </>
  )
}
