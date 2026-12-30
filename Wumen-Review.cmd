@echo off
setlocal
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  pwsh.exe -NoProfile -Command "$p=Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if(!$p){throw 'Install Node.js 22.12 or newer'}; & (Join-Path $p.InstallLocation 'dependencies/node/bin/node.exe') 'scripts/workbench/index.mjs'; exit $LASTEXITCODE"
) else (
  node.exe scripts/workbench/index.mjs
)
set result=%errorlevel%
if not "%result%"=="0" pause
popd
exit /b %result%
