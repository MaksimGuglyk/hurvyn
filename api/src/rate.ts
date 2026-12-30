// Isolate-local window. Never send the IP or its hash to D1 or upstream services.
const windows = new Map<string, number[]>();
let salt: string | undefined;
let sweepAt = 0;
export async function allow(
  route: "contact" | "download-events",
  ip: string,
  now = Date.now(),
) {
  salt ??= crypto.randomUUID();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(salt + "|" + ip),
  );
  const key = route + ":" + Array.from(new Uint8Array(digest)).join(".");
  const duration = route === "contact" ? 3600000 : 60000;
  if (now >= sweepAt) {
    for (const [id, times] of windows) {
      const cutoff = now - (id.startsWith("contact:") ? 3600000 : 60000);
      if (times[times.length - 1] <= cutoff) windows.delete(id);
    }
    sweepAt = now + 60000;
  }
  const recent = (windows.get(key) ?? []).filter(
    (time) => time > now - duration,
  );
  if (
    recent.length >= (route === "contact" ? 5 : 60) ||
    (!windows.has(key) && windows.size >= 20000)
  )
    return false;
  recent.push(now);
  windows.set(key, recent);
  return true;
}
