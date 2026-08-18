/**
 * 新建项目（按模板创建骨架目录）
 * 模板根与项目根通过环境变量配置（默认空，未配置时该功能停用）
 * 模板根 = 编号文件夹（1、招标文件 / 2、合同及投标文件 …）所在目录
 * 新项目建在 PROJECT_ROOT 下，编号 = 现有最大编号 + 1
 * - GET  /api/project/next     预览下一个编号
 * - POST /api/project/new      创建项目 {name}
 */
const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = process.env.PROJECT_ROOT || '';
const TEMPLATE_ROOT = process.env.PROJECT_TEMPLATE_ROOT || '';

/** 读取目录下所有编号文件夹的编号列表（如 "13、xxx" → 13） */
function listNumberedDirs(root) {
  if (!fs.existsSync(root)) return [];
  const nums = [];
  for (const name of fs.readdirSync(root)) {
    const m = /^(\d+)、/.exec(name);
    if (m) nums.push(Number(m[1]));
  }
  return nums;
}

/** 下一个可用编号：项目根下最大编号 + 1 */
function nextNumber() {
  const nums = listNumberedDirs(PROJECT_ROOT);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

/** 模板的编号文件夹名（按编号升序） */
function templateDirs() {
  if (!fs.existsSync(TEMPLATE_ROOT)) return [];
  return fs
    .readdirSync(TEMPLATE_ROOT)
    .filter((n) => /^\d+、/.test(n))
    .sort((a, b) => {
      const na = Number(/^(\d+)、/.exec(a)[1]);
      const nb = Number(/^(\d+)、/.exec(b)[1]);
      return na - nb;
    });
}

/** 创建新项目。name 为项目名；返回 {ok, root, dirs} */
function createProject(name) {
  if (!PROJECT_ROOT) return { error: '未配置 PROJECT_ROOT，项目功能未启用' };
  name = String(name || '').trim();
  if (!name) return { error: '项目名称不能为空' };
  // 项目名不允许出现在编号文件夹名中，避免路径注入
  if (/[\\/:*?"<>|]/.test(name)) return { error: '项目名不能包含 \\ / : * ? " < > | 等字符' };

  const num = nextNumber();
  const projDir = `${PROJECT_ROOT}\\${num}、${name}`;
  if (fs.existsSync(projDir)) return { error: `项目目录已存在: ${projDir}` };

  const tpl = templateDirs();
  // 只建空骨架（1 层），不复制任何文件
  const created = [];
  for (const dir of tpl) {
    const full = path.join(projDir, dir);
    try {
      fs.mkdirSync(full, { recursive: true });
      created.push(dir);
    } catch (e) {
      // 已创建的目录保留，跳过出错的
      return { error: `创建 ${dir} 失败: ${e.message}`, root: projDir, created };
    }
  }
  return { ok: true, root: projDir, number: num, dirs: created };
}

module.exports = { PROJECT_ROOT, TEMPLATE_ROOT, nextNumber, templateDirs, createProject };
