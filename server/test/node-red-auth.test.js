const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-node-red-auth-'));
const TOKEN_FILE = path.join(TEST_DIR, '.api-token');
const originalAdminPassword = process.env.NR_ADMIN_PASS;
process.env.WORKSTATION_API_TOKEN_FILE = TOKEN_FILE;
process.env.NR_ADMIN_PASS = 'canvas-test-password';

const settings = require('../../settings');
const flows = require('../../flows.json');

after(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_API_TOKEN_FILE;
  if (originalAdminPassword === undefined) delete process.env.NR_ADMIN_PASS;
  else process.env.NR_ADMIN_PASS = originalAdminPassword;
});

test('settings exposes the generated API token through Node-RED global context', () => {
  const token = settings.functionGlobalContext.workstationApiToken;

  assert.match(token, /^[a-f0-9]{48}$/);
  assert.strictEqual(fs.readFileSync(TOKEN_FILE, 'utf8'), token);
});

test('workflow admin endpoints accept the internal API token when canvas auth is enabled', () => {
  let continued = false;
  const response = {
    writeHead() {
      throw new Error('valid token must not be rejected');
    },
    end() {}
  };

  settings.httpAdminMiddleware(
    {
      url: '/inject/inject-test',
      headers: { 'x-api-token': settings.functionGlobalContext.workstationApiToken }
    },
    response,
    () => {
      continued = true;
    }
  );

  assert.strictEqual(continued, true);
});

test('workflow admin endpoints reject an invalid internal API token', () => {
  const response = {
    statusCode: null,
    body: '',
    writeHead(statusCode) {
      this.statusCode = statusCode;
    },
    end(body) {
      this.body = body;
    }
  };

  settings.httpAdminMiddleware({ url: '/flows', headers: { 'x-api-token': 'wrong-token' } }, response, () => {
    throw new Error('invalid token must not continue');
  });

  assert.strictEqual(response.statusCode, 401);
  assert.deepStrictEqual(JSON.parse(response.body), { error: 'unauthorized' });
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
