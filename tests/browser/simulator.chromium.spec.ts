import { expect, test } from './fixtures.ts';
import { rpc, waitReady } from './helpers.ts';

/** Phase 9: the rule simulator on Chromium Standard (Chromium's own matcher, and NoAd's DNR model). */

type Sim = {
  before: { kind: string } | null;
  chromium: { action: string; source: string; rule: { rulesetId: string; text: string } | null } | null;
  notes: { target: string; code: string }[];
  draft: { rules: number; problems: unknown[] } | null;
};

test('rules.simulate: Chromium answers, draft rules use the model, pause comes first', async ({
  openExtensionPage,
}) => {
  const ui = await openExtensionPage('dashboard.html');
  await waitReady(ui);
  const request = {
    url: 'https://cdn.example.org/adserver.js',
    type: 'script',
    initiator: 'https://news.example.org/',
  };

  const live = (await rpc(ui, 'rules.simulate', { request })) as Sim;
  expect(live.chromium?.action).toBe('block');
  expect(live.chromium?.source).toBe('browser');
  expect(live.chromium?.rule?.rulesetId).toBe('easylist');
  expect(live.before).toBeNull();

  const model = (await rpc(ui, 'rules.simulate', { request, model: true })) as Sim;
  expect(model.chromium?.source).toBe('model');
  expect(model.chromium?.action).toBe('block');

  const draft = (await rpc(ui, 'rules.simulate', {
    request,
    draft: '@@||cdn.example.org^\n||x.test^$nonsense-option',
  })) as Sim;
  expect(draft.chromium?.action).toBe('allow');
  expect(draft.chromium?.rule?.rulesetId).toBe('draft');
  expect(draft.draft?.rules).toBe(1);
  expect(draft.draft?.problems.length).toBe(1);

  const clean = (await rpc(ui, 'rules.simulate', {
    request: { url: 'https://news.example.org/style.css', type: 'stylesheet' },
  })) as Sim;
  expect(clean.chromium?.action).toBe('none');

  await rpc(ui, 'protection.pauseSite', { hostname: 'news.example.org', paused: true });
  const paused = (await rpc(ui, 'rules.simulate', { request })) as Sim;
  expect(paused.before?.kind).toBe('paused');
});
