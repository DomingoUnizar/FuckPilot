import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from '../../node_modules/playwright/index.mjs';

const { chromium } = playwright;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_DIR, '..');
const FAVICON_SVG = path.join(REPO_ROOT, 'dashboard', 'favicon.svg');
const LOGO_SVG = path.join(REPO_ROOT, 'dashboard', 'logo.svg');
const BUILD_DIR = path.join(DESKTOP_DIR, 'build');
const ICONS_DIR = path.join(BUILD_DIR, 'icons');
const ASSETS_DIR = path.join(DESKTOP_DIR, 'assets');

const APP_ICON_SIZES = [16, 32, 48, 64, 128, 256, 512];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ICNS_ENTRIES = [
  { type: 'icp4', size: 16 },
  { type: 'icp5', size: 32 },
  { type: 'icp6', size: 64 },
  { type: 'ic07', size: 128 },
  { type: 'ic08', size: 256 },
  { type: 'ic09', size: 512 },
  { type: 'ic10', size: 1024 },
];
const TRAY_ICO_SIZES = [16, 24, 32];

/** Build a multi-size PNG-in-ICO buffer from { size, buffer } entries. */
export function buildIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  let offset = headerSize + dirEntrySize * entries.length;
  const dirs = [];
  for (const { size, buffer } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    const dim = size >= 256 ? 0 : size;
    dir.writeUInt8(dim, 0);
    dir.writeUInt8(dim, 1);
    dir.writeUInt8(0, 2);
    dir.writeUInt8(0, 3);
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(buffer.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    offset += buffer.length;
  }
  return Buffer.concat([header, ...dirs, ...entries.map((e) => e.buffer)]);
}

/** Build a valid Apple ICNS container from { type, buffer } PNG entries. */
export function buildIcns(entries) {
  const chunks = [];
  let totalLen = 8;
  for (const { type, buffer } of entries) {
    if (type.length !== 4) throw new Error(`Invalid ICNS type: ${type}`);
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(type, 0, 4, 'ascii');
    const chunkLen = 8 + buffer.length;
    chunkHeader.writeUInt32BE(chunkLen, 4);
    chunks.push(chunkHeader, buffer);
    totalLen += chunkLen;
  }
  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(totalLen, 4);
  return Buffer.concat([fileHeader, ...chunks]);
}

async function renderSvg(page, svgMarkup, size) {
  await page.setViewportSize({ width: size, height: size });
  const html = `<!doctype html><html><head><style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; }
    svg { display: block; width: ${size}px; height: ${size}px; }
  </style></head><body>${svgMarkup}</body></html>`;
  await page.setContent(html, { waitUntil: 'load' });
  return page.screenshot({ type: 'png', omitBackground: true });
}

function recolorLogo(svgMarkup, color) {
  return svgMarkup.replace(/#E5484D/gi, color);
}

async function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const faviconSvg = fs.readFileSync(FAVICON_SVG, 'utf8');
  const logoSvg = fs.readFileSync(LOGO_SVG, 'utf8');

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });

    const renderedApp = new Map();
    const allAppSizes = [...new Set([...APP_ICON_SIZES, ...ICO_SIZES, ...ICNS_ENTRIES.map((e) => e.size)])].sort((a, b) => a - b);
    for (const size of allAppSizes) {
      renderedApp.set(size, await renderSvg(page, faviconSvg, size));
    }

    for (const size of APP_ICON_SIZES) {
      fs.writeFileSync(path.join(ICONS_DIR, `${size}x${size}.png`), renderedApp.get(size));
    }

    const icoBuf = buildIco(ICO_SIZES.map((size) => ({ size, buffer: renderedApp.get(size) })));
    fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), icoBuf);

    const icnsBuf = buildIcns(ICNS_ENTRIES.map(({ type, size }) => ({ type, buffer: renderedApp.get(size) })));
    fs.writeFileSync(path.join(BUILD_DIR, 'icon.icns'), icnsBuf);

    const traySpecs = [
      { name: 'active', color: '#E5484D', ico: true },
      { name: 'paused', color: '#8A8A90', ico: true },
    ];
    for (const spec of traySpecs) {
      const svg = recolorLogo(logoSvg, spec.color);
      const trayBySize = new Map();
      for (const size of TRAY_ICO_SIZES) {
        trayBySize.set(size, await renderSvg(page, svg, size));
      }
      fs.writeFileSync(path.join(ASSETS_DIR, `tray-${spec.name}.png`), trayBySize.get(32));
      if (spec.ico) {
        const tIco = buildIco(TRAY_ICO_SIZES.map((size) => ({ size, buffer: trayBySize.get(size) })));
        fs.writeFileSync(path.join(ASSETS_DIR, `tray-${spec.name}.ico`), tIco);
      }
    }

    const macSvg = recolorLogo(logoSvg, '#000000');
    fs.writeFileSync(path.join(ASSETS_DIR, 'tray-macTemplate.png'), await renderSvg(page, macSvg, 16));
    fs.writeFileSync(path.join(ASSETS_DIR, 'tray-macTemplate@2x.png'), await renderSvg(page, macSvg, 32));

    console.log('Built desktop assets:', {
      iconsDir: ICONS_DIR,
      ico: path.join(BUILD_DIR, 'icon.ico'),
      icns: path.join(BUILD_DIR, 'icon.icns'),
      assetsDir: ASSETS_DIR,
    });
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
