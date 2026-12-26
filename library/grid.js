import { filteredItems, filters, formatNumber, isGone, items, statusName, statusNote, typeIcon, typeName } from "./catalog.js";
import { create, field, hideTooltip, paintPicture, reconcile, setText } from "./dom.js";

const PICTURE_SHAPE = 9 / 16;
const NARROW_GRID = 600;
const NARROW_SCALE = 0.75;
const SPARE_ROWS = 4;

const grid = field("grid");
const scroller = field("scroller");
const cards = new Map();
const places = new Map();
const layout = { columns: 1, card: 0, pitch: 1, edge: 0 };
let shownItems = [];
let limit = Infinity;
let step = Infinity;
let selected = null;
let stop = null;
let drawn = "";
let onOpen = () => {};

function ratingNode({ average, count }) {
  const node = create("span", "card-rating num", create("span", "star", "★"), average.toFixed(1), create("small", "", formatNumber(count)));
  node.dataset.tip = `${average.toFixed(2)} out of 5 from ${formatNumber(count)} ratings on Fab`;
  return node;
}

function fillCard(card, item) {
  card.item = item;
  const { button } = card;
  button.dataset.tip = item.title;
  button.dataset.tipWhenCut = ".card-title";
  const picture = create("span", "picture");
  paintPicture(picture, item.thumbnail, typeIcon(item.listingType));
  if (isGone(item)) {
    const mark = create("span", "card-mark", statusName(item));
    mark.dataset.tip = statusNote(item);
    picture.append(mark);
  }
  button.replaceChildren(
    picture,
    create("span", "card-title", item.title),
    create("span", "card-seller", item.seller || ""),
    create("span", "card-meta", create("span", "card-type", typeName(item.listingType)), item.rating?.count ? ratingNode(item.rating) : null),
  );
}

function cardFor(item) {
  let card = cards.get(item.uid);
  if (!card) {
    const button = create("button", "card");
    button.type = "button";
    button.tabIndex = -1;
    button.dataset.uid = item.uid;
    card = { button, node: create("li", "", button), item: null };
    if (item.uid === selected) button.setAttribute("aria-current", "true");
    if (item.uid === stop) button.tabIndex = 0;
    cards.set(item.uid, card);
  }
  if (card.item !== item) fillCard(card, item);
  return card;
}

function setStop(uid) {
  if (stop === uid) return;
  const before = cards.get(stop);
  if (before) before.button.tabIndex = -1;
  stop = uid;
  const after = cards.get(uid);
  if (after) after.button.tabIndex = 0;
}

const rowTop = (index) => Math.floor(index / layout.columns) * layout.pitch;

function drawCards() {
  const { columns, pitch } = layout;
  const last = shownItems.length - 1;
  const top = scroller.scrollTop;
  const from = Math.max(0, Math.floor(top / pitch) - SPARE_ROWS) * columns;
  const to = Math.min(last, (Math.ceil((top + scroller.clientHeight) / pitch) + SPARE_ROWS) * columns - 1);
  const key = `${from} ${to} ${columns}`;
  if (key === drawn) return;
  drawn = key;
  const indexes = [];
  for (let index = from; index <= to; index++) indexes.push(index);
  const kept = grid.contains(document.activeElement) ? places.get(stop) : undefined;
  if (kept < from) indexes.unshift(kept);
  if (kept > to) indexes.push(kept);
  reconcile(grid, indexes.map((index) => {
    const { node } = cardFor(shownItems[index]);
    node.style.gridArea = `${Math.floor(index / columns) + 1} / ${(index % columns) + 1}`;
    node.setAttribute("aria-posinset", index + 1);
    node.setAttribute("aria-setsize", shownItems.length);
    return node;
  }));
  const place = places.get(stop);
  if (kept === undefined && !(place >= from && place <= to)) {
    setStop(shownItems[Math.min(last, Math.ceil(top / pitch) * columns)]?.uid ?? null);
  }
}

function measure() {
  const width = grid.clientWidth;
  if (!width) return;
  const style = getComputedStyle(grid);
  const gap = parseFloat(style.columnGap);
  const wanted = Number(field("cardSize").value) * (width < NARROW_GRID ? NARROW_SCALE : 1);
  const columns = Math.max(1, Math.floor((width + gap) / (wanted + gap)));
  const picture = Math.round(((width - gap * (columns - 1)) / columns) * PICTURE_SHAPE);
  const card = picture + parseFloat(style.getPropertyValue("--card-text"));
  const rowGap = parseFloat(style.rowGap);
  Object.assign(layout, { columns, card, pitch: card + rowGap, edge: parseFloat(getComputedStyle(scroller).scrollPaddingTop) });
  grid.style.setProperty("--columns", columns);
  grid.style.setProperty("--picture", `${picture}px`);
  grid.style.height = `${Math.ceil(shownItems.length / columns) * layout.pitch - rowGap}px`;
  drawCards();
}

const clampOffset = (offset) => {
  const lowest = Math.max(layout.edge, scroller.clientHeight - layout.edge - layout.card);
  return Math.min(lowest, Math.max(layout.edge, offset));
};

export function keepCardInPlace(uid, change) {
  const offset = places.has(uid) ? rowTop(places.get(uid)) - scroller.scrollTop : Infinity;
  const wasSeen = offset + layout.card > 0 && offset < scroller.clientHeight;
  change();
  measure();
  if (!wasSeen || !places.has(uid)) return;
  scroller.scrollTop = rowTop(places.get(uid)) - (offset < 0 && uid !== selected ? offset : clampOffset(offset));
  drawCards();
}

export function selectCard(uid) {
  cards.get(selected)?.button.removeAttribute("aria-current");
  selected = uid;
  cards.get(uid)?.button.setAttribute("aria-current", "true");
}

function focusAt(index) {
  const offset = rowTop(index) - scroller.scrollTop;
  if (clampOffset(offset) !== offset) scroller.scrollTop = rowTop(index) - clampOffset(offset);
  setStop(shownItems[index].uid);
  drawn = "";
  drawCards();
  if (!cards.get(stop)?.node.isConnected) return;
  cards.get(stop).button.focus({ preventScroll: true });
}

export function focusCard(uid) {
  if (places.has(uid)) focusAt(places.get(uid));
  else if (stop) focusAt(places.get(stop));
  else field("search").focus();
}

export function setPageSize(size) {
  step = size > 0 ? size : Infinity;
  limit = step;
}

export function resetPaging() {
  limit = step;
}

const firstSeen = () => (scroller.scrollTop > 0 ? shownItems[Math.floor(scroller.scrollTop / layout.pitch) * layout.columns]?.uid : null);

export function renderGrid({ steady = false } = {}) {
  const matching = filteredItems();
  const matchCount = matching.length;
  const anchor = selected || (steady ? firstSeen() : null);
  hideTooltip();
  if (!items.size) cards.clear();
  keepCardInPlace(anchor, () => {
    shownItems = matching.slice(0, limit);
    places.clear();
    shownItems.forEach((item, index) => places.set(item.uid, index));
    drawn = "";
    if (!places.has(stop)) setStop(shownItems[0]?.uid ?? null);
    grid.hidden = !matchCount;
  });
  if (!matchCount) grid.replaceChildren();

  const total = formatNumber(items.size);
  setText(field("countNumber"), matchCount < items.size ? `${formatNumber(matchCount)} of ${total}` : total);
  setText(field("countWord"), items.size === 1 ? "asset" : "assets");
  const rest = matchCount - shownItems.length;
  field("moreRow").hidden = !rest;
  setText(field("more"), `Show ${formatNumber(Math.min(step, rest))} more`);
  setText(field("moreNote"), `${formatNumber(shownItems.length)} of ${formatNumber(matchCount)} shown`);
  field("noMatch").hidden = !items.size || matchCount > 0;
  field("export").disabled = !matchCount;
  setText(field("exportCount"), matchCount ? formatNumber(matchCount) : "");
}

function moveFocus(event) {
  const button = event.target.closest(".card");
  if (!button || event.ctrlKey || event.altKey || event.metaKey) return;
  const now = places.get(button.dataset.uid);
  const { columns, pitch } = layout;
  const rows = Math.max(1, Math.floor(scroller.clientHeight / pitch));
  const last = shownItems.length - 1;
  const targets = {
    ArrowLeft: now - 1,
    ArrowRight: now + 1,
    ArrowUp: now - columns,
    ArrowDown: now + columns,
    PageUp: Math.max(now % columns, now - rows * columns),
    PageDown: Math.min(last, now + rows * columns),
    Home: 0,
    End: last,
  };
  const target = targets[event.key];
  if (target === undefined) return;
  event.preventDefault();
  const startsLastRow = Math.floor(now / columns) === Math.floor(last / columns);
  const next = event.key === "ArrowDown" && target > last && !startsLastRow ? last : target;
  if (next < 0 || next > last) return;
  focusAt(next);
}

export function startGrid(open) {
  onOpen = open;
  new ResizeObserver(() => {
    drawn = "";
    measure();
  }).observe(scroller);
  scroller.addEventListener("scroll", drawCards, { passive: true });
  field("cardSize").addEventListener("input", () => {
    keepCardInPlace(selected || firstSeen(), () => { drawn = ""; });
  });
  field("sort").addEventListener("change", (event) => {
    filters.sort = event.target.value;
    resetPaging();
    renderGrid();
  });
  field("more").addEventListener("click", () => {
    const next = shownItems.length;
    limit += step;
    renderGrid();
    if (next < shownItems.length) focusAt(next);
  });
  grid.addEventListener("click", (event) => {
    const button = event.target.closest(".card");
    if (button) onOpen(button.dataset.uid);
  });
  grid.addEventListener("focusin", (event) => {
    const button = event.target.closest(".card");
    if (button) setStop(button.dataset.uid);
  });
  grid.addEventListener("keydown", moveFocus);
}
