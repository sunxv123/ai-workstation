const { test } = require('node:test');
const assert = require('node:assert/strict');

const news = require('../news');

const SOURCES = [
  { id: 'one', name: 'One', rss: 'https://feeds.example/one' },
  { id: 'two', name: 'Two', rss: 'https://feeds.example/two' },
  { id: 'three', name: 'Three', rss: 'https://feeds.example/three' }
];

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function response(items, feedTitle = 'Feed') {
  return { json: async () => ({ items, feed: { title: feedTitle } }) };
}

test('news requests all sources before any source finishes', async () => {
  assert.strictEqual(typeof news.createNewsService, 'function');
  const pending = SOURCES.map(() => deferred());
  const started = [];
  const service = news.createNewsService({
    loadSources: () => SOURCES,
    fetchImpl: (url) => {
      const index = started.length;
      started.push(url);
      return pending[index].promise;
    },
    now: () => 1000
  });

  const resultPromise = service.fetchNews();
  await Promise.resolve();
  assert.strictEqual(started.length, 3);

  pending[0].resolve(response([{ title: 'one', pubDate: '2026-01-01' }]));
  pending[1].resolve(response([{ title: 'two', pubDate: '2026-01-02' }]));
  pending[2].resolve(response([{ title: 'three', pubDate: '2026-01-03' }]));
  const result = await resultPromise;

  assert.deepStrictEqual(
    result.map((item) => item.title),
    ['three', 'two', 'one']
  );
});

test('one failed news source does not fail the aggregate', async () => {
  assert.strictEqual(typeof news.createNewsService, 'function');
  let call = 0;
  const service = news.createNewsService({
    loadSources: () => SOURCES.slice(0, 2),
    fetchImpl: async () => {
      call++;
      if (call === 1) throw new Error('feed unavailable');
      return response([{ title: 'survivor', link: '/story', pubDate: '2026-01-02' }], 'Backup');
    },
    now: () => 1000
  });

  const result = await service.fetchNews();

  assert.strictEqual(result.length, 1);
  assert.deepStrictEqual(result[0], {
    cat: 'Two',
    title: 'survivor',
    link: '/story',
    date: '2026-01-02',
    source: 'Backup'
  });
});

test('news cache avoids fetches within five minutes and refreshes at expiry', async () => {
  assert.strictEqual(typeof news.createNewsService, 'function');
  let time = 1000;
  let fetchCalls = 0;
  const service = news.createNewsService({
    loadSources: () => SOURCES.slice(0, 1),
    fetchImpl: async () => {
      fetchCalls++;
      return response([{ title: 'story-' + fetchCalls, pubDate: '2026-01-01' }]);
    },
    now: () => time,
    ttlMs: 300000
  });

  const first = await service.fetchNews();
  time = 300999;
  const cached = await service.fetchNews();
  assert.deepStrictEqual(cached, first);
  assert.strictEqual(fetchCalls, 1);

  time = 301000;
  const refreshed = await service.fetchNews();
  assert.strictEqual(fetchCalls, 2);
  assert.strictEqual(refreshed[0].title, 'story-2');
});

test('news cache is populated only after all source requests settle', async () => {
  assert.strictEqual(typeof news.createNewsService, 'function');
  const pending = deferred();
  let fetchCalls = 0;
  const service = news.createNewsService({
    loadSources: () => SOURCES.slice(0, 1),
    fetchImpl: () => {
      fetchCalls++;
      return pending.promise;
    },
    now: () => 1000
  });

  const first = service.fetchNews();
  const second = service.fetchNews();
  assert.strictEqual(fetchCalls, 2);

  pending.resolve(response([]));
  await Promise.all([first, second]);
  await service.fetchNews();
  assert.strictEqual(fetchCalls, 2);
});
