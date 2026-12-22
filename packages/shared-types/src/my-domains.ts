/** Dashboard → Blocked domains: domains the user blocks, by kind. */
export const DOMAIN_KINDS = ['ads', 'privacy', 'malware'] as const;
export type DomainKind = (typeof DOMAIN_KINDS)[number];

/** How many domains a person may block (all kinds together). */
export const MAX_MY_DOMAINS = 10_000;

export interface MyDomain {
  domain: string;
  kind: DomainKind;
}

export interface MyDomainsView {
  domains: MyDomain[];
  max: number;
}

export interface MyDomainsChange {
  view: MyDomainsView;
  /** Entries not added, with the reason. */
  refused: { input: string; reason: string }[];
}
