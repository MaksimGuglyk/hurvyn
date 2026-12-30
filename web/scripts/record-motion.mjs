// Record Chrome's rendered frames with CDP. The pointer is drawn in this capture only.
import { chromium } from "playwright";
import { preview } from "astro";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const server = await preview({ server: { host: "127.0.0.1", port: 4393 } });
const browser = await chromium.launch({ channel: "chrome" });
const dir = ".cache/motion-frames";
fs.mkdirSync(dir, { recursive: true });
const frames = [];
const width = 1280,
  height = 800;
try {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: "dark",
    locale: "uk-UA",
    reducedMotion: "no-preference",
  });
  const dev = await page.context().newCDPSession(page);
  const wait = (n) => page.waitForTimeout(n);
  await page.addInitScript(() => {
    const cursor = document.createElement("div");
    cursor.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483647;top:0;left:0;filter:drop-shadow(0 1px 2px #0007)";
    cursor.innerHTML =
      '<svg width="18" height="24"><path fill="white" stroke="#181527" stroke-width="1.3" d="M1 1L16 15L9 15L13 22L9 23L6 16L1 20Z"/></svg>';
    addEventListener("mousemove", (e) => {
      if (!cursor.isConnected) document.body.append(cursor);
      cursor.style.transform =
        "translate(" + e.clientX + "px," + e.clientY + "px)";
    });
  });
  const url =
    "http://127.0.0.1:" +
    server.port +
    new URL(process.env.SITE_URL || "https://username.github.io/hurvyn/")
      .pathname +
    "uk/";
  await page.goto(url);
  await wait(700);
  let capturing = false;
  dev.on("Page.screencastFrame", (e) => {
    dev
      .send("Page.screencastFrameAck", { sessionId: e.sessionId })
      .catch(() => {});
    if (!capturing) return;
    const file = "frame-" + frames.length + ".jpg";
    fs.writeFileSync(dir + "/" + file, Buffer.from(e.data, "base64"));
    frames.push({ file, t: e.metadata.timestamp });
  });
  await page.goto("about:blank");
  await page.evaluate(() => (document.body.style.background = "#090910"));
  await dev.send("Page.startScreencast", {
    format: "jpeg",
    quality: 94,
    maxWidth: width,
    maxHeight: height,
    everyNthFrame: 1,
  });
  await wait(100);
  capturing = true;
  await page.goto(url);
  await wait(1450);
  const move = async (selector, rx = 0.5, ry = 0.5, steps = 20) => {
    const r = await page.locator(selector).first().boundingBox();
    await page.mouse.move(r.x + r.width * rx, r.y + r.height * ry, { steps });
  };
  await page.evaluate(() =>
    document
      .querySelector(".features")
      .scrollIntoView({ behavior: "smooth", block: "start" }),
  );
  await wait(1150);
  await move(".features article", 0.15, 0.34);
  await move(".features article", 0.9, 0.64, 42);
  await move(".features article:nth-child(2)", 0.8, 0.4, 40);
  await wait(350);
  await move("nav a:nth-child(2)");
  await page.mouse.down();
  await wait(100);
  await page.mouse.up();
  await page.waitForURL("**/uk/visuals/");
  await wait(700);
  await move("#type");
  await page.focus("#type");
  await page.keyboard.press("ArrowDown");
  await wait(950);
  await page.keyboard.press("ArrowDown");
  await wait(1000);
  await page.keyboard.press("Home");
  await wait(600);
  await move("#motion", 0.5, 0.5, 32);
  await wait(450);
  await page.mouse.down();
  await wait(100);
  await page.mouse.up();
  await page.waitForSelector("html[data-motion=reduce]");
  await wait(650);
  await move("#type");
  await page.focus("#type");
  await page.keyboard.press("ArrowDown");
  await wait(800);
  await move(".brand", 0.5, 0.5, 26);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForURL("**/uk/");
  await wait(800);
  await move(".actions a", 0.52, 0.5);
  await wait(850);
  await dev.send("Page.stopScreencast");
} finally {
  await browser.close();
  await server.stop();
}
if (frames.length < 30) throw Error("Capture too short");
const manifest = frames
  .map(
    ({ file, t }, i) =>
      "file '" +
      file +
      "'\nduration " +
      (frames[i + 1] ? Math.max(0.001, frames[i + 1].t - t) : 1),
  )
  .join("\n");
fs.writeFileSync(
  dir + "/frames.txt",
  manifest + "\nfile '" + frames.at(-1).file + "'\n",
);
const ffmpeg =
  process.env.FFMPEG ||
  (process.platform === "win32"
    ? "node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe"
    : "ffmpeg");
execFileSync(ffmpeg, [
  "-hide_banner",
  "-loglevel",
  "error",
  "-y",
  "-f",
  "concat",
  "-safe",
  "0",
  "-i",
  dir + "/frames.txt",
  "-vf",
  "fps=30",
  "-an",
  "-c:v",
  "libx264",
  "-crf",
  "17",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  "hurvyn-motion.mp4",
]);
console.log(frames.length, "frames captured");
