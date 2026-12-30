import fs from "node:fs";
import en from "./locales/en.json";
import uk from "./locales/uk.json";
export const locales = { en, uk: { ...en, ...uk } };
export const routes = [
  "",
  "visuals",
  "download",
  "changelog",
  "about",
  "privacy",
  "contact",
];
export const types = ["", "theme", "wallpaper", "widget-set"];
export const packs = JSON.parse(fs.readFileSync("public/catalog.json", "utf8"));
export const release = JSON.parse(
  fs.readFileSync("public/release.json", "utf8"),
);
export const changes = fs
  .readFileSync("../CHANGELOG.md", "utf8")
  .split(/^## /m)
  .slice(1)
  .map((entry) => {
    const [version, date] = entry.split("\n")[0].trim().split(" - ");
    const lines = (lang: string) =>
      entry
        .split("### " + lang)[1]
        ?.split("###")[0]
        .split(/\r?\n/)
        .filter((x) => x.startsWith("- "))
        .map((x) => x.slice(2));
    if (!lines("en")?.length || !lines("uk")?.length)
      throw Error("Incomplete changelog");
    return { version, date, en: lines("en"), uk: lines("uk") };
  });
