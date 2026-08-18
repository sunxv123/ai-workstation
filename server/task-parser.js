/**
 * LLM 消息→任务解析器
 *
 * 接收归一化消息（NormalizedMessage），调用已有 chat 模块（多供应商 LLM）
 * 将自然语言消息解析为结构化任务字段：
 *   { isTask, title, description, assignee, deadline, priority, tags, confidence, reason }
 *
 * 解析策略：
 *   1. 先判断消息是否包含任务意图（避免无意义消息也建任务）
 *   2. 提取关键字段，缺失字段给默认值
 *   3. 返回 confidence 置信度，低于阈值时进入待确认队列而非直接创建
 *
 * 如果 LLM 未配置 API Key，回退到基于规则的正则提取（降级模式）。
 */
const chat = require('./chat');

/* ---------- 系统 Prompt ---------- */
const SYSTEM_PROMPT = `你是一个任务提取助手。用户会给你一条来自即时通讯工具（飞书/钉钉等）的消息，你需要判断这条消息是否包含可执行的任务意图，并提取结构化信息。

输出格式为 JSON（不要包含 markdown 代码块标记，直接输出纯 JSON）：
{
  "isTask": true/false,
  "title": "任务标题（简洁，不超过30字）",
  "description": "任务详细描述（可多行）",
  "assignee": "负责人姓名（如消息中提及，否则为空字符串）",
  "deadline": "截止时间（YYYY-MM-DD 格式，如消息中提及；提及"今天""明天""下周一"等相对时间请换算为具体日期；无则留空）",
  "priority": "high/medium/low（根据语气和紧急程度判断，默认 medium）",
  "tags": ["标签1", "标签2"],
  "confidence": 0.0-1.0,
  "reason": "判断理由（简短说明为什么是/不是任务）"
}

判断规则：
- 包含明确动作词（完成/处理/安排/提交/ review/跟进/修复/准备/发送…）→ isTask=true
- 纯闲聊/问候/通知/已完成的汇报 → isTask=false
- 有截止时间暗示（"今天下班前""明天""周五前""月底前"）→ priority 提升
- "紧急""马上""ASAP""立刻" → priority=high
- 艾特某人 + 动作词 → 提取 assignee
- 如果消息是多条信息混合，只提取第一个可识别的任务

示例：
输入："@张三 明天下班前把季度报告发给我，急"
输出：{"isTask":true,"title":"发送季度报告","description":"张三需要发送季度报告","assignee":"张三","deadline":"2026-08-18","priority":"high","tags":["报告"],"confidence":0.92,"reason":"明确动作词+截止时间+紧急标记+指定负责人"}

输入："早上好，今天天气不错"
输出：{"isTask":false,"title":"","description":"","assignee":"","deadline":"","priority":"medium","tags":[],"confidence":0.95,"reason":"纯问候，无任务意图"}`;

/* ---------- 规则降级（无 LLM 时） ---------- */
function localDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseBaseDate(today) {
  const match = String(today || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date();
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return localDateString(date) === today ? date : new Date();
}

function ruleBasedParse(text, opts = {}) {
  const now = parseBaseDate(opts.today);
  const todayStr = localDateString(now);

  // 动作词触发
  const actionWords =
    /完成|处理|安排|提交|review|跟进|修复|准备|发送|确认|整理|更新|检查|部署|测试|审批|回复|完成|做|写|改|修|买|订|联系|通知|提醒|组织|召开|计划/;
  const isTask = actionWords.test(text);

  // 截止时间提取
  let deadline = '';
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (/今天|today/i.test(text)) deadline = todayStr;
  else if (/明天|tomorrow/i.test(text)) deadline = localDateString(tomorrow);
  else if (/下周一/.test(text)) {
    const day = now.getDay();
    const delta = day === 0 ? 1 : 8 - day;
    const d = new Date(now);
    d.setDate(d.getDate() + delta);
    deadline = localDateString(d);
  } else {
    // 绝对日期 YYYY-MM-DD
    const m = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) deadline = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    // X月X日
    const m2 = text.match(/(\d{1,2})月(\d{1,2})[日号]/);
    if (m2) deadline = `${now.getFullYear()}-${m2[1].padStart(2, '0')}-${m2[2].padStart(2, '0')}`;
  }

  // 负责人提取（@xxx）
  const assigneeMatch = text.match(/@([\u4e00-\u9fa5a-zA-Z_][\u4e00-\u9fa5a-zA-Z0-9_]{1,20})/);
  const assignee = assigneeMatch ? assigneeMatch[1] : '';

  // 紧急度
  const urgent = /急|紧急|马上|立刻|asap|尽快|urgent/i.test(text);
  const priority = urgent ? 'high' : 'medium';

  // 标题：取第一行或前 30 字
  const firstLine = text
    .split('\n')[0]
    .replace(/@\S+\s*/g, '')
    .trim();
  const title = firstLine.slice(0, 30) || text.slice(0, 30);

  return {
    isTask,
    title,
    description: text,
    assignee,
    deadline,
    priority,
    tags: [],
    confidence: isTask ? 0.6 : 0.5,
    reason: '规则匹配降级模式（未配置 LLM）'
  };
}

/* ---------- 对外接口 ---------- */
/**
 * 解析消息为结构化任务字段
 * @param {NormalizedMessage} msg
 * @param {Object} opts - { today: 'YYYY-MM-DD'（用于相对日期换算提示） }
 * @returns {Promise<ParsedTask>}
 */
async function parseMessage(msg, opts = {}) {
  const text = msg.text;
  if (!text || text.length < 2) {
    return {
      isTask: false,
      title: '',
      description: '',
      assignee: '',
      deadline: '',
      priority: 'medium',
      tags: [],
      confidence: 1.0,
      reason: '消息内容为空或过短'
    };
  }

  // 尝试 LLM 解析
  const activeKey = chat.getActiveKey();
  if (!activeKey) {
    // 降级：规则匹配
    return ruleBasedParse(text, opts);
  }

  try {
    const todayHint = opts.today || new Date().toISOString().slice(0, 10);
    const userMsg = `当前日期：${todayHint}\n消息来源：${msg.channel}${msg.senderName ? '，发送者：' + msg.senderName : ''}\n消息内容：\n${text}`;

    const reply = await chat.chat(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMsg }
      ],
      {} // 使用默认供应商和模型
    );

    // 清理可能的 markdown 代码块标记
    let cleaned = reply.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    const parsed = JSON.parse(cleaned);

    // 字段校验和默认值
    return {
      isTask: parsed.isTask !== false,
      title: String(parsed.title || '').slice(0, 100),
      description: String(parsed.description || text),
      assignee: String(parsed.assignee || ''),
      deadline: parsed.deadline || '',
      priority: ['high', 'medium', 'low'].includes(parsed.priority) ? parsed.priority : 'medium',
      tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : [],
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
      reason: String(parsed.reason || '')
    };
  } catch (e) {
    console.error('[task-parser] LLM parse failed:', e.message);
    // 降级到规则匹配
    return ruleBasedParse(text, opts);
  }
}

module.exports = { parseMessage, ruleBasedParse };
