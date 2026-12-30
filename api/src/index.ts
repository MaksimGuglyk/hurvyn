import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type {
  Accepted,
  ApiError,
  Contact,
  DownloadEvent,
  Health,
  PackCounts,
} from "../../shared/api";
import ids from "./catalog.json";
import { cached, getRelease } from "./release";
import { allow } from "./rate";

export interface Bindings {
  DB: D1Database;
  ALLOWED_ORIGIN: string;
  MIRROR_ORIGIN?: string;
  CONTACT_TO: string;
  CONTACT_FROM: string;
  RELEASE_REPO: string;
  BUILD_VERSION: string;
  GITHUB_READ_TOKEN?: string;
  TURNSTILE_SECRET: string;
  RESEND_API_KEY: string;
}
type Env = { Bindings: Bindings };
const app = new Hono<Env>();
const fail = (
  c: Context<Env>,
  status: 400 | 403 | 404 | 413 | 415 | 429 | 500 | 502 | 503,
  code: string,
  message: string,
) =>
  c.json({ error: { code, message } } satisfies ApiError, status, {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });

app.onError((_, c) =>
  fail(c, 500, "internal_error", "Unable to complete request."),
);
app.notFound((c) => fail(c, 404, "not_found", "Unknown endpoint."));
app.use("*", async (c, next) => {
  const origin = c.req.header("Origin");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Cache-Control", "no-store");
  c.header("Vary", "Origin");
  if (origin !== undefined) {
    if (
      !origin ||
      (origin !== c.env.ALLOWED_ORIGIN &&
        origin !== c.env.MIRROR_ORIGIN &&
        origin !== "http://localhost:4321")
    )
      return fail(c, 403, "origin_denied", "Origin not allowed.");
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type");
  } else if (c.req.method === "POST")
    return fail(c, 403, "origin_denied", "Origin required.");
  if (c.req.method === "OPTIONS") return c.json({ ok: true });
  await next();
});
app.use(
  "*",
  bodyLimit({
    maxSize: 16384,
    onError: (c) => fail(c, 413, "too_large", "Body exceeds 16 KiB."),
  }),
);
app.use("/api/v1/*", async (c, next) => {
  if (c.req.method === "POST") {
    const route = c.req.path.split("/").pop();
    if (route === "contact" || route === "download-events") {
      if (!(await allow(route, c.req.header("CF-Connecting-IP") ?? "local")))
        return fail(c, 429, "rate_limited", "Try again later.");
      if (
        c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return fail(c, 415, "invalid_type", "Expected application/json.");
    }
  }
  await next();
});
const v1 = app.basePath("/api/v1");
v1.get("/health", (c) =>
  c.json({ status: "ok", version: c.env.BUILD_VERSION } satisfies Health),
);
v1.get("/release", async (c) => {
  const release = await getRelease(
    caches.default,
    new URL(c.req.url).origin,
    c.env.RELEASE_REPO,
    c.env.GITHUB_READ_TOKEN,
  );
  if (!release) return fail(c, 503, "unavailable", "Release unavailable.");
  if (!release.stale) c.header("Cache-Control", "public, max-age=600");
  return c.json(release);
});
v1.get("/packs/counts", async (c) => {
  const key = new URL(c.req.url).origin + "/_cache/counts/" + ids.join(",");
  const hit = await caches.default.match(key);
  let result: PackCounts;
  if (hit) result = await hit.json<PackCounts>();
  else {
    const rows = await c.env.DB.prepare(
      "SELECT pack_id,count FROM pack_downloads",
    ).all<{ pack_id: string; count: number }>();
    const counts = new Map(rows.results.map((row) => [row.pack_id, row.count]));
    result = {
      counts: Object.fromEntries(ids.map((id) => [id, counts.get(id) ?? 0])),
    };
    await caches.default.put(key, cached(result, 300)).catch(() => {});
  }
  c.header("Cache-Control", "public, max-age=300");
  return c.json(result);
});
v1.post("/download-events", async (c) => {
  const data = await c.req.json<DownloadEvent>().catch(() => null);
  if (data?.kind === "pack" && ids.includes(data.packId)) {
    await c.env.DB.prepare(
      `INSERT INTO pack_downloads(pack_id,count,updated_at) VALUES (?,1,CURRENT_TIMESTAMP)
   ON CONFLICT(pack_id) DO UPDATE SET count=count+1,updated_at=CURRENT_TIMESTAMP`,
    )
      .bind(data.packId)
      .run();
  } else if (
    (data?.kind === "app-installer" || data?.kind === "app-zip") &&
    data.packId === null
  ) {
    await c.env.DB.prepare(
      `INSERT INTO app_downloads(kind,count,updated_at) VALUES (?,1,CURRENT_TIMESTAMP)
   ON CONFLICT(kind) DO UPDATE SET count=count+1,updated_at=CURRENT_TIMESTAMP`,
    )
      .bind(data.kind)
      .run();
  } else return fail(c, 400, "invalid_event", "Invalid kind or packId.");
  return c.json({ ok: true } satisfies Accepted);
});

function valid(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Array.from(value).length <= max
  );
}
v1.post("/contact", async (c) => {
  const form = await c.req.json<Contact>().catch(() => null);
  if (
    !form ||
    !valid(form.name, 100) ||
    !valid(form.message, 2000) ||
    !valid(form.email, 254) ||
    !/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(form.email) ||
    !valid(form.turnstileToken, 2048) ||
    !["en", "uk"].includes(form.locale)
  ) {
    return fail(c, 400, "invalid_contact", "Invalid contact fields.");
  }
  const env = c.env;
  if (
    !env.TURNSTILE_SECRET ||
    !env.RESEND_API_KEY ||
    !env.CONTACT_TO ||
    !env.CONTACT_FROM
  )
    return fail(c, 503, "unavailable", "Contact unavailable.");
  try {
    const check = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET,
          response: form.turnstileToken,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!check.ok) throw Error();
    const verified = await check.json<{
      success: boolean;
      hostname: string;
      action: string;
    }>();
    if (
      verified.success !== true ||
      verified.hostname !== new URL(c.req.header("Origin")!).hostname ||
      verified.action !== "contact"
    )
      return fail(c, 403, "verification_failed", "Verification failed.");
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: env.CONTACT_FROM,
        to: [env.CONTACT_TO],
        reply_to: form.email,
        subject: "Hurvyn [" + form.locale + "]",
        text: form.name.trim() + "\n\n" + form.message.trim(),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!sent.ok) throw Error();
  } catch {
    return fail(c, 502, "provider_error", "Contact provider unavailable.");
  }
  await env.DB.prepare(
    `INSERT INTO contact_daily(day,sent) VALUES (date('now'),1)
 ON CONFLICT(day) DO UPDATE SET sent=sent+1`,
  ).run();
  return c.json({ ok: true } satisfies Accepted);
});
export default app;
