/**
 * Zapper page script. The background injects it into the top frame
 * (isolated world) when the user starts the zapper, then calls the entry
 * point below with the session token.
 */
import { startZapper, type ToolLook } from '@noad/cosmetic-engine/zapper-page';

interface RuntimeLike {
  sendMessage(message: unknown): Promise<unknown>;
}
const g = globalThis as {
  browser?: { runtime?: RuntimeLike };
  chrome?: { runtime?: RuntimeLike };
  __noadZapper?: (token: string, look: ToolLook) => void;
  __noadZapperStop?: (() => void) | undefined;
};
const runtime = g.browser?.runtime ?? g.chrome?.runtime;

async function call(method: string, params: unknown): Promise<boolean> {
  try {
    const res = (await runtime?.sendMessage({ noad: 1, method, params })) as { ok: boolean } | undefined;
    return res?.ok === true;
  } catch {
    return false;
  }
}

g.__noadZapper = (token, look) => {
  g.__noadZapperStop?.();
  const stop = startZapper(
    document,
    {
      zap: (selector) => call('zapper.zap', { token, selector }),
      undo: async (selector) => {
        await call('zapper.undo', { token, selector });
      },
    },
    look,
  );
  g.__noadZapperStop = () => {
    stop();
    g.__noadZapperStop = undefined;
  };
};
