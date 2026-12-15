import type { CapabilityReport, SupportLevel } from '@noad/shared-types';
import { openExtensionPage } from '@noad/browser-adapters';
import { Button, FullName, Panel, StatusDot, Wordmark, levelLabel } from '@noad/ui-components';
import { mount } from './shared/bootstrap.tsx';
import { api, useRpcQuery } from './shared/rpc.ts';

function SiteAccess({ report }: { report: CapabilityReport }) {
  const { allSites, origins } = report.hostAccess;
  const tone = allSites ? 'lime' : origins.length > 0 ? 'amber' : 'cyan';
  const text = allSites
    ? 'All sites'
    : origins.length > 0
      ? `${origins.length} site pattern(s)`
      : 'Not granted';
  return (
    <div className="flex items-center justify-between text-sm" data-testid="site-access">
      <span className="text-muted">Site access</span>
      <span className="text-text flex items-center gap-2">
        <StatusDot tone={tone} />
        {text}
      </span>
    </div>
  );
}

function Summary({ report }: { report: CapabilityReport }) {
  const counts = new Map<SupportLevel, number>();
  for (const e of report.entries) counts.set(e.level, (counts.get(e.level) ?? 0) + 1);
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs" data-testid="capability-summary">
      {[...counts].map(([level, n]) => (
        <li key={level} className="flex justify-between">
          <span className="text-muted">{levelLabel(level)}</span>
          <span className="text-text font-mono">{n}</span>
        </li>
      ))}
    </ul>
  );
}

function Popup() {
  const [caps] = useRpcQuery('capabilities.get');
  return (
    <main className="bg-bg flex w-[360px] flex-col gap-3 p-4">
      <header className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <Wordmark subtitle={caps.status === 'ready' ? `v${caps.data.extensionVersion}` : undefined} />
          <FullName />
        </div>
        {caps.status === 'ready' && (
          <span className="text-muted font-mono text-[11px]">
            {caps.data.browser.name} {caps.data.browser.majorVersion ?? ''}
          </span>
        )}
      </header>

      <Panel title="Protection" accent="amber">
        <div className="flex items-start gap-2" data-testid="protection-status">
          <span className="mt-1.5">
            <StatusDot tone="amber" />
          </span>
          <p className="text-sm">
            <span className="text-amber font-semibold">Filtering is not active yet.</span>{' '}
            <span className="text-muted">
              This build is the foundation release. Network filtering arrives with the filtering engine (Phase
              3).
            </span>
          </p>
        </div>
      </Panel>

      {caps.status === 'error' && (
        <Panel title="Error" accent="crimson">
          <p className="text-crimson text-sm">{caps.message}</p>
        </Panel>
      )}
      {caps.status === 'loading' && <p className="text-muted text-sm">Checking browser capabilities…</p>}
      {caps.status === 'ready' && (
        <Panel title="This browser">
          <div className="flex flex-col gap-3">
            <SiteAccess report={caps.data} />
            <Summary report={caps.data} />
          </div>
        </Panel>
      )}

      <Button
        variant="secondary"
        onClick={() => void openExtensionPage(api, 'onboarding.html').then(() => window.close())}
      >
        Setup &amp; capability report
      </Button>
    </main>
  );
}

void mount(<Popup />);
