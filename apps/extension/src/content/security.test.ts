import { AUDITED_PERMISSIONS, SecurityFactsSchema } from '@noad/shared-types';
import { DOMParser } from 'linkedom';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS, passwordForms, permissionStates, resourceFacts } from './security.ts';

function doc(html: string, url: string): Document {
  const d = new DOMParser().parseFromString(
    `<!doctype html><html><body>${html}</body></html>`,
    'text/html',
  ) as unknown as Document;
  Object.defineProperty(d, 'URL', { value: url });
  return d;
}

describe('content security facts', () => {
  it('uses the same permission list as the schema', () => {
    expect(PERMISSIONS).toEqual(AUDITED_PERMISSIONS);
  });

  it('finds password forms and their actions', () => {
    const d = doc(
      `<form id="a" action="https://auth.example/post"><input type="password"><input type="PASSWORD"></form>
       <form id="b"><input type="password"></form>
       <form><input type="text"></form>
       <input type="password">`,
      'https://shop.example/login',
    );
    // linkedom does not resolve form.action; give it what the browser gives.
    for (const f of d.querySelectorAll('form')) {
      const raw = f.getAttribute('action');
      Object.defineProperty(f, 'action', { value: raw === null ? d.URL : new URL(raw, d.URL).href });
    }
    for (const i of d.querySelectorAll('input'))
      Object.defineProperty(i, 'form', { value: i.closest('form') });
    expect(passwordForms(d)).toEqual([
      { action: 'https://auth.example/post', hasPassword: true },
      { action: 'https://shop.example/login', hasPassword: true },
      { action: null, hasPassword: true },
    ]);
  });

  it('lists other hosts and counts HTTP resources on an HTTPS page', () => {
    const d = doc(
      '<img src="http://img.example/a.png"><script src="https://cdn.example/x.js"></script>',
      'https://shop.example/',
    );
    const r = resourceFacts(d, [
      { name: 'https://shop.example/app.js' },
      { name: 'https://cdn.example/x.js' },
      { name: 'http://img.example/a.png' },
      { name: 'data:image/png;base64,AA' },
      { name: 'not a url' },
    ]);
    expect(r.hosts.sort()).toEqual(['cdn.example', 'img.example']);
    expect(r.mixed).toBe(1);
    expect(resourceFacts(doc('', 'http://shop.example/'), [{ name: 'http://a.example/' }]).mixed).toBe(0);
  });

  it('reads permission states and marks unknown names as unsupported', async () => {
    const states = await permissionStates({
      query: ({ name }) =>
        name === 'geolocation'
          ? Promise.resolve({ state: 'granted' })
          : name === 'midi'
            ? Promise.reject(new TypeError('unknown'))
            : Promise.resolve({ state: 'prompt' }),
    });
    expect(states.geolocation).toBe('granted');
    expect(states.midi).toBe('unsupported');
    expect(states.camera).toBe('prompt');
    expect(Object.keys(await permissionStates(undefined))).toHaveLength(PERMISSIONS.length);
  });

  it('produces facts the RPC schema accepts', async () => {
    const d = doc('<form><input type="password"></form>', 'https://shop.example/');
    for (const i of d.querySelectorAll('input'))
      Object.defineProperty(i, 'form', { value: i.closest('form') });
    const facts = {
      forms: passwordForms(d),
      ...resourceFacts(d, []),
      permissions: await permissionStates(undefined),
    };
    expect(v.safeParse(SecurityFactsSchema, facts).success).toBe(true);
  });
});
