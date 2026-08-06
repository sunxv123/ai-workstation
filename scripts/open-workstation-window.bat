@echo off
rem ============================================
rem  HENGDIAN WORKSTATION - Desktop entry
rem  Ensure Node-RED(1880) is running, then open
rem  the workstation UI in an Edge app window.
rem ============================================
cd /d "%~dp0.."

rem Check if Node-RED is already listening
netstat -ano | findstr ":1880 " | findstr "LISTENING" >nul 2>&1
if %errorlevel%==0 goto :open

rem Not running -> start Node-RED + API server
start "Workstation" /min node scripts\start-all.js

:wait
netstat -ano | findstr ":1880 " | findstr "LISTENING" >nul 2>&1
if %errorlevel%==0 goto :open
timeout /t 1 /nobreak >nul
goto :wait

:open
rem 优先用环境变量 WORKSTATION_EDGE 指定 Edge 路径；未指定则探测常见安装位置
if defined WORKSTATION_EDGE goto :edge_custom
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "WORKSTATION_EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined WORKSTATION_EDGE if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "WORKSTATION_EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
:edge_custom
if not defined WORKSTATION_EDGE (
  echo Edge not found, opening in default browser...
  start http://localhost:1880/
  exit /b 0
)
start "" "%WORKSTATION_EDGE%" --app=http://localhost:1880/
exit /b 0
