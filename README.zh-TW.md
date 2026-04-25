# Codex TG Remote Bridge

把 Telegram 訊息送進原生 Codex remote CLI session。

<p>
  <a href="./README.md">English</a>
  ·
  <a href="./README.zh-TW.md">繁體中文</a>
</p>

`Codex TG Remote Bridge` 的目標，是讓 Telegram bot 發來的訊息進到你正在使用的同一個 Codex thread。它會在 `codex app-server` 前面放一層 WebSocket proxy，並把 Telegram channel notification 轉成 Codex 的 `turn/start` request。

這是給想要 Claude Code `--channels` 類似體驗，但正在使用 Codex 的人。

> 這不是 OpenAI 或 Anthropic 官方專案。它使用本機 Codex CLI app-server protocol，以及 Anthropic 官方 Telegram plugin source。

## 為什麼需要它

Codex CLI 目前沒有 Claude Code 那種 `--channels` 入口。一般 Telegram bridge 可以呼叫 `codex exec`，但那會變成另一個非互動回合，不是你眼前這個 CLI session。

這個 bridge 採用另一條路：

```text
Telegram Bot
    |
    v
官方 Claude Telegram plugin
    |
    v
Codex TG Remote Bridge
    |
    +--> codex app-server
    |
    v
原生 Codex TUI，透過 codex --remote 連線
```

關鍵是 Telegram 訊息會被注入 active Codex app-server thread，所以原生 Codex remote TUI 可以看到並執行這個 turn。

## 功能

- 使用原生 Codex TUI，不是自製假 CLI
- 透過 `turn/start` 把 Telegram 訊息送進 active Codex thread
- 把 assistant 回覆送回 Telegram
- 使用 Anthropic 官方 Telegram plugin source 處理 polling 和 reply tool
- proxy 只綁定本機 `127.0.0.1`
- 提供 Windows 和 Linux 啟動腳本

## 需求

- Windows PowerShell 或 Linux Bash
- Node.js 20+
- npm
- Bun
- Git
- 可直接執行的 Codex CLI，也就是 `codex`
- Telegram bot token
- Anthropic 官方 Telegram plugin source

## 快速開始

Clone repo：

```powershell
git clone https://github.com/zxcnny930/codex-tg-remote-bridge.git
cd "codex-tg-remote-bridge"
```

Windows 執行 setup：

```powershell
.\scripts\setup-windows.ps1
```

Windows 安裝全域快捷命令：

```powershell
.\scripts\install-command-windows.ps1
```

Windows 透過 bridge 啟動 Codex：

```powershell
codex-tg-native
```

Linux：

```bash
./scripts/setup-linux.sh
./scripts/install-command-linux.sh
codex-tg-native
```

Codex 開啟後，先在本機 Codex CLI 輸入一則訊息。這一步是為了讓 bridge 記住 active thread。接著再從 Telegram 發訊息給 bot。

## Telegram Token

bridge 會讓官方 Telegram plugin 從這個位置讀 token：

```text
%USERPROFILE%\.claude\channels\telegram\.env
~/.claude/channels/telegram/.env
```

範例：

```env
TELEGRAM_BOT_TOKEN=1234567890:your_bot_token_here
```

不要把這個檔案 commit 到 GitHub。

## 指令

啟動：

```powershell
.\bin\codex-tg-native.ps1
```

```bash
./bin/codex-tg-native.sh
```

停止背景 bridge 程序：

```powershell
.\bin\codex-tg-proxy-stop.ps1
```

```bash
./bin/codex-tg-proxy-stop.sh
```

檢查 JavaScript 語法：

```powershell
npm run check
```

## 環境變數

| 變數 | 預設值 | 說明 |
| --- | --- | --- |
| `TELEGRAM_PLUGIN_ROOT` | `%USERPROFILE%\.codex\claude-plugins-official\external_plugins\telegram` 或 `~/.codex/claude-plugins-official/external_plugins/telegram` | 官方 Telegram plugin 路徑 |
| `CODEX_TG_CWD` | 目前目錄 | Codex turn 的工作目錄 |
| `CODEX_TG_MODEL` | `gpt-5.5` | Telegram turn 使用的模型 |
| `CODEX_TG_PROXY_PORT` | `17873` | 給 `codex --remote` 連線的前端 WebSocket port |
| `CODEX_TG_BACKEND_PORT` | `17874` | 給 `codex app-server` 使用的後端 WebSocket port |
| `CODEX_BIN` | Windows 預設 `codex.cmd`，其他系統預設 `codex` | Codex executable |
| `CODEX_JS` | 空 | 可選，直接指定 `@openai/codex/bin/codex.js` |

## Log

log 會寫到：

```text
%USERPROFILE%\.codex\telegram-claude-channel\
~/.codex/telegram-claude-channel/
```

常用檔案：

```text
remote-proxy.log
remote-proxy.stdout.log
remote-proxy.stderr.log
```

## 疑難排解

### Codex 有收到 Telegram 訊息，但 Telegram 沒收到回覆

先重啟 bridge，確保 proxy 程式碼已更新：

```powershell
.\bin\codex-tg-proxy-stop.ps1
.\bin\codex-tg-native.ps1
```

```bash
./bin/codex-tg-proxy-stop.sh
./bin/codex-tg-native.sh
```

再檢查：

```powershell
Get-Content "$env:USERPROFILE\.codex\telegram-claude-channel\remote-proxy.log" -Tail 120
```

重點看 `telegram inbound`、`observed agent delta`、`observed turn completed`、`telegram turn completed`。

### Telegram 顯示沒有 active thread

啟動後先在 Codex TUI 本機輸入一則訊息。bridge 需要先拿到 thread id，才能把 Telegram 訊息送進去。

### Port 被占用

可以換 port：

```powershell
$env:CODEX_TG_PROXY_PORT = "18873"
$env:CODEX_TG_BACKEND_PORT = "18874"
.\bin\codex-tg-native.ps1
```

### 有其他 Telegram poller 正在跑

同一個 Telegram bot token 同時間只能有一個 `getUpdates` consumer。啟動這個專案前，請先停掉其他 Telegram bridge。

## 安全提醒

- WebSocket proxy 只綁定 `127.0.0.1`
- Telegram bot 可以觸發 active Codex thread 的 turn
- 建議在官方 Telegram plugin access config 使用 allowlist
- 不要 commit `.env`、bot token 或本機 state 檔案
