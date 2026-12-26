import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProjection } from '../lib/projection.js';
import { cmdAdd, ensureLayout, layout } from '../lib/store.js';

const fixture = mkdtempSync(join(tmpdir(), 'todo-ledger-projection-'));
try {
  const cwd = fixture;
  const nested = join(fixture, 'nested');
  mkdirSync(nested);
  assert.equal(readProjection(cwd).kind, 'absent');
  assert.equal(existsSync(join(fixture, '_todo')), false);

  const base = join(fixture, '_todo');
  mkdirSync(join(base, 'tasks'), { recursive: true });
  writeFileSync(join(base, 'tasks.md'), '# Tasks\n\n- [review] **review-task** — Awaiting signoff → [详情](tasks/review-task.md)\n- [doing] **active-task** — Current work → [详情](tasks/active-task.md)\n- [todo] **next-task** — Next work → [详情](tasks/next-task.md)\n- [blocked] **blocked-task** — Waiting → [详情](tasks/blocked-task.md)\n');
  assert.equal(readProjection(cwd).kind, 'inconsistent');
  assert.equal(existsSync(join(base, 'todo.md')), false);

  writeFileSync(join(base, 'todo.md'), '# Queue\n\n- [review] review-task\n- [doing] active-task\n- [todo] next-task\n- [blocked] blocked-task\n');
  for (const [slug, status] of [['review-task', '"review"'], ['active-task', 'doing'], ['next-task', 'todo'], ['blocked-task', 'blocked']]) {
    const progress = slug === 'active-task'
      ? '- 2026-12-19 earlier\n- 2026-12-20 latest progress\n- (where it stands, with numbers)\n## Notes\nnot a progress line\n'
      : '';
    writeFileSync(join(base, 'tasks', `${slug}.md`), `---\nslug: ${slug}\nstatus: ${status}\ntitle: ${slug}\n---\n\n## Progress\n${progress}`);
  }
  const snapshot = readProjection(cwd);
  assert.equal(readProjection(nested).kind, 'absent');
  assert.equal(snapshot.kind, 'ready');
  assert.equal(snapshot.root, fixture);
  assert.deepEqual(snapshot.tasks.map(({ slug }) => slug), ['active-task', 'next-task', 'review-task', 'blocked-task']);
  assert.deepEqual(snapshot.counts, { doing: 1, todo: 1, review: 1, blocked: 1 });
  assert.equal(snapshot.tasks.find(({ slug }) => slug === 'active-task').progress, 'latest progress');
  assert.equal(snapshot.tasks.find(({ slug }) => slug === 'next-task').progress, undefined);

  const child = join(fixture, 'child');
  ensureLayout(layout(child));
  cmdAdd(layout(child), { slug: 'child-task', status: 'doing' });
  writeFileSync(layout(child).index, '# Tasks\n- [broken] malformed\n');
  const workspace = readProjection(cwd);
  assert.equal(workspace.kind, 'ready');
  assert.equal(workspace.root, fixture);
  assert.equal(workspace.projectChoices.find(({ name }) => name === 'child').counts, null);
  assert.equal(workspace.projectChoices.find(({ root }) => root === fixture).counts.doing, 1);
  const selectedChild = readProjection(cwd, child);
  assert.equal(selectedChild.kind, 'inconsistent');
  assert.equal(selectedChild.root, child);
  assert.equal(selectedChild.projectSelection, child);
  assert.equal(selectedChild.tasks, undefined);
  const missingSelection = readProjection(cwd, join(fixture, 'missing'));
  assert.equal(missingSelection.kind, 'ambiguous');
  assert.equal(missingSelection.selectionInvalid, true);
  assert.equal(missingSelection.projectSelection, null);
  assert.equal(missingSelection.root, undefined);

  writeFileSync(join(base, 'todo.md'), '# Queue\n- [todo] active-task\n');
  assert.equal(readProjection(cwd).kind, 'inconsistent');
  assert.equal(existsSync(join(base, 'context')), false);
} finally {
  rmSync(fixture, { recursive: true, force: true });
}

const workspaceFixture = mkdtempSync(join(tmpdir(), 'todo-ledger-workspace-'));
try {
  const child = join(workspaceFixture, 'child');
  ensureLayout(layout(workspaceFixture));
  ensureLayout(layout(child));
  cmdAdd(layout(workspaceFixture), { slug: 'workspace-task', status: 'doing' });
  cmdAdd(layout(child), { slug: 'child-review', status: 'review' });
  const projection = readProjection(workspaceFixture);
  assert.equal(projection.kind, 'ready');
  assert.equal(projection.root, workspaceFixture);
  assert.deepEqual(projection.projects.map(({ root }) => root), [workspaceFixture, child]);
  assert.equal(projection.projects.find(({ root }) => root === child).counts.review, 1);
  assert.equal(readProjection(workspaceFixture, child).root, child);
} finally {
  rmSync(workspaceFixture, { recursive: true, force: true });
}
console.log('projection: ok');
