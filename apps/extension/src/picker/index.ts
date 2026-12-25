/**
 * Element picker page script. The background injects it into the top frame
 * (isolated world) when the user starts the picker, then calls the entry
 * point below with the session token and the page's site and domain. Save
 * and Undo go to the background with the token; it checks the token, the tab
 * and the site again.
 */
import { startPicker } from '@noad/cosmetic-engine/picker-page';
import type { ToolShape } from '@noad/cosmetic-engine/zapper-page';

interface RuntimeLike {
  sendMessage(message: unknown): Promise<unknown>;
}
const g = globalThis as {
  browser?: { runtime?: RuntimeLike };
  chrome?: { runtime?: RuntimeLike };
  __noadPicker?: (token: string, host: string, domain: string, shape?: string) => void;
  __noadPickerStop?: (() => void) | undefined;
};
const runtime = g.browser?.runtime ?? g.chrome?.runtime;

async function call<T>(method: string, params: unknown): Promise<T> {
  const res = (await runtime?.sendMessage({ noad: 1, method, params })) as
    { ok: true; result: T } | { ok: false; error?: { message?: string } } | undefined;
  if (res?.ok === true) return res.result;
  throw new Error(res?.error?.message ?? 'NoAd did not answer. Start the picker again.');
}

g.__noadPicker = (token, host, domain, shape) => {
  // A second start replaces the running session.
  g.__noadPickerStop?.();
  const stop = startPicker(
    document,
    { host, domain },
    {
      save: async (filter, generic) =>
        (
          await call<{ filter: string }>('picker.save', {
            token,
            filter,
            ...(generic ? { generic: true } : {}),
          })
        ).filter,
      undo: async (filter) => {
        await call('picker.undo', { token, filter });
      },
    },
    // The page tool checks the value against the known shapes.
    (shape ?? 'neon') as ToolShape,
  );
  g.__noadPickerStop = () => {
    stop();
    g.__noadPickerStop = undefined;
  };
};
