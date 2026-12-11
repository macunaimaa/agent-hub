---
name: readable-records
description: Write hub records (decisions, results, questions, log lines, HTML pages) that a person can scan in a list. Use whenever you record to the hub (`hub record`, MCP record_decision / record_result), write a conversation log `- done:` line, name a PR or commit that carries a decision, or fill a page in viz/. Also use for any list of agent-written items people skim: session titles, notification summaries, cards on a dashboard.
---

# Readable records

The owner never reads one record. They skim a feed of them: Today, the project page, the log. A feed is easy to
read only when every item is predictable, so the reader can compare items instead of decoding each one. This skill
applies the five principles from "Five Principles for Generating Readable AI Text in Bulk" (Shreya Shankar, Full
Stack Data Lab, 2026, https://fsdatalab.github.io/blog/agent-text-at-scale/) to the hub, plus the hub's own rules
for what counts as one decision and how text folds into layers.

## 1. Scope first: one record, one thing

- **A decision is one choice someone could undo on its own.** Test: could the owner keep this and drop the rest?
  If yes, it is its own decision. If no, it is part of one.
- **How it was carried out is results**, not new decisions: files changed, fixes, follow-up tweaks, tests,
  measurements. Record each with `--refers-to D-0xx`; the app shows them as numbered steps under the decision.
- **Repos with pull requests:** one PR carries one decision. The PR title is the decision title; the PR link goes in
  `--source`; review fixes and CI runs are results. A choice bigger than one PR stays one decision, each PR a result.
- A `decision` field with more than three "; " items usually hides several decisions. `hub record` warns.
- A question asks one thing. Something only the owner can answer is a question, never a decision.

## 2. The five principles, applied to the hub

### P1. Open the way readers parse: verb first, one tense per kind

Readers take the first noun as the subject and the next verb as the action. Open with the subject or the verb,
never with a passive or a noun pile. When every item in a list has the same subject (the agent), drop it.

| Kind | Opens with | Tense | Example |
|---|---|---|---|
| Decision title | the verb of the choice | imperative | `Show open questions as one folded line on Today` |
| Result title | what was observed, then its verb | past | `Today showed each result under its decision` |
| Question title | the question word | — | `Which project is the pilot?` |
| Need title | what is missing | noun phrase | `Access to the billing database` |
| Log `- done:` / commit | the verb of the change | imperative | `Remove the Needs you page` |

Not: `Needs you page removed by the agent`, `Decided to remove…`, `Removal of…`, `Implementing…`.

### P2. Put the words that tell items apart first

Readers see the first two words of each line. Find what makes this item different from its siblings and move it to
the front. Drop openers that every item shares: `Decided to`, `The agent`, `We`, `This change`, `Update:`,
the project name, the record ID (the app already shows those).

- Not: `Update the app so that the zoom shortcut works` → `Zoom with ⌘+ and ⌘− in the app`
- Not: `Result of the test run: 34 tests passed` → `34 unit tests passed after the layer change`

Keep titles at most 80 characters: the app cuts longer ones at a clause and folds the rest one level down.

### P3. One structure, one word per concept

Sibling items share a shape, so the second one reads faster than the first.

- Every result under a decision has the same shape: what happened, then the number (`--value`), then the
  evidence (`--source`).
- One word for one thing, across all records of a project. Pick the name the UI shows (`Today`, `Overview`,
  `decision`, `result`, `question`, `need`, `owner`) and never swap it for a synonym (`page`/`screen`/`view`,
  `issue`/`ticket`, `user`/`owner`). If you rename something, record that as a decision.

### P4. Vary only where the data varies

Readers assume any difference means something. If one result names a version, a count or a file and its siblings
do not, the reader wonders why. Either give the same detail for every sibling or put it one layer down (the
`--source` field, the HTML page). Do not make one item longer, louder or differently shaped unless it is different.

### P5. Let the verb carry the verdict

People skim to learn whether things went well. Use verbs whose meaning is plain: `passed`, `failed`, `broke`,
`fixed`, `slowed`, `blocked`, `kept`. A failed result opens with the failure, not with a neutral setup.

- Not: `Tested the Windows installer` → `Windows installer failed to start: missing DLL`
- Not: `Looked at bundle size` → `Bundle grew 40 KB after adding Markdown`

## 3. Layers: each expansion is one level deeper

The app folds a record like an onion. Write each layer so it stands alone:

1. **Title**: the choice or the observation (P1, P2). At most 80 characters.
2. **Summary / value**: one or two sentences, at most about 260 characters: what changes for the people who use it,
   or what the result lets you conclude. Leave `--summary` out when it only repeats the title.
3. **Detail**: `--decision` (how), `--why` (the reason someone gave), `--source` (link). Lists use "; " so the app
   shows bullets. Markdown is allowed in continuation lines.
4. **Page**: for `--impact high`, the HTML page in `viz/`.

A log `- done:` follows the same layers: a headline of at most 12 words, one or two sentences on what it means and
what depends on it, then indented `  - ` bullets for numbers and details.

Never invent a reason or a source. If nobody stated the reason, write `why not recorded`.

## 4. HTML pages

Fill `explanation-template.html`; do not flatten it into paragraphs. It has before/after panels, a numbered flow
with the changed steps marked, effects tagged by kind, a verification table with pass/pending/fail pills, and how
to undo. The same principles hold inside the page: steps open with a verb in the same tense (P1, P3), each effect
leads with what differs (P2), pills and colors appear only where the state differs (P4), and each verification row
opens with its verdict (P5). Other pages in `viz/` reuse the template's `<style>`.

## 5. Check before you record

Read the new item next to its siblings (the decision's other results, today's other decisions) and ask:

- Does it open with its subject or verb, in the tense its kind uses?
- Do the first two words say what is different about it?
- Does it share the shape and vocabulary of its siblings?
- Is every difference from its siblings a real difference?
- Does the opening verb say whether it went well?
- Could the owner undo it on its own? If it holds several choices, split it; if it is a step of a choice, make it a
  result.
