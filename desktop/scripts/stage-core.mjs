import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_DIR, '..');
const STAGE_CORE = path.join(DESKTOP_DIR, 'stage', 'core');

// Runtime siblings opened by src/, bin/, or the desktop shell must be staged here and
// copied by src/installer.mjs; stage-core.test.mjs guards both deployment lists.
const CORE_ENTRIES = [
  'bin',
  'src',
  'prompts',
  'schema',
  'docs/protocol',
  'dashboard',
  'extension',
  'package.json',
  'README.md',
  'README.zh-CN.md',
  'README.es.md',
  'LICENSE',
];

function parseVersionArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version' && argv[i + 1]) return argv[i + 1];
    if (a.startsWith('--version=')) return a.slice('--version='.length);
  }
  return null;
}

export function stageCore({ versionOverride = null, stageDir = STAGE_CORE } = {}) {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const desktopPkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'));

  if (!versionOverride && rootPkg.version !== desktopPkg.version) {
    throw new Error(`Version mismatch: root package.json (${rootPkg.version}) !== desktop/package.json (${desktopPkg.version})`);
  }

  if (stageDir === STAGE_CORE) fs.rmSync(STAGE_CORE, { recursive: true, force: true });
  else if (fs.existsSync(stageDir)) throw new Error('Custom staging directory must be new');
  fs.mkdirSync(stageDir, { recursive: true });

  for (const entry of CORE_ENTRIES) {
    const src = path.join(REPO_ROOT, entry);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing core entry: ${src}`);
    }
    fs.cpSync(src, path.join(stageDir, entry), { recursive: true });
  }

  if (versionOverride) {
    const stagedPkgPath = path.join(stageDir, 'package.json');
    const stagedPkg = JSON.parse(fs.readFileSync(stagedPkgPath, 'utf8'));
    stagedPkg.version = versionOverride;
    fs.writeFileSync(stagedPkgPath, JSON.stringify(stagedPkg, null, 2) + '\n');
  }

  console.log(`Staged core (${versionOverride || rootPkg.version}) -> ${stageDir}`);
  return { stageDir, version: versionOverride || rootPkg.version };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    stageCore({ versionOverride: parseVersionArg(process.argv.slice(2)) });
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
