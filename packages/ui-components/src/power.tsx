import type { PowerStyle } from '@noad/shared-types';

const HEX_OUT = '66,4 122,36 122,96 66,128 10,96 10,36';
const HEX_IN = '66,13 114,41 114,91 66,119 18,91 18,41';

function PowerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="noad-power-icon" aria-hidden="true">
      <path d="M12 3v8M6.3 7.2a8 8 0 1 0 11.4 0" />
    </svg>
  );
}

/**
 * The big "NoAd on all sites" switch (Overview → Power), in one of five looks
 * (Appearance → Dashboard → Power button). One `role="switch"` in every look:
 * the same name, state, keyboard use (Space or Enter) and text (ON / OFF).
 */
export function PowerButton({
  on,
  onChange,
  look = 'hex',
  label,
  disabled = false,
  testId,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  look?: PowerStyle;
  label: string;
  disabled?: boolean;
  testId?: string;
}) {
  const state = on ? 'ON' : 'OFF';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      data-look={look}
      data-testid={testId}
      onClick={() => onChange(!on)}
      className="noad-power"
    >
      <span aria-hidden="true" className="noad-power-face">
        {look === 'hex' && (
          <>
            <svg viewBox="0 0 132 132" className="noad-power-hex">
              <polygon points={HEX_OUT} className="noad-power-hex-base" />
              <polygon points={HEX_IN} className="noad-power-hex-ring" />
            </svg>
            <span className="noad-power-text">{state}</span>
          </>
        )}
        {look === 'reactor' && (
          <>
            <span className="noad-reactor-r1" />
            <span className="noad-reactor-r2" />
            <span className="noad-reactor-core" />
            <span className="noad-power-text">{state}</span>
          </>
        )}
        {look === 'keycap' && (
          <>
            <PowerIcon />
            <span className="noad-power-text">{on ? 'ONLINE' : 'OFFLINE'}</span>
          </>
        )}
        {look === 'slide' && (
          <>
            <span className="noad-slide-label">{on ? 'ENGAGED' : 'DISENGAGED'}</span>
            <span className="noad-slide-bolt">{state}</span>
          </>
        )}
        {look === 'dial' && (
          <>
            <span className="noad-dial-mark" data-side="off">
              OFF
            </span>
            <span className="noad-dial-mark" data-side="on">
              ON
            </span>
            <span className="noad-dial-knob" />
          </>
        )}
      </span>
    </button>
  );
}
