/**
 * AI Workstation 独立 API 服务（端口 1999）
 * 与 Node-RED（1880）分离，避免嵌入冲突。
 * 提供 /api/* 路由：apps/launch/habits/stock/news/knowledge/suggestions
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PORT = 1999;

const apps = require('./server/apps');
const stock = require('./server/stock');
const news = require('./server/news');
const learning = require('./server/learning');
const files = require('./server/files');
const todos = require('./server/todos');
const chat = require('./server/chat');
const projects = require('./server/projects');
const running = require('./server/running');
const { checkAuth, corsHeaders, isAllowedPath } = require('./server/lib/auth');

// 导航栏固定应用（不随桌面重扫丢失）
// 通过环境变量 FIXED_APPS_JSON 配置，格式：[{"name":"x","path":"C:\\...\\x.exe","icon":"icons/x.png","category":"common"}]
const FIXED_APPS = (() => {
  try {
    const raw = process.env.FIXED_APPS_JSON;
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch { return []; }
})();

function sendJson(req, res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(req),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve({}); } });
  });
}

/** 读取界面设置的画布密码凭证（data/canvas-auth.json），无则返回 null */
function readCanvasAuth() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'canvas-auth.json'), 'utf8'));
    if (c && c.username && c.passwordHash) return c;
  } catch { /* 文件不存在或损坏 */ }
  return null;
}

async function route(req, res) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const method = req.method;

  if (p === '/api/apps' && method === 'GET') {
    const list = apps.readJson(apps.APPS_FILE, []);
    // 合并固定应用：只补缺失，不覆盖扫描结果
    const merged = [...list];
    for (const f of FIXED_APPS) {
      if (!merged.some(a => a.name === f.name)) merged.push(f);
    }
    const habits = apps.habitsSummary();
    return sendJson(req, res, 200, { apps: merged, habits });
  }
  if (p === '/api/workflows' && method === 'GET') {
    try {
      const flows = JSON.parse(fs.readFileSync(path.join(__dirname, 'flows.json'), 'utf8'));
      const tabs = flows.filter(f => f.type === 'tab');
      const list = tabs.map(tab => {
        const nodes = flows.filter(f => f.z === tab.id && f.type !== 'tab');
        const injectId = (nodes.find(n => n.type === 'inject') || {}).id || null;
        return {
          id: tab.id,
          name: tab.label || '未命名工作流',
          nodeCount: nodes.length,
          disabled: !!tab.disabled,
          injectId
        };
      });
      return sendJson(req, res, 200, { workflows: list });
    } catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p.startsWith('/api/workflows/') && method === 'POST' && p.endsWith('/run')) {
    // 触发工作流：POST /api/workflows/:tabId/run → 找该 tab 下第一个 inject 节点并触发
    // body 可选 {name}：以 __user_inject_props__ 形式注入 msg.name（新建项目流程用它传项目名）
    const tabId = p.split('/')[3];
    const body = await readBody(req);
    try {
      const flows = JSON.parse(fs.readFileSync(path.join(__dirname, 'flows.json'), 'utf8'));
      const inject = flows.find(f => f.z === tabId && f.type === 'inject');
      if (!inject) return sendJson(req, res, 404, { error: '该工作流无触发节点' });
      const name = String(body.name || '').trim();
      const triggerBody = name ? { __user_inject_props__: [{ p: 'name', v: name, vt: 'str' }] } : {};
      const nr = await fetch('http://localhost:1880/admin/inject/' + inject.id, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(triggerBody)
      });
      if (!nr.ok) return sendJson(req, res, 502, { error: 'Node-RED 触发失败 status ' + nr.status });
      return sendJson(req, res, 200, { ok: true, tabId });
    } catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }

  /* ---- 新建项目 ---- */
  if (p === '/api/project/next' && method === 'GET') {
    try {
      return sendJson(req, res, 200, { number: projects.nextNumber(), template: projects.templateDirs() });
    } catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/project/new' && method === 'POST') {
    const body = await readBody(req);
    const r = projects.createProject(body.name);
    return sendJson(req, res, r.error ? 400 : 200, r);
  }
  if (p === '/api/launch' && method === 'POST') {
    const body = await readBody(req);
    const name = body.name;
    if (!name) return sendJson(req, res, 400, { error: 'missing name' });
    const list = apps.readJson(apps.APPS_FILE, []);
    let app = list.find(a => a.name === name) || FIXED_APPS.find(a => a.name === name);
    if (!app) return sendJson(req, res, 404, { error: 'app not found: ' + name });
    try {
      const r = await apps.launchApp(app);
      apps.recordHabit(name);
      return sendJson(req, res, 200, { ok: true, name, already: !!r.already });
    } catch (e) {
      return sendJson(req, res, 500, { ok: false, error: String(e) });
    }
  }
  if (p === '/api/scan' && method === 'POST') {
    try { await apps.scanDesktop(); return sendJson(req, res, 200, { ok: true }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/habits' && method === 'GET') {
    return sendJson(req, res, 200, { habits: apps.habitsSummary() });
  }

  /* ---- 正在运行的应用 ---- */
  if (p === '/api/running' && method === 'GET') {
    try {
      const list = apps.readJson(apps.APPS_FILE, []);
      const known = [...list, ...FIXED_APPS];
      return sendJson(req, res, 200, { running: await running.listRunning(known) });
    } catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/running/activate' && method === 'POST') {
    const body = await readBody(req);
    try { return sendJson(req, res, 200, await running.activate(body.pid, body.hwnd)); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/stock' && method === 'GET') {
    try { const data = await stock.fetchQuotes(); return sendJson(req, res, 200, data); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/news' && method === 'GET') {
    try { const items = await news.fetchNews(); return sendJson(req, res, 200, { items }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/knowledge' && method === 'GET') {
    try { const k = learning.getLearnings(); return sendJson(req, res, 200, k); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/suggestions' && method === 'GET') {
    try { const s = learning.generateSuggestions(); return sendJson(req, res, 200, { suggestions: s }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p.startsWith('/api/suggestions/') && method === 'POST' && p.endsWith('/approve')) {
    const id = p.split('/')[3];
    const r = await learning.approveSuggestion(id);
    return sendJson(req, res, r.error ? 404 : 200, r);
  }
  if (p === '/api/watchlist' && method === 'POST') {
    const body = await readBody(req);
    if (!Array.isArray(body.codes)) return sendJson(req, res, 400, { error: 'codes array required' });
    fs.writeFileSync(path.join(__dirname, 'data', 'stock-watchlist.json'), JSON.stringify(body.codes, null, 2), 'utf8');
    return sendJson(req, res, 200, { ok: true });
  }

  /* ---- 应用真实图标 ---- */
  if (p.startsWith('/icons/')) {
    // basename 后解码百分号编码（URL.pathname 不解码 %20 %E3%80%81 等）
    let safe;
    try { safe = decodeURIComponent(path.basename(p)); } catch { safe = path.basename(p); }
    safe = path.basename(safe); // 再防一次路径穿越
    const iconFile = path.join(__dirname, 'data', 'icons', safe);
    if (fs.existsSync(iconFile)) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(iconFile).pipe(res);
      return;
    }
    res.writeHead(404); res.end(); return;
  }

  if (p === '/api/drives' && method === 'GET') {
    try { const drives = await files.getDrives(); return sendJson(req, res, 200, { drives }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/recent-dirs' && method === 'GET') {
    try { return sendJson(req, res, 200, { dirs: await files.getRecentDirs() }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/drives/list' && method === 'GET') {
    const u2 = new URL(req.url, 'http://x');
    const p2 = u2.searchParams.get('p');
    if (!isAllowedPath(p2)) return sendJson(req, res, 403, { error: 'path not allowed' });
    try { return sendJson(req, res, 200, { entries: await files.listDir(p2 || '') }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }

  /* ---- 文件搜索 ---- */
  if (p === '/api/search' && method === 'GET') {
    const u2 = new URL(req.url, 'http://x');
    const q = u2.searchParams.get('q');
    try { const r = await files.searchAll(q); return sendJson(req, res, 200, { results: r }); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p === '/api/open' && method === 'POST') {
    const body = await readBody(req);
    if (!body.path) return sendJson(req, res, 400, { error: 'missing path' });
    if (!isAllowedPath(body.path)) return sendJson(req, res, 403, { error: 'path not allowed' });
    try { return sendJson(req, res, 200, await files.openPath(body.path)); }
    catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }

  /* ---- 待办 ---- */
  if (p === '/api/todos' && method === 'GET') {
    return sendJson(req, res, 200, { todos: todos.listTodos() });
  }
  if (p === '/api/todos' && method === 'POST') {
    const body = await readBody(req);
    const text = String(body.text || '').trim();
    if (!text) return sendJson(req, res, 400, { error: 'text required' });
    const item = todos.addTodo(text, {
      source: body.source,
      priority: body.priority,
      urgent: body.urgent,
      repeat: body.repeat,
      repeatConfig: body.repeatConfig,
      nextDue: body.nextDue
    });
    return sendJson(req, res, 200, { ok: true, item });
  }
  if (p === '/api/todos/generate' && method === 'POST') {
    try {
      const s = learning.generateSuggestions();
      const added = todos.generateFromSuggestions(s);
      return sendJson(req, res, 200, { ok: true, added });
    } catch (e) { return sendJson(req, res, 500, { error: String(e) }); }
  }
  if (p.startsWith('/api/todos/') && method === 'POST' && p.endsWith('/toggle')) {
    const id = p.split('/')[3];
    const t = todos.toggleTodo(id);
    return t ? sendJson(req, res, 200, { ok: true, todo: t }) : sendJson(req, res, 404, { error: 'not found' });
  }
  if (p.startsWith('/api/todos/') && method === 'DELETE') {
    const id = p.split('/')[3];
    const ok = todos.deleteTodo(id);
    return sendJson(req, res, ok ? 200 : 404, { ok });
  }

  /* ---- AI 对话（多供应商） ---- */
  if (p === '/api/chat' && method === 'POST') {
    const body = await readBody(req);
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (!messages.length) return sendJson(req, res, 400, { error: 'messages required' });
    try {
      // 保存用户消息 + 调 API + 存 assistant 回复
      const lastUser = [...messages].reverse().find(m => m.role === 'user');
      if (lastUser) chat.pushHistory({ role: 'user', content: lastUser.content });
      const text = await chat.chat(messages, { providerId: body.providerId, model: body.model });
      chat.pushHistory({ role: 'assistant', content: text });
      return sendJson(req, res, 200, { ok: true, reply: text });
    } catch (e) {
      if (e.needsKey) return sendJson(req, res, 400, { error: e.message, needsKey: true, providerId: e.providerId });
      return sendJson(req, res, 502, { error: e.message });
    }
  }
  if (p === '/api/chat/models' && method === 'POST') {
    const body = await readBody(req);
    const providerId = String(body.providerId || '').trim();
    if (!providerId) return sendJson(req, res, 400, { error: 'providerId required' });
    const r = await chat.listModels(providerId);
    if (!r.ok) return sendJson(req, res, 400, { error: r.error, providerId });
    return sendJson(req, res, 200, { ok: true, providerId, models: r.models });
  }
  if (p === '/api/chat/config' && method === 'GET') {
    const cfg = chat.loadConfig();
    return sendJson(req, res, 200, {
      configured: !!chat.getActiveKey(),
      providers: chat.getProviders(),
      currentProvider: cfg.currentProvider,
      currentModel: cfg.currentModel
    });
  }
  if (p === '/api/chat/history' && method === 'GET') {
    return sendJson(req, res, 200, { history: chat.getHistory(50) });
  }
  if (p === '/api/chat/config' && method === 'POST') {
    const body = await readBody(req);
    if (body.providerId && !chat.isValidConfigSegment(body.providerId)) {
      return sendJson(req, res, 400, { error: 'invalid providerId' });
    }
    const updated = {};
    // 四种 payload：{providerId, apiKey} / {providerId, models} / {currentProvider} / {currentModel}
    if (body.providerId && body.apiKey !== undefined) updated[`providers.${body.providerId}.apiKey`] = String(body.apiKey).trim();
    if (body.providerId && Array.isArray(body.models)) updated[`providers.${body.providerId}.models`] = body.models;
    if (body.currentProvider) updated.currentProvider = String(body.currentProvider).trim();
    if (body.currentModel) updated.currentModel = String(body.currentModel).trim();
    if (!Object.keys(updated).length) return sendJson(req, res, 400, { error: 'no fields to save' });
    chat.saveConfig(updated);
    return sendJson(req, res, 200, { ok: true });
  }

  /* ---- 画布密码（Node-RED /admin 访问控制，界面可改、立即生效） ---- */
  // 凭证写 data/canvas-auth.json（已 gitignore），settings.js 的中间件每次请求实时读取
  if (p === '/api/canvas-auth' && method === 'GET') {
    // 返回状态（绝不含密码哈希）。source: file=界面设置 / env=.env 环境变量 / none=未开启
    const c = readCanvasAuth();
    if (c) return sendJson(req, res, 200, { enabled: true, username: c.username, source: 'file' });
    if (process.env.NR_ADMIN_PASS) return sendJson(req, res, 200, { enabled: true, username: process.env.NR_ADMIN_USER || 'admin', source: 'env' });
    return sendJson(req, res, 200, { enabled: false, source: 'none' });
  }
  if (p === '/api/canvas-auth' && method === 'POST') {
    const body = await readBody(req);
    const password = String(body.password || '');
    const username = String(body.username || '').trim() || 'admin';
    const file = path.join(__dirname, 'data', 'canvas-auth.json');
    if (!password) {
      // 密码留空 = 取消密码（删除凭证文件）；若 .env 仍有 NR_ADMIN_PASS 则回退生效
      try { fs.unlinkSync(file); } catch { /* 不存在属正常 */ }
      const envFallback = !!process.env.NR_ADMIN_PASS;
      return sendJson(req, res, 200, { ok: true, enabled: envFallback, source: envFallback ? 'env' : 'none' });
    }
    if (password.length < 6) return sendJson(req, res, 400, { error: '密码至少 6 位' });
    const hash = require('bcryptjs').hashSync(password, 8);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ username, passwordHash: hash }, null, 2));
    return sendJson(req, res, 200, { ok: true, enabled: true, username, source: 'file' });
  }

  /* ---- 关闭工作台 ---- */
  if (p === '/api/shutdown' && method === 'POST') {
    // 结束工作台全部 node 进程：start-all.js / Node-RED(red.js) / api-server.js
    // 先回包给浏览器，再用 PowerShell 按命令行匹配结束 start-all 与 Node-RED，
    // 排除自身（防止 PowerShell 杀掉调用者自身），最后在回调中退出自身
    sendJson(req, res, 200, { ok: true });
    const ps = [
      'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" |',
      'Where-Object { $_.ProcessId -ne ' + process.pid + ' -and $_.CommandLine -match \'start-all\\.js|red\\.js|api-server\\.js\' } |',
      'ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }'
    ].join(' ');
    // 必须等 PowerShell 完成（杀 start-all + Node-RED）后再退出自身，提前自杀会导致清理中断
    execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true }, () => {
      process.exit(0);
    });
    // 兜底：即使回调异常也要退出，但不早于 PowerShell 执行
    setTimeout(() => process.exit(0), 3000);
    return;
  }

  sendJson(req, res, 404, { error: 'not found: ' + p });
}

function createApiServer() {
  return http.createServer((req, res) => {
    // CORS 预检
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      return res.end();
    }
    if (!checkAuth(req, res)) return;
    route(req, res).catch(e => {
      if (!res.headersSent) sendJson(req, res, 500, { error: String(e) });
    });
  });
}

function startApiServer(port = PORT) {
  const server = createApiServer();
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    console.log('=== API 服务已启动 (端口 ' + address.port + ', 仅本机监听) ===');
  });
  return server;
}

if (require.main === module) startApiServer();

module.exports = { createApiServer, startApiServer };
