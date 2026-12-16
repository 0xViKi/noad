# ADR-0012: Two Chromium flavours: Standard and Full-engine

- Status: Accepted (product owner, 2026-12-15). Amends [ADR-0004](0004-self-distribution.md) (the managed build moves from post-v1 into Phase 3).
- Context:
  - Manifest V2 has been removed from Chromium, so unpacked extensions are limited to `declarativeNetRequest` caps, as uBlock Origin Lite is. Not publishing does not change this.
  - Chromium still grants blocking `webRequest` to extensions **installed by enterprise policy**, which allows a full in-memory engine like Firefox's.
- Decision: build both flavours from the same code.

| Flavour | Install | Network enforcement | Level |
|---|---|---|---|
| **Standard** (`chromium`) | Load unpacked (Developer Mode) | DNR rulesets, with the caps documented in BROWSER_COMPATIBILITY | about uBlock Origin Lite, extended with dynamic deltas and user rules |
| **Full-engine** (`chromium-full`) | Enterprise policy (`ExtensionInstallForcelist` + self-hosted CRX and update manifest) | Blocking `webRequest` with the full NoAd engine; DNR as an early backstop | about classic uBlock Origin on Chrome |
| Firefox (`firefox`) | Temporary add-on / Developer Edition / Nightly / ESR | Blocking `webRequest`, full engine | full, plus Firefox-only extras |

- Where Full-engine is possible:
  - **Linux:** yes. Policies go in a JSON file in the browser's policy directory.
  - **Windows / macOS:** Chrome honours policy installs of *off-store* extensions only on domain-joined or MDM-managed machines. On a personal Windows or Mac, use **Standard** in Chromium browsers, or Firefox for full strength.
  - **Vivaldi:** policy support must be verified ⚑ on a real machine (Chrome verified, see below).
- Both flavours ship identical UI and features. The capability report and popup state which flavour and enforcement path is active, detected at runtime, never assumed.
- Neither flavour has CNAME uncloaking or HTML filtering, which Chromium never exposed (classic uBlock on Chrome lacked them too).
- Install tooling: per-OS policy scripts and a self-hosted update manifest, documented in DEVELOPMENT.md.
- Verification gate: before building on it, Phase 3 must confirm in a real policy-installed Chromium that `webRequestBlocking` is granted in MV3. If it is not, this ADR is revisited and Standard remains the only Chromium flavour.

## Verification (2026-12-15)

The gate was run in Google Chrome for Testing 158.0.8127.88 (headless, Linux). A probe MV3 extension (permissions `webRequest`, `webRequestBlocking`, host `<all_urls>`) was packed as a CRX, served from a local update manifest, and force-installed via `/etc/opt/chrome_for_testing/policies/managed/*.json` (`ExtensionInstallForcelist`).

| Install method | Granted permissions | Request the listener should cancel | Other request |
|---|---|---|---|
| Enterprise policy (`EXTERNAL_POLICY_DOWNLOAD`) | `webRequest`, `webRequestBlocking`, `<all_urls>`, none withheld | **blocked** | loaded |
| Unpacked (control) | listener registration accepted | loaded (not blocked) | loaded |

**Result: the gate passes for Chrome on Linux.** Not yet verified: Vivaldi, Brave and Edge (not installed in the build container), and managed Windows/macOS. The install scripts (Phase 3) include the same probe, so these can be checked on a real machine.

## Status of the DNR backstop (end of Phase 3)

The Full build enforces with blocking `webRequest` only. The DNR backstop described above is not
built yet. Until it is, requests made while the engine loads go through unfiltered. This happens
after a browser start or a mode change, and takes about 0.8 s in Medium (see `docs/BENCHMARKS.md`).
The backstop is scheduled with the compact engine snapshot in Phase 4, which also shortens that
window.
