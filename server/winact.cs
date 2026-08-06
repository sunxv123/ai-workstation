using System;
using System.Runtime.InteropServices;

class WinAct
{
    [DllImport("user32.dll")]
    static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")]
    static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")]
    static extern bool IsHungAppWindow(IntPtr hWnd);

    static int Main(string[] args)
    {
        if (args.Length == 0) { return 2; }
        long raw;
        if (!long.TryParse(args[0], out raw)) { return 3; }
        IntPtr h = new IntPtr(raw);
        if (h == IntPtr.Zero || !IsWindow(h)) { return 4; }

        // UI 线程 5 秒未响应 -> 假死，不唤醒不置前，避免把无响应窗口带上前台
        if (IsHungAppWindow(h)) { return 5; }

        // 窗口最小化或不可见 -> 异步恢复（不等待目标进程处理，避免卡死）
        if (IsIconic(h) || !IsWindowVisible(h))
        {
            ShowWindowAsync(h, 9); // SW_RESTORE
        }

        // 置前：附加线程输入绕过 Windows 前台锁，提高 SetForegroundWindow 成功率
        uint winPid, fgPid;
        uint winTid = GetWindowThreadProcessId(h, out winPid);
        IntPtr fg = GetForegroundWindow();
        uint fgTid = GetWindowThreadProcessId(fg, out fgPid);
        bool attached = false;
        if (fgTid != winTid)
        {
            try { attached = AttachThreadInput(winTid, fgTid, true); } catch { }
        }
        BringWindowToTop(h);
        SetForegroundWindow(h);
        if (attached)
        {
            try { AttachThreadInput(winTid, fgTid, false); } catch { }
        }
        return 0;
    }
}
