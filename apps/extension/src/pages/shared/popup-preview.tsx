/** The popup as a picture, for Dashboard → Appearance and the first setup. */
import type { UiSettings } from '@noad/shared-types';
import { POPUP_SIZE, POPUP_STARTS } from '@noad/shared-types';
import { ModeSelector, cx, formatCount } from '@noad/ui-components';
import { useLogo } from './logo.ts';

const POPUP_ZOOM = { small: 0.92, medium: 1, large: 1.1 } as const;
/** The six tools of the Simple view, as in popup-views.tsx. */
const SIMPLE_TOOLS = ['Snooze', 'Reader', 'Banish', 'Unlock page', 'Clean link', 'Broken?'] as const;
/** Popup view names: the stored value `stats` is the Page view since 3.1.1. */
export const tabName = (t: string) =>
  t === 'stats' ? 'Page' : t === 'last' ? 'Last used' : t[0]!.toUpperCase() + t.slice(1);

/** A picture of the popup with the chosen settings (not a control): the rail and the view it opens in. */
export function PopupPreview({ ui }: { ui: UiSettings }) {
  const logo = useLogo(ui.accent, 48);
  const zoom = POPUP_ZOOM[ui.popupText];
  const scale = 280 / (POPUP_SIZE.width * zoom);
  const advanced = ui.popupOpens === 'advanced' || (ui.popupOpens === 'last' && ui.popupView === 'advanced');
  const start = ui.popupStart === 'last' ? 'site' : ui.popupStart;
  const cell = 'bg-surface2 border-line border';
  return (
    <div
      aria-hidden="true"
      inert
      data-testid="look-preview"
      className="border-line bg-bg overflow-hidden border"
      style={{ width: 280, height: Math.round(POPUP_SIZE.height * zoom * scale) }}
    >
      <div
        style={{ width: POPUP_SIZE.width, height: POPUP_SIZE.height, zoom: zoom * scale }}
        className="flex text-[13px]"
      >
        <div className="bg-surface border-line flex w-12 shrink-0 flex-col items-center gap-1 border-r py-2">
          <img src={logo} alt="" className="size-7" />
          <span className="bg-surface2 border-line text-muted font-display relative grid h-[46px] w-7 grid-rows-2 place-items-center border p-[2px] text-[11px] leading-none font-bold">
            <span>S</span>
            <span>A</span>
            <span
              className={`noad-view-knob bg-volt text-on-volt absolute inset-x-[2px] top-[2px] grid h-5 place-items-center ${advanced ? 'translate-y-5' : ''}`}
            >
              {advanced ? 'A' : 'S'}
            </span>
          </span>
          <span className="text-accent text-[8px] font-bold uppercase">{advanced ? 'Adv.' : 'Simple'}</span>
          {advanced &&
            POPUP_STARTS.filter((t) => t !== 'last').map((t) => (
              <span
                key={t}
                className={cx(
                  'grid h-9 w-11 place-items-center text-[8px] font-semibold uppercase',
                  t === start ? 'noad-rail-on text-accent' : 'text-muted',
                )}
              >
                {tabName(t).slice(0, 4)}
              </span>
            ))}
          <span className="text-muted grid h-9 w-11 place-items-center text-[8px] font-semibold uppercase">
            Msg.
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="bg-volt block h-0.5" />
          <div className="flex items-center gap-3 px-3.5 py-3">
            <span className="font-display text-text text-2xl font-bold">{formatCount(47)}</span>
            <span className="flex flex-col">
              <span className="text-text font-semibold">news.example</span>
              <span className="text-muted text-[11px]">Protected · Medium</span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-2 px-3.5 pb-3">
            {advanced ? (
              <>
                <ModeSelector compact look={ui.modePicker} value="medium" onChange={() => undefined} />
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} className={`${cell} h-10`} />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={`${cell} h-9`} />
                  ))}
                </div>
              </>
            ) : (
              <>
                {['Protect this site', 'Hide page clutter', 'Block pop-ups'].map((t) => (
                  <span
                    key={t}
                    className={`${cell} text-text flex items-center justify-between px-3 py-2 text-xs`}
                  >
                    {t}
                    <span className="bg-lime h-3 w-6" />
                  </span>
                ))}
                <div className="grid grid-cols-3 gap-1.5">
                  {SIMPLE_TOOLS.map((t) => (
                    <span
                      key={t}
                      className={`${cell} text-text grid h-10 place-items-center text-[10px] font-semibold uppercase`}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </>
            )}
            <span className={`${cell} flex-1`} />
          </div>
        </div>
      </div>
    </div>
  );
}
