#!/usr/bin/env bash
# Regera Resources/AppIcon-1024.png (desenho em scripts/make-icon.swift) e Resources/AppIcon.icns.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p Resources
swift scripts/make-icon.swift Resources/AppIcon-1024.png >/dev/null
SET="$(mktemp -d)/AppIcon.iconset"
mkdir -p "$SET"
for s in 16 32 128 256 512; do
  sips -z $s $s Resources/AppIcon-1024.png --out "$SET/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2))
  sips -z $d $d Resources/AppIcon-1024.png --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o Resources/AppIcon.icns
rm -rf "$(dirname "$SET")"
echo "Pronto: Resources/AppIcon.icns"
