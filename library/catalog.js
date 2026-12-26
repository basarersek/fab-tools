const DB_NAME = "fab-library";
const STORE = "assets";
const DAY_MS = 86400000;

export const DEFAULTS = { detailsAtOnce: 4, waitMs: 300, perPage: 300, cardSize: 210 };

const typeLabels = {
  "3d-model": "3D model",
  material: "Material",
  hdri: "HDRI",
  decal: "Decal",
  brush: "Brush",
  animation: "Animation",
  vfx: "VFX",
  audio: "Audio",
  ui: "UI",
  "game-template": "Game template",
  "game-system": "Game system",
  "tool-and-plugin": "Tool and plugin",
  "tutorials-examples": "Tutorials",
};

export const formatGroups = ["Game engines", "3D programs", "3D exchange", "Materials", "Other"];
const OTHER_GROUP = "Other";
const formats = {
  "unreal-engine": { name: "Unreal Engine", group: "Game engines", mark: true },
  unity: { name: "Unity", group: "Game engines", mark: true },
  uefn: { name: "UEFN", group: "Game engines", mark: true },
  animationblueprint: { name: "Animation Blueprint", group: "Game engines" },
  "animation-blueprint": { name: "Animation Blueprint", group: "Game engines" },
  "3ds-max": { name: "3ds Max", group: "3D programs", mark: true },
  blender: { name: "Blender", group: "3D programs", mark: true },
  "cinema-4d": { name: "Cinema 4D", group: "3D programs", mark: true },
  maya: { name: "Maya", group: "3D programs", mark: true },
  "z-brush": { name: "ZBrush", group: "3D programs", mark: true },
  fbx: { name: "FBX", group: "3D exchange" },
  glb: { name: "GLB", group: "3D exchange" },
  gltf: { name: "GLTF", group: "3D exchange" },
  obj: { name: "OBJ", group: "3D exchange" },
  usd: { name: "USD", group: "3D exchange" },
  usdz: { name: "USDZ", group: "3D exchange" },
  "texture-set": { name: "Texture Set", group: "Materials" },
  metahuman: { name: "MetaHuman", group: OTHER_GROUP },
  image: { name: "Image", group: OTHER_GROUP },
  "additional-files": { name: "Additional files", group: OTHER_GROUP },
  "converted-files": { name: "Converted files", group: OTHER_GROUP },
};

const prettyCode = (code) =>
  code.replace(/[-_]/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().replace(/^./, (letter) => letter.toUpperCase());

export const typeName = (type) => (type ? typeLabels[type] || prettyCode(type) : "");
export const typeIcon = (type) => (Object.hasOwn(typeLabels, type) ? `type-${type}` : "type-none");
export const formatName = (code) => formats[code]?.name || prettyCode(code);
export const formatGroup = (code) => formats[code]?.group || OTHER_GROUP;
export const formatMark = (code) => (formats[code]?.mark ? `mark-${code}` : null);

export const isGone = (item) => Boolean(item.status) && item.status !== "ok";
export const statusName = (item) => {
  if (!isGone(item)) return "In library";
  return item.status === "gone" ? "Unlisted" : prettyCode(item.status);
};
const statusNotes = {
  gone: "The seller removed this product from the store. You still own it and can download it from your Fab library.",
  "not owned": "Fab no longer lists this product in your library. Check your Fab library, then recheck here.",
};
export const statusNote = (item) => (isGone(item) ? statusNotes[item.status] || "" : "");

const numbers = new Intl.NumberFormat("en");
export const formatNumber = (value) => numbers.format(value);
const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const times = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const formatWith = (format) => (value) => {
  const date = new Date(value ?? NaN);
  return Number.isNaN(date.getTime()) ? "" : format.format(date);
};
export const formatDate = formatWith(dates);
export const formatTime = formatWith(times);

export const items = new Map();
let version = 0;
export const catalogVersion = () => version;

let connection = null;

function openDatabase() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "uid" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}

async function transaction(mode, work) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const running = database.transaction(STORE, mode);
    const request = work(running.objectStore(STORE));
    running.oncomplete = () => resolve(request?.result);
    running.onerror = () => reject(running.error);
    running.onabort = () => reject(running.error);
  });
}

export async function loadItems() {
  for (const item of await transaction("readonly", (store) => store.getAll())) items.set(item.uid, item);
  version++;
}

function mergeItem(item) {
  const existing = items.get(item.uid);
  if (!existing) return item;
  const raw = item.raw ?? existing.raw;
  if (item.status !== "gone") return { ...item, raw };
  const title = existing.title && existing.title !== item.uid ? existing.title : item.title;
  return { ...existing, title, status: item.status, syncedAt: item.syncedAt, library: item.library, raw };
}

export async function saveItems(incoming) {
  const merged = incoming.map(mergeItem);
  await transaction("readwrite", (store) => {
    for (const item of merged) store.put(item);
  });
  for (const item of merged) items.set(item.uid, item);
  version++;
}

export async function clearItems() {
  await transaction("readwrite", (store) => store.clear());
  items.clear();
  version++;
}

const initialFilters = () => ({
  text: "",
  types: new Set(),
  formats: new Set(),
  licenses: new Set(),
  sellers: new Set(),
  tags: new Set(),
  addedSince: "",
  status: "ok",
  hideMature: true,
});
export const filters = { ...initialFilters(), sort: "acquired" };
export const resetFilters = () => Object.assign(filters, initialFilters());

const derived = new WeakMap();

function facts(item) {
  let known = derived.get(item);
  if (!known) {
    known = {
      text: [item.title, item.seller, item.category?.path, item.tags.join(" "), item.description].join(" ").toLowerCase(),
      acquired: Date.parse(item.library?.acquiredAt || ""),
    };
    derived.set(item, known);
  }
  return known;
}

export const acquiredStamp = (item) => facts(item).acquired;
export const addedWithin = (item, days) => acquiredStamp(item) >= Date.now() - days * DAY_MS;

function matcher() {
  const { types, sellers, licenses, formats: codes, addedSince, status, hideMature } = filters;
  const tags = [...filters.tags];
  const words = filters.text.split(/\s+/).filter(Boolean);
  return (item) => {
    if (status === "ok" && isGone(item)) return false;
    if (status === "gone" && !isGone(item)) return false;
    if (hideMature && item.isMature) return false;
    if (types.size && !types.has(item.listingType)) return false;
    if (sellers.size && !sellers.has(item.seller)) return false;
    if (licenses.size && !licenses.has(item.library?.license)) return false;
    if (codes.size && !item.formats.some((code) => codes.has(code))) return false;
    if (tags.length && !tags.every((tag) => item.tags.includes(tag))) return false;
    if (addedSince && !addedWithin(item, Number(addedSince))) return false;
    return !words.length || words.every((word) => facts(item).text.includes(word));
  };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const titleRank = (title) => {
  const first = (title || "").trim().charAt(0);
  if (/\p{L}/u.test(first)) return 0;
  return /\p{Nd}/u.test(first) ? 1 : 2;
};
const acquiredText = (item) => String(item.library?.acquiredAt || item.syncedAt);
const byAcquired = (a, b) => acquiredText(b).localeCompare(acquiredText(a));
const byTitle = (a, b) => titleRank(a.title) - titleRank(b.title) || collator.compare(a.title || "", b.title || "");
const byType = (a, b) => String(a.listingType).localeCompare(String(b.listingType)) || byTitle(a, b);
const sorters = { acquired: byAcquired, title: byTitle, type: byType };

let sorted = { version: -1, lists: {} };

export function sortedItems(sort = filters.sort) {
  if (sorted.version !== version) sorted = { version, lists: {} };
  sorted.lists[sort] ??= [...items.values()].sort(sorters[sort]);
  return sorted.lists[sort];
}

export const filteredItems = () => sortedItems().filter(matcher());
export const countedItems = () => sortedItems("acquired").filter((item) =>
  (filters.status !== "ok" || !isGone(item)) && !(filters.hideMature && item.isMature));

export function countBy(list, pick) {
  const counts = new Map();
  for (const item of list) {
    for (const key of pick(item)) {
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}
