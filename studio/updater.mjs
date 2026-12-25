import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.dirname(__dirname);

const CHECK_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 60000;

export function parseSemver(value) {
  if (typeof value !== "string") return null;
  const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(
    value.trim()
  );
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split(".") : [],
  };
}

export function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (const key of ["major", "minor", "patch"]) {
    if (pa[key] !== pb[key]) return pa[key] > pb[key] ? 1 : -1;
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) > Number(y) ? 1 : -1;
    if (xn !== yn) return xn ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

export function parseGithubRepo(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "github.com") return null;
    const m = u.pathname.match(/^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
    if (!m) return null;
    return { owner: m[1], repo: m[2] };
  } catch {
    return null;
  }
}

export async function readPluginMeta() {
  const pluginJsonPath = path.join(PLUGIN_ROOT, "plugin.json");
  const projectJsonPath = path.join(PLUGIN_ROOT, "project.json");
  let pluginMeta = {};
  let projectMeta = {};
  try {
    pluginMeta = JSON.parse(await fs.readFile(pluginJsonPath, "utf8"));
  } catch {}
  try {
    projectMeta = JSON.parse(await fs.readFile(projectJsonPath, "utf8"));
  } catch {}
  return {
    name: pluginMeta.displayName || pluginMeta.name || "GFlow Studio",
    version: pluginMeta.version || "1.2.0",
    githubUrl: projectMeta.githubUrl || "",
  };
}

async function fetchJson(url, userAgent) {
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": userAgent,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const err = new Error(`GitHub API HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function checkForUpdates({
  dataDir,
  force = false,
  channel = "stable",
  intervalHours = 6,
} = {}) {
  const ch = channel === "beta" ? "beta" : "stable";
  const rawHours = Number(intervalHours);
  const clampedHours = Number.isFinite(rawHours) ? Math.min(168, Math.max(1, rawHours)) : 6;
  const cacheTtlMs = clampedHours * 60 * 60 * 1000;

  const meta = await readPluginMeta();
  const repo = parseGithubRepo(meta.githubUrl);
  if (!repo) {
    return {
      status: "unconfigured",
      channel: ch,
      currentVersion: meta.version,
      githubUrl: meta.githubUrl,
      checkedAt: Date.now(),
    };
  }

  const cachePath = dataDir ? path.join(dataDir, "update-check.json") : null;
  if (!force && cachePath) {
    try {
      const cached = JSON.parse(await fs.readFile(cachePath, "utf8"));
      if (
        cached &&
        cached.channel === ch &&
        typeof cached.checkedAt === "number" &&
        Date.now() - cached.checkedAt < cacheTtlMs &&
        cached.currentVersion === meta.version
      ) {
        return { ...cached, cached: true };
      }
    } catch {}
  }

  const apiUrl =
    ch === "beta"
      ? `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases?per_page=10`
      : `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`;
  try {
    let release;
    if (ch === "beta") {
      const releases = await fetchJson(apiUrl, `gflow-studio/${meta.version}`);
      const nonDrafts = Array.isArray(releases) ? releases.filter((r) => r && !r.draft) : [];
      nonDrafts.sort((a, b) => {
        const ta = Date.parse(a.published_at || a.created_at || "") || 0;
        const tb = Date.parse(b.published_at || b.created_at || "") || 0;
        return tb - ta;
      });
      release = nonDrafts[0] || null;
      if (!release) {
        return {
          status: "no-release",
          channel: ch,
          currentVersion: meta.version,
          githubUrl: meta.githubUrl,
          checkedAt: Date.now(),
        };
      }
    } else {
      release = await fetchJson(apiUrl, `gflow-studio/${meta.version}`);
    }

    const latestVersion = String(release.tag_name || "").replace(/^v/i, "");
    const cmp = compareVersions(latestVersion, meta.version);
    if (cmp === null) {
      return {
        status: "error",
        channel: ch,
        currentVersion: meta.version,
        error: `Invalid release tag: ${release.tag_name}`,
        checkedAt: Date.now(),
      };
    }

    const assets = Array.isArray(release.assets) ? release.assets : [];
    const tgzName = `gflow-studio-v${latestVersion}.tar.gz`;
    const tgzAsset = assets.find((a) => a?.name === tgzName && a?.browser_download_url);
    const shaAsset = assets.find((a) => a?.name === `${tgzName}.sha256` && a?.browser_download_url);

    const result = {
      status: cmp > 0 ? "available" : "current",
      channel: ch,
      currentVersion: meta.version,
      latestVersion,
      releaseUrl: release.html_url || `${meta.githubUrl}/releases/tag/${encodeURIComponent(release.tag_name)}`,
      releaseNotes: String(release.body || "").slice(0, 4000),
      publishedAt: release.published_at || "",
      downloadUrl: tgzAsset?.browser_download_url || release.tarball_url || "",
      sha256Url: shaAsset?.browser_download_url || "",
      isAssetBundle: Boolean(tgzAsset),
      checkedAt: Date.now(),
    };

    if (cachePath) {
      try {
        await fs.mkdir(dataDir, { recursive: true });
        await fs.writeFile(cachePath, JSON.stringify(result, null, 2), "utf8");
      } catch {}
    }

    return result;
  } catch (err) {
    if (err.status === 404) {
      return {
        status: "no-release",
        channel: ch,
        currentVersion: meta.version,
        githubUrl: meta.githubUrl,
        checkedAt: Date.now(),
      };
    }
    return {
      status: "error",
      channel: ch,
      currentVersion: meta.version,
      githubUrl: meta.githubUrl,
      error: err?.message || "Failed to check updates",
      checkedAt: Date.now(),
    };
  }
}

async function downloadToFile(url, destPath, userAgent) {
  const res = await fetch(url, {
    headers: { "User-Agent": userAgent },
    redirect: "follow",
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Download failed: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(destPath, buf);
  return buf;
}

async function copyDirOverwrite(src, dest, skipNames = new Set()) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (skipNames.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirOverwrite(srcPath, destPath, skipNames);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

export async function applyUpdate({ dataDir, expectedVersion, channel = "stable" } = {}) {
  const check = await checkForUpdates({ dataDir, force: true, channel });
  if (check.status !== "available") {
    return {
      ok: false,
      status: check.status,
      message:
        check.status === "current"
          ? `Already on latest version (v${check.currentVersion}).`
          : check.error || "No update available.",
    };
  }
  if (expectedVersion && check.latestVersion !== expectedVersion) {
    return {
      ok: false,
      status: "version-changed",
      message: `Latest version changed to v${check.latestVersion}. Please check again.`,
    };
  }
  if (!check.downloadUrl) {
    return { ok: false, status: "error", message: "No downloadable release archive found." };
  }

  const tmpRoot = path.join(dataDir || path.join(PLUGIN_ROOT, "studio", "data"), "update-tmp");
  const archivePath = path.join(tmpRoot, "release.tar.gz");
  const extractDir = path.join(tmpRoot, "extracted");
  const userAgent = `gflow-studio/${check.currentVersion}`;

  try {
    await fs.rm(tmpRoot, { recursive: true, force: true });
    await fs.mkdir(extractDir, { recursive: true });

    const buf = await downloadToFile(check.downloadUrl, archivePath, userAgent);

    if (check.sha256Url) {
      const res = await fetch(check.sha256Url, {
        headers: { "User-Agent": userAgent },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) {
        const expectedHex = (await res.text()).trim().split(/\s+/)[0]?.toLowerCase();
        const actualHex = crypto.createHash("sha256").update(buf).digest("hex").toLowerCase();
        if (expectedHex && /^[a-f0-9]{64}$/.test(expectedHex) && expectedHex !== actualHex) {
          throw new Error("SHA-256 checksum mismatch; update aborted.");
        }
      }
    }

    await execFileAsync("tar", ["-xzf", archivePath, "-C", extractDir], {
      timeout: 30000,
      windowsHide: true,
    });

    // Determine source root (GitHub tarballs wrap files in a single top-level directory)
    const topEntries = await fs.readdir(extractDir, { withFileTypes: true });
    let sourceRoot = extractDir;
    if (topEntries.length === 1 && topEntries[0].isDirectory()) {
      const candidate = path.join(extractDir, topEntries[0].name);
      try {
        await fs.access(path.join(candidate, "plugin.json"));
        sourceRoot = candidate;
      } catch {}
    }

    // Verify plugin.json exists in extracted bundle
    const newPkgPath = path.join(sourceRoot, "studio", "package.json");
    const oldPkgPath = path.join(PLUGIN_ROOT, "studio", "package.json");
    let depsChanged = false;
    try {
      const [newPkg, oldPkg] = await Promise.all([
        fs.readFile(newPkgPath, "utf8").then(JSON.parse),
        fs.readFile(oldPkgPath, "utf8").then(JSON.parse),
      ]);
      depsChanged = JSON.stringify(newPkg.dependencies || {}) !== JSON.stringify(oldPkg.dependencies || {});
    } catch {}

    const skip = new Set(["node_modules", "data", ".git", "release", "update-tmp"]);
    await copyDirOverwrite(sourceRoot, PLUGIN_ROOT, skip);

    if (depsChanged) {
      const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
      await execFileAsync(npmCmd, ["install", "--omit=dev"], {
        cwd: path.join(PLUGIN_ROOT, "studio"),
        timeout: 120000,
        windowsHide: true,
      });
    }

    // Refresh cache to reflect new version
    if (dataDir) {
      try {
        await fs.rm(path.join(dataDir, "update-check.json"), { force: true });
      } catch {}
    }

    return {
      ok: true,
      status: "updated",
      version: check.latestVersion,
      needsRestart: true,
      message: `Updated to v${check.latestVersion}. Restart or reload Antigravity to apply.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: "error",
      message: err?.message || "Failed to apply update.",
    };
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}
