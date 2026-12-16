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

  if (parts === null) return <p className="text-muted text-sm">Loading…</p>;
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
