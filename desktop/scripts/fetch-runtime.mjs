import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const VENDOR_BASE = path.join(DESKTOP_DIR, 'vendor', 'runtime');
const STAGE_RUNTIME = path.join(DESKTOP_DIR, 'stage', 'runtime');

export const NODE_VERSION = 'v24.24.0';

export const RUNTIMES = {
  'win32-x64': {
    url: `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-win-x64.zip`,
    archive: `node-${NODE_VERSION}-win-x64.zip`,
    type: 'zip',
    innerDir: `node-${NODE_VERSION}-win-x64`,
    innerBin: `node-${NODE_VERSION}-win-x64/node.exe`,
    exeName: 'node.exe',
    sha256: '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc',
  },
  'darwin-arm64': {
    url: `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-darwin-arm64.tar.gz`,
    archive: `node-${NODE_VERSION}-darwin-arm64.tar.gz`,
    type: 'tar.gz',
    innerDir: `node-${NODE_VERSION}-darwin-arm64`,
    innerBin: `node-${NODE_VERSION}-darwin-arm64/bin/node`,
    exeName: 'node',
    sha256: 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
  },
  'darwin-x64': {
    url: `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-darwin-x64.tar.gz`,
    archive: `node-${NODE_VERSION}-darwin-x64.tar.gz`,
    type: 'tar.gz',
    innerDir: `node-${NODE_VERSION}-darwin-x64`,
    innerBin: `node-${NODE_VERSION}-darwin-x64/bin/node`,
    exeName: 'node',
    sha256: '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272',
  },
  'linux-x64': {
    url: `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-linux-x64.tar.xz`,
    archive: `node-${NODE_VERSION}-linux-x64.tar.xz`,
    type: 'tar.xz',
    innerDir: `node-${NODE_VERSION}-linux-x64`,
    innerBin: `node-${NODE_VERSION}-linux-x64/bin/node`,
    exeName: 'node',
    sha256: 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17',
  },
};

function parseArgs(argv) {
  let platform = process.platform;
  let arch = process.arch;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--platform' && argv[i + 1]) platform = argv[++i];
    else if (a.startsWith('--platform=')) platform = a.slice('--platform='.length);
    else if (a === '--arch' && argv[i + 1]) arch = argv[++i];
    else if (a.startsWith('--arch=')) arch = a.slice('--arch='.length);
  }
  return { platform, arch };
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

async function downloadFile(url, destPath) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const tmp = `${destPath}.part`;
  fs.rmSync(tmp, { force: true });
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, destPath);
}

function extractBinary(archivePath, spec, vendorDir, destBinPath) {
  const extractDir = path.join(vendorDir, '_extract');
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  try {
    if (spec.type === 'zip') {
      const psCmd = `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`;
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { stdio: 'inherit' });
    } else {
      execFileSync('tar', ['-xf', archivePath, '-C', extractDir, spec.innerBin], { stdio: 'inherit' });
    }
    const extracted = path.join(extractDir, ...spec.innerBin.split('/'));
    if (!fs.existsSync(extracted)) {
      throw new Error(`Expected binary missing after extraction: ${extracted}`);
    }
    fs.copyFileSync(extracted, destBinPath);
    if (process.platform !== 'win32') fs.chmodSync(destBinPath, 0o755);
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

function stageRuntime(cachedBin, exeName) {
  fs.rmSync(STAGE_RUNTIME, { recursive: true, force: true });
  fs.mkdirSync(STAGE_RUNTIME, { recursive: true });
  const staged = path.join(STAGE_RUNTIME, exeName);
  fs.copyFileSync(cachedBin, staged);
  if (process.platform !== 'win32') fs.chmodSync(staged, 0o755);
  return staged;
}

export async function fetchRuntime({ platform = process.platform, arch = process.arch } = {}) {
  const key = `${platform}-${arch}`;
  const spec = RUNTIMES[key];
  if (!spec) {
    throw new Error(`Unsupported runtime target: ${key}. Supported: ${Object.keys(RUNTIMES).join(', ')}`);
  }

  const vendorDir = path.join(VENDOR_BASE, key);
  fs.mkdirSync(vendorDir, { recursive: true });

  const cachedBin = path.join(vendorDir, spec.exeName);
  const archivePath = path.join(vendorDir, spec.archive);
  const metaPath = path.join(vendorDir, 'runtime.json');

  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}

  if (
    fs.existsSync(cachedBin) &&
    meta?.version === NODE_VERSION &&
    meta?.archiveSha256 === spec.sha256 &&
    meta?.binSha256 === sha256File(cachedBin)
  ) {
    const staged = stageRuntime(cachedBin, spec.exeName);
    console.log(`Reused verified Node ${NODE_VERSION} (${key}) -> ${staged}`);
    return { cachedBin, staged, reused: true };
  }

  let archiveValid = fs.existsSync(archivePath) && sha256File(archivePath) === spec.sha256;
  if (!archiveValid) {
    fs.rmSync(archivePath, { force: true });
    console.log(`Downloading ${spec.url}...`);
    await downloadFile(spec.url, archivePath);
    const actualSha = sha256File(archivePath);
    if (actualSha !== spec.sha256) {
      fs.rmSync(archivePath, { force: true });
      throw new Error(`SHA-256 mismatch for ${spec.archive}: expected ${spec.sha256}, got ${actualSha}`);
    }
  }

  extractBinary(archivePath, spec, vendorDir, cachedBin);
  const binSha256 = sha256File(cachedBin);
  fs.writeFileSync(metaPath, JSON.stringify({ version: NODE_VERSION, key, archiveSha256: spec.sha256, binSha256 }, null, 2));

  const staged = stageRuntime(cachedBin, spec.exeName);
  console.log(`Staged Node ${NODE_VERSION} (${key}) -> ${staged}`);
  return { cachedBin, staged, reused: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  fetchRuntime(opts).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
