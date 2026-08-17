const { after, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-chat-'));
process.env.WORKSTATION_DATA_DIR = TEST_DIR;
const chat = require('../chat');

const CONFIG_FILE = path.join(TEST_DIR, 'config.json');

function readPersistedConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

after(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
  delete Object.prototype.polluted;
});

describe('saveConfig path validation', () => {
  test('rejects prototype-chain and malformed path segments without pollution', () => {
    const invalidKeys = [
      'providers.__proto__.polluted',
      'providers.constructor.prototype.polluted',
      'providers..apiKey',
      'providers.bad$key.apiKey'
    ];

    try {
      for (const key of invalidKeys) {
        assert.throws(() => chat.saveConfig({ [key]: 'unsafe' }), /invalid config key/);
      }
    } finally {
      delete Object.prototype.polluted;
    }

    assert.strictEqual(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted'), false);
    assert.deepStrictEqual(readPersistedConfig(), {});
  });

  test('continues to accept alphanumeric, underscore, and hyphen segments', () => {
    chat.saveConfig({ 'providers.claude-1.apiKey': 'test-key' });

    assert.strictEqual(readPersistedConfig().providers['claude-1'].apiKey, 'test-key');
  });
});
