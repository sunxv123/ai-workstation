/**
 * 文件搜索 + 磁盘管理
 * - GET  /api/drives    列出所有本地磁盘（含可移动设备），带空间使用率
 * - GET  /api/search?q= 递归搜索 桌面/下载/文档/所有磁盘 中的文件
 * - GET  /api/open      打开指定路径的文件/文件夹
 */
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const FIXED_DIRS = ['Desktop', 'Downloads', 'Documents'];

function runPS(script) {
  return new Promise((resolve, reject) => {
    // 前置 chcp 65001 保证中文卷名以 UTF-8 输出
    const full = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; chcp 65001 | Out-Null; ` + script;
    execFile(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', full],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) return reject(err);
        resolve(stdout);
      }
    );
  });
}

/** 磁盘列表：名称/盘符/大小/可用/可移动 */
async function getDrives() {
  const script = `
    $drives = Get-WmiObject Win32_LogicalDisk | Where-Object { $_.DriveType -eq 3 -or $_.DriveType -eq 2 }
    foreach ($d in $drives) {
      $out = [PSCustomObject]@{
        id    = $d.DeviceID
        name  = if ($d.VolumeName) { $d.VolumeName } else { $d.DeviceID }
        fs    = $d.FileSystem
        size  = if ($d.Size) { [math]::Round($d.Size / 1GB, 1) } else { 0 }
        free  = if ($d.FreeSpace) { [math]::Round($d.FreeSpace / 1GB, 1) } else { 0 }
        type  = if ($d.DriveType -eq 2) { 'removable' } else { 'fixed' }
      }
      $out | ConvertTo-Json -Compress
    }
  `;
  const out = await runPS(script);
  const drives = out
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((s) => {
      try {
        return JSON.parse(s);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return drives;
}

/** 列出磁盘根目录内容（供"浏览磁盘"） */
async function listDir(p) {
  // Windows 盘符路径（如 C:\ 或 C:）不做 path.resolve（避免被拼到当前目录）
  let resolved = p;
  if (!/^[a-zA-Z]:\\?$/.test(String(p).trim())) {
    resolved = path.resolve(p);
  }
  if (!resolved || resolved.length < 3) return [];
  let entries;
  try {
    entries = fs.readdirSync(resolved, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => !e.name.startsWith('$'))
    .map((e) => {
      const full = path.join(resolved, e.name);
      let size = null;
      if (e.isFile()) {
        try {
          size = fs.statSync(full).size;
        } catch {
          /* The entry may disappear during enumeration. */
        }
      }
      return { name: e.name, isDir: e.isDirectory(), size, path: full };
    })
    .slice(0, 500);
}

/** 递归搜索文件名（限定目录，带超时），返回匹配路径列表 */
async function searchFiles(q, rootDir, limit = 40, timeoutMs = 6000) {
  const results = [];
  const lowerQuery = String(q || '').toLowerCase();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
  }, timeoutMs);

  async function walk(dir, depth) {
    if (timedOut || results.length >= limit || depth > 5) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (timedOut || results.length >= limit) break;
      const name = entry.name;
      if (name.startsWith('$') || name === 'System Volume Information' || name === 'node_modules' || name === '.git')
        continue;
      if (name.toLowerCase().includes(lowerQuery)) {
        results.push({ name, path: path.join(dir, name), isDir: entry.isDirectory() });
      }
      if (entry.isDirectory() && depth < 5 && !timedOut && results.length < limit) {
        await new Promise((resolve) => setImmediate(resolve));
        await walk(path.join(dir, name), depth + 1);
      }
    }
  }

  try {
    await walk(rootDir, 0);
    return results.slice(0, limit);
  } finally {
    clearTimeout(timer);
  }
}

/** 搜索：遍历固定目录 + 所有磁盘根（浅层） */
async function searchAll(q) {
  q = String(q || '')
    .trim()
    .toLowerCase();
  if (q.length < 1) return [];
  const out = [];
  // 固定目录（深度5）
  for (const dirName of FIXED_DIRS) {
    const base = path.join(os_homedir(), dirName);
    if (fs.existsSync(base)) {
      const r = await searchFiles(q, base, 20, 4000);
      out.push(...r);
    }
  }
  // 所有磁盘根（深度3，避免太深）
  try {
    const drives = await getDrives();
    for (const d of drives) {
      const root = d.id + '\\';
      if (fs.existsSync(root)) {
        const r = await searchFiles(q, root, 15, 2500);
        out.push(...r);
      }
    }
  } catch {
    /* Unavailable drives are skipped. */
  }
  // 去重 + 截断
  const seen = new Set();
  return out
    .filter((f) => {
      if (seen.has(f.path)) return false;
      seen.add(f.path);
      return true;
    })
    .slice(0, 60);
}

function openPath(p, spawnProcess) {
  spawnProcess = spawnProcess || spawn;
  return new Promise((resolve, reject) => {
    try {
      // 裸盘符（如 C:）补尾斜杠，explorer.exe 才能识别为磁盘根
      if (/^[a-zA-Z]:$/.test(String(p).trim())) p = p.trim() + '\\';
      // explorer.exe 打开路径：若窗口已存在则复用并聚焦到最前，否则新开窗口
      // 注意：不能用 windowsHide，否则资源管理器窗口也被隐藏
      const child = spawnProcess('explorer.exe', [p], { detached: true, stdio: 'ignore' });
      child.on('error', reject);
      child.unref();
      setTimeout(() => resolve({ ok: true }), 200);
    } catch (e) {
      reject(e);
    }
  });
}

/** 最近打开的文件夹：读 Windows Recent 跳转列表（read-recent-dirs.py） */
function getRecentDirs() {
  return new Promise((resolve) => {
    const py = process.env.WORKSTATION_PYTHON || 'python';
    const script = path.join(__dirname, 'read-recent-dirs.py');
    execFile(
      py,
      [script],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        if (err) return resolve([]);
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve([]);
        }
      }
    );
  });
}

const os_homedir = () => process.env.USERPROFILE || '';

module.exports = { getDrives, listDir, searchFiles, searchAll, openPath, getRecentDirs };
