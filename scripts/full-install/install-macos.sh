#!/bin/sh
# Installs NoAd Full (ADR-0012) on macOS: copies the signed CRX to
# /Library/Application Support/NoAd/Full, writes a local update manifest
# there, and builds a configuration profile that force-installs it in
# Chrome, Chromium, Edge, Brave and Vivaldi.
#
#   sudo ./install-macos.sh [install|uninstall]
#
# UNVERIFIED: not yet tested on a Mac.
#
# Browsers read policies on macOS only from configuration profiles, and they
# install force-listed extensions from outside their stores only on Macs
# enrolled in MDM. On a personal Mac the profile installs and the policy shows
# in chrome://policy, but the extension is blocked. Use NoAd Standard or
# Firefox there (docs/INSTALL_FULL.md).
# Run from the directory holding noad-full.crx, extension-id.txt, version.txt.
set -eu

PREFIX="/Library/Application Support/NoAd/Full"
PREFIX_URL="file:///Library/Application%20Support/NoAd/Full"
PROFILE_ID=org.noad.full
HERE=$(cd "$(dirname "$0")" && pwd)

die() { echo "error: $*" >&2; exit 1; }

ACTION=${1:-install}
case "$ACTION" in install | uninstall) ;; *) die "usage: sudo $0 [install|uninstall]" ;; esac
[ "$(id -u)" -eq 0 ] || die "run as root (sudo)."

if [ "$ACTION" = uninstall ]; then
  if profiles list -all 2>/dev/null | grep -q "$PROFILE_ID"; then
    profiles remove -identifier "$PROFILE_ID" || echo "Remove the 'NoAd Full' profile in System Settings > Privacy & Security > Profiles." >&2
  fi
  rm -rf "$PREFIX"
  echo "NoAd Full uninstalled. Restart the browsers."
  exit 0
fi

for f in noad-full.crx extension-id.txt version.txt; do
  [ -f "$HERE/$f" ] || die "$HERE/$f is missing: run this from the packaged artifacts/noad-full directory."
done
ID=$(tr -d '[:space:]' <"$HERE/extension-id.txt")
VERSION=$(tr -d '[:space:]' <"$HERE/version.txt")
printf '%s' "$ID" | grep -Eq '^[a-p]{32}$' || die "extension-id.txt does not hold an extension id."
printf '%s' "$VERSION" | grep -Eq '^[0-9]+(\.[0-9]+){0,3}$' || die "version.txt does not hold a version."

if ! profiles status -type enrollment 2>/dev/null | grep -q 'MDM enrollment: Yes'; then
  echo "warning: this Mac is not MDM-enrolled; browsers will refuse the extension (see docs/INSTALL_FULL.md)." >&2
fi

mkdir -p "$PREFIX"
cp "$HERE/noad-full.crx" "$PREFIX/noad-full.crx"
cat >"$PREFIX/updates.xml" <<EOF
<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='$ID'>
    <updatecheck codebase='$PREFIX_URL/noad-full.crx' version='$VERSION' />
  </app>
</gupdate>
EOF
chmod 0755 "$PREFIX"
chmod 0644 "$PREFIX/noad-full.crx" "$PREFIX/updates.xml"

payload() {
  cat <<EOF
    <dict>
      <key>PayloadType</key><string>$1</string>
      <key>PayloadIdentifier</key><string>$PROFILE_ID.$1</string>
      <key>PayloadUUID</key><string>$(uuidgen)</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadDisplayName</key><string>NoAd Full for $1</string>
      <key>ExtensionInstallForcelist</key>
      <array><string>$ID;$PREFIX_URL/updates.xml</string></array>
    </dict>
EOF
}

PROFILE="$PREFIX/noad-full.mobileconfig"
{
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadIdentifier</key><string>$PROFILE_ID</string>
  <key>PayloadUUID</key><string>$(uuidgen)</string>
  <key>PayloadVersion</key><integer>1</integer>
  <key>PayloadScope</key><string>System</string>
  <key>PayloadDisplayName</key><string>NoAd Full</string>
  <key>PayloadDescription</key><string>Force-installs the NoAd Full extension from $PREFIX.</string>
  <key>PayloadContent</key>
  <array>
EOF
  for bundle in com.google.Chrome org.chromium.Chromium com.microsoft.Edge com.brave.Browser com.vivaldi.Vivaldi; do
    payload "$bundle"
  done
  cat <<EOF
  </array>
</dict>
</plist>
EOF
} >"$PROFILE"
plutil -lint "$PROFILE" >/dev/null || die "generated profile is not a valid plist."

echo "NoAd Full $VERSION ($ID) copied to $PREFIX."
echo "Now install the profile: open \"$PROFILE\", then approve it in"
echo "System Settings > Privacy & Security > Profiles, and restart the browser."
open "$PROFILE" 2>/dev/null || true
