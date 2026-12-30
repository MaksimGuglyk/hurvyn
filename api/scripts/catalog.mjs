import fs from "node:fs";
import assert from "node:assert/strict";
const dir = new URL("../../web/packs/", import.meta.url);
const ids = fs
  .readdirSync(dir)
  .filter((n) => n.endsWith(".json"))
  .sort()
  .map((n) => JSON.parse(fs.readFileSync(new URL(n, dir), "utf8")).id);
assert(
  ids.every((id) => typeof id === "string" && /^[a-z0-9-]+$/.test(id)) &&
    new Set(ids).size === ids.length,
);
const output = new URL("../src/catalog.json", import.meta.url);
const content = JSON.stringify(ids);
if (!fs.existsSync(output) || fs.readFileSync(output, "utf8") !== content)
  fs.writeFileSync(output, content);
