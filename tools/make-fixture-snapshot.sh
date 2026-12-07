#!/bin/bash
# Builds a demo hub with the v0.2 CLI and writes its snapshot v3 to fixtures/snapshot.json.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
export HUB_DIR=$W/hub HUB_OWNER=
unset HUB_OWNER
h() { python3 "$REPO/hub/hub.py" "$@"; }
mkdir -p "$W/code/atlas" "$W/code/harbor"
cd "$W/code/atlas" && git init -q && h adopt atlas >/dev/null
cd "$W/code/harbor" && h adopt harbor >/dev/null
h config owner Ana >/dev/null
cd "$W/code/atlas"
h record atlas D --title "Store routes in SQLite" --summary "The map opens offline and twice as fast" \
  --context "Routes were fetched on every launch" --decision "Cache routes in a local SQLite file" \
  --why "Field teams work without signal" --alternatives "IndexedDB — no shared schema with the CLI" \
  --impact high --agent claude --accountable Ana --deadline 2026-12-20 --fallback "Ship behind a flag" >/dev/null
h record atlas D --title "Use metric units by default" --decision "km and m everywhere" --why "Ana asked in review" --agent codex >/dev/null
h status atlas/D-002 accepted >/dev/null
h record atlas D --title "Keep imperial as an option" --decision "Setting in profile" --supersedes D-002 --agent claude >/dev/null
h status atlas/D-003 accepted >/dev/null
h status atlas/D-002 "superseded by D-003" >/dev/null
h record atlas D --title "Client pricing tier" --decision "Tier B" --sensitive --agent claude >/dev/null
h record atlas R --title "Cold start time" --value "1.2 s (n=30, Pixel 7)" --source "scripts/bench.sh → bench/cold.json" --agent claude >/dev/null
h record atlas R --title "Route count" --value "4,812" --agent codex >/dev/null
h record atlas N --title "Read access to the tiles bucket" --owner Ana --blocks "offline maps" --expires 2026-12-31 >/dev/null
h record atlas N --title "Test device with Android 12" --owner Bruno >/dev/null
h record atlas Q --title "Should offline maps include satellite tiles?" --assumption "No, streets only" \
  --if-wrong "Re-download ~2 GB per device" --deadline 2026-12-15 --fallback "Streets only" >/dev/null
h record atlas Q --title "Which region ships first?" --assumption "Lisbon" >/dev/null
python3 - "$HUB_DIR/atlas/questions.md" <<'PY'
import sys; p = sys.argv[1]; t = open(p).read()
t = t.replace("Which region ships first?\n  - project: atlas\n  - assumption: Lisbon\n  → \n", "Which region ships first?\n  - project: atlas\n  - assumption: Lisbon\n  → Porto first, Lisbon in January\n")
open(p, "w").write(t)
PY
python3 - "$HUB_DIR/atlas/NOW.md" <<'PY'
import sys
open(sys.argv[1], "w").write("# NOW — atlas\nupdated: 2026-12-06 · claude\ngoal: offline maps for field teams\n"
  "left off: SQLite cache works; explanation page still a draft\nnext step: fill in the D-001 explanation and ask Ana to accept it\nblocked by: N-001\n")
PY
echo '{"session_id":"7f3a9c21-aaaa","cwd":"'"$W/code/atlas"'"}' | h hook start claude >/dev/null
LOG=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['file'])" "$HUB_DIR/.state/7f3a9c21-aaaa")
cat > "$HUB_DIR/atlas/$LOG" <<'MD'
# 2026-12-06 · atlas
- agent: claude
- conversation: 7f3a9c21-aaaa
- task: offline-cache
- project: atlas
- request: make the map work without signal

### 10:12
- done: routes are cached in SQLite; the map opens offline
- files: src/cache.ts — new cache layer
- records: D-001, R-001

### 11:40
- done: measured cold start on a Pixel 7
- records: R-001
- tests: npm test -- cache (12 passed)
- to verify: behaviour on Android 12 (needs N-002)
MD
echo '{"session_id":"b81d22e0-bbbb","cwd":"'"$W/code/atlas"'"}' | h hook start codex >/dev/null
echo "changed" > "$W/code/atlas/README.md"
echo '{"session_id":"b81d22e0-bbbb","cwd":"'"$W/code/atlas"'"}' | h hook stop codex >/dev/null || true
cat > "$HUB_DIR/atlas/viz/2026-12-05_route-coverage.html" <<'HTML'
<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Route coverage by district</title></head><body><h1>Route coverage</h1><p>Coverage is highest in the old town.</p></body></html>
HTML
A1=$(h annotate atlas --type ask_agent --text "Why SQLite and not the browser cache?" --target-item D-001 | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
sleep 1
h reply atlas "$A1" --author agent:claude --text "The CLI reads the same file, so one schema serves both." >/dev/null
A2=$(h annotate atlas --type later --text "Revisit the colour scale" --target-viz viz/2026-12-05_route-coverage.html --exact "highest in the old town" --prefix "Coverage is " --suffix "." | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
sleep 1
A3=$(h annotate atlas --type comment --text "Nice summary" --target-session "$LOG" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
A4=$(h annotate atlas --type later --text "Check the bucket policy" --target-item N-001 | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
h promote atlas "$A4" >/dev/null
A5=$(h annotate atlas --type understood --text "Clear" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
h archive atlas "$A5" >/dev/null
cd "$W/code/atlas" && git add -A && git -c user.name=demo -c user.email=demo@example.invalid commit -qm "Cache routes in SQLite" -m "Decision: atlas/D-001"
cd "$W/code/harbor"
h record harbor D --title "Nightly backups to object storage" --decision "Restic to S3-compatible storage" --why "Last restore took two days" --agent codex --deadline 2026-11-30 --fallback "Keep the weekly tarball" >/dev/null
h record harbor N --title "Storage credentials" --owner Ana --blocks "backup job" >/dev/null
h record harbor Q --title "Keep backups for 30 or 90 days?" --assumption "30 days" >/dev/null
h activate atlas >/dev/null
h snapshot | python3 -c '
import json, sys
root = sys.argv[1]
text = sys.stdin.read()
for base in ("/private" + root, root):
    text = text.replace(base + "/hub", "/Users/you/hub").replace(base + "/code", "/Users/you/code")
json.dump(json.loads(text), open(sys.argv[2], "w"), ensure_ascii=False, indent=2)
open(sys.argv[2], "a").write("\n")
' "$W" "$REPO/fixtures/snapshot.json"
h check || true
