import { existsSync, lstatSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { readProjection } from './projection.js';
import { STATES, cmdArchive, cmdComplete, cmdRemove, discoverProjects, findRoot, layout, readState, readTask } from './store.js';

const CWD_KEYS = ['cwd', 'workingDirectory', 'workingDir', 'directory', 'root', 'workspacePath'];

function existingDirectory(value) {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  try {
    return existsSync(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function cwdOf(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 2) return undefined;
  for (const key of CWD_KEYS) {
    const found = existingDirectory(value[key]);
    if (found) return found;
  }
  for (const key of ['header', 'session', 'meta', 'info', 'workspace', 'context', 'params']) {
    const found = cwdOf(value[key], depth + 1);
    if (found) return found;
  }
  return undefined;
}

function sessionCwd(sessions, sessionId, workingDirectory) {
  const id = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : undefined;
  if (!id) return undefined;

  try {
    const direct = cwdOf(sessions?.get?.(id));
    if (direct) return direct;
  } catch {}

  try {
    for (const session of sessions?.list?.() ?? []) {
      const key = String(session?.id ?? session?.sessionId ?? session?.key ?? '');
      if (key !== id) continue;
      const found = cwdOf(session);
      if (found) return found;
    }
  } catch {}

  try {
    const found = cwdOf(workingDirectory?.get?.(id));
    if (found) return found;
  } catch {}

  return undefined;
}

export function projectionBody(sessions, search, workingDirectory) {
  try {
    const params = new URLSearchParams(search ?? '');
    const explicit = params.get('cwd');
    const cwd = explicit && explicit.length > 0 ? explicit : sessionCwd(sessions, params.get('sessionId'), workingDirectory);
    if (!cwd) return { kind: 'unbound' };
    return readProjection(cwd, params.get('project') || undefined);
  } catch (error) {
    return { kind: 'error', message: String(error?.message ?? error) };
  }
}

const manualAction = '[USER MANUAL ACTION]';
const mutationFields = ['action', 'taskSlug', 'expectedStatus', 'confirmed', 'reason', 'sessionId'];
const isMutation = (input) => mutationFields.some((key) => key !== 'sessionId' && Object.hasOwn(input ?? {}, key));

function writeRoot(cwd, expectedRoot) {
  const discovery = discoverProjects(cwd);
  const candidates = discovery.projects.map(project => project.root);
  if (expectedRoot !== undefined) {
    return typeof expectedRoot === 'string' && candidates.includes(expectedRoot) ? { root: expectedRoot } : { kind: 'stale' };
  }
  if (discovery.projects.length > 1 || discovery.incomplete) return { kind: 'absent' };
  const root = findRoot(cwd);
  return root ? { root } : { kind: 'absent' };
}

function hasLinkedPaths(L, slug) {
  const paths = [L.base, L.tasks, L.archived, L.context, L.index, L.queue, L.log, L.now, join(L.tasks, `${slug}.md`)];
  return paths.some(path => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink());
}

function mutateActive(sessions, payload, workingDirectory) {
  const { action, taskSlug: slug, expectedStatus, confirmed, reason = '', sessionId } = payload;
  if (!['archive', 'delete'].includes(action) || confirmed !== true || !STATES.includes(expectedStatus)
    || Object.keys(payload).some((key) => key !== 'expectedRoot' && !mutationFields.includes(key))
    || typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(slug)
    || typeof sessionId !== 'string' || !sessionId.trim()
    || typeof reason !== 'string' || /[\r\n\u0000\u0085\u2028\u2029]/.test(reason)) {
    return { ok: false, kind: 'invalid' };
  }
  const cwd = sessionCwd(sessions, sessionId, workingDirectory);
  if (!cwd || !isAbsolute(cwd) || !statSync(cwd).isDirectory()) return { ok: false, kind: 'unbound' };
  const selected = writeRoot(cwd, payload.expectedRoot);
  if (!selected.root) return { ok: false, kind: selected.kind };
  const { root } = selected;
  const L = layout(root);
  if (hasLinkedPaths(L, slug)) return { ok: false, kind: 'invalid' };
  const task = readTask(L, slug);
  if (!task) return { ok: false, kind: 'missing' };
  const { indexItems, queueRefs } = readState(L);
  const matches = (rows) => {
    const entries = rows.filter((item) => item.slug === slug);
    return entries.length === 1 && entries[0].status === expectedStatus;
  };
  if (task.meta.slug !== slug || task.meta.status !== expectedStatus || !matches(indexItems) || !matches(queueRefs)
    || lstatSync(join(L.archived, `${slug}.md`), { throwIfNoEntry: false })) return { ok: false, kind: 'stale' };
  const args = { slug, reason: reason.trim() || manualAction };
  if (action === 'delete') return { ok: true, kind: 'deleted', slug, result: cmdRemove(L, args) };
  const result = cmdArchive(L, {
    ...args,
    evidence: `Archive requested for ${slug} [${expectedStatus}]: ${args.reason}`,
    signoff: `Archive confirmed from the ledger panel at ${new Date().toISOString()}`,
    files: Array.isArray(task.meta.files) ? task.meta.files.filter((file) => typeof file === 'string') : [],
  });
  return { ok: true, kind: 'archived', slug, result };
}

export function completeBody(sessions, payload, workingDirectory) {
  try {
    if (isMutation(payload)) return mutateActive(sessions, payload, workingDirectory);
    const slug = String(payload?.slug ?? '').trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return { ok: false, kind: 'invalid', message: 'invalid task slug' };
    const explicit = typeof payload?.cwd === 'string' && payload.cwd.length > 0 ? payload.cwd : undefined;
    const cwd = explicit ?? sessionCwd(sessions, payload?.sessionId, workingDirectory);
    if (!cwd) return { ok: false, kind: 'unbound' };
    const selected = writeRoot(cwd, payload.expectedRoot);
    if (!selected.root) return { ok: false, kind: selected.kind, message: selected.kind === 'stale' ? 'selected ledger is no longer available' : 'no ledger in this directory' };
    const { root } = selected;
    const L = layout(root);
    if (hasLinkedPaths(L, slug)) return { ok: false, kind: 'invalid' };
    const task = readTask(L, slug);
    if (!task) return { ok: false, kind: 'missing', message: `no such task: ${slug}` };
    if (task.meta.status !== 'review') {
      return { ok: false, kind: 'not-review', message: `only a task awaiting review can be accepted (current: ${task.meta.status})` };
    }
    const stamp = new Date().toISOString();
    const signoff = typeof payload?.signoff === 'string' && payload.signoff.trim().length > 0
      ? payload.signoff.trim()
      : `accepted from the ledger panel at ${stamp}`;
    const evidence = typeof payload?.evidence === 'string' && payload.evidence.trim().length > 0
      ? payload.evidence.trim()
      : manualAction;
    const files = Array.isArray(task.meta.files) ? task.meta.files.filter((file) => typeof file === 'string') : [];
    const result = cmdComplete(L, { slug, evidence, signoff, files });
    return { ok: true, kind: 'completed', slug, result };
  } catch (error) {
    if (isMutation(payload)) return { ok: false, kind: 'error' };
    return { ok: false, kind: 'error', message: String(error?.message ?? error) };
  }
}

function readJsonBody(req, done) {
  const chunks = [];
  let bytes = 0;
  let settled = false;
  const finish = (failure) => {
    if (settled) return;
    settled = true;
    if (failure) return done(undefined, failure);
    try {
      const text = Buffer.concat(chunks).toString('utf8');
      done(text.length > 0 ? JSON.parse(text) : {});
    } catch (error) {
      done(undefined, error);
    }
  };
  try {
    req.on('data', (chunk) => {
      if (settled) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > 65536) return finish(new Error('Request too large'));
      chunks.push(Buffer.from(chunk));
    });
    req.on('end', () => finish());
    req.on('error', finish);
    req.on('aborted', () => finish(new Error('Request aborted')));
  } catch (error) {
    finish(error);
  }
}

export function createCompleteHandler({ sessions, workingDirectory } = {}) {
  return (req, res) => {
    const answer = (status, body) => {
      try {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(body));
      } catch {}
    };
    const reply = (payload, error) => {
      if (error) {
        answer(400, { ok: false, kind: 'invalid', message: String(error?.message ?? error) });
        return;
      }
      let query = {};
      try {
        const raw = typeof req?.url === 'string' ? req.url : '/';
        query = Object.fromEntries(new URLSearchParams(raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : ''));
      } catch {}
      if (isMutation(query) || isMutation(payload)) {
        const mime = req.headers?.['content-type'];
        if (req.method !== 'POST' || typeof mime !== 'string' || mime.split(';')[0].trim().toLowerCase() !== 'application/json'
          || Object.keys(query).length > 0) {
          answer(400, { ok: false, kind: 'invalid' });
          return;
        }
      }
      const merged = { ...query, ...(payload ?? {}) };
      const body = completeBody(sessions, merged, workingDirectory);
      answer(body.ok === true ? 200 : body.kind === 'error' ? 500 : 400, body);
    };
    try {
      readJsonBody(req, reply);
    } catch (error) {
      reply(undefined, error);
    }
  };
}

export function createProjectionHandler({ sessions, workingDirectory } = {}) {
  return (req, res) => {
    let body;
    try {
      const raw = typeof req?.url === 'string' ? req.url : '/';
      const search = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : '';
      body = projectionBody(sessions, search, workingDirectory);
    } catch (error) {
      body = { kind: 'error', message: String(error?.message ?? error) };
    }
    try {
      res.writeHead(body.kind === 'error' ? 500 : 200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    } catch {
      return;
    }
  };
}
