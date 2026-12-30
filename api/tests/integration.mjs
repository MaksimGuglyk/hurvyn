import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
mkdirSync(".wrangler", { recursive: true });
const state = mkdtempSync(".wrangler/test-");
const worker = "node_modules/wrangler/wrangler-dist/cli.js";
const options = {
  env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
  windowsHide: true,
};
const local = ["--local", "--persist-to", state];
execFileSync(
  process.execPath,
  [worker, "d1", "migrations", "apply", "DB", ...local],
  { ...options, stdio: "inherit" },
);
const port = 8976;
const child = spawn(
  process.execPath,
  [worker, "dev", "--ip", "127.0.0.1", "--port", String(port), ...local],
  { ...options, stdio: "inherit" },
);
const base = "http://127.0.0.1:" + port + "/api/v1/";
try {
  let ready = false;
  for (let i = 0; i < 80 && child.exitCode === null; i++) {
    await wait(500);
    try {
      if ((await fetch(base + "health")).status === 200) {
        ready = true;
        break;
      }
    } catch {}
  }
  assert(ready, "Wrangler failed to start");
  const res = await fetch(base + "download-events", {
    method: "POST",
    headers: {
      Origin: "http://localhost:4321",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ kind: "pack", packId: "twilight" }),
  });
  assert.equal(res.status, 200, await res.text());
  const counts = await (await fetch(base + "packs/counts")).json();
  assert.equal(counts.counts.twilight, 1);
  console.log("Local D1 counter passed");
} finally {
  child.kill("SIGTERM");
}
