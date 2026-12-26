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

/** A control of NoAd's zapper or picker, read through the DevTools protocol. */
export interface ToolPart {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  value: string | null;
  disabled: boolean;
  hidden: boolean;
  checked: boolean;
  pressed: string | null;
}

interface CdpNode {
  nodeId: number;
  nodeName: string;
  children?: CdpNode[];
  shadowRoots?: CdpNode[];
}

/**
 * Reads a part (`data-k`) of an on-page tool. The tools live in a closed
 * shadow root, which pages and Playwright cannot open; the DevTools protocol
 * can (`pierce`), so tests read and click them as the user sees them.
 */
export async function toolPart(
  page: Page,
  host: 'noad-picker' | 'noad-zapper' | 'noad-notice',
  key: string,
): Promise<ToolPart | null> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: CdpNode };
    const find = (n: CdpNode): CdpNode | null => {
      if (n.nodeName === host.toUpperCase()) return n;
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) {
        const f = find(c);
        if (f) return f;
      }
      return null;
    };
    const shadow = find(root)?.shadowRoots?.[0];
    if (!shadow) return null;
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: shadow.nodeId,
      // `password:title`: the part of one notice in the stack.
      selector: key.replace(
        /^(?:(\w+):)?(\w[\w-]*)$/,
        (_, n?: string, k?: string) => `${n ? `[data-notice="${n}"] ` : ''}[data-k="${k}"]`,
      ),
    });
    if (nodeId === 0) return null;
    const { object } = (await cdp.send('DOM.resolveNode', { nodeId })) as { object: { objectId: string } };
    const { result } = (await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      returnByValue: true,
      functionDeclaration: `function () {
        const r = this.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, text: this.textContent ?? '',
          value: 'value' in this ? String(this.value) : null, disabled: !!this.disabled,
          hidden: this.closest('[hidden]') !== null, checked: !!this.checked,
          pressed: this.getAttribute('aria-pressed') };
      }`,
    })) as { result: { value: ToolPart } };
    return result.value;
  } finally {
    await cdp.detach();
  }
}

/** Clicks a part of an on-page tool, as the user would. */
export async function clickTool(
  page: Page,
  host: 'noad-picker' | 'noad-zapper' | 'noad-notice',
  key: string,
): Promise<void> {
  let p = await toolPart(page, host, key);
  // The notice slides in from the right: click when it is in the window and has stopped.
  const width = await page.evaluate(() => window.innerWidth);
  for (let i = 0; i < 60; i++) {
    const last = p;
    await page.waitForTimeout(50);
    p = await toolPart(page, host, key);
    if (!p || (p.x === last?.x && p.y === last.y && p.x + p.w <= width)) break;
  }
  if (!p || p.hidden || p.w === 0) throw new Error(`${host} has no visible "${key}"`);
  await page.mouse.click(p.x + p.w / 2, p.y + p.h / 2);
}
