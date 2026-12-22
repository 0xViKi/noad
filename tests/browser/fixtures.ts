import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHROMIUM_DIST = fileURLToPath(new URL('../../dist/chromium', import.meta.url));

/**
 * A copy of the build whose manifest grants access to all sites (and any
 * optional permissions named) up front, as the browser's prompts would.
 * Playwright cannot click the browser's own permission prompts, so tests that
 * need content scripts or a prompting permission use this copy.
 */
function grantedBuild(allSites: boolean, permissions: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'noad-granted-'));
  cpSync(CHROMIUM_DIST, dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as Record<string, string[]>;
  if (allSites) {
    manifest['host_permissions'] = ['<all_urls>'];
    delete manifest['optional_host_permissions'];
  }
  manifest['permissions'] = [...(manifest['permissions'] ?? []), ...permissions];
  manifest['optional_permissions'] = (manifest['optional_permissions'] ?? []).filter(
    (p) => !permissions.includes(p),
  );
  writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest));
  return dir;
}

interface ExtensionFixtures {
  /** Load a copy with all-sites access granted (see grantedBuild). */
  allSites: boolean;
  /** Optional permissions to grant up front (see grantedBuild). */
  grant: string[];
  /** Manifests of more extensions to load next to NoAd (the extension audit). */
  extraExtensions: Record<string, unknown>[];
  /** Turn on "Allow User Scripts" for NoAd (chrome://extensions), as a user would. */
  userScripts: boolean;
  context: BrowserContext;
  extensionId: string;
  openExtensionPage: (path: string) => Promise<Page>;
}

/**
 * Launches Chromium with the unpacked build loaded. Uses the bundled Chromium
 * by default; set NOAD_BROWSER_PATH to test Chrome, Edge, Brave, Opera or Vivaldi.
 */
export const test = base.extend<ExtensionFixtures>({
  allSites: [false, { option: true }],
  userScripts: [false, { option: true }],
  grant: [[], { option: true }],
  extraExtensions: [[], { option: true }],
  context: async ({ allSites, userScripts, grant, extraExtensions }, use) => {
    if (!existsSync(`${CHROMIUM_DIST}/manifest.json`)) {
      throw new Error('dist/chromium is missing: run `pnpm build:chromium` first.');
    }
    const dist = allSites || grant.length > 0 ? grantedBuild(allSites, grant) : CHROMIUM_DIST;
    const extras = extraExtensions.map((manifest) => {
      const dir = mkdtempSync(join(tmpdir(), 'noad-extra-'));
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
      return dir;
    });
    const load = [dist, ...extras].join(',');
    const executablePath = process.env['NOAD_BROWSER_PATH'];
    const context = await chromium.launchPersistentContext('', {
      ...(executablePath ? { executablePath } : { channel: 'chromium' }),
      args: [
        `--disable-extensions-except=${load}`,
        `--load-extension=${load}`,
        // Every hostname resolves to the local test server: tests use real
        // filter-list hostnames without touching the network.
        '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost',
      ],
    });
    if (userScripts) {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(`chrome://extensions/?id=${new URL(worker.url()).host}`);
      // Chrome's extensions page has the id; Edge's is a Fluent switch in the row.
      await page
        .locator('#allow-user-scripts')
        .or(page.locator('standard-row').filter({ hasText: 'Allow User Scripts' }).locator('fluent-switch'))
        .first()
        .click();
      await page.close();
    }
    await use(context);
    await context.close();
    if (dist !== CHROMIUM_DIST) rmSync(dist, { recursive: true, force: true });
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
