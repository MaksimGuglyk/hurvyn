import fs from "node:fs";
import { createHash } from "node:crypto";
for (const [id, type, name, uk, description, translation, tags, files] of [
  [
    "twilight",
    "theme",
    "Twilight",
    "Сутінки",
    "Violet glass, warm highlights and soft corners for the island.",
    "Фіолетове скло, теплі акценти та заокруглені кути острівця.",
    ["violet", "dark", "фіолетовий", "темна"],
    ["twilight.hvtheme"],
  ],
  [
    "dusk-ridge",
    "wallpaper",
    "Dusk Ridge",
    "Вечірні гори",
    "Layers of purple peaks under a peach sky in 4K and 1080p.",
    "Фіолетові гори під персиковим небом у 4K та 1080p.",
    ["sunset", "mountains", "захід", "гори"],
    ["dusk-3840.webp", "dusk-1920.webp"],
  ],
]) {
  const assets = files.map((file) => {
    const data = fs.readFileSync("packs/" + file);
    return {
      file,
      size: data.length,
      sha256: createHash("sha256").update(data).digest("hex"),
      url: "https://github.com/{repo}/releases/download/{tag}/" + file,
    };
  });
  fs.writeFileSync(
    "packs/" + id + ".json",
    JSON.stringify(
      {
        id,
        type,
        name,
        description,
        uk: { name: uk, description: translation },
        tags,
        author: "Hurvyn",
        version: "1.0.0",
        minimum: "1.0.0",
        license: "CC0 1.0",
        date: type === "theme" ? "2026-12-29" : "2026-12-28",
        previews: ["dusk-400.webp", "dusk-1600.webp"],
        assets,
      },
      null,
      2,
    ),
  );
}
