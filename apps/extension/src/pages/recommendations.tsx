/**
 * Opt-in local list recommendations (Dashboard → Lists). Off by default; when on,
 * NoAd counts consent banners and page languages on this device only.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ListUpdateSummary, RecommendationsView } from '@noad/shared-types';
import { Button, Panel, PowerSwitch } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

export const RECOMMENDATIONS_HINT =
  'NoAd counts, on this device only, how many pages show a cookie-consent banner and which languages pages use. It keeps counts, not addresses. Turning this off deletes the counts.';

export function RecommendationsPanel({
  act,
  busy,
}: {
  act: (run: () => Promise<ListUpdateSummary>) => void;
  busy: boolean;
}) {
  const [view, setView] = useState<RecommendationsView | null>(null);
  const [saving, setSaving] = useState(false);
  const reload = useCallback(() => {
    rpc.call('recommendations.get').then(setView, () => setView(null));
  }, []);
  useEffect(reload, [reload, busy]);

  const setEnabled = (enabled: boolean) => {
    setSaving(true);
    rpc
      .call('config.update', { recommendations: { enabled } })
      .then(() => rpc.call('recommendations.get'))
      .then(setView, () => undefined)
      .finally(() => setSaving(false));
  };

  if (view === null) return null;
  return (
    <Panel title="Recommendations">
      <div className="flex flex-col gap-3" data-testid="recommendations">
        <div className="flex items-start justify-between gap-4">
          <p className="text-muted text-sm">{RECOMMENDATIONS_HINT}</p>
          <PowerSwitch
            on={view.enabled}
            size="sm"
            disabled={saving}
            label="List recommendations"
            onChange={setEnabled}
          />
        </div>
        {view.enabled && (
          <>
            <p className="text-muted text-xs" data-testid="recommendations-counts">
              Counted: {view.pages} pages, {view.consentPages} with a consent banner
              {view.languages.length > 0 &&
                `; languages: ${view.languages
                  .slice(0, 6)
                  .map((l) => `${l.lang} ${l.pages}`)
                  .join(', ')}`}
              .
            </p>
            {view.items.length === 0 ? (
              <p className="text-muted text-sm" data-testid="recommendations-none">
                No suggestions yet. NoAd needs more pages to be sure.
              </p>
            ) : (
              <ul className="flex flex-col gap-2" data-testid="recommendations-list">
                {view.items.map((i) => (
                  <li
                    key={i.id}
                    className="border-line flex items-center justify-between gap-3 border-t pt-2"
                  >
                    <div className="min-w-0">
                      <p className="text-text text-sm font-semibold">{i.title}</p>
                      <p className="text-muted text-xs">
                        {i.reason} Licence {i.license}.{' '}
                        <a className="underline" href={i.homepage} target="_blank" rel="noreferrer">
                          Homepage
                        </a>
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => act(() => rpc.call('lists.addCustom', { title: i.title, url: i.url }))}
                    >
                      Subscribe
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {view.noListFor.length > 0 && (
              <p className="text-muted text-xs">
                NoAd knows no list for these common page languages: {view.noListFor.join(', ')}. You can add
                one by address below.
              </p>
            )}
            <div>
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  setSaving(true);
                  rpc
                    .call('recommendations.clear')
                    .then(setView, () => undefined)
                    .finally(() => setSaving(false));
                }}
              >
                Clear counts
              </Button>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
