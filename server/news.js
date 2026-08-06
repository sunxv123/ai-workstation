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
  } catch (e) {}
  return DEFAULT_SOURCES;
}

async function fetchNews() {
  const sources = loadSources().slice(0, 6);
  const items = [];
  for (const src of sources) {
    try {
      const url = src.rss.startsWith('http') && src.rss.includes('rss2json')
        ? src.rss
        : `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(src.rss)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const data = await res.json();
      const feedItems = (data.items || []).slice(0, 5);
      for (const it of feedItems) {
        items.push({
          cat: src.name,
          title: it.title,
          link: it.link,
          date: it.pubDate,
          source: it.author || data.feed?.title || src.name
        });
      }
    } catch (e) {
      // skip failing source
    }
  }
  // 按日期倒序，取前 30
  return items.sort((a, b) => (new Date(b.date || 0)) - (new Date(a.date || 0))).slice(0, 30);
}

module.exports = { fetchNews };
