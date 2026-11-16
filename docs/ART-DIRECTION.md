# Art direction: Smoke Plate

The product on screen is titled "Smoke Plate No. 1". The repository and project keep the name `cognizant-wind-tunnel`.

## Craft source

Scientific plate printing in general: a dark ground, thin pale filaments, numbered inlets, a plate number. Printed as a two-ink look: paper, one ink, one spot colour. Museum object labels supply the voice of the visitor captions.

[NATALIA: an earlier draft named Etienne-Jules Marey's smoke plates as the model. The references came from exhibition pages and summaries only and nobody has viewed the original plates, so no public copy, export or report cites Marey. Name a source only after you have looked.]

## What changed in round 4

A blind design review said the flat plate paired with the visitor verdict was the only place the page had a thesis, and that the 3D added drama and no information. So:

- The flat SVG plate is the hero, full width at desktop and phone size, with the verdict directly under it.
- The WebGL scene, three.js, the replay scrubber and the kept frames are gone. A 3D view stays out unless it can show something the plate cannot, and none was found.
- The gear-shaped obstacle is a plain ellipse. It does not depend on the target. It is labelled with the agent's name and the number of actions it declares, both read from the loaded manifest.
- The made-up station ruler is gone. The three marks along the base are the turns, placed by the same function that places each line's separation, so a red line leaves at the tick of the turn code counted its failure.
- The title is ink on paper and sits fully on the page. The controls are one segmented pair. The trace column is no longer clipped.

## Fig. 1, the tunnel (SVG)

Every mark comes from the run: one line per visitor, a red wake from the separation point of a visitor whose code check failed, a diamond on a line that carries a judge remark no code confirmed, dashed lines for the second pass over the first, the count above the plate, the visitor readout, the source mark. Only status, separation turn and remark are data; the path of each line is drawn by `site/plate/flow.js` (freestream past a cylinder, a kink or waver per kind of visitor, a spiral wake) and is not a measurement. The caption says so once.

Separation point: the first turn at which a plain-code check failed. A judge remark alone never separates a line: the product rule is that a model verdict never fails a visitor.

At phone width the whole plate turns so the flow runs top to bottom and the chamber is taller than the screen.

## Fig. 2 and Fig. 3

Fig. 2, the wake chart: visitor type down, capability across, one short stub per cell (straight, kinked, or curled with a red hook), fails over tried printed beneath each column. Fig. 3 is the lever: the Patcher's edit as rule text, a slider, and on release the same 20 run again over the first pass in dashed lines. A surviving fail carries "I would rather show you the one that is still red."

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

The run source is printed on the plate ("router: scripted" or "model: <name>"). The scripted run passes the patched copy by construction; the page says so once, in the status line, and never presents it as evidence. The visitor persona lines are invented.
