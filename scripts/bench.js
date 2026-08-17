const fs = require('fs');
const os = require('os');
const path = require('path');
const { performance } = require('perf_hooks');

const files = require('../server/files');
const { createNewsService } = require('../server/news');
const { createRunningService } = require('../server/running');

function elapsed(startedAt) {
  return Math.round((performance.now() - startedAt) * 100) / 100;
}

async function benchSearch() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-bench-'));
  try {
    for (let index = 0; index < 50; index++) {
      const directory = path.join(root, 'folder-' + index);
      fs.mkdirSync(directory);
      fs.writeFileSync(path.join(directory, 'needle-' + index + '.txt'), '', 'utf8');
    }
    let yielded = false;
    setImmediate(() => {
      yielded = true;
    });
    const startedAt = performance.now();
    const results = await files.searchFiles('needle', root, 50, 2000);
    if (!yielded || results.length !== 50) throw new Error('search responsiveness benchmark failed');
    return { name: 'search', milliseconds: elapsed(startedAt), results: results.length, yielded };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

async function benchRunning() {
  let discoveries = 0;
  const service = createRunningService({
    listNative: async () => {
      discoveries++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return [];
    },
    listFallback: async () => []
  });
  const coldStartedAt = performance.now();
  await service.listRunning([]);
  const coldMilliseconds = elapsed(coldStartedAt);
  const hotStartedAt = performance.now();
  await service.listRunning([]);
  const hotMilliseconds = elapsed(hotStartedAt);
  if (discoveries !== 1) throw new Error('running cache benchmark failed');
  return { name: 'running', coldMilliseconds, hotMilliseconds, discoveries };
}

async function benchNews() {
  const sources = Array.from({ length: 6 }, (_, index) => ({
    id: String(index),
    name: 'Feed ' + index,
    rss: 'https://feeds.example/' + index
  }));
  let fetches = 0;
  const service = createNewsService({
    loadSources: () => sources,
    fetchImpl: async () => {
      fetches++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { json: async () => ({ items: [] }) };
    }
  });
  const coldStartedAt = performance.now();
  await service.fetchNews();
  const coldMilliseconds = elapsed(coldStartedAt);
  const hotStartedAt = performance.now();
  await service.fetchNews();
  const hotMilliseconds = elapsed(hotStartedAt);
  if (fetches !== sources.length) throw new Error('news cache benchmark failed');
  return { name: 'news', coldMilliseconds, hotMilliseconds, fetches };
}

const BENCHMARKS = {
  '--search': benchSearch,
  '--running': benchRunning,
  '--news': benchNews
};

async function main() {
  const selected = process.argv.slice(2);
  const runners = selected.length
    ? selected.map((flag) => {
        if (!BENCHMARKS[flag]) throw new Error('unknown benchmark: ' + flag);
        return BENCHMARKS[flag];
      })
    : Object.values(BENCHMARKS);
  const results = [];
  for (const run of runners) results.push(await run());
  console.log(JSON.stringify(results, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
