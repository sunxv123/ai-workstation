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
const fs = require('fs');
const path = require('path');
const todos = require('./todos');

const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(__dirname, '..', 'data');
const INBOX_FILE = path.join(DATA_DIR, 'inbox.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'inbox-settings.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

/* ---------- 配置 ---------- */
function loadSettings() {
  return readJson(SETTINGS_FILE, {
    mode: 'confirm',          // 'confirm' | 'auto' | 'auto_all'
    confidenceThreshold: 0.85, // auto 模式下直接创建的置信度阈值
    expireHours: 72,          // pending 条目过期时间（小时）
    enableChannels: {         // 各渠道开关
      feishu: true,
      webhook: true
    }
  });
}
function saveSettings(updates) {
  const cur = readJson(SETTINGS_FILE, {});
  const next = { ...cur, ...updates };
  writeJson(SETTINGS_FILE, next);
  return next;
}

/* ---------- Inbox 操作 ---------- */
function listInbox(filter = 'pending') {
  const items = readJson(INBOX_FILE, []);
  const now = Date.now();
  const settings = loadSettings();
  const expireMs = settings.expireHours * 3600 * 1000;

  // 标记过期
  let changed = false;
  for (const item of items) {
    if (item.status === 'pending' && (now - item.createdAt > expireMs)) {
      item.status = 'expired';
      changed = true;
    }
  }
  if (changed) writeJson(INBOX_FILE, items);

  if (filter === 'all') return items;
  return items.filter(i => i.status === filter);
}

/**
 * 添加一条 inbox 条目（由 orchestrator 调用）
 * @param {Object} msg - 归一化消息
 * @param {Object} parsed - LLM 解析结果
 * @returns {Object} 创建的 inbox 条目
 */
function addInboxItem(msg, parsed) {
  const items = readJson(INBOX_FILE, []);
  const item = {
    id: 'inb' + Date.now() + Math.random().toString(36).slice(2, 6),
    status: 'pending',
    // 来源信息
    sourceChannel: msg.channel,
    sourceMessageId: msg.messageId,
    sourceSender: msg.senderName || msg.senderId || '',
    sourceText: msg.text,           // 原始消息文本（可追溯）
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
    todoId: null,     // 审批通过后创建的待办 ID
    rejectReason: null
  };
  items.push(item);
  // 保留最近 500 条
  if (items.length > 500) items.splice(0, items.length - 500);
  writeJson(INBOX_FILE, items);
  return item;
}

/**
 * 审批通过 → 创建待办
 * @param {string} id - inbox 条目 ID
 * @param {Object} overrides - 用户编辑后的字段覆盖
 * @returns {Object} { ok, todoId } 或 { error }
 */
function approveItem(id, overrides = {}) {
  const items = readJson(INBOX_FILE, []);
  const item = items.find(i => i.id === id);
  if (!item) return { error: '条目不存在' };
  if (item.status !== 'pending') return { error: '条目状态不允许审批（当前：' + item.status + '）' };

  // 合并用户编辑
  const p = item.parsed;
  const title = String(overrides.title || p.title || '').trim();
  if (!title) return { error: '任务标题不能为空' };

  const todoItem = todos.addTodo(title, {
    source: 'channel:' + item.sourceChannel,
    priority: overrides.priority || p.priority,
    urgent: overrides.priority === 'high' || overrides.urgent,
    nextDue: overrides.deadline || p.deadline || undefined
  });

  item.status = 'approved';
  item.approvedAt = new Date().toISOString();
  item.todoId = todoItem.id;
  // 更新解析字段（如果用户编辑了）
  if (overrides.title) item.parsed.title = overrides.title;
  if (overrides.description) item.parsed.description = overrides.description;
  if (overrides.assignee) item.parsed.assignee = overrides.assignee;
  if (overrides.deadline) item.parsed.deadline = overrides.deadline;
  if (overrides.priority) item.parsed.priority = overrides.priority;

  writeJson(INBOX_FILE, items);
  return { ok: true, todoId: todoItem.id, todo: todoItem };
}

/**
 * 拒绝条目
 * @param {string} id
 * @param {string} reason - 拒绝原因
 */
function rejectItem(id, reason = '') {
  const items = readJson(INBOX_FILE, []);
  const item = items.find(i => i.id === id);
  if (!item) return { error: '条目不存在' };
  if (item.status !== 'pending') return { error: '条目状态不允许操作' };

  item.status = 'rejected';
  item.rejectReason = reason;
  writeJson(INBOX_FILE, items);
  return { ok: true };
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
  const items = readJson(INBOX_FILE, []);
  items.push({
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
  });
  if (items.length > 500) items.splice(0, items.length - 500);
  writeJson(INBOX_FILE, items);
  return todoItem;
}

/**
 * 获取统计信息
 */
function getStats() {
  const items = readJson(INBOX_FILE, []);
  const pending = items.filter(i => i.status === 'pending').length;
  const approved = items.filter(i => i.status === 'approved').length;
  const rejected = items.filter(i => i.status === 'rejected').length;
  const expired = items.filter(i => i.status === 'expired').length;
  return { pending, approved, rejected, expired, total: items.length };
}

module.exports = {
  loadSettings, saveSettings,
  listInbox, addInboxItem, approveItem, rejectItem, autoCreateTodo, getStats
};
