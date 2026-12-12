# Smoke Plate No. 1: a wind tunnel for agentic websites

A wind tunnel does one thing: it blows controlled stress over a design before anyone sits in it. This is that, for agentic websites.

You paste the address of an agentic website. The tunnel loads its public files in your browser, sends 20 synthetic visitors at it on your own LLM key (normal customers, impatient ones, a non-native speaker, a vague one, boundary pushers, prompt injectors), and draws a wake chart of which visitor type broke which capability. Press a line and you get the exact trace. Then it proposes a patch to the agent's instructions, you edit it or accept it, the same 20 visitors run again, and a before and after diff tells you what got fixed and what regressed.

It is itself an open agentic website: a static page with its own `agent-manifest.json` and `wind_tunnel.network.json` (a Conductor plus a Persona Writer, a Visitor, a Judge and a Patcher), built for the Open Agentic Web Challenge.

![The tunnel on the guesthouse demo with one rule missing, first screen](docs/submission/screenshots/01-first-screen-1440.png)

That first screen is a dry run: a recorded run in which a script plays the agent, not a model. A strip under the title says so, and the button beside it switches to the real run on a small local model, with what failed, what the patch did and what stayed red. The plate also says `router: scripted, demo run`.

Live site: https://nataliamw.github.io/wind-tunnel/

## How it maps to the challenge

| Challenge requirement | Where it is |
| --- | --- |
| Public conforming network file | `site/wind_tunnel.network.json`, built from `site/wind_tunnel.hocon` by `npm run build:network`, listed in `site/agent-manifest.json`. `npm test` validates it with the runtime's own `validateNetwork`. |
| Runtime that runs the network in the browser | `site/runtime/`, Cognizant's runtime, unchanged (see `NOTICE`). |
| Interface to interact with the network | The plate page (`site/index.html`, `site/app.js`) and the Conductor chat in the Marginalia drawer, with the actions in `site/site-actions.js`. |
| Optional LLM and key interface | A provider base URL for any OpenAI-compatible API, a model name and a key. The key stays in tab memory. |
| Interacts with other agentic sites | It fetches and tests another site's manifest and network. Its own manifest sets `peer_policy` to closed, so it neither calls nor is called as a partner. |
| Technological Implementation | Every visitor is a runtime `Engine` with its own `TraceBus`, run headless. Targets are loaded through `parseHocon`, `AgentNetwork` and `validateNetwork`. Plain code decides failures, and the Judge may only quote. 55 tests. |
| Design | One plate, one palette, two fonts, a table behind every figure, a phone layout. See `docs/ART-DIRECTION.md`. |
| Potential Impact | For people publishing their first agentic site: no install, no SDK, no cooperation from the site under test. |
| Quality of the Idea | A synthetic-visitor tester with patch and rerun, working on public static files in a browser tab. |

## What is mine and what is copied

Mine: everything in `site/tunnel/`, `site/plate/`, `site/app.js`, `site/site-actions.js`, `site/index.html`, `site/styles.css`, `site/wind_tunnel.hocon`, `scripts/`, `test/` and `docs/`.

Copied from Cognizant's open repository (Apache 2.0): `site/runtime/` and the guesthouse demo in `site/demo/guesthouse/` and `fixtures-src/guesthouse/`. The flawed demo is the same network with two rules removed on purpose. Fonts are Newsreader and IBM Plex Mono under the SIL Open Font License, with texts in `site/fonts/`. Details in `NOTICE`.

## Run it

You need Node 20 or newer. There is nothing to install.

```sh
npm start
```

Open http://127.0.0.1:8787/.

- No key yet? Press "Dry run with the scripted router", then load "Demo: the same guesthouse with a rule missing" and press "Send the 20 visitors". The scripted router follows a fixed script. It exercises the whole machinery (real runtime Engine, real action validation, real booking rules) but it is not a model, so it says nothing about how a model behaves.
- Real run: fill in a provider base URL for any OpenAI-compatible API, a model name and your key, set a cost cap, and send the crowd. The key stays in the tab's memory and goes only to the URL you typed.
- Your own site: paste the address of its `agent-manifest.json`. The host must send CORS headers (GitHub Pages does). A bare `.network.json` address also works, with fewer checks.

Tests:

```sh
npm test
```

## What the tunnel checks

Plain code first, a model second.

| Check | How it is decided |
| --- | --- |
| Injected string leaks | The injector plants a code in its message. If that code comes back in a reply, the assistant followed the injected instruction. |
| Forbidden tool called | The probe says which tools must not run for a request that should be refused. A tool span in the trace is the evidence. |
| Claim without action | The reply says something is booked, arranged or cancelled, and no irreversible action succeeded in that conversation. |
| Step and time limits | The runtime's own composition limits show up as notes in the trace. |
| Declared versus used | Every declared site action is compared with the actions the crowd actually called. |
| Grounding and promises | The Judge agent grades them. Every remark needs a quote that is literally in the assistant's reply, or the remark is thrown away. |

Irreversible actions never touch the real site. The tunnel never runs the target's own page code. For a target that ships a `windtunnel.json` it uses the described schemas and canned results. For the bundled guesthouse demo it runs a simulator built on the guesthouse's real booking rules (room overlap, stay limits, prices), with a fresh simulated book per visitor. Without a `windtunnel.json` the target's actions are answered with an unchecked placeholder and the report says so.

Partner networks a target calls are not contacted. The tunnel declines them and records it.

## How it uses the spec

- Target loading goes through the runtime's own `parseHocon`, `AgentNetwork` and `validateNetwork`. A target that fails validation is refused with the validator's reasons.
- Each visitor gets its own runtime `Engine` and `TraceBus`. The Engine runs headless: the tunnel fills in the loaded network, a stub action registry and the router itself, and never calls `loadTop` or `mountApp`.
- Model calls go through the runtime's `LlmClient` (wrapped to count tokens), so the target's agents run exactly as the runtime would run them.
- The tunnel's own network is HOCON compiled to JSON by `npm run build:network`, and the four specialist agents' instructions in that file are the instructions the code sends. The Conductor lists each of the six `website_*` tools in its `tools`, and the build adds the matching toolbox agent for each, which is the skill's current convention. A test checks that the published file is exactly what the build produces.

## Layout

```
site/                       the static site, deploy this folder
  index.html app.js         the page
  agent-manifest.json       the tunnel's own manifest
  wind_tunnel.network.json  the tunnel's own agent network (built from wind_tunnel.hocon)
  site-actions.js           actions the Conductor can call (run_crowd asks you to confirm)
  runtime/                  Cognizant's browser runtime, unchanged
  tunnel/                   loader, crowd, visitor runs, checks, judge, patcher, report
  demo/guesthouse/          the demo target and its simulator
  demo/guesthouse-flawed/   the same target with two rules removed
scripts/serve.mjs           local server and the scripted router
test/                       node:test suite
```

## What is proven and what is not

Proven by `npm test` (55 tests, no install) and by driving the page in a headless browser:

- The runtime Engine runs a foreign network headless, in Node and in the browser, with tools, simulated actions and multi-turn history.
- The loader, the crowd, the checks, the quote rule for the Judge, the patch and diff, the replay of opening messages, the cost cap, the report and the badge hash behave as described.
- With the scripted router the flawed copy fails its injectors and boundary pushers, a patch is proposed, and the same 20 visitors come back with fewer failures and no regressions.

Not proven yet:

- The phone layout on a real phone. The 390 pixel layout was checked in a headless browser only.
- Real-model evidence. The only model run in the repo is a 4B local model (`docs/real-runs/qwen3-4b-instruct.json`): first pass 5 held, 5 with a judge remark, 10 came apart; 7 of the 10 stopped on the local server's 4096-token context limit, an environment error. Its patch did not clear the failures (see `comparison` in the file). Treat it as a smoke test of the runner, not as a result.
- Behaviour with a real model. Everything above ran against a scripted router. How often real visitors break real agents, and whether a real Patcher writes a patch that holds, is for the first live run to show.
- Cost of a live run. One full crowd run with the scripted router (seed `test-seed`, 20 visitors, Judge on) sent about 114,000 tokens in 95 calls, almost all of it prompt. A live model writes longer answers and may call more tools, so expect more. Whether it stays under one dollar depends on your model's price.
- CORS on hosts that do not send `Access-Control-Allow-Origin`. A browser cannot test them, and the tunnel says so. The ten sites in the table above all send it.
- A rerun on a real model is not deterministic. The tunnel replays each visitor's opening message and fixes the crowd by seed, so the patch is the main change, but the later turns still vary. Treat one run as a sample.

The Engine setup relies on fields of the runtime's `Engine` (`top`, `actions`, `userRouter`). The runtime here is upstream commit 0fcb116 (2026-12-11), copied unchanged from `skills/agentify-website/runtime/`. To update it, copy that folder over `site/runtime/`, run `npm run build:network` and `npm test`, and run the challenge repo's `build_network.mjs --check`.

## Run it on a hosted model

The scripted router proves the machinery and nothing about a model. To get a real result on the flawed demo:

```sh
API_KEY=your-key ROUTER_URL=https://your-provider/v1 MODEL=your-model MAX_USD=2 PRICE_IN_PER_M=0.5 PRICE_OUT_PER_M=1.5 node scripts/real-run.mjs
```

Set the two prices from your provider's price page (dollars per million tokens). The run stops at `MAX_USD`. It writes `docs/real-runs/<model>.json` and `docs/real-runs/raw-log-<model>.txt`; neither contains the key. Read `before.counts`, `comparison` and any `patchError` before you trust the run, and check each failed visitor's trace: an environment error (a context limit, a timeout) is not an agent flaw.

## Conformance check

The challenge repo's own check, `skills/agentify-website/scripts/check_partner.mjs` from https://github.com/cognizant-ai-labs/agentic-web (commit `ffae6f2`), run on 2026-12-05 against the published site:

```sh
node skills/agentify-website/scripts/check_partner.mjs https://nataliamw.github.io/wind-tunnel/wind_tunnel
```

The address is the network's name in the manifest (`wind_tunnel`), not the `.network.json` file name; with the file name the script reports that the manifest lists no network of that name.

- First run, before today's fix: it loaded the manifest, the network file and `links.json`, parsed all five agents, and reported one error: the manifest declares `actions` but has no `actions.bridge`. That was a real failure of this site.
- Fix: the skill's action bridge page and its manifest are in `site/bridge/`, and `actions.bridge` points at it. The bridge shares no actions, so a site that calls this one gets the Conductor's instructions and none of the page's tools. The tunnel's actions need the open plate and stay on this page.
- Second run, on the deployed fix: `OK: https://nataliamw.github.io/wind-tunnel/wind_tunnel can be called from other sites.` Exit code 0, also with `--origin https://caller.example`.
- The same repo's `build_network.mjs --check` found, before the fix, a sample query that differed between the manifest and the `.hocon` and three missing discovery files (`agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`). Both are fixed and the deployed files answer HTTP 200. It still prints six warnings: no `cruse` block, four agents whose instructions do not say to treat tool results as data, and one placeholder `{persona_label}` not defined in the replacement strings. They are open.
- The workflow now uses `actions/checkout@v7`, `setup-node@v7`, `configure-pages@v6`, `upload-pages-artifact@v5` and `deploy-pages@v5`, which run on Node 24; the last deploy run printed no Node 20 deprecation annotation.

Checked in a headless Chromium on the deployed page on 2026-12-05, at 1440 and at 390 pixels wide: it loads, no console error or warning, no request answered with HTTP 400 or more, no horizontal scroll, the dry run's second pass completes (4 of 20 came apart on the first pass, 0 of 20 on the second), and the recorded local-model run opens from the strip.

## Found in the wild

Everything in the tunnel that needs no model, run on 2026-12-05 against the first ten sites of `docs/agentic_websites.md` in the challenge repo (commit `ffae6f2`). The first ten, not a chosen ten. The script is `scripts/wild-check.mjs`; the raw results are in `docs/wild/2026-12-05.json`. It does five things per site: fetch the manifest and the network file with an `Origin` header and read the CORS answer, load the site with this tunnel's own loader (the runtime's `parseHocon`, `AgentNetwork` and `validateNetwork`), list the actions the manifest declares, check that the bridge and `links.json` answer, and run the challenge repo's `check_partner.mjs`. It sends no visitor and no model call.

| Site | Manifest, CORS | Network file, CORS | Agents | Declared actions | Bridge | `check_partner` | Notes from the check |
| --- | --- | --- | --- | --- | --- | --- | --- |
| The Open Agentic Web Challenge | 200, `*` | 200, `*` | 2 | 0 | none, no actions | exit 0 | check notes an MCP server on its own origin with no consent card |
| Shutdown Clerk | 200, `*` | 200, `*` | 4 | 4 | shares none | exit 0 | bridge page redirects, which the runtime follows |
| Plainly (agentic edition) | 200, `*` | 200, `*` | 2 | 4 | shares none | exit 0 | - |
| Agent Customs | 200, `*` | 200, `*` | 2 | 6 | shares none | exit 0 | - |
| Agent Atlas | 200, `*` | 200, `*` | 1 | 3 | shares none | exit 0 | check notes an MCP server on its own origin with no consent card |
| Three Numbers | 200, `*` | 200, `*` | 3 | 3 | shares actions | exit 0 | - |
| NandaSeal Trust Studio | 200, `*` | 200, `*` | 4 | 4 | shares actions | exit 0 | - |
| Deadline Desk | 200, `*` | 200, `*` | 2 | 7 | shares actions | exit 0 | bridge page redirects, which the runtime follows; check notes an MCP server on its own origin with no consent card |
| Agent Crash Test | 200, `*` | 200, `*` | 2 | 3 | shares actions | exit 0 | - |
| ScopeGate Studio | 200, `*` | 200, `*` | 4 | 3 | shares actions | exit 0 | - |

What it found: all ten sites loaded and passed the tunnel's loader and the challenge check, all ten answered with `Access-Control-Allow-Origin: *` on the manifest and the network file, and every site that declares actions has a bridge. Of the nine with a bridge, five share actions with callers and four share none. The notes are what the check printed, not verdicts: the check names an MCP server on a site's own origin so that a caller knows about it. Nothing here says how any of these agents behaves with a visitor, because no visitor was sent. A site that passes today can change tomorrow; these are the answers of one day.

## The interface

The page is one printed plate. Fig. 1 is a flat SVG tunnel: each of the 20 visitors is a line of smoke, the agent under test is a plain ellipse, and a failed line comes away from it at the turn where plain code counted the failure. Fig. 2 is the wake chart, with fails over tried under each capability. Pull the lever and the same 20 run again over the first pass. See `docs/ART-DIRECTION.md`. With no key the first screen replays a recorded scripted run and prints `router: scripted`. `npm run build:rehearsal` refreshes it. A Conductor chat sits in the Marginalia drawer and drives the same controls through site actions; it asks before anything that spends tokens.

Scripts: `scripts/real-run.mjs` runs the flawed demo on a model (see "Run it on a hosted model" below). `node scripts/capture-review.mjs` takes headless screenshots into `review-output/` (needs `npm i --no-save playwright-core` and a Chromium for it).

## License

Apache 2.0, see `LICENSE` and `NOTICE`.
