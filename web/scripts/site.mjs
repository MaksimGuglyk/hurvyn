const site = process.env.SITE_URL || "https://username.github.io/hurvyn/";
export const url = new URL(site.replace(/\/?$/, "/"));
if (
  url.protocol !== "https:" ||
  url.username ||
  url.password ||
  url.search ||
  url.hash
)
  throw Error("Expected HTTPS site URL");
