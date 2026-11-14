# Art direction: Trama

Shown as "Trama: a wind tunnel for agentic websites". Repository name stays `cognizant-wind-tunnel`.

## Why not the wind tunnel

Air is invisible. A drawn wind tunnel is smoke over a dark ground, which is a stock demo many entrants will ship. Weaving has the exact structure of the product, so the picture is the data.

## The idea

Trama is Spanish for the weft thread and for the plot of a story. The target site's declared capabilities are the warp. The 20 seeded visitors are the weft, one ring each, wound outward from the crown. A held stitch is a stitch that holds. A dropped stitch is a hole you can see light through, tied off once with a single muted red thread. The patch re-weaves the hole. The rerun weaves the same 20 again on a transparent aqua sheet laid over the first cloth.

## Craft source

Toquilla weaving, recognised by UNESCO in 2012, Montecristi and Cuenca. The finest pieces are woven from the crown outward and judged by a ring test and by holding them to the light. Those are the product's native tests. On top: a museum specimen tag (the visitor tags), a field notebook (the left column) and a hand-painted shop sign (the wordmark, Fraunces heavy with an offset shadow and a slightly rotated rule).

Cultural care: the colophon credits UNESCO, Montecristi and Cuenca, claims no artisan involvement and never uses "Panama hat" as decoration. The terms "capellina" and weave names are left out until confirmed. [NATALIA: confirm them with a weaver or a source before they appear in copy. Decide whether to contact a weaver or heritage body.] "Passes the ring" is Trama's own standard (20 of 20 visitors, zero holes) and every place that says it says so.

## Rules the build keeps

1. Every mark derives from run data. `site/weave/loom.js` maps (visitor, capability) to a cell, a hole per failing visitor, a red thread per hole. Tests assert the mapping, the counts, and that the flat SVG is built from the same loom.
2. A run with zero failures shows zero red.
3. Evidence class on every hole: "counted by code" or "quoted by the judge". A judge remark needs its quote in the reply or it is dropped, and a model verdict never fails a visitor alone (`shownStatus` in `record.js`).
4. Numbers use one decimal separator. Literal null, undefined and NaN never print; a test and the capture script both check.
5. Captions are generated from run data, with real nouns from the run.

## Palette (from Vado, matched by eye)

paper #efe6d2, paper shade #e3ddd2, ink and warp #2c3150, secondary blue #464d77, straw highlight #e9d9a6, straw shadow #a8820a, one accent #36827f (focus, selected visitor, weft being woven, acetate, repaired stitches), muted red #d4574c only for a dropped stitch and its thread. No purple, no gradient backgrounds, no glass. Paper grain about 4 percent. Dark mode was cut first.

## Type

All SIL OFL 1.1, self-hosted in `site/fonts` with licence texts: Fraunces variable (wordmark, headings), Newsreader variable with italic (prose, captions, transcripts), IBM Plex Mono 400 and 500 (labels, tags, seeds, hashes). Scale 1.333 from 16 px. Wordmark 188 px against 12 px captions. Files are the Latin subsets from the fontsource packages, not re-subset.

## The 3D piece, "the Cloth"

Three.js r170, local copy in `site/weave/vendor`. No OrbitControls, no MeshStandardMaterial, no bloom, no post-processing, no grid, no environment map.

- Geometry: a lathe profile (`crown.js`, Catmull-Rom control points, arc-length sampled) of a crown flaring to a short brim. Warp 12 to 20 strands (two threads per capability, 12 plain strands when no actions are declared, an "other" strand beyond 20). Weft 20 spiral rings.
- Each cell is an instanced ribbon for the weft and one for the warp. The vertex shader bends weft ribbons around the axis, lifts them over or under the crossing thread (plain weave parity), removes the weft for a hole, and grows a ring as its visitor finishes. 18 strands: 360 cells x 2 meshes x 60 triangles of quads = 21,600 quads, under the 25k budget.
- Straw shader: fibre streaks along each ribbon, per-strand tone jitter seeded from the run seed, one low warm window light from the left, one aqua rim, a wrapped-lambert term from behind for translucency. Light-through (key L) darkens the straw and lights the ground so holes glow.
- Red tie-off: a Catmull-Rom tube across each gap, drawn in progressively, once per hole.
- Camera: fixed three-quarter view, a few degrees of pointer parallax, no orbit. Pull-a-thread leans the camera in and lifts that ring in aqua. Render loop runs only while something moves and pauses offscreen.
- Fallback: the same loom as a flat SVG weave diagram with the same interactions. Used without WebGL, with prefers-reduced-motion, or on request (`?view=diagram`).

## Swatch plate

Over and under are computed, not drawn by hand. 1: sha-256 of the canonical JSON of the tested network file. 2: matrix string, one letter per cell (P held, S loose, H hole), slash between rings. 3: hash `networkHash|matrix` with FNV-1a, seed a mulberry32 stream, start from plain weave and flip each cell with chance 0.16. Same run, same bytes. A patched network file gives a different hash and a different plate.

## Cut or open

Cut: dark mode, tidal contour line art, mangrove splay of warp ends at the brim, swatch colour options. Open: the exported plate SVG names fonts but does not embed them. [NATALIA: if you paint the five letters of the wordmark on paper and photograph them, they can be vectorised to replace the Fraunces wordmark.]
