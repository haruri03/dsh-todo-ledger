# dsh-todo-ledger

![dsh-todo-ledger cover: a whale-maid at a desk beside the DeepSeek Harness task and context panels](assets/banner.png)

[![release](https://img.shields.io/github/v/release/haruri03/dsh-todo-ledger?sort=semver)](https://github.com/haruri03/dsh-todo-ledger/releases) [![npm](https://img.shields.io/npm/v/dsh-todo-ledger)](https://www.npmjs.com/package/dsh-todo-ledger) [![license](https://img.shields.io/github/license/haruri03/dsh-todo-ledger)](LICENSE)

[English](README.md) | [中文](README_zh.md)

Repository: https://github.com/haruri03/dsh-todo-ledger

A host-level DSH plugin that turns the todo ledger workflow into a resident prompt section,
a set of native tools, and context stored inside the repository's `.todo/` directory.

It addresses the failure mode where rules live in a skill or `AGENTS.md`, the model forgets to
read them, and the task list has to be rewritten every turn:

| Before | This plugin |
|---|---|
| Rules live in `AGENTS.md` / a skill and stop working when the model does not read them | A host-level `systemPrompt.section` is present every step of every session, with no load step to forget |
| The system `todo_write` list is overwritten each turn and progress is lost | Authoritative state lives in the repository's `.todo/` files and survives sessions and compaction |
| Context exists only in conversation history and disappears after compaction | `todo_checkpoint` / `todo_note` write conclusions and next steps into `.todo/context/`, and a snapshot is injected on every prompt assembly |
| The model has to assemble shell commands itself | 14 native tools with schema validation and readable errors |

The file format is fully compatible with an external todo CLI: the plugin and the original CLI can
both write the same repository and both can run `doctor` on it.

The ledger scaffold follows the caller's choice: `todo_init` and `todo_add` accept an optional
`language` (`en` or `zh`), and the plugin writes the chosen form for the files of that ledger. It
defaults to English, so a caller outside a Chinese-speaking locale always gets an English ledger.
Both written forms are read, so a ledger written in either language — including one created by an
earlier version — keeps working, and content inside the sections is free-form.

## Register before implementation

When a ledger exists, the prompt instructs the agent to reuse a matching task or call `todo_add` for substantive new work requested by the user before editing deliverables, changing configuration, or running state-changing commands. Register the requested outcome, not each implementation step. Brief read-only scope inspection may come first; trivial Q&A and read-only checks need no task. Unclear scope calls for clarification, not an invented task. Historical checkpoints and inferred follow-ups do not authorize new work. Missing ledgers are initialized only when the user asks or confirms.

This is prompt guidance, not a runtime execution block or automatic task-creation mechanism.

## Install (manual)

Choose one:

**Human**: copy this directory to `$HOME/.dsh/profiles/<profile>/node_modules/dsh-todo-ledger`,
then append this row to the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: todo-ledger
      name: './lib/index.js'
```

**Agent**: run `plugin_manager install_bundle --target "<path-to-plugin>"`.

### Install from Git

When the repository root is the package (it contains `package.json` and `dsh.bundle`), install it
directly from its Git URL:

```powershell
plugin_manager install_bundle --target "git+https://github.com/haruri03/dsh-todo-ledger.git"
```

The same operation is available to humans through the Web plugin page ("Add plugin") or the CLI:

```powershell
dsh plugin --profile <profile> add "git+https://github.com/haruri03/dsh-todo-ledger.git"
```

### Install from npm

The package is published as `dsh-todo-ledger`, so the npm name alone installs it:

```powershell
plugin_manager install_bundle --target "dsh-todo-ledger"
```

```powershell
dsh plugin --profile <profile> add dsh-todo-ledger
```

Tarball URLs are accepted too. To update, remove and reinstall, or wait for an upstream release.

After installation, every new session carries a `[todo-ledger · cross-session tasks and context]`
prompt section, and the tool list gains:

`todo_context / todo_list / todo_add / todo_describe / todo_show / todo_status / todo_complete / todo_archive / todo_remove / todo_note / todo_checkpoint / todo_snapshot / todo_doctor / todo_init`

No restart is required.

## Layout

New ledgers use `.todo/`. Existing ledgers stay in place. At each root, complete ledgers (both `tasks.md` and `todo.md`) take priority in this order: `.todo/`, `_todo/`, `todo/`. They are never merged. Pass the containing project directory as `root`.

```
.todo/
├── todo.md              queue: `- [status] slug`
├── tasks.md             index: `- [status] **slug** — title → [details](tasks/slug.md)`
├── tasks/<slug>.md      details: goal / subtasks / acceptance / progress / blockers / files
├── archived/<slug>.md   completed + ## Delivery record (includes the sign-off quote)
├── AGENTS.md            directory notes generated by todo_init
└── context/             added by this plugin
    ├── now.md           current goal / next step / key files (overwritten by todo_checkpoint)
    └── log.md           append-only log (automatic tool trace + todo_note)
```

States are `todo` / `doing` / `blocked` / `review`; there is no `done`. `review` means work is
finished and waiting for the owner's sign-off. Closing a task requires both `evidence` and
`signoff` (the owner's own words). An explicit instruction to complete a named task counts as signoff without further confirmation. Use `todo_complete` to complete and archive; `todo_archive` means dropping the task.

## How it works

```mermaid
flowchart LR
  subgraph host["DSH host"]
    prompt["system prompt assembly"]
    tools["native todo_* tools"]
    cli["todo-context CLI"]
  end
  subgraph plugin["dsh-todo-ledger"]
    section["prompt section + compact snapshot"]
    store["lib/store.js"]
    reader["lib/context-reader.js"]
    format["lib/format.js<br/>EN/ZH templates + alias table"]
  end
  subgraph repo["repository"]
    files[".todo/<br/>todo.md · tasks.md · tasks/*.md<br/>archived/ · context/now.md · context/log.md"]
  end
  prompt --> section
  section -->|reads| store
  tools --> store
  cli --> reader
  reader --> store
  store -->|reads and writes| files
  store --> format
```

The prompt section is assembled from the ledger, not stored in it: every prompt gets a fresh
compact snapshot, so a stale session cannot revive a stale task list. The compact text omits
clock-driven and per-call counters, so the host sees no change during ordinary read-only work.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> todo: todo_add
  [*] --> blocked: todo_add + depends_on
  blocked --> todo: every predecessor completed
  todo --> doing: todo_status / todo_note state
  doing --> blocked: todo_status + blocker_cause
  blocked --> doing: todo_status
  doing --> review: work finished, awaiting sign-off
  todo --> review: todo_status
  review --> archived: todo_complete + evidence + signoff
  todo --> archived: todo_archive + reason
  doing --> archived: todo_archive + reason
  archived --> [*]
```

There is no `done`. A predecessor in `review` does not unblock a dependent — only `todo_complete`
does.

```mermaid
flowchart TD
  snapshot["resident compact snapshot<br/>state totals · bounded task slugs · edit reminder"] --> overview["todo_context overview<br/>tasks.total · log.total · revision"]
  detail["todo_snapshot on demand<br/>freshness · progress · now.md · recent logs"] --> overview
  overview --> tasks["tasks: active or archived"]
  overview --> logs["action: logs (limit, cursor)<br/>ref · time · summary"]
  tasks --> task["task + slug: summary and available sections"]
  task --> body["section: heading or full"]
  overview --> checkpoint["action: checkpoint"]
  logs --> log["action: log, ref #N<br/>that one entry in full"]
```

### Reading only what you need

`todo_context` and `todo-context` share the same read path. Reuse a current overview or start with `overview`. If you already know the slug, skip the list.

1. `todo_context { action: "tasks" }` lists active tasks, 10 per page by default. `status` filters active tasks only. For archived tasks, use `archive: true` on **both** `tasks` and `task` (CLI: `--archive`).
2. `todo_context { action: "task", slug: "example" }` returns a summary and the available section names, not the body.
3. Add `section: "progress"` or another returned heading to read one section. Use `section: "full"` for the entire body, still paginated. `maxBytes` (CLI: `--max-bytes`) limits each body page to 4,000 bytes by default, adjustable from 200 to 32,768.

For `tasks`, `logs` and task body pages, repeat the same request with the returned `cursor` (CLI: `--cursor`). Keep the project and selectors unchanged, including the archive flag. If the cursor is invalid, restart that query without it. A partial page cannot establish that an item is absent.

```mermaid
flowchart LR
  init["todo_init / todo_add<br/>language: en or zh, default en"] --> langfile[".todo/context/language"]
  langfile --> tmpl["template(lang)"]
  tmpl --> written["headings · placeholders · index link label<br/>· delivery record fields"]
  written --> files["ledger files"]
  alias["alias table<br/>EN + legacy ZH"] --> read["snapshot · reader · CLI"]
  files --> read
```

## Tools

| Tool | Purpose |
|---|---|
| `todo_list` | List active tasks, optionally by state, when the overview is insufficient |
| `todo_show` | Read one active task in full without paging |
| `todo_add` | Create a task (unique kebab-case slug); accepts an optional `description` — the one-line label the panel shows instead of the title |
| `todo_describe` | Change only that label (the task's `description`): rewrites the frontmatter field and the `tasks.md` index row so the panel picks it up on the next read; slug, state and `depends_on` are untouched |
| `todo_status` | Change state and sync the task frontmatter, index, and queue |
| `todo_complete` | Close and archive a task; requires `evidence` + `signoff` |
| `todo_archive` | Abandon a task; additionally requires `reason` |
| `todo_remove` | Delete one entry outright — active or already archived — from the queue, the index and disk; requires `reason`. Nothing is kept, so prefer `todo_complete` or `todo_archive` when the work needs a record |
| `todo_note` | Append to `context/log.md`; with `slug`, insert at the end of that task's `## Progress` section (the placeholder is removed on first write); with `state`, advance the state machine in the same call |
| `todo_checkpoint` | Overwrite `context/now.md`: current goal / next step / key files |
| `todo_snapshot` | Read-only detailed diagnostics and freshness on demand; this is not the compact resident prompt |
| `todo_context` | Read `overview`, `tasks`, `task` (summary or body), `checkpoint`, `logs` (summaries) or `log` (one entry by ref) |
| `todo_doctor` | Two-way consistency check; returns errors and warnings |
| `todo_init` | Create the `.todo/` skeleton (only when the user asks) |

## Choosing a ledger

Automatic discovery checks the working directory first. It **never searches parents**. If there is no local ledger, it searches descendants breadth-first, up to four levels and 256 directories. It skips hidden directories, names starting with `_`, `node_modules`, `build`, `dist` and `vendor`. Each branch stops at the first ledger.

On Windows, discovery follows junctions and absolute drive-letter directory links, including projects outside the workspace. It uses resolved project paths and visits each target once to avoid cycles. A broken junction makes the scan incomplete. Links to the ledger folder itself are not followed automatically. On other platforms, discovery skips symbolic links.

Only a complete scan with one match selects a child automatically. For multiple matches or an incomplete scan, choose the project explicitly. Every host tool accepts `root` relative to the session working directory or as an absolute path. For example, `todo_list { root: "api" }` selects the `api` project, not its ledger directory.

When child ledgers are found, `todo_init` requires an explicit `root` even for a single match. After confirming the location, use `todo_init { root: "." }` to create a local ledger or specify the intended project directory instead.

## Command line

The package installs a `todo-context` binary for scripts, editors, and agents that prefer a shell
over a tool call. It prints compact text by default; `--json` prints the same envelope the tool
returns.

```powershell
todo-context --action overview --root <repo-root>
todo-context --action tasks --status doing --root <repo-root>
todo-context --action task --slug <slug> --root <repo-root>
todo-context --action task --slug <slug> --section progress --max-bytes 2000 --root <repo-root>
todo-context --action tasks --archive --root <repo-root>
todo-context --action task --archive --slug <slug> --section full --root <repo-root>
todo-context --action logs --limit 5 --root <repo-root>
todo-context --action log --id "#42" --root <repo-root>
todo-context --action checkpoint --root <repo-root>
```

`--action` is one of `overview` / `tasks` / `task` / `checkpoint` / `logs` / `log`. Exit codes:
`0` success (a missing ledger also exits `0` and reports it), `1` inconsistent ledger or internal
error, `2` invalid arguments. Without `--root`, discovery starts in the CLI's current directory and searches down only. `--root <repo-root>` selects that exact project.

The binary and the tool share one implementation, so both apply the same bounded-detail rules: no
command returns the whole log by accident.

## Sidebar panel

<img src="assets/sidebar-panel.png" width="420" alt="The sidebar ledger panel: in progress, to do, awaiting review with an Accept button, and blocked">

The plugin also serves a sidebar panel for the ledger of the current session working directory:
browsing does not change tasks. The panel is opt-in: nothing is injected into the layout until a user opens the panel from the
right sidebar's guide capsule (named after the plugin); it then renders as a sidebar tab.

- Four sections — `doing`, `todo`, `review`, `blocked` — with a count each, plus a per-state colour
  so the shape of the ledger reads at a glance.
- Ordering is fixed: `doing` first, then `todo`, `review`, `blocked`; an empty section still shows.
- Polling runs only while the panel is visible
  (every 5 s), so a closed or backgrounded tab costs nothing.
- The panel uses the session working directory, not host tool pins. It discovers the workspace's own ledger
  and ledgers in its subprojects, following the same platform link rules and limits as automatic discovery.
  Discovery stops at the first six ledgers and marks the result incomplete when it reaches that cap. A broken
  link or unreadable directory also marks the result incomplete. If ledger files disagree, use `todo_doctor`
  to diagnose the mismatch.

### Project switcher and task progress

- When more than one ledger is known, or the scan is incomplete, the panel shows a project switcher. A single
  complete match stays automatic. Opening the switcher does not fetch or change the selection.
- The picker groups the workspace ledger and subproject ledgers, shows active task counts per state, and marks
  the current ledger. Project names are directory aliases; when two names match, each row also shows its
  relative path. The full project path is available on hover and in the accessible name.
- Selecting a project changes only what this panel shows for the current session. It does not change the
  session working directory, the default root of Agent tools, ledger snapshots or turn-end auto-logging. The
  selection is shared by the floating and sidebar panels on the current page, and reopening either panel keeps
  it for that session. Reloading the page clears it; another session starts with its own automatic discovery
  or selection.
- The switcher and picker stay available while switching, loading, empty, read failures, inconsistent ledgers
  and reports that a selected project disappeared. Cancel or Escape returns to the task view and its trigger
  control. A picker opened without a prior selection can be cancelled to see the panel's status message and
  reopen it from the switcher.
- A task with valid progress has a collapsed progress control. Opening it shows only the latest accepted
  progress text, without status, project or path metadata. Tasks without progress have no such control.

Each row under `review` carries an **accept** action. Accepting a review task from the panel archives
it through the same path as `todo_complete`, recording `[USER MANUAL ACTION]` as evidence and a timestamped
sign-off (`accepted from the ledger panel at <ISO timestamp>`). Only `review` tasks can be accepted
this way; any other state is refused with an inline error rather than an alarm.

Both panels offer two more actions on active tasks. Confirm with an optional reason or cancel. Blank reasons are recorded as `[USER MANUAL ACTION]`.

- **Archive** drops the task without marking it complete. The archive retains its details and the reason. Dependent tasks stay blocked.
- **Delete** permanently removes the task from the queue, index and detail files. Only the deletion log remains. Use this for mistaken entries, not work that needs a record.

### Floating panel

A book launcher below the composer opens a movable, resizable Todo Ledger floating panel. Drag
its header to move it and drag the bottom-right grip to resize it. It is an additional way to view
the ledger; the original right-sidebar panel remains available. The floating panel's labels follow
the host locale, and its body starts directly with the status counts because the window header
already names it. Every surface, border and state colour comes from the host theme tokens, so the
window follows the active theme — light, dark or a custom one — instead of carrying its own palette.

<img src="assets/floating-panel.png" width="360" alt="The floating ledger window: the same four sections, with the header used to drag it and the bottom-right grip used to resize it">

Each status group is collapsible: click a group header to fold it. Clicking a status count expands
that group and scrolls its header to the top of the list, which is how a long queue stays
navigable. Only the task list scrolls; the counts row and the footer stay put.

The panel is bound to the session it is shown in: switching to a session in another workspace
re-reads that workspace's ledger instead of keeping the previous one, and returning focus to the
window re-reads it again. The floating panel follows the session in front, so it re-targets when
the session changes instead of staying on the one that opened it.

The viewport-clamped box (position plus size) is saved in browser local storage and restored when
the panel opens again. Visibility and ledger content are not saved there: opening the panel reads
the current ledger rather than restoring a previous view.

The panel talks to two host routes:

| Route | Purpose |
|---|---|
| `/todo-ledger/projection?sessionId=<id>&project=<root>` | Ledger projection for that session's working directory, or for a selected discovered project |
| `GET /todo-ledger/complete?slug=<slug>&sessionId=<id>&expectedRoot=<root>` | Accept one `review` task in the selected discovered project |
| `POST /todo-ledger/complete` | Archive or delete an active task using a confirmed JSON request bound to the session, expected status and `expectedRoot` when selected |

A host restart is required after installing or updating the host-side code; the panel itself is plain
client JavaScript shipped by the package, so it needs no build step and appears after a page refresh.

## Dependencies

Tasks can wait for other tasks. Pass `depends_on` (a list of slugs) to `todo_add`, and the task is
created `blocked` with `blocker_cause: dependency` until every predecessor is **formally completed**.
If the predecessors are already completed, the task is created as `todo` straight away.

```mermaid
graph LR
  spec["Design the API contract<br/>todo"] --> impl["Implement the endpoint<br/>blocked"]
  spec --> form["Wire the form to it<br/>blocked"]
  impl --> notes["Draft the release notes<br/>blocked"]
  form --> notes
  legacy["Migrate the legacy config loader<br/>blocked, manual"]
```

Completing `spec` promotes `impl` and `form` to `todo` in the same call. `notes` stays blocked until
both of its predecessors are completed — one is not enough. `legacy` has no predecessor: its
`blocker_cause: manual` means nothing unblocks it automatically.

- **Completion only.** A predecessor in `review` does not count; neither does an archived task that
  was dropped instead of completed. Only `todo_complete` — or the panel's accept — unblocks.
- **Validated at creation.** Unknown, already-dropped, self-referential and circular predecessors are
  rejected, as is a `dependency` blocker with no predecessor.
- **Repairable.** `todo_doctor` reports dependency fields that disagree with the archives.

## How context survives

1. When a ledger is selected, the plugin injects a compact summary on each system-prompt assembly:
   - **Task totals** for all four states, plus bounded slug lists for `review`, `blocked`, and
     `doing`; overflow points to `todo_list`;
   - a stable reminder when 3 or more explicit file edits (`write`, `edit`, `apply_patch`) happened
     since the last `todo_*` write. The count and elapsed time are omitted, so further edits do not
     churn the prompt; generic shell and read-only calls do not trigger it;
   - no task descriptions, progress text, ledger timestamps, checkpoint body, or log summaries.
2. `todo_snapshot` returns the detailed diagnostic view on demand: root, latest write time, session
   accounting counts, review age, doing progress and blockers, a checkpoint preview and up to three
   recent log summaries. Use `todo_show` for one task or `todo_context` for a targeted read.
3. At every turn end (`agent/turn-stopping`) the plugin counts explicit editing and ledger tools per
   **turn boundary**. At 3 or more it appends a factual log entry (tool calls / writes / state
   changes) without inventing semantics. If the turn only wrote notes and never advanced a state,
   the entry says the state machine did not advance. It deliberately does **not** measure from the
   last `todo_*` write, because a final `todo_note` would reset the counter and hide a turn that
   edited many files but left a single note. Generic shell calls are not classified as edits.
4. `todo_checkpoint` records conclusions, not long excerpts; `todo_note` records small findings;
   writes append a trace automatically.
5. After compaction, a new session, or a DSH restart, the resident rules point the agent to the
   current checkpoint and needed task details; the compact totals and slugs remain visible.
6. Without a ledger the plugin only injects the short initialization rule and mentions
   `todo_init`; it never creates the directory on its own.

> The unsolved half: the semantic summary is still written by the model. The plugin turns "the
> ledger is stale" into an on-demand diagnostic and a ⚠ instead of inventing conclusions for the model.

## Configuration

This row in `cordis.patch.yml` can be adjusted:

```yaml
- id: todo-ledger
  name: './lib/index.js'
  config:
    root: "<repo-root>"                # optional: pin the repository root
    sectionOrder: 180                  # prompt section order, default 180
    maxSnapshotChars: 4000             # snapshot size limit, default 4000
```

Host tools support a configured `root` or `TODO_ROOT` as a project pin when no per-call `root` is supplied. These pins do not set the CLI or panel working directory.

## Verification

```powershell
node test/smoke.mjs
```

Coverage: prompt section registration and snapshot rendering, the schemas of all 14 tools, the full
init → add → status → note → checkpoint → doctor → complete/archive flow, and rejection of a close
without `signoff`. When `TODO_CLI` points at an external `todo.js`, the test also verifies
`list`/`doctor` interoperability.

## Uninstall

```powershell
plugin_manager remove_bundle --target dsh-todo-ledger
```

The plugin removes only its own registrations; the `.todo/` directory (including `context/`) is left
untouched.
