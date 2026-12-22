import { CATALOG, GENERATED_LISTS, MY_DOMAIN_LISTS } from '@noad/catalog';
import type { BlockReason } from '@noad/shared-types';

const TITLES = new Map([
  ...CATALOG.map((e) => [e.id, e.title] as const),
  ...GENERATED_LISTS.map((g) => [g.id, g.title] as const),
  ...Object.values(MY_DOMAIN_LISTS).map((l) => [l.id, l.title] as const),
]);

/** A list's title for people: catalogue title, "My filters", "Custom list", or the id. */
export function listTitle(id: string | null): string | null {
  if (id === null) return null;
  if (id === 'custom-myfilters') return 'My filters';
  return TITLES.get(id) ?? (id.startsWith('custom-') ? 'Custom list' : id);
}

/** The rule (as written or described), its list and line, and how NoAd knows. */
export function ReasonView({ reason, testId }: { reason: BlockReason; testId?: string }) {
  const list = listTitle(reason.listId);
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <code className="bg-surface2 text-text block overflow-x-auto px-2 py-1 font-mono text-sm break-all">
        {reason.text}
      </code>
      <p className="text-muted text-xs">
        {reason.kind === 'site' ? 'Your site settings' : list ? `List: ${list}` : 'A NoAd rule'}
        {reason.line !== null && ` · line ${reason.line}`}
        {reason.inferred && ' · worked out afterwards (inferred)'}
      </p>
    </div>
  );
}
