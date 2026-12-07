# Agent Hub for desktop

One app for Windows, Linux and macOS. It reads `hub snapshot` (JSON from `hub/hub.py`) and shows what coding agents decided, need, measured and asked, so you can accept or defer decisions and read each agent session as a story.

Stack: Electron 45, Vite 8, React 19, TypeScript, [Astryx](https://astryx.atmeta.com) (`@astryxdesign/core` + a theme extended from `theme-neutral`). `AGENTS.md` is the Astryx guide written by `npx @astryxdesign/cli init`.

```
npm install
npm run dev            # electron-vite dev server
npm run build          # out/main, out/preload, out/renderer
npm run typecheck && npm test
npm run test:e2e       # Playwright drives the built app against a temp hub and the real CLI
npm run pack:mac       # unpacked .app in dist/ (also dist:mac, dist:win, dist:linux)
```

The hub is `$HUB_DIR` or `~/hub` (Settings can override it and the Python command). The app only writes through CLI commands: `status`, `annotate`, `reply`, `promote`, `archive`, `activate`, `import-html`.

## Layout

```
src/shared    model.ts (typed snapshot), parse.ts (the only JSON boundary), ipc.ts (typed preload API)
src/main      hub-cli.ts (spawns python), service.ts (snapshot + chokidar), protocol.ts (hubpage://), thumbnails.ts
src/preload   contextBridge exposing window.hub
src/renderer  domain/ (pure rules), state/ (store, feed), components/, views/, theme.ts, app.css
scripts       make-demo.mjs (demo hub + snapshot fixture), capture.mjs (screenshots via capturePage)
tests         unit/ (vitest), e2e/ (Playwright for Electron)
```

## Demo hub and screenshots

```
node scripts/make-demo.mjs /tmp/demo --cli        # /tmp/demo/hub (real CLI inside) and /tmp/demo/snapshot.json
HUB_DIR=/tmp/demo/hub npx electron .              # the app on the demo hub
node scripts/capture.mjs /tmp/shots --hub /tmp/demo/hub          # light and dark PNGs of every screen
node scripts/capture.mjs /tmp/shots --fixture /tmp/demo/snapshot.json   # same, without Python
```

Env flags: `AGENTHUB_FIXTURE=<snapshot.json>` (read-only fixture), `AGENTHUB_SHOT=<png>` with `AGENTHUB_VIEW=needs|overview|timeline|item|session|library|reader|conversations`, `AGENTHUB_THEME=light|dark`, `AGENTHUB_SIZE=WxH`, `AGENTHUB_USER_DATA=<dir>`.

## Not ported from the macOS app

HTML text-selection annotator, Focus mode and drafts, the global quick-capture hotkey, per-project "new since your last visit" badges.
