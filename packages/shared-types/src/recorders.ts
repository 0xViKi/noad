/**
 * Session-recording services (P8): scripts that record what you do on a page
 * (mouse moves, clicks, scrolling, often typing) and replay it for the site
 * owner. NoAd warns when a page loads one, and can block them (NoAd's
 * "session recorders" list, third-party requests only, so the vendors' own
 * sites work).
 */
export const SESSION_RECORDERS = [
  { id: 'hotjar', name: 'Hotjar', domains: ['hotjar.com', 'hotjar.io'] },
  { id: 'fullstory', name: 'FullStory', domains: ['fullstory.com'] },
  { id: 'clarity', name: 'Microsoft Clarity', domains: ['clarity.ms'] },
  {
    id: 'logrocket',
    name: 'LogRocket',
    domains: ['logrocket.io', 'lr-ingest.io', 'lr-ingest.com', 'lr-in.com', 'lr-in-prod.com'],
  },
  { id: 'mouseflow', name: 'Mouseflow', domains: ['mouseflow.com'] },
  { id: 'smartlook', name: 'Smartlook', domains: ['smartlook.com', 'smartlook.cloud'] },
  { id: 'inspectlet', name: 'Inspectlet', domains: ['inspectlet.com'] },
  { id: 'luckyorange', name: 'Lucky Orange', domains: ['luckyorange.com', 'luckyorange.net'] },
  { id: 'crazyegg', name: 'Crazy Egg', domains: ['crazyegg.com'] },
  { id: 'contentsquare', name: 'Contentsquare', domains: ['contentsquare.net', 'clicktale.net'] },
  { id: 'quantummetric', name: 'Quantum Metric', domains: ['quantummetric.com'] },
  { id: 'glassbox', name: 'Glassbox', domains: ['glassboxdigital.io'] },
  { id: 'sessioncam', name: 'SessionCam', domains: ['sessioncam.com'] },
  { id: 'decibel', name: 'Decibel', domains: ['decibelinsight.net'] },
] as const;

export type SessionRecorderId = (typeof SESSION_RECORDERS)[number]['id'];
export const SESSION_RECORDER_IDS = SESSION_RECORDERS.map((r) => r.id) as unknown as readonly [
  SessionRecorderId,
  ...SessionRecorderId[],
];

const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** The recorder a host belongs to, or null. */
export function recorderOfHost(host: string): SessionRecorderId | null {
  const h = host.toLowerCase();
  return SESSION_RECORDERS.find((r) => r.domains.some((d) => onDomain(h, d)))?.id ?? null;
}

/** Recorders loaded by a page at `pageHost`, from the addresses it requested (its own vendor site excluded). */
export function recordersIn(pageHost: string, urls: Iterable<string>): SessionRecorderId[] {
  const found = new Set<SessionRecorderId>();
  for (const u of urls) {
    let host: string;
    try {
      host = new URL(u).hostname;
    } catch {
      continue;
    }
    const id = recorderOfHost(host);
    if (id === null) continue;
    const vendor = SESSION_RECORDERS.find((r) => r.id === id)!;
    if (vendor.domains.some((d) => onDomain(pageHost.toLowerCase(), d))) continue;
    found.add(id);
  }
  return [...found];
}

export function recorderName(id: string): string {
  return SESSION_RECORDERS.find((r) => r.id === id)?.name ?? id;
}
