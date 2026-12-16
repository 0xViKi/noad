import type { Page } from '@playwright/test';

/** Loads a script from the page and reports whether it ran or was blocked. */
export function loadScript(page: Page, src: string): Promise<'loaded' | 'blocked'> {
  return page.evaluate(
    (url) =>
      new Promise<'loaded' | 'blocked'>((resolve) => {
        const s = document.createElement('script');
        s.src = url;
        s.onload = () => resolve('loaded');
        s.onerror = () => resolve('blocked');
        document.head.append(s);
      }),
    src,
  );
}

export async function rpc(page: Page, method: string, params?: unknown): Promise<unknown> {
  return page.evaluate(
    async ([m, p]) => {
      const res = await chrome.runtime.sendMessage<
        unknown,
        { ok: boolean; result?: unknown; error?: unknown }
      >({ noad: 1, method: m, params: p });
      if (!res.ok) throw new Error(JSON.stringify(res.error));
      return res.result;
    },
    [method, params] as const,
  );
}

/** Waits until enforcement is set up (the background may still be starting). */
export async function waitReady(page: Page): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const s = (await rpc(page, 'protection.get')) as { backend: { ready: boolean } };
    if (s.backend.ready) return;
    await page.waitForTimeout(100);
  }
  throw new Error('protection did not become ready');
}
