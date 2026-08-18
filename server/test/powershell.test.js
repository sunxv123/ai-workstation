const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const files = require('../files');
const running = require('../running');
const apiRoutes = require('../api-routes');

const hostileValue = `C:\\Temp\\quote'\" | Write-Output hacked; $(Get-Process)`;

test('openPath passes hostile path text only as an explorer argument', async () => {
  assert.ok(files.openPath.length >= 2, 'openPath must accept an injected process executor');

  let invocation;
  const child = new EventEmitter();
  child.unref = () => {};
  const spawnProcess = (file, args, options) => {
    invocation = { file, args, options };
    return child;
  };

  await files.openPath(hostileValue, spawnProcess);

  assert.strictEqual(invocation.file, 'explorer.exe');
  assert.deepStrictEqual(invocation.args, [hostileValue]);
  assert.strictEqual(invocation.options.shell, undefined);
});

test('activate passes a validated pid through the environment to a static PowerShell script', async () => {
  assert.ok(running.activate.length >= 3, 'activate must accept an injected process executor');

  let invocation;
  const execProcess = (file, args, options, callback) => {
    invocation = { file, args, options };
    callback(null, 'OK');
  };

  const result = await running.activate(321, undefined, execProcess);
  const commandIndex = invocation.args.indexOf('-Command');
  const script = invocation.args[commandIndex + 1];

  assert.deepStrictEqual(result, { ok: true });
  assert.strictEqual(invocation.file, 'powershell');
  assert.ok(commandIndex >= 0);
  assert.strictEqual(invocation.args[commandIndex + 2], undefined);
  assert.strictEqual(invocation.options.env.WORKSTATION_ACTIVATE_PID, '321');
  assert.match(script, /\$env:WORKSTATION_ACTIVATE_PID/);
  assert.doesNotMatch(script, /321/);
});

test('activate rejects hostile pid and handle values before process execution', async () => {
  assert.ok(running.activate.length >= 3, 'activate must accept an injected process executor');

  let calls = 0;
  const execProcess = () => {
    calls++;
  };

  await assert.rejects(running.activate(hostileValue, undefined, execProcess), /invalid pid/);
  await assert.rejects(running.activate(321, hostileValue, execProcess), /invalid hwnd/);
  assert.strictEqual(calls, 0);
});

test('shutdown uses a constant encoded script and a validated pid environment value', () => {
  assert.strictEqual(typeof apiRoutes.createShutdownInvocation, 'function');

  const first = apiRoutes.createShutdownInvocation(321);
  const second = apiRoutes.createShutdownInvocation(654);
  const encodedIndex = first.args.indexOf('-EncodedCommand');
  const decoded = Buffer.from(first.args[encodedIndex + 1], 'base64').toString('utf16le');

  assert.strictEqual(first.file, 'powershell');
  assert.ok(encodedIndex >= 0);
  assert.strictEqual(first.args.includes('-Command'), false);
  assert.strictEqual(first.args[encodedIndex + 1], second.args[encodedIndex + 1]);
  assert.strictEqual(first.options.env.WORKSTATION_CURRENT_PID, '321');
  assert.strictEqual(second.options.env.WORKSTATION_CURRENT_PID, '654');
  assert.match(decoded, /\$env:WORKSTATION_CURRENT_PID/);
  assert.doesNotMatch(decoded, /321|654/);
  assert.throws(() => apiRoutes.createShutdownInvocation(hostileValue), /invalid pid/);
});
