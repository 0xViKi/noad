/**
 * Popup → Messages: the blocked pop-ups, blocked pages and password warnings
 * of this browser session, each with its reason and its buttons. The popup
 * opens here by itself when a page is blocked in a private tab with no page
 * before it; that tab then closes after a countdown.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { MessageAction, NoadMessage } from '@noad/shared-types';
import { openExtensionPage } from '@noad/browser-adapters';
import { Glyph } from './popup-site.tsx';
import { currentUi } from './shared/bootstrap.tsx';
import { listTitle } from './shared/reason.tsx';
import { useNow } from './shared/off-time.ts';
import { api, rpc } from './shared/rpc.ts';

/** The blocked page's tab closes after this time. */
export const CLOSE_AFTER_MS = 5000;

const HEX = 'M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z';
const MARK = {
  stop: 'M8.5 15.5l7-7',
  risk: 'M12 8v5M12 16v.2',
  lock: 'M9 11.5h6V16H9zM10 11.5V10a2 2 0 0 1 4 0v1.5',
};
const BACK = 'M15 5l-7 7 7 7';

const small =
  'chamfer-sm h-[27px] shrink-0 px-2.5 text-[11.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const primary = `${small} noad-btn-primary bg-volt text-on-volt`;
const secondary = `${small} noad-tool noad-tool-sm text-text`;

interface Shown {
  title: string;
  why: string;
  mark: string;
  danger: boolean;
  actions: [label: string, action: MessageAction][];
}

/** A message in words, with the buttons that work for it. */
export function describe(m: NoadMessage): Shown {
  const d = m.detail;
  switch (d.kind) {
    case 'popup':
      return {
        title: m.count > 1 ? `Pop-up blocked ${m.count} times` : 'Pop-up blocked',
        why: d.why,
        mark: MARK.stop,
        danger: false,
        actions: [
          ...(d.url === '' ? [] : ([['Open once', 'open']] as [string, MessageAction][])),
          [`Allow pop-ups on ${d.opener}`, 'allow'],
        ],
      };
    case 'page':
      return {
        title: 'Page blocked',
        why: d.danger
          ? 'This site is on a malware or phishing list. It may try to steal passwords or install harmful software.'
          : 'NoAd blocks this whole site. Proceed only if you trust it.',
        mark: d.danger ? MARK.risk : MARK.stop,
        danger: d.danger,
        actions: [
          ...(m.waiting ? ([['Close tab', 'close']] as [string, MessageAction][]) : []),
          ['Proceed once', 'proceed'],
        ],
      };
    case 'password':
      return d.check === 'lookalike'
        ? {
            title: 'Is this the real site?',
            why: `It looks like ${d.imitates ?? 'another site'}, but it is a different site.`,
            mark: MARK.risk,
            danger: true,
            actions: [['I know this site', 'known']],
          }
        : d.check === 'insecure'
          ? {
              title: 'Page is not encrypted',
              why: 'This site sends what you type without encryption. Others on the network can read your password.',
              mark: MARK.risk,
              danger: true,
              actions: [],
            }
          : {
              title: 'New site for a password',
              why: 'You had not used a password on this site before. Check the address before you type it.',
              mark: MARK.lock,
              danger: false,
              actions: [['I know this site', 'known']],
            };
  }
}

const DONE: Record<MessageAction, string> = {
  open: 'Opened in a new tab.',
  allow: 'Pop-ups are allowed on this site.',
  known: 'NoAd remembers this site.',
  proceed: 'Opened.',
  close: 'Closed.',
};

function ago(at: number, now: number): string {
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  return m < 1 ? 'now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
}

/** The countdown to closing the tab: the text, and the bar at the item's bottom edge. */
function Countdown({ held, onEnd }: { held: boolean; onEnd: () => void }) {
  const [left, setLeft] = useState(CLOSE_AFTER_MS);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  useEffect(() => {
    if (held) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const step = now - last;
      last = now;
      setLeft((n) => Math.max(0, n - step));
    }, 100);
    return () => clearInterval(timer);
  }, [held]);
  const over = left <= 0;
  useEffect(() => {
    if (over) end.current();
  }, [over]);
  const s = Math.max(1, Math.ceil(left / 1000));
  const smooth = currentUi()?.motion === 'full';
  return (
    <>
      <p className="text-accent text-[11.5px] font-bold" role="timer" data-testid="message-countdown">
        {held
          ? 'The countdown waits while you point here.'
          : `Closing this tab in ${s} s. Use the menu at the left to stay.`}
      </p>
      <span
        aria-hidden="true"
        className="bg-accent absolute inset-x-0 bottom-0 h-[3px] origin-left"
        style={{ transform: `scaleX(${smooth ? left / CLOSE_AFTER_MS : (s * 1000) / CLOSE_AFTER_MS})` }}
      />
    </>
  );
}

function Item({
  m,
  now,
  open,
  countdown,
  held,
  onToggle,
  onAct,
}: {
  m: NoadMessage;
  now: number;
  open: boolean;
  countdown: boolean;
  held: boolean;
  onToggle: () => void;
  onAct: (action: MessageAction) => Promise<string | null>;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { title, why, mark, danger, actions } = describe(m);
  const act = (action: MessageAction) => {
    setBusy(true);
    void onAct(action)
      .then(setNote)
      .finally(() => setBusy(false));
  };
  const d = m.detail;
  return (
    <li
      className="noad-box shrink-0"
      data-testid="message"
      data-kind={d.kind}
      data-danger={danger || undefined}
      data-fresh={m.fresh || undefined}
      // A danger keeps the warning colour with every accent.
      style={
        danger
          ? ({
              '--noad-accent': 'var(--noad-crimson)',
              '--noad-glow': 'var(--noad-crimson)',
            } as CSSProperties)
          : undefined
      }
    >
      {m.fresh && (
        <span aria-hidden="true" className="noad-box-new bg-accent absolute inset-y-0 left-0 w-[3px]" />
      )}
      <button
        type="button"
        className="flex w-full items-center gap-2.5 py-1.5 pr-2.5 pl-3 text-left"
        aria-expanded={open}
        onClick={onToggle}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="text-accent size-[26px] shrink-0 fill-none stroke-current"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={HEX} fill="color-mix(in srgb, var(--noad-accent) 16%, transparent)" />
          <path d={mark} />
        </svg>
        <span className="min-w-0 flex-1">
          <b className={`block truncate text-[12.5px] ${m.fresh ? 'text-accent' : 'text-text'}`}>
            {title}
            {m.fresh && <span className="sr-only"> (new)</span>}
          </b>
          <span className="text-muted block truncate font-mono text-[11px]">{m.host}</span>
        </span>
        {m.private && (
          <span
            className="border-line text-muted shrink-0 border px-1 text-[10px]"
            title="From a private window"
          >
            Private
          </span>
        )}
        <span className="text-muted shrink-0 text-[11px]">{ago(m.at, now)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 pr-2.5 pb-2.5 pl-[46px]" data-testid="message-more">
          <p className="text-muted text-xs break-words">{why}</p>
          {d.kind === 'page' && (
            <dl className="border-line bg-surface2/50 grid grid-cols-[62px_1fr] gap-x-2 gap-y-1 border px-2.5 py-2 text-[11.5px]">
              <dt className="text-muted">Address</dt>
              <dd className="text-text line-clamp-3 font-mono text-[11px] break-all" title={d.url}>
                {d.url}
              </dd>
              <dt className="text-muted">Blocked by</dt>
              <dd className="text-text font-semibold break-words">
                {d.reason === null
                  ? 'NoAd does not know which rule did it'
                  : d.reason.kind === 'site'
                    ? 'Your site settings'
                    : (listTitle(d.reason.listId) ?? 'A NoAd rule')}
              </dd>
              {d.reason !== null && (
                <>
                  <dt className="text-muted">Rule</dt>
                  <dd
                    className="text-text line-clamp-3 font-mono text-[11px] break-all"
                    title={d.reason.text}
                  >
                    {d.reason.text}
                  </dd>
                </>
              )}
            </dl>
          )}
          {actions.length > 0 && note === null && (
            <div className="flex flex-wrap gap-1.5">
              {actions.map(([label, action], i) => (
                <button
                  key={action}
                  type="button"
                  disabled={busy}
                  data-testid={`message-${action}`}
                  // "Proceed once" is never the bright button.
                  className={i === 0 && action !== 'proceed' ? primary : secondary}
                  onClick={() => act(action)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {note !== null && (
            <p className="text-text text-xs" role="status">
              {note}
            </p>
          )}
          {countdown && <Countdown held={held} onEnd={() => act('close')} />}
        </div>
      )}
    </li>
  );
}

export function MessagesView({
  items,
  isPrivate,
  openId,
  countdown,
  onBack,
  onStay,
  onProceed,
  onChanged,
}: {
  items: NoadMessage[];
  /** The popup is in a private window. */
  isPrivate: boolean;
  /** The message to show open at first. */
  openId: number | null;
  /** That message's tab closes by itself. */
  countdown: boolean;
  /** Back to the Simple view (Advanced goes back with its tabs). */
  onBack: (() => void) | null;
  onStay: () => void;
  onProceed: () => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<number | null>(openId);
  const [held, setHeld] = useState(false);
  const now = useNow();
  const read = (id: number) => void rpc.call('messages.read', { id }).then(onChanged, () => undefined);
  useEffect(() => {
    if (openId !== null) void rpc.call('messages.read', { id: openId }).then(onChanged, () => undefined);
  }, [openId, onChanged]);
  const act = async (id: number, action: MessageAction): Promise<string | null> => {
    try {
      const { done } = await rpc.call('messages.act', { id, action });
      if (!done) return 'NoAd could not do that.';
      onChanged();
      if (action === 'proceed') onProceed();
      if (action === 'close') window.close();
      return DONE[action];
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };
  return (
    <section
      id="popup-panel"
      role={onBack ? undefined : 'tabpanel'}
      aria-label="Messages"
      className="noad-section-in flex min-h-0 flex-1 flex-col"
      data-testid="popup-messages"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={(e) => e.target.matches(':focus-visible') && setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <header className="border-line flex items-center gap-2.5 border-b px-3.5 pt-3 pb-2.5">
        {onBack && (
          <button
            type="button"
            className="noad-tool noad-tool-sm text-text grid size-7 shrink-0 place-items-center"
            aria-label="Back to the Simple view"
            data-testid="messages-back"
            onClick={onBack}
          >
            <Glyph d={BACK} className="size-3.5" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-text text-[17px] leading-tight font-bold">Messages</h1>
          <p className="text-muted text-[11.5px]">
            {items.length === 0 ? 'This session' : `${items.length} in this session`}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className={secondary}
            data-testid="messages-clear"
            onClick={() => {
              onStay();
              void rpc.call('messages.clear', { private: isPrivate }).then(onChanged, () => undefined);
            }}
          >
            Clear all
          </button>
        )}
      </header>
      {items.length > 0 ? (
        <ul
          className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5"
          data-testid="messages-list"
        >
          {items.map((m) => (
            <Item
              key={m.id}
              m={m}
              now={now}
              open={open === m.id}
              countdown={countdown && m.id === openId}
              held={held}
              onToggle={() => {
                if (countdown) onStay();
                setOpen(open === m.id ? null : m.id);
                if (open !== m.id && m.fresh) read(m.id);
              }}
              onAct={(action) => act(m.id, action)}
            />
          ))}
        </ul>
      ) : (
        <div
          className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center"
          data-testid="messages-none"
        >
          <b className="text-text text-sm">No messages</b>
          <p className="text-muted text-xs">
            Blocked pop-ups, blocked pages and password warnings show here until you close the browser.
          </p>
        </div>
      )}
      <footer className="border-line text-muted flex items-center gap-3 border-t px-3.5 py-2 text-[10.5px] leading-snug">
        <span className="flex-1">
          NoAd deletes these messages when the browser closes
          {isPrivate ? ', and private ones when their tab closes.' : '.'}
        </span>
        <button
          type="button"
          className={secondary}
          data-testid="messages-settings"
          onClick={() => void openExtensionPage(api, 'dashboard.html#settings').then(() => window.close())}
        >
          Message settings
        </button>
      </footer>
    </section>
  );
}
