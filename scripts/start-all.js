/**
 * AI Workstation 一键启动
 * 同时启动：
 *   1. Node-RED（端口 1880）：工作流画布 /admin + 静态首页 /
 *   2. API 服务（端口 1999）：/api/*
 * 通过 --env-file-if-exists=.env 加载本地个人配置（如 PROJECT_ROOT 等）
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// 若存在 .env，读取其中的个人路径配置（缺失时不报错）
// 优先用内置 loadEnvFile（Node 21.7+），否则手写解析兜底（Node 18+ 兼容）
(function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(file);
      return;
    } catch (e) {
      return;
    }
  }
  try {
    const text = fs.readFileSync(file, 'utf8');
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!m) continue;
      let value = m[2].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[m[1]] === undefined) process.env[m[1]] = value;
    }
  } catch (e) {
    /* 无 .env 属正常 */
  }
})();

function start(name, cmd, args) {
  console.log(`[${name}] 启动中...`);
  const child = spawn(cmd, args, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    env: { ...process.env }
  });
  child.stdout.on('data', (d) => process.stdout.write(`[${name}] ${d}`));
  child.stderr.on('data', (d) => process.stdout.write(`[${name}] ${d}`));
  child.on('exit', (code) => console.log(`[${name}] 退出 code=${code}`));
  return child;
}

// 1. Node-RED（uiHost 在 settings.js 中设为 127.0.0.1，仅本机监听）
start('Node-RED', 'node', ['node_modules/node-red/red.js', '--userDir', ROOT, '--port', '1880']);
// 2. API
start('API', 'node', ['api-server.js']);

console.log('=== AI 智能工作台 ===');
console.log('  首页:    http://localhost:1880/');
console.log('  画布:    http://localhost:1880/admin');
console.log('  API:     http://localhost:1999/api/apps');
console.log('  按 Ctrl+C 停止');
