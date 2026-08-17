/**
 * 应用启动 + 习惯记录
 * - GET  /api/apps      返回桌面扫描的应用列表
 * - POST /api/launch    启动指定应用（.lnk 或 .exe），记录习惯
 * - GET  /api/habits    返回习惯统计（供首页推荐排序）
 * - POST /api/scan      重新扫描桌面
 */
const path = require('path');
const { execFile, spawn } = require('child_process');
const store = require('./lib/store');

const DATA_DIR = process.env.WORKSTATION_DATA_DIR || path.join(__dirname, '..', 'data');
const APPS_FILE = path.join(DATA_DIR, 'apps.json');
const HABITS_FILE = path.join(DATA_DIR, 'habits.json');

// 需要"单实例"守卫的应用：exe 内置本地服务器，重复启动会端口冲突
// 进程名 = 可执行文件名（不含扩展名），通过环境变量 SINGLE_INSTANCE_EXES（逗号分隔）配置
const SINGLE_INSTANCE_EXES = (process.env.SINGLE_INSTANCE_EXES || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function isProcessRunning(processName) {
  return new Promise((resolve) => {
    try {
      const ps = spawn(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `try { if (Get-Process -Name '${processName}' -ErrorAction Stop) { 'RUNNING' } else { 'IDLE' } } catch { 'IDLE' }`
        ],
        { windowsHide: true }
      );
      let out = '';
      ps.stdout.on('data', (d) => (out += d));
      ps.on('close', () => resolve(/RUNNING/.test(out)));
      ps.on('error', () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

function scanDesktop() {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell',
      ['-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'desktop-scan.ps1')],
      { encoding: 'utf8' },
      (err, stdout) => {
        if (err) return reject(err);
        resolve(store.readJson(APPS_FILE, []));
      }
    );
  });
}

function recordHabit(name) {
  return store.updateJsonSync(
    HABITS_FILE,
    (habits) => {
      const now = new Date();
      const h = habits.find((x) => x.name === name);
      const ts = now.toISOString();
      if (h) {
        h.count += 1;
        h.lastUsed = ts;
        h.days = h.days || [];
        if (!h.days.includes(now.getDay())) h.days.push(now.getDay());
        // keep recent launches (for 时段分析), max 200
        h.times = h.times || [];
        h.times.push(now.getHours());
        if (h.times.length > 200) h.times = h.times.slice(-200);
      } else {
        habits.push({ name, count: 1, lastUsed: ts, days: [now.getDay()], times: [now.getHours()] });
      }
      return habits;
    },
    []
  );
}

function habitsSummary() {
  const habits = store.readJson(HABITS_FILE, []);
  const hour = new Date().getHours();
  return habits
    .map((h) => {
      // score = 使用次数 × 时段贴合度（当前小时是否在其常用时段）
      const hourScore = h.times && h.times.includes(hour) ? 1.5 : 1;
      const recency = h.lastUsed ? (Date.now() - new Date(h.lastUsed).getTime()) / 86400000 : 99;
      return {
        name: h.name,
        count: h.count,
        score: Math.round(h.count * hourScore),
        lastUsed: h.lastUsed,
        recencyDays: Math.round(recency * 10) / 10
      };
    })
    .sort((a, b) => b.score - a.score);
}

function launchApp(app) {
  return new Promise((resolve, reject) => {
    const isLnk = app.path.endsWith('.lnk');
    // 用 spawn + detached + stdio ignore，立即返回不等待 GUI 退出
    const processName = path.basename(app.path, '.exe').replace(/\.lnk$/, '');
    const guard = SINGLE_INSTANCE_EXES.find((n) => processName.includes(n));
    const start = () => {
      let child;
      try {
        if (isLnk) {
          // cmd start 处理 .lnk，detached 让它在后台独立运行
          child = spawn('cmd', ['/c', 'start', '""', app.path], {
            windowsHide: true,
            detached: true,
            stdio: 'ignore'
          });
        } else {
          // GUI 程序不能带 windowsHide: true——会隐藏主窗口，用户看到"没反应"
          child = spawn(app.path, [], {
            detached: true,
            stdio: 'ignore'
          });
        }
        child.on('error', (err) => reject(new Error('启动失败: ' + err.message)));
        child.unref();
        // 给一点时间让错误冒出来
        setTimeout(() => resolve({ ok: true }), 300);
      } catch (e) {
        reject(e);
      }
    };
    if (guard) {
      isProcessRunning(processName).then((running) => {
        if (running) return resolve({ ok: true, already: true });
        start();
      });
    } else {
      start();
    }
  });
}

module.exports = {
  scanDesktop,
  recordHabit,
  habitsSummary,
  launchApp,
  isProcessRunning,
  readJson: store.readJson,
  writeJson: store.writeJsonAtomic,
  APPS_FILE,
  HABITS_FILE,
  DATA_DIR
};
