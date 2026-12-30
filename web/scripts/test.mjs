import { chromium } from "playwright";
import { preview } from "astro";
import assert from "node:assert/strict";
import fs from "node:fs";
import sharp from "sharp";
import { gzipSync } from "node:zlib";
const browser = await chromium.launch({
  channel: process.env.BROWSER || "chrome",
});
const server = await preview({ server: { host: "127.0.0.1", port: 4387 } });
const url =
  "http://127.0.0.1:" +
  server.port +
  new URL(process.env.SITE_URL || "https://username.github.io/hurvyn/")
    .pathname;
fs.mkdirSync("screenshots", { recursive: true });
const errors = [];
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  for (const lang of ["", "uk/"])
    for (const width of [1440, 360])
      for (const theme of ["dark", "light"]) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: theme });
        for (const path of [
          "",
          "download/",
          "visuals/",
          "visuals/twilight/",
          "visuals/dusk-ridge/",
        ]) {
          await page.goto(url + lang + path);
          await page.evaluate(() => document.fonts.ready);
          assert.equal(
            await page.locator("html").getAttribute("lang"),
            lang ? "uk" : "en",
          );
          assert.equal(
            await page.locator("html").getAttribute("data-theme"),
            theme,
          );
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            page.url(),
          );
          if (!path) {
            assert(await page.locator("video").evaluate((v) => v.paused));
            assert(await page.locator("#pause").isVisible(), errors.join(" "));
          }
          const name =
            (lang ? "uk" : "en") +
            "-" +
            (path.replaceAll("/", "-") || "home-") +
            theme +
            "-" +
            width;
          await page.screenshot({
            path: "screenshots/" + name + ".jpg",
            quality: 89,
            fullPage: true,
          });
          if (name === "en-home-dark-1440" || name === "uk-home-light-360")
            await sharp("screenshots/" + name + ".jpg")
              .resize(Math.min(width, 920))
              .extract({
                left: 0,
                top: 0,
                width: Math.min(width, 920),
                height: 710,
              })
              .jpeg()
              .toFile(".cache/" + width + ".jpg");
        }
      }
  await page.goto(url + "visuals/");
  await page.locator("#search").focus();
  await page.keyboard.type("sunset");
  await page.waitForSelector(".pack[data-type=theme]", { state: "hidden" });
  assert.equal(await page.locator(".pack:visible").count(), 1);
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  assert(await page.locator("#empty").isVisible());
  await page.keyboard.press("Home");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator("#sort").inputValue(), "popular");
  assert.equal(await page.locator(".count:visible").count(), 0);
  await page.click("[data-choice=yes]");
  await page.waitForSelector("#consent", { state: "hidden" });
  assert.equal(await page.locator(".count:visible").count(), 1);
  await page.click("#theme");
  await page.click(".language");
  assert.equal(page.url(), url + "uk/visuals/");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(url);
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0,
    null,
    { timeout: 5000 },
  );
  await page.click("#pause");
  assert(await page.locator("video").evaluate((v) => v.paused));
  const plain = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 800 },
  });
  await plain.goto(url + "visuals/");
  assert.equal(await plain.locator(".pack:visible").count(), 2);
  await plain.click(".pack");
  assert(await plain.locator("[download]").first().isVisible());
  // Tap the actual mobile controls, including the SVG inside the burger.
  for (const blocked of [false, true]) {
    const mobile = await browser.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 360, height: 800 },
      colorScheme: "dark",
    });
    if (blocked)
      await mobile.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("Storage denied", "SecurityError");
          },
        });
      });
    await mobile.goto(url + "uk/");
    for (const expected of ["light", "dark"]) {
      await mobile.tap("#theme");
      const verify = async () => {
        assert.equal(await mobile.getAttribute("html", "data-theme"), expected);
        assert.equal(
          await mobile.getAttribute("#theme", "aria-checked"),
          String(expected === "light"),
        );
        assert.equal(
          await mobile.evaluate(
            (fallback) =>
              fallback
                ? sessionStorage.getItem("hurvyn.tabTheme")
                : localStorage.getItem("theme"),
            blocked,
          ),
          expected,
        );
      };
      await verify();
      for (const open of [true, false, true]) {
        await mobile.tap("#menu svg");
        assert.equal(
          await mobile.getAttribute("#menu", "aria-expanded"),
          String(open),
        );
        await verify();
      }
      await mobile.tap(
        expected === "light" ? "#nav a:nth-child(2)" : "#nav a:first-child",
      );
      await mobile.waitForURL(
        url + "uk/" + (expected === "light" ? "visuals/" : ""),
      );
      await verify();
      await mobile.emulateMedia({
        colorScheme: expected === "dark" ? "light" : "dark",
      });
      await mobile.reload();
      await verify();
    }
    await mobile.close();
  }
  assert.deepEqual(errors, []);
  const bytes = [
    "theme.js",
    ...fs
      .readdirSync("dist/_astro")
      .filter((x) => x.endsWith(".js"))
      .map((x) => "_astro/" + x),
  ].reduce((n, f) => n + gzipSync(fs.readFileSync("dist/" + f)).length, 0);
  console.log(
    "Screenshots and smoke tests passed. Compressed JS bytes:",
    bytes,
  );
  assert(bytes < 8000);
} finally {
  await browser.close();
  await server.stop();
}
