/**
 * Dashboard Diagnostics: what this browser lets NoAd do, the state of
 * filtering and lists, problems found in stored settings, and a debug report
 * to copy into a bug report. The report holds no site names, addresses,
 * rules or list titles you added: only versions, counts and error codes.
 */
import { useEffect, useState } from 'react';
import type {
  CapabilityReport,
  ConfigState,
  DevDiagnostics,
  ListsOverview,
  PerfReport,
  ProtectionState,
} from '@noad/shared-types';
import { Button, Panel, StatusDot, formatCount } from '@noad/ui-components';
import { CapabilityList, DnrLimitsTable } from './shared/CapabilityList.tsx';
import { rpc } from './shared/rpc.ts';

interface Parts {
  capabilities: CapabilityReport | null;
  config: ConfigState | null;
  protection: ProtectionState | null;
  lists: ListsOverview | null;
  perf: PerfReport | null;
}

const settle = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

/** The copyable report: versions, capability levels, counts and error codes only. */
export function debugReport(p: Parts): string {
  const c = p.config?.config;
  return JSON.stringify(
    {
      noad: p.capabilities?.extensionVersion ?? null,
      target: p.capabilities?.target ?? null,
      browser: p.capabilities?.browser ?? null,
      generatedAt: new Date().toISOString(),
      capabilities: Object.fromEntries((p.capabilities?.entries ?? []).map((e) => [e.id, e.level])),
      hostAccess: p.capabilities?.hostAccess ?? null,
      dnrLimits: p.capabilities?.dnrLimits ?? null,
      filtering: p.protection
        ? {
            backend: p.protection.backend.kind,
            ready: p.protection.backend.ready,
            rules: p.protection.backend.rules,
            active: p.protection.backend.active.filter((id) => !id.startsWith('custom-')),
            customActive: p.protection.backend.active.filter((id) => id.startsWith('custom-')).length,
            error: p.protection.backend.error,
            siteScope: p.protection.siteScope,
          }
        : null,
      config: c
        ? {
            schemaVersion: c.schemaVersion,
            enabled: c.protection.enabled,
            mode: c.protection.mode,
            pausedSites: c.protection.pausedSites.length,
            siteSettings: c.protection.sites?.length ?? 0,
            customLists: c.lists.custom.length,
            disabledLists: c.lists.disabled,
            autoUpdate: c.lists.autoUpdate,
            ui: c.ui,
            stats: c.stats,
            diagnostics: p.config?.diagnostics.map((d) => d.code) ?? [],
          }
        : null,
      listErrors: (p.lists?.lists ?? [])
        .filter((r) => r.lastError)
        .map((r) => ({ list: r.kind === 'custom' ? 'custom' : r.id, code: r.lastError!.code })),
      perf: p.perf
        ? {
            startupMs: p.perf.startupMs,
            engine: p.perf.engine,
            contentScripts: p.perf.contentScripts,
            storageBytes: p.perf.storageBytes,
          }
        : null,
    },
    null,
    2,
  );
}

export function DiagnosticsPage() {
  const [parts, setParts] = useState<Parts | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([
      settle(rpc.call('capabilities.get')),
      settle(rpc.call('config.get')),
      settle(rpc.call('protection.get')),
      settle(rpc.call('lists.get')),
      settle(rpc.call('perf.get')),
    ]).then(([capabilities, config, protection, lists, perf]) =>
      setParts({ capabilities, config, protection, lists, perf }),
    );
  }, []);

  if (parts === null) return <p className="noad-loading text-muted text-sm">Loading…</p>;
  const report = debugReport(parts);
  const backend = parts.protection?.backend;
  const listErrors = (parts.lists?.lists ?? []).filter((r) => r.lastError);
  const configProblems = parts.config?.diagnostics ?? [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Diagnostics</h1>
        <p className="text-muted text-sm">
          {parts.capabilities
            ? `NoAd ${parts.capabilities.extensionVersion} (${parts.capabilities.target}) on ${parts.capabilities.browser.name} ${parts.capabilities.browser.majorVersion ?? ''}`
            : 'Version information is not available.'}
        </p>
      </header>
      <Panel title="Health">
        <ul className="flex flex-col gap-2 text-sm" data-testid="health">
          <li className="flex items-center gap-2">
            <StatusDot
              tone={!backend ? 'muted' : backend.error ? 'crimson' : backend.ready ? 'lime' : 'amber'}
            />
            <span className="text-text">
              {!backend
                ? 'Filtering state is not available.'
                : backend.error
                  ? `Filtering problem: ${backend.error}`
                  : backend.ready
                    ? `Filtering ready (${backend.kind === 'dnr' ? 'browser rule engine' : 'NoAd engine'}${
                        backend.rules === null ? '' : `, ${formatCount(backend.rules)} rules`
                      })`
                    : 'Filtering is loading.'}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <StatusDot tone={configProblems.length ? 'amber' : 'lime'} />
            <span className="text-text">
              {configProblems.length
                ? configProblems.map((d) => `${d.code}: ${d.message}`).join(' ')
                : 'Stored settings are valid.'}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <StatusDot tone={listErrors.length ? 'amber' : 'lime'} />
            <span className="text-text">
              {listErrors.length
                ? `${listErrors.length} list${listErrors.length === 1 ? '' : 's'} with a problem: ${listErrors
                    .map((r) => `${r.title} (${r.lastError!.message})`)
                    .join('; ')}`
                : 'No list problems.'}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <StatusDot tone="cyan" />
            <span className="text-text">
              Local storage used:{' '}
              {parts.perf?.storageBytes == null
                ? 'the browser does not report it'
                : `${formatCount(Math.round(parts.perf.storageBytes / 1024))} KiB`}
              . Filter lists are kept in IndexedDB as well.
            </span>
          </li>
        </ul>
      </Panel>
      {parts.capabilities && (
        <>
          <Panel title="What this browser allows">
            <CapabilityList report={parts.capabilities} />
          </Panel>
          <Panel title="Browser rule limits">
            <DnrLimitsTable report={parts.capabilities} />
          </Panel>
        </>
      )}
      <DeveloperPanels config={parts.config} />
      <Panel title="Debug report">
        <div className="flex flex-col gap-3">
          <p className="text-muted text-sm">
            For a bug report. It holds versions, capability levels, counts and error codes. It holds no site
            names, addresses, your rules or titles of lists you added. Read it before you share it.
          </p>
          <textarea
            readOnly
            aria-label="Debug report"
            data-testid="debug-report"
            className="bg-surface2 border-line text-text h-64 w-full border p-2 font-mono text-xs"
            value={report}
          />
          <div className="flex items-center gap-3">
            <Button
              onClick={() =>
                void navigator.clipboard.writeText(report).then(
                  () => setCopied('Copied.'),
                  () => setCopied('The browser did not allow copying. Select the text and copy it.'),
                )
              }
            >
              Copy report
            </Button>
            {copied && (
              <span className="text-muted text-xs" role="status">
                {copied}
              </span>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}

/** Developer diagnostics: engine and compile state, the debug log, the stored settings. */
function DeveloperPanels({ config }: { config: ConfigState | null }) {
  const [dev, setDev] = useState<DevDiagnostics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    rpc
      .call('diagnostics.get')
      .then(setDev, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  useEffect(load, []);
  const configJson = config ? JSON.stringify(config.config, null, 2) : '';
  const row = (label: string, value: string) => (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="text-text font-mono text-xs break-all">{value}</dd>
    </>
  );
  return (
    <>
      <Panel title="Engine and compile">
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
        {dev && (
          <dl className="grid grid-cols-[12rem_1fr] gap-x-3 gap-y-1 text-sm" data-testid="dev-engine">
            {row(
              'Backend',
              `${dev.backend.kind === 'dnr' ? 'DNR (browser rule engine)' : 'webRequest (NoAd engine)'} · ${
                dev.backend.ready ? 'ready' : 'not ready'
              }${dev.backend.error ? ` · error: ${dev.backend.error}` : ''}`,
            )}
            {row('Active lists / rulesets', dev.backend.active.join(', ') || 'none')}
            {dev.backend.rules !== null && row('Network rules in the engine', formatCount(dev.backend.rules))}
            {dev.build &&
              row(
                'Last engine build',
                `${Math.round(dev.build.ms)} ms · ${dev.build.lists} lists (${dev.build.cached} from the compiled cache) · ${new Date(dev.build.at).toLocaleString()}`,
              )}
            {dev.dnr &&
              row(
                'Chromium holds',
                `${dev.dnr.enabledRulesets.length} static rulesets · ${dev.dnr.dynamicRules} dynamic rules · ${dev.dnr.sessionRules} session rules`,
              )}
            {dev.dnr && row('Enabled rulesets', dev.dnr.enabledRulesets.join(', ') || 'none')}
            {dev.budget &&
              row(
                'Dynamic rule budget',
                `${dev.budget.used.dynamic} of ${dev.budget.limits.dynamic ?? '?'} used · regex ${dev.budget.used.regex} of ${dev.budget.limits.regex ?? '?'}`,
              )}
            {row('Temporary rules', String(dev.temporaryRules))}
            {row('Settings', `schema v${dev.config.schemaVersion} · ${formatCount(dev.config.bytes)} bytes`)}
          </dl>
        )}
      </Panel>
      <Panel title="Debug log">
        <div className="flex flex-col gap-2">
          <p className="text-muted text-xs">
            Errors and warnings from the background since it started, newest first. Kept in memory only.
          </p>
          {dev && dev.log.length === 0 && (
            <p className="text-muted text-sm">No errors since the background started.</p>
          )}
          {dev && dev.log.length > 0 && (
            <ul className="flex max-h-64 flex-col overflow-y-auto font-mono text-xs" data-testid="dev-log">
              {dev.log.map((e) => (
                <li key={`${e.at}-${e.source}-${e.message}`} className="border-line border-b py-1">
                  <span className="text-muted">{new Date(e.at).toLocaleTimeString()} </span>
                  <span className={e.level === 'error' ? 'text-crimson' : 'text-amber'}>{e.source}</span>{' '}
                  <span className="text-text break-all">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={load}>
              Refresh
            </Button>
            <Button
              variant="secondary"
              disabled={!dev || dev.log.length === 0}
              onClick={() => void rpc.call('diagnostics.clearLog').then(load)}
            >
              Clear log
            </Button>
          </div>
        </div>
      </Panel>
      <Panel title="Settings inspector">
        <details>
          <summary className="text-accent cursor-pointer text-sm">
            Show the stored settings (read only). They name your sites: do not share them.
          </summary>
          <pre
            className="bg-surface2 border-line text-text mt-2 max-h-96 overflow-auto border p-2 font-mono text-xs"
            data-testid="config-inspector"
          >
            {configJson}
          </pre>
        </details>
      </Panel>
    </>
  );
}
