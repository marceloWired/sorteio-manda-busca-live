"use strict";
// Configurações persistidas em JSON dentro de app.getPath("userData")
const fs = require("fs");
const path = require("path");

const DEFAULTS = {
  tiktokUser: "",
  youtubeInput: "",
  keyword: "",                // vazio = ninguém entra (sem padrão)
  matchMode: "equals",      // "equals" | "contains"
  ignoreList: "",           // um por linha (ou separado por vírgula)
  signApiKey: "",           // chave opcional da Euler Stream
  simulation: false,
  removePrevWinners: true,
  qty: 1
};

function createSettingsStore(dir) {
  const file = path.join(dir, "config.json");
  let data = { ...DEFAULTS };
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (raw && typeof raw === "object") data = { ...DEFAULTS, ...pick(raw) };
  } catch (_) { /* primeiro uso ou arquivo inválido: usa padrões */ }

  function pick(obj) {
    const out = {};
    for (const k of Object.keys(DEFAULTS)) {
      if (!(k in obj)) continue;
      const def = DEFAULTS[k];
      const v = obj[k];
      if (typeof def === "boolean") out[k] = !!v;
      else if (typeof def === "number") { const n = Number(v); if (Number.isFinite(n)) out[k] = n; }
      else out[k] = v == null ? "" : String(v).slice(0, 5000);
    }
    if (out.matchMode && out.matchMode !== "contains") out.matchMode = "equals";
    return out;
  }

  return {
    file,
    get() { return { ...data }; },
    save(partial) {
      data = { ...data, ...pick(partial || {}) };
      try {
        fs.mkdirSync(dir, { recursive: true });
        const tmp = file + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
        fs.renameSync(tmp, file);
      } catch (e) {
        console.error("[settings] falha ao salvar:", e.message);
      }
      return { ...data };
    }
  };
}

module.exports = { createSettingsStore, DEFAULTS };
