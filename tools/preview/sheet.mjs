import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { installedBrowsers, launchBrowser } from "./lib/browser.mjs";
import { extensions, root } from "./serve.mjs";

const SCALE = 2;
const START_SIZE = 800;
const pictures = join(root, "dist", "preview");
const output = join(pictures, "sheets");

const buildPage = `(async (styles, stacked, figures) => {
  const style = document.createElement("style");
  style.textContent = styles;
  document.head.append(style);
  document.body.classList.toggle("stacked", stacked);
  document.body.replaceChildren(...await Promise.all(figures.map(async ({ label, toolbar, images }) => {
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    const strip = document.createElement("div");
    caption.textContent = label;
    strip.className = toolbar ? "toolbar" : "";
    strip.style.background = toolbar || "";
    strip.append(...await Promise.all(images.map(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      image.width = image.naturalWidth / devicePixelRatio;
      return image;
    })));
    figure.append(caption, strip);
    return figure;
  })));
  const { width, height } = document.body.getBoundingClientRect();
  return { width: Math.ceil(width), height: Math.ceil(height) };
})`;

async function readShot({ picture, label }, theme) {
  const file = join(pictures, `${picture}_${theme}.png`);
  try {
    return { label, images: [await readFile(file, "base64")] };
  } catch {
    throw new Error(`${file} is missing. Run shoot.mjs first.`);
  }
}

async function readIcons({ sizes, toolbars }) {
  const files = sizes.flatMap((size) => extensions.map((folder) => join(root, folder, "icons", `icon${size}.png`)));
  const images = await Promise.all(files.map((file) => readFile(file, "base64")));
  return toolbars.map(({ label, color }) => ({ label, toolbar: color, images }));
}

const isAvailable = ({ shots = [] }) => shots.every(({ picture }) => extensions.includes(picture.split("/")[0]));

async function buildSheet(browser, styles, { name, theme, scale = SCALE, stacked = false, shots, icons }) {
  const loaded = icons ? await readIcons(icons) : await Promise.all(shots.map((shot) => readShot(shot, theme)));
  const session = await browser.openPage();
  try {
    const resize = (width, height) =>
      session.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    await resize(START_SIZE, START_SIZE);
    const { frameTree } = await session.send("Page.getFrameTree");
    await session.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: "<!doctype html><html lang=en><title>Sheet</title><body>" });
    await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    const { width, height } = await session.evaluate(`${buildPage}(${JSON.stringify(styles)}, ${stacked}, ${JSON.stringify(loaded)})`);
    await resize(width, height);
    const { data } = await session.send("Page.captureScreenshot", { format: "png" });
    const file = join(output, `${name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log(file);
  } finally {
    await session.close();
  }
}

async function main() {
  const words = process.argv.slice(2);
  const sheets = JSON.parse(await readFile(new URL("./sheets.json", import.meta.url), "utf8"))
    .filter((sheet) => isAvailable(sheet) && words.every((word) => sheet.name.includes(word)));
  if (!sheets.length) throw new Error("No sheet matches these words.");
  const [executable] = installedBrowsers();
  if (!executable) throw new Error("Neither Edge nor Chrome is installed.");
  const styles = (await Promise.all([join(root, "claimer", "base.css"), new URL("./sheet.css", import.meta.url)]
    .map((file) => readFile(file, "utf8")))).join("\n");
  await mkdir(output, { recursive: true });
  const browser = await launchBrowser(executable);
  try {
    for (const sheet of sheets) await buildSheet(browser, styles, sheet);
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
