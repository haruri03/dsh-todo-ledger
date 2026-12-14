import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readContext } from '../lib/context-reader.js';
import { layout, cmdAdd, cmdComplete, cmdArchive, appendTaskProgress } from '../lib/store.js';

const root = mkdtempSync(join(tmpdir(), 'ledger-pages-'));
const L = layout(root);
const get = (action, args = {}) => readContext({ root, action, ...args });
const cli = (...args) => execFileSync(process.execPath, [fileURLToPath(new URL('../bin/todo-context.mjs', import.meta.url)), '--root', root, ...args], { encoding: 'utf8' });
try {
  for (const slug of ['first', 'second', 'third', 'fourth']) cmdAdd(L, { slug, title: slug, language: 'zh' });
  const long = '隐私🌳'.repeat(100);
  appendTaskProgress(L, 'first', long);
  const proof = { evidence: 'passed', signoff: 'close first' };
  cmdComplete(L, { slug: 'first', ...proof });
  cmdArchive(L, { slug: 'second', reason: 'obsolete', evidence: 'duplicate', signoff: 'drop second' });
  const before = readFileSync(L.log, 'utf8');
  assert.equal(get('overview').data.archived, 2);
  assert.equal(get('overview').data.log.latest, undefined);
  for (const archive of [true, false]) {
    const page = get('tasks', { archive, limit: 1 });
    assert.equal(page.data.total, 2);
    assert.equal(page.data.tasks.length, 1);
    const cursor = page.cursor;
    assert.ok(cursor);
    const last = get('tasks', { archive, cursor });
    assert.notEqual(page.data.tasks[0].slug, last.data.tasks[0].slug);
    assert.equal(last.cursor, undefined);
    assert.equal(get('tasks', { archive: !archive, cursor }).status, 'invalid');
    assert.equal(get('logs', { cursor }).status, 'invalid');
    const summary = get('task', { slug: page.data.tasks[0].slug, archive });
    assert.equal(summary.data.body, undefined);
    assert.ok(summary.data.sections.includes('进度'));
  }
  const spec = { slug: 'first', archive: true };
  assert.equal(get('task', spec).data.outcome, 'completed');
  assert.equal(get('task', { ...spec, slug: 'second' }).data.outcome, 'dropped');
  assert.match(get('task', { ...spec, section: 'delivery' }).data.body, /passed/);
  assert.equal(get('task', { ...spec, section: 'nowhere' }).status, 'absent');
  assert.equal(get('tasks', { archive: true, status: 'todo' }).status, 'invalid');
  assert.equal(get('task', { ...spec, slug: '../tasks/third' }).status, 'invalid');
  assert.equal(get('tasks', { cursor: 'bad' }).status, 'invalid');
  let body = '', cursor;
  do {
    const chunk = get('task', { ...spec, section: 'progress', maxBytes: 200, cursor });
    assert.ok(Buffer.byteLength(chunk.data.body) <= 200);
    body += chunk.data.body;
    cursor = chunk.cursor;
    if (cursor) assert.equal(get('task', { ...spec, section: 'goal', cursor }).status, 'invalid');
    assert.ok(body.length < 3000);
  } while (cursor);
  assert.equal(body, get('task', { ...spec, section: '进度' }).data.body);
  assert.ok(body.includes(long));
  assert.equal(get('task', { ...spec, section: 'full' }).data.body, readFileSync(join(L.archived, 'first.md'), 'utf8'));
  assert.equal(JSON.parse(cli('--archive', '--action', 'tasks', '--json')).data.total, 2);
  assert.match(cli('--action', 'task', '--slug', 'first', '--section', 'delivery', '--archive'), /passed/);
  assert.equal(readFileSync(L.log, 'utf8'), before);
  const stale = get('tasks', { limit: 1 }).cursor;
  cmdAdd(L, { slug: 'fifth' });
  assert.equal(get('tasks', { cursor: stale }).status, 'invalid');
  writeFileSync(join(L.archived, 'legacy.md'), '# Legacy\n');
  assert.equal(get('task', { archive: true, slug: 'legacy' }).data.outcome, 'unknown');
} finally {
  rmSync(root, { recursive: true, force: true });
}
