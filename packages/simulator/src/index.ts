/**
 * The rule simulator, shared by the extension (Dashboard → Rules) and the
 * `noad` CLI, so both give the same answer for the same lists.
 *
 * - Firefox and Chromium Full: the filter engine, built the way
 *   `WebRequestBackend` builds it (same preprocessor environment, same
 *   segments), so the CLI and the extension decide alike.
 * - Chromium Standard: the lists compiled to DNR with the build's options,
 *   then NoAd's DNR model (`matchDnr`). The extension asks Chromium itself
 *   (`testMatchOutcome`) where it can.
 * - Notes: why a build differs, from the compiler's diagnostics for each
 *   rule that matched.
 */
import { type Decision, FilterEngine, type Match, compileSegment } from '@noad/filter-engine';
import {
  type CompileOptions,
  type DnrRequest,
  type SourcedDnrRule,
  TYPE_MAP,
  compileDnr,
  describeDnrRule,
  matchDnr,
} from '@noad/rule-compiler';
import { trustsScriptlets, trustsUrlSkip } from '@noad/catalog';
import { redirectPaths } from '@noad/scriptlets';
import { type EngineFlavour, defaultPreprocessorEnv, describeNote, parseList } from '@noad/rule-parser';
import {
  DIAGNOSTICS,
  type DnrVerdict,
  type EngineVerdict,
  MAX_DRAFT_CHARS,
  type NetworkRule,
  type SimNote,
  type SimRequest,
  type SimRule,
  type SimTarget,
  type SimulationResult,
  listLayer,
} from '@noad/shared-types';

export type EngineTarget = 'firefox' | 'chromium-full';

/** List id given to draft rules (they act as "My filters": the user tiers). */
export const DRAFT_LIST_ID = 'draft';

export interface ListSource {
  id: string;
  text: string;
}

/** Same environment the extension parses with for each build. */
export function envFor(target: SimTarget): ReturnType<typeof defaultPreprocessorEnv> {
  const flavour: EngineFlavour = target === 'chromium-standard' ? 'dnr' : 'webrequest';
  return defaultPreprocessorEnv(target === 'firefox' ? 'firefox' : 'chromium', flavour);
}

/** Network rules of one list, as the given build reads it ("My filters" in the user tiers). */
export function parseNetwork(source: ListSource, target: SimTarget): NetworkRule[] {
  return parseList(source.text, {
    listId: source.id,
    layer: listLayer(source.id),
    env: envFor(target),
    maxDiagnostics: 0,
  }).network;
}

export interface Draft {
  rules: NetworkRule[];
  problems: { line: number; code: string; message: string }[];
}

/** Draft rules (tested without saving): parsed as "My filters" for the given build. */
export function parseDraft(text: string, target: SimTarget): Draft {
  const parsed = parseList(text.slice(0, MAX_DRAFT_CHARS), {
    listId: DRAFT_LIST_ID,
    layer: 'user',
    env: envFor(target),
    maxDiagnostics: 200,
  });
  return {
    rules: parsed.network,
    problems: parsed.diagnostics
      .filter((d) => DIAGNOSTICS[d.code].severity !== 'info')
      .map((d) => ({ line: d.line, code: d.code, message: describeNote(d) })),
  };
}

/** An engine as the extension builds it for Firefox or Chromium Full. */
export function buildEngine(
  sources: readonly ListSource[],
  target: EngineTarget,
  draft?: Draft,
): FilterEngine {
  const segments = sources.map((s) => compileSegment(s.id, listLayer(s.id), parseNetwork(s, target)));
  if (draft && draft.rules.length > 0) segments.push(compileSegment(DRAFT_LIST_ID, 'user', draft.rules));
  return new FilterEngine(segments, true);
}

/** Adds draft rules to a live engine (the extension's engine for this build). */
export function withDraft(engine: FilterEngine, draft: Draft): FilterEngine {
  if (draft.rules.length === 0) return engine;
  return new FilterEngine([...engine.segments(), compileSegment(DRAFT_LIST_ID, 'user', draft.rules)], true);
}

export function simRule(m: Match): SimRule {
  return { raw: m.rule.raw, listId: m.rule.origin.listId, line: m.rule.origin.line, tier: m.tier };
}

/** The engine's verdict for one request, in the shared JSON form. */
export function engineVerdict(engine: FilterEngine, req: SimRequest): EngineVerdict {
  const r = { url: req.url, type: req.type, initiator: req.initiator, method: req.method };
  const d: Decision = engine.match(stripUndefined(r));
  const params = engine.removeParams(stripUndefined(r));
  const frame = req.type === 'document' || req.type === 'subdocument';
  return {
    action: d.action,
    rule: d.decidedBy ? simRule(d.decidedBy) : null,
    redirect: d.redirect?.resource ?? null,
    overridden: d.overridden.map(simRule),
    removeParams:
      params === null ? [] : params.all ? ['*'] : [...params.names, ...params.patterns.map(String)],
    csp: frame ? engine.cspDirectives(stripUndefined(r)).directives : [],
  };
}

function stripUndefined<T extends object>(o: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}

/** The build's compile options (scripts/build-rulesets.ts). */
export const CHROMIUM_LIMITS = { maxRules: 30_000, maxRegexRules: 1000 } as const;

export interface ChromiumCompileOptions {
  regexVerdict?: CompileOptions['regexVerdict'];
  redirectResources?: CompileOptions['redirectResources'];
}

/** DNR rules for Chromium Standard, one ruleset per list (ids as in the build). */
export function compileChromium(
  sources: readonly ListSource[],
  opts: ChromiumCompileOptions = {},
  draft?: Draft,
): SourcedDnrRule[] {
  const out: SourcedDnrRule[] = [];
  const compile = (rulesetId: string, rules: readonly NetworkRule[]): void => {
    const res = compileDnr(rules, { ...CHROMIUM_LIMITS, ...definedOnly(opts, rulesetId) });
    for (const r of [...res.rules, ...res.redirects]) out.push({ ...r, rulesetId });
  };
  for (const s of sources) compile(s.id, parseNetwork(s, 'chromium-standard'));
  // Draft rules act as "My filters" (dynamic rules); their ruleset id is `draft`.
  if (draft && draft.rules.length > 0) compile(DRAFT_LIST_ID, draft.rules);
  return out;
}

/** Compile options for one list, as the build uses them (limits, redirect resources, regex verdicts). */
export function compileOptionsFor(listId: string, opts: ChromiumCompileOptions = {}): CompileOptions {
  return { ...CHROMIUM_LIMITS, ...definedOnly(opts, listId) };
}

/** Options for one list: redirect resources as the build bundles them for it. */
function definedOnly(o: ChromiumCompileOptions, listId: string): Partial<CompileOptions> {
  const r: Partial<CompileOptions> = {
    redirectResources: o.redirectResources ?? redirectPaths(trustsScriptlets(listId)),
    trustsUrlSkip,
  };
  if (o.regexVerdict) r.regexVerdict = o.regexVerdict;
  return r;
}

/** The request in DNR terms. */
export function dnrRequest(req: SimRequest): DnrRequest {
  return {
    url: req.url,
    type: TYPE_MAP[req.type][0] ?? 'other',
    initiator: req.initiator,
    method: req.method,
  };
}

/** Chromium Standard's verdict, from NoAd's DNR model. */
export function dnrVerdict(rules: readonly SourcedDnrRule[], req: SimRequest): DnrVerdict {
  const out = matchDnr(rules, dnrRequest(req));
  return {
    action: out.action,
    rule: out.rule
      ? {
          rulesetId: out.rule.rulesetId ?? '',
          id: out.rule.id,
          priority: out.rule.priority ?? 1,
          text: describeDnrRule(out.rule),
        }
      : null,
    source: 'model',
  };
}

/**
 * Per-browser notes for the rules that matched: what Chromium Standard
 * cannot do with them (compiler diagnostics), and where the builds disagree.
 */
export function enforcementNotes(
  matched: readonly NetworkRule[],
  verdicts: { engine: Partial<Record<EngineTarget, EngineVerdict>>; chromium: DnrVerdict | null },
  opts: ChromiumCompileOptions = {},
): SimNote[] {
  const notes: SimNote[] = [];
  const seen = new Set<string>();
  for (const rule of matched) {
    if (seen.has(rule.raw)) continue;
    seen.add(rule.raw);
    const res = compileDnr([rule], { ...CHROMIUM_LIMITS, ...definedOnly(opts, rule.origin.listId) });
    for (const d of res.diagnostics) {
      if (DIAGNOSTICS[d.code].severity === 'info') continue;
      notes.push({ target: 'chromium-standard', code: d.code, text: describeNote(d), rule: rule.raw });
    }
  }
  const ff = verdicts.engine.firefox;
  const full = verdicts.engine['chromium-full'];
  if (ff && full && ff.action !== full.action) {
    notes.push({
      target: 'chromium-full',
      code: 'differs',
      text: `Chromium Full decides "${full.action}", Firefox decides "${ff.action}" (list sections for one browser only).`,
      rule: full.rule?.raw ?? ff.rule?.raw ?? null,
    });
  }
  const ref = full ?? ff;
  if (ref && verdicts.chromium && coarse(ref.action) !== coarse(verdicts.chromium.action)) {
    notes.push({
      target: 'chromium-standard',
      code: 'differs',
      text: `Chromium Standard decides "${verdicts.chromium.action}", the engine decides "${ref.action}".`,
      rule: ref.rule?.raw ?? null,
    });
  }
  return notes;
}

/** Block and redirect both stop the request; allow and none both let it through. */
function coarse(a: string): 'stop' | 'pass' {
  return a === 'block' || a === 'redirect' ? 'stop' : 'pass';
}

/** Rules that matched in an engine verdict, as parsed rules (for notes). */
export function matchedRules(engine: FilterEngine, req: SimRequest): NetworkRule[] {
  const d = engine.match(
    stripUndefined({ url: req.url, type: req.type, initiator: req.initiator, method: req.method }),
  );
  return [...(d.decidedBy ? [d.decidedBy.rule] : []), ...d.overridden.map((m) => m.rule)];
}

export interface SimulateInput {
  sources: readonly ListSource[];
  request: SimRequest;
  draft?: string | undefined;
  targets?: readonly SimTarget[];
  chromium?: ChromiumCompileOptions;
}

/**
 * Everything at once, from list texts (the CLI). Builds engines and the DNR
 * rules each call: for many requests, build once and use the parts above.
 */
export function simulate(input: SimulateInput): SimulationResult {
  const targets = input.targets ?? ['firefox', 'chromium-full', 'chromium-standard'];
  const engine: SimulationResult['engine'] = {};
  const matched: NetworkRule[] = [];
  let draftInfo: SimulationResult['draft'] = null;
  for (const t of targets) {
    const draft = input.draft === undefined ? undefined : parseDraft(input.draft, t);
    if (draft && draftInfo === null) draftInfo = { rules: draft.rules.length, problems: draft.problems };
    if (t === 'chromium-standard') continue;
    const e = buildEngine(input.sources, t, draft);
    engine[t] = engineVerdict(e, input.request);
    matched.push(...matchedRules(e, input.request));
  }
  let chromium: DnrVerdict | null = null;
  if (targets.includes('chromium-standard')) {
    const draft = input.draft === undefined ? undefined : parseDraft(input.draft, 'chromium-standard');
    chromium = dnrVerdict(compileChromium(input.sources, input.chromium, draft), input.request);
  }
  return {
    request: input.request,
    engine,
    chromium,
    notes: enforcementNotes(matched, { engine, chromium }, input.chromium),
    draft: draftInfo,
    before: null,
  };
}

export * from './user-rules.ts';
