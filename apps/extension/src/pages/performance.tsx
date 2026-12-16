/**
 * Dashboard Performance: NoAd's own measured cost in this browser session.
 * Where the browser does the work and reports no cost (DNR matching), the
 * page says so instead of showing a number.
 */
import { useCallback, useEffect, useState } from 'react';
import type { PerfReport, RuleBudget, TimingSummary } from '@noad/shared-types';
import { Button, Panel, formatCount } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ms = (n: number) =>
  n < 1 ? `${n.toFixed(3)} ms` : n < 100 ? `${n.toFixed(1)} ms` : `${formatCount(Math.round(n))} ms`;

function Stat({
  label,
  value,
  hint,
  testId,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
  testId?: string;
}) {
  return (
    <div className="bg-surface2 chamfer-sm flex flex-col gap-1 p-3">
      <span className="text-muted text-[11px] tracking-wider uppercase">{label}</span>
      <span className="font-display text-text text-xl font-bold" data-testid={testId}>
        {value}
      </span>
      {hint && <span className="text-muted text-[11px]">{hint}</span>}
    </div>
  );
}

function Timing({
  title,
  t,
  empty,
  explain,
}: {
  title: string;
  t: TimingSummary | null;
  empty: string;
  explain: string;
}) {
  return (
    <Panel title={title}>
      <div className="flex flex-col gap-3">
        <p className="text-muted text-xs">{explain}</p>
        {t === null ? (
          <p className="text-muted text-sm">{empty}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Median" value={ms(t.p50)} />
            <Stat label="95th percentile" value={ms(t.p95)} />
            <Stat label="Slowest" value={ms(t.max)} />
            <Stat label="Samples" value={formatCount(t.samples)} />
          </div>
        )}
      </div>
    </Panel>
  );
}

function Budget({ budget }: { budget: RuleBudget }) {
  const rows = (['dynamic', 'unsafe', 'regex', 'disabledStatic'] as const).map((k) => ({
    k,
    label: {
      dynamic: 'Dynamic rules',
      unsafe: 'Unsafe rules',
      regex: 'Regex rules',
      disabledStatic: 'Disabled static rules',
    }[k],
    used: budget.used[k],
    limit: budget.limits[k],
  }));
  return (
    <table className="w-full text-left text-sm" data-testid="dnr-budget">
      <thead className="text-muted text-xs">
        <tr>
          <th className="py-1 font-normal">Rule kind</th>
          <th className="py-1 text-right font-normal">Used</th>
          <th className="py-1 text-right font-normal">Browser limit</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {rows.map((r) => (
          <tr key={r.k} className="border-line border-t">
            <td className="py-1 font-sans">{r.label}</td>
            <td className="py-1 text-right">{formatCount(r.used)}</td>
            <td className="py-1 text-right">{r.limit === null ? 'not reported' : formatCount(r.limit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PerformancePage() {
  const [perf, setPerf] = useState<PerfReport | null>(null);
  const [budget, setBudget] = useState<RuleBudget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc.call('perf.get').then(setPerf, (e: unknown) => setError(errorText(e)));
    rpc.call('lists.budget').then(setBudget, () => setBudget(null));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Performance</h1>
          <p className="text-muted text-sm">
            NoAd&apos;s own cost, measured in this browser
            {perf?.startedAt ? ` since ${new Date(perf.startedAt).toLocaleTimeString()}` : ''}. Nothing here
            is estimated.
          </p>
        </div>
        <Button variant="secondary" onClick={load}>
          Refresh
        </Button>
      </header>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      {perf && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Start-up"
              value={perf.startupMs === null ? 'Not ready' : ms(perf.startupMs)}
              hint="Background start to filtering ready"
              testId="perf-startup"
            />
            <Stat
              label="Engine build"
              value={
                perf.engine?.lastBuild
                  ? ms(perf.engine.lastBuild.ms)
                  : perf.engine
                    ? 'Not built'
                    : 'Browser engine'
              }
              hint={
                perf.engine?.lastBuild
                  ? `${perf.engine.lastBuild.lists} lists, ${perf.engine.lastBuild.cached} from cache`
                  : perf.engine
                    ? undefined
                    : 'The browser compiles the rules'
              }
              testId="perf-build"
            />
            <Stat
              label="Storage"
              value={
                perf.storageBytes === null
                  ? 'Not reported'
                  : `${formatCount(Math.round(perf.storageBytes / 1024))} KiB`
              }
              hint="Extension local storage"
            />
            <Stat
              label="Memory"
              value="Not available"
              hint="Browsers do not report an extension's memory to it"
            />
          </div>
          <Timing
            title="Request handling"
            t={perf.engine?.requests ?? null}
            explain="Time NoAd's blocking listener takes per request, last 1,024 requests."
            empty={
              perf.engine
                ? 'No requests yet.'
                : 'Not measurable here: the browser matches requests itself (declarativeNetRequest) and does not report the cost.'
            }
          />
          <Timing
            title="Content scripts"
            t={perf.contentScripts}
            explain="Main-thread time NoAd's page script used per frame (cosmetic filtering), in open tabs. Budget: 5 ms per frame."
            empty="No reports yet. Open or reload a page."
          />
        </>
      )}
      {budget && (
        <Panel title="Browser rule budget">
          <div className="flex flex-col gap-3">
            <p className="text-muted text-xs">
              Rules NoAd added to the browser&apos;s rule engine for list updates and site settings.
            </p>
            <Budget budget={budget} />
          </div>
        </Panel>
      )}
    </div>
  );
}
