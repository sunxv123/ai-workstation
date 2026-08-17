const { after, beforeEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-persistence-'));
const TOKEN_FILE = path.join(TEST_DIR, '.api-token');
const API_TOKEN = 'c'.repeat(48);
process.env.WORKSTATION_DATA_DIR = TEST_DIR;
process.env.WORKSTATION_API_TOKEN_FILE = TOKEN_FILE;

const originalFs = {
  mkdirSync: fs.mkdirSync,
  renameSync: fs.renameSync,
  unlinkSync: fs.unlinkSync,
  writeFileSync: fs.writeFileSync
};

function assertTestPath(file) {
  const target = path.resolve(String(file));
  const root = path.resolve(TEST_DIR);
  assert.ok(target === root || target.startsWith(root + path.sep), `blocked write outside test data root: ${target}`);
}

fs.mkdirSync = (dir, ...args) => {
  assertTestPath(dir);
  return originalFs.mkdirSync(dir, ...args);
};
fs.renameSync = (source, destination) => {
  assertTestPath(source);
  assertTestPath(destination);
  return originalFs.renameSync(source, destination);
};
fs.unlinkSync = (file, ...args) => {
  assertTestPath(file);
  return originalFs.unlinkSync(file, ...args);
};
fs.writeFileSync = (file, ...args) => {
  assertTestPath(file);
  return originalFs.writeFileSync(file, ...args);
};

originalFs.writeFileSync(TOKEN_FILE, API_TOKEN, 'utf8');

const apps = require('../apps');
const chat = require('../chat');
const learning = require('../learning');
const todos = require('../todos');
const { createApiServer } = require('../../api-server');

after(() => {
  fs.mkdirSync = originalFs.mkdirSync;
  fs.renameSync = originalFs.renameSync;
  fs.unlinkSync = originalFs.unlinkSync;
  fs.writeFileSync = originalFs.writeFileSync;
  originalFs.unlinkSync(TOKEN_FILE);
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
  delete process.env.WORKSTATION_API_TOKEN_FILE;
});

beforeEach(() => {
  for (const entry of fs.readdirSync(TEST_DIR)) {
    if (entry !== '.api-token') fs.rmSync(path.join(TEST_DIR, entry), { recursive: true, force: true });
  }
});

async function requestApi(method, route, body) {
  const server = createApiServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-API-Token': API_TOKEN
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('shared JSON persistence', () => {
  test('todo create, toggle, and delete persist under the configured data root', () => {
    const item = todos.addTodo('verify storage', { priority: 'high' });
    assert.strictEqual(todos.toggleTodo(item.id).done, true);
    assert.strictEqual(todos.deleteTodo(item.id), true);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'todos.json'), 'utf8')), []);
  });

  test('chat history append and config merge persist under the configured data root', () => {
    chat.pushHistory({ role: 'user', content: 'hello' });
    chat.pushHistory({ role: 'assistant', content: 'hi' });
    chat.saveConfig({ currentProvider: 'qwen', 'providers.qwen.apiKey': 'test-key' });

    assert.deepStrictEqual(
      chat.getHistory().map(({ role, content }) => ({ role, content })),
      [
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' }
      ]
    );
    assert.strictEqual(chat.loadConfig().providers.qwen.apiKey, 'test-key');
  });

  test('app habit increments persist without replacing the compatibility aliases', () => {
    apps.recordHabit('Editor');
    apps.recordHabit('Editor');

    assert.strictEqual(apps.habitsSummary()[0].count, 2);
    assert.strictEqual(typeof apps.readJson, 'function');
    assert.strictEqual(typeof apps.writeJson, 'function');
    assert.strictEqual(apps.DATA_DIR, TEST_DIR);
  });

  test('learning reads an existing daily cache from the configured data root', () => {
    const now = new Date();
    const date = String(now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate());
    const cached = { date, entry: { title: 'cached lesson' } };
    const file = path.join(TEST_DIR, 'memory', 'daily-learning.json');
    originalFs.mkdirSync(path.dirname(file), { recursive: true });
    originalFs.writeFileSync(file, JSON.stringify(cached), 'utf8');

    assert.deepStrictEqual(learning.getLearnings(), cached);
  });

  test('watchlist writes use the configured data root', async () => {
    const response = await requestApi('POST', '/api/watchlist', { codes: ['600000', '000001'] });

    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'stock-watchlist.json'), 'utf8')), [
      '600000',
      '000001'
    ]);
  });

  test('canvas credentials can be written and read from the configured data root', async () => {
    const saved = await requestApi('POST', '/api/canvas-auth', { username: 'operator', password: 'secret-123' });
    const loaded = await requestApi('GET', '/api/canvas-auth');

    assert.strictEqual(saved.status, 200);
    assert.deepStrictEqual(loaded, {
      status: 200,
      body: { enabled: true, username: 'operator', source: 'file' }
    });
    const persisted = JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'canvas-auth.json'), 'utf8'));
    assert.strictEqual(persisted.username, 'operator');
    assert.match(persisted.passwordHash, /^\$2[aby]\$/);
  });

  test('shared persistence modules do not retain local JSON helper definitions', () => {
    const files = ['apps.js', 'chat.js', 'todos.js', 'learning.js'];
    for (const file of files) {
      const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
      assert.doesNotMatch(source, /function (?:readJson|writeJson)\s*\(/, file);
    }
    const apiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'api-server.js'), 'utf8');
    assert.doesNotMatch(apiSource, /JSON\.parse\(fs\.readFileSync|fs\.writeFileSync/, 'api-server.js');
  });
});
