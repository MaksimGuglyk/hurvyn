// One source for server-rendered CSS variables and client-side timers.
export const ms = {
  micro: 120,
  short: 180,
  medium: 260,
  long: 420,
  stagger: 60,
  press: 90,
  hover: 150,
  debounce: 150,
  crossfade: 200,
  preview: 220,
  palette: 300,
  reset: 1500,
  toast: 2500,
  violet: 24000,
  amber: 32000,
} as const;
export const motionVars = {
  ...Object.fromEntries(
    Object.entries(ms).map(([name, value]) => ["--m-" + name, value + "ms"]),
  ),
  "--m-enter": "cubic-bezier(0.2, 0.8, 0.2, 1)",
  "--m-exit": "cubic-bezier(0.4, 0, 1, 1)",
  "--m-bounce": "cubic-bezier(0.34, 1.3, 0.64, 1)",
  "--m-xs": "4px",
  "--m-sm": "8px",
  "--m-md": "16px",
  "--m-lift": "-1px",
  "--m-card": 0.96,
  "--m-section": 0.98,
  "--m-zoom": 1.02,
};

export function reveal(root: HTMLElement) {
  if (!("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio < 0.15) continue;
        observer.unobserve(entry.target);
        entry.target.removeAttribute("data-wait");
        entry.target.classList.add("revealed", "arriving");
        entry.target.addEventListener(
          "animationend",
          () => entry.target.classList.remove("arriving"),
          { once: true },
        );
      }
    },
    { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
  );
  function refresh() {
    observer.disconnect();
    // Never defer items that have focus, have appeared, or cannot hit the threshold.
    const items = Array.from(
      document.querySelectorAll<HTMLElement>("[data-reveal]:not(.revealed)"),
    );
    if (root.dataset.motion !== "full") {
      document
        .querySelectorAll(".arriving")
        .forEach((el) => el.classList.remove("arriving"));
    }
    const pending = items.map((el) => {
      const box = el.getBoundingClientRect();
      return (
        root.dataset.motion === "full" &&
        box.bottom > 0 &&
        box.height * 0.15 < innerHeight * 0.9 &&
        !el.matches(":focus-within")
      );
    });
    items.forEach((el, i) => {
      el.toggleAttribute("data-wait", pending[i]);
      if (pending[i]) observer.observe(el);
      else el.classList.add("revealed");
    });
  }
  document.addEventListener("focusin", (e) => {
    const el = (e.target as Element).closest("[data-wait]");
    if (el) {
      observer.unobserve(el);
      el.removeAttribute("data-wait");
      el.classList.add("revealed");
    }
  });
  refresh();
  return refresh;
}
