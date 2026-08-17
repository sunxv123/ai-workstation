const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const path = require('path');

test('api-server can be imported without listening and exposes a server factory', () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const result = spawnSync(
    process.execPath,
    ['-e', "const api=require('./api-server'); process.exit(typeof api.createApiServer === 'function' ? 0 : 1)"],
    {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 3000
    }
  );

  assert.strictEqual(result.status, 0, result.stderr || result.stdout || `child status ${result.status}`);
});
