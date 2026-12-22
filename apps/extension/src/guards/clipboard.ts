/**
 * Clipboard guard (page world, document start).
 *
 * - The page can write to the clipboard (`navigator.clipboard.write`,
 *   `writeText`, `document.execCommand('copy')`) only right after a click or
 *   key press.
 * - Crypto-address swaps: when you copy a cryptocurrency address and the page
 *   puts a different address on the clipboard, you get what you selected.
 */
import { replaceMethod } from './native.ts';

(() => {
  const active = (): boolean =>
    (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? false;
  const refused = () =>
    Promise.reject(new DOMException('Clipboard write without a click refused by NoAd', 'NotAllowedError'));

  /** Bitcoin (legacy and bech32), Ethereum-style, Litecoin, Tron, Monero, Solana addresses. */
  const ADDRESS =
    /^(?:(?:bc1|tb1)[02-9ac-hj-np-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34}|0x[0-9a-fA-F]{40}|[LM][1-9A-HJ-NP-Za-km-z]{26,33}|ltc1[02-9ac-hj-np-z]{11,87}|T[1-9A-HJ-NP-Za-km-z]{33}|4[0-9AB][1-9A-HJ-NP-Za-km-z]{93}|[1-9A-HJ-NP-Za-km-z]{32,44})$/;
  const isAddress = (s: string): boolean => ADDRESS.test(s.trim());
  const selected = (): string => document.getSelection()?.toString().trim() ?? '';
  /** The text to put on the clipboard instead of `text`, or null to keep it. */
  const swapFix = (text: string): string | null => {
    const sel = selected();
    return isAddress(sel) && isAddress(text) && text.trim() !== sel ? sel : null;
  };

  const clip = window.Clipboard?.prototype;
  replaceMethod(
    clip,
    'writeText',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        if (!active()) return refused();
        const fix = swapFix(String(args[0]));
        if (fix !== null) console.warn('NoAd clipboard guard: address swap stopped');
        return original.apply(this, fix === null ? args : [fix]);
      },
  );
  replaceMethod(
    clip,
    'write',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        return active() ? original.apply(this, args) : refused();
      },
  );
  replaceMethod(
    window.Document?.prototype,
    'execCommand',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        const cmd = String(args[0]).toLowerCase();
        if ((cmd === 'copy' || cmd === 'cut') && !active()) return false;
        return original.apply(this, args);
      },
  );
  // A copy handler that replaces the selected address with another one.
  replaceMethod(
    window.DataTransfer?.prototype,
    'setData',
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        const type = String(args[0]).toLowerCase();
        if (type === 'text/plain' || type === 'text') {
          const fix = swapFix(String(args[1]));
          if (fix !== null) {
            console.warn('NoAd clipboard guard: address swap stopped');
            return original.call(this, args[0], fix);
          }
        }
        return original.apply(this, args);
      },
  );
})();
