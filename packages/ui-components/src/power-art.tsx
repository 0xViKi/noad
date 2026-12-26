/**
 * The pictures of the six power buttons (Appearance → Dashboard → Power
 * button): plain SVG on a 132 × 132 field, drawn from a few numbers. Colours
 * and movement are in power.css.
 */
import { useId, type CSSProperties, type ReactNode } from 'react';
import type { PowerStyle } from '@noad/shared-types';

const C = 66;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const f = (n: number) => n.toFixed(1);
const vars = (v: Record<string, string | number>) => v as CSSProperties;
/** The point at radius `r` and `deg` degrees (0 = right, clockwise), as `x,y`. */
const at = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${f(C + r * Math.cos(a))},${f(C + r * Math.sin(a))}`;
};
/** A hexagon round the centre; `turn` -90 puts a corner on top. */
const hex = (r: number, turn = -90) =>
  range(6)
    .map((i) => at(r, 60 * i + turn))
    .join(' ');
/** A small hexagon (corner on top) at (x, y). */
const cellHex = (x: number, y: number, r: number) =>
  range(6)
    .map((i) => {
      const a = ((60 * i - 90) * Math.PI) / 180;
      return `${f(x + r * Math.cos(a))},${f(y + r * Math.sin(a))}`;
    })
    .join(' ');
const arc = (r: number, a: number, b: number) => `M${at(r, a)}A${r} ${r} 0 0 1 ${at(r, b)}`;

function Field({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 132 132">{children}</svg>;
}

/** One gradient for the whole picture: white light, accent, a blend, the partner colour. */
function Stops({ at: offsets }: { at: readonly [string, number][] }) {
  return offsets.map(([name, offset]) => <stop key={offset} offset={offset} className={`pw-g-${name}`} />);
}

/* ---- Hex ring ---- */

const HALF = (side: 1 | -1) =>
  `M${range(4)
    .map((k) => at(53, 90 + side * 60 * k))
    .join('L')}`;
const HALVES = [HALF(1), HALF(-1)];

function HexRing({ id }: { id: string }) {
  return (
    <Field>
      <defs>
        <linearGradient id={`${id}-1`} gradientUnits="userSpaceOnUse" x1="20" y1="14" x2="112" y2="118">
          <Stops
            at={[
              ['light', 0],
              ['accent', 0.35],
              ['blend', 0.72],
              ['partner', 1],
            ]}
          />
        </linearGradient>
        <clipPath id={`${id}-c`}>
          <polygon points={hex(43)} />
        </clipPath>
      </defs>
      <g className="pw-corners">
        {range(6).map((i) => (
          <path key={i} d={`M${at(60, 60 * i - 93)}L${at(64.5, 60 * i - 90)}L${at(60, 60 * i - 87)}`} />
        ))}
      </g>
      <polygon className="pw-glow" points={hex(53)} />
      <polygon className="pw-base" points={hex(53)} />
      <polygon className="pw-inner" points={hex(44)} />
      {HALVES.map((d) => (
        <path key={d} className="pw-tube" pathLength="100" d={d} />
      ))}
      <g clipPath={`url(#${id}-c)`}>
        {range(4).map((i) => (
          <polygon key={i} className="pw-tunnel" style={vars({ '--i': i })} points={hex(44)} />
        ))}
        <g className="pw-spokes">
          {range(6).map((i) => (
            <path key={i} d={`M${at(19, 60 * i - 90)}L${at(43, 60 * i - 90)}`} />
          ))}
        </g>
      </g>
      <polygon className="pw-run pw-run-long" pathLength="100" points={hex(53)} />
      <polygon className="pw-run pw-run-tail" pathLength="100" points={hex(53)} />
      <polygon className="pw-run pw-run-head" pathLength="100" points={hex(53)} />
      <polygon className="pw-run pw-run-back" pathLength="100" points={hex(44)} />
      {HALVES.map((d) => (
        <path key={d} className="pw-spark" pathLength="100" d={d} />
      ))}
      <polygon className="pw-shock" points={hex(53)} />
      <path className="pw-line" d="M24 66H108" />
    </Field>
  );
}

/* ---- Reactor core ---- */

const GAUGE = range(36).map((i) => {
  const [a, b] = [10 * i - 88.4, 10 * i - 81.6];
  return `M${at(63, a)}A63 63 0 0 1 ${at(63, b)}L${at(57, b)}A57 57 0 0 0 ${at(57, a)}z`;
});
const BLADES = range(18).map((i) => {
  const a = 20 * i;
  return `M${at(33, a)}Q${at(43, a + 4)} ${at(51, a + 22)}L${at(51, a + 27)}Q${at(42, a + 11)} ${at(33, a + 7)}z`;
});

function Reactor({ id }: { id: string }) {
  return (
    <>
      <Field>
        <defs>
          <radialGradient id={`${id}-1`} gradientUnits="userSpaceOnUse" cx="66" cy="66" r="66">
            <Stops
              at={[
                ['light', 0.5],
                ['accent', 0.72],
                ['blend', 1],
              ]}
            />
          </radialGradient>
          <radialGradient id={`${id}-2`}>
            <Stops
              at={[
                ['white', 0],
                ['light', 0.38],
                ['accent', 1],
              ]}
            />
          </radialGradient>
        </defs>
        {GAUGE.map((d, i) => (
          <path
            key={d}
            className={i < 28 ? 'pw-gauge' : 'pw-gauge pw-gauge-end'}
            style={vars({ '--i': i })}
            d={d}
          />
        ))}
        {GAUGE.map((d, i) => (
          <path key={d} className="pw-gauge-light" style={vars({ '--i': i })} d={d} />
        ))}
        <g className="pw-turbine">
          {BLADES.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        <g className="pw-coil">
          {range(8).map((i) => (
            <path key={i} d={arc(30.5, 45 * i, 45 * i + 22)} />
          ))}
        </g>
        <circle className="pw-pull" cx="66" cy="66" r="52" />
        <circle className="pw-pull pw-pull-2" cx="66" cy="66" r="52" />
        <circle className="pw-halo" cx="66" cy="66" r="33" />
        <circle className="pw-shell" cx="66" cy="66" r="25" />
        <circle className="pw-core" cx="66" cy="66" r="25" />
      </Field>
      <i className="pw-plasma">
        <i />
        <i />
      </i>
    </>
  );
}

/* ---- Hex swarm ---- */

/** Two rings of small cells round the plate; `n`: the cell's place on its ring (for the data packets). */
const CELLS = (() => {
  const all: { x: number; y: number; ring: 2 | 3 }[] = [];
  for (let q = -3; q <= 3; q++)
    for (let r = -3; r <= 3; r++) {
      const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      if (ring === 2 || ring === 3) all.push({ x: 17.6 * (q + r / 2), y: 15.25 * r, ring });
    }
  const angle = (c: { x: number; y: number }) => Math.atan2(c.y, c.x);
  return all.map((c) => {
    const ring = all.filter((o) => o.ring === c.ring).sort((a, b) => angle(a) - angle(b));
    const place = ring.indexOf(c) / ring.length;
    return { ...c, d: Math.hypot(c.x, c.y) / 60, n: c.ring === 3 ? place : -place };
  });
})();

function Swarm() {
  return (
    <Field>
      {CELLS.map((c) => (
        <g
          key={`${c.x},${c.y}`}
          className={c.ring === 2 ? 'pw-cell-in' : undefined}
          style={vars({ '--d': c.d.toFixed(2), '--n': c.n.toFixed(3) })}
        >
          <polygon className="pw-cell" points={cellHex(C + c.x, C + c.y, 9)} />
          <polygon className="pw-cell-flash" points={cellHex(C + c.x, C + c.y, 9)} />
          <polygon className="pw-packet" points={cellHex(C + c.x, C + c.y, 7.6)} />
        </g>
      ))}
      <polygon className="pw-plate-glow" points={hex(25, 0)} />
      <polygon className="pw-plate" points={hex(25, 0)} />
      <polygon className="pw-plate-run" pathLength="100" points={hex(25, 0)} />
      <polygon className="pw-wave" points={hex(64, 0)} />
    </Field>
  );
}

/* ---- Shield lock ---- */

const SHIELD = 'M66 8L18 25v37c0 29 19 49 48 62 29-13 48-33 48-62V25z';
const WAVE = 'M-60 38q15 -9 30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0V150H-60z';
const MESH = range(12)
  .flatMap((row) => range(12).map((col) => ({ x: 6 + 13.5 * (col + (row % 2) / 2), y: 5.5 + 11.7 * row })))
  .filter((p) => p.x < 128)
  .map((p) => cellHex(p.x, p.y, 7));
/** The trackers that break on the edge (decoration): where, from where, when. */
const HITS = [
  { x: 114, y: 44, dx: 34, dy: -18, t: 0 },
  { x: 18, y: 58, dx: -34, dy: 5, t: 0.9 },
  { x: 100, y: 97, dx: 30, dy: 22, t: 1.8 },
  { x: 36, y: 18, dx: -24, dy: -22, t: 2.7 },
] as const;
const BUBBLES = [
  [44, 2],
  [84, 1.5],
  [58, 1.3],
  [94, 2],
  [74, 1.6],
] as const;

function ShieldLock({ id }: { id: string }) {
  return (
    <Field>
      <defs>
        <linearGradient id={`${id}-1`} x1="0" y1="0" x2="1" y2="1">
          <Stops
            at={[
              ['light', 0],
              ['accent', 0.35],
              ['blend', 0.72],
              ['partner', 1],
            ]}
          />
        </linearGradient>
        <linearGradient id={`${id}-2`} x1="0" y1="0" x2="0" y2="1">
          <Stops
            at={[
              ['light', 0],
              ['accent', 0.22],
              ['blend', 1],
            ]}
          />
        </linearGradient>
        <clipPath id={`${id}-c`}>
          <path d={SHIELD} />
        </clipPath>
      </defs>
      <path className="pw-glow" d={SHIELD} />
      <path className="pw-half pw-half-l" d="M64.5 8.5L18 25v37c0 29 19 49 46.500 61.500z" />
      <path className="pw-half pw-half-r" d="M67.5 8.5L114 25v37c0 29-19 49-46.500 61.500z" />
      <g clipPath={`url(#${id}-c)`}>
        <g className="pw-fill">
          <path className="pw-liquid pw-liquid-back" d={WAVE} />
          <path className="pw-liquid" d={WAVE} />
          {BUBBLES.map(([x, r], i) => (
            <circle
              key={x}
              className="pw-bubble"
              style={vars({ '--t': `${f(i * 0.7)}s` })}
              cx={x}
              cy="118"
              r={r}
            />
          ))}
        </g>
        <g className="pw-mesh">
          {MESH.map((p) => (
            <polygon key={p} points={p} />
          ))}
        </g>
        <path className="pw-sheen" d="M-50 0h26l-34 132h-26z" />
      </g>
      <path className="pw-shock" d={SHIELD} />
      <path className="pw-seam" d="M66 9V123" />
      <path className="pw-edge" d={SHIELD} />
      <path className="pw-edge-run" pathLength="100" d={SHIELD} />
      {HITS.map((h) => {
        const dir = (Math.atan2(h.dy, h.dx) * 180) / Math.PI;
        return (
          <g key={h.t} transform={`translate(${h.x} ${h.y})`} style={vars({ '--t': `${h.t}s` })}>
            <g className="pw-burst">
              {[-70, -35, 0, 35, 70].map((k) => (
                <path key={k} transform={`rotate(${Math.round(dir + k)})`} d={`M5 0H${k === 0 ? 13 : 10}`} />
              ))}
            </g>
            <circle className="pw-ripple" r="10" />
            <g className="pw-tracker" style={vars({ '--x': `${h.dx}px`, '--y': `${h.dy}px` })}>
              <path d={`M0 0L${h.dx / 2} ${h.dy / 2}`} />
              <circle r="3.2" />
            </g>
          </g>
        );
      })}
    </Field>
  );
}

/* ---- Stargate ---- */

const SPIRAL = (from: number) =>
  `M${range(16)
    .map((t) => at(46 * Math.exp(-0.075 * t), from + 9 * t))
    .join('L')}`;
const ARM_LIGHT = [1, 0.45, 0.8, 0.35];
/** The stars that fall in: angle and start time (s). */
const STARS = [
  [318, 0.6],
  [183, 1.9],
  [333, 2.2],
  [14, 2],
  [127, 1.6],
  [80, 0.3],
  [240, 2.1],
  [194, 1.3],
  [293, 0.6],
  [110, 1],
  [93, 2.2],
  [36, 0.3],
] as const;

function Stargate({ id }: { id: string }) {
  return (
    <>
      <i className="pw-void" />
      <Field>
        <defs>
          <radialGradient id={`${id}-1`} gradientUnits="userSpaceOnUse" cx="66" cy="66" r="47">
            <Stops
              at={[
                ['partner', 0.2],
                ['accent', 0.6],
                ['light', 1],
              ]}
            />
          </radialGradient>
        </defs>
        <g className="pw-arms">
          {range(8).map((i) => (
            <path key={i} opacity={ARM_LIGHT[i % 4]} d={SPIRAL(45 * i)} />
          ))}
        </g>
        <g className="pw-arms pw-arms-thin">
          {range(6).map((i) => (
            <path key={i} d={SPIRAL(20 + 60 * i)} />
          ))}
        </g>
      </Field>
      <i className="pw-void pw-void-eye" />
      <Field>
        <circle className="pw-rim" cx="66" cy="66" r="62" />
        <circle className="pw-gate" cx="66" cy="66" r="49" />
        <circle className="pw-gate-glow" cx="66" cy="66" r="49" />
        <g className="pw-glyphs">
          {range(18).map((i) => (
            <path
              key={i}
              transform={`rotate(${20 * i} 66 66)`}
              d={`M${63 + (i % 3)} 10v5M66 ${10 + ((i * 5) % 3)}h3M${i % 4 ? 68 : 66} 13v3`}
            />
          ))}
        </g>
        {range(9).map((i) => (
          <g key={i} transform={`rotate(${40 * i} 66 66)`}>
            <path
              className={i === 0 ? 'pw-lock pw-lock-top' : 'pw-lock'}
              style={vars({ '--i': i })}
              d="M60 2L66 8.5 72 2"
            />
          </g>
        ))}
        {STARS.map(([a, t]) => (
          <g key={a} transform={`rotate(${a} 66 66)`}>
            <path className="pw-star" style={vars({ '--t': `${t}s` })} d="M66 20v5" />
          </g>
        ))}
        <circle className="pw-open" cx="66" cy="66" r="47" />
        {range(3).map((i) => (
          <circle key={i} className="pw-ring-in" style={vars({ '--i': i })} cx="66" cy="66" r="47" />
        ))}
      </Field>
    </>
  );
}

/* ---- Sunrise ---- */

/** A four-point star round (92, 40), the place where the light breaks out. */
const flash = (r: number, w: number) =>
  `M92 ${40 - r}L${92 + w} ${40 - w} ${92 + r} 40 ${92 + w} ${40 + w} 92 ${40 + r} ${92 - w} ${40 + w} ${92 - r} 40 ${92 - w} ${40 - w}z`;

function Sunrise({ id }: { id: string }) {
  return (
    <>
      <Field>
        <defs>
          <radialGradient id={`${id}-1`} gradientUnits="userSpaceOnUse" cx="66" cy="66" r="66">
            <Stops
              at={[
                ['light', 0.5],
                ['accent', 0.72],
                ['blend', 1],
              ]}
            />
          </radialGradient>
          <radialGradient id={`${id}-2`} cx=".42" cy=".36">
            <Stops
              at={[
                ['white', 0],
                ['light', 0.35],
                ['accent', 1],
              ]}
            />
          </radialGradient>
        </defs>
        <circle className="pw-rim" cx="66" cy="66" r="36" />
        <g className="pw-corona pw-corona-back">
          {range(14).map((k) => (
            <g key={k} transform={`rotate(${f((360 / 14) * k + 12.9)} 66 66)`}>
              <path
                className="pw-flame"
                style={vars({ '--k': (k * 3) % 7 })}
                d={`M58 36Q62 14 ${k % 2 ? 69 : 63} ${k % 3 ? 2 : -5}Q70 14 74 36z`}
              />
            </g>
          ))}
        </g>
        <g className="pw-corona">
          {range(14).map((k) => (
            <g key={k} transform={`rotate(${f((360 / 14) * k)} 66 66)`}>
              <path
                className="pw-flame"
                style={vars({ '--k': (k * 5) % 7 })}
                d={k % 2 ? 'M57 34Q61 18 66 8Q71 18 75 34z' : 'M57 34Q61 12 66 0Q71 12 75 34z'}
              />
            </g>
          ))}
        </g>
        <circle className="pw-disc" cx="66" cy="66" r="31.5" />
        <circle className="pw-sun" cx="66" cy="66" r="31.5" />
      </Field>
      <i className="pw-moon">
        <i />
      </i>
      <Field>
        <g className="pw-flash">
          <path d={flash(34, 2.6)} />
          <path d={flash(25, 2.4)} />
          <path d={flash(20, 2.2)} />
          <path d={flash(15, 4)} />
          <circle cx="92" cy="40" r="14" />
        </g>
        <g className="pw-flare">
          <circle cx="78" cy="54" r="4" />
          <circle cx="58" cy="74" r="7" />
          <circle cx="40" cy="92" r="3.5" />
        </g>
      </Field>
    </>
  );
}

const ART: Record<PowerStyle, (p: { id: string }) => ReactNode> = {
  hex: HexRing,
  reactor: Reactor,
  swarm: Swarm,
  shield: ShieldLock,
  stargate: Stargate,
  sunrise: Sunrise,
};

/** The picture of one look. Its gradients get their own ids, so several pictures can be on one page. */
export function PowerArt({ look }: { look: PowerStyle }) {
  const id = `pw${useId().replace(/[^a-z0-9]/gi, '')}`;
  const Art = ART[look];
  return (
    <span className="pw-art" style={vars({ '--pw-1': `url(#${id}-1)`, '--pw-2': `url(#${id}-2)` })}>
      <Art id={id} />
    </span>
  );
}
