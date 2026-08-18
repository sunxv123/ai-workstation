/**
 * 模型供应商注册表
 * 收敛各供应商的协议差异（baseUrl/headers/body/parse），chat() 统一路由。
 * - Claude 走 Anthropic Messages API（非 OpenAI 兼容）
 * - 千问/DeepSeek/Kimi/小米 走 OpenAI 兼容 chat completions
 * 小米 MiMo 官方 baseUrl 未完全确认，放双 baseUrl（官方优先 + 阿里云百炼兜底）。
 */
const MAX_TOKENS = 4096;

/** 各供应商"列出模型"的 GET 端点（OpenAI 风格 /v1/models，响应 data[].id） */
const MODELS_ENDPOINTS = {
  claude: 'https://api.anthropic.com/v1/models',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
  deepseek: 'https://api.deepseek.com/models',
  kimi: 'https://api.moonshot.cn/v1/models',
  mimo: 'https://api.mimo.mi.com/v1/models'
};

function listHeadersFor(provider, apiKey) {
  return provider.id === 'claude'
    ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    : { Authorization: 'Bearer ' + apiKey };
}

/** 拉取某供应商的模型列表；失败返回 {ok:false,error}（前端回退内置列表） */
async function listModels(providerId, apiKey) {
  const p = PROVIDERS.find((x) => x.id === providerId);
  if (!p) return { ok: false, error: '未知供应商' };
  if (!apiKey) return { ok: false, error: '未配置 API Key' };
  const url = MODELS_ENDPOINTS[providerId];
  if (!url) return { ok: false, error: '该供应商不支持拉取' };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, { headers: listHeadersFor(p, apiKey), signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
    const data = await res.json();
    const models = (data.data || [])
      .map((m) => m && m.id)
      .filter(Boolean)
      .map((id) => ({ id, label: id }));
    if (!models.length) return { ok: false, error: '接口未返回模型' };
    return { ok: true, models };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

const PROVIDERS = [
  {
    id: 'claude',
    name: 'Claude',
    label: 'Claude（Anthropic）',
    baseUrls: ['https://api.anthropic.com/v1/messages'],
    models: [
      { id: 'claude-opus-5', label: 'Opus 5（最强）' },
      { id: 'claude-sonnet-5', label: 'Sonnet 5（平衡）' },
      { id: 'claude-haiku-4-5', label: 'Haiku 4.5（最快）' }
    ],
    buildHeaders(apiKey) {
      return { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
    },
    buildBody(model, messages) {
      return {
        model,
        max_tokens: MAX_TOKENS,
        messages: messages.filter((m) => m.role !== 'system'),
        system:
          messages
            .filter((m) => m.role === 'system')
            .map((m) => String(m.content || ''))
            .join('\n') || undefined
      };
    },
    parseResponse(data) {
      return (
        (data.content || [])
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('') || '(空回复)'
      );
    }
  },
  {
    id: 'qwen',
    name: 'Qwen',
    label: '千问 Qwen（阿里百炼）',
    baseUrls: ['https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'],
    models: [
      { id: 'qwen-max', label: 'qwen-max（最强）' },
      { id: 'qwen-plus', label: 'qwen-plus（平衡）' },
      { id: 'qwen-turbo', label: 'qwen-turbo（最快）' }
    ],
    buildHeaders(apiKey) {
      return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey };
    },
    buildBody(model, messages) {
      return { model, max_tokens: MAX_TOKENS, messages };
    },
    parseResponse(data) {
      return data.choices?.[0]?.message?.content || '(空回复)';
    }
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    label: 'DeepSeek（深度求索）',
    baseUrls: ['https://api.deepseek.com/chat/completions'],
    models: [
      { id: 'deepseek-v4-flash', label: 'deepseek-v4-flash（通用）' },
      { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro（Preview 强推理）' }
    ],
    buildHeaders(apiKey) {
      return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey };
    },
    buildBody(model, messages) {
      return { model, max_tokens: MAX_TOKENS, messages };
    },
    parseResponse(data) {
      return data.choices?.[0]?.message?.content || '(空回复)';
    }
  },
  {
    id: 'kimi',
    name: 'Kimi',
    label: 'Kimi（月之暗面）',
    baseUrls: ['https://api.moonshot.cn/v1/chat/completions'],
    models: [
      { id: 'kimi-k2.6', label: 'kimi-k2.6（最新强推理）' },
      { id: 'kimi-latest', label: 'kimi-latest（跟随最新）' },
      { id: 'moonshot-v1-128k', label: 'moonshot-v1-128k（128k 上下文）' }
    ],
    buildHeaders(apiKey) {
      return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey };
    },
    buildBody(model, messages) {
      return { model, max_tokens: MAX_TOKENS, messages };
    },
    parseResponse(data) {
      return data.choices?.[0]?.message?.content || '(空回复)';
    }
  },
  {
    id: 'mimo',
    name: 'MiMo',
    label: '小米 MiMo',
    baseUrls: [
      'https://api.mimo.mi.com/v1/chat/completions',
      'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'
    ],
    models: [
      { id: 'mimo-v2-pro', label: 'mimo-v2-pro（强）' },
      { id: 'mimo-v2-flash', label: 'mimo-v2-flash（快）' }
    ],
    buildHeaders(apiKey) {
      return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey };
    },
    buildBody(model, messages) {
      return { model, max_tokens: MAX_TOKENS, messages };
    },
    parseResponse(data) {
      return data.choices?.[0]?.message?.content || '(空回复)';
    }
  }
];

module.exports = { PROVIDERS, MODELS_ENDPOINTS, listHeadersFor, listModels };
