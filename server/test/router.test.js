const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const { createRouter } = require('../lib/router');

function request(method, url) {
  return { method, url };
}

describe('createRouter', () => {
  test('dispatches an exact route and reports it handled', async () => {
    let calls = 0;
    const dispatch = createRouter([
      {
        method: 'GET',
        path: '/api/tasks',
        handler: async () => {
          calls++;
        }
      }
    ]);

    const handled = await dispatch(request('GET', '/api/tasks?filter=open'), {}, {});

    assert.strictEqual(handled, true);
    assert.strictEqual(calls, 1);
  });

  test('extracts named path segments into context.params', async () => {
    let received;
    const dispatch = createRouter([
      {
        method: 'POST',
        path: '/api/tasks/:id/toggle',
        handler: async (req, res, context) => {
          received = context.params;
        }
      }
    ]);

    await dispatch(request('POST', '/api/tasks/task-42/toggle'), {}, {});

    assert.deepStrictEqual(received, { id: 'task-42' });
  });

  test('does not dispatch when the HTTP method differs', async () => {
    let called = false;
    const dispatch = createRouter([
      {
        method: 'GET',
        path: '/api/tasks',
        handler: async () => {
          called = true;
        }
      }
    ]);

    const handled = await dispatch(request('DELETE', '/api/tasks'), {}, {});

    assert.strictEqual(handled, false);
    assert.strictEqual(called, false);
  });

  test('decodes URI-encoded parameter values', async () => {
    let id;
    const dispatch = createRouter([
      {
        method: 'GET',
        path: '/api/tasks/:id',
        handler: async (req, res, context) => {
          id = context.params.id;
        }
      }
    ]);

    await dispatch(request('GET', '/api/tasks/%E4%BB%BB%E5%8A%A1%201'), {}, {});

    assert.strictEqual(id, '任务 1');
  });

  test('uses the first matching route in declaration order', async () => {
    const calls = [];
    const dispatch = createRouter([
      {
        method: 'GET',
        path: '/api/tasks/special',
        handler: async () => {
          calls.push('exact');
        }
      },
      {
        method: 'GET',
        path: '/api/tasks/:id',
        handler: async () => {
          calls.push('dynamic');
        }
      }
    ]);

    await dispatch(request('GET', '/api/tasks/special'), {}, {});

    assert.deepStrictEqual(calls, ['exact']);
  });

  test('treats punctuation in static path segments literally', async () => {
    let calls = 0;
    const dispatch = createRouter([
      {
        method: 'GET',
        path: '/api/v1.0/items/:id',
        handler: async () => {
          calls++;
        }
      }
    ]);

    const similar = await dispatch(request('GET', '/api/v1X0/items/1'), {}, {});
    const exact = await dispatch(request('GET', '/api/v1.0/items/1'), {}, {});

    assert.strictEqual(similar, false);
    assert.strictEqual(exact, true);
    assert.strictEqual(calls, 1);
  });

  test('returns false for an unmatched path', async () => {
    const dispatch = createRouter([{ method: 'GET', path: '/api/tasks', handler: async () => {} }]);

    assert.strictEqual(await dispatch(request('GET', '/api/missing'), {}, {}), false);
  });
});
