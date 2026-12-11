// Teste de leitura REAL (somente leitura, nada é postado):
//   node scripts/test-real.js <tiktok_user> <youtube_url_ou_@canal> [caminho-do-exe]
// Conecta às duas lives, usa a palavra "a" em modo "contém" para gerar inscrições com o chat real,
// sorteia e confere se as mensagens seguintes dos ganhadores chegam.
const { spawn } = require("child_process");
const path = require("path");
const os = require("os");
const fs = require("fs");

const [tiktokUser = "", youtubeInput = "", exe] = process.argv.slice(2);
const port = 3350 + Math.floor(Math.random() * 50);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mb-real-"));
fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({ simulation: false, tiktokUser, youtubeInput, keyword: "a", matchMode: "contains" }));
const env = { ...process.env, MB_PORT: String(port), MB_DATA_DIR: dataDir, MB_NO_OPEN: "1" };
const child = exe ? spawn(exe, [], { env }) : spawn(process.execPath, [path.join(__dirname, "..", "src", "server.js")], { env });
let out = "";
child.stdout.on("data", (d) => { out += d; process.stdout.write("  [srv] " + d); });

const base = `http://127.0.0.1:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (p, b) => fetch(base + "/api/" + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }).then((r) => r.json());
const get = (p) => fetch(base + p).then((r) => r.json());

(async () => {
  for (let i = 0; i < 60; i++) { try { await get("/api/ping"); break; } catch (_) { await wait(250); } }
  const plats = [tiktokUser && "tiktok", youtubeInput && "youtube"].filter(Boolean);
  for (const p of plats) await post("connect", { platform: p });
  await post("entries", { open: true });
  await wait(45000);
  let st = await get("/api/state");
  for (const p of plats) {
    const parts = st.participants.filter((x) => x.platform === p);
    console.log(`\n${p}: status=${st.statuses[p].state} "${st.statuses[p].message}" — ${parts.length} inscritos`);
    for (const x of parts.slice(0, 3)) console.log("   ", JSON.stringify({ userId: x.userId, name: x.name, handle: x.handle, avatar: (x.avatar || "").slice(0, 60) + "…", text: x.entryText.slice(0, 40) }));
  }
  if (st.participants.length) {
    await post("draw", { qty: Math.min(15, st.participants.length) });
    await wait(60000);
    st = await get("/api/state");
    const talked = st.draw.winners.filter((w) => w.messages.length);
    console.log(`\nGanhadores: ${st.draw.winners.length}; falaram depois do sorteio: ${talked.length}`);
    for (const w of talked.slice(0, 3)) console.log("   ", w.platform, w.name, "→", JSON.stringify(w.messages.map((m) => m.text).slice(0, 3)));
  }
})().catch((e) => console.error(e)).finally(() => { child.kill(); process.exit(0); });
