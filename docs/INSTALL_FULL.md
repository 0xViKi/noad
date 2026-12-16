# Installing NoAd Full (Chromium, enterprise policy)

NoAd Full is the Chromium build that filters with the whole NoAd engine through blocking `webRequest`, as uBlock Origin did before Manifest V3 ([ADR-0012](adr/0012-chromium-two-flavours.md)). Chromium allows that only for extensions that an enterprise policy force-installs, so this build installs through policy instead of "Load unpacked".

If you don't need it, use **NoAd Standard** (`dist/chromium`, Load unpacked), which filters with declarativeNetRequest, or the Firefox build, which has blocking `webRequest` without any of this.

## Where it works

| OS | Browsers | Status |
| --- | --- | --- |
| Linux | Chrome, Chromium, Brave, Edge, Vivaldi | ✅ Verified on Chrome for Testing 158: installed from a `file://` update URL, `webRequestBlocking` and `<all_urls>` granted, ads and trackers blocked. Other browsers use the same mechanism but are ⚑ unverified, Vivaldi's policy directory most of all. |
| Windows | Chrome, Edge, Brave, Chromium, Vivaldi | ⚑ Unverified. Only on PCs joined to an Active Directory domain or enrolled in MDM. |
| macOS | Chrome, Edge, Brave, Chromium, Vivaldi | ⚑ Unverified. Only on Macs enrolled in MDM. |

On Windows and macOS, Chrome and Edge refuse force-installed extensions from outside their stores unless the machine is managed. On a home machine the policy appears in `chrome://policy` but the extension is blocked. The Windows script stops on such a machine unless given `-Force`, and the macOS script warns. Snap and Flatpak browsers on Linux don't read the system policy directories.

## 1. Build and package

```bash
pnpm build:chromium-full
```

```bash
pnpm package:full
```

This writes `artifacts/noad-full/`:

| File | Purpose |
| --- | --- |
| `noad-full.crx` | The extension, signed as CRX3 |
| `extension-id.txt`, `version.txt` | The extension id and version the install scripts use |
| `install-linux.sh`, `install-macos.sh`, `install-windows.ps1` | Installers |
| `updates.xml`, `policy.json` | Update manifest and policy for hosting the CRX yourself (see below) |

The first run creates the signing key `keys/noad-full.pem`. The key determines the extension id. **Back it up and never commit it** (`keys/` is git-ignored). A new key means a new id, so the browsers treat it as a different extension. To keep the key elsewhere, set `NOAD_FULL_KEY=/path/to/key.pem`.

## 2. Install

Each script copies the CRX to a fixed system location, writes a local `updates.xml` there, and points each browser's `ExtensionInstallForcelist` policy at it through a `file://` URL. No server is needed.

**Linux** (writes `noad-full.json` into each browser's `…/policies/managed/` directory; with no `--browser` it configures every browser it finds):

```bash
cd artifacts/noad-full && sudo ./install-linux.sh
```

```bash
sudo ./install-linux.sh --browser chrome --browser brave
```

Browser names: `chrome`, `chromium`, `brave`, `edge`, `vivaldi`, `chrome-for-testing`. Files go to `/opt/noad-full`. If another policy file in the same directory also sets `ExtensionInstallForcelist`, the script warns: only one file's list takes effect, so merge the two by hand.

**Windows** (elevated PowerShell; adds a numbered value under `HKLM\SOFTWARE\Policies\<vendor>\ExtensionInstallForcelist` and leaves existing entries alone; files go to `%ProgramData%\NoAd\Full`):

```powershell
powershell -ExecutionPolicy Bypass -File install-windows.ps1 -Browser chrome,edge
```

**macOS** (copies files to `/Library/Application Support/NoAd/Full` and builds `noad-full.mobileconfig` there; approve the profile in System Settings > Privacy & Security > Profiles):

```bash
sudo ./install-macos.sh
```

Restart the browser. Check `chrome://policy` (the policy is listed without errors) and `chrome://extensions` (NoAd Full shows as installed by your administrator). In NoAd's capability report, **Blocking webRequest** should read *Full*. If it reads *Unsupported*, the browser did not grant `webRequestBlocking`.

## 3. Update

Rebuild with a higher version in `apps/extension/package.json`, run `pnpm package:full`, and run the installer again. Browsers check the update manifest every few hours. To update now, open `chrome://extensions`, turn on Developer mode, and click **Update**.

## 4. Uninstall

```bash
sudo ./install-linux.sh uninstall
```

```powershell
powershell -ExecutionPolicy Bypass -File install-windows.ps1 -Uninstall
```

```bash
sudo ./install-macos.sh uninstall
```

Restart the browsers; they remove a force-installed extension once its policy is gone.

## Hosting the CRX yourself

For several machines, serve the files over HTTPS instead and write the policy yourself:

```bash
node scripts/package-full.ts --base-url=https://example.org/noad/
```

Upload `noad-full.crx` and `updates.xml` to that URL, and deploy `policy.json`'s `ExtensionInstallForcelist` entry through your usual policy tooling.

## Current limits

- The bundled DNR rulesets stay enabled next to the engine (ADR-0012), so requests made before the service worker has loaded the engine are still filtered, at Chromium Standard's level. Blocks the engine did not see itself (made while the service worker was asleep or loading) are counted in statistics up to about 30 s late and without their domain.
- Scriptlets run before a page's own scripts only once "Allow User Scripts" is on for NoAd (`chrome://extensions` → NoAd → Details); a policy install does not turn it on.
- Lists are the snapshots bundled at build time; there are no runtime updates yet.
