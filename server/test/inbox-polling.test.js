const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const { createInboxPoller } = require('../../public/js/inbox');

function fakeScheduler() {
  const scheduled = [];
  return {
    scheduled,
    setTimeoutFn(callback, delay) {
      scheduled.push({ callback, delay });
      return scheduled.length;
    },
    clearTimeoutFn() {},
    async runNext() {
      const next = scheduled.shift();
      await next.callback();
    }
  };
}

describe('inbox polling', () => {
  test('doubles the delay after failures and caps it at five minutes', async () => {
    const scheduler = fakeScheduler();
    const warnings = [];
    const poller = createInboxPoller(
      async () => {
        throw new Error('offline');
      },
      {
        ...scheduler,
        warn: (message) => warnings.push(message)
      }
    );

    poller.start();
    assert.strictEqual(scheduler.scheduled[0].delay, 30000);

    const expectedDelays = [60000, 120000, 240000, 300000, 300000];
    for (const delay of expectedDelays) {
      await scheduler.runNext();
      assert.strictEqual(scheduler.scheduled[0].delay, delay);
    }
    assert.strictEqual(poller.getState().consecutiveErrors, 5);
    assert.match(warnings.at(-1), /5x.*300000ms/);
  });

  test('resets to fast polling after a successful response with pending items', async () => {
    const scheduler = fakeScheduler();
    let fail = true;
    const poller = createInboxPoller(
      async () => {
        if (fail) throw new Error('offline');
        return { hasPendingItems: true };
      },
      { ...scheduler, warn() {} }
    );

    poller.start();
    await scheduler.runNext();
    assert.strictEqual(scheduler.scheduled[0].delay, 60000);

    fail = false;
    await scheduler.runNext();
    assert.strictEqual(scheduler.scheduled[0].delay, 5000);
    assert.deepStrictEqual(poller.getState(), { pollDelay: 5000, consecutiveErrors: 0, running: true });
  });

  test('slows successful idle polling without exceeding 30 seconds', async () => {
    const scheduler = fakeScheduler();
    const poller = createInboxPoller(async () => ({ hasPendingItems: false }), scheduler);

    poller.start();
    const expectedDelays = [7500, 11250, 16875, 25312.5, 30000, 30000];
    for (const delay of expectedDelays) {
      await scheduler.runNext();
      assert.strictEqual(scheduler.scheduled[0].delay, delay);
    }
  });
});
