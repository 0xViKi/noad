/**
 * Checks a filter made with the element picker before NoAd saves it to
 * "My filters". The picker sheet edits free text, so the background checks it
 * again: one rule, a cosmetic hiding rule for the picked site (or a parent
 * domain), or a network blocking rule. Exceptions, scriptlets and HTML filters
 * are refused; generic cosmetic rules (every site) only when the user chose
 * "All sites" (`allowGeneric`).
 */
import { parseCosmeticFilter, parseNetworkFilter } from '@noad/rule-parser';
import type { RuleOrigin } from '@noad/shared-types';
import { isSafeSelector } from './css.ts';
import { containsProcedural, parseProcedural } from './procedural.ts';

export const MAX_PICKER_FILTER_LENGTH = 2048;

export type PickerFilterCheck =
  | { ok: true; kind: 'cosmetic'; filter: string; selector: string; procedural: boolean }
  | { ok: true; kind: 'network'; filter: string }
  | { ok: false; error: string };

const ORIGIN: RuleOrigin = { listId: 'custom-myfilters', line: 1, layer: 'user' };

const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** `host` is the picked page's hostname, as the browser reports it. */
export function checkPickerFilter(
  text: string,
  host: string,
  options: { allowGeneric?: boolean } = {},
): PickerFilterCheck {
  const filter = text.trim();
  if (filter === '') return { ok: false, error: 'The filter is empty.' };
  if (/[\r\n]/.test(filter)) return { ok: false, error: 'Write one filter only.' };
  if (filter.length > MAX_PICKER_FILTER_LENGTH) return { ok: false, error: 'The filter is too long.' };
  if (filter.startsWith('!') || filter.startsWith('['))
    return { ok: false, error: 'This is a comment, not a filter.' };

  const cosmetic = parseCosmeticFilter(filter, ORIGIN);
  if (cosmetic !== null) {
    const r = cosmetic.rule;
    if (r === null) return { ok: false, error: 'NoAd cannot read this cosmetic filter.' };
    if (r.exception) return { ok: false, error: 'The picker saves hiding filters, not exceptions.' };
    if (r.kind !== 'hide' && r.kind !== 'procedural') {
      return {
        ok: false,
        error: 'The picker saves hiding filters only (no scriptlets, styles or HTML filters).',
      };
    }
    if (r.domains.include.length === 0 && options.allowGeneric !== true) {
      return { ok: false, error: 'Name the site before ## : a filter without one hides on every site.' };
    }
    const outside = r.domains.include.find((d) => !under(host, d));
    if (outside !== undefined) return { ok: false, error: `${outside} is not this site (${host}).` };
    const procedural = containsProcedural(r.body);
    if (procedural) {
      const p = parseProcedural(r.body);
      if (!p.ok) return { ok: false, error: `Invalid selector: ${p.reason}` };
    } else if (!isSafeSelector(r.body)) {
      return { ok: false, error: 'Invalid or unsafe selector.' };
    }
    return { ok: true, kind: 'cosmetic', filter, selector: r.body, procedural };
  }

  const network = parseNetworkFilter(filter, ORIGIN);
  if (network.rule === null) return { ok: false, error: 'NoAd cannot read this filter.' };
  if (network.rule.exception)
    return { ok: false, error: 'The picker saves blocking filters, not exceptions.' };
  return { ok: true, kind: 'network', filter };
}

export { networkFilterFor } from './picker-net.ts';
