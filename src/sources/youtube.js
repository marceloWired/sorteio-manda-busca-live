"use strict";
// Leitura (somente leitura) do chat de uma live do YouTube via youtubei.js (sem chave de API).
// Campos verificados na v18.3.0: LiveChatTextMessage.author.id (channel id "UC…"),
// author.name ("@handle"), author.thumbnails[], message.toString().
const { ChatSource, shortMsg } = require("./base");

let libPromise = null;
function loadLib() {
  if (!libPromise) {
    libPromise = import("youtubei.js").then((mod) => {
      // Silencia avisos do parser (classes novas do YouTube que a lib ainda não conhece)
      try { const Log = mod.Log || (mod.Utils && mod.Utils.Log); if (Log) Log.setLevel(Log.Level.NONE); } catch (_) { /* ok */ }
      try { if (mod.Parser && mod.Parser.setParserErrorHandler) mod.Parser.setParserErrorHandler(() => {}); } catch (_) { /* ok */ }
      return mod;
    });
  }
  return libPromise;
}

/**
 * Aceita: URL de live/vídeo, ID do vídeo (11 caracteres), @handle, URL do canal ou ID do canal (UC…).
 * Retorna { videoId } ou { channelUrl } (para descobrir a live atual).
 */
function parseYouTubeInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return { videoId: s };
  if (/^@[\w.\-·]+$/u.test(s)) return { channelUrl: `https://www.youtube.com/${s}/live`, label: s };
  if (/^UC[\w-]{22}$/.test(s)) return { channelUrl: `https://www.youtube.com/channel/${s}/live`, label: s };
  let url;
  try { url = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s); } catch (_) { return { channelUrl: `https://www.youtube.com/@${s.replace(/^@/, "")}/live`, label: "@" + s.replace(/^@/, "") }; }
  const host = url.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.slice(1, 12);
    if (/^[A-Za-z0-9_-]{11}$/.test(id)) return { videoId: id };
  }
  if (/youtube\.com$/.test(host)) {
    const v = url.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return { videoId: v };
    const m = url.pathname.match(/^\/(?:live|shorts|embed)\/([A-Za-z0-9_-]{11})/);
    if (m) return { videoId: m[1] };
    const h = url.pathname.match(/^\/(@[^/]+)/);
    if (h) return { channelUrl: `https://www.youtube.com/${decodeURIComponent(h[1])}/live`, label: decodeURIComponent(h[1]) };
    const c = url.pathname.match(/^\/(channel\/UC[\w-]{22}|c\/[^/]+|user\/[^/]+)/);
    if (c) return { channelUrl: `https://www.youtube.com/${c[1]}/live`, label: c[1] };
  }
  return null;
}

function bestThumb(author) {
  try {
    const t = author.thumbnails || [];
    const pick = t[t.length - 1] || t[0];
    let url = (pick && pick.url) || author.avatar_thumbnail_url || "";
    if (url.startsWith("//")) url = "https:" + url;
    return url;
  } catch (_) { return ""; }
}

class YouTubeSource extends ChatSource {
  constructor() {
    super("youtube", "YouTube");
    this.yt = null;
    this.livechat = null;
  }

  async run(gen) {
    const target = parseYouTubeInput(this.cfg.youtubeInput);
    if (!target) { this.status("error", "YouTube: link/ID/@canal inválido"); return; }

    this.status(this.attempt ? "reconnecting" : "connecting",
      this.attempt ? "YouTube: reconectando…" : "YouTube: procurando a live…");

    const { Innertube, YTNodes } = await loadLib();
    if (this.isStale(gen)) return;
    if (!this.yt) this.yt = await Innertube.create({ retrieve_player: false, lang: "pt", location: "BR" });
    if (this.isStale(gen)) return;

    let videoId = target.videoId;
    if (!videoId) {
      let ep = null;
      try { ep = await this.yt.resolveURL(target.channelUrl); }
      catch (e) { this.log("resolveURL:", shortMsg(e)); }
      if (this.isStale(gen)) return;
      videoId = ep && ep.payload && ep.payload.videoId;
      if (!videoId) {
        this.scheduleRetry(gen, `YouTube: live não encontrada (${target.label} não está ao vivo)`, "offline", 30000);
        return;
      }
    }

    let info;
    try { info = await this.yt.getInfo(videoId); }
    catch (e) {
      if (this.isStale(gen)) return;
      this.scheduleRetry(gen, `YouTube: não foi possível abrir o vídeo (${shortMsg(e)})`);
      return;
    }
    if (this.isStale(gen)) return;

    const bi = info.basic_info || {};
    if (!bi.is_live) {
      const why = bi.is_upcoming ? "a live ainda não começou" : "esse vídeo não está ao vivo";
      this.scheduleRetry(gen, `YouTube: ${why}`, "offline", 30000);
      return;
    }

    let lc;
    try { lc = info.getLiveChat(); }
    catch (e) {
      this.scheduleRetry(gen, `YouTube: chat indisponível nesta live (${shortMsg(e)})`, "error", 30000);
      return;
    }
    this.livechat = lc;
    let filterApplied = false;
    const title = String(bi.title || videoId).slice(0, 60);

    lc.on("start", () => {
      if (this.isStale(gen)) return;
      // "Chat ao vivo" (todas as mensagens) em vez de "Principais mensagens" (filtradas)
      if (!filterApplied) {
        filterApplied = true;
        try { lc.applyFilter("LIVE_CHAT"); } catch (e) { this.log("applyFilter:", e.message); }
      }
      this.attempt = 0;
      this.status("connected", `YouTube: conectado — ${title}`);
    });

    lc.on("chat-update", (action) => {
      if (this.isStale(gen)) return;
      try {
        if (!action || !action.is || !action.is(YTNodes.AddChatItemAction)) return;
        const item = action.item;
        if (!item || !(item.is(YTNodes.LiveChatTextMessage) || item.is(YTNodes.LiveChatPaidMessage))) return;
        const author = item.author || {};
        const text = item.message ? item.message.toString() : "";
        if (!author.id || !text) return;
        const name = author.name || "?";
        this.chat({
          userId: String(author.id),
          name,
          handle: name.startsWith("@") ? name.slice(1) : "",
          avatar: bestThumb(author),
          text,
          msgId: item.id || "",
          ts: Date.now()
        });
      } catch (e) { this.log("mensagem ignorada:", e.message); }
    });

    // A lib já tenta de novo sozinha (até 10x) em falhas de rede; só registramos.
    lc.on("error", (e) => {
      if (this.isStale(gen)) return;
      this.log("erro no chat (a lib tenta de novo):", shortMsg(e));
    });

    lc.on("end", () => {
      if (this.isStale(gen)) return;
      this.scheduleRetry(gen, "YouTube: a live terminou ou o chat parou", "offline", 15000);
    });

    lc.start();
  }

  async teardown() {
    const lc = this.livechat;
    this.livechat = null;
    if (lc) {
      try { lc.stop(); } catch (_) { /* ok */ }
      try { lc.removeAllListeners && lc.removeAllListeners(); } catch (_) { /* ok */ }
    }
  }
}

module.exports = { YouTubeSource, parseYouTubeInput };
