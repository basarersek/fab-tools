const POLL = 100;
const TIMEOUT = 40000;

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function waitFor(check, label, timeout = TIMEOUT) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(POLL);
  }
  throw new Error(`${label} did not appear`);
}

export async function findTarget(browser, matches) {
  const { targetInfos } = await browser.send("Target.getTargets");
  return targetInfos.find(matches);
}

export const isWorkerOf = (id) => (target) => target.type === "service_worker" && target.url.includes(id);

export const waitForTarget = (browser, matches, label) => waitFor(() => findTarget(browser, matches), label);

async function openExtensionsPage(browser) {
  const page = await browser.openPage();
  await page.send("Page.navigate", { url: "chrome://extensions" });
  await waitFor(() => page.evaluate("Boolean(globalThis.chrome?.developerPrivate)").catch(() => false), "extensions page");
  return page;
}

const readDeveloperMode = "chrome.developerPrivate.getProfileConfiguration().then((profile) => profile.inDeveloperMode)";

async function setDeveloperMode(browser, isOn) {
  const page = await openExtensionsPage(browser);
  await page.evaluate(`chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: ${isOn} })`);
  await waitFor(async () => (await page.evaluate(readDeveloperMode)) === isOn, `Developer mode ${isOn ? "on" : "off"}`);
  return page;
}

export async function loadExtension(browser, path, developerMode = true) {
  const page = await setDeveloperMode(browser, developerMode);
  const { id } = await browser.send("Extensions.loadUnpacked", { path });
  await browser.openPage();
  await page.close();
  await waitFor(async () => !(await findTarget(browser, (target) => target.targetId === page.targetId)), "closed extensions page");
  return id;
}

export async function pressReload(browser, id) {
  const page = await openExtensionsPage(browser);
  await page.evaluate(`chrome.developerPrivate.reload("${id}", { failQuietly: true })`);
  await page.close();
}

export async function readExtensionState(browser, id) {
  const page = await openExtensionsPage(browser);
  const state = await page.evaluate(`chrome.developerPrivate.getExtensionInfo("${id}").then((info) => \`\${info.state} \${info.version}\`)`);
  await page.close();
  return state;
}

export async function attachWorker(browser, id) {
  const worker = await browser.attach((await waitForTarget(browser, isWorkerOf(id), "service worker")).targetId);
  await waitFor(() => worker.evaluate("Boolean(globalThis.chrome?.action?.openPopup)"), "extension API");
  return worker;
}

export async function openPopup(browser, worker, url) {
  await worker.evaluate(`{
    globalThis.popupProblem = "";
    chrome.windows.getAll().then(([first]) => chrome.action.openPopup({ windowId: first.id })).catch((error) => { popupProblem = error.message; });
    true;
  }`);
  const popup = await waitFor(async () => {
    const target = await findTarget(browser, ({ url: current }) => current === url);
    const problem = !target && await worker.evaluate("popupProblem");
    if (problem) throw new Error(`popup did not open: ${problem}`);
    return target;
  }, "popup");
  return browser.attach(popup.targetId);
}
