// Validate both successful and failed release builds in an isolated staging tree.
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";
const root = process.cwd();
const script = pathToFileURL(path.resolve("scripts/build.mjs"));
const dir = ".cache/release-test";
fs.mkdirSync(dir, { recursive: true });
for (const name of ["packs", "src/locales"])
  fs.cpSync(name, dir + "/" + name, { recursive: true });
fs.mkdirSync(dir + "/public", { recursive: true });
for (const file of ["catalog.json", "dusk-400.webp", "dusk-1600.webp"])
  fs.copyFileSync("public/" + file, dir + "/public/" + file);
process.chdir(dir);
const files = new Map([
  ["Hurvyn-Setup.exe", Buffer.from("installer fixture")],
  ["Hurvyn-Portable.zip", Buffer.from("portable fixture")],
]);
for (const p of JSON.parse(fs.readFileSync("public/catalog.json")))
  for (const a of p.assets)
    files.set(a.file, fs.readFileSync("packs/" + a.file));
files.set(
  "SHA256SUMS",
  Buffer.from(
    Array.from(
      files,
      ([name, b]) => createHash("sha256").update(b).digest("hex") + "  " + name,
    ).join("\n"),
  ),
);
const repo = "test/hurvyn",
  base = "https://github.com/" + repo + "/releases/download/v1.0.0/";
process.env.RELEASE_REPO = repo;
process.env.GITHUB_EVENT_NAME = "release";
process.env.GITHUB_REF_NAME = "v1.0.0";
let mode = "ok";
global.fetch = async (url) => {
  if (mode === "offline") throw Error("offline");
  if (url.startsWith(base))
    return new Response(
      mode === "bad" && url.endsWith(".exe")
        ? "damaged"
        : files.get(url.slice(base.length)),
    );
  return Response.json({
    tag_name: "v1.0.0",
    published_at: "2026-12-29",
    assets: Array.from(files, ([name, b]) => ({
      name,
      browser_download_url: base + name,
      size: b.length,
      download_count: 32,
    })).filter((a) => mode !== "missing" || a.name !== "SHA256SUMS"),
  });
};
const run = () => import(script.href + "?" + mode);
try {
  await run();
  const read = () => JSON.parse(fs.readFileSync("public/release.json"));
  assert.equal(read().assets[0].url, base + "Hurvyn-Setup.exe");
  // Snapshot a verified, synthetic GitHub release for the browser integration test.
  for (const file of ["release.json", "catalog.json"])
    fs.copyFileSync("public/" + file, file);
  mode = "bad";
  await assert.rejects(run(), /Bad checksum/);
  mode = "missing";
  await assert.rejects(run(), /Missing SHA256SUMS/);
  mode = "offline";
  process.env.GITHUB_EVENT_NAME = "workflow_dispatch";
  await run();
  assert(read().stale);
  process.env.CI = "true";
  const uk = JSON.parse(fs.readFileSync("src/locales/uk.json"));
  const translated = uk.intro;
  mode = "translation";
  delete uk.intro;
  fs.writeFileSync("src/locales/uk.json", JSON.stringify(uk));
  await assert.rejects(run(), /Missing translation: intro/);
  uk.intro = translated;
  fs.writeFileSync("src/locales/uk.json", JSON.stringify(uk));
  mode = "license";
  const p = JSON.parse(fs.readFileSync("packs/twilight.json"));
  delete p.license;
  fs.writeFileSync("packs/twilight.json", JSON.stringify(p));
  await assert.rejects(run(), /missing license/);
  fs.mkdirSync("dist", { recursive: true });
  fs.writeFileSync("dist/.nojekyll", "");
  fs.writeFileSync("dist/404.html", '<a href="/download/">Download</a>');
  process.env.SITE_URL = "https://username.github.io/hurvyn/";
  await assert.rejects(
    import(new URL("./seo.mjs", script).href),
    /Missing Pages base/,
  );
  console.log("Release checks passed");
} finally {
  process.chdir(root);
}
