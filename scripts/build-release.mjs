import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(__dirname);

const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
const version = plugin.version;
const outDir = path.join(ROOT, "release");
fs.mkdirSync(outDir, { recursive: true });

// Ensure frontend bundle is up to date
execFileSync(process.execPath, ["build.mjs"], {
  cwd: path.join(ROOT, "studio"),
  stdio: "inherit",
});

const archiveName = `gflow-studio-v${version}.tar.gz`;
const archivePath = path.join(outDir, archiveName);
const shaPath = `${archivePath}.sha256`;

const include = [
  "assets",
  "rules",
  "skills",
  "scripts",
  "mcp_config.json",
  "plugin.json",
  "project.json",
  "README.md",
  "install.bat",
  "install.ps1",
  "install.sh",
  "studio/dist",
  "studio/src",
  "studio/build.mjs",
  "studio/server.mjs",
  "studio/tracker.mjs",
  "studio/updater.mjs",
  "studio/package.json",
  "studio/package-lock.json",
  "studio/google-one-export.snippet",
].filter((rel) => fs.existsSync(path.join(ROOT, rel)));

execFileSync("tar", ["-czf", archivePath, ...include], {
  cwd: ROOT,
  stdio: "inherit",
});

const hash = crypto.createHash("sha256").update(fs.readFileSync(archivePath)).digest("hex");
fs.writeFileSync(shaPath, `${hash}  ${archiveName}\n`, "utf8");

console.log(`Built ${archivePath}`);
console.log(`SHA-256: ${hash}`);
