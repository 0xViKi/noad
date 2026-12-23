/**
 * Dashboard → Appearance: the theme, the popup style and the mode picker.
 * These change only how NoAd looks, never what it blocks.
 */
import { useEffect, useState } from 'react';
import type { Config, ConfigPatch, ThemePreference } from '@noad/shared-types';
import { Panel } from '@noad/ui-components';
import { setAppearance } from './shared/bootstrap.tsx';
import { LookChoices, Segmented } from './shared/look.tsx';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const THEMES: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function AppearancePage({ onConfig }: { onConfig?: (config: Config) => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rpc.call('config.get').then(
      (s) => setConfig(s.config),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);

  const save = (patch: ConfigPatch) => {
    setBusy(true);
    setError(null);
    rpc
      .call('config.update', patch)
      .then((next) => {
        setConfig(next);
        setAppearance(next.ui);
        onConfig?.(next);
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Appearance</h1>
        <p className="text-muted text-sm">
          How NoAd looks: the theme, the popup style and the mode picker. Changes apply at once.
        </p>
      </header>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      {config === null ? (
        !error && <p className="text-muted text-sm">Loading…</p>
      ) : (
        <>
          <Panel title="Theme">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-muted text-xs">For the popup, dashboard and NoAd's own pages.</span>
              <Segmented
                label="Theme"
                testId="appearance-theme"
                disabled={busy}
                value={config.ui.theme}
                options={THEMES}
                onChange={(theme) => save({ ui: { theme } })}
              />
            </div>
          </Panel>
          <Panel title="Popup">
            <div className="flex flex-col gap-4" data-testid="appearance-look">
              <LookChoices
                modePicker={config.ui.modePicker}
                siteLayout={config.ui.siteLayout}
                onChange={(patch) => save({ ui: patch })}
              />
              <p className="text-muted border-line border-t pt-3 text-xs" data-testid="appearance-size">
                Popup size: the width stays 380 px and the height follows the open tab, up to 600 px (the
                browsers' limit). A taller tab scrolls. The height change is animated, or instant if your
                system asks for reduced motion.
              </p>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
