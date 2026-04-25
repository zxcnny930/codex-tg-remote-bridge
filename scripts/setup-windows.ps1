$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$pluginRepo = Join-Path $env:USERPROFILE '.codex\claude-plugins-official'
$pluginRoot = Join-Path $pluginRepo 'external_plugins\telegram'
$telegramEnv = Join-Path $env:USERPROFILE '.claude\channels\telegram\.env'

function Require-Command($name) {
  if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
    throw "Missing required command: $name"
  }
}

Require-Command node
Require-Command npm
Require-Command bun
Require-Command git
Require-Command codex

Push-Location $root
try {
  npm install
}
finally {
  Pop-Location
}

if (-not (Test-Path $pluginRoot)) {
  New-Item -ItemType Directory -Force (Split-Path -Parent $pluginRepo) | Out-Null
  git clone --filter=blob:none --sparse https://github.com/anthropics/claude-plugins-official.git $pluginRepo
  git -C $pluginRepo sparse-checkout set external_plugins/telegram
}

Push-Location $pluginRoot
try {
  bun install --no-summary
}
finally {
  Pop-Location
}

if (-not (Test-Path $telegramEnv)) {
  Write-Warning "Telegram token file was not found: $telegramEnv"
  Write-Warning "Create it with TELEGRAM_BOT_TOKEN=... before running the bridge."
}

Write-Host "Setup complete."
Write-Host "Run: .\bin\codex-tg-native.ps1"
