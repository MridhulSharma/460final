# Clearance

A wheelchair doorway-traversal measuring instrument, rendered in three.js. CS460, UMass Boston.

An accessible doorway gives 815 mm of clear width ([ADA 2010 §404.2.3](https://www.access-board.gov/ada/chapter/ch04/)); the chair is 650 mm wide. The 82.5 mm that remain on each side are what the project measures.

Live: https://mridhulsharma.github.io/460final/ · Sim tests: [`tests.html`](tests.html)

Geometry lives twice — as analytic 2D segments under `src/sim/`, which every metric derives from, and as meshes built from those segments under `src/view/`. Nothing in `src/sim/` imports three.js; `tests.html` enforces that by mapping `three` to a module that throws.
