const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TOKEN_FILE = process.env.WORKSTATION_API_TOKEN_FILE || path.join(__dirname, '..', '..', 'data', '.api-token');
const LOCAL_ORIGIN = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;
const PROTECTED_SYSTEM_PATH = /^[a-z]:[\\/](?:Windows|System32)(?:[\\/]|$)/i;

function ensureToken(options = {}) {
  const tokenFile = options.tokenFile || TOKEN_FILE;
  try {
    const existing = fs.readFileSync(tokenFile, 'utf8').trim();
    if (existing) return existing;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const token = crypto.randomBytes(24).toString('hex');
  fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
  fs.writeFileSync(tokenFile, token, { encoding: 'utf8', mode: 0o600 });
  return token;
}

function constantTimeEqual(actual, expected) {
  const actualBuffer = Buffer.from(String(actual));
  const expectedBuffer = Buffer.from(String(expected));
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

function rejectUnauthorized(res) {
  const body = JSON.stringify({ error: 'unauthorized' });
  res.writeHead(401, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
  return false;
}

function checkAuth(req, res, options = {}) {
  if (req.method === 'OPTIONS') return true;
  if (options === true || options.webhook) return true;

  const expected = ensureToken({ tokenFile: options.tokenFile });
  const envFallback = options.envFallback === undefined ? process.env.NR_ADMIN_PASS || '' : options.envFallback;
  const headers = req.headers || {};
  const authorization = String(headers.authorization || '');
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  const hasAuthorization = Object.prototype.hasOwnProperty.call(headers, 'authorization');
  const hasXToken = Object.prototype.hasOwnProperty.call(headers, 'x-api-token');
  const xToken = String(headers['x-api-token'] || '');

  if (bearerMatch) {
    const supplied = bearerMatch[1].trim();
    if (constantTimeEqual(supplied, expected) || (envFallback && constantTimeEqual(supplied, envFallback))) return true;
  }
  if (xToken && (constantTimeEqual(xToken, expected) || (envFallback && constantTimeEqual(xToken, envFallback))))
    return true;

  if (!hasAuthorization && !hasXToken) {
    const warn = options.warn || console.warn;
    warn(`[AUTH] Request without token from: ${headers.origin || 'unknown'}`);
    return true;
  }

  return rejectUnauthorized(res);
}

function corsHeaders(req = { headers: {} }) {
  const origin = String((req.headers || {}).origin || '');
  return {
    'Access-Control-Allow-Origin': LOCAL_ORIGIN.test(origin) ? origin : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Token',
    'X-Content-Type-Options': 'nosniff'
  };
}

function isAllowedPath(value) {
  const requestedPath = String(value || '').trim();
  if (!requestedPath) return false;
  if (requestedPath.split(/[\\/]+/).includes('..')) return false;
  return !PROTECTED_SYSTEM_PATH.test(requestedPath);
}

module.exports = {
  TOKEN_FILE,
  ensureToken,
  checkAuth,
  corsHeaders,
  isAllowedPath
};
