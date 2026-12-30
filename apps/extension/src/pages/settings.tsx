/**
 * Dashboard Settings: Simple/Advanced dashboard, messages, notifications, and what
 * NoAd keeps on this device. The theme and styles are in Appearance. Every control here changes stored configuration.
 */
import { useEffect, useState } from 'react';
import type { Config, ConfigPatch, NotificationPermission, Tours, UiMode } from '@noad/shared-types';
import { Button, Panel, PowerSwitch } from '@noad/ui-components';
import { RECOMMENDATIONS_HINT } from './recommendations.tsx';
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

export function SettingsPage({
  onConfig,
  onTour,
}: {
  onConfig?: (config: Config) => void;
  /** Starts the dashboard tour again. */
  onTour?: (tours: Tours) => void;
}) {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Firefox shows NoAd's blocked page in private windows too, so its popup never opens by itself.
  const [chromium, setChromium] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  useEffect(() => {
    rpc.call('config.get').then(
      (s) => setConfig(s.config),
      (e: unknown) => setError(errorText(e)),
    );
    rpc.call('notifications.state').then(setPermission, () => setPermission('unsupported'));
    rpc.call('capabilities.get').then(
      (c) => setChromium(c.target !== 'firefox'),
      () => undefined,
    );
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
        !error && <p className="noad-loading text-muted text-sm">Loading…</p>
      ) : (
        <>
          <Panel title="Dashboard">
            <div className="flex flex-col">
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
              {onTour && (
                <Row
                  label="Tours"
                  hint="The dashboard tour starts now. The popup tour shows the next time you open the popup."
                >
                  <Button
                    variant="secondary"
                    disabled={busy}
                    data-testid="tour-again"
                    onClick={() => {
                      const tours = { popup: false, dashboard: false, advanced: false };
                      setError(null);
                      rpc.call('config.update', { tours }).then(
                        (c) => onTour(c.tours),
                        (e: unknown) => setError(errorText(e)),
                      );
                    }}
                  >
                    Show the tour again
                  </Button>
                </Row>
              )}
              <p
                className="text-muted border-line border-t pt-3 text-xs"
                data-testid="settings-appearance-link"
              >
                The theme and the popup and mode picker styles are in{' '}
                <a className="text-accent underline-offset-2 hover:underline" href="#appearance">
                  Appearance
                </a>
                .
              </p>
            </div>
          </Panel>
          <Panel title="Messages">
            <div className="flex flex-col" data-testid="message-settings">
              <Row
                label="Messages in the popup"
                hint="The bell in Simple and Msg. in Advanced: blocked pop-ups, blocked pages and password warnings. They stay until you close the browser. Turning it off deletes them."
              >
                <PowerSwitch
                  on={config.notifications.messages}
                  disabled={busy}
                  size="sm"
                  label="Messages in the popup"
                  onChange={(messages) => save({ notifications: { messages } })}
                />
              </Row>
              {chromium && (
                <Row
                  label="Open the popup by itself"
                  hint="Private windows only: NoAd blocks an address you typed and no page is there to show a notice. Off: the icon shows a red “!” only."
                >
                  <PowerSwitch
                    on={config.notifications.messages && config.notifications.openPopup}
                    disabled={busy || !config.notifications.messages}
                    size="sm"
                    label="Open the popup by itself"
                    onChange={(openPopup) => save({ notifications: { openPopup } })}
                  />
                </Row>
              )}
              <Row
                label="Notice for a blocked pop-up"
                hint="The small notice in the page, with the reason. A blocked page in a private window and a password warning always show theirs."
              >
                <PowerSwitch
                  on={config.notifications.popups}
                  disabled={busy}
                  size="sm"
                  label="Show a notice when a pop-up is blocked"
                  onChange={(popups) => save({ notifications: { popups } })}
                />
              </Row>
              <p className="text-muted border-line border-t pt-3 text-xs">
                The style of the notice (Card or Slim) is in{' '}
                <a className="text-accent underline-offset-2 hover:underline" href="#appearance">
                  Appearance
                </a>
                .
              </p>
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
