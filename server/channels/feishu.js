const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { BaseChannel } = require('./base');

const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'channels', 'feishu.json');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function loadFeishuConfig() {
  const fileConfig = readJson(CONFIG_FILE, {});
  return {
    appId: fileConfig.appId || process.env.FEISHU_APP_ID || '',
    appSecret: fileConfig.appSecret || process.env.FEISHU_APP_SECRET || '',
    verificationToken: fileConfig.verificationToken || process.env.FEISHU_VERIFY_TOKEN || '',
    encryptKey: fileConfig.encryptKey || process.env.FEISHU_ENCRYPT_KEY || '',
    mode: fileConfig.mode || 'webhook',
    autoReply: fileConfig.autoReply !== false,
    enabled: fileConfig.enabled !== false && !!(fileConfig.appId || process.env.FEISHU_APP_ID)
  };
}

function saveFeishuConfig(updates) {
  const next = { ...readJson(CONFIG_FILE, {}), ...updates };
  writeJson(CONFIG_FILE, next);
  return next;
}

function decryptEvent(encryptKey, encryptedBase64) {
  const key = crypto.createHash('sha256').update(encryptKey, 'utf8').digest();
  const ciphertext = Buffer.from(encryptedBase64, 'base64');
  const iv = ciphertext.subarray(0, 16);
  const data = ciphertext.subarray(16);
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

function extractText(messageEvent) {
  if (!messageEvent || !messageEvent.message) return '';
  const message = messageEvent.message;
  if (message.message_type === 'text') {
    try {
      return String(JSON.parse(message.content).text || '').trim();
    } catch {
      return '';
    }
  }
  if (message.message_type === 'post' || message.message_type === 'rich_text') {
    try {
      const content = JSON.parse(message.content);
      const lines = (content.content || []).map((row) =>
        (row || []).map((node) => node.text || node.name || '').join('')
      );
      return [content.title || '', ...lines].filter(Boolean).join('\n').trim();
    } catch {
      return '';
    }
  }
  return `[${message.message_type || 'unknown'}]`;
}

function sendResponse(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  return res.end(JSON.stringify(data));
}

class FeishuChannel extends BaseChannel {
  constructor() {
    super('feishu', '飞书', loadFeishuConfig());
    this._wsClient = null;
  }

  _reloadConfig() {
    this.config = loadFeishuConfig();
    return this.config;
  }

  isConfigured() {
    const config = this._reloadConfig();
    if (!config.appId || !config.appSecret) return false;
    if (config.mode === 'webhook' && !config.verificationToken) return false;
    return true;
  }

  getStatus() {
    const config = this._reloadConfig();
    return {
      id: this.id,
      name: this.name,
      running: this._started,
      mode: config.mode,
      configured: this.isConfigured(),
      enabled: config.enabled,
      hasAppId: !!config.appId,
      hasAppSecret: !!config.appSecret,
      hasEncryptKey: !!config.encryptKey,
      hasVerifyToken: !!config.verificationToken
    };
  }

  async handleWebhook(req, res) {
    const config = this._reloadConfig();
    if (!config.verificationToken) {
      return sendResponse(res, 403, { error: 'Feishu verification not configured' });
    }

    let body = req._parsedBody || {};
    if (body.encrypt) {
      if (!config.encryptKey) return sendResponse(res, 403, { error: 'Feishu encryption not configured' });
      try {
        body = decryptEvent(config.encryptKey, body.encrypt);
      } catch {
        return sendResponse(res, 400, { error: 'decryption failed' });
      }
    }

    const suppliedToken = body.header ? body.header.token : body.token;
    if (suppliedToken !== config.verificationToken) {
      return sendResponse(res, 401, { error: 'token mismatch' });
    }

    if (body.type === 'url_verification') {
      return sendResponse(res, 200, { challenge: body.challenge });
    }

    const eventType = body.type || (body.header && body.header.event_type) || '';
    if (eventType === 'im.message.receive_v1') {
      const event = body.event || {};
      const text = extractText(event);
      if (text) {
        await this.emitMessage({
          channel: 'feishu',
          messageId: (event.message && event.message.message_id) || '',
          text,
          rawType: (event.message && event.message.message_type) || 'text',
          senderId: (event.sender && event.sender.sender_id && event.sender.sender_id.open_id) || '',
          senderName: (event.sender && event.sender.sender_id && event.sender.sender_id.name) || '',
          chatId: (event.message && event.message.chat_id) || '',
          chatName: '',
          timestamp: Date.now(),
          metadata: {
            eventType,
            chatType: (event.message && event.message.chat_type) || '',
            messageId: (event.message && event.message.message_id) || ''
          }
        });
      }
    }

    return sendResponse(res, 200, { code: 0 });
  }

  async start() {
    const config = this._reloadConfig();
    if (!this.isConfigured()) return;
    if (config.mode !== 'longpoll') {
      this._started = true;
      return;
    }

    try {
      const lark = require('@larksuiteoapi/node-sdk');
      const wsClient = new lark.WSClient({
        appId: config.appId,
        appSecret: config.appSecret,
        loggerLevel: lark.LoggerLevel.info
      });
      wsClient.start({
        eventDispatcher: new lark.EventDispatcher({}).register({
          'im.message.receive_v1': async (data) => {
            const text = extractText(data);
            if (!text) return;
            await this.emitMessage({
              channel: 'feishu',
              messageId: data.message?.message_id || '',
              text,
              rawType: data.message?.message_type || 'text',
              senderId: data.sender?.sender_id?.open_id || '',
              senderName: data.sender?.sender_id?.name || '',
              chatId: data.message?.chat_id || '',
              chatName: '',
              timestamp: Date.now(),
              metadata: {
                eventType: 'im.message.receive_v1',
                chatType: data.message?.chat_type || '',
                messageId: data.message?.message_id || ''
              }
            });
          }
        })
      });
      this._wsClient = wsClient;
      this._started = true;
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') console.error('[feishu] start failed:', error.message);
    }
  }

  async stop() {
    if (this._wsClient) {
      try {
        this._wsClient.close();
      } catch {
        // The optional SDK may already have closed the socket.
      }
      this._wsClient = null;
    }
    this._started = false;
  }
}

module.exports = {
  CONFIG_FILE,
  FeishuChannel,
  loadFeishuConfig,
  saveFeishuConfig,
  decryptEvent,
  extractText
};
