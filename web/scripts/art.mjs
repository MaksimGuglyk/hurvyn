import sharp from "sharp";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
for (const dir of ["public", "packs", "src/pages", "src/locales"])
  fs.mkdirSync(dir, { recursive: true });
for (const name of ["hurvyn-logo.svg", "hurvyn.ico", "preview/hurvyn-logo.png"])
  fs.copyFileSync("../assets/brand/" + name, "public/" + name.split("/").pop());
let seed = 44;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp = (x) => Math.max(0, Math.min(1, x)),
  mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t));
function render(w, h, fn) {
  const data = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const c = fn((i % w) / w, Math.floor(i / w) / h),
      grain = (rand() - 0.5) * 6;
    for (let j = 0; j < 3; j++)
      data[i * 3 + j] = Math.round(255 * clamp((c[j] + grain) / 255));
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } });
}
const { sin, pow, exp, abs } = Math;
const sky = render(2400, 1200, (x, y) => {
  const side = abs(x - 0.5) * 2,
    amp = pow(side, 1.5);
  const color = mix([130, 53, 255], [255, 140, 39], (x - 0.28) * 2);
  let v = 0;
  for (let k = 0; k < 4; k++) {
    const line =
      0.81 -
      amp * (0.23 + 0.1 * k) +
      0.107 * sin(x * 9 + k * 0.68 + 1.4) +
      0.035 * k;
    const d = y - line;
    v +=
      (0.45 * exp(-abs(d) * 13) +
        0.65 * exp(-abs(d) * 110) +
        0.07 * exp(-abs(d) * 30) * sin(1300 * d)) *
      (k === 1 ? 1 : 0.5);
  }
  v = (v + 0.51 * exp(-((y - 0.68) ** 2) * 10)) * amp;
  let star = rand() > 0.99938 ? rand() * 160 : 0;
  return color.map((c) => v * c + star);
});
await sky.webp({ quality: 90 }).toFile("public/glow.webp");
await sharp("public/glow.webp")
  .resize(720, 980, { fit: "fill" })
  .webp({ quality: 88 })
  .toFile("public/glow-small.webp");
const values = Array.from({ length: 8192 }, rand);
function noise(x) {
  let i = Math.floor(x);
  return values[i & 8191] * (1 - x + i) + values[(i + 1) & 8191] * (x - i);
}
function ridge(x) {
  let s = 0;
  for (let k = 1; k < 2048; k *= 2) s += (noise(x * k) - 0.5) / pow(k, 0.76);
  return s;
}
const hills = Array.from({ length: 8 }, (_, k) =>
  Array.from({ length: 3840 }, (_, i) => {
    const x = i / 3840;
    return (
      0.59 +
      0.066 * k -
      0.38 * abs(x - 0.54) * 1.5 +
      0.088 * sin(9 * x + 2.3 * k) +
      0.105 * ridge(x * 9 + 129 * k)
    );
  }),
);
const wall = render(3840, 2160, (x, y) => {
  let glow = exp(-4 * (x - 0.7) ** 2 - 6 * (y - 0.49) ** 2);
  let c = mix(
    mix([65, 47, 147], [245, 154, 209], y * 2),
    [255, 211, 153],
    glow * 1.1,
  );
  let cloud = ridge(x * 3 + y * 15) + ridge(x * 2 - y * 27) * 0.45;
  c = c.map((v) => v + cloud * 15 + (rand() > 0.9996 && y < 0.25 ? 46 : 0));
  for (let k = 7; k >= 0; k--) {
    const d = y - hills[k][Math.floor(x * 3840)];
    if (d < 0) continue;
    const t = k / 7,
      haze = exp(-((x - 0.68) ** 2) * 9) * pow(1 - t, 2);
    c = mix(
      mix([166, 112, 198], [20, 15, 59], pow(t, 0.67)),
      [255, 168, 141],
      haze,
    );
    const z = x + (x < 0.52 ? 0.48 : -0.48) * y;
    const f = ridge(z * 37 + 13 * k + y * 1.3) + 0.36 * ridge(z * 104 - y * 4);
    const light = (f + 0.32) * exp(-d * 10) * (1 - 0.76 * t);
    c = c.map(
      (v, i) =>
        v +
        light * [75, 57, 56][i] +
        18 * exp(-((d - 0.14) ** 2) * 100) * (1 - t),
    );
    break;
  }
  return c;
});
for (const w of [3840, 1920, 1600, 800, 400]) {
  const file = w > 1600 ? "packs/dusk-" + w : "public/dusk-" + w;
  await wall
    .clone()
    .resize(w)
    .webp({ quality: 91 })
    .toFile(file + ".webp");
  if (w <= 1600)
    await wall
      .clone()
      .resize(w)
      .jpeg({ quality: 88 })
      .toFile(file + ".jpg");
}
await wall
  .clone()
  .resize(1200, 630)
  .composite([
    {
      input: await sharp("public/hurvyn-logo.png").resize(240).png().toBuffer(),
    },
  ])
  .png()
  .toFile("public/social.png");
execFileSync("node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe", [
  "-loglevel",
  "error",
  "-y",
  "-i",
  "public/dusk-1600.jpg",
  "-vf",
  "zoompan=z='1.025-0.025*cos(on*PI/120)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=240:s=1280x720:fps=24",
  "-an",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-crf",
  "20",
  "-movflags",
  "+faststart",
  "public/desktop.mp4",
]);
