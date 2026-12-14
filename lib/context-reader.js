import { createHash } from 'node:crypto'
import { SECTION_ALIASES } from './format.js'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  STATES,
  checkpointInfo,
  discover,
  logDirectory,
  logEntry,
  overview,
  readFrontmatter,
  recordOutcome,
  taskDirectory,
} from './store.js'
import {
  ACTIONS,
  COVERAGE,
  EXIT_CODES,
  STATUS,
  byteLength,
  clampText,
  decodeCursor,
  encodeCursor,
  failEnvelope,
  makeEnvelope,
  revisionOf,
  toLosslessJson,
  validateSelectors,
} from './context-contract.js'

const DEFAULT_LIMIT = 10
const DEFAULT_LOG_LIMIT = 5
const DEFAULT_MAX_BYTES = 4000

export function exitCodeFor(status) {
  return EXIT_CODES[status] ?? 1
}

function clamp(value, maxBytes) {
  return clampText(value, maxBytes).text
}

function locate(root, cwd) {
  const startDir = cwd || process.cwd()
  const found = discover(startDir, root)
  if (found.ambiguous) return found
  if (found?.layout) return found.present ? { L: found.layout } : { absent: found.layout }
  return { absent: { root: startDir } }
}

function absentEnvelope(action, absent) {
  return failEnvelope(
    action,
    absent?.root || absent?.dir,
    STATUS.absent,
    'no ledger found in scope: expected .todo/, _todo/ or todo/',
    {
      hint: 'pass --root <project-root> or run this at the project root',
    },
  )
}

function invalidEnvelope(action, root, errors) {
  return failEnvelope(action, root, STATUS.invalid, 'invalid request', {
    diagnostics: errors,
    hint: 'run --help for the accepted parameters of each action',
  })
}

function pageKey(L, params, source) {
  const selectors = [L.base, params.action, !!params.archive, params.status, params.slug, params.section]
  return createHash('sha256').update(JSON.stringify(selectors)).update(source).digest('base64url').slice(0, 20)
}

function pageOffset(params, key, size) {
  if (params.cursor === undefined) return 0
  const cursor = decodeCursor(params.cursor)
  return cursor?.r === key && cursor.o < size ? cursor.o : -1
}

function invalidCursor(L, action) {
  return failEnvelope(action, L.root, STATUS.invalid, 'Invalid or stale cursor. Restart this query without cursor.')
}

function actOverview(L, action) {
  return makeEnvelope({ action, root: L.root, revision: revisionOf(L), coverage: COVERAGE.partial,
    data: overview(L), hint: 'tasks: active list; archive=true: archived list. Use checkpoint or logs for history.' })
}

function taskRecord(L, slug, archive) {
  const dir = archive ? L.archived : L.tasks
  const path = join(dir, `${slug}.md`)
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() || !lstatSync(path, { throwIfNoEntry: false })?.isFile()) return undefined
  const text = readFileSync(path, 'utf8')
  return { ...readFrontmatter(text), text, outcome: archive ? recordOutcome(text) : undefined }
}

function actTasks(L, action, params) {
  const rows = taskDirectory(L, params)
  const key = pageKey(L, params, JSON.stringify(rows))
  const offset = pageOffset(params, key, rows.length)
  if (offset < 0) return invalidCursor(L, action)
  const page = rows.slice(offset, offset + (params.limit ?? DEFAULT_LIMIT))
  const tasks = page.map(({ slug, status, title }) => {
    const record = params.archive ? taskRecord(L, slug, true) : undefined
    const label = clampText(title ?? record?.meta.title ?? slug, params.maxBytes ?? 240)
    return { slug, status, title: label.text, truncated: label.truncated || undefined, outcome: record?.outcome }
  })
  const next = offset + tasks.length
  const cursor = next < rows.length ? encodeCursor(key, next) : undefined
  return makeEnvelope({ action, root: L.root, revision: revisionOf(L), cursor,
    coverage: offset || cursor || tasks.some(t => t.truncated) ? COVERAGE.partial : COVERAGE.complete,
    data: { total: rows.length, shown: tasks.length, offset, tasks },
    hint: cursor ? 'Continue with cursor and the same filters.' : 'Use task with slug and the same archive setting for a summary.' })
}

function taskSections(body) {
  const headings = [...body.matchAll(/^##[ \t]+(.+?)[ \t]*\r?$/gm)]
  return headings.map((match, i) => ({ name: match[1], start: match.index + match[0].length, end: headings[i + 1]?.index ?? body.length }))
}

function actTask(L, action, params) {
  const { slug, archive, section } = params
  const record = taskRecord(L, slug, archive)
  if (!record) return failEnvelope(action, L.root, STATUS.absent, `Task not found: ${slug}`, { hint: 'List tasks with the same archive setting.' })
  const { meta, body, text, outcome } = record
  const base = { action, root: L.root, revision: revisionOf(L) }
  const headings = taskSections(body)
  if (!section) {
    const title = clampText(meta.title ?? slug, params.maxBytes ?? 240)
    return makeEnvelope({ ...base, coverage: COVERAGE.partial,
      data: { slug, title: title.text, truncated: title.truncated || headings.length > 24 || headings.some(h => byteLength(h.name) > 120) || meta.depends_on?.length > 10 || undefined,
        status: archive ? 'archived' : meta.status, outcome, updated: meta.updated, blockerCause: meta.blocker_cause,
        dependsOn: meta.depends_on?.slice(0, 10), dependencyCount: meta.depends_on?.length,
        sections: headings.slice(0, 24).map(h => clamp(h.name, 120)), bytes: byteLength(text) },
      hint: 'Request a section by heading, or full for the complete record. Keep slug and archive unchanged.' })
  }
  const wanted = section.trim().toLowerCase()
  const aliases = Object.hasOwn(SECTION_ALIASES, wanted) ? SECTION_ALIASES[wanted] : []
  const heading = headings.find(h => h.name.toLowerCase() === wanted || aliases.includes(h.name))
  if (wanted !== 'full' && !heading) return failEnvelope(action, L.root, STATUS.absent, `Section not found: ${section}`)
  const source = wanted === 'full' ? text : body.slice(heading.start, heading.end).trim()
  const key = pageKey(L, params, source)
  const bytes = Buffer.from(source)
  const offset = pageOffset(params, key, bytes.length)
  if (offset < 0 || (bytes[offset] & 0xc0) === 0x80) return invalidCursor(L, action)
  let end = Math.min(bytes.length, offset + (params.maxBytes ?? DEFAULT_MAX_BYTES))
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--
  const truncated = end < bytes.length
  return makeEnvelope({ ...base, coverage: offset || truncated ? COVERAGE.partial : COVERAGE.complete,
    cursor: truncated ? encodeCursor(key, end) : undefined,
    data: { slug, section, offset, bytes: bytes.length, body: bytes.toString('utf8', offset, end), truncated },
    hint: truncated ? 'Continue with cursor and the same section, slug and archive.' : undefined })
}

function actCheckpoint(L, action, params) {
  const info = checkpointInfo(L, { maxChars: params.maxBytes ?? DEFAULT_MAX_BYTES })
  if (!info) {
    return failEnvelope(action, L.root, STATUS.absent, 'context/now.md does not exist yet', {
      hint: 'run todo_checkpoint to write the current goal and next step',
    })
  }
  return makeEnvelope({
    action,
    root: L.root,
    revision: revisionOf(L),
    status: STATUS.ready,
    coverage: COVERAGE.partial,
    data: info,
    hint: 'full file: context/now.md inside the ledger directory',
  })
}

function actLogs(L, action, params) {
  const limit = params.limit ?? DEFAULT_LOG_LIMIT
  const key = pageKey(L, params, revisionOf(L))
  const offset = pageOffset(params, key, Number.MAX_SAFE_INTEGER)
  if (offset < 0) return invalidCursor(L, action)
  const before = offset || undefined
  const directory = logDirectory(L, { limit, before, maxChars: params.maxBytes ?? 240 })
  if (before && before >= directory.total) return invalidCursor(L, action)
  const nextBefore = directory.cursor
  return makeEnvelope({
    action,
    root: L.root,
    revision: revisionOf(L),
    status: STATUS.ready,
    coverage: before || nextBefore !== undefined ? COVERAGE.partial : COVERAGE.complete,
    data: {
      path: L.log,
      total: directory.total,
      shown: directory.rows.length,
      entries: directory.rows.map((row) => ({
        ref: row.ref,
        id: row.id,
        legacy: row.legacy,
        time: row.time,
        chars: row.chars,
        summary: row.summary,
      })),
    },
    cursor: nextBefore !== undefined ? encodeCursor(key, nextBefore) : undefined,
    hint: 'full text of one entry: --action log --id <n>',
  })
}

function actLog(L, action, params) {
  const found = logEntry(L, params.id)
  if (!found) {
    return failEnvelope(action, L.root, STATUS.absent, `log entry not found: ${params.id}`, {
      hint: 'list entry ids with --action logs',
    })
  }
  const clipped = clampText(found.text, params.maxBytes ?? 32768)
  return makeEnvelope({
    action,
    root: L.root,
    revision: revisionOf(L),
    status: STATUS.ready,
    coverage: clipped.truncated ? COVERAGE.partial : COVERAGE.complete,
    data: {
      ref: found.ref,
      id: found.id,
      legacy: found.legacy,
      time: found.time,
      path: L.log,
      bytes: byteLength(found.text),
      text: clipped.text,
      truncated: clipped.truncated,
    },
    hint: 'list neighbouring entries with --action logs',
  })
}

const HANDLERS = {
  overview: actOverview,
  tasks: actTasks,
  task: actTask,
  checkpoint: actCheckpoint,
  logs: actLogs,
  log: actLog,
}

export function readContext(params) {
  return toLosslessJson(resolveContext(params))
}

function resolveContext(params) {
  const request = { ...(params || {}) }
  const action = request.action === undefined ? 'overview' : String(request.action).toLowerCase()
  request.action = action
  if (request.id === undefined && request.ref !== undefined) request.id = request.ref
  const errors = validateSelectors(request)
  if (errors.length) {
    return invalidEnvelope(action, request.root, errors)
  }
  const located = locate(request.root, request.cwd)
  if (located.ambiguous) return failEnvelope(action, request.cwd || process.cwd(), STATUS.invalid,
    located.incomplete ? 'Ledger search incomplete' : 'Multiple ledgers found', {
      data: { candidates: located.candidates }, hint: 'Specify the project root explicitly (CLI: --root).',
    })
  if (located.absent) {
    return absentEnvelope(action, located.absent)
  }
  const L = located.L
  const handler = HANDLERS[action]
  if (!handler) {
    return invalidEnvelope(action, L.root, [`unknown action: ${action}, expected one of ${ACTIONS.join(', ')}`])
  }
  try {
    return handler(L, action, request)
  } catch (error) {
    return failEnvelope(action, L.root, STATUS.error, String(error?.message || error), {
      hint: 'the ledger may be mid-write; retry, or run todo_doctor to check consistency',
    })
  }
}

export function dispatch(request) {
  return readContext(request)
}

export { STATES, EXIT_CODES }
