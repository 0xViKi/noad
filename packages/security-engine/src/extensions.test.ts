import { describe, expect, it } from 'vitest';
import { auditExtension, auditExtensions } from './extensions.ts';

const base = { enabled: true, type: 'extension', installType: 'normal' };

describe('extension audit', () => {
  it('rates broad, script-capable access above a small, store-installed extension', () => {
    const big = auditExtension({
      ...base,
      id: 'a',
      name: 'Coupons',
      permissions: ['scripting', 'cookies', 'storage'],
      hostPermissions: ['<all_urls>'],
      updateUrl: 'https://clients2.google.com/service/update2/crx',
    });
    expect(big.level).toBe('medium');
    expect(big.risks.map((r) => r.code)).toEqual(['all-sites', 'perm-cookies', 'perm-scripting']);
    const small = auditExtension({ ...base, id: 'b', name: 'Timer', permissions: ['storage', 'alarms'] });
    expect(small).toMatchObject({ level: null, risks: [] });
  });

  it('flags the debugger, side-loading and updates from outside a store', () => {
    expect(auditExtension({ ...base, id: 'd', name: 'D', permissions: ['debugger'] }).level).toBe('high');
    expect(auditExtension({ ...base, id: 's', name: 'S', installType: 'sideload' }).risks[0]?.code).toBe(
      'sideload',
    );
    expect(
      auditExtension({ ...base, id: 'o', name: 'O', updateUrl: 'https://updates.example/crx.xml' }).risks[0]
        ?.code,
    ).toBe('off-store');
    expect(auditExtension({ ...base, id: 'u', name: 'U', installType: 'development' }).risks[0]?.code).toBe(
      'unpacked',
    );
  });

  it('leaves out NoAd itself and themes, and puts enabled, riskier ones first', () => {
    const list = auditExtensions(
      [
        { ...base, id: 'self', name: 'NoAd', hostPermissions: ['<all_urls>'] },
        { ...base, id: 't', name: 'Dark', type: 'theme' },
        { ...base, id: 'x', name: 'Quiet', enabled: false, permissions: ['debugger'] },
        { ...base, id: 'y', name: 'Busy', permissions: ['cookies'] },
        { ...base, id: 'z', name: 'Alpha' },
      ],
      'self',
    );
    expect(list.map((a) => a.id)).toEqual(['y', 'z', 'x']);
  });
});
