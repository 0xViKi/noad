import type { CapabilityReport } from '@noad/shared-types';
import { LevelBadge } from '@noad/ui-components';

export function CapabilityList({ report }: { report: CapabilityReport }) {
  return (
    <ul className="divide-line divide-y" data-testid="capability-list">
      {report.entries.map((e) => (
        <li
          key={e.id}
          className="flex items-start justify-between gap-4 py-2.5"
          data-capability={e.id}
          data-level={e.level}
        >
          <div className="min-w-0">
            <div className="text-text text-sm font-medium">{e.label}</div>
            <div className="text-muted text-xs">{e.detail}</div>
          </div>
          <LevelBadge level={e.level} />
        </li>
      ))}
    </ul>
  );
}

export function DnrLimitsTable({ report }: { report: CapabilityReport }) {
  const l = report.dnrLimits;
  if (!l)
    return <p className="text-muted text-sm">declarativeNetRequest is not available in this browser.</p>;
  const rows: Array<[string, number | null]> = [
    ['Static rulesets (declared / enabled)', null],
    ['Guaranteed static rules', l.guaranteedMinimumStaticRules],
    ['Dynamic rules', l.maxDynamicRules],
    ['Unsafe dynamic rules (redirect, headers)', l.maxUnsafeDynamicRules],
    ['Session rules', l.maxSessionRules],
    ['Regex rules', l.maxRegexRules],
  ];
  const fmt = (n: number | null) => (n === null ? 'n/a' : n.toLocaleString());
  return (
    <table className="w-full text-sm" data-testid="dnr-limits">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-line border-b last:border-0">
            <td className="text-muted py-1.5 pr-4">{label}</td>
            <td className="text-text py-1.5 text-right font-mono whitespace-nowrap">
              {value === null && label.startsWith('Static')
                ? `${fmt(l.maxStaticRulesets)} / ${fmt(l.maxEnabledStaticRulesets)}`
                : fmt(value)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
