/**
 * `noad`: the command-line tool. It uses the same packages as the extension
 * (parser, engine, DNR compiler, simulator, importers), so its decisions are
 * the extension's decisions for the same lists.
 */
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import {
  CATALOG,
  DEFAULT_SELECTION,
  GENERATED_LISTS,
  NOAD_LISTS,
  NOAD_LIST_KINDS,
  type NoAdListKind,
  addNoAdEntry,
  engineListIds,
  generatedList,
  isCatalogList,
  lintNoAdList,
  parseNoAdList,
  rulesetIdsForMode,
} from '@noad/catalog';
import { type FilterEngine } from '@noad/filter-engine';
import { applyImportPlan, parseBackup } from '@noad/filter-list-manager';
import { type SourcedDnrRule, compileDnr } from '@noad/rule-compiler';
import { type ListFormat, describeNote, detectFormat, parseList } from '@noad/rule-parser';
import {
  CHROMIUM_LIMITS,
  type ChromiumCompileOptions,
  type Draft,
  type EngineTarget,
  type ListSource,
  buildEngine,
  compileChromium,
  compileOptionsFor,
  dnrVerdict,
  engineVerdict,
  enforcementNotes,
  envFor,
  matchedRules,
  parseDraft,
  parseNetwork,
} from '@noad/simulator';
import {
  type Config,
  DIAGNOSTICS,
  EXPORT_FORMATS,
  EXPORT_PARTS,
  type ExportFormat,
  type ExportPart,
  MODES,
  type NoadBackup,
  type ProtectionMode,
  RESOURCE_TYPES,
  type ResourceType,
  SIM_TARGETS,
  type SimRequest,
  type SimTarget,
  type SimulationResult,
  defaultConfig,
  exportPart,
  fullBackup,
  parseNoadBackup,
} from '@noad/shared-types';
import { migrateConfigData } from '@noad/storage';
import { type Io, UsageError, readInput } from './io.ts';

const CLI_VERSION = '3.5.0';

const HELP = `noad ${CLI_VERSION}: NoAd filter tools (same engine as the extension)

Usage: noad <command> [options]

Commands:
  validate <file...>     Check filter lists; report problems by line.
  inspect <file>         Show what a list holds (format, metadata, rule kinds).
  compile <file...>      Compile lists to Chromium DNR rulesets, with the build's limits.
  test-url <url>         What each NoAd build does with one request, and why.
  test-url --corpus <f>  The same for many requests (JSON lines in, JSON lines out).
  import <file>          Read a NoAd, uBlock Origin or AdGuard backup; report what carries over.
  export <backup>        Write one part of a NoAd backup (lists, rules, allowlist, ...).
  diagnose               Check the bundled lists, the DNR budgets and a build.
  extras add <domain>    Add a domain to one of NoAd's own lists (filters/), with why.
  extras list            Show the entries of NoAd's own lists.
  extras check           Check NoAd's own lists and their bundled copies.
  help                   Show this help.

Common options:
  --json                 Machine-readable output.
  --target <t>           firefox | chromium-full | chromium-standard (default: all, or firefox).

Lists for test-url (default: the lists of the Medium mode, as bundled):
  --mode <m>             light | medium | strong | aggressive.
  --lists <id,id>        Bundled list ids instead of a mode.
  --list <file>          A list file (repeat for more).
  --backup <file>        The lists and My filters of a NoAd backup.
  --lists-dir <dir>      Where the bundled lists are (default: apps/extension/lists).

test-url options:
  --type <t>             Resource type (default: document without --initiator, else script).
  --initiator <url>      The page that made the request.
  --method <m>           HTTP method.
  --rule <text>          A draft rule tested without saving (repeat for more).
  --draft <file>         Draft rules from a file.
  --no-site-access       Chromium Standard without all-sites access: redirect rules do not apply.

compile, validate: --out <dir> (compile)  --regex-verdicts <file>
import options:   --out <file>  (write a NoAd backup)
export options:   --part <p>  --format json|text  --out <file>
diagnose options: --dist <dir>
extras options:   --kind ads|privacy|malware|miners  --why <text>  --filters <dir> (default: filters/)

Exit codes: 0 ok, 1 problems found, 2 usage error.`;

const OPTIONS = {
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  target: { type: 'string' },
  mode: { type: 'string' },
  lists: { type: 'string' },
  list: { type: 'string', multiple: true },
  backup: { type: 'string' },
  'lists-dir': { type: 'string' },
  type: { type: 'string' },
  initiator: { type: 'string' },
  method: { type: 'string' },
  rule: { type: 'string', multiple: true },
  draft: { type: 'string' },
  corpus: { type: 'string' },
  out: { type: 'string' },
  'regex-verdicts': { type: 'string' },
  part: { type: 'string' },
  format: { type: 'string' },
  dist: { type: 'string' },
  'no-site-access': { type: 'boolean' },
  kind: { type: 'string' },
  why: { type: 'string' },
  filters: { type: 'string' },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

/** Runs one command; returns the exit code. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  let values: Values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: [...argv],
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    }));
  } catch (e) {
    io.err(`${e instanceof Error ? e.message : String(e)}\nRun "noad help" for usage.\n`);
    return 2;
  }
  const [command, ...args] = positionals;
  if (values.version) {
    io.out(`${CLI_VERSION}\n`);
    return 0;
  }
  if (values.help || command === undefined || command === 'help') {
    io.out(`${HELP}\n`);
    return 0;
  }
  try {
    switch (command) {
      case 'validate':
        return await validate(io, args, values);
      case 'inspect':
        return await inspect(io, args, values);
      case 'compile':
        return await compile(io, args, values);
      case 'test-url':
        return await testUrl(io, args, values);
      case 'import':
        return await importFile(io, args, values);
      case 'export':
        return await exportFile(io, args, values);
      case 'diagnose':
        return await diagnose(io, values);
      case 'extras':
        return await extras(io, args, values);
      default:
        throw new UsageError(`Unknown command "${command}".`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`noad: ${e.message}\nRun "noad help" for usage.\n`);
      return 2;
    }
    io.err(`noad: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
}

// ------------------------------------------------------------ helpers ----

const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`);

function listIdOf(path: string): string {
  const base = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  return (
    base
      .replace(/\.[a-z0-9]+$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 40) || 'list'
  );
}

function need(args: readonly string[], what: string): string[] {
  if (args.length === 0) throw new UsageError(`Give ${what}.`);
  return [...args];
}

function targetOf(value: string | undefined, fallback: SimTarget): SimTarget {
  if (value === undefined) return fallback;
  const t = value === 'chromium' ? 'chromium-standard' : value;
  if (!(SIM_TARGETS as readonly string[]).includes(t)) {
    throw new UsageError(`Unknown target "${value}" (firefox, chromium-full, chromium-standard).`);
  }
  return t as SimTarget;
}

function modeOf(value: string | undefined): ProtectionMode {
  if (value === undefined) return 'medium';
  if (!(MODES as readonly string[]).includes(value)) throw new UsageError(`Unknown mode "${value}".`);
  return value as ProtectionMode;
}

async function bundledList(io: Io, dir: string | null, id: string): Promise<ListSource> {
  const generated = generatedList(id);
  if (generated) return { id, text: generated.text };
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new UsageError(`"${id}" is not a list id.`);
  if (dir === null) throw new UsageError('The bundled lists were not found: give --lists-dir.');
  return { id, text: await readInput(io, `${dir}/${id}.txt`) };
}

interface ListChoice {
  sources: ListSource[];
  label: string;
}

/** The lists test-url uses: files, ids, a backup's selection, or a mode. */
async function chooseLists(io: Io, values: Values): Promise<ListChoice> {
  const dir = values['lists-dir'] ?? io.listsDir;
  if (values.list && values.list.length > 0) {
    const sources = await Promise.all(
      values.list.map(async (p) => ({ id: listIdOf(p), text: await readInput(io, p) })),
    );
    return { sources, label: `${sources.length} list file(s)` };
  }
  if (values.lists !== undefined) {
    const ids = values.lists
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      sources: await Promise.all(ids.map((id) => bundledList(io, dir, id))),
      label: ids.join(', '),
    };
  }
  if (values.backup !== undefined) {
    const { config, localLists } = await readNoadBackupFile(io, values.backup);
    const enabled = config.lists.custom.filter((c) => c.enabled);
    const ids = engineListIds(config.protection.mode, {
      disabled: config.lists.disabled,
      custom: enabled.map((c) => c.id),
    });
    const sources: ListSource[] = [];
    for (const id of ids) {
      // "My filters" and imported files travel in the backup; My filters keep the user tiers.
      const local = localLists.find((l) => l.id === id);
      if (local) sources.push({ id, text: local.text });
      else if (isCatalogList(id) || generatedList(id)) sources.push(await bundledList(io, dir, id));
      else io.err(`noad: ${id}: a downloaded list; its text is not in the backup (left out).\n`);
    }
    return { sources, label: `backup (${config.protection.mode} mode)` };
  }
  const mode = modeOf(values.mode);
  const ids = engineListIds(mode);
  return {
    sources: await Promise.all(ids.map((id) => bundledList(io, dir, id))),
    label: `${mode} mode`,
  };
}

/** Chromium's verdicts on regex rules (scripts/check-regexes.ts): true, false, or undefined when never checked. */
async function regexLookup(
  io: Io,
  path: string | undefined,
): Promise<((source: string, caseSensitive: boolean) => boolean | undefined) | undefined> {
  const file = path ?? (io.listsDir === null ? null : `${io.listsDir}/regex-verdicts.json`);
  if (file === null || !(await io.exists(file))) {
    if (path !== undefined) throw new UsageError(`Cannot read ${path}.`);
    return undefined;
  }
  const raw = JSON.parse(await readInput(io, file)) as { verdicts?: Record<string, unknown> };
  const verdicts = raw.verdicts ?? {};
  return (source, caseSensitive) => {
    const v = verdicts[`${caseSensitive ? 1 : 0}:${source}`];
    return typeof v === 'boolean' ? v : undefined;
  };
}

async function regexVerdicts(
  io: Io,
  path: string | undefined,
): Promise<ChromiumCompileOptions['regexVerdict'] | undefined> {
  const lookup = await regexLookup(io, path);
  // As the build: a regex Chromium has not checked is left out.
  return lookup && ((source, caseSensitive) => lookup(source, caseSensitive) === true);
}

async function readNoadBackupFile(
  io: Io,
  path: string,
): Promise<{ config: Config; localLists: NoadBackup['localLists']; file: NoadBackup }> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readInput(io, path));
  } catch (e) {
    if (e instanceof UsageError) throw e;
    throw new Error(`${path} is not JSON.`, { cause: e });
  }
  const file = parseNoadBackup(raw);
  if (!file) throw new Error(`${path} is not a NoAd backup, or it is damaged.`);
  const { config } = migrateConfigData(file.config);
  return { config, localLists: file.localLists, file };
}

// ----------------------------------------------------------- validate ----

interface ValidateReport {
  file: string;
  format: ListFormat;
  title: string | null;
  lines: number;
  network: number;
  cosmetic: number;
  dropped: number;
  problems: { line: number; code: string; severity: string; message: string }[];
  /** Rules Chromium Standard cannot enforce, by diagnostic code. */
  chromium: Record<string, number>;
}

async function validate(io: Io, args: string[], values: Values): Promise<number> {
  const target = targetOf(values.target, 'firefox');
  // As the build: a regex Chromium has not checked is left out.
  const verdict = await regexVerdicts(io, values['regex-verdicts']);
  const reports: ValidateReport[] = [];
  for (const file of need(args, 'one or more list files')) {
    const text = await readInput(io, file);
    const parsed = parseList(text, {
      listId: listIdOf(file),
      layer: 'subscription',
      env: envFor(target),
      maxDiagnostics: 10_000,
    });
    const chromium: Record<string, number> = {};
    const compiled = compileDnr(
      parseNetwork({ id: listIdOf(file), text }, 'chromium-standard'),
      compileOptionsFor(listIdOf(file), { regexVerdict: verdict ?? (() => false) }),
    );
    for (const d of compiled.diagnostics) {
      if (DIAGNOSTICS[d.code].severity === 'info') continue;
      chromium[d.code] = (chromium[d.code] ?? 0) + 1;
    }
    reports.push({
      file,
      format: parsed.format,
      title: parsed.metadata.title ?? null,
      lines: parsed.stats.lines,
      network: parsed.network.length,
      cosmetic: parsed.cosmetic.length,
      dropped: parsed.stats.dropped,
      problems: parsed.diagnostics.map((d) => ({
        line: d.line,
        code: d.code,
        severity: DIAGNOSTICS[d.code].severity,
        message: describeNote(d),
      })),
      chromium,
    });
  }
  const errors = reports.reduce((n, r) => n + r.problems.filter((p) => p.severity === 'error').length, 0);
  if (values.json) json(io, { target, files: reports, errors });
  else {
    for (const r of reports) {
      io.out(
        `${r.file}: ${r.format}${r.title ? ` "${r.title}"` : ''}, ${r.lines} lines, ${r.network} network and ${r.cosmetic} cosmetic rules, ${r.dropped} dropped\n`,
      );
      for (const p of r.problems) io.out(`  ${r.file}:${p.line}: ${p.severity} ${p.code} ${p.message}\n`);
      const cs = Object.entries(r.chromium);
      if (cs.length)
        io.out(
          `  Chromium Standard leaves out: ${cs.map(([c, n]) => `${n} × ${c} (${DIAGNOSTICS[c as keyof typeof DIAGNOSTICS].title})`).join('; ')}\n`,
        );
    }
    io.out(errors === 0 ? 'No errors.\n' : `${errors} error(s).\n`);
  }
  return errors === 0 ? 0 : 1;
}

// ------------------------------------------------------------ inspect ----

async function inspect(io: Io, args: string[], values: Values): Promise<number> {
  const [file] = need(args, 'a list file');
  const text = await readInput(io, file!);
  const parsed = parseList(text, {
    listId: listIdOf(file!),
    layer: 'subscription',
    env: envFor('firefox'),
    maxDiagnostics: 0,
  });
  const n = parsed.network;
  const count = (f: (r: (typeof n)[number]) => boolean) => n.filter(f).length;
  const kinds: Record<string, number> = {};
  for (const c of parsed.cosmetic) {
    const k = `${c.exception ? 'exception ' : ''}${c.kind}${c.domains.include.length === 0 ? ' (generic)' : ''}`;
    kinds[k] = (kinds[k] ?? 0) + 1;
  }
  const hosts = new Map<string, number>();
  for (const r of n) {
    const h =
      r.pattern.kind !== 'any' && 'anchor' in r.pattern && r.pattern.anchor === 'hostname'
        ? /^[a-z0-9.-]+/.exec(r.pattern.value)?.[0]
        : undefined;
    if (h) {
      const parts = h.split('.');
      const key = parts.slice(-2).join('.');
      hosts.set(key, (hosts.get(key) ?? 0) + 1);
    }
  }
  const report = {
    file,
    format: detectFormat(text),
    metadata: parsed.metadata,
    stats: parsed.stats,
    includes: parsed.includes,
    network: {
      total: n.length,
      block: count((r) => !r.exception),
      exception: count((r) => r.exception),
      important: count((r) => r.important),
      thirdParty: count((r) => r.party === 'third'),
      redirect: count((r) => r.redirect !== undefined),
      removeparam: count((r) => r.removeparam !== undefined),
      csp: count((r) => r.csp !== undefined),
      regex: count((r) => r.pattern.kind === 'regex'),
      badfilter: count((r) => r.badfilter),
    },
    cosmetic: { total: parsed.cosmetic.length, kinds },
    topDomains: [...hosts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([domain, rules]) => ({ domain, rules })),
  };
  if (values.json) json(io, report);
  else {
    const m = parsed.metadata;
    io.out(`${file}: ${report.format}\n`);
    if (m.title) io.out(`  Title: ${m.title}\n`);
    if (m.homepage) io.out(`  Homepage: ${m.homepage}\n`);
    if (m.license) io.out(`  Licence: ${m.license}\n`);
    if (m.version) io.out(`  Version: ${m.version}\n`);
    if (m.expiresMs) io.out(`  Updates every: ${Math.round(m.expiresMs / 3_600_000)} h\n`);
    io.out(
      `  Lines: ${report.stats.lines} (comments ${report.stats.comments}, dropped ${report.stats.dropped}, skipped by !#if ${report.stats.skipped})\n`,
    );
    io.out(
      `  Network rules: ${Object.entries(report.network)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}\n`,
    );
    io.out(
      `  Cosmetic rules: ${report.cosmetic.total}${
        Object.keys(kinds).length
          ? ` (${Object.entries(kinds)
              .map(([k, v]) => `${k} ${v}`)
              .join(', ')})`
          : ''
      }\n`,
    );
    if (report.includes.length) io.out(`  Includes: ${report.includes.join(', ')}\n`);
    if (report.topDomains.length)
      io.out(`  Most rules for: ${report.topDomains.map((d) => `${d.domain} (${d.rules})`).join(', ')}\n`);
  }
  return 0;
}

// ------------------------------------------------------------ compile ----

async function compile(io: Io, args: string[], values: Values): Promise<number> {
  const files = need(args, 'one or more list files');
  const verdict = await regexVerdicts(io, values['regex-verdicts']);
  const out: {
    id: string;
    rules: number;
    redirects: number;
    regexRules: number;
    notEnforced: number;
    overBudget: boolean;
    diagnostics: Record<string, number>;
  }[] = [];
  for (const file of files) {
    const id = listIdOf(file);
    const network = parseNetwork({ id, text: await readInput(io, file) }, 'chromium-standard');
    const res = compileDnr(network, compileOptionsFor(id, verdict ? { regexVerdict: verdict } : {}));
    const diagnostics: Record<string, number> = {};
    for (const d of res.diagnostics) diagnostics[d.code] = (diagnostics[d.code] ?? 0) + 1;
    if (values.out !== undefined) {
      await io.writeText(`${values.out}/${id}.json`, JSON.stringify(res.rules));
      if (res.redirects.length)
        await io.writeText(`${values.out}/${id}.redirects.json`, JSON.stringify(res.redirects));
    }
    out.push({
      id,
      rules: res.stats.emitted,
      redirects: res.redirects.length,
      regexRules: res.stats.regexRules,
      notEnforced: res.stats.notEnforced,
      overBudget: (diagnostics['NOAD-K004'] ?? 0) > 0,
      diagnostics,
    });
  }
  if (values.json) json(io, { limits: CHROMIUM_LIMITS, regexChecked: verdict !== undefined, rulesets: out });
  else {
    for (const r of out) {
      io.out(
        `${r.id}: ${r.rules} DNR rules (${r.regexRules} regex), ${r.redirects} redirects, ${r.notEnforced} source rules not enforced\n`,
      );
      for (const [code, n] of Object.entries(r.diagnostics))
        io.out(`  ${n} × ${code} ${DIAGNOSTICS[code as keyof typeof DIAGNOSTICS].title}\n`);
    }
    if (verdict === undefined)
      io.out('Regex rules were not checked against Chromium (no regex-verdicts.json).\n');
    if (values.out !== undefined) io.out(`Rulesets written to ${values.out}/.\n`);
  }
  return out.some((r) => r.overBudget) ? 1 : 0;
}

// ----------------------------------------------------------- test-url ----

function requestOf(
  url: string,
  values: { type?: string | undefined; initiator?: string | undefined; method?: string | undefined },
): SimRequest {
  if (!/^(https?|wss?):\/\//i.test(url)) throw new UsageError(`"${url}" is not an http(s) or ws(s) address.`);
  try {
    new URL(url);
  } catch {
    throw new UsageError(`"${url}" is not a valid address.`);
  }
  const type = (values.type ?? (values.initiator ? 'script' : 'document')) as ResourceType;
  if (!(RESOURCE_TYPES as readonly string[]).includes(type)) {
    throw new UsageError(`Unknown type "${values.type}" (${RESOURCE_TYPES.join(', ')}).`);
  }
  const req: SimRequest = { url, type };
  if (values.initiator !== undefined && type !== 'document') req.initiator = values.initiator;
  if (values.method !== undefined) req.method = values.method;
  return req;
}

/** Engines and DNR rules built once, then asked for each request. */
class Simulator {
  readonly #engines = new Map<EngineTarget, FilterEngine>();
  #dnr: SourcedDnrRule[] | null = null;
  readonly targets: readonly SimTarget[];
  readonly #drafts = new Map<SimTarget, Draft>();
  readonly #chromium: ChromiumCompileOptions;
  readonly #redirects: boolean;

  constructor(
    sources: readonly ListSource[],
    targets: readonly SimTarget[],
    draftText: string | null,
    chromium: ChromiumCompileOptions,
    redirects: boolean,
  ) {
    this.targets = targets;
    this.#chromium = chromium;
    this.#redirects = redirects;
    for (const t of targets) {
      const draft = draftText === null ? undefined : parseDraft(draftText, t);
      if (draft) this.#drafts.set(t, draft);
      if (t === 'chromium-standard') {
        this.#dnr = compileChromium(sources, chromium, draft).filter(
          // Without host access Chromium applies no redirect (resources and URL cleaning alike).
          (r) => this.#redirects || r.action.type !== 'redirect',
        );
      } else this.#engines.set(t, buildEngine(sources, t, draft));
    }
  }

  draftInfo(): SimulationResult['draft'] {
    const d = this.#drafts.values().next().value;
    return d ? { rules: d.rules.length, problems: d.problems } : null;
  }

  ask(request: SimRequest): SimulationResult {
    const engine: SimulationResult['engine'] = {};
    const matched = [];
    for (const [t, e] of this.#engines) {
      engine[t] = engineVerdict(e, request);
      matched.push(...matchedRules(e, request));
    }
    const chromium = this.#dnr ? dnrVerdict(this.#dnr, request) : null;
    return {
      request,
      engine,
      chromium,
      notes: enforcementNotes(matched, { engine, chromium }, this.#chromium),
      draft: this.draftInfo(),
      before: null,
    };
  }
}

async function testUrl(io: Io, args: string[], values: Values): Promise<number> {
  const lists = await chooseLists(io, values);
  const targets = values.target === undefined ? SIM_TARGETS : [targetOf(values.target, 'firefox')];
  const drafts: string[] = [];
  if (values.draft !== undefined) drafts.push(await readInput(io, values.draft));
  if (values.rule) drafts.push(values.rule.join('\n'));
  const chromium: ChromiumCompileOptions = {};
  const verdict = await regexVerdicts(io, values['regex-verdicts']);
  if (verdict) chromium.regexVerdict = verdict;
  const sim = new Simulator(
    lists.sources,
    targets,
    drafts.length ? drafts.join('\n') : null,
    chromium,
    values['no-site-access'] !== true,
  );

  if (values.corpus !== undefined) {
    // JSON lines: {"url","type","initiator?","method?"} in, one compact verdict per line out.
    const lines = (await readInput(io, values.corpus)).split(/\r?\n/).filter((l) => l.trim() !== '');
    let bad = 0;
    for (const [i, line] of lines.entries()) {
      let req: SimRequest;
      try {
        const o = JSON.parse(line) as Record<string, unknown>;
        req = requestOf(String(o['url']), {
          type: typeof o['type'] === 'string' ? o['type'] : undefined,
          initiator: typeof o['initiator'] === 'string' ? o['initiator'] : undefined,
          method: typeof o['method'] === 'string' ? o['method'] : undefined,
        });
      } catch (e) {
        bad++;
        io.err(`noad: ${values.corpus}:${i + 1}: ${e instanceof Error ? e.message : String(e)}\n`);
        continue;
      }
      io.out(`${JSON.stringify(compact(sim.ask(req)))}\n`);
    }
    return bad === 0 ? 0 : 1;
  }

  const [url] = need(args, 'an address');
  const result = sim.ask(requestOf(url!, values));
  if (values.json) json(io, { lists: lists.label, ...result });
  else printResult(io, result, lists.label);
  return 0;
}

/** One line per request in corpus mode: the decision and the deciding rule per build. */
function compact(r: SimulationResult): Record<string, unknown> {
  const out: Record<string, unknown> = { url: r.request.url, type: r.request.type };
  if (r.request.initiator) out['initiator'] = r.request.initiator;
  for (const [t, v] of Object.entries(r.engine))
    out[t] = { action: v.action, rule: v.rule?.raw ?? null, list: v.rule?.listId ?? null };
  if (r.chromium) {
    const c = r.chromium.rule;
    out['chromium-standard'] = {
      action: r.chromium.action,
      rule: c?.text ?? null,
      list: c?.rulesetId ?? null,
      id: c?.id ?? null,
      priority: c?.priority ?? null,
    };
  }
  return out;
}

const TARGET_LABEL: Record<SimTarget, string> = {
  firefox: 'Firefox',
  'chromium-full': 'Chromium Full',
  'chromium-standard': 'Chromium Standard',
};

const short = (s: string) => (s.length > 160 ? `${s.slice(0, 150)}… (${s.length} characters)` : s);

function printResult(io: Io, r: SimulationResult, label: string): void {
  const q = r.request;
  io.out(
    `${q.url} (${q.type}${q.initiator ? ` from ${q.initiator}` : ''}${q.method ? `, ${q.method}` : ''}) with ${label}\n`,
  );
  if (r.draft) {
    io.out(
      `Draft rules: ${r.draft.rules}${r.draft.problems.length ? `, ${r.draft.problems.length} problem(s)` : ''}\n`,
    );
    for (const p of r.draft.problems) io.out(`  line ${p.line}: ${p.code} ${p.message}\n`);
  }
  for (const [t, v] of Object.entries(r.engine) as [
    SimTarget,
    NonNullable<SimulationResult['engine']['firefox']>,
  ][]) {
    io.out(`\n${TARGET_LABEL[t]}: ${v.action.toUpperCase()}${v.redirect ? ` → ${v.redirect}` : ''}\n`);
    if (v.rule)
      io.out(`  decided by ${short(v.rule.raw)}  [${v.rule.listId}:${v.rule.line}, ${v.rule.tier}]\n`);
    for (const o of v.overridden.slice(0, 10))
      io.out(`  overrides ${short(o.raw)}  [${o.listId}:${o.line}, ${o.tier}]\n`);
    if (v.overridden.length > 10) io.out(`  … and ${v.overridden.length - 10} more\n`);
    if (v.removeParams.length) io.out(`  removes parameters: ${v.removeParams.join(', ')}\n`);
    if (v.csp.length) io.out(`  adds CSP: ${v.csp.join('; ')}\n`);
  }
  if (r.chromium) {
    const c = r.chromium;
    io.out(`\n${TARGET_LABEL['chromium-standard']}: ${c.action.toUpperCase()} (NoAd's DNR model)\n`);
    if (c.rule)
      io.out(
        `  decided by ${c.rule.text}  [${c.rule.rulesetId} #${c.rule.id}, priority ${c.rule.priority}]\n`,
      );
  }
  if (r.notes.length) {
    io.out('\nNotes:\n');
    for (const n of r.notes)
      io.out(`  ${TARGET_LABEL[n.target]}: ${n.text}${n.rule ? `  (${short(n.rule)})` : ''}\n`);
  }
}

// ------------------------------------------------------ import/export ----

async function importFile(io: Io, args: string[], values: Values): Promise<number> {
  const [file] = need(args, 'a backup file');
  const text = await readInput(io, file!);
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    // Not JSON: parseBackup reports it.
  }
  const noad = parseNoadBackup(raw);
  if (noad) {
    const { config, migratedFrom } = migrateConfigData(noad.config);
    const report = {
      kind: 'noad-backup',
      app: noad.app,
      exportedAt: noad.exportedAt,
      settingsVersion: migratedFrom,
      mode: config.protection.mode,
      customLists: config.lists.custom.map((c) => ({
        id: c.id,
        title: c.title,
        url: c.url,
        enabled: c.enabled,
      })),
      localLists: noad.localLists.map((l) => ({ id: l.id, lines: l.text.split('\n').length })),
      pausedSites: config.protection.pausedSites.length,
      siteSettings: (config.protection.sites ?? []).length,
      profiles: config.profiles.protection.length + config.profiles.site.length,
      missingText: config.lists.custom
        .filter((c) => c.url === null && !noad.localLists.some((l) => l.id === c.id))
        .map((c) => c.title),
    };
    if (values.out !== undefined) {
      await io.writeText(values.out, `${JSON.stringify({ ...noad, config }, null, 2)}\n`);
    }
    if (values.json) json(io, report);
    else {
      io.out(
        `NoAd backup from NoAd ${noad.app || '(unknown version)'}, ${new Date(noad.exportedAt).toISOString()}\n`,
      );
      if (migratedFrom !== config.schemaVersion)
        io.out(`  Settings format ${migratedFrom}, brought to ${config.schemaVersion}.\n`);
      io.out(
        `  Mode: ${config.protection.mode}; custom lists: ${report.customLists.length}; paused sites: ${report.pausedSites}; site settings: ${report.siteSettings}; profiles: ${report.profiles}\n`,
      );
      for (const t of report.missingText) io.out(`  Problem: ${t}: the file has no text for this list.\n`);
      if (values.out !== undefined) io.out(`Wrote ${values.out} (settings in the current format).\n`);
    }
    return report.missingText.length ? 1 : 0;
  }

  const plan = parseBackup(text);
  const applied = applyImportPlan(
    defaultConfig(),
    plan,
    { lists: true, customLists: plan.customLists.map((l) => l.url), userRules: true, pausedSites: true },
    () => io.now(),
  );
  const items = [...plan.items, ...applied.items];
  if (values.out !== undefined) {
    const localLists =
      applied.rulesList && plan.userRules ? [{ id: applied.rulesList.id, text: plan.userRules.text }] : [];
    const backup = fullBackup({
      config: applied.config,
      localLists,
      app: `noad-cli ${CLI_VERSION}`,
      exportedAt: io.now(),
    });
    await io.writeText(values.out, `${JSON.stringify(backup, null, 2)}\n`);
  }
  const counts: Record<string, number> = {};
  for (const i of items) counts[i.status] = (counts[i.status] ?? 0) + 1;
  if (values.json) json(io, { kind: plan.format, plan, items, counts });
  else {
    io.out(
      `${plan.format === 'adguard' ? 'AdGuard' : 'uBlock Origin'} backup${plan.sourceVersion ? ` (version ${plan.sourceVersion})` : ''}\n`,
    );
    io.out(
      `  Mode: ${plan.mode}; catalogue lists: ${plan.catalogLists.length}; lists by address: ${plan.customLists.length}; own rules: ${plan.userRules?.rules ?? 0}; trusted sites: ${plan.pausedSites.length}\n`,
    );
    io.out(
      `  ${Object.entries(counts)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}\n`,
    );
    for (const i of items.filter((x) => x.status !== 'imported'))
      io.out(`  ${i.status}: [${i.area}] ${i.source}: ${i.detail}\n`);
    if (values.out !== undefined)
      io.out(`Wrote ${values.out} (a NoAd backup; restore it in Dashboard → Import/Export).\n`);
  }
  return 0;
}

async function exportFile(io: Io, args: string[], values: Values): Promise<number> {
  const [file] = need(args, 'a NoAd backup file');
  const part = (values.part ?? 'everything') as ExportPart;
  if (!(EXPORT_PARTS as readonly string[]).includes(part)) {
    throw new UsageError(`Unknown part "${values.part}" (${EXPORT_PARTS.join(', ')}).`);
  }
  const format = (values.format ?? EXPORT_FORMATS[part][0]) as ExportFormat;
  if (format !== 'json' && format !== 'text')
    throw new UsageError(`Unknown format "${values.format}" (json, text).`);
  if (!EXPORT_FORMATS[part].includes(format))
    throw new UsageError(`"${part}" can be exported as ${EXPORT_FORMATS[part].join(' or ')} only.`);
  const { config, file: backup } = await readNoadBackupFile(io, file!);
  const out = exportPart(
    { config, localLists: backup.localLists, app: backup.app, exportedAt: backup.exportedAt },
    part,
    format,
  );
  if (values.out !== undefined) {
    await io.writeText(values.out, out.text);
    io.err(`Wrote ${values.out}.\n`);
  } else io.out(out.text);
  return 0;
}

// ----------------------------------------------------------- diagnose ----

interface Check {
  area: string;
  status: 'ok' | 'warning' | 'problem';
  text: string;
}

async function diagnose(io: Io, values: Values): Promise<number> {
  const checks: Check[] = [];
  const add = (area: string, status: Check['status'], text: string) => checks.push({ area, status, text });
  const major = Number(/^v?(\d+)/.exec(io.nodeVersion)?.[1] ?? 0);
  add(
    'node',
    major >= 22 ? 'ok' : 'problem',
    `Node ${io.nodeVersion}${major >= 22 ? '' : ' (NoAd needs 22 or later)'}`,
  );

  const dir = values['lists-dir'] ?? io.listsDir;
  let medium: { ms: number; rules: number; bytes: number } | null = null;
  if (dir === null || !(await io.exists(dir)))
    add('lists', 'problem', 'The bundled lists were not found (give --lists-dir).');
  else {
    let lock: { id: string; fetchedAt: string; sha256: string; lines: number }[] = [];
    try {
      lock = JSON.parse(await readInput(io, `${dir}/lists.lock.json`)) as typeof lock;
    } catch {
      add('lists', 'warning', 'lists.lock.json is missing: list ages are unknown.');
    }
    for (const e of CATALOG) {
      if (!(await io.exists(`${dir}/${e.id}.txt`))) {
        add('lists', 'problem', `${e.id}: the snapshot is missing.`);
        continue;
      }
      const l = lock.find((x) => x.id === e.id);
      if (!l) continue;
      const days = Math.floor((io.now() - Date.parse(l.fetchedAt)) / 86_400_000);
      add(
        'lists',
        days > 30 ? 'warning' : 'ok',
        `${e.id}: ${l.lines} lines, fetched ${days} day(s) ago${days > 30 ? ' (run pnpm lists:update)' : ''}`,
      );
    }
    // Engine build for the default mode, as the extension does it.
    const sources = await Promise.all(engineListIds('medium').map((id) => bundledList(io, dir, id)));
    const t0 = performance.now();
    const engine = buildEngine(sources, 'firefox');
    const ms = Math.round(performance.now() - t0);
    const s = engine.stats();
    medium = { ms, rules: s.rules, bytes: s.bytes };
    add(
      'engine',
      'ok',
      `Medium mode: ${s.rules} network rules in ${s.segments} lists, ${(s.bytes / 1_048_576).toFixed(1)} MB, built in ${ms} ms`,
    );
    // DNR budgets per ruleset and for the default selection.
    const verdict = await regexLookup(io, undefined);
    let unchecked = 0;
    let rejected = 0;
    let enabledRules = 0;
    const enabled = new Set(
      rulesetIdsForMode('medium').filter((id) => !DEFAULT_SELECTION.disabled.includes(id)),
    );
    for (const src of [...CATALOG.map((e) => e.id), ...GENERATED_LISTS.map((g) => g.id)]) {
      const source = await bundledList(io, dir, src).catch(() => null);
      if (!source) continue;
      const res = compileDnr(
        parseNetwork(source, 'chromium-standard'),
        compileOptionsFor(src, {
          regexVerdict: (re, cs) => {
            const v = verdict?.(re, cs);
            if (v === undefined) unchecked++;
            if (v === false) rejected++;
            return v === true;
          },
        }),
      );
      if (enabled.has(src)) enabledRules += res.rules.length;
      if (res.diagnostics.some((d) => d.code === 'NOAD-K004'))
        add('dnr', 'problem', `${src}: over the ${CHROMIUM_LIMITS.maxRules} rule budget of a ruleset.`);
    }
    add(
      'dnr',
      enabledRules > 30_000 ? 'warning' : 'ok',
      `Chromium Standard, Medium mode: ${enabledRules} static rules enabled (Chromium guarantees 30,000 per extension; more is shared)`,
    );
    add(
      'dnr',
      unchecked > 0 ? 'warning' : 'ok',
      unchecked > 0
        ? `${unchecked} regex rule(s) never checked by Chromium (left out; run node scripts/check-regexes.ts)`
        : `Every regex rule was checked by Chromium (${rejected} rejected by RE2 and left out).`,
    );
  }

  const dist = values.dist ?? io.distDir;
  if (dist !== null && (await io.exists(dist))) {
    for (const t of ['chromium', 'firefox', 'chromium-full']) {
      const manifest = `${dist}/${t}/manifest.json`;
      if (!(await io.exists(manifest))) {
        add(
          'build',
          'warning',
          `${t}: not built (pnpm build${t === 'chromium-full' ? ':chromium-full' : ''}).`,
        );
        continue;
      }
      const m = JSON.parse(await readInput(io, manifest)) as {
        version?: string;
        permissions?: string[];
        declarative_net_request?: { rule_resources?: { id: string; path: string }[] };
      };
      const res = m.declarative_net_request?.rule_resources ?? [];
      let missing = 0;
      for (const r of res) if (!(await io.exists(`${dist}/${t}/${r.path}`))) missing++;
      add(
        'build',
        missing ? 'problem' : 'ok',
        `${t}: version ${m.version ?? '?'}, ${m.permissions?.length ?? 0} permissions, ${res.length} rulesets${missing ? `, ${missing} ruleset file(s) missing` : ''}`,
      );
    }
  } else add('build', 'warning', 'No build found (pnpm build), or give --dist.');

  const problems = checks.filter((c) => c.status === 'problem').length;
  if (values.json) json(io, { checks, engine: medium, problems });
  else {
    const mark = { ok: 'ok  ', warning: 'warn', problem: 'FAIL' } as const;
    for (const c of checks) io.out(`${mark[c.status]}  ${c.area.padEnd(7)} ${c.text}\n`);
    io.out(problems ? `${problems} problem(s).\n` : 'No problems.\n');
  }
  return problems ? 1 : 0;
}

// ------------------------------------------------------------- extras ----

/**
 * NoAd's own lists (`filters/noad-*.txt`): add an entry, list the entries,
 * or check the files. `add` also refreshes the extension's bundled copy and
 * its lists.lock.json entry, so a build ships the change.
 */
async function extras(io: Io, args: string[], values: Values): Promise<number> {
  const [sub, ...rest] = args;
  const filtersDir =
    values.filters ??
    (io.listsDir === null ? 'filters' : `${io.listsDir.replace(/\/+$/, '')}/../../../filters`);
  const kinds = values.kind === undefined ? NOAD_LIST_KINDS : [kindOf(values.kind)];
  const read = (k: NoAdListKind) => readInput(io, `${filtersDir}/${NOAD_LISTS[k].file}`);

  if (sub === 'add') {
    const domain = rest[0];
    if (domain === undefined || rest.length > 1)
      throw new UsageError('Usage: noad extras add <domain> --kind <k> --why <text>');
    if (values.kind === undefined)
      throw new UsageError('--kind is required: ads, privacy, malware or miners.');
    if (values.why === undefined)
      throw new UsageError('--why is required: what the domain is and where you saw it.');
    const kind = kindOf(values.kind);
    let next: string;
    try {
      next = addNoAdEntry(kind, await read(kind), { domain, why: values.why }, new Date(io.now()));
    } catch (e) {
      throw new UsageError(e instanceof Error ? e.message : String(e));
    }
    const problems = lintNoAdList(kind, next);
    if (problems.length > 0) {
      io.err(problems.map((p) => `${NOAD_LISTS[kind].file}: ${p}\n`).join(''));
      return 1;
    }
    await io.writeText(`${filtersDir}/${NOAD_LISTS[kind].file}`, next);
    const copied = await updateBundledCopy(io, NOAD_LISTS[kind].id, next);
    const entry = parseNoAdList(next).entries[0]!;
    if (values.json) json(io, { file: NOAD_LISTS[kind].file, entry, bundledCopy: copied });
    else
      io.out(
        `Added ${entry.domain} to ${NOAD_LISTS[kind].file}:\n${entry.rules.map((r) => `  ${r}`).join('\n')}\n` +
          (copied
            ? 'The bundled copy is updated too.\n'
            : 'No bundled copy found (run node scripts/update-lists.ts).\n') +
          'Merge the change to main: every NoAd downloads it within 24 hours.\n',
      );
    return 0;
  }
  if (sub === 'list') {
    const out = [];
    for (const k of kinds)
      out.push({ kind: k, file: NOAD_LISTS[k].file, entries: parseNoAdList(await read(k)).entries });
    if (values.json) json(io, out);
    else
      for (const l of out) {
        io.out(`${l.file} · ${l.entries.length} ${l.entries.length === 1 ? 'domain' : 'domains'}\n`);
        for (const e of l.entries) io.out(`  ${e.domain.padEnd(28)} ${e.why}\n`);
      }
    return 0;
  }
  if (sub === 'check') {
    const problems: string[] = [];
    for (const k of kinds) {
      const text = await read(k);
      problems.push(...lintNoAdList(k, text).map((p) => `${NOAD_LISTS[k].file}: ${p}`));
      if (io.listsDir !== null) {
        const copy = `${io.listsDir}/${NOAD_LISTS[k].id}.txt`;
        if (!(await io.exists(copy)) || (await io.readText(copy)) !== normalize(text))
          problems.push(
            `${NOAD_LISTS[k].file}: the bundled copy differs (run node scripts/update-lists.ts ${NOAD_LISTS[k].id}).`,
          );
      }
    }
    if (values.json) json(io, { ok: problems.length === 0, problems });
    else io.out(problems.length === 0 ? 'NoAd lists: no problems.\n' : `${problems.join('\n')}\n`);
    return problems.length === 0 ? 0 : 1;
  }
  throw new UsageError('Usage: noad extras add|list|check');
}

function kindOf(value: string): NoAdListKind {
  const k = NOAD_LIST_KINDS.find((x) => x === value);
  if (!k) throw new UsageError(`--kind must be one of: ${NOAD_LIST_KINDS.join(', ')}.`);
  return k;
}

const normalize = (text: string) => `${text.replace(/\s+$/, '')}\n`;

/** Writes the bundled snapshot and its lists.lock.json entry; false when there is no lists directory. */
async function updateBundledCopy(io: Io, id: string, text: string): Promise<boolean> {
  if (io.listsDir === null || !(await io.exists(`${io.listsDir}/${id}.txt`))) return false;
  const body = normalize(text);
  await io.writeText(`${io.listsDir}/${id}.txt`, body);
  const lockPath = `${io.listsDir}/lists.lock.json`;
  if (await io.exists(lockPath)) {
    const lock = JSON.parse(await io.readText(lockPath)) as Record<string, unknown>[];
    const next = lock.map((l) =>
      l['id'] === id
        ? {
            ...l,
            sha256: createHash('sha256').update(body).digest('hex'),
            bytes: Buffer.byteLength(body),
            lines: body.split('\n').length - 1,
            fetchedAt: new Date(io.now()).toISOString(),
          }
        : l,
    );
    await io.writeText(lockPath, `${JSON.stringify(next, null, 2)}\n`);
  }
  return true;
}
