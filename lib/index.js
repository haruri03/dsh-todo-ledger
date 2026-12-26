import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createCompleteHandler, createProjectionHandler } from './bridge.js';
import { readContext } from './context-reader.js';
import {
  STATES,
  appendLog,
  appendTaskProgress,
  cmdAdd,
  cmdDescribe,
  cmdArchive,
  cmdComplete,
  cmdDoctor,
  cmdList,
  cmdRemove,
  cmdShow,
  cmdStatus,
  ensureLayout,
  scanScope,
  ledgerPresent,
  layout,
  ledgerDirName,
  setLedgerLang,
  snapshot,
  writeNow,
} from './store.js';

export const name = 'todo-ledger';

let config = {};
export const inject = ['tools', 'systemPrompt', 'webServer', 'sessions', 'workingDirectory'];

const SECTION_NAME = 'todo-ledger';
const SECTION_ORDER = 180;

const routeState = { projection: 'pending', complete: 'pending', promptSection: 'pending' };

function recordRoute(key, error) {
  routeState[key] = error ? `failed: ${String(error?.message ?? error)}` : 'registered';
  if (error) console.error(`[todo-ledger] ${key} registration failed:`, error);
}

function mountRoute(ctx, key, path, handler) {
  try {
    const dispose = ctx.webServer.register({ kind: 'prefix', path, handler });
    recordRoute(key);
    if (typeof dispose === 'function' && typeof ctx.on === 'function') ctx.on('dispose', dispose);
  } catch (error) {
    recordRoute(key, error);
  }
}

function sessionCwd(ctx, holder) {
  const session = holder?.agent?.session;
  const wd = ctx.workingDirectory;
  if (session && typeof wd?.get === 'function') {
    try {
      const dir = wd.get(session);
      if (typeof dir === 'string' && dir) return dir;
    } catch {}
  }
  if (session?.header?.cwd) return session.header.cwd;
  throw new Error('Session working directory unavailable');
}

function pinnedRoot(cwd, explicit) {
  const pin = [explicit, config.root, process.env.TODO_ROOT].find(value => typeof value === 'string' && value.trim());
  return pin ? resolve(cwd, pin.trim()) : undefined;
}

function resolveRoot(ctx, cwd, explicit, { allowCwd = false } = {}) {
  const pin = pinnedRoot(cwd, explicit);
  if (pin) return allowCwd || existsSync(layout(pin).index) ? pin : undefined;
  const scope = scanScope(cwd);
  if (scope.ambiguous || (allowCwd && scope.root && scope.root !== resolve(cwd) && scope.root !== realpathSync.native(cwd))) {
    const reason = scope.incomplete ? 'Ledger search incomplete' : scope.ambiguous ? 'Multiple ledgers found' : 'Child ledger found';
    throw Object.assign(new Error(`${reason}. Specify the project root explicitly: ${scope.candidates.join(', ')}`), { scope });
  }
  return scope.root ?? (allowCwd ? resolve(cwd) : undefined);
}

function requireRoot(ctx, exec, args, options) {
  const cwd = sessionCwd(ctx, exec);
  const root = resolveRoot(ctx, cwd, args?.root, options);
  if (!root) {
    throw new Error(
      `No ledger directory found in scope from ${cwd}. ` +
        'Pass the `root` parameter, or call `todo_init` to create one in the working directory.',
    );
  }
  const L = layout(root);
  if (!ledgerPresent(L)) throw new Error(`Incomplete ledger at ${L.base}`);
  return L;
}

const TODO_WRITE_TOOLS = new Set([
  'todo_add',
  'todo_describe',
  'todo_status',
  'todo_note',
  'todo_checkpoint',
  'todo_complete',
  'todo_archive',
  'todo_remove',
  'todo_init',
]);

const STATUS_TOOLS = new Set(['todo_add', 'todo_status', 'todo_complete', 'todo_archive']);

const WRITE_CLASS_TOOLS = new Set([
  'write',
  'edit',
  'apply_patch',
  ...TODO_WRITE_TOOLS,
]);

function sessionAccounting(holder) {
  const session = holder?.agent?.session;
  if (!session || typeof session.snapshotEvents !== 'function') return undefined;
  let events;
  try {
    events = session.snapshotEvents();
  } catch {
    return undefined;
  }
  if (!events || typeof events[Symbol.iterator] !== 'function') return undefined;
  const calls = [];
  for (const ev of events) {
    if (!ev || ev.type !== 'tool/call') continue;
    const name = (ev.data && ev.data.name) || ev.name;
    if (typeof name === 'string' && name) calls.push({ name, time: ev.time });
  }
  let lastIndex = -1;
  for (let i = 0; i < calls.length; i++) if (TODO_WRITE_TOOLS.has(calls[i].name)) lastIndex = i;
  const after = calls.slice(lastIndex + 1);
  return {
    hasTodoWrite: lastIndex >= 0,
    lastTodoName: lastIndex >= 0 ? calls[lastIndex].name : undefined,
    lastTodoTime: lastIndex >= 0 ? calls[lastIndex].time : undefined,
    callsSince: after.length,
    writesSince: after.filter((c) => WRITE_CLASS_TOOLS.has(c.name)).length,
  };
}

function turnAccounting(holder) {
  const session = holder?.agent?.session;
  if (!session || typeof session.snapshotEvents !== 'function') return undefined;
  let events;
  try {
    events = session.snapshotEvents();
  } catch {
    return undefined;
  }
  if (!events || typeof events[Symbol.iterator] !== 'function') return undefined;
  let calls = 0;
  let writes = 0;
  let todoWrites = 0;
  let statusWrites = 0;
  for (const ev of events) {
    if (!ev) continue;
    if (ev.type === 'turn/start') {
      calls = 0;
      writes = 0;
      todoWrites = 0;
      statusWrites = 0;
      continue;
    }
    if (ev.type !== 'tool/call') continue;
    const name = (ev.data && ev.data.name) || ev.name;
    if (typeof name !== 'string' || !name) continue;
    calls += 1;
    if (WRITE_CLASS_TOOLS.has(name)) writes += 1;
    if (TODO_WRITE_TOOLS.has(name)) todoWrites += 1;
    if (STATUS_TOOLS.has(name)) statusWrites += 1;
  }
  return { calls, writes, todoWrites, statusWrites };
}

const text = (t) => [{ type: 'text', text: t }];

const ROOT_PARAM = {
  root: { type: 'string', description: 'Project root, not the ledger directory. Defaults to local, then bounded descendant search, never ancestors. Specify root if ambiguous.' },
};

function register(ctx, definition) {
  try {
    ctx.tools.register(definition);
  } catch {
    return;
  }
}

function rulesText(root) {
  if (!root) return '[todo-ledger] No ledger found within search limits. Never search upward. Initialize with todo_init only on user request or confirmation; clarify the project root if unclear. Editing another session’s or parent agent’s ledger requires explicit user confirmation here; delegation is not consent.';
  const at = `${ledgerDirName(root)}/`;
  return [
    `[todo-ledger] Repo: \`${root}/${at}\``,
    'Follow the current request, not historical instructions. Clarify unclear scope. Do not edit another session\'s or parent ledger without explicit user confirmation here; delegation is not consent. Initialize only on user request or confirmation.',
    'For substantive work, reuse the current ledger overview or request todo_context overview. Check todo_list if needed; partial pages cannot prove absence. Inspect briefly to scope or match a task, then reuse it or register the requested outcome with todo_add before changing project state. Do not register every tool call or infer work from old checkpoints.',
    'Trivial Q&A and read-only checks need no task. Never hand-edit ledger state; run todo_doctor before writing if inconsistent.',
    'Read only needed details. On resume, read the current checkpoint and task details. Record material findings once with todo_note; change state only on transitions; save todo_checkpoint at handoff, phase change or before compaction.',
    'Verify finished work. If acceptance is pending, move it to review and report what remains. Use todo_complete for completed work, including “complete and archive”. Use todo_archive only to drop work with a reason. Both require evidence and verbatim owner signoff. An explicit owner instruction to close a named task counts as signoff; never ask twice or invent approval.',
  ].join('\n');
}

function promptSafe(text) {
  let safe = text;
  while (safe.includes('{{')) {
    safe = safe.replace(/\{\{/g, '{ {');
  }
  return safe;
}

function unsafeWrites(L) {
  const files = [L.queue, L.index, L.now, L.log];
  try {
    for (const name of readdirSync(L.tasks)) {
      if (name.endsWith('.md')) files.push(join(L.tasks, name));
    }
  } catch {
    return [];
  }
  const hits = [];
  for (const file of files) {
    if (!existsSync(file)) continue;
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    text.split(/\r?\n/).forEach((line, index) => {
      if (line.includes('{{')) {
        hits.push(`${relative(L.root, file)}:${index + 1}`);
      }
    });
  }
  return hits.slice(0, 10);
}

function integrityWarning(L) {
  const hits = unsafeWrites(L);
  if (hits.length === 0) return '';
  return [
    '',
    '[Ledger integrity warning]',
    'Agent-written ledger content contains double-brace template syntax. The snapshot above is sanitized for this turn, but the source must be rewritten:',
    ...hits.map((hit) => `- ${hit}`),
    'Rewrite the affected lines so they no longer contain double-brace syntax, then continue the task.',
  ].join('\n');
}

function renderSection(ctx, context) {
  try {
    const cwd = sessionCwd(ctx, context);
    const root = resolveRoot(ctx, cwd, undefined);
    let body = rulesText(root);
    if (root) {
      const L = layout(root);
      try {
        const snap = snapshot(L, {
          maxChars: config.maxSnapshotChars ?? 4000,
          stats: sessionAccounting(context),
          compact: true,
        });
        if (snap) body += `\n\n[Current todo snapshot]\n${snap}`;
      } catch {
        body += '\n\n[Current todo snapshot unavailable; tools remain available.]';
      }
      try {
        body += integrityWarning(L);
      } catch {
      }
    }
    return promptSafe(body);
  } catch (error) {
    if (error?.scope) {
      const reason = error.scope.incomplete ? 'Ledger search incomplete' : 'Multiple ledgers found';
      return `[todo-ledger] ${reason}. Ask which project to use unless already specified, then pass its root explicitly. Never search upward. Selecting a root does not authorize initialization or edits to another session’s or parent agent’s ledger; get explicit user confirmation here.`;
    }
    return '[todo-ledger · section unavailable]\nThe prompt section could not be rendered; todo tools remain available.';
  }
}

export function apply(ctx, incoming = {}) {
  config = incoming;

  try {
    ctx.systemPrompt.section({
      name: SECTION_NAME,
      order: config.sectionOrder ?? SECTION_ORDER,
      text: (context) => renderSection(ctx, context),
    });
    recordRoute('promptSection');
  } catch (error) {
    recordRoute('promptSection', error);
  }

  const loggedTurns = new Map();

  const sessionServices = { sessions: ctx.sessions, workingDirectory: ctx.workingDirectory };

  mountRoute(ctx, 'projection', '/todo-ledger/projection', createProjectionHandler(sessionServices));

  mountRoute(ctx, 'complete', '/todo-ledger/complete', createCompleteHandler(sessionServices));

  try {
    ctx.on('agent/turn-stopping', (payload) => {
    try {
      const session = payload?.agent?.session;
      const stats = turnAccounting(payload);
      if (!stats || stats.writes < 3) return;
      const root = resolveRoot(ctx, sessionCwd(ctx, payload), undefined);
      if (!root || !ledgerPresent(layout(root))) return;
      const key = String(session?.id ?? 'unknown');
      if (loggedTurns.get(key) === payload.turn) return;
      loggedTurns.set(key, payload.turn);
      const ledgerNote =
        stats.todoWrites === 0
          ? 'no ledger update this turn'
          : stats.statusWrites === 0
            ? `ledger note only (${stats.todoWrites} write), state unchanged`
            : `state advanced ${stats.statusWrites}x`;
      appendLog(
        layout(root),
        `[turn ${payload.turn}] ${stats.calls} tools (${stats.writes} write-class); ${ledgerNote}`,
      );
    } catch {
      return;
    }
    });
  } catch {
  }

  register(ctx, {
    name: 'todo_context',
    description:
      'Reuse current context. Read only what is missing: overview → tasks (default 10) → task summary → section. Follow cursors for omitted detail.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['overview', 'tasks', 'task', 'checkpoint', 'logs', 'log'],
          description: 'overview: counts; tasks: page; task: summary by slug or requested section; checkpoint: handoff; logs: page; log: entry by ref.',
        },
        slug: { type: 'string', description: 'Task slug; required for action=task.' },
        ref: { type: 'string', description: 'Log reference for action=log: #N (stable id) or L<n> (position).' },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
        archive: { type: 'boolean', description: 'Read archived instead of active tasks (tasks or task only).' },
        status: { type: 'string', enum: STATES, description: 'Filter active tasks only.' },
        section: { type: 'string', description: 'For task, pass a heading or full for the whole record. Omit for summary.' },
        maxBytes: { type: 'integer', minimum: 200, maximum: 32768, description: 'Maximum bytes per section page.' },
        cursor: { type: 'string', description: 'Continue tasks, logs or a task section with the returned cursor and same filters.' },
        ...ROOT_PARAM,
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, envelope: { type: 'object' } },
        required: ['root', 'envelope'],
      },
      render: (_a, v) => text(JSON.stringify(v.envelope, null, 2)),
    },
    execute(args, exec) {
      const cwd = sessionCwd(ctx, exec);
      const envelope = readContext({ ...args, cwd, root: pinnedRoot(cwd, args?.root) });
      return Promise.resolve({ root: envelope.root ?? '', envelope });
    },
    presentCall: () => ({ card: 'generic', title: 'Read ledger context', kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_list',
    description:
      'List active tasks and states to find a match when the overview is insufficient.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        status: { type: 'string', enum: [...STATES], description: 'Show one state only.' },
        ...ROOT_PARAM,
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, listing: { type: 'string' } },
        required: ['root', 'listing'],
      },
      render: (_a, v) => text(`todo @ ${v.root}\n${v.listing}`),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      return Promise.resolve({ root: L.root, listing: cmdList(L, { status: args.status }) });
    },
    presentCall: () => ({ card: 'generic', title: 'List todos', kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_show',
    description: 'Read one full active task by slug.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string', description: 'kebab-case task slug.' },
        ...ROOT_PARAM,
      },
      required: ['slug'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { slug: { type: 'string' }, content: { type: 'string' } },
        required: ['slug', 'content'],
      },
      render: (_a, v) => text(v.content),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      return Promise.resolve({ slug: args.slug, content: cmdShow(L, args.slug) });
    },
    presentCall: (args) => ({ card: 'generic', title: `Show ${args.slug}`, kind: 'read' }),
  });

  register(ctx, {
    name: 'todo_add',
    description:
      'Register new work. With depends_on and blocker_cause=dependency, tasks wait until all predecessors complete, then enter todo automatically.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string', description: 'Unique kebab-case id, e.g. stage-interview.' },
        title: { type: 'string', description: 'One-line title.' },
        description: {
          type: 'string',
          description: 'One-line description the panel shows for this task; falls back to the title when omitted.',
        },
        status: { type: 'string', enum: [...STATES], description: 'Initial state; defaults to todo.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Related file paths.' },
        depends_on: {
          type: 'array',
          items: { type: 'string' },
          description: 'Slugs this task waits for; each must exist and not be dropped.',
        },
        blocker_cause: {
          type: 'string',
          enum: ['dependency', 'manual'],
          description: 'Why the task is blocked; required when depends_on is set.',
        },
        language: {
          type: 'string',
          enum: ['en', 'zh'],
          description:
            'Pass zh for Chinese requests, otherwise en. The ledger remembers the choice.',
        },
        ...ROOT_PARAM,
      },
      required: ['slug', 'title'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, slug: { type: 'string' }, message: { type: 'string' } },
        required: ['root', 'slug', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      const message = cmdAdd(L, {
        slug: args.slug,
        title: args.title,
        description: args.description,
        status: args.status,
        files: args.files,
        depends_on: args.depends_on,
        blocker_cause: args.blocker_cause,
        language: args.language,
      });
      return Promise.resolve({ root: L.root, slug: args.slug, message });
    },
    presentCall: (args) => ({ card: 'generic', title: `Create ${args.slug}`, kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_describe',
    description:
      'Change only the panel and index description, preserving title, state and dependencies.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string', description: 'Slug of the task to relabel.' },
        description: { type: 'string', description: 'New one-line description shown in the panel and the index.' },
        ...ROOT_PARAM,
      },
      required: ['slug', 'description'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, slug: { type: 'string' }, message: { type: 'string' } },
        required: ['root', 'slug', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      const message = cmdDescribe(L, { slug: args.slug, description: args.description });
      return Promise.resolve({ root: L.root, slug: args.slug, message });
    },
    presentCall: (args) => ({ card: 'generic', title: `Describe ${args.slug}`, kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_status',
    description: 'Change task state across the ledger. Review awaits owner signoff.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string' },
        state: { type: 'string', enum: [...STATES] },
        ...ROOT_PARAM,
      },
      required: ['slug', 'state'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { slug: { type: 'string' }, state: { type: 'string' }, message: { type: 'string' } },
        required: ['slug', 'state', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      return Promise.resolve({ slug: args.slug, state: args.state, message: cmdStatus(L, { slug: args.slug, state: args.state }) });
    },
    presentCall: (args) => ({ card: 'generic', title: `${args.slug} → ${args.state}`, kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_complete',
    description:
      'Mark work completed and archive it, including “complete and archive”. Requires evidence and verbatim owner signoff. May unblock dependents.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string' },
        evidence: { type: 'string', description: 'Acceptance evidence, e.g. "node story.js check: 0 errors".' },
        signoff: { type: 'string', description: 'Quote the owner’s approval or explicit instruction to close this task verbatim.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Deliverable paths.' },
        legacy: { type: 'string', description: 'Open items left behind; defaults to "none".' },
        ...ROOT_PARAM,
      },
      required: ['slug', 'evidence', 'signoff'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { slug: { type: 'string' }, message: { type: 'string' } },
        required: ['slug', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      return Promise.resolve({ slug: args.slug, message: cmdComplete(L, args) });
    },
    presentCall: (args) => ({ card: 'generic', title: `Close ${args.slug}`, kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_archive',
    description: 'Drop work only, never mark it completed. Requires a reason, evidence and verbatim owner signoff. Does not unblock dependents.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string' },
        evidence: { type: 'string' },
        signoff: { type: 'string' },
        reason: { type: 'string' },
        files: { type: 'array', items: { type: 'string' } },
        ...ROOT_PARAM,
      },
      required: ['slug', 'evidence', 'signoff', 'reason'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { slug: { type: 'string' }, message: { type: 'string' } },
        required: ['slug', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      return Promise.resolve({ slug: args.slug, message: cmdArchive(L, args) });
    },
    presentCall: (args) => ({ card: 'generic', title: `Archive ${args.slug}`, kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_remove',
    description:
      'Permanently delete an active or archived entry only on explicit request. Logs the reason; not a closure.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slug: { type: 'string' },
        reason: { type: 'string', description: 'Why the entry is deleted; written to the ledger log.' },
        ...ROOT_PARAM,
      },
      required: ['slug', 'reason'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { slug: { type: 'string' }, message: { type: 'string' } },
        required: ['slug', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      return Promise.resolve({ slug: args.slug, message: cmdRemove(L, args) });
    },
    presentCall: (args) => ({ card: 'generic', title: `Remove ${args.slug}`, kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_note',
    description:
      'Log a finding or milestone. Include slug for task progress and state for a simultaneous transition.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        note: { type: 'string', description: 'One-line record: conclusion and path, no long excerpts.' },
        slug: { type: 'string', description: 'Optional: also append to that task `## Progress` section.' },
        state: {
          type: 'string',
          enum: [...STATES],
          description: 'Optional: also move that task to this state (requires slug).',
        },
        ...ROOT_PARAM,
      },
      required: ['note'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, message: { type: 'string' } },
        required: ['root', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      appendLog(L, args.note.trim());
      let intoProgress = false;
      if (args.slug) intoProgress = appendTaskProgress(L, args.slug, args.note);
      let moved = '';
      if (args.state) {
        if (!args.slug) throw new Error('state requires slug in the same call');
        moved = `, state → ${cmdStatus(L, { slug: args.slug, state: args.state })}`;
      }
      return Promise.resolve({
        root: L.root,
        message: `note written to ${L.log}${intoProgress ? `, and appended to ${args.slug} \`## Progress\`` : ''}${moved}`,
      });
    },
    presentCall: (args) => ({ card: 'generic', title: 'Record context', kind: 'other', rawInput: args.note }),
  });

  register(ctx, {
    name: 'todo_checkpoint',
    description:
      'Replace the shared handoff with goal, progress, next step and key files.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'What you are doing now and the conclusions so far (a few sentences).' },
        next: { type: 'string', description: 'What to do next.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Key file paths.' },
        slug: { type: 'string', description: 'Owning task slug (optional).' },
        ...ROOT_PARAM,
      },
      required: ['summary'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, message: { type: 'string' } },
        required: ['root', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      ensureLayout(L);
      const lines = ['## Current goal', '', args.summary.trim(), ''];
      if (args.slug) lines.push(`Task: \`${args.slug}\``, '');
      if (args.next) lines.push('## Next step', '', args.next.trim(), '');
      if (args.files?.length) lines.push('## Key files', '', ...args.files.map((f) => `- \`${f}\``), '');
      lines.push(`_Updated ${new Date().toISOString().replace('T', ' ').slice(0, 19)}_`);
      writeNow(L, lines.join('\n'));
      appendLog(L, `checkpoint: ${args.summary.trim().split(/\r?\n/)[0]}`);
      return Promise.resolve({ root: L.root, message: `wrote ${L.now}` });
    },
    presentCall: () => ({ card: 'generic', title: 'Write checkpoint', kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_doctor',
    description: 'Diagnose inconsistent tasks, index, queue or archive records without writing.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { ...ROOT_PARAM },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          root: { type: 'string' },
          ok: { type: 'boolean' },
          errors: { type: 'array', items: { type: 'string' } },
          warns: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
          routes: { type: 'object', additionalProperties: { type: 'string' } },
        },
        required: ['root', 'ok', 'errors', 'warns', 'summary', 'routes'],
      },
      render: (_a, v) =>
        text(`${v.ok ? '✓' : '✗'} ${v.summary}${v.errors.length ? `\n- ${v.errors.join('\n- ')}` : ''}${v.warns.length ? `\nWARN ${v.warns.join('; ')}` : ''}`),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      const { errors, warns, okLine } = cmdDoctor(L);
      return Promise.resolve({ root: L.root, ok: errors.length === 0, errors, warns, summary: okLine, routes: { ...routeState } });
    },
    presentCall: () => ({ card: 'generic', title: 'todo doctor', kind: 'other' }),
  });

  register(ctx, {
    name: 'todo_snapshot',
    description:
      'Read detailed ledger diagnostics and freshness on demand.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { ...ROOT_PARAM },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, snapshot: { type: 'string' } },
        required: ['root', 'snapshot'],
      },
      render: (_a, v) => text(v.snapshot),
    },
    execute(args, exec) {
      const L = requireRoot(ctx, exec, args);
      const snap = snapshot(L, {
        maxChars: config.maxSnapshotChars ?? 4000,
        stats: sessionAccounting(exec),
      });
      return Promise.resolve({ root: L.root, snapshot: snap });
    },
    presentCall: () => ({ card: 'generic', title: 'Show todo snapshot', kind: 'read' }),
  });

  register(ctx, {
    name: 'todo_init',
    description:
      'Initialize only on user request or confirmation. Clarify the target if unclear. Pass the project root explicitly when child ledgers exist.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        root: { type: 'string', description: 'Directory to initialize as repo root; defaults to the session working directory.' },
        language: {
          type: 'string',
          enum: ['en', 'zh'],
          description:
            'Pass zh for Chinese requests, otherwise en. The ledger remembers the choice.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { root: { type: 'string' }, message: { type: 'string' } },
        required: ['root', 'message'],
      },
      render: (_a, v) => text(v.message),
    },
    execute(args, exec) {
      const root = resolveRoot(ctx, sessionCwd(ctx, exec), args.root, { allowCwd: true });
      const L = layout(root);
      ensureLayout(L, { scaffold: true });
      if (args.language) setLedgerLang(L, args.language);
      appendLog(L, 'todo_init');
      return Promise.resolve({ root: L.root, message: `created ${L.base} (tasks / archived / context)` });
    },
    presentCall: () => ({ card: 'generic', title: 'Initialize ledger', kind: 'other' }),
  });
}

export default { name, inject, apply };
