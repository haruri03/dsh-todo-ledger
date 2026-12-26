import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { discoverProjects, ledgerDirName, STATES, layout } from './store.js';
import { detailPattern, SECTION_ALIASES } from './format.js';

const ORDER = ['doing', 'todo', 'review', 'blocked'];
const INDEX_LINE = new RegExp(`^-\\s*\\[(todo|doing|blocked|review)\\]\\s*\\*\\*([a-z0-9-]+)\\*\\*\\s*—\\s*(.*?)(?:\\s*→\\s*\\[${detailPattern()}\\]\\((.*?)\\))?\\s*$`);
const QUEUE_LINE = /^-\s*\[(todo|doing|blocked|review)\]\s*([a-z0-9-]+)\s*$/;
const PROGRESS_PATTERN = new RegExp(`(?:^|\\r?\\n)## [ \\t]*(?:${SECTION_ALIASES.progress.join('|')})[ \\t]*\\r?\\n+([\\s\\S]*?)(?=\\r?\\n## |$)`);
const PLACEHOLDERS = new Set(['(where it stands, with numbers)', '（当前到哪一步，带数字）']);

function progressText(text) {
  const section = PROGRESS_PATTERN.exec(text)?.[1];
  if (!section) return undefined;
  for (const line of section.split(/\r?\n/).reverse()) {
    const value = line.trim().replace(/^[-*]\s*/, '').replace(/^\d{4}-\d{2}-\d{2}\s+/, '').trim();
    if (!value || /^[（(].*[）)]$/.test(value) || PLACEHOLDERS.has(value) || /^[-—–\s]+$/.test(value)) continue;
    return value.length > 240 ? value.slice(0, 239) + '…' : value;
  }
  return undefined;
}

function rows(text, pattern, map) {
  const result = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('- [')) continue;
    const match = line.match(pattern);
    if (!match) return null;
    result.push(map(match));
  }
  return result;
}

function detailStatus(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  const status = match?.[1].match(/^status:\s*["']?(todo|doing|blocked|review)["']?\s*$/m)?.[1];
  return status;
}

function projectView(project) {
  const L = layout(project.root);
  let counts = null;
  try {
    const indexed = rows(readFileSync(L.index, 'utf8'), INDEX_LINE, match => ({ status: match[1], slug: match[2] }));
    if (indexed) counts = Object.fromEntries(ORDER.map(state => [state, indexed.filter(item => item.status === state).length]));
  } catch {}
  return { ...project, dir: L.dir, counts };
}

function inconsistent(root, dir, context) {
  return { kind: 'inconsistent', root, dir, ...context };
}

function readLedger(root, context) {
  const dir = ledgerDirName(root);
  const base = join(root, dir);
  try {
    const indexed = rows(readFileSync(join(base, 'tasks.md'), 'utf8'), INDEX_LINE, (match) => ({
      status: match[1],
      slug: match[2],
      description: match[3],
      link: match[4] || `tasks/${match[2]}.md`,
    }));
    const queued = rows(readFileSync(join(base, 'todo.md'), 'utf8'), QUEUE_LINE, match => ({ status: match[1], slug: match[2] }));
    if (!indexed || !queued || indexed.length !== queued.length) return inconsistent(root, dir, context);
    const queue = new Map(queued.map(({ slug, status }) => [slug, status]));
    if (queue.size !== queued.length || new Set(indexed.map(({ slug }) => slug)).size !== indexed.length) {
      return inconsistent(root, dir, context);
    }
    const tasks = [];
    for (const item of indexed) {
      if (!STATES.includes(item.status) || queue.get(item.slug) !== item.status) return inconsistent(root, dir, context);
      const text = readFileSync(join(base, 'tasks', `${item.slug}.md`), 'utf8');
      if (detailStatus(text) !== item.status) return inconsistent(root, dir, context);
      tasks.push({ ...item, progress: progressText(text) });
    }
    tasks.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.slug.localeCompare(b.slug));
    const counts = Object.fromEntries(ORDER.map(state => [state, tasks.filter(task => task.status === state).length]));
    return { kind: 'ready', root, dir, tasks, counts, ...context };
  } catch (error) {
    if (error?.code === 'ENOENT') return inconsistent(root, dir, context);
    return { kind: 'error', root, dir, message: String(error?.message || error), ...context };
  }
}

export function readProjection(cwd, selectedRoot) {
  const directory = resolve(cwd);
  const discovery = discoverProjects(directory);
  const projects = discovery.projects.map(projectView);
  const shared = { cwd: directory, projects, projectChoices: projects, incomplete: discovery.incomplete };
  const candidates = projects.map(project => project.root);
  if (typeof selectedRoot === 'string' && selectedRoot) {
    const selected = projects.find(project => project.root === selectedRoot);
    if (!selected) {
      return { kind: 'ambiguous', candidates, projectSelection: null, selectionInvalid: true, ...shared };
    }
    return readLedger(selected.root, { ...shared, projectSelection: selected.root });
  }
  const self = projects.find(project => project.root === discovery.cwd);
  if (self) return readLedger(self.root, { ...shared, projectSelection: self.root });
  if (projects.length === 1 && !discovery.incomplete) {
    return readLedger(projects[0].root, { ...shared, projectSelection: projects[0].root });
  }
  if (projects.length > 0 || discovery.incomplete) return { kind: 'ambiguous', candidates, ...shared };
  return { kind: 'absent', cwd: directory, projects: [], projectChoices: [], incomplete: false };
}
