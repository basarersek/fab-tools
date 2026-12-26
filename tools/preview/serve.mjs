import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 4717;
const EXTENSION_CSP = "script-src 'self'; object-src 'self'";
const here = dirname(fileURLToPath(import.meta.url));
export const root = resolve(here, "..", "..");
export const extensions = ["claimer", "library"].filter((name) => existsSync(join(root, name, "manifest.json")));

const mounts = {
  ...Object.fromEntries(extensions.map((name) => [name, join(root, name)])),
  preview: here,
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export async function readSets() {
  const sets = [];
  for (const extension of extensions) {
    const text = await readFile(join(here, `${extension}.scenarios.json`), "utf8");
    sets.push({ extension, ...JSON.parse(text) });
  }
  return sets;
}

export const scenarioPath = (set, name) => `/${set.extension}/${set.page}?scenario=${encodeURIComponent(name)}`;

async function dataScript(extension) {
  const set = (await readSets()).find((entry) => entry.extension === extension);
  if (!set) return null;
  const manifest = JSON.parse(await readFile(join(mounts[extension], "manifest.json"), "utf8"));
  return `globalThis.previewData = ${JSON.stringify({ extension, manifest, scenarios: set.scenarios })};`;
}

function injectStub(html, extension) {
  const scripts = [
    `/preview/data.js?extension=${extension}`,
    "/preview/page/sample.js",
    `/preview/page/${extension}.js`,
    "/preview/page/stub.js",
  ].map((src) => `<script src="${src}"></script>`).join("");
  return html.replace(/<head[^>]*>/i, (head) => head + scripts);
}

async function indexPage() {
  const groups = (await readSets()).map((set) => {
    const links = Object.entries(set.scenarios)
      .map(([name, scenario]) => `<li><a href="${scenarioPath(set, name)}">${scenario.title}</a></li>`)
      .join("");
    return `<section><h2>${set.title}</h2><ul>${links}</ul></section>`;
  }).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview</title>
<link rel="stylesheet" href="/claimer/base.css"><link rel="stylesheet" href="/preview/index.css"></head>
<body><main>${groups}<section><h2>Base</h2><ul><li><a href="/preview/controls.html">Controls</a></li></ul></section></main></body></html>`;
}

function findFile(pathname) {
  const [, mount, ...rest] = pathname.split("/");
  if (!Object.hasOwn(mounts, mount) || pathname.includes("\0")) return null;
  const file = resolve(mounts[mount], rest.join("/"));
  const inside = relative(mounts[mount], file);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return null;
  return { mount, file };
}

async function answer(request) {
  if (!["GET", "HEAD"].includes(request.method)) return { status: 405 };
  let url;
  let pathname;
  try {
    url = new URL(request.url, `http://${HOST}`);
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return { status: 400 };
  }
  if (pathname === "/favicon.ico") return { status: 204 };
  if (pathname === "/") return { status: 200, type: mimeTypes[".html"], body: await indexPage() };
  if (pathname === "/preview/data.js") {
    const body = await dataScript(url.searchParams.get("extension"));
    return body ? { status: 200, type: mimeTypes[".js"], body } : { status: 404 };
  }
  const found = findFile(pathname);
  if (!found) return { status: 404 };
  try {
    const type = mimeTypes[extname(found.file).toLowerCase()] || "application/octet-stream";
    const body = await readFile(found.file);
    const isPage = found.mount !== "preview" && extname(found.file) === ".html";
    return { status: 200, type, body: isPage ? injectStub(body.toString("utf8"), found.mount) : body };
  } catch {
    return { status: 404 };
  }
}

export async function startServer(port = DEFAULT_PORT) {
  const server = createServer(async (request, response) => {
    let result;
    try {
      result = await answer(request);
    } catch (error) {
      result = { status: 500, type: "text/plain; charset=utf-8", body: error.message };
    }
    response.writeHead(result.status, {
      "Content-Type": result.type || "text/plain; charset=utf-8",
      "Content-Security-Policy": EXTENSION_CSP,
      "Cache-Control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : result.body);
  });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, HOST, done);
  });
  return {
    origin: `http://${HOST}:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { origin } = await startServer(Number(process.argv[2]) || DEFAULT_PORT);
    console.log(`Preview runs at ${origin}`);
  } catch (error) {
    console.error(error.code === "EADDRINUSE" ? "The port is in use. Pass another port as the first argument." : error.message);
    process.exitCode = 1;
  }
}
