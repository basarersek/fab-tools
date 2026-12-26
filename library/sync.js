import { formatNumber, formatTime, items, saveItems } from "./catalog.js";
import { announce, field, setText } from "./dom.js";

const META_KEY = "fabLibraryMeta";
const FAB_URL = "https://www.fab.com/";
const FAB_PAGES = "https://www.fab.com/*";
const CONTENT_SCRIPT_RETRIES = 10;
const RETRY_WAIT_MS = 500;
const RENDER_WAIT_MS = 1000;
const MAX_LOG_LINES = 300;
const REFUSED = "Fab refused the request.";
const ERROR_PREFIX = "Error: ";
const running = new Set(["syncing", "paused", "stopping"]);

export const logLines = [];
let phase = "idle";
let progress = null;
let failure = "";
let notice = null;
let lastSync = null;
let onItems = () => {};
let renderTimer = null;

const isRunning = () => running.has(phase);

export function addLog(line) {
  logLines.push(line);
  if (logLines.length > MAX_LOG_LINES) logLines.shift();
  if (!field("log").hidden) paintLog();
}

function paintLog() {
  const box = field("log");
  box.textContent = logLines.join("\n");
  box.scrollTop = box.scrollHeight;
}

const count = (value, word) => (value ? [`${formatNumber(value)} ${word}`] : []);
const results = () => [
  ...count(progress?.updated, "updated"),
  ...count(progress?.gone, "unlisted"),
  ...count(progress?.failed, "failed"),
].join(", ");

function place() {
  if (!progress?.found) return "";
  return `${formatNumber(progress.processed)} of ${formatNumber(progress.found)} items`;
}

const describe = {
  idle: () => ({ text: lastSync && items.size ? `Last sync ${formatTime(lastSync)}` : "" }),
  syncing: () => {
    const already = count(progress?.known, "already here");
    if (!place()) return { text: ["Reading your library", ...already].join(", ") };
    return { text: [`Syncing ${place()}`, ...already, ...count(progress.failed, "failed")].join(", ") };
  },
  paused: () => ({ text: place() ? `Paused at ${place()}` : "Paused", tone: "warn" }),
  stopping: () => ({ text: "Stopping after the current group" }),
  finished: () => ({ text: `Sync finished, ${results() || "nothing new"}`, tone: progress?.failed ? "warn" : "good" }),
  stopped: () => ({ text: `Sync stopped, ${results() || "nothing updated"}`, tone: "warn" }),
  failed: () => ({
    text: `Sync failed. ${failure}${results() ? ` Before that, ${results()}.` : ""}`,
    tone: "bad",
    login: failure.startsWith(REFUSED),
  }),
};

function paintStatus() {
  const { text, tone = "", login = false } = (!isRunning() && notice) || describe[phase]();
  setText(field("status"), text);
  field("status").title = text;
  field("statusBar").dataset.tone = tone;
  field("statusIcon").toggleAttribute("hidden", tone !== "bad");
  field("statusLink").hidden = !login;
  const share = progress?.found ? Math.min(1, progress.processed / progress.found) : 0;
  field("progress").hidden = !isRunning();
  field("progress").setAttribute("aria-valuenow", Math.round(share * 100));
  field("progressFill").style.transform = `scaleX(${share})`;
}

export function setNotice(text, tone = "") {
  notice = { text, tone };
  paintStatus();
}

function paintControls() {
  const busy = isRunning();
  const empty = !items.size;
  const paused = phase === "paused";
  const hadFocus = ["sync", "pauseResume", "stop", "emptySync"].includes(document.activeElement?.id);
  field("sync").hidden = busy || empty;
  field("pauseResume").hidden = !busy || phase === "stopping";
  field("pauseResume").classList.toggle("primary", paused);
  field("detailOpen").classList.toggle("primary", !paused);
  setText(field("pauseResume"), paused ? "Resume" : "Pause");
  field("stop").hidden = !busy;
  field("stop").disabled = phase === "stopping";
  field("export").hidden = empty;
  field("emptyTitle").hidden = busy;
  field("emptyBusy").hidden = !busy;
  field("emptySync").hidden = busy;
  if (hadFocus && !document.activeElement?.checkVisibility()) {
    [field("pauseResume"), field("sync"), field("emptySync")].find((button) => button.checkVisibility())?.focus({ focusVisible: false });
  }
}

export function paintSync() {
  paintControls();
  paintStatus();
}

function setPhase(next) {
  if (phase !== next) notice = null;
  phase = next;
  paintSync();
  announce(field("status").textContent);
}

function fail(message) {
  failure = message;
  addLog(message);
  setPhase("failed");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fabTab() {
  const [tab] = await chrome.tabs.query({ url: FAB_PAGES });
  return tab || chrome.tabs.create({ url: FAB_URL, active: false });
}

async function sendToFab(message) {
  const tab = await fabTab();
  for (let attempt = 1; attempt <= CONTENT_SCRIPT_RETRIES; attempt++) {
    try {
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] }).catch(() => {});
      await sleep(RETRY_WAIT_MS);
    }
  }
  throw new Error("No answer from the fab.com tab. Reload it and try again.");
}

async function startSync(settings, full) {
  if (isRunning()) return;
  progress = null;
  failure = "";
  setPhase("syncing");
  try {
    const answer = await sendToFab({ type: "sync", knownUids: [...items.keys()], full, settings });
    if (!answer.ok) throw new Error(answer.error);
  } catch (error) {
    fail(error.message);
  }
}

async function control(type, next) {
  const before = phase;
  setPhase(next);
  try {
    await sendToFab({ type });
  } catch (error) {
    if (phase !== next) return;
    addLog(error.message);
    setPhase(before);
    announce(error.message);
  }
}

export async function recheckItem(item) {
  try {
    const answer = await sendToFab({ type: "recheck", uid: item.uid, library: item.library });
    if (!answer.ok) throw new Error(answer.error);
    await saveItems([answer.item]);
    onItems();
    addLog(`${item.title}: rechecked, ${answer.item.status}`);
    setNotice(`${item.title} rechecked`);
    return true;
  } catch (error) {
    addLog(`${item.title}: recheck failed, ${error.message}`);
    setNotice(`Recheck failed. ${error.message}`, "bad");
    return false;
  }
}

function scheduleRender() {
  renderTimer ??= setTimeout(() => {
    renderTimer = null;
    onItems();
  }, RENDER_WAIT_MS);
}

async function receiveItems(incoming) {
  try {
    await saveItems(incoming);
    scheduleRender();
  } catch (error) {
    failure = `The catalog could not be saved. ${error?.message || ""}`.trim();
    addLog(failure);
  }
}

function readFailure(line) {
  if (line.startsWith(REFUSED)) return line;
  return line.startsWith(ERROR_PREFIX) ? line.slice(ERROR_PREFIX.length) : "";
}

const receivers = {
  syncItems: ({ items: incoming }) => receiveItems(incoming),
  syncLog: ({ line }) => {
    if (isRunning()) failure = readFailure(line) || failure;
    addLog(line);
  },
  syncProgress: (message) => {
    progress = message.progress;
    if (!isRunning() && progress.phase === "syncing") setPhase("syncing");
    else paintStatus();
  },
  syncDone: (message) => {
    progress = message.progress;
    addLog(`${progress.phase}: ${progress.updated} updated, ${progress.gone} gone, ${progress.failed} failed`);
    if (!failure) {
      lastSync = new Date().toISOString();
      chrome.storage.local.set({ [META_KEY]: { lastSync } });
    }
    setPhase(failure ? "failed" : progress.phase);
    onItems();
  },
};

export async function readLastSync() {
  lastSync = (await chrome.storage.local.get(META_KEY))[META_KEY]?.lastSync || null;
  return lastSync;
}

export async function forgetSync() {
  await chrome.storage.local.remove(META_KEY);
  lastSync = null;
  notice = null;
  if (isRunning()) return;
  progress = null;
  setPhase("idle");
}

export async function startSyncing({ changed, readSettings }) {
  onItems = changed;
  chrome.runtime.onMessage.addListener((message) => {
    receivers[message.type]?.(message);
  });
  const begin = () => startSync(readSettings(), field("fullResync").checked);
  field("sync").addEventListener("click", begin);
  field("emptySync").addEventListener("click", begin);
  field("pauseResume").addEventListener("click", () => (phase === "paused" ? control("resume", "syncing") : control("pause", "paused")));
  field("stop").addEventListener("click", () => control("stop", "stopping"));
  field("logToggle").addEventListener("click", () => {
    const open = field("log").hidden;
    field("log").hidden = !open;
    field("logToggle").setAttribute("aria-expanded", String(open));
    if (open) paintLog();
  });
  await readLastSync();
  paintSync();
}
