"use strict";
// MANDA BUSCA — Sorteio Live: servidor local (127.0.0.1) que lê os chats e serve a interface.
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { exec } = require("child_process");
const { createSettingsStore } = require("./settings");
const { RaffleState } = require("./state");
const { TikTokSource } = require("./sources/tiktok");
const { YouTubeSource } = require("./sources/youtube");
const { SimulatorSource } = require("./sources/simulator");

const APP_ID = "manda-busca-live";
const VERSION = "1.0.0";
const BASE_PORT = parseInt(process.env.MB_PORT || "3210", 10);
const PORT_TRIES = 20;
const HOST = "127.0.0.1";
const PLATFORMS = ["tiktok", "youtube"];
const PLATFORM_LABEL = { tiktok: "TikTok", youtube: "YouTube" };

// Nunca deixa um erro de biblioteca derrubar o servidor
process.on("uncaughtException", (e) => logErr("uncaughtException", e));
process.on("unhandledRejection", (e) => logErr("unhandledRejection", e));
function logErr(tag, e) { if (process.env.MB_DEBUG) console.error(`[${tag}]`, e && e.stack || e); }

/* ---------------- Arquivos estáticos ---------------- */
// No .exe os arquivos vêm embutidos (globalThis.__MB_ASSETS, gerado no build); em dev, da pasta public/.
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".json": "application/json; charset=utf-8"
};
function readAsset(rel) {
  const embedded = globalThis.__MB_ASSETS;
  if (embedded) {
    const b64 = embedded[rel];
    return b64 == null ? null : Buffer.from(b64, "base64");
  }
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return null;
  try { return fs.readFileSync(file); } catch (_) { return null; }
}

/* ---------------- Configurações e estado ---------------- */
const dataDir = process.env.MB_DATA_DIR || path.join(process.env.APPDATA || os.homedir(), "MandaBuscaLive");
const settings = createSettingsStore(dataDir);
const state = new RaffleState(() => settings.get());
const sources = { tiktok: null, youtube: null };
const statuses = {
  tiktok: { platform: "tiktok", state: "idle", message: "TikTok: desconectado" },
  youtube: { platform: "youtube", state: "idle", message: "YouTube: desconectado" }
};

/* ---------------- SSE ---------------- */
const clients = new Set();
let queue = [];
let flushT = null;
function broadcast(ev) {
  queue.push(ev);
  if (!flushT) flushT = setTimeout(flush, 80);
}
function flush() {
  flushT = null;
  if (!queue.length) return;
  const payload = `data: ${JSON.stringify(queue)}\n\n`;
  queue = [];
  for (const res of clients) { try { res.write(payload); } catch (_) { clients.delete(res); } }
}
state.on("event", broadcast);
setInterval(() => { for (const res of clients) { try { res.write(": ping\n\n"); } catch (_) { /* ok */ } } }, 20000).unref();

/* ---------------- Fontes de chat ---------------- */
function setStatus(s, simulated) {
  const prev = statuses[s.platform];
  statuses[s.platform] = { ...s, simulated: !!simulated };
  broadcast({ t: "status", d: statuses[s.platform] });
  if (!prev || prev.message !== s.message) console.log(`  ${time()}  ${s.message}`);
}
function wire(src) {
  src.on("chat", (m) => { try { state.onChat(m); } catch (e) { logErr("chat", e); } });
  src.on("status", (s) => setStatus(s, src instanceof SimulatorSource));
  return src;
}
async function connect(platform) {
  const cfg = settings.get();
  await disconnect(platform, true);
  const src = cfg.simulation ? new SimulatorSource(platform)
    : platform === "tiktok" ? new TikTokSource() : new YouTubeSource();
  sources[platform] = wire(src);
  await src.start(cfg);
}
async function disconnect(platform, silent) {
  const src = sources[platform];
  sources[platform] = null;
  if (src) { await src.stop(true); src.removeAllListeners(); }
  if (!silent) setStatus({ platform, state: "idle", message: `${PLATFORM_LABEL[platform]}: desconectado`, at: Date.now() });
}
function time() { return new Date().toLocaleTimeString("pt-BR"); }

/* ---------------- API ---------------- */
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > 1e6) { reject(new Error("corpo grande demais")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch (e) { reject(new Error("JSON inválido")); }
    });
    req.on("error", reject);
  });
}

const routes = {
  "GET /api/ping": () => ({ app: APP_ID, version: VERSION }),
  "GET /api/state": () => ({ settings: settings.get(), statuses, dataDir, version: VERSION, ...state.snapshot() }),
  "POST /api/settings": async (b) => {
    const before = settings.get();
    const s = settings.save(b || {});
    for (const p of PLATFORMS) if (sources[p] && sources[p].cfg) sources[p].cfg = { ...sources[p].cfg, keyword: s.keyword };
    // trocar o modo simulação derruba as conexões para não misturar chat falso com real
    if (before.simulation !== s.simulation) await Promise.all(PLATFORMS.map((p) => sources[p] ? disconnect(p) : null));
    broadcast({ t: "settings", d: s });
    return s;
  },
  "POST /api/connect": async (b) => {
    if (!PLATFORMS.includes(b.platform)) throw new Error("plataforma inválida");
    await connect(b.platform);
    return { ok: true };
  },
  "POST /api/disconnect": async (b) => {
    if (!PLATFORMS.includes(b.platform)) throw new Error("plataforma inválida");
    await disconnect(b.platform);
    return { ok: true };
  },
  "POST /api/entries": (b) => { state.setEntries(!!b.open); return { open: state.entriesOpen }; },
  "POST /api/participants/add": (b) => ({ participant: state.addManual(b.name, b.platform) }),
  "POST /api/participants/remove": (b) => ({ removed: state.removeParticipant(String(b.key || "")) }),
  "POST /api/participants/clear": () => { state.clearParticipants(); return { ok: true }; },
  "POST /api/draw": (b) => {
    const d = state.draw(b.qty, { again: !!b.again, removePrev: !!b.removePrev });
    for (const p of PLATFORMS) {
      const src = sources[p];
      if (src instanceof SimulatorSource) src.setWinners(d.winners.filter((w) => w.platform === p).map((w) => w.userId));
    }
    return { round: d.round, count: d.winners.length };
  },
  "POST /api/winners/read": (b) => { state.markRead(b.key ? String(b.key) : null); return { ok: true }; }
};

function hostAllowed(req, port) {
  const h = String(req.headers.host || "").toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
}

function handler(port) {
  return async (req, res) => {
    // Proteção contra DNS rebinding: só aceita Host local
    if (!hostAllowed(req, port)) { res.writeHead(403); return res.end("Forbidden"); }
    const url = new URL(req.url, `http://${req.headers.host}`);
    const route = `${req.method} ${url.pathname}`;

    if (route === "GET /api/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write("retry: 1500\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (route === "GET /api/export.csv") {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const name = `ganhadores-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}h${pad(d.getMinutes())}.csv`;
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" });
      return res.end(state.csv());
    }

    const fn = routes[route];
    if (fn) {
      try {
        let body = {};
        if (req.method === "POST") {
          // exigir JSON força preflight CORS em pedidos de outros sites (que nunca é aprovado)
          if (!/^application\/json/i.test(req.headers["content-type"] || "")) return sendJson(res, 415, { error: "use application/json" });
          body = await readBody(req);
        }
        return sendJson(res, 200, await fn(body || {}));
      } catch (e) {
        return sendJson(res, 400, { error: (e && e.message) || "erro" });
      }
    }

    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (!rel) rel = "index.html";
    if (rel.includes("..")) { res.writeHead(400); return res.end(); }
    const buf = readAsset(rel.split("/").join("/"));
    if (!buf) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Não encontrado"); }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(rel).toLowerCase()] || "application/octet-stream",
      "Cache-Control": rel.startsWith("vendor/") ? "max-age=86400" : "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(req.method === "HEAD" ? undefined : buf);
  };
}

/* ---------------- Inicialização ---------------- */
function ping(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port, path: "/api/ping", timeout: 700, headers: { Host: `127.0.0.1:${port}` } }, (res) => {
      let s = ""; res.on("data", (c) => (s += c));
      res.on("end", () => { try { resolve(JSON.parse(s).app === APP_ID); } catch (_) { resolve(false); } });
    });
    req.on("timeout", () => { req.destroy(); resolve(false); });
    req.on("error", () => resolve(false));
  });
}
function listen(port) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(handler(port));
    srv.once("error", reject);
    srv.listen(port, HOST, () => resolve(srv));
  });
}
function openBrowser(url) {
  if (process.env.MB_NO_OPEN) return;
  if (process.platform === "win32") exec(`start "" "${url}"`, { windowsHide: true });
  else exec(`${process.platform === "darwin" ? "open" : "xdg-open"} "${url}"`);
}

async function main() {
  if (process.platform === "win32") process.title = "MANDA BUSCA — Sorteio Live";
  console.log("");
  console.log("  MANDA BUSCA — Sorteio Live " + VERSION);
  console.log("  ------------------------------------------");

  // Já está rodando? Só abre o navegador.
  for (let p = BASE_PORT; p < BASE_PORT + PORT_TRIES; p++) {
    if (await ping(p)) {
      const url = `http://localhost:${p}`;
      console.log(`  O sorteio já está aberto em ${url} — abrindo o navegador.`);
      openBrowser(url);
      setTimeout(() => process.exit(0), 2500);
      return;
    }
  }

  let srv = null, port = BASE_PORT;
  for (; port < BASE_PORT + PORT_TRIES; port++) {
    try { srv = await listen(port); break; }
    catch (e) { if (e.code !== "EADDRINUSE" && e.code !== "EACCES") throw e; }
  }
  if (!srv) {
    console.log(`  Não achei porta livre entre ${BASE_PORT} e ${BASE_PORT + PORT_TRIES - 1}.`);
    setTimeout(() => process.exit(1), 10000);
    return;
  }
  const url = `http://localhost:${port}`;
  console.log(`  Servidor rodando em ${url} — feche esta janela para encerrar.`);
  console.log(`  Configurações: ${settings.file}`);
  console.log("");
  openBrowser(url);

  const shutdown = async () => {
    await Promise.allSettled(PLATFORMS.map((p) => disconnect(p, true)));
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error("  Falha ao iniciar:", e && e.message || e);
  setTimeout(() => process.exit(1), 15000);
});
