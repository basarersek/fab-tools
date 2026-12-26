globalThis.previewPage = ({ data, sleep, toPage }) => {
  const HOUR = 3600000;
  const PAGE_SIZE = 24;
  const PAGE_WAIT = 300;
  const now = Date.now();
  const catalogs = {
    empty: () => [],
    normal: () => sampleLibrary(now),
    single: () => sampleLibrary(now).filter((item) => item.listingType === data.type),
    large: () => sampleLarge(now, data.count || 5000),
  };
  const catalog = catalogs[data.catalog || "normal"]();
  const account = new Map(catalog.map((item) => [item.uid, item]));
  const arrivals = data.catalog === "empty" ? sampleLibrary(now) : sampleArrivals(now, data.arrivals || 40);
  for (const item of arrivals) account.set(item.uid, item);

  let running = false;
  let paused = false;
  let stopping = false;
  let holding = false;
  let holdAt = data.holdAt || 0;

  const log = (line) => toPage({ type: "syncLog", line });

  async function waitWhilePaused() {
    while (paused && !stopping) await sleep(100);
  }

  async function holdIfAsked(progress) {
    if (!holdAt || progress.processed < holdAt) return;
    holding = true;
    while (holdAt && !stopping) await sleep(100);
    holding = false;
  }

  async function sync({ knownUids, full, settings }) {
    running = true;
    paused = false;
    stopping = false;
    const known = new Set(knownUids);
    const progress = { phase: "syncing", found: 0, known: 0, processed: 0, updated: 0, gone: 0, failed: 0 };
    const report = () => toPage({ type: "syncProgress", progress });
    report();
    log(full ? "Full resync: every item is fetched again." : "Sync: whole library list, details only for new items.");
    log("Library item keys: uid, listing, createdAt, entitlement");
    const pending = [];
    const everything = [...arrivals, ...catalog.filter((item) => !arrivals.includes(item))];
    for (const item of everything) {
      if (!full && known.has(item.uid)) progress.known++;
      else {
        progress.found++;
        pending.push(item);
      }
    }
    await sleep(PAGE_WAIT);
    report();
    while (pending.length && !stopping) {
      if (data.failAt !== undefined && progress.processed >= data.failAt) {
        log("Fab refused the request. Log in to fab.com and try again.");
        break;
      }
      await waitWhilePaused();
      if (stopping) break;
      const chunk = pending.splice(0, settings.detailsAtOnce);
      const items = chunk.map((item) => ({ ...item, syncedAt: new Date().toISOString() }));
      for (const item of items) {
        if (item.status === "gone") progress.gone++;
        else progress.updated++;
      }
      progress.processed += items.length;
      if (progress.processed % PAGE_SIZE === 0) log(`Library page ${progress.processed / PAGE_SIZE} read`);
      toPage({ type: "syncItems", items });
      report();
      await holdIfAsked(progress);
      await sleep(settings.waitMs);
    }
    progress.phase = stopping ? "stopped" : "finished";
    log(`Library list: ${progress.found + progress.known} items, ${progress.known} already in catalog.`);
    report();
    toPage({ type: "syncDone", progress });
    running = false;
  }

  async function recheck({ uid, library }) {
    await sleep(600);
    const item = account.get(uid);
    if (!item) return { ok: false, error: "Log in to fab.com first." };
    return { ok: true, item: { ...item, library: { ...item.library, ...library }, syncedAt: new Date().toISOString() } };
  }

  const handlers = {
    ping: () => ({ ok: true, running }),
    sync: (message) => {
      if (running) return { ok: false, error: "A sync is already running." };
      sync(message);
      return { ok: true };
    },
    recheck,
    pause: () => {
      paused = true;
      return { ok: true };
    },
    resume: () => {
      paused = false;
      holdAt = 0;
      return { ok: true };
    },
    stop: () => {
      stopping = true;
      paused = false;
      return { ok: true };
    },
  };

  const stored = { ...(data.stored || {}) };
  if (catalog.length) stored.fabLibraryMeta = { lastSync: new Date(now - (data.lastSyncHoursAgo ?? 5) * HOUR).toISOString() };

  return {
    stored,
    database: { name: "fab-library", version: 1, store: "assets", keyPath: "uid", items: catalog },
    content: (message) => handlers[message.type]?.(message),
    held: () => holding,
  };
};
