using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

class WinAct
{
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int maxCount);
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

    static readonly Regex IgnoredTitle = new Regex(
        @"Default IME|MSCTFIME|BaiduImeUIPMsgWindow|Baidu_IMUIMGR|Baiducn_UIProxy|GDI\+ Window|WxTrayIconMessageWindow|stateBar|inputBar|Windows 输入体验|Screen Magnifier",
        RegexOptions.CultureInvariant);

    static string JsonString(string value)
    {
        if (value == null) { return "null"; }
        StringBuilder output = new StringBuilder("\"");
        foreach (char character in value)
        {
            switch (character)
            {
                case '\"': output.Append("\\\""); break;
                case '\\': output.Append("\\\\"); break;
                case '\b': output.Append("\\b"); break;
                case '\f': output.Append("\\f"); break;
                case '\n': output.Append("\\n"); break;
                case '\r': output.Append("\\r"); break;
                case '\t': output.Append("\\t"); break;
                default:
                    if (character < 32) { output.Append("\\u" + ((int)character).ToString("x4")); }
                    else { output.Append(character); }
                    break;
            }
        }
        return output.Append('\"').ToString();
    }

    static int ListWindows()
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        List<string> records = new List<string>();
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
        {
            try
            {
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid == 0) { return true; }

                RECT rect;
                if (!GetWindowRect(hWnd, out rect)) { return true; }
                long width = Math.Max(0, rect.Right - rect.Left);
                long height = Math.Max(0, rect.Bottom - rect.Top);
                long area = width * height;
                if (area < 4000) { return true; }

                StringBuilder titleBuffer = new StringBuilder(512);
                GetWindowText(hWnd, titleBuffer, titleBuffer.Capacity);
                string title = titleBuffer.ToString();
                if (title.Length == 0 || IgnoredTitle.IsMatch(title)) { return true; }

                using (Process process = Process.GetProcessById((int)pid))
                {
                    records.Add(
                        "{\"pid\":" + pid +
                        ",\"name\":" + JsonString(process.ProcessName) +
                        ",\"title\":" + JsonString(title) +
                        ",\"hwnd\":" + hWnd.ToInt64() +
                        ",\"area\":" + area +
                        ",\"hung\":" + (IsHungAppWindow(hWnd) ? "1" : "0") + "}");
                }
            }
            catch { /* Windows can disappear while they are being enumerated. */ }
            return true;
        }, IntPtr.Zero);

        Console.Write("[" + string.Join(",", records.ToArray()) + "]");
        return 0;
    }

    static int Main(string[] args)
    {
        if (args.Length == 0) { return 2; }
        if (args[0] == "--list") { return ListWindows(); }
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
            try { attached = AttachThreadInput(winTid, fgTid, true); } catch { /* Foreground activation can continue unattached. */ }
        }
        BringWindowToTop(h);
        SetForegroundWindow(h);
        if (attached)
        {
            try { AttachThreadInput(winTid, fgTid, false); } catch { /* The target thread may already have exited. */ }
        }
        return 0;
    }
}
