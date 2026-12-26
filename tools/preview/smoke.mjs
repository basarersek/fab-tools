import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { installedBrowsers, launchBrowser, navigate, watchErrors } from "./lib/browser.mjs";
import { extensions as folders, root } from "./serve.mjs";

const SETTLE = 2500;
const DEBUG_EXTENSIONS = "--enable-unsafe-extension-debugging";
const SCREEN = ["--screen-info={1920x1080}", "--window-size=1280,1000"];
const ZOOM_STEP = 1.2;
const POPUP = { folder: "claimer", page: "popup.html", width: 380, height: 600, shell: ".popup", zooms: [1, 1.1, 1.25, 1.5, 2], reach: ["#start", "#advanced > summary"] };
const POLL = 100;
const STEADY_POLLS = 10;
const POPUP_TIMEOUT = 10000;
const extensions = [
  { folder: "claimer", page: "popup.html", required: "#start" },
  { folder: "library", page: "library.html", required: "#sync" },
].filter(({ folder }) => folders.includes(folder));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const isExpected = (entry) => {
  if (entry.source !== "network") return false;
  try {
    return new URL(entry.url).hostname === "www.fab.com";
  } catch {
    return false;
  }
};

async function findTarget(browser, matches) {
  const { targetInfos } = await browser.send("Target.getTargets");
  return targetInfos.find(matches);
}

const isWorkerOf = (id) => (target) => target.type === "service_worker" && target.url.includes(id);

async function watchWorker(browser, id) {
  const worker = await findTarget(browser, isWorkerOf(id));
  return worker ? watchErrors(await browser.attach(worker.targetId), isExpected) : [];
}

async function testExtension(browser, { folder, page, required }) {
  const { id } = await browser.send("Extensions.loadUnpacked", { path: join(root, folder) });
  const workerErrors = await watchWorker(browser, id);
  const session = await browser.openPage();
  const errors = await watchErrors(session, isExpected);
  const url = `chrome-extension://${id}/${page}`;
  await navigate(session, url);
  await sleep(SETTLE);
  const seen = await session.evaluate(`({
    href: location.href,
    api: Boolean(globalThis.chrome?.storage?.local),
    required: Boolean(document.querySelector(${JSON.stringify(required)})),
    styled: [...document.styleSheets].length > 0,
  })`);
  if (seen.href !== url) errors.push(`opened ${seen.href} in place of ${url}`);
  if (!seen.api) errors.push("extension storage is missing");
  if (!seen.required) errors.push(`${required} is missing`);
  if (!seen.styled) errors.push("no style sheet loaded");
  await session.close();
  return [...errors, ...workerErrors.map((error) => `service worker ${error}`)];
}

async function waitFor(check, label) {
  const deadline = Date.now() + POPUP_TIMEOUT;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(POLL);
  }
  throw new Error(`${label} did not appear`);
}

const waitForTarget = (browser, matches, label) => waitFor(() => findTarget(browser, matches), label);

async function waitForSteadySize(session) {
  const deadline = Date.now() + POPUP_TIMEOUT;
  let last = "";
  let steady = 0;
  while (Date.now() < deadline) {
    const size = await session.evaluate("`${document.readyState} ${innerWidth} ${innerHeight}`");
    steady = size === last && size.startsWith("complete") ? steady + 1 : 0;
    last = size;
    if (steady >= STEADY_POLLS) return;
    await sleep(POLL);
  }
  throw new Error(`popup size does not settle, last ${last}`);
}

const measurePopup = `((selectors) => {
  const isVisible = (element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth && element.contains(hit);
  };
  const [first] = selectors;
  const atOpen = isVisible(document.querySelector(first));
  const reached = selectors.map((selector) => {
    const element = document.querySelector(selector);
    element.scrollIntoView({ block: "nearest" });
    return isVisible(element);
  });
  return { width: innerWidth, height: innerHeight, pageWidth: document.querySelector(${JSON.stringify(POPUP.shell)}).getBoundingClientRect().width, atOpen, reached };
})`;

async function testPopup(executable, zoom) {
  const preferences = { partition: { default_zoom_level: { x: Math.log(zoom) / Math.log(ZOOM_STEP) } } };
  const browser = await launchBrowser(executable, [DEBUG_EXTENSIONS, ...SCREEN], preferences);
  try {
    const { id } = await browser.send("Extensions.loadUnpacked", { path: join(root, POPUP.folder) });
    await browser.openPage();
    const worker = await browser.attach((await waitForTarget(browser, isWorkerOf(id), "service worker")).targetId);
    await waitFor(() => worker.evaluate("Boolean(globalThis.chrome?.action?.openPopup)"), "extension API");
    await worker.evaluate("chrome.windows.getAll().then(([first]) => chrome.action.openPopup({ windowId: first.id }))");
    const url = `chrome-extension://${id}/${POPUP.page}`;
    const session = await browser.attach((await waitForTarget(browser, (target) => target.url === url, "popup")).targetId);
    const errors = await watchErrors(session, isExpected);
    await waitForSteadySize(session);
    const percent = Math.round(zoom * 100);
    const { data } = await session.send("Page.captureScreenshot", { format: "png" });
    const folder = join(root, "dist", "preview", POPUP.folder);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, `real_popup_${percent}.png`), Buffer.from(data, "base64"));
    const seen = await session.evaluate(`${measurePopup}(${JSON.stringify(POPUP.reach)})`);
    const height = Math.floor(POPUP.height / zoom);
    if (seen.width !== POPUP.width) errors.push(`popup is ${seen.width} wide in place of ${POPUP.width}`);
    if (seen.height !== height) errors.push(`popup is ${seen.height} high in place of ${height}`);
    if (seen.pageWidth !== seen.width) errors.push(`page is ${seen.pageWidth} wide in a ${seen.width} wide popup`);
    if (!seen.atOpen) errors.push(`${POPUP.reach[0]} is not visible when the popup opens`);
    POPUP.reach.forEach((selector, index) => {
      if (!seen.reached[index]) errors.push(`${selector} cannot be reached`);
    });
    console.log(`${POPUP.folder} popup at ${percent} percent: ${errors.length ? "failed" : "passed"}, ${seen.width}x${seen.height}`);
    for (const error of errors) console.log(`  ${error}`);
    return errors.length > 0;
  } finally {
    await browser.close();
  }
}

async function testBrowser(executable) {
  const browser = await launchBrowser(executable, [DEBUG_EXTENSIONS]);
  try {
    let failed = false;
    for (const extension of extensions) {
      const errors = await testExtension(browser, extension);
      failed ||= errors.length > 0;
      console.log(`${extension.folder}: ${errors.length ? "failed" : "passed"}`);
      for (const error of errors) console.log(`  ${error}`);
    }
    return failed;
  } finally {
    await browser.close();
  }
}

const browsers = installedBrowsers();
let finished = false;
for (const executable of browsers) {
  try {
    let failed = await testBrowser(executable);
    for (const zoom of POPUP.zooms) failed = (await testPopup(executable, zoom)) || failed;
    console.log(`Tested with ${executable}`);
    if (failed) process.exitCode = 1;
    finished = true;
    break;
  } catch (error) {
    console.error(`${executable}: ${error.message}`);
  }
}
if (!finished) {
  console.error(browsers.length ? "No installed browser could run the test." : "Neither Edge nor Chrome is installed.");
  process.exitCode = 1;
}
