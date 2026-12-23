// Renders apps/extension/assets/icon.svg to the PNG sizes the manifest uses, and grey `off-` copies.
// Run once after changing the SVG: node scripts/render-icons.mjs
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const svg = await readFile(new URL('../apps/extension/assets/icon.svg', import.meta.url), 'utf8');
const outDir = new URL('../apps/extension/public/icons/', import.meta.url);
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({ path: new URL(`${size}.png`, outDir).pathname, omitBackground: true });
  // The grey icon: NoAd is off on all sites.
  await page.addStyleTag({ content: 'svg{filter:grayscale(1) brightness(1.15) opacity(.75)}' });
  await page.screenshot({ path: new URL(`off-${size}.png`, outDir).pathname, omitBackground: true });
  await page.close();
}
await browser.close();
console.log('icons written');
