import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(root, '../client.js'), 'utf8');
const slotEntries = [];
const tabTypes = [];
const registeredDictionaries = new Map();
const listeners = new Set();
let activeLocale = 'en';
let moduleDefinition;
let fetchCalls = 0;
let intervalCalls = 0;
const mutations = [];
let mutationOk = true;

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children };
  },
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}];
  },
  useEffect(effect) {
    return effect();
  },
  useCallback(callback) {
    return callback;
  },
  useMemo(factory) {
    return factory();
  },
  useRef(initial) {
    return { current: initial };
  },
};

const locale = {
  register(namespace, id, dictionary) {
    const key = `${namespace}:${id}`;
    registeredDictionaries.set(key, dictionary);
    return () => registeredDictionaries.delete(key);
  },
  bind(namespace) {
    return (key) => registeredDictionaries.get(`${namespace}:${activeLocale}`)?.[key] ?? key;
  },
  getSnapshot() {
    return { active: activeLocale, revision: 0 };
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const services = {
  locale,
  sidebarRightTabs: {
    register(definition) {
      tabTypes.push(definition);
      return () => {};
    },
  },
};

const saved = new Map();
const browserEvents = new Map();
const storage = {
  getItem(key) {
    return saved.get(key) ?? null;
  },
  setItem(key, value) {
    saved.set(key, value);
  },
};

runInNewContext(source, {
  window: {
    __ModuleLoader__: {
      load(definition) {
        moduleDefinition = definition;
      },
    },
    localStorage: storage,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(name, callback) {
      const entries = browserEvents.get(name) ?? new Set();
      entries.add(callback);
      browserEvents.set(name, entries);
    },
    removeEventListener(name, callback) {
      browserEvents.get(name)?.delete(callback);
    },
  },
  document: { documentElement: { lang: 'en' }, visibilityState: 'visible' },
  fetch: async (url, options) => {
    if (url.startsWith('/todo-ledger/complete')) {
      mutations.push({ url, options });
      return { ok: true, json: async () => ({ ok: mutationOk, message: 'status changed' }) };
    }
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        kind: 'bound',
        root: '/repo',
        counts: { doing: 1, todo: 2, review: 1, blocked: 1 },
        tasks: [
          { slug: 'alpha', description: 'Alpha', status: 'doing', progress: 'Latest progress note' },
          { slug: 'beta', description: 'Beta', status: 'todo' },
          { slug: 'gamma', description: 'Gamma', status: 'todo' },
          { slug: 'delta', description: 'Delta', status: 'review' },
          { slug: 'epsilon', description: 'Epsilon', status: 'blocked' },
        ],
      }),
    };
  },
  setInterval: () => {
    intervalCalls += 1;
    return intervalCalls;
  },
  clearInterval() {},
  AbortController,
  URLSearchParams,
});

assert.ok(moduleDefinition, 'client module did not register');
const plugin = moduleDefinition.factory((name) => {
  assert.equal(name, 'react');
  return React;
});

plugin.apply({
  inject(_names, callback) {
    return callback({
      get(name) {
        return services[name];
      },
      effect(effect) {
        return effect();
      },
    });
  },
  slots: {
    inject(_name, callback) {
      return callback();
    },
    register(options, component) {
      slotEntries.push({ options, component });
      return () => {};
    },
  },
});

const composerEntry = slotEntries.find((entry) => entry.options.name === 'conversation.composer.dock');
const overlayEntry = slotEntries.find((entry) => entry.options.name === 'shell.overlay');
const sidebarEntry = slotEntries.find((entry) => entry.options.name === 'sidebar.right.pane.tab');

assert.ok(sidebarEntry, 'existing sidebar panel registration was removed');
sidebarEntry.component({ sessionId: 'session-test' });
sidebarEntry.component({ sessionId: 'session-test' });
assert.equal(fetchCalls, 1, 'panels for the same session duplicated the initial ledger request');
assert.equal(intervalCalls, 1, 'panels for the same session duplicated the polling timer');
sidebarEntry.component({ sessionId: 'session-other' });
assert.equal(fetchCalls, 2, 'different sessions did not receive isolated ledger requests');
assert.equal(intervalCalls, 2, 'different sessions did not receive isolated polling timers');
const beforeUnselected = fetchCalls;
const unselectedPanel = sidebarEntry.component({});
assert.equal(fetchCalls, beforeUnselected, 'a panel without a session must not request an arbitrary directory');
assert.match(JSON.stringify(unselectedPanel), /Select a conversation/);
assert.equal(sidebarEntry.options.inject, undefined, 'the panel must read the slot-provided sessionId instead of freezing an injected copy');
await new Promise((resolve) => setTimeout(resolve, 0));
const wakeListeners = [...(browserEvents.get('focus') ?? [])];
assert.ok(wakeListeners.length > 0, 'no focus listener re-reads the ledger after the window comes back');
const beforeWake = fetchCalls;
for (const listener of wakeListeners) listener();
assert.ok(fetchCalls > beforeWake, 'returning focus did not re-read the ledger for the session now in front');
const tabType = tabTypes.find((definition) => definition.id === 'dsh-todo-ledger:ledger');
assert.ok(tabType, 'existing sidebar tab type was removed');
assert.equal(typeof tabType.icon, 'function', 'sidebar tab type registered no icon, so the tab and its launcher entry fall back to a generic glyph');
assert.ok(tabType.icon(), 'sidebar tab icon function produced nothing');
assert.ok(registeredDictionaries.has('todo-ledger-panel:en'), 'English host-locale dictionary was not registered');
assert.ok(registeredDictionaries.has('todo-ledger-panel:zh'), 'Chinese host-locale dictionary was not registered');
assert.ok(composerEntry, 'composer dock launcher was not registered');
assert.ok(overlayEntry, 'root floating overlay was not registered');

const launcher = composerEntry.component({ sessionId: 'session-test' });
const visit = (node, predicate) => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = visit(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  if (typeof node.type === 'function' && node.type.name === 'BookIcon') return visit(node.type(node.props), predicate);
  return visit(node.children, predicate);
};

const launchButton = visit(launcher, (node) => node.props?.['data-todo-ledger-launcher'] === '');
assert.ok(launchButton, 'composer launcher button was not rendered');
assert.equal(launchButton.props.type, 'button');
assert.ok(launchButton.props['aria-label'], 'composer launcher has no accessible name');
assert.ok(visit(launcher, (node) => node.type === 'svg'), 'launcher does not render the shared book icon');
assert.equal(overlayEntry.component(), null, 'floating panel should start closed');
launchButton.props.onClick();
let overlay = overlayEntry.component();
assert.ok(overlay, 'launcher did not open the floating panel');
assert.equal(overlay.props.style.pointerEvents, 'none', 'overlay background blocks the page');
const section = visit(overlay, (node) => node.type === 'section');
assert.equal(section.props.style.pointerEvents, 'auto');
assert.match(section.props.style.background, /--dsw-alias-bg-layer-1/, 'the floating surface must use the same raised-layer token as host cards');
assert.match(section.props.style.border, /--dsw-alias-border-l2/, 'window chrome must use the host secondary border token');
assert.equal(section.props.style.borderRadius, 14, 'the window corner radius must match the host floating-panel look');
assert.match(section.props.style.boxShadow, /0 12px 40px[\s\S]*0 2px 8px/, 'the window needs the host two-layer floating shadow');
assert.match(section.props.style.color, /--dsw-alias-label-primary/, 'floating title and close control must contrast with the surface');
assert.match(source, /doing: '#3b82f6'/, 'the in-progress tone keeps the previous blue');
assert.match(source, /todo: '#94a3b8'/, 'the to-do tone keeps the previous slate');
assert.match(source, /review: '#a855f7'/, 'the review tone keeps the previous violet');
assert.match(source, /blocked: '#ef4444'/, 'the blocked tone keeps the previous red');
assert.match(source, /accept: 'var\(--dsw-alias-state-success-primary\)'/, 'the accept action must use the success state token');
assert.match(source, /item: \{[^}]*background: 'var\(--dsw-alias-bg-layer-2\)'/, 'task rows must sit on the host nested surface token');
assert.match(source, /chip: \{[^}]*border: '1px solid var\(--dsw-alias-border-l1\)'/, 'count chips must use the host subtle border token');
assert.match(source, /sectionTitle: \{[^}]*color: 'var\(--dsw-alias-label-secondary\)'/, 'section titles must use the host secondary label token');
assert.equal(launchButton.props.style.background, 'transparent', 'composer launcher must sit flat in the dock, not as a filled chip');
assert.equal(launchButton.props.style.border, 0, 'composer launcher must not draw a border around itself');
assert.equal(launchButton.props.style.color, 'var(--dsw-alias-label-secondary)', 'idle launcher must use the dock secondary label colour');
assert.equal(launchButton.props.style.opacity, 0.8, 'idle launcher must sit at the dock text opacity so it does not out-shine its neighbours');
assert.equal(launchButton.props.style.fontSize, '13px', 'composer launcher must match the dock item font size');
assert.ok(launchButton.props.onMouseEnter && launchButton.props.onMouseLeave, 'composer launcher has no hover highlight');
const panel = visit(overlay, (node) => node.type?.name === 'Panel');
assert.equal(panel.props.sessionId, 'session-test', 'floating panel lost the exact launching session');
composerEntry.component({ sessionId: 'session-moved' });
assert.equal(visit(overlayEntry.component(), (node) => node.type?.name === 'Panel').props.sessionId, 'session-moved', 'the open floating window must follow the session now in front instead of the session that launched it');
const scrollRegions = source.match(/overflowY: 'auto'/g) ?? [];
assert.equal(scrollRegions.length, 1, 'exactly one region may scroll, otherwise the counts row and refresh bar scroll away with a long task list');
assert.match(source, /overflowY: 'auto'[^}]*overscrollBehavior: 'contain'/, 'scrolling the task list must not chain into the page behind the window');
assert.match(source, /body: \{[^}]*flex: '1 1 auto'[^}]*overflowY: 'auto'/, 'the task list must absorb the leftover window height');
assert.equal((source.match(/overflow: 'auto'/g) ?? []).length, 0, 'the window frame and its wrapper must not scroll; only the task list does');
assert.equal(visit(overlay, (node) => node.type === 'section').props.style.overflow, 'hidden', 'the window frame itself must clip, not scroll');
assert.match(source, /'data-todo-ledger-chip': status,[\s\S]{0,400}?onClick: \(\) => jumpToSection\(status\)/, 'the status badge must be a clickable jump control');
assert.match(source, /jumpToSection = \(status\) =>/, 'no jump handler exists for the status badges');
assert.match(source, /scrollTop \+= header\.getBoundingClientRect\(\)\.top - scroller\.getBoundingClientRect\(\)\.top/, 'the jump must align the section header with the top of the list without scrolling the page');
assert.match(source, /runFrame\(scroll\)/, 'the jump must wait for a collapsed section to re-expand before measuring');
assert.match(source, /'data-todo-ledger-section-header': status,[\s\S]{0,500}?aria-expanded/, 'each section header needs an expanded state for screen readers');
assert.match(source, /'data-todo-ledger-section-header': status,[\s\S]{0,600}?onClick: \(\) => onToggle\(status\)/, 'section headers are not collapsible');
assert.match(source, /collapsed === true\s*\?\s*null\s*:\s*h\(\s*'ul'/, 'a collapsed section must drop its task list');
const handle = visit(overlay, (node) => node.props?.role === 'button');
assert.ok(handle?.props.onPointerDown && handle.props.onKeyDown, 'drag handle is not mouse and keyboard operable');
handle.props.onPointerDown({ button: 0, pointerId: 7, clientX: 100, clientY: 100, preventDefault() {} });
for (const listener of browserEvents.get('pointermove') ?? []) listener({ pointerId: 7, clientX: 4000, clientY: -4000 });
for (const listener of browserEvents.get('pointerup') ?? []) listener({ pointerId: 7 });
const layoutKey = 'dsh-todo-ledger:floating-layout';
const dragged = JSON.parse(saved.get(layoutKey));
assert.equal(dragged.x, 908, 'dragged x coordinate was not clamped to the viewport');
assert.equal(dragged.y, 12, 'dragged y coordinate was not clamped to the viewport');
assert.deepEqual(Object.keys(dragged).sort(), ['height', 'width', 'x', 'y'], 'storage must persist the whole window box');
assert.equal(dragged.width, 360, 'dragging must not change the window width');
overlay = overlayEntry.component();
assert.equal(visit(overlay, (node) => node.type === 'section').props.style.left, 908, 'stored position was not restored');
const resizeHandle = visit(overlay, (node) => node.props?.['data-todo-ledger-resize'] === '');
assert.ok(resizeHandle, 'floating window has no resize grip');
assert.equal(resizeHandle.props.style.cursor, 'nwse-resize', 'resize grip must show the corner resize cursor');
assert.ok(resizeHandle.props['aria-label'], 'resize grip has no accessible name');
resizeHandle.props.onPointerDown({ button: 0, pointerId: 9, clientX: 0, clientY: 0, preventDefault() {} });
for (const listener of browserEvents.get('pointermove') ?? []) listener({ pointerId: 9, clientX: 400, clientY: 120 });
for (const listener of browserEvents.get('pointerup') ?? []) listener({ pointerId: 9 });
const resized = JSON.parse(saved.get(layoutKey));
assert.equal(resized.width, 760, 'resize grip did not grow the window width');
assert.equal(resized.height, 540, 'resize grip did not grow the window height');
assert.equal(resized.x, 508, 'growing past the right edge must pull the window back inside the viewport');
overlay = overlayEntry.component();
const resizedSection = visit(overlay, (node) => node.type === 'section').props.style;
assert.equal(resizedSection.width, 760, 'stored width was not restored');
assert.equal(resizedSection.height, 540, 'stored height was not restored');
assert.equal(resizedSection.left, 508, 'resized position was not restored');
const staleClose = visit(overlay, (node) => node.props?.title === 'Close')?.props.onClick;
assert.ok(staleClose, 'floating panel close control is missing');
const fetchedBeforeLauncher = fetchCalls;
const otherLauncher = composerEntry.component({ sessionId: 'session-other' });
visit(otherLauncher, (node) => node.props?.['data-todo-ledger-launcher'] === '').props.onClick();
staleClose();
assert.equal(visit(overlayEntry.component(), (node) => node.type?.name === 'Panel').props.sessionId, 'session-other', 'stale close dismissed the newly targeted session');
assert.equal(fetchCalls, fetchedBeforeLauncher, 'launcher should not make a request until the panel renders');

const originalUseState = React.useState;
React.useState = (initial) => initial?.phase
  ? [{ phase: 'ready', data: { kind: 'ready', root: '/previous-session-private', tasks: [] } }, () => {}]
  : originalUseState(initial);
assert.equal(JSON.stringify(sidebarEntry.component({ sessionId: 'session-switched' })).includes('/previous-session-private'), false, 'switching sessions must not render state retained from the previous resource');
React.useState = originalUseState;

const english = registeredDictionaries.get('todo-ledger-panel:en');
const chinese = registeredDictionaries.get('todo-ledger-panel:zh');
assert.match(source, /chooseProject: 'Choose a project'/);
assert.match(source, /switchProject: 'Switch project'/);
assert.match(source, /'data-todo-ledger-project-switch': ''/);
assert.match(source, /task\.progress\s*\?/);
assert.match(source, /translate\('currentProgress'\)/);
assert.match(source, /resizeByKeyboard/);
assert.match(source, /aria-expanded': expanded/);
assert.match(english.empty, /No active tasks/);
assert.match(chinese.empty, /没有已登记的未完成任务/);
assert.match(english.unbound, /session directory is not available/);
assert.match(chinese.unbound, /会话目录尚不可用/);
activeLocale = 'zh';
assert.match(JSON.stringify(sidebarEntry.component({})), /选择一个会话/);

activeLocale = 'en';
await new Promise((resolve) => setTimeout(resolve, 0));
const actionsFor = (status, sessionId = 'session-test') => {
  const tree = sidebarEntry.component({ sessionId });
  const group = visit(tree, (node) => node.props.status === status);
  const actions = visit(group.type(group.props), (node) => node.type?.name === 'TaskActions');
  assert.ok(actions, `missing task controls for ${status}`);
  return actions;
};
const button = (tree, label) => visit(tree, (node) => node.type === 'button' && node.children.includes(label))?.props;
for (const status of ['review', 'doing', 'todo', 'blocked']) {
  const row = actionsFor(status);
  const tree = row.type(row.props);
  assert.ok(button(tree, 'Archive') && button(tree, 'Delete'));
  assert.equal(Boolean(button(tree, 'Accept')), status === 'review');
}
const row = actionsFor('doing');
assert.notEqual(row.props.key, actionsFor('doing', 'session-other').props.key);
const slots = [];
const renderActions = () => {
  let index = 0;
  React.useState = (initial) => {
    const i = index++;
    if (!(i in slots)) slots[i] = initial;
    return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
  };
  try { return row.type(row.props); } finally { React.useState = originalUseState; }
};
const reason = () => visit(renderActions(), (node) => node.type === 'input').props;
button(renderActions(), 'Delete').onClick();
assert.match(JSON.stringify(renderActions()), /cannot be undone/i);
reason().onChange({ target: { value: '   ' } });
assert.ok(!reason().required);
assert.ok(!button(renderActions(), 'Confirm delete').disabled);
button(renderActions(), 'Cancel').onClick();
assert.equal(mutations.length, 0);
for (const action of ['archive', 'delete']) {
  const label = action === 'archive' ? 'Archive' : 'Delete';
  button(renderActions(), label).onClick();
  assert.equal(reason().value, '');
  assert.ok(!button(renderActions(), `Confirm ${action}`).disabled);
  reason().onChange({ target: { value: '  duplicate  ' } });
  const before = fetchCalls;
  const submission = button(renderActions(), `Confirm ${action}`).onClick();
  assert.ok(reason().disabled);
  await submission;
  const { url, options } = mutations.at(-1);
  assert.equal(url, '/todo-ledger/complete');
  assert.equal(options.method, 'POST');
  assert.deepEqual(JSON.parse(options.body), { action, reason: 'duplicate', confirmed: true, expectedRoot: '/repo', expectedStatus: 'doing', sessionId: 'session-test', taskSlug: 'alpha' });
  assert.ok(fetchCalls > before);
  assert.ok(button(renderActions(), label));
}
mutationOk = false;
activeLocale = 'zh';
button(renderActions(), '删除').onClick();
assert.match(JSON.stringify(renderActions()), /无法撤销/);
reason().onChange({ target: { value: '重复' } });
await button(renderActions(), '确认删除').onClick();
assert.match(JSON.stringify(renderActions()), /删除失败/);
assert.equal(reason().value, '重复');
button(renderActions(), '取消').onClick();
assert.ok(button(renderActions(), '归档'));
mutationOk = true;
activeLocale = 'en';
const review = actionsFor('review');
await button(review.type(review.props), 'Accept').onClick();
assert.equal(mutations.at(-1).url, '/todo-ledger/complete?slug=delta&expectedRoot=%2Frepo&sessionId=session-test');
composerEntry.component({});
assert.ok(!visit(overlayEntry.component(), (node) => node.type?.name === 'Panel')?.props.sessionId);

console.log('✓ floating panel Client slot, locale and interaction contract passed');
