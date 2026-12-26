import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const COMMAND_TIMEOUT = 30000;
const CLOSE_TIMEOUT = 4000;
const REMOVE = { recursive: true, force: true, maxRetries: 20, retryDelay: 150 };

function candidates() {
  if (process.platform === "win32") {
    const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    return ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"]
      .flatMap((path) => roots.map((folder) => join(folder, path)));
  }
  if (process.platform === "darwin") {
    return [
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ];
  }
  return ["/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium"];
}

export const installedBrowsers = () => candidates().filter((path) => existsSync(path));

export async function launchBrowser(executable, extraArguments = [], preferences = null) {
  const profile = mkdtempSync(join(tmpdir(), "fab-preview-"));
  if (preferences) {
    mkdirSync(join(profile, "Default"));
    writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify(preferences));
  }
  const start = (values, options) => {
    try {
      return spawn(executable, values, options);
    } catch (error) {
      rmSync(profile, REMOVE);
      throw error;
    }
  };
  const child = start([
    "--headless=new",
    "--remote-debugging-pipe",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--no-startup-window",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-sync",
    "--mute-audio",
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
    ...extraArguments,
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" });

  let nextId = 1;
  let ended = false;
  let cleaned = false;
  let buffered = [];
  const waiting = new Map();
  const listeners = new Set();
  const finished = new Promise((done) => child.once("exit", done));

  function fail(reason) {
    ended = true;
    for (const { reject, timer } of waiting.values()) {
      clearTimeout(timer);
      reject(new Error(reason));
    }
    waiting.clear();
  }

  function failSession(sessionId) {
    for (const [id, entry] of waiting) {
      if (entry.sessionId !== sessionId) continue;
      waiting.delete(id);
      clearTimeout(entry.timer);
      entry.reject(new Error(`${entry.method} got no answer, the page closed.`));
    }
  }

  function receive(text) {
    const message = JSON.parse(text);
    if (!message.id) {
      if (message.method === "Target.detachedFromTarget") failSession(message.params.sessionId);
      for (const listener of listeners) listener(message);
      return;
    }
    const entry = waiting.get(message.id);
    if (!entry) return;
    waiting.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
    else entry.resolve(message.result);
  }

  child.once("error", (error) => fail(error.message));
  child.once("exit", () => fail("The browser ended early."));
  child.stdio[3].on("error", (error) => fail(error.message));
  child.stdio[4].on("error", (error) => fail(error.message));
  child.stdio[4].on("data", (chunk) => {
    let start = 0;
    for (let end = chunk.indexOf(0); end !== -1; end = chunk.indexOf(0, start)) {
      buffered.push(chunk.subarray(start, end));
      const text = Buffer.concat(buffered).toString("utf8");
      buffered = [];
      start = end + 1;
      receive(text);
    }
    if (start < chunk.length) buffered.push(chunk.subarray(start));
  });

  function send(method, params = {}, sessionId = undefined) {
    if (ended) return Promise.reject(new Error("The browser is not running."));
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(`${method} got no answer.`));
      }, COMMAND_TIMEOUT);
      waiting.set(id, { resolve, reject, timer, method, sessionId });
      child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  function cleanNow() {
    if (cleaned) return;
    cleaned = true;
    if (child.pid && child.exitCode === null) {
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
      else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    }
    try {
      rmSync(profile, REMOVE);
    } catch (error) {
      console.error(`Could not delete ${profile}: ${error.message}`);
    }
  }

  const onSignal = () => process.exit(130);
  process.once("exit", cleanNow);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  async function close() {
    if (!ended) {
      send("Browser.close").catch(() => {});
      await Promise.race([finished, new Promise((done) => setTimeout(done, CLOSE_TIMEOUT).unref())]);
    }
    if (child.exitCode !== null) {
      await rm(profile, REMOVE).then(() => { cleaned = true; }, () => {});
    }
    cleanNow();
    process.off("exit", cleanNow);
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  function createSession(sessionId, targetId) {
    const session = {
      targetId,
      send: (method, params) => send(method, params, sessionId),
      on: (method, handler) => {
        const listener = (message) => {
          if (message.sessionId === sessionId && message.method === method) handler(message.params);
        };
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      evaluate: async (expression) => {
        const answer = await session.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (answer.exceptionDetails) throw new Error(describeException(answer.exceptionDetails));
        return answer.result.value;
      },
      detach: () => send("Target.detachFromTarget", { sessionId }),
      close: () => send("Target.closeTarget", { targetId }).catch(() => {}),
    };
    return session;
  }

  async function attach(targetId) {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    return createSession(sessionId, targetId);
  }

  async function attachBrowser() {
    const { sessionId } = await send("Target.attachToBrowserTarget");
    return createSession(sessionId);
  }

  async function openPage(browserContextId) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    return attach(targetId);
  }

  try {
    await send("Browser.getVersion");
  } catch (error) {
    await close();
    throw error;
  }
  return { send, attach, attachBrowser, openPage, close };
}

export const describeException = (details) =>
  (details.exception?.description || details.exception?.value || details.text || "unknown error").toString().split("\n").slice(0, 2).join(" ");

export async function watchErrors(session, isExpected = () => false) {
  const errors = [];
  session.on("Runtime.exceptionThrown", ({ exceptionDetails }) => errors.push(`exception: ${describeException(exceptionDetails)}`));
  session.on("Runtime.consoleAPICalled", ({ type, args }) => {
    if (type !== "error" && type !== "assert") return;
    errors.push(`console: ${args.map((entry) => entry.value ?? entry.description ?? entry.type).join(" ")}`);
  });
  session.on("Log.entryAdded", ({ entry }) => {
    if (entry.level === "error" && !isExpected(entry)) errors.push(`${entry.source}: ${entry.text} ${entry.url || ""}`.trim());
  });
  await session.send("Runtime.enable");
  await session.send("Log.enable");
  return errors;
}

export async function navigate(session, url) {
  await session.send("Page.enable");
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${url} did not finish loading.`)), COMMAND_TIMEOUT);
    const off = session.on("Page.loadEventFired", () => {
      clearTimeout(timer);
      off();
      resolve();
    });
  });
  loaded.catch(() => {});
  const { errorText } = await session.send("Page.navigate", { url });
  if (errorText) throw new Error(`${url}: ${errorText}`);
  await loaded;
}
