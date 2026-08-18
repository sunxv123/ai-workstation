const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-feature-a-'));
const TOKEN = 'f'.repeat(48);
process.env.WORKSTATION_DATA_DIR = TEST_DIR;
process.env.WORKSTATION_API_TOKEN_FILE = path.join(TEST_DIR, '.api-token');
fs.writeFileSync(process.env.WORKSTATION_API_TOKEN_FILE, TOKEN, 'utf8');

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
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
  delete process.env.WORKSTATION_API_TOKEN_FILE;
});

async function request(route, options = {}) {
  return fetch(baseUrl + route, {
    ...options,
    headers: {
      'X-API-Token': TOKEN,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
}

async function sendMessage(id, text) {
  return request('/api/channels/webhook/incoming', {
    method: 'POST',
    body: JSON.stringify({ id, text, sender: 'user-1', channel: 'integration-test' })
  });
}

test('static integration loads the inbox UI and ignores runtime state', () => {
  const root = path.join(__dirname, '..', '..');
  const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  const ignoreRules = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');

  assert.strictEqual((indexHtml.match(/<script src="\/js\/inbox\.js"><\/script>/g) || []).length, 1);
  assert.match(indexHtml, /id="view-inbox"/);
  for (const runtimeFile of ['data/inbox.json', 'data/inbox-settings.json', 'data/.api-token']) {
    assert.match(ignoreRules, new RegExp(`^${runtimeFile.replace('.', '\\.')}$`, 'm'));
  }
});

test('webhooks bypass the API token gate and reach channel validation', async () => {
  const invalidToken = { 'X-API-Token': 'invalid' };
  const generic = await request('/api/channels/webhook/incoming', {
    method: 'POST',
    body: '{}',
    headers: invalidToken
  });
  assert.strictEqual(generic.status, 400);
  assert.deepStrictEqual(await generic.json(), { error: 'text/content/message field required' });

  const feishu = await request('/api/channels/feishu/webhook', {
    method: 'POST',
    body: '{}',
    headers: invalidToken
  });
  assert.strictEqual(feishu.status, 403);
  assert.deepStrictEqual(await feishu.json(), { error: 'Feishu verification not configured' });
});

test('webhook messages support confirm, reject, auto-create, and deduplication end to end', async () => {
  const confirmResponse = await sendMessage('confirm-1', '@张三 明天提交季度报告，紧急');
  assert.strictEqual(confirmResponse.status, 200);
  assert.deepStrictEqual(await confirmResponse.json(), { ok: true });

  let pending = await request('/api/inbox?filter=pending').then((response) => response.json());
  assert.strictEqual(pending.items.length, 1);
  assert.strictEqual(pending.items[0].parsed.assignee, '张三');
  assert.strictEqual(pending.items[0].parsed.priority, 'high');
  assert.match(pending.items[0].parsed.deadline, /^\d{4}-\d{2}-\d{2}$/);

  const inboxId = pending.items[0].id;
  const firstApproval = await request(`/api/inbox/${inboxId}/approve`, {
    method: 'POST',
    body: '{}'
  }).then((response) => response.json());
  const duplicateApproval = await request(`/api/inbox/${inboxId}/approve`, {
    method: 'POST',
    body: '{}'
  }).then((response) => response.json());
  assert.strictEqual(firstApproval.ok, true);
  assert.strictEqual(duplicateApproval.todoId, firstApproval.todoId);

  let todos = await request('/api/todos').then((response) => response.json());
  assert.strictEqual(todos.todos.length, 1);
  assert.strictEqual(todos.todos[0].source, 'channel:webhook');

  await sendMessage('reject-1', '请整理会议纪要');
  pending = await request('/api/inbox?filter=pending').then((response) => response.json());
  assert.strictEqual(pending.items.length, 1);
  const rejection = await request(`/api/inbox/${pending.items[0].id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason: 'not needed' })
  }).then((response) => response.json());
  assert.deepStrictEqual(rejection, { ok: true });
  const rejected = await request('/api/inbox?filter=rejected').then((response) => response.json());
  assert.strictEqual(rejected.items[0].rejectReason, 'not needed');
  todos = await request('/api/todos').then((response) => response.json());
  assert.strictEqual(todos.todos.length, 1);

  const settingsResponse = await request('/api/inbox/settings', {
    method: 'POST',
    body: JSON.stringify({ mode: 'auto', confidenceThreshold: 0.5 })
  });
  assert.strictEqual(settingsResponse.status, 200);

  const autoResponse = await sendMessage('auto-1', '马上修复登录接口');
  assert.strictEqual(autoResponse.status, 200);
  const approved = await request('/api/inbox?filter=approved').then((response) => response.json());
  assert.strictEqual(approved.items.length, 2);
  assert.ok(approved.items.some((item) => item.approvedBy === 'auto'));
  todos = await request('/api/todos').then((response) => response.json());
  assert.strictEqual(todos.todos.length, 2);

  await sendMessage('auto-1', '马上修复登录接口');
  let allInbox = await request('/api/inbox?filter=all').then((response) => response.json());
  todos = await request('/api/todos').then((response) => response.json());
  assert.strictEqual(allInbox.items.length, 3);
  assert.strictEqual(todos.todos.length, 2);

  await Promise.all([sendMessage('concurrent-1', '马上修复支付回调'), sendMessage('concurrent-1', '马上修复支付回调')]);
  allInbox = await request('/api/inbox?filter=all').then((response) => response.json());
  todos = await request('/api/todos').then((response) => response.json());
  assert.strictEqual(allInbox.items.filter((item) => item.sourceMessageId === 'concurrent-1').length, 1);
  assert.strictEqual(todos.todos.length, 3);
});
