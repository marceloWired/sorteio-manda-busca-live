// Testes rápidos da lógica pura: node scripts/test-logic.js
const assert = require("assert");
const L = require("../public/logic.js");
const { parseYouTubeInput } = require("../src/sources/youtube.js");
const { normalizeUser } = require("../src/sources/tiktok.js");

let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

t("palavra igual: caixa, acento e espaços", () => {
  assert(L.matchesKeyword("  !SORTEIO ", "!sorteio", "equals"));
  assert(L.matchesKeyword("!sortéio", "!sorteio", "equals"));
  assert(L.matchesKeyword("!sorteio", "!SORTÉIO", "equals"));
  assert(!L.matchesKeyword("eu quero !sorteio", "!sorteio", "equals"));
  assert(!L.matchesKeyword("", "!sorteio", "equals"));
  assert(!L.matchesKeyword("qualquer", "   ", "equals"));
});
t("palavra vazia não casa com nada", () => {
  assert(!L.matchesKeyword("", "", "equals"));
  assert(!L.matchesKeyword("qualquer", "", "contains"));
  assert(!L.matchesKeyword("!sorteio", undefined, "equals"));
});
t("instalação nova começa sem palavra-chave; vazio persiste", () => {
  const os = require("os"), path = require("path"), fs = require("fs");
  const { createSettingsStore, DEFAULTS } = require("../src/settings.js");
  assert.strictEqual(DEFAULTS.keyword, "");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mb-set-"));
  assert.strictEqual(createSettingsStore(dir).get().keyword, "");
  createSettingsStore(dir).save({ keyword: "!x" });
  createSettingsStore(dir).save({ keyword: "" });
  assert.strictEqual(createSettingsStore(dir).get().keyword, "");
  fs.rmSync(dir, { recursive: true, force: true });
});
t("palavra contém", () => {
  assert(L.matchesKeyword("eu quero !Sorteio agora", "!sorteio", "contains"));
  assert(!L.matchesKeyword("sorteio", "!sorteio", "contains"));
});
t("lista de ignorados", () => {
  const set = L.parseIgnoreList("@Streamer\nNightbot, outro_bot ; UC123");
  assert(L.isIgnored({ handle: "streamer", name: "x", userId: "1" }, set));
  assert(L.isIgnored({ handle: "", name: "NightBot", userId: "1" }, set));
  assert(L.isIgnored({ handle: "", name: "", userId: "UC123" }, set));
  assert(!L.isIgnored({ handle: "fulano", name: "Fulano", userId: "9" }, set));
});
t("sorteio sem repetição e distribuição razoável", () => {
  const list = Array.from({ length: 10 }, (_, i) => i);
  for (let r = 0; r < 200; r++) {
    const w = L.pickRandom(list, 7);
    assert.strictEqual(w.length, 7);
    assert.strictEqual(new Set(w).size, 7);
  }
  assert.strictEqual(L.pickRandom(list, 50).length, 10);
  const counts = new Array(10).fill(0);
  for (let r = 0; r < 20000; r++) counts[L.pickRandom(list, 1)[0]]++;
  counts.forEach((c) => assert(c > 1700 && c < 2300, "distribuição torta: " + counts));
});
t("CSV com BOM, aspas e CRLF", () => {
  const csv = L.buildWinnersCsv([
    { platform: "tiktok", name: 'Zé "Pipa"', handle: "ze_pipa", userId: "7123", joinedAt: Date.UTC(2026, 0, 2, 3, 4, 5), messages: [{ ts: 0, text: "oi, tudo?" }, { ts: 1000, text: "=1+1" }] },
    { platform: "youtube", name: "@canal", handle: "canal", userId: "UCabc", joinedAt: 0, messages: [] }
  ]);
  assert(csv.charCodeAt(0) === 0xFEFF);
  const lines = csv.slice(1).split("\r\n");
  assert.strictEqual(lines[0], "plataforma,nome,handle,id,horario_inscricao,mensagens");
  assert(lines[1].startsWith('"TikTok","Zé ""Pipa""","ze_pipa","7123",'));
  assert(lines[1].includes("oi, tudo? | ["));
  assert(lines[2].startsWith('"YouTube","canal","canal","UCabc"'));
  assert.strictEqual(L.csvCell("=HYPERLINK()"), "\"'=HYPERLINK()\"");
});
t("entrada do YouTube", () => {
  assert.deepStrictEqual(parseYouTubeInput("https://www.youtube.com/watch?v=4t4AQ15yj1M&t=3"), { videoId: "4t4AQ15yj1M" });
  assert.deepStrictEqual(parseYouTubeInput("https://youtu.be/4t4AQ15yj1M"), { videoId: "4t4AQ15yj1M" });
  assert.deepStrictEqual(parseYouTubeInput("youtube.com/live/4t4AQ15yj1M?si=x"), { videoId: "4t4AQ15yj1M" });
  assert.deepStrictEqual(parseYouTubeInput("4t4AQ15yj1M"), { videoId: "4t4AQ15yj1M" });
  assert.strictEqual(parseYouTubeInput("@LofiGirl").channelUrl, "https://www.youtube.com/@LofiGirl/live");
  assert.strictEqual(parseYouTubeInput("https://www.youtube.com/@LofiGirl/streams").channelUrl, "https://www.youtube.com/@LofiGirl/live");
  assert.strictEqual(parseYouTubeInput("UCSJ4gkVC6NrvII8umztf0Ow").channelUrl, "https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow/live");
  assert.strictEqual(parseYouTubeInput(""), null);
});
t("usuário do TikTok", () => {
  assert.strictEqual(normalizeUser("@fulano"), "fulano");
  assert.strictEqual(normalizeUser("https://www.tiktok.com/@fulano/live"), "fulano");
  assert.strictEqual(normalizeUser("  fulano "), "fulano");
});
console.log(`\n${n} testes passaram.`);
