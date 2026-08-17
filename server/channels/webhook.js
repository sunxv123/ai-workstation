/**
 * Generic HTTP webhook channel.
 * Body: { text|content|message, id?, sender?, channel?, metadata? }
 */
const { BaseChannel } = require('./base');

class WebhookChannel extends BaseChannel {
  constructor() {
    super('webhook', '通用 Webhook', { mode: 'webhook', configured: true });
  }

  isConfigured() {
    return true;
  }

  async handleWebhook(req, res) {
    const body = req._parsedBody || {};
    const text = String(body.text || body.content || body.message || '').trim();
    if (!text) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'text/content/message field required' }));
    }

    await this.emitMessage({
      channel: 'webhook',
      messageId: body.id || body.messageId || ('wh-' + Date.now()),
      text,
      rawType: body.type || 'text',
      senderId: body.sender || body.userId || '',
      senderName: body.senderName || body.from || '',
      chatId: body.chatId || body.channel || '',
      chatName: body.chatName || '',
      timestamp: body.timestamp ? Number(body.timestamp) : Date.now(),
      metadata: body.metadata || {}
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
}

module.exports = { WebhookChannel };
