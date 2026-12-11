// The desktop installer copies a fixed list into resources/core, then install() copies
// another fixed list into ~/.fuckpilot/app. A new sibling that src, bin, or the desktop
// shell opens at runtime has to be on both lists or the packaged app dies with ENOENT.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stageCore } from '../../desktop/scripts/stage-core.mjs';
import { isolate } from './helpers.mjs';

const env = isolate('stage-core');
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCAN_DIRS = ['src', 'bin', 'desktop/src'];

function walk(dir, acc) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, acc);
    else if (/\.(mjs|js|cjs)$/.test(ent.name)) acc.push(full);
  }
  return acc;
}

function addRoot(roots, name) {
  const top = String(name || '').split(/[\\/]/)[0];
  if (top) roots.add(top);
}

/** Top-level package entries the running app opens outside its own directory. */
function runtimePackageRoots() {
  const roots = new Set();
  const files = [];
  for (const rel of SCAN_DIRS) walk(path.join(REPO_ROOT, rel), files);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const ownTop = path.relative(REPO_ROOT, file).split(path.sep)[0];
    for (const match of text.matchAll(/(['"])(\.\.?\/[^'"]+)\1/g)) {
      const resolved = path.resolve(path.dirname(file), match[2]);
      const rel = path.relative(REPO_ROOT, resolved);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const top = rel.split(path.sep)[0];
      if (top && top !== ownTop && top !== 'desktop') roots.add(top);
    }
    for (const match of text.matchAll(/path\.join\(\s*(?:PACKAGE_ROOT|sourceRoot)\s*,\s*(['"])([^'"]+)\1/g)) {
      addRoot(roots, match[2]);
    }
    for (const match of text.matchAll(/path\.join\(\s*coreDir\s*,\s*(['"])([^'"]+)\1/g)) {
      addRoot(roots, match[2]);
    }
    for (const match of text.matchAll(/path\.join\(\s*process\.resourcesPath\s*,\s*(['"])core\1\s*,\s*(['"])([^'"]+)\2/g)) {
      addRoot(roots, match[3]);
    }
  }
  return [...roots].sort();
}

test('staged core and the installed app include every runtime sibling the code opens', async () => {
  const roots = runtimePackageRoots();
  assert.ok(roots.includes('schema'), `scanner missed schema: ${roots.join(', ')}`);
  assert.ok(roots.includes('dashboard'));
  assert.ok(roots.includes('prompts'));
  assert.ok(roots.includes('extension'));
  assert.ok(roots.includes('package.json'));

  const { stageDir } = stageCore({ stageDir: path.join(env.root, 'staged') });
  const { copyApp } = await import('../../src/installer.mjs');
  const copied = copyApp({ sourceRoot: stageDir });
  const schemaRel = path.join('schema', 'adapter-v1.schema.json');

  for (const root of roots) {
    assert.ok(fs.existsSync(path.join(stageDir, root)), `staged core missing ${root}`);
    assert.ok(fs.existsSync(path.join(copied.app, root)), `installed app missing ${root}`);
  }
  assert.equal(
    fs.readFileSync(path.join(stageDir, schemaRel), 'utf8'),
    fs.readFileSync(path.join(REPO_ROOT, schemaRel), 'utf8')
  );

  const staged = await import(pathToFileURL(path.join(stageDir, 'src', 'adapter-protocol.mjs')).href);
  const installed = await import(pathToFileURL(path.join(copied.app, 'src', 'adapter-protocol.mjs')).href);
  assert.equal(staged.ADAPTER_PROTOCOL, 'fuckpilot.adapter.v1');
  assert.equal(installed.ADAPTER_SCHEMA.$id, staged.ADAPTER_SCHEMA.$id);
  assert.match(staged.ADAPTER_SCHEMA.$id, /schema\/adapter-v1\.schema\.json$/);
});

test.after(() => env.cleanup());
