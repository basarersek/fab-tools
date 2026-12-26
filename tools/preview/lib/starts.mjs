import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { launchBrowser, navigate } from "./browser.mjs";
import { CAPTCHA, CHECKOUT_PATH, checkoutPage, fabPage, freeQuote, listing, offerFor, oldPreview, prices } from "./checkout.mjs";
import { copyFiles, createFolder, removeFolder, writeRelease } from "./releases.mjs";
import { attachWorker, loadExtension, openPopup, pressReload, readExtensionState, sleep, waitFor, waitForTarget } from "./targets.mjs";

const FAB = "https://www.fab.com/";
const EPIC = "https://payment-website-pci.ol.epicgames.com/";
const SIGN_IN_PAGE = "https://www.epicgames.com/id/login";
const DROP_TEXT = "Until January 5, 2099 at 9:59 AM ET";

const SLOW_PAGE = 6500;
const SHORT_PAGE = 2000;
const QUIET = 1500;
const BACKGROUND_TIMEOUT = 90000;
const BACKGROUND_SLOW = 10000;
const SECOND = 1000;
const DROP_AT = Date.UTC(2099, 0, 5, 14, 59);
const SIGN_IN_TIME = 9000;
const ITEMS = ["a", "b", "c"].map((letter) => `${letter.repeat(8)}-0000-4000-8000-000000000000`);

const asJson = (data) => ["application/json", JSON.stringify(data)];

function answerShop(url, body, shop) {
  if (url.pathname === CHECKOUT_PATH) {
    const item = ITEMS.find((uid) => url.searchParams.get("offers").includes(offerFor(uid)));
    shop.checkouts.push(item);
    return ["text/html", checkoutPage(Boolean(shop.usesPreview), shop.steps?.[item] || "")];
  }
  if (url.pathname.endsWith("/initialize")) return asJson(shop.usesPreview ? {} : freeQuote(url.searchParams.get("offer")));
  if (url.pathname.endsWith("/order-preview")) return asJson(oldPreview(JSON.parse(body).offerId));
  if (url.pathname.endsWith("/confirm-order")) {
    const [offerId, visibility] = JSON.parse(body).originatingRequest.split(" ");
    shop.owned.add(ITEMS.find((uid) => offerFor(uid) === offerId));
    shop.visibility.push(visibility);
    return asJson({ orderResponse: { orderStatus: "COMPLETED" } });
  }
  const uid = ITEMS.find((item) => url.pathname.startsWith(`/i/listings/${item}`));
  if (!uid) return null;
  return asJson(url.pathname.endsWith("/prices-infos") ? prices(uid) : listing(uid));
}

function answerFab(url, isDocument, body, shop) {
  const answer = shop && answerShop(url, body, shop);
  if (answer) return answer;
  if (isDocument) return ["text/html", fabPage];
  if (url.pathname === "/limited-time-free") {
    const blade = { uid: "promotion", title: "Limited time free", isLimitedFreeContent: true, tiles: ITEMS.map((uid) => ({ listing: { uid } })) };
    const json = JSON.stringify({ "/i/blades/free_content_blade": blade });
    return ["text/html", `<script id="js-json-data-prefetched-data" type="application/json">${json}</script>${DROP_TEXT}`];
  }
  if (url.pathname === "/i/users/me/listings-states") {
    const wanted = url.searchParams.getAll("listing_ids");
    return asJson(wanted.map((uid) => ({ uid, acquired: Boolean(shop?.owned.has(uid)) })));
  }
  if (url.pathname === "/i/listings/search") return asJson({ results: [] });
  return null;
}

async function serveFab(browser, delay, shop) {
  const session = await browser.attachBrowser();
  const seen = { pages: 0, starts: 0 };
  session.on("Fetch.requestPaused", async ({ requestId, request, resourceType }) => {
    const url = new URL(request.url);
    const isDocument = resourceType === "Document";
    if (resourceType === "Document" && url.origin === new URL(FAB).origin && url.pathname !== CHECKOUT_PATH) seen.pages++;
    const isFirstSearch = url.pathname === "/i/listings/search" && !url.searchParams.has("cursor");
    if (isFirstSearch || url.pathname === `/i/listings/${ITEMS[0]}`) seen.starts++;
    const answer = answerFab(url, isDocument, request.postData, shop);
    if (isDocument) await sleep(delay);
    if (isDocument && shop?.signedOut && request.url.startsWith(FAB)) {
      const location = { name: "Location", value: SIGN_IN_PAGE };
      await session.send("Fetch.fulfillRequest", { requestId, responseCode: 302, responseHeaders: [location] }).catch(() => {});
      return;
    }
    await session.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: answer ? 200 : 404,
      responseHeaders: [{ name: "Content-Type", value: answer?.[0] || "text/plain" }, { name: "Access-Control-Allow-Origin", value: "*" }, { name: "Set-Cookie", value: "fab_csrftoken=test; path=/" }],
      body: Buffer.from(answer?.[1] || "").toString("base64"),
    }).catch(() => {});
  });
  await session.send("Fetch.enable", { patterns: [FAB, EPIC, SIGN_IN_PAGE, CAPTCHA].map((origin) => ({ urlPattern: `${origin}*` })) });
  return seen;
}

function createPage(session) {
  const isShown = (selector) => session.evaluate(`document.querySelector(${JSON.stringify(selector)}).checkVisibility()`);
  const readStatus = () => session.evaluate("document.querySelector('#status').textContent");
  return {
    isShown,
    readStatus,
    readVersion: () => session.evaluate("chrome.runtime.getManifest().version"),
    isBackgroundReady: () => session.evaluate("Promise.race([chrome.runtime.sendMessage({ type: 'getTabId' }).then((answer) => Boolean(answer?.tabId), () => false), new Promise((done) => setTimeout(done, 2000, false))])"),
    isDisabled: (selector) => session.evaluate(`document.querySelector(${JSON.stringify(selector)}).disabled`),
    isChecked: (selector) => session.evaluate(`document.querySelector(${JSON.stringify(selector)}).checked`),
    readQuery: () => session.evaluate("document.querySelector('#query').value"),
    close: session.close,
    click: (selector) => waitFor(() => session.evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)});
      if (document.readyState !== "complete" || !button || button.disabled) return false;
      button.click();
      return true;
    })()`), `${selector} ready to press`),
    waitForStatus: (text) => waitFor(async () => (await readStatus()).includes(text), `status "${text}"`),
  };
}

const isSame = (left, right) => JSON.stringify(sortKeys(left)) === JSON.stringify(sortKeys(right));
const sortKeys = (value) => (value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort()) : value);
const readText = (path) => readFile(join(path, "manifest.json"), "utf8");

async function attachCheckout(browser) {
  const target = await waitForTarget(browser, ({ url }) => url.includes(CHECKOUT_PATH), "checkout tab");
  return browser.attach(target.targetId);
}

const cases = {
  "slow page, popup open": {
    delay: SLOW_PAGE,
    run: async ({ open, expect, waitForStart }) => {
      const page = await open();
      await page.click("#claimLimited");
      await page.waitForStatus("Opening Fab");
      const again = await open();
      await again.waitForStatus("Opening Fab");
      expect(await again.isShown("#stop"), "Stop is missing in a popup opened again");
      expect(!(await again.isShown("#start")), "Start is offered while Fab opens");
      await waitForStart("limited");
    },
  },
  "slow page, popup closed": {
    delay: SHORT_PAGE,
    run: async ({ popup, waitForStart }) => {
      const page = await popup();
      await page.click("#start");
      await page.waitForStatus("Opening Fab");
      await page.close();
      await waitForStart("search", { keepsTab: false });
    },
  },
  "Fab tab already open": {
    delay: 0,
    run: async ({ open, openFab, waitForStart }) => {
      await openFab("complete");
      const page = await open();
      await page.click("#claimLimited");
      await waitForStart("limited");
    },
  },
  "Fab tab still loading, popup closed": {
    delay: SHORT_PAGE,
    run: async ({ open, openFab, waitForStart }) => {
      const page = await open();
      await openFab("loading");
      await page.click("#start");
      await page.waitForStatus("Opening Fab");
      await page.close();
      await waitForStart("search");
    },
  },
  "three items claimed in the background": {
    delay: 0,
    shop: {},
    run: async ({ open, worker, expect, shop, waitForStart }) => {
      const page = await open();
      await worker.evaluate("fronted.length = 0; opened.length = 0");
      await page.click("#claimLimited");
      const progress = await waitForStart("limited", { keepsTab: false });
      expect(progress.added === ITEMS.length && progress.failed === 0, `${progress.added} added, ${progress.failed} failed: ${progress.log.join(" | ")}`);
      expect(shop.visibility.join() === ITEMS.map(() => "hidden").join(), `checkouts were ${shop.visibility}`);
      const tabs = await worker.evaluate("chrome.tabs.query({}).then((tabs) => ({ fronted, left: tabs.filter((tab) => opened.includes(tab.id)).length, opened: opened.length }))");
      expect(tabs.fronted.length === 0, `the front tab changed ${tabs.fronted.length} times`);
      expect(tabs.opened === ITEMS.length + 1 && tabs.left === 0, `${tabs.opened} tabs opened, ${tabs.left} left open`);
    },
  },
  "three items claimed in front": {
    delay: 0,
    shop: {},
    run: async ({ open, worker, expect, shop, waitForStart }) => {
      const page = await open();
      const front = await worker.evaluate("chrome.tabs.query({ active: true }).then(([tab]) => tab.id)");
      await page.click("#claimInBackground");
      const again = await open();
      await waitFor(async () => !(await again.isChecked("#claimInBackground")), "saved switch");
      await again.close();
      await worker.evaluate(`chrome.tabs.update(${front}, { active: true })`);
      await sleep(QUIET);
      await worker.evaluate("fronted.length = 0; opened.length = 0");
      await page.click("#claimLimited");
      const progress = await waitForStart("limited", { keepsTab: false });
      expect(progress.added === ITEMS.length, `${progress.added} added: ${progress.log.join(" | ")}`);
      expect(shop.visibility.join() === ITEMS.map(() => "visible").join(), `checkouts were ${shop.visibility}`);
      const { fronted, opened, active } = await worker.evaluate("chrome.tabs.query({ active: true }).then(([tab]) => ({ fronted, opened, active: tab.id }))");
      const checkouts = opened.slice(1);
      expect(fronted.join() === checkouts.flatMap((tab) => [tab, front]).join(), `front tabs were ${fronted}, checkouts ${checkouts}, user tab ${front}`);
      expect(active === front, "the tab of the user is not in front at the end");
    },
  },
  "agreement on the old checkout, front once": {
    delay: 0,
    shop: { usesPreview: true, steps: { [ITEMS[0]]: "agreement" } },
    run: async ({ browser, open, worker, expect, shop, read, waitForStart }) => {
      const page = await open();
      const front = await worker.evaluate("chrome.tabs.query({ active: true }).then(([tab]) => tab.id)");
      await worker.evaluate("fronted.length = 0");
      await page.click("#claimLimited");
      await waitFor(async () => (await read()).fabClaimProgress?.phase === "action", "action phase");
      await sleep(QUIET);
      const [checkout, ...more] = await worker.evaluate("fronted");
      expect(checkout && !more.length, `the front tab changed ${more.length + 1} times before the user acted`);
      expect(shop.owned.size === 0, "claimed without the user");
      const session = await attachCheckout(browser);
      expect(await session.evaluate("document.querySelector('input').checked === false"), "the agreement was ticked");
      await session.evaluate("document.querySelector('input').click()");
      const progress = await waitForStart("limited", { keepsTab: false });
      expect(progress.added === ITEMS.length, `${progress.added} added: ${progress.log.join(" | ")}`);
      const fronted = await worker.evaluate("fronted");
      expect(fronted.join() === [checkout, front].join(), `front tabs were ${fronted}, expected ${[checkout, front]}`);
    },
  },
  "CAPTCHA, front once, goes on when solved": {
    delay: 0,
    shop: { steps: { [ITEMS[0]]: "captcha" } },
    run: async ({ browser, open, worker, expect, shop, read, waitForStart }) => {
      const page = await open();
      await worker.evaluate("fronted.length = 0");
      await page.click("#claimLimited");
      await page.waitForStatus("Fab needs you");
      await sleep(QUIET);
      expect(shop.owned.size === 0, "claimed without the user");
      const session = await attachCheckout(browser);
      await session.evaluate("solveCaptcha()");
      const progress = await waitForStart("limited", { keepsTab: false });
      expect(progress.added === ITEMS.length, `${progress.added} added: ${progress.log.join(" | ")}`);
      expect((await worker.evaluate("fronted.length")) === 2, "the checkout did not come to the front exactly once");
      expect(!(await read()).fabClaimProgress.log.some((line) => line.includes("failed, ")), "an item failed");
    },
  },
  "license dialog closed by the user, next items go on": {
    delay: 0,
    shop: { steps: { [ITEMS[0]]: "dialog" } },
    run: async ({ browser, open, expect, shop, waitForStart }) => {
      const page = await open();
      await page.click("#claimLimited");
      await page.waitForStatus("Fab needs you");
      const session = await attachCheckout(browser);
      await session.close();
      const progress = await waitForStart("limited");
      expect(progress.added === 2 && progress.failed === 1, `${progress.added} added, ${progress.failed} failed`);
      expect(!shop.owned.has(ITEMS[0]), "the agreement was accepted for the user");
    },
  },
  "not signed in, then signed in": {
    delay: 0,
    pages: 2,
    shop: { signedOut: true },
    run: async ({ open, expect, shop, waitForStart }) => {
      const page = await open();
      const started = Date.now();
      await page.click("#claimLimited");
      await page.waitForStatus("Sign in at fab.com");
      expect(Date.now() - started < SIGN_IN_TIME, `the message took ${Date.now() - started} ms`);
      await (await open()).waitForStatus("Sign in at fab.com");
      shop.signedOut = false;
      await page.click("#claimLimited");
      const progress = await waitForStart("limited", { keepsTab: false });
      expect(progress.added === ITEMS.length, `${progress.added} added: ${progress.log.join(" | ")}`);
    },
  },
  ...Object.fromEntries(["1.5.2", "1.6.0", "1.7.0", "1.7.1", "1.7.2"].map((from) => [`files replaced over ${from}`, {
    delay: 0,
    pages: 2,
    shop: {},
    from,
    run: async ({ browser, worker: oldWorker, id, folder, path, openFab, open, expect, fabTabs, connect, waitForStart, remark }) => {
      expect((await oldWorker.evaluate("chrome.runtime.getManifest().version")) === from, `${from} is not loaded`);
      const saved = { fabClaimFilters: { query: "rock", listingTypes: ["material"], channels: [], hideMature: true, watchLimited: true }, fabClaimDone: ["saved"], fabLimitedDropAt: DROP_AT };
      const stuck = { running: true, runnerTabId: 1, mode: "limited", phase: "claiming", found: 3, index: 0, added: 0, owned: 0, skipped: 0, failed: 0, log: [] };
      await oldWorker.evaluate(`chrome.storage.local.set(${JSON.stringify({ ...saved, fabClaimProgress: stuck })})`);
      const userTab = await openFab("complete");
      copyFiles(path, folder);
      await oldWorker.detach();
      const { version } = JSON.parse(await readText(path));
      const early = await open();
      await early.waitForStatus("Update ready");
      expect(await early.isDisabled("#start") && await early.isDisabled("#claimLimited"), "a claim can start before the reload");
      await pressReload(browser, id);
      await sleep(QUIET);
      const page = await open();
      expect((await page.readVersion()) === version, `the popup runs ${await page.readVersion()} in place of ${version}`);
      const asked = Date.now();
      await waitFor(() => page.isBackgroundReady(), "background of the new version", BACKGROUND_TIMEOUT);
      const waited = Date.now() - asked;
      if (waited > BACKGROUND_SLOW) remark(`the browser started the background only after ${Math.round(waited / SECOND)} seconds`);
      const worker = await connect();
      expect((await worker.evaluate("chrome.runtime.getManifest().version")) === version, "the old background still runs");
      const kept = await worker.evaluate("chrome.storage.local.get()");
      for (const [key, value] of Object.entries(saved)) expect(isSame(kept[key], value), `${key} became ${JSON.stringify(kept[key])}`);
      expect((await page.readQuery()) === "rock", "the saved search is not shown");
      expect(await page.isChecked("#claimInBackground"), "claims in the background are not on by default");
      await page.click("#claimLimited");
      const progress = await waitForStart("limited", { tab: userTab });
      expect(progress.added === ITEMS.length && progress.runnerTabId !== userTab, `${progress.added} added in tab ${progress.runnerTabId}: ${progress.log.join(" | ")}`);
      expect((await fabTabs()).join() === String(userTab), "the open Fab tab was not left alone");
      expect(isSame((await worker.evaluate("chrome.storage.local.get()")).fabClaimDone.slice(0, 1), ["saved"]), "the list of handled items is lost");
      expect((await worker.evaluate("chrome.runtime.id")) === id, "the extension id changed");
    },
  }])),
  "files replaced with Developer mode off": {
    delay: 0,
    starts: 0,
    from: "1.7.2",
    developerMode: false,
    run: async ({ browser, id, folder, path, open, expect }) => {
      copyFiles(path, folder);
      await (await open()).waitForStatus("Update ready");
      await (await open()).waitForStatus("Update ready");
      const state = await readExtensionState(browser, id);
      expect(state === "ENABLED 1.7.2", `the extension is ${state}`);
    },
  },
  "new folder next to an old copy": {
    delay: 0,
    pages: 2,
    shop: {},
    beside: "1.6.0",
    run: async ({ open, openFab, expect, waitForStart }) => {
      const userTab = await openFab("complete");
      const page = await open();
      await page.click("#claimLimited");
      const progress = await waitForStart("limited", { tab: userTab });
      expect(progress.added === ITEMS.length, `${progress.added} added: ${progress.log.join(" | ")}`);
    },
  },
  "stopped while Fab opens": {
    delay: SHORT_PAGE,
    starts: 0,
    run: async ({ open, expect, read }) => {
      const page = await open();
      await page.click("#claimLimited");
      await page.waitForStatus("Opening Fab");
      await page.click("#stop");
      await page.waitForStatus("Ready");
      await sleep(SHORT_PAGE);
      expect(!(await read()).fabClaimProgress, "a stopped start still ran");
    },
  },
  "Fab tab closed while it opens": {
    delay: SHORT_PAGE,
    starts: 0,
    run: async ({ open, worker, read }) => {
      const page = await open();
      await page.click("#claimLimited");
      await page.waitForStatus("Opening Fab");
      await worker.evaluate(`chrome.tabs.remove(${(await read()).fabClaimStart.tabId})`);
      await page.waitForStatus("The Fab tab was closed");
      await (await open()).waitForStatus("The Fab tab was closed");
    },
  },
};

export async function testStart(executable, launchArguments, path, name) {
  const { delay, run, starts = 1, pages = 1, from, beside, developerMode = true } = cases[name];
  const shop = cases[name].shop ? { owned: new Set(), visibility: [], checkouts: [], ...cases[name].shop } : null;
  const folder = from || beside ? createFolder() : "";
  if (folder) writeRelease(from || beside, path, folder);
  const browser = await launchBrowser(executable, launchArguments);
  const errors = [];
  let note = "";
  try {
    const seen = await serveFab(browser, delay, shop);
    if (beside) await loadExtension(browser, folder);
    const id = await loadExtension(browser, from ? folder : path, developerMode);
    let worker = await attachWorker(browser, id);
    const connect = async () => {
      const next = await attachWorker(browser, id);
      worker = next;
      return next;
    };
    const url = `chrome-extension://${id}/popup.html`;
    const expect = (passed, message) => passed || errors.push(message);
    const read = () => worker.evaluate("chrome.storage.local.get()");
    const fabTabs = () => worker.evaluate(`chrome.tabs.query({ url: "${FAB}*" }).then((tabs) => tabs.map((tab) => tab.id))`);
    await worker.evaluate("globalThis.fronted = []; globalThis.opened = []; chrome.tabs.onActivated.addListener(({ tabId }) => fronted.push(tabId)); chrome.tabs.onCreated.addListener(({ id }) => opened.push(id))");
    await run({
      remark: (text) => { note = text; },
      browser, worker, expect, read, shop, id, url, folder, path, connect, fabTabs,
      open: async () => {
        const session = await browser.openPage();
        await navigate(session, url);
        return createPage(session);
      },
      popup: async () => createPage(await openPopup(browser, worker, url)),
      openFab: async (status) => {
        const tabId = await worker.evaluate(`chrome.tabs.create({ url: "${FAB}", active: false }).then((tab) => tab.id)`);
        const isReached = `chrome.tabs.get(${tabId}).then((tab) => tab.status === "${status}" && tab.url?.startsWith("${FAB}"))`;
        if (status === "complete") await waitFor(() => worker.evaluate(isReached), "open Fab tab");
        return tabId;
      },
      waitForStart: async (mode, { keepsTab = true, tab } = {}) => {
        const progress = await waitFor(async () => {
          const current = (await read()).fabClaimProgress;
          return current && !current.running && current.phase !== "stopped" && current;
        }, "claim run");
        await sleep(QUIET);
        const stored = await read();
        const tabs = await fabTabs();
        expect(progress.mode === mode, `ran ${progress.mode} in place of ${mode}`);
        const isRight = tab ? tabs.join() === String(tab) : keepsTab ? tabs.length === 1 && tabs[0] === progress.runnerTabId : tabs.length === 0;
        expect(isRight, `ran in tab ${progress.runnerTabId}, Fab tabs are ${tabs}`);
        expect(!stored.fabClaimStart, "the start is still waiting after the run");
        return progress;
      },
    });
    await sleep(QUIET);
    if (!shop) expect(seen.starts === starts, `${seen.starts} starts in place of ${starts}`);
    if (shop) expect(new Set(shop.checkouts).size === shop.checkouts.length, "a checkout was opened twice");
    expect(seen.pages <= pages, `${seen.pages} Fab pages opened`);
  } catch (error) {
    errors.push(error.message);
  } finally {
    await browser.close();
    if (folder) removeFolder(folder);
  }
  return { errors, note };
}

export const startCases = Object.keys(cases);
