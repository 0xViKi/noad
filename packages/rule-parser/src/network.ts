/**
 * Network filter parser: ABP base syntax plus uBO and AdGuard extensions.
 *
 * A rule is either fully understood or dropped with a diagnostic. NoAd never
 * keeps a rule after silently ignoring an option, because ignoring a narrowing
 * option (say `$domain=`) would make the rule block far more than intended.
 * The one exception is options listed in PARTIAL, which are kept with a
 * documented approximation and an info diagnostic.
 */
import {
  ALL_TYPES_MASK,
  DEFAULT_TYPES_MASK,
  POPUP_TYPE_MASK,
  parseUrlSkipSteps,
  typeBit,
  type DomainList,
  type NetworkPattern,
  type NetworkRule,
  type ResourceType,
  type RuleOrigin,
} from '@noad/shared-types';
import { normalizeDomainEntry, normalizeHostname } from './hostname.ts';
import { type Note, note } from './notes.ts';
import { redosRisk } from './regex-safety.ts';

export type NetworkParseResult = { rule: NetworkRule; notes: Note[] } | { rule: null; notes: Note[] };

const TYPE_OPTIONS = new Map<string, ResourceType>(
  Object.entries({
    script: 'script',
    image: 'image',
    stylesheet: 'stylesheet',
    css: 'stylesheet',
    object: 'object',
    'object-subrequest': 'object',
    xmlhttprequest: 'xmlhttprequest',
    xhr: 'xmlhttprequest',
    subdocument: 'subdocument',
    frame: 'subdocument',
    ping: 'ping',
    beacon: 'ping',
    media: 'media',
    font: 'font',
    websocket: 'websocket',
    other: 'other',
    document: 'document',
    doc: 'document',
    popup: 'popup',
  } satisfies Record<string, ResourceType>),
);

/** Types we cannot express: a positive use drops the rule, a negated one is harmless. */
const UNSUPPORTED_TYPES = new Set(['popunder', 'webrtc', 'inline-script', 'inline-font']);

/** Recognised options NoAd does not implement (yet). The rule is dropped with NOAD-P002. */
const UNSUPPORTED_OPTIONS = new Set([
  'genericblock',
  'header',
  'permissions',
  'replace',
  'urltransform',
  'uritransform',
  'cookie',
  'jsonprune',
  'hls',
  'stealth',
  'content',
  'extension',
  'jsinject',
  'network',
  'app',
  'urlblock',
  'cname',
  'ipaddress',
  'sitekey',
  'referrerpolicy',
  'removeheader',
]);

/** ABP `$rewrite=abp-resource:NAME` maps onto uBO redirect resources. */
const ABP_RESOURCES = new Map([
  ['blank-text', 'nooptext'],
  ['blank-css', 'noopcss'],
  ['blank-js', 'noopjs'],
  ['blank-html', 'noopframe'],
  ['blank-mp3', 'noopmp3-0.1s'],
  ['blank-mp4', 'noopmp4-1s'],
  ['1x1-transparent-gif', '1x1.gif'],
  ['2x2-transparent-png', '2x2.png'],
  ['3x2-transparent-png', '3x2.png'],
  ['32x32-transparent-png', '32x32.png'],
]);

const HTTP_METHODS = new Set(['connect', 'delete', 'get', 'head', 'options', 'patch', 'post', 'put']);

/** `name=value`, value may be a `/regex/`. */
const OPTION_START = /^~?[a-z0-9_-]+(?:=|,|$)/i;
const MAX_REGEX_LENGTH = 1024;

/**
 * Splits `pattern$options`. The option separator is the right-most `$` whose
 * suffix looks like an option list; this keeps `$` inside regex patterns and
 * inside regex option values (`$removeparam=/^x$/`) intact.
 */
export function splitPatternAndOptions(text: string): [string, string | null] {
  let idx = text.lastIndexOf('$');
  while (idx !== -1) {
    if (OPTION_START.test(text.slice(idx + 1))) return [text.slice(0, idx), text.slice(idx + 1)];
    if (idx === 0) break;
    idx = text.lastIndexOf('$', idx - 1);
  }
  return [text, null];
}

/** Splits an option list on commas; honours `\,` and commas inside `/regex/` values. */
export function splitOptionList(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inRegex = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1] ?? '';
      cur += next === ',' ? ',' : ch + next;
      i++;
      continue;
    }
    if (inRegex) {
      cur += ch;
      if (ch === '/') inRegex = false;
      continue;
    }
    if (ch === '=' && !cur.includes('=')) {
      cur += ch;
      if (text[i + 1] === '/') {
        cur += '/';
        i++;
        inRegex = true;
      }
      continue;
    }
    if (ch === ',') {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function parseDomainList(value: string, sep: string, allowEntities: boolean): DomainList | null {
  const list: DomainList = { include: [], exclude: [] };
  for (const rawPart of value.split(sep)) {
    const part = rawPart.trim();
    if (part === '') return null;
    const negated = part.startsWith('~');
    const name = negated ? part.slice(1) : part;
    const norm = allowEntities ? normalizeDomainEntry(name) : normalizeHostname(name);
    if (norm === null) return null;
    (negated ? list.exclude : list.include).push(norm);
  }
  return list.include.length + list.exclude.length > 0 ? list : null;
}

function buildPattern(input: string, matchCase: boolean): NetworkPattern | Note {
  if (input.length > 2 && input.startsWith('/') && input.endsWith('/')) {
    const source = input.slice(1, -1);
    if (source.length > MAX_REGEX_LENGTH) return note('NOAD-P004', `regex longer than ${MAX_REGEX_LENGTH}`);
    try {
      new RegExp(source, matchCase ? '' : 'i');
    } catch (err) {
      return note('NOAD-P004', err instanceof Error ? err.message : 'invalid regex');
    }
    const risk = redosRisk(source);
    if (risk) return note('NOAD-P004', `${risk}: catastrophic backtracking risk`);
    return { kind: 'regex', source };
  }

  let pat = input;
  let anchor: 'none' | 'start' | 'hostname' = 'none';
  if (pat.startsWith('||')) {
    anchor = 'hostname';
    pat = pat.slice(2);
  } else if (pat.startsWith('|')) {
    anchor = 'start';
    pat = pat.slice(1);
  }
  let anchorEnd = false;
  if (pat.endsWith('|')) {
    anchorEnd = true;
    pat = pat.slice(0, -1);
  }
  pat = pat.replace(/\*{2,}/g, '*');
  if (pat.startsWith('*')) {
    // A leading wildcard makes any start anchor meaningless.
    anchor = 'none';
    pat = pat.slice(1);
  }
  if (!anchorEnd && pat.endsWith('*')) pat = pat.slice(0, -1);
  if (pat === '') return { kind: 'any' };
  if (!matchCase) pat = pat.toLowerCase();

  if (anchor === 'hostname') {
    const hostPart = /^(?:\[[0-9a-f:.]+\]|[^/^*?:|=&]+)/.exec(pat)?.[0] ?? '';
    const rest = pat.slice(hostPart.length);
    let host = hostPart;
    // Requests carry punycode; convert internationalised hostnames.
    // eslint-disable-next-line no-control-regex
    if (/[^\x00-\x7f]/.test(hostPart)) {
      const norm = normalizeHostname(hostPart);
      if (norm === null) return note('NOAD-P011', hostPart);
      host = norm;
    }
    if (rest === '^' && !anchorEnd) {
      const norm = normalizeHostname(host);
      if (norm !== null) return { kind: 'hostname', hostname: norm };
    }
    pat = host + rest;
  }
  return { kind: 'wildcard', value: pat, anchor, anchorEnd };
}

interface Draft {
  important: boolean;
  matchCase: boolean;
  party: NetworkRule['party'];
  includeTypes: number;
  excludeTypes: number;
  initiatorDomains?: DomainList;
  requestDomains?: DomainList;
  denyallow?: string[];
  methods?: DomainList;
  document: boolean;
  redirect?: { resource: string; onlyIfBlocked: boolean };
  removeparam?: true | string | { regex: string };
  csp?: string;
  urlskip?: string[];
  cosmeticExemption?: 'elemhide' | 'generichide' | 'specifichide';
  badfilter: boolean;
}

function applyOptions(optionText: string, exception: boolean, draft: Draft, notes: Note[]): Note | null {
  for (const raw of splitOptionList(optionText)) {
    const eq = raw.indexOf('=');
    const nameWithNeg = (eq === -1 ? raw : raw.slice(0, eq)).trim().toLowerCase();
    const value = eq === -1 ? null : raw.slice(eq + 1);
    const negated = nameWithNeg.startsWith('~');
    const name = negated ? nameWithNeg.slice(1) : nameWithNeg;
    if (name === '') return note('NOAD-P003', 'empty option');
    if (/^_+$/.test(name)) continue; // `$_`, `$___`: readability no-ops

    const type = TYPE_OPTIONS.get(name);
    if (type !== undefined && value === null) {
      if (negated) draft.excludeTypes |= typeBit(type);
      else {
        draft.includeTypes |= typeBit(type);
        if (type === 'document' && exception) draft.document = true;
      }
      continue;
    }
    if (UNSUPPORTED_TYPES.has(name) && value === null) {
      if (negated) continue;
      return note('NOAD-P002', `$${name}`);
    }
    if (UNSUPPORTED_OPTIONS.has(name)) return note('NOAD-P002', `$${name}`);

    const needsValue = (): Note | null =>
      value === null || value === '' ? note('NOAD-P003', `$${name} needs a value`) : null;
    const noNegation = (): Note | null => (negated ? note('NOAD-P003', `$~${name} is not valid`) : null);

    switch (name) {
      case 'third-party':
      case '3p':
        draft.party = negated ? 'first' : 'third';
        break;
      case 'first-party':
      case '1p':
        draft.party = negated ? 'third' : 'first';
        break;
      case 'strict1p':
      case 'strict3p':
        // Approximation: strict variants compare full hostnames rather than eTLD+1.
        draft.party = name === 'strict1p' ? 'first' : 'third';
        notes.push(note('NOAD-P010', `$${name} treated as $${name === 'strict1p' ? '1p' : '3p'}`));
        break;
      case 'all':
        if (negated) return note('NOAD-P003', '$~all');
        draft.includeTypes |= ALL_TYPES_MASK | POPUP_TYPE_MASK;
        break;
      case 'important':
        draft.important = true;
        break;
      case 'match-case':
        draft.matchCase = !negated;
        break;
      case 'badfilter':
        draft.badfilter = true;
        break;
      case 'noop':
      case 'reason': // text for uBO's strict-blocking page; no effect on matching
        break;
      case 'domain':
      case 'from': {
        const err = noNegation() ?? needsValue();
        if (err) return err;
        if (value?.startsWith('/')) return note('NOAD-P002', 'regex in $domain');
        const list = parseDomainList(value ?? '', '|', true);
        if (list === null) return note('NOAD-P003', `$${name}=${value ?? ''}`);
        draft.initiatorDomains = list;
        break;
      }
      case 'to': {
        const err = noNegation() ?? needsValue();
        if (err) return err;
        if (value?.startsWith('/')) return note('NOAD-P002', 'regex in $to');
        const list = parseDomainList(value ?? '', '|', true);
        if (list === null) return note('NOAD-P003', `$to=${value ?? ''}`);
        draft.requestDomains = list;
        break;
      }
      case 'denyallow': {
        const err = noNegation() ?? needsValue();
        if (err) return err;
        const list = parseDomainList(value ?? '', '|', false);
        if (list === null || list.exclude.length > 0) return note('NOAD-P003', `$denyallow=${value ?? ''}`);
        draft.denyallow = list.include;
        break;
      }
      case 'method': {
        const err = noNegation() ?? needsValue();
        if (err) return err;
        const list: DomainList = { include: [], exclude: [] };
        for (const m of (value ?? '').toLowerCase().split('|')) {
          const neg = m.startsWith('~');
          const method = neg ? m.slice(1) : m;
          if (!HTTP_METHODS.has(method)) return note('NOAD-P003', `$method=${value ?? ''}`);
          (neg ? list.exclude : list.include).push(method);
        }
        draft.methods = list;
        break;
      }
      case 'elemhide':
      case 'ehide':
      case 'generichide':
      case 'ghide':
      case 'specifichide':
      case 'shide': {
        if (!exception) return note('NOAD-P003', `$${name} is only valid on exceptions`);
        const err = noNegation();
        if (err) return err;
        draft.cosmeticExemption =
          name === 'elemhide' || name === 'ehide'
            ? 'elemhide'
            : name === 'generichide' || name === 'ghide'
              ? 'generichide'
              : 'specifichide';
        break;
      }
      case 'redirect':
      case 'redirect-rule': {
        const err = noNegation();
        if (err) return err;
        if (value === null || value === '') {
          // `@@...$redirect-rule` disables every redirect for matching requests.
          if (!exception) return note('NOAD-P003', `$${name} needs a value`);
          draft.redirect = { resource: '', onlyIfBlocked: name === 'redirect-rule' };
          break;
        }
        // `name:priority`: the priority suffix is accepted and ignored.
        const resource = value.replace(/:-?\d+$/, '');
        if (!/^[\w./-]+$/.test(resource)) return note('NOAD-P003', `$${name}=${value}`);
        draft.redirect = { resource, onlyIfBlocked: name === 'redirect-rule' };
        break;
      }
      case 'rewrite': {
        const resource = ABP_RESOURCES.get((value ?? '').replace(/^abp-resource:/, ''));
        if (negated || resource === undefined || !value?.startsWith('abp-resource:')) {
          return note('NOAD-P003', `$rewrite=${value ?? ''}`);
        }
        draft.redirect = { resource, onlyIfBlocked: false };
        break;
      }
      case 'empty':
        draft.redirect = { resource: 'empty', onlyIfBlocked: false };
        break;
      case 'mp4':
        draft.redirect = { resource: 'noopmp4-1s', onlyIfBlocked: false };
        draft.includeTypes |= typeBit('media');
        break;
      case 'removeparam':
      case 'queryprune': {
        const err = noNegation();
        if (err) return err;
        if (value === null || value === '') {
          draft.removeparam = true;
        } else if (value.startsWith('~')) {
          return note('NOAD-P002', 'inverted $removeparam');
        } else {
          const re = /^\/(.+)\/([a-z]*)$/.exec(value);
          if (re) {
            try {
              new RegExp(re[1] ?? '', re[2] ?? '');
            } catch {
              return note('NOAD-P004', `$removeparam=${value}`);
            }
            const risk = redosRisk(re[1] ?? '');
            if (risk) return note('NOAD-P004', `$removeparam=${value}: ${risk}`);
            draft.removeparam = { regex: re[1] ?? '' };
          } else {
            draft.removeparam = value;
          }
        }
        break;
      }
      case 'urlskip': {
        const err = noNegation();
        if (err) return err;
        if (value === null || value === '') {
          if (!exception) return note('NOAD-P003', '$urlskip needs steps');
          draft.urlskip = [];
          break;
        }
        const parsed = parseUrlSkipSteps(value);
        if ('error' in parsed) return note('NOAD-P003', `$urlskip: ${parsed.error}`);
        for (const s of parsed.steps) {
          const risk = s.startsWith('/') ? redosRisk(s.slice(1, -1)) : null;
          if (risk) return note('NOAD-P004', `$urlskip=${value}: ${risk}`);
        }
        draft.urlskip = parsed.steps;
        break;
      }
      case 'csp': {
        const err = noNegation();
        if (err) return err;
        if ((value === null || value === '') && !exception) return note('NOAD-P003', '$csp needs a value');
        if (value !== null && /[\r\n]/.test(value)) return note('NOAD-P003', '$csp value');
        draft.csp = value ?? '';
        break;
      }
      default:
        return note('NOAD-P001', `$${name}`);
    }
  }
  return null;
}

export function parseNetworkFilter(line: string, origin: RuleOrigin): NetworkParseResult {
  const notes: Note[] = [];
  let text = line;
  const exception = text.startsWith('@@');
  if (exception) text = text.slice(2);

  const [patternText, optionText] = splitPatternAndOptions(text);
  const draft: Draft = {
    important: false,
    matchCase: false,
    party: 'any',
    includeTypes: 0,
    excludeTypes: 0,
    document: false,
    badfilter: false,
  };
  if (optionText !== null) {
    const err = applyOptions(optionText, exception, draft, notes);
    if (err) return { rule: null, notes: [...notes, err] };
  }

  const pattern = buildPattern(patternText, draft.matchCase);
  if ('code' in pattern) return { rule: null, notes: [...notes, pattern] };

  // Pure hostname rules without type or $domain options block every type,
  // documents included ("strict blocking", as in uBO and in hosts files).
  // `$removeparam` and `$csp` without a type option act on documents and frames (as in uBO).
  // `$urlskip` acts on top-level pages only.
  const base =
    draft.urlskip !== undefined
      ? typeBit('document')
      : draft.removeparam !== undefined || draft.csp !== undefined
        ? typeBit('document') | typeBit('subdocument')
        : pattern.kind === 'hostname' && draft.initiatorDomains === undefined
          ? ALL_TYPES_MASK
          : DEFAULT_TYPES_MASK;
  let types = (draft.includeTypes !== 0 ? draft.includeTypes : base) & ~draft.excludeTypes;
  if (draft.urlskip !== undefined) types &= typeBit('document');
  if (types === 0) return { rule: null, notes: [...notes, note('NOAD-P006', line)] };

  const constrained =
    draft.includeTypes !== 0 ||
    draft.excludeTypes !== 0 ||
    draft.party !== 'any' ||
    (draft.initiatorDomains?.include.length ?? 0) > 0 ||
    (draft.requestDomains?.include.length ?? 0) > 0 ||
    draft.methods !== undefined ||
    draft.removeparam !== undefined ||
    draft.csp !== undefined ||
    draft.urlskip !== undefined ||
    draft.cosmeticExemption !== undefined ||
    draft.document;
  if (pattern.kind === 'any' && !constrained)
    return { rule: null, notes: [...notes, note('NOAD-P005', line)] };

  const rule: NetworkRule = {
    origin,
    raw: line,
    exception,
    important: draft.important,
    pattern,
    matchCase: draft.matchCase,
    party: draft.party,
    types,
    badfilter: draft.badfilter,
  };
  if (draft.initiatorDomains) rule.initiatorDomains = draft.initiatorDomains;
  if (draft.requestDomains) rule.requestDomains = draft.requestDomains;
  if (draft.denyallow) rule.denyallow = draft.denyallow;
  if (draft.methods) rule.methods = draft.methods;
  if (draft.document) rule.document = true;
  if (draft.redirect) rule.redirect = draft.redirect;
  if (draft.removeparam !== undefined) rule.removeparam = draft.removeparam;
  if (draft.csp !== undefined) rule.csp = draft.csp;
  if (draft.urlskip !== undefined) rule.urlskip = draft.urlskip;
  if (draft.cosmeticExemption) rule.cosmeticExemption = draft.cosmeticExemption;
  return { rule, notes };
}

/** Rule from a hosts-file or domain-list entry: block the hostname and its subdomains, every type. */
export function hostnameRule(hostname: string, raw: string, origin: RuleOrigin): NetworkRule {
  return {
    origin,
    raw,
    exception: false,
    important: false,
    pattern: { kind: 'hostname', hostname },
    matchCase: false,
    party: 'any',
    types: ALL_TYPES_MASK,
    badfilter: false,
  };
}

/**
 * Identity of a rule's behaviour, ignoring where it came from. Two rules with
 * the same key behave identically; `$badfilter` cancels rules with its key.
 */
export function networkRuleKey(rule: NetworkRule): string {
  const { origin: _o, raw: _r, badfilter: _b, ...behaviour } = rule;
  return JSON.stringify(behaviour);
}

/** Removes `$badfilter` rules and every rule they cancel. */
export function applyBadfilters(rules: readonly NetworkRule[]): { kept: NetworkRule[]; cancelled: number } {
  const cancel = new Set(rules.filter((r) => r.badfilter).map(networkRuleKey));
  if (cancel.size === 0) return { kept: [...rules], cancelled: 0 };
  const kept: NetworkRule[] = [];
  let cancelled = 0;
  for (const r of rules) {
    if (r.badfilter) continue;
    if (cancel.has(networkRuleKey(r))) cancelled++;
    else kept.push(r);
  }
  return { kept, cancelled };
}
