/**
 * Overview → Power: NoAd on all sites, in the look chosen in Appearance, with
 * a time to stay off (15 minutes, 1 hour, until the browser restarts, until
 * you turn it on) and the keyboard shortcut.
 */
import { useEffect, useRef, useState } from 'react';
import type { PowerStyle, ProtectionState } from '@noad/shared-types';
import { Panel, PowerButton, cx } from '@noad/ui-components';
import { offText, useNow } from './shared/off-time.ts';
import { api, rpc } from './shared/rpc.ts';

/** While NoAd is off on all sites, the dashboard's panels are dimmed (theme.css, data-noad-off). */
export function setOffLook(off: boolean): void {
  const root = document.documentElement;
  if (off) root.dataset['noadOff'] = '';
  else delete root.dataset['noadOff'];
}

/**
 * Starts the Motion → Turning on or off effect: `data-power-run` on the root
 * for 1.2 s, with the centre of the switch (`origin`) as the effect's origin. The CSS
 * moves only transform and opacity; Reduced and Off motion skip it.
 */
export function playPowerEffect(on: boolean, origin = '[data-testid="power-button"]'): () => void {
  const root = document.documentElement;
  const button = document.querySelector(origin)?.getBoundingClientRect();
  if (button) {
    root.style.setProperty('--noad-px', `${Math.round(button.left + button.width / 2)}px`);
    root.style.setProperty('--noad-py', `${Math.round(button.top + button.height / 2)}px`);
  }
  delete root.dataset['powerRun'];
  void root.offsetWidth; // restart the CSS animations
  root.dataset['powerRun'] = on ? 'on' : 'off';
  const t = setTimeout(() => delete root.dataset['powerRun'], 1200);
  return () => clearTimeout(t);
}

export const OFF_FOR = [
  { value: '15', label: '15 min' },
  { value: '60', label: '1 hour' },
  { value: 'restart', label: 'Until restart' },
  { value: 'manual', label: 'Until I turn it on' },
] as const;
export type OffFor = (typeof OFF_FOR)[number]['value'];

/** The name of the shortcut command in the manifest. */
const TOGGLE_COMMAND = 'toggle-protection';

function useShortcut(): string | null | undefined {
  const [key, setKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const commands = api.commands;
    if (!commands?.getAll) return;
    commands
      .getAll()
      .then((all) => setKey(all.find((c) => c.name === TOGGLE_COMMAND)?.shortcut || null))
      .catch(() => undefined);
  }, []);
  return key;
}

export function PowerPanel({
  state,
  busy,
  look,
  onChange,
}: {
  state: ProtectionState;
  busy: boolean;
  look: PowerStyle;
  onChange: (run: () => Promise<ProtectionState>) => void;
}) {
  const on = state.settings.enabled;
  const [offFor, setOffFor] = useState<OffFor>('manual');
  const shortcut = useShortcut();
  const now = useNow();
  const turn = (next: boolean) =>
    onChange(() =>
      rpc.call(
        'protection.update',
        next || offFor === 'manual'
          ? { enabled: next }
          : { enabled: false, resumeAfter: offFor === 'restart' ? 'restart' : Number(offFor) },
      ),
    );
  const firefox = api.runtime.getURL('').startsWith('moz-extension:');
  // Motion → Turning on or off: the effect plays over the whole dashboard, from the button.
  const before = useRef(on);
  useEffect(() => {
    setOffLook(!on);
    if (before.current === on) return;
    before.current = on;
    return playPowerEffect(on);
  }, [on]);
  return (
    <Panel title="Power" accent={on ? 'line' : 'magenta'} className="noad-power-panel">
      <div className="flex flex-wrap items-center gap-6" data-testid="noad-all-sites">
        <PowerButton
          on={on}
          look={look}
          disabled={busy}
          label="NoAd on all sites"
          testId="power-button"
          onChange={turn}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="font-display text-text text-2xl font-bold tracking-[0.08em] uppercase">
            {on ? 'Online' : 'Offline'}
          </p>
          <p className="text-muted text-sm" data-testid="power-status">
            {on
              ? 'NoAd filters on all sites. To stop it on one site, pause it from the popup.'
              : offText(state.settings, now)}
          </p>
          {on && (
            <div className="flex flex-col gap-1">
              <span className="text-muted text-[11px] tracking-wider uppercase" id="off-for-label">
                When turned off, stay off
              </span>
              <div
                role="radiogroup"
                aria-labelledby="off-for-label"
                className="flex flex-wrap gap-1"
                data-testid="off-for"
                onKeyDown={(e) => {
                  const step =
                    e.key === 'ArrowRight' || e.key === 'ArrowDown'
                      ? 1
                      : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                        ? -1
                        : 0;
                  if (step === 0) return;
                  e.preventDefault();
                  const i = OFF_FOR.findIndex((o) => o.value === offFor);
                  const next = OFF_FOR[(i + step + OFF_FOR.length) % OFF_FOR.length]!.value;
                  setOffFor(next);
                  e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus();
                }}
              >
                {OFF_FOR.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={offFor === o.value}
                    tabIndex={offFor === o.value ? 0 : -1}
                    data-value={o.value}
                    onClick={() => setOffFor(o.value)}
                    className={cx(
                      'chamfer-sm border px-2 py-1 text-xs',
                      offFor === o.value
                        ? 'bg-volt text-on-volt border-volt font-semibold'
                        : 'border-line text-muted hover:text-text',
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-muted text-xs" data-testid="power-shortcut">
            {shortcut ? (
              <>
                Shortcut: <kbd className="text-text font-mono">{shortcut}</kbd>.{' '}
              </>
            ) : (
              'No keyboard shortcut is set. '
            )}
            {firefox
              ? 'Change it in Add-ons Manager → gear menu → Manage Extension Shortcuts.'
              : "Set or change it on the browser's extension shortcuts page (chrome://extensions/shortcuts)."}
          </p>
        </div>
      </div>
    </Panel>
  );
}
