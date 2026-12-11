/* Lógica pura (sem DOM): palavra-chave, lista de ignorados, sorteio justo e CSV.
   Funciona no navegador (window.Logic) e no Node (require) para os testes. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** minúsculas, sem acentos, sem espaços nas pontas, espaços internos colapsados */
  function normalizeText(s) {
    return String(s == null ? "" : s)
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function matchesKeyword(text, keyword, mode) {
    var kw = normalizeText(keyword);
    if (!kw) return false;
    var t = normalizeText(text);
    return mode === "contains" ? t.indexOf(kw) !== -1 : t === kw;
  }

  function parseIgnoreList(str) {
    var set = {};
    String(str || "").split(/[\n,;]+/).forEach(function (x) {
      var n = normalizeText(x).replace(/^@+/, "");
      if (n) set[n] = true;
    });
    return set;
  }

  function isIgnored(msg, set) {
    if (!set) return false;
    var cands = [msg.handle, msg.name, msg.userId];
    for (var i = 0; i < cands.length; i++) {
      var n = normalizeText(cands[i]).replace(/^@+/, "");
      if (n && set[n]) return true;
    }
    return false;
  }

  /* ---------- Aleatoriedade criptográfica ---------- */
  function getCrypto() {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) return crypto;
    if (typeof globalThis !== "undefined" && globalThis.crypto) return globalThis.crypto;
    throw new Error("crypto.getRandomValues indisponível");
  }
  /** inteiro uniforme em [0, max) sem viés de módulo */
  function randInt(max) {
    if (!(max > 0) || max > 0x100000000) throw new RangeError("max inválido");
    var limit = Math.floor(0x100000000 / max) * max;
    var buf = new Uint32Array(1);
    var c = getCrypto();
    do { c.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % max;
  }
  /** Fisher–Yates com crypto.getRandomValues; devolve k itens distintos */
  function pickRandom(list, k) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a.slice(0, Math.max(0, Math.min(k, a.length)));
  }

  /* ---------- Datas ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function fmtTime(ts) { var d = new Date(ts); return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); }
  function fmtDateTime(ts) { var d = new Date(ts); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + fmtTime(ts); }

  /* ---------- CSV ---------- */
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    // evita injeção de fórmula no Excel/Sheets
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  var PLATFORM_LABEL = { tiktok: "TikTok", youtube: "YouTube" };
  function buildWinnersCsv(winners) {
    var lines = [["plataforma", "nome", "handle", "id", "horario_inscricao", "mensagens"].join(",")];
    winners.forEach(function (w) {
      var msgs = (w.messages || []).map(function (m) { return "[" + fmtTime(m.ts) + "] " + m.text; }).join(" | ");
      lines.push([
        PLATFORM_LABEL[w.platform] || w.platform,
        String(w.name || "").replace(/^@+/, ""),   // "@" no início vira fórmula no Excel
        String(w.handle || "").replace(/^@+/, ""),
        w.manual ? "" : w.userId,
        w.joinedAt ? fmtDateTime(w.joinedAt) : "",
        msgs
      ].map(csvCell).join(","));
    });
    return "﻿" + lines.join("\r\n") + "\r\n";
  }

  return {
    normalizeText: normalizeText,
    matchesKeyword: matchesKeyword,
    parseIgnoreList: parseIgnoreList,
    isIgnored: isIgnored,
    randInt: randInt,
    pickRandom: pickRandom,
    fmtTime: fmtTime,
    fmtDateTime: fmtDateTime,
    csvCell: csvCell,
    buildWinnersCsv: buildWinnersCsv
  };
});
