# ADR-0007: Statistics are aggregates only, kept 30 days

- Status: Accepted (product owner)
- Decision:
  - Persist daily aggregates only: counts by category, list and blocked third-party domain. No first-party URLs and no browsing history. Retention defaults to 30 days (configurable).
  - One-click clear. Automatic oldest-first pruning when the storage budget is exceeded (default 200 MB), with a notification. Lists and configuration are never pruned.
  - The request logger is memory-only.
  - Per-site breakdown is opt-in.
