@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if not errorlevel 1 (
  node server.mjs --open
  goto :end
)
for /f "delims=" %%N in ('powershell -NoProfile -Command "Get-AppxPackage *CodexPrimaryRuntime* | ForEach-Object { Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe' }"') do (
  if exist "%%N" (
    "%%N" server.mjs --open
    goto :end
  )
)
echo Please install Node.js 20 or later from https://nodejs.org/
:end
pause
