# UX and UI study: Agent Hub

This study was written for the earlier macOS app (SwiftUI). It records why the window is laid out the way it is. The desktop app in `app/desktop` keeps the main decisions: the sidebar with all projects, one project in focus, the inspector on the right, the categories as filters, and the search. It does not have Focus mode, drafts, the global quick-capture shortcut, or comments on a text selection. For the current behavior, read [SPEC.md](../SPEC.md).

## Projects window

The window is for following parallel work and for investigating one project at a time. Reading starts with all the projects and goes down to one record.

| Level | What it shows | Action |
|---|---|---|
| Projects | Display name, color, and the count of updates since the last visit. | Click the name to resume reading. Click the number to see the changes. |
| All activity | Recent updates from all projects, with tag, description, and date or time. | Click an update to open the record. |
| Project in focus | Next step, recorded blocker, and an index of categories with the title and date of the last change. | Click a category to filter. The title opens the record. |
| Activity or file | Timeline by day and task. The main area also shows search results and the open HTML page. | Open a record, a turn, or a comment at the place that matched. |

The search is at the top of the window. It accepts words spread across the project, the title, and the content. Results highlight the words and show the project, type, ID, and date. An exact ID and the title rank first. BM25 ranks matches in the content. When you come back from an HTML page, the app restores the query and the position in the results.

The sidebar keeps the order of the projects and shows the activity feed below them. The menu **Name and color…** changes the title and color of the project in focus. Updates are compared with the last visit saved on the Mac. The timeline gathers records without a time into one section per task. It marks the changes since the previous visit. When you return to a project, the app restores the filter, the query, the reading position, the state of the categories, and the open detail.

The pending view groups the items that wait for an answer by project. It shows what each need blocks. In the inspector of a decision, the choice and the reason come before the alternatives. Recognized references link to records and files in the hub.

## Trail, colors, and library

A code such as P1 or P2 goes with the project name in the sidebar and in the header. The selection also has its own stroke. The chosen color appears on surfaces, and controls adjust their contrast to the light or dark appearance. A star marks the active project that the hooks use.

The trail shows where reading started and how far it went. For example, **Search for "cache" › P1 · Atlas › D-002 › Draft**. The arrow and Cmd+[ go back one step. A click on the name of a level jumps straight to it. The history belongs to the window. The project's filters and reading positions are saved in local preferences.

**HTML files** is next to the project title. The list includes pages that are no longer among the 100 most recent updates in the sidebar. The title and the path tell apart two pages named `index.html`. An open page uses the center of the window for reading. **Open with** is also available on each row of the library.

## Focus mode

The **Focus mode** button, the shortcut Cmd+Shift+F, and the menu of a record open a space for reading and writing in the project color. The overview can stay hidden while the hub keeps receiving updates. The original record stays next to the editor and can be collapsed.

Each draft is linked to its record and saved locally. The **Drafts** panel, at the top right, opens the text next to its source. New drafts are pinned by default. The editor formats Markdown and switches between edit, preview, and side by side.

## Earlier design of v0.1

The goal of the app: the owner opens Agent Hub to do three things. First, learn what the agents did since the last time. Second, answer what only the owner can answer. Third, comment on or ask about anything, and know that the agent will receive it. Everything else is secondary. This study reviews the first version of the UI, collects references, and sets the decisions for v0.1.

## 1. Diagnosis of the first version

This is a heuristic evaluation (Nielsen) and a reading of the screenshots of the version built from the first spec.

| Problem | Heuristic or principle | Effect |
|---|---|---|
| Three fixed columns of similar width. The detail shares space with the composer and feels cramped. | Visual hierarchy. Fitts's law: important targets are small. | Nothing looks like the main element. Reading is tiring. |
| The filter by type turns into a hidden "All" menu when it does not fit. | Recognition rather than recall. | The user does not know that the filter exists or how many items each type has. |
| Gray badges without meaning ("1", "2", "6") in the sidebar. | Visibility of system status. | A number without a label does not say whether it is urgent. |
| Heavy monospace IDs on every row. "Visualization" or "Conversation" in place of the ID. | Minimalist design. | The visual noise is larger than the title. |
| Almost no color. Nothing tells a decision from a result or a question. | Consistency and standards. Preattentive processing. | You must read to classify. |
| The composer always shows a picker of 5 types and a 3-line editor that dominates the panel. | Hick's law. Progressive disclosure. | The main path, commenting, competes with rare options. |
| The status repeats: a pill on the row, the metadata line, and a field. | Minimalism. | Repetition with no new information. |
| Generic empty states. | Help and documentation. | They do not teach the next step. |
| No view of "what happened today" across projects. | The user's mental model. | To learn what the agents did, you must open each project. |

## 2. References

**Todoist (macOS and web)**, which the owner chose as the inspiration. The useful part is not the look alone. It is how Todoist organizes a long list of short items:

- The list is the main element. The content column is centered, with a maximum reading width and a lot of white space. A thin rule separates the rows. The view title is large and bold.
- The sidebar has three blocks. The main action is at the top ("Add task", always visible, in the brand color). Then come smart views (Inbox, Today, Upcoming). Then come projects, each with a colored marker and a gray count on the right.
- Each row has a marker on the left (the circle) and the title in normal weight. A small metadata line uses color only where color means something: a late date in red, or a priority.
- The detail is a layer. Opening a task does not change the screen. It opens a panel with the title, description, metadata, and comments, with the comment field fixed at the bottom.
- Comments show an avatar, a name, a time, and the text. Actions appear on hover.
- Quick add has a global shortcut. It shows one large line of text and, below it, chips for project, date, and priority instead of a form.
- Day sections have a bold header ("Nov 19 · Today · Thursday") with a rule below.
- A warm brand color (coral red) appears sparingly: the main action, the selection, and urgent counts.

**Apple HIG, Liquid Glass (macOS 26).** Glass is for the layer of controls and navigation that floats over the content: the sidebar, the toolbar, buttons, and floating panels. It is not for the content itself. Use it sparingly. Group nearby elements in one container. Do not stack glass on glass. Keep the text contrast. Before macOS 26, the equivalent is a translucent material (`.regularMaterial`).

**Things 3 and email inboxes (Linear Inbox, Mail).** "Unread" is a dot in the accent color, not a loose count. The selection persists. The keyboard is a first-class input: up and down arrows move, and Return opens.

**UX laws applied.** Hick: fewer choices on the main path. Fitts: the main action is large and near where the eye is. Jakob: the user already knows the Todoist and Mail pattern, so do not invent a new one. Progressive disclosure: rare options go in a menu. Serial position effect: what matters goes at the top, the blocker and the next step.

## 3. Design decisions

### Information architecture

```
Sidebar                               Content (max width 760)            Inspector (layer on the right)
  [+ New annotation]  (Cmd+N)           large title + summary              detail of the selected item
  Search              (Cmd+K)           NOW card (blocker, next step)      fields, conversation turns
  Today               n                 filter chips with counts           comments (Todoist style)
  Needs you           n                 list grouped by day                composer fixed at the bottom
  Conversations       n unread
  My projects
    # project  ★      n pending
```

- Two fixed columns, the sidebar and the content. The detail goes in an **inspector** that appears when you select an item and goes away when you close it, like the Todoist task panel. The list is never squeezed.
- A new **Today** view shows everything the agents recorded today, in all projects, grouped by project. It answers "what happened?" directly.
- "For later and conversations" becomes **Conversations**, an inbox of threads with an "Unread" filter.
- HTML pages open in the content area at full width, with "Back". The comments on a passage stay in the inspector next to it. A click on a highlighted passage scrolls to its comment.
- **Search (Cmd+K)** is a palette that searches all projects. Return opens the first result.

### Visual language

- The coral accent color (warm red, after Todoist) is only for the main action, the selection, unread items, and counts that ask for action.
- Each record type has a fixed color and symbol in the round marker on the left of the row, where Todoist puts its circle. Decision is purple, result is blue, need is orange, question is pink, conversation is gray, and HTML page is teal.
- Each project gets a stable color, derived from its name, in the "#" marker.
- The ID uses the normal font, small, in the type color, inside the metadata line. It is never larger than the title.
- Thread states are pills: queued (orange), answered (green), for later (blue), and archived (gray).
- Liquid Glass (macOS 26 and later) goes on the NOW card, the filter chips, the composer, the page bar, the floating buttons, and the capture window. Content (rows and text) has no glass. On macOS 14 and 15, a translucent material replaces it.
- Type: the view title is 26 pt bold. The row title is body size (13 pt). Metadata is 11 pt in the secondary color. Spacing follows a 4 and 8 pt grid.

### Interaction

- The composer works like Todoist's. It is one line that grows. Return sends, Option+Return adds a line break, and Cmd+Return also sends. The type appears as a chip with a menu, and the default is "Comment". "Ask the agent" shows a hint of what will happen.
- Thread actions (Reply, Send to the agent, Archive) appear on hover.
- Keyboard: up and down arrows move through the list. Escape closes the inspector. Cmd+N creates an annotation, Cmd+K searches, Cmd+R reloads, and Option+Cmd+H opens the global capture.
- Empty states teach the next step, for example how to adopt a project.

## 4. What does not change

- The app still only reads `hub snapshot` and writes through CLI commands.
- The redesign needed no new write command.

## 5. How to validate in the pilot

- Time to answer "what did the agents do today?". The goal: open the app and read the Today view without clicking a project.
- The share of "Ask the agent" comments that get an answer. The `answered` state already measures it.
- How often the owner opens the composer and abandons it. Observe it directly during the two weeks of the pilot.
- Once a week, ask the owner to narrate one session of use aloud (a light think-aloud evaluation).
