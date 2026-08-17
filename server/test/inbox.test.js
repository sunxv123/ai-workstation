const { after, beforeEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-inbox-'));
const TOKEN_FILE = path.join(TEST_DIR, '.api-token');
const API_TOKEN = 'd'.repeat(48);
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

const channelRoutes = require('../channel-routes');
const inbox = require('../inbox');
const { loadFeishuConfig, saveFeishuConfig } = require('../channels/feishu');

function message(index) {
  return {
    channel: 'webhook',
    messageId: `message-${index}`,
    senderName: 'tester',
    text: `task ${index}`,
    timestamp: index,
    metadata: { index }
  };
}

function parsed(index) {
  return {
    title: `task ${index}`,
    description: '',
    assignee: '',
    deadline: '',
    priority: 'medium',
    tags: [],
    confidence: 0.9,
    reason: 'test'
  };
}

function makeResponse() {
  return {
    statusCode: null,
    body: '',
    writeHead(statusCode) {
      this.statusCode = statusCode;
    },
    end(body = '') {
      this.body = body;
    }
  };
}

function sendJson(req, res, statusCode, data) {
  res.writeHead(statusCode);
  res.end(JSON.stringify(data));
}

after(() => {
  fs.mkdirSync = originalFs.mkdirSync;
  fs.renameSync = originalFs.renameSync;
  fs.unlinkSync = originalFs.unlinkSync;
  fs.writeFileSync = originalFs.writeFileSync;
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
  delete process.env.WORKSTATION_API_TOKEN_FILE;
});

beforeEach(() => {
  for (const entry of fs.readdirSync(TEST_DIR)) {
    if (entry !== '.api-token') fs.rmSync(path.join(TEST_DIR, entry), { recursive: true, force: true });
  }
});

describe('Feature A shared persistence', () => {
  test('retains 20 inbox items added from concurrent callers', async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        Promise.resolve().then(() => inbox.addInboxItem(message(index), parsed(index)))
      )
    );

    const items = inbox.listInbox('all');
    assert.strictEqual(items.length, 20);
    assert.strictEqual(new Set(items.map((item) => item.id)).size, 20);
    assert.deepStrictEqual(
      items.map((item) => item.sourceMessageId).sort(),
      Array.from({ length: 20 }, (_, index) => `message-${index}`).sort()
    );
  });

  test('retains fields from separate inbox settings updates', async () => {
    await Promise.all([
      Promise.resolve().then(() => inbox.saveSettings({ mode: 'auto' })),
      Promise.resolve().then(() => inbox.saveSettings({ expireHours: 24 })),
      Promise.resolve().then(() => inbox.saveSettings({ confidenceThreshold: 0.7 }))
    ]);

    assert.deepStrictEqual(inbox.loadSettings(), {
      mode: 'auto',
      expireHours: 24,
      confidenceThreshold: 0.7
    });
  });

  test('retains fields from separate Feishu config updates', async () => {
    await Promise.all([
      Promise.resolve().then(() => saveFeishuConfig({ appId: 'cli_test' })),
      Promise.resolve().then(() => saveFeishuConfig({ appSecret: 'app-secret' })),
      Promise.resolve().then(() => saveFeishuConfig({ verificationToken: 'verify-token' }))
    ]);

    const config = loadFeishuConfig();
    assert.strictEqual(config.appId, 'cli_test');
    assert.strictEqual(config.appSecret, 'app-secret');
    assert.strictEqual(config.verificationToken, 'verify-token');
  });

  test('delete route removes an item from the configured inbox file', async () => {
    const item = inbox.addInboxItem(message(1), parsed(1));
    const response = makeResponse();

    const handled = await channelRoutes.handle(
      {
        url: `/api/inbox/${item.id}`,
        method: 'DELETE',
        headers: { 'x-api-token': API_TOKEN }
      },
      response,
      sendJson,
      async () => ({})
    );

    assert.strictEqual(handled, true);
    assert.strictEqual(response.statusCode, 200);
    assert.deepStrictEqual(inbox.listInbox('all'), []);
  });

  test('Feature A modules have no local or inline JSON file helpers', () => {
    const inboxSource = fs.readFileSync(path.join(__dirname, '..', 'inbox.js'), 'utf8');
    const feishuSource = fs.readFileSync(path.join(__dirname, '..', 'channels', 'feishu.js'), 'utf8');
    const routesSource = fs.readFileSync(path.join(__dirname, '..', 'channel-routes.js'), 'utf8');

    assert.doesNotMatch(inboxSource, /function (?:readJson|writeJson)\s*\(/);
    assert.doesNotMatch(feishuSource, /function (?:readJson|writeJson)\s*\(/);
    assert.doesNotMatch(routesSource, /readFileSync|writeFileSync/);
  });
});
