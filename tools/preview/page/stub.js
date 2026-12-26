(() => {
  const STEP_TIMEOUT = 5000;
  const SESSION_KEY = "previewDatabase";
  const FAB = "https://www.fab.com";
  const parameters = new URLSearchParams(location.search);
  const { extension, manifest, scenarios } = previewData;
  const name = parameters.get("scenario") || Object.keys(scenarios)[0];
  const scenario = scenarios[name] || { data: {}, steps: [] };
  const data = scenario.data || {};
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  if (!scenarios[name]) console.error(`Unknown scenario ${name}`);

  function createEvent() {
    const listeners = new Set();
    return {
      addListener: (listener) => listeners.add(listener),
      removeListener: (listener) => listeners.delete(listener),
      hasListener: (listener) => listeners.has(listener),
      emit: (...values) => listeners.forEach((listener) => listener(...values)),
    };
  }

  const storageChanged = createEvent();
  const runtimeMessage = createEvent();
  const stored = new Map();

  function announce(changes) {
    if (Object.keys(changes).length) queueMicrotask(() => storageChanged.emit(changes, "local"));
  }

  const storage = {
    async get(keys = null) {
      const fallback = keys && typeof keys === "object" && !Array.isArray(keys) ? keys : {};
      const wanted = keys === null ? [...stored.keys()] : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const result = {};
      for (const key of wanted) {
        if (stored.has(key)) result[key] = structuredClone(stored.get(key));
        else if (key in fallback) result[key] = fallback[key];
      }
      return result;
    },
    async set(values) {
      const changes = {};
      for (const [key, value] of Object.entries(values)) {
        if (JSON.stringify(stored.get(key)) === JSON.stringify(value)) continue;
        changes[key] = { oldValue: stored.get(key), newValue: structuredClone(value) };
        stored.set(key, structuredClone(value));
      }
      announce(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const key of [keys].flat()) {
        if (!stored.has(key)) continue;
        changes[key] = { oldValue: stored.get(key) };
        stored.delete(key);
      }
      announce(changes);
    },
    async clear() {
      await storage.remove([...stored.keys()]);
    },
  };

  const page = previewPage({ data, storage, sleep, toPage: (message) => runtimeMessage.emit(structuredClone(message), {}, () => {}) });
  for (const [key, value] of Object.entries(page.stored || {})) stored.set(key, value);

  const fabTab = { id: 1, windowId: 1, index: 0, active: false, status: "complete", url: `${FAB}/` };
  const tabs = data.fabTab === false ? [] : [fabTab];

  Object.defineProperty(window, "chrome", {
    configurable: true,
    value: {
      runtime: {
        id: "preview",
        getManifest: () => structuredClone(manifest),
        getURL: (path) => new URL(path, `${location.origin}/${extension}/`).href,
        sendMessage: async (message) => page.background?.(structuredClone(message)),
        onMessage: runtimeMessage,
      },
      storage: { local: storage, onChanged: storageChanged },
      tabs: {
        query: async () => structuredClone(tabs),
        create: async () => {
          if (!tabs.length) tabs.push(fabTab);
          return structuredClone(fabTab);
        },
        sendMessage: async (id, message) => {
          if (!tabs.some((tab) => tab.id === id)) throw new Error("Could not establish connection.");
          return page.content(structuredClone(message));
        },
      },
      scripting: { executeScript: async () => [] },
    },
  });

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin === location.origin || url.protocol === "blob:" || url.protocol === "data:") return realFetch(input, options);
    if (url.origin === FAB && page.fab) return page.fab(url);
    throw new TypeError("Outside requests are blocked in the preview.");
  };

  window.open = () => null;
  document.addEventListener("click", (event) => {
    const link = event.target.closest?.("a[href]");
    if (link && /^https?:$/.test(link.protocol) && link.origin !== location.origin) event.preventDefault();
  });

  if (!parameters.has("keep")) localStorage.clear();
  const lastDatabase = sessionStorage.getItem(SESSION_KEY);
  if (lastDatabase) indexedDB.deleteDatabase(lastDatabase);
  const suffix = crypto.randomUUID();
  const openDatabase = indexedDB.open.bind(indexedDB);
  indexedDB.open = (database, version) => openDatabase(`${database} ${suffix}`, version);
  if (page.database) {
    sessionStorage.setItem(SESSION_KEY, `${page.database.name} ${suffix}`);
    const request = indexedDB.open(page.database.name, page.database.version);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(page.database.store, { keyPath: page.database.keyPath });
      for (const item of page.database.items) store.put(item);
    };
    request.onsuccess = () => request.result.close();
    request.onerror = () => console.error(`Sample catalog failed: ${request.error?.message}`);
  }

  async function until(check, label) {
    const deadline = Date.now() + STEP_TIMEOUT;
    while (Date.now() < deadline) {
      const result = check();
      if (result) return result;
      await sleep(30);
    }
    throw new Error(`timed out waiting for ${label}`);
  }

  const findElement = (selector) => until(() => document.querySelector(selector), selector);

  const stepKinds = {
    click: async (selector) => {
      const element = await findElement(selector);
      await until(() => !element.disabled, `${selector} to be enabled`);
      (document.contains(element) ? element : await findElement(selector)).click();
    },
    fill: async (selector, step) => {
      const element = await findElement(selector);
      element.value = step.value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    },
    focus: async (selector) => (await findElement(selector)).focus(),
    see: (selector) => until(() => document.querySelector(selector)?.checkVisibility(), selector),
    held: () => until(() => page.held?.(), "the sync to hold"),
    wait: (ms) => sleep(ms),
  };

  async function playSteps() {
    if (document.readyState !== "complete") await new Promise((done) => window.addEventListener("load", done, { once: true }));
    await sleep(80);
    for (const step of scenario.steps || []) {
      const kind = Object.keys(step).find((key) => stepKinds[key]);
      if (!kind) throw new Error(`unknown step ${JSON.stringify(step)}`);
      await stepKinds[kind](step[kind], step);
      await sleep(30);
    }
  }

  window.previewReady = playSteps().catch((error) => console.error(`Scenario ${name}: ${error.message}`));
})();
