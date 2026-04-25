$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$bin = Join-Path $root 'bin'
$npmPrefix = (npm prefix -g).Trim()

if (-not $npmPrefix) {
  throw "Could not resolve npm global prefix."
}

$targetPs1 = Join-Path $npmPrefix 'codex-tg-native.ps1'
$targetCmd = Join-Path $npmPrefix 'codex-tg-native.cmd'

@"
`$ErrorActionPreference = 'Stop'
& '$bin\codex-tg-native.ps1' @args
"@ | Set-Content -LiteralPath $targetPs1 -Encoding UTF8

@"
@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$bin\codex-tg-native.ps1" %*
"@ | Set-Content -LiteralPath $targetCmd -Encoding ASCII

Write-Host "Installed command: codex-tg-native"
Write-Host "Target: $npmPrefix"
