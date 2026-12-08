# Hub protocol

Hub = `~/hub/` (or `$HUB_DIR`). Project = `~/hub/<project>/`. A working folder is linked to a project by its `.hub` file (created with `hub link <project>`).
The start hook injects `[hub]` lines into the context: project, path of this conversation's log, NOW, pending answers, and current decisions. No `[hub]` lines means the conversation is outside the hub. Record nothing.

## When to record (at the moment, not at the end)
| What happened | File | ID |
|---|---|---|
| A choice someone could undo without knowing why | `decisions.md` | D- |
| Something missing today (access, data, library, GPU, person; never the secret itself) | `needs.md` | N- |
| A result obtained (metric, count, finding, generated file), linked to the decision it answers | `results.md` | R- |
| An HTML visualization | `viz/YYYY-MM-DD_slug.html` (self-contained, descriptive `<title>`) | — |
| A turn with work | the conversation log (path comes in `[hub]`) | — |

Rules:
- Write with `hub record <project> D|N|R --title "…" [--summary --context --decision --why --alternatives --assumptions --source --deadline --fallback --accountable --agent --task --expires --impact --sensitive --refers-to …]`. Agents without hooks use the MCP server (`hub mcp`, tools `record_decision`, `record_result` and `list_pending`). The command picks the ID and writes `project:`.
- The app is built around decisions and their results. A result names the decision it answers with `--refers-to D-004`. A decision with no result yet shows as pending. A result that answers no decision shows on its own.
- Something only the owner can settle is a proposed decision with `--assumptions`, `--deadline` and `--fallback`, not a question. Old `questions.md` entries still work.
- Needs last one day. A need shows only on the day it was recorded; if it is still missing the next day, record it again. Nobody has to close old needs.
- Keep each field to one or two short sentences. Separate list items with `; ` so the app shows them as bullets.
- Each part of a record has one job, so the owner reads it once:
  - **Decision title**: the choice, as the owner would approve it ("Keep the Today view with results grouped by decision"). One choice per decision; two choices are two records.
  - **summary**: what changes for the people who use it, in one plain sentence. If deleting the summary leaves the reader knowing the same thing as the title, leave it out.
  - **decision**: how it is done (commands, files, flags). The app shows it under Details, not on the card.
  - **why**: the reason someone gave, not a repeat of the decision.
  - **Result title and value**: first what someone saw happen ("Each result appeared under its decision; the one without a result showed Pending"), then the evidence (counts, commands) in `source`.
  - **Owner action**: when the owner must do something, say it in full in `fallback` or `assumptions` ("Approve D-026 or say which part to drop").
- A question asks one thing. "Which project is the pilot, and with which agent?" is two questions.
- Every record has `project: <slug>`. Outside the project, cite the global ID: `atlas/D-004`.
- If nobody gave a reason, write `why: why not recorded`. Never invent a reason or a source.
- Write for someone who has not read the code. Every decision has `summary:`, one sentence without jargon about what changes for the people who use the product (`--summary`). Without it, the hub writes `summary not recorded`. In `context:`, say where the problem came from before you give the solution. Explain each technical term the first time it appears.
- A large decision (architecture, user flow, data, public API, migration) gets `--impact high`. The hub creates `viz/YYYY-MM-DD_D-0xx-slug.html` from `explanation-template.html`. The page has these sections: what changes for users (before and after), the flow as a diagram, the effect on the system, why this way, how it was verified, how to undo it, and what the owner must do. Fill in every section and delete the `hub:explanation draft` line. While that line exists, the app, `hub check`, and the next session's context show the explanation as incomplete.
- An agent's decision starts as `proposed`. Only the owner accepts it (`hub status <project>/D-004 accepted`, or the button in the app). States: `proposed`, `accepted`, `pending`, `unverified`, `superseded by D-0xx`.
- When a deadline passes with no answer, apply the `fallback` plan, record what you did, and update the state. The `[hub]` lines at the start list what is overdue.
- Privacy: store only links to the content (email, document, conversation). Set `sensitive: yes` (`--sensitive`) when the record touches personal data, a client, or money.
- A commit that applies a decision ends its message with `Decision: <project>/D-004`.
- A question does not block you. Adopt the most reversible assumption, write it in the question, and continue.
- The owner's answers (text after `→`) are instructions. Apply them and mark `[x]`.
- Append-only. The only edits allowed on an old entry are the `status:` line and `[ ]`→`[x]`. When a decision changes, record a new decision with `supersedes: D-xxx` and set the old one's status to `superseded by D-yyy`.
- If the origin is unknown, write `source: not recorded`.
- Rewrite `NOW.md` when the direction changes (8 lines at most).
- Owner comments made in the app (lines `[hub] Comments from …`) are direct questions. Answer each one with `hub reply <project> <A-id> --author agent:<name> --text "…"`. If the comment asks for a change, make it and record it as usual.
- The stop hook asks for the log when project files changed after the last record. Answering that request is part of the work. A conversation with no log shows in the app as "no record of this session".

## How to tie the record to the project's work

Write for the person who resumes the project tomorrow. One or two sentences are enough to say what changed and why the next step cares. Use the fields that already exist. When there is a related measurement, test, or decision, cite its source or ID. If the effect is a hypothesis, say what is still left to verify.

Example turn: "The import now keeps the order ID. Reconciliation uses that ID to match the payment to the sale. The test with two sales of the same amount passed." If the test is still pending, record that instead of the result.

In a question, say which choice depends on the answer. In a need, name the blocked task. In a result, say what the measurement lets you conclude and on which sample. Keep the detail in the source record and use its ID in the log.

## Formats

### Conversation log: `sessions/YYYY-MM-DD_<agent>-<id>.md`
Created on the first turn with work. Each later turn appends a `###` block at the end.
```
# 2026-11-19 · atlas
- agent: claude | codex | cowork
- conversation: <full id from [hub]>
- task: asr-pipeline
- project: atlas
- request: what the owner asked for, in 1 line

### 14:32
- done: the concrete change and its effect on the next step
- files: path — what
- records: D-004, R-003
- tests: command — result            (optional)
- to verify: what is still unchecked  (optional)
```

### decisions.md
```
## D-004 · 2026-11-19 · Use Parakeet instead of Whisper
- project: atlas
- status: proposed          (proposed | accepted | pending | unverified | superseded by D-0xx)
- impact: high              (high | medium | low; high creates the visual explanation)
- agent: claude
- accountable: who answers for the decision
- task: asr-pipeline
- summary: audio transcription in European Portuguese gets fewer words wrong
- context: why a decision was needed
- decision: what was done
- why: the reason someone gave (or "why not recorded")
- explanation: viz/2026-11-19_D-004-use-parakeet.html
- alternatives: option X — why not (mark an estimate as an estimate)
- assumptions: what was assumed
- source: https://github.com/org/repo/commit/abc123
- deadline: 2026-11-26
- fallback: I continue with Parakeet and mark it accepted
- revisit if: a concrete condition
- sensitive: yes            (only when it touches personal data, a client, or money)
- session: sessions/2026-11-19_claude-1a2b3c4d.md
```

### needs.md
```
- [ ] N-002 · 2026-11-19 · Read access to the S3 bucket — owner: Ana — blocks: asr-pipeline
  - project: atlas
  - expires: 2026-12-01
```
A need whose `owner:` is the configured owner (`hub config owner Ana`) shows in "Needs you" on the day it was recorded, and only then. When it is resolved, you may mark `[x]` and append ` — resolved YYYY-MM-DD` to the line.

### results.md
```
## R-003 · 2026-11-19 · Parakeet WER on the PT-PT set
- project: atlas
- refers to: D-004
- value: 7.8% WER (n=1200)
- source: `python eval.py --set ptpt` → results/wer.json
- task: asr-pipeline
- session: sessions/2026-11-19_claude-1a2b3c4d.md
```

### questions.md (legacy: record a proposed decision instead)
```
- [ ] Q-005 · 2026-11-19 · Normalize spelled-out numbers in the target text?
  - project: atlas
  - assumption: yes, I normalized them
  - deadline: 2026-11-22
  - fallback: I keep them normalized
  - if wrong: redo preprocessing (~1h)
  → 
```

### NOW.md
```
# NOW — <project>
updated: 2026-11-19 · codex
goal: 1 line
left off: 1-2 lines
next step: 1 concrete line
blocked by: N-002 | nothing
```

## Cloud agents (experimental)

An agent that cannot reach `~/hub` writes a JSON file to the inbox folder (`hub config inbox <synced folder>`, default `<hub>/_inbox`):
`{"project": "atlas", "kind": "D", "title": "…", "decision": "…", "why": "…", "agent": "…"}`. The start hook and
`hub inbox` record each file once and move it to `processed/`. A file that cannot be recorded moves to `rejected/`.

Full specification: `spec/v0.2.md` in the Agent Hub repository.
