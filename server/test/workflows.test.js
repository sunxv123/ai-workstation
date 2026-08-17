const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const { createWorkflowService } = require('../workflows');

function fixture() {
  return [
    { id: 'tab-1', type: 'tab', label: 'Launch tools', disabled: false },
    { id: 'inject-1', type: 'inject', z: 'tab-1' },
    { id: 'fn-1', type: 'function', z: 'tab-1' },
    { id: 'tab-2', type: 'tab', disabled: true },
    { id: 'fn-2', type: 'function', z: 'tab-2' }
  ];
}

describe('workflow abstraction', () => {
  test('maps adapter definitions to stable workflow records', () => {
    const service = createWorkflowService({ readDefinition: fixture });

    assert.deepStrictEqual(service.list(), [
      {
        id: 'tab-1',
        name: 'Launch tools',
        nodeCount: 2,
        disabled: false,
        injectId: 'inject-1',
        triggerable: true
      },
      {
        id: 'tab-2',
        name: '未命名工作流',
        nodeCount: 1,
        disabled: true,
        injectId: null,
        triggerable: false
      }
    ]);
  });

  test('returns an empty list when the adapter definition cannot be read', () => {
    const service = createWorkflowService({
      readDefinition() {
        throw new Error('unreadable');
      }
    });

    assert.deepStrictEqual(service.list(), []);
  });

  test('triggers the adapter node with string parameters and API authentication', async () => {
    const requests = [];
    const service = createWorkflowService({
      readDefinition: fixture,
      ensureApiToken: () => 'test-token',
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return { ok: true, status: 200 };
      }
    });

    assert.deepStrictEqual(await service.trigger('tab-1', { name: 'project-x', count: 2 }), { ok: true });
    assert.strictEqual(requests[0].url, 'http://localhost:1880/admin/inject/inject-1');
    assert.deepStrictEqual(requests[0].options.headers, {
      'Content-Type': 'application/json',
      'X-API-Token': 'test-token'
    });
    assert.deepStrictEqual(JSON.parse(requests[0].options.body), {
      __user_inject_props__: [
        { p: 'name', v: 'project-x', vt: 'str' },
        { p: 'count', v: '2', vt: 'str' }
      ]
    });
  });

  test('distinguishes missing and non-triggerable workflows', async () => {
    const service = createWorkflowService({ readDefinition: fixture });

    await assert.rejects(service.trigger('missing'), (error) => error.code === 'WORKFLOW_NOT_FOUND');
    await assert.rejects(service.trigger('tab-2'), (error) => error.code === 'WORKFLOW_NOT_TRIGGERABLE');
  });

  test('reports an upstream trigger failure with a gateway status', async () => {
    const service = createWorkflowService({
      readDefinition: fixture,
      fetchImpl: async () => ({ ok: false, status: 503 })
    });

    await assert.rejects(service.trigger('tab-1'), (error) => error.statusCode === 502 && /503/.test(error.message));
  });

  test('launcher merges defaults with per-call overrides', async () => {
    let body;
    const service = createWorkflowService({
      readDefinition: fixture,
      fetchImpl: async (_url, options) => {
        body = JSON.parse(options.body);
        return { ok: true, status: 200 };
      }
    });
    const launch = service.createLauncher('tab-1', { name: 'default', mode: 'safe' });

    await launch({ name: 'override' });

    assert.deepStrictEqual(body.__user_inject_props__, [
      { p: 'name', v: 'override', vt: 'str' },
      { p: 'mode', v: 'safe', vt: 'str' }
    ]);
  });

  test('deploys and persists complete adapter definitions through one boundary', async () => {
    const writes = [];
    const requests = [];
    const definition = fixture();
    const service = createWorkflowService({
      writeDefinition: (value) => writes.push(value),
      ensureApiToken: () => 'test-token',
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return { ok: true, status: 204 };
      }
    });

    service.saveDefinition(definition);
    assert.deepStrictEqual(writes, [definition]);
    assert.deepStrictEqual(await service.deployDefinition(definition), { ok: true });
    assert.strictEqual(requests[0].url, 'http://localhost:1880/admin/flows');
    assert.deepStrictEqual(JSON.parse(requests[0].options.body), definition);
  });
});
