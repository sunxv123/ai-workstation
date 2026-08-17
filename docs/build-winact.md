# 构建 `winact.exe`

## 用途

`server/winact.exe` 是 Windows 原生窗口辅助程序，源码位于 `server/winact.cs`。
`server/running.js` 优先调用它列出窗口和激活窗口；原生调用失败时才回退到 PowerShell。

支持的命令：

```powershell
server\winact.exe --list
server\winact.exe <窗口句柄十进制值>
```

`--list` 向标准输出写入无 BOM 的 UTF-8 JSON 数组。每项包含 `pid`、`name`、`title`、
`hwnd`、`area` 和 `hung`。激活模式不输出内容，以进程退出码表示结果。

## 前置条件

推荐安装以下任一环境：

- Visual Studio 2022，工作负载选择“.NET 桌面开发”；或
- Visual Studio Build Tools 2022，安装 MSBuild 与 C# 编译器组件。

仅安装 .NET SDK 时，`csc.exe` 通常不会自动加入 `PATH`。最稳定的方式是从开始菜单
打开“Developer PowerShell for VS 2022”或“x64 Native Tools Command Prompt”。

确认编译器可用：

```powershell
csc -version
```

## 编译

在仓库根目录执行：

```powershell
csc /nologo /optimize+ /target:exe /platform:anycpu `
  /out:server\winact.exe server\winact.cs
```

该工具只使用 .NET 基础类库和 `user32.dll` P/Invoke，不需要 NuGet 包。
Windows 会在运行时解析 `user32.dll`；不要在非 Windows 平台发布此二进制文件。

如果 PowerShell 找不到 `csc`，请在 Visual Studio Installer 中确认已安装 C# 编译器，
然后重新打开 Developer PowerShell。不要从不明网站下载单独的 `csc.exe`。

## 验证输出

先检查 JSON 列表：

```powershell
$json = & .\server\winact.exe --list
$windows = $json | ConvertFrom-Json
$windows | Select-Object -First 3 pid,name,title,hwnd,area,hung
if ($LASTEXITCODE -ne 0) { throw "winact --list failed: $LASTEXITCODE" }
```

再运行项目中的自动化测试：

```powershell
node --test --test-reporter=spec server/test/running.test.js
npm test
```

`running.test.js` 会确认仓库内二进制的 `--list` 输出可被 UTF-8 JSON 解析，并覆盖
原生发现、两秒缓存、共享并发请求和 PowerShell 回退。

## 手动验证窗口激活

从 `--list` 结果选择一个当前可见且未挂起的 `hwnd`：

```powershell
$window = (& .\server\winact.exe --list | ConvertFrom-Json) |
  Where-Object { $_.hung -eq 0 } |
  Select-Object -First 1
& .\server\winact.exe ([string]$window.hwnd)
$LASTEXITCODE
```

目标窗口应恢复并移到前台，成功退出码为 `0`。请勿在自动化环境中断言具体窗口标题，
因为窗口可在枚举期间关闭或改名。

## 退出码

| 退出码 | 含义                               |
| ------ | ---------------------------------- |
| `0`    | 列表或激活成功                     |
| `2`    | 未提供参数                         |
| `3`    | 窗口句柄不是有效十进制整数         |
| `4`    | 句柄为零或窗口已不存在             |
| `5`    | 目标窗口无响应，出于安全原因未激活 |

## 发布检查

1. 确认只提交 `server/winact.cs` 与预期的 `server/winact.exe` 变更。
2. 运行 `git diff --stat`，避免带入 `bin/`、`obj/` 或临时工程目录。
3. 运行 `npm test`、`npm run lint` 和 `npm run format:check`。
4. 在 Windows 10 或 11 上执行一次真实 `--list` 与窗口激活。
5. 保留 PowerShell 回退路径，不能把本机成功当成所有 Windows 环境都可加载二进制。

## 修改 `--list`

新增字段时必须保持输出为单个 JSON 数组，字符串经过 `JsonString()` 转义，并继续使用
无 BOM UTF-8。同步更新 `server/running.js` 的字段映射与 `server/test/running.test.js`。
不要将诊断日志写到标准输出，否则调用方将无法解析 JSON；必要日志应写入标准错误。
