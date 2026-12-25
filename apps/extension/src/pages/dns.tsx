/**
 * Dashboard DNS section: what NoAd does about domains, a domain check, the
 * most-blocked domains, hosts lists, and CNAME uncloaking (Firefox).
 *
 * NoAd never changes the system's or the browser's DNS settings. "Blocking a
 * domain" means the extension refuses the browser's requests to it.
 */
import { useEffect, useState } from 'react';
import {
  type CapabilityReport,
  type DnsCheck,
  type DnsVerdict,
  type ListsOverview,
  type ProtectionState,
  type StatsOverview,
  hostnameFromInput,
} from '@noad/shared-types';
import { Button, Panel, PowerSwitch, formatCount } from '@noad/ui-components';
import { ReasonView } from './shared/reason.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Layers() {
  return (
    <Panel title="Where domains can be blocked">
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-text" data-testid="dns-principle">
          NoAd never changes your system&apos;s or your browser&apos;s DNS settings. It blocks domains only
          inside this browser, by refusing the browser&apos;s requests to them.
        </p>
        <ol className="text-muted flex list-decimal flex-col gap-2 pl-5">
          <li>
            <span className="text-text">NoAd (this browser).</span> Hosts lists and domain rules such as{' '}
            <code className="font-mono">||example.com^</code> block a domain and its subdomains. Your site
            settings come first. A blocked page opens NoAd&apos;s blocked page, with the rule and a
            &quot;Proceed once&quot; button. On Firefox, CNAME uncloaking (below) also finds trackers hidden
            behind a subdomain of the site.
          </li>
          <li>
            <span className="text-text">The browser&apos;s secure DNS (DNS over HTTPS).</span> Encrypts the
            browser&apos;s lookups; some providers also block domains. Chrome, Edge, Brave, Opera, Vivaldi:
            Settings → Privacy and security → Use secure DNS. Firefox: Settings → Privacy &amp; Security → DNS
            over HTTPS.
          </li>
          <li>
            <span className="text-text">A filtering DNS service.</span> Set on a device or a router, it blocks
            domains for every app on it. NoAd works with it, and does not see what it blocks.
          </li>
          <li>
            <span className="text-text">The operating system.</span> Its DNS settings and hosts file apply to
            every app. NoAd does not read or change them.
          </li>
        </ol>
      </div>
    </Panel>
  );
}

function Verdict({ label, v, testId }: { label: string; v: DnsVerdict; testId: string }) {
  const text =
    v.outcome === 'blocked' ? 'Blocked' : v.outcome === 'allowed' ? 'Allowed by a rule' : 'Not blocked';
  const tone = v.outcome === 'blocked' ? 'text-crimson' : v.outcome === 'allowed' ? 'text-lime' : 'text-text';
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm">
        <span className="text-muted">{label}: </span>
        <span className={`font-semibold ${tone}`} data-testid={testId}>
          {text}
        </span>
      </p>
      {v.reason && <ReasonView reason={v.reason} />}
    </div>
  );
}

function DomainCheck() {
  const [text, setText] = useState('');
  const [result, setResult] = useState<DnsCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const host = hostnameFromInput(text);
  const invalid = text.trim() !== '' && host === null;
  return (
    <Panel title="Check a domain">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!host) return;
          setBusy(true);
          setError(null);
          rpc
            .call('dns.check', { host })
            .then(setResult, (err: unknown) => setError(errorText(err)))
            .finally(() => setBusy(false));
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Domain</span>
          <input
            className="bg-surface2 border-line text-text border px-2 py-1.5 font-mono"
            value={text}
            placeholder="tracker.example"
            data-testid="dns-input"
            aria-invalid={invalid}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {invalid && <p className="text-crimson text-xs">Not a domain name.</p>}
        <div>
          <Button type="submit" disabled={busy || !host} data-testid="dns-check">
            Check
          </Button>
        </div>
        {error && <p className="text-crimson text-sm">{error}</p>}
        {result && (
          <div className="flex flex-col gap-3" data-testid="dns-result">
            <p className="text-text font-mono text-sm">{result.host}</p>
            {result.paused && (
              <p className="text-amber text-sm" data-testid="dns-paused">
                You paused this site: NoAd does not filter its pages.
              </p>
            )}
            <Verdict label="Opened as a page" v={result.page} testId="dns-page" />
            <Verdict label="Loaded by another site" v={result.thirdParty} testId="dns-third-party" />
            <p className="text-muted text-xs">
              {result.method === 'engine'
                ? 'Checked with the NoAd engine, against the lists in use now.'
                : 'Checked against the browser rules for whole domains. Rules on paths or on the page that makes the request are not part of this check.'}
            </p>
          </div>
        )}
      </form>
    </Panel>
  );
}

function TopBlocked({ overview }: { overview: StatsOverview }) {
  return (
    <Panel title={`Most-blocked domains · ${overview.retentionDays} days`}>
      {overview.topDomains.length === 0 ? (
        <p className="text-muted text-sm">Nothing blocked yet.</p>
      ) : (
        <ul className="flex flex-col" data-testid="dns-top">
          {overview.topDomains.map((d) => (
            <li
              key={d.domain}
              className="border-line flex justify-between gap-3 border-t py-1 text-sm first:border-t-0"
            >
              <span className="text-text truncate font-mono">{d.domain}</span>
              <span className="text-muted tabular-nums">{formatCount(d.count)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function HostsLists({ lists }: { lists: ListsOverview }) {
  const hosts = lists.lists.filter((l) => l.category === 'hosts');
  return (
    <Panel title="Hosts lists">
      <div className="flex flex-col gap-2 text-sm">
        <p className="text-muted">
          Hosts lists name domains to block. NoAd reads them as domain rules. Turn them on or off in Filter
          lists; you can also add your own hosts file there.
        </p>
        {hosts.length > 0 && (
          <ul className="flex flex-col" data-testid="dns-hosts-lists">
            {hosts.map((l) => (
              <li
                key={l.id}
                className="border-line flex justify-between gap-3 border-t py-1 first:border-t-0"
              >
                <span className="text-text">{l.title}</span>
                <span className={l.inUse ? 'text-lime' : 'text-muted'}>
                  {l.inUse ? 'In use' : l.enabled ? 'Not used by this mode' : 'Off'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <a href="#lists" className="text-accent text-xs underline-offset-2 hover:underline">
          Open Filter lists
        </a>
      </div>
    </Panel>
  );
}

function Uncloak({
  state,
  caps,
  onChange,
}: {
  state: ProtectionState;
  caps: CapabilityReport;
  onChange: (s: ProtectionState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entry = caps.entries.find((e) => e.id === 'dns.resolve');
  const available = entry?.level === 'full';
  const on = state.settings.cnameUncloak === true;
  return (
    <Panel title="CNAME uncloaking">
      <div className="flex flex-col gap-3 text-sm">
        {available ? (
          <>
            <div className="flex items-center justify-between gap-4">
              <p className="text-text">Look up the real name of each domain no rule blocks.</p>
              <PowerSwitch
                on={on}
                size="sm"
                disabled={busy}
                label={on ? 'Turn CNAME uncloaking off' : 'Turn CNAME uncloaking on'}
                onChange={(cnameUncloak) => {
                  setBusy(true);
                  setError(null);
                  rpc
                    .call('protection.update', { cnameUncloak })
                    .then(onChange, (e: unknown) => setError(errorText(e)))
                    .finally(() => setBusy(false));
                }}
              />
            </div>
            <p className="text-muted text-xs" data-testid="dns-cname-note">
              Off by default. Firefox makes a DNS lookup for each new domain (it keeps answers for 10
              minutes). This can delay the first request to a domain. A name on the same site as the domain is
              ignored. The logger shows each block as &quot;CNAME: a → b&quot;.
            </p>
          </>
        ) : (
          <p className="text-muted" data-testid="dns-cname-note">
            Not available in this browser: {entry?.detail ?? 'the browser has no DNS API for extensions.'}{' '}
            Only Firefox lets an extension look up a domain&apos;s real name.
          </p>
        )}
        {error && <p className="text-crimson">{error}</p>}
      </div>
    </Panel>
  );
}

interface Data {
  state: ProtectionState;
  caps: CapabilityReport;
  stats: StatsOverview;
  lists: ListsOverview;
}

export function DnsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([
      rpc.call('protection.get'),
      rpc.call('capabilities.get'),
      rpc.call('stats.overview'),
      rpc.call('lists.get'),
    ]).then(
      ([state, caps, stats, lists]) => setData({ state, caps, stats, lists }),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);
  if (error) return <p className="text-crimson text-sm">{error}</p>;
  if (!data) return <p className="noad-loading text-muted text-sm">Loading…</p>;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">DNS</h1>
      <Layers />
      <DomainCheck />
      <Uncloak state={data.state} caps={data.caps} onChange={(state) => setData({ ...data, state })} />
      <div className="grid gap-6 md:grid-cols-2">
        <TopBlocked overview={data.stats} />
        <HostsLists lists={data.lists} />
      </div>
    </div>
  );
}
