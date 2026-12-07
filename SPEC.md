# Agent Hub desktop app: product spec

Agent Hub is the desktop interface of the hub. It runs on macOS, Windows, and Linux. The owner of the hub uses it to read what agents recorded, decide on proposed records, and comment on any record, session, or HTML page. The owner is the name set with `hub config owner`.

This document describes the app in `app/desktop` as it is. The record format, the CLI, and the snapshot are specified in [spec/v0.2.md](spec/v0.2.md). The commands are in the [CLI manual](hub/README.md). The design reasoning behind the layout is in the [UX study](docs/ux-study.md).

UI language: English. No emojis.

## Rules

- The app never reads or writes the Markdown files of the hub. It reads with `hub snapshot` and writes with CLI commands.
- The hub folder is the **Hub folder** setting, then `$HUB_DIR`, then `~/hub`.
- The Python command is the **Python** setting. When the setting is empty, the app tries `python3` and then `python`. On Windows, it tries `py -3` and then `python`.
- Free text from the owner always goes to the CLI on stdin (`--text -`), never as an argument.
- The app accepts snapshot version 3 only. With another version, it shows an error that asks for a newer hub.

## Data flow

| Step | Owner | Result |
|---|---|---|
| Record | Agents and hooks | Files in `~/hub/<project>/`. See [spec/v0.2.md](spec/v0.2.md). |
| Read | Main process, `HubCli.snapshot()` | The main process spawns `python <hub>/hub.py snapshot` and parses the JSON once, in `src/shared/parse.ts`. Every other module trusts the typed `Snapshot` from `src/shared/model.ts`. |
| Watch | Main process, `HubService` | chokidar watches the hub folder to a depth of 4. It ignores `.git`, `.state`, `node_modules`, `.DS_Store`, `.events.jsonl`, `.eventos.jsonl`, and `index.html`. A change schedules a new snapshot after 250 ms. Only one snapshot runs at a time. Changes that arrive during a run cause exactly one more run. |
| Push | Main process to renderer | Each new snapshot, or an error, goes to every window on the `hub:snapshot` channel. |
| Write | Renderer, preload, main process, CLI | The renderer calls `window.hub.*`. The main process runs one CLI command, then takes a new snapshot. |

### Writes

The app uses only these CLI commands:

| Action in the app | Command |
|---|---|
| Accept, leave pending, back to proposed, mark as unverified | `hub status <project>/<ID> <state>` |
| Comment on a record, a session, a page, or the project | `hub annotate <project> --type <type> [target] --text -` |
| Reply in a thread | `hub reply <project> <A-id> --author owner --text -` |
| Send a question for later to the agent | `hub promote <project> <A-id>` |
| Archive a thread | `hub archive <project> <A-id>` |
| Make a project active, or clear it | `hub activate <project>` or `hub activate --none` |
| Import an HTML page or a folder | `hub import-html <project> <path>` |

The comment types are `comment`, `later`, `ask_agent`, `understood`, and `unclear`. The UI calls them **Comment**, **Question for later**, **Ask the agent**, **Understood**, and **Unclear**. The targets are `--target-item <ID>`, `--target-viz <file>`, `--target-session <file>`, or no flag for a project note.

Before it calls `hub status`, the main process checks that the ID matches `<project>/<D|R|N|Q>-<number>`. A value that starts with `-` never reaches the CLI as an option.

## Views

### Needs you

The home view. **Ctrl+1** or **Cmd+1** opens it from anywhere. It greets the owner and counts what waits for an answer.

- Each card shows one record that waits for the owner: a proposed or pending decision, an open question, or a need whose owner is the configured owner. The card shows the global ID, the state, the impact, the summary, the context, the decision, the reason, the fallback, and the deadline.
- **Accept** and **Leave pending** change the state in one click. **Details** opens the record. A high-impact decision also has **Open visual explanation**.
- Keyboard: arrow keys move between cards, **A** accepts, **P** leaves pending, and **Enter** opens.
- Below the cards, **Unlogged sessions** lists conversations that changed files and left no log. **Project activity** shows one bar per day for the last 30 days.

### Overview

The second tab of the home view. It shows the signals that `hub overview` derives for each project. The filters are **All**, **Review**, **Blockers**, **Pending**, and **Missing context**. A project card opens to show each signal with its sources. **Ask the agent…** writes an `ask_agent` comment for the next conversation of that project. The comment targets the record that the signal cites, when there is one.

### Project timeline

One project at a time. The header shows the `NOW.md` card: **Next step**, **Blocked by**, **Left off**, and **Updated**. **Open NOW.md** opens the file in the default editor.

- The timeline groups records and session turns by day and by task. All the turns of one session in one day become one card.
- Kind chips filter by record type. The **Filter** field matches text in the timeline.
- A decision without a reason shows the note "why not recorded".
- **HTML files** opens the library. **Notes** opens the project notes. The project menu has **Name and color…**, **Make active project**, and **Open folder**.

### Session as a story

A session log reads as a story. The header shows the agent, the date, the hours, and the number of steps. Each step shows what was done, and when present, **Tests**, **Still to verify**, **Files**, and **Records created or cited**. A cited ID such as `D-004` or `atlas/D-004` links to its record.

### Item detail

The inspector opens on the right side when you select a record. A decision starts with its summary and a link to its explanation page. Then the inspector shows the context, your answer, and the labeled fields: **Why**, **Alternatives**, **Assumptions**, **Source**, **Deadline**, **If you don't answer**, **Accountable**, **Agent**, **Commits**, and **Mentions**. A section appears only when its field has a value.

- **State changes are reversible.** **Accept**, **Leave pending**, and the **Change state** menu (**Back to proposed**, **Mark as unverified**) change the state. An unverified result has **Mark as verified**. After each change, a toast offers **Undo** for 8 seconds. **Ctrl+Z** or **Cmd+Z** also undoes the last change when no text field has focus. Undo sends the `previous` value that `hub status` returned.
- A record marked `sensitive` is blurred until you click **Show**.
- A high-impact decision without a finished explanation page shows **Visual explanation missing**, or a draft note.

### Comments

The bottom of the inspector holds the comment threads of the selected record and a fixed composer. The composer has a type menu (default **Comment**) and **Send**. **Ctrl+Enter** or **Cmd+Enter** also sends.

- Each thread shows its state: **Note**, **For later**, **In the agent queue**, **Answered**, or **Archived**. A reply from an agent that you have not opened shows **New reply**.
- Thread actions: **Reply**, **Send to the agent** (for a question for later), and **Archive**. Archived threads stay hidden until you click **Archived (n)**.
- **Conversations**, at the bottom of the sidebar, lists the threads of all projects. Its filters are **All**, **Unread**, and **In the agent queue**.

### HTML library

**HTML files** lists the pages in the project's `viz/` folder and its subfolders.

- The **Gallery** layout shows a thumbnail of each page. The **List** layout shows rows. Both group the pages by date: **Today**, **This week**, **This month**, then by month and year. A page without a date goes under **No date**.
- The filter matches the title, the file path, or the decision that the page explains.
- **Import** opens a dialog for one page or a folder with its assets, then runs `hub import-html`.
- **Open with** offers **Open with the system app** and **Show in folder**.

To make a thumbnail, the main process loads the page in a hidden, sandboxed window of 1280 by 800 pixels. It waits for the load, or for 8 seconds at most, and captures a PNG 640 pixels wide. The cache key is the path, the modification time, and the light or dark theme. The cache is in `<userData>/thumbnails`.

### Page reader

A page opens in a sandboxed `iframe` in the main area. The main process serves the page on the `hubpage://local/<absolute path>` scheme.

- The scheme serves only files inside the hub folder, after it follows symbolic links. Any other path gets `403`.
- The `iframe` sandbox is `allow-scripts allow-same-origin allow-popups allow-forms`. The page has no access to the app API.
- A link to `http` or `https` opens in the system browser. The app window never navigates.
- **Comments** shows the page's threads in the inspector. **Open with system app** opens the file outside the app.

### Search

**Ctrl+K** or **Cmd+K** searches everything in the snapshot. Every word of the query must match. Titles and IDs weigh more than body text. The scope is **All projects** or the current project. Arrow keys and **Enter** open a result. **Escape** closes the search.

### Sidebar

The sidebar has the **Needs you** entry with its count, the project list, the **All activity** feed of recent records from every project, a live status dot, a reload button, and **Conversations** with the number of unread replies. A star marks the active project. Each project has a code such as `P1` and a color. **Name and color…** changes how the project looks in this app. The CLI keeps the original project name.

### Welcome

When the app cannot find `hub.py` in the hub folder, it shows the install command `python3 hub/hub.py install` with a **Copy** button.

## Local state

| What | Where |
|---|---|
| Hub folder and Python command | `<userData>/settings.json` |
| Read marks for replies, project names and colors, library layout, the dismissed welcome banner | `localStorage` in the renderer |
| Thumbnails | `<userData>/thumbnails/` |

None of this state goes into the hub.

## Security

- The main window runs with `contextIsolation`, `sandbox`, and no Node.js integration. The preload script exposes the typed `HubApi` from `src/shared/ipc.ts` as `window.hub`.
- In a packaged build, the renderer has a Content Security Policy. It allows scripts from the app only, frames from `hubpage:` only, and no network connections.
- `openPath` and `showInFolder` act only on paths inside the hub folder. `openExternal` accepts only `http`, `https`, and `mailto`.

## Testing and capture flags

| Variable | Effect |
|---|---|
| `AGENTHUB_FIXTURE=<snapshot.json>` | Reads a snapshot file instead of the CLI. State changes apply to the copy in memory. |
| `AGENTHUB_VIEW=needs\|overview\|timeline\|item\|session\|library\|reader\|conversations` | Opens a view at start. |
| `AGENTHUB_SELECT="<project>\|<ID>"` | Selects a record at start. |
| `AGENTHUB_SHOT=<png>` | Captures the window to a PNG and quits. |
| `AGENTHUB_THEME=light\|dark`, `AGENTHUB_SIZE=<W>x<H>`, `AGENTHUB_USER_DATA=<dir>` | Theme, window size, and settings folder. |

`app/desktop/scripts/make-demo.mjs` builds a demo hub and a snapshot fixture. `app/desktop/scripts/capture.mjs` captures every view in light and dark. See [app/desktop/README.md](app/desktop/README.md).

## Not in this app

The earlier macOS app had these features, and the desktop app does not have them yet: comments on a text selection inside an HTML page, Focus mode with drafts, the global quick-capture shortcut, and per-project "new since your last visit" counts.
