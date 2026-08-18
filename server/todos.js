/**
 * 待办事项（自动 + 手动）
 * - GET  /api/todos             列表（未完成在前，按 紧急→优先级→到期日 排序，周期待办自动重现）
 * - POST /api/todos             { text, priority, urgent, repeat, repeatConfig, nextDue, source } 新增
 * - POST /api/todos/:id/toggle  勾选/取消
 * - DELETE /api/todos/:id       删除
 * - POST /api/todos/generate    从"建议"自动生成待办
 */
const path = require('path');
const store = require('./lib/store');

const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(__dirname, '..', 'data');
const TODOS_FILE = path.join(DATA_DIR, 'todos.json');

/* ---------- 日期工具 ---------- */
/** 本地时区 → 'YYYY-MM-DD'（不能用 toISOString，那是 UTC） */
function dateOnly(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function parseDateOnly(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}
/** 月末/闰年钳制：day 超当月天数则取月末 */
function clampDay(year, monthIndex, day) {
  const dim = daysInMonth(year, monthIndex);
  return Math.min(day, dim);
}

/**
 * 计算重复待办的下一次到期日。
 * repeat: 'daily'|'weekly'|'monthly'|'yearly'
 * cfg: { weekday(0-6) | dayOfMonth(1-31) | monthDay:{month,day} }
 * from: Date（本地）；includeToday: 今天算不算一期
 * 返回 Date（本地零点）
 */
function nextOccurrence(repeat, cfg, from, { includeToday = false } = {}) {
  const base = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (repeat === 'daily') {
    return includeToday ? base : addDays(base, 1);
  }
  if (repeat === 'weekly') {
    const wd = cfg && cfg.weekday != null ? Number(cfg.weekday) : 1;
    let delta = (wd - base.getDay() + 7) % 7;
    if (!includeToday && delta === 0) delta = 7;
    return addDays(base, delta);
  }
  if (repeat === 'monthly') {
    const dom = cfg && cfg.dayOfMonth ? Number(cfg.dayOfMonth) : 1;
    let cand = new Date(base.getFullYear(), base.getMonth(), clampDay(base.getFullYear(), base.getMonth(), dom));
    if (cand < base || (!includeToday && cand.getTime() === base.getTime())) {
      const nm = base.getMonth() + 1;
      const y = base.getFullYear() + Math.floor(nm / 12);
      const mi = nm % 12;
      cand = new Date(y, mi, clampDay(y, mi, dom));
    }
    return cand;
  }
  if (repeat === 'yearly') {
    const md = (cfg && cfg.monthDay) || { month: 1, day: 1 };
    let y = base.getFullYear();
    let cand = new Date(y, Number(md.month) - 1, clampDay(y, Number(md.month) - 1, Number(md.day)));
    if (cand < base || (!includeToday && cand.getTime() === base.getTime())) {
      y++;
      cand = new Date(y, Number(md.month) - 1, clampDay(y, Number(md.month) - 1, Number(md.day)));
    }
    return cand;
  }
  return base;
}

function validDateStr(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}
function sanitizeRepeatConfig(repeat, cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  if (repeat === 'weekly')
    return { weekday: Number.isInteger(c.weekday) && c.weekday >= 0 && c.weekday <= 6 ? c.weekday : 1 };
  if (repeat === 'monthly') return { dayOfMonth: c.dayOfMonth >= 1 && c.dayOfMonth <= 31 ? Number(c.dayOfMonth) : 1 };
  if (repeat === 'yearly') {
    const m =
      c.monthDay && Number(c.monthDay.month) >= 1 && Number(c.monthDay.month) <= 12 ? Number(c.monthDay.month) : 1;
    const d = c.monthDay && Number(c.monthDay.day) >= 1 && Number(c.monthDay.day) <= 31 ? Number(c.monthDay.day) : 1;
    return { monthDay: { month: m, day: d } };
  }
  return null;
}

/* ---------- 规范化 + 周期重现 ---------- */
function normalizeTodo(t) {
  return {
    ...t,
    priority: ['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
    urgent: !!t.urgent,
    repeat: ['daily', 'weekly', 'monthly', 'yearly'].includes(t.repeat) ? t.repeat : null,
    repeatConfig: sanitizeRepeatConfig(t.repeat, t.repeatConfig),
    nextDue: validDateStr(t.nextDue) ? t.nextDue : null
  };
}

/** 周期待办到期（nextDue 严格早于今天）→ 重置为未完成并推进到下一期 */
function reactivateRecurring(todos, todayStr) {
  let changed = false;
  for (const t of todos) {
    if (!t.repeat || !t.nextDue || t.nextDue >= todayStr) continue;
    t.done = false;
    t.doneAt = null;
    t.nextDue = dateOnly(nextOccurrence(t.repeat, t.repeatConfig, new Date(), { includeToday: false }));
    changed = true;
  }
  if (changed) store.writeJsonAtomic(TODOS_FILE, todos);
  return changed;
}

function sortTodos(a, b) {
  if (!!a.done !== !!b.done) return a.done ? 1 : -1;
  if (!!a.urgent !== !!b.urgent) return a.urgent ? -1 : 1;
  const pr = { high: 0, medium: 1, low: 2 };
  const pa = pr[a.priority] ?? 1;
  const pb = pr[b.priority] ?? 1;
  if (pa !== pb) return pa - pb;
  const da = a.nextDue ? Date.parse(a.nextDue) : Infinity;
  const db = b.nextDue ? Date.parse(b.nextDue) : Infinity;
  if (da !== db) return da - db;
  return Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0);
}

function listTodos() {
  const todos = store.readJson(TODOS_FILE, []);
  const today = dateOnly(new Date());
  const normalized = todos.map(normalizeTodo);
  reactivateRecurring(normalized, today);
  return normalized.sort(sortTodos);
}

/* ---------- 增删改 ---------- */
function addTodo(text, opts = {}) {
  if (typeof opts === 'string') opts = { source: opts };
  const { source, priority, urgent, repeat, repeatConfig, nextDue } = opts;
  const rp = ['daily', 'weekly', 'monthly', 'yearly'].includes(repeat) ? repeat : null;
  const rc = sanitizeRepeatConfig(rp, repeatConfig);
  const item = {
    id: 't' + Date.now() + Math.random().toString(36).slice(2, 6),
    text,
    done: false,
    source: source || 'manual',
    createdAt: new Date().toISOString(),
    priority: ['high', 'medium', 'low'].includes(priority) ? priority : 'medium',
    urgent: !!urgent,
    repeat: rp,
    repeatConfig: rc,
    nextDue: rp
      ? dateOnly(nextOccurrence(rp, rc, new Date(), { includeToday: true }))
      : validDateStr(nextDue)
        ? nextDue
        : dateOnly(new Date())
  };
  store.updateJsonSync(
    TODOS_FILE,
    (todos) => {
      todos.push(item);
      return todos;
    },
    []
  );
  return item;
}

function toggleTodo(id) {
  let toggled = null;
  store.updateJsonSync(
    TODOS_FILE,
    (todos) => {
      toggled = todos.find((x) => x.id === id) || null;
      if (!toggled) return todos;
      toggled.done = !toggled.done;
      if (toggled.done) toggled.doneAt = new Date().toISOString();
      else toggled.doneAt = null;
      return todos;
    },
    []
  );
  return toggled;
}

function deleteTodo(id) {
  let deleted = false;
  store.updateJsonSync(
    TODOS_FILE,
    (todos) => {
      const next = todos.filter((x) => x.id !== id);
      deleted = next.length !== todos.length;
      return next;
    },
    []
  );
  return deleted;
}

/** 从 pending 建议自动生成待办（已生成过的不重复） */
function generateFromSuggestions(suggestions) {
  let added = 0;
  store.updateJsonSync(
    TODOS_FILE,
    (todos) => {
      for (const s of suggestions || []) {
        if (s.status !== 'pending') continue;
        const exists = todos.some((t) => t.text === s.action && !t.done);
        if (exists) continue;
        todos.push({
          id: 't' + Date.now() + Math.random().toString(36).slice(2, 6) + added,
          text: s.action,
          done: false,
          source: 'auto',
          suggestionId: s.id,
          createdAt: new Date().toISOString(),
          priority: 'medium',
          urgent: false,
          repeat: null,
          repeatConfig: null,
          nextDue: dateOnly(new Date())
        });
        added++;
      }
      return todos;
    },
    []
  );
  return added;
}

module.exports = {
  listTodos,
  addTodo,
  toggleTodo,
  deleteTodo,
  generateFromSuggestions,
  nextOccurrence,
  dateOnly,
  sanitizeRepeatConfig,
  sortTodos
};
