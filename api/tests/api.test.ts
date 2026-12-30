import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import app from "../src/index";
import { allow } from "../src/rate";
const origin = "https://username.github.io";
const repo = "owner/hurvyn";
const base = "https://github.com/" + repo + "/releases/download/v1/";
const token = "test-only-read-token";
const original = globalThis.fetch;
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0001_counters.sql", "utf8"));
const env = {
  ALLOWED_ORIGIN: origin,
  MIRROR_ORIGIN: "https://hurvyn.pages.dev",
  BUILD_VERSION: "test",
  RELEASE_REPO: repo,
  GITHUB_READ_TOKEN: token,
  TURNSTILE_SECRET: "test",
  RESEND_API_KEY: "test",
  CONTACT_TO: "to@example.invalid",
  CONTACT_FROM: "from@example.invalid",
  DB: {
    prepare(sql: string) {
      const statement = db.prepare(sql);
      return {
        bind: (value: string) => ({ run: () => statement.run(value) }),
        run: () => statement.run(),
        all: () => ({ results: statement.all() }),
      };
    },
  },
};
const cache = new Map<string, Response>();
Object.assign(globalThis, {
  caches: {
    default: {
      match: async (key: string) => cache.get(key)?.clone(),
      put: async (key: string, value: Response) => {
        cache.set(key, value);
      },
    },
  },
});
beforeEach(() => {
  cache.clear();
  globalThis.fetch = async () => {
    throw Error("offline");
  };
});
afterEach(() => {
  globalThis.fetch = original;
});
function request(path: string, body?: unknown, site = origin) {
  return app.request(
    "https://worker.example/api/v1/" + path,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Origin: site,
        "Content-Type": "application/json",
        "CF-Connecting-IP": "192.0.2.6",
      },
      body: JSON.stringify(body),
    },
    env,
  );
}
test("public repository before first app release", async () => {
  let calls = 0;
  globalThis.fetch = async (_url, opts) => {
    calls++;
    assert.equal(new Headers(opts?.headers).has("Authorization"), false);
    return new Response(null, { status: 404 });
  };
  for (let i = 0; i < 2; i++) {
    const result = await app.request("https://worker.example/api/v1/release", {}, {
      ...env, GITHUB_READ_TOKEN: undefined,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { repo, assets: [], stale: false });
  }
  assert.equal(calls, 1);
});
test("anonymous rate limits use only a verified pending Pages state", async () => {
  const pending = { repo, assets: [], stale: false };
  const query = () => app.request("https://worker.example/api/v1/release", {}, {
    ...env, GITHUB_READ_TOKEN: undefined,
  });
  let snapshot = pending;
  globalThis.fetch = async (url) => {
    if (String(url).startsWith("https://api.github.com/"))
      return new Response(null, { status: 403 });
    assert.equal(String(url), "https://owner.github.io/hurvyn/release.json");
    return Response.json(snapshot);
  };
  assert.deepEqual(await (await query()).json(), pending);
  cache.clear();
  snapshot = { ...pending, repo: "wrong/repo" };
  assert.equal((await query()).status, 503);
});
test("release cache, stale copy, no secrets", async () => {
  let calls = 0;
  const sha = "a".repeat(64);
  const files = ["Hurvyn-Setup.exe", "Hurvyn-Portable.zip"];
  globalThis.fetch = async (url, opts) => {
    calls++;
    if (String(url).startsWith("https://api.github.com/")) {
      assert.equal(
        new Headers(opts?.headers).get("Authorization"),
        "Bearer " + token,
      );
      return Response.json({
        tag_name: "v1",
        published_at: "2026-01-01",
        assets: [...files, "SHA256SUMS"].map((name) => ({
          name,
          size: 14,
          browser_download_url: base + name,
        })),
      });
    }
    assert.equal(new Headers(opts?.headers).has("Authorization"), false);
    return new Response(files.map((n) => sha + "  " + n).join("\n"));
  };
  const first = await request("release");
  assert.equal(first.headers.get("cache-control"), "public, max-age=600");
  const result = await first.json();
  assert.equal(result.assets[0].sha256, sha);
  assert(!JSON.stringify(result).includes(token));
  assert.deepEqual(await (await request("release")).json(), result);
  assert.equal(calls, 2);
  for (const [k, v] of cache)
    if (v.headers.get("Cache-Control")?.endsWith("600")) cache.delete(k);
  globalThis.fetch = async () => new Response("", { status: 503 });
  assert.deepEqual(await (await request("release")).json(), {
    ...result,
    stale: true,
  });
  cache.clear();
  assert.equal((await request("release")).status, 503);
});
test("only known packs, atomic counters and cached totals", async () => {
  const event = { packId: "twilight", kind: "pack" };
  assert.equal(
    (await request("download-events", { ...event, packId: "unknown" })).status,
    400,
  );
  assert.equal((await request("download-events", event)).status, 200);
  const result = await request("packs/counts");
  assert.equal(result.headers.get("cache-control"), "public, max-age=300");
  assert.equal((await result.json()).counts.twilight, 1);
  await request("download-events", event);
  assert.equal(
    (await (await request("packs/counts")).json()).counts.twilight,
    1,
  );
  assert.equal(db.prepare("SELECT count FROM pack_downloads").get()?.count, 2);
  for (const kind of ["app-installer", "app-zip"])
    await request("download-events", { kind, packId: null });
  assert.equal(
    db.prepare("SELECT SUM(count) AS n FROM app_downloads").get()?.n,
    2,
  );
});
test("invalid contact, failed verification, successful sending, daily count only", async () => {
  const form = {
    name: "User",
    email: "test@example.com",
    locale: "uk",
    message: "Hi",
    turnstileToken: "test",
  };
  for (const invalid of [
    { email: "bad" },
    { name: "x".repeat(101) },
    { message: "x".repeat(2001) },
    { turnstileToken: undefined },
  ]) {
    const result = await app.request(
      "https://worker.example/api/v1/contact",
      {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...invalid }),
      },
      env,
    );
    assert.equal(result.status, 400);
  }
  let mail = 0;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("siteverify"))
      return Response.json({
        success: String(options?.body).includes("response=test"),
        hostname: "username.github.io",
        action: "contact",
      });
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(JSON.parse(String(options?.body)).reply_to, form.email);
    mail++;
    return Response.json({ id: "ok" });
  };
  assert.equal(
    (await request("contact", { ...form, turnstileToken: "bad" })).status,
    403,
  );
  assert.equal((await request("contact", form)).status, 200);
  assert.equal(mail, 1);
  assert.equal(db.prepare("SELECT sent FROM contact_daily").get()?.sent, 1);
});
test("independent sliding windows and expiry", async () => {
  for (const [route, n, ttl] of [
    ["contact", 5, 3600000],
    ["download-events", 60, 60000],
  ] as const) {
    for (let i = 0; i < n; i++)
      assert(await allow(route, "limit-test", 1000 + i));
    assert.equal(await allow(route, "limit-test", 1000 + ttl - 1), false);
    assert(await allow(route, "limit-test", 1000 + ttl));
    assert(await allow(route, "another", 1000 + ttl));
  }
});
test("CORS, body limit, headers and errors", async () => {
  for (const site of [origin, env.MIRROR_ORIGIN, "http://localhost:4321"]) {
    const health = await request("health", undefined, site);
    assert.equal(health.headers.get("access-control-allow-origin"), site);
    assert.deepEqual(await health.json(), { status: "ok", version: "test" });
  }
  for (const [status, res] of [
    [403, await request("health", undefined, "https://wrong.invalid")],
    [403, await request("health", undefined, "https://other.pages.dev")],
    [404, await request("missing")],
    [413, await request("contact", "x".repeat(16385))],
  ] as const) {
    assert.equal(res.status, status);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.match(res.headers.get("content-type")!, /application\/json/);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = await res.json();
    assert.deepEqual(Object.keys(body.error).sort(), ["code", "message"]);
    if (status === 403) assert(!res.headers.has("access-control-allow-origin"));
  }
});
test("the contact route rejects the sixth attempt before contacting providers", async () => {
  for (let i = 1; i <= 6; i++) {
    const res = await app.request(
      "https://worker.example/api/v1/contact",
      {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "CF-Connecting-IP": "192.0.2.42",
        },
        body: "{}",
      },
      env,
    );
    assert.equal(res.status, i === 6 ? 429 : 400);
  }
});
