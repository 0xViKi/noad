import { describe, expect, it } from 'vitest';
import { inSlices } from './slices.ts';

describe('inSlices', () => {
  it('gives the result, and lets other tasks run in between', async () => {
    const order: string[] = [];
    function* work() {
      for (let i = 0; i < 3; i++) {
        order.push(`step ${i}`);
        yield;
      }
      return 'done';
    }
    const other = new MessageChannel();
    other.port1.onmessage = () => {
      order.push('message');
      other.port1.close();
    };
    other.port2.postMessage(0);
    expect(await inSlices(work(), 0)).toBe('done');
    expect(order.indexOf('message')).toBeGreaterThan(-1);
    expect(order.indexOf('message')).toBeLessThan(order.indexOf('step 2'));
  });

  it('passes an error on', async () => {
    // eslint-disable-next-line require-yield
    function* bad(): Generator<void, void> {
      throw new Error('broken');
    }
    await expect(inSlices(bad())).rejects.toThrow('broken');
  });
});
