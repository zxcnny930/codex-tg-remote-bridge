import { appendFile, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer } from "node:net";

const HOME = homedir();

function loadWs() {
  const candidates = [
    process.env.CODEX_TG_WS_REQUIRE_FROM,
    join(process.cwd(), "package.json"),
    "F:\\AI\\npm_global\\node_modules\\@google\\gemini-cli\\package.json",
    "F:\\AI\\npm_global\\node_modules\\@byreal-io\\byreal-cli\\package.json"
  ].filter(Boolean);

  const errors = [];
  for (const candidate of candidates) {
    try {
      return createRequire(candidate)("ws");
    } catch (error) {
      errors.push(`${candidate}: ${error?.code || error?.message || String(error)}`);
    }
  }

  throw new Error(`Cannot load ws module. Tried: ${errors.join("; ")}`);
}

const { WebSocketServer, WebSocket } = loadWs();
const STATE_DIR = join(HOME, ".codex", "telegram-claude-channel");
const LOG_PATH = join(STATE_DIR, "remote-proxy.log");
const PID_PATH = join(STATE_DIR, "remote-proxy.pid");
const READY_PATH = join(STATE_DIR, "remote-proxy.ready");
const PLUGIN_ROOT = process.env.TELEGRAM_PLUGIN_ROOT ||
  join(HOME, ".codex", "claude-plugins-official", "external_plugins", "telegram");
const CODEX_JS = process.env.CODEX_JS || "F:\\AI\\npm_global\\node_modules\\@openai\\codex\\bin\\codex.js";
const FRONT_PORT = Number(process.env.CODEX_TG_PROXY_PORT || 17873);
const BACK_PORT_START = Number(process.env.CODEX_TG_BACKEND_PORT || 17874);
const FRONT_URL = `ws://127.0.0.1:${FRONT_PORT}`;
const CODEX_CWD = process.env.CODEX_TG_CWD || process.cwd();
const CODEX_MODEL = process.env.CODEX_TG_MODEL || "gpt-5.5";

await mkdir(STATE_DIR, { recursive: true });
await rm(READY_PATH, { force: true }).catch(() => {});
await writeFile(PID_PATH, String(process.pid), "utf8");

async function canListen(port) {
  return await new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function pickBackendPort(startPort) {
  if (process.env.CODEX_TG_BACKEND_PORT) {
    if (await canListen(startPort)) return startPort;
    throw new Error(`CODEX_TG_BACKEND_PORT ${startPort} is already in use`);
  }
  for (let port = startPort; port < startPort + 50; port++) {
    if (await canListen(port)) return port;
  }
  throw new Error(`No available Codex TG backend port in ${startPort}-${startPort + 49}`);
}

const BACK_PORT = await pickBackendPort(BACK_PORT_START);
const BACK_URL = `ws://127.0.0.1:${BACK_PORT}`;

let activeThreadId = null;
let activeThreadSource = null;
let stopping = false;

async function log(message, meta = {}) {
  await appendFile(LOG_PATH, JSON.stringify({ ts: new Date().toISOString(), message, ...meta }) + "\n", "utf8").catch(() => {});
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function xmlAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function channelText(content, meta) {
  const attrs = Object.entries({ source: "telegram", ...meta })
    .filter(([, value]) => value !== undefined && value !== null && String(value).length > 0)
    .map(([key, value]) => `${key}="${xmlAttr(value)}"`)
    .join(" ");
  return `<channel ${attrs}>${content}</channel>`;
}

function rememberThread(threadId, source) {
  if (!threadId) return;
  activeThreadId = String(threadId);
  activeThreadSource = source;
  log("active thread updated", { activeThreadId, source }).catch(() => {});
}

function extractAgentTextFromTurn(turn) {
  if (!turn?.items || !Array.isArray(turn.items)) return "";
  return turn.items
    .filter((item) => item?.type === "agentMessage" && item.text)
    .map((item) => item.text)
    .join("\n")
    .trim();
}

function startAppServer() {
  const child = spawn(process.execPath, [CODEX_JS, "app-server", "--listen", BACK_URL], {
    cwd: CODEX_CWD,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => log("app-server stdout", { text: chunk.toString().trim() }).catch(() => {}));
  child.stderr.on("data", (chunk) => log("app-server stderr", { text: chunk.toString().trim() }).catch(() => {}));
  child.on("exit", (code, signal) => log("app-server exited", { code, signal }).catch(() => {}));
  return child;
}

async function waitForBackend() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${BACK_PORT}/readyz`);
      if (response.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Codex app-server did not become ready on ${BACK_URL}`);
}

class AppServerClient extends EventEmitter {
  constructor(url) {
    super();
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.turnWaiters = new Set();
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`connect timeout: ${this.url}`)), 10000);
      this.ws.once("open", () => {
        clearTimeout(timer);
        resolve();
      });
      this.ws.once("error", reject);
    });
    this.ws.on("message", (data) => this.onMessage(String(data)));
    this.ws.on("close", () => log("control app-server websocket closed").catch(() => {}));
    await this.request("initialize", {
      clientInfo: { name: "codex-tg-remote-proxy", title: "Codex Telegram Remote Proxy", version: "0.1.0" },
      capabilities: { experimentalApi: true }
    });
  }

  request(method, params, timeoutMs = 30_000) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { method, resolve, reject, timer });
    });
  }

  onMessage(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      log("invalid app-server message", { raw: raw.slice(0, 300) }).catch(() => {});
      return;
    }

    if (message.id !== undefined && this.pending.has(message.id)) {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else pending.resolve(message.result);
      return;
    }

    this.handleNotification(message);
  }

  handleNotification(message) {
    const params = message.params || {};
    if (message.method === "turn/started") {
      this.observeTurnStarted(params, "control");
    } else if (message.method === "item/completed") {
      this.observeItemCompleted(params, "control");
    } else if (message.method === "item/agentMessage/delta") {
      this.observeAgentDelta(params, "control");
    } else if (message.method === "turn/completed") {
      this.observeTurnCompleted(params, "control");
    }
  }

  observeNotification(message, source) {
    const params = message.params || {};
    if (message.method === "turn/started") {
      this.observeTurnStarted(params, source);
    } else if (message.method === "item/agentMessage/delta") {
      this.observeAgentDelta(params, source);
    } else if (message.method === "item/completed") {
      this.observeItemCompleted(params, source);
    } else if (message.method === "turn/completed") {
      this.observeTurnCompleted(params, source);
    }
  }

  observeTurnStarted(params, source) {
    for (const waiter of this.turnWaiters) {
      if (waiter.threadId !== params.threadId) continue;
      waiter.turnId ||= params.turn?.id || null;
      log("observed turn started", { source, threadId: params.threadId, turnId: waiter.turnId }).catch(() => {});
    }
  }

  observeAgentDelta(params, source) {
    for (const waiter of this.turnWaiters) {
      if (waiter.threadId !== params.threadId) continue;
      if (waiter.turnId && waiter.turnId !== params.turnId) continue;
      waiter.turnId ||= params.turnId;
      log("observed agent delta", {
        source,
        threadId: params.threadId,
        turnId: params.turnId,
        chars: String(params.delta || "").length
      }).catch(() => {});
    }
  }

  observeItemCompleted(params, source) {
    const item = params.item || {};
    if (item.type !== "agentMessage" || !item.text) return;
    for (const waiter of this.turnWaiters) {
      if (waiter.threadId !== params.threadId) continue;
      if (waiter.turnId && waiter.turnId !== params.turnId) continue;
      waiter.turnId ||= params.turnId;
      waiter.text = item.text;
      log("observed agent item completed", {
        source,
        threadId: params.threadId,
        turnId: params.turnId,
        chars: String(item.text).length
      }).catch(() => {});
    }
  }

  observeTurnCompleted(params, source) {
    for (const waiter of [...this.turnWaiters]) {
      if (waiter.threadId !== params.threadId) continue;
      if (waiter.turnId && waiter.turnId !== params.turn?.id) continue;
      waiter.turnId ||= params.turn?.id;
      this.turnWaiters.delete(waiter);
      const turnText = extractAgentTextFromTurn(params.turn);
      const text = (turnText || waiter.text).trim();
      log("observed turn completed", {
        source,
        threadId: params.threadId,
        turnId: waiter.turnId,
        chars: text.length,
        status: params.turn?.status || null
      }).catch(() => {});
      waiter.resolve({ text, turn: params.turn });
    }
  }

  async startTurn(threadId, text) {
    const waiter = {
      threadId,
      turnId: null,
      text: "",
      resolve: null,
      reject: null
    };
    const completed = new Promise((resolve, reject) => {
      waiter.resolve = resolve;
      waiter.reject = reject;
    });
    this.turnWaiters.add(waiter);

    const result = await this.request("turn/start", {
      threadId,
      input: [{ type: "text", text, text_elements: [] }],
      cwd: CODEX_CWD,
      model: CODEX_MODEL
    }, 30 * 60 * 1000);
    waiter.turnId ||= result?.turn?.id || null;
    if (result?.turn?.status === "completed" || result?.turn?.status === "failed") {
      this.turnWaiters.delete(waiter);
      return { text: (extractAgentTextFromTurn(result.turn) || waiter.text).trim(), turn: result.turn };
    }

    const timeout = new Promise((_, reject) => {
      setTimeout(() => {
        this.turnWaiters.delete(waiter);
        reject(new Error("turn did not complete within 30 minutes"));
      }, 30 * 60 * 1000);
    });
    return Promise.race([completed, timeout]);
  }
}

class TelegramPlugin {
  constructor(onChannel) {
    this.onChannel = onChannel;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.child = spawn("bun", ["run", "--cwd", PLUGIN_ROOT, "--shell=bun", "--silent", "start"], {
      cwd: PLUGIN_ROOT,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child.stdout.on("data", (chunk) => this.onStdout(chunk));
    this.child.stderr.on("data", (chunk) => log("telegram plugin stderr", { text: chunk.toString().trim() }).catch(() => {}));
    this.child.on("exit", (code, signal) => log("telegram plugin exited", { code, signal }).catch(() => {}));
  }

  send(message) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  }

  request(method, params, timeoutMs = 30_000) {
    const id = this.nextId++;
    this.send({ id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  notify(method, params = {}) {
    this.send({ method, params });
  }

  async initialize() {
    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: { experimental: { "claude/channel": {}, "claude/channel/permission": {} } },
      clientInfo: { name: "codex-tg-remote-proxy", version: "0.1.0" }
    });
    this.notify("notifications/initialized");
  }

  onStdout(chunk) {
    this.buffer += chunk.toString("utf8");
    for (;;) {
      const index = this.buffer.indexOf("\n");
      if (index === -1) break;
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      if (!line.trim()) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        log("invalid telegram mcp json", { line: line.slice(0, 300) }).catch(() => {});
        continue;
      }
      this.onMessage(message);
    }
  }

  onMessage(message) {
    if (message.id !== undefined && this.pending.has(message.id)) {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else pending.resolve(message.result);
      return;
    }
    if (message.method === "notifications/claude/channel") {
      this.onChannel(message.params).catch((error) => log("telegram channel handler failed", { error: String(error.stack || error) }));
    }
  }

  async reply(chatId, text, replyTo) {
    await this.request("tools/call", {
      name: "reply",
      arguments: { chat_id: chatId, text, ...(replyTo ? { reply_to: replyTo } : {}) }
    });
  }
}

function startProxyServer() {
  const wss = new WebSocketServer({ host: "127.0.0.1", port: FRONT_PORT });
  wss.on("connection", (client) => {
    const backend = new WebSocket(BACK_URL);
    const pending = new Map();
    const queued = [];

    backend.on("open", () => {
      for (const item of queued.splice(0)) backend.send(item);
    });

    client.on("message", (data) => {
      const raw = String(data);
      try {
        const message = JSON.parse(raw);
        if (message.id !== undefined) pending.set(message.id, message.method);
        if (message.method === "turn/start") rememberThread(message.params?.threadId, "tui-turn-start");
      } catch {}
      if (backend.readyState === WebSocket.OPEN) backend.send(raw);
      else queued.push(raw);
    });

    backend.on("message", (data) => {
      const raw = String(data);
      try {
        const message = JSON.parse(raw);
        if (message.id !== undefined && pending.has(message.id)) {
          const method = pending.get(message.id);
          pending.delete(message.id);
          if (["thread/start", "thread/resume", "thread/fork"].includes(method)) {
            rememberThread(message.result?.thread?.id, `tui-${method}`);
          }
        }
        if (message.method !== undefined && message.id === undefined) {
          control?.observeNotification(message, "tui");
        }
      } catch {}
      if (client.readyState === WebSocket.OPEN) client.send(raw);
    });

    const closeBoth = () => {
      if (client.readyState === WebSocket.OPEN) client.close();
      if (backend.readyState === WebSocket.OPEN) backend.close();
    };
    client.on("close", closeBoth);
    backend.on("close", closeBoth);
    backend.on("error", (error) => log("backend websocket error", { error: String(error) }).catch(() => {}));
    client.on("error", (error) => log("client websocket error", { error: String(error) }).catch(() => {}));
  });
  return wss;
}

const appServer = startAppServer();
await waitForBackend();
const control = new AppServerClient(BACK_URL);
await control.connect();

const telegram = new TelegramPlugin(async (params) => {
  const content = String(params?.content ?? "");
  const meta = params?.meta ?? {};
  const chatId = String(meta.chat_id || "");
  const replyTo = meta.message_id ? String(meta.message_id) : undefined;
  const targetThreadId = activeThreadId;
  await log("telegram inbound", {
    activeThreadId: targetThreadId,
    chatId,
    replyTo: replyTo || null,
    preview: content.slice(0, 200)
  });

  if (!targetThreadId) {
    if (chatId) {
      await telegram.reply(chatId, "Codex remote CLI has no active thread yet. Start or focus a Codex CLI session, then send Telegram again.", replyTo);
    }
    return;
  }

  const input = channelText(content, meta);
  try {
    const result = await control.startTurn(targetThreadId, input);
    const reply = result.text || "Codex thread completed without a text reply.";
    if (chatId) await telegram.reply(chatId, reply.slice(0, 3500), replyTo);
    await log("telegram turn completed", { activeThreadId: targetThreadId, chars: reply.length });
  } catch (error) {
    const text = `Codex remote turn failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 3500);
    if (chatId) await telegram.reply(chatId, text, replyTo).catch(() => {});
    await log("telegram turn failed", { activeThreadId: targetThreadId, error: String(error.stack || error) });
  }
});
await telegram.initialize();

const proxy = startProxyServer();
await new Promise((resolve) => proxy.once("listening", resolve));
await writeFile(READY_PATH, JSON.stringify({ frontUrl: FRONT_URL, backUrl: BACK_URL, pid: process.pid }) + "\n", "utf8");
await log("remote proxy ready", { frontUrl: FRONT_URL, backUrl: BACK_URL, cwd: CODEX_CWD, model: CODEX_MODEL });

async function shutdown() {
  if (stopping) return;
  stopping = true;
  await log("remote proxy stopping").catch(() => {});
  proxy.close();
  telegram.child.kill();
  control.ws?.close();
  appServer.kill();
  await rm(READY_PATH, { force: true }).catch(() => {});
  await rm(PID_PATH, { force: true }).catch(() => {});
}

process.on("SIGINT", () => shutdown().finally(() => process.exit(0)));
process.on("SIGTERM", () => shutdown().finally(() => process.exit(0)));
process.on("exit", () => {
  try {
    telegram.child.kill();
    appServer.kill();
  } catch {}
});
