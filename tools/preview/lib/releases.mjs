import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { root } from "../serve.mjs";

const COMMITS = { "1.5.2": "v1.5.2", "1.6.0": "v1.6.0", "1.7.0": "6f41b4a" };
const FOLDER = "claimer/";
const git = (...values) => execFileSync("git", values, { cwd: root, windowsHide: true });

export const createFolder = () => mkdtempSync(join(tmpdir(), "fab-release-"));
export const removeFolder = (folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
export const copyFiles = (from, to) => cpSync(from, to, { recursive: true });

export function writeRelease(version, current, folder) {
  const commit = COMMITS[version];
  if (!commit) {
    copyFiles(current, folder);
    const { version: now } = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    for (const name of ["manifest.json", "content.js"]) {
      const file = join(folder, name);
      writeFileSync(file, readFileSync(file, "utf8").replaceAll(`"${now}"`, `"${version}"`));
    }
    return;
  }
  for (const path of git("ls-tree", "-r", "--name-only", commit, FOLDER).toString().trim().split("\n")) {
    const target = join(folder, path.slice(FOLDER.length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, git("show", `${commit}:${path}`));
  }
}
