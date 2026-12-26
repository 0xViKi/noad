/**
 * Dashboard → About: the author, this build, NoAd's promises and the credits
 * for everything NoAd ships. The page loads nothing from the internet: the
 * author's picture is a file in the extension; links open only on a click.
 */
import { useEffect, useState } from 'react';
import type { CapabilityReport } from '@noad/shared-types';
import { PROJECT, RELEASE_CODENAME } from '@noad/shared-types';
import { Panel } from '@noad/ui-components';
import { api, rpc } from './shared/rpc.ts';

const TARGET_NAME: Record<CapabilityReport['target'], string> = {
  chromium: 'Chromium Standard',
  'chromium-full': 'Chromium Full',
  firefox: 'Firefox',
};

/** Everything NoAd ships that others made (see THIRD_PARTY_NOTICES.md). */
export const CREDITS: readonly {
  group: string;
  items: readonly { name: string; by: string; licence: string; url: string }[];
}[] = [
  {
    group: 'Filter lists',
    items: [
      {
        name: "EasyList, EasyPrivacy, Fanboy's Annoyance List",
        by: 'The EasyList authors',
        licence: 'GPL-3.0 / CC BY-SA 3.0',
        url: 'https://easylist.to/',
      },
      {
        name: 'uBlock filters (8 lists)',
        by: 'uBlock Origin contributors (uAssets)',
        licence: 'GPL-3.0',
        url: 'https://github.com/uBlockOrigin/uAssets',
      },
      {
        name: 'AdGuard URL Tracking',
        by: 'AdGuard Software Ltd and contributors',
        licence: 'GPL-3.0',
        url: 'https://github.com/AdguardTeam/AdguardFilters',
      },
      {
        name: 'Unified hosts',
        by: 'Steven Black and the sources it merges',
        licence: 'MIT',
        url: 'https://github.com/StevenBlack/hosts',
      },
      {
        name: 'URLhaus and Phishing URL blocklists',
        by: 'Ming Di Leom (malware-filter); data from abuse.ch, PhishTank, OpenPhish, IPThreat',
        licence: 'CC0-1.0 + MIT',
        url: 'https://gitlab.com/malware-filter',
      },
      {
        name: "HaGeZi's Fake and Multi PRO",
        by: 'Gerd Hagezi and contributors',
        licence: 'GPL-3.0',
        url: 'https://github.com/hagezi/dns-blocklists',
      },
      {
        name: 'Scam Blocklist',
        by: 'durablenapkin and contributors',
        licence: 'MIT',
        url: 'https://github.com/durablenapkin/scamblocklist',
      },
      {
        name: 'NoCoin',
        by: 'Hosh Sadiq and contributors',
        licence: 'MIT',
        url: 'https://github.com/hoshsadiq/adblock-nocoin-list',
      },
    ],
  },
  {
    group: 'Scriptlets and redirects',
    items: [
      {
        name: 'uBlock Origin 1.77.4',
        by: 'Raymond Hill and contributors',
        licence: 'GPL-3.0',
        url: 'https://github.com/gorhill/uBlock',
      },
    ],
  },
  {
    group: 'Software',
    items: [
      { name: 'React', by: 'Meta Platforms, Inc. and affiliates', licence: 'MIT', url: 'https://react.dev/' },
      { name: 'Valibot', by: 'Fabian Hiller', licence: 'MIT', url: 'https://valibot.dev/' },
      {
        name: 'Readability',
        by: 'Arc90 Inc, Mozilla and contributors',
        licence: 'Apache-2.0',
        url: 'https://github.com/mozilla/readability',
      },
      {
        name: 'CodeMirror and Lezer',
        by: 'Marijn Haverbeke and others',
        licence: 'MIT',
        url: 'https://codemirror.net/',
      },
      {
        name: 'tldts',
        by: 'Thomas Parisot, Rémi Berson',
        licence: 'MIT',
        url: 'https://github.com/remusao/tldts',
      },
      { name: 'Tailwind CSS', by: 'Tailwind Labs, Inc.', licence: 'MIT', url: 'https://tailwindcss.com/' },
    ],
  },
  {
    group: 'Fonts',
    items: [
      {
        name: 'Space Grotesk, Inter, JetBrains Mono, Literata, Atkinson Hyperlegible Next, Rajdhani, Exo 2',
        by: 'Their project authors, via Fontsource',
        licence: 'OFL-1.1',
        url: 'https://fontsource.org/',
      },
    ],
  },
];

const PROMISES = [
  ['No telemetry', 'Nothing about you or your browsing is sent anywhere.'],
  ['No account', 'No sign-in, and no server of its own.'],
  ['Local-first', 'Your data stays in this browser, and you can delete it.'],
] as const;

function ExtLink({ href, children, testId }: { href: string; children: React.ReactNode; testId?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className="chamfer-sm bg-surface2 border-line text-text hover:border-accent inline-flex items-center gap-2 border px-3 py-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase"
    >
      {children}
    </a>
  );
}

export function AboutPage() {
  const [caps, setCaps] = useState<CapabilityReport | null>(null);
  useEffect(() => {
    rpc.call('capabilities.get').then(setCaps, () => setCaps(null));
  }, []);
  const version = api.runtime.getManifest().version;
  const browser = caps?.browser;
  return (
    <div className="flex flex-col gap-6" data-testid="about">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">About</h1>
        <p className="text-muted text-sm">Who makes NoAd, this build, and the work it stands on.</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <Panel title="Author">
          <div className="flex flex-col gap-4" data-testid="about-author">
            <div className="flex items-center gap-4">
              <svg
                viewBox="-6 -6 112 116"
                className="size-24 shrink-0"
                role="img"
                aria-label={`${PROJECT.author}'s picture`}
              >
                <defs>
                  <clipPath id="about-hex">
                    <path d="M50 3 L93 27 L93 77 L50 101 L7 77 L7 27 Z" />
                  </clipPath>
                </defs>
                <image
                  href="/author/0xviki.png"
                  x="3"
                  y="3"
                  width="94"
                  height="98"
                  preserveAspectRatio="xMidYMid slice"
                  clipPath="url(#about-hex)"
                />
                <path
                  d="M50 3 L93 27 L93 77 L50 101 L7 77 L7 27 Z"
                  fill="none"
                  className="stroke-volt"
                  strokeWidth="4"
                  pathLength={100}
                  strokeDasharray="60 100"
                />
                <path
                  d="M50 3 L93 27 L93 77 L50 101 L7 77 L7 27 Z"
                  fill="none"
                  className="stroke-cyan"
                  strokeWidth="4"
                  pathLength={100}
                  strokeDasharray="38 100"
                  strokeDashoffset={-61}
                />
              </svg>
              <div className="flex flex-col gap-1">
                <p
                  className="font-display text-text text-3xl font-bold tracking-wide"
                  data-testid="about-handle"
                >
                  0x<span className="text-volt light:text-text">ViKi</span>
                </p>
                <p className="text-muted font-mono text-xs">Author and maintainer of NoAd</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <ExtLink href={PROJECT.authorUrl} testId="about-github">
                GitHub · {PROJECT.author}
              </ExtLink>
            </div>
            <p className="text-muted text-xs">
              Links open in a new tab. This page loads nothing from the internet; the picture is saved in the
              extension.
            </p>
          </div>
        </Panel>
        <Panel title="NoAd">
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm" data-testid="about-build">
              <dt className="text-muted">Version</dt>
              <dd className="text-text font-semibold" data-testid="about-version">
                {version} · {RELEASE_CODENAME}
              </dd>
              <dt className="text-muted">Build</dt>
              <dd className="text-text font-semibold">{caps ? TARGET_NAME[caps.target] : '…'}</dd>
              <dt className="text-muted">Browser</dt>
              <dd className="text-text font-semibold">
                {browser
                  ? `${browser.name} ${browser.majorVersion ?? ''}${browser.engineVersion !== null && browser.engineVersion !== browser.majorVersion ? ` (Chromium ${browser.engineVersion})` : ''}`
                  : '…'}
              </dd>
              <dt className="text-muted">Licence</dt>
              <dd className="text-text font-semibold">GPL-3.0-or-later</dd>
              <dt className="text-muted">Source code</dt>
              <dd>
                <a
                  href={PROJECT.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent font-semibold underline-offset-2 hover:underline"
                >
                  github.com/0xViKi/noad
                </a>
              </dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              <ExtLink href={PROJECT.changelogUrl}>What&apos;s new</ExtLink>
              <ExtLink href={PROJECT.issuesUrl} testId="about-report">
                Report a problem
              </ExtLink>
            </div>
            <p className="text-muted text-xs">
              Report a problem opens a new issue on GitHub in your browser. NoAd sends nothing by itself.
            </p>
          </div>
        </Panel>
      </div>
      {/* The colour opposite to the accent, so the promises stand out in every theme. */}
      <Panel title="Promises">
        <ul className="grid gap-2 sm:grid-cols-3">
          {PROMISES.map(([title, text]) => (
            <li key={title} className="border-paused bg-surface2 border-l-2 px-3 py-2">
              <p className="font-display text-paused text-xs font-semibold tracking-[0.12em] uppercase">
                {title}
              </p>
              <p className="text-muted text-sm">{text}</p>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Credits · thank you">
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2" data-testid="about-credits">
          {CREDITS.map((g) => (
            <section key={g.group} className="flex flex-col gap-2">
              <h3 className="font-display text-volt light:text-text text-[11px] font-semibold tracking-[0.16em] uppercase">
                {g.group}
              </h3>
              <ul className="flex flex-col gap-2">
                {g.items.map((i) => (
                  <li key={i.name} className="grid grid-cols-[1fr_auto] gap-x-3 text-sm">
                    <a
                      href={i.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-text hover:text-accent underline-offset-2 hover:underline"
                    >
                      {i.name}
                    </a>
                    <span className="text-muted font-mono text-[11px] whitespace-nowrap">{i.licence}</span>
                    <span className="text-muted col-span-2 text-xs">{i.by}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <p className="text-muted mt-4 text-xs">
          The full licence texts ship in the extension package (the licenses folder and
          THIRD_PARTY_NOTICES.md). Tools used only to build and test NoAd are listed in the README.
        </p>
      </Panel>
    </div>
  );
}
