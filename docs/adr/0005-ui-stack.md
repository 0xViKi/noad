# ADR-0005: UI stack and visual direction

- Status: Accepted (product owner)
- Decision: React 19, Vite, Tailwind CSS 4, CodeMirror 6, uPlot and d3-force, with fonts bundled locally.
  - Visual direction: a cyberpunk-inspired command centre with bright accents (volt yellow, cyan, magenta, lime), in dark, light and system themes.
  - Legibility guardrails: WCAG AA, motion only on interaction, reduced-motion support, no effects on data.
  - Simple mode by default, with an Advanced toggle.
- Popup budget: first render < 150 ms. If React misses the budget, alias the popup to `preact/compat` (a config-only change).
- Note: the product owner's style request supersedes the original brief's "avoid excessive neon". The guardrails above keep both goals.
