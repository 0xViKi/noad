import type { ProtectionState, SitePolicy, SitePolicyPatch } from '@noad/shared-types';
import { defaultSitePolicy, sitePolicyFor } from '@noad/shared-types';
import { PowerSwitch } from '@noad/ui-components';

/** The switches a site can change, in display order. */
export const SITE_SETTINGS: readonly {
  key: keyof SitePolicyPatch;
  label: string;
  hint: string;
  /** True when the switch blocks something when on (cosmetic is the reverse). */
  blocks: boolean;
}[] = [
  {
    key: 'scripts',
    label: 'Block scripts',
    hint: 'All scripts, inline ones too. Many sites need them.',
    blocks: true,
  },
  {
    key: 'thirdParty',
    label: 'Block third-party requests',
    hint: 'Everything loaded from other sites.',
    blocks: true,
  },
  { key: 'frames', label: 'Block frames', hint: 'Embedded pages: videos, widgets, comments.', blocks: true },
  { key: 'images', label: 'Block images', hint: 'Every image on the site.', blocks: true },
  {
    key: 'cosmetic',
    label: 'Cosmetic filtering',
    hint: 'Hide leftover ad boxes; anti-adblock fixes.',
    blocks: false,
  },
];

/** How site settings find a page's site, in words (null when exact). */
export function scopeNote(scope: ProtectionState['siteScope']): string | null {
  return scope === 'initiator'
    ? 'This browser version cannot tell NoAd the top-level page of a request. Site settings apply to requests the site itself makes, not to those from other sites’ frames on it.'
    : null;
}

/** Remaining time of a temporary pause, in words. */
export function untilText(until: number, now: number): string {
  const min = Math.max(1, Math.round((until - now) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

/** The settings for `hostname`: the covering policy, or the defaults. */
export function effectivePolicy(
  state: ProtectionState,
  hostname: string,
): { policy: SitePolicy; own: boolean } {
  const p = sitePolicyFor(state.settings.sites, hostname);
  return p ? { policy: p, own: true } : { policy: defaultSitePolicy(hostname), own: false };
}

export function SiteSwitches({
  policy,
  disabled,
  onChange,
  testPrefix,
}: {
  policy: SitePolicy;
  disabled: boolean;
  onChange: (patch: SitePolicyPatch) => void;
  testPrefix: string;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {SITE_SETTINGS.map((s) => {
        const on = policy[s.key] === true;
        return (
          <li
            key={s.key}
            className="flex items-center justify-between gap-3"
            data-testid={`${testPrefix}-${s.key}`}
          >
            <div className="min-w-0">
              <p className="text-text text-sm">{s.label}</p>
              <p className="text-muted text-xs">{s.hint}</p>
            </div>
            <PowerSwitch
              size="sm"
              on={on}
              disabled={disabled}
              label={`${s.label} on ${policy.host}`}
              onChange={(next) => onChange({ [s.key]: next })}
            />
          </li>
        );
      })}
    </ul>
  );
}
