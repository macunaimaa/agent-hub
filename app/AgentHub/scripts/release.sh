#!/usr/bin/env bash
# Gera, assina (Developer ID), notariza, grampeia e publica o DMG do Agent Hub numa Release do GitHub.
#
# Uso:  VERSION=0.1.0 app/AgentHub/scripts/release.sh
# Variáveis:
#   VERSION         obrigatória (ex.: 0.1.0); a tag será v$VERSION
#   SIGN_IDENTITY   opcional; padrão: primeira identidade "Developer ID Application" do keychain
#   NOTARY_PROFILE  opcional; perfil do notarytool no keychain (padrão: agenthub-notary)
#   NOTES_FILE      opcional; notas da Release (padrão: docs/release-notes/v$VERSION.md, se existir)
#   SKIP_PUBLISH=1  faz tudo menos o `gh release create`
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(cd ../.. && pwd)"

VERSION="${VERSION:?defina VERSION, ex.: VERSION=0.1.0}"
NOTARY_PROFILE="${NOTARY_PROFILE:-agenthub-notary}"
DMG="build/AgentHub-${VERSION}.dmg"
TAG="v${VERSION}"

die() { echo "erro: $*" >&2; exit 1; }

# ---------------------------------------------------------------- pré-condições (antes de compilar)
if [[ -z "${SIGN_IDENTITY:-}" ]]; then
  SIGN_IDENTITY="$(security find-identity -v -p codesigning \
    | grep "Developer ID Application" | head -1 | sed -E 's/.*"(.*)"/\1/' || true)"
fi
[[ -n "$SIGN_IDENTITY" ]] || die 'nenhuma identidade "Developer ID Application" no keychain.
  Crie em Xcode > Settings > Accounts > Manage Certificates > + > Developer ID Application
  (exige o papel Account Holder no time) ou defina SIGN_IDENTITY.'
echo "==> Identidade: $SIGN_IDENTITY"

if ! xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null 2>&1; then
  die "perfil do notarytool \"$NOTARY_PROFILE\" não encontrado. Crie com:
  xcrun notarytool store-credentials $NOTARY_PROFILE --apple-id <seu-apple-id> --team-id <TEAM_ID>
  (use uma senha de app de appleid.apple.com) ou defina NOTARY_PROFILE."
fi

if [[ -z "${SKIP_PUBLISH:-}" ]]; then
  command -v gh >/dev/null || die "gh não encontrado (brew install gh)"
  gh auth status >/dev/null 2>&1 || die "gh não está autenticado (gh auth login)"
  if gh release view "$TAG" >/dev/null 2>&1; then
    die "a Release $TAG já existe no GitHub"
  fi
fi

# ---------------------------------------------------------------- build, assinatura, DMG
SIGN_IDENTITY="$SIGN_IDENTITY" VERSION="$VERSION" scripts/build-app.sh

echo "==> Verificando assinatura do app"
codesign --verify --strict --verbose=2 "build/Agent Hub.app"
codesign -d --verbose=2 "build/Agent Hub.app" 2>&1 | grep -E "Authority=Developer ID Application|flags=.*runtime" \
  || die "o app não está assinado com Developer ID + hardened runtime"

VERSION="$VERSION" scripts/make-dmg.sh
codesign --force --timestamp -s "$SIGN_IDENTITY" "$DMG"

# ---------------------------------------------------------------- notarização
echo "==> Enviando para notarização (pode levar alguns minutos)"
SUBMIT_LOG="build/notarytool-${VERSION}.json"
xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json | tee "$SUBMIT_LOG"
STATUS="$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("status",""))' "$SUBMIT_LOG")"
if [[ "$STATUS" != "Accepted" ]]; then
  SUB_ID="$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("id",""))' "$SUBMIT_LOG")"
  [[ -n "$SUB_ID" ]] && xcrun notarytool log "$SUB_ID" --keychain-profile "$NOTARY_PROFILE" || true
  die "notarização terminou com status: ${STATUS:-desconhecido}"
fi

echo "==> Grampeando"
xcrun stapler staple "$DMG"
xcrun stapler validate "$DMG"
spctl -a -t open --context context:primary-signature -v "$DMG"

shasum -a 256 "$DMG" | tee "${DMG}.sha256"

# ---------------------------------------------------------------- publicação
if [[ -n "${SKIP_PUBLISH:-}" ]]; then
  echo "Pronto (sem publicar): $DMG"
  exit 0
fi

if [[ -z "${NOTES_FILE:-}" ]]; then
  NOTES_FILE="$ROOT/docs/release-notes/${TAG}.md"
fi
if [[ ! -f "$NOTES_FILE" ]]; then
  NOTES_FILE="build/notas-${TAG}.md"
  cat > "$NOTES_FILE" <<NOTES
Agent Hub ${VERSION} para macOS 14 ou mais novo (Apple Silicon e Intel).

DMG assinado com Developer ID, notarizado pela Apple e grampeado.
SHA-256: $(cut -d' ' -f1 "${DMG}.sha256")

O app é a interface do hub: instale o hub antes (\`python3 hub/hub.py install\`, ver README).
NOTES
fi

echo "==> Criando a Release ${TAG}"
gh release create "$TAG" "$DMG" --title "Agent Hub ${VERSION}" --notes-file "$NOTES_FILE"
echo "Pronto: $(gh release view "$TAG" --json url -q .url)"
