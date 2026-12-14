<p align="center"><img src="docs/icon.png" width="100" alt=""></p>
<h1 align="center">Agent Hub</h1>
<p align="center">Follow your coding agents across projects on macOS, Windows and Linux.</p>
<p align="center"><a href="#quick-start">Quick start</a> · <a href="#data-and-costs">Data and costs</a> · <a href="#connect-the-cli">CLI setup</a> · <a href="app/desktop/README.md">Desktop development</a></p>

Agent Hub turns local Claude Code conversations into a searchable timeline. Pick a day, see which projects changed, then open the exact prompt, response, or file list behind an update. The optional `hub` CLI keeps decisions and results in Markdown so Claude Code and Codex can pick up where the last session ended.

![Agent Hub Activity showing project updates, a year of prompts, and the project sidebar with demo data](docs/activity.png)

## Quick start

Use Node.js 24 and npm to run the desktop app from source.

```sh
git clone https://github.com/macunaimaa/agent-hub.git
cd agent-hub/app/desktop
npm ci
npm run dev
```

1. Choose **Add a folder of projects**. If your repositories are in `~/work/atlas` and `~/work/billing`, select `~/work`.
2. Open **Activity** to explore local Claude Code sessions. Choose a day in the heatmap or switch to **Timeline** for the latest update per session that day.
3. Search for a phrase from a prompt or answer. Open a match to jump to its turn, or use **Show full session** to read across dates.

Right-click a project to pin it or change its name, initials and color. Open a project to read its latest report, follow a citation, or inspect HTML pages produced during a session.

To build an installer for your platform, run `npm run dist:mac`, `npm run dist:win`, or `npm run dist:linux` in `app/desktop`. Packages appear in `dist/`. See [Releases](https://github.com/macunaimaa/agent-hub/releases) for published builds when available.

## Data and costs

- **Read sessions locally.** The app indexes transcripts under `~/.claude/projects` or `$CLAUDE_CONFIG_DIR/projects`. It stores a local cache and leaves the original transcripts intact.
- **Generate summaries through Claude Code.** Automatic titles can send the first 600 characters of prompts to Claude. Project reports can include recent prompts, replies, commit history and hub notes. Both use your Claude Code login and consume usage.
- **Control automation in Settings.** Daily reports run when you first open an eligible project that day. Turning them off still allows automatic titles. The default $0.50 daily threshold pauses new automatic calls once reached. Manual reports can exceed it. Setting the threshold to zero removes the limit.

## Connect the CLI

For structured project history and agent hooks, install the CLI with Python 3.9 or later. From the repository root, preview the changes before installing.

```sh
python3 hub/hub.py install --dry-run
python3 hub/hub.py install
```

The installer creates `~/hub` or uses `$HUB_DIR`, adds a `hub` command under `~/.local/bin`, and registers hooks and an MCP server for Claude Code and Codex. It backs up edited configuration files. In Codex, use `/hooks` to review and trust the hooks.

From a project directory, run the following commands, substituting your project name for `atlas`.

```sh
hub adopt atlas
hub context
```

Adoption links the folder through `.hub` and adds project instructions. Agents can then record decisions, results, needs and questions. Use `hub status atlas/D-004 accepted` to accept a proposal or `hub answer atlas/Q-001 "Your answer"` to answer a question. Replace the example IDs with your own.

## Reference

| Task | Documentation |
| --- | --- |
| Install, update or migrate the CLI | [CLI manual](hub/README.md) |
| Configure agent behavior | [Recording protocol](hub/PROTOCOL.md) |
| Understand hooks and storage | [Architecture](hub/architecture.html) |
| Build and test the app | [Desktop development](app/desktop/README.md) |
| Implement the record format | [Specification v0.2](spec/v0.2.md) |
| Contribute changes | [Contributing](CONTRIBUTING.md) |

## License

The code is under the Apache License 2.0 ([LICENSE](LICENSE)). The text of the specification in `spec/` is under CC BY 4.0 ([spec/LICENSE](spec/LICENSE)).
