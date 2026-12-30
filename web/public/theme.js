// Resolve preferences before the first paint, even when storage is denied.
const root = document.documentElement;
root.classList.add("js");
function preference(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
// Only the theme switch writes a preference. Restore it before navigation paints.
const fallbackKey = "hurvyn.tabTheme";
function readTheme() {
  let saved;
  try {
    saved = sessionStorage.getItem(fallbackKey);
  } catch {}
  saved ??= preference("theme");
  if (saved === "light" || saved === "dark") return saved;
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
function saveTheme(value) {
  try {
    localStorage.setItem("theme", value);
  } catch {
    try {
      sessionStorage.setItem(fallbackKey, value);
    } catch {}
    return;
  }
  try {
    sessionStorage.removeItem(fallbackKey);
  } catch {}
}
root.dataset.theme = readTheme();
document.addEventListener("DOMContentLoaded", () => {
  const button = document.getElementById("theme");
  function applyTheme(value) {
    root.dataset.theme = value;
    button.setAttribute("aria-checked", String(value === "light"));
  }
  applyTheme(root.dataset.theme);
  button.hidden = false;
  button.addEventListener("click", () => {
    const value = root.dataset.theme === "light" ? "dark" : "light";
    saveTheme(value);
    applyTheme(value);
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) applyTheme(readTheme());
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "theme" || event.key === null) applyTheme(readTheme());
  });
});
root.dataset.motion =
  preference("hurvyn.motion") ||
  (matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduce" : "full");
if (preference("hurvyn.aurora") === "off") root.dataset.aurora = "off";
if (preference("counts")) root.dataset.consent = "saved";
if (root.dataset.motion === "full") {
  root.classList.add("entering");
  document.addEventListener("animationend", (e) => {
    if (e.target.classList?.contains("actions"))
      root.classList.remove("entering");
  });
}
