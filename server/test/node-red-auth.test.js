const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-node-red-auth-'));
const TOKEN_FILE = path.join(TEST_DIR, '.api-token');
process.env.WORKSTATION_API_TOKEN_FILE = TOKEN_FILE;

const settings = require('../../settings');
const flows = require('../../flows.json');

after(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_API_TOKEN_FILE;
});

test('settings exposes the generated API token through Node-RED global context', () => {
  const token = settings.functionGlobalContext.workstationApiToken;

  assert.match(token, /^[a-f0-9]{48}$/);
  assert.strictEqual(fs.readFileSync(TOKEN_FILE, 'utf8'), token);
});

test('every API request flow supplies the global API token through msg.headers', () => {
  const token = settings.functionGlobalContext.workstationApiToken;
  const requestNodes = flows.filter(
    (node) => node.type === 'http request' && /^http:\/\/localhost:1999\/api\//.test(node.url)
  );
  assert.ok(requestNodes.length > 0);

  for (const requestNode of requestNodes) {
    const incoming = flows.filter((node) => (node.wires || []).flat().includes(requestNode.id));
    assert.strictEqual(incoming.length, 1, `${requestNode.id} must have one token-setting predecessor`);
    assert.strictEqual(incoming[0].type, 'function', `${requestNode.id} predecessor must be a Function node`);

    const execute = vm.runInNewContext(`(function (msg, global) { ${incoming[0].func}\n})`);
    const result = execute(
      { name: 'test-project', payload: { root: 'C:\\Temp\\project' } },
      {
        get(name) {
          assert.strictEqual(name, 'workstationApiToken');
          return token;
        }
      }
    );

    assert.strictEqual(result.headers['X-API-Token'], token, `${requestNode.id} must send X-API-Token`);
  }
});
