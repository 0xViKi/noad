// Renders apps/extension/assets/icon.svg to the PNG sizes the manifest uses, one
// set per accent colour (icons/<accent>/), grey `off-` copies, and per accent a
// `paused-` set: the same logo with a pause dot in the paused colour (the
// accent's opposite, PAUSED_ACCENT) at the bottom right, 68 % of the width.
// The default set (icons/<size>.png) is the volt brand mark, for the manifest.
// The `light-` copies of both sets are for NoAd's light theme.
// Run once after changing the SVG or the accent colours: node scripts/render-icons.mjs
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

// Keep in step with ACCENT_COLOURS in packages/shared-types/src/accents.ts (a unit test checks).
const ACCENTS = {
  lime: '#3dff9a',
  cyan: '#00e5ff',
  magenta: '#ff2a6d',
  violet: '#b48cff',
  solar: '#ffd60a',
  plasma: '#ff4fd8',
  ember: '#ff6b1a',
};
// Keep in step with PAUSED_ACCENT (a unit test checks).
const PAUSED = {
  lime: 'magenta',
  magenta: 'lime',
  cyan: 'ember',
  ember: 'cyan',
  violet: 'solar',
  solar: 'violet',
  plasma: 'lime',
};
/** The pause dot: a circle in the paused colour with a dark edge and two dark bars. */
function pauseDot(fill) {
  const r = 128 * 0.34;
  const c = 128 - r;
  const bw = r * 0.32;
  const bh = r;
  return (
    `<circle cx="${c}" cy="${c}" r="${r - 3}" fill="${fill}" stroke="#0a0d14" stroke-width="6"/>` +
    `<rect x="${c - r * 0.42}" y="${c - bh / 2}" width="${bw}" height="${bh}" fill="#07080d"/>` +
    `<rect x="${c + r * 0.1}" y="${c - bh / 2}" width="${bw}" height="${bh}" fill="#07080d"/>`
  );
}
const BRAND = '#f5e60a';
/** The light theme's logo: a white tile with a black edge and ring; only the slash has the accent. */
const lightSvg = (svg, fill) =>
  svg
    .replace('fill="#07080d"', 'fill="#ffffff"')
    .replace('stroke="#e8ecf4"', 'stroke="#07080d"')
    .replace(/(<path d="M8 0[^>]*stroke=")#f5e60a"/, '$1#07080d"')
    .replaceAll(BRAND, fill);
const source = await readFile(new URL('../apps/extension/assets/icon.svg', import.meta.url), 'utf8');
const outDir = new URL('../apps/extension/public/icons/', import.meta.url);
const browser = await chromium.launch();

async function render(svg, dir, withOff, prefix = '') {
  await mkdir(dir, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({ path: new URL(`${prefix}${size}.png`, dir).pathname, omitBackground: true });
    if (withOff) {
      // The grey icon: NoAd is off on all sites.
      await page.addStyleTag({ content: 'svg{filter:grayscale(1) brightness(1.15) opacity(.75)}' });
      await page.screenshot({ path: new URL(`off-${size}.png`, dir).pathname, omitBackground: true });
    }
    await page.close();
  }
}

await render(source, outDir, true);
for (const [name, fill] of Object.entries(ACCENTS)) {
  const svg = source.replaceAll(BRAND, fill);
  const dir = new URL(`${name}/`, outDir);
  const dot = `${pauseDot(ACCENTS[PAUSED[name]])}</svg>`;
  const light = lightSvg(source, fill);
  await render(svg, dir, false);
  await render(svg.replace('</svg>', dot), dir, false, 'paused-');
  await render(light, dir, false, 'light-');
  await render(light.replace('</svg>', dot), dir, false, 'light-paused-');
}
await browser.close();
console.log('icons written');
