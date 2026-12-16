import { describe, expect, it } from 'vitest';
import { isAntiAdblockText } from './anti-adblock.ts';

describe('anti-adblock message detection', () => {
  it.each([
    'Ad blocker detected',
    'AdBlock Detected!',
    'We have noticed that you are using an ad blocker.',
    "It looks like you're using an ad blocker. Please disable your ad blocker to continue.",
    'Please turn off your adblocker and reload the page.',
    'Please whitelist our site in your ad blocker.',
    'Adblocker erkannt – bitte deaktivieren Sie Ihren Werbeblocker.',
    'Veuillez désactiver votre bloqueur de publicité.',
    'Bloqueador de anuncios detectado',
  ])('flags %j', (t) => expect(isAntiAdblockText(t)).toBe(true));

  it.each([
    'Subscribe to our newsletter',
    'Ad blockers are popular: about 30% of readers use one, according to a survey.',
    'Download the best ad blocker for your browser',
    'Advertisement',
    // Long prose that mentions the phrase does not count.
    `${'An article about the web. '.repeat(20)}Sites often say "ad blocker detected".`,
  ])('ignores %j', (t) => expect(isAntiAdblockText(t)).toBe(false));
});
