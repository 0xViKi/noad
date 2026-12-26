import { expect, it } from 'vitest';
import { READER_CSS } from './styles.ts';
import { READER_COLOURS } from './themes.ts';

it('the preview colours are the colours of the Reader themes', () => {
  for (const [name, c] of Object.entries(READER_COLOURS)) {
    const vars = `--bg: ${c.bg}; --fg: ${c.fg}; --head: ${c.head}; --muted: ${c.muted};`;
    const at = name === 'light' ? 0 : READER_CSS.indexOf(`.reader[data-theme="${name}"] {`);
    expect(at, name).toBeGreaterThanOrEqual(0);
    expect(READER_CSS.slice(at, READER_CSS.indexOf('}', READER_CSS.indexOf(vars, at))), name).toContain(vars);
    if (name !== 'light') expect(READER_CSS.slice(at, READER_CSS.indexOf('}', at)), name).toContain(vars);
  }
});
