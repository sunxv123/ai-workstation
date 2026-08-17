const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-api-security-'));
const TOKEN = 'a'.repeat(48);
process.env.WORKSTATION_API_TOKEN_FILE = path.join(TEST_DIR, '.api-token');
fs.writeFileSync(process.env.WORKSTATION_API_TOKEN_FILE, TOKEN, 'utf8');

const files = require('../files');
const chat = require('../chat');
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
  delete process.env.WORKSTATION_API_TOKEN_FILE;
});

test('preflight echoes a localhost origin and allows the API token header', async () => {
  const response = await fetch(`${baseUrl}/api/todos`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:1880' }
  });

  assert.strictEqual(response.status, 204);
  assert.strictEqual(response.headers.get('access-control-allow-origin'), 'http://localhost:1880');
  assert.match(response.headers.get('access-control-allow-headers'), /X-API-Token/i);
});

test('an untrusted origin receives a null CORS origin', async () => {
  const response = await fetch(`${baseUrl}/api/not-found`, {
    headers: {
      Origin: 'https://evil.example',
      'X-API-Token': TOKEN
    }
  });

  assert.strictEqual(response.status, 404);
  assert.strictEqual(response.headers.get('access-control-allow-origin'), 'null');
});

test('an explicitly invalid bearer credential is rejected before routing', async () => {
  const response = await fetch(`${baseUrl}/api/not-found`, {
    headers: { Authorization: `Bearer ${'b'.repeat(48)}` }
  });

  assert.strictEqual(response.status, 401);
  assert.deepStrictEqual(await response.json(), { error: 'unauthorized' });
});

test('open rejects a protected system path before calling the file service', async (t) => {
  const originalOpenPath = files.openPath;
  files.openPath = async () => {
    throw new Error('file service must not be called');
  };
  t.after(() => {
    files.openPath = originalOpenPath;
  });

  const response = await fetch(`${baseUrl}/api/open`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Token': TOKEN
    },
    body: JSON.stringify({ path: 'C:\\Windows\\System32\\config\\SAM' })
  });

  assert.strictEqual(response.status, 403);
  assert.deepStrictEqual(await response.json(), { error: 'path not allowed' });
});

test('drive listing rejects traversal before calling the file service', async (t) => {
  const originalListDir = files.listDir;
  files.listDir = async () => {
    throw new Error('file service must not be called');
  };
  t.after(() => {
    files.listDir = originalListDir;
  });

  const response = await fetch(`${baseUrl}/api/drives/list?p=${encodeURIComponent('C:\\Users\\alice\\..\\secret')}`, {
    headers: { 'X-API-Token': TOKEN }
  });

  assert.strictEqual(response.status, 403);
  assert.deepStrictEqual(await response.json(), { error: 'path not allowed' });
});

test('chat config rejects an invalid providerId before saving configuration', async (t) => {
  const originalSaveConfig = chat.saveConfig;
  chat.saveConfig = () => {
    throw new Error('chat service must not be called');
  };
  t.after(() => {
    chat.saveConfig = originalSaveConfig;
  });

  const response = await fetch(`${baseUrl}/api/chat/config`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Token': TOKEN
    },
    body: JSON.stringify({ providerId: '__proto__', apiKey: 'unsafe' })
  });

  const responseBody = await response.json();
  assert.strictEqual(response.status, 400, JSON.stringify(responseBody));
  assert.deepStrictEqual(responseBody, { error: 'invalid providerId' });
});
