// Issue #8: narrow (~400px) windows and the light theme, Community tab included.
// Guards the regressions found in that review: an undefined --red-text token,
// light-theme text colours below WCAG AA contrast, and layout rules that
// clipped or hid controls at small widths.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const css = ['style.css', 'comic.css'].map(name => fs.readFileSync(path.join(ROOT, 'dashboard', name), 'utf8')).join('\n');

function luminance(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(1 + i, 3 + i), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function lightToken(name) {
  const block = css.match(/:root\[data-theme="light"\] \{([\s\S]*?)\n\}/);
  assert.ok(block, 'light theme block exists');
  const value = block[1].match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  assert.ok(value, `--${name} defined in light theme`);
  return value[1];
}

test('every var() token without a fallback is defined (no undefined --red-text)', () => {
  const defined = new Set([...css.matchAll(/--([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  for (const match of css.matchAll(/var\(--([a-z0-9-]+)(,[^)]*)?\)/g)) {
    if (!match[2]) assert.ok(defined.has(match[1]), `--${match[1]} is used but never defined`);
  }
});

test('light theme text tokens meet WCAG AA on the surfaces they render on', () => {
  const on = (token, surface) => contrast(lightToken(token), lightToken(surface));
  assert.ok(on('muted', 'card') >= 4.5, `muted on card ${on('muted', 'card').toFixed(2)}`);
  assert.ok(on('muted', 'pill') >= 4.5, `muted on pill ${on('muted', 'pill').toFixed(2)}`);
  assert.ok(on('faint', 'card') >= 4.5, `faint on card ${on('faint', 'card').toFixed(2)}`);
  assert.ok(on('red-text', 'card') >= 4.5, `red-text on card ${on('red-text', 'card').toFixed(2)}`);
  assert.ok(on('red-text', 'red-soft') >= 4.5, `red-text on red-soft ${on('red-text', 'red-soft').toFixed(2)}`);
  assert.ok(on('green', 'green-soft') >= 4.5, `green on green-soft ${on('green', 'green-soft').toFixed(2)}`);
  assert.ok(on('amber', 'amber-soft') >= 4.5, `amber on amber-soft ${on('amber', 'amber-soft').toFixed(2)}`);
  assert.ok(contrast('#ffffff', '#d72e3d') >= 4.5, 'white on the solid roast-button red');
});

test('narrow rules keep tabs, long link labels and community subtitles visible', () => {
  const compact = css.match(/@media \(max-width: 700px\) \{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(compact, /#workspace-tabs \{[^}]*grid-column: 1 \/ -1/);
  assert.match(compact, /#workspace-tabs button \{[^}]*flex: 1/);
  assert.match(compact, /\.section-select \{ display: block/);
  assert.doesNotMatch(css, /\.community-row small \{ display: none; \}/);
  assert.match(css, /\.community-row small \{[^}]*white-space: normal/);
  assert.match(css, /\.link-btn \{ white-space: normal;/);
});
