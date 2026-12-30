import { preview } from "astro";
import lighthouse from "lighthouse";
import { chromium } from "playwright";
import fs from "node:fs";
const server = await preview({ server: { host: "127.0.0.1", port: 4390 } });
const port = 9467;
const chrome = await chromium.launchPersistentContext("", {
  channel: "chrome",
  headless: true,
  args: ["--remote-debugging-port=" + port],
});
try {
  for (const route of process.argv.slice(2).length
    ? process.argv.slice(2)
    : ["/", "/download/", "/uk/", "/uk/download/"]) {
    const { lhr } = await lighthouse(
      "http://127.0.0.1:" +
        server.port +
        new URL(process.env.SITE_URL || "https://username.github.io/hurvyn/")
          .pathname +
        route.slice(1),
      {
        port,
        logLevel: "error",
        onlyCategories: [
          "performance",
          "accessibility",
          "best-practices",
          "seo",
        ],
      },
    );
    fs.writeFileSync(
      ".cache/audit" + route.replaceAll("/", "-") + ".json",
      JSON.stringify(lhr),
    );
    console.log(
      route,
      Object.values(lhr.categories).map((c) => c.score),
      Object.values(lhr.categories).flatMap((c) =>
        c.auditRefs
          .filter(
            (a) =>
              a.weight &&
              lhr.audits[a.id].score !== null &&
              lhr.audits[a.id].score < 0.95,
          )
          .map((a) => [a.id, lhr.audits[a.id].displayValue]),
      ),
    );
  }
} finally {
  await server.stop();
  await chrome.close();
}
