/**
 * 新闻聚合（RSS）
 * 预设分类源，用户可在 data/news-sources.json 增删
 * 用 RSS2JSON 免费服务解析（无需 API key）：https://api.rss2json.com/v1/api.json?rss_url=...
 */
const fs = require('fs');
const path = require('path');

const DEFAULT_SOURCES = [
  { id: 'finance', name: '财经', rss: 'https://www.cls.cn/nodeapi/telegraphList' },
  { id: 'finance', name: '财经', rss: 'https://rsshub.app/cls/telegraph' },
  { id: 'tech', name: '科技', rss: 'https://www.ithome.com/rss/' },
  { id: 'industry', name: '电气/能源', rss: 'https://rsshub.app/36kr/newsflashes' },
  { id: 'policy', name: '时政', rss: 'https://www.gov.cn/xinwen/' }
];

const SOURCES_FILE = path.join(__dirname, '..', 'data', 'news-sources.json');

function loadSources() {
  try {
    const s = JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'));
    if (Array.isArray(s) && s.length) return s;
  } catch (e) {
    /* Missing or invalid custom sources fall back to defaults. */
  }
  return DEFAULT_SOURCES;
}

function createNewsService(dependencies = {}) {
  const fetchImpl = dependencies.fetchImpl || fetch;
  const getSources = dependencies.loadSources || loadSources;
  const now = dependencies.now || Date.now;
  const ttlMs = dependencies.ttlMs === undefined ? 300000 : dependencies.ttlMs;
  let cachedNews = null;
  let cachedAt = 0;

  async function fetchOneSource(src) {
    try {
      const url =
        src.rss.startsWith('http') && src.rss.includes('rss2json')
          ? src.rss
          : `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(src.rss)}`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
      const data = await res.json();
      const feedItems = (data.items || []).slice(0, 5);
      return feedItems.map((item) => ({
        cat: src.name,
        title: item.title,
        link: item.link,
        date: item.pubDate,
        source: item.author || data.feed?.title || src.name
      }));
    } catch {
      return [];
    }
  }

  async function fetchNews() {
    const currentTime = now();
    if (cachedNews !== null && currentTime - cachedAt < ttlMs) return cachedNews;

    const sources = getSources().slice(0, 6);
    const settled = await Promise.allSettled(sources.map(fetchOneSource));
    const items = settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    cachedNews = items.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 30);
    cachedAt = now();
    return cachedNews;
  }

  return { fetchNews };
}

const newsService = createNewsService();

module.exports = { createNewsService, fetchNews: newsService.fetchNews };
