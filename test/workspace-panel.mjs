import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(root, '../client.js'), 'utf8');

let moduleDefinition;
let rendering = false;
let currentFiber = null;
let hookIndex = 0;

const changed = (previous, next) => !previous || !next || previous.length !== next.length || previous.some((value, index) => !Object.is(value, next[index]));

function current() {
  if (!currentFiber) throw new Error('hook outside render');
  return currentFiber;
}

function setHook(fiber, index, value) {
  fiber.hooks[index] = value;
  if (!fiber.root) return;
  fiber.root.dirty = true;
  if (!rendering) flush(fiber.root);
}

function makeRoot(component, props) {
  const rootFiber = { component, props, hooks: [], pendingEffects: [], dirty: false, focusCalls: 0 };
  rootFiber.root = rootFiber;
  return rootFiber;
}

function flush(rootFiber) {
  if (rendering) {
    rootFiber.dirty = true;
    return;
  }
  rendering = true;
  try {
    let guard = 0;
    do {
      rootFiber.dirty = false;
      renderRoot(rootFiber);
    } while (rootFiber.dirty && guard++ < 30);
  } finally {
    rendering = false;
  }
}

function renderRoot(rootFiber) {
  hookIndex = 0;
  currentFiber = rootFiber;
  rootFiber.pendingEffects = [];
  let result;
  try {
    result = rootFiber.component(rootFiber.props);
  } finally {
    currentFiber = null;
  }
  rootFiber.tree = expand(result, rootFiber);
  const effects = rootFiber.pendingEffects;
  rootFiber.pendingEffects = [];
  for (const entry of effects) {
    const previous = entry.previous;
    if (typeof previous?.cleanup === 'function') previous.cleanup();
    const cleanup = entry.effect();
    rootFiber.hooks[entry.index] = { deps: rootFiber.hooks[entry.index]?.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined };
  }
}

function mockElement(node, rootFiber) {
  return {
    node,
    focus() {
      rootFiber.focusCalls += 1;
      rootFiber.lastFocused = node;
    },
    getBoundingClientRect() {
      return { top: 0 };
    },
    scrollTop: 0,
  };
}

function expand(node, rootFiber) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map((child) => expand(child, rootFiber));
  if (typeof node === 'object' && typeof node.type === 'function') {
    const previousFiber = currentFiber;
    const previousIndex = hookIndex;
    const fiber = { hooks: [], pendingEffects: [], root: rootFiber, temporary: true };
    currentFiber = fiber;
    hookIndex = 0;
    let output;
    try {
      output = node.type(node.props ?? {});
    } finally {
      currentFiber = previousFiber;
      hookIndex = previousIndex;
    }
    return expand(output, rootFiber);
  }
  const tree = { type: node.type, props: node.props ?? {}, children: expand(node.children, rootFiber) };
  if (tree.props.ref) tree.props.ref.current = mockElement(tree, rootFiber);
  return tree;
}

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children };
  },
  useState(initial) {
    const fiber = current();
    const index = hookIndex++;
    if (!(index in fiber.hooks)) fiber.hooks[index] = typeof initial === 'function' ? initial() : initial;
    const setter = (next) => {
      const value = typeof next === 'function' ? next(fiber.hooks[index]) : next;
      if (Object.is(value, fiber.hooks[index])) return;
      setHook(fiber, index, value);
    };
    return [fiber.hooks[index], setter];
  },
  useEffect(effect, deps) {
    const fiber = current();
    const index = hookIndex++;
    const previous = fiber.hooks[index];
    if (!previous || changed(previous.deps, deps)) fiber.pendingEffects.push({ index, effect, previous });
    fiber.hooks[index] = { deps, cleanup: previous?.cleanup };
  },
  useMemo(factory, deps) {
    const fiber = current();
    const index = hookIndex++;
    const previous = fiber.hooks[index];
    if (!previous || changed(previous.deps, deps)) fiber.hooks[index] = { value: factory(), deps };
    return fiber.hooks[index].value;
  },
  useCallback(callback, deps) {
    const fiber = current();
    const index = hookIndex++;
    const previous = fiber.hooks[index];
    if (!previous || changed(previous.deps, deps)) fiber.hooks[index] = { value: callback, deps };
    return fiber.hooks[index].value;
  },
  useRef(initial) {
    const fiber = current();
    const index = hookIndex++;
    if (!(index in fiber.hooks)) fiber.hooks[index] = { current: initial };
    return fiber.hooks[index];
  },
};

const workspace = '/workspace';
const child = '/workspace/child';
const empty = '/workspace/empty';
const gone = '/workspace/gone';
const second = '/workspace-two';
const secondChild = '/workspace-two/ledger';
const ambiguousCwd = '/workspace-three';
const ambiguousFirst = '/workspace-three/first';
const ambiguousSecond = '/workspace-three/second';
const incompleteCwd = '/workspace-four';
const only = '/workspace-four/only';
const recoveryCwd = '/workspace-five';
const broken = '/workspace-five/broken';
const failed = '/workspace-five/failed';
const healthy = '/workspace-five/healthy';
const requests = [];
let holdChild = false;
let heldChild = [];

function ready(rootPath, cwd, projects, tasks) {
  const counts = { doing: 0, todo: 0, review: 0, blocked: 0 };
  for (const task of tasks) counts[task.status] += 1;
  const projectChoices = projects ?? [];
  return {
    kind: 'ready',
    cwd,
    root: rootPath,
    dir: '_todo',
    projectSelection: rootPath,
    projects: projectChoices,
    projectChoices,
    incomplete: false,
    tasks,
    counts,
  };
}

const projects = [
  { root: workspace, path: workspace, name: 'workspace', counts: { doing: 1, todo: 1, review: 0, blocked: 0 } },
  { root: child, path: child, name: 'child', counts: { doing: 1, todo: 0, review: 0, blocked: 0 } },
  { root: empty, path: empty, name: 'empty', counts: { doing: 0, todo: 0, review: 0, blocked: 0 } },
  { root: gone, path: gone, name: 'gone', counts: null },
];
const secondProjects = [
  { root: second, path: second, name: 'second', counts: { doing: 1, todo: 0, review: 0, blocked: 0 } },
  { root: secondChild, path: secondChild, name: 'second-child', counts: { doing: 0, todo: 1, review: 0, blocked: 0 } },
];
const ambiguousProjects = [
  { root: ambiguousFirst, path: ambiguousFirst, name: 'shared', counts: { doing: 1, todo: 0, review: 0, blocked: 0 } },
  { root: ambiguousSecond, path: ambiguousSecond, name: 'shared', counts: { doing: 0, todo: 1, review: 0, blocked: 0 } },
];
const incompleteProjects = [
  { root: only, path: only, name: 'only', counts: { doing: 1, todo: 0, review: 0, blocked: 0 } },
];
const recoveryProjects = [
  { root: recoveryCwd, path: recoveryCwd, name: 'recovery', counts: { doing: 1, todo: 0, review: 0, blocked: 0 } },
  { root: broken, path: broken, name: 'broken', counts: null },
  { root: failed, path: failed, name: 'failed', counts: null },
  { root: healthy, path: healthy, name: 'healthy', counts: { doing: 1, todo: 0, review: 0, blocked: 0 } },
];
const workspaceTasks = [
  { slug: 'alpha', description: 'Alpha', status: 'doing', progress: 'Latest progress' },
  { slug: 'beta', description: 'Beta', status: 'todo' },
];
const childTasks = [{ slug: 'gamma', description: 'Gamma', status: 'doing', progress: 'Child progress' }];
const secondTasks = [{ slug: 'delta', description: 'Delta', status: 'doing', progress: 'Second progress' }];
const ambiguousTasks = [{ slug: 'omega', description: 'Omega', status: 'doing', progress: 'Omega progress' }];
const incompleteTasks = [{ slug: 'only', description: 'Only task', status: 'doing', progress: 'Only progress' }];
const recoveryTasks = [{ slug: 'root', description: 'Root task', status: 'doing', progress: 'Root progress' }];
const healthyTasks = [{ slug: 'safe', description: 'Safe task', status: 'doing', progress: 'Safe progress' }];

function projectionFor(sessionId, project) {
  if (sessionId === 'session-two') {
    if (project === secondChild) return ready(secondChild, second, secondProjects, [{ slug: 'epsilon', description: 'Epsilon', status: 'todo' }]);
    if (project === second) return ready(second, second, secondProjects, secondTasks);
    if (project) return { kind: 'ambiguous', cwd: second, projects: secondProjects, projectChoices: secondProjects, candidates: secondProjects.map((item) => item.root), projectSelection: null, selectionInvalid: true, incomplete: false };
    return ready(second, second, secondProjects, secondTasks);
  }
  if (sessionId === 'session-three') {
    if (project === ambiguousFirst || project === ambiguousSecond) return ready(project, ambiguousCwd, ambiguousProjects, ambiguousTasks);
    if (project) return { kind: 'ambiguous', cwd: ambiguousCwd, projects: ambiguousProjects, projectChoices: ambiguousProjects, candidates: ambiguousProjects.map((item) => item.root), projectSelection: null, selectionInvalid: true, incomplete: false };
    return { kind: 'ambiguous', cwd: ambiguousCwd, projects: ambiguousProjects, projectChoices: ambiguousProjects, candidates: ambiguousProjects.map((item) => item.root), incomplete: false };
  }
  if (sessionId === 'session-four') {
    if (project === only) return { ...ready(only, incompleteCwd, incompleteProjects, incompleteTasks), incomplete: true };
    return { kind: 'ambiguous', cwd: incompleteCwd, projects: incompleteProjects, projectChoices: incompleteProjects, candidates: [only], projectSelection: null, selectionInvalid: Boolean(project), incomplete: true };
  }
  if (sessionId === 'session-five') {
    if (project === broken) return { kind: 'inconsistent', cwd: recoveryCwd, root: broken, projectSelection: broken, projects: recoveryProjects, projectChoices: recoveryProjects, candidates: recoveryProjects.map((item) => item.root), incomplete: false };
    if (project === failed) return { kind: 'error', message: 'Read failure' };
    if (project === healthy) return ready(healthy, recoveryCwd, recoveryProjects, healthyTasks);
    if (project === recoveryCwd) return ready(recoveryCwd, recoveryCwd, recoveryProjects, recoveryTasks);
    if (project) return { kind: 'ambiguous', cwd: recoveryCwd, projects: recoveryProjects, projectChoices: recoveryProjects, candidates: recoveryProjects.map((item) => item.root), projectSelection: null, selectionInvalid: true, incomplete: false };
    return ready(recoveryCwd, recoveryCwd, recoveryProjects, recoveryTasks);
  }
  if (project === child) return ready(child, workspace, projects, childTasks);
  if (project === empty) return ready(empty, workspace, projects, []);
  if (project === workspace) return ready(workspace, workspace, projects, workspaceTasks);
  if (project === gone) {
    return { kind: 'ambiguous', cwd: workspace, projects, projectChoices: projects, candidates: projects.map((item) => item.root), projectSelection: null, selectionInvalid: true, incomplete: false };
  }
  if (project) return ready(project, workspace, projects, [{ slug: 'unknown', description: 'Unknown', status: 'doing' }]);
  return ready(workspace, workspace, projects, workspaceTasks);
}

const responseFor = (body) => ({ ok: true, status: 200, json: async () => body });

const eventTarget = () => ({
  listeners: new Map(),
  addEventListener(name, callback) {
    const list = this.listeners.get(name) ?? new Set();
    list.add(callback);
    this.listeners.set(name, list);
  },
  removeEventListener(name, callback) {
    this.listeners.get(name)?.delete(callback);
  },
});

const windowObject = {
  __ModuleLoader__: { load(definition) { moduleDefinition = definition; } },
  innerWidth: 1280,
  innerHeight: 800,
  localStorage: { getItem() { return null; }, setItem() {} },
  requestAnimationFrame(callback) { callback(); return 1; },
  ...eventTarget(),
};
const documentObject = { documentElement: { lang: 'en' }, visibilityState: 'visible', ...eventTarget() };

runInNewContext(source, {
  window: windowObject,
  document: documentObject,
  fetch: async (url) => {
    if (url.startsWith('/todo-ledger/complete')) return responseFor({ ok: true });
    const parsed = new URL(url, 'http://local.test');
    const sessionId = parsed.searchParams.get('sessionId');
    const project = parsed.searchParams.get('project') ?? undefined;
    requests.push({ sessionId, project });
    const body = projectionFor(sessionId, project);
    if (project === child && holdChild) return new Promise((resolveHeld) => heldChild.push(() => resolveHeld(responseFor(body))));
    return responseFor(body);
  },
  setInterval: () => 1,
  clearInterval() {},
  setTimeout,
  clearTimeout,
  AbortController,
  URLSearchParams,
});

assert.ok(moduleDefinition, 'client module did not register');
const ReactImplementation = React;
const plugin = moduleDefinition.factory((name) => {
  assert.equal(name, 'react');
  return ReactImplementation;
});
let Panel;
plugin.apply({
  inject(_names, callback) {
    return callback({
      get() {
        return undefined;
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
      if (options.name === 'sidebar.right.pane.tab') Panel = component;
      return () => {};
    },
  },
});
assert.ok(Panel, 'sidebar ledger panel was not registered');

const flatten = (value, output = []) => {
  if (Array.isArray(value)) {
    for (const item of value) flatten(item, output);
  } else if (value !== null && value !== undefined && value !== false) {
    output.push(value);
  }
  return output;
};

const walk = (node, predicate, output = []) => {
  for (const item of flatten(node)) {
    if (typeof item === 'string') continue;
    if (predicate(item)) output.push(item);
    walk(item.children, predicate, output);
  }
  return output;
};

const text = (node) => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (!node || typeof node !== 'object') return '';
  return text(node.children);
};

const nodesWith = (rootFiber, key) => walk(rootFiber.tree, (node) => Object.hasOwn(node.props, key));
const projectButton = (rootFiber, rootPath) => walk(rootFiber.tree, (node) => node.type === 'button' && node.props['data-todo-ledger-project'] === rootPath)[0];
const switchButton = (rootFiber) => nodesWith(rootFiber, 'data-todo-ledger-project-switch')[0];
const emptySwitchButton = (rootFiber) => nodesWith(rootFiber, 'data-todo-ledger-empty-switch')[0];
const cancelButton = (rootFiber) => nodesWith(rootFiber, 'data-todo-ledger-project-cancel')[0];
const progressButton = (rootFiber, slug) => walk(rootFiber.tree, (node) => node.type === 'button' && node.props['aria-controls'] === `todo-ledger-progress-${slug}`)[0];

const settle = async () => {
  for (let index = 0; index < 4; index += 1) await new Promise((resolveDelay) => setTimeout(resolveDelay, 0));
};

const panel = makeRoot(Panel, { sessionId: 'session-one' });
flush(panel);
await settle();

assert.equal(requests.at(-1).sessionId, 'session-one');
assert.equal(requests.at(-1).project, undefined);
assert.match(text(panel.tree), /4 ledgers/);
assert.match(text(panel.tree), /Alpha/);
assert.equal(projectButton(panel, workspace), undefined, 'the picker opened before the user requested it');

const alphaProgress = progressButton(panel, 'alpha');
assert.ok(alphaProgress, 'a task with progress has no disclosure control');
assert.equal(alphaProgress.props['aria-expanded'], false);
alphaProgress.props.onClick();
assert.match(text(panel.tree), /Current progress/);
assert.match(text(panel.tree), /Latest progress/);
assert.equal(progressButton(panel, 'alpha').props['aria-expanded'], true);
assert.equal(progressButton(panel, 'beta'), undefined, 'a task without progress got a disclosure control');
progressButton(panel, 'alpha').props.onClick();
assert.doesNotMatch(text(panel.tree), /Current progress/);

const requestsBeforePicker = requests.length;
switchButton(panel).props.onClick();
assert.equal(requests.length, requestsBeforePicker, 'opening the picker must not fetch or change the selected project');
assert.match(text(panel.tree), /Workspace/);
assert.match(text(panel.tree), /Subprojects/);
assert.equal(projectButton(panel, workspace).props['aria-current'], 'true');
assert.equal(projectButton(panel, child).props['aria-current'], undefined);
assert.match(text(projectButton(panel, workspace)), /In progress 1 · To do 1/);
assert.match(text(projectButton(panel, child)), /In progress 1/);
assert.match(text(projectButton(panel, empty)), /0/);
assert.match(text(projectButton(panel, gone)), /Count unavailable/);
assert.equal(projectButton(panel, child).props.title, child);
assert.match(projectButton(panel, child).props['aria-label'], /child.*In progress 1.*\/workspace\/child/);
assert.doesNotMatch(text(panel.tree), /Alpha/, 'the project picker did not replace the task body');

const focusBeforeClose = panel.focusCalls;
panel.tree.props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
assert.equal(projectButton(panel, workspace), undefined, 'Escape did not close the project picker');
assert.match(text(panel.tree), /Alpha/, 'closing the picker lost the current ledger');
assert.ok(panel.focusCalls > focusBeforeClose, 'closing the picker did not return focus to the project switcher');
assert.equal(panel.lastFocused.props['data-todo-ledger-project-switch'], '', 'closing the picker did not return focus to its trigger');

switchButton(panel).props.onClick();
holdChild = true;
projectButton(panel, child).props.onClick();
assert.match(text(panel.tree), /Reading the ledger/);
assert.match(text(panel.tree), /child/);
assert.match(text(panel.tree), /4 ledgers/);
assert.doesNotMatch(text(panel.tree), /Alpha/, 'the previous ledger stayed visible while the selected ledger loaded');
assert.equal(heldChild.length, 1);
holdChild = false;
heldChild.shift()();
await settle();
assert.equal(requests.at(-1).project, child);
assert.match(text(panel.tree), /Gamma/);
assert.doesNotMatch(text(panel.tree), /Child progress/);
assert.doesNotMatch(text(panel.tree), /Alpha/);
assert.equal(progressButton(panel, 'gamma').props['aria-expanded'], false);
progressButton(panel, 'gamma').props.onClick();
assert.match(text(panel.tree), /Child progress/);
assert.equal(panel.focusCalls > focusBeforeClose, true);

const peerPanel = makeRoot(Panel, { sessionId: 'session-one' });
flush(peerPanel);
await settle();
assert.equal(requests.at(-1).project, child, 'reopening the panel forgot the session project selection');
assert.match(text(peerPanel.tree), /Gamma/);

switchButton(panel).props.onClick();
assert.equal(projectButton(panel, child).props['aria-current'], 'true');
projectButton(panel, empty).props.onClick();
await settle();
assert.equal(requests.at(-1).project, empty);
assert.match(text(panel.tree), /No active tasks/);
assert.match(text(peerPanel.tree), /No active tasks/, 'another mounted panel did not follow the shared session selection');
peerPanel.props = { sessionId: undefined };
flush(peerPanel);
await settle();
assert.ok(emptySwitchButton(panel), 'the empty ledger has no in-place way back to the project list');
assert.ok(switchButton(panel), 'the empty ledger removed the persistent switcher');
emptySwitchButton(panel).props.onClick();
assert.ok(projectButton(panel, empty), 'the empty-state switcher did not open the project list');
assert.equal(projectButton(panel, empty).props['aria-current'], 'true');
cancelButton(panel).props.onClick();
assert.equal(projectButton(panel, empty), undefined);
assert.match(text(panel.tree), /No active tasks/);
assert.equal(panel.lastFocused.props['data-todo-ledger-empty-switch'], '', 'closing the empty-state picker did not return focus to the empty-state switcher');

switchButton(panel).props.onClick();
projectButton(panel, gone).props.onClick();
await settle();
assert.ok(projectButton(panel, workspace), 'a stale selection did not reopen the project picker');
assert.ok(nodesWith(panel, 'data-todo-ledger-selection-lost')[0], 'a stale selection did not explain that the project was unavailable');
assert.equal(projectButton(panel, workspace).props['aria-current'], 'true');
assert.doesNotMatch(text(panel.tree), /Alpha/, 'stale selection fell back to displaying another ledger behind the picker');
cancelButton(panel).props.onClick();
assert.match(text(panel.tree), /Alpha/);

switchButton(panel).props.onClick();
holdChild = true;
projectButton(panel, child).props.onClick();
assert.equal(heldChild.length, 1);
switchButton(panel).props.onClick();
projectButton(panel, empty).props.onClick();
await settle();
assert.match(text(panel.tree), /No active tasks/);
heldChild.shift()();
await settle();
assert.match(text(panel.tree), /No active tasks/, 'a late response replaced the newly selected project');
assert.doesNotMatch(text(panel.tree), /Gamma/, 'a late response leaked tasks from the previous project');
switchButton(panel).props.onClick();
projectButton(panel, workspace).props.onClick();
await settle();
assert.match(text(panel.tree), /Alpha/);

panel.props = { sessionId: 'session-two' };
flush(panel);
await settle();
assert.equal(requests.at(-1).sessionId, 'session-two');
assert.equal(requests.at(-1).project, undefined, 'selecting a project in one session changed another session’s request');
assert.match(text(panel.tree), /Delta/);
assert.doesNotMatch(text(panel.tree), /Alpha/);
assert.match(text(panel.tree), /2 ledgers/);
assert.equal(progressButton(panel, 'delta').props['aria-expanded'], false);
panel.props = { sessionId: 'session-one' };
flush(panel);
await settle();
assert.equal(requests.at(-1).sessionId, 'session-one');
assert.match(text(panel.tree), /Alpha/);

const ambiguousPanel = makeRoot(Panel, { sessionId: 'session-three' });
flush(ambiguousPanel);
await settle();
assert.ok(projectButton(ambiguousPanel, ambiguousFirst), 'an ambiguous workspace did not open the picker');
assert.ok(projectButton(ambiguousPanel, ambiguousSecond));
assert.match(text(projectButton(ambiguousPanel, ambiguousFirst)), /shared/);
assert.match(text(projectButton(ambiguousPanel, ambiguousFirst)), /first/);
assert.match(text(projectButton(ambiguousPanel, ambiguousSecond)), /shared/);
assert.match(text(projectButton(ambiguousPanel, ambiguousSecond)), /second/);
cancelButton(ambiguousPanel).props.onClick();
assert.equal(projectButton(ambiguousPanel, ambiguousFirst), undefined, 'Cancel did not close the initially opened picker');
assert.match(text(ambiguousPanel.tree), /Choose a project/);
assert.ok(switchButton(ambiguousPanel), 'cancelling the picker removed the only way back to the project list');
switchButton(ambiguousPanel).props.onClick();
projectButton(ambiguousPanel, ambiguousSecond).props.onClick();
await settle();
assert.match(text(ambiguousPanel.tree), /Omega/);
assert.match(text(ambiguousPanel.tree), /second/);
assert.doesNotMatch(text(ambiguousPanel.tree), /Choose a project/);

const incompletePanel = makeRoot(Panel, { sessionId: 'session-four' });
flush(incompletePanel);
await settle();
assert.ok(projectButton(incompletePanel, only), 'an incomplete scan did not open the picker');
assert.ok(nodesWith(incompletePanel, 'data-todo-ledger-incomplete')[0], 'an incomplete scan gave no warning');
assert.match(text(incompletePanel.tree), /Scan incomplete: 1 ledgers found/);
cancelButton(incompletePanel).props.onClick();
assert.equal(projectButton(incompletePanel, only), undefined);
assert.match(text(incompletePanel.tree), /Choose a project/);
assert.ok(switchButton(incompletePanel), 'cancelling an incomplete single-candidate picker removed the switcher');
assert.ok(nodesWith(incompletePanel, 'data-todo-ledger-incomplete')[0]);
switchButton(incompletePanel).props.onClick();
projectButton(incompletePanel, only).props.onClick();
await settle();
assert.match(text(incompletePanel.tree), /Only task/);
assert.ok(switchButton(incompletePanel), 'a single ledger from an incomplete scan lost its switcher');
assert.ok(nodesWith(incompletePanel, 'data-todo-ledger-incomplete')[0], 'the selected ledger lost the incomplete-scan warning');

const recoveryPanel = makeRoot(Panel, { sessionId: 'session-five' });
flush(recoveryPanel);
await settle();
assert.match(text(recoveryPanel.tree), /Root task/);
switchButton(recoveryPanel).props.onClick();
projectButton(recoveryPanel, broken).props.onClick();
await settle();
assert.match(text(recoveryPanel.tree), /Ledger is inconsistent/);
assert.ok(switchButton(recoveryPanel), 'an inconsistent ledger lost the project switcher');
assert.doesNotMatch(text(recoveryPanel.tree), /Root task/);
switchButton(recoveryPanel).props.onClick();
projectButton(recoveryPanel, healthy).props.onClick();
await settle();
assert.match(text(recoveryPanel.tree), /Safe task/);
switchButton(recoveryPanel).props.onClick();
projectButton(recoveryPanel, failed).props.onClick();
await settle();
assert.match(text(recoveryPanel.tree), /Read failure/);
assert.ok(switchButton(recoveryPanel), 'a failed read lost the project switcher');
switchButton(recoveryPanel).props.onClick();
projectButton(recoveryPanel, recoveryCwd).props.onClick();
await settle();
assert.match(text(recoveryPanel.tree), /Root task/);

console.log('✓ multi-ledger panel picker, disclosure and session isolation passed');
