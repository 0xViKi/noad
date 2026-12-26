/**
 * The small pictures of Dashboard → Appearance and the first setup: one on
 * each choice, and three live ones beside them (popup, dashboard, reader).
 * They are pictures, not controls: hidden from screen readers, which read the
 * label and the hint.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Accent, UiSettings } from '@noad/shared-types';
import { READER_COLOURS, type ReaderTheme } from '@noad/reader-mode/themes';
import { ACCENT_COLOURS, PALETTES, Wordmark, cx, formatCount } from '@noad/ui-components';
import { PopupPreview } from './popup-preview.tsx';

/** A bar that stands for a line of text or a button. */
function Bar({ c, style }: { c: string; style: CSSProperties }) {
  return <span className="absolute block" style={{ height: 3, background: c, ...style }} />;
}

/** The frame of a picture. */
export function Picture({
  h = 34,
  className,
  style,
  children,
}: {
  h?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx('border-line bg-bg relative block w-full overflow-hidden border', className)}
      style={{ height: h, ...style }}
    >
      {children}
    </span>
  );
}

const LINE = 'var(--noad-line)';
const ACCENT = 'var(--noad-accent)';
const DIAGONAL = 'polygon(100% 0, 100% 100%, 0 100%)';

/** A page in one theme. */
function MiniPage({ theme, accent }: { theme: 'light' | 'dark' | 'contrast'; accent: Accent }) {
  const p = PALETTES[theme];
  const a = theme === 'contrast' ? p.accent : ACCENT_COLOURS[accent].ink[theme];
  return (
    <span className="absolute inset-0 block" style={{ background: p.bg }}>
      <span
        className="absolute inset-y-0 left-0 block w-1/5 border-r"
        style={{ background: p.surface, borderColor: p.line }}
      />
      <Bar c={a} style={{ left: '4%', width: '11%', top: 7, height: 4 }} />
      <Bar c={p.muted} style={{ left: '4%', width: '11%', top: 16 }} />
      <Bar c={p.muted} style={{ left: '4%', width: '11%', top: 23 }} />
      <Bar c={p.text} style={{ left: '27%', width: '34%', top: 7, height: 5 }} />
      <span
        className="absolute block border"
        style={{ left: '27%', right: '6%', top: 18, bottom: 7, background: p.surface, borderColor: a }}
      />
      <Bar c={p.muted} style={{ left: '33%', width: '40%', top: 25 }} />
      <Bar c={a} style={{ left: '33%', width: '16%', top: 33, height: 8 }} />
    </span>
  );
}
export function ThemePicture({ theme, accent }: { theme: UiSettings['theme']; accent: Accent }) {
  return (
    <Picture h={58}>
      <MiniPage theme={theme === 'system' ? 'dark' : theme} accent={accent} />
      {theme === 'system' && (
        <span className="absolute inset-0 block" style={{ clipPath: DIAGONAL }}>
          <MiniPage theme="light" accent={accent} />
        </span>
      )}
    </Picture>
  );
}

const CUT = 'polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 9px 100%, 0 calc(100% - 9px))';
export function ShapePicture({ shape }: { shape: UiSettings['shape'] }) {
  const glow = (px: number) => `0 0 ${px}px color-mix(in srgb, ${ACCENT} 60%, transparent)`;
  const look: Record<UiSettings['shape'], CSSProperties> = {
    neon: { border: `1px solid ${ACCENT}`, boxShadow: glow(9) },
    notch: { background: `linear-gradient(120deg, ${ACCENT}, ${LINE} 60%)`, clipPath: CUT },
    frame: { border: `1px solid ${LINE}` },
    rail: { border: `1px solid ${LINE}`, borderLeft: `3px solid ${ACCENT}`, boxShadow: glow(7) },
  };
  return (
    <Picture h={52}>
      <span className="bg-surface absolute inset-x-3 inset-y-2 block" style={look[shape]}>
        {shape === 'notch' && (
          <span className="bg-surface absolute inset-px block" style={{ clipPath: CUT }} />
        )}
        <Bar c="var(--noad-muted)" style={{ left: 9, width: '36%', top: 8 }} />
        <Bar c={LINE} style={{ left: 9, right: 14, top: 16 }} />
        <Bar c={LINE} style={{ left: 9, right: 32, top: 23 }} />
        {shape === 'frame' &&
          (['left', 'right'] as const).flatMap((x) =>
            (['top', 'bottom'] as const).map((y) => (
              <span
                key={x + y}
                className="border-accent absolute block size-2.5"
                style={{
                  [x]: -1,
                  [y]: -1,
                  borderLeftWidth: x === 'left' ? 2 : 0,
                  borderRightWidth: x === 'right' ? 2 : 0,
                  borderTopWidth: y === 'top' ? 2 : 0,
                  borderBottomWidth: y === 'bottom' ? 2 : 0,
                }}
              />
            )),
          )}
      </span>
    </Picture>
  );
}

export function GridPicture({ on }: { on: boolean }) {
  return (
    <Picture
      style={
        on
          ? {
              backgroundImage: `linear-gradient(${LINE} 1px, transparent 1px), linear-gradient(90deg, ${LINE} 1px, transparent 1px)`,
              backgroundSize: '9px 9px',
            }
          : {}
      }
    />
  );
}

export function NumberPicture({ text }: { text: string }) {
  return (
    <Picture>
      <span className="font-display text-text absolute inset-0 grid place-items-center text-[17px] font-bold">
        {text}
      </span>
    </Picture>
  );
}

export function DensityPicture({ density }: { density: UiSettings['density'] }) {
  const compact = density === 'compact';
  return (
    <Picture>
      {Array.from({ length: compact ? 5 : 3 }, (_, i) => (
        <Bar
          key={i}
          c={i === 0 ? ACCENT : LINE}
          style={{
            left: 8,
            right: 8 + (i % 2) * 18,
            top: 6 + i * (compact ? 5 : 8.5),
            height: compact ? 2.5 : 4,
          }}
        />
      ))}
    </Picture>
  );
}

const HEX = 'M12 2l8.6 5v10L12 22l-8.6-5V7z';
export function OpensPicture({ on }: { on: UiSettings['dashboardStart'] }) {
  const last = on === 'last';
  return (
    <Picture>
      {[0, 1, 2].map((i) => (
        <Bar
          key={i}
          c={i === (last ? 2 : 0) ? ACCENT : LINE}
          style={{ left: 6, width: 20, top: 7 + i * 8, height: 4 }}
        />
      ))}
      {last ? (
        <>
          <Bar c={LINE} style={{ left: 36, right: 8, top: 7, height: 4 }} />
          <Bar c={LINE} style={{ left: 36, right: 8, top: 15, height: 4 }} />
        </>
      ) : (
        <svg viewBox="0 0 24 24" className="text-accent absolute top-[5px] right-4 size-[22px]">
          <path d={HEX} fill="none" stroke="currentColor" strokeWidth="2.4" />
        </svg>
      )}
    </Picture>
  );
}

export function MotionPicture({ motion }: { motion: UiSettings['motion'] }) {
  const dot = 'absolute top-1/2 block size-3 -translate-y-1/2 rounded-full';
  return (
    <Picture>
      {motion === 'off' ? (
        <span className={cx(dot, 'bg-muted left-1/2 -translate-x-1/2')} />
      ) : (
        <>
          {motion === 'full' ? (
            [0.15, 0.3, 0.5].map((opacity, i) => (
              <span key={i} className={cx(dot, 'bg-accent')} style={{ opacity, left: `${14 + i * 17}%` }} />
            ))
          ) : (
            <span className={cx(dot, 'border-accent border border-dashed')} style={{ left: '18%' }} />
          )}
          <span
            className={cx(dot, 'bg-accent')}
            style={{ left: '67%', boxShadow: motion === 'full' ? `0 0 10px ${ACCENT}` : 'none' }}
          />
        </>
      )}
    </Picture>
  );
}

/** The colours of a Reader theme with NoAd's accent on it, as Reader view shows them. */
function readerLook(theme: Exclude<ReaderTheme, 'auto'>, accent: Accent) {
  const c = READER_COLOURS[theme];
  const ink = ACCENT_COLOURS[accent].ink;
  return {
    ...c,
    head: theme === 'cyberpunk' ? ink.dark : c.head,
    link: theme === 'contrast' ? '#ffee00' : c.dark ? ink.dark : ink.light,
  };
}
function MiniArticle({ theme, accent }: { theme: Exclude<ReaderTheme, 'auto'>; accent: Accent }) {
  const c = readerLook(theme, accent);
  return (
    <span className="absolute inset-0 block" style={{ background: c.bg }}>
      <Bar c={c.head} style={{ left: 10, width: '50%', top: 8, height: 5 }} />
      {[19, 26, 33].map((top, i) => (
        <Bar key={top} c={c.muted} style={{ left: 10, right: 10 + i * 9, top, height: 2.5 }} />
      ))}
      <Bar c={c.link} style={{ left: 10, width: '26%', top: 40, height: 2.5 }} />
    </span>
  );
}
export function ReaderPicture({ theme, accent }: { theme: ReaderTheme; accent: Accent }) {
  return (
    <Picture h={50}>
      <MiniArticle theme={theme === 'auto' ? 'light' : theme} accent={accent} />
      {theme === 'auto' && (
        <span className="absolute inset-0 block" style={{ clipPath: DIAGONAL }}>
          <MiniArticle theme="dark" accent={accent} />
        </span>
      )}
    </Picture>
  );
}

const Caption = ({ children }: { children: ReactNode }) => (
  <span className="text-muted mt-2 text-[11px] tracking-[0.16em] uppercase first:mt-0">{children}</span>
);

/** A small dashboard. It uses the real classes, so the shape, the font and the grid show here too. */
function DashboardPicture() {
  const panel = 'noad-shape bg-surface border-line border';
  return (
    <div
      aria-hidden="true"
      inert
      data-testid="dashboard-preview"
      className="border-line bg-bg grid-backdrop flex h-[140px] w-[280px] overflow-hidden border"
    >
      <div className="bg-surface border-line flex w-[58px] shrink-0 flex-col gap-2 border-r p-2">
        <div className="mb-1 origin-top-left scale-[0.45]">
          <Wordmark />
        </div>
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cx('block h-1 shrink-0', i === 0 ? 'bg-accent' : 'bg-line', i % 2 ? 'w-7' : 'w-9')}
          />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-2.5">
        <span className="font-display text-text text-[11px] font-bold">OVERVIEW</span>
        <div className="grid flex-1 grid-cols-2 gap-2.5">
          <div className={cx(panel, 'grid place-items-center')}>
            <span className="text-accent relative grid size-[72px] place-items-center">
              <svg viewBox="0 0 24 24" className="absolute inset-0 size-full">
                <path d={HEX} fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
              <span className="font-display text-text relative text-[13px] font-bold">
                {formatCount(1284)}
              </span>
            </span>
          </div>
          <div className="grid gap-2.5">
            {[0, 1].map((i) => (
              <div key={i} className={cx(panel, 'flex flex-col gap-1.5 p-2')}>
                <span className="bg-muted block h-1 w-11" />
                <span className="bg-line block h-[3px]" />
                <span className="bg-line block h-[3px] w-2/3" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** An article in the chosen Reader theme; "Follow system" shows what the system asks for now. */
function ArticlePicture({ theme, accent }: { theme: ReaderTheme; accent: Accent }) {
  const now =
    theme !== 'auto' ? theme : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const c = readerLook(now, accent);
  return (
    <div
      aria-hidden="true"
      inert
      data-testid="reader-preview"
      data-theme-shown={now}
      className="border-line relative w-[280px] border px-4 py-3 text-xs leading-relaxed"
      style={{ background: c.bg, color: c.fg, fontFamily: 'Charter, Cambria, Georgia, serif' }}
    >
      <span
        className="absolute top-0 left-0 block h-[3px] w-2/5"
        style={{ background: now === 'contrast' ? c.link : ACCENT_COLOURS[accent].fill }}
      />
      <span
        className={cx('block text-base font-bold', now === 'cyberpunk' && 'font-display')}
        style={{ color: c.head }}
      >
        A quiet page
      </span>
      <span className="mb-1 block text-[10.5px]" style={{ color: c.muted }}>
        news.example · 4 min read
      </span>
      Only the article stays: the text, the pictures and the{' '}
      <span className="underline" style={{ color: c.link }}>
        links
      </span>
      . Ads and menus are gone.
    </div>
  );
}

/** The column beside the choices. */
export function LivePreviews({
  ui,
  reader,
  className,
}: {
  ui: UiSettings;
  reader: ReaderTheme;
  className?: string;
}) {
  return (
    <aside
      aria-label="Live previews"
      className={cx('sticky w-[280px] shrink-0 flex-col gap-2', className)}
      data-testid="live-previews"
    >
      <Caption>Live preview · Popup</Caption>
      <PopupPreview ui={ui} />
      <Caption>Dashboard</Caption>
      <DashboardPicture />
      <Caption>Reader view</Caption>
      <ArticlePicture theme={reader} accent={ui.accent} />
    </aside>
  );
}
