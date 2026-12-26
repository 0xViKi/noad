/**
 * First setup, in five steps: Protection, Permissions, Appearance, Popup and
 * Ready. Everything is saved at once, so the user can leave at any step, and
 * opening it again (Dashboard → Setup & capabilities) shows what is in force.
 * The browser capability report is on the last step.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Config, ConfigPatch, ProtectionMode } from '@noad/shared-types';
import { BRAND, HAGEZI_PRO_LIST_ID, MODES } from '@noad/shared-types';
import {
  BrandFooter,
  Button,
  MODE_INFO,
  Panel,
  PowerSwitch,
  StatusDot,
  ReleaseName,
  Wordmark,
  cx,
} from '@noad/ui-components';
import {
  cap,
  ColourRows,
  DashboardRows,
  MotionRows,
  NOTICE_TEXT,
  PopupRows,
  ReaderRows,
  Row,
  SHAPE_TEXT,
  StyleRows,
} from './shared/appearance-rows.tsx';
import { mount, setAppearance } from './shared/bootstrap.tsx';
import { CapabilityList, DnrLimitsTable } from './shared/CapabilityList.tsx';
import { ChoiceCards, Segmented, THEME_TEXT } from './shared/look.tsx';
import { PopupPreview } from './shared/popup-preview.tsx';
import { LivePreviews } from './shared/previews.tsx';
import { api, rpc } from './shared/rpc.ts';
import {
  type PermissionId,
  type SetupPermissions,
  askPermission,
  userScriptsHere,
  useSetupPermissions,
} from './shared/setup-permissions.ts';
import {
  PRESETS,
  type PresetId,
  type SetupValues,
  presetOf,
  setupChanges,
  setupValues,
} from './shared/setup-presets.ts';

const STEPS = ['Protection', 'Permissions', 'Appearance', 'Popup', 'Ready'] as const;
const LAST = STEPS.length - 1;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const linkCls = 'text-accent underline underline-offset-2 disabled:opacity-50';

const PRESET_TEXT: { value: PresetId; label: string; hint: string }[] = [
  {
    value: 'recommended',
    label: 'Recommended',
    hint: 'Blocks ads, trackers and scam sites. Sites work as usual.',
  },
  {
    value: 'maximum',
    label: 'Maximum',
    hint: 'Adds cookie notices, annoyances and all guards. Some sites can need a pause.',
  },
  { value: 'custom', label: 'My choice', hint: 'Set each line yourself.' },
];

function StepTitle({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="font-display text-text text-2xl font-bold tracking-wide">{title}</h1>
      <p className="text-muted text-sm">{children}</p>
    </header>
  );
}

function ProtectionStep({
  values,
  busy,
  onChange,
}: {
  values: SetupValues;
  busy: boolean;
  onChange: (patch: Partial<SetupValues>) => void;
}) {
  // "My choice" changes nothing by itself; the lines below do.
  const [mine, setMine] = useState(false);
  const preset = mine ? 'custom' : presetOf(values);
  const sw = (key: 'hagezi' | 'guards' | 'fingerprint' | 'https' | 'notifications', label: string) => (
    <PowerSwitch
      size="sm"
      on={values[key]}
      disabled={busy}
      label={label}
      onChange={(on) => onChange({ [key]: on })}
    />
  );
  return (
    <>
      <StepTitle title="Choose your protection">
        One choice sets every line. You can still change each line.
      </StepTitle>
      <ChoiceCards
        label="Protection"
        testId="setup-preset"
        disabled={busy}
        value={preset}
        options={PRESET_TEXT}
        onChange={(id) => {
          setMine(id === 'custom');
          if (id !== 'custom') onChange(PRESETS[id]);
        }}
      />
      <div className="flex flex-col gap-3" data-testid="setup-lines">
        <Row label="Protection level" hint={MODE_INFO[values.mode].adds}>
          <Segmented
            label="Protection level"
            testId="setup-mode"
            disabled={busy}
            value={values.mode}
            options={MODES.map((value: ProtectionMode) => ({ value, label: MODE_INFO[value].label }))}
            onChange={(mode) => onChange({ mode })}
          />
        </Row>
        <Row label="Extra list: HaGeZi Multi PRO" hint="More ads, trackers and scam sites.">
          {sw('hagezi', 'HaGeZi Multi PRO')}
        </Row>
        <Row label="Session recorders" hint="Services that record your clicks, scrolling and typing.">
          <Segmented
            label="Session recorders"
            testId="setup-recorders"
            disabled={busy}
            value={values.recorders}
            options={[
              { value: 'off', label: 'Ignore' },
              { value: 'warn', label: 'Warn' },
              { value: 'block', label: 'Block' },
            ]}
            onChange={(recorders) => onChange({ recorders })}
          />
        </Row>
        <Row
          label="Scam-page, clipboard and password guards"
          hint="The pop-up guard comes with the level: it is on from Medium."
        >
          {sw('guards', 'Scam-page, clipboard and password guards')}
        </Row>
        <Row
          label="Fingerprint guard and its stronger part"
          hint={
            values.fingerprint
              ? 'Hides some details that identify this browser. Images that a site draws can show small errors.'
              : 'Hides some details that identify this browser.'
          }
        >
          {sw('fingerprint', 'Fingerprint guards')}
        </Row>
        <Row label="HTTPS upgrade" hint="Opens the encrypted version of a site when there is one.">
          {sw('https', 'HTTPS upgrade')}
        </Row>
        <Row label="Block notification prompts" hint="Sites cannot ask to send you notifications.">
          {sw('notifications', 'Block notification prompts')}
        </Row>
      </div>
    </>
  );
}

const PERMISSION_TEXT: Record<
  PermissionId,
  { label: string; needed?: true; hint: (firefox: boolean) => string; button: (firefox: boolean) => string }
> = {
  sites: {
    label: 'Access to all sites',
    needed: true,
    hint: (firefox) =>
      firefox
        ? 'Block requests, hide ads, block pop-ups and show statistics. Without it, Firefox shows NoAd no requests.'
        : 'Hide ads, block pop-ups, run the guards and show statistics.',
    button: () => 'Allow',
  },
  scripts: {
    label: 'Allow User Scripts',
    needed: true,
    hint: (firefox) =>
      firefox
        ? 'Stops anti-adblock checks before the page starts.'
        : "Stops anti-adblock checks before the page starts. It is a switch on the browser's own page for NoAd.",
    button: (firefox) => (firefox ? 'Allow' : 'Open the switch'),
  },
  browser: {
    label: 'Browser privacy settings',
    hint: (firefox) =>
      firefox
        ? 'WebRTC addresses and link-click pings: set to private.'
        : 'WebRTC addresses, link-click pings, ad topics and ad measurement: set to private.',
    button: () => 'Allow and set',
  },
  downloads: {
    label: 'Download checks',
    hint: () => 'Warns about risky files, for example invoice.pdf.exe.',
    button: () => 'Allow',
  },
  logger: {
    label: 'Request logger',
    hint: () => 'Shows each request and the rule that decided it. Kept in memory only.',
    button: () => 'Allow',
  },
};
const TEST_ID: Record<PermissionId, string> = {
  sites: 'grant-all',
  scripts: 'allow-user-scripts',
  browser: 'setup-allow-browser',
  downloads: 'setup-allow-downloads',
  logger: 'setup-allow-logger',
};

interface PermissionProps {
  state: SetupPermissions;
  refresh: () => void;
}

function PermissionsStep({ state, refresh }: PermissionProps) {
  const [notes, setNotes] = useState<Partial<Record<PermissionId, string | null>>>({});
  // The browser lets this page use user scripts, but the background does not
  // see it yet: some Chromium browsers apply the switch only after a restart
  // of the extension.
  const [stale, setStale] = useState(false);
  const { rows, firefox } = state;
  const counted = rows.filter((r) => !r.unsupported);
  const ready = counted.filter((r) => r.ready).length;
  const scriptsReady = rows.find((r) => r.id === 'scripts')?.ready ?? true;
  useEffect(() => {
    if (scriptsReady) return;
    let live = true;
    const look = () => void userScriptsHere().then((here) => live && setStale(here));
    look();
    window.addEventListener('focus', look);
    return () => {
      live = false;
      window.removeEventListener('focus', look);
    };
  }, [scriptsReady]);

  const ask = (id: PermissionId) => {
    void askPermission(id, firefox)
      .catch(errorText)
      .then((note) => {
        setNotes((n) => ({ ...n, [id]: note }));
        refresh();
      });
  };
  const checkAgain = async () => {
    refresh();
    const here = await userScriptsHere();
    setStale(here);
    setNotes((n) => ({
      ...n,
      scripts: here
        ? null
        : 'The browser still reports user scripts as not allowed. Check that "Allow User Scripts" is on for NoAd (some browsers also need Developer mode on), then check again.',
    }));
  };

  return (
    <>
      <StepTitle title="Permissions for full protection">
        NoAd uses each permission only for the job written here. Nothing leaves this browser.
      </StepTitle>
      <div className="flex items-center gap-3 text-sm">
        <b data-testid="setup-permissions-count">
          {ready} of {counted.length} ready
        </b>
        <span className="bg-line h-1 flex-1" aria-hidden="true">
          <span
            className="bg-volt block h-1 origin-left transition-transform duration-200"
            style={{ transform: `scaleX(${counted.length === 0 ? 0 : ready / counted.length})` }}
          />
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {rows.map((r) => {
          const t = PERMISSION_TEXT[r.id];
          const note = notes[r.id];
          return (
            <div
              key={r.id}
              className="border-line flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0"
              data-testid={r.id === 'scripts' ? 'user-scripts-step' : `setup-permission-${r.id}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-text flex items-center gap-2 text-sm">
                    {t.label}
                    {t.needed && !r.ready && !r.unsupported && (
                      <span className="text-amber border-amber border px-1 text-[10px] font-bold tracking-wider">
                        NEEDED
                      </span>
                    )}
                  </span>
                  <span className="text-muted text-xs">{t.hint(firefox)}</span>
                </div>
                {r.ready ? (
                  <span
                    className="text-text flex items-center gap-2 text-sm"
                    data-testid={r.id === 'sites' ? 'access-state' : `setup-ready-${r.id}`}
                  >
                    <StatusDot tone="lime" />
                    {r.id === 'browser' ? 'Set to private' : 'Allowed'}
                  </span>
                ) : r.unsupported ? (
                  <span className="text-muted text-sm">Not supported by this browser version</span>
                ) : (
                  <span className="flex flex-wrap gap-2">
                    {r.id === 'scripts' && !firefox && (
                      <Button
                        variant="secondary"
                        onClick={() => void checkAgain()}
                        data-testid="user-scripts-check"
                      >
                        Check again
                      </Button>
                    )}
                    <Button
                      variant={t.needed ? 'primary' : 'secondary'}
                      onClick={() => ask(r.id)}
                      data-testid={TEST_ID[r.id]}
                    >
                      {t.button(firefox)}
                    </Button>
                  </span>
                )}
              </div>
              {r.id === 'scripts' && !r.ready && stale && (
                <div className="flex flex-wrap items-center gap-3" data-testid="user-scripts-stale">
                  <p className="text-muted min-w-0 flex-1 text-xs">
                    The browser allows user scripts, but NoAd must start again to use them. This page closes;
                    open it again from the dashboard.
                  </p>
                  <Button onClick={() => api.runtime.reload?.()} data-testid="user-scripts-reload">
                    Reload NoAd
                  </Button>
                </div>
              )}
              {!r.ready && note && (
                <p className="text-amber text-xs" role="status">
                  {note}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-muted border-line border-t pt-3 text-xs">
        Third-party cookies stay as they are: when they are off, sign-in can fail on some sites. You can
        change this in Dashboard → Privacy.
      </p>
    </>
  );
}

function ReadyStep({
  config,
  values,
  state,
  refresh,
}: PermissionProps & { config: Config; values: SetupValues }) {
  const [report, setReport] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { caps, rows, firefox } = state;
  const need = (id: PermissionId, text: string) => {
    const r = rows.find((x) => x.id === id);
    if (!r || r.unsupported) return null;
    return r.ready ? (
      <On key={id}>{text}</On>
    ) : (
      <li key={id} className="text-amber">
        ! {text}:{' '}
        <button
          type="button"
          className="underline underline-offset-2"
          onClick={() =>
            void askPermission(id, firefox)
              .catch(errorText)
              .then((n) => {
                setNote(n);
                refresh();
              })
          }
        >
          {id === 'scripts' && !firefox ? 'Open the switch' : 'Allow'}
          <span className="sr-only"> ({text})</span>
        </button>
      </li>
    );
  };
  const { ui } = config;
  return (
    <>
      <StepTitle title="NoAd is ready">✓ is on. ! needs your permission.</StepTitle>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="setup-summary">
        <Summary title="Ad blocking">
          <On>{MODE_INFO[values.mode].label} level</On>
          {values.hagezi && <On>HaGeZi Multi PRO</On>}
          {need('sites', 'All sites')}
          {need('scripts', 'User scripts')}
        </Summary>
        <Summary title="Privacy">
          {values.recorders !== 'off' && (
            <On>{values.recorders === 'block' ? 'Session recorders blocked' : 'Session recorder warning'}</On>
          )}
          {values.fingerprint && <On>Fingerprint guards</On>}
          {values.notifications && <On>No notification prompts</On>}
          {need('browser', 'Browser privacy settings')}
        </Summary>
        <Summary title="Security">
          {values.guards && <On>Scam-page, clipboard and password guards</On>}
          {values.mode !== 'light' && <On>Pop-up guard</On>}
          {values.https && <On>HTTPS upgrade</On>}
          {need('downloads', 'Download checks')}
          {need('logger', 'Request logger')}
        </Summary>
        <Summary title="Look">
          <On>
            {THEME_TEXT[ui.theme]}, {cap(ui.accent)}
          </On>
          <On>{SHAPE_TEXT[ui.shape].label} panels</On>
          <On>{NOTICE_TEXT[ui.notice].label} pop-up notice</On>
        </Summary>
      </div>
      {note && (
        <p className="text-amber text-xs" role="status">
          {note}
        </p>
      )}
      <p className="bg-surface2 text-text p-3 text-sm">
        <b>Tip:</b> pin the NoAd icon to the browser toolbar. <b>Finish</b> opens the dashboard
        {config.tours.dashboard ? '' : ' with a short tour. You can skip it'}.
      </p>
      <div className="flex flex-col gap-4">
        <button
          type="button"
          className={cx(linkCls, 'self-start text-sm')}
          aria-expanded={report}
          aria-controls="capabilities"
          data-testid="capability-toggle"
          onClick={() => setReport((r) => !r)}
        >
          Browser capability report
        </button>
        {report && (
          <section id="capabilities" className="flex flex-col gap-4">
            <p className="text-muted text-sm">
              Measured live in {caps.browser.name} {caps.browser.majorVersion ?? ''}
              {caps.browser.engineVersion !== null && caps.browser.engineVersion !== caps.browser.majorVersion
                ? ` (Chromium ${caps.browser.engineVersion})`
                : ''}{' '}
              at {new Date(caps.generatedAt).toLocaleString()}. “Not used” means this build does not ask for
              that permission: NoAd does the job another way, or does not need it.
            </p>
            <Panel title="Capabilities">
              <CapabilityList report={caps} />
            </Panel>
            <Panel title="Rule budget (declarativeNetRequest)">
              <DnrLimitsTable report={caps} />
            </Panel>
          </section>
        )}
      </div>
    </>
  );
}

const On = ({ children }: { children: React.ReactNode }) => <li>✓ {children}</li>;

function Summary({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Panel title={title}>
      <ul className="flex flex-col gap-1 text-sm">{children}</ul>
    </Panel>
  );
}

const stepFromHash = () => {
  const n = Number(/^#step-(\d)$/.exec(window.location.hash)?.[1] ?? 1) - 1;
  return n >= 0 && n <= LAST ? n : 0;
};

function Onboarding() {
  const [step, setStep] = useState(stepFromHash);
  const [config, setConfig] = useState<Config | null>(null);
  const [problems, setProblems] = useState<{ code: string; message: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLElement>(null);
  const permissions = useSetupPermissions();

  const load = useCallback(
    () =>
      rpc.call('config.get').then((s) => {
        setConfig(s.config);
        setProblems(s.diagnostics);
      }),
    [],
  );
  useEffect(() => {
    load().catch((e: unknown) => setError(errorText(e)));
  }, [load]);
  useEffect(() => {
    const on = () => setStep(stepFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const go = (n: number) => {
    window.location.assign(`#step-${n + 1}`);
    setStep(n);
    window.scrollTo(0, 0);
    // The new step starts at its top for the keyboard and screen readers.
    top.current?.focus({ preventScroll: true });
  };
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const protect = async (patch: Partial<SetupValues>) => {
    const c = setupChanges(patch);
    if (c.mode !== undefined) await rpc.call('protection.update', { mode: c.mode });
    if (c.hagezi !== undefined)
      await rpc.call('lists.setEnabled', { id: HAGEZI_PRO_LIST_ID, enabled: c.hagezi });
    if (Object.keys(c.privacy).length > 0) await rpc.call('privacy.update', c.privacy);
    await load();
  };
  const ui = (patch: NonNullable<ConfigPatch['ui']>) =>
    void run(async () => {
      const next = await rpc.call('config.update', { ui: patch });
      setConfig(next);
      setAppearance(next.ui);
    });
  const finish = () =>
    run(async () => {
      if (config?.onboarding.completedAt === null) await rpc.call('onboarding.complete');
      window.location.assign('dashboard.html#overview');
    });

  const values = config && setupValues(config);
  const rows = config && { u: config.ui, busy, ui };
  const first = config?.onboarding.completedAt === null;
  return (
    <div className="bg-bg grid-backdrop min-h-screen">
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Wordmark
            subtitle={
              <span data-testid="setup-release">
                Setup · <ReleaseName version={api.runtime.getManifest().version} />
              </span>
            }
          />
          <p className="font-display text-muted text-sm" data-testid="tagline">
            {BRAND.tagline}
          </p>
        </header>
        <Panel>
          <div className="border-line -mx-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b px-4 pb-3">
            <nav aria-label="Setup steps">
              <ol className="flex flex-wrap gap-x-4 gap-y-2" data-testid="setup-steps">
                {STEPS.map((name, i) => (
                  <li key={name}>
                    <button
                      type="button"
                      aria-current={i === step ? 'step' : undefined}
                      onClick={() => go(i)}
                      className={cx(
                        'flex items-center gap-2 text-sm',
                        i === step ? 'text-accent font-semibold' : 'text-muted hover:text-text',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cx(
                          'font-display grid size-5 place-items-center border text-[11px] font-bold',
                          i === step
                            ? 'bg-volt text-on-volt border-volt'
                            : i < step
                              ? 'border-accent text-accent'
                              : 'border-line',
                        )}
                      >
                        {i < step ? '✓' : i + 1}
                      </span>
                      {name}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
            {first && step < LAST && (
              <button
                type="button"
                className="text-muted hover:text-text text-xs underline underline-offset-2"
                disabled={busy}
                data-testid="setup-skip"
                onClick={() => void run(() => protect(PRESETS.recommended)).then(() => go(LAST))}
              >
                Skip: use recommended
              </button>
            )}
          </div>

          {problems.length > 0 && (
            <ul className="border-amber mt-4 border p-3 text-sm" data-testid="config-diagnostics">
              {problems.map((d) => (
                <li key={d.code}>
                  <span className="text-amber font-mono">{d.code}</span> {d.message}
                </li>
              ))}
            </ul>
          )}
          {(error ?? permissions.error) && (
            <p role="alert" className="text-crimson mt-4 text-sm">
              {error ?? permissions.error}
            </p>
          )}

          <div className="flex items-start gap-6 py-5">
            <section
              ref={top}
              tabIndex={-1}
              aria-label={STEPS[step]}
              data-testid={`setup-step-${step + 1}`}
              className="flex min-w-0 flex-1 flex-col gap-5 outline-none"
            >
              {config === null || values === null || rows === null ? (
                <p className="noad-loading text-muted text-sm">Loading…</p>
              ) : step === 0 ? (
                <ProtectionStep
                  values={values}
                  busy={busy}
                  onChange={(patch) => void run(() => protect(patch))}
                />
              ) : step === 1 ? (
                permissions.state && (
                  <PermissionsStep state={permissions.state} refresh={permissions.refresh} />
                )
              ) : step === 2 ? (
                <>
                  <StepTitle title="Appearance">
                    Every change shows at once, here and in the preview. Only the look changes.
                  </StepTitle>
                  <Section title="Colour">
                    <ColourRows {...rows} />
                  </Section>
                  <Section title="Style">
                    <StyleRows {...rows} />
                  </Section>
                  <Section title="Reader view">
                    <ReaderRows
                      theme={config.reader.defaults.theme}
                      accent={config.ui.accent}
                      busy={busy}
                      onChange={(theme) =>
                        void run(async () => {
                          await rpc.call('reader.setDefaults', { theme });
                          await load();
                        })
                      }
                    />
                  </Section>
                  <Section title="Dashboard">
                    <DashboardRows {...rows} />
                  </Section>
                  <Section title="Motion">
                    <MotionRows {...rows} />
                  </Section>
                </>
              ) : step === 3 ? (
                <>
                  <StepTitle title="Popup and notice">
                    What you see when you click the NoAd icon, and when NoAd blocks a pop-up.
                  </StepTitle>
                  <PopupRows {...rows} />
                </>
              ) : (
                permissions.state && (
                  <ReadyStep
                    config={config}
                    values={values}
                    state={permissions.state}
                    refresh={permissions.refresh}
                  />
                )
              )}
            </section>
            {step === 2 && config && (
              <LivePreviews
                ui={config.ui}
                reader={config.reader.defaults.theme}
                className="top-6 hidden lg:flex"
              />
            )}
            {step === 3 && config && (
              <aside
                className="sticky top-6 hidden w-[280px] shrink-0 flex-col gap-2 lg:flex"
                aria-label="Popup preview"
              >
                <span className="text-muted text-[11px] tracking-[0.16em] uppercase">Live preview</span>
                <PopupPreview ui={config.ui} />
              </aside>
            )}
          </div>

          <div className="border-line -mx-4 flex justify-between gap-3 border-t px-4 pt-4">
            {step > 0 ? (
              <Button variant="secondary" onClick={() => go(step - 1)} data-testid="setup-back">
                Back
              </Button>
            ) : (
              <span />
            )}
            {step < LAST ? (
              <Button onClick={() => go(step + 1)} data-testid="setup-next">
                Next
              </Button>
            ) : (
              <Button onClick={() => void finish()} disabled={busy || config === null} data-testid="finish">
                Finish
              </Button>
            )}
          </div>
        </Panel>
        <BrandFooter version={api.runtime.getManifest().version} />
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-accent text-xs font-bold tracking-[0.18em] uppercase">{title}</h2>
      {children}
    </section>
  );
}

void mount(<Onboarding />);
