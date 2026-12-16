#!/usr/bin/env node
// Keeps the shared modules of the standalone website repository (DomingoUnizar/fuckpilot-site) in step with this
// repository, which is their source of truth:
//   dashboard/js/community-data.js → site/lib/community-data.mjs
//   rageradar/config.mjs, rageradar/score.mjs, rageradar/provenance.mjs, src/redaction.mjs → site/lib/rageradar/
//
//   node scripts/site-sync.mjs <path to fuckpilot-site/site>          write the copies
//   node scripts/site-sync.mjs <path to fuckpilot-site/site> --check  fail if any copy is stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HEADER = '// Copied from DomingoUnizar/FuckPilot by scripts/site-sync.mjs. Edit it there, then re-run the sync.\n';
const FILES = [
  ['dashboard/js/community-data.js', 'lib/community-data.mjs', false], // verified byte-for-byte by the site's own check
  ['rageradar/config.mjs', 'lib/rageradar/config.mjs', true],
  ['rageradar/score.mjs', 'lib/rageradar/score.mjs', true],
  ['rageradar/provenance.mjs', 'lib/rageradar/provenance.mjs', true],
  ['src/redaction.mjs', 'lib/rageradar/redaction.mjs', true],
];

const [siteDir, flag] = process.argv.slice(2);
if (!siteDir || !fs.existsSync(path.join(siteDir, 'build.mjs'))) {
  console.error('Usage: node scripts/site-sync.mjs <fuckpilot-site/site> [--check]');
  process.exit(2);
}
const stale = [];
for (const [from, to, header] of FILES) {
  const want = (header ? HEADER : '') + fs.readFileSync(path.join(root, from), 'utf8').replace(/\r\n/g, '\n');
  const target = path.join(siteDir, to);
  const have = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : null;
  if (have === want) continue;
  stale.push(to);
  if (flag !== '--check') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, want);
  }
}
if (flag === '--check' && stale.length) {
  console.error(`Stale in the website: ${stale.join(', ')}. Run node scripts/site-sync.mjs ${siteDir}`);
  process.exit(1);
}
console.log(stale.length ? `${flag === '--check' ? 'stale' : 'synced'}: ${stale.join(', ')}` : 'website copies are up to date');
