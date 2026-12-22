/**
 * Intermediate representation (IR) of filter rules.
 *
 * Produced by @noad/rule-parser, consumed by @noad/filter-engine and
 * @noad/rule-compiler. Independent of any browser API (ARCHITECTURE §5.2).
 */

/** Request resource types, in a fixed order: the index is the bit position. */
export const RESOURCE_TYPES = [
  'document', // top-level navigation (main_frame)
  'subdocument', // iframes (sub_frame)
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'media',
  'websocket',
  'webtransport',
  'other',
  // Not a request: a new tab or window opened by a page (`$popup`). Matched
  // against the address the new tab loads, from the page that opened it.
  'popup',
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const typeBit = (t: ResourceType): number => 1 << RESOURCE_TYPES.indexOf(t);
/** A rule for pop-ups (`$popup`). Never part of a request's type. */
export const POPUP_TYPE_MASK = typeBit('popup');
/** Every request type (`popup` is not a request, so it is left out, as in uBO). */
export const ALL_TYPES_MASK = ((1 << RESOURCE_TYPES.length) - 1) & ~POPUP_TYPE_MASK;
/** Types a rule without an explicit type option applies to: everything but top-level documents. */
export const DEFAULT_TYPES_MASK = ALL_TYPES_MASK & ~typeBit('document');

export function typesFromMask(mask: number): ResourceType[] {
  return RESOURCE_TYPES.filter((_, i) => (mask & (1 << i)) !== 0);
}

/** Hostname condition list. Entries are lowercase hostnames or entity wildcards (`example.*`). */
export interface DomainList {
  include: string[];
  exclude: string[];
}

export type NetworkPattern =
  /** Matches every URL (e.g. `*$script,domain=x.com`). */
  | { kind: 'any' }
  /** `||example.com^`: the hostname or any subdomain, nothing else constrained. */
  | { kind: 'hostname'; hostname: string }
  /**
   * ABP wildcard pattern: `*` = any sequence, `^` = separator.
   * `anchor`: `none` (substring), `start` (`|` at URL start), `hostname` (`||`).
   */
  | { kind: 'wildcard'; value: string; anchor: 'none' | 'start' | 'hostname'; anchorEnd: boolean }
  /** `/regex/` filters. `source` is a JavaScript RegExp source. */
  | { kind: 'regex'; source: string };

export type RuleLayer = 'user' | 'subscription';

export interface RuleOrigin {
  /** List identifier (catalogue id, or `user`). */
  listId: string;
  /** 1-based line number in the source text. */
  line: number;
  layer: RuleLayer;
}

export interface NetworkRule {
  origin: RuleOrigin;
  /** Original filter text, for explanations. */
  raw: string;
  /** `@@` exception. */
  exception: boolean;
  important: boolean;
  pattern: NetworkPattern;
  matchCase: boolean;
  party: 'any' | 'first' | 'third';
  /** Bit mask of RESOURCE_TYPES this rule applies to. */
  types: number;
  /** `$domain=` / `$from=`: conditions on the page that made the request. */
  initiatorDomains?: DomainList;
  /** `$to=`: conditions on the request's own hostname. */
  requestDomains?: DomainList;
  /** `$denyallow=`: the rule does not apply to these request hostnames. */
  denyallow?: string[];
  /** `$method=`: lowercase HTTP methods. */
  methods?: DomainList;
  /** Exceptions with `$document`: allow everything on matching pages. */
  document?: boolean;
  /** `$redirect=` (block and serve a resource) or `$redirect-rule=` (only when another rule blocks). */
  redirect?: { resource: string; onlyIfBlocked: boolean };
  /** `$removeparam`: `true` = all parameters; string = exact name; `{regex}` = pattern. */
  removeparam?: true | string | { regex: string };
  /** `$csp=` value to inject (or, on exceptions, to exempt). */
  csp?: string;
  /** `$urlskip=` steps (see urlskip.ts); trusted lists only. Exceptions: `[]` = any. */
  urlskip?: string[];
  /** Cosmetic-exemption options on exceptions (`$elemhide`, `$generichide`, `$specifichide`). */
  cosmeticExemption?: 'elemhide' | 'generichide' | 'specifichide';
  /** `$badfilter`: cancels the identical rule without this option. */
  badfilter: boolean;
}

export type CosmeticKind =
  | 'hide' // ##selector
  | 'procedural' // ##selector:has-text(...) etc. / #?#
  | 'style' // ##selector:style(...) / #$#
  | 'remove' // ##selector:remove()
  | 'scriptlet' // ##+js(...) / #%#//scriptlet(...)
  | 'html'; // ##^selector

export interface CosmeticRule {
  origin: RuleOrigin;
  raw: string;
  kind: CosmeticKind;
  exception: boolean;
  /** Empty include list = generic rule. */
  domains: DomainList;
  /** Selector body (or scriptlet invocation text). Validated in Phase 5. */
  body: string;
}
