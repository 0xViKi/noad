#!/bin/sh
# Installs NoAd Full (ADR-0012) on Linux through Chromium-family enterprise
# policy: copies the signed CRX to /opt/noad-full, writes a local update
# manifest there, and adds a force-install policy file for each browser.
#
#   sudo ./install-linux.sh [install|uninstall] [--browser NAME]...
#
# NAME is one of: chrome chromium brave edge vivaldi chrome-for-testing.
# With no --browser, every browser found on this machine is configured.
# Run from the directory holding noad-full.crx, extension-id.txt, version.txt.
# Flatpak and Snap browsers do not read these policy directories.
set -eu

PREFIX=/opt/noad-full
POLICY_NAME=noad-full.json
HERE=$(cd "$(dirname "$0")" && pwd)

die() { echo "error: $*" >&2; exit 1; }

policy_dirs() {
  case "$1" in
    chrome) echo /etc/opt/chrome/policies/managed ;;
    chromium) echo /etc/chromium/policies/managed /etc/chromium-browser/policies/managed ;;
    brave) echo /etc/brave/policies/managed ;;
    edge) echo /etc/opt/edge/policies/managed ;;
    vivaldi) echo /etc/opt/vivaldi/policies/managed ;;
    chrome-for-testing) echo /etc/opt/chrome_for_testing/policies/managed ;;
    *) die "unknown browser '$1'" ;;
  esac
}

binaries() {
  case "$1" in
    chrome) echo google-chrome google-chrome-stable google-chrome-beta google-chrome-unstable ;;
    chromium) echo chromium chromium-browser ;;
    brave) echo brave-browser brave brave-browser-stable ;;
    edge) echo microsoft-edge microsoft-edge-stable microsoft-edge-beta microsoft-edge-dev ;;
    vivaldi) echo vivaldi vivaldi-stable vivaldi-snapshot ;;
    chrome-for-testing) echo chrome-for-testing ;;
  esac
}

detected() {
  for b in chrome chromium brave edge vivaldi; do
    for bin in $(binaries "$b"); do
      if command -v "$bin" >/dev/null 2>&1; then echo "$b"; break; fi
    done
  done
}

ACTION=install
BROWSERS=""
while [ $# -gt 0 ]; do
  case "$1" in
    install | uninstall) ACTION=$1 ;;
    --browser) [ $# -ge 2 ] || die "--browser needs a name"; policy_dirs "$2" >/dev/null; BROWSERS="$BROWSERS $2"; shift ;;
    --browser=*) policy_dirs "${1#--browser=}" >/dev/null; BROWSERS="$BROWSERS ${1#--browser=}" ;;
    -h | --help) sed -n '2,12p' "$0"; exit 0 ;;
    *) die "unknown argument '$1'" ;;
  esac
  shift
done

[ "$(id -u)" -eq 0 ] || die "run as root (sudo): policy directories are system-wide."

if [ "$ACTION" = uninstall ]; then
  for b in chrome chromium brave edge vivaldi chrome-for-testing; do
    for d in $(policy_dirs "$b"); do
      if [ -f "$d/$POLICY_NAME" ]; then rm -f "$d/$POLICY_NAME"; echo "removed $d/$POLICY_NAME"; fi
    done
  done
  rm -rf "$PREFIX"
  echo "NoAd Full uninstalled. Restart the browsers; they remove the extension on their next policy reload."
  exit 0
fi

for f in noad-full.crx extension-id.txt version.txt; do
  [ -f "$HERE/$f" ] || die "$HERE/$f is missing: run this from the packaged artifacts/noad-full directory."
done
ID=$(tr -d '[:space:]' <"$HERE/extension-id.txt")
VERSION=$(tr -d '[:space:]' <"$HERE/version.txt")
printf '%s' "$ID" | grep -Eq '^[a-p]{32}$' || die "extension-id.txt does not hold an extension id."
printf '%s' "$VERSION" | grep -Eq '^[0-9]+(\.[0-9]+){0,3}$' || die "version.txt does not hold a version."

[ -n "$BROWSERS" ] || BROWSERS=$(detected)
[ -n "$BROWSERS" ] || die "no supported browser found; name one with --browser."

install -d -m 0755 "$PREFIX"
install -m 0644 "$HERE/noad-full.crx" "$PREFIX/noad-full.crx"
cat >"$PREFIX/updates.xml" <<EOF
<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='$ID'>
    <updatecheck codebase='file://$PREFIX/noad-full.crx' version='$VERSION' />
  </app>
</gupdate>
EOF
chmod 0644 "$PREFIX/updates.xml"

for b in $BROWSERS; do
  for d in $(policy_dirs "$b"); do
    # Ubuntu's chromium-browser path only matters when that tree exists.
    case "$d" in /etc/chromium-browser/*) [ -d /etc/chromium-browser ] || continue ;; esac
    install -d -m 0755 "$d"
    for other in "$d"/*.json; do
      [ -f "$other" ] && [ "$other" != "$d/$POLICY_NAME" ] || continue
      if grep -q ExtensionInstallForcelist "$other"; then
        echo "warning: $other also sets ExtensionInstallForcelist; only one file's list takes effect." >&2
      fi
    done
    cat >"$d/$POLICY_NAME" <<EOF
{
  "ExtensionInstallForcelist": ["$ID;file://$PREFIX/updates.xml"]
}
EOF
    chmod 0644 "$d/$POLICY_NAME"
    echo "$b: wrote $d/$POLICY_NAME"
  done
done

echo "NoAd Full $VERSION ($ID) installed to $PREFIX."
echo "Restart the browser, then check chrome://policy and chrome://extensions."
