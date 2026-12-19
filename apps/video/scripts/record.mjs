/**
 * Records real footage of Dial for the demo video: it drives the running app
 * (pnpm build && pnpm start, or pnpm dev) in a browser and saves sharp 2x
 * screenshots of each beat, plus element boxes for the zooms.
 *
 *   DIAL_URL=http://localhost:8787 node scripts/record.mjs
 */
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const URL = process.env.DIAL_URL ?? "http://localhost:8787";
const out = join(import.meta.dirname, "..", "public", "footage");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const W = 1440, H = 900;
const boxes = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream"] });

async function box(page, name, locator) {
  const b = await locator.first().boundingBox({ timeout: 4000 }).catch(() => null);
  if (!b) console.warn("no box for", name);
  if (b) boxes[name] = { x: b.x / W, y: b.y / H, w: b.width / W, h: b.height / H };
}
async function shot(page, name) {
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log("shot", name);
}

/* ---------- 1. Stills at 2x, clinic ---------- */
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(URL);
await page.getByRole("button", { name: "Dismiss" }).click().catch(() => {});
await page.getByText("Appointment confirmed").first().waitFor();
await wait(800);
await box(page, "card", page.locator("article").first());
await box(page, "checkbox", page.getByText("Appointment confirmed").first());
await box(page, "sms", page.getByText("SMS reminder").first());
await box(page, "panel", page.locator("aside"));
await shot(page, "01-clinic");

await page.getByRole("button", { name: "Hear this answer" }).click();
await wait(2500);
await box(page, "transcript", page.getByLabel("Call transcript"));
await box(page, "keypad", page.getByRole("group", { name: "Keypad" }));
await shot(page, "02-call");

await page.keyboard.press("1");
await wait(900);
await box(page, "badge", page.getByText("Caller pressed").first());
await shot(page, "03-pressed");

await page.getByText("SMS reminder").first().click();
await wait(1800);
await shot(page, "04-remote");

// Key 9: ask a question by typing what the caller would say.
await page.keyboard.press("9");
await wait(1200);
const sayBox = page.getByPlaceholder(/type/i).first();
if (await sayBox.count()) {
  await sayBox.fill("Can I bring my son along, and how long will it take?");
  await sayBox.press("Enter");
  let ok = false;
  for (let i = 0; i < 40 && !ok; i++) {
    await wait(1000);
    ok = !(await page.getByText("Writing the answer").count()) && (await page.locator("article").count()) > 1;
    if (await page.getByText(/had a problem|try again/i).count()) break;
  }
  await wait(2500);
  if (ok) {
    await box(page, "answer", page.locator("article").last());
    await shot(page, "05-answer");
  } else console.warn("ask: no answer from the model, skipped");
}
await page.getByRole("button", { name: "End call" }).click().catch(() => {});

/* ---------- 2. Farm: chart + Monid cost ---------- */
await page.locator("header button").filter({ hasText: /Clinic|Co-op|MedPlus/ }).first().click();
await page.getByText("Kano Farmers' Co-op").first().click();
await page.getByText(/week ahead for Kano/).first().waitFor({ timeout: 40000 }).catch(() => console.warn("farm: no forecast"));
await wait(2500);
await shot(page, "06-farm");
const badge = page.getByText(/answer cost/i).last();
await badge.waitFor({ timeout: 20000 }).catch(() => {});
await badge.scrollIntoViewIfNeeded().catch(() => {});
await wait(1200);
await box(page, "cost", badge);
const costText = await badge.locator("xpath=..").innerText().catch(() => "");
await shot(page, "06b-cost");

/* ---------- 3. Coverage ---------- */
await page.getByRole("button", { name: "Coverage" }).click();
await wait(1200);
await shot(page, "07-coverage");
await ctx.close();

writeFileSync(join(out, "boxes.json"), JSON.stringify({ viewport: { w: W, h: H }, boxes, costText: costText.replace(/\s+/g, " ") }, null, 2));
await browser.close();
console.log("done", Object.keys(boxes));
