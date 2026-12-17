# ADR-0007: Statistics are aggregates only, kept 30 days

- Status: Accepted (product owner)
- Decision:
  - Persist daily aggregates only: counts by category, list and blocked third-party domain. No first-party URLs and no browsing history. Retention defaults to 30 days (configurable).
  - One-click clear. Automatic oldest-first pruning when the storage budget is exceeded (default 200 MB), with a notification. Lists and configuration are never pruned.
  - The request logger is memory-only.
  - Per-site breakdown is opt-in.

## Addendum (Phase 8)

- Retention is a Settings choice (7, 30, 90, 180 or 365 days); a shorter time deletes older days at once.
- The per-site breakdown (which blocked domains were seen on which sites, for the tracker graph) is off by default and turned on in Settings or in Statistics. Turning it off deletes that data. When the size budget is tight, site data is dropped first.
- Opt-in list recommendations keep counts only (pages, pages with a consent banner, pages per language), never addresses or sites. Turning them off deletes the counts.
- The activity log keeps at most 500 entries (list updates and failures, threats, risky downloads, settings and protection changes) and is cleared with one click.

