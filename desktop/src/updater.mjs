import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { desktopT } from './i18n.mjs';
import { RELEASE_PUBLIC_KEY, isReleaseSigned } from './release-signature.mjs';

const DEFAULT_FEED_URL = 'https://api.github.com/repos/DomingoUnizar/FuckPilot/releases/latest';
const DEFAULT_RELEASES_URL = 'https://api.github.com/repos/DomingoUnizar/FuckPilot/releases?per_page=10';
const METADATA_TIMEOUT_MS = 30_000;
const TRUSTED_ASSET_HOSTS = new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

function parseSemver(raw) {
  const clean = String(raw || '').trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(clean);
  if (!m) throw new Error(`Invalid version: ${raw}`);
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : [],
  };
}

export function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (const key of ['major', 'minor', 'patch']) {
    if (pa[key] !== pb[key]) return pa[key] > pb[key] ? 1 : -1;
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    const ia = pa.pre[i];
    const ib = pb.pre[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const na = /^\d+$/.test(ia) ? Number(ia) : null;
    const nb = /^\d+$/.test(ib) ? Number(ib) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na > nb ? 1 : -1;
    } else if (na !== null) {
      return -1;
    } else if (nb !== null) {
      return 1;
    } else if (ia !== ib) {
      return ia > ib ? 1 : -1;
    }
  }
  return 0;
}

export function parseSha256Sums(text) {
  const map = new Map();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([a-fA-F0-9]{64})\s+[* ]?(.+)$/.exec(line);
    if (!m) continue;
    const hex = m[1].toLowerCase();
    const file = path.basename(m[2].trim().replace(/^\.\//, ''));
    map.set(file, hex);
  }
  return map;
}

export function validateDownloadUrl(url, { allowLocalhost = false } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (allowLocalhost && u.protocol === 'http:' && u.hostname === '127.0.0.1') {
    return u.toString();
  }
  if (u.protocol !== 'https:') {
    throw new Error(`Untrusted URL protocol: ${u.protocol}`);
  }
  if (u.hostname === 'github.com' && u.pathname.startsWith('/DomingoUnizar/FuckPilot/')) {
    return u.toString();
  }
  if (u.hostname === 'api.github.com' && u.pathname.startsWith('/repos/DomingoUnizar/FuckPilot/')) {
    return u.toString();
  }
  if (TRUSTED_ASSET_HOSTS.has(u.hostname)) {
    return u.toString();
  }
  throw new Error(`Untrusted update host: ${u.hostname}`);
}

const ASSET_PATTERNS = {
  'win32-x64': /^FuckPilot-Setup-.*-x64\.exe$/i,
  'darwin-arm64': /^FuckPilot-.*-arm64\.dmg$/i,
  'darwin-x64': /^FuckPilot-.*-x64\.dmg$/i,
  'linux-x64-appimage': /^FuckPilot-.*-(?:x64|x86_64)\.AppImage$/i,
  'linux-x64-deb': /^FuckPilot-.*-amd64\.deb$/i,
};

export function selectReleaseAsset(
  assets = [],
  { platform = process.platform, arch = process.arch, isAppImage = !!process.env.APPIMAGE } = {}
) {
  let key = `${platform}-${arch}`;
  if (platform === 'linux' && arch === 'x64') {
    key = isAppImage ? 'linux-x64-appimage' : 'linux-x64-deb';
  }
  const pattern = ASSET_PATTERNS[key];
  const asset = pattern ? assets.find((a) => pattern.test(a?.name || '')) || null : null;
  const shaAsset = assets.find((a) => /^SHA256SUMS\.txt$/i.test(a?.name || '')) || null;
  const sigAsset = assets.find((a) => /^SHA256SUMS\.txt\.sig$/i.test(a?.name || '')) || null;
  return { asset, shaAsset, sigAsset };
}

// The version sits right before the architecture. An old installer keeps its valid signature for good, so without this
// check it could be offered again under a newer version number.
function isNamedForVersion(name, version) {
  return name.replace(/-(?:x64|x86_64|amd64|arm64)\.\w+$/i, '').endsWith(`-${version}`);
}

async function fetchWithValidatedRedirects(
  url,
  { allowLocalhost = false, headers = {}, timeoutMs = 0, retries = 1, locale = 'en', signal = null } = {}
) {
  const t = desktopT(locale);
  const maxAttempts = Math.max(1, (Number(retries) || 0) + 1);
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let current = validateDownloadUrl(url, { allowLocalhost });
    try {
      for (let hop = 0; hop < 6; hop++) {
        const opts = { headers, redirect: 'manual' };
        const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null;
        if (timeoutSignal && signal) opts.signal = AbortSignal.any([timeoutSignal, signal]);
        else if (timeoutSignal) opts.signal = timeoutSignal;
        else if (signal) opts.signal = signal;
        const res = await fetch(current, opts);
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          if (!loc) throw Object.assign(new Error(`Redirect missing Location header from ${current}`), { noRetry: true });
          current = validateDownloadUrl(new URL(loc, current).toString(), { allowLocalhost });
          continue;
        }
        return res;
      }
      throw Object.assign(new Error(t('updater.tooManyRedirects')), { noRetry: true });
    } catch (err) {
      if (err?.noRetry || /^Invalid URL:|^Untrusted /.test(err?.message || '')) throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

export function pickLatestRelease(payload, currentVersion) {
  if (!Array.isArray(payload)) return payload || null;
  const allowPrerelease = String(currentVersion || '').includes('-');
  let best = null;
  for (const r of payload) {
    if (!r || r.draft || !r.tag_name) continue;
    if (!allowPrerelease && r.prerelease) continue;
    try {
      parseSemver(r.tag_name);
      if (!best || compareVersions(r.tag_name, best.tag_name) > 0) {
        best = r;
      }
    } catch {
      // Ignore entries with unparseable version tags.
    }
  }
  return best;
}

export async function checkForUpdates({
  currentVersion,
  feedUrl = process.env.FUCKPILOT_UPDATE_FEED_URL || DEFAULT_FEED_URL,
  platform = process.platform,
  arch = process.arch,
  isAppImage = !!process.env.APPIMAGE,
  locale = 'en',
  publicKey = RELEASE_PUBLIC_KEY,
} = {}) {
  const t = desktopT(locale);
  const allowLocalhost = Boolean(process.env.FUCKPILOT_UPDATE_FEED_URL);
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'FuckPilot-Desktop',
  };
  try {
    const res = await fetchWithValidatedRedirects(feedUrl, {
      allowLocalhost,
      headers,
      timeoutMs: METADATA_TIMEOUT_MS,
      retries: 1,
      locale,
    });
    let payload;
    if (feedUrl === DEFAULT_FEED_URL && (res.status === 404 || String(currentVersion || '').includes('-'))) {
      const listRes = await fetchWithValidatedRedirects(DEFAULT_RELEASES_URL, {
        allowLocalhost,
        headers,
        timeoutMs: METADATA_TIMEOUT_MS,
        retries: 1,
        locale,
      });
      if (!listRes.ok) {
        throw new Error(t('updater.checkFailed', { status: listRes.status }));
      }
      payload = await listRes.json();
    } else if (!res.ok) {
      throw new Error(t('updater.checkFailed', { status: res.status }));
    } else {
      payload = await res.json();
    }

    const release = pickLatestRelease(payload, currentVersion);
    if (!release) {
      return {
        status: 'up_to_date',
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: '',
        notes: '',
        asset: null,
        sha256: null,
        error: null,
      };
    }

    const latestVersion = String(release.tag_name || '').trim().replace(/^v/i, '');
    if (!latestVersion) throw new Error('Release metadata missing tag_name');

    const { asset, shaAsset, sigAsset } = selectReleaseAsset(release.assets || [], { platform, arch, isAppImage });
    const isNewer = compareVersions(latestVersion, currentVersion) > 0;
    if (!isNewer) {
      return {
        status: 'up_to_date',
        currentVersion,
        latestVersion,
        releaseUrl: release.html_url || '',
        notes: release.body || '',
        asset,
        sha256: null,
        error: null,
      };
    }

    // The hash list sits next to the installer, so whoever can swap one can swap the other. The signature is what
    // ties both to us: without a good one there is no update to offer.
    let sha256 = null;
    if (asset) {
      const get = async (file) => {
        if (!file?.browser_download_url) return null;
        const res = await fetchWithValidatedRedirects(file.browser_download_url, {
          allowLocalhost,
          headers: { 'User-Agent': 'FuckPilot-Desktop' },
          timeoutMs: METADATA_TIMEOUT_MS,
          retries: 1,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${file.name}`);
        return Buffer.from(await res.arrayBuffer());
      };
      const [sums, signature] = await Promise.all([get(shaAsset), get(sigAsset)]);
      if (sums && signature && isReleaseSigned(sums, signature, publicKey) && isNamedForVersion(asset.name, latestVersion)) {
        sha256 = parseSha256Sums(sums.toString('utf8')).get(asset.name) || null;
      }
      if (!sha256) throw new Error(t('updater.notSigned', { v: latestVersion }));
    }

    return {
      status: asset ? 'available' : 'up_to_date',
      currentVersion,
      latestVersion,
      releaseUrl: release.html_url || '',
      notes: release.body || '',
      asset,
      sha256,
      error: null,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      latestVersion: null,
      releaseUrl: '',
      notes: '',
      asset: null,
      sha256: null,
      error: err.message,
    };
  }
}

function isWritableFile(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.W_OK);
    fs.accessSync(path.dirname(filePath), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function defaultDownloadsDir(app) {
  try {
    if (app?.getPath) return app.getPath('downloads');
  } catch {}
  return path.join(os.homedir(), 'Downloads');
}

export async function downloadAndApplyUpdate({
  updateInfo,
  onProgress,
  onBeforeQuit,
  installDir,
  app,
  platform = process.platform,
  spawnFn = spawn,
  shellOpenFn,
  requireSha256 = true,
  locale = 'en',
  stallTimeoutMs = 60_000,
  env = process.env,
} = {}) {
  const t = desktopT(locale);
  const asset = updateInfo?.asset;
  if (!asset?.browser_download_url || !asset?.name) {
    throw new Error(t('updater.noAsset'));
  }

  const allowLocalhost = Boolean(process.env.FUCKPILOT_UPDATE_FEED_URL);
  const url = validateDownloadUrl(asset.browser_download_url, { allowLocalhost });

  const expectedSha = updateInfo.sha256 ? String(updateInfo.sha256).trim().toLowerCase() : '';
  if (requireSha256 !== false && !expectedSha) {
    throw new Error(t('updater.missingSha256'));
  }

  const appImagePath = platform === 'linux' ? process.env.APPIMAGE : '';
  const writableAppImage = Boolean(appImagePath && isWritableFile(appImagePath));

  let dest;
  if (platform === 'win32') {
    dest = path.join(os.tmpdir(), path.basename(asset.name));
  } else if (writableAppImage) {
    dest = `${appImagePath}.new`;
  } else {
    const dlDir = defaultDownloadsDir(app);
    fs.mkdirSync(dlDir, { recursive: true });
    dest = path.join(dlDir, path.basename(asset.name));
  }

  const partPath = `${dest}.part`;
  fs.rmSync(partPath, { force: true, maxRetries: 10, retryDelay: 150 });

  // A frozen connection must not leave a non-technical user staring at a stuck progress bar forever.
  let stalled = false;
  let stallTimer = null;
  const abortController = new AbortController();
  const armStallTimer = () => {
    if (!(Number(stallTimeoutMs) > 0)) return;
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      stalled = true;
      try { abortController.abort(); } catch {}
    }, Number(stallTimeoutMs));
    stallTimer.unref?.();
  };
  const clearStallTimer = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = null;
  };
  const stalledError = () => new Error(t('updater.downloadStalled'));

  armStallTimer();
  let res;
  try {
    res = await fetchWithValidatedRedirects(url, {
      allowLocalhost,
      headers: { 'User-Agent': 'FuckPilot-Desktop' },
      locale,
      signal: abortController.signal,
    });
  } catch (err) {
    clearStallTimer();
    if (stalled) throw stalledError();
    throw err;
  }
  if (!res.ok || !res.body) {
    clearStallTimer();
    throw new Error(t('updater.downloadFailed', { status: res.status }));
  }

  const total = Number(res.headers.get('content-length')) || asset.size || 0;
  let received = 0;
  const startedAt = Date.now();
  const hash = crypto.createHash('sha256');
  const reader = res.body.getReader();
  const outStream = fs.createWriteStream(partPath);

  try {
    const stream = new Readable({
      async read() {
        try {
          const { done, value } = await reader.read();
          if (done) {
            clearStallTimer();
            this.push(null);
            return;
          }
          armStallTimer();
          const buf = Buffer.from(value);
          received += buf.length;
          hash.update(buf);
          const elapsedSec = Math.max(0.001, (Date.now() - startedAt) / 1000);
          onProgress?.({
            received,
            total,
            percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null,
            bytesPerSec: Math.round(received / elapsedSec),
          });
          this.push(buf);
        } catch (err) {
          this.destroy(err);
        }
      },
    });
    await pipeline(stream, outStream);
    clearStallTimer();
  } catch (err) {
    clearStallTimer();
    try { await reader.cancel(); } catch {}
    if (!outStream.destroyed) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        outStream.once('close', done);
        outStream.destroy();
        setTimeout(done, 100).unref?.();
      });
    }
    fs.rmSync(partPath, { force: true, maxRetries: 10, retryDelay: 150 });
    if (stalled) throw stalledError();
    throw err;
  }

  const actualSha = hash.digest('hex').toLowerCase();
  if (expectedSha && actualSha !== expectedSha) {
    fs.rmSync(partPath, { force: true, maxRetries: 10, retryDelay: 150 });
    throw new Error(t('updater.sha256Mismatch', { expected: expectedSha, actual: actualSha }));
  }

  fs.rmSync(dest, { force: true, maxRetries: 10, retryDelay: 150 });
  fs.renameSync(partPath, dest);

  const elapsedSec = Math.max(0.001, (Date.now() - startedAt) / 1000);
  onProgress?.({
    stage: 'installing',
    received,
    total,
    percent: 100,
    bytesPerSec: Math.round(received / elapsedSec),
  });

  const openPath = shellOpenFn || (async (p) => {
    const electron = await import('electron');
    return electron.shell.openPath(p);
  });

  if (platform === 'win32') {
    const args = ['/S', '/RELAUNCH', ...(installDir ? [`/D=${installDir}`] : [])];
    const child = spawnFn(dest, args, { detached: true, stdio: 'ignore', windowsHide: false, env });
    child.unref?.();
    await onBeforeQuit?.();
    return { applied: 'installer_launched', path: dest };
  }

  if (platform === 'darwin') {
    await openPath(dest);
    return { applied: 'opened_dmg', path: dest };
  }

  if (writableAppImage) {
    fs.chmodSync(dest, 0o755);
    fs.renameSync(dest, appImagePath);
    const child = spawnFn(appImagePath, ['--updated'], { detached: true, stdio: 'ignore', env });
    child.unref?.();
    await onBeforeQuit?.();
    return { applied: 'appimage_replaced', path: appImagePath };
  }

  await openPath(dest);
  return {
    applied: 'opened_deb',
    path: dest,
    command: `sudo apt install "${dest}"`,
  };
}
