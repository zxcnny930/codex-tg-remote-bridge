$ErrorActionPreference = 'SilentlyContinue'
$state = Join-Path $env:USERPROFILE '.codex\telegram-claude-channel'
$pidFile = Join-Path $state 'remote-proxy.pid'
if (Test-Path $pidFile) {
  $pidText = Get-Content $pidFile -Raw
  if ($pidText -match '^\s*(\d+)\s*$') {
    Stop-Process -Id ([int]$Matches[1]) -Force
  }
}
Get-CimInstance Win32_Process | Where-Object {
  $_.ProcessId -ne $PID -and (
    ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'codex-tg-remote-proxy\.mjs') -or
    (($_.Name -eq 'node.exe' -or $_.Name -eq 'codex.exe') -and $_.CommandLine -match 'app-server --listen ws://127\.0\.0\.1:17874') -or
    ($_.Name -eq 'bun.exe' -and $_.CommandLine -match 'claude-plugins-official\\external_plugins\\telegram')
  )
} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force
}
