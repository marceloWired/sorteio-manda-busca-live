/* MANDA BUSCA — Sorteio Live (página). O estado vive no servidor local; aqui é só a interface.
   Comandos: POST /api/... (JSON). Eventos: SSE em /api/events. */
(function () {
  "use strict";

  var L = window.Logic;
  var $ = function (id) { return document.getElementById(id); };

  var els = {
    setup: $("screenSetup"), entries: $("screenEntries"), draw: $("screenDraw"), results: $("screenResults"),
    tabs: document.querySelectorAll(".tab"), tabResults: $("tabResults"), tabCount: $("tabCount"), tabUnread: $("tabUnread"),
    simBadge: $("simBadge"), offline: $("offlineBar"),
    inTiktok: $("inTiktok"), inYoutube: $("inYoutube"), inKeyword: $("inKeyword"), inIgnore: $("inIgnore"),
    inSimulation: $("inSimulation"), kwError: $("kwError"), noConnWarn: $("noConnWarn"), inSignKey: $("inSignKey"), appInfo: $("appInfo"), btnGoEntries: $("btnGoEntries"),
    entryCount: $("entryCount"), kwShow: $("kwShow"), openState: $("openState"), btnToggleOpen: $("btnToggleOpen"),
    inSearch: $("inSearch"), formManual: $("formManual"), inManualName: $("inManualName"), inManualPlatform: $("inManualPlatform"),
    btnClear: $("btnClear"), cards: $("cards"), cardsEmpty: $("cardsEmpty"), chatFeed: $("chatFeed"),
    qty: $("qty"), minus: $("qtyMinus"), plus: $("qtyPlus"), btnDraw: $("btnDraw"),
    countdown: $("countdown"), reel: document.querySelector(".reel"), reelName: $("reelName"), burst: $("burst"),
    grid: $("grid"), resCount: $("resCount"),
    btnSkip: $("btnSkip"), btnFeed: $("btnFeed"), feedUnread: $("feedUnread"), btnExport: $("btnExport"),
    againBox: $("againBox"), btnAgain: $("btnAgain"), chkRemovePrev: $("chkRemovePrev"), btnBackEntries: $("btnBackEntries"),
    winnerModal: $("winnerModal"), wmAva: $("wmAva"), wmName: $("wmName"), wmSub: $("wmSub"), wmList: $("wmList"),
    wmPrev: $("wmPrev"), wmNext: $("wmNext"), wmPos: $("wmPos"),
    feedModal: $("feedModal"), feedList: $("feedList"),
    btnFs: $("btnFullscreen"), btnMute: $("btnMute"), toast: $("toast")
  };

  /* ---------------- Estado (espelho do servidor) ---------------- */
  var settings = { tiktokUser: "", youtubeInput: "", keyword: "", matchMode: "equals", ignoreList: "", signApiKey: "", simulation: false, removePrevWinners: true, qty: 1 };
  var statuses = { tiktok: { state: "idle" }, youtube: { state: "idle" } };

  var participants = new Map();       // key "plataforma:id" -> participante
  var order = [];
  var entriesOpen = false;

  var winners = [];
  var winnersByKey = new Map();
  var round = 0;
  var winnerFeed = [];
  var openWinnerIdx = -1;
  var feedOpen = false;

  var timers = [];
  var revealIdx = 0;
  var revealDone = false;
  var drawing = false;
  var formDirty = false;

  var CARD_LIMIT = 400;
  var FEED_LIMIT = 50;
  var PLATFORM_NAME = { tiktok: "TikTok", youtube: "YouTube" };

  /* ---------------- API ---------------- */
  function api(path, body) {
    return fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      });
    });
  }
  function apiSafe(path, body) {
    return api(path, body).catch(function (e) { toast("Erro: " + e.message, 4500); throw e; });
  }

  /* ---------------- Utilidades ---------------- */
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function restartAnim(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function svgUse(id, cls) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("class", cls || "pico");
    var u = document.createElementNS(ns, "use");
    u.setAttribute("href", "#" + id);
    s.appendChild(u);
    return s;
  }
  function platformIcon(p, cls) { return svgUse(p === "youtube" ? "icoYoutube" : "icoTiktok", cls); }
  function handleText(p) { return p.handle ? "@" + String(p.handle).replace(/^@/, "") : ""; }
  function displayName(p) { return p.name || handleText(p) || "?"; }
  function sameName(p) { return L.normalizeText(displayName(p)).replace(/^@/, "") === L.normalizeText(p.handle || ""); }

  var AVA_COLORS = ["#ffd400", "#ff7a00", "#ff3ea5", "#4cc3ff", "#7ad35a", "#c08bff"];
  function makeAvatar(p, big) {
    var a = document.createElement("span");
    a.className = "ava" + (big ? " big" : "");
    fillAvatar(a, p);
    return a;
  }
  function fillAvatar(a, p) {
    a.textContent = "";
    var name = displayName(p).replace(/^@/, "");
    var ini = document.createElement("span");
    ini.className = "ini";
    ini.textContent = (Array.from(name)[0] || "?").toUpperCase();
    var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    a.style.background = AVA_COLORS[h % AVA_COLORS.length];
    if (p.avatar) {
      var img = document.createElement("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.decoding = "async";
      img.addEventListener("error", function () { img.remove(); a.insertBefore(ini, a.firstChild); });
      img.src = p.avatar;
      a.appendChild(img);
    } else {
      a.appendChild(ini);
    }
    a.appendChild(platformIcon(p.platform, "badge"));
  }

  var toastT;
  function toast(msg, ms) {
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(function () { els.toast.classList.remove("show"); }, ms || 3200);
  }

  /* ---------------- Sons (Web Audio, sintetizados) ---------------- */
  var Sfx = (function () {
    var ctx = null, master = null, noiseBuf = null, muted = false;
    try { muted = localStorage.getItem("mandabusca-mudo") === "1"; } catch (e) { /* sem storage */ }

    function unlock() {
      try {
        if (!ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          ctx = new AC();
          var comp = ctx.createDynamicsCompressor();
          master = ctx.createGain();
          master.gain.value = 0.7;
          master.connect(comp); comp.connect(ctx.destination);
          noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          var d = noiseBuf.getChannelData(0);
          for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        }
        if (ctx.state === "suspended") ctx.resume();
      } catch (e) { ctx = null; }
    }
    function on() { return ctx && !muted; }
    function env(t, dur, vol, attack) {
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + (attack || 0.005));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.connect(master);
      return g;
    }
    function tone(t, freq, dur, type, vol, freqEnd, attack) {
      var o = ctx.createOscillator();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t);
      if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
      var g = env(t, dur, vol, attack);
      o.connect(g);
      o.onended = function () { o.disconnect(); g.disconnect(); };
      o.start(t); o.stop(t + dur + 0.05);
    }
    function noise(t, dur, vol, type, f0, f1, q, attack) {
      var s = ctx.createBufferSource();
      s.buffer = noiseBuf; s.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = type; f.Q.value = q || 1;
      f.frequency.setValueAtTime(f0, t);
      if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      var g = env(t, dur, vol, attack);
      s.connect(f); f.connect(g);
      s.onended = function () { s.disconnect(); f.disconnect(); g.disconnect(); };
      s.start(t); s.stop(t + dur + 0.05);
      return f;
    }
    function kick(t, vol) { tone(t, 150, 0.35, "sine", vol, 40); }
    var lastJoin = 0;

    return {
      unlock: unlock,
      isMuted: function () { return muted; },
      setMuted: function (m) {
        muted = m;
        try { localStorage.setItem("mandabusca-mudo", m ? "1" : "0"); } catch (e) { /* ok */ }
      },
      tick: function (n) {
        if (!on()) return; var t = ctx.currentTime;
        kick(t, 0.6);
        tone(t, n === 1 ? 1320 : 880, 0.22, "square", 0.12);
        tone(t, n === 1 ? 1980 : 1320, 0.12, "triangle", 0.08);
      },
      reel: function () {
        if (!on()) return; var t = ctx.currentTime;
        noise(t, 0.025, 0.12, "bandpass", 3200, 0, 4, 0.001);
        tone(t, 1800 + Math.random() * 400, 0.02, "square", 0.025, 0, 0.001);
      },
      whoosh: function () {
        if (!on()) return; var t = ctx.currentTime;
        var f = noise(t, 0.9, 0.35, "bandpass", 250, 0, 3, 0.25);
        f.frequency.exponentialRampToValueAtTime(2600, t + 0.45);
        f.frequency.exponentialRampToValueAtTime(300, t + 0.9);
      },
      impact: function () {
        if (!on()) return; var t = ctx.currentTime;
        kick(t, 1);
        tone(t, 90, 0.6, "sine", 0.6, 35);
        noise(t, 0.5, 0.5, "lowpass", 4000, 200, 0.7, 0.002);
        var seq = [[392, 0.08], [523.25, 0.16], [659.25, 0.24]];
        seq.forEach(function (s) { tone(t + s[1], s[0], 0.14, "sawtooth", 0.1); tone(t + s[1], s[0] * 2, 0.12, "square", 0.03); });
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f) {
          tone(t + 0.34, f, 0.9, "sawtooth", 0.07, 0, 0.02);
          tone(t + 0.34, f * 1.005, 0.9, "triangle", 0.05, 0, 0.02);
        });
      },
      pop: function () {
        if (!on()) return; var t = ctx.currentTime;
        var f = 520 + Math.random() * 260;
        tone(t, f, 0.09, "sine", 0.14, f * 1.9, 0.002);
        noise(t, 0.03, 0.04, "highpass", 2500, 0, 1, 0.001);
      },
      cheer: function () {
        if (!on()) return; var t = ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
          tone(t + i * 0.07, f, 1.4 - i * 0.1, "triangle", 0.1, 0, 0.01);
          tone(t + i * 0.07, f / 2, 1.2, "sawtooth", 0.025, 0, 0.02);
        });
        for (var i = 0; i < 10; i++) tone(t + 0.4 + Math.random() * 1.1, 2000 + Math.random() * 2500, 0.15, "sine", 0.04, 0, 0.002);
        noise(t, 1.8, 0.07, "bandpass", 900, 1300, 0.6, 0.4);
      },
      join: function () {          // novo inscrito (limitado para não virar metralhadora)
        if (!on()) return; var now = performance.now();
        if (now - lastJoin < 140) return; lastJoin = now;
        var t = ctx.currentTime;
        tone(t, 880 + Math.random() * 120, 0.07, "triangle", 0.06, 1500, 0.002);
      },
      ping: function () {          // mensagem nova de ganhador
        if (!on()) return; var t = ctx.currentTime;
        tone(t, 1318.5, 0.18, "sine", 0.12, 0, 0.003);
        tone(t + 0.09, 1760, 0.25, "sine", 0.1, 0, 0.003);
      }
    };
  })();
  // AudioContext só pode começar após um gesto do usuário
  document.addEventListener("pointerdown", function () { Sfx.unlock(); }, { capture: true });
  document.addEventListener("keydown", function () { Sfx.unlock(); }, { capture: true });

  /* ---------------- Navegação ---------------- */
  var SCREENS = ["screenSetup", "screenEntries", "screenDraw", "screenResults"];
  function show(id) {
    SCREENS.forEach(function (s) { $(s).classList.toggle("active", s === id); });
    els.tabs.forEach(function (t) { t.classList.toggle("active", t.dataset.screen === id); });
    if (id === "screenResults") onResize();
    if (id === "screenEntries" && feedStick) requestAnimationFrame(function () { els.chatFeed.scrollTop = els.chatFeed.scrollHeight; });
    try { sessionStorage.setItem("mb-screen", id === "screenDraw" ? "screenResults" : id); } catch (e) { /* ok */ }
  }
  function current() { for (var i = 0; i < SCREENS.length; i++) if ($(SCREENS[i]).classList.contains("active")) return SCREENS[i]; return ""; }
  els.tabs.forEach(function (t) {
    t.addEventListener("click", function () { if (!drawing && !t.disabled) show(t.dataset.screen); });
  });
  els.btnGoEntries.addEventListener("click", function () {
    if (!keywordOk()) return;
    saveNow()
      .then(function () { return apiSafe("entries", { open: true }); })
      .then(function () { show("screenEntries"); toast("Inscrições abertas! Quem digitar " + settings.keyword.trim() + " entra.", 4200); })
      .catch(function () { /* já avisou */ });
  });
  /** Palavra-chave vazia: não inicia, avisa ao lado do campo e foca nele */
  function keywordOk() {
    if (els.inKeyword.value.trim()) { els.kwError.classList.add("hidden"); return true; }
    show("screenSetup");
    els.kwError.classList.remove("hidden");
    els.inKeyword.focus();
    return false;
  }
  /** Aviso fixo na tela de inscrições quando nada está conectado */
  function renderConnWarn() {
    var any = isActive(statuses.tiktok.state) || isActive(statuses.youtube.state);
    var show_ = entriesOpen && !any;
    els.noConnWarn.classList.toggle("hidden", !show_);
    if (show_) els.noConnWarn.textContent = settings.simulation
      ? "⚠ Inscrições abertas, mas a simulação não está conectada: ninguém vai entrar. Vá em Configuração e clique em Conectar."
      : "⚠ Inscrições abertas, mas nenhuma plataforma está conectada: ninguém do chat vai conseguir entrar. Vá em Configuração e conecte o TikTok e/ou o YouTube.";
  }

  /* ---------------- Configurações ---------------- */
  var saveT;
  function readForm() {
    var mode = document.querySelector('input[name="matchMode"]:checked');
    var kw = els.inKeyword.value;
    return {
      tiktokUser: els.inTiktok.value.trim(),
      youtubeInput: els.inYoutube.value.trim(),
      keyword: kw,
      matchMode: mode ? mode.value : "equals",
      ignoreList: els.inIgnore.value,
      signApiKey: els.inSignKey.value.trim(),
      simulation: els.inSimulation.checked,
      removePrevWinners: els.chkRemovePrev.checked,
      qty: parseInt(els.qty.value, 10) || 1
    };
  }
  function applySettings(s) {
    settings = s;
    els.kwShow.textContent = (s.keyword || "").trim() || "(sem palavra-chave)";
    els.kwShow.title = s.matchMode === "contains" ? "Vale qualquer mensagem que contenha a palavra" : "A mensagem precisa ser exatamente a palavra";
    els.simBadge.classList.toggle("hidden", !s.simulation);
    renderConnWarn();
  }
  function fillForm(s) {
    els.inTiktok.value = s.tiktokUser || "";
    els.inYoutube.value = s.youtubeInput || "";
    els.inKeyword.value = s.keyword || "";
    var r = document.querySelector('input[name="matchMode"][value="' + (s.matchMode === "contains" ? "contains" : "equals") + '"]');
    if (r) r.checked = true;
    els.inIgnore.value = s.ignoreList || "";
    els.inSignKey.value = s.signApiKey || "";
    els.inSimulation.checked = !!s.simulation;
    els.chkRemovePrev.checked = s.removePrevWinners !== false;
    if (document.activeElement !== els.qty) els.qty.value = s.qty || 1;
  }
  function saveNow() {
    clearTimeout(saveT);
    formDirty = false;
    var s = readForm();
    applySettings(Object.assign({}, settings, s));
    return api("settings", s).catch(function (e) { toast("Não foi possível salvar: " + e.message); });
  }
  function saveSoon() {
    formDirty = true;
    applySettings(Object.assign({}, settings, readForm()));
    clearTimeout(saveT);
    saveT = setTimeout(saveNow, 350);
  }
  [els.inTiktok, els.inYoutube, els.inKeyword, els.inIgnore, els.inSignKey].forEach(function (el) { el.addEventListener("input", saveSoon); });
  document.querySelectorAll('input[name="matchMode"]').forEach(function (r) { r.addEventListener("change", saveSoon); });
  els.chkRemovePrev.addEventListener("change", saveSoon);
  els.inKeyword.addEventListener("input", function () { if (els.inKeyword.value.trim()) els.kwError.classList.add("hidden"); });
  els.inSimulation.addEventListener("change", function () {
    saveNow().then(function () {
      toast(settings.simulation ? "Modo simulação ligado: clique em Conectar para gerar chat falso." : "Modo simulação desligado.", 4000);
    });
  });

  /* ---------------- Conexões ---------------- */
  function isActive(state) { return state && state !== "idle"; }
  function renderStatus(st) {
    var p = st.platform;
    if (!statuses[p]) return;
    statuses[p] = st;
    var pill = $("pill-" + p);
    pill.dataset.state = st.state;
    var short = { idle: "desconectado", connecting: "conectando…", reconnecting: "reconectando…", connected: "conectado", offline: "aguardando live", error: "erro" }[st.state] || st.state;
    if (st.simulated && st.state === "connected") short = "simulação";
    pill.querySelector(".ptxt").textContent = short;
    pill.title = st.message || "";
    var box = $("status-" + p);
    box.dataset.state = st.state;
    box.querySelector("span").textContent = st.message || short;
    var btn = document.querySelector('.btn-conn[data-platform="' + p + '"]');
    btn.textContent = isActive(st.state) ? "Desconectar" : "Conectar";
    btn.classList.toggle("on", isActive(st.state));
    renderConnWarn();
  }
  document.querySelectorAll(".btn-conn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var p = btn.dataset.platform;
      if (isActive(statuses[p].state)) { apiSafe("disconnect", { platform: p }); return; }
      var s = readForm();
      if (!s.simulation) {
        if (p === "tiktok" && !s.tiktokUser) { toast("Digite o @ do TikTok do streamer."); els.inTiktok.focus(); return; }
        if (p === "youtube" && !s.youtubeInput) { toast("Cole o link da live, o ID do vídeo ou o @ do canal do YouTube."); els.inYoutube.focus(); return; }
      }
      btn.disabled = true;
      saveNow()
        .then(function () { return apiSafe("connect", { platform: p }); })
        .catch(function () { /* já avisou */ })
        .then(function () { btn.disabled = false; });
    });
  });

  /* ---------------- Eventos do servidor ---------------- */
  var handlers = {
    status: renderStatus,
    settings: function (s) { if (!formDirty) fillForm(s); applySettings(s); },
    chat: pushFeed,
    padd: function (d) { addParticipantUI(d.p, d.fromChat); },
    prm: function (d) { removeParticipantUI(d.key); },
    pclear: function () { participants.clear(); order = []; renderCards(); updateCounts(false); },
    entries: function (d) { renderOpen(d.open); },
    draw: function (d) { playDraw(d); },
    wmsg: onWinnerMessage,
    wread: function (d) {
      winners.forEach(function (w) { if (!d.key || w.key === d.key) { w.unread = 0; refreshChip(w); } });
      updateUnreadTotals();
    }
  };
  function dispatch(list) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var h = handlers[list[i].t];
      if (h) { try { h(list[i].d); } catch (e) { console.error(e); } }
    }
  }

  var es = null, everConnected = false;
  // Eventos do servidor são aplicados no máximo uma vez por quadro (sem brigar com as animações)
  var pending = [], rafPending = false;
  function flushPending() { rafPending = false; var list = pending; pending = []; dispatch(list); }
  function connectEvents() {
    es = new EventSource("/api/events");
    es.onmessage = function (e) {
      try { pending.push.apply(pending, JSON.parse(e.data)); } catch (err) { console.error(err); return; }
      if (!rafPending) { rafPending = true; requestAnimationFrame(flushPending); }
    };
    es.onopen = function () {
      els.offline.classList.add("hidden");
      // ao reconectar, recarrega o estado inteiro (pode ter perdido eventos)
      if (everConnected) loadState(false);
      everConnected = true;
    };
    es.onerror = function () { els.offline.classList.remove("hidden"); };
  }

  function loadState(first) {
    return fetch("/api/state").then(function (r) { return r.json(); }).then(function (st) {
      fillForm(st.settings);
      applySettings(st.settings);
      Object.keys(st.statuses).forEach(function (p) { renderStatus(st.statuses[p]); });
      participants.clear(); order = [];
      st.participants.forEach(function (p) { participants.set(p.key, p); order.push(p.key); });
      renderCards();
      updateCounts(false);
      renderOpen(st.entriesOpen);
      els.chatFeed.innerHTML = ""; feedCount = 0;
      st.feed.forEach(pushFeed);
      if (st.draw && (first || !drawing)) restoreDraw(st.draw);
      els.appInfo.textContent = "Versão " + st.version + " · configurações em " + st.dataDir;
      if (first) {
        var last = ""; try { last = sessionStorage.getItem("mb-screen") || ""; } catch (e) { /* ok */ }
        if (last && last !== "screenDraw" && !(last === "screenResults" && !st.draw)) show(last);
      }
    }).catch(function () { els.offline.classList.remove("hidden"); });
  }

  /* ---------------- Chat ao vivo (lateral) ---------------- */
  var feedCount = 0, feedStick = true;
  els.chatFeed.addEventListener("scroll", function () { var f = els.chatFeed; feedStick = f.scrollHeight - f.scrollTop - f.clientHeight < 40; }, { passive: true });
  function pushFeed(m) {
    var li = document.createElement("li");
    if (m.kind) li.className = m.kind;
    li.appendChild(platformIcon(m.platform));
    var body = document.createElement("span");
    var b = document.createElement("b");
    b.textContent = displayName(m);
    var t = document.createElement("span");
    t.className = "t";
    t.textContent = m.text;
    body.appendChild(b); body.appendChild(t);
    li.appendChild(body);
    var f = els.chatFeed;
    var visible = els.entries.classList.contains("active") && f.clientHeight > 0;
    var atBottom = !visible || feedStick || f.scrollHeight - f.scrollTop - f.clientHeight < 40;
    f.appendChild(li);
    feedCount++;
    while (feedCount > FEED_LIMIT) { f.removeChild(f.firstChild); feedCount--; }
    feedStick = atBottom;
    if (atBottom && visible) f.scrollTop = f.scrollHeight;
  }

  /* ---------------- Participantes ---------------- */
  function addParticipantUI(p, fromChat) {
    if (participants.has(p.key)) return;
    participants.set(p.key, p);
    order.push(p.key);
    updateCounts(true);
    if (els.inSearch.value.trim()) { if (matchesSearch(p)) renderCards(); }
    else prependCard(p, true);
    if (fromChat) Sfx.join();
  }
  function removeParticipantUI(key) {
    if (!participants.delete(key)) return;
    var i = order.indexOf(key);
    if (i >= 0) order.splice(i, 1);
    var el = els.cards.querySelector('[data-key="' + CSS.escape(key) + '"]');
    if (el) el.remove();
    updateCounts(false);
    renderMoreNote();
    if (!participants.size) renderCards();
  }
  function updateCounts(bump) {
    var n = participants.size;
    els.entryCount.textContent = n;
    els.tabCount.textContent = n;
    if (bump) restartAnim(els.entryCount, "bump");
    els.cardsEmpty.classList.toggle("hidden", n > 0);
    refreshControls();
  }
  function matchesSearch(p) {
    var q = L.normalizeText(els.inSearch.value).replace(/^@/, "");
    if (!q) return true;
    return L.normalizeText(p.name).indexOf(q) !== -1 || L.normalizeText(p.handle).indexOf(q) !== -1;
  }
  function makeCard(p) {
    var c = document.createElement("div");
    c.className = "pcard" + (p.manual ? " manual" : "");
    c.dataset.key = p.key;
    c.appendChild(makeAvatar(p));
    var info = document.createElement("div");
    info.className = "pinfo";
    var n = document.createElement("span");
    n.className = "pname";
    n.textContent = displayName(p);
    n.title = displayName(p);
    var s = document.createElement("span");
    s.className = "psub";
    s.textContent = (p.manual ? "adicionado à mão · " : (!sameName(p) && p.handle ? handleText(p) + " · " : "")) + PLATFORM_NAME[p.platform] + " · " + L.fmtTime(p.joinedAt);
    info.appendChild(n); info.appendChild(s);
    c.appendChild(info);
    var rm = document.createElement("button");
    rm.type = "button";
    rm.className = "rm";
    rm.title = "Remover participante";
    rm.textContent = "×";
    rm.addEventListener("click", function () {
      apiSafe("participants/remove", { key: p.key }).then(function () { toast(displayName(p) + " removido."); });
    });
    c.appendChild(rm);
    c.addEventListener("animationend", function () { c.classList.remove("pop"); });
    return c;
  }
  function prependCard(p, animate) {
    var c = makeCard(p);
    if (animate) c.classList.add("pop");
    els.cards.insertBefore(c, els.cardsEmpty.nextSibling);
    var cards = els.cards.getElementsByClassName("pcard");
    while (cards.length > CARD_LIMIT) cards[cards.length - 1].remove();
    renderMoreNote();
  }
  function renderMoreNote() {
    var note = els.cards.querySelector(".cards-more");
    var shown = els.cards.getElementsByClassName("pcard").length;
    var total = els.inSearch.value.trim() ? order.filter(function (k) { return matchesSearch(participants.get(k)); }).length : participants.size;
    if (total > shown) {
      if (!note) { note = document.createElement("div"); note.className = "cards-more"; els.cards.appendChild(note); }
      note.textContent = "+ " + (total - shown) + " participantes (use a busca para encontrar alguém)";
    } else if (note) note.remove();
  }
  function renderCards() {
    Array.prototype.slice.call(els.cards.querySelectorAll(".pcard, .cards-more")).forEach(function (n) { n.remove(); });
    var frag = document.createDocumentFragment();
    var count = 0;
    for (var i = order.length - 1; i >= 0 && count < CARD_LIMIT; i--) {
      var p = participants.get(order[i]);
      if (!p || !matchesSearch(p)) continue;
      frag.appendChild(makeCard(p));
      count++;
    }
    els.cards.appendChild(frag);
    els.cardsEmpty.classList.toggle("hidden", participants.size > 0);
    renderMoreNote();
  }
  els.inSearch.addEventListener("input", renderCards);

  els.formManual.addEventListener("submit", function (e) {
    e.preventDefault();
    var name = els.inManualName.value.trim();
    if (!name) { els.inManualName.focus(); return; }
    apiSafe("participants/add", { name: name, platform: els.inManualPlatform.value }).then(function () {
      els.inManualName.value = "";
      toast(name + " adicionado.");
    });
  });

  els.btnClear.addEventListener("click", function () {
    if (!participants.size) return;
    if (!window.confirm("Apagar todos os " + participants.size + " participantes da lista?")) return;
    apiSafe("participants/clear").then(function () { toast("Lista limpa."); });
  });

  function renderOpen(open) {
    entriesOpen = !!open;
    els.btnToggleOpen.textContent = open ? "FECHAR INSCRIÇÕES" : "ABRIR INSCRIÇÕES";
    els.btnToggleOpen.classList.toggle("is-open", !!open);
    els.openState.textContent = open ? "INSCRIÇÕES ABERTAS" : "INSCRIÇÕES FECHADAS";
    els.openState.className = "open-state " + (open ? "open" : "closed");
    renderConnWarn();
  }
  els.btnToggleOpen.addEventListener("click", function () {
    var want = !entriesOpen;
    if (want && !keywordOk()) return;
    apiSafe("entries", { open: want }).then(function () {
      if (!want) return;
      var any = isActive(statuses.tiktok.state) || isActive(statuses.youtube.state);
      toast(any ? "Inscrições abertas! Quem digitar " + settings.keyword.trim() + " entra." : "Inscrições abertas, mas nenhuma plataforma está conectada (aba Configuração).", 4200);
    });
  });

  /* ---------------- Quantidade ---------------- */
  function clampQty() {
    var max = Math.max(1, participants.size);
    var v = parseInt(els.qty.value, 10);
    if (!isFinite(v) || v < 1) v = 1;
    if (v > max) v = max;
    els.qty.value = v;
    els.qty.max = max;
    return v;
  }
  function refreshControls() {
    if (document.activeElement !== els.qty) clampQty();
    els.btnDraw.disabled = participants.size === 0;
  }
  els.qty.addEventListener("change", function () { clampQty(); saveSoon(); });
  els.qty.addEventListener("blur", clampQty);
  els.qty.addEventListener("keydown", function (e) { if (e.key === "Enter") { clampQty(); requestDraw(false); } });
  els.minus.addEventListener("click", function () { els.qty.value = (parseInt(els.qty.value, 10) || 1) - 1; clampQty(); saveSoon(); });
  els.plus.addEventListener("click", function () { els.qty.value = (parseInt(els.qty.value, 10) || 0) + 1; clampQty(); saveSoon(); });

  /* ---------------- Sorteio ---------------- */
  // O servidor sorteia (crypto) e avisa todas as abas abertas pelo evento "draw".
  var drawPending = false;
  function requestDraw(again) {
    if (drawing || drawPending) return;
    if (!again && !participants.size) return;
    Sfx.unlock();
    drawPending = true;
    var body = { qty: again ? (parseInt(els.qty.value, 10) || 1) : clampQty(), again: !!again, removePrev: !!(again && els.chkRemovePrev.checked) };
    api("draw", body)
      .catch(function (e) {
        toast(e.message === "Não há participantes para sortear" ? "Não sobrou ninguém para sortear." : "Erro: " + e.message, 4000);
        if (again) show("screenEntries");
      })
      .then(function () { drawPending = false; });
  }
  els.btnDraw.addEventListener("click", function () { requestDraw(false); });

  function setWinners(d) {
    round = d.round;
    winners = d.winners.map(function (w) { return Object.assign({}, w, { messages: w.messages || [], unread: w.unread || 0 }); });
    winnersByKey = new Map();
    winners.forEach(function (w) { winnersByKey.set(w.key, w); });
    winnerFeed = (d.winnerFeed || []).slice();
    updateUnreadTotals();
  }

  function playDraw(d) {
    closeModals();
    setWinners(d);
    var pool = order.map(function (key) { return participants.get(key); }).filter(Boolean);
    if (!pool.length) pool = winners.slice();
    clearTimers();
    drawing = true;

    document.body.classList.add("drawing");
    els.draw.classList.remove("bursting", "diving", "shake");
    els.burst.classList.remove("go");
    els.reel.classList.remove("big");
    els.reel.classList.add("fast");
    show("screenDraw");

    [3, 2, 1].forEach(function (n, i) {
      later(function () {
        els.countdown.textContent = n;
        els.countdown.className = "countdown c-" + n;
        restartAnim(els.countdown, "pop");
        restartAnim(els.draw, "shake");
        Sfx.tick(n);
      }, i * 1000);
    });

    var t0 = performance.now();
    (function tick() {
      var el = performance.now() - t0;
      var p = pool[Math.floor(Math.random() * pool.length)];
      els.reelName.textContent = displayName(p);
      Sfx.reel();
      if (el > 3000) { els.reel.classList.add("big"); els.reel.classList.remove("fast"); }
      if (el < 4100) timers.push(setTimeout(tick, el < 3000 ? 55 : 55 + (el - 3000) * 0.25));
    })();
    later(function () { els.countdown.className = "countdown"; els.countdown.textContent = ""; }, 3000);

    later(function () { els.draw.classList.add("diving"); Sfx.whoosh(); }, 3300);
    later(function () {
      els.draw.classList.add("bursting");
      restartAnim(els.burst, "go");
      restartAnim(els.draw, "shake");
      Sfx.impact();
      fireConfetti(0.5);
    }, 4300);
    later(function () { showResults(true); }, 5800);
  }

  /** Depois de atualizar a página: mostra o último resultado sem animação */
  function restoreDraw(d) {
    setWinners(d);
    showResults(false);
  }

  /* ---------------- Resultado ---------------- */
  var measureCtx = document.createElement("canvas").getContext("2d");

  function layoutGrid() {
    var n = winners.length;
    if (!n) return;
    var g = els.grid;
    var W = g.clientWidth - 32, H = g.clientHeight - 32;   // padding 16px por lado (folga p/ pop e rotação)
    if (W <= 0 || H <= 0) return;
    var gap = n > 40 ? 8 : n > 12 ? 12 : 18;

    measureCtx.font = "900 100px Rubik, 'Segoe UI', sans-serif";
    var longest = 0;
    winners.forEach(function (w) {
      longest = Math.max(longest, measureCtx.measureText(displayName(w)).width, measureCtx.measureText(chipSub(w)).width * 0.6 * 0.8);
    });
    var ratio = Math.min(longest / 100, 14);  // nomes enormes viram reticências
    // número (1.6) + avatar (2) + badge de não lidas (~1.1) + gaps (.4×3) + paddings/bordas (~1)
    var chipW = Math.max(ratio, 4) + 6.9;
    var chipH = 3.35;                         // nome + @handle + prévia da mensagem + paddings

    var best = { fs: 0, cols: 1 };
    for (var cols = 1; cols <= n; cols++) {
      var rows = Math.ceil(n / cols);
      var cellW = (W - gap * (cols - 1)) / cols;
      var cellH = (H - gap * (rows - 1)) / rows;
      var fs = Math.min(cellW / chipW, cellH / chipH);
      if (fs > best.fs) best = { fs: fs, cols: cols };
    }
    // Poucos ganhadores: destaque, mas sem tomar a tela (nome ~64px em 1080p, menor em telas baixas)
    var maxFs = n === 1 ? Math.min(64, Math.floor(H * 0.085)) : n <= 4 ? Math.min(52, Math.floor(H * 0.07)) : 54;
    var minFs = 12;
    var fsFinal = Math.max(minFs, Math.min(maxFs, Math.floor(best.fs)));
    var cols2 = best.cols;
    if (best.fs < minFs) cols2 = Math.max(1, Math.floor((W + gap) / (minFs * chipW + gap)));
    g.classList.toggle("scroll", best.fs < minFs);
    g.classList.toggle("single", n === 1);
    g.classList.toggle("few", n > 1 && n <= 4);
    g.style.fontSize = fsFinal + "px";
    g.style.gap = gap + "px";
    var colW = Math.max(0, Math.min((W - gap * (cols2 - 1)) / cols2, fsFinal * chipW * 1.15, n <= 4 ? 1100 : Infinity));
    // minmax(0, …): a coluna nunca cresce por causa do conteúdo (nome longo vira reticências)
    g.style.gridTemplateColumns = "repeat(" + cols2 + ", minmax(0, " + Math.floor(colW) + "px))";
  }

  function chipSub(w) {
    var parts = [];
    if (w.handle && !sameName(w)) parts.push(handleText(w));
    parts.push(PLATFORM_NAME[w.platform] + (w.manual ? " (manual)" : ""));
    return parts.join(" · ");
  }

  function buildGrid(extraClass) {
    els.grid.innerHTML = "";
    var frag = document.createDocumentFragment();
    winners.forEach(function (w, i) {
      var chip = document.createElement("div");
      chip.className = "chip" + (extraClass ? " " + extraClass : "");
      chip.dataset.key = w.key;
      chip.tabIndex = 0;
      chip.addEventListener("animationend", function (e) { if (e.target === chip) chip.classList.add("done"); });
      chip.addEventListener("click", function () { openWinner(i); });
      chip.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openWinner(i); } });
      var num = document.createElement("span");
      num.className = "num";
      var ns = document.createElement("span");
      ns.textContent = i + 1;
      num.appendChild(ns);
      var info = document.createElement("span");
      info.className = "info";
      var name = document.createElement("span");
      name.className = "name";
      name.textContent = displayName(w);
      name.title = displayName(w);
      var sub = document.createElement("span");
      sub.className = "sub";
      sub.textContent = chipSub(w);
      var last = document.createElement("span");
      last.className = "last";
      last.textContent = w.manual ? "adicionado à mão" : "aguardando resposta…";
      info.appendChild(name); info.appendChild(sub); info.appendChild(last);
      var unread = document.createElement("span");
      unread.className = "unread";
      unread.textContent = "0";
      unread.addEventListener("animationend", function () { unread.classList.remove("bump"); });
      chip.appendChild(num); chip.appendChild(makeAvatar(w)); chip.appendChild(info); chip.appendChild(unread);
      w.chip = chip;
      frag.appendChild(chip);
      refreshChip(w);
    });
    els.grid.appendChild(frag);
  }

  function refreshChip(w, bump) {
    if (!w.chip) return;
    var last = w.chip.querySelector(".last");
    var lm = w.messages[w.messages.length - 1];
    if (lm) { last.textContent = "💬 " + lm.text; last.title = lm.text; last.classList.add("has"); }
    var un = w.chip.querySelector(".unread");
    un.textContent = w.unread > 99 ? "99+" : String(w.unread);
    un.classList.toggle("on", w.unread > 0);
    w.chip.classList.toggle("has-new", w.unread > 0);
    if (bump && w.unread > 0) restartAnim(un, "bump");
  }

  function showResults(animate) {
    clearTimers();
    drawing = false;
    document.body.classList.remove("drawing");
    els.draw.classList.remove("bursting", "diving", "shake");
    els.burst.classList.remove("go");
    els.resCount.textContent = (winners.length === 1 ? "1 ganhador" : winners.length + " ganhadores") + (round > 1 ? " · rodada " + round : "");
    els.tabResults.disabled = false;
    revealDone = false;
    revealIdx = 0;
    // Mede o grid ainda vazio e só depois insere os chips: evita um layout forçado de 50 chips
    els.grid.innerHTML = "";
    if (!animate) {
      revealDone = true;
      els.btnSkip.classList.add("hidden");
      [els.btnFeed, els.btnExport, els.againBox, els.btnBackEntries].forEach(function (b) { b.classList.remove("hidden"); });
      if (current() === "screenResults" || current() === "screenDraw") show("screenResults");
      layoutGrid();
      buildGrid("instant done");
      revealIdx = winners.length;
      return;
    }
    [els.btnFeed, els.btnExport, els.againBox, els.btnBackEntries].forEach(function (b) { b.classList.add("hidden"); });
    els.btnSkip.classList.remove("hidden");
    show("screenResults");

    var go = function () {
      layoutGrid();
      buildGrid("");
      var n = winners.length;
      var step = Math.max(40, Math.min(200, 9000 / n));
      if (n === 1) step = 0;
      var chips = els.grid.children;
      (function next() {
        if (revealIdx >= chips.length) { finishReveal(); return; }
        chips[revealIdx].classList.add("show");
        Sfx.pop();
        revealIdx++;
        timers.push(setTimeout(next, step));
      })();
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(go, go); else go();
  }

  function finishReveal() {
    if (revealDone) return;
    revealDone = true;
    clearTimers();
    var chips = els.grid.children;
    for (var i = revealIdx; i < chips.length; i++) chips[i].classList.add("instant");
    // garantia: se algum animationend não disparar (aba em segundo plano), tira o transform mesmo assim
    setTimeout(function () { for (var j = 0; j < chips.length; j++) chips[j].classList.add("done"); }, 800);
    revealIdx = chips.length;
    els.btnSkip.classList.add("hidden");
    [els.btnFeed, els.btnExport, els.againBox, els.btnBackEntries].forEach(function (b) { b.classList.remove("hidden"); });
    setTimeout(function () { fireConfetti(1); Sfx.cheer(); }, 350);
  }
  els.btnSkip.addEventListener("click", finishReveal);
  els.btnBackEntries.addEventListener("click", function () { show("screenEntries"); });
  els.btnAgain.addEventListener("click", function () { requestDraw(true); });

  /* ---------------- Mensagens dos ganhadores ---------------- */
  var readT = {};
  function markRead(key) {
    clearTimeout(readT[key || "*"]);
    readT[key || "*"] = setTimeout(function () { api("winners/read", { key: key || null }).catch(function () { /* ok */ }); }, 250);
  }
  function onWinnerMessage(d) {
    var w = winnersByKey.get(d.key);
    if (!w) return;
    w.messages.push(d.msg);
    w.unread = d.unread;
    winnerFeed.push({ key: w.key, ts: d.msg.ts, text: d.msg.text });
    var idx = winners.indexOf(w);
    var viewing = openWinnerIdx === idx && !els.winnerModal.classList.contains("hidden");
    if (viewing) { appendConv(d.msg, true); w.unread = 0; markRead(w.key); }
    if (feedOpen) { appendFeed({ key: w.key, ts: d.msg.ts, text: d.msg.text }, true); w.unread = 0; markRead(w.key); }
    refreshChip(w, true);
    updateUnreadTotals();
    Sfx.ping();
  }
  function totalUnread() { return winners.reduce(function (s, w) { return s + w.unread; }, 0); }
  function updateUnreadTotals() {
    var n = totalUnread();
    [els.tabUnread, els.feedUnread].forEach(function (b) { b.textContent = n > 99 ? "99+" : n; b.classList.toggle("hidden", n === 0); });
  }

  function openWinner(i) {
    if (i < 0 || i >= winners.length) return;
    feedOpen = false;
    els.feedModal.classList.add("hidden");
    openWinnerIdx = i;
    var w = winners[i];
    if (w.unread) { w.unread = 0; markRead(w.key); }
    refreshChip(w);
    updateUnreadTotals();
    fillAvatar(els.wmAva, w);
    els.wmName.textContent = displayName(w);
    els.wmSub.textContent = "";
    els.wmSub.appendChild(platformIcon(w.platform));
    var subTxt = document.createElement("span");
    var bits = [];
    if (w.handle && !sameName(w)) bits.push(handleText(w));
    bits.push(PLATFORM_NAME[w.platform]);
    bits.push("inscrito às " + L.fmtTime(w.joinedAt));
    if (!w.manual) bits.push("ID " + w.userId);
    subTxt.textContent = bits.join(" · ");
    els.wmSub.appendChild(subTxt);
    els.wmPos.textContent = "Ganhador " + (i + 1) + " de " + winners.length;
    els.wmPrev.disabled = i === 0;
    els.wmNext.disabled = i === winners.length - 1;
    els.wmList.innerHTML = "";
    if (w.entryText) {
      var ctx = document.createElement("li");
      ctx.className = "ctx";
      var t0 = document.createElement("span"); t0.className = "time"; t0.textContent = L.fmtTime(w.joinedAt);
      var b0 = document.createElement("span"); b0.className = "bubble"; b0.textContent = "Inscrição: " + w.entryText;
      ctx.appendChild(t0); ctx.appendChild(b0);
      els.wmList.appendChild(ctx);
    }
    if (!w.messages.length) {
      var empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = w.manual ? "Participante adicionado à mão: não dá para acompanhar o chat dele." : "Nenhuma mensagem desde o sorteio. As próximas aparecem aqui na hora.";
      els.wmList.appendChild(empty);
    }
    w.messages.forEach(function (m) { appendConv(m, false); });
    els.winnerModal.classList.remove("hidden");
    els.wmList.scrollTop = els.wmList.scrollHeight;
  }
  function appendConv(m, fresh) {
    var empty = els.wmList.querySelector(".empty");
    if (empty) empty.remove();
    var li = document.createElement("li");
    if (fresh) li.className = "fresh";
    var t = document.createElement("span"); t.className = "time"; t.textContent = L.fmtTime(m.ts);
    var b = document.createElement("span"); b.className = "bubble"; b.textContent = m.text;
    li.appendChild(t); li.appendChild(b);
    var atBottom = els.wmList.scrollHeight - els.wmList.scrollTop - els.wmList.clientHeight < 80;
    els.wmList.appendChild(li);
    if (atBottom || fresh) els.wmList.scrollTop = els.wmList.scrollHeight;
  }
  els.wmPrev.addEventListener("click", function () { openWinner(openWinnerIdx - 1); });
  els.wmNext.addEventListener("click", function () { openWinner(openWinnerIdx + 1); });

  function openFeed() {
    els.winnerModal.classList.add("hidden");
    openWinnerIdx = -1;
    feedOpen = true;
    if (totalUnread()) { winners.forEach(function (w) { w.unread = 0; refreshChip(w); }); markRead(null); }
    updateUnreadTotals();
    els.feedList.innerHTML = "";
    if (!winnerFeed.length) {
      var e = document.createElement("li");
      e.className = "empty";
      e.textContent = "Nenhum ganhador falou no chat ainda. As mensagens aparecem aqui em tempo real.";
      els.feedList.appendChild(e);
    }
    winnerFeed.forEach(function (it) { appendFeed(it, false); });
    els.feedModal.classList.remove("hidden");
    els.feedList.scrollTop = els.feedList.scrollHeight;
  }
  function appendFeed(it, fresh) {
    var w = winnersByKey.get(it.key);
    if (!w) return;
    var empty = els.feedList.querySelector(".empty");
    if (empty) empty.remove();
    var li = document.createElement("li");
    if (fresh) li.className = "fresh";
    var t = document.createElement("span"); t.className = "time"; t.textContent = L.fmtTime(it.ts);
    var who = document.createElement("span"); who.className = "who";
    who.appendChild(makeAvatar(w));
    var wn = document.createElement("span"); wn.className = "wname"; wn.textContent = "#" + (winners.indexOf(w) + 1) + " " + displayName(w);
    who.appendChild(wn);
    var b = document.createElement("span"); b.className = "bubble"; b.textContent = it.text;
    li.appendChild(t); li.appendChild(who); li.appendChild(b);
    li.addEventListener("click", function () { openWinner(winners.indexOf(w)); });
    var atBottom = els.feedList.scrollHeight - els.feedList.scrollTop - els.feedList.clientHeight < 80;
    els.feedList.appendChild(li);
    if (atBottom || fresh) els.feedList.scrollTop = els.feedList.scrollHeight;
  }
  els.btnFeed.addEventListener("click", openFeed);

  function closeModals() {
    els.winnerModal.classList.add("hidden");
    els.feedModal.classList.add("hidden");
    openWinnerIdx = -1;
    feedOpen = false;
  }
  document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", closeModals); });
  [els.winnerModal, els.feedModal].forEach(function (m) {
    m.addEventListener("click", function (e) { if (e.target === m) closeModals(); });
  });

  /* ---------------- Exportar ---------------- */
  els.btnExport.addEventListener("click", function () {
    if (!winners.length) return;
    var a = document.createElement("a");
    a.href = "/api/export.csv?t=" + Date.now();
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast("Baixando a planilha dos ganhadores (pasta Downloads).", 4000);
  });

  /* ---------------- Confete ---------------- */
  // Confete desenhado num Worker (OffscreenCanvas): não disputa o thread principal com as animações
  var confettiFire = null;
  function getConfetti() {
    if (confettiFire) return confettiFire;
    if (typeof window.confetti !== "function") return null;
    try {
      var cv = document.createElement("canvas");
      cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:80";
      document.body.appendChild(cv);
      confettiFire = window.confetti.create(cv, { resize: true, useWorker: true });
    } catch (e) { confettiFire = window.confetti; }
    return confettiFire;
  }
  var COLORS = ["#ffd400", "#ff7a00", "#ff3ea5", "#e8202a", "#ffffff", "#111111"];
  function fireConfetti(power) {
    var fire = getConfetti();
    if (fire) {
      var end = Date.now() + 1800 * power;
      fire({ particleCount: Math.round(160 * power), spread: 100, startVelocity: 55, origin: { y: 0.6 }, colors: COLORS, zIndex: 80 });
      (function frame() {
        fire({ particleCount: 5, angle: 60, spread: 60, origin: { x: 0, y: 0.75 }, colors: COLORS, zIndex: 80 });
        fire({ particleCount: 5, angle: 120, spread: 60, origin: { x: 1, y: 0.75 }, colors: COLORS, zIndex: 80 });
        if (Date.now() < end) requestAnimationFrame(frame);
      })();
      return;
    }
    var count = Math.round(120 * power);
    for (var i = 0; i < count; i++) {
      var p = document.createElement("div");
      p.className = "confetti-piece";
      p.style.left = Math.random() * 100 + "vw";
      p.style.background = COLORS[i % COLORS.length];
      p.style.setProperty("--x", (Math.random() * 30 - 15) + "vw");
      p.style.setProperty("--rot", (Math.random() * 1440 - 720) + "deg");
      p.style.animationDuration = (2.2 + Math.random() * 2) + "s";
      p.style.animationDelay = Math.random() * 0.6 + "s";
      document.body.appendChild(p);
      setTimeout(p.remove.bind(p), 5000);
    }
  }


  /* ---------------- Tela cheia e mudo ---------------- */
  var root = document.documentElement;
  var fsSupported = !!(root.requestFullscreen || root.webkitRequestFullscreen);
  if (!fsSupported) els.btnFs.classList.add("hidden");
  function toggleFullscreen() {
    var cur = document.fullscreenElement || document.webkitFullscreenElement;
    if (cur) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
  }
  els.btnFs.addEventListener("click", toggleFullscreen);

  var ICON_ON = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  function renderMute() {
    var m = Sfx.isMuted();
    els.btnMute.innerHTML = m ? ICON_OFF : ICON_ON;
    els.btnMute.setAttribute("aria-pressed", m ? "true" : "false");
    els.btnMute.title = m ? "Som desligado (M)" : "Som ligado (M)";
  }
  function toggleMute() { Sfx.setMuted(!Sfx.isMuted()); Sfx.unlock(); renderMute(); }
  els.btnMute.addEventListener("click", toggleMute);
  renderMute();

  document.addEventListener("keydown", function (e) {
    var tag = (e.target && e.target.tagName) || "";
    if (e.key === "Escape") { closeModals(); return; }
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === "f" || e.key === "F") && fsSupported) toggleFullscreen();
    if (e.key === "m" || e.key === "M") toggleMute();
    if (!els.winnerModal.classList.contains("hidden")) {
      if (e.key === "ArrowLeft") openWinner(openWinnerIdx - 1);
      if (e.key === "ArrowRight") openWinner(openWinnerIdx + 1);
    }
  });

  var resizeT;
  function onResize() {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { if (els.results.classList.contains("active")) layoutGrid(); }, 80);
  }
  window.addEventListener("resize", onResize);
  document.addEventListener("fullscreenchange", onResize);

  /* ---------------- Inicialização ---------------- */
  renderOpen(false);
  renderCards();
  updateCounts(false);
  loadState(true).then(connectEvents);
  // prepara o confete (worker + canvas) com folga, para não travar o primeiro "MANDA BUSCA!"
  setTimeout(function () { getConfetti(); }, 1500);

  // ganchos para testes automatizados (só leitura)
  window.__mb = {
    state: function () {
      return {
        participants: participants.size, open: entriesOpen, round: round, drawing: drawing, screen: current(),
        winners: winners.map(function (w) { return { key: w.key, name: w.name, handle: w.handle, platform: w.platform, messages: w.messages.length, unread: w.unread }; }),
        statuses: statuses
      };
    }
  };
})();
