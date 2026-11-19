#!/usr/bin/env bash
# Gera build/AgentHub-<VERSION>.dmg a partir de build/Agent Hub.app (rodar scripts/build-app.sh antes).
# Uso: VERSION=0.1.0 scripts/make-dmg.sh
set -euo pipefail

cd "$(dirname "$0")/.."

APP_NAME="Agent Hub"
VERSION="${VERSION:-0.1.0}"
APP="build/${APP_NAME}.app"
STAGE="build/dmg"
DMG="build/AgentHub-${VERSION}.dmg"

if [[ ! -d "$APP" ]]; then
  echo "App não encontrado: $APP (rode scripts/build-app.sh antes)" >&2
  exit 1
fi

echo "==> Preparando ${STAGE}"
rm -rf "$STAGE"
mkdir -p "$STAGE"
ditto "$APP" "${STAGE}/${APP_NAME}.app"
ln -s /Applications "${STAGE}/Applications"

echo "==> Gerando ${DMG}"
rm -f "$DMG"
hdiutil create -volname "Agent Hub" -srcfolder "$STAGE" -ov -format UDZO "$DMG"

echo "Pronto: ${DMG}"
