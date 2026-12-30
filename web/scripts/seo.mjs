import fs from "node:fs";
import { parse } from "parse5";
import { url } from "./site.mjs";
import assert from "node:assert/strict";
const pages = fs
  .readdirSync("dist", { recursive: true })
  .filter((f) => f.endsWith(".html"));
const urls = [];
const notFound = "dist/404.html";
fs.writeFileSync(
  notFound,
  fs
    .readFileSync(notFound, "utf8")
    .replaceAll('href="/hurvyn/', 'href="' + url.pathname),
);
assert(fs.existsSync("dist/.nojekyll"));
function check(raw, from) {
  if (!raw || raw.startsWith("#")) return;
  const target = new URL(raw, from);
  if (target.origin !== url.origin) return;
  assert(
    target.pathname.startsWith(url.pathname),
    "Missing Pages base: " + raw + " in " + from,
  );
  const file =
    "dist/" + decodeURIComponent(target.pathname.slice(url.pathname.length));
  assert(
    fs.existsSync(file.endsWith("/") ? file + "index.html" : file),
    "Missing internal asset: " + file + " from " + from,
  );
}
function css(text, from) {
  for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g))
    check(m[1], from);
}
function walk(node, from) {
  const attrs = Object.fromEntries(
    (node.attrs || []).map((a) => [a.name, a.value]),
  );
  for (const name of ["src", "href", "poster", "data-src", "action"])
    check(attrs[name], from);
  if (attrs.property === "og:image") check(attrs.content, from);
  if (attrs.srcset)
    for (const item of attrs.srcset.split(","))
      check(item.trim().split(/\s/)[0], from);
  if (attrs.style) css(attrs.style, from);
  if (attrs.rel === "canonical") {
    assert.equal(attrs.href, from.href);
    urls.push(from.href);
  }
  if (node.content) walk(node.content, from);
  for (const child of node.childNodes || []) walk(child, from);
}
for (const file of pages) {
  const from = new URL(
    file.replaceAll("\\", "/").replace(/index\.html$/, ""),
    url,
  );
  const text = fs.readFileSync("dist/" + file, "utf8");
  walk(parse(text), from);
  if (file.endsWith("index.html")) {
    const lang = from.pathname.slice(url.pathname.length).startsWith("uk/")
      ? "uk"
      : "en";
    assert(text.includes('<html lang="' + lang + '"'));
    if (!from.pathname.endsWith("/contact/"))
      assert(!text.includes("challenges.cloudflare.com"));
  }
}
for (const f of fs.readdirSync("dist/_astro").filter((f) => f.endsWith(".css")))
  css(fs.readFileSync("dist/_astro/" + f, "utf8"), new URL("_astro/" + f, url));
assert.equal(urls.length, pages.length - 1);
for (const item of urls) {
  const path = item.slice(url.href.length);
  if (!path.startsWith("uk/"))
    assert(
      urls.includes(url.href + "uk/" + path),
      "Missing Ukrainian route " + path,
    );
}
fs.writeFileSync(
  "dist/sitemap.xml",
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map((u) => "<url><loc>" + u + "</loc></url>").join("") +
    "</urlset>",
);
fs.writeFileSync(
  "dist/robots.txt",
  "User-agent: *\nAllow: /\nSitemap: " +
    new URL("sitemap.xml", url).href +
    "\n",
);
console.log("Checked " + urls.length + " pages at " + url.pathname);
