import { describe, expect, test } from "bun:test";
import vm from "node:vm";

const shared = await Bun.file(new URL("../claimer/limited.js", import.meta.url)).text();
const guard = await Bun.file(new URL("../claimer/checkout-guard.js", import.meta.url)).text();
const popup = await Bun.file(new URL("../claimer/popup.js", import.meta.url)).text();
const content = await Bun.file(new URL("../claimer/content.js", import.meta.url)).text();
const background = await Bun.file(new URL("../claimer/background.js", import.meta.url)).text();
const driver = await Bun.file(new URL("../claimer/checkout.js", import.meta.url)).text();
const uid = "a5077033-9401-4b9b-9b31-031d81140604";
const secondUid = "bf734560-f98b-4e4d-9a6c-e473b910a780";
const expected = { offerId: "a".repeat(32), namespace: "b".repeat(32) };
const now = Date.parse("2026-09-09T12:00:00Z");
const discount = { price: 100, discountedPrice: 0, discountStartDate: "2026-09-08T14:00:00Z", discountEndDate: "2026-09-22T13:59:00Z" };

function library(extra = {}) {
  const context = vm.createContext({ URL, URLSearchParams, AbortSignal, ...extra });
  vm.runInContext(shared, context);
  return context;
}

function promotionHtml(uids = [uid]) {
  const data = { "/i/blades/free_content_blade": {
    uid: "promotion", title: "Current promotion", isLimitedFreeContent: true,
    tiles: uids.map((uid) => ({ listing: { uid, description: `<a href="/listings/${secondUid}">Unrelated bundle</a>` } })),
  } };
  return `<a href="/listings/${secondUid}">Outside promotion</a><script id="js-json-data-prefetched-data" type="application/json">${JSON.stringify(data)}</script>`;
}

function order() {
  return {
    orderStatus: "PREVIEW", canQuickPurchase: true,
    lineOffers: [{ ...expected, quantity: 1, totalPrice: 0 }],
    totalPrice: 0, paymentCurrencyAmount: 0, redeemRewardAmount: 0, paymentItems: [],
    purchaseOrderPriceSummary: {
      purchasePrice: { totalPrice: { amount: 0 } }, orderPrice: { amount: 0 }, paymentAmount: { amount: 0 },
    },
  };
}

describe("current promotion", () => {
  test("ignores unrelated links even inside product descriptions", () => {
    expect(library().FabLimited.parsePromotion(promotionHtml()).uids).toEqual([uid]);
  });
  test("rejects missing or malformed authoritative data", () => {
    const api = library().FabLimited;
    expect(() => api.parsePromotion(`<a href="/listings/${uid}">Free</a>`)).toThrow();
    expect(() => api.parsePromotion(promotionHtml(["invalid"]))).toThrow();
  });
  test("new assets change the promotion identity", () => {
    const api = library().FabLimited;
    expect(api.parsePromotion(promotionHtml()).key).not.toBe(api.parsePromotion(promotionHtml([uid, secondUid])).key);
  });
  test("ownership requires a complete fresh server response", async () => {
    const context = library({ fetch: async () => ({ ok: true, json: async () => [{ uid, acquired: true }] }) });
    expect(await context.FabLimited.owned([uid])).toEqual([uid]);
    await expect(context.FabLimited.owned([uid, secondUid])).rejects.toThrow("verified");
  });
});

describe("license and checkout safety", () => {
  const detail = { licenses: [{ slug: "personal", offerId: "personal" }, { slug: "professional", offerId: "professional" }] };
  test("prefers free Professional and falls back only to free Personal", () => {
    const api = library().FabLimited;
    const prices = { offers: detail.licenses.map((license) => ({ offerId: license.offerId, ...discount })) };
    expect(api.chooseLicense(detail, prices, now).slug).toBe("professional");
    prices.offers[1].discountedPrice = 1;
    expect(api.chooseLicense(detail, prices, now).slug).toBe("personal");
    prices.offers[0].discountedPrice = 1;
    expect(() => api.chooseLicense(detail, prices, now)).toThrow();
  });
  test("rejects missing, future, expired, string and percentage only zero prices", () => {
    const api = library().FabLimited;
    for (const price of [undefined, { price: 100, discountPercentage: 100 },
      { ...discount, discountedPrice: "0" }, { ...discount, discountEndDate: "2026-09-09T12:00:00Z" },
      { ...discount, discountStartDate: "2026-09-10T00:00:00Z" }]) {
      expect(api.freePrice(price, now)).toBe(false);
    }
    expect(api.freePrice({ price: 0 }, now)).toBe(true);
  });
  test("constructs one offer without a token or cart", () => {
    const url = new URL(library().FabLimited.checkoutUrl(expected.offerId, expected.namespace, "UE_MKT"));
    expect(url.searchParams.get("offers")).toBe(`1-${expected.namespace}-${expected.offerId}--`);
    expect(url.searchParams.has("purchaseToken")).toBe(false);
  });
  test("requires zero total, zero payment and the exact single offer", () => {
    const api = library().FabLimited;
    expect(api.safeOrder(order(), expected)).toBe(true);
    const changes = [
      (o) => o.lineOffers.push({ ...o.lineOffers[0] }),
      (o) => o.lineOffers[0].offerId = "wrong",
      (o) => o.lineOffers[0].namespace = "wrong",
      (o) => o.lineOffers[0].quantity = 2,
      (o) => o.totalPrice = 1,
      (o) => o.paymentCurrencyAmount = "0",
      (o) => o.redeemRewardAmount = 1,
      (o) => o.purchaseOrderPriceSummary.paymentAmount.amount = 1,
      (o) => o.purchaseOrderPriceSummary.purchasePrice.totalPrice.amount = 1,
      (o) => o.paymentItems.push({ amount: 1 }),
      (o) => delete o.lineOffers,
    ];
    for (const change of changes) {
      const data = order(); change(data);
      expect(api.safeOrder(data, expected)).toBe(false);
    }
  });
});

function guardHarness() {
  const listeners = [];
  const sent = [];
  const reports = [];
  class Xhr {
    listeners = [];
    open(method, url) { this.url = url; }
    send(body) { sent.push({ url: this.url, body }); }
    addEventListener(type, fn) { this.listeners.push(fn); }
    respond(data, status = 200) {
      this.status = status; this.responseText = JSON.stringify(data);
      for (const fn of this.listeners) fn();
    }
  }
  const window = {
    addEventListener(type, fn) { listeners.push(fn); },
    postMessage(data) {
      reports.push(data);
      for (const fn of listeners) fn({ source: window, origin: "https://www.fab.com", data });
    },
  };
  const context = library({ window, XMLHttpRequest: Xhr, location: { origin: "https://www.fab.com", href: "https://www.fab.com/payment/web/purchase" } });
  vm.runInContext(guard, context);
  window.postMessage({ type: "fabCheckoutExpect", expected });
  const request = (path, data) => {
    const xhr = new Xhr(); xhr.open("POST", `https://payment-website-pci.ol.epicgames.com/v2/purchase/${path}`);
    xhr.send(JSON.stringify(data)); return xhr;
  };
  return { request, sent, reports, window };
}

describe("submission guard", () => {
  const payload = { totalAmount: 0, redeemRewardAmount: 0, canQuickPurchase: true, storePaymentMethod: false,
    captchaToken: "test response from official checkout", originatingRequest: "test checkout" };
  test("blocks before a quote, paid payloads, saving payment methods and repeat submission", () => {
    const h = guardHarness();
    expect(() => h.request("confirm-order", payload)).toThrow();
    h.request("order-preview", {}).respond({ orderResponse: order() });
    expect(() => h.request("confirm-order", { ...payload, totalAmount: 1 })).toThrow();
    expect(() => h.request("confirm-order", { ...payload, storePaymentMethod: true })).toThrow();
    expect(() => h.request("confirm-order", { ...payload, captchaToken: "" })).toThrow();
    h.request("confirm-order", payload);
    expect(() => h.request("confirm-order", payload)).toThrow();
    expect(h.sent.filter((r) => r.url.endsWith("confirm-order"))).toHaveLength(1);
  });
  test("invalidates a quote during refresh and blocks after stop", () => {
    const h = guardHarness();
    h.request("order-preview", {}).respond({ orderResponse: order() });
    const refreshing = h.request("order-preview", {});
    expect(() => h.request("confirm-order", payload)).toThrow();
    refreshing.respond({ orderResponse: order() });
    h.window.postMessage({ type: "fabCheckoutCancel" });
    expect(() => h.request("confirm-order", payload)).toThrow();
  });
  test("does not transmit tokens or credentials through status messages", () => {
    const h = guardHarness();
    h.request("order-preview", {}).respond({ orderResponse: { ...order(), identityId: "private" } });
    h.request("confirm-order", payload);
    expect(JSON.stringify(h.reports)).not.toContain(payload.captchaToken);
    expect(JSON.stringify(h.reports)).not.toContain("private");
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
test("normal Start runs without a background lock and keeps rating filters", async () => {
  let listener; let finished;
  const completion = new Promise((resolve) => finished = resolve);
  const requests = [];
  const storage = {};
  const result = (id, rating, count) => ({ uid: id, title: id, averageRating: 0,
    ratings: { averageRating: rating, total: count }, startingPrice: { price: 0, offerId: "personal" } });
  const context = vm.createContext({ console, URLSearchParams,
    setTimeout: (fn) => fn(), document: { cookie: "fab_csrftoken=test" },
    fetch: async (url, options) => {
      requests.push({ url, options });
      let data = {};
      if (url.includes("/search?")) data = { results: [result("eligible", 5, 5), result("lowRating", 4, 8), result("lowCount", 5, 4)] };
      if (url.includes("listings-states")) data = { ownership: [] };
      if (url === "/i/listings/eligible") data = { licenses: [{ slug: "professional", name: "Professional", offerId: "professional", priceTier: { price: 0 } }] };
      return { ok: true, status: 200, json: async () => data };
    },
    chrome: { runtime: { onMessage: { addListener: (fn) => listener = fn },
      sendMessage: async () => { throw new Error("Background unavailable"); } },
      storage: { local: { get: async () => storage, set: async (data) => {
        Object.assign(storage, structuredClone(data));
        if (data.fabClaimProgress?.phase === "finished" && !data.fabClaimProgress.running) finished();
      } } } },
  });
  vm.runInContext(content, context);
  const message = { type: "start", minVersion: "1.7.3", runnerTabId: 7,
    filters: { mode: "search", listingTypes: ["3d-model"], channels: [], minRating: 5, minRatingCount: 5,
      batchPages: 1, parallelPages: 1, parallelChecks: 1, paceMinSec: 0, paceMaxSec: 0 } };
  let answer;
  listener(message, {}, (response) => answer = response);
  expect(answer.ok).toBe(true);
  listener(message, {}, (response) => answer = response);
  expect(answer.error).toBe("Already running in this tab.");
  await completion;
  expect(requests[0].url).toBe("/i/listings/search?is_free=1&min_average_rating=5&max_average_rating=5&listing_types=3d-model");
  const claims = requests.filter((request) => request.options?.method === "POST");
  expect(claims).toHaveLength(1);
  expect(JSON.parse(claims[0].options.body).offer_id).toBe("professional");
  expect(storage.fabClaimProgress).toMatchObject({ added: 1, filtered: 2, failed: 0, runnerTabId: 7 });
});

function deferred() { let resolve; const promise = new Promise((done) => resolve = done); return { resolve, promise }; }

async function popupHarness() {
  const fields = new Map();
  const listeners = {};
  const field = (id) => {
    if (!fields.has(id)) fields.set(id, { value: "", textContent: "", disabled: false, checked: false, style: {}, dataset: {},
      addEventListener(type, fn) { (listeners[id] ||= {})[type] = fn; }, setAttribute() {}, classList: { toggle() {} } });
    return fields.get(id);
  };
  const context = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { getElementById: field, querySelectorAll: () => [], body: { dataset: {} } },
    FabLimited: { promotion: async () => ({ uids: [uid] }), owned: async () => [] },
    chrome: { runtime: { getManifest: () => ({ version: "1.7.3" }), sendMessage: async () => ({ when: 0 }) },
      scripting: { executeScript: async () => {} },
      tabs: { query: async () => [{ id: 1, url: "https://www.fab.com/" }], sendMessage: async () => ({ ok: true, running: false, revision: 2 }) },
      storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } },
  });
  vm.runInContext(popup, context);
  await settle();
  return { context, field, listeners, run: (code) => vm.runInContext(code, context) };
}

describe("limited claim button", () => {
  test("stale loaded tabs are left alone and the start moves to a new tab", async () => {
    const h = await openingHarness();
    let injections = 0; let messages = 0;
    h.context.chrome.tabs.query = async () => [{ id: 1, status: "complete", url: "https://www.fab.com/" }];
    h.context.chrome.tabs.sendMessage = async () => { messages++; throw new Error("No receiver"); };
    h.context.chrome.scripting.executeScript = async () => injections++;
    await h.run("startClaim('search')");
    expect(messages).toBe(1);
    expect(injections).toBe(0);
    expect(h.calls.created).toEqual([{ url: "about:blank", active: false }]);
    expect(h.calls.updated.map((change) => change.id)).toEqual([9]);
    expect(h.storage.fabClaimStart).toMatchObject({ tabId: 9, ownTab: true });
    expect(h.field("status").textContent).toBe("Opening Fab");
    await h.run("cancelStart()");
    expect(h.field("start").disabled).toBe(false);
  });
  test("disables synchronously and cannot be unlocked by an older ownership check", async () => {
    const h = await popupHarness();
    const oldCheck = deferred(); const saving = deferred();
    h.context.FabLimited.promotion = () => oldCheck.promise;
    const checking = h.run("updateLimitedState()");
    h.context.chrome.storage.local.set = () => saving.promise;
    const starting = h.run("startClaim('limited')");
    expect(h.field("claimLimited").disabled).toBe(true);
    oldCheck.resolve({ uids: [uid] }); await checking;
    expect(h.field("claimLimited").disabled).toBe(true);
    saving.resolve(); await starting;
    expect(h.field("claimLimited").disabled).toBe(true);
  });
  test("locks when all current assets are owned and unlocks for a new promotion", async () => {
    const h = await popupHarness();
    h.context.FabLimited.owned = async () => [uid];
    await h.run("updateLimitedState()");
    expect(h.field("claimLimited").disabled).toBe(true);
    h.context.FabLimited.promotion = async () => ({ uids: [uid, secondUid] });
    await h.run("updateLimitedState()");
    expect(h.field("claimLimited").disabled).toBe(false);
  });
  test("shows a start failure and allows retry", async () => {
    const h = await popupHarness();
    h.context.chrome.storage.local.set = async () => { throw new Error("Storage unavailable"); };
    await h.run("startClaim('limited')");
    expect(h.field("claimLimited").disabled).toBe(false);
    expect(h.field("status").textContent).toBe("Storage unavailable");
  });
  test("stays disabled after a verified complete run while the next check is pending", async () => {
    const h = await popupHarness();
    const checking = deferred();
    h.context.FabLimited.promotion = () => checking.promise;
    h.run("render({mode:'limited',running:false,phase:'finished',found:3,index:3,added:1,owned:2,skipped:0,failed:0,log:[]})");
    expect(h.field("claimLimited").disabled).toBe(true);
    checking.resolve({ uids: [] });
    await settle();
  });
});

async function openingHarness(storage = {}) {
  const h = await popupHarness();
  const calls = { created: [], updated: [], reloaded: [], sent: [], order: [] };
  const local = h.context.chrome.storage.local;
  local.get = async () => structuredClone(storage);
  local.set = async (values) => {
    if (values.fabClaimStart) calls.order.push("saved");
    Object.assign(storage, structuredClone(values));
  };
  h.context.crypto = crypto;
  Object.assign(h.context.chrome.tabs, {
    query: async () => [],
    get: async (id) => ({ id }),
    create: async (options) => { calls.created.push({ ...options }); return { id: 9, status: "loading" }; },
    update: async (id, options) => { calls.order.push("loaded"); calls.updated.push({ id, ...options }); },
    reload: async (id) => calls.reloaded.push(id),
    sendMessage: async (id, message) => { calls.sent.push({ id, type: message.type }); throw new Error("No receiver"); },
  });
  return { ...h, storage, calls };
}

describe("start in a slow Fab tab", () => {
  test("saves the start before Fab loads in a new inactive tab", async () => {
    const h = await openingHarness();
    await h.run("startClaim('limited')");
    const start = h.storage.fabClaimStart;
    expect(h.calls.created).toEqual([{ url: "about:blank", active: false }]);
    expect(h.calls.order).toEqual(["saved", "loaded"]);
    expect(h.calls.updated).toEqual([{ id: 9, url: `https://www.fab.com/#${start.id}` }]);
    expect(start).toMatchObject({ tabId: 9, version: "1.7.3", filters: { mode: "limited" } });
    expect(start.expires - Date.now()).toBeGreaterThan(55000);
    expect(h.calls.sent).toEqual([]);
    expect(h.field("status").textContent).toBe("Opening Fab");
    expect(h.field("stop").hidden).toBe(false);
    expect(h.field("claimLimited").disabled).toBe(true);
    await h.run("startClaim('search')");
    expect(h.calls.created).toHaveLength(1);
    await h.run("cancelStart()");
    expect(h.storage.fabClaimStart).toBe(null);
    expect(h.field("status").textContent).toBe("Ready");
    expect(h.field("start").disabled).toBe(false);
  });
  test("waits in an open tab that is loading and leaves a discarded one alone", async () => {
    for (const [tab, target] of [[{ id: 4, status: "loading" }, 4], [{ id: 4, status: "unloaded", discarded: true }, 9]]) {
      const h = await openingHarness();
      h.context.chrome.tabs.query = async () => [{ ...tab, url: "https://www.fab.com/" }];
      await h.run("startClaim('search')");
      expect(h.storage.fabClaimStart).toMatchObject({ tabId: target, ownTab: target === 9 });
      expect(h.calls.reloaded).toEqual([]);
      expect(h.calls.created).toHaveLength(target === 9 ? 1 : 0);
      await h.run("cancelStart()");
    }
  });
  test("keeps a failed or expired start visible when the popup opens again", async () => {
    const failed = await openingHarness();
    failed.context.chrome.tabs.create = async () => { throw new Error("Tabs cannot be created."); };
    await failed.run("startClaim('search')");
    const again = await openingHarness(failed.storage);
    await again.run("refresh()");
    expect(again.field("status").textContent).toBe("Tabs cannot be created.");
    expect(again.field("start").disabled).toBe(false);
    const expired = await openingHarness({ fabClaimStart: { id: "fab-claim-old", tabId: 9, expires: Date.now() - 1 } });
    await expired.run("refresh()");
    expect(expired.field("status").textContent).toBe("Fab did not open in time. Check your connection and try again.");
    expect(expired.field("stop").hidden).toBe(true);
  });
});

async function takeHarness({ start = {}, hash = "", tabId, times = 1 } = {}) {
  const storage = { fabClaimStart: { id: "fab-claim-new", tabId: 9, version: "1.7.3", expires: Date.now() + 60000, filters: { mode: "search" }, ...start } };
  const context = vm.createContext({ console, URLSearchParams, location: { hash }, setTimeout, document: { cookie: "" },
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async () => {
      if (tabId === undefined) throw new Error("Background unavailable");
      return { tabId };
    } }, storage: { local: { get: async (key) => structuredClone({ [key]: storage[key] }),
      set: async (values) => Object.assign(storage, structuredClone(values)) } } },
  });
  vm.runInContext(`${content}\nglobalThis.runs = []; runClaim = (filters, runner) => runs.push(runner);`, context);
  for (let time = 1; time < times; time++) vm.runInContext("takeStart(9)", context);
  for (let turn = 0; turn < 5; turn++) await settle();
  return { runs: [...context.runs], storage };
}

describe("background switch", () => {
  async function switchHarness(filters) {
    const h = await openingHarness(filters ? { fabClaimFilters: filters } : {});
    const box = h.field("claimInBackground");
    for (const id of ["claimInBackground", "watchLimited", "hideMature", "quixelOnly"]) h.field(id).type = "checkbox";
    await h.run("restoreFilters()");
    return { ...h, box };
  }
  test("is on for saved filters without the key and keeps a saved choice", async () => {
    expect((await switchHarness({ query: "rock" })).box.checked).toBe(true);
    expect((await switchHarness({ claimInBackground: true })).box.checked).toBe(true);
    expect((await switchHarness({ claimInBackground: false })).box.checked).toBe(false);
  });
  test("is on in the page before anything is saved", async () => {
    const page = await Bun.file(new URL("../claimer/popup.html", import.meta.url)).text();
    expect(page).toMatch(/<input id="claimInBackground" type="checkbox" role="switch" checked>/);
  });
  test("is saved at once and survives a start", async () => {
    const h = await switchHarness({ query: "rock" });
    h.box.checked = false;
    await h.listeners.claimInBackground.change();
    expect(h.storage.fabClaimFilters).toMatchObject({ query: "rock", claimInBackground: false });
    await h.run("startClaim('search')");
    expect(h.storage.fabClaimFilters.claimInBackground).toBe(false);
    await h.run("cancelStart()");
    await h.listeners.watchLimited.change();
    expect(h.storage.fabClaimFilters.claimInBackground).toBe(false);
  });
});

describe("start next to an old script", () => {
  for (const [name, answers] of [
    ["another version", { ping: { ok: true, running: false, revision: 2 }, start: { ok: false, error: "Tab runs claimer 1.7.1" } }],
    ["an older revision", { ping: { ok: true, running: false, revision: 1 } }],
  ]) {
    test(`uses a new tab for ${name}`, async () => {
      const h = await openingHarness();
      h.context.chrome.tabs.query = async () => [{ id: 4, status: "complete", url: "https://www.fab.com/" }];
      h.context.chrome.tabs.sendMessage = async (id, message) => answers[message.type];
      await h.run("startClaim('limited')");
      expect(h.storage.fabClaimStart).toMatchObject({ tabId: 9, ownTab: true });
      expect(h.calls.updated.map((change) => change.id)).toEqual([9]);
      expect(h.calls.reloaded).toEqual([]);
      await h.run("cancelStart()");
    });
  }
  test("explains a Fab tab that went to a sign in page or did not load", async () => {
    for (const [tab, text] of [[{ status: "complete" }, "Fab asks you to sign in. Sign in at fab.com, then try again."],
      [{ status: "complete", url: "https://www.fab.com/" }, "Fab did not load. Check your connection and try again."]]) {
      const h = await openingHarness();
      h.context.chrome.tabs.get = async () => tab;
      await h.run("startClaim('limited')");
      await h.run("checkStart()");
      expect(h.field("status").textContent).toBe("Opening Fab");
      await h.run("problemSince = Date.now() - 6000; checkStart().then(paintStart)");
      expect(h.field("status").textContent).toBe(text);
      const late = await openingHarness({ fabClaimStart: { id: "fab-claim-old", tabId: 9, expires: Date.now() - 1 } });
      late.context.chrome.tabs.get = async () => tab;
      await late.run("refresh()");
      expect(late.field("status").textContent).toBe(text);
    }
  });
  test("does not start twice when the tab already runs a claim", async () => {
    const h = await openingHarness();
    h.context.chrome.tabs.query = async () => [{ id: 4, status: "complete", url: "https://www.fab.com/" }];
    h.context.chrome.tabs.sendMessage = async (id, message) =>
      message.type === "ping" ? { ok: true, running: true, revision: 2 } : { ok: false, error: "Already running in this tab." };
    await h.run("startClaim('limited')");
    expect(h.calls.created).toEqual([]);
    expect(h.field("status").textContent).toBe("Already running in this tab.");
  });
});

describe("new version on disk", () => {
  const ready = "Update ready. Turn on Developer mode on the extensions page, then press reload there.";
  async function versionHarness(disk, { storage = {}, answer } = {}) {
    const h = await openingHarness(storage);
    let reloads = 0;
    Object.assign(h.context.chrome.runtime, { getURL: (path) => path, reload: () => reloads++ });
    h.context.fetch = async () => ({ json: async () => ({ version: disk }) });
    if (answer) {
      h.context.chrome.tabs.query = async () => [{ id: 4, status: "complete", url: "https://www.fab.com/" }];
      h.context.chrome.tabs.sendMessage = async () => answer();
    }
    await h.run("refresh().finally(checkDiskVersion)");
    await settle();
    return { ...h, reloads: () => reloads, status: () => h.field("status").textContent };
  }
  const running = () => ({ fabClaimProgress: { running: true, runnerTabId: 4, mode: "limited", phase: "claiming",
    found: 3, index: 0, added: 0, owned: 0, skipped: 0, failed: 0, log: [] } });
  test("asks for a reload, starts nothing and never reloads by itself", async () => {
    const h = await versionHarness("1.7.4");
    expect(h.status()).toBe(ready);
    expect(h.field("start").disabled).toBe(true);
    expect(h.field("claimLimited").disabled).toBe(true);
    await h.run("startClaim('limited')");
    expect(h.calls.created).toEqual([]);
    expect(h.reloads()).toBe(0);
  });
  test("does nothing when the versions match or the file cannot be read", async () => {
    for (const disk of ["1.7.3", undefined]) {
      const h = await versionHarness(disk);
      expect(h.status()).toBe("Ready");
      expect(h.field("start").disabled).toBe(false);
      expect(h.reloads()).toBe(0);
    }
  });
  test("waits for a run that answers and ignores one that does not", async () => {
    const alive = await versionHarness("1.7.4", { storage: running(), answer: () => ({ ok: true, running: true, revision: 2 }) });
    expect(alive.status()).toBe("Claiming, 0 of 3 done");
    expect(alive.field("stop").disabled).toBe(false);
    await alive.run("render({ ...shownProgress, running: false, phase: 'finished' })");
    expect(alive.status()).toBe(ready);
    const dead = await versionHarness("1.7.4", { storage: running(), answer: () => { throw new Error("No receiver"); } });
    expect(dead.status()).toBe(ready);
    expect(dead.storage.fabClaimProgress).toMatchObject({ running: false, phase: "stopped" });
  });
  test("does not hide a waiting start", async () => {
    const start = { id: "fab-claim-new", tabId: 9, version: "1.7.3", expires: Date.now() + 60000, filters: {} };
    const h = await versionHarness("1.7.4", { storage: { fabClaimStart: start } });
    expect(h.status()).toBe("Opening Fab");
    await h.run("cancelStart()");
    expect(h.status()).toBe(ready);
  });
});

describe("waiting start in the Fab tab", () => {
  test("runs without the background when the address names the start", async () => {
    const { runs, storage } = await takeHarness({ hash: "#fab-claim-new" });
    expect(runs).toEqual([9]);
    expect(storage.fabClaimStart).toBe(null);
    expect(storage.fabClaimProgress).toMatchObject({ running: true, runnerTabId: 9, mode: "search" });
  });
  test("runs by tab id when the address lost the start", async () => {
    expect((await takeHarness({ tabId: 9 })).runs).toEqual([9]);
  });
  test("runs once when it is asked several times", async () => {
    expect((await takeHarness({ hash: "#fab-claim-new", tabId: 9, times: 4 })).runs).toEqual([9]);
  });
  test("leaves the start alone in another tab", async () => {
    for (const options of [{ tabId: 3 }, {}, { hash: "#fab-claim-old", tabId: 3 }]) {
      const { runs, storage } = await takeHarness(options);
      expect(runs).toEqual([]);
      expect(storage.fabClaimStart.id).toBe("fab-claim-new");
    }
  });
  test("ignores expired, failed and other version starts", async () => {
    for (const start of [{ expires: Date.now() - 1 }, { id: undefined, error: "Failed" }, { version: "1.7.0" }]) {
      expect((await takeHarness({ start, hash: "#fab-claim-new", tabId: 9 })).runs).toEqual([]);
    }
  });
});

test("limited claims never trust saved success and verify ownership after checkout", async () => {
  const storage = { fabClaimDone: [uid] };
  let ownershipCalls = 0; let opens = 0;
  const context = vm.createContext({ console, setTimeout: (fn) => { fn(); }, URLSearchParams,
    document: { getElementById: () => ({ textContent: JSON.stringify({ epicFabLiveNamespace: expected.namespace, epicFabMerchantGroup: "UE_MKT" }) }) },
    FabLimited: { promotion: async () => ({ key: "current", uids: [uid] }),
      owned: async () => ++ownershipCalls >= 3 ? [uid] : [],
      request: async (path) => ({ json: async () => path.endsWith("prices-infos") ? {} : { title: "Test item" } }),
      chooseLicense: () => ({ offerId: expected.offerId, name: "Professional" }) },
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async (message) => {
      if (message.type === "openCheckout") { opens++; return { tabId: 2 }; }
      if (message.type === "readCheckout") return { state: "completed" };
      return { ok: true };
    } }, storage: { local: { get: async (key) => ({ [key]: storage[key] }), set: async (data) => Object.assign(storage, structuredClone(data)) } } },
  });
  vm.runInContext(content, context);
  await vm.runInContext("claimLimitedList()", context);
  expect(opens).toBe(1);
  expect(ownershipCalls).toBe(3);
  expect(vm.runInContext("progress.added", context)).toBe(1);
});

test("checkout driver waits for a safe quote and leaves agreement controls to the user", async () => {
  const listeners = [];
  let tick; let clicks = 0; let agreements = [];
  const button = { textContent: "Add to library", disabled: false, getClientRects: () => [1], click: () => clicks++ };
  const window = { addEventListener: (type, fn) => listeners.push(fn), postMessage() {} };
  const context = vm.createContext({ window, URL, Date,
    location: { origin: "https://www.fab.com", href: `https://www.fab.com/payment/web/purchase?offers=1-${expected.namespace}-${expected.offerId}--`, hash: "#/free-checkout" },
    document: { getElementById: () => ({ querySelectorAll: (selector) => selector === "button" ? [button] : agreements }), querySelectorAll: () => [] },
    setInterval: (fn) => { tick = fn; }, clearInterval() {},
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async (message) =>
      message.type === "getCheckout" ? { expected } : { ok: true } } },
  });
  vm.runInContext(driver, context); await settle();
  tick(); expect(clicks).toBe(0);
  for (const fn of listeners) fn({ source: window, origin: "https://www.fab.com", data: { type: "fabCheckoutGuard", status: "ready" } });
  agreements = [{ getClientRects: () => [1] }]; tick(); expect(clicks).toBe(0);
  agreements = []; tick(); tick(); expect(clicks).toBe(1);
});

const freeQuote = () => ({
  purchasePricing: { baseTotalPrice: 11999, discountTotalPrice: 0, isFreeToFree: false, isDiscountToFree: true, isTotalPriceZero: true },
  lineOffers: [{ ...expected, quantity: 1, ownedSubOffers: [], title: "Item", imageUrl: "", discountedPrice: 0 }],
  offers: [], isSubscription: false,
});
const freePayload = (change = {}) => ({ redeemRewardAmount: 0, canQuickPurchase: false, storePaymentMethod: false,
  captchaToken: "test response from official checkout", originatingRequest: "test checkout", ...change });

describe("checkout without a price preview", () => {
  const quoted = (quote = freeQuote()) => {
    const h = guardHarness();
    h.request("initialize?lang=en", null).respond(quote);
    return h;
  };
  const sent = (h) => h.sent.filter((request) => request.url.endsWith("confirm-order")).length;
  const last = (h) => h.reports.at(-1);
  test("accepts items that are always free, in any currency", () => {
    for (const pricing of [{ baseTotalPrice: 0, isFreeToFree: true, isDiscountToFree: false }, { baseTotalPrice: 1299000, currencyCode: "JPY" }]) {
      const quote = freeQuote(); Object.assign(quote.purchasePricing, pricing);
      expect(last(quoted(quote)).status).toBe("ready");
    }
  });
  test("reports ready and allows one free order", () => {
    for (const change of [{}, { totalAmount: 0 }, { totalAmount: undefined }]) {
      const h = quoted();
      expect(last(h).status).toBe("ready");
      h.request("confirm-order", freePayload(change));
      expect(sent(h)).toBe(1);
      expect(() => h.request("confirm-order", freePayload())).toThrow();
      expect(sent(h)).toBe(1);
    }
  });
  test("blocks every quote that is not one free offer", () => {
    const changes = [
      (q) => delete q.purchasePricing,
      (q) => q.purchasePricing.isTotalPriceZero = false,
      (q) => q.purchasePricing.isTotalPriceZero = "true",
      (q) => delete q.purchasePricing.isTotalPriceZero,
      (q) => q.purchasePricing.discountTotalPrice = 1,
      (q) => delete q.purchasePricing.discountTotalPrice,
      (q) => delete q.lineOffers,
      (q) => q.lineOffers = [],
      (q) => q.lineOffers.push({ ...q.lineOffers[0] }),
      (q) => q.lineOffers[0].offerId = "wrong",
      (q) => q.lineOffers[0].namespace = "wrong",
      (q) => q.lineOffers[0].quantity = 2,
      (q) => q.lineOffers[0].discountedPrice = 1,
      (q) => delete q.lineOffers[0].discountedPrice,
      (q) => q.isSubscription = true,
    ];
    for (const change of changes) {
      const quote = freeQuote(); change(quote);
      const h = quoted(quote);
      expect(h.reports.some((report) => report.status === "ready")).toBe(false);
      expect(() => h.request("confirm-order", freePayload())).toThrow();
      expect(sent(h)).toBe(0);
    }
  });
  test("blocks a failed, missing or refreshing quote and a cancelled claim", () => {
    const failed = guardHarness();
    failed.request("initialize", null).respond(freeQuote(), 500);
    expect(last(failed).status).toBe("unsafe");
    expect(() => failed.request("confirm-order", freePayload())).toThrow();
    expect(() => guardHarness().request("confirm-order", freePayload())).toThrow();
    const refreshing = quoted();
    refreshing.request("initialize", null);
    expect(() => refreshing.request("confirm-order", freePayload())).toThrow();
    const cancelled = quoted();
    cancelled.window.postMessage({ type: "fabCheckoutCancel" });
    expect(() => cancelled.request("confirm-order", freePayload())).toThrow();
  });
  test("blocks every order body that is not free", () => {
    for (const change of [{ totalAmount: 1 }, { totalAmount: "0" }, { totalAmount: null }, { redeemRewardAmount: 1 },
      { redeemRewardAmount: undefined }, { storePaymentMethod: true }, { storePaymentMethod: undefined }, { captchaToken: "" },
      { captchaToken: undefined }, { originatingRequest: undefined }, { paymentMethodId: "card" }, { useBalance: false }]) {
      const h = quoted();
      expect(() => h.request("confirm-order", freePayload(change))).toThrow();
      expect(sent(h)).toBe(0);
      expect(last(h).status).toBe("unsafe");
    }
  });
  test("names an unknown field without its value", () => {
    const h = quoted();
    expect(() => h.request("confirm-order", freePayload({ cardNumber: "private value" }))).toThrow();
    expect(last(h).message).toBe("Submission stopped: unknown field cardNumber.");
    expect(JSON.stringify(h.reports)).not.toContain("private value");
  });
  test("requires a safe order as soon as any preview is asked", () => {
    for (const path of ["order-preview", "initial-preview", "redo-initial-preview"]) {
      const h = quoted();
      const preview = h.request(path, {});
      expect(() => h.request("confirm-order", freePayload())).toThrow();
      const paid = order(); paid.totalPrice = 1;
      preview.respond({ orderResponse: paid });
      expect(last(h).status).toBe("unsafe");
      expect(() => h.request("confirm-order", freePayload({ totalAmount: 0, canQuickPurchase: true }))).toThrow();
      expect(sent(h)).toBe(0);
    }
  });
  test("requires a safe quote next to a safe preview", () => {
    const quote = freeQuote(); quote.purchasePricing.isTotalPriceZero = false;
    const h = quoted(quote);
    h.request("order-preview", {}).respond({ orderResponse: order() });
    expect(() => h.request("confirm-order", freePayload({ totalAmount: 0, canQuickPurchase: true }))).toThrow();
  });
  test("keeps each rule of the order with a preview", () => {
    const good = freePayload({ totalAmount: 0, canQuickPurchase: true });
    for (const change of [{ totalAmount: undefined }, { totalAmount: 1 }, { redeemRewardAmount: 1 }, { canQuickPurchase: false },
      { storePaymentMethod: true }, { captchaToken: "" }, { originatingRequest: undefined }]) {
      const h = guardHarness();
      h.request("initial-preview", {}).respond({ orderResponse: order() });
      expect(() => h.request("confirm-order", { ...good, ...change })).toThrow();
      expect(sent(h)).toBe(0);
    }
    const h = guardHarness();
    h.request("initial-preview", {}).respond({ orderResponse: order() });
    h.request("confirm-order", good);
    expect(sent(h)).toBe(1);
  });
  test("blocks quick purchase", () => {
    const h = quoted();
    expect(() => h.request("quick-purchase", freePayload())).toThrow();
    expect(h.sent.some((request) => request.url.endsWith("quick-purchase"))).toBe(false);
  });
});

async function driverHarness() {
  let clock = 0;
  class Clock extends Date { static now() { return clock; } }
  const listeners = []; const messages = []; const page = { fields: [], captchas: [], dialogs: [], clicks: 0 };
  let tick;
  const button = { textContent: "Add to library", disabled: false, getClientRects: () => [1], click: () => page.clicks++ };
  const window = { addEventListener: (type, fn) => listeners.push(fn), postMessage() {} };
  const context = vm.createContext({ window, URL, Date: Clock,
    location: { origin: "https://www.fab.com", href: `https://www.fab.com/payment/web/purchase?offers=1-${expected.namespace}-${expected.offerId}--`, hash: "#/free-checkout" },
    document: { getElementById: () => ({ querySelectorAll: (selector) => selector === "button" ? [button] : page.fields }),
      querySelectorAll: (selector) => selector.includes("iframe") ? page.captchas : page.dialogs },
    setInterval: (fn) => { tick = fn; }, clearInterval() {},
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async (message) => {
      if (message.type === "getCheckout") return { expected };
      messages.push(message); return { ok: true };
    } } },
  });
  vm.runInContext(driver, context); await settle();
  const guardSays = (status) => { for (const fn of listeners) fn({ source: window, origin: "https://www.fab.com", data: { type: "fabCheckoutGuard", status } }); };
  return { page, button, wait: (ms) => { clock += ms; tick(); }, tick: () => tick(), guardSays, states: () => messages.map((message) => message.state) };
}
const element = (shown, width = 300, height = 150) => ({ getClientRects: () => [1], checkVisibility: () => shown,
  getBoundingClientRect: () => ({ width, height, right: width, bottom: height }) });

describe("checkout page", () => {
  test("a normal claim never asks for the user and ignores hidden CAPTCHA frames", async () => {
    const h = await driverHarness();
    h.page.captchas = [element(false), { ...element(false, 0, 0), getClientRects: () => [] }];
    h.guardSays("ready"); await settle();
    h.guardSays("confirming"); h.guardSays("completed"); h.tick();
    expect(h.page.clicks).toBe(1);
    expect(h.states()).toEqual(["ready", "submitting", "confirming", "completed"]);
  });
  test("asks once for a visible CAPTCHA and does not press anything", async () => {
    const h = await driverHarness();
    h.page.captchas = [element(true)];
    h.guardSays("ready"); await settle(); h.tick(); h.tick();
    expect(h.page.clicks).toBe(0);
    expect(h.states()).toEqual(["ready", "action"]);
  });
  test("asks for the user when the button has another language, is missing or is there twice", async () => {
    for (const change of [(h) => h.button.textContent = "Zur Bibliothek", (h) => h.button.disabled = true, (h) => h.button.getClientRects = () => []]) {
      const h = await driverHarness(); change(h);
      h.guardSays("ready"); await settle(); h.wait(1000);
      expect(h.states()).toEqual(["ready"]);
      h.wait(9000); h.wait(1000);
      expect(h.states()).toEqual(["ready", "action"]);
      expect(h.page.clicks).toBe(0);
    }
  });
  test("goes on by itself after a solved CAPTCHA", async () => {
    const h = await driverHarness();
    h.guardSays("ready"); await settle();
    h.page.captchas = [element(true)]; h.tick(); h.tick();
    h.page.captchas = [element(false)]; h.tick(); h.guardSays("confirming");
    expect(h.states()).toEqual(["ready", "submitting", "action", "submitting", "confirming"]);
    expect(h.page.clicks).toBe(1);
  });
  test("asks for a dialog that opens after the press, not for an earlier one", async () => {
    const h = await driverHarness();
    h.page.dialogs = [element(true)];
    h.guardSays("ready"); await settle(); h.tick();
    expect(h.states()).toEqual(["ready", "submitting"]);
    h.page.dialogs = [...h.page.dialogs, element(true)]; h.tick(); h.tick();
    expect(h.states()).toEqual(["ready", "submitting", "action"]);
    h.page.dialogs = []; h.tick(); h.guardSays("confirming");
    expect(h.states()).toEqual(["ready", "submitting", "action", "submitting", "confirming"]);
    expect(h.page.clicks).toBe(1);
  });
});

function backgroundHarness(filters) {
  const tabs = new Map([[1, { id: 1, windowId: 1, active: true }], [5, { id: 5, windowId: 1, active: false }]]);
  const fronted = []; const listeners = []; const session = {}; let nextId = 10;
  const event = { addListener() {} };
  const context = vm.createContext({ console, URL, importScripts() {}, FabLimited: library().FabLimited,
    chrome: {
      runtime: { onMessage: { addListener: (fn) => listeners.push(fn) }, onInstalled: event, onStartup: event },
      alarms: { onAlarm: event }, notifications: { onClicked: event },
      storage: { local: { get: async () => ({ fabClaimFilters: filters }) }, session: { get: async (key) => structuredClone({ [key]: session[key] }),
        set: async (values) => { Object.assign(session, structuredClone(values)); }, remove: async (key) => { delete session[key]; } } },
      tabs: { onRemoved: event, sendMessage: async () => {},
        get: async (id) => { if (!tabs.has(id)) throw new Error("No tab"); return { ...tabs.get(id) }; },
        query: async () => [...tabs.values()].filter((tab) => tab.active),
        create: async ({ active }) => { const tab = { id: nextId++, windowId: 1, active }; tabs.set(tab.id, tab); return { ...tab }; },
        update: async (id, { active }) => { if (active) { for (const tab of tabs.values()) tab.active = tab.id === id; fronted.push(id); } },
        remove: async (id) => { tabs.delete(id); } } },
  });
  vm.runInContext(background, context);
  const send = (tabId, message) => new Promise((resolve) => {
    const waits = listeners.map((fn) => fn(message, { tab: { id: tabId }, url: "https://www.fab.com/" }, resolve));
    if (!waits.includes(true)) resolve();
  });
  return { tabs, fronted, send };
}

describe("checkout tab", () => {
  const opening = { type: "openCheckout", expected: { ...expected, uid, title: "Item", merchantGroup: "UE_MKT" } };
  test("stays in the background for a normal claim", async () => {
    const h = backgroundHarness();
    const { tabId } = await h.send(5, opening);
    for (const state of ["guarded", "ready", "submitting", "confirming", "completed"]) await h.send(tabId, { type: "checkoutStatus", state });
    expect((await h.send(5, { type: "readCheckout", tabId })).state).toBe("completed");
    await h.send(5, { type: "closeCheckout", tabId });
    expect(h.fronted).toEqual([]);
    expect(h.tabs.has(tabId)).toBe(false);
  });
  test("opens behind the user unless the switch is off", async () => {
    for (const [filters, fronted] of [[undefined, 0], [{ query: "rock" }, 0], [{ claimInBackground: true }, 0], [{ claimInBackground: false }, 1]]) {
      const h = backgroundHarness(filters);
      const { tabId } = await h.send(5, opening);
      expect(h.fronted).toEqual(fronted ? [tabId] : []);
      await h.send(5, { type: "closeCheckout", tabId });
      expect(h.fronted).toEqual(fronted ? [tabId, 1] : []);
      expect(h.tabs.get(1).active).toBe(true);
    }
  });
  test("does not pull the user back, but comes forward when the user is needed", async () => {
    const h = backgroundHarness({ claimInBackground: false });
    h.tabs.set(7, { id: 7, windowId: 1, active: false });
    const moveTo = (id) => { for (const tab of h.tabs.values()) tab.active = tab.id === id; };
    const first = await h.send(5, opening);
    moveTo(7);
    await h.send(5, { type: "closeCheckout", tabId: first.tabId });
    expect(h.fronted).toEqual([first.tabId]);
    expect(h.tabs.get(7).active).toBe(true);
    const second = await h.send(5, opening);
    moveTo(1);
    await h.send(second.tabId, { type: "checkoutStatus", state: "action" });
    await h.send(5, { type: "closeCheckout", tabId: second.tabId });
    expect(h.fronted).toEqual([first.tabId, second.tabId, second.tabId, 1]);
  });
  test("comes to the front once and gives the front back", async () => {
    const h = backgroundHarness();
    const { tabId } = await h.send(5, opening);
    await Promise.all([h.send(tabId, { type: "checkoutStatus", state: "action", message: "Review" }), h.send(5, { type: "showCheckout", tabId })]);
    await h.send(tabId, { type: "checkoutStatus", state: "ready" });
    await h.send(tabId, { type: "checkoutStatus", state: "action" });
    expect(h.fronted).toEqual([tabId]);
    await h.send(5, { type: "closeCheckout", tabId });
    expect(h.fronted).toEqual([tabId, 1]);
  });
  test("closes the runner tab only while it is in the background", async () => {
    const h = backgroundHarness();
    await h.send(1, { type: "closeRunner" }); await settle();
    expect(h.tabs.has(1)).toBe(true);
    await h.send(5, { type: "closeRunner" }); await settle();
    expect(h.tabs.has(5)).toBe(false);
  });
});

async function runHarness({ states = {}, details = {}, promotions = [], ownTab = false, visible = false, wait = 0 } = {}) {
  const storage = {}; const sent = []; const owned = new Set(); let clock = 0; let current; let polls = 0; let promotionCalls = 0;
  class Clock extends Date { static now() { return clock; } }
  const context = vm.createContext({ console, URLSearchParams, Date: Clock,
    setTimeout: (fn) => { clock += wait; Promise.resolve().then(fn); }, performance: { getEntriesByType: () => [] },
    document: { visibilityState: visible ? "visible" : "hidden", addEventListener() {}, getElementById: () => null, cookie: "" },
    FabLimited: { promotion: async () => ({ uids: [uid, secondUid], key: promotions[promotionCalls++] || "same" }),
      owned: async ([id]) => owned.has(id) ? [id] : [],
      request: async (path) => { const id = path.split("/")[3]; if (details[id]) throw new Error(details[id]); return { json: async () => ({ title: id }) }; },
      chooseLicense: () => ({ offerId: "offer", name: "Professional" }) },
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async (message) => {
      sent.push(message.type);
      if (message.type === "openCheckout") { current = message.expected.uid; polls = 0; return { tabId: 2 }; }
      if (message.type !== "readCheckout") return { ok: true };
      const list = states[current] || ["completed"]; const state = list[Math.min(polls++, list.length - 1)];
      if (state === "completed") owned.add(current);
      if (state === "away") return { state: "loading", message: "", away: true };
      return { state, message: state };
    } }, storage: { local: { get: async (key) => ({ [key]: storage[key] }), set: async (data) => { Object.assign(storage, structuredClone(data)); } } } },
  });
  vm.runInContext(content, context);
  if (ownTab) vm.runInContext("watchOwnTab()", context);
  await vm.runInContext("runClaim({ mode: 'limited' }, 9)", context);
  return { progress: storage.fabClaimProgress, sent };
}

describe("limited run", () => {
  test("goes on after a failure of one item", async () => {
    for (const options of [{ states: { [uid]: ["closed"] } }, { details: { [uid]: "Fab answered 500. Reload Fab." } },
      { states: { [uid]: ["loading"] }, wait: 60000 }]) {
      const { progress } = await runHarness(options);
      expect(progress).toMatchObject({ added: 1, failed: 1, index: 2, phase: "error" });
      expect(progress.log.some((line) => line.includes(": failed, "))).toBe(true);
    }
  });
  test("stops for an unsafe order, a missing sign in and a changed promotion", async () => {
    for (const options of [{ states: { [uid]: ["unsafe"] } }, { details: { [uid]: "Fab answered 401. Reload Fab." } },
      { details: { [uid]: "Fab answered 403. Reload Fab." } }, { promotions: ["first", "second"] }]) {
      const { progress, sent } = await runHarness(options);
      expect(progress).toMatchObject({ added: 0, failed: 1, index: 0 });
      expect(progress.log.some((line) => line.startsWith("Limited claim stopped: "))).toBe(true);
      const isSignIn = options.details !== undefined;
      expect(progress.log.includes("Limited claim stopped: Sign in at fab.com, then try again.")).toBe(isSignIn);
      expect(sent).not.toContain("closeRunner");
    }
  });
  test("shows the checkout only after it stopped moving", async () => {
    expect((await runHarness({ states: { [uid]: ["loading", "ready", "completed"] }, wait: 2000 })).sent).not.toContain("showCheckout");
    expect((await runHarness({ states: { [uid]: [...Array(40).fill("guarded"), "completed"] }, wait: 2000 })).sent).toContain("showCheckout");
  });
  test("shows a checkout that went to a sign in page within seconds", async () => {
    const { sent, progress } = await runHarness({ states: { [uid]: [...Array(5).fill("away"), "completed"] }, wait: 2000 });
    expect(sent.filter((type) => type === "showCheckout")).toHaveLength(1);
    expect(progress.added).toBe(2);
  });
  test("closes only its own tab that the user never saw, and only after success", async () => {
    expect((await runHarness({ ownTab: true })).sent.at(-1)).toBe("closeRunner");
    for (const options of [{}, { ownTab: true, visible: true }, { ownTab: true, states: { [uid]: ["closed"] } }]) {
      expect((await runHarness(options)).sent).not.toContain("closeRunner");
    }
  });
});

test("normal Start stops at once without a sign in", async () => {
  const storage = {}; const requests = [];
  const context = vm.createContext({ console, URLSearchParams, setTimeout: (fn) => fn(), document: { cookie: "fab_csrftoken=test" },
    fetch: async (url) => {
      requests.push(url);
      if (!url.includes("/search?")) return { ok: false, status: 401 };
      return { ok: true, status: 200, json: async () => ({ results: Array.from({ length: 24 }, (_, index) => ({ uid: `item${index}` })) }) };
    },
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async () => ({}) },
      storage: { local: { get: async () => ({}), set: async (data) => { Object.assign(storage, structuredClone(data)); } } } },
  });
  vm.runInContext(content, context);
  await vm.runInContext("runClaim({ mode: 'search', batchPages: 20, parallelPages: 1, parallelChecks: 1, listingTypes: [], channels: [] }, 9)", context);
  expect(requests).toHaveLength(2);
  expect(storage.fabClaimProgress.phase).toBe("error");
  expect(storage.fabClaimProgress.log).toContain("Error: Sign in at fab.com, then try again.");
});
