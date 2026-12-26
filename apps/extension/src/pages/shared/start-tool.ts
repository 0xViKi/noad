import { api, rpc } from './rpc.ts';

type Scripting = {
  executeScript(d: { target: { tabId: number; frameIds: number[] }; func: () => void }): Promise<unknown>;
};

/** Runs in the page: the popup's click lets the page take the keyboard. */
function takeKeyboard(): void {
  window.focus();
}

/**
 * Starts Snooze, Banish or the Reader in the tab. The background injects the
 * tool; then the popup itself, inside the user's click, asks the page to take
 * the keyboard, so Esc works before the first click on the page (a script
 * started by the background has no user gesture, and Vivaldi keeps the
 * keyboard in its own controls when a popup closes).
 */
export async function startTool(
  method: 'zapper.start' | 'picker.start' | 'reader.toggle',
  tabId: number,
): Promise<void> {
  await rpc.call(method, { tabId });
  const scripting = api.scripting as unknown as Scripting | undefined;
  await scripting
    ?.executeScript({ target: { tabId, frameIds: [0] }, func: takeKeyboard })
    .catch(() => undefined); // the tool runs; only the early Esc is lost
}
