/**
 * 消息渠道 + 收件箱 API 路由
 *
 * 挂载方式（在 api-server.js 的 route() 函数中）：
 *   const channelRoutes = require('./server/channel-routes');
 *   // 在 route() 开头加：
 *   if (await channelRoutes.handle(req, res, sendJson, readBody)) return;
 *
 * 路由清单：
 *   ---- 渠道 ----
 *   GET  /api/channels                    所有渠道状态
 *   GET  /api/channels/feishu/config      飞书配置（脱敏）
 *   POST /api/channels/feishu/config      保存飞书配置
 *   POST /api/channels/feishu/restart     重启飞书渠道
 *   POST /api/channels/feishu/webhook     飞书事件回调入口
 *   POST /api/channels/webhook/incoming   通用 Webhook 入口
 *
 *   ---- 收件箱 ----
 *   GET  /api/inbox                       收件箱列表（?filter=pending|all|approved|rejected）
 *   GET  /api/inbox/stats                 统计信息
 *   GET  /api/inbox/settings              收件箱设置
 *   POST /api/inbox/settings              更新设置
 *   POST /api/inbox/:id/approve           审批通过（body 可带字段覆盖）
 *   POST /api/inbox/:id/reject            拒绝（body.reason）
 *   DELETE /api/inbox/:id                 删除条目
 */
const { getOrchestrator } = require('./orchestrator');
const { loadFeishuConfig, saveFeishuConfig } = require('./channels/feishu');
const { checkAuth } = require('./lib/auth');
const inbox = require('./inbox');

/**
 * 处理渠道与收件箱相关路由
 * @returns true 表示已处理（调用方应 return），false 表示不匹配
 */
async function handle(req, res, sendJson, readBody) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const method = req.method;
  const isChannelRoute = p === '/api/channels' || p.startsWith('/api/channels/');
  const isInboxRoute = p === '/api/inbox' || p.startsWith('/api/inbox/');
  if (!isChannelRoute && !isInboxRoute) return false;

  const isWebhook = p === '/api/channels/feishu/webhook' || p === '/api/channels/webhook/incoming';
  if (!isWebhook && !checkAuth(req, res)) return true;

  const respond = (statusCode, data) => {
    sendJson(req, res, statusCode, data);
    return true;
  };

  /* ===== 渠道状态 ===== */
  if (p === '/api/channels' && method === 'GET') {
    const orch = getOrchestrator();
    await orch.init();
    return respond( 200, { channels: orch.getChannelStatuses() });
  }

  /* ===== 飞书配置 ===== */
  if (p === '/api/channels/feishu/config' && method === 'GET') {
    const cfg = loadFeishuConfig();
    // 脱敏：不返回 appSecret
    return respond( 200, {
      appId: cfg.appId || '',
      mode: cfg.mode,
      enabled: cfg.enabled,
      autoReply: cfg.autoReply,
      hasAppSecret: !!cfg.appSecret,
      hasVerifyToken: !!cfg.verificationToken,
      hasEncryptKey: !!cfg.encryptKey
    });
  }
  if (p === '/api/channels/feishu/config' && method === 'POST') {
    const body = await readBody(req);
    const updates = {};
    if (body.appId !== undefined) updates.appId = String(body.appId).trim();
    if (body.appSecret !== undefined) updates.appSecret = String(body.appSecret).trim();
    if (body.verificationToken !== undefined) updates.verificationToken = String(body.verificationToken).trim();
    if (body.encryptKey !== undefined) updates.encryptKey = String(body.encryptKey).trim();
    if (body.mode !== undefined) updates.mode = ['webhook', 'longpoll'].includes(body.mode) ? body.mode : 'webhook';
    if (body.enabled !== undefined) updates.enabled = !!body.enabled;
    if (body.autoReply !== undefined) updates.autoReply = !!body.autoReply;
    saveFeishuConfig(updates);
    return respond( 200, { ok: true });
  }

  /* ===== 重启飞书渠道 ===== */
  if (p === '/api/channels/feishu/restart' && method === 'POST') {
    const orch = getOrchestrator();
    const r = await orch.restartChannel('feishu');
    return respond( r.error ? 400 : 200, r);
  }

  /* ===== 飞书 Webhook 回调入口 ===== */
  if (p === '/api/channels/feishu/webhook' && method === 'POST') {
    const orch = getOrchestrator();
    await orch.init();
    const feishu = orch.getChannel('feishu');
    if (!feishu) return respond( 500, { error: '飞书渠道未注册' });

    // 飞书回调需要原始 body，这里手动读取（readBody 会 JSON.parse）
    const body = await readBody(req);
    req._parsedBody = body;
    await feishu.handleWebhook(req, res);
    return true;
  }

  /* ===== 通用 Webhook 入口 ===== */
  if (p === '/api/channels/webhook/incoming' && method === 'POST') {
    const orch = getOrchestrator();
    await orch.init();
    const webhook = orch.getChannel('webhook');
    if (!webhook) return respond( 500, { error: 'Webhook 渠道未注册' });
    const body = await readBody(req);
    req._parsedBody = body;
    await webhook.handleWebhook(req, res);
    return true;
  }

  /* ===== 收件箱列表 ===== */
  if (p === '/api/inbox' && method === 'GET') {
    const filter = u.searchParams.get('filter') || 'pending';
    return respond( 200, { items: inbox.listInbox(filter) });
  }

  /* ===== 收件箱统计 ===== */
  if (p === '/api/inbox/stats' && method === 'GET') {
    return respond( 200, inbox.getStats());
  }

  /* ===== 收件箱设置 ===== */
  if (p === '/api/inbox/settings' && method === 'GET') {
    return respond( 200, inbox.loadSettings());
  }
  if (p === '/api/inbox/settings' && method === 'POST') {
    const body = await readBody(req);
    const updates = {};
    if (body.mode !== undefined) updates.mode = ['confirm', 'auto', 'auto_all'].includes(body.mode) ? body.mode : 'confirm';
    if (body.confidenceThreshold !== undefined) updates.confidenceThreshold = Math.min(1, Math.max(0, Number(body.confidenceThreshold) || 0.85));
    if (body.expireHours !== undefined) updates.expireHours = Math.min(720, Math.max(1, Number(body.expireHours) || 72));
    if (body.enableChannels !== undefined) updates.enableChannels = body.enableChannels;
    return respond( 200, { ok: true, settings: inbox.saveSettings(updates) });
  }

  /* ===== 审批通过 ===== */
  if (p.startsWith('/api/inbox/') && method === 'POST' && p.endsWith('/approve')) {
    const id = p.split('/')[3];
    const body = await readBody(req);
    const r = inbox.approveItem(id, body);
    return respond( r.error ? 400 : 200, r);
  }

  /* ===== 拒绝 ===== */
  if (p.startsWith('/api/inbox/') && method === 'POST' && p.endsWith('/reject')) {
    const id = p.split('/')[3];
    const body = await readBody(req);
    const r = inbox.rejectItem(id, String(body.reason || ''));
    return respond( r.error ? 400 : 200, r);
  }

  /* ===== 删除条目 ===== */
  if (p.startsWith('/api/inbox/') && method === 'DELETE') {
    const id = p.split('/')[3];
    const items = require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'inbox.json'), 'utf8');
    const list = JSON.parse(items || '[]');
    const next = list.filter(i => i.id !== id);
    require('fs').writeFileSync(require('path').join(__dirname, '..', 'data', 'inbox.json'), JSON.stringify(next, null, 2));
    return respond( 200, { ok: true });
  }

  return false; // 未匹配
}

module.exports = { handle };
