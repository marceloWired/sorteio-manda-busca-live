"use strict";
// Estado do sorteio (vive no servidor: atualizar a página não perde nada).
const { EventEmitter } = require("events");
const L = require("../public/logic.js");

const FEED_LIMIT = 50;
const WINNER_MSG_LIMIT = 500;

class RaffleState extends EventEmitter {
  constructor(getSettings) {
    super();
    this.getSettings = getSettings;
    this.participants = new Map();   // key -> participante
    this.order = [];
    this.entriesOpen = false;
    this.feed = [];
    this.round = 0;
    this.drawAt = 0;
    this.winners = [];
    this.winnersByKey = new Map();
    this.winnerFeed = [];
    this.ignoreCache = { src: null, set: {} };
  }

  out(type, data) { this.emit("event", { t: type, d: data }); }

  ignoreSet() {
    const src = this.getSettings().ignoreList || "";
    if (this.ignoreCache.src !== src) this.ignoreCache = { src, set: L.parseIgnoreList(src) };
    return this.ignoreCache.set;
  }

  /* ---------- chat ---------- */
  onChat(m) {
    if (!m || !m.userId || typeof m.text !== "string") return;
    const s = this.getSettings();
    const key = `${m.platform}:${m.userId}`;
    let kind = "";

    const w = this.winnersByKey.get(key);
    if (w && m.ts >= this.drawAt) {
      const msg = { ts: m.ts, text: m.text };
      w.messages.push(msg);
      if (w.messages.length > WINNER_MSG_LIMIT) w.messages.shift();
      w.unread++;
      this.winnerFeed.push({ key, ts: msg.ts, text: msg.text });
      if (this.winnerFeed.length > WINNER_MSG_LIMIT * 4) this.winnerFeed.shift();
      this.out("wmsg", { key, msg, unread: w.unread });
      kind = "winner";
    }

    if (this.entriesOpen && !this.participants.has(key)
      && L.matchesKeyword(m.text, s.keyword, s.matchMode) && !L.isIgnored(m, this.ignoreSet())) {
      this.addParticipant({
        key, platform: m.platform, userId: String(m.userId), name: m.name || "", handle: m.handle || "",
        avatar: m.avatar || "", joinedAt: m.ts || Date.now(), entryText: m.text, manual: false
      }, true);
      kind = kind || "entry";
    } else {
      const p = this.participants.get(key);
      if (p && !p.avatar && m.avatar) p.avatar = m.avatar;
    }

    const item = { platform: m.platform, userId: String(m.userId), name: m.name || "", handle: m.handle || "", text: m.text, ts: m.ts, kind };
    this.feed.push(item);
    if (this.feed.length > FEED_LIMIT) this.feed.shift();
    this.out("chat", item);
  }

  /* ---------- participantes ---------- */
  addParticipant(p, fromChat) {
    if (this.participants.has(p.key)) return null;
    this.participants.set(p.key, p);
    this.order.push(p.key);
    this.out("padd", { p, fromChat: !!fromChat });
    return p;
  }

  addManual(name, platform) {
    name = String(name || "").trim().slice(0, 60);
    if (!name) throw new Error("Informe o nome");
    platform = platform === "youtube" ? "youtube" : "tiktok";
    const id = "manual-" + Date.now().toString(36) + "-" + L.randInt(1e6).toString(36);
    return this.addParticipant({ key: `${platform}:${id}`, platform, userId: id, name, handle: "", avatar: "", joinedAt: Date.now(), entryText: "", manual: true }, false);
  }

  removeParticipant(key) {
    if (!this.participants.delete(key)) return false;
    const i = this.order.indexOf(key);
    if (i >= 0) this.order.splice(i, 1);
    this.out("prm", { key });
    return true;
  }

  clearParticipants() {
    this.participants.clear();
    this.order = [];
    this.out("pclear", {});
  }

  setEntries(open) {
    this.entriesOpen = !!open;
    this.out("entries", { open: this.entriesOpen });
  }

  /* ---------- sorteio ---------- */
  draw(qty, opts = {}) {
    if (opts.again && opts.removePrev) for (const w of this.winners) this.removeParticipant(w.key);
    const pool = this.order.map((k) => this.participants.get(k));
    if (!pool.length) throw new Error("Não há participantes para sortear");
    const k = Math.max(1, Math.min(parseInt(qty, 10) || 1, pool.length));
    if (this.entriesOpen) this.setEntries(false);
    this.winners = L.pickRandom(pool, k).map((p) => ({ ...p, messages: [], unread: 0 }));
    this.winnersByKey = new Map(this.winners.map((w) => [w.key, w]));
    this.winnerFeed = [];
    this.drawAt = Date.now();
    this.round++;
    const d = this.drawSnapshot();
    this.out("draw", JSON.parse(JSON.stringify(d)));  // cópia: o envio SSE é assíncrono
    return d;
  }

  markRead(key) {
    const list = key ? [this.winnersByKey.get(key)].filter(Boolean) : this.winners;
    for (const w of list) w.unread = 0;
    this.out("wread", { key: key || null });
  }

  drawSnapshot() {
    return { round: this.round, drawAt: this.drawAt, winners: this.winners, winnerFeed: this.winnerFeed };
  }

  snapshot() {
    return {
      participants: this.order.map((k) => this.participants.get(k)),
      entriesOpen: this.entriesOpen,
      feed: this.feed,
      draw: this.round ? this.drawSnapshot() : null
    };
  }

  csv() { return L.buildWinnersCsv(this.winners); }
}

module.exports = { RaffleState };
