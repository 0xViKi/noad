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
  /** The NoAd accent colours (Dashboard → Appearance), used in every Reader theme but High contrast. */
  accent?: { fill: string; dark: string; light: string };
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

/** Reader view font scripts (`reader-fonts/<name>.js`, bundled OFL fonts). */
export const READER_FONT_FILES = ['serif', 'sans', 'mono', 'display'] as const;
export type ReaderFontFile = (typeof READER_FONT_FILES)[number];

/** The font scripts a page needs for these preferences (code blocks ask for `mono` themselves). */
export function readerFontFiles(prefs: Pick<ReaderPrefs, 'fontFamily' | 'theme'>): ReaderFontFile[] {
  const out: ReaderFontFile[] = [];
  if (prefs.fontFamily !== 'system') out.push(prefs.fontFamily);
  if (prefs.theme === 'cyberpunk' && !out.includes('display')) out.push('display');
  return out;
}
