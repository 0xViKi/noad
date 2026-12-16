/**
 * NoAd's blocked page: shown instead of a page a rule or the denylist
 * blocked. It reads only its own tab's record from the background, so a page
 * that opens this address itself shows nothing to proceed to.
 */
import { useEffect, useState } from 'react';
import type { BlockedInfo } from '@noad/shared-types';
import { Button, Panel, Wordmark } from '@noad/ui-components';
import { openExtensionPage } from '@noad/browser-adapters';
import { CATALOG, listCategory } from '@noad/catalog';
import { mount } from './shared/bootstrap.tsx';
import { ReasonView } from './shared/reason.tsx';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The threat list that blocked the page, if it was one. */
function threatList(info: BlockedInfo | null | undefined): string | null {
  const id = info?.reason?.listId;
  if (!id || listCategory(id) !== 'security') return null;
  return CATALOG.find((e) => e.id === id)?.title ?? id;
}

function Blocked() {
  const [info, setInfo] = useState<BlockedInfo | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rpc.call('blocked.info').then(setInfo, (e: unknown) => setError(errorText(e)));
  }, []);

  return (
    <main className="bg-bg text-text flex min-h-screen items-center justify-center p-6">
      <div className="flex w-full max-w-xl flex-col gap-5">
        <Wordmark />
        <Panel accent="crimson">
          <div className="flex flex-col gap-4">
            <h1 className="font-display text-2xl font-bold tracking-wider uppercase">Page blocked</h1>
            {info === undefined && !error && <p className="text-muted text-sm">Loading…</p>}
            {info === null && (
              <p className="text-muted text-sm" data-testid="blocked-none">
                NoAd has no record of a blocked page in this tab.
              </p>
            )}
            {info && (
              <>
                <p className="text-sm">
                  NoAd blocked{' '}
                  <span className="text-text font-mono font-semibold" data-testid="blocked-host">
                    {info.host}
                  </span>
                  .
                </p>
                <p className="text-muted font-mono text-xs break-all" data-testid="blocked-url">
                  {info.url}
                </p>
                {threatList(info) !== null && (
                  <p
                    className="border-crimson text-crimson border-l-2 pl-3 text-sm"
                    data-testid="blocked-threat"
                  >
                    Security warning: this site is on a malware or phishing list ({threatList(info)}). It may
                    try to steal passwords or install harmful software.
                  </p>
                )}
                {info.reason ? (
                  <ReasonView reason={info.reason} testId="blocked-reason" />
                ) : (
                  <p className="text-muted text-sm">NoAd does not know which rule did it.</p>
                )}
                <p className="text-muted text-xs">
                  Sites like this are often ad, tracking or malware servers. Proceed only if you trust it. The
                  exception lasts until you close this tab; the page’s own requests are still filtered.
                </p>
              </>
            )}
            {error && (
              <p className="text-crimson text-sm" role="alert">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => (history.length > 1 ? history.back() : window.close())}>Go back</Button>
              {info && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  data-testid="blocked-proceed"
                  onClick={() => {
                    setBusy(true);
                    rpc.call('blocked.proceed').then(
                      ({ url }) => location.replace(url),
                      (e: unknown) => {
                        setError(errorText(e));
                        setBusy(false);
                      },
                    );
                  }}
                >
                  Proceed once
                </Button>
              )}
              <Button variant="secondary" onClick={() => void openExtensionPage(api, 'dashboard.html#sites')}>
                Site settings
              </Button>
            </div>
          </div>
        </Panel>
      </div>
    </main>
  );
}

void mount(<Blocked />);
