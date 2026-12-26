import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { installedBrowsers, launchBrowser, navigate, watchErrors } from "./lib/browser.mjs";
import { startCases, testStart } from "./lib/starts.mjs";
import { attachWorker, findTarget, isWorkerOf, loadExtension, openPopup, sleep } from "./lib/targets.mjs";
import { extension, root } from "./serve.mjs";

const SETTLE = 2500;
const AT_ONCE = Number(process.argv[2]) || 8;
const SECOND = 1000;
const DEBUG_EXTENSIONS = "--enable-unsafe-extension-debugging";
const SCREEN = ["--screen-info={1920x1080}", "--window-size=1280,1000"];
const ZOOM_STEP = 1.2;
const POPUP = { page: "popup.html", width: 380, height: 600, shell: ".popup", zooms: [1, 1.1, 1.25, 1.5, 2], reach: ["#start", "#advanced > summary"] };
const POLL = 100;
const STEADY_POLLS = 10;
const POPUP_TIMEOUT = 30000;

const nameOf = (executable) => basename(executable, ".exe");

const isExpected = (entry) => {
  if (entry.source !== "network") return false;
  try {
    return new URL(entry.url).hostname === "www.fab.com";
  } catch {
    return false;
  }
};

async function watchWorker(browser, id) {
  const worker = await findTarget(browser, isWorkerOf(id));
  return worker ? watchErrors(await browser.attach(worker.targetId), isExpected) : [];
}

async function testExtension(browser) {
  const [required] = POPUP.reach;
  const id = await loadExtension(browser, join(root, extension));
  const workerErrors = await watchWorker(browser, id);
  const session = await browser.openPage();
  const errors = await watchErrors(session, isExpected);
  const url = `chrome-extension://${id}/${POPUP.page}`;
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

async function checkPopup(session, executable, zoom) {
  const errors = await watchErrors(session, isExpected);
  await waitForSteadySize(session);
  const percent = Math.round(zoom * 100);
  const { data } = await session.send("Page.captureScreenshot", { format: "png" });
  const seen = await session.evaluate(`${measurePopup}(${JSON.stringify(POPUP.reach)})`);
  const folder = join(root, "dist", "preview", extension);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `real_popup_${nameOf(executable)}_${percent}.png`), Buffer.from(data, "base64"));
  const height = Math.floor(POPUP.height / zoom);
  if (seen.width !== POPUP.width) errors.push(`popup is ${seen.width} wide in place of ${POPUP.width}`);
  if (seen.height !== height) errors.push(`popup is ${seen.height} high in place of ${height}`);
  if (seen.pageWidth !== seen.width) errors.push(`page is ${seen.pageWidth} wide in a ${seen.width} wide popup`);
  if (!seen.atOpen) errors.push(`${POPUP.reach[0]} is not visible when the popup opens`);
  POPUP.reach.forEach((selector, index) => {
    if (!seen.reached[index]) errors.push(`${selector} cannot be reached`);
  });
  return { errors, note: `${seen.width}x${seen.height}` };
}

async function testPopup(executable, zoom) {
  const preferences = { partition: { default_zoom_level: { x: Math.log(zoom) / Math.log(ZOOM_STEP) } } };
  const browser = await launchBrowser(executable, [DEBUG_EXTENSIONS, ...SCREEN], preferences);
  try {
    const id = await loadExtension(browser, join(root, extension));
    const worker = await attachWorker(browser, id);
    const url = `chrome-extension://${id}/${POPUP.page}`;
    const open = () => openPopup(browser, worker, url);
    try {
      return await checkPopup(await open(), executable, zoom);
    } catch (error) {
      if (await findTarget(browser, (target) => target.url === url)) throw error;
      const { errors, note } = await checkPopup(await open(), executable, zoom);
      return { errors, note: `${note}, opened again after the browser closed it` };
    }
  } finally {
    await browser.close();
  }
}

async function testPage(executable) {
  const browser = await launchBrowser(executable, [DEBUG_EXTENSIONS]);
  try {
    return { errors: await testExtension(browser) };
  } finally {
    await browser.close();
  }
}

async function checkStart(executable) {
  let browser;
  try {
    browser = await launchBrowser(executable);
    return { executable, version: (await browser.send("Browser.getVersion")).product };
  } catch (error) {
    return { executable, problem: error.message };
  } finally {
    await browser?.close();
  }
}

const createJobs = (executable) => [
  { name: "extension page", run: () => testPage(executable) },
  ...POPUP.zooms.map((zoom) => ({ name: `popup at ${Math.round(zoom * 100)} percent`, run: () => testPopup(executable, zoom) })),
  ...startCases.map((name) => ({
    name: `start, ${name}`, run: () => testStart(executable, [DEBUG_EXTENSIONS, ...SCREEN], join(root, extension), name),
  })),
].map((job) => ({ ...job, executable }));

async function runJob(job) {
  try {
    return { ...job, ...await job.run() };
  } catch (error) {
    return { ...job, errors: [error.message] };
  }
}

async function runJobs(jobs) {
  const results = [];
  let next = 0;
  const work = async () => {
    while (next < jobs.length) {
      const index = next++;
      results[index] = await runJob(jobs[index]);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return results;
}

const started = Date.now();
const browsers = await Promise.all(installedBrowsers().map(checkStart));
const lists = browsers.filter(({ problem }) => !problem).map(({ executable }) => createJobs(executable));
const results = await runJobs((lists[0] || []).flatMap((job, index) => lists.map((list) => list[index])));
for (const { executable, version, problem } of browsers) {
  if (problem) {
    console.log(`${executable}\n  could not start and was not tested: ${problem}`);
    process.exitCode = 1;
    continue;
  }
  const own = results.filter((result) => result.executable === executable);
  const failed = own.filter((result) => result.errors.length);
  console.log(`${executable}, ${version}`);
  for (const { name, errors, note } of own) {
    console.log(`  ${name}: ${errors.length ? "failed" : "passed"}${note ? `, ${note}` : ""}`);
    for (const error of errors) console.log(`    ${error}`);
  }
  console.log(`  ${own.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) process.exitCode = 1;
}
for (const name of ["msedge", "chrome"]) {
  if (!browsers.some(({ executable }) => nameOf(executable) === name)) console.log(`${name} is not installed and was not tested`);
}
if (!browsers.length) process.exitCode = 1;
console.log(`${AT_ONCE} at once, ${Math.round((Date.now() - started) / SECOND)} seconds`);
