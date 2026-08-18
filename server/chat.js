/**
 * AI 对话模块（多供应商）
 * 支持 Claude / 千问 / DeepSeek / Kimi / 小米 MiMo，供应商差异收敛在 server/providers.js。
 * - POST /api/chat  { messages, providerId?, model? } → 返回 assistant 回复
 * - API Key 按供应商存 data/config.json 的 providers.<id>.apiKey（claude 可回退 ANTHROPIC_API_KEY）
 */
const path = require('path');
const crypto = require('crypto');

const { PROVIDERS, listModels: providersListModels } = require('./providers');
const store = require('./lib/store');

const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(__dirname, '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const HISTORY_FILE = path.join(DATA_DIR, 'chat-history.json');
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isValidConfigSegment(value) {
  const segment = String(value || '');
  return /^[a-zA-Z0-9_-]+$/.test(segment) && !FORBIDDEN_KEYS.has(segment);
}

/* ---------- API Key 加密存储（AES-256-GCM） ----------
 * 设置环境变量 AES_SECRET 后，data/config.json 中的 apiKey 用认证加密保存，
 * 格式为 "gcm:<iv base64>:<tag base64>:<ciphertext base64>"。
 * 未设置 AES_SECRET 时回退明文存储，保证向后兼容（旧配置可直接读取）。
 */
const GCM_PREFIX = 'gcm:';
const GCM_SALT = Buffer.from('ai-workstation-static-salt-v2', 'utf8');
let cachedSecret = null;
let cachedGcmKey = null;

function configuredSecret() {
  return String(process.env.AES_SECRET || '').trim();
}

function gcmKey() {
  const secret = configuredSecret();
  if (!secret) return null;
  if (secret !== cachedSecret) {
    cachedSecret = secret;
    cachedGcmKey = crypto.scryptSync(secret, GCM_SALT, 32);
  }
  return cachedGcmKey;
}

function legacyKey() {
  const secret = String(process.env.AES_SECRET || '').trim();
  if (!secret) return null;
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

function encryptKey(plain) {
  const key = gcmKey();
  if (!key || !plain) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return GCM_PREFIX + [iv, tag, ciphertext].map((value) => value.toString('base64')).join(':');
}

function decryptKey(stored) {
  if (!stored || typeof stored !== 'string') return stored;
  if (stored.startsWith(GCM_PREFIX)) {
    const key = gcmKey();
    if (!key) return stored;
    try {
      const [ivText, tagText, ciphertextText] = stored.slice(GCM_PREFIX.length).split(':');
      const iv = Buffer.from(ivText, 'base64');
      const tag = Buffer.from(tagText, 'base64');
      if (iv.length !== 12 || tag.length !== 16 || ciphertextText === undefined) return '';
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const ciphertext = Buffer.from(ciphertextText, 'base64');
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }
  if (stored.startsWith('enc:')) {
    const key = legacyKey();
    if (!key) return stored;
    try {
      const parts = stored.split(':');
      if (parts.length < 3) return stored;
      const iv = Buffer.from(parts[1], 'base64');
      const ciphertext = Buffer.from(parts.slice(2).join(':'), 'base64');
      const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }
  return stored;
}

/** 读取配置并迁移旧字段：顶层 apiKey（sk-ant-…）→ providers.claude.apiKey；"ollama" 等无效值忽略 */
function loadConfig() {
  const raw = store.readJson(CONFIG_FILE, {});
  const cfg = {
    providers: {},
    currentProvider: 'claude',
    currentModel: ''
  };
  if (raw.providers && typeof raw.providers === 'object') {
    for (const k of Object.keys(raw.providers)) {
      cfg.providers[k] = raw.providers[k];
      if (cfg.providers[k] && cfg.providers[k].apiKey) {
        cfg.providers[k].apiKey = decryptKey(cfg.providers[k].apiKey);
      }
    }
  }
  const legacy = String(raw.apiKey || '').trim();
  if (legacy) {
    const looksClaude = /^(sk-ant|sk-|Bearer\s)/i.test(legacy) && !/^(ollama|local|本地)$/i.test(legacy);
    if (looksClaude && !cfg.providers.claude) cfg.providers.claude = { apiKey: decryptKey(legacy) };
  }
  if (raw.currentProvider) cfg.currentProvider = raw.currentProvider;
  if (raw.currentModel) cfg.currentModel = raw.currentModel;
  // 校验 currentProvider 是否在注册表内，否则回退 claude
  if (!PROVIDERS.some((p) => p.id === cfg.currentProvider)) cfg.currentProvider = 'claude';
  return cfg;
}

/** 合并写配置：updates 支持点路径（如 'providers.qwen.apiKey'），保留未知字段，不覆盖其它供应商 key */
function saveConfig(updates) {
  const keys = Object.keys(updates || {});
  const paths = keys.map((key) => ({ key, parts: key.split('.') }));
  for (const { key, parts } of paths) {
    if (parts.some((part) => !isValidConfigSegment(part))) {
      throw new Error('invalid config key: ' + key);
    }
  }

  store.updateJsonSync(
    CONFIG_FILE,
    (cfg) => {
      for (const { key, parts } of paths) {
        let obj = cfg;
        for (let i = 0; i < parts.length - 1; i++) {
          if (typeof obj[parts[i]] !== 'object' || obj[parts[i]] === null) obj[parts[i]] = {};
          obj = obj[parts[i]];
        }
        let value = updates[key];
        if (parts[parts.length - 1] === 'apiKey') value = encryptKey(value);
        obj[parts[parts.length - 1]] = value;
      }
      return cfg;
    },
    {}
  );
  return loadConfig();
}

function getProvider(id) {
  return PROVIDERS.find((p) => p.id === id) || null;
}
function getProviders() {
  // 返回给前端：不含 apiKey；支持 config 里持久化的模型覆盖
  const cfg = loadConfig();
  return PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    label: p.label,
    models:
      cfg.providers?.[p.id]?.models && Array.isArray(cfg.providers[p.id].models) && cfg.providers[p.id].models.length
        ? cfg.providers[p.id].models
        : p.models
  }));
}

/** 取指定供应商已解析的 key（config 优先，claude 回退环境变量） */
function getApiKeyFor(providerId) {
  const cfg = loadConfig();
  const provider = getProvider(providerId);
  if (!provider) return '';
  const key = (cfg.providers?.[provider.id]?.apiKey || '').trim();
  if (provider.id === 'claude' && !key) return process.env.ANTHROPIC_API_KEY || '';
  return key;
}

/** 当前供应商已解析的 key */
function getActiveKey() {
  const cfg = loadConfig();
  return getApiKeyFor(cfg.currentProvider);
}

/** 拉取供应商模型列表（透传 providers.listModels） */
async function listModels(providerId) {
  return providersListModels(providerId, getApiKeyFor(providerId));
}

/** 按供应商路由调用。opts = { providerId, model }，缺省用 currentProvider */
async function chat(messages, opts = {}) {
  // 兼容老调用：chat(messages, 'claude-opus-5') 传字符串当作 model
  if (typeof opts === 'string') opts = { model: opts };
  const cfg = loadConfig();
  const provider = getProvider(opts.providerId || cfg.currentProvider || 'claude');
  if (!provider) throw new Error('未知供应商: ' + (opts.providerId || cfg.currentProvider));

  const apiKey = String(cfg.providers?.[provider.id]?.apiKey || '').trim();
  if (!apiKey) {
    const err = new Error(provider.label + ' 未配置 API Key');
    err.needsKey = true;
    err.providerId = provider.id;
    throw err;
  }

  const model = opts.model || cfg.currentModel || provider.models[0].id;
  const headers = provider.buildHeaders(apiKey);
  const body = provider.buildBody(model, messages);

  let lastErr = null;
  for (const base of provider.baseUrls) {
    try {
      const res = await fetch(base, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        let detail = '';
        try {
          detail = await res.text();
        } catch {
          /* Some providers return an unreadable error body. */
        }
        throw new Error(`HTTP ${res.status}: ${detail.slice(0, 300)}`);
      }
      return provider.parseResponse(await res.json());
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(provider.label + ' 请求失败: ' + (lastErr.message || lastErr));
}

/** 读写对话历史（最近 N 条） */
function getHistory(limit = 50) {
  const h = store.readJson(HISTORY_FILE, []);
  return h.slice(-limit);
}
function pushHistory(msg) {
  store.updateJsonSync(
    HISTORY_FILE,
    (history) => {
      history.push({ ...msg, ts: new Date().toISOString() });
      return history.slice(-200);
    },
    []
  );
}

module.exports = {
  chat,
  getProvider,
  getProviders,
  loadConfig,
  saveConfig,
  isValidConfigSegment,
  getActiveKey,
  getApiKeyFor,
  listModels,
  getHistory,
  pushHistory
};
