/**
 * 正在运行的应用（v2：不依赖 MainWindowHandle）
 * - listRunning(knownApps)  用 EnumWindows 枚举真实窗口，按进程名匹配已知应用
 * - activate(pid)           恢复窗口（SW_RESTORE）+ 置前台 + 可选 hwnd 精确恢复
 *
 * 为什么不用 MainWindowHandle：
 * 微信/企业微信/QQ 等聊天软件最小化到托盘后，Windows 会把 MainWindowHandle 清零，
 * 导致「运行中」列表丢失这些应用、点击切换无效。改用 EnumWindows 枚举真实窗口，
 * 窗口最小化/隐藏到托盘仍在枚举结果里，从而能识别 + 恢复。
 */
const { execFile } = require('child_process');
const path = require('path');

function runPS(script) {
  return new Promise((resolve, reject) => {
    // 前置 chcp 65001 保证中文窗口标题以 UTF-8 输出
    const full = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; chcp 65001 | Out-Null; ` + script;
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', full],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) return reject(err);
        resolve(stdout);
      });
  });
}

function matchKnown(knownApps, processName) {
  const want = String(processName).toLowerCase();
  for (const a of knownApps || []) {
    for (const p of [a.target, a.path]) {
      if (!p) continue;
      const base = path.basename(p, path.extname(p)).toLowerCase();
      if (base === want) return a;
    }
  }
  return null;
}

/** 枚举有真实窗口的进程；每个进程取面积最大的主窗口；已知应用排前，最多 50 个 */
function listRunning(knownApps) {
  const script = `
    Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public class RunEnum {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lp);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder t, int n);
  [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hWnd);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lp);
  public struct RECT { public int L, T, R, B; }
}
"@
    $out = New-Object System.Collections.Generic.List[object]
    $cb = [RunEnum+EnumWindowsProc]{ param($h, $l)
      $pid2 = 0
      [RunEnum]::GetWindowThreadProcessId($h, [ref]$pid2) | Out-Null
      $p = Get-Process -Id $pid2 -ErrorAction SilentlyContinue
      if ($p -and $p.ProcessName) {
        $r = New-Object RunEnum+RECT
        [RunEnum]::GetWindowRect($h, [ref]$r) | Out-Null
        $area = [math]::Max(0, $r.R - $r.L) * [math]::Max(0, $r.B - $r.T)
        $sb = New-Object System.Text.StringBuilder 512
        [RunEnum]::GetWindowText($h, $sb, 512) | Out-Null
        $t = $sb.ToString()
        # 挂起判定：窗口 UI 线程 5 秒未处理消息（微信假死即属此类）。hung=1 时只记录不激活。
        $hung = 0
        if ([RunEnum]::IsHungAppWindow($h)) { $hung = 1 }
        # 过滤：0 面积（隐藏托盘残留）、1x1 占位、IME/输入法辅助窗口、无标题窗口
        if ($area -lt 4000) { return $true }
        if ($t -match 'Default IME|MSCTFIME|BaiduImeUIPMsgWindow|Baidu_IMUIMGR|Baiducn_UIProxy|GDI\\+ Window|WxTrayIconMessageWindow|stateBar|inputBar|Windows 输入体验|Screen Magnifier') { return $true }
        if ($t -eq '') { return $true }
        $out.Add([PSCustomObject]@{ pid = $pid2; name = $p.ProcessName; title = $t; hwnd = $h; area = $area; hung = $hung })
      }
      return $true
    }
    [RunEnum]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
    $out | ConvertTo-Json -Compress -Depth 3
  `;
  return runPS(script).then(out => {
    let wins;
    try { wins = JSON.parse(out); } catch { wins = []; }
    if (!Array.isArray(wins)) wins = wins ? [wins] : [];

    // 每个进程只保留"面积最大"的主窗口（面积能真实反映主窗口；
    // 标题在最小化到托盘时可能读空，不能用来选主窗口）
    const byProc = new Map();
    for (const w of wins) {
      const key = w.pid;
      if (!byProc.has(key)) byProc.set(key, []);
      byProc.get(key).push(w);
    }
    const result = [];
    for (const [pid, ws] of byProc) {
      const first = ws[0];
      const app = matchKnown(knownApps, first.name);
      const best = ws.reduce((a, b) => (b.area > a.area ? b : a), ws[0]);
      // 同进程有任一窗口挂起 → 整个进程标记挂起（微信主窗假死时 hwnd 挂起）
      const hung = ws.some(w => w.hung === 1);
      result.push({ pid, name: first.name, title: best.title, hwnd: best.hwnd, hung, app: app ? app.name : null });
    }

    // 去重同名进程（微信多实例只留一个）+ 已知应用排前 + 挂起进程排最后 + 上限 50
    const seen = new Set();
    const final = [];
    const sortKey = (r) => r.app ? 'app:' + r.app : 'proc:' + String(r.name).toLowerCase();
    const sorted = result.sort((a, b) => {
      if (!!a.hung !== !!b.hung) return (a.hung ? 1 : 0) - (b.hung ? 1 : 0); // 挂起的沉底
      return (a.app ? 0 : 1) - (b.app ? 0 : 1);
    });
    for (const r of sorted) {
      const key = sortKey(r);
      if (seen.has(key)) continue;
      seen.add(key);
      final.push(r);
      if (final.length >= 50) break;
    }
    // hwnd 需要给前端，点击切换时回传精确定位窗口（area 仅供排序，不返回）
    return final.map(({ area, ...rest }) => rest);
  });
}

/** 激活窗口：优先用原生 winact.exe（毫秒级，ShowWindowAsync 异步恢复避免卡死）。
 *  hwnd 存在 → winact.exe 直接恢复+置前。
 *  无 hwnd → 回退 PowerShell 按 pid 找主窗口。
 */
const WINACT = path.join(__dirname, 'winact.exe');
const fs = require('fs');

const ACTIVATE_SCRIPT = `
  $ErrorActionPreference = 'Stop'
  $processId = 0
  if (-not [int]::TryParse($env:WORKSTATION_ACTIVATE_PID, [ref]$processId) -or $processId -le 0) {
    throw 'invalid pid'
  }
  $proc = Get-Process -Id $processId -ErrorAction Stop
  $h = $proc.MainWindowHandle
  if ($h -eq [IntPtr]::Zero) { 'NOHWND'; exit }
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ActWin32 {
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hWnd);
}
"@
  if ([ActWin32]::IsHungAppWindow($h)) { 'HUNG'; exit }
  if ([ActWin32]::IsIconic($h) -or -not [ActWin32]::IsWindowVisible($h)) {
    [ActWin32]::ShowWindowAsync($h, 9) | Out-Null
  }
  [ActWin32]::SetForegroundWindow($h) | Out-Null
  'OK'
`;

function positiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('invalid ' + label);
  return number;
}

function activate(pid, hwnd, execProcess) {
  execProcess = execProcess || execFile;
  let num;
  try { num = positiveInteger(pid, 'pid'); }
  catch (error) { return Promise.reject(error); }

  const hasHwnd = hwnd !== undefined && hwnd !== null && hwnd !== '';
  let h = 0;
  if (hasHwnd) {
    try { h = positiveInteger(hwnd, 'hwnd'); }
    catch (error) { return Promise.reject(error); }
  }

  if (hasHwnd && fs.existsSync(WINACT)) {
    // 原生工具：恢复(异步) + 置前，毫秒级
    return new Promise((resolve) => {
      execProcess(WINACT, [String(h)], { windowsHide: true, timeout: 10000 }, (err) => {
        if (!err) return resolve({ ok: true });
        const code = Number(err && err.code);
        // winact 返回 4 = 窗口句柄失效；返回 5 = 窗口假死
        if (code === 5) return resolve({ ok: false, error: '应用已无响应（假死），请先关闭并重新打开' });
        const msg = code === 4 || /exit code 4/.test(String(err)) || String(err.code || '').includes('4')
          ? '窗口句柄已失效（应用可能已关闭）' : ('切换失败: ' + (err.message || err.code || ''));
        resolve({ ok: false, error: msg });
      });
    });
  }

  // 回退：按 pid 找主窗口（无 hwnd 时）
  return new Promise((resolve, reject) => {
    execProcess('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ACTIVATE_SCRIPT],
      {
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, WORKSTATION_ACTIVATE_PID: String(num) }
      },
      (err, stdout) => {
        if (err) return reject(err);
        const out = String(stdout).trim();
        if (out === 'OK') return resolve({ ok: true });
        if (out === 'HUNG') return resolve({ ok: false, error: '应用已无响应（假死），请先关闭并重新打开' });
        resolve({ ok: false, error: '未找到可恢复的窗口（已完全退出到托盘）' });
      });
  });
}

module.exports = { listRunning, activate };
