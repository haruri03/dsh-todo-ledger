#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import plugin from '../lib/index.js';

const fixture = join(tmpdir(), 'dsh-todo-ledger-smoke');
rmSync(fixture, { recursive: true, force: true });
mkdirSync(fixture, { recursive: true });

const tools = new Map();
const routes = new Map();
let section;
let turnStopping;
const services = {
  workingDirectory: { get: () => fixture },
  sessions: { list: () => [], get: () => undefined },
  tools: { register: (definition) => tools.set(definition.name, definition) },
  systemPrompt: { section: (definition) => { section = definition; } },
  webServer: { register: (route) => { routes.set(route.path, route); return () => {}; } },
  on: (event, handler) => { if (event === 'agent/turn-stopping') turnStopping = handler; },
};
const ctx = new Proxy(services, {
  get(target, key) {
    if (typeof key === 'symbol' || key in target) return Reflect.get(target, key);
    throw new TypeError(`service ${String(key)} is not injected`);
  },
});

plugin.apply(ctx, {});
const fail = (message) => { throw new Error(message); };
const assert = (condition, message) => { if (!condition) fail(message); };

assert(section, 'no prompt section registered');
assert(typeof turnStopping === 'function', 'no turn-stopping auto-log registered');
assert(section.name === 'todo-ledger' && section.order === 180, 'prompt section name/order is wrong');
assert(routes.has('/todo-ledger/projection'), 'projection route was not registered');
assert(routes.has('/todo-ledger/complete'), 'complete route was not registered');
assert(routes.get('/todo-ledger/projection').kind === 'prefix', 'projection route must be a prefix route');
for (const name of ['todo_init','todo_list','todo_show','todo_add','todo_describe','todo_status','todo_complete','todo_archive','todo_remove','todo_note','todo_checkpoint','todo_doctor','todo_snapshot']) {
  assert(tools.has(name), `missing tool ${name}`);
  const t = tools.get(name);
  assert(typeof t.description === 'string' && t.description.length > 10, `${name} has no description`);
  assert(t.parameters?.type === 'object', `${name} parameters is not an object`);
  assert(t.output?.schema?.type === 'object', `${name} output.schema is not an object`);
  assert(typeof t.output?.render === 'function', `${name} has no render`);
  assert(typeof t.execute === 'function', `${name} has no execute`);
}

const exec = { agent: { session: {} } };
const run = async (name, args = {}) => tools.get(name).execute(args, exec);
const runWith = async (name, args, holder) => tools.get(name).execute(args, holder);
const sectionText = () => section.text({ agent: { session: {} } });

const before = sectionText();
assert(before.includes('No ledger found'), 'the uninitialized prompt section must state that no ledger exists');
assert(before.includes('todo_init'), 'the uninitialized prompt section must mention todo_init');
assert(before.includes('only on user request or confirmation'), 'missing-ledger initialization must remain opt-in');

await run('todo_init', {});
assert(existsSync(resolve(fixture, '.todo/tasks.md')), 'init did not create tasks.md');
assert(existsSync(resolve(fixture, '.todo/context/now.md')), 'init did not create context/now.md');

const intakeRules = [
  'For substantive work, reuse the current ledger overview or request todo_context overview.',
  'Inspect briefly to scope or match a task, then reuse it or register the requested outcome with todo_add before changing project state.',
  'Do not register every tool call or infer work from old checkpoints.',
  'Trivial Q&A and read-only checks need no task.',
  'Clarify unclear scope.',
  'Do not edit another session\'s or parent ledger without explicit user confirmation here; delegation is not consent.',
  'Never hand-edit ledger state',
  'On resume, read the current checkpoint and task details.',
  'Record material findings once with todo_note',
  'Use todo_complete for completed work, including “complete and archive”.',
  'Use todo_archive only to drop work with a reason.',
  'Both require evidence and verbatim owner signoff.',
  'An explicit owner instruction to close a named task counts as signoff; never ask twice or invent approval.',
];
const assertIntakeRules = (text) => {
  for (const rule of intakeRules) assert(text.includes(rule), `missing prompt rule: ${rule}`);
};
assertIntakeRules(sectionText());
const intakeFiles = ['.todo/todo.md', '.todo/tasks.md', '.todo/context/now.md', '.todo/context/log.md'];
const intakeBefore = intakeFiles.map((file) => readFileSync(resolve(fixture, file), 'utf8'));
await run('todo_list', {});
sectionText();
assert(intakeFiles.every((file, index) => readFileSync(resolve(fixture, file), 'utf8') === intakeBefore[index]), 'read-only inspection must not create inferred tasks or bookkeeping writes');

await run('todo_add', { slug: 'demo-task', title: 'Demo task', status: 'todo', files: ['src/a.ts'] });
const added = await run('todo_list', {});
assert(added.listing.includes('demo-task'), 'list does not show the new task');

await run('todo_status', { slug: 'demo-task', state: 'doing' });
await run('todo_note', { note: 'decided to write the store layer first', slug: 'demo-task' });
await run('todo_checkpoint', { summary: 'store layer done, wiring tools', next: 'verify prompt injection', files: ['dsh-todo-ledger/lib/store.js'], slug: 'demo-task' });

const now = readFileSync(resolve(fixture, '.todo/context/now.md'), 'utf8');
assert(now.includes('store layer done') && now.includes('verify prompt injection'), 'checkpoint did not write now.md');
const log = readFileSync(resolve(fixture, '.todo/context/log.md'), 'utf8');
assert(log.includes('todo_add') && log.includes('store layer first'), 'log has no entries');
let task = readFileSync(resolve(fixture, '.todo/tasks/demo-task.md'), 'utf8');
assert(task.includes('decided to write the store layer first'), 'note did not reach the task file');
const progressSection = task.split('## Progress')[1]?.split('## Blocker')[0] ?? '';
assert(progressSection.includes('decided to write the store layer first'), 'note did not land between `## Progress` and `## Blocker`');
assert(!progressSection.includes('(where it stands, with numbers)'), 'the placeholder line survived the first note');
const shown = await run('todo_show', { slug: 'demo-task' });
assert(shown.content.includes('decided to write the store layer first'), 'todo_show does not show the progress');

const { readContext } = await import('../lib/context-reader.js');
const lossless = (value) => {
  if (value === undefined) return false;
  if (Array.isArray(value)) return value.every(lossless);
  if (value && typeof value === 'object') return Object.keys(value).every((key) => lossless(value[key]));
  return true;
};
for (const request of [
  { action: 'overview' },
  { action: 'tasks' },
  { action: 'task', slug: 'demo-task' },
  { action: 'checkpoint' },
  { action: 'logs' },
]) {
  const envelope = readContext({ ...request, root: fixture });
  assert(envelope.status === 'ready', `todo_context ${request.action} did not return ready`);
  assert(lossless(envelope), `todo_context ${request.action} output is not lossless JSON (undefined value)`);
  assert(JSON.stringify(JSON.parse(JSON.stringify(envelope))) === JSON.stringify(envelope), `todo_context ${request.action} output does not survive a JSON round-trip`);
}
const firstLogId = readContext({ action: 'logs', root: fixture }).data.entries[0]?.id;
assert(firstLogId !== undefined, 'logs page has no entry to read');
const logEntryEnvelope = readContext({ action: 'log', id: firstLogId, root: fixture });
assert(logEntryEnvelope.status === 'ready' && lossless(logEntryEnvelope), 'todo_context log output is not lossless JSON');
const toolContext = await run('todo_context', { action: 'task', slug: 'demo-task' });
const contextProps = tools.get('todo_context').parameters.properties;
assert(contextProps.action.enum.includes('tasks') && contextProps.archive && contextProps.section && contextProps.maxBytes, 'missing host selectors');
assert(!('body' in toolContext.envelope.data), 'summary should not include task body');
const progressPage = await run('todo_context', { action: 'task', slug: 'demo-task', section: 'progress' });
assert(progressPage.envelope.data.body.includes('decided to write the store layer first'), 'section not available through host tool');
assert(toolContext.envelope.status === 'ready', 'todo_context tool did not return ready for action=task');
assert(lossless(toolContext.envelope), 'todo_context tool output is not lossless JSON (undefined value)');
const refEnvelope = readContext({ action: 'log', ref: firstLogId, root: fixture });
assert(refEnvelope.status === 'ready', 'action=log must accept the ref selector the tool schema advertises');
const refTool = await run('todo_context', { action: 'log', ref: firstLogId });
assert(refTool.envelope.status === 'ready' && lossless(refTool.envelope), 'todo_context ref selector output is not lossless JSON');

await run('todo_note', { note: 'store layer finished, tools wired', slug: 'demo-task' });
await run('todo_note', { note: 'last one: adding tests', slug: 'demo-task' });
const multiSnap = sectionText();
assert(multiSnap.includes('Doing (1): demo-task'), 'compact snapshot does not show the doing slug');
assert(!multiSnap.includes('last one: adding tests'), 'resident snapshot must not inject progress history');
assert(!multiSnap.includes('decided to write the store layer first'), 'resident snapshot must not inject earlier progress');
const multiDetailed = await run('todo_snapshot', {});
const doingBlock = multiDetailed.snapshot.split('In progress:')[1]?.split('Current context')[0] ?? '';
assert(/Progress: \d{4}-\d{2}-\d{2} last one: adding tests/.test(doingBlock), 'doing block does not show the latest progress line');
assert(!doingBlock.includes('decided to write the store layer first'), 'doing block still shows the first progress line');
assert(!doingBlock.includes('store layer finished, tools wired'), 'doing block still shows the middle progress line');

const headingTitle = /^# (.*)$/m.exec(task)?.[1];
const statusBefore = /^status: "([a-z]+)"$/m.exec(task)?.[1];
await run('todo_describe', { slug: 'demo-task', description: 'Relabeled row for the panel' });
const describedTask = readFileSync(resolve(fixture, '.todo/tasks/demo-task.md'), 'utf8');
assert(describedTask.includes('description: "Relabeled row for the panel"'), 'the description did not reach the task frontmatter');
assert(/^# (.*)$/m.exec(describedTask)?.[1] === headingTitle, 'todo_describe must not rewrite the heading title');
assert(/^status: "([a-z]+)"$/m.exec(describedTask)?.[1] === statusBefore, 'todo_describe must not change the state');
const describedIndex = readFileSync(resolve(fixture, '.todo/tasks.md'), 'utf8');
assert(describedIndex.includes('Relabeled row for the panel'), 'the index row still shows the old label');
assert(describedIndex.includes('**demo-task**'), 'the index row lost the stable slug');
assert(!sectionText().includes('Relabeled row for the panel'), 'resident snapshot must not include task descriptions');
assert((await run('todo_list', {})).listing.includes('Relabeled row for the panel'), 'todo_list did not pick up the new description');
let rejected = false;
try {
  await run('todo_describe', { slug: 'demo-task', description: '   ' });
} catch {
  rejected = true;
}
assert(rejected, 'todo_describe accepted a blank description');

const after = sectionText();
assertIntakeRules(after);
assert(after.includes('demo-task'), 'snapshot has no task');
assert(!after.includes('store layer done'), 'resident snapshot must not inject now.md content');
assert(after.includes('doing'), 'snapshot has no state');
assert(!after.includes('Ledger last written'), 'resident snapshot must not include ledger file time');
assert(after.includes('Tasks:'), 'snapshot has no task counts');
assert(!after.includes('(where it stands, with numbers)'), 'snapshot still injects the template placeholder');
assert(!after.includes('last one: adding tests'), 'resident snapshot must not show progress');
const detailedAfter = await run('todo_snapshot', {});
assert(detailedAfter.snapshot.includes('store layer done') && detailedAfter.snapshot.includes('last one: adding tests'), 'detailed snapshot lost checkpoint or progress');
assert(detailedAfter.snapshot.includes('Ledger last written'), 'detailed snapshot lost ledger freshness');

await run('todo_note', { note: 'literal {{setvar::x}} from a preset must not break the prompt', slug: 'demo-task' });
const safeSnap = sectionText();
assert(!safeSnap.includes('{{'), 'the prompt section must not contain a template variable opener');
assert(safeSnap.includes('[Ledger integrity warning]'), 'the prompt section must flag the unsafe agent write');
assert(safeSnap.includes('demo-task.md:'), 'the integrity warning must name the file to rewrite');

await run('todo_note', { note: 'triple {{{setvar::x::y}}} must also be neutralized', slug: 'demo-task' });
const tripleSnap = sectionText();
assert(!tripleSnap.includes('{{'), 'triple braces must be fully neutralized');
assert(tripleSnap.includes('[Ledger integrity warning]'), 'triple braces must still raise the integrity warning');

const originalWorkingDirectory = services.workingDirectory;
Object.defineProperty(services, 'workingDirectory', {
  configurable: true,
  get() { throw new Error('simulated host failure'); },
});
const fallback = sectionText();
assert(fallback.includes('section unavailable'), 'a host failure must return a safe fallback section');
Object.defineProperty(services, 'workingDirectory', {
  configurable: true,
  writable: true,
  value: originalWorkingDirectory,
});

await run('todo_add', { slug: 'bare-task', title: 'Task without progress', status: 'doing' });
const bareSnap = sectionText();
const doingLine = bareSnap.split(/\r?\n/).find((line) => line.startsWith('Doing (2):')) ?? '';
assert(doingLine.includes('demo-task') && doingLine.includes('bare-task'), 'compact snapshot does not list doing slugs');
const bareDetailed = await run('todo_snapshot', {});
const bareLine = bareDetailed.snapshot.split(/\r?\n/).find((l) => l.startsWith('- [doing] bare-task'));
assert(bareLine, 'snapshot has no bare-task');
const bareIndex = bareDetailed.snapshot.split(/\r?\n/).indexOf(bareLine);
const bareNext = bareDetailed.snapshot.split(/\r?\n/)[bareIndex + 1] ?? '';
assert(!bareNext.includes('Progress:'), 'a task without progress must not emit a `Progress:` line');

await run('todo_add', { slug: 'done-task', title: 'Completion sample', status: 'review' });
await run('todo_add', { slug: 'drop-task', title: 'Drop sample', status: 'blocked' });
const reviewSnap = sectionText();
assert(reviewSnap.includes('Review (1): done-task'), 'snapshot has no review reminder');
assert(reviewSnap.includes('done-task'), 'review reminder does not name the slug');
assert(reviewSnap.includes('Blocked (1): drop-task'), 'snapshot has no blocked summary');

const donePath = resolve(fixture, '.todo/tasks/done-task.md');
const old = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
writeFileSync(donePath, readFileSync(donePath, 'utf8').replace(/updated: ".*?"/, `updated: "${old}"`), 'utf8');
assert(!sectionText().includes('done-task(3d)'), 'resident snapshot must not include review age');
assert((await run('todo_snapshot', {})).snapshot.includes('done-task(3d)'), 'detailed snapshot does not show review age');

await run('todo_add', { slug: 'state-task', title: 'State machine test', status: 'doing' });
const moved = await run('todo_note', { slug: 'state-task', note: 'finished, awaiting sign-off', state: 'review' });
assert(moved.message.includes('state →'), 'note(state) did not report the state change');
const stateTask = readFileSync(resolve(fixture, '.todo/tasks/state-task.md'), 'utf8');
assert(stateTask.includes('status: "review"'), 'note(state) did not change the frontmatter status');
assert(stateTask.includes('finished, awaiting sign-off'), 'note(state) did not write progress');
const stateList = await run('todo_list', { status: 'review' });
assert(stateList.listing.includes('state-task'), 'note(state) did not sync the index');

const t0 = Date.now() - 70 * 60_000;
const staleSession = {
  id: 'stale-session',
  snapshotEvents: () => [
    { type: 'tool/call', data: { name: 'todo_add' }, time: t0 },
    ...Array.from({ length: 6 }, (_, i) => ({ type: 'tool/call', data: { name: 'edit' }, time: t0 + 1000 + i })),
  ],
};
const staleSnap = section.text({ agent: { session: staleSession } });
assert(staleSnap.includes('⚠ File changes are not recorded in the ledger yet'), 'no warning after explicit edits pile up');
assert(!staleSnap.includes('1h ago') && !staleSnap.includes('6 write-class'), 'resident snapshot must not vary with clock or counts');
const staleDetail = await runWith('todo_snapshot', {}, { agent: { session: staleSession } });
assert(staleDetail.snapshot.includes('last todo write'), 'detailed snapshot has no accounting staleness');
assert(staleDetail.snapshot.includes('1h ago'), 'detailed snapshot has no duration (expected 1h ago)');
assert(staleDetail.snapshot.includes('6 of them write-class'), 'detailed accounting write-class count is wrong');

const readOnlySession = {
  id: 'read-only-session',
  snapshotEvents: () => [
    { type: 'tool/call', data: { name: 'todo_note' }, time: t0 },
    ...Array.from({ length: 5 }, (_, i) => ({ type: 'tool/call', data: { name: 'pwsh' }, time: t0 + 1000 + i })),
    { type: 'tool/call', data: { name: 'read' }, time: t0 + 2000 },
  ],
};
const readOnlySnap = section.text({ agent: { session: readOnlySession } });
assert(!readOnlySnap.includes('File changes are not recorded'), 'generic shell and read calls must not trigger the edit warning');

const twoEditsSession = {
  id: 'two-edits-session',
  snapshotEvents: () => [
    { type: 'tool/call', data: { name: 'todo_note' }, time: t0 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 1000 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 2000 },
  ],
};
assert(!section.text({ agent: { session: twoEditsSession } }).includes('File changes are not recorded'), 'warning appeared before the threshold');
const threeEditsSession = {
  id: 'three-edits-session',
  snapshotEvents: () => [
    { type: 'tool/call', data: { name: 'todo_note' }, time: t0 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 1000 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 2000 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 3000 },
  ],
};
const threeSnap = section.text({ agent: { session: threeEditsSession } });
assert(threeSnap.includes('File changes are not recorded'), 'warning did not appear at the threshold');
assert(threeSnap === staleSnap, 'resident prompt changed as the edit count and clock advanced');

const turnSession = {
  id: 'turn-session',
  snapshotEvents: () => [
    { type: 'turn/start', data: { turn: 7 }, time: t0 },
    ...Array.from({ length: 6 }, (_, i) => ({ type: 'tool/call', data: { name: 'edit' }, time: t0 + 1000 + i })),
    { type: 'tool/call', data: { name: 'todo_note' }, time: t0 + 2000 },
  ],
};
turnStopping({ agent: { session: turnSession }, turn: 7 });
const logAfterTurn = readFileSync(resolve(fixture, '.todo/context/log.md'), 'utf8');
assert(logAfterTurn.includes('[turn 7]'), 'no auto-log at turn end');
assert(logAfterTurn.includes('7 write-class'), 'auto-log has no write-class count');
assert(logAfterTurn.includes('state unchanged'), 'a note-only turn must call out that the state machine did not move');

const statusSession = {
  id: 'status-session',
  snapshotEvents: () => [
    { type: 'turn/start', data: { turn: 10 }, time: t0 },
    ...Array.from({ length: 3 }, (_, i) => ({ type: 'tool/call', data: { name: 'edit' }, time: t0 + 1000 + i })),
    { type: 'tool/call', data: { name: 'todo_status' }, time: t0 + 2000 },
  ],
};
turnStopping({ agent: { session: statusSession }, turn: 10 });
const logAfterStatus = readFileSync(resolve(fixture, '.todo/context/log.md'), 'utf8');
assert(logAfterStatus.includes('[turn 10]') && logAfterStatus.includes('state advanced 1'), 'auto-log wording is wrong for a turn that advanced the state');

const quietSession = {
  id: 'quiet-session',
  snapshotEvents: () => [
    { type: 'turn/start', data: { turn: 9 }, time: t0 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 1000 },
    { type: 'tool/call', data: { name: 'edit' }, time: t0 + 2000 },
  ],
};
turnStopping({ agent: { session: quietSession }, turn: 9 });
const logAfterQuiet = readFileSync(resolve(fixture, '.todo/context/log.md'), 'utf8');
assert(!logAfterQuiet.includes('[turn 9]'), 'a quiet turn must not auto-log');

const shellSession = {
  id: 'shell-session',
  snapshotEvents: () => [
    { type: 'turn/start', data: { turn: 11 }, time: t0 },
    ...Array.from({ length: 5 }, (_, i) => ({ type: 'tool/call', data: { name: 'pwsh' }, time: t0 + 1000 + i })),
  ],
};
turnStopping({ agent: { session: shellSession }, turn: 11 });
const logAfterShell = readFileSync(resolve(fixture, '.todo/context/log.md'), 'utf8');
assert(!logAfterShell.includes('[turn 11]'), 'read-only shell work must not trigger an auto-log');

await run('todo_add', { slug: 'legacy-task', title: 'Legacy format sample', status: 'doing', files: ['src/b.ts'] });
const legacyPath = resolve(fixture, '.todo/tasks/legacy-task.md');
writeFileSync(
  legacyPath,
  readFileSync(legacyPath, 'utf8')
    .replace('## Goal', '## 目标')
    .replace('## Progress', '## 进度')
    .replace('## Blocker', '## 阻塞'),
  'utf8',
);
await run('todo_note', { note: 'legacy heading still receives notes', slug: 'legacy-task' });
const legacyText = readFileSync(legacyPath, 'utf8');
assert(legacyText.includes('legacy heading still receives notes'), 'a legacy-format task must still accept a progress note');
assert(legacyText.includes('## 进度'), 'a legacy task must keep its own heading when a note is appended');
assert(!sectionText().includes('legacy heading still receives notes'), 'legacy progress must stay out of the resident snapshot');
assert((await run('todo_snapshot', {})).snapshot.includes('legacy heading still receives notes'), 'legacy progress must reach the detailed snapshot');

const snapTool = await run('todo_snapshot', {});
assert(snapTool.snapshot.includes('demo-task') && snapTool.snapshot.includes('store layer done'), 'todo_snapshot content is wrong');
const doctorOk = await run('todo_doctor', {});
assert(doctorOk.ok === true, `doctor failed: ${doctorOk.errors.join('; ')}`);

let refused = false;
try { await run('todo_complete', { slug: 'done-task', evidence: 'tests pass' }); } catch { refused = true; }
assert(refused, 'a task closed without signoff');

await run('todo_complete', { slug: 'done-task', evidence: 'smoke pass', signoff: 'ok, ship it', files: ['todo/tasks/done-task.md'] });
assert(existsSync(resolve(fixture, '.todo/archived/done-task.md')), 'complete did not archive');
assert(!existsSync(resolve(fixture, '.todo/tasks/done-task.md')), 'complete did not remove the detail file');

await run('todo_archive', { slug: 'drop-task', evidence: 'not worth it', signoff: 'drop it', reason: 'low priority' });
assert(existsSync(resolve(fixture, '.todo/archived/drop-task.md')), 'archive did not archive');

await run('todo_add', { slug: 'scratch-task', title: 'Scratch entry' });
assert(existsSync(resolve(fixture, '.todo/tasks/scratch-task.md')), 'scratch task was not created');
const removed = await run('todo_remove', { slug: 'scratch-task', reason: 'created by mistake' });
assert(typeof removed.message === 'string' && removed.message.includes('created by mistake'), 'remove did not report the reason');
assert(!existsSync(resolve(fixture, '.todo/tasks/scratch-task.md')), 'remove did not delete the detail file');
assert(!readFileSync(resolve(fixture, '.todo/tasks.md'), 'utf8').includes('scratch-task'), 'remove left the index row behind');
assert(!readFileSync(resolve(fixture, '.todo/todo.md'), 'utf8').includes('scratch-task'), 'remove left the queue line behind');

let removeNeedsReason = false;
try { await run('todo_remove', { slug: 'demo-task' }); } catch { removeNeedsReason = true; }
assert(removeNeedsReason, 'remove accepted a call without reason');
assert(existsSync(resolve(fixture, '.todo/tasks/demo-task.md')), 'a refused remove must leave the task in place');

let removeUnknown = false;
try { await run('todo_remove', { slug: 'nosuch-task', reason: 'probe' }); } catch { removeUnknown = true; }
assert(removeUnknown, 'remove accepted an unknown slug');

await run('todo_remove', { slug: 'drop-task', reason: 'the archived record was a mistake too' });
assert(!existsSync(resolve(fixture, '.todo/archived/drop-task.md')), 'remove did not delete the archived record');
assert(readFileSync(resolve(fixture, '.todo/context/log.md'), 'utf8').includes('todo_remove drop-task'), 'remove was not written to the ledger log');

const finalDoctor = await run('todo_doctor', {});
assert(finalDoctor.ok === true, `final doctor failed: ${finalDoctor.errors.join('; ')}`);

const cli = process.env.TODO_CLI;
if (cli) {
  const cliList = execFileSync(process.execPath, [cli, 'list', '--root', fixture], { encoding: 'utf8' });
  assert(cliList.includes('demo-task'), 'the external todo CLI cannot see demo-task');
  const cliDoctor = execFileSync(process.execPath, [cli, 'doctor', '--root', fixture], { encoding: 'utf8' });
  assert(cliDoctor.includes('OK'), `the external todo CLI doctor is not OK: ${cliDoctor}`);
  console.log('✓ interop with the external todo CLI');
} else {
  console.log('· skipped external todo CLI interop (TODO_CLI is not set)');
}

rmSync(fixture, { recursive: true, force: true });
console.log(`✓ dsh-todo-ledger smoke passed: ${tools.size} tools, prompt section snapshot injection OK`);
