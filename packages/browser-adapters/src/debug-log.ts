/**
 * Developer diagnostics: the last background errors and warnings, in memory
 * only (gone when the background stops). Messages only: no stacks, no page data.
 */
import type { DebugEntry } from '@noad/shared-types';

const MAX = 200;
const entries: DebugEntry[] = [];

export const debugLog = {
  add(level: DebugEntry['level'], source: string, message: string): void {
    entries.push({ at: Date.now(), level, source, message: message.slice(0, 500) });
    if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  },
  /** Newest first. */
  entries(): DebugEntry[] {
    return [...entries].reverse();
  },
  clear(): void {
    entries.length = 0;
  },
};

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
