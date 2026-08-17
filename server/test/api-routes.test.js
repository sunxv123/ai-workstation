const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-api-routes-'));
const TOKEN = 'e'.repeat(48);
process.env.WORKSTATION_DATA_DIR = TEST_DIR;
process.env.WORKSTATION_API_TOKEN_FILE = path.join(TEST_DIR, '.api-token');
fs.writeFileSync(process.env.WORKSTATION_API_TOKEN_FILE, TOKEN, 'utf8');

const apps = require('../apps');
const chat = require('../chat');
const files = require('../files');
const learning = require('../learning');
const news = require('../news');
const projects = require('../projects');
const running = require('../running');
const stock = require('../stock');
const todos = require('../todos');

const restores = [];
function replace(target, name, implementation) {
  const original = target[name];
  target[name] = implementation;
  restores.push(() => {
    target[name] = original;
  });
}

replace(apps, 'readJson', () => []);
replace(apps, 'habitsSummary', () => []);
replace(chat, 'loadConfig', () => ({ currentProvider: 'claude', currentModel: '' }));
replace(chat, 'getActiveKey', () => '');
replace(chat, 'getProviders', () => []);
replace(chat, 'getHistory', () => []);
replace(files, 'getDrives', async () => ['C:']);
replace(files, 'getRecentDirs', async () => []);
replace(files, 'listDir', async () => []);
replace(files, 'searchAll', async () => []);
replace(learning, 'getLearnings', () => ({ date: '20260817', entry: null }));
replace(learning, 'generateSuggestions', () => []);
replace(learning, 'approveSuggestion', async () => ({ error: '建议不存在' }));
replace(news, 'fetchNews', async () => []);
replace(projects, 'nextNumber', () => 7);
replace(projects, 'templateDirs', () => []);
replace(running, 'listRunning', async () => []);
replace(stock, 'fetchQuotes', async () => ({ watchlist: [], quotes: [] }));
replace(todos, 'listTodos', () => []);

const { createApiServer } = require('../../api-server');
let server;
let baseUrl;

before(async () => {
  server = createApiServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  for (const restore of restores.reverse()) restore();
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
  delete process.env.WORKSTATION_API_TOKEN_FILE;
});

async function request(route, options = {}) {
  return fetch(baseUrl + route, {
    ...options,
    headers: { 'X-API-Token': TOKEN, ...(options.headers || {}) }
  });
}

test('routes smoke endpoints across every API domain without changing status codes', async () => {
  const cases = [
    ['/api/apps', 200],
    ['/api/workflows', 200],
    ['/api/project/next', 200],
    ['/api/running', 200],
    ['/api/stock', 200],
    ['/api/news', 200],
    ['/api/knowledge', 200],
    ['/api/suggestions', 200],
    ['/api/drives', 200],
    ['/api/recent-dirs', 200],
    [`/api/drives/list?p=${encodeURIComponent('C:\\Temp')}`, 200],
    ['/api/search?q=report', 200],
    ['/api/todos', 200],
    ['/api/chat/config', 200],
    ['/api/chat/history', 200],
    ['/api/canvas-auth', 200],
    ['/icons/missing.png', 404],
    ['/api/missing', 404]
  ];

  for (const [route, expectedStatus] of cases) {
    const response = await request(route);
    assert.strictEqual(response.status, expectedStatus, route);
  }
});

test('keeps dynamic route not-found responses distinct from unmatched routes', async () => {
  replace(todos, 'toggleTodo', () => null);

  const workflow = await request('/api/workflows/missing/run', { method: 'POST' });
  const todo = await request('/api/todos/missing/toggle', { method: 'POST' });
  const suggestion = await request('/api/suggestions/missing/approve', { method: 'POST' });

  assert.strictEqual(workflow.status, 404);
  assert.deepStrictEqual(await workflow.json(), { error: '该工作流无触发节点' });
  assert.strictEqual(todo.status, 404);
  assert.deepStrictEqual(await todo.json(), { error: 'not found' });
  assert.strictEqual(suggestion.status, 404);
  assert.deepStrictEqual(await suggestion.json(), { error: '建议不存在' });
});

test('decodes dynamic route parameters before invoking a business handler', async () => {
  let receivedId;
  replace(todos, 'toggleTodo', (id) => {
    receivedId = id;
    return null;
  });

  const response = await request('/api/todos/%E4%BB%BB%E5%8A%A1%201/toggle', { method: 'POST' });

  assert.strictEqual(response.status, 404);
  assert.strictEqual(receivedId, '任务 1');
});
