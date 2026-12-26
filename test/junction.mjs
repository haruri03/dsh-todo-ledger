import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cmdAdd, ensureLayout, layout, readTask, scanScope } from '../lib/store.js';
import { readProjection } from '../lib/projection.js';
import { completeBody } from '../lib/bridge.js';

test('Windows junctions: deduplicate cycles, pin panel writes and preserve ambiguity', { skip: process.platform !== 'win32' }, () => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'ledger-junction-')));
  const cwd = join(base, 'workspace');
  const project = join(base, 'project-one');
  const other = join(base, 'other');
  const alias = join(cwd, 'project-alias');
  try {
    mkdirSync(cwd);
    ensureLayout(layout(project));
    ensureLayout(layout(other));
    cmdAdd(layout(project), { slug: 'child-task', status: 'doing' });
    cmdAdd(layout(project), { slug: 'archive-task', status: 'doing' });
    cmdAdd(layout(project), { slug: 'keep-task', status: 'doing' });
    cmdAdd(layout(project), { slug: 'review-task', status: 'review' });
    symlinkSync(project, alias, 'junction');
    symlinkSync(cwd, join(project, 'back'), 'junction');
    symlinkSync(project, join(project, 'self'), 'junction');
    symlinkSync(base, join(cwd, 'parent'), 'junction');
    const selected = readProjection(cwd);
    assert.equal(selected.kind, 'ready');
    assert.equal(selected.root, project);
    assert.equal(selected.projects[0].name, 'project-alias');
    assert.equal(selected.projects[0].dir, '.todo');
    assert.equal(selected.projects[0].counts.doing, 3);
    assert.equal(completeBody(new Map([['s', { cwd }]]), { slug: 'review-task', sessionId: 's', expectedRoot: project }).kind, 'completed');
    assert.equal(completeBody(new Map([['s', { cwd }]]), { action: 'archive', confirmed: true, reason: 'test', taskSlug: 'archive-task', sessionId: 's', expectedRoot: project, expectedStatus: 'doing' }).kind, 'archived');
    assert.equal(completeBody(new Map([['s', { cwd }]]), { action: 'delete', confirmed: true, reason: 'test', taskSlug: 'child-task', sessionId: 's', expectedRoot: project, expectedStatus: 'doing' }).kind, 'deleted');
    symlinkSync(project, join(cwd, 'duplicate'), 'junction');
    assert.equal(scanScope(cwd).candidates.length, 1);
    assert.equal(scanScope(cwd).incomplete, false);
    symlinkSync(other, join(cwd, 'second-project'), 'junction');
    const choices = readProjection(cwd);
    assert.equal(choices.kind, 'ambiguous');
    assert.deepEqual(choices.projects.map(({ name }) => name).sort(), ['duplicate', 'second-project']);
    assert.equal(scanScope(cwd).candidates.length, 2);
    unlinkSync(join(cwd, 'duplicate'));
    assert.equal(completeBody(undefined, { cwd, slug: 'alpha', expectedRoot: project }).kind, 'missing');
    unlinkSync(alias);
    symlinkSync(other, alias, 'junction');
    assert.equal(completeBody(new Map([['s', { cwd }]]), { action: 'delete', confirmed: true, reason: 'test', taskSlug: 'keep-task', sessionId: 's', expectedRoot: project, expectedStatus: 'doing' }).kind, 'stale');
    assert.equal(readTask(layout(project), 'keep-task').meta.status, 'doing');
    symlinkSync(join(base, 'missing'), join(cwd, 'broken'), 'junction');
    assert.equal(scanScope(cwd).incomplete, true);
    assert.equal(scanScope(cwd).root, undefined);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
