/**
 * Product identity. User-facing text uses these constants; lowercase `noad`
 * remains only in code identifiers (package names, CLI command, add-on ID).
 */
export const BRAND = {
  name: 'NoAd',
  fullName: 'Not One Ad Displayed',
  tagline: 'No ads. No trackers. No compromises.',
  pillars: ['Ad blocking', 'Privacy', 'Security', 'Control'],
} as const;

/** Codename of the current major release line (3.x). */
export const RELEASE_CODENAME = 'CHAMELEON';

/** The author and the project's home, as shown in Dashboard → About. */
export const PROJECT = {
  author: '0xViKi',
  authorUrl: 'https://github.com/0xViKi',
  sourceUrl: 'https://github.com/0xViKi/noad',
  changelogUrl: 'https://github.com/0xViKi/noad/blob/main/CHANGELOG.md',
  issuesUrl: 'https://github.com/0xViKi/noad/issues/new',
} as const;
