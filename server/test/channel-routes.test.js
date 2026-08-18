const { after, beforeEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-channels-'));
const TOKEN_FILE = path.join(TEST_DIR, '.api-token');
const API_TOKEN = 'a'.repeat(48);
const FEISHU_ENV_KEYS = ['FEISHU_APP_ID', 'FEISHU_APP_SECRET', 'FEISHU_VERIFY_TOKEN', 'FEISHU_ENCRYPT_KEY'];
const originalFeishuEnv = Object.fromEntries(FEISHU_ENV_KEYS.map((key) => [key, process.env[key]]));

process.env.WORKSTATION_DATA_DIR = TEST_DIR;
process.env.WORKSTATION_API_TOKEN_FILE = TOKEN_FILE;
for (const key of FEISHU_ENV_KEYS) delete process.env[key];
fs.writeFileSync(TOKEN_FILE, API_TOKEN, 'utf8');

const channelRoutes = require('../channel-routes');
const inbox = require('../inbox');
const { FeishuChannel, saveFeishuConfig } = require('../channels/feishu');

function makeResponse() {
  return {
    statusCode: null,
    body: '',
    headers: null,
    writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      this.headers = headers;
    },
    end(body = '') {
      this.body = body;
    }
  };
}

function sendJson(req, res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  return req.body || {};
}

after(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
  delete process.env.WORKSTATION_API_TOKEN_FILE;
  for (const key of FEISHU_ENV_KEYS) {
    if (originalFeishuEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalFeishuEnv[key];
  }
});

beforeEach(() => {
  fs.rmSync(path.join(TEST_DIR, 'channels'), { recursive: true, force: true });
});

describe('channel route authentication', () => {
  test('does not intercept unrelated routes', async () => {
    const response = makeResponse();
    const handled = await channelRoutes.handle(
      {
        url: '/api/todos',
        method: 'GET',
        headers: { authorization: `Bearer ${'b'.repeat(48)}` }
      },
      response,
      sendJson,
      readBody
    );

    assert.strictEqual(handled, false);
    assert.strictEqual(response.statusCode, null);
  });

  test('rejects an explicitly invalid API token and reports the route handled', async () => {
    const response = makeResponse();
    const handled = await channelRoutes.handle(
      {
        url: '/api/inbox',
        method: 'GET',
        headers: { authorization: `Bearer ${'b'.repeat(48)}` }
      },
      response,
      sendJson,
      readBody
    );

    assert.strictEqual(handled, true);
    assert.strictEqual(response.statusCode, 401);
    assert.deepStrictEqual(JSON.parse(response.body), { error: 'unauthorized' });
  });

  test('serves an authenticated inbox response and reports the route handled', async (t) => {
    const originalListInbox = inbox.listInbox;
    inbox.listInbox = () => [{ id: 'inb-test', status: 'pending' }];
    t.after(() => {
      inbox.listInbox = originalListInbox;
    });
    const response = makeResponse();

    const handled = await channelRoutes.handle(
      {
        url: '/api/inbox?filter=pending',
        method: 'GET',
        headers: { 'x-api-token': API_TOKEN }
      },
      response,
      sendJson,
      readBody
    );

    assert.strictEqual(handled, true);
    assert.strictEqual(response.statusCode, 200);
    assert.deepStrictEqual(JSON.parse(response.body), { items: [{ id: 'inb-test', status: 'pending' }] });
  });

  test('returns only presence flags for saved Feishu secrets', async () => {
    saveFeishuConfig({
      appId: 'cli_test',
      appSecret: 'raw-app-secret',
      verificationToken: 'raw-verify-token',
      encryptKey: 'raw-encrypt-key',
      mode: 'webhook',
      enabled: true,
      autoReply: false
    });
    const response = makeResponse();

    await channelRoutes.handle(
      {
        url: '/api/channels/feishu/config',
        method: 'GET',
        headers: { 'x-api-token': API_TOKEN }
      },
      response,
      sendJson,
      readBody
    );

    const body = JSON.parse(response.body);
    assert.deepStrictEqual(body, {
      appId: 'cli_test',
      mode: 'webhook',
      enabled: true,
      autoReply: false,
      hasAppSecret: true,
      hasVerifyToken: true,
      hasEncryptKey: true
    });
    assert.doesNotMatch(response.body, /raw-(?:app-secret|verify-token|encrypt-key)/);
  });

  test('does not echo Feishu secrets after saving them', async () => {
    const response = makeResponse();

    await channelRoutes.handle(
      {
        url: '/api/channels/feishu/config',
        method: 'POST',
        headers: { 'x-api-token': API_TOKEN },
        body: { appSecret: 'raw-app-secret', verificationToken: 'raw-verify-token', encryptKey: 'raw-encrypt-key' }
      },
      response,
      sendJson,
      readBody
    );

    assert.deepStrictEqual(JSON.parse(response.body), { ok: true });
    assert.doesNotMatch(response.body, /raw-(?:app-secret|verify-token|encrypt-key)/);
  });

  test('lets the Feishu webhook reach its own verification with an invalid API token', async () => {
    const response = makeResponse();
    const handled = await channelRoutes.handle(
      {
        url: '/api/channels/feishu/webhook',
        method: 'POST',
        headers: { authorization: `Bearer ${'b'.repeat(48)}` },
        body: { type: 'url_verification', challenge: 'challenge', token: 'wrong' }
      },
      response,
      sendJson,
      readBody
    );

    assert.strictEqual(handled, true);
    assert.strictEqual(response.statusCode, 403);
  });

  test('lets the generic webhook validate its own payload with an invalid API token', async () => {
    const response = makeResponse();
    const handled = await channelRoutes.handle(
      {
        url: '/api/channels/webhook/incoming',
        method: 'POST',
        headers: { authorization: `Bearer ${'b'.repeat(48)}` },
        body: {}
      },
      response,
      sendJson,
      readBody
    );

    assert.strictEqual(handled, true);
    assert.strictEqual(response.statusCode, 400);
    assert.deepStrictEqual(JSON.parse(response.body), { error: 'text/content/message field required' });
  });
});

describe('Feishu webhook verification', () => {
  test('rejects callbacks when verification is not configured', async () => {
    const channel = new FeishuChannel();
    const response = makeResponse();

    await channel.handleWebhook(
      { _parsedBody: { type: 'url_verification', challenge: 'challenge', token: 'wrong' } },
      response
    );

    assert.strictEqual(response.statusCode, 403);
  });

  test('rejects a wrong token and accepts a matching URL verification token', async () => {
    saveFeishuConfig({
      appId: 'cli_test',
      appSecret: 'app-secret',
      verificationToken: 'verify-token',
      mode: 'webhook'
    });
    const channel = new FeishuChannel();
    const wrongResponse = makeResponse();
    const validResponse = makeResponse();

    await channel.handleWebhook(
      { _parsedBody: { type: 'url_verification', challenge: 'challenge', token: 'wrong' } },
      wrongResponse
    );
    await channel.handleWebhook(
      { _parsedBody: { type: 'url_verification', challenge: 'challenge', token: 'verify-token' } },
      validResponse
    );

    assert.strictEqual(wrongResponse.statusCode, 401);
    assert.strictEqual(validResponse.statusCode, 200);
    assert.deepStrictEqual(JSON.parse(validResponse.body), { challenge: 'challenge' });
  });

  test('rejects an event whose header token does not match', async () => {
    saveFeishuConfig({
      appId: 'cli_test',
      appSecret: 'app-secret',
      verificationToken: 'verify-token',
      mode: 'webhook'
    });
    const channel = new FeishuChannel();
    const response = makeResponse();

    await channel.handleWebhook(
      {
        _parsedBody: {
          header: { event_type: 'im.message.receive_v1', token: 'wrong' },
          event: {}
        }
      },
      response
    );

    assert.strictEqual(response.statusCode, 401);
  });
});
