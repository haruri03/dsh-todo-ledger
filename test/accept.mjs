import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { completeBody, createCompleteHandler } from '../lib/bridge.js';
import { cmdAdd, layout, readState } from '../lib/store.js';

const fixture = mkdtempSync(join(tmpdir(), 'todo-accept-'));
try {
  const base = join(fixture, '_todo');
  mkdirSync(join(base, 'tasks'), { recursive: true });
  mkdirSync(join(base, 'archived'), { recursive: true });
  writeFileSync(
    join(base, 'tasks.md'),
    '# Tasks\n\n- [review] **ship** — Ship it → [详情](tasks/ship.md)\n- [todo] **later** — Later work → [详情](tasks/later.md)\n',
  );
  writeFileSync(join(base, 'todo.md'), '# Queue\n\n- [review] ship\n- [todo] later\n');
  for (const [slug, status, files] of [
    ['ship', 'review', ['lib/ship.js']],
    ['later', 'todo', []],
  ]) {
    const front = [`---`, `slug: "${slug}"`, `status: "${status}"`];
    if (files.length > 0) front.push(`files: [${files.map((file) => JSON.stringify(file)).join(', ')}]`);
    front.push('---', '', '## Progress', '');
    writeFileSync(join(base, 'tasks', `${slug}.md`), front.join('\n'));
  }

  assert.deepEqual(completeBody(undefined, { slug: 'ship' }), { ok: false, kind: 'unbound' });
  assert.equal(completeBody(undefined, { cwd: fixture, slug: '../etc' }).kind, 'invalid');
  assert.equal(completeBody(undefined, { cwd: fixture, slug: 'nope' }).kind, 'missing');

  const refused = completeBody(undefined, { cwd: fixture, slug: 'later' });
  assert.equal(refused.ok, false);
  assert.equal(refused.kind, 'not-review');
  assert.equal(existsSync(join(base, 'tasks', 'later.md')), true);

  const sessions = { list: () => [{ id: 'session-1', header: { cwd: fixture } }] };
  assert.deepEqual(completeBody(sessions, { slug: 'ship' }), { ok: false, kind: 'unbound' });
  assert.equal(completeBody(sessions, { sessionId: 'unknown', slug: 'ship' }).kind, 'unbound');
  assert.equal(existsSync(join(base, 'tasks', 'ship.md')), true);

  const done = completeBody(sessions, { sessionId: 'session-1', slug: 'ship' });
  assert.equal(done.ok, true);
  assert.equal(done.kind, 'completed');
  assert.equal(existsSync(join(base, 'tasks', 'ship.md')), false);
  const archived = readFileSync(join(base, 'archived', 'ship.md'), 'utf8');
  assert.match(archived, /## Delivery record/);
  assert.match(archived, /Sign-off: accepted from the ledger panel at/);
  assert.ok(archived.includes('Evidence: [USER MANUAL ACTION]'));
  assert.match(archived, /`lib\/ship\.js`/);

  const queue = readFileSync(join(base, 'todo.md'), 'utf8');
  assert.equal(queue.includes('ship'), false);
  assert.equal(queue.includes('later'), true);

  const again = completeBody(undefined, { cwd: fixture, slug: 'ship' });
  assert.equal(again.ok, false);

  const calls = [];
  const handler = createCompleteHandler({});
  const response = () => {
    const record = { status: 0, body: '' };
    calls.push(record);
    return {
      writeHead(status) {
        record.status = status;
      },
      end(page) {
        record.body = page;
      },
    };
  };
  handler({ method: 'GET', url: '/todo-ledger/complete' }, response());
  assert.equal(calls[0].status, 400);
  assert.equal(JSON.parse(calls[0].body).kind, 'invalid');

  let handlers = {};
  const request = {
    method: 'GET',
    url: `/todo-ledger/complete?slug=later&cwd=${encodeURIComponent(fixture)}`,
    on(event, listener) {
      handlers[event] = listener;
      return request;
    },
  };
  handler(request, response());
  handlers.end();
  assert.equal(calls[1].status, 400);
  assert.equal(JSON.parse(calls[1].body).kind, 'not-review');

  handlers = {};
  const bad = {
    method: 'POST',
    url: '/todo-ledger/complete',
    on(event, listener) {
      handlers[event] = listener;
      return bad;
    },
  };
  handler(bad, response());
  handlers.data(Buffer.from('{not json'));
  handlers.end();
  assert.equal(calls[2].status, 400);
  assert.equal(JSON.parse(calls[2].body).kind, 'invalid');

  const L = layout(fixture);
  const mutate = createCompleteHandler({ sessions });
  function send(payload, method = 'POST', mime = 'application/json; charset=utf-8', query = '') {
    const req = Object.assign(new EventEmitter(), { method, headers: { 'content-type': mime }, url: `/todo-ledger/complete${query}` });
    const before = calls.length;
    mutate(req, response());
    req.emit('data', Buffer.from(JSON.stringify(payload)));
    req.emit('end');
    assert.equal(calls.length, before + 1);
    return JSON.parse(calls.at(-1).body);
  }

  cmdAdd(L, { slug: 'guard', status: 'review' });
  const change = { sessionId: 'session-1', taskSlug: 'guard', action: 'delete', confirmed: true, reason: 'Duplicate', expectedStatus: 'review' };
  const interrupted = Object.assign(new EventEmitter(), { method: 'POST', headers: { 'content-type': 'application/json' } });
  mutate(interrupted, response());
  interrupted.emit('data', Buffer.from(JSON.stringify(change)));
  interrupted.emit('error', new Error('aborted'));
  interrupted.emit('end');
  assert.ok(existsSync(join(L.tasks, 'guard.md')));
  assert.equal(send({ ...change, reason: 'x'.repeat(65536) }).ok, false);
  for (const patch of [
    { action: 'typo', slug: 'guard' }, { action: null }, { confirmed: 'true' }, { confirmed: false }, { confirmed: undefined },
    { reason: 'line\nbreak' }, { reason: 'ends\r' }, { reason: 'a\u2028b' }, { reason: 42 },
    { expectedStatus: undefined }, { expectedStatus: 'doing' }, { expectedStatus: 'archived' },
    { sessionId: '' }, { sessionId: 'unknown' }, { cwd: fixture }, { taskSlug: ['guard'] }, { taskSlug: '../guard' },
    { slug: 'guard' }, { slug: 'guard', taskSlug: undefined }, { slug: 'guard', action: undefined },
    { action: 'archive', confirmed: false },
  ]) assert.equal(send({ ...change, ...patch }).ok, false, JSON.stringify(patch));
  assert.equal(send(change, 'GET').ok, false);
  assert.equal(send(change, 'POST', 'text/plain').ok, false);
  assert.equal(send(change, 'POST', 'application/jsonp').ok, false);
  assert.equal(send({ ...change, taskSlug: undefined }, 'POST', 'application/json', '?taskSlug=guard').ok, false);
  assert.equal(send(change, 'POST', 'application/json', '?action=typo').ok, false);
  assert.equal(send({ ...change, taskSlug: 'ship' }).ok, false);
  assert.equal(readFileSync(join(L.archived, 'ship.md'), 'utf8'), archived);
  assert.ok(existsSync(join(L.tasks, 'guard.md')));
  writeFileSync(join(L.archived, 'guard.md'), archived);
  assert.equal(send(change).ok, false);
  assert.ok(existsSync(join(L.tasks, 'guard.md')));
  assert.equal(readFileSync(join(L.archived, 'guard.md'), 'utf8'), archived);

  for (const action of ['archive', 'delete']) {
    for (const [i, reason] of [undefined, '', '   '].entries()) {
      const taskSlug = `manual-${action}-${i}`;
      cmdAdd(L, { slug: taskSlug, status: 'review' });
      assert.equal(send({ ...change, action, taskSlug, reason }).ok, true);
      const record = action === 'archive' ? join(L.archived, `${taskSlug}.md`) : L.log;
      assert.ok(readFileSync(record, 'utf8').split('\n').some(line => line.includes('[USER MANUAL ACTION]') && line.includes(action === 'archive' ? 'dropped:' : taskSlug)));
    }
    for (const status of ['todo', 'doing', 'blocked', 'review']) {
      const slug = `${action}-${status}`;
      cmdAdd(L, { slug, status, files: ['lib/example.js'] });
      const payload = { ...change, action, taskSlug: slug, expectedStatus: status, reason: `Superseded ${slug}` };
      const result = send(payload);
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.kind, action === 'archive' ? 'archived' : 'deleted');
      assert.equal(send({ ...payload, action: 'delete' }).ok, false);
      assert.equal(existsSync(join(L.tasks, `${slug}.md`)), false);
      const { indexItems, queueRefs } = readState(L);
      assert.equal([...indexItems, ...queueRefs].some((item) => item.slug === slug), false);
      const record = join(L.archived, `${slug}.md`);
      if (action === 'archive') {
        const text = readFileSync(record, 'utf8');
        assert.ok(text.includes(`dropped: ${payload.reason}`));
        assert.match(text, /Sign-off: .*confirmed.*panel/i);
        assert.match(text, /Evidence: .*Superseded/);
        assert.match(text, /`lib\/example.js`/);
      } else {
        assert.equal(existsSync(record), false);
        assert.ok(readFileSync(L.log, 'utf8').includes(payload.reason));
      }
    }
  }
  console.log('accept, archive and delete: ok');
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
