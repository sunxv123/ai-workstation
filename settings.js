/**
 * Node-RED settings for AI Workstation
 * - 编辑器画布位于 /admin（httpAdminRoot）
 * - 静态首页由 httpStatic 托管在 /
 * - 业务 API（/api/*）由独立服务 api-server.js 提供（端口 1999）
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { checkAuth, ensureToken } = require('./server/lib/auth');

/**
 * 画布（/admin）访问鉴权中间件，浏览器 Basic Auth 弹窗登录。
 * 凭证来源（优先级从高到低）：
 *   1. data/canvas-auth.json —— 工作台界面「画布密码」设置，每次请求实时读取，改完立即生效
 *   2. 环境变量 NR_ADMIN_USER / NR_ADMIN_PASS —— 启动时读取一次（兜底，向后兼容）
 * 两者都无则画布无密码（服务仅监听 127.0.0.1，仅本机可访问）。
 */
const ENV_CANVAS_USER = process.env.NR_ADMIN_USER || 'admin';
const ENV_CANVAS_HASH = process.env.NR_ADMIN_PASS ? bcrypt.hashSync(process.env.NR_ADMIN_PASS, 8) : null;
const CANVAS_AUTH_FILE = path.join(__dirname, 'data', 'canvas-auth.json');

function canvasAuthMiddleware(req, res, next) {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  const isWorkflowAdapterRequest = /^\/(?:admin\/)?(?:inject\/|flows(?:\/|$))/.test(pathname);
  const hasApiToken = Object.prototype.hasOwnProperty.call(req.headers || {}, 'x-api-token');
  if (isWorkflowAdapterRequest && hasApiToken) {
    if (checkAuth(req, res, { envFallback: '' })) return next();
    return;
  }

  let creds = null;
  try {
    const c = JSON.parse(fs.readFileSync(CANVAS_AUTH_FILE, 'utf8'));
    if (c && c.username && c.passwordHash) creds = c;
  } catch {
    /* 文件不存在或损坏时回退环境变量 */
  }
  if (!creds && ENV_CANVAS_HASH) creds = { username: ENV_CANVAS_USER, passwordHash: ENV_CANVAS_HASH };
  if (!creds) return next();

  const m = /^Basic\s+(.+)$/i.exec(String(req.headers.authorization || ''));
  if (m) {
    const decoded = Buffer.from(m[1], 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const user = sep >= 0 ? decoded.slice(0, sep) : decoded;
    const pass = sep >= 0 ? decoded.slice(sep + 1) : '';
    if (user === creds.username && bcrypt.compareSync(pass, creds.passwordHash)) return next();
  }
  res.writeHead(401, {
    'WWW-Authenticate': 'Basic realm="AI Workstation Admin", charset="UTF-8"',
    'Content-Type': 'text/plain; charset=utf-8'
  });
  res.end('需要登录：请输入画布用户名和密码');
}

module.exports = {
  flowFile: 'flows.json',
  flowFilePretty: true,
  userDir: __dirname,
  httpAdminRoot: '/admin',
  httpStatic: path.join(__dirname, 'public'),
  disableEditor: false,
  // 仅本机监听，防止局域网访问画布和首页
  uiHost: '127.0.0.1',
  // 画布鉴权（见文件头部说明）：界面可改密码且立即生效
  httpAdminMiddleware: canvasAuthMiddleware,
  // Function 节点通过 global.get('workstationApiToken') 注入 API 请求头。
  // Source: https://nodered.org/docs/user-guide/writing-functions#storing-data
  functionGlobalContext: {
    workstationApiToken: ensureToken()
  },
  logging: {
    console: {
      level: 'info',
      metrics: false,
      audit: false
    }
  }
};
