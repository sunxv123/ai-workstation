const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const apps = require('./apps');
const chat = require('./chat');
const files = require('./files');
const learning = require('./learning');
const news = require('./news');
const projects = require('./projects');
const running = require('./running');
const stock = require('./stock');
const todos = require('./todos');
const { isAllowedPath } = require('./lib/auth');
const store = require('./lib/store');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(ROOT_DIR, 'data');
const CANVAS_AUTH_FILE = path.join(DATA_DIR, 'canvas-auth.json');
const FLOWS_FILE = path.join(ROOT_DIR, 'flows.json');

const SHUTDOWN_SCRIPT = `
  $currentPid = 0
  if (-not [int]::TryParse($env:WORKSTATION_CURRENT_PID, [ref]$currentPid) -or $currentPid -le 0) {
    exit 2
  }
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.ProcessId -ne $currentPid -and $_.CommandLine -match 'start-all\\.js|red\\.js|api-server\\.js' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
`;
const ENCODED_SHUTDOWN_SCRIPT = Buffer.from(SHUTDOWN_SCRIPT, 'utf16le').toString('base64');

const FIXED_APPS = (() => {
  try {
    const list = JSON.parse(process.env.FIXED_APPS_JSON || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
})();

function json(req, res, context, code, data) {
  return context.sendJson(req, res, code, data);
}

function readCanvasAuth() {
  const credentials = store.readJson(CANVAS_AUTH_FILE, null);
  return credentials && credentials.username && credentials.passwordHash ? credentials : null;
}

function listWorkflowRecords() {
  const flows = store.readJson(FLOWS_FILE, []);
  return flows
    .filter((flow) => flow.type === 'tab')
    .map((tab) => {
      const nodes = flows.filter((flow) => flow.z === tab.id && flow.type !== 'tab');
      return {
        id: tab.id,
        name: tab.label || '未命名工作流',
        nodeCount: nodes.length,
        disabled: !!tab.disabled,
        injectId: (nodes.find((node) => node.type === 'inject') || {}).id || null
      };
    });
}

async function getApps(req, res, context) {
  const merged = [...apps.readJson(apps.APPS_FILE, [])];
  for (const fixed of FIXED_APPS) {
    if (!merged.some((app) => app.name === fixed.name)) merged.push(fixed);
  }
  return json(req, res, context, 200, { apps: merged, habits: apps.habitsSummary() });
}

async function getWorkflows(req, res, context) {
  try {
    return json(req, res, context, 200, { workflows: listWorkflowRecords() });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function runWorkflow(req, res, context) {
  const body = await context.readBody(req);
  try {
    const flows = store.readJson(FLOWS_FILE, []);
    const inject = flows.find((flow) => flow.z === context.params.tabId && flow.type === 'inject');
    if (!inject) return json(req, res, context, 404, { error: '该工作流无触发节点' });
    const name = String(body.name || '').trim();
    const triggerBody = name ? { __user_inject_props__: [{ p: 'name', v: name, vt: 'str' }] } : {};
    const response = await fetch('http://localhost:1880/admin/inject/' + inject.id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(triggerBody)
    });
    if (!response.ok) return json(req, res, context, 502, { error: 'Node-RED 触发失败 status ' + response.status });
    return json(req, res, context, 200, { ok: true, tabId: context.params.tabId });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getNextProject(req, res, context) {
  try {
    return json(req, res, context, 200, { number: projects.nextNumber(), template: projects.templateDirs() });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function createProject(req, res, context) {
  const result = projects.createProject((await context.readBody(req)).name);
  return json(req, res, context, result.error ? 400 : 200, result);
}

async function launchApp(req, res, context) {
  const name = (await context.readBody(req)).name;
  if (!name) return json(req, res, context, 400, { error: 'missing name' });
  const app =
    apps.readJson(apps.APPS_FILE, []).find((item) => item.name === name) ||
    FIXED_APPS.find((item) => item.name === name);
  if (!app) return json(req, res, context, 404, { error: 'app not found: ' + name });
  try {
    const result = await apps.launchApp(app);
    apps.recordHabit(name);
    return json(req, res, context, 200, { ok: true, name, already: !!result.already });
  } catch (error) {
    return json(req, res, context, 500, { ok: false, error: String(error) });
  }
}

async function scanDesktop(req, res, context) {
  try {
    await apps.scanDesktop();
    return json(req, res, context, 200, { ok: true });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getHabits(req, res, context) {
  return json(req, res, context, 200, { habits: apps.habitsSummary() });
}

async function getRunning(req, res, context) {
  try {
    const known = [...apps.readJson(apps.APPS_FILE, []), ...FIXED_APPS];
    return json(req, res, context, 200, { running: await running.listRunning(known) });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function activateRunning(req, res, context) {
  const body = await context.readBody(req);
  try {
    return json(req, res, context, 200, await running.activate(body.pid, body.hwnd));
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getStock(req, res, context) {
  try {
    return json(req, res, context, 200, await stock.fetchQuotes());
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getNews(req, res, context) {
  try {
    return json(req, res, context, 200, { items: await news.fetchNews() });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getKnowledge(req, res, context) {
  try {
    return json(req, res, context, 200, learning.getLearnings());
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getSuggestions(req, res, context) {
  try {
    return json(req, res, context, 200, { suggestions: learning.generateSuggestions() });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function approveSuggestion(req, res, context) {
  const result = await learning.approveSuggestion(context.params.id);
  return json(req, res, context, result.error ? 404 : 200, result);
}

async function saveWatchlist(req, res, context) {
  const body = await context.readBody(req);
  if (!Array.isArray(body.codes)) return json(req, res, context, 400, { error: 'codes array required' });
  store.writeJsonAtomic(path.join(DATA_DIR, 'stock-watchlist.json'), body.codes);
  return json(req, res, context, 200, { ok: true });
}

async function serveIcon(req, res, context) {
  const iconFile = path.join(DATA_DIR, 'icons', path.basename(context.params.name));
  if (!fs.existsSync(iconFile)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
  return fs.createReadStream(iconFile).pipe(res);
}

async function getDrives(req, res, context) {
  try {
    return json(req, res, context, 200, { drives: await files.getDrives() });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getRecentDirs(req, res, context) {
  try {
    return json(req, res, context, 200, { dirs: await files.getRecentDirs() });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function listDrive(req, res, context) {
  const requestedPath = new URL(req.url, 'http://localhost').searchParams.get('p');
  if (!isAllowedPath(requestedPath)) return json(req, res, context, 403, { error: 'path not allowed' });
  try {
    return json(req, res, context, 200, { entries: await files.listDir(requestedPath || '') });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function searchFiles(req, res, context) {
  const query = new URL(req.url, 'http://localhost').searchParams.get('q');
  try {
    return json(req, res, context, 200, { results: await files.searchAll(query) });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function openPath(req, res, context) {
  const body = await context.readBody(req);
  if (!body.path) return json(req, res, context, 400, { error: 'missing path' });
  if (!isAllowedPath(body.path)) return json(req, res, context, 403, { error: 'path not allowed' });
  try {
    return json(req, res, context, 200, await files.openPath(body.path));
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function getTodos(req, res, context) {
  return json(req, res, context, 200, { todos: todos.listTodos() });
}

async function addTodo(req, res, context) {
  const body = await context.readBody(req);
  const text = String(body.text || '').trim();
  if (!text) return json(req, res, context, 400, { error: 'text required' });
  const item = todos.addTodo(text, {
    source: body.source,
    priority: body.priority,
    urgent: body.urgent,
    repeat: body.repeat,
    repeatConfig: body.repeatConfig,
    nextDue: body.nextDue
  });
  return json(req, res, context, 200, { ok: true, item });
}

async function generateTodos(req, res, context) {
  try {
    const added = todos.generateFromSuggestions(learning.generateSuggestions());
    return json(req, res, context, 200, { ok: true, added });
  } catch (error) {
    return json(req, res, context, 500, { error: String(error) });
  }
}

async function toggleTodo(req, res, context) {
  const todo = todos.toggleTodo(context.params.id);
  return todo ? json(req, res, context, 200, { ok: true, todo }) : json(req, res, context, 404, { error: 'not found' });
}

async function deleteTodo(req, res, context) {
  const ok = todos.deleteTodo(context.params.id);
  return json(req, res, context, ok ? 200 : 404, { ok });
}

async function completeChat(req, res, context) {
  const body = await context.readBody(req);
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) return json(req, res, context, 400, { error: 'messages required' });
  try {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (lastUser) chat.pushHistory({ role: 'user', content: lastUser.content });
    const text = await chat.chat(messages, { providerId: body.providerId, model: body.model });
    chat.pushHistory({ role: 'assistant', content: text });
    return json(req, res, context, 200, { ok: true, reply: text });
  } catch (error) {
    if (error.needsKey)
      return json(req, res, context, 400, { error: error.message, needsKey: true, providerId: error.providerId });
    return json(req, res, context, 502, { error: error.message });
  }
}

async function listChatModels(req, res, context) {
  const providerId = String((await context.readBody(req)).providerId || '').trim();
  if (!providerId) return json(req, res, context, 400, { error: 'providerId required' });
  const result = await chat.listModels(providerId);
  if (!result.ok) return json(req, res, context, 400, { error: result.error, providerId });
  return json(req, res, context, 200, { ok: true, providerId, models: result.models });
}

async function getChatConfig(req, res, context) {
  const config = chat.loadConfig();
  return json(req, res, context, 200, {
    configured: !!chat.getActiveKey(),
    providers: chat.getProviders(),
    currentProvider: config.currentProvider,
    currentModel: config.currentModel
  });
}

async function getChatHistory(req, res, context) {
  return json(req, res, context, 200, { history: chat.getHistory(50) });
}

async function saveChatConfig(req, res, context) {
  const body = await context.readBody(req);
  if (body.providerId && !chat.isValidConfigSegment(body.providerId)) {
    return json(req, res, context, 400, { error: 'invalid providerId' });
  }
  const updates = {};
  if (body.providerId && body.apiKey !== undefined)
    updates[`providers.${body.providerId}.apiKey`] = String(body.apiKey).trim();
  if (body.providerId && Array.isArray(body.models)) updates[`providers.${body.providerId}.models`] = body.models;
  if (body.currentProvider) updates.currentProvider = String(body.currentProvider).trim();
  if (body.currentModel) updates.currentModel = String(body.currentModel).trim();
  if (!Object.keys(updates).length) return json(req, res, context, 400, { error: 'no fields to save' });
  chat.saveConfig(updates);
  return json(req, res, context, 200, { ok: true });
}

async function getCanvasAuth(req, res, context) {
  const credentials = readCanvasAuth();
  if (credentials)
    return json(req, res, context, 200, { enabled: true, username: credentials.username, source: 'file' });
  if (process.env.NR_ADMIN_PASS) {
    return json(req, res, context, 200, {
      enabled: true,
      username: process.env.NR_ADMIN_USER || 'admin',
      source: 'env'
    });
  }
  return json(req, res, context, 200, { enabled: false, source: 'none' });
}

async function setCanvasAuth(req, res, context) {
  const body = await context.readBody(req);
  const password = String(body.password || '');
  const username = String(body.username || '').trim() || 'admin';
  if (!password) {
    try {
      fs.unlinkSync(CANVAS_AUTH_FILE);
    } catch {
      /* Missing credentials are already disabled. */
    }
    const enabled = !!process.env.NR_ADMIN_PASS;
    return json(req, res, context, 200, { ok: true, enabled, source: enabled ? 'env' : 'none' });
  }
  if (password.length < 6) return json(req, res, context, 400, { error: '密码至少 6 位' });
  const passwordHash = require('bcryptjs').hashSync(password, 8);
  store.writeJsonAtomic(CANVAS_AUTH_FILE, { username, passwordHash });
  return json(req, res, context, 200, { ok: true, enabled: true, username, source: 'file' });
}

async function shutdown(req, res, context) {
  json(req, res, context, 200, { ok: true });
  const invocation = createShutdownInvocation(process.pid);
  execFile(invocation.file, invocation.args, invocation.options, () => process.exit(0));
  setTimeout(() => process.exit(0), 3000);
}

function createShutdownInvocation(pid) {
  const currentPid = Number(pid);
  if (!Number.isSafeInteger(currentPid) || currentPid <= 0) throw new Error('invalid pid');
  return {
    file: 'powershell',
    args: ['-NoProfile', '-EncodedCommand', ENCODED_SHUTDOWN_SCRIPT],
    options: {
      windowsHide: true,
      env: { ...process.env, WORKSTATION_CURRENT_PID: String(currentPid) }
    }
  };
}

const ROUTES = [
  { method: 'GET', path: '/api/apps', handler: getApps },
  { method: 'GET', path: '/api/workflows', handler: getWorkflows },
  { method: 'GET', path: '/api/project/next', handler: getNextProject },
  { method: 'GET', path: '/api/habits', handler: getHabits },
  { method: 'GET', path: '/api/running', handler: getRunning },
  { method: 'GET', path: '/api/stock', handler: getStock },
  { method: 'GET', path: '/api/news', handler: getNews },
  { method: 'GET', path: '/api/knowledge', handler: getKnowledge },
  { method: 'GET', path: '/api/suggestions', handler: getSuggestions },
  { method: 'GET', path: '/api/drives', handler: getDrives },
  { method: 'GET', path: '/api/recent-dirs', handler: getRecentDirs },
  { method: 'GET', path: '/api/drives/list', handler: listDrive },
  { method: 'GET', path: '/api/search', handler: searchFiles },
  { method: 'GET', path: '/api/todos', handler: getTodos },
  { method: 'GET', path: '/api/chat/config', handler: getChatConfig },
  { method: 'GET', path: '/api/chat/history', handler: getChatHistory },
  { method: 'GET', path: '/api/canvas-auth', handler: getCanvasAuth },
  { method: 'GET', path: '/icons/:name', handler: serveIcon },
  { method: 'POST', path: '/api/workflows/:tabId/run', handler: runWorkflow },
  { method: 'POST', path: '/api/project/new', handler: createProject },
  { method: 'POST', path: '/api/launch', handler: launchApp },
  { method: 'POST', path: '/api/scan', handler: scanDesktop },
  { method: 'POST', path: '/api/running/activate', handler: activateRunning },
  { method: 'POST', path: '/api/suggestions/:id/approve', handler: approveSuggestion },
  { method: 'POST', path: '/api/watchlist', handler: saveWatchlist },
  { method: 'POST', path: '/api/open', handler: openPath },
  { method: 'POST', path: '/api/todos', handler: addTodo },
  { method: 'POST', path: '/api/todos/generate', handler: generateTodos },
  { method: 'POST', path: '/api/todos/:id/toggle', handler: toggleTodo },
  { method: 'POST', path: '/api/chat', handler: completeChat },
  { method: 'POST', path: '/api/chat/models', handler: listChatModels },
  { method: 'POST', path: '/api/chat/config', handler: saveChatConfig },
  { method: 'POST', path: '/api/canvas-auth', handler: setCanvasAuth },
  { method: 'POST', path: '/api/shutdown', handler: shutdown },
  { method: 'DELETE', path: '/api/todos/:id', handler: deleteTodo }
];

module.exports = { ROUTES, createShutdownInvocation };
