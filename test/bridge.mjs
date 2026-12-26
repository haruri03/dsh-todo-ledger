import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { completeBody, createProjectionHandler, projectionBody } from '../lib/bridge.js';
import { cmdAdd, ensureLayout, layout, readState, readTask } from '../lib/store.js';

const fixture = mkdtempSync(join(tmpdir(), 'todo-bridge-'));
try {
  const base = join(fixture, '_todo');
  mkdirSync(join(base, 'tasks'), { recursive: true });
  writeFileSync(join(base, 'tasks.md'), '# Tasks\n\n- [doing] **live** — Live work → [详情](tasks/live.md)\n- [todo] **next** — Next work → [详情](tasks/next.md)\n');
  writeFileSync(join(base, 'todo.md'), '# Queue\n\n- [doing] live\n- [todo] next\n');
  for (const [slug, status] of [['live', 'doing'], ['next', 'todo']]) {
    writeFileSync(join(base, 'tasks', `${slug}.md`), `---\nslug: "${slug}"\nstatus: "${status}"\n---\n\n## Progress\n`);
  }

  assert.equal(projectionBody().kind, 'unbound');
  assert.equal(projectionBody(undefined, 'sessionId=unknown').kind, 'unbound');

  const ready = projectionBody(undefined, `cwd=${encodeURIComponent(fixture)}`);
  assert.equal(ready.kind, 'ready');
  assert.deepEqual(ready.counts, { doing: 1, todo: 1, review: 0, blocked: 0 });
  assert.deepEqual(ready.tasks.map(({ slug }) => slug), ['live', 'next']);

  const sessions = { list: () => [{ id: 'session-1', header: { cwd: fixture } }] };
  assert.equal(projectionBody(sessions, 'sessionId=session-1').kind, 'ready');
  assert.equal(projectionBody(sessions, 'sessionId=session-2').kind, 'unbound');
  assert.equal(projectionBody(sessions, '').kind, 'unbound');
  assert.equal(projectionBody(sessions, 'sessionId=').kind, 'unbound');
  const coldSessions = { list: () => [] };
  assert.equal(projectionBody(coldSessions, 'sessionId=session-1').kind, 'unbound');
  coldSessions.list = sessions.list;
  assert.equal(projectionBody(coldSessions, 'sessionId=session-1').kind, 'ready');

  const viaGet = { get: () => ({ id: 'session-1', header: { cwd: fixture } }) };
  assert.equal(projectionBody(viaGet, 'sessionId=session-1').kind, 'ready');

  const listWithoutCwd = { list: () => [{ id: 'session-1', header: {} }] };
  const workingDirectory = { get: () => ({ cwd: fixture }) };
  assert.equal(projectionBody(listWithoutCwd, 'sessionId=session-1').kind, 'unbound');
  assert.equal(projectionBody(listWithoutCwd, 'sessionId=session-1', workingDirectory).kind, 'ready');

  const aliased = { list: () => [{ id: 'session-1', workspace: { workingDirectory: fixture } }] };
  assert.equal(projectionBody(aliased, 'sessionId=session-1').kind, 'ready');

  const stale = { list: () => [{ id: 'session-1', header: { cwd: join(fixture, 'gone') } }] };
  assert.equal(projectionBody(stale, 'sessionId=session-1').kind, 'unbound');

  const throwing = {
    get() { throw new Error('gone'); },
    list() { throw new Error('gone'); },
  };
  assert.equal(projectionBody(throwing, 'sessionId=session-1').kind, 'unbound');

  const empty = mkdtempSync(join(tmpdir(), 'todo-bridge-empty-'));
  try {
    assert.equal(projectionBody(undefined, `cwd=${encodeURIComponent(empty)}`).kind, 'absent');
    assert.equal(existsSync(join(empty, '_todo')), false);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }

  const handler = createProjectionHandler({ sessions });
  const captured = { status: 0, page: '' };
  handler(
    { url: `/todo-ledger/projection?sessionId=session-1` },
    { writeHead(status) { captured.status = status; }, end(page) { captured.page = page; } },
  );
  assert.equal(captured.status, 200);
  assert.equal(JSON.parse(captured.page).kind, 'ready');

  const broken = { status: 0, page: '' };
  handler(undefined, { writeHead(status) { broken.status = status; }, end(page) { broken.page = page; } });
  assert.equal(broken.status, 200);
  assert.equal(JSON.parse(broken.page).kind, 'unbound');

  const orphan = { status: 0, page: '' };
  createProjectionHandler()(
    { url: '/todo-ledger/projection' },
    { writeHead(status) { orphan.status = status; }, end(page) { orphan.page = page; } },
  );
  assert.equal(JSON.parse(orphan.page).kind, 'unbound');

  let closed = false;
  createProjectionHandler()({ url: '/todo-ledger/projection' }, { writeHead() { throw new Error('closed'); }, end() {} });
  assert.equal(closed, false);
} finally {
  rmSync(fixture, { recursive: true, force: true });
}

const workspace = mkdtempSync(join(tmpdir(), 'todo-bridge-workspace-'));
try {
  const child = join(workspace, 'child');
  ensureLayout(layout(workspace));
  ensureLayout(layout(child));
  cmdAdd(layout(workspace), { slug: 'workspace-review', status: 'review' });
  cmdAdd(layout(child), { slug: 'child-review', status: 'review' });
  const sessions = new Map([['session-1', { cwd: workspace }]]);
  const selected = projectionBody(sessions, `sessionId=session-1&project=${encodeURIComponent(child)}`);
  assert.equal(selected.kind, 'ready');
  assert.equal(selected.root, child);
  assert.equal(selected.projectSelection, child);
  assert.deepEqual(selected.projects.map(({ root }) => root), [workspace, child]);
  const invalidSelection = projectionBody(sessions, `sessionId=session-1&project=${encodeURIComponent(join(workspace, 'gone'))}`);
  assert.equal(invalidSelection.selectionInvalid, true);
  assert.equal(invalidSelection.projectSelection, null);
  assert.equal(completeBody(sessions, { sessionId: 'session-1', slug: 'workspace-review' }).kind, 'absent');
  assert.equal(completeBody(sessions, { sessionId: 'session-1', slug: 'workspace-review', expectedRoot: child }).kind, 'missing');
  assert.equal(completeBody(sessions, { sessionId: 'session-1', slug: 'child-review', expectedRoot: child }).kind, 'completed');
  assert.equal(readTask(layout(child), 'child-review'), null);
  assert.equal(readTask(layout(workspace), 'workspace-review').meta.status, 'review');
  assert.equal(readState(layout(workspace)).indexItems.some(({ slug }) => slug === 'workspace-review'), true);
  assert.equal(completeBody(sessions, { sessionId: 'session-1', slug: 'workspace-review', expectedRoot: workspace }).kind, 'completed');
  assert.equal(readTask(layout(workspace), 'workspace-review'), null);
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
console.log('bridge: ok');
