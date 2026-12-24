// Renders apps/extension/assets/icon.svg to the PNG sizes the manifest uses, one
// set per accent colour (icons/<accent>/), and grey `off-` copies.
// The default set (icons/<size>.png) is the volt brand mark, for the manifest.
// Run once after changing the SVG or the accent colours: node scripts/render-icons.mjs
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

// Keep in step with ACCENT_COLOURS in packages/shared-types/src/accents.ts (a unit test checks).
const ACCENTS = {
  volt: '#f5e60a',
  cyan: '#00e5ff',
  magenta: '#ff2a6d',
  lime: '#3dff9a',
  amber: '#ffb020',
  violet: '#b48cff',
};
const BRAND = '#f5e60a';
const source = await readFile(new URL('../apps/extension/assets/icon.svg', import.meta.url), 'utf8');
const outDir = new URL('../apps/extension/public/icons/', import.meta.url);
const browser = await chromium.launch();

async function render(svg, dir, withOff) {
  await mkdir(dir, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({ path: new URL(`${size}.png`, dir).pathname, omitBackground: true });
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
  await render(source.replaceAll(BRAND, fill), new URL(`${name}/`, outDir), false);
}
await browser.close();
console.log('icons written');
