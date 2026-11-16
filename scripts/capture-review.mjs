import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const out = process.env.OUT || `${root}/docs/review/round-4`;
mkdirSync(out, { recursive: true });
const PORT = Number(process.env.PORT || 8803);
const server = spawn("node", ["scripts/serve.mjs", String(PORT)], { cwd: root, stdio: "ignore" });
await new Promise((resolve) => setTimeout(resolve, 800));
const browser = await chromium.launch({ headless: true });
const problems = [];

async function visit(name, size, work) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${name} console: ${m.text().slice(0, 200)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.body.dataset.ready === "true", null, { timeout: 20000 });
  const shot = (file, opts = {}) => page.screenshot({ path: `${out}/${file}.png`, ...opts });
  await work(page, shot);
  const text = await page.evaluate(() => document.body.innerText);
  if (/\bnull\b|\bundefined\b|\bNaN\b/.test(text)) problems.push(`${name}: page text has null/undefined/NaN`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) problems.push(`${name}: horizontal scroll`);
  const clipped = await page.evaluate(() => { const r = document.querySelector(".title").getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0; });
  if (clipped) problems.push(`${name}: title leaves the page`);
  await context.close();
}

for (const [tag, size] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  await visit(`page-${tag}`, size, async (page, shot) => {
    await page.waitForTimeout(800);
    await shot(`01-first-screen-${tag}`);
    await shot(`02-full-page-${tag}`, { fullPage: true });
    await page.locator("#chamber").screenshot({ path: `${out}/02b-plate-only-${tag}.png` });
    const box = await page.locator("#chamber").boundingBox();
    const at = await page.evaluate(() => {
      const r = document.querySelector("#chamber").getBoundingClientRect();
      const svg = document.querySelector("#fig1-svg svg");
      const paths = [...svg.querySelectorAll("path[stroke='#d4574c']")];
      const mid = paths[paths.length - 1];
      const len = mid.getTotalLength();
      const p = mid.getPointAtLength(len * 0.06);
      const m = svg.getScreenCTM();
      return [p.x * m.a + m.e - r.left, p.y * m.d + m.f - r.top];
    });
    await page.mouse.move(box.x + at[0], box.y + at[1]);
    await page.waitForTimeout(300);
    await shot(`03-hover-${tag}`);
    await page.mouse.click(box.x + at[0], box.y + at[1]);
    await page.waitForTimeout(300);
    await shot(`04-pinned-${tag}`, { fullPage: true });
    await page.evaluate(() => window.__plate.release());
    await page.evaluate(() => window.__plate.pullLever());
    await page.waitForTimeout(600);
    await shot(`05-second-pass-${tag}`);
    await shot(`05b-second-pass-full-${tag}`, { fullPage: true });
    await page.locator("#table-fig1 details").first().evaluate((d) => (d.open = true));
    await page.locator("#table-fig1").scrollIntoViewIfNeeded();
    await shot(`06-tables-open-${tag}`);
    await page.locator("#swatch").scrollIntoViewIfNeeded();
    await shot(`07-swatch-${tag}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click("#open-specimen");
    await page.waitForTimeout(400);
    await shot(`08-drawer-load-a-site-${tag}`);
    await page.keyboard.press("Escape");
    await page.click("#open-marginalia");
    await page.waitForTimeout(1200);
    await shot(`09-drawer-chat-${tag}`);
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.__plate.showDrawer("drawer-specimen"));
    await page.click("#replay-model");
    await page.waitForTimeout(600);
    await shot(`10-recorded-local-model-${tag}`);
    await shot(`10b-recorded-local-model-full-${tag}`, { fullPage: true });
  });
}
await browser.close();
server.kill();
console.log(problems.length ? problems.join("\n") : "no problems found by the capture");
