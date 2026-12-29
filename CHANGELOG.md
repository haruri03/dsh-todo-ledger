# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.1] - 2026-12-30

### Changed

- Support DSH 0.4 releases. The package now accepts `^0.4.0-rc.2` in `engines.dsh`; existing 0.1–0.3 ranges are unchanged.

## [0.7.0] - 2026-12-26

### Added

- Switch between the workspace ledger and subproject ledgers in the sidebar or floating panel. The picker shows active task counts by status and marks the current project. Both panels share your selection for the session until you reload the page. Switching does not change the session directory or the default ledger for agent tools.
- Expand a task to read its latest progress entry. Tasks without progress have no expand button.
- On Windows, discovery follows project junctions and absolute drive-letter directory links. It lists each target once and uses the workspace alias in the picker.

### Fixed

- You can switch projects even when the current ledger is empty, loading or unreadable. Press Escape or select Cancel to return without changing projects.
- If a selected project disappears, the panel prompts you to choose again. Accept, Archive and Delete reject a target that is no longer in the discovered set instead of writing to another ledger.

## [0.6.0] - 2026-12-15

### Changed

- `todo_context` and `todo-context` now return counts in `overview`, paged `tasks` and a summary by default for `task`. Request a heading or `section=full` to read text. Use `archive=true` (`--archive`) for read-only archived records. Continue with the returned cursor and unchanged selectors.

- Automatic discovery now checks the current directory, then bounded descendants, never parents. To share a parent ledger intentionally, pass its project root explicitly. Ambiguous or incomplete searches require an explicit selection.

- New ledgers default to `.todo/`; `_todo/` and `todo/` remain usable in place. External tools must support the selected directory name.
- Explicit instructions to complete a named task count as signoff. The agent guidance distinguishes completion from dropping work.

- **Leaner resident prompt.** The always-on section now carries the rules, task totals, bounded
  slugs for review/blocked/doing tasks, and an optional edit reminder. Progress text, checkpoints,
  log summaries, timestamps, and edit counts remain available through `todo_snapshot` and
  `todo_context` on demand.
- **Tool descriptions focus on selection and effects.** Detailed usage lives in parameters, help
  text, and README sections instead of repeating the resident rules.
- **Read-only shell calls no longer count as edits.** The edit reminder and turn auto-log only
  classify explicit file-editing tools and ledger tools; the reminder text stays stable past the
  threshold so ordinary work does not keep rewriting the resident section.

## [0.5.1] - 2026-12-14

You can now archive or delete tasks directly from the sidebar and floating panel. Accept stays a
one-click action for tasks awaiting review. Existing ledgers need no migration.

### Added

- **Archive** drops an active task but keeps its details and delivery record. Unlike Accept, it does
  not unblock dependent tasks.
- **Delete** permanently removes a mistaken entry from the queue, index and task files. Only the
  deletion log remains. Both actions ask for confirmation and can be cancelled.

### Changed

- **Reasons are optional in the panel.** Blank reasons default to `[USER MANUAL ACTION]`. Accept
  records the same marker as evidence and keeps the timestamped sign-off. Agent tool requirements
  are unchanged.
- **Archive and Delete check the session and task status** before writing. If the status has changed
  since the panel loaded, refresh the ledger and review the task again.

## [0.5.0] - 2026-12-14

Todo Ledger loads again on DSH 0.3.0-rc.2. Agents can remove mistaken entries without editing
Markdown by hand, and the prompt now requires confirmation before changing another session's tasks.
Existing ledgers need no migration.

### Added

- **`todo_remove` deletes one entry outright** — an agent that judged a task wrong would rather leave it
  in place than delete ledger files by hand. The tool drops the queue line, the `tasks.md` row and the
  detail file in one call, and deletes an archived record when that is where the entry lives. It requires
  a `reason`, which is written to `context/log.md`; nothing else is kept, so `todo_complete` and
  `todo_archive` stay the tools for work that needs a record.

### Changed

- **A parent agent's tasks are read-only without explicit confirmation** — reusing the entries of a
  parent session or another session is allowed, but changing, closing, archiving or removing them now
  requires the user to confirm it in the conversation. The prompt section leaves that to the agent's
  judgement no longer, and a delegated task is explicitly not permission to edit the parent ledger.

### Fixed

- **DSH 0.3 support** — the previous version range excluded the entire 0.3 line, so DSH skipped the
  bundle before it could register any tools. The range now accepts 0.3.0-rc.2 and later 0.3.x releases
  without a version exemption, while retaining the previous 0.1.x and 0.2.x range.

## [0.4.3] - 2026-11-21

The sidebar panel binds to the session's own directory again, and the read-only context reader returns a
payload the host accepts for every action. No format or API break.

### Added

- **`todo_doctor` reports route registration** — its output carries a `routes` map with `registered`,
  `pending` or `failed: <reason>` for the projection route, the complete route and the prompt section, so
  a panel that never loads names the step that broke instead of only reporting `unbound`.

### Fixed

- **The panel resolves the session directory through every source the host offers** — the lookup read
  only `sessions.list()` and `header.cwd`, so a session that reported its directory anywhere else stayed
  `unbound` forever. It now falls back from `sessions.get(id)` to a matching `list()` row to
  `workingDirectory.get(id)`, accepts the usual field aliases, and ignores a candidate whose path no
  longer exists.
- **Both panel routes are registered again** — current hosts have no `ctx.effect`, so the two
  `webServer.register` calls threw and their empty `catch` swallowed the error: the projection and
  complete routes never existed, so every panel read failed. Registration calls `webServer.register`
  directly now, and a failure is recorded instead of disappearing.
- **Optional services are read through `ctx.get`** — the routes took `sessions` straight off `ctx`, whose
  proxy throws on properties the plugin did not declare; both routes now receive `sessions` and
  `workingDirectory` explicitly, and the plugin declares `workingDirectory` in `inject`.
- **`todo_context` always returns JSON-safe output** — `action=task` and `action=tasks` failed with
  `tool "todo_context" returned invalid output: value is not lossless JSON` because optional fields
  (`section`, `dependsOn`, `blockerCause`, and per-row `progress` / `blocker`) were sent as `undefined`.
  The reader now drops undefined fields and normalizes non-finite numbers before returning, so every
  action yields a payload that survives a JSON round-trip.
- **`action=log` accepts the `ref` selector** — the tool schema advertised `ref` while the reader only
  read `id`, so the selector rejected every call; both names now work.

## [0.4.2] - 2026-11-11

The one-line label a task shows in the panel can now be edited on its own, without touching the task.

### Added

- **`todo_describe`** — changes only the label the sidebar and the floating window show for one task. It
  writes a `description` field into the task frontmatter and the same text into the `tasks.md` index row,
  so the panel shows the new wording on its next read. The slug, the state, the progress notes and
  `depends_on` are left untouched.
- **`todo_add` accepts `description`** — the label can be set when the task is created. It is the same
  string the index row shows; omit it and the title is displayed.

### Compatibility

- A task without `description` still displays its title, so ledgers written by earlier versions need no
  migration and nothing is rewritten until someone calls `todo_describe`.
- Dependency handling is unchanged: `depends_on` and `blocker_cause` remain the only fields the
  dependency graph reads, so renaming a label never moves a task in or out of a blocked state.

### Fixed

- **The panel keeps its last good read** — a failed poll no longer replaces the task list with an error
  line. The previous rows stay on screen under a "showing the last successful read" marker, and the panel
  retries by itself: 1s, 2s, 4s, capped at 10s, reset as soon as a read succeeds.
- **A returning connection or tab reads immediately** — the panel listens for `online` and
  `visibilitychange` instead of waiting for the next five-second poll.

### Notes

- A failed read is now a degraded state rather than an empty one: the ledger stays visible, so a restart
  or a dropped connection no longer looks like a lost queue.

## [0.4.1] - 2026-10-26

Fixes a ledger being read from the wrong session, and states the register-before-implementing intent
in the prompt section. No format or API break.

### Fixed

- **A lookup without a session id no longer borrows another session's directory** — the bridge used
  to fall back to the most recently seen session, so a restored tab could show a different
  repository's queue and a completion could close a task in the wrong ledger.
- **The sidebar panel no longer flashes the previous session's tasks** — data is cleared when the
  session changes instead of staying on screen until the new reply arrives.
- **The empty state says what it means** — "no session selected", "this session has no directory
  yet", and "no active tasks here, archived tasks are not listed" are now distinct.

### Changed

- **Registering work before implementing is stated in the prompt section** — a substantive request
  gets a matching task, or a new `todo_add`, before deliverables and state-changing commands;
  read-only inspection and trivial Q&A stay exempt.

## [0.4.0] - 2026-10-25

Progressive context disclosure: an agent now reads a short index first and pulls one log entry or one
task body only when it needs the detail, instead of carrying the whole ledger in every request. The
scaffold language is now the caller's choice instead of being fixed to English: a ledger keeps that
choice, both written forms are read, and both READMEs diagram how the plugin works.

### Added

- **`todo_context`, a read-only context tool** with five actions: `overview` (counts, stale
  accounting, checkpoint age, recent entry ids), `log` (one entry by id), `logs` (a bounded page of
  entry summaries), `checkpoint` (the current `now.md` plus its age), and `task` (an optional single
  section of a task file). Every call returns an envelope carrying a ledger `revision`, a `coverage`
  marker and a `hint` naming the exact next call, so a caller never has to guess or over-read.
- **`todo-context`, a standalone read-only CLI** (`bin/todo-context.mjs`, installed as the
  `todo-context` bin). It exposes the same envelope as JSON (`--json`) or as compact text, resolves the
  ledger from the working directory, and exits `0` ready / `2` usage / `3` absent / `4` not found.
- Log entries now carry a stable id: `appendLog` writes `- <timestamp> [#N] <text>`, and `logEntry` /
  `logs` address entries by `L<N>`. Entries written before this release stay readable and keep a
  positional reference.
- `store.js` gained pure read paths (`readState`, `ledgerPresent`, `discover`) so a read never creates
  directories or touches the ledger.
- **`language` parameter on `todo_init` and `todo_add`** — `en` (default) or `zh`. The ledger records
  the choice in `context/language`, and later writes reuse it without asking again.
- **Mechanism diagrams in the README** — Mermaid graphs for the data flow between the host, the
  plugin and the ledger files, the task state machine, the progressive-disclosure read path, and the
  language selection. Both `README.md` and `README_zh.md` carry the same four diagrams.

### Changed

- **The prompt section and the snapshot describe the new reading order** — start with `overview`, then
  fetch a single `log` or `task` section — and distinguish "no ledger here" from "empty ledger".
- The injected snapshot no longer grows with the log: it shows the ledger revision, the staleness
  accounting and the last three entry summaries with their ids, then points at `todo_list` /
  `todo_show` / `todo_context` for anything deeper.
- Snapshot cost is bounded by a character budget that trims the body first and always keeps the
  closing hint, so a long ledger cannot crowd out the model's actual task.

### Fixed

- A missing `_todo/` directory is reported as `**no** _todo/` instead of reading like an empty ledger,
  which previously invited an unnecessary `todo_init`.

### Compatibility

- The scaffold ships in two written forms — task section headings, the task-detail link label, the
  archived delivery-record field labels, and the `context/` files are written from one table in
  `lib/format.js`, in English or Chinese. English stays the default, so a caller outside a
  Chinese-speaking locale gets an English ledger.
- Both forms are read through the same alias table, so a ledger written from either template —
  including one created by a version that wrote English only — reads and updates normally. File bodies
  stay free-form: an agent or the owner may write a goal, a note or a delivery record in any language,
  and nothing rewrites it.

## [0.3.1] - 2026-10-24

A follow-up on the floating window: its surface now matches the host's own floating panels, and the
status colours are the ones the panel has always used.

### Fixed

- **The window surface no longer reads as a lighter grey than everything around it.** It used
  `--dsw-alias-bg-overlay`, which resolves to a mid grey in the dark theme. It now takes the raised
  layer the host's own floating panels use: `--dsw-alias-bg-layer-1`, a `--dsw-alias-border-l2`
  border, a 14px radius and the same two-layer shadow.

### Changed

- **Status colours are the previous palette again** — blue in progress, slate to do, violet awaiting
  review, red blocked. Only the accept action and error text use the host state tokens.
- Count chips and task rows stay on `--dsw-alias-bg-layer-2` with a `--dsw-alias-border-l1` border,
  and section titles, slugs and the footer use `--dsw-alias-label-secondary`.

### Added

- A storefront icon (`assets/icon-180.png`, rendered from `assets/icon.svg`) and `screenshots.json`
  declaring the sidebar and floating-window captures.
- Install-from-npm instructions in both READMEs, plus the npm version badge.

## [0.3.0] - 2026-10-24

The release that gives the ledger a window of its own, and keeps every view on the session you are
actually looking at.

### Added

- **Floating ledger window.** A `Todo` control under the composer opens a frame-wide window with the
  same sections and sign-off action as the sidebar panel. Drag its header to move it, drag the
  bottom-right grip to resize it (240×180 minimum, clamped to the viewport), and the box is restored
  the next time it opens. Only the task list scrolls, so the counts row and the footer stay put however
  long the queue gets.
- **Collapsible status groups.** Click a group header to fold it. Clicking a status count expands that
  group and aligns its header to the top of the list, which keeps a long queue navigable without
  dragging the chat page behind the window.
- **The window follows the session in front.** Switching sessions re-targets an open floating window
  to the new session's workspace instead of leaving it on the session that opened it.

### Changed

- The floating window starts at its status counts: the duplicate plugin name and in-body collapse from
  the previous iteration are gone, because its own header already names the panel.
- The composer control reads as a plain dock item (`Todo`, the book icon, dock font and hover
  treatment) rather than a filled chip.

### Fixed

- The sidebar panel kept showing the previous ledger after switching to a session in another
  workspace: the tab registration froze the session injected when it was created. It now reads the
  session the slot dispatches, keeps one resource and one request per session, and re-reads when the
  window comes back into focus.

## [0.2.0] - 2026-10-24

The release that turns the ledger from a prompt-only capability into something you can watch and
sign off without leaving the conversation.

### Added

- **Sidebar ledger panel.** A read-only tab in the right sidebar shows the ledger of the current
  session's working directory: `doing`, `todo`, `review` and `blocked` sections with counts, a
  colour per state, and a fixed order so the shape of the queue reads at a glance. It opens from the
  sidebar guide capsule and polls only while visible.
- **Sign a review task off from the panel.** Each task under `review` carries an accept action; it
  archives through the same path as `todo_complete` and records the click as both evidence and
  sign-off (`accepted from the ledger panel at <ISO timestamp>`). Only `review` tasks can be accepted
  this way; other states are refused with an inline error.
- **Host routes for the panel:** `GET /todo-ledger/projection?sessionId=…` returns the ledger
  projection, and `GET /todo-ledger/complete?slug=…&sessionId=…` performs the single side-effecting
  call. Both are registered as `prefix` routes and dispatched as `GET`, which is what the host's
  plugin route layer supports.
- **Dependencies between tasks.** `todo_add` now accepts `depends_on` and `blocker_cause`; a task
  whose predecessors are not yet finished is created as `blocked` with the dependency recorded, and
  is created directly as `todo` when they already are. Unknown, dropped, self-referential and
  circular predecessors are rejected.
- **Automatic unblocking on formal completion.** Completing a predecessor through `todo_complete` (or
  the panel) promotes its dependents to `todo` once *all* predecessors are formally completed. A
  `review` state, a dropped archive, or a manual blocker never unblocks anything, and hand-edited
  state cannot fake it.

### Changed

- The prompt section's hand-edit ban now names the three tool-owned surfaces explicitly — the status
  lines in `todo.md`, the `tasks.md` index, and a task file's frontmatter — and points at
  `todo_doctor` when they disagree, instead of the earlier catch-all wording.
- `README.md` and `README_zh.md` gained a sidebar panel section covering the opt-in entry point,
  section ordering, visible-only polling, what acceptance records, and the restart/refresh boundary.

### Fixed

- Registering the ledger no longer takes the session down when one of its parts fails; the feature
  degrades instead, and the failing file and line are named.
- The prompt section no longer breaks session startup when a ledger file contains a `{{`-like
  literal (such as another plugin's macro shell); such braces are rendered inert.
- Agent-written ledger content that would corrupt the state machine is flagged for rewrite instead
  of being written silently.
- The accept call no longer fails with `HTTP 405`: the client sends `GET` with query parameters, and
  the handler acts on whichever carrier holds the slug.

## [0.1.0]

First release: the resident prompt section, the eleven `todo_*` tools, the ledger file format
(`_todo/` preferred, legacy `todo/` supported), and the `context/` retention files.
