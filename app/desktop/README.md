# Agent Hub for desktop

The Electron app reads local Claude Code transcripts and groups them by project and day. The optional Python CLI adds decisions, results and comments from Claude Code and Codex. See the [main README](../../README.md) for setup and data handling.

Stack: Electron 45, Vite 8, React 19, TypeScript, [Astryx](https://astryx.atmeta.com) (`@astryxdesign/core` + a theme extended from `theme-neutral`). `AGENTS.md` is the Astryx guide written by `npx @astryxdesign/cli init`.

```
npm ci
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

## Try a demo hub

Run these commands from this directory after building. Use a separate profile to keep the demo apart from your project settings.

```sh
node scripts/make-demo.mjs /tmp/agent-hub-demo --cli
HUB_DIR=/tmp/agent-hub-demo/hub AGENTHUB_USER_DATA=/tmp/agent-hub-demo/profile npx electron .
```

Expand **Other hub projects** to inspect the example decisions. The demo creates hub records. Add a parent folder in Activity to see your local sessions.
