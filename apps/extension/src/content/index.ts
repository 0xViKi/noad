/**
 * Content script (every frame, document_start, isolated world). Kept small:
 * no RPC library, no schemas. It only asks the background about its own frame.
 */
import { startCosmetics, type Send } from '@noad/cosmetic-engine/content';

interface RuntimeLike {
  sendMessage(message: unknown): Promise<unknown>;
}
const g = globalThis as { browser?: { runtime?: RuntimeLike }; chrome?: { runtime?: RuntimeLike } };
const runtime = g.browser?.runtime ?? g.chrome?.runtime;

const send: Send = async <T>(method: string, params?: unknown): Promise<T | null> => {
  try {
    const res = (await runtime?.sendMessage({ noad: 1, method, params })) as
      { ok: true; result: T } | { ok: false } | undefined;
    return res !== undefined && res.ok ? res.result : null;
  } catch {
    return null; // background restarting, or the extension was updated or removed
  }
};

if (runtime !== undefined && document instanceof HTMLDocument) {
  void startCosmetics(document, send);
}
