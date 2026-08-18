/**
 * 股票行情
 * - 优先读东方财富自选股 self_stock.db（sqlite，User/<userId>/self_stock.db）
 * - 若无，读通达信自选股（TDX_WATCH_FILE 环境变量指定）
 * - 最后读 data/stock-watchlist.json（主页可手动配置）
 * - 行情用腾讯财经免费接口 https://qt.gtimg.cn/q=sh600000,sz000001
 *   返回字段: v_sh600000="1~上证指数~000001~当前价~昨收~今开~成交量~...~名称~..."
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

// 个人路径允许通过环境变量覆盖（默认通用占位，开源不携带本机路径）
const TDX_FILE = process.env.TDX_WATCH_FILE || '';
const WATCH_FILE = path.join(__dirname, '..', 'data', 'stock-watchlist.json');
const EM_SCRIPT = path.join(__dirname, 'read-em-stocks.py');
const PYTHON = process.env.WORKSTATION_PYTHON || 'python';

const QUOTE_API = 'https://qt.gtimg.cn/q=';

// 东方财富自选股：调 Python 读 sqlite（用户机器有 Python 3.14）
function readEastmoney() {
  return new Promise((resolve) => {
    execFile(PYTHON, [EM_SCRIPT], { encoding: 'utf8', timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve([]);
      try {
        const arr = JSON.parse(stdout.trim());
        resolve(Array.isArray(arr) ? arr : []);
      } catch {
        resolve([]);
      }
    });
  });
}

async function readWatchlist() {
  // 1) 东方财富自选股
  try {
    const em = await readEastmoney();
    if (em.length) return em;
  } catch (e) {
    /* Continue to the next watchlist source. */
  }
  // 2) 通达信自选
  try {
    if (fs.existsSync(TDX_FILE)) {
      const txt = fs.readFileSync(TDX_FILE, 'utf8');
      const lines = txt
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const codes = lines.filter((l) => /^\d{6}$/.test(l));
      if (codes.length) return codes;
    }
  } catch (e) {
    /* Continue to the manual watchlist source. */
  }
  // 3) 手动配置
  try {
    const w = JSON.parse(fs.readFileSync(WATCH_FILE, 'utf8'));
    if (Array.isArray(w) && w.length) return w;
  } catch (e) {
    /* Missing or invalid manual configuration means no symbols. */
  }
  return [];
}

// normalize: 6位代码 → 市场前缀
function marketCode(code) {
  if (/^920/.test(code)) return 'bj' + code; // 北交所
  if (/^123/.test(code)) return 'sz' + code; // 深市可转债
  if (/^(5|6|9|11|12|13|15)/.test(code)) return 'sh' + code; // 沪市（A股+转债）
  if (/^(0|1|2|3)/.test(code)) return 'sz' + code;
  return 'sh' + code;
}

async function fetchQuotes() {
  const codes = await readWatchlist();
  if (!codes.length) return { watchlist: [], quotes: [] };
  const q = codes.map(marketCode).join(',');
  const res = await fetch(QUOTE_API + q);
  // 腾讯行情接口返回 GBK 编码，需用 gbk 解码避免中文乱码
  const buf = Buffer.from(await res.arrayBuffer());
  const text = new TextDecoder('gbk').decode(buf);
  const quotes = [];
  for (const line of text.split(';')) {
    const m = line.match(/v_(\w+)="(.*)"/);
    if (!m) continue;
    const parts = m[2].split('~');
    if (parts.length < 5) continue; // 至少要有 名称/代码/现价 字段
    quotes.push({
      code: parts[2],
      name: parts[1],
      price: parseFloat(parts[3]),
      prevClose: parseFloat(parts[4]),
      open: parts.length > 5 ? parseFloat(parts[5]) : null,
      volume: parts.length > 6 ? parts[6] : null,
      changePct: parts.length > 32 && parts[32] !== undefined ? parseFloat(parts[32]) : null
    });
  }
  return { watchlist: codes, quotes };
}

module.exports = { fetchQuotes, readWatchlist };
