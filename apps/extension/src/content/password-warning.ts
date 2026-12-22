/**
 * Password-field warning (S6), in the content script. The first time a
 * password field in this frame gets focus, NoAd asks the background about
 * the frame's site and, if needed, shows a banner at the top of the frame
 * (closed shadow root, so the page cannot read or restyle it). When a
 * password is typed, the site is remembered as one you use passwords on.
 */
import type { PasswordCheck } from '@noad/shared-types';
import type { Send } from '@noad/cosmetic-engine/content';

const isPassword = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && t.type === 'password';

const TEXT: Record<PasswordCheck['kind'], (c: PasswordCheck) => [string, string]> = {
  lookalike: (c) => [
    'Is this the real site?',
    `This is ${c.site}. It looks like ${c.imitates ?? 'another site'}, but it is a different site. Do not type your password unless you are sure.`,
  ],
  insecure: (c) => [
    'This page is not encrypted',
    `${c.site} sends what you type without encryption (http). Others on the network can read your password.`,
  ],
  new: (c) => [
    'New site for a password',
    `You have not used a password on ${c.site} before. Check the address before you type it.`,
  ],
};

function show(doc: Document, check: PasswordCheck): void {
  const host = doc.createElement('div');
  host.setAttribute('data-noad-password-warning', '');
  host.setAttribute('data-kind', check.kind);
  host.style.cssText =
    'all:initial;position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(560px,calc(100vw - 16px));';
  const root = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  const strong = check.kind !== 'new';
  style.textContent = `
    .box{font:14px/1.45 system-ui,sans-serif;background:#12151c;color:#e6e9ef;border:2px solid ${strong ? '#ff4d5e' : '#f5b83d'};
      border-radius:8px;padding:10px 12px;box-shadow:0 6px 24px rgba(0,0,0,.4);display:flex;gap:12px;align-items:flex-start}
    b{display:block;margin-bottom:2px;color:${strong ? '#ff8a95' : '#ffd27a'}}
    small{display:block;color:#9aa4b2;margin-top:4px}
    button{font:inherit;background:#2a3040;color:#e6e9ef;border:1px solid #3b4357;border-radius:6px;padding:4px 10px;cursor:pointer}`;
  const box = doc.createElement('div');
  box.className = 'box';
  box.setAttribute('role', strong ? 'alert' : 'status');
  const text = doc.createElement('div');
  const [title, body] = TEXT[check.kind](check);
  const b = doc.createElement('b');
  b.textContent = title;
  const p = doc.createElement('span');
  p.textContent = body;
  const by = doc.createElement('small');
  by.textContent = 'NoAd password warning';
  text.append(b, p, by);
  const ok = doc.createElement('button');
  ok.type = 'button';
  ok.textContent = 'OK';
  ok.addEventListener('click', () => host.remove());
  box.append(text, ok);
  root.append(style, box);
  (doc.body ?? doc.documentElement).append(host);
  if (!strong) setTimeout(() => host.remove(), 20_000);
}

export function watchPasswordFields(doc: Document, send: Send): void {
  let checked = false;
  let used = false;
  doc.addEventListener(
    'focusin',
    (e) => {
      if (checked || !isPassword(e.target)) return;
      checked = true;
      void send<PasswordCheck | null>('password.check', {}).then((c) => {
        if (c) show(doc, c);
      });
    },
    true,
  );
  doc.addEventListener(
    'change',
    (e) => {
      if (used || !isPassword(e.target) || e.target.value === '') return;
      used = true;
      void send('password.used', {});
    },
    true,
  );
}
