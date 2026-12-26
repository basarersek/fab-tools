import { clearItems, countBy, DEFAULTS, filteredItems, items, loadItems } from "./catalog.js";
import { copyText, field, startControls } from "./dom.js";
import { closeDetail, isDetailOpen, openDetail, paintDetailChoices, startDetail } from "./detail.js";
import { renderFilters, startFilters } from "./filters.js";
import { renderGrid, resetPaging, setPageSize, startGrid } from "./grid.js";
import { addLog, forgetSync, logLines, paintSync, readLastSync, recheckItem, setNotice, startSyncing } from "./sync.js";

const SETTINGS_KEY = "fabLibrarySettings";
const REVOKE_WAIT_MS = 1000;
const JSON_INDENT = 2;
const numberFields = ["detailsAtOnce", "waitMs", "perPage"];
const smallScreen = matchMedia("(max-width: 820px)");

function clamped(id) {
  const input = field(id);
  const value = input.value.trim() === "" ? DEFAULTS[id] : Number(input.value);
  const most = input.max === "" ? Infinity : Number(input.max);
  return Math.min(most, Math.max(Number(input.min), Math.round(Number.isFinite(value) ? value : DEFAULTS[id])));
}

const readSettings = () => ({
  detailsAtOnce: clamped("detailsAtOnce"),
  waitMs: clamped("waitMs"),
  perPage: clamped("perPage"),
  cardSize: clamped("cardSize"),
  includeRaw: field("includeRaw").checked,
});

function paintSettings(settings) {
  for (const id of numberFields) field(id).value = settings[id];
  for (const button of document.querySelectorAll("[data-reset]")) {
    button.hidden = settings[button.dataset.reset] === DEFAULTS[button.dataset.reset];
  }
}

function saveSettings() {
  const settings = readSettings();
  paintSettings(settings);
  return chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

async function restoreSettings() {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
  for (const id of [...numberFields, "cardSize"]) field(id).value = stored[id] ?? DEFAULTS[id];
  field("includeRaw").checked = Boolean(stored.includeRaw);
  paintSettings(readSettings());
  setPageSize(clamped("perPage"));
}

function changePageSize() {
  setPageSize(clamped("perPage"));
  renderGrid();
}

function startSettings() {
  const panel = field("settings");
  panel.addEventListener("toggle", (event) => field("settingsToggle").setAttribute("aria-expanded", String(event.newState === "open")));
  for (const id of [...numberFields, "includeRaw", "cardSize"]) field(id).addEventListener("change", saveSettings);
  field("perPage").addEventListener("change", changePageSize);
  for (const button of document.querySelectorAll("[data-reset]")) {
    button.addEventListener("click", () => {
      const input = field(button.dataset.reset);
      input.value = DEFAULTS[button.dataset.reset];
      input.focus();
      saveSettings();
      if (input.id === "perPage") changePageSize();
    });
  }
  field("diagnostics").addEventListener("click", copyDiagnostics);
  field("clear").addEventListener("click", resetCatalog);
}

async function copyDiagnostics() {
  const all = [...items.values()];
  const count = (pick) => Object.fromEntries(countBy(all, pick));
  const report = {
    version: chrome.runtime.getManifest().version,
    browser: navigator.userAgent,
    settings: readSettings(),
    catalog: {
      total: all.length,
      byType: count((item) => [item.listingType]),
      byStatus: count((item) => [item.status || "ok"]),
      bySeller: count((item) => [item.seller]),
    },
    lastSync: await readLastSync(),
    log: logLines,
    sampleLibraryRecord: all.find((item) => item.raw)?.raw || null,
  };
  if (await copyText(field("diagnostics"), JSON.stringify(report, null, JSON_INDENT))) addLog("Diagnostics copied to the clipboard");
}

async function resetCatalog() {
  if (!confirm(`Delete all ${items.size} items from the local catalog? Your Fab library is not touched.`)) return;
  try {
    await clearItems();
  } catch (error) {
    addLog(`Reset failed: ${error?.message}`);
    setNotice("The catalog could not be deleted", "bad");
    return;
  }
  field("settings").hidePopover();
  closeDetail();
  await forgetSync();
  renderAll();
  addLog("Catalog cleared");
  field("emptySync").focus({ focusVisible: false });
}

function exportItems() {
  const includeRaw = field("includeRaw").checked;
  const list = filteredItems().map((item) => (includeRaw ? item : { ...item, raw: undefined }));
  const payload = { exportedAt: new Date().toISOString(), count: list.length, items: list };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, JSON_INDENT)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `fab-library-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_WAIT_MS);
  addLog(`Exported ${list.length} items`);
  setNotice(`Exported ${list.length} items`);
}

function guard(name, draw) {
  try {
    draw();
  } catch (error) {
    addLog(`${name} failed to draw: ${error.message}`);
    setNotice(`${name} failed to draw. ${error.message}`, "bad");
  }
}

function renderAll() {
  document.body.dataset.view = items.size ? "catalog" : "empty";
  field("empty").hidden = items.size > 0;
  guard("Filter panel", renderFilters);
  guard("Grid", () => renderGrid({ steady: true }));
  paintSync();
}

function filtersChanged() {
  resetPaging();
  guard("Grid", renderGrid);
  paintDetailChoices();
}

let sheetOpen = false;

function setSheet(open) {
  if (open === sheetOpen) return;
  sheetOpen = open;
  field("sidebar").classList.toggle("open", open);
  field("scrim").hidden = !open;
  field("filtersToggle").setAttribute("aria-expanded", String(open));
  for (const part of [field("main"), field("drawer")]) part.inert = open;
  if (open) field("filtersClose").focus({ focusVisible: false });
  else if (smallScreen.matches) field("filtersToggle").focus({ focusVisible: false });
}

function startSheet() {
  field("filtersToggle").addEventListener("click", () => {
    if (smallScreen.matches) setSheet(true);
  });
  field("filtersClose").addEventListener("click", () => setSheet(false));
  field("scrim").addEventListener("click", () => setSheet(false));
  smallScreen.addEventListener("change", () => setSheet(false));
}

function startKeys() {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    if (event.key === "/" && !event.ctrlKey && !event.altKey && !event.metaKey && !event.target.matches("input:not([type='checkbox'], [type='radio'], [type='range']), select, textarea")) {
      event.preventDefault();
      setSheet(false);
      field("search").focus();
      field("search").select();
    }
    if (event.key !== "Escape" || field("settings").matches(":popover-open")) return;
    if (event.target.matches("input[type='search']") && event.target.value) return;
    if (sheetOpen) setSheet(false);
    else if (isDetailOpen()) closeDetail();
  });
}

async function start() {
  startControls();
  await restoreSettings();
  startSettings();
  startSheet();
  startKeys();
  startFilters(filtersChanged);
  startGrid(openDetail);
  startDetail({ log: addLog, recheck: recheckItem });
  field("export").addEventListener("click", exportItems);
  await startSyncing({ changed: renderAll, readSettings });
  try {
    await loadItems();
  } catch (error) {
    addLog(`Catalog failed to open: ${error?.message}`);
    setNotice("The local catalog could not be opened", "bad");
  }
  renderAll();
}

start();
