/**
 * Site security report (popup card, Dashboard → Security), address check and
 * download checks. Every warning shows its confidence; every score shows its
 * breakdown (docs/PRIVACY_SCORE.md).
 */
import { useEffect, useState } from 'react';
import type {
  AddressCheck,
  Confidence,
  DownloadsView,
  Finding,
  PrivacyScore,
  SiteSecurity,
  TlsInfo,
} from '@noad/shared-types';
import { Button, Panel } from '@noad/ui-components';
import { requestAllSitesAccess } from '@noad/browser-adapters';
import { auditExtensions, type ExtensionAudit, type ExtensionFacts } from '@noad/security-engine';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: 'text-crimson',
  medium: 'text-amber',
  low: 'text-muted',
};
const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Information',
};

export function gradeClass(grade: PrivacyScore['grade']): string {
  return grade === 'A' || grade === 'B' ? 'text-lime' : grade === 'C' ? 'text-amber' : 'text-crimson';
}

export function ScoreBadge({ score }: { score: PrivacyScore }) {
  return (
    <span className="flex items-baseline gap-1" data-testid="privacy-score">
      <span className={`font-display text-2xl font-bold ${gradeClass(score.grade)}`}>{score.grade}</span>
      <span className="text-muted text-xs">{score.score}/100</span>
    </span>
  );
}

export function FindingList({ findings, testId }: { findings: readonly Finding[]; testId?: string }) {
  if (findings.length === 0) return <p className="text-lime text-sm">No security warning.</p>;
  return (
    <ul className="flex flex-col gap-2" data-testid={testId}>
      {findings.map((f, i) => (
        <li key={`${f.code}-${i}`} className="text-sm" data-code={f.code} data-confidence={f.confidence}>
          <span className={`${CONFIDENCE_CLASS[f.confidence]} mr-2 text-xs font-semibold uppercase`}>
            {CONFIDENCE_LABEL[f.confidence]}
          </span>
          <span className="text-text">{f.message}</span>
        </li>
      ))}
    </ul>
  );
}

function ScoreBreakdown({ score }: { score: PrivacyScore }) {
  return (
    <div className="flex flex-col gap-2" data-testid="score-breakdown">
      <table className="w-full text-left text-sm">
        <thead className="text-muted text-xs">
          <tr>
            <th className="py-1 font-normal">Item</th>
            <th className="py-1 font-normal">Why</th>
            <th className="py-1 text-right font-normal">Points</th>
          </tr>
        </thead>
        <tbody>
          {score.items.map((i) => (
            <tr key={i.id} className="border-line border-t" data-item={i.id}>
              <td className="py-1 pr-3 align-top whitespace-nowrap">{i.label}</td>
              <td className="text-muted py-1 pr-3 align-top">{i.detail}</td>
              <td
                className={`py-1 text-right align-top font-mono ${i.points > 0 ? 'text-amber' : 'text-muted'}`}
              >
                {i.points > 0 ? `−${i.points}` : '0'}
                <span className="text-muted">/{i.max}</span>
              </td>
            </tr>
          ))}
          <tr className="border-line border-t font-semibold">
            <td className="py-1">Score</td>
            <td className="text-muted py-1 text-xs font-normal">100 minus the points above</td>
            <td className="py-1 text-right font-mono">{score.score}</td>
          </tr>
        </tbody>
      </table>
      {score.notMeasured.length > 0 && (
        <div className="text-muted text-xs" data-testid="score-not-measured">
          <p>Not measured, so not counted:</p>
          <ul className="list-disc pl-5">
            {score.notMeasured.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-muted text-xs">
        The score describes what this page did while you visited it. It is not a safety guarantee. Method:
        NoAd&apos;s documentation, &quot;Privacy score&quot;.
      </p>
    </div>
  );
}

function TlsDetails({ tls, supported, https }: { tls: TlsInfo | null; supported: boolean; https: boolean }) {
  if (!https) return <p className="text-crimson text-sm">Unencrypted connection (HTTP).</p>;
  if (!supported)
    return (
      <p className="text-muted text-sm">
        Encrypted (HTTPS). This browser does not give extensions the certificate details; click the padlock in
        the address bar to see them.
      </p>
    );
  if (!tls)
    return <p className="text-muted text-sm">Encrypted (HTTPS). Reload the page to read its details.</p>;
  const rows: [string, string][] = [
    ['State', tls.state],
    ['Protocol', tls.protocol ?? 'unknown'],
    ['Cipher', tls.cipher ?? 'unknown'],
    ['Certificate for', tls.subject ?? 'unknown'],
    ['Issued by', tls.issuer ?? 'unknown'],
    ['Valid until', tls.validUntil === null ? 'unknown' : new Date(tls.validUntil).toLocaleDateString()],
    ['HSTS', tls.hsts ? 'yes' : 'no'],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="tls-details">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className={k === 'State' && v !== 'secure' ? 'text-amber' : 'text-text'}>{v}</dd>
        </div>
      ))}
      {tls.error && <dd className="text-crimson col-span-2">{tls.error}</dd>}
    </dl>
  );
}

export function SiteReport({ tabId }: { tabId: number }) {
  const [site, setSite] = useState<SiteSecurity | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    rpc.call('security.site', { tabId }).then(setSite, (e: unknown) => setError(errorText(e)));
  }, [tabId]);
  if (error) return <p className="text-crimson text-sm">{error}</p>;
  if (site === undefined) return <p className="noad-loading text-muted text-sm">Loading…</p>;
  if (site === null)
    return <p className="text-muted text-sm">That tab is closed, or it does not show a web page.</p>;
  const granted = site.page?.permissions.filter((p) => p.state === 'granted') ?? [];
  return (
    <div className="flex flex-col gap-4" data-testid="site-report">
      <Panel title="Site">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <p className="text-text font-semibold break-all" data-testid="site-host">
              {site.unicodeHost}
            </p>
            {site.unicodeHost !== site.host && (
              <p className="text-muted text-xs break-all">Real address: {site.host}</p>
            )}
            <p className="text-muted text-xs">
              Site: {site.registrable}
              {site.ownedBy && <> · Owned by {site.ownedBy}</>}
            </p>
          </div>
          <ScoreBadge score={site.score} />
        </div>
      </Panel>
      <Panel title="Warnings">
        <FindingList findings={site.findings} testId="site-findings" />
      </Panel>
      <Panel title="Privacy score">
        <ScoreBreakdown score={site.score} />
      </Panel>
      <Panel title="Connection">
        <TlsDetails tls={site.tls} supported={site.tlsSupported} https={site.https} />
      </Panel>
      <Panel title="Page">
        {site.page === null ? (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-muted">
              No page facts: NoAd has no access to this site, or the page has not finished loading.
            </p>
            <div>
              <Button variant="secondary" onClick={() => void requestAllSitesAccess(api)}>
                Allow access to all sites
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-sm" data-testid="site-page">
            <p>
              Blocked here: {site.blocked.ads} ads, {site.blocked.trackers} trackers, {site.blocked.threats}{' '}
              threats, {site.blocked.other} other.
            </p>
            <p>Password forms: {site.page.passwordForms}</p>
            <div>
              <p>Content from {site.page.thirdPartySites.length} other sites (loaded, not blocked):</p>
              {site.page.thirdPartySites.length > 0 && (
                <ul
                  className="text-muted mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs"
                  data-testid="third-parties"
                >
                  {site.page.thirdPartySites.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              )}
            </div>
            <div data-testid="site-permissions">
              <p>
                Site permissions you gave:{' '}
                {granted.length === 0 ? 'none' : granted.map((p) => p.name).join(', ')}
              </p>
              <p className="text-muted text-xs">
                To take a permission back, click the icon left of the address bar. Checked:{' '}
                {site.page.permissions.map((p) => `${p.name} (${p.state})`).join(', ')}.
              </p>
            </div>
          </div>
        )}
      </Panel>
      <Panel title="Redirects">
        {site.redirects === null ? (
          <p className="text-muted text-sm">
            Not recorded. NoAd sees redirects only with its access to the site
            {__NOAD_TARGET__ === 'chromium' ? ' and the request-logger permission' : ''}.
          </p>
        ) : site.redirects.hops === 0 ? (
          <p className="text-muted text-sm">The page opened directly, with no redirect.</p>
        ) : (
          <ol
            className="flex list-decimal flex-col gap-1 pl-5 font-mono text-xs break-all"
            data-testid="redirect-chain"
          >
            {site.redirects.chain.map((u, i) => (
              <li key={`${i}-${u}`}>{u}</li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

function AddressChecker() {
  const [text, setText] = useState('');
  const [result, setResult] = useState<AddressCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel title="Check an address">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          rpc.call('security.check', { url: text }).then(setResult, (err: unknown) => {
            setResult(null);
            setError(errorText(err));
          });
        }}
      >
        <p className="text-muted text-xs">
          Paste a link before you open it. NoAd checks the name for look-alike letters, brand names and typos.
          Nothing leaves your computer.
        </p>
        <div className="flex gap-2">
          <input
            className="border-line bg-surface2 text-text min-w-0 flex-1 border px-2 py-1 font-mono text-sm"
            value={text}
            maxLength={2048}
            placeholder="https://example.com/login"
            aria-label="Address to check"
            data-testid="check-address-input"
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" disabled={text.trim() === ''} data-testid="check-address">
            Check
          </Button>
        </div>
        {error && (
          <p className="text-crimson text-sm" role="alert">
            {error}
          </p>
        )}
        {result && (
          <div className="flex flex-col gap-2" data-testid="check-result">
            <p className="text-sm">
              <span className="text-text font-semibold break-all">{result.unicodeHost}</span>
              {result.unicodeHost !== result.host && <span className="text-muted"> ({result.host})</span>}
              {result.ownedBy && <span className="text-lime"> · owned by {result.ownedBy}</span>}
            </p>
            <FindingList findings={result.findings} />
          </div>
        )}
      </form>
    </Panel>
  );
}

function Downloads() {
  const [view, setView] = useState<DownloadsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const load = () => rpc.call('security.downloads').then(setView, (e: unknown) => setError(errorText(e)));
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Panel title="Download checks">
      <div className="flex flex-col gap-3 text-sm" data-testid="downloads">
        <p className="text-muted text-xs">
          NoAd checks the name, type and source of each file you download: programs, double extensions (
          <code className="font-mono">invoice.pdf.exe</code>), hidden characters, type mismatches, HTTP
          sources and hosts on malware lists. It does not scan file contents. The list stays in memory until
          the browser restarts.
        </p>
        {view?.permission === 'unsupported' && (
          <p className="text-muted">This build has no download checks.</p>
        )}
        {view?.permission === 'not-granted' && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-text">NoAd needs your permission to see downloads.</p>
            <Button
              data-testid="downloads-permission"
              onClick={() => {
                // Must run in the click: the browser shows its permission prompt.
                void api.permissions.request({ permissions: ['downloads'] }).then(
                  () => rpc.call('security.downloads').then(setView),
                  (e: unknown) => setError(errorText(e)),
                );
              }}
            >
              Allow
            </Button>
          </div>
        )}
        {view?.permission === 'granted' && view.items.length === 0 && (
          <p className="text-muted">No download since the browser started.</p>
        )}
        {view?.items.map((d) => (
          <div key={d.id} className="border-line border-t pt-2" data-testid="download-item">
            <p className="text-text font-mono text-xs break-all">{d.filename}</p>
            <p className="text-muted mb-1 text-xs break-all">
              {new Date(d.time).toLocaleTimeString()} · {d.url}
            </p>
            <FindingList findings={d.findings} />
          </div>
        ))}
        {error && (
          <p className="text-crimson" role="alert">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}

/** The `management` API, present only once the optional permission is granted. */
interface Management {
  getAll(): Promise<(ExtensionFacts & { mayDisable?: boolean })[]>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  uninstall(id: string, options: { showConfirmDialog: boolean }): Promise<void>;
}
const management = () => (api as unknown as { management?: Management }).management;
const MANAGEMENT = { permissions: ['management'] };

/** Extension audit (S3): what the other installed extensions may do, and where they came from. */
function ExtensionsAudit() {
  const [granted, setGranted] = useState<boolean | null>(null);
  const [items, setItems] = useState<(ExtensionAudit & { mayDisable: boolean })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    const m = management();
    if (!m) return;
    m.getAll().then(
      (all) => {
        const may = new Map(all.map((e) => [e.id, e.mayDisable !== false]));
        setItems(
          auditExtensions(all, api.runtime.id).map((a) => ({ ...a, mayDisable: may.get(a.id) ?? false })),
        );
      },
      (e: unknown) => setError(errorText(e)),
    );
  };
  useEffect(() => {
    void api.permissions.contains(MANAGEMENT).then((g) => {
      setGranted(g);
      if (g) load();
    });
  }, []);
  const act = (p: Promise<void> | undefined) =>
    void (p ?? Promise.resolve()).then(load, (e: unknown) => setError(errorText(e)));
  return (
    <Panel title="Your extensions">
      <div className="flex flex-col gap-2 text-sm" data-testid="extensions-audit">
        <p className="text-muted">
          Shows what your other extensions may do and where they came from. NoAd does not read their code, so
          this shows power and origin, not proof of harm. It needs the &quot;management&quot; permission,
          which you can remove again in the browser&apos;s extension details; NoAd uses it only on this page,
          when you open it.
        </p>
        {granted === false && (
          <Button
            data-testid="extensions-allow"
            onClick={() =>
              void api.permissions.request(MANAGEMENT).then(
                (g) => {
                  setGranted(g);
                  if (g) load();
                },
                (e: unknown) => setError(errorText(e)),
              )
            }
          >
            Allow and check my extensions
          </Button>
        )}
        {error !== null && <p className="text-crimson">{error}</p>}
        {items?.length === 0 && <p className="text-muted">No other extensions are installed.</p>}
        {items !== null && items.length > 0 && (
          <ul className="flex flex-col gap-2">
            {items.map((a) => (
              <li key={a.id} className="border-line rounded border p-2" data-testid="extension-item">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-text font-semibold">{a.name}</span>
                  <span className="text-muted text-xs">{a.enabled ? 'On' : 'Off'}</span>
                  <span className={`text-xs ${a.level ? CONFIDENCE_CLASS[a.level] : 'text-lime'}`}>
                    {a.level === null
                      ? 'Nothing notable'
                      : a.level === 'low'
                        ? 'Some access'
                        : `${a.level === 'high' ? 'High' : 'Medium'} risk`}
                  </span>
                  <span className="ml-auto flex gap-2">
                    {a.enabled && a.mayDisable && (
                      <Button onClick={() => act(management()?.setEnabled(a.id, false))}>Turn off</Button>
                    )}
                    {!a.enabled && (
                      <Button onClick={() => act(management()?.setEnabled(a.id, true))}>Turn on</Button>
                    )}
                    {a.mayDisable && (
                      <Button onClick={() => act(management()?.uninstall(a.id, { showConfirmDialog: true }))}>
                        Remove…
                      </Button>
                    )}
                  </span>
                </div>
                {a.risks.length > 0 && (
                  <ul className="text-muted mt-1 list-disc pl-5 text-xs">
                    {a.risks.map((r) => (
                      <li key={r.code}>
                        <span className={CONFIDENCE_CLASS[r.confidence]}>
                          {CONFIDENCE_LABEL[r.confidence]}:
                        </span>{' '}
                        {r.message}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

/** The tab the popup asked for (`dashboard.html?tab=7#security`). */
function tabFromQuery(): number | null {
  const raw = new URLSearchParams(window.location.search).get('tab');
  const n = raw === null ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function SecurityPage() {
  const tabId = tabFromQuery();
  return (
    <div className="flex flex-col gap-4" data-testid="security-page">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Security</h1>
        <p className="text-muted text-sm">
          Threat lists, suspicious downloads and a security report per site.
        </p>
      </header>
      {tabId === null ? (
        <Panel title="Site report">
          <p className="text-muted text-sm">
            Open the NoAd popup on a page and choose &quot;Security details&quot; to see its report here.
          </p>
        </Panel>
      ) : (
        <SiteReport tabId={tabId} />
      )}
      <AddressChecker />
      <Downloads />
      <ExtensionsAudit />
    </div>
  );
}
