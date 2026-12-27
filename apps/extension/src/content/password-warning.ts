/**
 * Password-field warning (S6), in the content script. The first time a
 * password field in this frame gets focus, NoAd asks the background about
 * the frame's site. The warning shows on the main page (password-notice.ts):
 * the background sends it there, or hands it back when this frame must show it
 * itself. When a password is typed, the site is remembered as one you use
 * passwords on.
 */
import type { PasswordNoticeMessage } from '@noad/shared-types';
import type { Send } from '@noad/cosmetic-engine/content';

const isPassword = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && t.type === 'password';

export function watchPasswordFields(doc: Document, send: Send, show: (message: unknown) => void): void {
  let checked = false;
  let used = false;
  doc.addEventListener(
    'focusin',
    (e) => {
      if (checked || !isPassword(e.target)) return;
      checked = true;
      void send<PasswordNoticeMessage | null>('password.check', {}).then((c) => {
        if (c) show(c);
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
