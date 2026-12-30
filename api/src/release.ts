import { appFiles, type PendingRelease, type Release } from "../../shared/api";

interface GithubAsset {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string | null;
}
interface GithubRelease {
  tag_name: string;
  published_at: string;
  assets: GithubAsset[];
}

async function github(repo: string, token?: string): Promise<Release | PendingRelease> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error("Configuration");
  const response = await fetch(
    "https://api.github.com/repos/" + repo + "/releases/latest",
    {
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "User-Agent": "Hurvyn-Worker",
        Accept: "application/vnd.github+json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    },
  );
  if (response.status === 404) return { repo, assets: [], stale: false };
  if (!response.ok) throw Error("GitHub");
  const {
    tag_name: tag,
    published_at: date,
    assets,
  } = await response.json<GithubRelease>();
  if (!/^[a-zA-Z0-9][\w.+-]*$/.test(tag) || !Number.isFinite(Date.parse(date)))
    throw Error("Release metadata");
  const root = "https://github.com/" + repo + "/releases/";
  const base = root + "download/" + encodeURIComponent(tag) + "/";
  const sums = assets.find((a) => a.name === "SHA256SUMS");
  if (
    !sums ||
    sums.browser_download_url !== base + sums.name ||
    sums.size > 262144
  )
    throw Error("Checksum file");
  // Public download host never receives the API authorization header.
  const file = await fetch(sums.browser_download_url, {
    signal: AbortSignal.timeout(6000),
  });
  if (!file.ok) throw Error("Checksums");
  const hashes = new Map<string, string>();
  for (const line of (await file.text()).trim().split(/\r?\n/)) {
    const m = line.match(/^([a-f\d]{64})\s+\*?(.+)$/i);
    if (!m || hashes.has(m[2])) throw Error("Invalid checksums");
    hashes.set(m[2], m[1].toLowerCase());
  }
  const names = [
    ...appFiles,
    ...assets
      .map((a) => a.name)
      .filter(
        (n) =>
          !appFiles.some((f) => f === n) &&
          hashes.has(n) &&
          /^[\w.-]+$/.test(n),
      ),
  ];
  return {
    repo,
    tag,
    version: tag.replace(/^v/, ""),
    date,
    notes: root + "tag/" + encodeURIComponent(tag),
    stale: false,
    assets: names.map((name) => {
      const a = assets.find((item) => item.name === name);
      const sha256 = hashes.get(name);
      if (
        !a ||
        !sha256 ||
        a.browser_download_url !== base + name ||
        !Number.isSafeInteger(a.size) ||
        a.size < 1 ||
        (a.digest && a.digest !== "sha256:" + sha256)
      )
        throw Error("Asset mismatch");
      return { file: name, size: a.size, url: a.browser_download_url, sha256 };
    }),
  };
}

// A new public repository can have visuals but no stable app release. If
// anonymous requests fail, confirm this state against the verified Pages build.
async function pendingOnPages(repo: string): Promise<PendingRelease | null> {
  if (!/^[a-zA-Z0-9-]+\/[\w-]+$/.test(repo)) return null;
  const [owner, project] = repo.toLowerCase().split("/");
  const res = await fetch(`https://${owner}.github.io/${project}/release.json`, {
    redirect: "manual",
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return null;
  const data = await res.json<Partial<Release>>();
  if (data.repo !== repo || data.tag || data.stale !== false ||
      !Array.isArray(data.assets) || data.assets.length !== 0) return null;
  return { repo, assets: [], stale: false };
}

// The short-lived cache entry can expire before an upstream outage is detected.
export async function getRelease(
  cache: Cache,
  origin: string,
  repo: string,
  token?: string,
) {
  const key = origin + "/_cache/release/" + repo;
  const hit = await cache.match(key);
  if (hit) return hit.json<Release | PendingRelease>();
  try {
    const data = await github(repo, token);
    if (!("tag" in data)) {
      const last = await cache.match(key + "/last");
      if (last) return { ...(await last.json<Release>()), stale: true };
      await cache.put(key, cached(data, 600)).catch(() => {});
      return data;
    }
    await Promise.all([
      cache.put(key, cached(data, 600)),
      cache.put(key + "/last", cached(data, 604800)),
    ]).catch(() => {});
    return data;
  } catch {
    const last = await cache.match(key + "/last");
    if (last) return { ...(await last.json<Release>()), stale: true };
    if (token) return null;
    const pending = await pendingOnPages(repo).catch(() => null);
    if (pending) await cache.put(key, cached(pending, 600)).catch(() => {});
    return pending;
  }
}
export function cached(value: unknown, seconds: number) {
  return Response.json(value, {
    headers: { "Cache-Control": "public, max-age=" + seconds },
  });
}
