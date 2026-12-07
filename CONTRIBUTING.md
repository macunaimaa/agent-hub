# Contributing

## Language

Write code, UI text, documentation, and commit messages in English. Portuguese stays only where the hub reads v0.1 files: the compatibility tables in `hub/hub.py`, the migration tests in `tests/`, and [spec/v0.1.md](spec/v0.1.md).

## Run the tests

The CLI tests need Python 3.9 or later. Run them from the repository root. Each test builds a temporary hub.

```bash
python3 -m unittest discover -s tests
```

The desktop app tests need Node.js. The CI uses Node.js 24 and Python 3.12.

```bash
cd app/desktop
npm ci
npm run typecheck
npm test            # unit tests (Vitest)
npm run test:e2e    # builds the app, then Playwright drives it against a temporary hub and the real CLI
```

The CI workflow [.github/workflows/desktop.yml](.github/workflows/desktop.yml) runs the app checks on macOS, Windows, and Linux for each pull request that touches `app/desktop/` or `hub/`.

## Rules for changes

- The app never reads or writes the Markdown files of the hub. A new write needs a new `hub.py` command with JSON output and a method in `app/desktop/src/main/hub-cli.ts`.
- If you change the snapshot format, update `hub/hub.py`, `app/desktop/src/shared/model.ts`, `app/desktop/src/shared/parse.ts`, and `fixtures/snapshot.json` in the same change. `tools/make-fixture-snapshot.sh` regenerates the fixture.
- If you change the record format, update [spec/v0.2.md](spec/v0.2.md) and [hub/PROTOCOL.md](hub/PROTOCOL.md).

## Commit messages

A commit that applies a decision from the hub ends with a trailer that names the decision:

```
Decision: agent-hub/D-004
```
