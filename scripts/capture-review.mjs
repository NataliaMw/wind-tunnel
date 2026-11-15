import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const out = process.env.OUT || `${root}/docs/review/round-2`;
mkdirSync(out, { recursive: true });
const PORT = 8803;
const server = spawn("node", ["scripts/serve.mjs", String(PORT)], { cwd: root, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const problems = [];

async function visit(name, size, query, work) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${name} console: ${m.text().slice(0, 200)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/${query}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.body.dataset.ready === "true", null, { timeout: 20000 });
  const shot = (file, opts = {}) => page.screenshot({ path: `${out}/${file}.png`, ...opts });
  await work(page, shot);
  const text = await page.evaluate(() => document.body.innerText);
  if (/\bnull\b|\bundefined\b|\bNaN\b/.test(text)) problems.push(`${name}: page text has null/undefined/NaN`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (overflow) problems.push(`${name}: horizontal scroll`);
  await context.close();
}

for (const [tag, size] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  await visit(`first-${tag}`, size, "", async (page, shot) => {
    await page.waitForTimeout(1200);
    await shot(`01-first-screen-3d-frame-a-${tag}`);
    await page.waitForTimeout(1800);
    await shot(`01-first-screen-3d-frame-b-${tag}`);
    await page.waitForTimeout(5000);
    await shot(`01-first-screen-3d-frame-c-${tag}`);
    await shot(`02-full-page-${tag}`, { fullPage: true });
    const box = await page.locator("#chamber").boundingBox();
    const id = await page.evaluate(() => { const s = window.__plate.scene; const r = document.querySelector("#chamber").getBoundingClientRect(); for (let y = 20; y < r.height; y += 6) for (let x = 20; x < r.width; x += 6) { const id = s.pick(x, y); if (id === "v18") return [x, y]; } return null; });
    if (id) {
      await page.mouse.move(box.x + id[0], box.y + id[1]);
      await page.waitForTimeout(500);
      await shot(`03-hover-v18-${tag}`);
      await page.mouse.click(box.x + id[0], box.y + id[1]);
      await page.waitForTimeout(1500);
      await shot(`04-pinned-dolly-v18-${tag}`);
    } else problems.push(`pick v18 not found at ${tag}`);
    await page.evaluate(() => window.__plate.release());
    await page.evaluate(() => window.__plate.pullLever());
    await page.waitForTimeout(6500);
    await shot(`05-second-pass-ghost-${tag}`);
    await page.locator("#table-fig1 details").first().evaluate((d) => (d.open = true));
    await page.locator("#table-fig1").scrollIntoViewIfNeeded();
    await shot(`06-tables-open-${tag}`);
    await page.locator("#swatch").scrollIntoViewIfNeeded();
    await shot(`07-swatch-${tag}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click("#open-specimen");
    await page.waitForTimeout(400);
    await shot(`08-drawer-load-a-specimen-${tag}`);
    await page.keyboard.press("Escape");
    await page.click("#open-marginalia");
    await page.waitForTimeout(1200);
    await shot(`09-drawer-marginalia-${tag}`);
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.__plate.showDrawer("drawer-specimen"));
    await page.click("#replay-model");
    await page.waitForTimeout(8500);
    await shot(`10-recorded-local-model-${tag}`);
  });
  await visit(`flat-${tag}`, size, "?render=svg", async (page, shot) => {
    await page.waitForTimeout(500);
    await shot(`11-flat-plate-svg-${tag}`);
    await shot(`12-flat-full-page-${tag}`, { fullPage: true });
  });
}
await browser.close();
server.kill();
console.log(problems.length ? problems.join("\n") : "no problems found by the capture");
