/**
 * 记忆进化（半自动）
 * - GET /api/suggestions  统计习惯，生成优化建议（待确认）
 * - POST /api/suggestions/:id/approve  确认建议 → 固化工作流
 * - GET /api/learnings    知识教学列表（定时从知识库抽取）
 */
const fs = require('fs');
const path = require('path');

const apps = require('./apps');
const knowledge = require('./knowledge');

const MEM_DIR = path.join(__dirname, '..', 'data', 'memory');
const SUGGEST_FILE = path.join(__dirname, '..', 'data', 'suggestions.json');
const FLOWS_FILE = path.join(__dirname, '..', 'flows.json');
const NODE_RED_URL = 'http://localhost:1880';

function ensureDirs() {
  fs.mkdirSync(MEM_DIR, { recursive: true });
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}

/**
 * 生成优化建议：
 * 1. 高频应用（>5次）→ 建议一键启动工作流
 * 2. 长时间未用的高频应用 → 建议加入"常驻"
 * 返回所有 pending 建议（含历史未处理的）
 */
function generateSuggestions() {
  ensureDirs();
  const habits = apps.habitsSummary();
  const existing = readJson(SUGGEST_FILE, []);
  const suggestions = [];

  for (const h of habits) {
    if (h.count >= 5 && !existing.some(s => s.type === 'quicklaunch' && s.name === h.name)) {
      suggestions.push({
        id: 's' + Date.now() + Math.random().toString(36).slice(2, 6),
        type: 'quicklaunch',
        name: h.name,
        reason: `${h.name} 你已使用 ${h.count} 次，且近期常用`,
        action: `一键启动 ${h.name}`,
        status: 'pending',
        createdAt: new Date().toISOString()
      });
    }
    if (h.count >= 3 && h.recencyDays > 7 && !existing.some(s => s.type === 'remind' && s.name === h.name)) {
      suggestions.push({
        id: 's' + Date.now() + Math.random().toString(36).slice(2, 6),
        type: 'remind',
        name: h.name,
        reason: `${h.name} 已 ${h.recencyDays} 天未用，可能常用`,
        action: `把 ${h.name} 加入常驻启动`,
        status: 'pending',
        createdAt: new Date().toISOString()
      });
    }
  }
  if (suggestions.length) {
    fs.writeFileSync(SUGGEST_FILE, JSON.stringify(existing.concat(suggestions), null, 2), 'utf8');
  }
  // 返回全部 pending 建议（含历史）
  return readJson(SUGGEST_FILE, []).filter(s => s.status === 'pending');
}

/**
 * 读取当前 Node-RED 流（flows.json），返回数组；失败返回 []
 */
function readFlows() {
  try { return JSON.parse(fs.readFileSync(FLOWS_FILE, 'utf8')); }
  catch { return []; }
}

/**
 * 生成「一键启动 XX」的标准 Node-RED 流：
 * inject(手动) → function(msg.payload={name}) → httprequest(POST /api/launch) → debug
 * 与首页现有工作流同构，保证 /api/workflows/:id/run 能找到 inject 节点触发。
 */
function buildLaunchFlow(appName, tabId, nodeId) {
  const fnId = nodeId + '-fn';
  const reqId = nodeId + '-req';
  const dbgId = nodeId + '-dbg';
  const code = `msg.payload = {name: '${appName.replace(/'/g, "\\'")}'};\nreturn msg;`;
  return [
    { id: tabId, type: 'tab', label: `一键启动 ${appName}` },
    { id: nodeId, type: 'inject', z: tabId, name: `▶ 一键启动 ${appName}`, topic: '', payload: '', payloadType: 'date', repeat: '', crontab: '', once: false, wires: [[fnId]] },
    { id: fnId, type: 'function', z: tabId, name: `param ${appName}`, func: code, outputs: 1, wires: [[reqId]] },
    { id: reqId, type: 'http request', z: tabId, name: `启动 ${appName}`, method: 'POST', url: 'http://localhost:1999/api/launch', headers: [{ key: 'Content-Type', value: 'application/json' }], ret: 'obj', tls: '', wires: [[dbgId]] },
    { id: dbgId, type: 'debug', z: tabId, name: '完成', active: true, tosidebar: true, console: false, tostatus: false, wires: [] }
  ];
}

/**
 * 把新流追加到现有 flows.json，并通过 Node-RED admin API 热部署。
 * 返回 { deployed: boolean, message: string }
 */
async function deployLaunchFlow(appName) {
  const existing = readFlows();
  const base = String(Date.now());
  const tabId = 'ql-tab-' + base;
  const nodeId = 'ql-inj-' + base;
  const newNodes = buildLaunchFlow(appName, tabId, nodeId);

  // 若同名 tab 已存在，不再重复生成
  if (existing.some(n => n.type === 'tab' && n.label === `一键启动 ${appName}`)) {
    return { deployed: true, message: `一键启动 ${appName} 已存在` };
  }
  const flows = existing.concat(newNodes);

  // 优先热部署到 Node-RED（它自己写盘，避免文件冲突）
  try {
    const res = await fetch(NODE_RED_URL + '/admin/flows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(flows)
    });
    if (res.ok) return { deployed: true, message: `已部署 一键启动 ${appName}` };
    throw new Error('deploy status ' + res.status);
  } catch (e) {
    // 兜底：直接写 flows.json，下次 Node-RED 启动时生效
    fs.writeFileSync(FLOWS_FILE, JSON.stringify(flows, null, 2), 'utf8');
    return { deployed: true, message: `一键启动 ${appName} 已写入（Node-RED 重启后生效）`, warn: true };
  }
}

async function approveSuggestion(id) {
  const list = readJson(SUGGEST_FILE, []);
  const s = list.find(x => x.id === id);
  if (!s) return { error: '建议不存在' };
  s.status = 'approved';
  s.approvedAt = new Date().toISOString();
  fs.writeFileSync(SUGGEST_FILE, JSON.stringify(list, null, 2), 'utf8');

  // 固化工作流：一键启动型 → 部署真实 Node-RED 流（等待部署完成，前端即时可见）
  if (s.type === 'quicklaunch') {
    const deploy = await deployLaunchFlow(s.name);
    return { ok: true, suggestion: s, deploy };
  }
  return { ok: true, suggestion: s };
}

function getLearnings() {
  // 今日教学：从知识库抽一条，按日期缓存
  const today = new Date();
  const seed = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  const cached = readJson(path.join(MEM_DIR, 'daily-learning.json'), {});
  const key = String(seed);
  if (cached.date === key && cached.entry) return cached;
  const entry = knowledge.pick(seed);
  const out = { date: key, entry };
  fs.mkdirSync(MEM_DIR, { recursive: true });
  fs.writeFileSync(path.join(MEM_DIR, 'daily-learning.json'), JSON.stringify(out, null, 2), 'utf8');
  return out;
}

module.exports = { generateSuggestions, approveSuggestion, getLearnings };
