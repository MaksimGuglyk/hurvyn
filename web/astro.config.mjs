import { defineConfig } from "astro/config";
import tailwind from "@tailwindcss/vite";
import { url } from "./scripts/site.mjs";
export default defineConfig({
  site: url.origin,
  base: url.pathname,
  trailingSlash: "always",
  output: "static",
  vite: { plugins: [tailwind()], build: { assetsInlineLimit: 0 } },
  build: { inlineStylesheets: "never" },
});
