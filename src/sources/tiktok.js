"use strict";
// Leitura (somente leitura) do chat de uma live do TikTok via tiktok-live-connector v2.
// Campos verificados na v2.5.0 (proto v3): data.content, data.user.id (numérico),
// data.user.displayId (@handle), data.user.nickname, data.user.avatarThumb.urlList[].
const { ChatSource, shortMsg } = require("./base");

let libPromise = null;
function loadLib() {
  if (!libPromise) libPromise = import("tiktok-live-connector");
  return libPromise;
}

function normalizeUser(input) {
  let u = String(input || "").trim();
  const m = u.match(/tiktok\.com\/@([^/?#\s]+)/i);
  if (m) u = m[1];
  return u.replace(/^@+/, "").trim();
}

function firstUrl(img) {
  return (img && Array.isArray(img.urlList) && img.urlList[0]) || "";
}

class TikTokSource extends ChatSource {
  constructor() {
    super("tiktok", "TikTok");
    this.conn = null;
    this.lastKey = undefined;
  }

  async run(gen) {
    const user = normalizeUser(this.cfg.tiktokUser);
    if (!user) { this.status("error", "TikTok: informe o @ do streamer"); return; }

    this.status(this.attempt ? "reconnecting" : "connecting",
      this.attempt ? `TikTok: reconectando a @${user}…` : `TikTok: conectando a @${user}…`);

    let lib;
    try { lib = await loadLib(); }
    catch (e) { this.status("error", `TikTok: falha ao carregar a biblioteca (${shortMsg(e)})`); return; }
    if (this.isStale(gen)) return;

    const { TikTokLiveConnection, WebcastEvent, ControlEvent, SignConfig } = lib;

    // Chave opcional da Euler Stream. O cliente Euler fica em cache: recria se a chave mudou.
    const key = (this.cfg.signApiKey || "").trim() || undefined;
    if (key !== this.lastKey) {
      SignConfig.apiKey = key;
      SignConfig.cachedInstance = undefined;
      this.lastKey = key;
    }

    // Obs.: nesta versão o construtor exige o objeto de opções.
    const conn = new TikTokLiveConnection(user, {
      processInitialData: false,      // não reprocessa mensagens antigas ao conectar
      fetchRoomInfoOnConnect: true,
      enableExtendedGiftInfo: false
    });
    this.conn = conn;

    // Sem listener de "error" o EventEmitter derrubaria o processo.
    conn.on(ControlEvent.ERROR, (err) => {
      if (this.isStale(gen)) return;
      const info = err && (err.info || (err.exception && err.exception.message));
      this.log("erro (não fatal):", info || err);
    });

    conn.on(WebcastEvent.CHAT, (d) => {
      if (this.isStale(gen)) return;
      try {
        const u = d.user || {};
        const userId = String(u.id || u.userId || "");
        const text = String(d.content != null ? d.content : (d.comment || ""));
        if (!userId || !text) return;
        this.chat({
          userId,
          name: u.nickname || u.displayId || u.uniqueId || "?",
          handle: u.displayId || u.uniqueId || "",
          avatar: firstUrl(u.avatarThumb) || firstUrl(u.avatarMedium) || u.profilePictureUrl || "",
          text,
          msgId: (d.common && d.common.msgId) ? String(d.common.msgId) : "",
          ts: Date.now()
        });
      } catch (e) { this.log("mensagem ignorada:", e.message); }
    });

    conn.on(WebcastEvent.STREAM_END, () => {
      if (this.isStale(gen)) return;
      this.scheduleRetry(gen, "TikTok: a live terminou", "offline", 30000);
    });

    conn.on(ControlEvent.DISCONNECTED, (info) => {
      if (this.isStale(gen)) return;
      this.log("desconectado", info);
      this.scheduleRetry(gen, "TikTok: conexão caiu", "reconnecting");
    });

    try {
      const state = await conn.connect();
      if (this.isStale(gen)) { conn.disconnect().catch(() => {}); return; }
      this.attempt = 0;
      this.log("conectado, roomId", state && state.roomId);
      this.status("connected", `TikTok: conectado à live de @${user}`);
    } catch (e) {
      if (this.isStale(gen)) return;
      const name = (e && e.constructor && e.constructor.name) || "";
      const msg = shortMsg(e);
      this.log("falha ao conectar:", name, msg);
      if (name === "UserOfflineError" || /offline|not (currently )?live|isn't online|not online/i.test(msg)) {
        this.scheduleRetry(gen, `TikTok: live não encontrada (@${user} não está ao vivo)`, "offline", 30000);
      } else if (name === "InvalidUniqueIdError") {
        this.status("error", `TikTok: usuário inválido (@${user})`);
      } else if (name === "SignatureRateLimitError" || /rate ?limit|429/i.test(msg)) {
        this.scheduleRetry(gen, "TikTok: limite grátis do servidor de assinatura (Euler) atingido", "error", 60000);
      } else if (name === "InvalidResponseCompositeError" || /retrieve live status|room ?id/i.test(msg)) {
        this.scheduleRetry(gen, `TikTok: live não encontrada para @${user} (confira o usuário)`, "offline", 30000);
      } else {
        this.scheduleRetry(gen, `TikTok: erro ao conectar (${msg})`);
      }
    }
  }

  async teardown() {
    const c = this.conn;
    this.conn = null;
    if (c) {
      try { c.removeAllListeners(); c.on("error", () => {}); } catch (_) { /* ok */ }
      try { await Promise.race([c.disconnect(), new Promise((r) => setTimeout(r, 3000))]); } catch (_) { /* ok */ }
    }
  }
}

module.exports = { TikTokSource, normalizeUser };
