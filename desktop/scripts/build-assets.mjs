import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from '../../node_modules/playwright/index.mjs';

const { chromium } = playwright;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_DIR, '..');
const FAVICON_SVG = path.join(REPO_ROOT, 'dashboard', 'favicon.svg');
const FLAME_SVG = path.join(REPO_ROOT, 'dashboard', 'art', 'flame.svg');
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

function recolorFlame(svgMarkup, color) {
  return svgMarkup.replace(/#ff414c/gi, color);
}

/** The flame with pause bars cut into its lower right corner. */
function pausedTemplate(svgMarkup) {
  const flame = /<g[\s\S]*<\/g>/.exec(recolorFlame(svgMarkup, '#000000'))[0];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><mask id="corner"><rect width="48" height="48" fill="#fff"/><rect x="25" y="25" width="23" height="23" rx="4" fill="#000"/></mask></defs>
    <g mask="url(#corner)">${flame}</g><rect x="29" y="29" width="6" height="17" rx="2"/><rect x="39" y="29" width="6" height="17" rx="2"/></svg>`;
}

// Assisted NSIS expects uncompressed bottom-up BGR bitmaps with DWORD-aligned rows.
async function installerBitmap(page, width, height, layers) {
  const sources = layers.map(([file, ...rect]) => [
    fs.readFileSync(path.join(REPO_ROOT, 'dashboard', file), 'base64'), ...rect,
  ]);
  const pixels = await page.evaluate(async ({ width, height, sources }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = height > 60 ? '#111113' : '#fff';
    ctx.fillRect(0, 0, width, height);
    if (height > 60) {
      ctx.fillStyle = '#c72c39';
      ctx.fillRect(0, 52, width, 206);
      ctx.fillStyle = '#ff414c';
      ctx.fillRect(0, height - 5, width, 5);
    }
    for (const [svg, x, y, w, h] of sources) {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + svg;
      await img.decode();
      ctx.drawImage(img, x, y, w, h);
    }
    return Array.from(ctx.getImageData(0, 0, width, height).data);
  }, { width, height, sources });
  const stride = (width * 3 + 3) & ~3;
  const bmp = Buffer.alloc(54 + stride * height);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeUInt32LE(width, 18);
  bmp.writeUInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = 4 * (y * width + x);
      const dst = 54 + (height - y - 1) * stride + x * 3;
      for (let c = 0; c < 3; c++) bmp[dst + c] = pixels[src + 2 - c];
    }
  }
  return bmp;
}

async function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const faviconSvg = fs.readFileSync(FAVICON_SVG, 'utf8');
  const flameSvg = fs.readFileSync(FLAME_SVG, 'utf8');

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });

    fs.writeFileSync(path.join(BUILD_DIR, 'installerSidebar.bmp'), await installerBitmap(page, 164, 314, [
      ['art/rays-focus.svg', -52, 40, 268, 230],
      ['art/inspect.svg', 0, 69, 164, 164],
      ['moment-art/brand-wordmark-dark.svg', 15, 11, 134, 31],
      ['art/brush-double.svg', 7, 265, 150, 30],
    ]));
    fs.writeFileSync(path.join(BUILD_DIR, 'installerHeader.bmp'), await installerBitmap(page, 150, 57, [
      ['art/dispatch.svg', 88, 0, 57, 57],
    ]));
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

    // The tray is the bare flame: red while on duty, grey while paused.
    for (const [name, color] of [['active', '#E5484D'], ['paused', '#8A8A90']]) {
      const svg = recolorFlame(flameSvg, color);
      const trayBySize = new Map();
      for (const size of TRAY_ICO_SIZES) trayBySize.set(size, await renderSvg(page, svg, size));
      fs.writeFileSync(path.join(ASSETS_DIR, `tray-${name}.png`), trayBySize.get(32));
      fs.writeFileSync(path.join(ASSETS_DIR, `tray-${name}.ico`),
        buildIco(TRAY_ICO_SIZES.map((size) => ({ size, buffer: trayBySize.get(size) }))));
    }

    // macOS tints template images itself, so "paused" has to differ in shape, not colour.
    const templates = [['tray-macTemplate', recolorFlame(flameSvg, '#000000')], ['tray-pausedTemplate', pausedTemplate(flameSvg)]];
    for (const [name, svg] of templates) {
      fs.writeFileSync(path.join(ASSETS_DIR, `${name}.png`), await renderSvg(page, svg, 16));
      fs.writeFileSync(path.join(ASSETS_DIR, `${name}@2x.png`), await renderSvg(page, svg, 32));
    }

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
