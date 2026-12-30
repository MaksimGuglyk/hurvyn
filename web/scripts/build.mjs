import fs from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import sharp from "sharp";
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, data) =>
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const repo = process.env.RELEASE_REPO;
const tagRequired =
  process.env.RELEASE_TAG ||
  (process.env.GITHUB_EVENT_NAME === "release"
    ? process.env.GITHUB_REF_NAME
    : undefined);
const strict = !!tagRequired;
if (strict && !repo) throw Error("Expected RELEASE_REPO");
const cache = ".cache/release.json";
fs.mkdirSync(".cache", { recursive: true });
const en = read("src/locales/en.json"),
  uk = read("src/locales/uk.json");
for (const key of Object.keys(en)) {
  if (
    !uk[key] ||
    (Array.isArray(en[key]) &&
      (!Array.isArray(uk[key]) ||
        en[key].length !== uk[key].length ||
        uk[key].some((item) => !item?.trim())))
  ) {
    if (process.env.CI) throw Error("Missing translation: " + key);
    console.warn("English fallback:", key);
  }
}
if (process.env.CI) {
  for (const [key, value] of Object.entries(en)) {
    const rows = Array.isArray(value) ? value : [value];
    const translated = Array.isArray(uk[key]) ? uk[key] : [uk[key]];
    assert.equal(rows.length, translated.length, key);
    rows.forEach((line, i) => {
      assert(
        typeof translated[i] === "string" && translated[i].trim(),
        "Missing Ukrainian: " + key,
      );
      if (!["Dynamic Island"].includes(line))
        assert.notEqual(
          line.trim(),
          translated[i].trim(),
          "English fallback: " + key,
        );
    });
  }
}
const packs = fs
  .readdirSync("packs")
  .filter((n) => n.endsWith(".json"))
  .map((n) => read("packs/" + n));
const names = new Set();
for (const p of packs) {
  assert(
    p.license?.trim() &&
      p.name &&
      p.author &&
      p.minimum &&
      p.version &&
      p.description &&
      p.tags.length &&
      p.previews.length &&
      p.assets.length &&
      /^[a-z0-9-]+$/.test(p.id),
    "Invalid pack or missing license",
  );
  assert(
    ["theme", "wallpaper", "widget-set"].includes(p.type) && !names.has(p.id),
  );
  names.add(p.id);
  if (process.env.CI) {
    assert(
      p.uk?.name?.trim() &&
        p.uk?.description?.trim() &&
        p.uk.description.trim() !== p.description.trim(),
      "Missing Ukrainian pack: " + p.id,
    );
  }
  for (const img of p.previews) assert(fs.existsSync("public/" + img));
  const widths = [];
  for (const a of p.assets) {
    assert(
      /^[\w.-]+$/.test(a.file) &&
        a.url === "https://github.com/{repo}/releases/download/{tag}/" + a.file,
    );
    const bytes = fs.readFileSync("packs/" + a.file);
    assert(
      hash(bytes) === a.sha256 && bytes.length === a.size,
      "Pack mismatch: " + a.file,
    );
    if (p.type === "wallpaper") {
      const { format, width, height } = await sharp(bytes).metadata();
      assert(
        ["webp", "jpeg"].includes(format) &&
          height === (width * 9) / 16 &&
          a.size <= 15000000,
      );
      widths.push(width);
    } else if (p.type === "theme") {
      assert(a.file.endsWith(".hvtheme"));
      p.tokens = JSON.parse(bytes);
      assert(
        Object.values(p.tokens.colors).every((c) => /^#[0-9a-f]{6}$/i.test(c)),
      );
    } else
      assert(
        a.file.endsWith(".hvwidgets") &&
          a.size <= 20000000 &&
          JSON.parse(bytes),
      );
  }
  if (p.type === "wallpaper")
    assert(
      widths.includes(3840) &&
        widths.includes(1920) &&
        (await sharp("public/" + p.previews[0]).metadata()).width === 400,
    );
}
async function request(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(90000),
    headers:
      process.env.GH_TOKEN && url.startsWith("https://api.github.com/")
        ? { Authorization: "Bearer " + process.env.GH_TOKEN }
        : {},
  });
  if (!res.ok)
    throw Object.assign(Error("GitHub " + res.status), { status: res.status });
  return res;
}
let release = { assets: [], stale: false },
  data;
if (repo) {
  assert(/^[\w.-]+\/[\w.-]+$/.test(repo));
  try {
    data = await (
      await request("https://api.github.com/repos/" + repo + "/releases/latest")
    ).json();
  } catch (error) {
    if (strict) throw error;
    if (error.status === 404 && !fs.existsSync(cache)) {
      release = { repo, assets: [], stale: false };
    } else {
      if (!fs.existsSync(cache)) throw error;
      release = { ...read(cache), stale: true };
      assert.equal(release.repo, repo);
    }
  }
}
if (data) {
  const tag = data.tag_name;
  if (strict) assert.equal(tag, tagRequired);
  const assets = data.assets;
  const sums = assets.find((a) => a.name === "SHA256SUMS");
  assert(sums, "Missing SHA256SUMS");
  const base =
    "https://github.com/" +
    repo +
    "/releases/download/" +
    encodeURIComponent(tag) +
    "/";
  assert.equal(sums.browser_download_url, base + sums.name);
  const checks = new Map(
    (await (await request(sums.browser_download_url)).text())
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const match = line.match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
        assert(match, "Invalid SHA256SUMS");
        return [match[2], match[1].toLowerCase()];
      }),
  );
  release = {
    repo,
    tag,
    version: tag.replace(/^v/, ""),
    date: data.published_at,
    notes: data.html_url,
    assets: [],
    stale: false,
  };
  for (const file of [
    "Hurvyn-Setup.exe",
    "Hurvyn-Portable.zip",
    ...packs.flatMap((p) => p.assets.map((a) => a.file)),
  ]) {
    const asset = assets.find((a) => a.name === file);
    assert(
      asset && asset.browser_download_url === base + file && checks.has(file),
      "Missing asset/checksum: " + file,
    );
    const digest = createHash("sha256");
    let size = 0;
    for await (const chunk of (await request(asset.browser_download_url))
      .body) {
      digest.update(chunk);
      size += chunk.length;
    }
    const sha256 = digest.digest("hex");
    assert(
      sha256 === checks.get(file) && size === asset.size,
      "Bad checksum: " + file,
    );
    release.assets.push({
      file,
      size,
      sha256,
      url: asset.browser_download_url,
      count: asset.download_count,
    });
  }
}
for (const p of packs) {
  p.count = 0;
  for (const a of p.assets) {
    if (repo) {
      if (!release.assets.length) {
        a.url = "";
        // A visuals prerelease can ship before the first Windows release.
        const tag = process.env.VISUALS_TAG;
        if (tag) {
          assert(/^[\w.-]+$/.test(tag));
          const url = `https://github.com/${repo}/releases/download/${tag}/${a.file}`;
          const bytes = Buffer.from(await (await request(url)).arrayBuffer());
          assert(bytes.length === a.size && hash(bytes) === a.sha256,
            "Unverified visuals asset: " + a.file);
          a.url = url;
        }
        continue;
      }
      const remote = release.assets.find((r) => r.file === a.file);
      assert(
        remote?.sha256 === a.sha256 && remote.size === a.size,
        "Manifest mismatch: " + a.file,
      );
      a.url = remote.url;
      p.count += remote.count;
    } else {
      fs.mkdirSync("public/examples", { recursive: true });
      fs.copyFileSync("packs/" + a.file, "public/examples/" + a.file);
      a.url = "examples/" + a.file;
    }
  }
}
if (data) write(cache, release);
write("public/release.json", release);
write(
  "public/catalog.json",
  packs.sort((a, b) => b.date.localeCompare(a.date)),
);
