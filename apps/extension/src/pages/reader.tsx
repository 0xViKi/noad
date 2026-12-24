/**
 * Dashboard Reader view section: default reading preferences, and per-site
 * settings (open automatically, an article selector, the site's own
 * preferences). Changes made in Reader view itself are saved here too.
 */
import { useEffect, useState } from 'react';
import {
  hostnameFromInput,
  READER_FOCUS,
  READER_FONT_SIZE,
  READER_FONTS,
  READER_IMAGES,
  READER_LINE_HEIGHT,
  READER_THEMES,
  READER_WIDTHS,
  type ReaderPrefs,
  type ReaderPrefsPatch,
  type ReaderSettings,
  type ReaderSite,
  type ReaderSitePatch,
} from '@noad/shared-types';
import { Button, Panel, PowerSwitch } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const LABELS: Record<string, string> = {
  auto: 'Follow the system',
  light: 'Light',
  dark: 'Dark',
  paper: 'Paper',
  sepia: 'Sepia',
  oled: 'OLED black',
  contrast: 'High contrast',
  cyberpunk: 'Cyberpunk',
  serif: 'Serif (Literata)',
  sans: 'Sans-serif (Atkinson Hyperlegible)',
  mono: 'Monospace (JetBrains Mono)',
  off: 'Off',
  dim: 'Dim other paragraphs',
  ruler: 'Dim + reading ruler',
  system: 'System font',
  narrow: 'Narrow',
  medium: 'Medium',
  wide: 'Wide',
  full: 'Full size',
  small: 'Small',
  none: 'None (text only)',
};

const field = 'bg-surface2 border-line text-text border px-2 py-1.5 text-sm';

function Choice<K extends 'theme' | 'fontFamily' | 'width' | 'images' | 'focus'>({
  name,
  label,
  values,
  prefs,
  onChange,
  disabled,
}: {
  name: K;
  label: string;
  values: readonly NonNullable<ReaderPrefs[K]>[];
  prefs: ReaderPrefs;
  onChange: (patch: ReaderPrefsPatch) => void;
  disabled: boolean;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted">{label}</span>
      <select
        className={field}
        value={prefs[name] ?? (name === 'focus' ? 'off' : '')}
        disabled={disabled}
        data-testid={`reader-${name}`}
        onChange={(e) => onChange({ [name]: e.target.value })}
      >
        {values.map((v) => (
          <option key={v} value={v}>
            {LABELS[v] ?? v}
          </option>
        ))}
      </select>
    </label>
  );
}

function Defaults({
  prefs,
  busy,
  onChange,
}: {
  prefs: ReaderPrefs;
  busy: boolean;
  onChange: (p: ReaderPrefsPatch) => void;
}) {
  return (
    <Panel title="Reading preferences">
      <div className="flex flex-col gap-4">
        <p className="text-muted text-xs">
          Used on every site that has no preferences of its own. Open Reader view from the NoAd button or with{' '}
          <kbd className="font-mono">Alt+Shift+M</kbd> (change the shortcut in the browser&apos;s extension
          shortcut settings). In Reader view: <kbd className="font-mono">Esc</kbd> closes,{' '}
          <kbd className="font-mono">+</kbd> and <kbd className="font-mono">-</kbd> change the text size. The
          toolbar also has Contents (articles with 3 or more headings) and Read aloud, which uses only the
          speech voices installed on this computer.
        </p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Choice
            name="theme"
            label="Theme"
            values={READER_THEMES}
            prefs={prefs}
            onChange={onChange}
            disabled={busy}
          />
          <Choice
            name="fontFamily"
            label="Font"
            values={READER_FONTS}
            prefs={prefs}
            onChange={onChange}
            disabled={busy}
          />
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted">Text size (px)</span>
            <input
              type="number"
              className={field}
              min={READER_FONT_SIZE.min}
              max={READER_FONT_SIZE.max}
              value={prefs.fontSize}
              disabled={busy}
              data-testid="reader-fontSize"
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= READER_FONT_SIZE.min && n <= READER_FONT_SIZE.max) onChange({ fontSize: n });
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted">Line spacing</span>
            <input
              type="number"
              className={field}
              step={0.1}
              min={READER_LINE_HEIGHT.min}
              max={READER_LINE_HEIGHT.max}
              value={prefs.lineHeight}
              disabled={busy}
              data-testid="reader-lineHeight"
              onChange={(e) => {
                const n = Math.round(Number(e.target.value) * 10) / 10;
                if (n >= READER_LINE_HEIGHT.min && n <= READER_LINE_HEIGHT.max) onChange({ lineHeight: n });
              }}
            />
          </label>
          <Choice
            name="width"
            label="Text width"
            values={READER_WIDTHS}
            prefs={prefs}
            onChange={onChange}
            disabled={busy}
          />
          <Choice
            name="images"
            label="Images"
            values={READER_IMAGES}
            prefs={prefs}
            onChange={onChange}
            disabled={busy}
          />
          <Choice
            name="focus"
            label="Focus mode"
            values={READER_FOCUS}
            prefs={prefs}
            onChange={onChange}
            disabled={busy}
          />
        </div>
      </div>
    </Panel>
  );
}

function prefsSummary(p: ReaderSite['prefs']): string {
  if (!p) return '—';
  const parts = Object.entries(p)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) =>
      k === 'fontSize'
        ? `${String(v)} px`
        : k === 'speechRate'
          ? `speech ${String(v)}×`
          : k === 'speechVoice'
            ? `voice ${String(v)}`
            : k === 'focus'
              ? `focus ${LABELS[String(v)] ?? String(v)}`
              : k === 'lineHeight'
                ? `spacing ${String(v)}`
                : (LABELS[String(v)] ?? String(v)),
    );
  return parts.length > 0 ? parts.join(', ') : '—';
}

function SiteRow({
  site,
  busy,
  onChange,
}: {
  site: ReaderSite;
  busy: boolean;
  onChange: (host: string, patch: ReaderSitePatch) => void;
}) {
  const [selector, setSelector] = useState(site.selector ?? '');
  return (
    <tr className="border-line border-t align-top" data-testid={`reader-site-${site.host}`}>
      <td className="py-2 pr-3 font-mono text-sm">{site.host}</td>
      <td className="py-2 pr-3">
        <PowerSwitch
          on={site.auto}
          size="sm"
          disabled={busy}
          label={
            site.auto
              ? `Stop opening Reader view by itself on ${site.host}`
              : `Open Reader view by itself on ${site.host}`
          }
          onChange={(auto) => onChange(site.host, { auto })}
        />
      </td>
      <td className="py-2 pr-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onChange(site.host, { selector: selector.trim() === '' ? null : selector.trim() });
          }}
        >
          <input
            className={`${field} w-48 font-mono`}
            value={selector}
            placeholder="article.post"
            aria-label={`Article selector for ${site.host}`}
            data-testid="reader-site-selector"
            onChange={(e) => setSelector(e.target.value)}
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={busy || selector.trim() === (site.selector ?? '')}
          >
            Save
          </Button>
        </form>
      </td>
      <td className="text-muted py-2 pr-3 text-xs">
        {prefsSummary(site.prefs)}
        {site.prefs && (
          <button
            type="button"
            className="text-accent ml-2 underline"
            disabled={busy}
            onClick={() => onChange(site.host, { prefs: null })}
          >
            Use defaults
          </button>
        )}
      </td>
      <td className="py-2 text-right">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => onChange(site.host, { auto: false, selector: null, prefs: null })}
        >
          Remove
        </Button>
      </td>
    </tr>
  );
}

function Sites({
  sites,
  busy,
  onChange,
}: {
  sites: ReaderSite[];
  busy: boolean;
  onChange: (host: string, patch: ReaderSitePatch) => void;
}) {
  const [text, setText] = useState('');
  const host = hostnameFromInput(text);
  return (
    <Panel title="Sites">
      <div className="flex flex-col gap-4">
        <p className="text-muted text-xs">
          <strong className="text-text">Open by itself</strong>: on article pages of the site, Reader view
          opens when the page has loaded (needs NoAd&apos;s access to the site).{' '}
          <strong className="text-text">Article selector</strong>: a CSS selector for the article, when the
          automatic choice is wrong. Settings for a site also cover its subdomains. Preferences you save in
          Reader view with &quot;This site only&quot; show here.
        </p>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (host) {
              onChange(host, { auto: true });
              setText('');
            }
          }}
        >
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted">Open Reader view by itself on</span>
            <input
              className={`${field} font-mono`}
              value={text}
              placeholder="example.com"
              data-testid="reader-site-input"
              aria-invalid={text !== '' && host === null}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={busy || host === null}>
            Add
          </Button>
        </form>
        {sites.length === 0 ? (
          <p className="text-muted text-sm" data-testid="reader-sites-empty">
            No site has its own Reader view settings.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-muted text-xs">
              <tr>
                <th className="py-1 pr-3 font-normal">Site</th>
                <th className="py-1 pr-3 font-normal">Open by itself</th>
                <th className="py-1 pr-3 font-normal">Article selector</th>
                <th className="py-1 pr-3 font-normal">Own preferences</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <SiteRow key={`${s.host}:${s.selector ?? ''}`} site={s} busy={busy} onChange={onChange} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Panel>
  );
}

export function ReaderPage() {
  const [settings, setSettings] = useState<ReaderSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    rpc.call('reader.get').then(setSettings, (e: unknown) => setError(errorText(e)));
  }, []);
  const act = (p: Promise<ReaderSettings>) => {
    setBusy(true);
    setError(null);
    p.then(setSettings, (e: unknown) => setError(errorText(e))).finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-col gap-4" data-testid="reader-page">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Reader view</h1>
        <p className="text-muted text-sm">How articles look in Reader view, by default and per site.</p>
      </header>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      {!settings && !error && <p className="text-muted text-sm">Loading…</p>}
      {settings && (
        <>
          <Defaults
            prefs={settings.defaults}
            busy={busy}
            onChange={(patch) => act(rpc.call('reader.setDefaults', patch))}
          />
          <Sites
            sites={settings.sites}
            busy={busy}
            onChange={(host, patch) => act(rpc.call('reader.setSite', { host, patch }))}
          />
        </>
      )}
    </div>
  );
}
