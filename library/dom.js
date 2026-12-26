const SVG = "http://www.w3.org/2000/svg";
const ICONS = "icons/ui.svg";
const TOOLTIP_DELAY = 400;
const TOOLTIP_MARGIN = 8;
const TOOLTIP_GAP = 6;
const RESIZE_STEP = 16;
const WIDTH_KEY = "fabLibraryWidth";

export const field = (id) => document.getElementById(id);

export function create(tag, className = "", ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

export function icon(name) {
  const svg = document.createElementNS(SVG, "svg");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", `${ICONS}#${name}`);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}

export function setText(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

export function reconcile(parent, nodes) {
  const wanted = new Set(nodes);
  const focused = parent.contains(document.activeElement) ? document.activeElement : null;
  for (const child of [...parent.childNodes]) {
    if (!wanted.has(child)) child.remove();
  }
  let cursor = parent.firstChild;
  for (const node of nodes) {
    if (node === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(node, cursor);
  }
  if (focused && focused !== document.activeElement && parent.contains(focused)) focused.focus({ preventScroll: true });
}

const brokenPictures = new Set();
export const isBroken = (url) => brokenPictures.has(url);

export function paintPicture(box, url, fallbackIcon, { lazy = false, onBroken } = {}) {
  const usable = url && !isBroken(url) ? url : "";
  const wanted = usable || `#${fallbackIcon}`;
  if (box.dataset.shows === wanted) return;
  box.dataset.shows = wanted;
  for (const old of box.querySelectorAll(":scope > img, :scope > svg")) old.remove();
  if (!usable) {
    box.prepend(icon(fallbackIcon));
    return;
  }
  const image = document.createElement("img");
  image.alt = "";
  image.decoding = "async";
  if (lazy) image.loading = "lazy";
  image.addEventListener("error", () => {
    brokenPictures.add(url);
    if (box.dataset.shows !== wanted) return;
    if (onBroken) onBroken();
    else paintPicture(box, "", fallbackIcon);
  }, { once: true });
  image.src = url;
  box.prepend(image);
}

const tooltip = field("tooltip");
let tooltipTimer = null;
let tooltipOwner = null;

function describe(owner, on) {
  const control = owner.matches("button, a, input") ? owner : owner.querySelector("input");
  if (on) control?.setAttribute("aria-describedby", "tooltip");
  else control?.removeAttribute("aria-describedby");
}

export function hideTooltip() {
  clearTimeout(tooltipTimer);
  if (!tooltipOwner) return;
  describe(tooltipOwner, false);
  tooltipOwner = null;
  tooltip.hidePopover();
}

function showTooltip(owner) {
  hideTooltip();
  if (!owner.isConnected) return;
  const cut = owner.dataset.tipWhenCut && owner.querySelector(owner.dataset.tipWhenCut);
  if (cut && cut.scrollWidth <= cut.clientWidth) return;
  tooltip.textContent = owner.dataset.tip;
  tooltip.showPopover();
  tooltipOwner = owner;
  describe(owner, true);
  const box = owner.getBoundingClientRect();
  const bubble = tooltip.getBoundingClientRect();
  const centered = box.left + box.width / 2 - bubble.width / 2;
  const left = Math.max(TOOLTIP_MARGIN, Math.min(centered, innerWidth - TOOLTIP_MARGIN - bubble.width));
  const above = box.top - bubble.height - TOOLTIP_GAP;
  const below = Math.min(box.bottom + TOOLTIP_GAP, innerHeight - bubble.height - TOOLTIP_MARGIN);
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${above < TOOLTIP_MARGIN ? below : above}px`;
}

function startTooltips() {
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const owner = event.target.closest("[data-tip]");
    if (owner === tooltipOwner) return;
    hideTooltip();
    if (owner) tooltipTimer = setTimeout(() => showTooltip(owner), TOOLTIP_DELAY);
  });
  document.documentElement.addEventListener("pointerleave", hideTooltip);
  document.addEventListener("pointerdown", hideTooltip);
  document.addEventListener("scroll", () => {
    if (tooltipOwner) hideTooltip();
  }, { capture: true, passive: true });
  document.addEventListener("focusin", (event) => {
    const owner = event.target.closest("[data-tip]");
    hideTooltip();
    if (owner && event.target.matches(":focus-visible")) tooltipTimer = setTimeout(() => showTooltip(owner), TOOLTIP_DELAY);
  });
  document.addEventListener("focusout", hideTooltip);
}

const panels = {
  sidebar: { property: "--sidebar", min: 200, max: 360, share: 0.4, grows: 1 },
  drawer: { property: "--detail", min: 300, max: Infinity, share: 0.6, grows: -1 },
};

function startResizer(handle) {
  const name = handle.dataset.panel;
  const panel = panels[name];
  const key = `${WIDTH_KEY}.${name}`;
  const root = document.documentElement;
  const initial = parseFloat(getComputedStyle(root).getPropertyValue(panel.property));
  let wanted = Number(localStorage.getItem(key)) || initial;

  const apply = () => {
    const most = Math.max(panel.min, Math.min(panel.max, innerWidth * panel.share));
    const width = Math.round(Math.min(most, Math.max(panel.min, wanted)));
    root.style.setProperty(panel.property, `${width}px`);
    handle.setAttribute("aria-valuemin", panel.min);
    handle.setAttribute("aria-valuemax", Math.round(most));
    handle.setAttribute("aria-valuenow", width);
    return width;
  };
  const save = () => {
    wanted = apply();
    localStorage.setItem(key, String(wanted));
  };

  apply();
  window.addEventListener("resize", apply);
  handle.addEventListener("dblclick", () => {
    wanted = initial;
    apply();
    localStorage.removeItem(key);
  });
  handle.addEventListener("keydown", (event) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    wanted = apply() + direction * panel.grows * RESIZE_STEP;
    save();
  });
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = Math.min(apply(), handle.parentElement.offsetWidth);
    let moved = false;
    const move = (step) => {
      moved = true;
      wanted = startWidth + (step.clientX - startX) * panel.grows;
      apply();
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      if (moved) save();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  });
}

export function startControls() {
  startTooltips();
  for (const handle of document.querySelectorAll(".resizer")) startResizer(handle);
}

const announcer = field("announcer");
export function announce(text) {
  announcer.textContent = text;
}

const FLASH_MS = 1600;
const flashes = new WeakMap();

export function flash(button, text) {
  const running = flashes.get(button);
  if (running) clearTimeout(running.timer);
  const label = running?.label ?? button.textContent;
  button.style.minWidth = `${button.offsetWidth}px`;
  button.textContent = text;
  announce(text);
  const timer = setTimeout(() => {
    button.textContent = label;
    button.style.minWidth = "";
    flashes.delete(button);
  }, FLASH_MS);
  flashes.set(button, { label, timer });
}

export async function copyText(button, text) {
  try {
    await navigator.clipboard.writeText(text);
    flash(button, "Copied");
    return true;
  } catch {
    flash(button, "Copy failed");
    return false;
  }
}
