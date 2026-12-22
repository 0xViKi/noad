/**
 * Differential testing against Ghostery's adblocker (MPL-2.0), used as an
 * oracle only (dev dependency; nothing of it ships). Both engines load the
 * same list text and decide the same requests; every disagreement is either
 * a NoAd bug, a Ghostery quirk, or a documented semantic difference.
 *
 * The request corpus is generated from the lists themselves: one request
 * aimed at each blocking rule, one at each exception, plus ordinary
 * requests that should not be blocked.
 */
import { FiltersEngine, Request, evaluatePreprocessor } from '@ghostery/adblocker';
import { FilterEngine, type FilterRequest } from '../../packages/filter-engine/src/index.ts';
import { defaultPreprocessorEnv, parseList } from '../../packages/rule-parser/src/index.ts';
import {
  ALL_TYPES_MASK,
  typesFromMask,
  type NetworkRule,
  type ResourceType,
} from '../../packages/shared-types/src/index.ts';

export interface Sample {
  url: string;
  type: ResourceType;
  initiator?: string;
  /** What produced the sample. */
  source: 'block-rule' | 'exception-rule' | 'benign';
  rule?: string;
}

export interface Disagreement {
  sample: Sample;
  noad: { blocked: boolean; rule?: string };
  ghostery: { blocked: boolean; rule?: string };
}

export interface DifferentialResult {
  lists: string[];
  samples: number;
  agree: number;
  /** NoAd blocks, Ghostery doesn't. */
  noadOnly: Disagreement[];
  /** Ghostery blocks, NoAd doesn't. */
  ghosteryOnly: Disagreement[];
  bySource: Record<Sample['source'], { samples: number; agree: number }>;
}

export const GHOSTERY_TYPE: Record<ResourceType, string> = {
  document: 'main_frame',
  subdocument: 'sub_frame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  ping: 'ping',
  media: 'media',
  websocket: 'websocket',
  webtransport: 'other',
  other: 'other',
  popup: 'popup',
};

const TYPE_PREFERENCE: ResourceType[] = [
  'script',
  'image',
  'xmlhttprequest',
  'subdocument',
  'stylesheet',
  'media',
  'font',
  'ping',
  'websocket',
  'object',
  'other',
  'document',
];

const PAGE = 'https://news.example.org/';
const HOST_OK = /^[a-z0-9.-]+$/;

const concreteDomain = (d: string) => (d.endsWith('.*') ? `${d.slice(0, -2)}.com` : d);

/** A URL that the rule's pattern should match, or null if none is easy to build. */
function urlFor(rule: NetworkRule): string | null {
  const p = rule.pattern;
  const fill = (s: string) => s.replace(/\*/g, 'x').replace(/\^/g, '/').replace(/\|$/, '');
  switch (p.kind) {
    case 'hostname':
      return HOST_OK.test(p.hostname) ? `https://${p.hostname}/` : null;
    case 'wildcard': {
      if (p.value.length === 0) return null;
      const v = fill(p.value);
      if (p.anchor === 'hostname') {
        const slash = v.indexOf('/');
        const host = slash === -1 ? v : v.slice(0, slash);
        if (!HOST_OK.test(host) || !host.includes('.') || host.endsWith('.')) return null;
        return `https://${slash === -1 ? `${v}/` : v}`;
      }
      if (p.anchor === 'start') return /^https?:\/\/[a-z0-9.-]+/.test(v) ? v : null;
      return v.startsWith('/') ? `https://cdn.example.net${v}` : `https://cdn.example.net/x/${v}`;
    }
    default:
      return null;
  }
}

function sampleFor(rule: NetworkRule): Sample | null {
  if (rule.requestDomains || rule.methods || rule.denyallow) return null;
  if (rule.removeparam !== undefined || rule.csp !== undefined || rule.cosmeticExemption) return null;
  if (rule.redirect?.onlyIfBlocked) return null;
  const url = urlFor(rule);
  // Fragments never reach the network (and Ghostery 2.20 loops forever on some).
  if (!url || url.includes('#')) return null;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const types = rule.types === ALL_TYPES_MASK ? ['script' as const] : typesFromMask(rule.types);
  const type = TYPE_PREFERENCE.find((t) => types.includes(t));
  if (!type) return null;
  const sample: Sample = {
    url,
    type,
    source: rule.exception ? 'exception-rule' : 'block-rule',
    rule: rule.raw,
  };
  if (type === 'document') return sample;
  const include = rule.initiatorDomains?.include[0];
  if (include) sample.initiator = `https://${concreteDomain(include)}/`;
  else if (rule.party === 'first') sample.initiator = `https://${host}/`;
  else sample.initiator = PAGE;
  return sample;
}

/** Ordinary requests that no mainstream list should block. */
export const BENIGN: Sample[] = [
  ['https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg', 'image', 'https://en.wikipedia.org/'],
  ['https://en.wikipedia.org/w/load.php?modules=startup', 'script', 'https://en.wikipedia.org/'],
  ['https://github.githubassets.com/assets/app.js', 'script', 'https://github.com/'],
  ['https://avatars.githubusercontent.com/u/1?v=4', 'image', 'https://github.com/'],
  ['https://api.github.com/repos/a/b', 'xmlhttprequest', 'https://github.com/'],
  ['https://cdn.jsdelivr.net/npm/react@19/index.js', 'script', 'https://example.org/'],
  ['https://fonts.gstatic.com/s/inter/v1/a.woff2', 'font', 'https://example.org/'],
  ['https://fonts.googleapis.com/css2?family=Inter', 'stylesheet', 'https://example.org/'],
  ['https://www.youtube.com/embed/abc', 'subdocument', 'https://example.org/'],
  ['https://i.ytimg.com/vi/abc/hqdefault.jpg', 'image', 'https://www.youtube.com/'],
  ['https://www.bbc.co.uk/news', 'document', undefined],
  ['https://static.files.bbci.co.uk/core/main.css', 'stylesheet', 'https://www.bbc.co.uk/'],
  ['https://www.reddit.com/r/all.json', 'xmlhttprequest', 'https://www.reddit.com/'],
  ['https://i.redd.it/abc.png', 'image', 'https://www.reddit.com/'],
  ['https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js', 'script', 'https://example.org/'],
  ['https://unpkg.com/lodash@4/lodash.js', 'script', 'https://example.org/'],
  ['https://www.nytimes.com/', 'document', undefined],
  ['https://static01.nyt.com/images/a.jpg', 'image', 'https://www.nytimes.com/'],
  ['https://stackoverflow.com/questions', 'document', undefined],
  ['https://cdn.sstatic.net/Js/stub.en.js', 'script', 'https://stackoverflow.com/'],
  ['https://www.google.com/search?q=noad', 'document', undefined],
  ['https://www.gstatic.com/og/_/js/k=og.qtm.en_US.js', 'script', 'https://www.google.com/'],
  ['https://maps.googleapis.com/maps/api/js?key=x', 'script', 'https://example.org/'],
  ['https://example.org/assets/app.js', 'script', 'https://example.org/'],
  ['https://example.org/api/v1/items', 'xmlhttprequest', 'https://example.org/'],
  ['https://example.org/img/header.png', 'image', 'https://example.org/'],
  ['https://media.example.org/video/intro.mp4', 'media', 'https://example.org/'],
  ['wss://chat.example.org/socket', 'websocket', 'https://example.org/'],
  ['https://www.amazon.com/dp/B000', 'document', undefined],
  ['https://m.media-amazon.com/images/I/a.jpg', 'image', 'https://www.amazon.com/'],
].map(([url, type, initiator]) => ({
  url: url!,
  type: type as ResourceType,
  ...(initiator ? { initiator } : {}),
  source: 'benign' as const,
}));

export function buildCorpus(rules: readonly NetworkRule[], limit = Infinity): Sample[] {
  const out: Sample[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    const s = sampleFor(rule);
    if (!s) continue;
    const key = `${s.url} ${s.type} ${s.initiator ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= limit) break;
  }
  return [...out, ...BENIGN];
}

/**
 * Drops the inactive branches of `!#if` blocks, using Ghostery's own condition
 * evaluator with NoAd's environment, so both engines see the same rules.
 * (Ghostery's built-in preprocessor support disables a filter everywhere when
 * an identical line also sits in an inactive block, which would add noise.)
 */
function applyPreprocessor(text: string, env: Readonly<Record<string, boolean>>): string {
  const genv = new Map(Object.entries(env)) as Parameters<typeof evaluatePreprocessor>[1];
  const stack: boolean[] = [];
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('!#if ')) stack.push(evaluatePreprocessor(line.slice(5).trim(), genv));
    else if (line.trim() === '!#else' && stack.length > 0) stack.push(!stack.pop()!);
    else if (line.trim() === '!#endif') stack.pop();
    else if (stack.every(Boolean)) out.push(line);
  }
  return out.join('\n');
}

export function runDifferential(lists: { id: string; text: string }[], limit = Infinity): DifferentialResult {
  const env = defaultPreprocessorEnv('chromium', 'webrequest');
  const rules = lists.flatMap(
    (l) => parseList(l.text, { listId: l.id, layer: 'subscription', env, maxDiagnostics: 0 }).network,
  );
  const noad = new FilterEngine(rules);
  // Ghostery's parser reads adblock syntax only: give it hosts lines as `||host^`.
  const ghosteryText = lists
    .map((l) =>
      applyPreprocessor(l.text, env).replace(
        /^(?:0\.0\.0\.0|127\.0\.0\.1)[ \t]+([^\s#]+)[ \t]*(?:#.*)?$/gm,
        '||$1^',
      ),
    )
    .join('\n');
  const ghostery = FiltersEngine.parse(ghosteryText, {
    loadCosmeticFilters: false,
    loadNetworkFilters: true,
    enableCompression: false,
    debug: true,
  });
  const corpus = buildCorpus(rules, limit);
  const result: DifferentialResult = {
    lists: lists.map((l) => l.id),
    samples: corpus.length,
    agree: 0,
    noadOnly: [],
    ghosteryOnly: [],
    bySource: {
      'block-rule': { samples: 0, agree: 0 },
      'exception-rule': { samples: 0, agree: 0 },
      benign: { samples: 0, agree: 0 },
    },
  };
  for (const sample of corpus) {
    const req: FilterRequest = { url: sample.url, type: sample.type };
    if (sample.initiator) req.initiator = sample.initiator;
    const n = noad.match(req);
    const noadBlocked = n.action === 'block' || n.action === 'redirect';
    const g = ghostery.match(
      Request.fromRawDetails({
        url: sample.url,
        type: GHOSTERY_TYPE[sample.type] as never,
        ...(sample.initiator ? { sourceUrl: sample.initiator } : {}),
      }),
    );
    const ghosteryBlocked = g.match && !g.exception;
    const bucket = result.bySource[sample.source];
    bucket.samples++;
    if (noadBlocked === ghosteryBlocked) {
      result.agree++;
      bucket.agree++;
      continue;
    }
    const gf = g.exception ?? g.filter;
    const d: Disagreement = {
      sample,
      noad: { blocked: noadBlocked, ...(n.decidedBy ? { rule: n.decidedBy.rule.raw } : {}) },
      ghostery: {
        blocked: ghosteryBlocked,
        ...(gf ? { rule: gf.rawLine ?? gf.toString() } : {}),
      },
    };
    (noadBlocked ? result.noadOnly : result.ghosteryOnly).push(d);
  }
  return result;
}

/**
 * Known, explained differences between the engines. Each entry was checked
 * by hand against uBlock Origin's documented semantics; a disagreement that
 * matches none of them is unexplained and fails the test.
 */
export const KNOWN_DIFFERENCES: readonly { id: string; why: string; test: (d: Disagreement) => boolean }[] = [
  {
    id: 'rewrite',
    why: 'Ghostery does not support $rewrite=abp-resource; NoAd treats it as a redirect.',
    test: (d) => /\$(?:.*,)?rewrite=/.test(d.noad.rule ?? ''),
  },
  {
    id: 'popup-mixed',
    why: 'Ghostery drops rules (and exceptions) that combine $popup with other types; NoAd applies the other types too, as uBO does.',
    test: (d) => /[$,]popup\b/.test(d.noad.rule ?? '') && !/[$,]popup\b/.test(d.ghostery.rule ?? ''),
  },
  {
    id: 'strict-party',
    why: 'Ghostery does not support $strict1p / $strict3p and drops those rules.',
    test: (d) => /[$,]strict[13]p\b/.test(d.noad.rule ?? '') || /[$,]strict[13]p\b/.test(d.sample.rule ?? ''),
  },
  {
    id: 'reason',
    why: 'Ghostery drops rules carrying the uBO $reason= option.',
    test: (d) => /[$,]reason=/.test(d.noad.rule ?? '') || /[$,]reason=/.test(d.sample.rule ?? ''),
  },
  {
    id: 'redirect-none',
    why: 'redirect=none:N disables lower-priority redirects only; NoAd follows uBO, Ghostery treats it as an exception.',
    test: (d) => /redirect(?:-rule)?=none/.test(`${d.noad.rule ?? ''} ${d.ghostery.rule ?? ''}`),
  },
  {
    id: 'redirect-rule',
    why: 'redirect-rule= only redirects something already blocked; Ghostery treats it as a block.',
    test: (d) => !d.noad.blocked && /[$,]redirect-rule=/.test(d.ghostery.rule ?? ''),
  },
  {
    id: 'negated-type-document',
    why: 'Rules with only negated types ($~script,~xhr) do not apply to main_frame in uBO/NoAd; Ghostery applies them.',
    test: (d) =>
      d.sample.type === 'document' &&
      /\$~[a-z-]+(?:,~[a-z-]+)*(?:,domain=[^,]*)?$/.test(d.ghostery.rule ?? ''),
  },
  {
    id: 'badfilter',
    why: "$badfilter cancels the rule in NoAd (as in uBO); Ghostery's merged filters (shown joined by <+>) ignore it.",
    test: (d) =>
      d.ghostery.blocked &&
      d.noad.rule === undefined &&
      (/[$,]badfilter\b/.test(d.sample.rule ?? '') || (d.ghostery.rule ?? '').includes(' <+> ')),
  },
];

export function classify(d: Disagreement): string | undefined {
  return KNOWN_DIFFERENCES.find((k) => k.test(d))?.id;
}
