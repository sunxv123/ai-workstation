const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const store = require('../lib/store');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function tempFiles(dir) {
  return fs.readdirSync(dir).filter((name) => name.endsWith('.tmp'));
}

describe('readJson', () => {
  test('returns the fallback for missing and corrupt files', (t) => {
    const dir = makeTempDir(t);
    const fallback = { ready: false };
    const corruptFile = path.join(dir, 'corrupt.json');
    fs.writeFileSync(corruptFile, '{not-json', 'utf8');

    assert.strictEqual(store.readJson(path.join(dir, 'missing.json'), fallback), fallback);
    assert.strictEqual(store.readJson(corruptFile, fallback), fallback);
  });

  test('returns parsed data from a valid JSON file', (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'valid.json');
    fs.writeFileSync(file, '{"name":"workstation","count":2}', 'utf8');

    assert.deepStrictEqual(store.readJson(file, null), { name: 'workstation', count: 2 });
  });
});

describe('writeJsonAtomic', () => {
  test('replaces an existing file through a same-directory temp file', (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'state.json');
    fs.writeFileSync(file, '{"version":1}', 'utf8');
    const originalRenameSync = fs.renameSync;
    let observedRename = false;

    fs.renameSync = (source, destination) => {
      observedRename = true;
      assert.strictEqual(path.dirname(source), dir);
      assert.strictEqual(destination, file);
      assert.match(path.basename(source), /^\.state\.json\.\d+\.[a-f0-9]+\.tmp$/);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(source, 'utf8')), { version: 2 });
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(destination, 'utf8')), { version: 1 });
      return originalRenameSync(source, destination);
    };
    t.after(() => {
      fs.renameSync = originalRenameSync;
    });

    store.writeJsonAtomic(file, { version: 2 });

    assert.strictEqual(observedRename, true);
    assert.deepStrictEqual(store.readJson(file, null), { version: 2 });
    assert.deepStrictEqual(tempFiles(dir), []);
  });

  test('creates missing parent directories before writing', (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'nested', 'data', 'state.json');

    store.writeJsonAtomic(file, { created: true });

    assert.deepStrictEqual(store.readJson(file, null), { created: true });
  });
});

describe('updateJson', () => {
  test('propagates updater errors without changing the file', async (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'state.json');
    store.writeJsonAtomic(file, { count: 1 });
    const failure = new Error('updater failed');

    await assert.rejects(
      store.updateJson(
        file,
        () => {
          throw failure;
        },
        { count: 0 }
      ),
      failure
    );

    assert.deepStrictEqual(store.readJson(file, null), { count: 1 });
    assert.deepStrictEqual(tempFiles(dir), []);
  });

  test('releases a failed update so the next update can succeed', async (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'state.json');

    await assert.rejects(
      store.updateJson(
        file,
        () => {
          throw new Error('first update failed');
        },
        { count: 0 }
      ),
      /first update failed/
    );

    const result = await store.updateJson(file, (current) => ({ count: current.count + 1 }), { count: 0 });

    assert.deepStrictEqual(result, { count: 1 });
    assert.deepStrictEqual(store.readJson(file, null), { count: 1 });
  });

  test('serializes 20 concurrent updates without losing data', async (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'counter.json');

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.updateJson(
          file,
          (current) => ({
            count: current.count + 1,
            indexes: current.indexes.concat(index)
          }),
          { count: 0, indexes: [] }
        )
      )
    );

    assert.strictEqual(results.length, 20);
    assert.deepStrictEqual(store.readJson(file, null), {
      count: 20,
      indexes: Array.from({ length: 20 }, (_, index) => index)
    });
    assert.deepStrictEqual(tempFiles(dir), []);
  });
});

describe('updateJsonSync', () => {
  test('returns and persists the updater result', (t) => {
    const dir = makeTempDir(t);
    const file = path.join(dir, 'state.json');

    const result = store.updateJsonSync(file, (current) => ({ count: current.count + 1 }), { count: 0 });

    assert.deepStrictEqual(result, { count: 1 });
    assert.deepStrictEqual(store.readJson(file, null), { count: 1 });
  });
});
