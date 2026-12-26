globalThis.previewPage = ({ data, storage, sleep }) => {
  const PROGRESS_KEY = "fabClaimProgress";
  const DONE_KEY = "fabClaimDone";
  const FILTERS_KEY = "fabClaimFilters";
  const START_KEY = "fabClaimStart";
  const MAX_LOG_LINES = 300;
  const PAGE_SIZE = 24;
  const SEARCH_PAGES = 3;
  const TICK = 350;
  const HOUR = 3600000;
  const outcomes = ["added", "added", "owned", "added", "skipped", "added", "owned", "failed", "added", "added"];
  const promotion = sampleNames.slice(0, 5).map((title, index) => ({ uid: sampleUid(index), title }));
  const ownedUids = new Set(data.limited === "claimed" ? promotion.map((item) => item.uid) : []);

  let paused = data.progress?.phase === "paused";
  let stopping = false;
  let running = Boolean(data.progress?.running);
  let looping = false;
  let progress = data.progress ? structuredClone(data.progress) : null;

  const save = () => storage.set({ [PROGRESS_KEY]: progress });

  async function log(line) {
    progress.log.push(line);
    if (progress.log.length > MAX_LOG_LINES) progress.log.shift();
    await save();
  }

  async function beat(ms = TICK) {
    await sleep(ms);
    while (paused && !stopping) await sleep(TICK);
    return !stopping;
  }

  async function collect() {
    progress.phase = "collecting";
    await log("Search: /i/listings/search?is_free=1&seller=Quixel+Megascans");
    for (let page = 0; page < SEARCH_PAGES; page++) {
      if (!(await beat())) return;
      progress.found += PAGE_SIZE;
      await save();
    }
    progress.moreToFind = false;
    await log(`Batch of ${progress.found} listings found, ${progress.found} so far`);
  }

  async function claimSearch() {
    if (progress.phase === "collecting" || progress.found === 0) await collect();
    while (progress.index < progress.found) {
      if (!(await beat())) return;
      progress.phase = "claiming";
      const title = sampleNames[progress.index % sampleNames.length];
      const outcome = outcomes[progress.index % outcomes.length];
      progress[outcome]++;
      progress.index++;
      if (outcome === "skipped") progress.filtered++;
      if (outcome === "added") await log(`${title}: added (Professional)`);
      else if (outcome === "failed") await log(`${title}: failed 400: This listing is not available in your region.`);
      else await save();
    }
  }

  async function claimLimited() {
    if (!progress.log.length) await log("Limited time free: search filters do not apply, only the wait setting.");
    progress.found = promotion.length;
    progress.moreToFind = false;
    await log(`Current promotion: ${promotion.length} listings.`);
    while (progress.index < progress.found) {
      if (!(await beat())) return;
      const item = promotion[progress.index];
      if (ownedUids.has(item.uid)) {
        progress.owned++;
        progress.index++;
        await save();
        continue;
      }
      progress.phase = "claiming";
      await log(`${item.title}: opening free Professional checkout.`);
      if (!(await beat(TICK * 3))) return;
      if (progress.index === 1) {
        progress.phase = "action";
        await log("Finish the security check in the Fab checkout tab.");
        if (!(await beat(TICK * 8))) return;
        progress.phase = "claiming";
      }
      ownedUids.add(item.uid);
      progress.added++;
      progress.index++;
      await log(`${item.title}: ownership verified (Professional).`);
    }
  }

  async function loop() {
    if (looping) return;
    looping = true;
    await (progress.mode === "limited" ? claimLimited() : claimSearch());
    progress.phase = stopping ? "stopped" : progress.failed ? "error" : "finished";
    await log(`${progress.phase}: ${progress.added} added, ${progress.owned} already owned, ${progress.failed} failed.`);
    await log(`Skipped ${progress.skipped}: ${progress.filtered} cut by your filters, ${progress.doneEarlier} claimed in an earlier run, ${progress.notFree} not free, ${progress.repeated} sent twice by Fab.`);
    running = false;
    looping = false;
    progress.running = false;
    await save();
  }

  function start(message) {
    if (running) return { ok: false, error: "Already running in this tab." };
    running = true;
    stopping = false;
    paused = false;
    progress = {
      running: true, runnerTabId: message.runnerTabId, mode: message.filters.mode, phase: "collecting",
      found: 0, index: 0, moreToFind: true, added: 0, owned: 0, skipped: 0, doneEarlier: 0,
      filtered: 0, notFree: 0, repeated: 0, failed: 0, log: [],
    };
    save();
    loop();
    return { ok: true };
  }

  async function takeStart({ tabId }) {
    const waiting = (await storage.get(START_KEY))[START_KEY];
    if (data.slowTab || !waiting?.filters || running) return;
    await storage.set({ [START_KEY]: null });
    start({ runnerTabId: tabId, filters: waiting.filters });
  }

  const handlers = {
    takeStart,
    ping: () => ({ ok: true, running, revision: 2 }),
    start,
    pause: () => {
      paused = true;
      if (progress) {
        progress.phase = "paused";
        save();
      }
      return { ok: true };
    },
    resume: () => {
      paused = false;
      if (running) {
        progress.phase = "claiming";
        save();
        loop();
      }
      return { ok: true };
    },
    stop: () => {
      stopping = true;
      paused = false;
      if (running) loop();
      return { ok: true };
    },
  };

  function promotionPage() {
    const blade = {
      uid: "promotion", title: "Limited time free", isLimitedFreeContent: true,
      tiles: data.limited === "none" ? [] : promotion.map((listing) => ({ listing })),
    };
    const json = JSON.stringify({ "/i/blades/free_content_blade": blade });
    return new Response(`<script id="js-json-data-prefetched-data" type="application/json">${json}</script>`, {
      headers: { "Content-Type": "text/html" },
    });
  }

  const stored = { ...(data.stored || {}) };
  if (progress) stored[PROGRESS_KEY] = structuredClone(progress);
  if (data.filters) stored[FILTERS_KEY] = data.filters;
  if (data.done) stored[DONE_KEY] = data.done;
  const dropAt = data.dropInHours ? Date.now() + data.dropInHours * HOUR : 0;

  return {
    stored,
    background: (message) => (message.type === "getDrop" ? { when: dropAt } : undefined),
    content: (message) => handlers[message.type]?.(message),
    fab: async (url) => {
      if (data.limited === "checking") return new Promise(() => {});
      if (data.limited === "error") return new Response("", { status: 403 });
      if (url.pathname === "/limited-time-free") return promotionPage();
      if (url.pathname === "/i/users/me/listings-states") {
        return Response.json(url.searchParams.getAll("listing_ids").map((uid) => ({ uid, acquired: ownedUids.has(uid) })));
      }
      return new Response("", { status: 404 });
    },
  };
};
