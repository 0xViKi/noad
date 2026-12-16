/** Reader view messages between the background, the page script and extension pages (Phase 7). */
import * as v from 'valibot';
import { ReaderPrefsPatchSchema, type ReaderPrefs, ReaderSelectorSchema } from './config.ts';

/** What the page script is told when Reader view is asked for. */
export interface ReaderPageConfig {
  /** `auto`: open only if the page looks like an article, and show no message otherwise. */
  action: 'toggle' | 'open' | 'close' | 'auto';
  prefs: ReaderPrefs;
  siteOnly: boolean;
  selector: string | null;
  host: string;
}

/** The state the page script reports. */
export interface ReaderTabState {
  active: boolean;
  title: string | null;
  words: number;
  /** Extraction and first render in the page, in milliseconds (activation time). */
  ms: number;
  source: 'readability' | 'selector' | null;
  /** Why Reader view did not open, when it did not. */
  error: string | null;
  prefs: ReaderPrefs | null;
}

/** Changes to one site's Reader view settings; `null` clears a value. */
export const ReaderSitePatchSchema = v.strictObject({
  auto: v.optional(v.boolean()),
  selector: v.optional(v.nullable(ReaderSelectorSchema)),
  prefs: v.optional(v.nullable(ReaderPrefsPatchSchema)),
});
export type ReaderSitePatch = v.InferOutput<typeof ReaderSitePatchSchema>;
