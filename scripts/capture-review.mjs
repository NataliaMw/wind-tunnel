import { chromium } from "playwright-core";
// Needs playwright-core and a headless chromium: npm i --no-save playwright-core
import { spawn } from "node:child_process";
const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const out = process.env.OUT || `${root}/docs/review/round-1`;
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
const PORT = 8802;
const server = spawn("node", ["scripts/serve.mjs", String(PORT)], { cwd: root, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const problems = [];

async function session(name, { width, height, dpr = 1, query = "" }, work) {
  if (only && !only.includes(name)) return;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${name} console error: ${m.text().slice(0, 200)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/${query}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__trama && window.__trama.cloth !== undefined);
  await page.waitForTimeout(1500);
  const shot = (file, opts = {}) => page.screenshot({ path: `${out}/${file}.png`, ...opts });
  await work(page, shot, name);
  const text = await page.evaluate(() => document.body.innerText);
  if (/\bnull\b|\bundefined\b|\bNaN\b/.test(text)) problems.push(`${name}: page text contains null/undefined/NaN`);
  await context.close();
}

const finished = (page, label = "before") => page.waitForFunction((l) => { const S = window.__trama.S; const rec = l === "before" ? S.recordA : S.recordB; return rec && rec.visitors.length === 20 && !S.running; }, label, { timeout: 60000 });

async function flow(page, shot, suffix, mobile) {
  await shot(`01-first-screen-${suffix}`);
  await page.click("#start");
  await page.waitForTimeout(3200);
  await shot(`02-weaving-early-${suffix}`);
  await page.waitForTimeout(3200);
  await shot(`03-weaving-mid-${suffix}`);
  await finished(page);
  await page.waitForTimeout(4500);
  await shot(`04-woven-${suffix}`);
  await page.evaluate(() => { const t = window.__trama; const hole = t.S.loomA.holes[0]; t.togglePin(hole.k); });
  await page.waitForTimeout(1600);
  await shot(`05-thread-pulled-${suffix}`);
  await page.click('[data-act="open-proof"]');
  await page.waitForTimeout(500);
  await shot(`06-proof-${suffix}`);
  await page.click('[data-act="accept"]');
  await page.waitForTimeout(1500);
  await shot(`07-mended-${suffix}`);
  await page.evaluate(() => window.__trama.togglePin(window.__trama.S.selected));
  await page.waitForTimeout(900);
  await page.keyboard.press("l");
  await page.waitForTimeout(1600);
  await shot(`08-light-through-${suffix}`);
  await page.keyboard.press("l");
  await page.waitForTimeout(900);
  await page.click("#again");
  await page.waitForTimeout(3000);
  await shot(`09-weaving-again-${suffix}`);
  await finished(page, "after");
  await page.waitForTimeout(3500);
  await shot(`10-acetate-${suffix}`);
}

await session("desktop", { width: 1440, height: 900 }, async (page, shot) => {
  await flow(page, shot, "1440", false);
  await page.evaluate(() => document.querySelector("#plate").scrollIntoView());
  await page.waitForTimeout(500);
  await shot("11-plate-1440");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click("#view");
  await page.waitForTimeout(800);
  await shot("12-diagram-1440");
  await page.click("#view");
  await page.click("#logbook-toggle");
  await page.waitForTimeout(1200);
  await shot("13-logbook-1440");
  await page.click("#logbook-close");
  await shot("14-full-page-1440", { fullPage: true });
  console.log("desktop page height", await page.evaluate(() => document.documentElement.scrollHeight));
});

await session("mobile", { width: 390, height: 844, dpr: 2 }, async (page, shot) => {
  await flow(page, shot, "390", true);
  await page.click("#notebook-toggle");
  await page.waitForTimeout(800);
  await shot("11-notebook-sheet-390");
  await page.evaluate(() => document.querySelector("#ledger").scrollIntoView());
  await page.waitForTimeout(500);
  await shot("12-ledger-390");
  await page.click("#notebook-toggle");
  await page.evaluate(() => document.querySelector("#plate").scrollIntoView());
  await page.waitForTimeout(500);
  await shot("13-plate-390");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shot("14-full-page-390", { fullPage: true });
  console.log("mobile page height", await page.evaluate(() => document.documentElement.scrollHeight), "horizontal overflow", await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
});

for (const dpr of [1, 2, 3]) {
  await session(`dpr${dpr}`, { width: 900, height: 700, dpr, query: `?dpr=${dpr}` }, async (page, shot) => {
    await page.click("#start");
    await finished(page);
    await page.waitForTimeout(4000);
    await shot(`15-dpr${dpr}-crop`, { clip: { x: 360, y: 200, width: 360, height: 260 } });
  });
}

await session("3d", { width: 1440, height: 900 }, async (page, shot) => {
  await page.click("#start");
  await page.waitForTimeout(2600);
  await shot("16-3d-frame-1", { clip: { x: 560, y: 120, width: 880, height: 700 } });
  await page.waitForTimeout(3600);
  await shot("16-3d-frame-2", { clip: { x: 560, y: 120, width: 880, height: 700 } });
  await finished(page);
  await page.waitForTimeout(4500);
  await shot("16-3d-frame-3", { clip: { x: 560, y: 120, width: 880, height: 700 } });
});

await session("nowebgl", { width: 1440, height: 900, query: "?view=diagram" }, async (page, shot) => {
  await page.click("#start");
  await finished(page);
  await page.waitForTimeout(800);
  await shot("17-diagram-light-1440");
  await page.keyboard.press("l");
  await page.waitForTimeout(500);
  await shot("17-diagram-light-on-1440");
});

await browser.close();
server.kill();
console.log(problems.length ? `PROBLEMS:\n${problems.join("\n")}` : "no console errors, no null/undefined text");
