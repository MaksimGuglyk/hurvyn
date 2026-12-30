import {
  appFiles,
  type PendingRelease,
  type Release,
  type DownloadEvent,
  type PackCounts,
} from "../../shared/api";
const api = document.body.dataset.api;
const lang = document.documentElement.lang;
const base = api + "/api/v1/";
const options = { credentials: "omit", referrerPolicy: "no-referrer" } as const;
const all = (selector: string) =>
  document.querySelectorAll<HTMLElement>(selector);
const fallback = (show: boolean) =>
  all("[data-fallback]").forEach((el) => (el.hidden = !show));

async function get<T>(path: string): Promise<T> {
  const response = await fetch(base + path, {
    ...options,
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error();
  return response.json();
}
function size(n: number) {
  return new Intl.NumberFormat(lang, {
    maximumFractionDigits: 2,
    style: "unit",
    unit: n >= 1e6 ? "megabyte" : "kilobyte",
  }).format(n / (n >= 1e6 ? 1e6 : 1e3));
}
async function updateRelease() {
  try {
    const data = await get<Release | PendingRelease>("release");
    if (!("tag" in data)) {
      if (data.repo !== document.body.dataset.repo || data.assets.length !== 0)
        throw Error();
      return;
    }
    if (
      !/^[\w.-]+\/[\w.-]+$/.test(data.repo) ||
      (document.body.dataset.repo &&
        data.repo !== document.body.dataset.repo) ||
      !/^[a-zA-Z0-9][\w.+-]*$/.test(data.tag) ||
      data.version !== data.tag.replace(/^v/, "") ||
      !Number.isFinite(Date.parse(data.date))
    )
      throw Error();
    const root = "https://github.com/" + data.repo + "/releases/";
    const tag = encodeURIComponent(data.tag);
    const assets = new Map(data.assets.map((a) => [a.file, a]));
    if (
      !appFiles.every((name) => assets.has(name)) ||
      data.assets.some(
        (a) =>
          !/^[-\w.]+$/.test(a.file) ||
          !Number.isSafeInteger(a.size) ||
          a.size < 1 ||
          !/^[a-f0-9]{64}$/i.test(a.sha256) ||
          a.url !== root + "download/" + tag + "/" + a.file,
      )
    )
      throw Error();
    const date = new Date(data.date).toLocaleDateString(lang, {
      dateStyle: "long",
      timeZone: "UTC",
    });
    all("[data-pending]").forEach((el) => (el.hidden = true));
    all("[data-current]").forEach((el) => (el.hidden = false));
    all(".version").forEach((el) => (el.textContent = "v" + data.version));
    all("[data-date]").forEach((el) => (el.textContent = date));
    document
      .querySelectorAll<HTMLAnchorElement>("[data-notes]")
      .forEach((el) => (el.href = root + "tag/" + tag));
    document
      .querySelectorAll<HTMLAnchorElement>("a[data-file]")
      .forEach((el) => {
        const a = assets.get(el.dataset.file!);
        if (!a) return;
        // A pack URL may move to another tag, but never silently change its manifest hash.
        if (
          el.dataset.pack &&
          a.sha256 !==
            el
              .closest("[data-meta]")
              ?.querySelector(".copy")
              ?.getAttribute("data-hash")
        )
          return;
        el.href = a.url;
        el.download = "";
      });
    all("[data-meta]").forEach((el) => {
      const a = assets.get(el.dataset.meta!);
      const copy = el.querySelector<HTMLElement>(".copy")!;
      if (
        !a ||
        (el.querySelector("[data-pack]") && copy.dataset.hash !== a.sha256)
      )
        return;
      el.hidden = false;
      el.querySelector("[data-size]")!.textContent = size(a.size);
      el.querySelector("[data-sha]")!.textContent = a.sha256;
      copy.dataset.hash = a.sha256;
    });
    fallback(data.stale);
  } catch {
    fallback(true);
  }
}
export async function updateCounts(accepted: boolean) {
  if (!api || !document.querySelector("#catalog")) return;
  if (!accepted) {
    fallback(false);
    return;
  }
  try {
    const { counts } = await get<PackCounts>("packs/counts");
    if (!consented()) return;
    const cards = [...all(".pack")];
    if (
      cards.some(
        (el) =>
          !Number.isSafeInteger(counts[el.dataset.pack!]) ||
          counts[el.dataset.pack!] < 0,
      )
    )
      throw Error();
    for (const el of cards) {
      el.dataset.count = String(counts[el.dataset.pack!]);
      el.querySelector(".count span")!.textContent = el.dataset.count;
    }
    if (document.querySelector<HTMLSelectElement>("#sort")?.value === "popular")
      document.querySelector("#sort")!.dispatchEvent(new Event("change"));
    fallback(false);
  } catch {
    if (consented()) fallback(true);
  }
}
function consented() {
  try {
    return localStorage.getItem("counts") === "yes";
  } catch {
    return false;
  }
}
if (api) {
  if (document.querySelector("[data-file]")) void updateRelease();
  document.addEventListener("click", (e) => {
    const link = (e.target as Element).closest<HTMLAnchorElement>(
      "a[download][data-file]",
    );
    if (
      !link ||
      !consented() ||
      localStorage.getItem("downloadEvents") !== "yes" ||
      e.defaultPrevented ||
      !link.href.startsWith("https://github.com/")
    )
      return;
    const event: DownloadEvent = link.dataset.pack
      ? { kind: "pack", packId: link.dataset.pack }
      : {
          kind: link.dataset.file === appFiles[0] ? "app-installer" : "app-zip",
          packId: null,
        };
    void fetch(base + "download-events", {
      ...options,
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    }).catch(() => {});
  });
}
