(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var API = window.SERVIZIO_PRENOTAZIONI;
  var GG = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
  var GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
  var MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  var salone, agenda = null, erroreAgenda = "";
  var scelta = { servizio: null, giorno: null, inizio: null };
  var settimane = [], settimana = 0;

  /* ---------- Piccole utilità ---------- */
  function el(tag, attr, testo) {
    var n = document.createElement(tag);
    Object.keys(attr || {}).forEach(function (k) { n.setAttribute(k, attr[k]); });
    if (testo != null) n.textContent = testo;
    return n;
  }
  function hm(t) { var p = t.split(":"); return p[0] * 60 + +p[1]; }
  function ora(m) { return Math.floor(m / 60) + ":" + ("0" + m % 60).slice(-2); }
  function dow(g) { return new Date(g + "T12:00:00Z").getUTCDay(); }
  function data(g) { return +g.slice(8) + " " + MESI[g.slice(5, 7) - 1]; }
  function dataLunga(g) { return GIORNI[dow(g)] + " " + data(g); }
  function lunedi(g) {
    var d = new Date(g + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
    return d.toISOString().slice(0, 10);
  }
  function maiuscola(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  function chiama(parametri, corpo) {
    if (!API) return Promise.reject(new Error("Le prenotazioni online non sono ancora attive."));
    var url = API + (parametri ? "?" + new URLSearchParams(parametri) : "");
    // text/plain evita la richiesta preliminare, che Apps Script non gestisce
    var opz = corpo ? { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) } : {};
    return fetch(url, opz).then(function (r) { return r.json(); }, function () {
      throw new Error("Connessione non riuscita. Controlla la rete e riprova.");
    }).then(function (r) {
      if (!r.ok) { var e = new Error(r.errore); e.campo = r.campo; throw e; }
      return r;
    }, function (e) {
      throw e instanceof SyntaxError ? new Error("Il servizio non risponde. Riprova tra poco.") : e;
    });
  }

  /* ---------- Orari liberi ---------- */
  function occupato(g, da, a) {
    return agenda[g].some(function (i) { return i[0] < a && i[1] > da; });
  }
  function siPuo(g, inizio) {
    var fine = inizio + scelta.servizio.minuti;
    return salone.orari.some(function (f) { return inizio >= hm(f[0]) && fine <= hm(f[1]); }) && !occupato(g, inizio, fine);
  }
  function quantiLiberi(g) {
    var n = 0;
    salone.orari.forEach(function (f) { for (var m = hm(f[0]); m < hm(f[1]); m += salone.passoMinuti) if (siPuo(g, m)) n++; });
    return n;
  }

  function caricaAgenda() {
    return chiama({ azione: "disponibilita" }).then(function (r) {
      agenda = r.giorni; erroreAgenda = "";
      settimane = [];
      Object.keys(agenda).sort().forEach(function (g) {
        var l = lunedi(g), u = settimane[settimane.length - 1];
        if (u && u.lunedi === l) u.giorni.push(g); else settimane.push({ lunedi: l, giorni: [g] });
      });
      disegnaPettine();
    }, function (e) { agenda = null; erroreAgenda = e.message; }).then(disegnaAgenda);
  }

  /* ---------- Il pettine in apertura ---------- */
  function disegnaPettine() {
    var da = hm(salone.orari[0][0]), a = hm(salone.orari[salone.orari.length - 1][1]);
    var passo = 10, n = (a - da) / passo, denti = $("denti"), ore = $("ore"), g = null, liberi = 0;
    if (!denti.children.length) {
      ore.style.gridTemplateColumns = "repeat(" + (a - da) / 60 + ",1fr)";
      denti.style.gridTemplateColumns = "repeat(" + n + ",1fr)";
      for (var h = da; h < a; h += 60) ore.appendChild(el("span", {}, h / 60));
      for (var i = 0; i < n; i++) denti.appendChild(el("i"));
    }
    var aperto = function (m) { return salone.orari.some(function (f) { return m >= hm(f[0]) && m < hm(f[1]); }); };
    if (agenda) g = Object.keys(agenda).sort().filter(function (x) {
      for (var m = da; m < a; m += passo) if (aperto(m) && !occupato(x, m, m + passo)) return true;
      return false;
    })[0];
    Array.prototype.forEach.call(denti.children, function (d, i) {
      var m = da + i * passo, preso = g && occupato(g, m, m + passo);
      d.className = !aperto(m) ? "pausa" : preso ? "preso" : "";
      if (g && aperto(m) && !preso) liberi += passo;
    });
    if (g) {
      var hh = Math.floor(liberi / 60), mm = liberi % 60;
      var t = [hh && hh + (hh === 1 ? " ora" : " ore"), mm && mm + " minuti"].filter(Boolean).join(" e ");
      $("pettine-testo").textContent = maiuscola(dataLunga(g)) + ": " + t + " ancora liberi. Dove manca un dente, siamo già occupati.";
    }
  }

  /* ---------- Passo 1 ---------- */
  function disegnaListino() {
    var gruppi = {};
    salone.servizi.forEach(function (s) {
      var f = gruppi[s.gruppo];
      if (!f) { f = gruppi[s.gruppo] = el("fieldset"); f.appendChild(el("legend", {}, s.gruppo)); $("listino").appendChild(f); }
      var l = el("label", { "class": "voce" }), r = el("input", { type: "radio", name: "servizio", value: s.id });
      r.addEventListener("change", function () {
        scelta.servizio = s;
        if (agenda && scelta.giorno && scelta.inizio != null && !siPuo(scelta.giorno, scelta.inizio)) scelta.inizio = null;
        disegnaAgenda();
      });
      l.append(r, el("span", {}, s.nome), el("span", { "class": "durata" }, durata(s.minuti)), el("span", { "class": "prezzo" }, s.prezzo + " €"));
      f.appendChild(l);
    });
  }
  function durata(m) { return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + m % 60 : ""); }

  /* ---------- Passo 2 ---------- */
  function disegnaAgenda() {
    var nota = $("ora-nota");
    $("agenda").hidden = !(agenda && scelta.servizio);
    nota.hidden = !$("agenda").hidden;
    nota.textContent = erroreAgenda || (scelta.servizio ? "Carico gli orari liberi…" : "Scegli prima un servizio: ti mostriamo gli orari in cui ci sta.");
    if (erroreAgenda && API) {
      var b = el("button", { type: "button", "class": "bottone" }, "Riprova");
      b.addEventListener("click", function () { erroreAgenda = ""; disegnaAgenda(); caricaAgenda(); });
      nota.append(el("br"), b);
    }
    if (!$("agenda").hidden) {
      if (!scelta.giorno || !agenda[scelta.giorno]) {
        scelta.giorno = Object.keys(agenda).sort().filter(quantiLiberi)[0] || null;
        scelta.inizio = null;
        settimana = Math.max(0, settimane.findIndex(function (s) { return s.giorni.indexOf(scelta.giorno) >= 0; }));
      }
      disegnaSettimana(); disegnaTabella();
    }
    disegnaRiepilogo();
  }

  function disegnaSettimana() {
    var s = settimane[settimana], box = $("giorni"), primo = s.giorni[0], ultimo = s.giorni[s.giorni.length - 1];
    $("settimana-nome").textContent = primo === ultimo ? data(primo) :
      (primo.slice(0, 7) === ultimo.slice(0, 7) ? +primo.slice(8) : data(primo)) + " – " + data(ultimo);
    $("prima").disabled = settimana === 0;
    $("dopo").disabled = settimana === settimane.length - 1;
    box.textContent = "";
    box.style.setProperty("--n", salone.giorniApertura.length);
    s.giorni.forEach(function (g) {
      var n = quantiLiberi(g);
      var b = el("button", { type: "button", "aria-pressed": g === scelta.giorno, "aria-label": dataLunga(g) + (n ? ", " + n + " orari liberi" : ", completo") });
      b.style.gridColumn = salone.giorniApertura.indexOf(dow(g)) + 1;
      b.disabled = !n;
      b.append(el("span", {}, GG[dow(g)]), el("b", {}, +g.slice(8)), el("small", {}, n ? n + (n === 1 ? " orario" : " orari") : "pieno"));
      b.addEventListener("click", function () {
        scelta.giorno = g; scelta.inizio = null;
        disegnaSettimana(); disegnaTabella(); disegnaRiepilogo();
        box.querySelector("[aria-pressed=true]").focus();
      });
      box.appendChild(b);
    });
  }

  function disegnaTabella() {
    var t = $("tabella"), g = scelta.giorno;
    t.textContent = "";
    if (!g) { t.appendChild(el("p", {}, "Nelle prossime settimane non c'è posto per questo servizio. Prova con un servizio più breve.")); return; }
    t.setAttribute("aria-label", "Ora di inizio, " + dataLunga(g));
    salone.orari.forEach(function (f, i) {
      if (i) t.appendChild(el("p", { "class": "pausa-riga" }, "Pausa dalle " + ora(hm(salone.orari[i - 1][1])) + " alle " + ora(hm(f[0]))));
      for (var h = Math.floor(hm(f[0]) / 60); h * 60 < hm(f[1]); h++) {
        var riga = el("div", { "class": "riga" });
        riga.appendChild(el("b", { "aria-hidden": "true" }, h));
        for (var m = h * 60; m < h * 60 + 60; m += salone.passoMinuti) {
          if (m >= hm(f[0]) && m < hm(f[1])) riga.appendChild(cella(g, m));
        }
        t.appendChild(riga);
      }
    });
  }
  function cella(g, m) {
    var ok = siPuo(g, m);
    var b = el("button", { type: "button", "aria-pressed": m === scelta.inizio, "aria-label": ora(m) + (ok ? "" : ", non disponibile") }, ":" + ("0" + m % 60).slice(-2));
    b.style.gridColumn = 2 + (m % 60) / salone.passoMinuti;
    b.disabled = !ok;
    b.addEventListener("click", function () {
      scelta.inizio = m;
      Array.prototype.forEach.call($("tabella").querySelectorAll("[aria-pressed=true]"), function (x) { x.setAttribute("aria-pressed", "false"); });
      b.setAttribute("aria-pressed", "true");
      disegnaRiepilogo();
    });
    return b;
  }

  /* ---------- Passo 3 ---------- */
  function disegnaRiepilogo() {
    var s = scelta.servizio, pronto = s && scelta.giorno && scelta.inizio != null;
    $("riepilogo").textContent = pronto ? s.nome + ", " + dataLunga(scelta.giorno) + " dalle " + ora(scelta.inizio) + " alle " + ora(scelta.inizio + s.minuti) + ". " + s.prezzo + " €" : "";
  }
  function mostraErrore(e) {
    $("errore").textContent = e.message;
    var campo = e.campo && $("modulo").elements[e.campo];
    if (campo && campo.focus) { campo.setAttribute("aria-invalid", "true"); campo.focus(); }
  }
  function invia(ev) {
    ev.preventDefault();
    var f = $("modulo").elements, bottone = $("conferma");
    ["nome", "email", "telefono"].forEach(function (n) { f[n].removeAttribute("aria-invalid"); });
    $("errore").textContent = "";
    if (!scelta.servizio) return vaiA("passo-servizio", "Scegli un servizio.");
    if (!scelta.giorno || scelta.inizio == null) return vaiA("passo-ora", "Scegli il giorno e l'ora.");
    if (f.nome.value.trim().length < 2) return mostraErrore({ campo: "nome", message: "Scrivi nome e cognome." });
    if (!f.email.value.trim() || !f.email.checkValidity()) return mostraErrore({ campo: "email", message: "Controlla l'indirizzo email." });
    bottone.disabled = true; bottone.textContent = "Confermo…";
    chiama(null, {
      azione: "prenota", servizio: scelta.servizio.id, giorno: scelta.giorno, inizio: scelta.inizio,
      nome: f.nome.value, email: f.email.value.trim(), telefono: f.telefono.value, note: f.note.value, sitoWeb: f.sitoWeb.value
    }).then(function (r) { prenotato(r, f.email.value.trim()); }, function (e) {
      if (e.campo === "orario") { scelta.inizio = null; caricaAgenda(); vaiA("passo-ora", e.message); }
      else mostraErrore(e);
    }).then(function () { bottone.disabled = false; bottone.textContent = "Conferma la prenotazione"; });
  }
  function vaiA(id, messaggio) {
    $("errore").textContent = messaggio;
    $(id).scrollIntoView();
  }
  function scheda(r) {
    var d = el("dl", { "class": "scheda" });
    [["Giorno", maiuscola(r.giornoTesto)], ["Ora", r.ora + " – " + r.oraFine], ["Servizio", r.servizio], ["Prezzo", r.prezzo + " €"]].forEach(function (x) {
      d.append(el("dt", {}, x[0]), el("dd", {}, x[1]));
    });
    return d;
  }
  function prenotato(r, email) {
    var box = $("fatto"), azioni = el("div", { "class": "azioni" });
    box.textContent = "";
    var altra = el("a", { "class": "bottone", href: "./" }, "Prenota un altro appuntamento");
    azioni.append(altra, el("a", { href: "?annulla=" + encodeURIComponent(r.codice) }, "Annulla l'appuntamento"));
    box.append(el("h2", {}, "Ci vediamo " + r.giornoTesto), scheda(r),
      el("p", {}, r.emailInviata ? "Abbiamo mandato la conferma a " + email + ". Prima dell'appuntamento riceverai anche un promemoria." :
        "L'appuntamento è confermato, ma non siamo riusciti a mandarti l'email. Segnati giorno e ora."), azioni);
    $("prenota").hidden = true; box.hidden = false; box.focus(); box.scrollIntoView();
  }

  /* ---------- Annullare dal link nell'email ---------- */
  function paginaAnnulla(codice) {
    var box = $("annulla");
    document.querySelector(".apertura").hidden = true; $("prenota").hidden = true; box.hidden = false;
    var mostra = function (titolo) {
      box.textContent = "";
      box.append.apply(box, [el("h2", {}, titolo)].concat([].slice.call(arguments, 1)));
    };
    var torna = function () { var d = el("div", { "class": "azioni" }); d.appendChild(el("a", { "class": "bottone", href: "./" }, "Prenota un nuovo appuntamento")); return d; };
    mostra("Il tuo appuntamento", el("p", {}, "Lo cerco in agenda…"));
    chiama({ azione: "dettaglio", codice: codice }).then(function (r) {
      var b = el("button", { type: "button", "class": "bottone" }, "Annulla l'appuntamento"), err = el("p", { "class": "errore", role: "alert" });
      var az = el("div", { "class": "azioni" });
      az.append(b, el("a", { href: "./" }, "Lascia tutto com'è"));
      mostra("Vuoi annullare?", scheda(r), err, az);
      b.addEventListener("click", function () {
        b.disabled = true; b.textContent = "Annullo…"; err.textContent = "";
        chiama(null, { azione: "annulla", codice: codice }).then(function () {
          mostra("Appuntamento annullato", el("p", {}, "L'orario è di nuovo libero per altri clienti."), torna()); box.focus();
        }, function (e) { err.textContent = e.message; b.disabled = false; b.textContent = "Annulla l'appuntamento"; });
      });
    }, function (e) { mostra("Il tuo appuntamento", el("p", {}, e.message), torna()); });
  }

  /* ---------- Avvio ---------- */
  function riempiPagina() {
    document.querySelector("[data-nome]").textContent = salone.nome;
    document.title = salone.nome + ", parrucchiere: prenota online";
    var testo = salone.orari.map(function (f) { return ora(hm(f[0])) + "–" + ora(hm(f[1])); });
    [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
      var dd = el("dd");
      (salone.giorniApertura.indexOf(d) >= 0 ? testo : ["Chiuso"]).forEach(function (t, i) { dd.append(i ? " e " : "", el("span", {}, t)); });
      $("orari-lista").append(el("dt", {}, maiuscola(GIORNI[d])), dd);
    });
    if (salone.indirizzo) $("contatti").append(el("a", { href: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(salone.indirizzo) }, salone.indirizzo), el("br"));
    if (salone.telefono) $("contatti").append(el("a", { href: "tel:" + salone.telefono.replace(/[^\d+]/g, "") }, salone.telefono));
  }

  fetch("dati/salone.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (s) {
    salone = s;
    riempiPagina();
    var codice = new URLSearchParams(location.search).get("annulla");
    if (codice) return paginaAnnulla(codice);
    disegnaListino(); disegnaPettine(); disegnaAgenda();
    $("prima").addEventListener("click", function () { settimana--; disegnaSettimana(); });
    $("dopo").addEventListener("click", function () { settimana++; disegnaSettimana(); });
    $("modulo").addEventListener("submit", invia);
    $("modulo").addEventListener("input", function (e) { e.target.removeAttribute("aria-invalid"); $("errore").textContent = ""; });
    caricaAgenda();
  });
})();
