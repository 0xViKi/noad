/**
 * "My filters" as text (Dashboard → Rules editor): checking each line, and
 * explaining a rule in words. Pure and small: the dashboard loads it.
 */
import { describeNote, parseCosmeticFilter, parseNetworkFilter } from '@noad/rule-parser';
import {
  ALL_TYPES_MASK,
  type CosmeticRule,
  DIAGNOSTICS,
  type LineProblem,
  type NetworkRule,
  type RuleOrigin,
  typesFromMask,
} from '@noad/shared-types';

/** Largest "My filters" text accepted (characters). */
export const MAX_MY_FILTERS_CHARS = 1024 * 1024;
/** Longest single rule. */
export const MAX_RULE_CHARS = 2048;

const ORIGIN: RuleOrigin = { listId: 'custom-myfilters', line: 1, layer: 'user' };

/** Comment and blank lines: `!`, `[Adblock Plus …]` headers, `# ` comments. */
export function isCommentLine(line: string): boolean {
  const t = line.trim();
  return t === '' || t.startsWith('!') || /^\[.*\]$/.test(t) || t === '#' || t.startsWith('# ');
}

/** A group header in My filters: `!## Title` (the editor folds and lists groups). */
export function groupTitle(line: string): string | null {
  const m = /^!##\s*(.+?)\s*$/.exec(line);
  return m ? m[1]! : null;
}

type Parsed =
  | { kind: 'network'; rule: NetworkRule }
  | { kind: 'cosmetic'; rule: CosmeticRule }
  | { kind: 'error'; error: string; code: string | null };

function parseOne(filter: string, line = 1): Parsed {
  const origin = { ...ORIGIN, line };
  const cosmetic = parseCosmeticFilter(filter, origin);
  if (cosmetic !== null) {
    if (cosmetic.rule === null)
      return { kind: 'error', error: unreadable(cosmetic.notes), code: cosmetic.notes[0]?.code ?? null };
    return { kind: 'cosmetic', rule: cosmetic.rule };
  }
  const parsed = parseNetworkFilter(filter, origin);
  if (parsed.rule === null)
    return { kind: 'error', error: unreadable(parsed.notes), code: parsed.notes[0]?.code ?? null };
  return { kind: 'network', rule: parsed.rule };
}

const unreadable = (notes: readonly Parameters<typeof describeNote>[0][]) =>
  notes[0] ? `NoAd cannot read this rule: ${describeNote(notes[0])}.` : 'NoAd cannot read this rule.';

/**
 * Checks one rule typed for "My filters": a network or cosmetic rule NoAd can
 * read. Scriptlet rules are refused: NoAd runs scriptlets only from lists it trusts.
 */
export function checkUserRule(text: string): { ok: true; filter: string } | { ok: false; error: string } {
  const filter = text.trim();
  if (filter === '') return { ok: false, error: 'The rule is empty.' };
  if (/[\r\n]/.test(filter)) return { ok: false, error: 'Write one rule only.' };
  if (filter.length > MAX_RULE_CHARS) return { ok: false, error: 'The rule is too long.' };
  if (filter.startsWith('!') || filter.startsWith('['))
    return { ok: false, error: 'This is a comment, not a rule.' };
  const p = parseOne(filter);
  if (p.kind === 'error') return { ok: false, error: p.error };
  if (p.kind === 'cosmetic' && p.rule.kind === 'scriptlet')
    return { ok: false, error: 'Scriptlet rules run only from trusted lists, not from My filters.' };
  return { ok: true, filter };
}

/** Every line of a My filters text: errors stop a save, warnings do not. */
export function checkRulesText(text: string): { rules: number; problems: LineProblem[] } {
  const problems: LineProblem[] = [];
  let rules = 0;
  if (text.length > MAX_MY_FILTERS_CHARS) {
    return {
      rules: 0,
      problems: [
        { line: 1, severity: 'error', message: 'My filters are too large (over 1 MB).', code: null },
      ],
    };
  }
  const seen = new Map<string, number>();
  const lines = text.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const line = i + 1;
    if (isCommentLine(raw)) continue;
    const check = checkUserRule(raw);
    if (!check.ok) {
      problems.push({ line, severity: 'error', message: check.error, code: null });
      continue;
    }
    rules++;
    const first = seen.get(check.filter);
    if (first !== undefined) {
      problems.push({ line, severity: 'warning', message: `The same rule is on line ${first}.`, code: null });
    } else seen.set(check.filter, line);
    if (raw !== raw.trim()) {
      problems.push({
        line,
        severity: 'warning',
        message: 'Spaces around the rule are removed when saved.',
        code: null,
      });
    }
    // Parser notes that do not stop the rule (for example an ignored option).
    const p = parseOne(check.filter, line);
    if (p.kind === 'network') {
      const notes = parseNetworkFilter(check.filter, { ...ORIGIN, line }).notes;
      for (const n of notes) {
        if (DIAGNOSTICS[n.code].severity === 'info') continue;
        problems.push({ line, severity: 'warning', message: describeNote(n), code: n.code });
      }
    }
  }
  return { rules, problems };
}

const TYPE_WORDS: Record<string, string> = {
  document: 'pages',
  subdocument: 'frames',
  stylesheet: 'stylesheets',
  script: 'scripts',
  image: 'images',
  font: 'fonts',
  object: 'plug-in objects',
  xmlhttprequest: 'XHR/fetch requests',
  ping: 'pings and beacons',
  media: 'audio and video',
  websocket: 'WebSockets',
  webtransport: 'WebTransport',
  other: 'other requests',
};

function domains(list: { include: string[]; exclude: string[] } | undefined, what: string): string[] {
  if (!list) return [];
  const out: string[] = [];
  const fmt = (xs: string[]) =>
    xs.length > 4 ? `${xs.slice(0, 4).join(', ')} and ${xs.length - 4} more` : xs.join(', ');
  if (list.include.length) out.push(`${what} ${fmt(list.include)}`);
  if (list.exclude.length) out.push(`not ${what} ${fmt(list.exclude)}`);
  return out;
}

function explainNetwork(r: NetworkRule): string[] {
  const out: string[] = [];
  const p = r.pattern;
  const target =
    p.kind === 'any'
      ? 'every request'
      : p.kind === 'hostname'
        ? `requests to ${p.hostname} and its subdomains`
        : p.kind === 'regex'
          ? `addresses that match the regular expression /${p.source}/`
          : p.anchor === 'hostname'
            ? `addresses that start with the host ${p.value.replace(/\^$/, '')}`
            : p.anchor === 'start'
              ? `addresses that start with ${p.value}`
              : `addresses that contain ${p.value}`;
  let verb: string;
  if (r.cosmeticExemption)
    verb = `Turns off ${r.cosmeticExemption === 'elemhide' ? 'all element hiding' : r.cosmeticExemption === 'generichide' ? 'generic element hiding' : 'site-specific element hiding'} on`;
  else if (r.document && r.exception) verb = 'Turns NoAd off (allows everything) on pages at';
  else if (r.removeparam !== undefined)
    verb = `${r.exception ? 'Keeps' : 'Removes'} ${r.removeparam === true ? 'every query parameter' : typeof r.removeparam === 'string' ? `the query parameter "${r.removeparam}"` : `query parameters that match /${r.removeparam.regex}/`} ${r.exception ? 'on' : 'from'}`;
  else if (r.csp !== undefined)
    verb = r.exception
      ? `Does not add the CSP "${r.csp}" to`
      : `Adds the Content-Security-Policy "${r.csp}" to`;
  else if (r.exception) verb = 'Allows';
  else if (r.redirect)
    verb = r.redirect.onlyIfBlocked
      ? `When blocked, serves the neutral resource "${r.redirect.resource}" for`
      : `Blocks, and serves the neutral resource "${r.redirect.resource}" for`;
  else verb = 'Blocks';
  out.push(`${verb} ${target}.`);
  const conditions: string[] = [];
  if (r.types !== ALL_TYPES_MASK)
    conditions.push(
      `only ${typesFromMask(r.types)
        .map((t) => TYPE_WORDS[t] ?? t)
        .join(', ')}`,
    );
  if (r.party === 'third') conditions.push('only third-party requests (to another site)');
  if (r.party === 'first') conditions.push('only first-party requests (to the same site)');
  conditions.push(...domains(r.initiatorDomains, 'on pages of'));
  conditions.push(...domains(r.requestDomains, 'to'));
  if (r.denyallow?.length) conditions.push(`except requests to ${r.denyallow.join(', ')}`);
  if (r.methods) conditions.push(...domains(r.methods, 'with the method'));
  if (r.matchCase) conditions.push('letter case must match');
  if (conditions.length) out.push(`Conditions: ${conditions.join('; ')}.`);
  if (r.important) out.push('$important: it wins over exception rules in subscription lists.');
  if (r.badfilter) out.push('$badfilter: cancels the same rule without this option, in every list.');
  out.push(
    r.exception
      ? 'In My filters it is a user exception (precedence tier 3): it wins over every list rule.'
      : 'In My filters it is a user block (precedence tier 4): only your own exceptions win over it.',
  );
  return out;
}

const COSMETIC_VERB: Record<CosmeticRule['kind'], string> = {
  hide: 'Hides elements that match',
  procedural: 'Hides elements found by the procedural selector',
  style: 'Changes the style of elements that match',
  remove: 'Removes elements that match',
  scriptlet: 'Runs the scriptlet',
  html: 'Removes from the HTML (Firefox, before the page parses it) elements that match',
};

function explainCosmetic(r: CosmeticRule): string[] {
  const where = r.domains.include.length
    ? `on ${domains(r.domains, 'on').join('; ').replace(/^on /, '')}`
    : r.domains.exclude.length
      ? `on every site except ${r.domains.exclude.join(', ')}`
      : 'on every site (a generic rule)';
  const out = [
    r.exception
      ? `Turns off the hiding rule "${r.body}" ${where}.`
      : `${COSMETIC_VERB[r.kind]} "${r.body}" ${where}.`,
  ];
  if (r.kind === 'html') out.push('Firefox only: Chromium cannot filter HTML before it is parsed.');
  return out;
}

/** A rule in words, or why NoAd cannot read it. */
export function explainRule(text: string): {
  kind: 'network' | 'cosmetic' | 'comment' | 'error';
  lines: string[];
} {
  const t = text.trim();
  if (isCommentLine(t)) {
    const g = groupTitle(t);
    return { kind: 'comment', lines: [g ? `Group "${g}".` : 'A comment: NoAd ignores it.'] };
  }
  const p = parseOne(t);
  if (p.kind === 'error') return { kind: 'error', lines: [p.error] };
  return p.kind === 'network'
    ? { kind: 'network', lines: explainNetwork(p.rule) }
    : { kind: 'cosmetic', lines: explainCosmetic(p.rule) };
}

/** Network options the editor offers after `$` and `,`. */
export const NETWORK_OPTIONS: readonly { label: string; info: string }[] = [
  { label: 'third-party', info: 'Only requests to another site (3p)' },
  { label: 'first-party', info: 'Only requests to the same site (1p)' },
  { label: 'script', info: 'Scripts' },
  { label: 'image', info: 'Images' },
  { label: 'stylesheet', info: 'Stylesheets' },
  { label: 'xmlhttprequest', info: 'XHR and fetch requests' },
  { label: 'subdocument', info: 'Frames' },
  { label: 'document', info: 'Pages (blocks the page itself)' },
  { label: 'media', info: 'Audio and video' },
  { label: 'font', info: 'Fonts' },
  { label: 'ping', info: 'Pings and beacons' },
  { label: 'websocket', info: 'WebSockets' },
  { label: 'object', info: 'Plug-in objects' },
  { label: 'other', info: 'Other request types' },
  { label: 'domain=', info: 'Only on these pages: domain=a.com|~b.a.com' },
  { label: 'from=', info: 'Same as domain=' },
  { label: 'to=', info: 'Only requests to these hosts' },
  { label: 'denyallow=', info: 'Not for requests to these hosts' },
  { label: 'method=', info: 'Only these HTTP methods: method=post|put' },
  { label: 'important', info: 'Wins over exception rules in lists' },
  { label: 'match-case', info: 'Letter case must match' },
  { label: 'redirect=', info: 'Block and serve a neutral resource' },
  { label: 'redirect-rule=', info: 'Serve a neutral resource when another rule blocks' },
  { label: 'removeparam=', info: 'Remove a query parameter' },
  { label: 'csp=', info: 'Add a Content-Security-Policy to pages' },
  { label: 'badfilter', info: 'Cancel the same rule without this option' },
  { label: 'elemhide', info: 'Exception: no element hiding on the page' },
  { label: 'generichide', info: 'Exception: no generic element hiding on the page' },
  { label: 'specifichide', info: 'Exception: no site-specific element hiding on the page' },
  { label: 'all', info: 'Every type, pages included' },
];

/** Procedural operators the editor offers in cosmetic rules. */
export const PROCEDURAL_OPERATORS: readonly { label: string; info: string }[] = [
  { label: ':has(', info: 'Elements that contain a match' },
  { label: ':has-text(', info: 'Elements whose text contains a string or /regex/' },
  { label: ':matches-css(', info: 'Elements with a computed style' },
  { label: ':matches-attr(', info: 'Elements with a matching attribute' },
  { label: ':matches-path(', info: 'Only on pages whose path matches' },
  { label: ':min-text-length(', info: 'Elements with at least this much text' },
  { label: ':not(', info: 'Elements that do not match' },
  { label: ':upward(', info: 'An ancestor of the match' },
  { label: ':xpath(', info: 'Elements found by an XPath expression' },
  { label: ':watch-attr(', info: 'Re-check when these attributes change' },
  { label: ':remove()', info: 'Remove the element instead of hiding it' },
  { label: ':style(', info: 'Apply a style instead of hiding' },
];
