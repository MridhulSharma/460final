# Sojourner Sim

**Drive a wheelchair through a clinic doorway in your browser, and get the attempt back as numbers.**

### ▶ [Open the live simulator](https://mridhulsharma.github.io/460final/)

Final project for **CS460 Computer Graphics**, University of Massachusetts Boston, by Mridhul Sharma.
Read the full [project report (PDF)](report/report.pdf).

![A wheelchair in a clinic corridor, with live readings at top left, a floor plan at bottom right and the buttons below](report/figures/sojourner-sim.png)

## The story

Going through a doorway takes most people no thought. In a wheelchair it takes three skills at once:
choosing a line, judging a gap of a few centimetres, and correcting while moving.

Clinicians already treat this as a real skill. The Wheelchair Skills Test, an established way to
assess wheelchair users, includes a doorway. A trained person watches the attempt and scores it.
What is largely missing is measurement: how close was the chair to the frame, how direct was the
route, where did the driver pause?

Sojourner Sim explores that gap. It recreates the doorway in 3D, lets you drive through it, and
measures the attempt. It is not meant to replace a clinician's judgement, only to add numbers to it.

## The task, and why 82.5 mm

**Drive down the corridor, turn right through the doorway, and get the whole chair into the room
without touching anything.**

<p align="center">
  <img src="report/figures/readme/doorway.jpg" alt="A wheelchair just inside the consult room, seen from the corridor through the doorway" width="560"><br>
  <em>The doorway, with the chair just through it.</em>
</p>

The story turns on a small gap, so the gap has to be realistic. Its size comes from published standards:

| | Size | Where it comes from |
|---|---|---|
| Doorway | 815 mm | The minimum clear width in the [2010 ADA Standards, §404.2.3](https://www.access-board.gov/ada/chapter/ch04/) |
| Wheelchair | 650 mm | The middle of the 600–700 mm range in ISO 7193:1985 (since withdrawn, used here only as a historical source) |
| **Space left on each side** | **82.5 mm** | (815 − 650) ÷ 2, slightly less than the width of a credit card |

ISO 7193 asks for at least 50 mm beside each hand, and preferably 100 mm. At 82.5 mm the doorway sits
between the two: tight enough to be a test, but still fair. The scored doorway never changes size, so
every scored attempt faces the same challenge.

## Try it

1. Open the [live simulator](https://mridhulsharma.github.io/460final/) on a computer with a keyboard.
2. Press **Prepare rover**, then **Arm**.
3. Click the 3D view and drive with the arrow keys or `W` `A` `S` `D`.
4. Go through the doorway on the right. Your results appear below the view.

<table>
  <tr>
    <td width="50%" valign="top"><img src="report/figures/readme/step-1-corridor.jpg" alt="The chair driving down the corridor"><br><b>1.</b> Drive down the corridor</td>
    <td width="50%" valign="top"><img src="report/figures/readme/step-2-line-up.jpg" alt="The chair turning toward the doorway, seen from above"><br><b>2.</b> Turn right and line up</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><img src="report/figures/readme/step-3-doorway.jpg" alt="The chair passing through the doorway, seen from above"><br><b>3.</b> Pass through without touching</td>
    <td width="50%" valign="top"><img src="report/figures/readme/step-4-room.jpg" alt="The chair inside the consult room"><br><b>4.</b> Get the whole chair inside</td>
  </tr>
</table>

These pictures were taken on the corner course, which uses the same doorway. The last three have the
heatmap switched on, which is explained below.

## Features

### A simple screen

The aim is a minimal interface: one 3D view, one row of buttons, and results only when an attempt
ends. Live readings and a small floor plan sit in the corners, away from the path ahead.

![The row of buttons below the 3D view](report/figures/readme/buttons.jpg)

| Button | What it does |
|---|---|
| **Prepare rover** | Gets the chair ready and connects the controls |
| **Arm** | Allows the chair to move |
| **Software e-stop** | Emergency stop |
| **Reset attempt** | Ends the attempt and returns the chair to the start |
| **Heatmap** | Colours the floor by how much space there is |
| **Corner course** | Switches to a longer practice route with a corner |
| **Full screen** | Fills the screen with the simulator |

Three more buttons test safety. **Drop link** cuts the control signal, and the chair stops by itself.
**Inject stale challenge** and **Inject forged MAC** send an out-of-date and a fake command, and the
chair refuses both.

The readings update as you drive. Here the chair has just touched the handrail beside the door: the
clearance reads zero, and the surface is named.

<p align="center">
  <img src="report/figures/readme/live-readings.jpg" alt="Live readings showing a clearance of zero and contact with the right handrail" width="460"><br>
  <em>Live readings at the moment of contact.</em>
</p>

### A camera you can move

Drag to look at the chair from any side. Rise above the walls and the ceiling hides itself.

| Camera and view | |
|---|---|
| Look around | Drag on the 3D view |
| Zoom | Mouse wheel |
| Let the camera follow the chair, or stay free | `C` |
| Show or hide the heatmap | `F` |

### A floor that shows the space

![The corridor from above, with the floor coloured from red near the walls to blue in the open](report/figures/clearance-field.png)

Red means touching a surface and blue means open space. The white line marks half the chair's width.
If the centre of the chair crosses it, the chair cannot fit at any angle.

<p align="center">
  <img src="report/figures/readme/heatmap-ground.jpg" alt="The heatmap seen from beside the chair, narrowing at the doorway"><br>
  <em>The same heatmap from beside the chair. The blue space narrows at the doorway on the right.</em>
</p>

### A path you can see ahead

While you drive, a shape on the floor shows where the chair will be over the next two seconds. It is as
wide as the chair and stops where the chair would hit a wall.

<p align="center">
  <img src="report/figures/readme/path-ahead.jpg" alt="A pale blue strip on the floor ahead of the chair" width="640"><br>
  <em>The pale blue strip on the floor is the path ahead.</em>
</p>

### A corner to practise on

Press **Corner course** for a second corridor at a right angle. Turning is a different challenge: more
room on one side means less on the other. The route ends at an exit door with an accessibility button
on the wall beside it.

<table>
  <tr>
    <td width="50%" valign="top"><img src="report/figures/readme/corner-above.jpg" alt="The chair turning the corner, seen from above with the heatmap on"><br>Turning the corner, from above</td>
    <td width="50%" valign="top"><img src="report/figures/readme/exit-door.jpg" alt="The chair facing the exit door at the end of the corridor"><br>The exit door, with the button on the right</td>
  </tr>
</table>

The door does not open yet, and the corner is not scored.

### Results after every attempt

| Result | The question it answers |
|---|---|
| Time to clear | How long did it take? |
| Collisions | Did the chair touch anything, and how close did it come? |
| Path efficiency | How much longer was the route than the shortest possible one? |
| Cues per metre | How many separate steering commands were needed? |
| Hesitation | How long were the pauses between commands? |

<p align="center">
  <img src="report/figures/readme/results.jpg" alt="The results panel after an attempt, listing time, collisions, path efficiency, cues and hesitation"><br>
  <em>Results from one attempt. It was driven by a script, not a person, so the times and pauses are not typical.</em>
</p>

### Why the numbers can be trusted

The simulator keeps a plain 2D floor plan, and every measurement comes from that plan. The 3D scene is
drawn from the same plan and can only read it, so lighting, textures and camera angle cannot change a
result. Automated tests check this separation.

<table>
  <tr>
    <td width="34%" valign="top"><img src="report/figures/readme/same-moment-plan.jpg" alt="The 2D floor plan with the chair at the doorway"><br>What is measured: the 2D plan</td>
    <td width="66%" valign="top"><img src="report/figures/readme/same-moment-3d.jpg" alt="The same moment in the 3D scene, from above"><br>What you see: the same moment in 3D, viewed from the opposite direction</td>
  </tr>
</table>

## Course topics in this project

| CS460 topic | Where you can see it |
|---|---|
| Scene, camera and three.js | The whole corridor, room and moving view |
| Geometry | The building and wheelchair are generated in code, with no downloaded models |
| Transformations | Moving and turning the chair, and converting the 2D plan into the 3D scene |
| Quaternions and the arcball | Dragging to look around, smoothly from any angle |
| Shaders (GLSL) | The heatmap, calculated on the graphics card for every pixel of floor |
| Materials and textures | Terrazzo floor, painted walls and wooden rails |
| Lighting and colour | Warm ceiling lights, cool daylight with shadows, and the final colour grade |
| Rendering pipeline | Soft corner shading, glow and depth of field added after the scene is drawn |
| Animation | Movement in fixed time steps, so a slow computer does not change the physics |
| Information visualization | The heatmap, floor plan, path preview and results |

<p align="center">
  <img src="report/figures/readme/room.jpg" alt="The consult room with a curtain, bed, desk, monitor and stool"><br>
  <em>The consult room. The curtain, bed, desk and stool are all generated in code.</em>
</p>

## What comes next

**The next step is a new way to drive.** Today the chair is driven from a keyboard, which not everyone
can use. The planned control system will pick up cues from the person instead, such as **hand gestures
and facial muscle movements**, and turn them into driving commands. The doorway and the measurements stay the same, so each way of driving can be compared fairly.

After that:

- Make the heatmap account for the chair's full shape at any angle.
- Score the corner course and make its exit door open.
- Replay recorded attempts.
- Compare results with real, clinician-scored attempts.

## Known limits

- It has not been tested with wheelchair users or clinicians. It is a course project, not a medical tool.
- The chair is the right width but shorter than a real one (845 mm, against a typical 1100–1200 mm), so it
  turns differently. Compare results with each other, not with real-world figures.
- On contact the chair simply stops. It does not slide or bounce.
- Furniture is for looks only and does not count as an obstacle.
- The corner course and any widened doorway are practice, and are labelled that way on screen.

## For developers

```bash
npm ci
npm run dev      # http://localhost:5173/460final/
npm test
npm run build    # builds into docs/, which GitHub Pages serves
```

Built with three.js, React and Vite. `src/sim/` holds the floor plan, movement and measurements.
`src/view/` draws the 3D scene.

| Add to the web address | Effect |
|---|---|
| `?field=1` | Start with the heatmap on |
| `?corner=1` | Open the corner course |
| `?door=0.95` | Practise with a wider doorway, in metres (0.815 to 1.066) |
| `?grey=1` | Turn off surface textures |
| `?post=0` | Turn off visual effects, for slower computers |

## Credits

The simulator began as part of Sojourner, my assistive mobility project, and was developed for CS460.
Floor, wall and wood textures are free (CC0) sets from [Poly Haven](https://polyhaven.com). Research
sources are listed in the [report](report/report.pdf).
