/** Longest piece of work before other tasks (messages from the popup, page loads) get their turn. */
const SLICE_MS = 8;

interface TaskScheduler {
  postTask(task: () => void, options: { priority: 'background' }): Promise<void>;
}

/**
 * Lets waiting tasks run, all of them where the browser has task priorities
 * (Chromium; Firefox from 142). Else one turn of the event loop, through a
 * message channel: it has no minimum delay, unlike nested timers (4 ms).
 */
function pause(): Promise<void> {
  const { scheduler } = globalThis as { scheduler?: TaskScheduler };
  if (scheduler) return scheduler.postTask(() => undefined, { priority: 'background' });
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
}

/**
 * Runs a long piece of work in slices. The background wakes up when the popup
 * opens, and the popup's questions must not wait for the filter preparation.
 */
export async function inSlices<T>(steps: Iterator<void, T>, sliceMs = SLICE_MS): Promise<T> {
  let end = performance.now() + sliceMs;
  for (;;) {
    const r = steps.next();
    if (r.done === true) return r.value;
    if (performance.now() < end) continue;
    await pause();
    end = performance.now() + sliceMs;
  }
}
