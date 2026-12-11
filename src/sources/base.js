"use strict";
// Base comum das fontes de chat: estados, reconexão com backoff e proteção contra callbacks antigos.
const { EventEmitter } = require("events");

const MAX_DELAY = 60000;

class ChatSource extends EventEmitter {
  constructor(platform, label) {
    super();
    this.platform = platform;
    this.label = label;
    this.cfg = null;
    this.stopped = true;
    this.attempt = 0;
    this.gen = 0;            // incrementa a cada start/stop: callbacks de gerações antigas são ignorados
    this.retryTimer = null;
    this.state = "idle";
  }

  status(state, message) {
    this.state = state;
    this.emit("status", { platform: this.platform, state, message, at: Date.now() });
  }

  chat(msg) {
    if (this.stopped) return;
    this.emit("chat", { platform: this.platform, ...msg });
  }

  log(...args) { if (process.env.MB_DEBUG) console.log(`[${this.platform}]`, ...args); }

  async start(cfg) {
    await this.stop(true);
    this.cfg = cfg;
    this.stopped = false;
    this.attempt = 0;
    const gen = ++this.gen;
    this.safeRun(gen);
  }

  async stop(silent) {
    this.stopped = true;
    this.gen++;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    try { await this.teardown(); } catch (e) { this.log("teardown:", e && e.message); }
    if (!silent) this.status("idle", `${this.label}: desconectado`);
  }

  isStale(gen) { return this.stopped || gen !== this.gen; }

  safeRun(gen) {
    Promise.resolve()
      .then(() => this.run(gen))
      .catch((e) => {
        if (this.isStale(gen)) return;
        this.log("erro inesperado:", e && e.stack || e);
        this.scheduleRetry(gen, `${this.label}: erro inesperado (${shortMsg(e)})`);
      });
  }

  /** Agenda uma nova tentativa (idempotente por geração). */
  scheduleRetry(gen, message, state = "reconnecting", minDelay = 0) {
    if (this.isStale(gen) || this.retryTimer) return;
    const delay = Math.min(MAX_DELAY, Math.max(minDelay, 2000 * Math.pow(2, this.attempt)));
    this.attempt++;
    Promise.resolve(this.teardown()).catch(() => {});
    const secs = Math.round(delay / 1000);
    this.status(state, `${message} — nova tentativa em ${secs}s…`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.isStale(gen)) return;
      const g = ++this.gen;
      this.safeRun(g);
    }, delay);
  }

  /* para sobrescrever */
  async run(_gen) {}
  async teardown() {}
}

function shortMsg(e) {
  const m = (e && (e.message || String(e))) || "erro desconhecido";
  return m.replace(/\s+/g, " ").slice(0, 140);
}

module.exports = { ChatSource, shortMsg };
