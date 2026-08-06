@echo off
rem ============================================
rem  AI 智能工作台 一键启动
rem  启动 Node-RED(1880) + API(1999) + 打开浏览器
rem ============================================
cd /d "%~dp0.."

echo Starting AI Workstation...

rem 检查端口
netstat -ano | findstr ":1880 " | findstr "LISTENING" >nul 2>&1
if %errorlevel%==0 (
    echo Node-RED already running
) else (
    start "AI Workstation" /min node scripts\start-all.js
    echo Waiting for services...
    timeout /t 5 /nobreak >nul
)

rem 打开浏览器主页
start http://localhost:1880/
echo.
echo AI 智能工作台已就绪: http://localhost:1880/
echo 工作流画布: http://localhost:1880/admin
