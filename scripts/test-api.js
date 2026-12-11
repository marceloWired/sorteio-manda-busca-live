// Teste ponta a ponta do servidor em modo simulação (sem internet): node scripts/test-api.js [caminho-do-exe]
// Sobe o servidor numa porta/pasta temporária, conecta a simulação, abre inscrições, sorteia
// e confere SSE, mensagens dos ganhadores, CSV, "sortear de novo" e proteção de Host.
const { spawn } = require("child_process");
const path = require("path");
const os = require("os");
const fs = require("fs");

const exe = process.argv[2];
const port = 3290 + Math.floor(Math.random() * 50);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mb-test-"));
fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({ simulation: true, keyword: "!sorteio" }));
const env = { ...process.env, MB_PORT: String(port), MB_DATA_DIR: dataDir, MB_NO_OPEN: "1" };
const child = exe ? spawn(exe, [], { env }) : spawn(process.execPath, [path.join(__dirname, "..", "src", "server.js")], { env });
let out = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (out += d));

const base = `http://127.0.0.1:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const post = (p, b) => fetch(base + "/api/" + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }).then((r) => r.json());
const get = (p) => fetch(base + p).then((r) => r.json());

async function sse(events) {
  const res = await fetch(base + "/api/events");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = chunk.split("\n").find((l) => l.startsWith("data: "));
        if (line) for (const ev of JSON.parse(line.slice(6))) events.push(ev);
      }
    }
  })().catch(() => {});
  return () => reader.cancel().catch(() => {});
}

(async () => {
  for (let i = 0; i < 60; i++) { try { await get("/api/ping"); break; } catch (_) { await wait(250); } }
  const ping = await get("/api/ping");
  check(ping.app === "manda-busca-live", "servidor responde /api/ping");
  check(/Servidor rodando em http:\/\/localhost:/.test(out), "console mostra o status em pt-BR");

  const html = await fetch(base + "/").then((r) => r.text());
  check(html.includes("MANDA BUSCA") && html.includes("vendor/fonts.css"), "serve a página");
  const font = await fetch(base + "/vendor/fonts/bangers-latin-400-normal.woff2");
  check(font.ok && font.headers.get("content-type") === "font/woff2", "serve as fontes locais");
  const bad = await new Promise((resolve) => require("http").get({ host: "127.0.0.1", port, path: "/api/state", headers: { Host: "evil.example:" + port } }, (r) => { r.resume(); resolve({ status: r.statusCode }); }).on("error", () => resolve({ status: 0 })));
  check(bad.status === 403, "recusa Host estranho (DNS rebinding)");
  const noJson = await fetch(base + "/api/entries", { method: "POST", body: "open=1", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  check(noJson.status === 415, "POST sem JSON é recusado (CSRF)");

  const events = [];
  const stop = await sse(events);
  await post("connect", { platform: "tiktok" });
  await post("connect", { platform: "youtube" });
  await wait(2500);
  let st = await get("/api/state");
  check(st.statuses.tiktok.state === "connected" && st.statuses.youtube.state === "connected", "simulação conectada nas duas plataformas");
  check(events.some((e) => e.t === "status") && events.some((e) => e.t === "chat"), "SSE entrega status e chat");
  check(st.participants.length === 0, "ninguém entra com inscrições fechadas");

  await post("entries", { open: true });
  await wait(20000);
  st = await get("/api/state");
  const n1 = st.participants.length;
  check(n1 >= 15, `participantes entram pela palavra-chave (${n1})`);
  check(new Set(st.participants.map((p) => p.key)).size === n1, "sem duplicados");
  check(st.participants.every((p) => p.platform === "tiktok" ? /^\d+$/.test(p.userId) : /^UC[\w-]{22}$/.test(p.userId)), "IDs no formato de cada plataforma");
  check(st.feed.length <= 50, "feed limitado a 50");
  const added = await post("participants/add", { name: "Fulano Manual", platform: "youtube" });
  check(added.participant && added.participant.manual, "inscrição manual");
  const rm = await post("participants/remove", { key: st.participants[0].key });
  check(rm.removed === true, "remover participante");

  const d = await post("draw", { qty: 10 });
  check(d.count === 10 && d.round === 1, "sorteio de 10");
  await wait(300);
  st = await get("/api/state");
  check(!st.entriesOpen, "inscrições fecham no sorteio");
  check(new Set(st.draw.winners.map((w) => w.key)).size === 10, "ganhadores sem repetição");
  check(events.some((e) => e.t === "draw"), "SSE avisa o sorteio");
  await wait(15000);
  st = await get("/api/state");
  const talked = st.draw.winners.filter((w) => w.messages.length > 0);
  check(talked.length > 0, `mensagens dos ganhadores depois do sorteio (${talked.length} falaram)`);
  check(talked.every((w) => w.messages.every((m) => m.ts >= st.draw.drawAt)), "só mensagens após o sorteio");
  check(talked.every((w) => w.unread === w.messages.length), "contador de não lidas");
  check(events.some((e) => e.t === "wmsg"), "SSE entrega mensagens de ganhadores");
  await post("winners/read", { key: talked[0].key });
  st = await get("/api/state");
  check(st.draw.winners.find((w) => w.key === talked[0].key).unread === 0, "marcar como lido");

  const csvRes = await fetch(base + "/api/export.csv");
  const csvBuf = Buffer.from(await csvRes.arrayBuffer());
  const csv = csvBuf.toString("utf8");
  check(/attachment; filename="ganhadores-/.test(csvRes.headers.get("content-disposition") || ""), "CSV vem como download");
  check(csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf, "CSV com BOM UTF-8");
  check(csv.split("\r\n").filter(Boolean).length === 11, "CSV com cabeçalho + 10 linhas");
  fs.writeFileSync(path.join(dataDir, "ganhadores.csv"), csvBuf);

  const before = (await get("/api/state")).participants.length;
  const d2 = await post("draw", { qty: 5, again: true, removePrev: true });
  st = await get("/api/state");
  check(d2.round === 2 && st.participants.length === before - 10, `sortear de novo remove os já sorteados (${before} → ${st.participants.length})`);

  await post("settings", { simulation: false });
  await wait(500);
  st = await get("/api/state");
  check(st.statuses.tiktok.state === "idle" && st.statuses.youtube.state === "idle", "desligar a simulação desconecta");
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8"));
  check(saved.simulation === false && saved.keyword === "!sorteio", "configurações salvas em JSON");

  // palavra-chave vazia: ninguém entra e o valor vazio fica salvo
  await post("settings", { simulation: true, keyword: "" });
  await post("connect", { platform: "tiktok" });
  await post("connect", { platform: "youtube" });
  await post("participants/clear");
  await post("entries", { open: true });
  await wait(5000);
  st = await get("/api/state");
  check(st.settings.keyword === "" && st.participants.length === 0, "palavra-chave vazia: ninguém entra");
  check(JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8")).keyword === "", "palavra-chave vazia fica salva (sem voltar ao padrão)");

  stop();
  console.log(fails ? `\n${fails} falha(s)` : "\nTudo certo.");
  console.log("Pasta de teste:", dataDir);
})().catch((e) => { console.error(e); fails++; }).finally(() => { child.kill(); process.exit(fails ? 1 : 0); });
