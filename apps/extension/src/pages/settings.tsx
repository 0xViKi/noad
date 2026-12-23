/**
 * Dashboard Settings: appearance, Simple/Advanced dashboard, and what NoAd
 * keeps on this device. Every control here changes stored configuration.
 */
import { useEffect, useState } from 'react';
import type {
  Config,
  ConfigPatch,
  NotificationPermission,
  ThemePreference,
  UiMode,
} from '@noad/shared-types';
import { Button, Panel, PowerSwitch } from '@noad/ui-components';
import { RECOMMENDATIONS_HINT } from './recommendations.tsx';
import { setTheme } from './shared/bootstrap.tsx';
import { LookChoices } from './shared/look.tsx';
import { api, rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const field = 'bg-surface2 border-line text-text border px-2 py-1.5 text-sm';

export const RETENTION_CHOICES = [7, 30, 90, 180, 365] as const;

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="border-line flex items-center justify-between gap-6 border-t py-3 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-0.5">
        <span className="text-text text-sm">{label}</span>
        {hint && <span className="text-muted text-xs">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function SettingsPage({ onConfig }: { onConfig?: (config: Config) => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  useEffect(() => {
    rpc.call('config.get').then(
      (s) => setConfig(s.config),
      (e: unknown) => setError(errorText(e)),
    );
    rpc.call('notifications.state').then(setPermission, () => setPermission('unsupported'));
  }, []);

  // Asked in the click: browsers show the permission prompt only for a user action.
  const allow = () => {
    void api.permissions
      .request({ permissions: ['notifications'] })
      .catch(() => false)
      .then(() => rpc.call('notifications.state'))
      .then(setPermission, () => undefined);
  };

  const save = (patch: ConfigPatch) => {
    setBusy(true);
    setError(null);
    rpc
      .call('config.update', patch)
      .then((next) => {
        setConfig(next);
        setTheme(next.ui.theme);
        onConfig?.(next);
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Settings</h1>
        <p className="text-muted text-sm">Saved on this device. Back them up in Import/Export.</p>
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
          <Panel title="Appearance">
            <div className="flex flex-col">
              <Row label="Theme" hint="For the popup, dashboard and NoAd's own pages.">
                <select
                  aria-label="Theme"
                  className={field}
                  value={config.ui.theme}
                  disabled={busy}
                  onChange={(e) => save({ ui: { theme: e.target.value as ThemePreference } })}
                >
                  <option value="system">Follow the system</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </Row>
              <Row
                label="Dashboard"
                hint="Simple shows the everyday sections. Advanced adds the logger, rules, DNS, profiles, performance and diagnostics."
              >
                <select
                  aria-label="Dashboard sections"
                  className={field}
                  value={config.ui.mode}
                  disabled={busy}
                  onChange={(e) => save({ ui: { mode: e.target.value as UiMode } })}
                >
                  <option value="simple">Simple</option>
                  <option value="advanced">Advanced</option>
                </select>
              </Row>
              <div className="border-line border-t pt-3" data-testid="appearance-look">
                <LookChoices
                  modePicker={config.ui.modePicker}
                  siteLayout={config.ui.siteLayout}
                  onChange={(patch) => save({ ui: patch })}
                />
              </div>
            </div>
          </Panel>
          <Panel title="Notifications">
            <div className="flex flex-col" data-testid="notification-settings">
              <p className="text-muted pb-3 text-xs">
                NoAd never notifies about ordinary blocks. At most one notification of each kind per 10
                minutes. Everything also appears in Activity.
              </p>
              {permission === 'not-granted' && (
                <div className="border-line flex items-center justify-between gap-4 border-t py-3">
                  <span className="text-text text-sm">
                    The browser does not let NoAd show notifications yet.
                  </span>
                  <Button onClick={allow}>Allow notifications</Button>
                </div>
              )}
              {permission === 'unsupported' && (
                <p className="text-muted border-line border-t py-3 text-sm">
                  This browser build cannot show notifications.
                </p>
              )}
              {permission === 'granted' && (
                <p className="text-muted border-line border-t py-3 text-sm">
                  Allowed. You can take this back in the browser&apos;s extension settings.
                </p>
              )}
              <Row label="Security warnings" hint="Risky downloads.">
                <PowerSwitch
                  on={config.notifications.security}
                  disabled={busy}
                  size="sm"
                  label="Notify about security warnings"
                  onChange={(security) => save({ notifications: { security } })}
                />
              </Row>
              <Row label="List problems" hint="Filter-list updates that failed or were held for review.">
                <PowerSwitch
                  on={config.notifications.listFailures}
                  disabled={busy}
                  size="sm"
                  label="Notify about list problems"
                  onChange={(listFailures) => save({ notifications: { listFailures } })}
                />
              </Row>
            </div>
          </Panel>
          <Panel title="Data kept on this device">
            <div className="flex flex-col">
              <Row
                label="Keep statistics for"
                hint="Daily counts and blocked domains. A shorter time deletes older days at once."
              >
                <select
                  aria-label="Keep statistics for"
                  className={field}
                  value={config.stats.retentionDays}
                  disabled={busy}
                  onChange={(e) => save({ stats: { retentionDays: Number(e.target.value) } })}
                >
                  {RETENTION_CHOICES.map((d) => (
                    <option key={d} value={d}>
                      {d} days
                    </option>
                  ))}
                  {!(RETENTION_CHOICES as readonly number[]).includes(config.stats.retentionDays) && (
                    <option value={config.stats.retentionDays}>{config.stats.retentionDays} days</option>
                  )}
                </select>
              </Row>
              <Row
                label="Per-site data for the tracker graph"
                hint="Which domains were blocked on which sites. Turning it off deletes that data."
              >
                <PowerSwitch
                  on={config.stats.perSiteBreakdown}
                  disabled={busy}
                  size="sm"
                  label="Per-site data for the tracker graph"
                  onChange={(perSiteBreakdown) => save({ stats: { perSiteBreakdown } })}
                />
              </Row>
              <Row label="List recommendations" hint={RECOMMENDATIONS_HINT}>
                <PowerSwitch
                  on={config.recommendations.enabled}
                  disabled={busy}
                  size="sm"
                  label="List recommendations"
                  onChange={(enabled) => save({ recommendations: { enabled } })}
                />
              </Row>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
