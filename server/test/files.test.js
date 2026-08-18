const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const files = require('../files');

function makeTree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function touch(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '', 'utf8');
}

describe('searchFiles', () => {
  test('finds matching files and skips excluded directories', async (t) => {
    const root = makeTree(t);
    touch(path.join(root, 'target.txt'));
    touch(path.join(root, 'docs', 'deep-target.md'));
    touch(path.join(root, 'node_modules', 'target-package.js'));
    touch(path.join(root, '.git', 'target-object'));
    touch(path.join(root, '$Recycle.Bin', 'target-deleted.txt'));

    const results = await files.searchFiles('target', root, 20, 1000);
    const relativePaths = results.map((entry) => path.relative(root, entry.path)).sort();

    assert.deepStrictEqual(relativePaths, ['docs\\deep-target.md', 'target.txt']);
  });

  test('yields to the event loop while walking subdirectories', async (t) => {
    const root = makeTree(t);
    touch(path.join(root, 'nested', 'target.txt'));
    let yielded = false;
    setImmediate(() => {
      yielded = true;
    });

    await files.searchFiles('target', root, 20, 1000);

    assert.strictEqual(yielded, true);
  });

  test('respects result limits and maximum depth', async (t) => {
    const root = makeTree(t);
    for (let index = 0; index < 5; index++) touch(path.join(root, `target-${index}.txt`));
    const tooDeep = path.join(root, 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'target-too-deep.txt');
    touch(tooDeep);

    const limited = await files.searchFiles('target', root, 2, 1000);
    const all = await files.searchFiles('target', root, 20, 1000);

    assert.strictEqual(limited.length, 2);
    assert.strictEqual(
      all.some((entry) => entry.path === tooDeep),
      false
    );
  });

  test('returns promptly when the timeout expires during a slow read', async (t) => {
    const root = makeTree(t);
    touch(path.join(root, 'target.txt'));
    const originalReaddir = fs.promises.readdir;
    fs.promises.readdir = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return originalReaddir.apply(fs.promises, args);
    };
    t.after(() => {
      fs.promises.readdir = originalReaddir;
    });

    const startedAt = Date.now();
    const results = await files.searchFiles('target', root, 20, 5);

    assert.deepStrictEqual(results, []);
    assert.ok(Date.now() - startedAt < 100, 'timeout should not wait for a full traversal');
  });
});
