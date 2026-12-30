import fs from "node:fs";
import assert from "node:assert/strict";
const {
  D1_ID,
  STAGING_D1_ID,
  ALLOWED_ORIGIN,
  CONTACT_TO,
  CONTACT_FROM,
  GITHUB_REPOSITORY,
  GITHUB_SHA,
} = process.env;
const origin =
  ALLOWED_ORIGIN ||
  "https://" + GITHUB_REPOSITORY.split("/")[0].toLowerCase() + ".github.io";
const mirror = process.env.MIRROR_ORIGIN || "";
assert(
  !mirror || (new URL(mirror).origin === mirror && mirror.startsWith("https://")),
  "Invalid MIRROR_ORIGIN",
);
assert(
  new URL(origin).origin === origin && origin.startsWith("https://"),
  "Invalid ALLOWED_ORIGIN",
);
assert(
  CONTACT_TO && CONTACT_FROM && GITHUB_SHA && GITHUB_REPOSITORY,
  "Missing deploy configuration",
);
for (const id of [D1_ID, STAGING_D1_ID])
  assert(
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    "Invalid D1 binding",
  );
assert(
  D1_ID !== STAGING_D1_ID,
  "Use separate staging and production databases",
);
let n = 0;
const vars = {
  MIRROR_ORIGIN: mirror,
  ALLOWED_ORIGIN: origin,
  RELEASE_REPO: GITHUB_REPOSITORY,
  CONTACT_TO,
  CONTACT_FROM,
  BUILD_VERSION: GITHUB_SHA,
};
const config = fs
  .readFileSync("wrangler.toml", "utf8")
  .replace(/^(\w+) = ".+"$/gm, (line, key) => {
    if (key === "database_id")
      return key + " = " + JSON.stringify(n++ ? STAGING_D1_ID : D1_ID);
    return Object.hasOwn(vars, key)
      ? key + " = " + JSON.stringify(vars[key])
      : line;
  });
fs.writeFileSync("wrangler.deploy.toml", config);
