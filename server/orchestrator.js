/**
 * 渠道编排器（Orchestrator）
 *
 * 职责：连接「渠道适配器」→「任务解析器」→「收件箱」的完整数据流。
 *
 * 数据流：
 *   渠道消息 (NormalizedMessage)
 *     → task-parser.parseMessage() 解析为结构化任务
 *     → 根据 inbox settings.mode 决定路由：
 *         'confirm'  → 入 inbox 待人工确认
 *         'auto'     → confidence ≥ 阈值 → 直接建待办；否则入 inbox
 *         'auto_all' → 全部直接建待办
 *     → 返回处理结果
 *
 * 初始化时注册所有渠道，注入 onMessage 回调。
 */
const { FeishuChannel } = require('./channels/feishu');
const { WebhookChannel } = require('./channels/webhook');
const { parseMessage } = require('./task-parser');
const inbox = require('./inbox');

class ChannelOrchestrator {
  constructor() {
    this.channels = new Map();
    this._initialized = false;
  }

  /** 初始化所有渠道并注入消息回调 */
  async init() {
    if (this._initialized) return;

    // 注册渠道
    const feishu = new FeishuChannel();
    const webhook = new WebhookChannel();

    this.channels.set('feishu', feishu);
    this.channels.set('webhook', webhook);

    // 注入消息处理回调
    for (const ch of this.channels.values()) {
      ch.onMessage((msg) => this._handleMessage(msg));
    }

    // 启动长连接渠道（webhook 模式不需要主动启动）
    const settings = inbox.loadSettings();
    for (const [id, ch] of this.channels) {
      if (settings.enableChannels[id] !== false) {
        try {
          await ch.start();
        } catch (e) {
          console.error(`[orchestrator] 渠道 ${id} 启动失败:`, e.message);
        }
      }
    }

    this._initialized = true;
    console.log('[orchestrator] 初始化完成，已注册渠道:', [...this.channels.keys()]);
  }

  /**
   * 处理来自任意渠道的消息
   * @param {NormalizedMessage} msg
   * @returns {Promise<Object>} 处理结果 { action, inboxId?, todoId?, parsed }
   */
  async _handleMessage(msg) {
    console.log(
      `[orchestrator] 收到消息 [${msg.channel}] from ${msg.senderName || msg.senderId}: ${msg.text.slice(0, 50)}...`
    );

    const settings = inbox.loadSettings();

    // 检查渠道是否启用
    if (settings.enableChannels[msg.channel] === false) {
      console.log(`[orchestrator] 渠道 ${msg.channel} 已禁用，跳过`);
      return { action: 'skipped', reason: 'channel_disabled' };
    }

    // 去重检查（同一 messageId 不重复处理）
    const existing = inbox.listInbox('all');
    const dup = existing.find((i) => i.sourceMessageId === msg.messageId && i.sourceChannel === msg.channel);
    if (dup) {
      console.log(`[orchestrator] 消息已处理过（${msg.messageId}），跳过`);
      return { action: 'duplicate', inboxId: dup.id };
    }

    // LLM 解析
    const today = new Date().toISOString().slice(0, 10);
    let parsed;
    try {
      parsed = await parseMessage(msg, { today });
    } catch (e) {
      console.error('[orchestrator] 解析失败:', e.message);
      return { action: 'error', error: e.message };
    }

    // 不是任务 → 忽略
    if (!parsed.isTask) {
      console.log(`[orchestrator] 消息未被识别为任务: ${parsed.reason}`);
      return { action: 'not_task', parsed };
    }

    // 路由决策
    if (settings.mode === 'auto_all') {
      // 全部自动创建
      const todo = inbox.autoCreateTodo(msg, parsed);
      return { action: 'auto_created', todoId: todo.id, parsed };
    }

    if (settings.mode === 'auto' && parsed.confidence >= settings.confidenceThreshold) {
      // 高置信度自动创建
      const todo = inbox.autoCreateTodo(msg, parsed);
      return { action: 'auto_created', todoId: todo.id, parsed };
    }

    // 默认：入 inbox 待确认
    const item = inbox.addInboxItem(msg, parsed);
    console.log(`[orchestrator] 任务已入收件箱 (${item.id})，等待确认`);
    return { action: 'pending', inboxId: item.id, parsed };
  }

  /** 获取所有渠道状态 */
  getChannelStatuses() {
    const result = [];
    for (const [id, ch] of this.channels) {
      result.push(ch.getStatus());
    }
    return result;
  }

  /** 获取指定渠道（用于 webhook 路由分发） */
  getChannel(id) {
    return this.channels.get(id) || null;
  }

  /** 重新加载配置后重启渠道 */
  async restartChannel(id) {
    const ch = this.channels.get(id);
    if (!ch) return { error: '渠道不存在' };
    await ch.stop();
    // 重新创建实例（加载新配置）
    let newCh;
    if (id === 'feishu') newCh = new FeishuChannel();
    else if (id === 'webhook') newCh = new WebhookChannel();
    else return { error: '未知渠道' };
    newCh.onMessage((msg) => this._handleMessage(msg));
    this.channels.set(id, newCh);
    const settings = inbox.loadSettings();
    if (settings.enableChannels[id] !== false) {
      try {
        await newCh.start();
      } catch (e) {
        return { error: e.message };
      }
    }
    return { ok: true, status: newCh.getStatus() };
  }
}

// 单例
let instance = null;
function getOrchestrator() {
  if (!instance) instance = new ChannelOrchestrator();
  return instance;
}

module.exports = { getOrchestrator, ChannelOrchestrator };
