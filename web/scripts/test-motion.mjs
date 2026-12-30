import assert from "node:assert/strict";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { preview } from "astro";
import { chromium } from "playwright";
const server = await preview({ server: { host: "127.0.0.1", port: 4392 } });
const url =
  "http://127.0.0.1:" +
  server.port +
  new URL(process.env.SITE_URL || "https://username.github.io/hurvyn/")
    .pathname;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  locale: "uk-UA",
  reducedMotion: "no-preference",
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript(() => {
  window.crossfades = [];
  addEventListener("pagereveal", (e) =>
    e.viewTransition?.ready
      .then(() => {
        window.crossfades = document
          .getAnimations()
          .filter((a) =>
            a.effect.pseudoElement?.startsWith("::view-transition"),
          )
          .map((a) => a.effect.getTiming().duration);
      })
      .catch((e) => window.crossfades.push(e.message)),
  );
  // Keep clipboard assertions isolated from the desktop clipboard.
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text) => {
        window.copied = text;
      },
    },
  });
});
const cd = await page.context().newCDPSession(page);
const events = [];
cd.on("Tracing.dataCollected", (e) => events.push(...e.value));
const videoState = () =>
  page.evaluate(() => [
    document.querySelector("video").paused,
    document.querySelector("video").loop,
  ]);
const settled = () => page.waitForTimeout(660);
const idle = async () => {
  await page.waitForTimeout(360);
  assert.deepEqual(
    await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running")
        .map((a) => a.animationName || a.transitionProperty),
    ),
    [],
  );
  assert.equal(await page.locator("[data-wait]").count(), 0);
};
try {
  await cd.send("Tracing.start", {
    categories:
      "devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame",
    transferMode: "ReportEvents",
  });
  await page.goto(url + "uk/");
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0,
  );
  await settled();
  assert.deepEqual(await videoState(), [false, true]);
  assert.equal(await page.locator(".aura.running").count(), 1);
  assert.equal(await page.locator(".entering").count(), 0);
  await page.click("#pause");
  assert.deepEqual(await videoState(), [true, false]);
  await page.locator(".features").evaluate((el) => el.scrollIntoView());
  await settled();
  assert.equal(await page.locator(".features article.revealed").count(), 6);
  assert.equal(await page.locator(".aura.running").count(), 0);
  await page.locator(".features article").first().hover();
  await page.waitForFunction(() =>
    document
      .querySelector(".features article")
      .style.getPropertyValue("--spot"),
  );
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(150);
  assert.deepEqual(await videoState(), [true, false]);
  await page.click("#pause");
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(() => document.querySelector("video").paused);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert.equal(await page.locator(".aura.running").count(), 0);
  assert.equal((await videoState())[0], true);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await page.click("nav a:nth-child(2)");
  await page.waitForURL("**/uk/visuals/");
  await settled();
  assert.deepEqual(await page.evaluate(() => window.crossfades), [200, 200]);
  const gridHeight = () =>
    page.locator("#catalog").evaluate((el) => el.offsetHeight);
  const h = await gridHeight();
  await page.selectOption("#type", "wallpaper");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".pack:visible").count(), 1);
  assert.equal(await gridHeight(), h);
  await page.locator(".pack:visible").hover();
  await page.waitForTimeout(350);
  assert.match(
    await page
      .locator(".pack:visible img")
      .evaluate((el) => getComputedStyle(el).transform),
    /^matrix\(1.02/,
  );
  await page.selectOption("#type", "theme");
  await page.waitForTimeout(300);
  await page.click(".pack:visible");
  await page.waitForURL("**/uk/visuals/twilight/");
  await settled();
  await page.click(".swatches i:nth-child(3) button");
  await page.waitForTimeout(350);
  assert.equal(
    await page
      .locator(".color-layer.selected")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(188, 154, 255)",
  );
  await page.click(".copy");
  assert.equal(
    await page.evaluate(() => window.copied),
    await page.locator(".copy").getAttribute("data-hash"),
  );
  assert(await page.locator("#toast").innerText());
  await page.click(".language");
  await page.waitForURL("**/visuals/twilight/");
  await settled();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  assert.deepEqual(await page.evaluate(() => window.crossfades), [200, 200]);
  const done = new Promise((resolve) =>
    cd.once("Tracing.tracingComplete", resolve),
  );
  await cd.send("Tracing.end");
  await done;
  fs.mkdirSync(".cache", { recursive: true });
  fs.writeFileSync(
    ".cache/motion-trace.json.gz",
    gzipSync(JSON.stringify({ traceEvents: events })),
  );
  const animations = events.filter(
    (e) => e.name === "Animation" && e.args.data,
  );
  const failed = animations
    .filter((e) => e.args.data.compositeFailed)
    .map((e) => e.args.data);
  console.log("Chrome trace", animations.length, "animation events", [
    ...new Set(animations.map((e) => e.args.data.displayName).filter(Boolean)),
  ]);
  assert.deepEqual(failed, []);
  await page.goto(url);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await idle();
  assert.deepEqual(await videoState(), [true, false]);
  await page.click("#motion");
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0,
  );
  assert.equal(
    await page.evaluate(() => localStorage["hurvyn.motion"]),
    "full",
  );
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0,
  );
  await page.click("#motion");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await idle();
  assert.deepEqual(await videoState(), [true, false]);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.click("#menu");
  await page.waitForSelector("nav.open");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#nav", { state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement.id), "menu");
  await page.click("#pause");
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0,
  );
  assert.deepEqual(await videoState(), [false, false]);
  await page.click("#pause");
  await page.locator(".features article").first().hover();
  await idle();
  const plain = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 800 },
  });
  await plain.goto(url + "uk/");
  assert.equal(await plain.locator(".features article:visible").count(), 6);
  assert(await plain.locator(".actions").isVisible());
  assert(await plain.locator("#nav").isVisible());
  assert.deepEqual(errors, []);
  console.log("Motion, fallback, clipboard and navigation checks passed");
} finally {
  await browser.close();
  await server.stop();
}
