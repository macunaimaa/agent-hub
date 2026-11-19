#!/usr/bin/env bash
# Gera build/Agent Hub.app a partir do pacote Swift (release).
# Uso: VERSION=0.1.0 [SIGN_IDENTITY="Developer ID Application: ..."] scripts/build-app.sh
set -euo pipefail

cd "$(dirname "$0")/.."

APP_NAME="Agent Hub"
BUNDLE_ID="com.formiga.agenthub"
VERSION="${VERSION:-0.1.0}"
APP="build/${APP_NAME}.app"

echo "==> Compilando (release, universal se possível)"
UNIVERSAL=(--arch arm64 --arch x86_64)
if swift build -c release "${UNIVERSAL[@]}"; then
  BIN_DIR="$(swift build -c release "${UNIVERSAL[@]}" --show-bin-path)"
else
  echo "==> Build universal falhou; usando a arquitetura nativa"
  swift build -c release
  BIN_DIR="$(swift build -c release --show-bin-path)"
fi

BIN="${BIN_DIR}/AgentHub"
if [[ ! -x "$BIN" ]]; then
  echo "Binário não encontrado: $BIN" >&2
  exit 1
fi

echo "==> Montando ${APP}"
rm -rf "$APP"
mkdir -p "${APP}/Contents/MacOS" "${APP}/Contents/Resources/pt-BR.lproj"
cp "$BIN" "${APP}/Contents/MacOS/AgentHub"
chmod +x "${APP}/Contents/MacOS/AgentHub"
[[ -f Resources/AppIcon.icns ]] || scripts/make-icon.sh
cp Resources/AppIcon.icns "${APP}/Contents/Resources/AppIcon.icns"

cat > "${APP}/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key>
    <string>${APP_NAME}</string>
    <key>CFBundleDisplayName</key>
    <string>${APP_NAME}</string>
    <key>CFBundleIdentifier</key>
    <string>${BUNDLE_ID}</string>
    <key>CFBundleExecutable</key>
    <string>AgentHub</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>${VERSION}</string>
    <key>CFBundleVersion</key>
    <string>${VERSION}</string>
    <key>LSMinimumSystemVersion</key>
    <string>14.0</string>
    <key>CFBundleDevelopmentRegion</key>
    <string>pt-BR</string>
    <key>CFBundleLocalizations</key>
    <array><string>pt-BR</string></array>
    <key>NSHumanReadableCopyright</key>
    <string>Licença MIT</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
PLIST

echo "==> Assinando"
if [[ -n "${SIGN_IDENTITY:-}" ]]; then
  codesign --force --options runtime --timestamp -s "$SIGN_IDENTITY" "$APP"
else
  codesign --force -s - "$APP"
fi

echo "Pronto: ${APP}"
