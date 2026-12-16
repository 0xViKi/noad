import { describe, expect, it } from 'vitest';
import { DELTA_ID_BASE, allocateDeltas, computeDnrDelta, dnrRuleKey } from './delta.ts';
import type { DnrRule } from './dnr-types.ts';

const block = (id: number, url: string, priority = 1000): DnrRule => ({
  id,
  priority,
  action: { type: 'block' },
  condition: { urlFilter: url },
});

describe('computeDnrDelta', () => {
  it('ignores ids and key order when comparing rules', () => {
    const a: DnrRule = {
      id: 1,
      priority: 1,
      action: { type: 'block' },
      condition: { urlFilter: 'x', resourceTypes: ['script'] },
    };
    const b = {
      condition: { resourceTypes: ['script'], urlFilter: 'x' },
      action: { type: 'block' },
      priority: 1,
      id: 9,
    } as DnrRule;
    expect(dnrRuleKey(a)).toBe(dnrRuleKey(b));
  });

  it('disables removed static rules and adds new ones, exceptions first', () => {
    const bundled = [block(1, '||a^'), block(2, '||b^'), block(3, '||c^')];
    const next = [
      block(1, '||a^'),
      block(2, '||d^'),
      { ...block(3, '||e^', 2000), action: { type: 'allow' as const } },
    ];
    const d = computeDnrDelta('easylist', bundled, next);
    expect(d.disable).toEqual([2, 3]);
    expect(d.add.map((r) => r.condition.urlFilter)).toEqual(['||e^', '||d^']);
    expect(d.add[0]).not.toHaveProperty('id');
  });

  it('treats every rule of a custom list as new', () => {
    const d = computeDnrDelta('custom-1', [], [block(1, '||a^')]);
    expect(d).toEqual({
      listId: 'custom-1',
      disable: [],
      add: [{ priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||a^' } }],
    });
  });

  it('is empty when nothing changed', () => {
    const rules = [block(1, '||a^'), block(2, '||b^')];
    expect(
      computeDnrDelta(
        'x',
        rules,
        rules.map((r, i) => ({ ...r, id: 100 + i })),
      ),
    ).toEqual({ listId: 'x', disable: [], add: [] });
  });
});

describe('allocateDeltas', () => {
  const redirect = (url: string): DnrRule => ({
    id: 0,
    priority: 900,
    action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: ['x'] } } } },
    condition: { urlFilter: url },
  });

  it('assigns ids from the delta range and reports each list', () => {
    const a = computeDnrDelta('a', [block(7, '||old^')], [block(1, '||n1^'), block(2, '||n2^')]);
    const b = computeDnrDelta('b', [], [block(1, '||m^')]);
    const out = allocateDeltas([a, b]);
    expect(out.addRules.map((r) => r.id)).toEqual([DELTA_ID_BASE, DELTA_ID_BASE + 1, DELTA_ID_BASE + 2]);
    expect(out.owner.get(DELTA_ID_BASE + 2)).toBe('b');
    expect(out.disable.get('a')).toEqual([7]);
    expect(out.report).toEqual([
      { listId: 'a', added: 2, dropped: 0, disabled: 1, notDisabled: 0 },
      { listId: 'b', added: 1, dropped: 0, disabled: 0, notDisabled: 0 },
    ]);
  });

  it('drops what does not fit, deterministically, in list order', () => {
    const many = (n: number, p: string) => Array.from({ length: n }, (_, i) => block(i + 1, `||${p}${i}^`));
    const a = computeDnrDelta('a', many(4, 'old'), [...many(3, 'a'), redirect('||r1^'), redirect('||r2^')]);
    const b = computeDnrDelta('b', many(2, 'gone'), many(3, 'b'));
    const out = allocateDeltas([a, b], { rules: 5, unsafe: 1, regex: 10, disabledStatic: 5 });
    expect(out.report).toEqual([
      { listId: 'a', added: 4, dropped: 1, disabled: 4, notDisabled: 0 },
      { listId: 'b', added: 1, dropped: 2, disabled: 1, notDisabled: 1 },
    ]);
    expect(out.used).toEqual({ rules: 5, unsafe: 1, regex: 0, disabledStatic: 5 });
    expect(allocateDeltas([a, b], { rules: 5, unsafe: 1, regex: 10, disabledStatic: 5 })).toEqual(out);
  });

  it('counts regex rules against their own limit', () => {
    const rx = (i: number): DnrRule => ({
      id: i,
      priority: 1000,
      action: { type: 'block' },
      condition: { regexFilter: `^a${i}` },
    });
    const out = allocateDeltas([computeDnrDelta('a', [], [rx(1), rx(2), rx(3)])], {
      rules: 10,
      unsafe: 10,
      regex: 2,
      disabledStatic: 0,
    });
    expect(out.report[0]).toMatchObject({ added: 2, dropped: 1 });
  });
});
