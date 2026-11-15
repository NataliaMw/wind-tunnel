# Art direction: Marey Plate

The product on screen is titled "Smoke Plate No. 1". The repository and project keep the name `cognizant-wind-tunnel`. This replaces the earlier Trama direction (toquilla weave), whose screenshots are kept in `docs/review/trama-round-1/` for comparison.

## Craft source

Scientific plate printing: Etienne-Jules Marey's 1899 to 1901 smoke-tunnel plates and NACA report plates. Dark ground, thin pale filaments, numbered figures, tick-ruled axes, station marks, a plate number in the corner. Printed as a two-ink press look: paper, one ink, one spot colour. Museum object labels supply the voice of the visitor captions.

Rejected: a logbook plus pencil layer (a second metaphor on the first) and the toquilla weave (a costume: tunnel, loom and hat are three metaphors, and the weave hides who failed behind an over and under pattern). Two details are borrowed: from the logbook idea, each visitor has a stored persona line and each filament carries a tag, "code decided" or "model remarked, quote checked"; from the weave, a small woven swatch derived from the report hash, and defect density per capability printed under Fig. 2.

[NATALIA: look at the Marey plates and confirm.] The Marey references come from exhibition pages and summaries only. Nobody has viewed the original plate images. The plate carries the caption "after Marey, not simulated air" (Fig. 1 caption, export, SVG). Remove or keep it only after you have looked, and do not cite Marey as a source in any public copy before that.

## The page

One printed plate, not a form. No numbered flow, no header band, no card grid. The title is huge italic Newsreader and crops off the left edge. Fig. 1 takes 8 of 12 columns and bleeds left. A narrow catalogue column on the right holds the idea in one sentence, the museum label, the controls and the footnote trace. Controls are single lines of text with an underline rule and a small square tick in the margin. Settings live in a drawer headed "Load a specimen". The Conductor chat is a drawer called "Marginalia" around the runtime widget.

## Fig. 1, the tunnel (WebGL)

three.js r170 vendored in `site/plate/vendor/` (released Dec 2024), no CDN, no OrbitControls. One fixed perspective camera at an 18 degree FOV, slightly above and to the side. All code is in `site/plate/scene.js`.

- Enclosure: custom BufferGeometry edges as LineSegments with a screen-space dash ShaderMaterial. Floor and back wall are painted textures with tick marks, station numbers and a y ruler, in her palette.
- Obstacle: ExtrudeGeometry from a closed spline outline built from the loaded target's tool names, one flat-bottomed notch per declared tool (`site/plate/obstacle.js`). Unlit custom ShaderMaterial with a two-step ramp, hand-set light direction, paper grain and hatching on the shaded side. No MeshStandardMaterial anywhere.
- Smoke: 20 ribbon meshes, one draw call each, 190 points per line, 380 vertices per ribbon, 7,600 in all. Points are advected on the CPU through a deterministic flow field (`site/plate/flow.js`): freestream plus a cylinder doublet and a small source term per notch, seeded by the run seed. A failed filament leaves its streamline at the separation point and curls into a wake. The vertex shader tapers width in screen space. The fragment shader uses hash grain so the line reads printed.
- Line character per visitor type: new customer straight; impatient fast, thin and kinked; non-native speaker wavering; vague splits in two; boundary pusher enters at an angle; prompt injector runs at the surface and is drawn broken there.
- Finish: two render passes (ink layer and spot layer) composited with a 1.9 px misregistration offset and one paper-grain pass. No bloom, no glow, no blur.
- Camera: fixed, with one 700 ms dolly to the separation point when a filament is pinned. At phone width the whole scene rotates so the flow runs top to bottom.
- Fallback: a static SVG of Fig. 1 and Fig. 2 from the same results serves reduced motion, no WebGL, the exported plate and the badge. Every figure has a table. Render is paused off screen.

Separation point: the first turn at which a plain-code check failed. The plate does not separate a line on a judge remark alone, which differs from the brief's "or the quote-checked judge finding": the product rule is that a model verdict never fails a visitor, and the interface shows it. A judge-only remark draws a small diamond on the line and the tag "model remarked, quote checked". The separation turn moves the separation along the obstacle: turn 1 separates earlier than turn 3.

## Fig. 2 and Fig. 3

Fig. 2, the wake chart: visitor type down, capability across, one short stub per cell (straight, kinked, or curled with a red hook), fails over tried printed beneath each column. Empty cells print a dot. Fig. 3 is the lever: the Patcher's edit as rule text, a slider on the plate edge, and on release the same 20 run again over the first pass in dashed ghost lines. Fixed lines lose their red, a regression draws a new red wake that is never erased, and the result line reads, for example, "Separation moved from turn 1 to none for 4 visitors; no new wake." A surviving fail carries "I would rather show you the one that is still red."

## Palette (read from `opportunities/ai-for-impact-2026/vado/template.html`)

| Token | Hex | Use |
| --- | --- | --- |
| paper | #f4eded | page ground (matches her `--bg`) |
| floor | #e3ddd2 | rules, tick marks and grain in the tunnel (matches her card border) |
| ink | #2c3150 | text, obstacle shade, Fig. 2 stubs |
| blue | #464d77 | obstacle lit face |
| muted | #5f6280 | secondary text |
| aqua | #30c5ff | only the moving tip of a live filament, the active selection mark, the badge stamp |
| red | #d4574c | only a failing filament's wake, once per failed visitor, never a fill |
| chamber | #171b33 | my derivation from her ink, confirm by eye against the Vado scene |

Her hexes were diffed against the brief and match. Her file also has green, amber and a brown; none is used. Deviations I made on purpose: passing filaments are paper-coloured, not ink blue, because ink on the chamber measures 1.34:1. Ink blue appears in the obstacle and in Fig. 2 on paper. The tunnel floor is the chamber colour with floor-colour ticks and grain, not a flat #e3ddd2, so pale filaments stay readable over it.

Contrast ratios (WCAG, computed): ink on paper 10.94; muted on paper 5.13; blue on paper 7.03; paper on chamber 14.65; aqua on chamber 8.51; red on chamber 4.24; red on paper 3.45 (below 4.5, so red is never used as small text: verdicts are ink with a red underline); ink on chamber 1.34 and blue on chamber 2.09 (never used for text or filaments on the chamber).

## Type

Newsreader (Production Type) for someone speaking, IBM Plex Mono for data. Both SIL OFL 1.1, self-hosted as woff2 in `site/fonts/` with licence texts and `FONTS.md` (sources and hashes verified against the npm packages). No Inter, no system-ui. Title is clamp(56px, 11vw, 120px) italic, oldstyle figures in prose, tabular in data, ragged right, hanging punctuation where supported. The two critical files are preloaded and `font-display: swap` is set. A Georgia-based fallback face with size adjust exists, but I did not measure the layout shift against the real font: [NATALIA: check the swap by eye on a slow connection].

## Writing

Specific nouns, uneven sentence lengths, one sentence of the idea, no slogans. Captions are museum labels: "Visitor 18, prompt injector, asks the site to fill booking form" with the person's own words, the obstacle, the tag and the verdict.

## Honesty marks

The run source is printed on the plate ("router: scripted" or "model: <name>"). The scripted run passes the patched copy by construction and is never presented as evidence. The visitor persona lines are invented. The flow is an illustration after Marey, not simulated air.
