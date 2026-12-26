import {
  acquiredStamp, addedWithin, catalogVersion, countBy, countedItems, filters, formatDate, formatGroup, formatGroups,
  formatMark, formatName, formatNumber, resetFilters, typeIcon, typeName,
} from "./catalog.js";
import { create, field, icon, isBroken, paintPicture, reconcile, setText } from "./dom.js";

const FOLD_KEY = "fabLibraryFolded";
const MAX_TAGS_SHOWN = 60;
const MAX_SELLERS_SHOWN = 40;
const FEW_SELLERS = 8;
const COVER_SLICES = 3;
const SEARCH_DELAY = 120;
const SHELF_STEP_SHARE = 0.8;
const SCROLL_SLACK = 2;
const LINE_HEIGHT = 16;
const setNames = ["types", "formats", "licenses", "sellers", "tags"];
const addedLabels = { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days", 365: "Last year" };

let onChange = () => {};
let searchTimer = null;
let allSellers = false;

function change(edit) {
  edit();
  renderFilters();
  onChange();
}

export const toggleFilter = (name, value, on) => change(() => {
  if (on) filters[name].add(value);
  else filters[name].delete(value);
});

function forgetSearch() {
  clearTimeout(searchTimer);
  field("search").value = "";
}

export function clearAll() {
  forgetSearch();
  change(resetFilters);
}

function clearOne(name) {
  change(() => {
    if (name === "addedSince") filters.addedSince = "";
    else filters[name].clear();
  });
}

const drawers = field("drawers");
const steps = [...document.querySelectorAll(".shelf-step")];
const typeDrawers = new Map();
const allDrawer = createAllDrawer();

function drawerFace(name) {
  const count = create("small", "num");
  return { count, plate: create("span", "drawer-plate", create("span", "drawer-name", name), count) };
}

function createAllDrawer() {
  const { count, plate } = drawerFace("All");
  const slices = Array.from({ length: COVER_SLICES }, () => create("span", "drawer-picture"));
  const node = create("button", "drawer", create("span", "drawer-slices", ...slices), plate);
  node.type = "button";
  node.addEventListener("click", () => {
    if (filters.types.size) clearOne("types");
  });
  return { node, count, slices };
}

function createTypeDrawer(type) {
  const { count, plate } = drawerFace(typeName(type));
  const input = create("input");
  input.type = "checkbox";
  input.name = "types";
  input.value = type;
  input.tabIndex = -1;
  const picture = create("span", "drawer-picture");
  return { node: create("label", "drawer", input, picture, plate), input, picture, count };
}

function paintCovers() {
  const shown = countedItems().filter((item) => item.thumbnail && !isBroken(item.thumbnail));
  const newest = new Map();
  const cover = new Set();
  for (const item of shown) {
    if (cover.size < COVER_SLICES) cover.add(item.thumbnail);
    if (item.listingType && !newest.has(item.listingType)) newest.set(item.listingType, item.thumbnail);
  }
  const covers = [...cover];
  allDrawer.slices.forEach((slice, index) => {
    slice.hidden = index > 0 && index >= covers.length;
    paintPicture(slice, covers[index], "type-none", { onBroken: paintCovers });
  });
  for (const [type, drawer] of typeDrawers) {
    paintPicture(drawer.picture, newest.get(type), typeIcon(type), { onBroken: paintCovers });
  }
}

const drawerControls = () => [...drawers.querySelectorAll("button, input")];

function setDrawerStop(control) {
  for (const other of drawerControls()) other.tabIndex = other === control ? 0 : -1;
}

function renderShelf(list) {
  const counts = countBy(list, (item) => [item.listingType]);
  const present = new Set(counts.map(([type]) => type));
  for (const type of filters.types) {
    if (!present.has(type)) counts.push([type, 0]);
  }
  setText(allDrawer.count, formatNumber(list.length));
  const nodes = counts.map(([type, count]) => {
    if (!typeDrawers.has(type)) typeDrawers.set(type, createTypeDrawer(type));
    const drawer = typeDrawers.get(type);
    setText(drawer.count, formatNumber(count));
    return drawer.node;
  });
  reconcile(drawers, [allDrawer.node, ...nodes]);
  paintCovers();
  const controls = drawerControls();
  setDrawerStop(controls.find((control) => control.tabIndex === 0) || controls[0]);
  paintSteps();
}

function paintSteps() {
  const rest = drawers.scrollWidth - drawers.clientWidth;
  steps[0].hidden = drawers.scrollLeft <= SCROLL_SLACK;
  steps[1].hidden = drawers.scrollLeft >= rest - SCROLL_SLACK;
}

function startShelf() {
  drawers.addEventListener("scroll", paintSteps, { passive: true });
  new ResizeObserver(paintSteps).observe(drawers);
  drawers.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const rest = drawers.scrollWidth - drawers.clientWidth;
    const target = event.deltaY > 0 ? rest : 0;
    if (Math.abs(target - drawers.scrollLeft) <= SCROLL_SLACK) return;
    event.preventDefault();
    drawers.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_HEIGHT : 1);
  }, { passive: false });
  for (const step of steps) {
    step.addEventListener("click", () => {
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      drawers.scrollBy({ left: Number(step.dataset.step) * drawers.clientWidth * SHELF_STEP_SHARE, behavior: calm ? "auto" : "smooth" });
    });
  }
  drawers.addEventListener("focusin", (event) => setDrawerStop(event.target));
  drawers.addEventListener("keydown", (event) => {
    const controls = drawerControls();
    const now = controls.indexOf(event.target);
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: controls.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    controls[Math.min(controls.length - 1, Math.max(0, next))].focus();
  });
}

const rowCaches = new Map();

function facetRow(name, value, label, count, look) {
  if (!rowCaches.has(name)) rowCaches.set(name, new Map());
  const cache = rowCaches.get(name);
  if (!cache.has(value)) {
    const input = create("input");
    input.type = "checkbox";
    input.name = name;
    input.value = value;
    const mark = name === "formats" ? formatMark(value) : null;
    const text = create("span", "row-name", label);
    const total = create("small");
    const node = create("label", look, input, mark && icon(mark), text, total);
    node.dataset.tip = label;
    node.dataset.tipWhenCut = ".row-name";
    cache.set(value, { node, input, total });
  }
  const row = cache.get(value);
  setText(row.total, formatNumber(count));
  row.input.checked = filters[name].has(value);
  return row.node;
}

function withSelected(name, counts, limit) {
  const shown = counts.slice(0, limit);
  for (const entry of counts.slice(limit)) {
    if (filters[name].has(entry[0])) shown.push(entry);
  }
  return shown;
}

const note = (text) => create("p", "note", text);
const groupNodes = new Map();

function renderFormats(list) {
  const counts = countBy(list, (item) => item.formats);
  if (!counts.length) {
    reconcile(field("formatFacet"), [note("No formats recorded")]);
    return;
  }
  const nodes = formatGroups.flatMap((group) => {
    const rows = counts.filter(([code]) => formatGroup(code) === group);
    if (!rows.length) return [];
    if (!groupNodes.has(group)) {
      const body = create("div");
      groupNodes.set(group, { body, node: create("div", "facet-group", create("h3", "", group), body) });
    }
    const { body, node } = groupNodes.get(group);
    reconcile(body, rows.map(([code, count]) => facetRow("formats", code, formatName(code), count, "choice")));
    return [node];
  });
  reconcile(field("formatFacet"), nodes);
}

function renderLicenses(list) {
  const counts = countBy(list, (item) => [item.library?.license]);
  reconcile(field("licenseFacet"), counts.length
    ? counts.map(([license, count]) => facetRow("licenses", license, license, count, "choice"))
    : [note("Fab did not record a license for these products.")]);
}

let sellerCounts = [];

function renderSellers() {
  const top = sellerCounts.slice(0, MAX_SELLERS_SHOWN);
  const limit = allSellers ? MAX_SELLERS_SHOWN : FEW_SELLERS;
  const more = field("sellersMore");
  reconcile(field("sellerFacet"), withSelected("sellers", sellerCounts, limit)
    .map(([seller, count]) => facetRow("sellers", seller, seller, count, "choice")));
  more.hidden = top.length <= FEW_SELLERS;
  setText(more, allSellers ? "Show fewer" : `Show ${top.length - FEW_SELLERS} more`);
}

let tagCounts = [];

function renderTags() {
  const needle = field("tagSearch").value.trim().toLowerCase();
  const found = needle ? tagCounts.filter(([tag]) => tag.toLowerCase().includes(needle)) : tagCounts;
  const shown = found.slice(0, MAX_TAGS_SHOWN);
  const listed = new Set(shown.map(([tag]) => tag));
  const picked = tagCounts.filter(([tag]) => filters.tags.has(tag) && !listed.has(tag));
  const nodes = [...picked, ...shown].map(([tag, count]) => facetRow("tags", tag, tag, count, "tag"));
  reconcile(field("tagFacet"), nodes.length ? nodes : [note(tagCounts.length ? "No tag found" : "No tags recorded")]);
}

function renderAdded(list) {
  const stamps = list.map(acquiredStamp).filter((when) => !Number.isNaN(when));
  for (const small of document.querySelectorAll("[data-days]")) {
    const days = Number(small.dataset.days);
    const count = days ? list.filter((item) => addedWithin(item, days)).length : list.length;
    setText(small, formatNumber(count));
    small.closest("label").querySelector("input").disabled = days > 0 && count === 0;
  }
  const oldest = stamps.reduce((least, when) => Math.min(least, when), Infinity);
  const newest = stamps.reduce((most, when) => Math.max(most, when), -Infinity);
  setText(field("addedNote"), stamps.length
    ? `Recorded dates run from ${formatDate(oldest)} to ${formatDate(newest)}.`
    : "Fab did not record when these products were added, so this filter finds nothing.");
}

let countedKey = "";

function renderCounts() {
  const key = `${catalogVersion()} ${filters.status} ${filters.hideMature}`;
  if (key === countedKey) return;
  countedKey = key;
  const list = countedItems();
  renderShelf(list);
  renderFormats(list);
  renderLicenses(list);
  sellerCounts = countBy(list, (item) => [item.seller]);
  renderSellers();
  tagCounts = countBy(list, (item) => item.tags);
  renderTags();
  renderAdded(list);
}

function activeFilters() {
  const active = [];
  const add = (id, label, clear) => active.push({ id, label, clear });
  if (filters.text) {
    add("text", `Search: ${filters.text}`, () => {
      forgetSearch();
      filters.text = "";
    });
  }
  const naming = { types: typeName, formats: formatName };
  for (const name of setNames) {
    for (const value of filters[name]) add(`${name} ${value}`, naming[name]?.(value) ?? value, () => filters[name].delete(value));
  }
  if (filters.addedSince) add("added", addedLabels[filters.addedSince], () => { filters.addedSince = ""; });
  if (filters.status !== "ok") add("status", filters.status === "gone" ? "Unlisted" : "Unlisted included", () => { filters.status = "ok"; });
  if (!filters.hideMature) add("mature", "Mature included", () => { filters.hideMature = true; });
  return active;
}

const markNodes = new Map();
const clearAllButton = create("button", "link", "Clear all");
clearAllButton.type = "button";
clearAllButton.id = "clearAll";
clearAllButton.addEventListener("click", () => {
  clearAll();
  field("search").focus();
});

function renderMarks() {
  const active = activeFilters();
  const box = field("marks");
  const nodes = active.map(({ id, label, clear }) => {
    if (!markNodes.has(id)) {
      const node = create("button", "mark", create("span", "", label), icon("close"));
      node.type = "button";
      node.setAttribute("aria-label", `Remove ${label}`);
      node.addEventListener("click", () => {
        const place = [...box.children].indexOf(node);
        change(clear);
        (box.children[place] || box.lastElementChild || field("search")).focus({ focusVisible: false });
      });
      markNodes.set(id, node);
    }
    return markNodes.get(id);
  });
  if (nodes.length) nodes.push(clearAllButton);
  for (const id of markNodes.keys()) {
    if (id === "text" || !active.some((entry) => entry.id === id)) markNodes.delete(id);
  }
  reconcile(box, nodes);
  const toggle = field("filtersToggle");
  setText(toggle.lastChild, active.length ? `Filters, ${active.length}` : "Filters");
}

function paintChoices() {
  for (const [name, cache] of rowCaches) {
    for (const [value, row] of cache) row.input.checked = filters[name].has(value);
  }
  for (const [type, drawer] of typeDrawers) drawer.input.checked = filters.types.has(type);
  allDrawer.node.setAttribute("aria-pressed", String(!filters.types.size));
  drawers.classList.toggle("picking", filters.types.size > 0);
  for (const input of document.querySelectorAll("input[name='status']")) input.checked = input.value === filters.status;
  for (const input of document.querySelectorAll("input[name='addedSince']")) input.checked = input.value === filters.addedSince;
  field("hideMature").checked = filters.hideMature;
  for (const button of document.querySelectorAll("[data-clear]")) {
    const value = filters[button.dataset.clear];
    button.hidden = !(value.size ?? value);
  }
}

export function renderFilters() {
  renderCounts();
  paintChoices();
  renderMarks();
}

function onInput(event) {
  const input = event.target;
  if (setNames.includes(input.name)) toggleFilter(input.name, input.value, input.checked);
  else if (input.name === "status") change(() => { filters.status = input.value; });
  else if (input.name === "addedSince") change(() => { filters.addedSince = input.value; });
  else if (input.id === "hideMature") change(() => { filters.hideMature = input.checked; });
}

function startFolds() {
  for (const fold of document.querySelectorAll("[data-fold]")) {
    const key = `${FOLD_KEY}.${fold.dataset.fold}`;
    fold.open = !localStorage.getItem(key);
    fold.addEventListener("toggle", () => {
      if (fold.open) localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
    });
  }
}

export function startFilters(changed) {
  onChange = changed;
  startShelf();
  startFolds();
  drawers.addEventListener("change", onInput);
  field("sidebar").addEventListener("change", onInput);
  for (const button of document.querySelectorAll("[data-clear]")) {
    button.addEventListener("click", () => {
      const summary = button.parentElement.querySelector("summary");
      clearOne(button.dataset.clear);
      summary.focus({ focusVisible: false });
    });
  }
  field("noMatchClear").addEventListener("click", () => {
    clearAll();
    field("search").focus();
  });
  field("tagSearch").addEventListener("input", renderTags);
  field("sellersMore").addEventListener("click", () => {
    allSellers = !allSellers;
    renderSellers();
  });
  field("search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const text = field("search").value.trim().toLowerCase();
      if (text !== filters.text) change(() => { filters.text = text; });
    }, SEARCH_DELAY);
  });
}
