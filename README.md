<img src="docs/icon.png" width="96" alt="Agent Hub icon">

# Agent Hub

Agent Hub keeps a record of what your coding agents decide, need, measure, and ask, in every project, at the moment it happens. When you come back to a project, you see what changed, what waits for your answer, and why each decision was made. Your next agent conversation starts with the same context, so you do not explain the project again.

Each project gets a folder in `~/hub/<project>/`. Agents such as Claude Code and Codex write plain Markdown records there. The desktop app shows the records in order. You can accept a decision, leave it pending, or comment on any record or HTML page. A comment of type **Ask the agent** reaches the agent in the next conversation of that project, and the reply comes back to the app.

| I want to | Read |
|---|---|
| Learn the app and the CLI | [Illustrated guide](docs/guide.html). Open the file in a browser after you clone the repository. |
| Look up a CLI command | [CLI manual](hub/README.md) |
| Tell an agent what to record and in which format | [Hub protocol](hub/PROTOCOL.md) |
| Understand hooks, files, and guarantees | [Architecture](hub/architecture.html) |
| Understand the desktop app | [App spec](SPEC.md) and [UX study](docs/ux-study.md) |
| Implement the record format in another tool | [Specification v0.2](spec/v0.2.md) |
| Contribute | [CONTRIBUTING.md](CONTRIBUTING.md) |

![Agent Hub showing the Today view: each decision with the results that answer it](docs/screenshot.png)

The system has two parts:

- **The `hub` CLI** (`hub/hub.py`) is one Python file that needs Python 3.9 or later and only the standard library. It runs on macOS, Linux, and Windows. It installs a start hook and a stop hook in Claude Code and Codex. The start hook gives the agent the project context: current state, accepted decisions, open questions, and comments that wait for a reply. The stop hook asks the agent to write a log entry when code changed and the conversation recorded nothing.
- **The Agent Hub desktop app** (`app/desktop`) runs on macOS, Windows, and Linux. It is built with Electron, React 19, and `@astryxdesign/core`. The app reads the hub with `hub snapshot` and writes only through CLI commands. The files in the hub stay the source of truth. The app refreshes when a file in the hub folder changes.

## Installation

### Install the CLI

```bash
git clone https://github.com/macunaimaa/agent-hub.git
cd agent-hub
python3 hub/hub.py install --dry-run   # shows what would change and writes nothing
python3 hub/hub.py install
```

`hub install` does these things:

- It copies the hub into `~/hub`, or into `$HUB_DIR` when that variable is set. It does not touch existing projects.
- It creates the `hub` command. On macOS and Linux, the command is the symbolic link `~/.local/bin/hub`. On Windows, the command is the shim `%USERPROFILE%\.local\bin\hub.cmd`.
- It adds a short block to `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`.
- It registers the `SessionStart` and `Stop` hooks in `~/.claude/settings.json` and `~/.codex/hooks.json`. Hooks from other tools stay in place.
- It lets agents write in `~/hub` (`additionalDirectories` in Claude Code, `writable_roots` in Codex).
- It registers the MCP server in Claude Code and Codex.
- It saves a `.bak-hub` backup of each configuration file it changes.

A second run updates the files and duplicates nothing. The hooks and the MCP server call the Python interpreter that ran `hub install`, by its full path.

After the install, do these steps:

1. In Codex, run `/hooks` once and trust the two hub hooks. Codex ignores hooks that you have not trusted.
2. If your shell cannot find `hub`, add `~/.local/bin` to `PATH`. On Windows, the install prints the PowerShell command that adds `%USERPROFILE%\.local\bin`. Run it and open a new terminal.
3. Tell the hub who you are: `hub config owner <your name>`. Today lists the open questions, and the needs whose owner is this name, in one line above the days.

### Install the desktop app

Each tag that starts with `v`, for example `v0.1.0`, publishes installers on the [Releases](https://github.com/macunaimaa/agent-hub/releases) page:

| System | File |
|---|---|
| macOS (Apple silicon and Intel) | `.dmg` |
| Windows (x64) | `.exe` (NSIS installer) |
| Linux (x64) | `.AppImage` and `.deb` |

The builds are not signed yet. The first time you open the app, do one of these steps:

- On macOS, right-click **Agent Hub** in Applications and choose **Open**.
- On Windows, when SmartScreen blocks the installer, click **More info** and then **Run anyway**.

To build the installer for your own system, you need Node.js. The CI uses Node.js 24.

```bash
cd app/desktop
npm ci
npm run dist
```

`npm run dist:mac`, `npm run dist:win`, and `npm run dist:linux` build for one system. The installers go to `app/desktop/dist/`.

The app looks for the hub in `$HUB_DIR`, then in `~/hub`. It runs the CLI with `python3` (with `py -3` on Windows). You can change the hub folder and the Python command in **Settings**.

## Follow your Claude Code sessions

The desktop app also reads the Claude Code sessions on your computer (`~/.claude/projects`) and shows them by project, without any setup in the projects themselves.

- **Folders of projects.** In Settings, add the folder where your projects live (for example `~/work`). Each folder inside it becomes a project in the sidebar. The app reads the session files and never writes to them.
- **Activity.** The first screen shows the sessions running now, a heatmap of prompts per day, and a tree you open level by level: day, then project, then session, then prompt, then what the agent did (files edited, commands run, pages read).
- **Pages inline.** An HTML page a session wrote inside the project shows inside the session, in a sandboxed frame, like an artifact in a chat.
- **Daily report.** A project's page starts with a short report written by Claude Code (`claude -p`, no tools, no saved session) from the last seven days of sessions, commits and the hub's NOW note. The "Every day" switch writes one the first time you open an active project each day; the button writes one now, short, medium or long. The same call writes a one-line description of each recent session.

## Use the hub with agents

In a working folder, ask the agent to run `hub info` and follow its instructions. The agent runs `hub adopt <project>`. That command writes a `.hub` file in the folder, creates the project folder in `~/hub/`, and adds one instruction block to the repository's `AGENTS.md`. `CLAUDE.md` only imports that file with `@AGENTS.md`. After that, every conversation in the folder starts with `[hub]` lines in the context. The lines include what was left pending in the previous session.

The agent records with `hub record <project> D|N|R|Q`. The command picks the next free ID, writes `project:`, and records every agent decision as `proposed`. You accept a decision in the app or with `hub status <project>/D-004 accepted`. Each record has a global ID such as `atlas/D-004`.

Every decision carries a `summary`, one sentence without jargon about what changes for the user. A decision with `--impact high` covers architecture, user flow, data, API, or migration. For such a decision, the hub creates an explanation page in `viz/` with sections for before and after, the flow, the effect on the system, the tests, and how to undo it. The app marks the page as a draft until the agent fills in every section.

| File in `~/hub/<project>/` | Content | ID |
|---|---|---|
| `NOW.md` | Goal, where the agent left off, next step, and blocker | none |
| `decisions.md` | Choices with context, reason, alternatives, and state | `D-` |
| `needs.md` | What is missing: an access, a piece of data, or a person | `N-` |
| `results.md` | Results, each with its source | `R-` |
| `questions.md` | Questions for you, each with the assumption the agent made | `Q-` |
| `sessions/` | One log per conversation | none |
| `viz/` | HTML pages | none |
| `annotations.jsonl` | Your comments and the agents' replies (append-only) | `A-` |

A folder without `.hub` uses the active project. Set it in the app with **Make active project**, or with `hub activate <project>`.

## CLI commands

`hub help` prints every command. The [CLI manual](hub/README.md) explains them with examples.

| Group | Commands |
|---|---|
| For agents | `hub info`, `hub adopt`, `hub record`, `hub pending`, `hub mcp`, `hub inbox` |
| Records | `hub status`, `hub show`, `hub config` |
| Daily use | `hub overview`, `hub me`, `hub open`, `hub link` |
| Projects | `hub new`, `hub ls`, `hub id`, `hub context` |
| Checks | `hub check`, `hub stats`, `hub index` |
| Install and upgrade | `hub install`, `hub migrate` |
| App | `hub snapshot`, `hub html`, `hub import-html`, `hub activate`, `hub annotate`, `hub reply`, `hub promote`, `hub archive`, `hub annotations` |

## Migrate from v0.1

Version 0.1 of the hub used Portuguese names for files, fields, and states, for example `decisoes.md` and `aceita`. Version 0.2 uses English names. To convert a v0.1 hub, run these commands:

```bash
hub migrate --dry-run   # lists every rename and rewrite; writes nothing
hub migrate
```

Before it changes anything, `hub migrate` copies the whole hub to `<hub>.backup-YYYYmmdd-HHMMSS` in the same parent folder. The command is idempotent. A second run reports that there is nothing to migrate.

You do not have to migrate. The CLI, the hooks, and the app still read v0.1 names, and the Portuguese command names still work. New records use English names.

## MCP server

`hub mcp` is an MCP server over stdio for agents without hooks, such as bots. It has two tools:

- `record_decision` records a decision. It takes the same fields as `hub record`.
- `list_pending` lists what waits for an answer, with deadlines and fallback plans.

`hub install` registers the server in Claude Code and Codex. Agents in the cloud can also drop JSON records in a synced folder (`hub config inbox <folder>`), which `hub inbox` imports. The inbox is experimental.

## Specification

- [spec/v0.2.md](spec/v0.2.md) is the current specification of the record format, the snapshot, and the MCP server.
- [spec/v0.1.md](spec/v0.1.md) is the earlier Portuguese version. It is kept for history.

## Limits

- The hooks guarantee the context at the start of a conversation and the reminder at the end. They do not guarantee the quality of what the agent writes. `hub stats` shows how often conversations with work left a log.
- An **Ask the agent** comment reaches the agent only when a new conversation starts in the project. The hub cannot push a comment into a conversation that is already open.
- Clients without hooks need the context by hand (`hub context` in the project folder) or the MCP server.
- One hub has one owner. Nobody has tested the inbox with a real synced folder yet.

## Repository language

English is the default language of this repository. Code, UI text, documentation, and commit messages are in English. The hub still reads files written in the v0.1 Portuguese format, and the migration tests in `tests/` use v0.1 Portuguese files on purpose.

## License

The code is under the Apache License 2.0 ([LICENSE](LICENSE)). The text of the specification in `spec/` is under CC BY 4.0 ([spec/LICENSE](spec/LICENSE)).
