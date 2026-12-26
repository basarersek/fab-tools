const PROGRESS_KEY = "fabClaimProgress";
const DONE_KEY = "fabClaimDone";
const FILTERS_KEY = "fabClaimFilters";
const START_KEY = "fabClaimStart";
const EXT_VERSION = chrome.runtime.getManifest().version;
const LIMITED_EXPLAIN = "Claims everything on the limited time free page. Takes the Professional license when it is free.";
const FAB_URL = "https://www.fab.com/";
const BLANK_URL = "about:blank";
const UPDATE_READY = "Update ready. Turn on Developer mode on the extensions page, then press reload there.";
const NO_ANSWER = "The Fab tab does not answer.";
const FAB_TOO_SLOW = "Fab did not open in time. Check your connection and try again.";
const FAB_NOT_LOADED = "Fab did not load. Check your connection and try again.";
const SIGN_IN = "Fab asks you to sign in. Sign in at fab.com, then try again.";
const FAB_TAB_CLOSED = "The Fab tab was closed before the claim started. Try again.";
const TOOLTIP_DELAY = 400;
const TOOLTIP_MARGIN = 8;
const TOOLTIP_GAP = 6;
const LOG_END_SLACK = 24;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START_TIMEOUT = MINUTE;
const START_POLL = 500;
const PING_TIMEOUT = 3 * SECOND;
const PROBLEM_LIMIT = 5 * SECOND;
const RESULTS = ["added", "owned", "skipped", "failed"];
const IDLE = { phase: "idle", found: 0, index: 0, added: 0, owned: 0, skipped: 0, failed: 0, log: [] };
let startPending = false;
let activeRun = false;
let limitedOwned = false;
let limitedChecking = true;
let limitedCheck = 0;
let limitedCount = 0;
let limitedError = "";
let limitedStep = "";
let runMode = "";
let dropState = "unknown";
let stopPending = false;
let resetPending = false;
let startRecord = null;
let startTimer = null;
let problemSince = 0;
let diskVersion = "";
let shownProgress = IDLE;
let hasProgress = false;
let hasDone = false;
let focusReturn = null;
let shownState = "";
let shownLog = [];

const fieldIds = [
  "query", "quixelOnly", "minRating", "minRatingCount", "hideMature", "watchLimited", "claimInBackground",
  "paceMinSec", "paceMaxSec", "batchPages", "parallelPages", "parallelChecks",
];
const defaults = { claimInBackground: true, paceMinSec: 2, paceMaxSec: 4, batchPages: 20, parallelPages: 4, parallelChecks: 8 };
const field = (id) => document.getElementById(id);
const groupBoxes = (name) => [...document.querySelectorAll(`input[name="${name}"]`)];
const clampInt = (id, min, max, fallback) =>
  Math.min(max, Math.max(min, Math.round(Number(field(id).value) || fallback)));

const capitalize = (name) => name[0].toUpperCase() + name.slice(1);

function setText(id, text) {
  const element = field(id);
  if (element.textContent !== String(text)) element.textContent = text;
}

function setView(name) {
  field("viewFilters").checked = name === "filters";
  field("viewActivity").checked = name === "activity";
  field("filters").hidden = name !== "filters";
  field("activity").hidden = name !== "activity";
  if (name === "activity") scrollLogToEnd();
}

for (const choice of document.querySelectorAll('input[name="view"]')) {
  choice.addEventListener("change", () => setView(choice.value));
}

field("advanced").addEventListener("toggle", () => {
  if (field("advanced").open) field("advanced").scrollIntoView({ block: "end" });
});

const resetButtons = [...document.querySelectorAll("button[data-target]")];

function paintResets() {
  for (const button of resetButtons) {
    button.hidden = Number(field(button.dataset.target).value) === defaults[button.dataset.target];
  }
}

for (const button of resetButtons) {
  const input = field(button.dataset.target);
  input.addEventListener("input", paintResets);
  button.addEventListener("click", () => {
    input.value = defaults[button.dataset.target];
    paintResets();
    input.focus();
  });
}

function paintStars(value) {
  for (const star of document.querySelectorAll(".star")) {
    star.classList.toggle("filled", Number(star.dataset.value) <= value);
    star.setAttribute("aria-pressed", Number(star.dataset.value) === value);
  }
}

field("stars").addEventListener("click", (event) => {
  const star = event.target.closest(".star");
  if (!star) return;
  const current = Number(field("minRating").value);
  const next = Number(star.dataset.value) === current ? 0 : Number(star.dataset.value);
  field("minRating").value = next;
  paintStars(next);
});

const tooltip = field("tooltip");
let tooltipTimer = null;
let tooltipOwner = null;

function showTooltip(target, described) {
  hideTooltip();
  tooltip.textContent = target.dataset.tip;
  tooltip.hidden = false;
  const box = target.getBoundingClientRect();
  const bubble = tooltip.getBoundingClientRect();
  const centered = box.left + box.width / 2 - bubble.width / 2;
  const left = Math.max(TOOLTIP_MARGIN, Math.min(centered, window.innerWidth - TOOLTIP_MARGIN - bubble.width));
  const above = box.top - bubble.height - TOOLTIP_GAP;
  const top = above < TOOLTIP_MARGIN ? box.bottom + TOOLTIP_GAP : above;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  tooltipOwner = described;
  tooltipOwner?.setAttribute("aria-describedby", "tooltip");
}

function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltip.hidden = true;
  tooltipOwner?.removeAttribute("aria-describedby");
  tooltipOwner = null;
}

for (const target of document.querySelectorAll("[data-tip]")) {
  let pressed = false;
  target.addEventListener("mouseenter", () => {
    clearTimeout(tooltipTimer);
    tooltipTimer = setTimeout(() => showTooltip(target), TOOLTIP_DELAY);
  });
  target.addEventListener("mouseleave", hideTooltip);
  target.addEventListener("pointerdown", () => {
    pressed = true;
    hideTooltip();
  });
  target.addEventListener("click", () => {
    pressed = false;
  });
  target.addEventListener("focusin", (event) => {
    if (!pressed && event.target.matches(":focus-visible")) showTooltip(target, event.target);
    pressed = false;
  });
  target.addEventListener("focusout", hideTooltip);
}

for (const button of document.querySelectorAll("button[data-group]")) {
  button.addEventListener("click", () => {
    const checked = button.dataset.select === "all";
    for (const box of groupBoxes(button.dataset.group)) box.checked = checked;
  });
}

function readFilters() {
  return {
    query: field("query").value.trim(),
    quixelOnly: field("quixelOnly").checked,
    listingTypes: groupBoxes("listingTypes").filter((box) => box.checked).map((box) => box.value),
    channels: groupBoxes("channels").filter((box) => box.checked).map((box) => box.value),
    minRating: Number(field("minRating").value) || 0,
    minRatingCount: Number(field("minRatingCount").value) || 0,
    hideMature: field("hideMature").checked,
    watchLimited: field("watchLimited").checked,
    claimInBackground: field("claimInBackground").checked,
    paceMinSec: Math.max(1, Number(field("paceMinSec").value) || defaults.paceMinSec),
    paceMaxSec: Math.max(1, Number(field("paceMaxSec").value) || defaults.paceMaxSec),
    batchPages: clampInt("batchPages", 1, 100, defaults.batchPages),
    parallelPages: clampInt("parallelPages", 1, 8, defaults.parallelPages),
    parallelChecks: clampInt("parallelChecks", 1, 16, defaults.parallelChecks),
  };
}

function writeFilters(filters) {
  for (const id of fieldIds) {
    const input = field(id);
    if (input.type === "checkbox") input.checked = Boolean(filters[id] ?? defaults[id]);
    else input.value = filters[id] ?? defaults[id] ?? "";
  }
  paintStars(Number(filters.minRating) || 0);
  paintResets();
  for (const name of ["listingTypes", "channels"]) {
    const chosen = new Set(filters[name] || []);
    for (const box of groupBoxes(name)) box.checked = chosen.has(box.value);
  }
}

async function restoreFilters() {
  const stored = await chrome.storage.local.get(FILTERS_KEY);
  if (stored[FILTERS_KEY]) writeFilters(stored[FILTERS_KEY]);
}

for (const id of ["watchLimited", "claimInBackground"]) {
  field(id).addEventListener("change", async () => {
    await chrome.storage.local.set({ [FILTERS_KEY]: readFilters() });
  });
}

async function getFabTab() {
  const tabs = await chrome.tabs.query({ url: "https://www.fab.com/*" });
  const eligible = tabs.filter((tab) => !tab.url?.includes("/payment/"));
  const stored = await chrome.storage.local.get(PROGRESS_KEY);
  const owner = eligible.find((tab) => tab.id === stored[PROGRESS_KEY]?.runnerTabId);
  return owner || eligible.sort((a, b) => a.id - b.id)[0] || null;
}

async function sendToTab(tab, message) {
  try {
    return await chrome.tabs.sendMessage(tab.id, { ...message, runnerTabId: tab.id });
  } catch {
    throw new Error(NO_ANSWER);
  }
}

function pingTab(tab) {
  let timer;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(NO_ANSWER)), PING_TIMEOUT);
  });
  return Promise.race([sendToTab(tab, { type: "ping" }), late]).finally(() => clearTimeout(timer));
}

async function sendToFab(message) {
  const tab = await getFabTab();
  if (!tab) throw new Error("No fab.com tab open yet.");
  return sendToTab(tab, message);
}

const isOutdated = () => Boolean(diskVersion) && diskVersion !== EXT_VERSION;

const isOpening = () =>
  Boolean(startRecord && !startRecord.error && !activeRun && Date.now() < startRecord.expires);

async function queueStart(tabId, filters, ownTab) {
  problemSince = 0;
  const id = `fab-claim-${crypto.randomUUID()}`;
  startRecord = { id, tabId, filters, ownTab, version: EXT_VERSION, expires: Date.now() + START_TIMEOUT };
  await chrome.storage.local.set({ [START_KEY]: startRecord });
  return id;
}

async function failStart(message) {
  startRecord = { error: message };
  await chrome.storage.local.set({ [START_KEY]: startRecord }).catch(() => {});
}

async function startInNewTab(filters) {
  const tab = await chrome.tabs.create({ url: BLANK_URL, active: false });
  const id = await queueStart(tab.id, filters, true);
  await chrome.tabs.update(tab.id, { url: `${FAB_URL}#${id}` });
}

async function startInTab(tab, filters) {
  let pong;
  try {
    pong = await pingTab(tab);
  } catch {
    if (tab.discarded || tab.status !== "loading") return false;
    await queueStart(tab.id, filters, false);
    return true;
  }
  if (pong?.revision !== 2) return false;
  const answer = await sendToTab(tab, { type: "start", filters, minVersion: EXT_VERSION }).catch(() => null);
  if (!answer?.ok) {
    if (pong.running) throw new Error(answer?.error || NO_ANSWER);
    return false;
  }
  if (!activeRun) setView("activity");
  activeRun = true;
  runMode = filters.mode;
  return true;
}

async function findStartProblem(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status !== "complete") return "";
    return tab.url?.startsWith(FAB_URL) ? FAB_NOT_LOADED : SIGN_IN;
  } catch {
    return FAB_TAB_CLOSED;
  }
}

async function checkStart() {
  const { id, tabId } = startRecord;
  const isTaken = await chrome.tabs.sendMessage(tabId, { type: "takeStart", tabId }).then(() => true, () => false);
  const problem = isTaken ? "" : await findStartProblem(tabId);
  if (!problem) problemSince = 0;
  else problemSince ||= Date.now();
  const isOver = problem === FAB_TAB_CLOSED || (problem && Date.now() - problemSince > PROBLEM_LIMIT);
  if (isOver && startRecord?.id === id && !activeRun) await failStart(problem);
}

async function explainLateStart() {
  if (!startRecord || startRecord.error || isOpening()) return;
  const { id, tabId } = startRecord;
  const problem = await findStartProblem(tabId);
  if (startRecord?.id === id) await failStart(problem || FAB_TOO_SLOW);
}

function watchStart() {
  if (startTimer || !isOpening()) return;
  startTimer = setTimeout(async () => {
    if (isOpening()) await checkStart();
    startTimer = null;
    await explainLateStart();
    if (isOpening()) watchStart();
    else if (startRecord) paintStart();
  }, START_POLL);
}

async function cancelStart() {
  const { tabId } = startRecord;
  try {
    await chrome.storage.local.set({ [START_KEY]: null });
    startRecord = null;
    await chrome.tabs.sendMessage(tabId, { type: "stop" }).catch(() => {});
    paintStart();
  } catch (error) {
    setStatus(error.message, "bad");
  }
}

function setStatus(text, tone = "", announce = true) {
  setText("status", text);
  field("status").dataset.tone = tone;
  if (announce) setText("announce", text);
}

const formatFound = (progress) => `${progress.found}${progress.moreToFind ? "+" : ""}`;

function findRunError(log) {
  const line = log.slice(-3).find((entry) => /^(Error: |Limited claim stopped: |Not logged in)/.test(entry));
  if (!line) return "";
  return line.includes("CSRF") ? SIGN_IN : line.replace(/^(Error|Limited claim stopped): /, "");
}

function describeRun(progress) {
  const place = `${progress.index} of ${formatFound(progress)}`;
  if (progress.running && stopPending) return ["Stopping after the current item"];
  switch (progress.phase) {
    case "idle": return ["Ready"];
    case "collecting": return [`Collecting listings, ${formatFound(progress)} found`];
    case "paused": return [`Paused at ${place}`, "warn"];
    case "action": return ["Fab needs you. Finish the step in the checkout tab.", "warn"];
    case "stopped": return [`Stopped at ${place}`];
    case "finished":
    case "error": {
      const reason = findRunError(progress.log);
      if (reason) return [reason, "bad"];
      if (progress.failed) return [`Finished, ${progress.failed} failed`, "bad"];
      return [`Finished, ${progress.added} added`, "good"];
    }
    default: return [progress.found ? `Claiming, ${place} done` : "Claiming"];
  }
}

function describeStart() {
  if (activeRun) return null;
  if (startPending) return ["Starting"];
  if (isOutdated() && !isOpening()) return [UPDATE_READY, "warn"];
  if (!startRecord) return null;
  if (startRecord.error) return [startRecord.error, "bad"];
  return isOpening() ? ["Opening Fab"] : [FAB_TOO_SLOW, "bad"];
}

function paintResults(progress) {
  const done = RESULTS.reduce((sum, name) => sum + progress[name], 0);
  const total = done + Math.max(0, progress.found - progress.index);
  field("results").dataset.shown = activeRun || total > 0;
  let reached = 0;
  for (const name of RESULTS) {
    reached += progress[name];
    field(`bar${capitalize(name)}`).style.transform = `scaleX(${total ? reached / total : 0})`;
    setText(`count${capitalize(name)}`, progress[name]);
  }
}

function scrollLogToEnd() {
  const box = field("log");
  box.scrollTop = box.scrollHeight;
}

function countDropped(previous, next) {
  let dropped = 0;
  while (previous.slice(dropped).some((line, index) => line !== next[index])) dropped++;
  return dropped;
}

function createLogLine(text) {
  const line = document.createElement("p");
  line.textContent = text;
  if (/: failed\b|^Error: |^Limited claim stopped: |^Not logged in/.test(text)) line.className = "bad";
  else if (!/: (added|ownership verified) \(/.test(text)) line.className = "note";
  return line;
}

function paintLog(lines) {
  const dropped = countDropped(shownLog, lines);
  const fresh = lines.slice(shownLog.length - dropped);
  if (!dropped && !fresh.length) return;
  const box = field("log");
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < LOG_END_SLACK;
  for (let index = 0; index < dropped; index++) box.firstElementChild.remove();
  box.append(...fresh.map(createLogLine));
  shownLog = [...lines];
  box.hidden = !lines.length;
  field("logEmpty").hidden = lines.length > 0;
  if (atEnd) scrollLogToEnd();
}

const isUsable = (button) => !button.hidden && !button.disabled;

function returnFocus() {
  if (!focusReturn || startPending || resetPending) return;
  const isLost = [document.body, focusReturn, null].includes(document.activeElement);
  const running = field("activity").hidden || field("log").hidden ? "viewActivity" : "log";
  const next = isOpening() ? "stop" : activeRun ? running : "start";
  if (isLost) (isUsable(focusReturn) ? focusReturn : field(next)).focus();
  focusReturn = null;
}

function paintButtons() {
  const buttons = ["start", "reset", "pauseResume", "stop", "claimLimited"].map(field);
  const focused = buttons.find((button) => button === document.activeElement);
  const [start, reset, pause, stop] = buttons;
  const busy = activeRun || isOpening();
  start.hidden = busy;
  start.disabled = startPending || busy || resetPending || isOutdated();
  reset.hidden = busy || !(hasProgress || hasDone);
  reset.disabled = startPending || resetPending;
  pause.hidden = !activeRun || runMode === "limited";
  pause.disabled = !activeRun || runMode === "limited" || stopPending;
  stop.hidden = !busy;
  stop.disabled = !busy || stopPending;
  paintLimitedButton();
  if (focused && !isUsable(focused)) focusReturn = focused;
  returnFocus();
}

function paintStatus() {
  const starting = describeStart();
  const [text, tone] = starting || describeRun(shownProgress);
  const state = starting ? text : shownProgress.phase;
  setStatus(text, tone, state !== shownState);
  shownState = state;
}

function paintStart() {
  paintStatus();
  paintButtons();
  if (!activeRun && limitedChecking) updateLimitedState();
  watchStart();
}

function render(progress) {
  const wasActive = activeRun;
  const shown = progress || IDLE;
  shownProgress = shown;
  activeRun = Boolean(progress?.running);
  hasProgress = Boolean(progress);
  runMode = progress?.mode || "";
  if (!activeRun) stopPending = false;
  if (progress?.mode === "limited" && progress.phase === "finished" && progress.found > 0 &&
    progress.index === progress.found && progress.added + progress.owned === progress.found) limitedOwned = true;
  limitedStep = activeRun && runMode === "limited" && progress.found
    ? `${Math.min(progress.index + 1, progress.found)} of ${progress.found}` : "";
  document.body.dataset.phase = shown.phase;
  paintStatus();
  paintResults(shown);
  paintLog(shown.log);
  field("pauseResume").textContent = shown.phase === "paused" ? "Resume" : "Pause";
  field("pauseResume").classList.toggle("primary", shown.phase === "paused");
  if (activeRun && !wasActive) setView("activity");
  paintButtons();
  if (!activeRun) updateLimitedState();
  watchStart();
}

async function checkDiskVersion() {
  try {
    const answer = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" });
    diskVersion = (await answer.json()).version || "";
  } catch {
    diskVersion = "";
  }
  if (isOutdated()) paintStart();
}

async function refresh() {
  const stored = await chrome.storage.local.get([PROGRESS_KEY, DONE_KEY, START_KEY]);
  hasDone = Boolean(stored[DONE_KEY]?.length);
  startRecord = stored[START_KEY] || null;
  await explainLateStart();
  let progress = stored[PROGRESS_KEY];
  const tab = await getFabTab().catch(() => null);
  const pong = tab ? await pingTab(tab).catch(() => null) : null;
  if (!pong?.running && progress?.running) {
    progress = { ...progress, running: false, phase: "stopped" };
    await chrome.storage.local.set({ [PROGRESS_KEY]: progress }).catch(() => {});
  }
  if (pong?.running && !progress?.running) {
    progress = {
      running: true, phase: "claiming", found: 0, index: 0, moreToFind: false,
      added: 0, owned: 0, skipped: 0, failed: 0, log: ["A claim is running in the Fab tab."],
    };
  }
  render(progress);
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes[DONE_KEY]) hasDone = Boolean(changes[DONE_KEY].newValue?.length);
  if (changes[START_KEY]) startRecord = changes[START_KEY].newValue || null;
  if (changes[PROGRESS_KEY]) {
    render(changes[PROGRESS_KEY].newValue);
    return;
  }
  if (changes[START_KEY]) paintStart();
  if (changes[DONE_KEY]) {
    paintButtons();
    updateLimitedState();
  }
});

function describeTicket() {
  if (activeRun && runMode === "limited") return { state: "claiming", text: "Claiming", count: limitedStep };
  const count = limitedCount ? `${limitedCount} ${limitedCount === 1 ? "item" : "items"}` : "";
  if (limitedOwned) return { state: "claimed", text: "Claimed", count, tip: "Every current limited time item is in your library." };
  if (startPending || activeRun || isOpening()) return { state: "busy", text: "Claim", count, tip: "Available again when the current run ends." };
  if (limitedChecking) return { state: "checking", text: "Checking", count: "" };
  return { state: "open", text: "Claim", count, tip: limitedError || LIMITED_EXPLAIN };
}

function paintLimitedButton() {
  const { state, text, count, tip } = describeTicket();
  const locked = startPending || activeRun || isOpening() || limitedOwned || limitedChecking || resetPending || isOutdated();
  field("claimLimited").disabled = locked;
  field("start").classList.toggle("primary", locked);
  field("ticket").dataset.state = state;
  field("claimSide").dataset.tip = tip || LIMITED_EXPLAIN;
  setText("claimText", text);
  setText("claimCount", count);
  field("claimCount").hidden = !count;
  paintDrop();
}

async function updateLimitedState() {
  const check = ++limitedCheck;
  const isStale = () => check !== limitedCheck || startPending || activeRun || isOpening();
  if (isStale()) return;
  limitedChecking = true;
  paintLimitedButton();
  try {
    const current = await FabLimited.promotion();
    const owned = await FabLimited.owned(current.uids);
    if (isStale()) return;
    limitedCount = current.uids.length;
    limitedError = "";
    limitedOwned = current.uids.length > 0 && owned.length === current.uids.length;
  } catch (error) {
    if (isStale()) return;
    limitedOwned = false;
    limitedError = error.message;
  }
  limitedChecking = false;
  paintLimitedButton();
}

function paintDrop() {
  const titles = {
    unknown: "Limited time free",
    counting: limitedOwned ? "Next limited time free in" : "Limited time free, ends in",
    passed: "Limited time free",
  };
  field("ticket").dataset.drop = dropState;
  setText("dropTitle", titles[dropState]);
  field("dropTime").hidden = dropState !== "counting";
  field("dropNote").hidden = dropState !== "passed";
  setText("dropNote", limitedOwned ? "New items soon" : "New items are out");
}

function paintCountdown(ms) {
  const pad = (value) => String(value).padStart(2, "0");
  setText("dropDays", Math.floor(ms / DAY));
  setText("dropHours", pad(Math.floor(ms / HOUR) % 24));
  setText("dropMinutes", pad(Math.floor(ms / MINUTE) % 60));
  setText("dropSeconds", pad(Math.floor(ms / SECOND) % 60));
}

function setDropState(state) {
  if (dropState === state) return;
  dropState = state;
  paintDrop();
}

async function refreshDrop() {
  try {
    const res = await chrome.runtime.sendMessage({ type: "getDrop" });
    const when = res?.when || 0;
    if (!when || when < Date.now()) {
      setDropState("unknown");
      return;
    }
    const tick = () => {
      const ms = when - Date.now();
      if (ms > 0) {
        paintCountdown(ms);
        setDropState("counting");
        return;
      }
      setDropState("passed");
      if (Date.now() - (refreshDrop.lastStateCheck || 0) > MINUTE) {
        refreshDrop.lastStateCheck = Date.now();
        updateLimitedState();
      }
    };
    tick();
    clearInterval(refreshDrop.timer);
    refreshDrop.timer = setInterval(tick, SECOND);
  } catch {
    setDropState("unknown");
  }
}

async function startClaim(mode) {
  if (startPending || activeRun || isOpening() || resetPending || isOutdated() || (mode === "limited" && limitedOwned)) return;
  startPending = true;
  limitedCheck++;
  paintStart();
  try {
    const filters = { ...readFilters(), mode };
    if (filters.paceMaxSec < filters.paceMinSec) filters.paceMaxSec = filters.paceMinSec;
    startRecord = null;
    await chrome.storage.local.set({ [FILTERS_KEY]: filters, [START_KEY]: null });
    const tab = await getFabTab();
    if (!tab || !(await startInTab(tab, filters))) await startInNewTab(filters);
  } catch (error) {
    await failStart(error.message);
  }
  startPending = false;
  if (activeRun) paintButtons();
  else paintStart();
}

field("filters").addEventListener("submit", (event) => {
  event.preventDefault();
  startClaim("search");
});

field("claimLimited").addEventListener("click", () => startClaim("limited"));
field("pauseResume").addEventListener("click", async () => {
  const resuming = field("pauseResume").textContent === "Resume";
  const filters = readFilters();
  if (filters.paceMaxSec < filters.paceMinSec) filters.paceMaxSec = filters.paceMinSec;
  await chrome.storage.local.set({ [FILTERS_KEY]: filters });
  try {
    await sendToFab(resuming ? { type: "resume", filters, minVersion: EXT_VERSION } : { type: "pause" });
  } catch {
    await refresh();
  }
});

field("stop").addEventListener("click", async () => {
  if (isOpening()) {
    await cancelStart();
    return;
  }
  stopPending = true;
  setStatus("Stopping after the current item");
  paintButtons();
  try {
    await sendToFab({ type: "stop" });
  } catch {
    stopPending = false;
    await refresh();
  }
});

field("reset").addEventListener("click", async () => {
  resetPending = true;
  paintButtons();
  setStatus("Clearing");
  try {
    await sendToFab({ type: "stop" });
    await new Promise((resolve) => setTimeout(resolve, SECOND));
  } catch {}
  try {
    await chrome.storage.local.remove([DONE_KEY, PROGRESS_KEY, START_KEY]);
    startRecord = null;
    hasDone = false;
    resetPending = false;
    render(null);
  } catch (error) {
    resetPending = false;
    setStatus(error.message, "bad");
    paintButtons();
  }
});

restoreFilters();
refresh().finally(checkDiskVersion);
refreshDrop();
updateLimitedState();
