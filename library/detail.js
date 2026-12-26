import { filters, formatDate, formatName, formatNumber, formatTime, items, statusName, statusNote, typeIcon, typeName } from "./catalog.js";
import { copyText, create, field, flash, icon, paintPicture, setText } from "./dom.js";
import { toggleFilter } from "./filters.js";
import { focusCard, keepCardInPlace, selectCard } from "./grid.js";

const overlay = matchMedia("(max-width: 1100px)");
const full = matchMedia("(max-width: 600px)");
const panel = field("drawer");
let openUid = null;
let log = () => {};
let recheck = async () => {};

export const isDetailOpen = () => openUid !== null;

function paintTags(item) {
  field("detailTags").replaceChildren(...item.tags.map((tag) => {
    const input = create("input");
    input.type = "checkbox";
    input.value = tag;
    input.checked = filters.tags.has(tag);
    input.addEventListener("change", () => toggleFilter("tags", tag, input.checked));
    return create("label", "tag", input, create("span", "row-name", tag));
  }));
}

function paintSeller(item) {
  const box = field("detailSeller");
  if (!item.seller) {
    box.replaceChildren();
    return;
  }
  const filter = create("button", "link", item.seller);
  filter.type = "button";
  filter.dataset.tip = "Show only this seller";
  filter.setAttribute("aria-pressed", String(filters.sellers.has(item.seller)));
  filter.addEventListener("click", () => toggleFilter("sellers", item.seller, !filters.sellers.has(item.seller)));
  box.replaceChildren(filter);
  if (!item.sellerUrl) return;
  const page = create("a", "icon-btn small", icon("external"));
  page.href = item.sellerUrl;
  page.target = "_blank";
  page.rel = "noopener";
  page.dataset.tip = "Seller page on Fab";
  page.setAttribute("aria-label", `${item.seller} on Fab`);
  box.append(page);
}

function paintGallery(item) {
  const box = field("detailGallery");
  const fallback = typeIcon(item.listingType);
  const show = (url) => paintPicture(field("detailPicture"), url, fallback);
  const urls = item.images.length ? item.images : [item.thumbnail];
  show(urls[0]);
  const buttons = urls.length < 2 ? [] : urls.map((url, index) => {
    const picture = create("span", "picture");
    const button = create("button", "", picture);
    button.type = "button";
    button.setAttribute("aria-label", `Picture ${index + 1} of ${urls.length}`);
    button.setAttribute("aria-pressed", String(index === 0));
    paintPicture(picture, url, fallback, { lazy: true });
    button.addEventListener("click", () => {
      show(url);
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
    });
    return button;
  });
  box.hidden = !buttons.length;
  box.replaceChildren(...buttons);
}

function paintFacts(item) {
  const rating = item.rating?.count ? `${item.rating.average.toFixed(1)} from ${formatNumber(item.rating.count)} ratings` : "";
  const rows = [
    ["Category", item.category?.path?.replaceAll("/", " / ")],
    ["Formats", item.formats.map(formatName).join(", ")],
    ["Rating", rating],
    ["License", item.library?.license],
    ["Added", formatDate(item.library?.acquiredAt)],
    ["Status", statusName(item)],
    ["Last read", formatTime(item.syncedAt)],
  ];
  field("detailFacts").replaceChildren(...rows.filter(([, value]) => value)
    .map(([label, value]) => create("div", "", create("dt", "", label), create("dd", "", value))));
}

export function paintDetail() {
  const item = items.get(openUid);
  if (!item) return;
  setText(field("detailKind"), typeName(item.listingType));
  setText(field("detailTitle"), item.title);
  field("detailOpen").href = item.url;
  setText(field("detailNote"), statusNote(item));
  field("detailNote").hidden = !statusNote(item);
  setText(field("detailDescription"), item.description || "");
  paintGallery(item);
  paintSeller(item);
  paintFacts(item);
  paintTags(item);
}

export function paintDetailChoices() {
  for (const input of field("detailTags").querySelectorAll("input")) input.checked = filters.tags.has(input.value);
  field("detailSeller").querySelector(".link")?.setAttribute("aria-pressed", String(filters.sellers.has(items.get(openUid)?.seller)));
}

const paintCover = () => {
  field("main").inert = isDetailOpen() && full.matches;
};

export function openDetail(uid) {
  if (!items.has(uid)) return;
  const wasOpen = isDetailOpen();
  openUid = uid;
  paintDetail();
  field("detailScroll").scrollTop = 0;
  field("detailGallery").scrollLeft = 0;
  selectCard(uid);
  keepCardInPlace(uid, () => { panel.hidden = false; });
  if (overlay.matches && !wasOpen) field("detailClose").focus({ focusVisible: document.activeElement.matches(":focus-visible") });
  paintCover();
}

export function closeDetail() {
  if (!isDetailOpen()) return;
  const uid = openUid;
  const hadFocus = panel.contains(document.activeElement) || document.activeElement === document.body;
  openUid = null;
  paintCover();
  keepCardInPlace(uid, () => { panel.hidden = true; });
  selectCard(null);
  if (hadFocus) focusCard(uid);
}

export function startDetail(actions) {
  ({ log, recheck } = actions);
  full.addEventListener("change", paintCover);
  field("detailClose").addEventListener("click", closeDetail);
  field("detailCopy").addEventListener("click", async () => {
    const item = items.get(openUid);
    if (!item) return;
    const copied = await copyText(field("detailCopy"), JSON.stringify({ ...item, raw: undefined }, null, 2));
    log(`${item.title}: ${copied ? "JSON copied" : "copy failed"}`);
  });
  field("detailRecheck").addEventListener("click", async () => {
    const item = items.get(openUid);
    const button = field("detailRecheck");
    if (!item || button.getAttribute("aria-disabled") === "true") return;
    button.setAttribute("aria-disabled", "true");
    button.textContent = "Checking";
    const done = await recheck(item);
    button.removeAttribute("aria-disabled");
    button.textContent = "Recheck";
    flash(button, done ? "Checked" : "Failed");
    if (done && openUid === item.uid) paintDetail();
  });
}
