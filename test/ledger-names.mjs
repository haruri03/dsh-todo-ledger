import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cmdAdd, cmdComplete, discover, ensureLayout, layout } from '../lib/store.js';
import { readProjection } from '../lib/projection.js';

const root = mkdtempSync(join(tmpdir(), 'ledger-names-'));
try {
  mkdirSync(join(root, 'todo'));
  assert.equal(layout(root).dir, '.todo');
  renameSync(join(root, 'todo'), join(root, 'placeholder'));
  for (const name of ['todo', '_todo', '.todo']) {
    const seed = join(root, 'seed');
    ensureLayout(layout(seed));
    renameSync(join(seed, '.todo'), join(root, name));
    assert.equal(discover(seed).present, false);
    const L = discover(root).layout;
    assert.equal(L.dir, name);
    cmdAdd(L, { slug: 'example' });
    assert.equal(readProjection(root).kind, 'ready');
    assert.ok(cmdComplete(L, { slug: 'example', evidence: 'verified', signoff: 'close example' }).includes(`${name}/archived/`));
    assert.ok(existsSync(join(root, name, 'archived/example.md')));
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
