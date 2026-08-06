# -*- coding: utf-8 -*-
"""
读取 Windows「最近打开」记录（Recent 跳转列表），返回最近打开过的文件夹。
- 数据源: %APPDATA%\Microsoft\Windows\Recent\*.lnk
- .lnk 的创建时间即最近打开时间
- 只保留目标为已存在目录的项，按打开时间倒序
输出: JSON 数组 [{path, name, time}]，UTF-8 stdout
"""
# noqa: W605  (路径里的 \M 等转义仅出现在注释/docstring，不影响运行)
import sys
import os
import io
import json

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')


def main():
    recent_dir = os.path.join(
        os.environ.get('APPDATA', ''),
        'Microsoft', 'Windows', 'Recent',
    )
    items = []
    if os.path.isdir(recent_dir):
        try:
            import win32com.client  # pywin32
            import pythoncom
            pythoncom.CoInitialize()
            ws = win32com.client.Dispatch('WScript.Shell')
            for f in os.listdir(recent_dir):
                if not f.lower().endswith('.lnk'):
                    continue
                p = os.path.join(recent_dir, f)
                try:
                    st = os.stat(p)
                    lnk = ws.CreateShortcut(p)
                    target = (lnk.TargetPath or '').strip()
                    if not target:
                        continue
                    # 只保留目录（或看起来像目录的路径）
                    is_dir = target.endswith('\\') or os.path.isdir(target)
                    if not is_dir:
                        continue
                    items.append({
                        'path': target,
                        'name': os.path.basename(target.rstrip('\\')) or target,
                        'time': int(st.st_ctime),
                    })
                except Exception:
                    continue
        except Exception:
            items = []  # 无 pywin32 时返回空

    items.sort(key=lambda x: x['time'], reverse=True)
    # 去重（同一路径多次打开只保留最近一次）
    seen = set()
    out = []
    for it in items:
        if it['path'] in seen:
            continue
        seen.add(it['path'])
        out.append(it)
    print(json.dumps(out, ensure_ascii=False))


if __name__ == '__main__':
    main()
