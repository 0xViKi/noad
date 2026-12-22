import { describe, expect, it } from 'vitest';
import { applyUrlSkip, parseUrlSkipSteps } from './urlskip.ts';

describe('$urlskip steps (as uBlock Origin)', () => {
  it('parses valid steps and refuses unknown ones', () => {
    expect(parseUrlSkipSteps('?url -base64 +https')).toEqual({ steps: ['?url', '-base64', '+https'] });
    expect(parseUrlSkipSteps('&1 /x(.*)/ # -uricomponent -safebase64 -blocked')).toHaveProperty('steps');
    expect(parseUrlSkipSteps('')).toEqual({ error: 'no steps' });
    expect(parseUrlSkipSteps('?u =eval')).toHaveProperty('error');
    expect(parseUrlSkipSteps('/(/')).toHaveProperty('error');
    expect(parseUrlSkipSteps('&0')).toHaveProperty('error');
  });

  it('extracts the target', () => {
    expect(applyUrlSkip('https://r.example/?u=https%3A%2F%2Fa.example%2Fx', ['?u'])).toBe(
      'https://a.example/x',
    );
    expect(applyUrlSkip('https://r.example/?a=1&b=2', ['?c'])).toBeNull();
    const b64 = btoa('https://b.example/p');
    expect(applyUrlSkip(`https://r.example/go?d=${b64}`, ['?d', '-base64'])).toBe('https://b.example/p');
    expect(applyUrlSkip('https://r.example/to/c.example/x', ['/\\/to\\/(.+)/', '+https'])).toBe(
      'https://c.example/x',
    );
    expect(applyUrlSkip('https://r.example/#https://d.example/', ['#'])).toBe('https://d.example/');
    expect(applyUrlSkip('https://r.example/?https%3A%2F%2Fe.example%2F', ['&1'])).toBe('https://e.example/');
    expect(
      applyUrlSkip('https://r.example/%68ttps%3A%2F%2Ff.example', ['/example\\/(.+)/', '-uricomponent']),
    ).toBe('https://f.example/');
  });

  it('refuses non-web targets and blocked pages unless -blocked', () => {
    expect(applyUrlSkip('https://r.example/?u=javascript:alert(1)', ['?u'])).toBeNull();
    expect(applyUrlSkip('https://r.example/?u=data:text/html,x', ['?u'])).toBeNull();
    expect(applyUrlSkip('https://r.example/?u=https://a.example/', ['?u'], true)).toBeNull();
    expect(applyUrlSkip('https://r.example/?u=https://a.example/', ['?u', '-blocked'], true)).toBe(
      'https://a.example/',
    );
    expect(applyUrlSkip('not a url', ['?u'])).toBeNull();
  });
});
