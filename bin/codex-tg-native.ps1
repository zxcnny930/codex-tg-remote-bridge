$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
chcp 65001 | Out-Null

$state = Join-Path $env:USERPROFILE '.codex\telegram-claude-channel'
$ready = Join-Path $state 'remote-proxy.ready'
$pidFile = Join-Path $state 'remote-proxy.pid'
$projectRoot = Split-Path -Parent $PSScriptRoot
$proxy = Join-Path $projectRoot 'src\codex-tg-remote-proxy.mjs'
$stopLegacy = Join-Path $env:USERPROFILE '.codex\tg-channel-adapter-stop.ps1'
$stopThis = Join-Path $PSScriptRoot 'codex-tg-proxy-stop.ps1'

if (-not (Test-Path $proxy)) {
  throw "Proxy script not found: $proxy"
}

if (Test-Path $stopLegacy) {
  & $stopLegacy | Out-Null
}

if (Test-Path $stopThis) {
  & $stopThis | Out-Null
}

if (Test-Path $pidFile) {
  $oldPid = Get-Content $pidFile -Raw -ErrorAction SilentlyContinue
  if ($oldPid -match '^\s*(\d+)\s*$') {
    Stop-Process -Id ([int]$Matches[1]) -Force -ErrorAction SilentlyContinue
  }
}

Remove-Item $ready -Force -ErrorAction SilentlyContinue

if (-not $env:CODEX_TG_CWD) {
  $env:CODEX_TG_CWD = (Get-Location).Path
}

$out = Join-Path $state 'remote-proxy.stdout.log'
$err = Join-Path $state 'remote-proxy.stderr.log'
$p = Start-Process -FilePath node.exe -ArgumentList @($proxy) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru

try {
  $deadline = (Get-Date).AddSeconds(20)
  while (-not (Test-Path $ready)) {
    if ((Get-Date) -gt $deadline) {
      throw "remote proxy did not become ready. See $state\remote-proxy.log"
    }
    Start-Sleep -Milliseconds 250
  }

  codex --remote ws://127.0.0.1:17873 @args
}
finally {
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
}
