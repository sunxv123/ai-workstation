/**
 * 知识库抽取
 * - 从环境变量 KB_ROOT 指定目录随机抽取一篇文章片段作为"今日知识"（未配置则停用）
 * - 优先读 .md/.txt，取开头摘要
 */
const fs = require('fs');
const path = require('path');

const KB_ROOT = process.env.KB_ROOT || '';

function listDocFiles() {
  const out = [];
  function walk(dir) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(md|txt)$/i.test(ent.name) && fs.statSync(full).size < 200 * 1024) out.push(full);
    }
  }
  if (fs.existsSync(KB_ROOT)) walk(KB_ROOT);
  return out;
}

function pick(daySeed) {
  const files = listDocFiles();
  if (!files.length) return { error: '知识库为空', files: 0 };
  const idx = Math.abs(daySeed) % files.length;
  const file = files[idx];
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { error: '读取失败' };
  }
  text = text
    .replace(/^#{1,6}\s*/gm, '')
    .trim()
    .replace(/\s+/g, ' ');
  return {
    file: path.relative(KB_ROOT, file),
    title: path.basename(file, path.extname(file)),
    snippet: text.slice(0, 300),
    files: files.length
  };
}

module.exports = { pick };
