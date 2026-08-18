/**
 * 待确认任务收件箱（Inbox）
 *
 * 管理从各渠道消息解析出的待确认任务条目。
 *
 * 工作模式（由配置控制）：
 *   - 'confirm'  : 所有解析出的任务先入 inbox，等待人工审批后才创建待办
 *   - 'auto'     : 高置信度（≥阈值）直接自动创建待办；低置信度入 inbox 待确认
 *   - 'auto_all' : 全部自动创建（跳过 inbox），但仍记录来源可追溯
 *
 * Inbox 条目状态：pending → approved（已通过→已建待办）/ rejected / expired
 *
 * 数据文件：data/inbox.json
 */
const path = require('path');
const todos = require('./todos');
const store = require('./lib/store');

const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(__dirname, '..', 'data');
const INBOX_FILE = path.join(DATA_DIR, 'inbox.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'inbox-settings.json');
const DEFAULT_SETTINGS = {
  mode: 'confirm',
  confidenceThreshold: 0.85,
  expireHours: 72,
  enableChannels: {
    feishu: true,
    webhook: true
  }
};

/* ---------- 配置 ---------- */
function normalizeSettings(settings) {
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    enableChannels: {
      ...DEFAULT_SETTINGS.enableChannels,
      ...(settings && settings.enableChannels)
    }
  };
}

function loadSettings() {
  return normalizeSettings(store.readJson(SETTINGS_FILE, {}));
}
function saveSettings(updates) {
  return store.updateJsonSync(SETTINGS_FILE, (current) => normalizeSettings({ ...current, ...updates }), {});
}

/* ---------- Inbox 操作 ---------- */
function listInbox(filter = 'pending') {
  const items = store.readJson(INBOX_FILE, []);
  const now = Date.now();
  const settings = loadSettings();
  const expireMs = settings.expireHours * 3600 * 1000;

  // 标记过期
  let changed = false;
  for (const item of items) {
    const createdAt = Date.parse(item.createdAt);
    if (item.status === 'pending' && Number.isFinite(createdAt) && now - createdAt > expireMs) {
      item.status = 'expired';
      changed = true;
    }
  }
  if (changed) store.writeJsonAtomic(INBOX_FILE, items);

  if (filter === 'all') return items;
  return items.filter((i) => i.status === filter);
}

/**
 * 添加一条 inbox 条目（由 orchestrator 调用）
 * @param {Object} msg - 归一化消息
 * @param {Object} parsed - LLM 解析结果
 * @returns {Object} 创建的 inbox 条目
 */
function addInboxItem(msg, parsed) {
  const item = {
    id: 'inb' + Date.now() + Math.random().toString(36).slice(2, 6),
    status: 'pending',
    // 来源信息
    sourceChannel: msg.channel,
    sourceMessageId: msg.messageId,
    sourceSender: msg.senderName || msg.senderId || '',
    sourceText: msg.text, // 原始消息文本（可追溯）
    sourceTimestamp: msg.timestamp,
    sourceMetadata: msg.metadata || {},
    // 解析结果
    parsed: {
      title: parsed.title,
      description: parsed.description,
      assignee: parsed.assignee,
      deadline: parsed.deadline,
      priority: parsed.priority,
      tags: parsed.tags,
      confidence: parsed.confidence,
      reason: parsed.reason
    },
    // 审批信息
    createdAt: new Date().toISOString(),
    approvedAt: null,
    approvedBy: null,
    todoId: null, // 审批通过后创建的待办 ID
    rejectReason: null
  };
  store.updateJsonSync(
    INBOX_FILE,
    (items) => {
      items.push(item);
      // 保留最近 500 条
      if (items.length > 500) items.splice(0, items.length - 500);
      return items;
    },
    []
  );
  return item;
}

/**
 * 审批通过 → 创建待办
 * @param {string} id - inbox 条目 ID
 * @param {Object} overrides - 用户编辑后的字段覆盖
 * @returns {Object} { ok, todoId } 或 { error }
 */
function approveItem(id, overrides = {}) {
  let result;
  store.updateJsonSync(
    INBOX_FILE,
    (items) => {
      const item = items.find((i) => i.id === id);
      if (!item) {
        result = { error: '条目不存在' };
        return items;
      }
      if (item.status === 'approved' && item.todoId) {
        result = { ok: true, todoId: item.todoId, alreadyApproved: true };
        return items;
      }
      if (item.status !== 'pending') {
        result = { error: '条目状态不允许审批（当前：' + item.status + '）' };
        return items;
      }

      const p = item.parsed;
      const title = String(overrides.title || p.title || '').trim();
      if (!title) {
        result = { error: '任务标题不能为空' };
        return items;
      }

      const todoItem = todos.addTodo(title, {
        source: 'channel:' + item.sourceChannel,
        priority: overrides.priority || p.priority,
        urgent: overrides.priority === 'high' || overrides.urgent,
        nextDue: overrides.deadline || p.deadline || undefined
      });

      item.status = 'approved';
      item.approvedAt = new Date().toISOString();
      item.todoId = todoItem.id;
      if (overrides.title) item.parsed.title = overrides.title;
      if (overrides.description) item.parsed.description = overrides.description;
      if (overrides.assignee) item.parsed.assignee = overrides.assignee;
      if (overrides.deadline) item.parsed.deadline = overrides.deadline;
      if (overrides.priority) item.parsed.priority = overrides.priority;
      result = { ok: true, todoId: todoItem.id, todo: todoItem };
      return items;
    },
    []
  );
  return result;
}

/**
 * 拒绝条目
 * @param {string} id
 * @param {string} reason - 拒绝原因
 */
function rejectItem(id, reason = '') {
  let result;
  store.updateJsonSync(
    INBOX_FILE,
    (items) => {
      const item = items.find((i) => i.id === id);
      if (!item) {
        result = { error: '条目不存在' };
        return items;
      }
      if (item.status !== 'pending') {
        result = { error: '条目状态不允许操作' };
        return items;
      }

      item.status = 'rejected';
      item.rejectReason = reason;
      result = { ok: true };
      return items;
    },
    []
  );
  return result;
}

/**
 * 直接自动创建待办（auto 模式用）
 * @param {Object} msg - 归一化消息
 * @param {Object} parsed - LLM 解析结果
 * @returns {Object} 创建的待办
 */
function autoCreateTodo(msg, parsed) {
  const title = parsed.title || msg.text.slice(0, 30);
  const todoItem = todos.addTodo(title, {
    source: 'channel:' + msg.channel,
    priority: parsed.priority,
    urgent: parsed.priority === 'high',
    nextDue: parsed.deadline || undefined
  });

  // 同时记录到 inbox（状态为 approved，可追溯）
  const inboxItem = {
    id: 'inb' + Date.now() + Math.random().toString(36).slice(2, 6),
    status: 'approved',
    sourceChannel: msg.channel,
    sourceMessageId: msg.messageId,
    sourceSender: msg.senderName || msg.senderId || '',
    sourceText: msg.text,
    sourceTimestamp: msg.timestamp,
    sourceMetadata: msg.metadata || {},
    parsed: {
      title: parsed.title,
      description: parsed.description,
      assignee: parsed.assignee,
      deadline: parsed.deadline,
      priority: parsed.priority,
      tags: parsed.tags,
      confidence: parsed.confidence,
      reason: parsed.reason
    },
    createdAt: new Date().toISOString(),
    approvedAt: new Date().toISOString(),
    approvedBy: 'auto',
    todoId: todoItem.id,
    rejectReason: null
  };
  store.updateJsonSync(
    INBOX_FILE,
    (items) => {
      items.push(inboxItem);
      if (items.length > 500) items.splice(0, items.length - 500);
      return items;
    },
    []
  );
  return todoItem;
}

function deleteItem(id) {
  let deleted = false;
  store.updateJsonSync(
    INBOX_FILE,
    (items) => {
      const next = items.filter((item) => item.id !== id);
      deleted = next.length !== items.length;
      return next;
    },
    []
  );
  return deleted;
}

/**
 * 获取统计信息
 */
function getStats() {
  const items = store.readJson(INBOX_FILE, []);
  const pending = items.filter((i) => i.status === 'pending').length;
  const approved = items.filter((i) => i.status === 'approved').length;
  const rejected = items.filter((i) => i.status === 'rejected').length;
  const expired = items.filter((i) => i.status === 'expired').length;
  return { pending, approved, rejected, expired, total: items.length };
}

module.exports = {
  loadSettings,
  saveSettings,
  listInbox,
  addInboxItem,
  approveItem,
  rejectItem,
  autoCreateTodo,
  deleteItem,
  getStats
};
