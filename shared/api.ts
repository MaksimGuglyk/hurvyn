export type Asset = { file: string; size: number; sha256: string; url: string };
export type PendingRelease = { repo: string; assets: []; stale: false };
export type Release = {
  repo: string;
  tag: string;
  version: string;
  date: string;
  notes: string;
  assets: Asset[];
  stale: boolean;
};
export type PackCounts = { counts: Record<string, number> };
export type DownloadEvent =
  | { kind: "pack"; packId: string }
  | { kind: "app-installer" | "app-zip"; packId: null };
export type Contact = {
  name: string;
  email: string;
  message: string;
  turnstileToken: string;
  locale: "en" | "uk";
};
export type ApiError = { error: { code: string; message: string } };
export type Health = { status: "ok"; version: string };
export type Accepted = { ok: true };
export const appFiles = ["Hurvyn-Setup.exe", "Hurvyn-Portable.zip"] as const;
