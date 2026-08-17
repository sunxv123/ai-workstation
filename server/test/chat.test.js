const { after, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const chat = require('../chat');

const CONFIG_FILE = path.join(__dirname, '..', '..', 'data', 'config.json');
const originalReadFileSync = fs.readFileSync;
const originalWriteFileSync = fs.writeFileSync;
const originalMkdirSync = fs.mkdirSync;
let configJson = '{}';

fs.readFileSync = function readFileSync(file, ...args) {
  if (path.resolve(file) === path.resolve(CONFIG_FILE)) return configJson;
  return originalReadFileSync.call(this, file, ...args);
};
fs.writeFileSync = function writeFileSync(file, data, ...args) {
  if (path.resolve(file) === path.resolve(CONFIG_FILE)) {
    configJson = String(data);
    return;
  }
  return originalWriteFileSync.call(this, file, data, ...args);
};
fs.mkdirSync = function mkdirSync(dir, ...args) {
  if (path.resolve(dir) === path.dirname(path.resolve(CONFIG_FILE))) return dir;
  return originalMkdirSync.call(this, dir, ...args);
};

after(() => {
  fs.readFileSync = originalReadFileSync;
  fs.writeFileSync = originalWriteFileSync;
  fs.mkdirSync = originalMkdirSync;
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
    assert.deepStrictEqual(JSON.parse(configJson), {});
  });

  test('continues to accept alphanumeric, underscore, and hyphen segments', () => {
    configJson = '{}';

    chat.saveConfig({ 'providers.claude-1.apiKey': 'test-key' });

    assert.strictEqual(JSON.parse(configJson).providers['claude-1'].apiKey, 'test-key');
  });
});
