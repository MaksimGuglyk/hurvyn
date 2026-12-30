import { preview } from "astro";
import { chromium } from "playwright";
import { url } from "./site.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
const origin = "https://api.example.invalid";
const server = await preview({ server: { host: "127.0.0.1", port: 4396 } });
const base = "http://127.0.0.1:" + server.port + url.pathname;
const browser = await chromium.launch({
  channel: process.env.BROWSER || "chrome",
});
const page = await browser.newPage({ reducedMotion: "reduce" });
page.setDefaultTimeout(5000);
const errors = [],
  events = [];
page.on("pageerror", (e) => errors.push(e.message));
const old = JSON.parse(fs.readFileSync("public/release.json"));
const catalog = JSON.parse(fs.readFileSync("public/catalog.json"));
const repo = old.repo || "owner/hurvyn";
const assets = [
  "Hurvyn-Setup.exe",
  "Hurvyn-Portable.zip",
  "twilight.hvtheme",
].map((file, i) => ({
  file,
  size: 2500000,
  sha256:
    i === 2
      ? catalog.find((p) => p.id === "twilight").assets[0].sha256
      : "b".repeat(64),
  url: "https://github.com/" + repo + "/releases/download/v2/" + file,
}));
let online = false,
  counts = 0,
  contact;
await page.route("https://github.com/**", (route) =>
  route.fulfill({
    body: "test",
    headers: { "Content-Disposition": "attachment; filename=fixture.txt" },
  }),
);
await page.route("https://challenges.cloudflare.com/**", (route) =>
  route.fulfill({
    contentType: "text/javascript",
    body: "window.turnstile={render:(s,o)=>{window.complete=()=>o.callback('test-token');return 'id'},reset:()=>{}}",
  }),
);
await page.route(origin + "/**", (route) => {
  const req = route.request();
  const path = new URL(req.url()).pathname;
  const headers = {
    "Access-Control-Allow-Origin": new URL(base).origin,
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST",
  };
  if (req.method() === "OPTIONS")
    return route.fulfill({ headers, status: 204 });
  if (path.endsWith("/counts")) counts++;
  if (!online)
    return route.fulfill({
      headers,
      status: 503,
      json: { error: { code: "offline", message: "Test" } },
    });
  let json = { ok: true };
  if (path.endsWith("/release"))
    json = {
      repo,
      version: "2",
      tag: "v2",
      date: "2026-12-27",
      stale: false,
      assets,
    };
  if (path.endsWith("/counts"))
    json = { counts: { twilight: 17, "dusk-ridge": 24 } };
  if (path.endsWith("/download-events")) events.push(req.postDataJSON());
  if (path.endsWith("/contact")) contact = req.postDataJSON();
  return route.fulfill({ headers, json });
});
try {
  for (const locale of ["", "uk/"]) {
    await page.goto(base + locale + "download/");
    assert.equal(
      await page.getAttribute("body", "data-api"),
      origin,
      "Build with PUBLIC_API_ORIGIN=https://api.example.invalid",
    );
    await page.waitForSelector("[data-fallback]");
    if (old.assets.length) {
      assert.equal(
        await page.locator("[data-file]").first().getAttribute("href"),
        old.assets[0].url,
      );
      assert.equal(
        await page.locator("[data-sha]").first().innerText(),
        old.assets[0].sha256,
      );
    } else assert(await page.isVisible("[data-pending]"));
  }
  await page.goto(base + "visuals/");
  assert.equal(counts, 0);
  await page.click("[data-choice=yes]");
  await page.waitForSelector("[data-fallback]");
  assert.equal(
    await page.locator(".count span").first().innerText(),
    String(catalog[0].count),
  );
  online = true;
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector(".count span").textContent === "17",
  );
  await page.click("#prefs");
  await page.click("[data-choice=no]");
  await page.goto(base + "download/");
  await page.waitForSelector("[data-current]");
  assert.equal(
    await page.locator("[data-file]").first().getAttribute("href"),
    assets[0].url,
  );
  assert.equal(
    await page.locator("[data-sha]").first().innerText(),
    assets[0].sha256,
  );
  await page.locator("[data-file]").first().click();
  await page.waitForTimeout(200);
  assert.deepEqual(events, []);
  await page.click("#prefs");
  await page.click("[data-choice=yes]");
  await page.locator("[data-file]").nth(1).click();
  await page.waitForTimeout(300);
  assert.deepEqual(events, [{ kind: "app-zip", packId: null }]);
  await page.goto(base + "uk/visuals/twilight/");
  await page.waitForSelector("a[href*='releases/download/v2/']");
  await page.click("[data-file]");
  await page.waitForTimeout(300);
  assert.deepEqual(events[1], { kind: "pack", packId: "twilight" });
  assert.equal(events.length, 2);
  await page.goto(base + "uk/contact/");
  await page.waitForFunction(() => !!window.complete);
  assert(await page.isDisabled("form button"));
  await page.fill("[name=name]", "Test");
  await page.fill("[name=email]", "test@example.com");
  await page.fill("textarea", "Hello");
  await page.evaluate(() => window.complete());
  await page.click("form button");
  await page.waitForFunction(
    () =>
      document.querySelector("form p").textContent ===
      document.querySelector("form").dataset.ok,
  );
  assert.equal(contact.locale, "uk");
  assert.equal(contact.turnstileToken, "test-token");
  assert.deepEqual(errors, []);
  console.log(
    "Static fallback, live metadata, counts, consent, download events and contact passed",
  );
} finally {
  await browser.close();
  await server.stop();
}
