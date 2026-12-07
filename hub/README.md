# Agent Hub CLI manual

The CLI needs Python 3.9+ and only the standard library. It runs on macOS, Linux, and Windows. The default storage folder is `~/hub/`. Set `HUB_DIR` to use another folder. For the first install, follow the [project README](../README.md#installation).

## Start a project

Run these commands in the folder of the repository you want to track. Replace `atlas` with the project name.

```bash
hub info
hub adopt atlas
hub context
```

`adopt` creates or reuses the project, writes `.hub`, and adds local instructions for agents. The hook looks for the link in the current folder and its parents. In a folder with no link, it uses the active project set by `hub activate atlas`. Use `hub activate --none` to clear that choice. In clients without hooks, give the agent the output of `hub context`.

## Find the command

| Task | Command |
|---|---|
| Compare blockers, conflicting records, and questions | `hub overview`, `hub overview atlas`, or `hub overview atlas --json` |
| See every project and its next step | `hub ls` |
| See the questions and needs that wait on you | `hub me` |
| Create only the project's record folder | `hub new atlas` |
| Link the current folder to the project with `.hub` | `hub link atlas` |
| Record a decision (it starts as `proposed`) | `hub record atlas D --title "…" --decision "…" --why "…"` |
| Record a need, a result, or a question | `hub record atlas N\|R\|Q --title "…"` with `--owner`, `--blocks`, `--value`, `--source`, `--assumption`, `--deadline`, `--fallback`, `--expires`, `--sensitive` |
| Accept a decision or change its state | `hub status atlas/D-004 accepted` (or `proposed`, `pending`, `unverified`, `"superseded by D-0xx"`) |
| Read a record by its global ID | `hub show atlas/D-004` |
| See what waits for an answer, with deadlines | `hub pending` or `hub pending atlas` |
| Set the hub owner or the inbox folder | `hub config owner Ana` or `hub config inbox ~/Dropbox/hub-inbox` |
| Import JSON records from cloud agents | `hub inbox` |
| Serve the MCP tools over stdio | `hub mcp` |
| Get the next free ID for a decision, need, result, or question | `hub id atlas D` (prints `atlas/D-005`) |
| Build the hub dashboard or open it in the browser | `hub index` or `hub open` |
| Find format errors, or see record coverage for the last seven days | `hub check` or `hub stats 7` |
| Read the same state the app reads | `hub snapshot` |
| Upgrade a v0.1 hub to v0.2 | `hub migrate --dry-run`, then `hub migrate` |
| See every command and the hook syntax | `hub help` |

`hub status` prints JSON with `gid`, `state`, and `previous`. To undo the change, pass the `previous` value back to `hub status`. The command also accepts the v0.1 Portuguese state words and writes the English ones.

`hub config owner` sets the name that "Needs you" matches against `owner:`. The `HUB_OWNER` environment variable overrides it.

## Catalog HTML pages

```bash
hub html                 # project of the current folder, or the active project
hub html atlas --json    # for an agent or a script
hub import-html atlas "/path/to/report.html"
hub import-html atlas "/path/to/published-folder"
```

The listing walks `viz/` and its subfolders. It accepts `.html` and `.htm` in any letter case. The JSON is a list of objects with `title`, `file` (relative to the project), and `date`. The date comes from the file name prefix when there is one. Otherwise it comes from the file's modification time. An empty library returns `[]`.

The import copies one file or a whole published folder and keeps the relative paths of its assets. The destination gets a date prefix when it has none. If the destination exists, the command refuses and names the conflicting file. A folder import skips hidden entries, symbolic links, and `node_modules`. For a later version of the same page, update the copy in `viz/` or import the folder under another name.

In the snapshot, a page at the top of `viz/` keeps its file name as its ID, for example `V:2026-11-30_report.html`. A nested page gets an ID such as `V:2026-11-30_report/maps/index.html`. In the app, open **HTML files**, select the page, and use **Open with** to pick an external app.

## Annotate, reply, and archive

Run this example in a folder linked to `atlas` that already has decision `D-001`. The text comes from stdin. Keep the ID that the annotation command returns.

```bash
question=$(printf '%s\n' 'When should we revisit this decision?' |
  hub annotate atlas --type later --target-item D-001 --text - |
  python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
hub promote atlas "$question"
hub context
printf '%s\n' 'At the next project review.' |
  hub reply atlas "$question" --author agent:codex --text -
hub annotations atlas
```

Use `hub archive atlas "$question"` when the conversation is over. To send the question straight to the agent's next session, create the annotation with `--type ask_agent`. The other types are `comment`, `understood`, and `unclear`. To comment on an HTML page, use `--target-viz viz/file.html` with `--exact`, `--prefix`, and `--suffix`. For a session, use `--target-session sessions/file.md`. `reply`, `promote`, and `archive` need an annotation ID that exists in the project.

## Upgrade from v0.1

Version 0.2 writes English file names, field keys, and states. A v0.1 hub uses Portuguese ones. To convert the hub, follow these steps.

1. Run `hub migrate --dry-run`. It lists every rename and rewrite and changes nothing.
2. Run `hub migrate`.

Before it changes anything, `hub migrate` copies the whole hub to `<hub>.backup-YYYYmmdd-HHMMSS` next to it. Then it renames files and folders and rewrites keys, states, and fixed texts in records, `NOW.md`, session logs, annotations, config, events, and state. It does not change pages in `viz/`, except for the draft marker line of an explanation page. It does not touch an inbox folder that the config points outside the hub. The command is idempotent. A second run reports that there is nothing to do.

You do not have to migrate. The CLI, the hooks, and the app still read v0.1 names. The Portuguese command names also still work, for example `hub registrar`, `hub pendencias`, and `hub anotar`. New records use English names in both cases.

## Windows

`hub install` works the same way on every system. It copies the hub, installs the hooks, and registers the MCP server. The hook and MCP commands call the Python interpreter that ran `hub install`, by its full path. They do not call a fixed `python3`.

- On macOS and Linux, the install creates the symbolic link `~/.local/bin/hub`.
- On Windows, the install creates the `hub.cmd` shim in `%USERPROFILE%\.local\bin`. If that folder is not on `PATH`, the install prints the command that adds it. Run that command and open a new terminal.

## Quick diagnosis

| Symptom | What to check |
|---|---|
| The shell cannot find `hub` | Check that `~/.local/bin` (on Windows, `%USERPROFILE%\.local\bin`) is on `PATH`. The installer puts the command in that folder. |
| The hooks fail after you upgrade or move Python | Run `hub install` again with the Python you want the hooks to use. |
| The app and the terminal show different projects | Check the value of `HUB_DIR` in both processes and the link that `hub info` reports. |
| A question is still in the queue | Check for the question in `hub context` in the linked folder, then start a new conversation with hooks turned on. |
| An HTML page opens without images or styles | Import the published folder and check the relative paths in the copy under `viz/`. |

The formats that agents write are in the [hub protocol](PROTOCOL.md). To see how hooks, files, and the snapshot fit together, read the [hub architecture](architecture.html).
