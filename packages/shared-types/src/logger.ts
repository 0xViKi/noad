/**
 * The request logger (ARCHITECTURE §8): memory only, a ring buffer in the
 * background, read by the dashboard while it is open.
 */

/** What happened to a request, as far as NoAd can tell. */
export type LogOutcome =
  /** Cancelled by a NoAd rule (or, on Chromium, by the browser for another blocker: see `note`). */
  | 'blocked'
  /** Served one of NoAd's stand-in resources instead. */
  | 'redirected'
  /** An exception rule matched: the request went through. */
  | 'allowed'
  /** No NoAd rule matched (or protection was off or paused for the page). */
  | 'passed';

/**
 * How the rule shown was found.
 * - `observed`: reported by the component that decided (the engine, or Chromium's rule-match event).
 * - `inferred`: worked out afterwards by running the engine on the request; the
 *   browser did not say which rule decided.
 */
export type LogAttribution = 'observed' | 'inferred';

export interface LogRule {
  /** The filter as written in its list, or a description of the DNR rule when no text is available. */
  text: string;
  listId: string;
  /** 1-based line in the list, when known. */
  line: number | null;
  exception: boolean;
}

export interface LogEntry {
  /** Increases by one per request seen. */
  id: number;
  /** Changes (increases) whenever the entry changes; `logger.read` returns entries changed since a revision. */
  rev: number;
  time: number;
  tabId: number;
  /** Hostname of the tab's page, when known. */
  page: string | null;
  url: string;
  /** Resource type as the browser reports it (`script`, `image`, `main_frame`, ...). */
  type: string;
  method: string;
  /** Request host is another site than the page (registrable domains differ). Null: unknown page. */
  thirdParty: boolean | null;
  outcome: LogOutcome;
  rule: LogRule | null;
  attribution: LogAttribution | null;
  /** Extra detail, e.g. the redirect resource, or why no rule is shown. */
  note: string | null;
}

/** Where the logger's view of requests comes from on this browser build. */
export type LoggerSource =
  /** Every request goes through NoAd's engine (Firefox, Chromium Full). */
  | 'engine'
  /** Chromium Standard: observed with webRequest, rules from `onRuleMatchedDebug`. */
  | 'dnr-debug'
  /** Chromium Standard without the optional `webRequest` permission: nothing to show. */
  | 'needs-permission';

export interface LoggerRead {
  entries: LogEntry[];
  /** Pass as `since` next time. */
  rev: number;
  /** Entries were dropped from the ring buffer since `since` (the view should reload). */
  overflowed: boolean;
  capacity: number;
  source: LoggerSource;
  /** NoAd sees no requests on sites it has no access to. */
  allSites: boolean;
}

export const LOG_CSV_COLUMNS = [
  'time',
  'tab',
  'page',
  'outcome',
  'type',
  'method',
  'url',
  'third_party',
  'rule',
  'list',
  'line',
  'attribution',
  'note',
] as const;

/**
 * One CSV cell. Quoted when needed; a cell a spreadsheet would read as a
 * formula (`=`, `+`, `-`, `@`, tab, carriage return) gets a leading `'`, since
 * URLs and rule text come from web pages and lists.
 */
export function csvCell(value: string | number | boolean | null): string {
  let s = value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The entries as CSV (RFC 4180, CRLF line ends, header row). */
export function logEntriesToCsv(entries: readonly LogEntry[]): string {
  const rows = entries.map((e) =>
    [
      new Date(e.time).toISOString(),
      e.tabId,
      e.page,
      e.outcome,
      e.type,
      e.method,
      e.url,
      e.thirdParty,
      e.rule?.text ?? null,
      e.rule?.listId ?? null,
      e.rule?.line ?? null,
      e.attribution,
      e.note,
    ]
      .map(csvCell)
      .join(','),
  );
  return `${[LOG_CSV_COLUMNS.join(','), ...rows].join('\r\n')}\r\n`;
}

/** The entries as JSON, with a header that says what the file is. */
export function logEntriesToJson(entries: readonly LogEntry[], exportedAt: number): string {
  const requests = entries.map(({ rev: _rev, ...e }) => ({ ...e, time: new Date(e.time).toISOString() }));
  return `${JSON.stringify({ format: 'noad-request-log', version: 1, exportedAt: new Date(exportedAt).toISOString(), requests }, null, 2)}\n`;
}
