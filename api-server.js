/**
 * AI Workstation API service. Binds only to loopback on port 1999 by default.
 */
const http = require('http');

const { ROUTES } = require('./server/api-routes');
const channelRoutes = require('./server/channel-routes');
const { checkAuth, corsHeaders } = require('./server/lib/auth');
const { createRouter } = require('./server/lib/router');

const PORT = 1999;
const dispatch = createRouter(ROUTES);

function sendJson(req, res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(req),
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve({});
      }
    });
  });
}

async function route(req, res) {
  if (await channelRoutes.handle(req, res, sendJson, readBody)) return;
  const handled = await dispatch(req, res, { sendJson, readBody });
  if (!handled) {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    sendJson(req, res, 404, { error: 'not found: ' + pathname });
  }
}

function createApiServer() {
  return http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      return res.end();
    }
    if (!checkAuth(req, res, { webhook: channelRoutes.isWebhookRequest(req) })) return;
    route(req, res).catch((error) => {
      if (!res.headersSent) sendJson(req, res, 500, { error: String(error) });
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
