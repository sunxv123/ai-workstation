@echo off
rem ============================================
rem  重置 Kiosk Edge profile 的异常退出标记
rem  避免每次打开弹"恢复上次会话"窗口
rem ============================================
setlocal

rem 修正 exit_type 为 Normal（用正斜杠避免反斜杠转义问题，路径取当前目录，便于移植）
powershell -Command "& { $p = Get-Content '%~dp0..\edge-kiosk-profile\Default\Preferences' -Raw | ConvertFrom-Json; if ($p.profile) { $p.profile.exit_type = 'Normal' }; $p | ConvertTo-Json -Depth 100 -Compress | Set-Content '%~dp0..\edge-kiosk-profile\Default\Preferences' -Encoding UTF8 -NoNewline }"

echo Kiosk profile reset done.
