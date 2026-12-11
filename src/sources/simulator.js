"use strict";
// Modo simulação: gera chat falso de TikTok/YouTube para testar o fluxo inteiro sem internet.
const { ChatSource } = require("./base");

const FIRST = ["Lucas", "Ana", "Pedro", "Júlia", "Gabriel", "Mariana", "João", "Beatriz", "Rafael", "Larissa",
  "Matheus", "Camila", "Felipe", "Letícia", "Thiago", "Isabela", "Bruno", "Fernanda", "Diego", "Yasmin",
  "Caio", "Sofia", "Vitor", "Amanda", "Igor", "Bianca", "Renan", "Carol", "Davi", "Luana", "Enzo", "Valentina"];
const SUFFIX = ["", "_", "pipeiro", "kites", "gamer", "br", "rj", "sp", "zika", "oficial", "do_morro", "linha10", "cerol0", "x"];
const CHATTER = [
  "salve salve!", "boa noite galera", "que live top", "manda busca!!!", "essa pipa é muito braba",
  "kkkkkkk", "alguém joga comigo depois?", "como faz pra desbloquear a pipa rosa?", "primeira vez aqui 👋",
  "vai ter sorteio hoje?", "corta ele!!!", "aparou!", "😂😂😂", "qual o nível máximo?", "tá lagando aqui",
  "salve do RJ", "salve de SP", "joguei a tarde toda", "esse jogo é viciante", "bora bora", "🔥🔥🔥",
  "o vento tá forte hoje", "rabiola nova ficou linda", "quero ganhar!!", "boa sorte pra todos"
];
const ANSWERS = [
  "EU GANHEI??? 😱", "aaaaaa ganhei!!!", "valeu demais!!!", "meu nick no jogo é {nick}", "meu ID no jogo: {id}",
  "obrigado!!! melhor live", "como eu recebo o prêmio?", "tô aqui! tô aqui!", "chamei no direct", "MANDA BUSCA!!! 🪁",
  "não acredito kkkk", "meu e-mail do jogo é o mesmo do perfil", "já respondi, confere aí", "te amo streamer ❤️"
];
const COLORS = ["ffd400", "ff7a00", "ff3ea5", "e8202a", "4cc3ff", "7ad35a", "a06bff", "1d1838"];

function rnd(n) { return Math.floor(Math.random() * n); }
function pick(a) { return a[rnd(a.length)]; }

function avatarFor(name, i) {
  const bg = COLORS[i % COLORS.length];
  const letter = (name.match(/[A-Za-zÀ-ÿ]/) || ["?"])[0].toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#${bg}"/>` +
    `<text x="32" y="44" font-family="Arial Black,Arial" font-size="34" text-anchor="middle" fill="#fff" stroke="#111" stroke-width="2">${letter}</text></svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

function makeUsers(platform, count) {
  const users = [];
  const seen = new Set();
  for (let i = 0; users.length < count; i++) {
    const first = pick(FIRST);
    const handle = (first.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() + pick(SUFFIX) + (rnd(3) ? rnd(999) : "")).slice(0, 24);
    if (seen.has(handle)) continue;
    seen.add(handle);
    const name = rnd(4) ? `${first} ${pick(["🪁", "⚡", "", "", "Silva", "Souza", "BR", "Pipas"])}`.trim() : handle;
    const userId = platform === "tiktok"
      ? String(7000000000000000000n + BigInt(rnd(1e9)) * 1000n + BigInt(i))
      : "UC" + Array.from({ length: 22 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"[rnd(64)]).join("");
    users.push({ userId, name, handle, avatar: avatarFor(name, i), joined: false, wantsToJoin: Math.random() < 0.8 });
  }
  return users;
}

class SimulatorSource extends ChatSource {
  constructor(platform) {
    super(platform, platform === "tiktok" ? "TikTok (simulação)" : "YouTube (simulação)");
    this.timer = null;
    this.users = makeUsers(platform, platform === "tiktok" ? 70 : 45);
    this.winners = new Set();
    this.pendingReplies = [];
  }

  setWinners(ids) {
    this.winners = new Set(ids);
    // Cada ganhador desta plataforma responde algumas vezes nos próximos segundos
    for (const u of this.users) {
      if (!this.winners.has(u.userId)) continue;
      const n = 1 + rnd(3);
      let t = Date.now() + 1500 + rnd(4000);
      for (let k = 0; k < n; k++) {
        this.pendingReplies.push({ at: t, user: u });
        t += 2500 + rnd(9000);
      }
    }
  }

  async run(gen) {
    this.status("connecting", `${this.label}: preparando chat falso…`);
    await new Promise((r) => setTimeout(r, 600 + rnd(600)));
    if (this.isStale(gen)) return;
    this.status("connected", `${this.label}: ativa (${this.users.length} espectadores falsos)`);
    const tick = () => {
      if (this.isStale(gen)) return;
      this.emitOne();
      this.timer = setTimeout(tick, 180 + rnd(this.platform === "tiktok" ? 500 : 800));
    };
    tick();
  }

  emitOne() {
    const now = Date.now();
    const due = this.pendingReplies.findIndex((p) => p.at <= now);
    if (due >= 0) {
      const { user } = this.pendingReplies.splice(due, 1)[0];
      const text = pick(ANSWERS).replace("{nick}", user.handle).replace("{id}", String(100000 + rnd(899999)));
      return this.send(user, text);
    }
    const kw = ((this.cfg && this.cfg.keyword) || "").trim();
    const u = pick(this.users);
    let text;
    if (kw && u.wantsToJoin && !u.joined && Math.random() < 0.7) {
      u.joined = Math.random() < 0.85; // alguns repetem a palavra (testa o dedupe)
      text = pick([kw, kw.toUpperCase(), `  ${kw}  `, kw, kw, accentVariant(kw), `${kw} 🙏`, `eu quero ${kw}`]);
    } else {
      text = pick(CHATTER);
    }
    this.send(u, text);
  }

  send(u, text) {
    this.chat({ userId: u.userId, name: u.name, handle: u.handle, avatar: u.avatar, text, msgId: "", ts: Date.now(), simulated: true });
  }

  async teardown() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}

function accentVariant(kw) {
  const map = { a: "á", e: "é", i: "í", o: "ó", u: "ú" };
  return kw.replace(/[aeiou]/, (c) => map[c] || c);
}

module.exports = { SimulatorSource };
