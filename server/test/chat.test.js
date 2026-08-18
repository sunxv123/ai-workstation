const { after, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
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

function resetConfig() {
  fs.rmSync(CONFIG_FILE, { force: true });
}

function useSecret(t, secret = 'fixed-test-secret') {
  const original = process.env.AES_SECRET;
  process.env.AES_SECRET = secret;
  t.after(() => {
    if (original === undefined) delete process.env.AES_SECRET;
    else process.env.AES_SECRET = original;
  });
}

function legacyEncrypt(value, secret) {
  const key = crypto.createHash('sha256').update(secret, 'utf8').digest();
  const iv = Buffer.alloc(16, 7);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `enc:${iv.toString('base64')}:${ciphertext.toString('base64')}`;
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

describe('API key authenticated encryption', () => {
  test('saves GCM ciphertext and decrypts it on load', (t) => {
    resetConfig();
    useSecret(t);

    chat.saveConfig({ 'providers.qwen.apiKey': 'sk-test-round-trip' });

    const stored = readPersistedConfig().providers.qwen.apiKey;
    assert.match(stored, /^gcm:[^:]+:[^:]+:[^:]+$/);
    assert.strictEqual(stored.includes('sk-test-round-trip'), false);
    assert.strictEqual(chat.loadConfig().providers.qwen.apiKey, 'sk-test-round-trip');
  });

  test('uses a fresh nonce when saving the same key twice', (t) => {
    resetConfig();
    useSecret(t);

    chat.saveConfig({ 'providers.qwen.apiKey': 'same-key' });
    const first = readPersistedConfig().providers.qwen.apiKey;
    chat.saveConfig({ 'providers.qwen.apiKey': 'same-key' });
    const second = readPersistedConfig().providers.qwen.apiKey;

    assert.notStrictEqual(first.split(':')[1], second.split(':')[1]);
    assert.notStrictEqual(first, second);
  });

  test('rejects a ciphertext whose authentication tag was changed', (t) => {
    resetConfig();
    useSecret(t);
    chat.saveConfig({ 'providers.qwen.apiKey': 'tamper-target' });
    const config = readPersistedConfig();
    const parts = config.providers.qwen.apiKey.split(':');
    assert.strictEqual(parts[0], 'gcm');
    parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    config.providers.qwen.apiKey = parts.join(':');
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config), 'utf8');

    assert.strictEqual(chat.loadConfig().providers.qwen.apiKey, '');
  });

  test('rejects GCM ciphertext when the configured secret is wrong', (t) => {
    resetConfig();
    useSecret(t);
    chat.saveConfig({ 'providers.qwen.apiKey': 'secret-value' });

    process.env.AES_SECRET = 'wrong-test-secret';

    assert.strictEqual(chat.loadConfig().providers.qwen.apiKey, '');
  });

  test('decrypts legacy CBC values and writes GCM on the next key save', (t) => {
    resetConfig();
    const secret = 'fixed-test-secret';
    useSecret(t, secret);
    fs.writeFileSync(
      CONFIG_FILE,
      JSON.stringify({
        providers: { qwen: { apiKey: legacyEncrypt('legacy-key', secret) } }
      }),
      'utf8'
    );

    assert.strictEqual(chat.loadConfig().providers.qwen.apiKey, 'legacy-key');
    chat.saveConfig({ 'providers.qwen.apiKey': 'legacy-key' });

    assert.match(readPersistedConfig().providers.qwen.apiKey, /^gcm:/);
  });
});
