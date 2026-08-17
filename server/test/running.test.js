const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const path = require('node:path');

const running = require('../running');

const WINDOWS = [
  { pid: 41, name: 'Code', title: 'Editor', hwnd: 101, area: 20000, hung: 0 },
  { pid: 41, name: 'Code', title: 'Small', hwnd: 102, area: 5000, hung: 0 }
];
const KNOWN_APPS = [{ name: 'Visual Studio Code', path: 'C:\\Tools\\Code.exe' }];

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('bundled winact --list emits a UTF-8 JSON array', { skip: process.platform !== 'win32' }, async () => {
  const executable = path.join(__dirname, '..', 'winact.exe');
  const stdout = await new Promise((resolve, reject) => {
    execFile(executable, ['--list'], { encoding: 'utf8', windowsHide: true }, (error, output) => {
      if (error) return reject(error);
      resolve(output);
    });
  });

  assert.ok(Array.isArray(JSON.parse(stdout)));
});

test('cold running lookup uses winact and maps the largest known window', async () => {
  assert.strictEqual(typeof running.createRunningService, 'function');
  let nativeCalls = 0;
  const service = running.createRunningService({
    listNative: async () => {
      nativeCalls++;
      return WINDOWS;
    },
    listFallback: async () => {
      throw new Error('fallback should not run');
    },
    now: () => 1000
  });

  const result = await service.listRunning(KNOWN_APPS);

  assert.strictEqual(nativeCalls, 1);
  assert.deepStrictEqual(result, [
    {
      pid: 41,
      name: 'Code',
      title: 'Editor',
      hwnd: 101,
      hung: false,
      app: 'Visual Studio Code'
    }
  ]);
});

test('running cache hits within two seconds and refreshes at expiry', async () => {
  assert.strictEqual(typeof running.createRunningService, 'function');
  let time = 1000;
  let nativeCalls = 0;
  const service = running.createRunningService({
    listNative: async () => {
      nativeCalls++;
      return WINDOWS;
    },
    listFallback: async () => [],
    now: () => time,
    ttlMs: 2000
  });

  await service.listRunning(KNOWN_APPS);
  time = 2999;
  await service.listRunning(KNOWN_APPS);
  assert.strictEqual(nativeCalls, 1);

  time = 3000;
  await service.listRunning(KNOWN_APPS);
  assert.strictEqual(nativeCalls, 2);
});

test('concurrent running lookups share one in-flight discovery', async () => {
  assert.strictEqual(typeof running.createRunningService, 'function');
  const pending = deferred();
  let nativeCalls = 0;
  const service = running.createRunningService({
    listNative: () => {
      nativeCalls++;
      return pending.promise;
    },
    listFallback: async () => [],
    now: () => 1000
  });

  const first = service.listRunning(KNOWN_APPS);
  const second = service.listRunning([]);
  assert.strictEqual(nativeCalls, 1);

  pending.resolve(WINDOWS);
  const [known, unknown] = await Promise.all([first, second]);
  assert.strictEqual(known[0].app, 'Visual Studio Code');
  assert.strictEqual(unknown[0].app, null);
});

test('winact failure falls back to PowerShell and caches the result', async () => {
  assert.strictEqual(typeof running.createRunningService, 'function');
  let nativeCalls = 0;
  let fallbackCalls = 0;
  const service = running.createRunningService({
    listNative: async () => {
      nativeCalls++;
      throw new Error('winact unavailable');
    },
    listFallback: async () => {
      fallbackCalls++;
      return WINDOWS;
    },
    now: () => 1000
  });

  const first = await service.listRunning(KNOWN_APPS);
  const second = await service.listRunning(KNOWN_APPS);

  assert.deepStrictEqual(second, first);
  assert.strictEqual(nativeCalls, 1);
  assert.strictEqual(fallbackCalls, 1);
});

test('failed native and fallback discovery is not cached', async () => {
  assert.strictEqual(typeof running.createRunningService, 'function');
  let fallbackCalls = 0;
  const service = running.createRunningService({
    listNative: async () => {
      throw new Error('winact unavailable');
    },
    listFallback: async () => {
      fallbackCalls++;
      throw new Error('PowerShell failed');
    },
    now: () => 1000
  });

  await assert.rejects(service.listRunning([]), /PowerShell failed/);
  await assert.rejects(service.listRunning([]), /PowerShell failed/);
  assert.strictEqual(fallbackCalls, 2);
});
