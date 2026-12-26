import { expect, it } from 'vitest';
import { TOOL_THEMES } from '../../../packages/cosmetic-engine/src/content/tool-look.ts';
import { PALETTES } from '../../../packages/ui-components/src/tokens.ts';

/** The page tools carry their own copy of the colours (a content script stays small): the two must match. */
it.each(['dark', 'light', 'contrast'] as const)('the page tools have the %s dashboard colours', (theme) => {
  const p = PALETTES[theme];
  expect(TOOL_THEMES[theme]).toMatchObject({
    bg: p.bg,
    sf: p.surface,
    sf2: p.surface2,
    ln: p.line,
    tx: p.text,
    mu: p.muted,
    ok: p.lime,
    warn: p.amber,
    bad: p.crimson,
  });
});
