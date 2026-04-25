# Codex TG Remote Bridge

Bridge Telegram messages into a native Codex remote CLI session.

<p>
  <a href="./README.zh-TW.md">繁體中文</a>
  ·
  <a href="./README.md">English</a>
</p>

`Codex TG Remote Bridge` lets a Telegram bot send messages into the same Codex thread that your native Codex TUI is using. It does this by running a small WebSocket proxy in front of `codex app-server`, then forwarding Telegram channel notifications as Codex `turn/start` requests.

This is designed for people who want a Claude Code `--channels`-style workflow while using Codex.

> This project is not an official OpenAI or Anthropic project. It uses the local Codex CLI app-server protocol and Anthropic's official Telegram plugin source.

## Why

Codex CLI does not currently expose a Claude Code-style `--channels` flag. A normal Telegram bridge can run `codex exec`, but that creates a separate non-interactive turn and does not feel like your live CLI session.

This bridge takes a different route:

```text
Telegram Bot
    |
    v
Official Claude Telegram plugin
    |
    v
Codex TG Remote Bridge
    |
    +--> codex app-server
    |
    v
Native Codex TUI via codex --remote
```

The important part is that Telegram messages are injected into the active Codex app-server thread, so the native Codex remote TUI can show and run the turn.

## Features

- Uses the native Codex TUI through `codex --remote`
- Sends Telegram messages into the active Codex thread with `turn/start`
- Mirrors assistant output back to Telegram
- Uses Anthropic's official Telegram plugin source for Telegram polling and reply tools
- Keeps the bridge local on `127.0.0.1`
- Includes Windows and Linux launcher scripts

## Requirements

- Windows PowerShell or Linux Bash
- Node.js 20+
- npm
- Bun
- Git
- Codex CLI available as `codex`
- A Telegram bot token
- Anthropic official Telegram plugin source

## Quick Start

Clone the repository:

```powershell
git clone https://github.com/zxcnny930/codex-tg-remote-bridge.git
cd "codex-tg-remote-bridge"
```

Run setup on Windows:

```powershell
.\scripts\setup-windows.ps1
```

Install the convenience command on Windows:

```powershell
.\scripts\install-command-windows.ps1
```

Start Codex through the bridge on Windows:

```powershell
codex-tg-native
```

On Linux:

```bash
./scripts/setup-linux.sh
./scripts/install-command-linux.sh
codex-tg-native
```

After Codex opens, send one local message in the Codex CLI first. This lets the bridge learn the active thread. Then send a message to your Telegram bot.

## Telegram Token

The bridge expects the official Telegram plugin to read its token from:

```text
%USERPROFILE%\.claude\channels\telegram\.env
~/.claude/channels/telegram/.env
```

Example:

```env
TELEGRAM_BOT_TOKEN=1234567890:your_bot_token_here
```

Do not commit this file.

## Commands

Start:

```powershell
.\bin\codex-tg-native.ps1
```

```bash
./bin/codex-tg-native.sh
```

Stop background bridge processes:

```powershell
.\bin\codex-tg-proxy-stop.ps1
```

```bash
./bin/codex-tg-proxy-stop.sh
```

Check JavaScript syntax:

```powershell
npm run check
```

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `TELEGRAM_PLUGIN_ROOT` | `%USERPROFILE%\.codex\claude-plugins-official\external_plugins\telegram` or `~/.codex/claude-plugins-official/external_plugins/telegram` | Path to the official Telegram plugin |
| `CODEX_TG_CWD` | Current directory | Working directory for Codex turns |
| `CODEX_TG_MODEL` | `gpt-5.5` | Model override sent with Telegram turns |
| `CODEX_TG_PROXY_PORT` | `17873` | Front WebSocket port used by `codex --remote` |
| `CODEX_TG_BACKEND_PORT` | `17874` | Backend WebSocket port used by `codex app-server` |
| `CODEX_BIN` | `codex.cmd` on Windows, `codex` elsewhere | Codex executable |
| `CODEX_JS` | Empty | Optional direct path to `@openai/codex/bin/codex.js` |

## Logs

Logs are written under:

```text
%USERPROFILE%\.codex\telegram-claude-channel\
~/.codex/telegram-claude-channel/
```

Useful files:

```text
remote-proxy.log
remote-proxy.stdout.log
remote-proxy.stderr.log
```

## Troubleshooting

### Telegram message appears in Codex but Telegram does not receive a reply

Restart the bridge so the latest proxy code is loaded:

```powershell
.\bin\codex-tg-proxy-stop.ps1
.\bin\codex-tg-native.ps1
```

```bash
./bin/codex-tg-proxy-stop.sh
./bin/codex-tg-native.sh
```

Then inspect:

```powershell
Get-Content "$env:USERPROFILE\.codex\telegram-claude-channel\remote-proxy.log" -Tail 120
```

Look for `telegram inbound`, `observed agent delta`, `observed turn completed`, and `telegram turn completed`.

### Telegram says there is no active thread

Send one message locally in the Codex TUI after startup. The bridge needs a thread id before it can inject Telegram messages.

### Port already in use

Change the ports:

```powershell
$env:CODEX_TG_PROXY_PORT = "18873"
$env:CODEX_TG_BACKEND_PORT = "18874"
.\bin\codex-tg-native.ps1
```

### Another Telegram poller is running

Only one consumer can use Telegram Bot API `getUpdates` for the same bot token. Stop any other Telegram bridge before running this project.

## Security Notes

- The WebSocket proxy binds to `127.0.0.1` only.
- The Telegram bot can trigger Codex turns in the active thread.
- Use an allowlist in the official Telegram plugin access configuration.
- Never commit `.env`, bot tokens, or local state files.
