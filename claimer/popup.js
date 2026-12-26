const PROGRESS_KEY = "fabClaimProgress";
const DONE_KEY = "fabClaimDone";
const FILTERS_KEY = "fabClaimFilters";
const EXT_VERSION = chrome.runtime.getManifest().version;
const LIMITED_EXPLAIN = "Claims everything on the limited time free page. Takes the Professional license when it is free.";
const FAB_URL = "https://www.fab.com/";
const CONTENT_SCRIPT_RETRIES = 10;
const TOOLTIP_DELAY = 400;
const TOOLTIP_MARGIN = 8;
const TOOLTIP_GAP = 6;
const LOG_END_SLACK = 24;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RESULTS = ["added", "owned", "skipped", "failed"];
const NO_PROGRESS = { found: 0, index: 0, added: 0, owned: 0, skipped: 0, failed: 0, log: [] };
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
let hasProgress = false;
let hasDone = false;
let focusReturn = null;
let shownPhase = "";
let shownLog = [];

const fieldIds = [
  "query", "quixelOnly", "minRating", "minRatingCount", "hideMature", "watchLimited",
  "paceMinSec", "paceMaxSec", "batchPages", "parallelPages", "parallelChecks",
];
const defaults = { paceMinSec: 2, paceMaxSec: 4, batchPages: 20, parallelPages: 4, parallelChecks: 8 };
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
    if (input.type === "checkbox") input.checked = Boolean(filters[id]);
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

field("watchLimited").addEventListener("change", async () => {
  await chrome.storage.local.set({ [FILTERS_KEY]: readFilters() });
});

async function getFabTab(create = true) {
  const tabs = await chrome.tabs.query({ url: "https://www.fab.com/*" });
  const eligible = tabs.filter((tab) => !tab.url?.includes("/payment/"));
  const stored = await chrome.storage.local.get(PROGRESS_KEY);
  const owner = eligible.find((tab) => tab.id === stored[PROGRESS_KEY]?.runnerTabId);
  if (owner) return owner;
  if (eligible.length > 0) return eligible.sort((a, b) => a.id - b.id)[0];
  if (!create) return null;
  return chrome.tabs.create({ url: FAB_URL, active: false });
}

async function sendToFab(message, create = true) {
  const tab = await getFabTab(create);
  if (!tab) throw new Error("No fab.com tab open yet.");
  for (let attempt = 1; attempt <= CONTENT_SCRIPT_RETRIES; attempt++) {
    try {
      if (message.type === "start") {
        const pong = await chrome.tabs.sendMessage(tab.id, { type: "ping" });
        if (pong.revision !== 2) return { ok: false, error: "Reload the Fab tab after reloading the extension." };
      }
      return await chrome.tabs.sendMessage(tab.id, { ...message, runnerTabId: tab.id });
    } catch {
      if (!create || tab.status === "complete") {
        throw new Error("Reload the Fab tab, then press Start again.");
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("No answer from the fab.com tab. Reload it and try again.");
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
  return line.includes("CSRF") ? "Log in to fab.com, then press Start again." : line.replace(/^(Error|Limited claim stopped): /, "");
}

function describeRun(progress) {
  const place = `${progress.index} of ${formatFound(progress)}`;
  if (progress.running && stopPending) return ["Stopping after the current item"];
  switch (progress.phase) {
    case "idle": return ["Ready"];
    case "collecting": return [`Collecting listings, ${formatFound(progress)} found`];
    case "paused": return [`Paused at ${place}`, "warn"];
    case "action": return ["Open the Fab checkout tab and finish the check there.", "warn"];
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
  if (isLost) (isUsable(focusReturn) ? focusReturn : field(activeRun ? running : "start")).focus();
  focusReturn = null;
}

function paintButtons() {
  const buttons = ["start", "reset", "pauseResume", "stop", "claimLimited"].map(field);
  const focused = buttons.find((button) => button === document.activeElement);
  const [start, reset, pause, stop] = buttons;
  start.hidden = activeRun;
  start.disabled = startPending || activeRun || resetPending;
  reset.hidden = activeRun || !(hasProgress || hasDone);
  reset.disabled = startPending || resetPending;
  pause.hidden = !activeRun || runMode === "limited";
  pause.disabled = !activeRun || runMode === "limited" || stopPending;
  stop.hidden = !activeRun;
  stop.disabled = !activeRun || stopPending;
  paintLimitedButton();
  if (focused && !isUsable(focused)) focusReturn = focused;
  returnFocus();
}

function render(progress) {
  const wasActive = activeRun;
  const shown = progress || { ...NO_PROGRESS, phase: "idle" };
  activeRun = Boolean(progress?.running);
  hasProgress = Boolean(progress);
  runMode = progress?.mode || "";
  if (!activeRun) stopPending = false;
  if (progress?.mode === "limited" && progress.phase === "finished" && progress.found > 0 &&
    progress.index === progress.found && progress.added + progress.owned === progress.found) limitedOwned = true;
  limitedStep = activeRun && runMode === "limited" && progress.found
    ? `${Math.min(progress.index + 1, progress.found)} of ${progress.found}` : "";
  document.body.dataset.phase = shown.phase;
  const [text, tone] = describeRun(shown);
  setStatus(text, tone, shown.phase !== shownPhase);
  shownPhase = shown.phase;
  paintResults(shown);
  paintLog(shown.log);
  field("pauseResume").textContent = shown.phase === "paused" ? "Resume" : "Pause";
  field("pauseResume").classList.toggle("primary", shown.phase === "paused");
  if (activeRun && !wasActive) setView("activity");
  paintButtons();
  if (!activeRun) updateLimitedState();
}

async function refresh() {
  const stored = await chrome.storage.local.get([PROGRESS_KEY, DONE_KEY]);
  hasDone = Boolean(stored[DONE_KEY]?.length);
  let progress = stored[PROGRESS_KEY];
  try {
    const pong = await sendToFab({ type: "ping" }, false);
    if (!pong?.running && progress?.running) {
      progress = { ...progress, running: false, phase: "stopped" };
      await chrome.storage.local.set({ [PROGRESS_KEY]: progress });
    }
    if (pong?.running && !progress?.running) {
      progress = {
        running: true, phase: "claiming", found: 0, index: 0, moreToFind: false,
        added: 0, owned: 0, skipped: 0, failed: 0, log: ["A claim is running in the Fab tab."],
      };
    }
  } catch {}
  render(progress);
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes[DONE_KEY]) hasDone = Boolean(changes[DONE_KEY].newValue?.length);
  if (changes[PROGRESS_KEY]) {
    render(changes[PROGRESS_KEY].newValue);
  } else if (changes[DONE_KEY]) {
    paintButtons();
    updateLimitedState();
  }
});

function describeTicket() {
  if (activeRun && runMode === "limited") return { state: "claiming", text: "Claiming", count: limitedStep };
  const count = limitedCount ? `${limitedCount} ${limitedCount === 1 ? "item" : "items"}` : "";
  if (limitedOwned) return { state: "claimed", text: "Claimed", count, tip: "Every current limited time item is in your library." };
  if (startPending || activeRun) return { state: "busy", text: "Claim", count, tip: "Available again when the current run ends." };
  if (limitedChecking) return { state: "checking", text: "Checking", count: "" };
  return { state: "open", text: "Claim", count, tip: limitedError || LIMITED_EXPLAIN };
}

function paintLimitedButton() {
  const { state, text, count, tip } = describeTicket();
  const locked = startPending || activeRun || limitedOwned || limitedChecking || resetPending;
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
  if (startPending || activeRun) return;
  limitedChecking = true;
  paintLimitedButton();
  try {
    const current = await FabLimited.promotion();
    const owned = await FabLimited.owned(current.uids);
    if (check !== limitedCheck || startPending || activeRun) return;
    limitedCount = current.uids.length;
    limitedError = "";
    limitedOwned = current.uids.length > 0 && owned.length === current.uids.length;
  } catch (error) {
    if (check !== limitedCheck || startPending || activeRun) return;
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
  if (startPending || activeRun || resetPending || (mode === "limited" && limitedOwned)) return;
  startPending = true;
  limitedCheck++;
  paintButtons();
  setStatus("Starting");
  try {
    const filters = { ...readFilters(), mode };
    if (filters.paceMaxSec < filters.paceMinSec) filters.paceMaxSec = filters.paceMinSec;
    await chrome.storage.local.set({ [FILTERS_KEY]: filters });
    const answer = await sendToFab({ type: "start", filters, minVersion: EXT_VERSION });
    if (!answer?.ok) throw new Error(answer?.error || "Fab did not start the claim.");
    if (!activeRun) setView("activity");
    activeRun = true;
    runMode = mode;
  } catch (error) {
    setStatus(error.message, "bad");
  } finally {
    startPending = false;
    paintButtons();
    if (!activeRun && limitedChecking) updateLimitedState();
  }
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
  } catch (error) {
    setStatus(error.message, "bad");
  }
});

field("stop").addEventListener("click", async () => {
  stopPending = true;
  setStatus("Stopping after the current item");
  paintButtons();
  try {
    await sendToFab({ type: "stop" });
  } catch (error) {
    stopPending = false;
    setStatus(error.message, "bad");
    paintButtons();
  }
});

field("reset").addEventListener("click", async () => {
  resetPending = true;
  paintButtons();
  setStatus("Clearing");
  try {
    await sendToFab({ type: "stop" }, false);
    await new Promise((resolve) => setTimeout(resolve, SECOND));
  } catch {}
  try {
    await chrome.storage.local.remove([DONE_KEY, PROGRESS_KEY]);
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
refresh();
refreshDrop();
updateLimitedState();
