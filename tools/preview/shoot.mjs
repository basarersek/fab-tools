import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { installedBrowsers, launchBrowser, navigate, watchErrors } from "./lib/browser.mjs";
import { extensions, readSets, root, scenarioPath, startServer } from "./serve.mjs";

const WORKERS = 4;
const MIN_CONTRAST = 4.5;
const MISSING_PICTURE = "/preview/thumbs/missing.jpg";
const themes = ["light", "dark"];
const output = join(root, "dist", "preview");
const checks = await readFile(new URL("./lib/checks.js", import.meta.url), "utf8");

const settle = `(async () => {
  await window.previewReady;
  await document.fonts.ready;
  const visible = [...document.images].filter((image) => {
    const box = image.getBoundingClientRect();
    return image.src && box.width && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
  });
  await Promise.race([
    Promise.all(visible.map((image) => image.decode().catch(() => {}))),
    new Promise((done) => setTimeout(done, 3000)),
  ]);
  await new Promise((done) => setTimeout(done, 120));
})()`;

async function listJobs(words) {
  const jobs = [];
  const add = (job) => {
    const label = `${job.folder} ${job.name} ${job.sizeName} ${job.theme}`;
    if (words.every((word) => label.includes(word))) jobs.push({ ...job, label });
  };
  for (const set of await readSets()) {
    for (const [name, scenario] of Object.entries(set.scenarios)) {
      for (const [sizeName, size] of Object.entries(scenario.sizes || set.sizes)) {
        for (const theme of themes) {
          add({ folder: set.extension, name, sizeName, size, theme, path: scenarioPath(set, name), maxHeight: set.maxHeight });
        }
      }
    }
  }
  for (const theme of themes) {
    add({ folder: "controls", name: "controls", sizeName: "1100x1060", size: [1100, 1060, 2], theme, path: "/preview/controls.html" });
  }
  return jobs;
}

async function forceStates(session) {
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root: page } = await session.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await session.send("DOM.querySelectorAll", { nodeId: page.nodeId, selector: "[data-force]" });
  for (const nodeId of nodeIds) {
    const { attributes } = await session.send("DOM.getAttributes", { nodeId });
    const states = attributes[attributes.indexOf("data-force") + 1].split(" ");
    await session.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: states });
  }
}

async function shoot(browser, context, origin, job) {
  const session = await browser.openPage(context);
  try {
    const errors = await watchErrors(session, (entry) => entry.url?.endsWith(MISSING_PICTURE));
    const [width, height, scale] = job.size;
    await session.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    await session.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: job.theme }, { name: "prefers-reduced-motion", value: "reduce" }],
    });
    await navigate(session, origin + job.path);
    await session.evaluate(settle);
    await forceStates(session);
    const problems = await session.evaluate(`${checks}(${JSON.stringify({ maxHeight: job.maxHeight, minContrast: MIN_CONTRAST })})`);
    const { data } = await session.send("Page.captureScreenshot", { format: "png" });
    const folder = join(output, job.folder);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, `${job.name}_${job.sizeName}_${job.theme}.png`), Buffer.from(data, "base64"));
    return [...errors, ...problems];
  } finally {
    await session.close();
  }
}

async function compareBase() {
  const [first, ...others] = await Promise.all(extensions.map((folder) => readFile(join(root, folder, "base.css"))));
  return others.every((file) => file.equals(first)) ? [] : [`base.css is not the same file in ${extensions.join(" and ")}`];
}

async function main() {
  const jobs = await listJobs(process.argv.slice(2));
  if (!jobs.length) throw new Error("No scenario matches these words.");
  const [executable] = installedBrowsers();
  if (!executable) throw new Error("Neither Edge nor Chrome is installed.");
  const failures = new Map();
  const baseProblems = await compareBase();
  if (baseProblems.length) failures.set("shared files", baseProblems);
  const total = jobs.length;
  const server = await startServer(0);
  let browser;
  try {
    browser = await launchBrowser(executable);
    const work = async () => {
      const { browserContextId } = await browser.send("Target.createBrowserContext");
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const problems = await shoot(browser, browserContextId, server.origin, job).catch((error) => [error.message]);
        if (problems.length) failures.set(job.label, problems);
      }
    };
    await Promise.all(Array.from({ length: Math.min(WORKERS, total) }, work));
  } finally {
    await browser?.close();
    server.close();
  }
  const labelsByProblem = new Map();
  for (const [label, problems] of failures) {
    for (const problem of problems) labelsByProblem.set(problem, [...(labelsByProblem.get(problem) || []), label]);
  }
  for (const [problem, labels] of labelsByProblem) console.log(`${problem}\n  in ${labels.sort().join(", ")}`);
  console.log(`${total} pictures in ${output}, ${failures.size} with problems`);
  if (failures.size) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
