const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const auth = require('../lib/auth');

function makeTempTokenFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-auth-'));
  return {
    dir,
    file: path.join(dir, '.api-token')
  };
}

function makeResponse() {
  return {
    statusCode: null,
    headers: null,
    body: '',
    writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      this.headers = headers;
    },
    end(body = '') {
      this.body = body;
    }
  };
}

describe('API token persistence', () => {
  test('honors a process-level token file override for isolated runtimes', (t) => {
    const tokenPath = makeTempTokenFile();
    t.after(() => fs.rmSync(tokenPath.dir, { recursive: true, force: true }));
    const projectRoot = path.join(__dirname, '..', '..');
    const result = spawnSync(
      process.execPath,
      ['-e', "const auth=require('./server/lib/auth'); process.stdout.write(auth.TOKEN_FILE)"],
      {
        cwd: projectRoot,
        encoding: 'utf8',
        env: { ...process.env, WORKSTATION_API_TOKEN_FILE: tokenPath.file }
      }
    );

    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(result.stdout, tokenPath.file);
  });

  test('generates one stable 48-character hexadecimal token', (t) => {
    const tokenPath = makeTempTokenFile();
    t.after(() => fs.rmSync(tokenPath.dir, { recursive: true, force: true }));

    const first = auth.ensureToken({ tokenFile: tokenPath.file });
    const second = auth.ensureToken({ tokenFile: tokenPath.file });

    assert.match(first, /^[a-f0-9]{48}$/);
    assert.strictEqual(second, first);
    assert.strictEqual(fs.readFileSync(tokenPath.file, 'utf8'), first);
  });

  test('replaces an empty token file instead of accepting an empty credential', (t) => {
    const tokenPath = makeTempTokenFile();
    t.after(() => fs.rmSync(tokenPath.dir, { recursive: true, force: true }));
    fs.writeFileSync(tokenPath.file, '   ', 'utf8');

    const token = auth.ensureToken({ tokenFile: tokenPath.file });

    assert.match(token, /^[a-f0-9]{48}$/);
    assert.notStrictEqual(token, '');
  });
});

describe('API authentication', () => {
  test('accepts matching bearer and X-API-Token credentials', (t) => {
    const tokenPath = makeTempTokenFile();
    t.after(() => fs.rmSync(tokenPath.dir, { recursive: true, force: true }));
    fs.writeFileSync(tokenPath.file, 'a'.repeat(48), 'utf8');

    const bearerResponse = makeResponse();
    const xTokenResponse = makeResponse();

    assert.strictEqual(
      auth.checkAuth({ method: 'GET', headers: { authorization: `Bearer ${'a'.repeat(48)}` } }, bearerResponse, {
        tokenFile: tokenPath.file
      }),
      true
    );
    assert.strictEqual(
      auth.checkAuth({ method: 'GET', headers: { 'x-api-token': 'a'.repeat(48) } }, xTokenResponse, {
        tokenFile: tokenPath.file
      }),
      true
    );
    assert.strictEqual(bearerResponse.statusCode, null);
    assert.strictEqual(xTokenResponse.statusCode, null);
  });

  test('rejects an explicitly supplied invalid credential', (t) => {
    const tokenPath = makeTempTokenFile();
    t.after(() => fs.rmSync(tokenPath.dir, { recursive: true, force: true }));
    fs.writeFileSync(tokenPath.file, 'a'.repeat(48), 'utf8');
    const response = makeResponse();

    const allowed = auth.checkAuth(
      { method: 'GET', headers: { authorization: `Bearer ${'b'.repeat(48)}` } },
      response,
      { tokenFile: tokenPath.file }
    );

    assert.strictEqual(allowed, false);
    assert.strictEqual(response.statusCode, 401);
    assert.deepStrictEqual(JSON.parse(response.body), { error: 'unauthorized' });
  });

  test('keeps tokenless requests compatible during the transition and warns without a secret', (t) => {
    const tokenPath = makeTempTokenFile();
    t.after(() => fs.rmSync(tokenPath.dir, { recursive: true, force: true }));
    const warnings = [];
    const response = makeResponse();

    const allowed = auth.checkAuth({ method: 'GET', headers: { origin: 'http://localhost:1880' } }, response, {
      tokenFile: tokenPath.file,
      warn: (message) => warnings.push(message)
    });

    assert.strictEqual(allowed, true);
    assert.strictEqual(response.statusCode, null);
    assert.deepStrictEqual(warnings, ['[AUTH] Request without token from: http://localhost:1880']);
    assert.doesNotMatch(warnings[0], /^[a-f0-9]{48}$/);
  });

  test('allows preflight and separately verified webhook requests', () => {
    assert.strictEqual(auth.checkAuth({ method: 'OPTIONS', headers: {} }, makeResponse()), true);
    assert.strictEqual(auth.checkAuth({ method: 'POST', headers: {} }, makeResponse(), { webhook: true }), true);
  });
});

describe('CORS and path boundaries', () => {
  test('echoes only localhost HTTP origins', () => {
    assert.strictEqual(
      auth.corsHeaders({ headers: { origin: 'http://localhost:1880' } })['Access-Control-Allow-Origin'],
      'http://localhost:1880'
    );
    assert.strictEqual(
      auth.corsHeaders({ headers: { origin: 'https://127.0.0.1:1999' } })['Access-Control-Allow-Origin'],
      'https://127.0.0.1:1999'
    );
    assert.strictEqual(
      auth.corsHeaders({ headers: { origin: 'https://evil.example' } })['Access-Control-Allow-Origin'],
      'null'
    );
    assert.strictEqual(
      auth.corsHeaders({ headers: { origin: 'http://localhost.evil.example' } })['Access-Control-Allow-Origin'],
      'null'
    );
    assert.strictEqual(auth.corsHeaders({ headers: {} })['Access-Control-Allow-Origin'], 'null');
  });

  test('rejects traversal and protected Windows system paths', () => {
    assert.strictEqual(auth.isAllowedPath('C:\\Users\\alice\\Documents\\report.txt'), true);
    assert.strictEqual(auth.isAllowedPath('..\\secret.txt'), false);
    assert.strictEqual(auth.isAllowedPath('C:\\Users\\alice\\..\\secret.txt'), false);
    assert.strictEqual(auth.isAllowedPath('C:\\Windows\\System32\\config\\SAM'), false);
    assert.strictEqual(auth.isAllowedPath('C:\\System32\\drivers'), false);
    assert.strictEqual(auth.isAllowedPath(''), false);
  });
});
