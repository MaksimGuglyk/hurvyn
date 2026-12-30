import { ms, reveal } from "./motion";
import { updateCounts } from "./api";

const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const all = (s: string) => document.querySelectorAll<HTMLElement>(s);
const html = document.documentElement;
const reduced = () => html.dataset.motion !== "full";
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
function load(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const motion = $("#motion"),
  menu = $("#menu"),
  nav = $("#nav");
for (const button of [motion, menu, $("#prefs")]) button.hidden = false;
const check = (el: HTMLElement, on: boolean) =>
  el.setAttribute("aria-checked", String(on));
const system = matchMedia("(prefers-reduced-motion: reduce)");
let override = load("hurvyn.motion");
function syncMotion() {
  const next = override || (system.matches ? "reduce" : "full");
  if (html.dataset.motion !== next) {
    html.classList.remove("entering");
    html.dataset.motion = next;
    document.dispatchEvent(new Event("motionchange"));
  }
  check(motion, reduced());
}
motion.onclick = () => {
  override = reduced() ? "full" : "reduce";
  save("hurvyn.motion", override);
  syncMotion();
};
system.onchange = syncMotion;
window.addEventListener("pageshow", () => {
  override = load("hurvyn.motion") || override;
  syncMotion();
});
syncMotion();

let closing: number;
function toggleMenu(open: boolean) {
  clearTimeout(closing);
  nav.classList.toggle("closing", !open);
  nav.inert = !open;
  if (!open)
    closing = window.setTimeout(
      () => {
        nav.classList.remove("closing");
        nav.inert = false;
      },
      reduced() ? ms.micro : ms.medium,
    );
  nav.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.onclick = (e) => {
  const open = !nav.classList.contains("open");
  toggleMenu(open);
  if (open && e.detail === 0) $("#nav a").focus({ preventScroll: true });
};
document.addEventListener("focusin", (e) => {
  if (
    nav.classList.contains("open") &&
    !(e.target as Element).closest("#nav,#menu")
  )
    toggleMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav.classList.contains("open")) {
    toggleMenu(false);
    menu.focus();
  }
});
document.addEventListener("click", (e) => {
  if (
    nav.classList.contains("open") &&
    !(e.target as Element).closest("#menu,nav")
  )
    toggleMenu(false);
});
all("[data-language]").forEach(
  (a) => (a.onclick = () => save("language", a.lang)),
);
$(".suggest").hidden =
  (load("language") || (navigator.language.startsWith("uk") ? "uk" : "en")) ===
  html.lang;

const refresh = reveal(html);
if (refresh) document.addEventListener("motionchange", refresh);

function hero(video: HTMLVideoElement) {
  const pause = $("#pause"),
    aura = $(".aura");
  let onScreen = false,
    heroVisible = false,
    paused = false,
    manual = false;
  pause.hidden = false;
  video.muted = true;
  function update() {
    pause.classList.toggle("paused", video.paused);
    pause.setAttribute(
      "aria-label",
      video.paused ? pause.dataset.play! : pause.dataset.pause!,
    );
  }
  function sync() {
    const visible = !document.hidden;
    aura.classList.toggle("running", visible && heroVisible && !reduced());
    video.loop = !reduced() && !paused;
    if (!visible || !onScreen || paused || (reduced() && !manual)) {
      video.pause();
      update();
    } else if (video.paused) {
      if (!video.src) video.src = video.dataset.src!;
      video.play().catch(update);
    }
  }
  video.onplay = video.onpause = update;
  video.onplaying = () => video.classList.add("started");
  video.onended = () => {
    manual = false;
    update();
  };
  pause.onclick = () => {
    paused = !video.paused;
    manual = !paused;
    if (!("IntersectionObserver" in window)) onScreen = true;
    sync();
  };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === video) onScreen = entry.isIntersecting;
        else heroVisible = entry.isIntersecting;
      }
      sync();
    });
    io.observe(video);
    io.observe($(".hero"));
  }
  document.addEventListener("visibilitychange", sync);
  document.addEventListener("motionchange", () => {
    manual = false;
    sync();
  });
  window.addEventListener("pageshow", sync);
  update();
}
if ($("video")) hero($("video"));

const pointer = matchMedia("(hover:hover) and (pointer:fine)");
all(".features article").forEach((card) => {
  let frame = 0,
    x = 0,
    y = 0;
  card.onpointermove = (e) => {
    if (reduced() || !pointer.matches || e.pointerType === "touch") return;
    x = e.clientX;
    y = e.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const box = card.getBoundingClientRect();
      card.style.setProperty(
        "--spot",
        `translate(${x - box.left}px,${y - box.top}px)`,
      );
    });
  };
  card.onpointerleave = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
});

function setupCatalog(grid: HTMLElement) {
  const cards = Array.from(grid.children) as HTMLElement[];
  const input = $<HTMLInputElement>("#search"),
    type = $<HTMLSelectElement>("#type"),
    sort = $<HTMLSelectElement>("#sort");
  let debounce: number, swap: number;
  function matches() {
    const query = input.value.toLowerCase().trim();
    return cards.filter(
      (el) =>
        (!type.value || el.dataset.type === type.value) &&
        el.dataset.search!.includes(query),
    );
  }
  function render() {
    const list = [...cards];
    if (sort.value === "popular")
      list.sort((a, b) => Number(b.dataset.count) - Number(a.dataset.count));
    const visible = matches();
    const filtered = visible.length !== cards.length;
    if (filtered && !grid.style.minHeight) {
      const height = grid.getBoundingClientRect().height;
      const width = cards[0]?.getBoundingClientRect().width;
      grid.style.minHeight = height + "px";
      if (width) grid.style.setProperty("--pack-width", width + "px");
    }
    if (!filtered) {
      grid.style.minHeight = "";
      grid.style.removeProperty("--pack-width");
    }
    list.forEach((el, i) => {
      el.hidden = !visible.includes(el);
      if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i]);
    });
    $("#empty").hidden = visible.length > 0;
    grid.classList.remove("leaving");
  }
  function change() {
    clearTimeout(debounce);
    clearTimeout(swap);
    if (reduced() || !grid.querySelector(".pack:not([hidden])")) {
      render();
      return;
    }
    grid.classList.add("leaving");
    swap = window.setTimeout(render, ms.micro);
  }
  input.oninput = () => {
    clearTimeout(debounce);
    debounce = window.setTimeout(() => {
      const next = matches();
      if (cards.some((el) => el.hidden === next.includes(el))) change();
    }, ms.debounce);
  };
  type.onchange = sort.onchange = change;
  grid.addEventListener("focusin", () => {
    grid.classList.remove("leaving");
  });
  document.addEventListener("motionchange", () => {
    clearTimeout(swap);
    render();
  });
  let viewport = innerWidth;
  window.addEventListener("resize", () => {
    if (viewport === innerWidth) return;
    viewport = innerWidth;
    grid.style.minHeight = "";
    grid.style.removeProperty("--pack-width");
  });
  if (type.value || input.value || sort.value !== "date") render();
}
if ($("#catalog")) setupCatalog($("#catalog"));

all(".swatches button").forEach((button) => {
  button.hidden = false;
  button.onclick = () => {
    const sample = $(".sample");
    const active = $<HTMLElement>(".swatches [aria-pressed=true]");
    if (active === button) return;
    active.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-pressed", "true");
    const layer = sample.querySelector<HTMLElement>(
      ".color-layer:not(.selected)",
    )!;
    layer.style.backgroundColor = button.dataset.color!;
    sample.querySelector(".selected")?.classList.remove("selected");
    layer.classList.add("selected");
    sample.classList.toggle("changed", button !== $(".swatches button"));
    sample.classList.toggle("dark-ink", button.hasAttribute("data-dark"));
  };
});
all("[data-frame]").forEach((button) => {
  button.hidden = false;
  button.onclick = () => {
    all("[data-frame]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b === button)),
    );
    all(".art picture").forEach((picture, i) => {
      picture.classList.toggle("current", String(i) === button.dataset.frame);
      picture.setAttribute(
        "aria-hidden",
        String(String(i) !== button.dataset.frame),
      );
    });
  };
});

const consent = $("#consent");
let consentExit: number;
function apply(choice: string | null) {
  consent.hidden = !!choice;
  all(".count").forEach((el) => (el.hidden = choice !== "yes"));
  void updateCounts(choice === "yes");
}
apply(load("counts"));
$("#prefs").onclick = () => {
  clearTimeout(consentExit);
  consent.classList.remove("dismissed");
  consent.inert = false;
  delete html.dataset.consent;
  consent.hidden = false;
  $("[data-choice]").focus();
};
all("[data-choice]").forEach(
  (b) =>
    (b.onclick = () => {
      const value = b.dataset.choice!;
      save("counts", value);
      save("downloadEvents", value);
      $("#prefs").focus({ preventScroll: true });
      consent.classList.add("dismissed");
      consent.inert = true;
      consentExit = window.setTimeout(
        () => {
          apply(value);
          consent.classList.remove("dismissed");
          consent.inert = false;
        },
        reduced() ? ms.micro : ms.medium,
      );
    }),
);

let dismiss: number;
const toast = $("#toast");
function announce(message: string) {
  clearTimeout(dismiss);
  toast.textContent = message;
  toast.classList.add("shown");
  dismiss = window.setTimeout(() => {
    toast.classList.remove("shown");
    dismiss = window.setTimeout(() => (toast.textContent = ""), ms.hover);
  }, ms.toast);
}
all(".copy").forEach((button) => {
  button.hidden = false;
  let reset: number;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.hash!);
      button.classList.add("copied");
      announce(toast.dataset.done!);
      clearTimeout(reset);
      reset = window.setTimeout(
        () => button.classList.remove("copied"),
        ms.reset,
      );
    } catch {
      announce(toast.dataset.error!);
    }
  };
});
all("a[data-file]").forEach((link) => {
  link.addEventListener("click", () => {
    if (link.hasAttribute("download")) link.classList.add("pulse");
  });
  link.onanimationend = () => link.classList.remove("pulse");
});
