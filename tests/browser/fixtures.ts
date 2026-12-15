import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CHROMIUM_DIST = fileURLToPath(new URL('../../dist/chromium', import.meta.url));

interface ExtensionFixtures {
  context: BrowserContext;
  extensionId: string;
  openExtensionPage: (path: string) => Promise<Page>;
}

/**
 * Launches Chromium with the unpacked build loaded. Uses the bundled Chromium
 * by default; set NOAD_BROWSER_PATH to test Chrome, Edge, Brave, Opera or Vivaldi.
 */
export const test = base.extend<ExtensionFixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    if (!existsSync(`${CHROMIUM_DIST}/manifest.json`)) {
      throw new Error('dist/chromium is missing: run `pnpm build:chromium` first.');
    }
    const executablePath = process.env['NOAD_BROWSER_PATH'];
    const context = await chromium.launchPersistentContext('', {
      ...(executablePath ? { executablePath } : { channel: 'chromium' }),
      args: [
        `--disable-extensions-except=${CHROMIUM_DIST}`,
        `--load-extension=${CHROMIUM_DIST}`,
        // Every hostname resolves to the local test server: tests use real
        // filter-list hostnames without touching the network.
        '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost',
      ],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(new URL(worker.url()).host);
  },
  openExtensionPage: async ({ context, extensionId }, use) => {
    await use(async (path) => {
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      (page as Page & { noadErrors: string[] }).noadErrors = errors;
      await page.goto(`chrome-extension://${extensionId}/${path}`);
      return page;
    });
  },
});

export const pageErrors = (page: Page): string[] =>
  (page as Page & { noadErrors?: string[] }).noadErrors ?? [];
export { expect } from '@playwright/test';
