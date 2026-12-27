/**
 * Prenotazioni del salone: legge e scrive il Google Calendar dell'account
 * in cui è installato e manda le email ai clienti.
 * Orari, servizi e prezzi arrivano da dati/salone.json del sito.
 */
const URL_DATI = "https://francescolopresti.github.io/parrucchiere/dati/salone.json";
const FUSO = "Europe/Rome";
const MAX_PER_EMAIL = 3;    // appuntamenti futuri per lo stesso indirizzo
const MAX_AL_GIORNO = 60;   // prenotazioni online accettate in 24 ore

/* ---------- Ingressi ---------- */

function doGet(e) {
  return rispondi_(function () {
    const p = (e && e.parameter) || {};
    if (p.azione === "disponibilita") return disponibilita_();
    if (p.azione === "dettaglio") return riepilogo_(trovaPrenotazione_(p.codice));
    return { servizio: "Prenotazioni" };
  });
}

function doPost(e) {
  return rispondi_(function () {
    const d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (d.azione === "prenota") return prenota_(d);
    if (d.azione === "annulla") return annulla_(d.codice);
    throw errore_("richiesta", "Richiesta non valida.");
  });
}

/* Eseguire una volta dall'editor: chiede i permessi e attiva i promemoria. */
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "inviaPromemoria") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("inviaPromemoria").timeBased().everyHours(1).create();
  const s = salone_();
  console.log("Pronto: " + s.nome + ", " + CalendarApp.getDefaultCalendar().getName() +
    ", email disponibili oggi: " + MailApp.getRemainingDailyQuota());
}

/* ---------- Disponibilità ---------- */

/* Giorni aperti e intervalli occupati in minuti dalla mezzanotte.
   Non escono mai titoli o dettagli degli impegni. */
function disponibilita_() {
  const s = salone_();
  const oggi = giorno_(new Date());
  return { giorni: occupati_(s, oggi, piuGiorni_(oggi, s.giorniPrenotabili)) };
}

function occupati_(s, dal, al) {
  const giorni = {};
  for (let g = dal; g <= al; g = piuGiorni_(g, 1)) {
    if (s.giorniApertura.indexOf(giornoSettimana_(g)) >= 0) giorni[g] = [];
  }
  const segna = function (g, da, a) { if (giorni[g] && a > da) giorni[g].push([da, a]); };

  // Passato e preavviso minimo
  const limite = new Date(Date.now() + s.preavvisoMinuti * 60000);
  Object.keys(giorni).forEach(function (g) {
    if (g < giorno_(limite)) segna(g, 0, 1440);
    else if (g === giorno_(limite)) segna(g, 0, minuti_(limite));
  });

  const inizio = istante_(piuGiorni_(dal, -1), 0);
  const fine = istante_(piuGiorni_(al, 2), 0);
  CalendarApp.getAllOwnedCalendars().forEach(function (cal) {
    cal.getEvents(inizio, fine).forEach(function (ev) {
      if (!occupa_(ev)) return;
      if (ev.isAllDayEvent()) {
        const tz = Session.getScriptTimeZone();
        const ultimo = Utilities.formatDate(ev.getAllDayEndDate(), tz, "yyyy-MM-dd"); // escluso
        for (let g = Utilities.formatDate(ev.getAllDayStartDate(), tz, "yyyy-MM-dd"); g < ultimo; g = piuGiorni_(g, 1)) segna(g, 0, 1440);
        return;
      }
      const da = ev.getStartTime(), a = ev.getEndTime();
      const gDa = giorno_(da), gA = giorno_(a);
      for (let g = gDa < dal ? dal : gDa; g <= gA && g <= al; g = piuGiorni_(g, 1)) {
        segna(g, g === gDa ? minuti_(da) : 0, g === gA ? Math.ceil(minuti_(a)) : 1440);
      }
    });
  });

  Object.keys(giorni).forEach(function (g) { giorni[g] = unisci_(giorni[g]); });
  return giorni;
}

/* Un impegno blocca l'agenda, tranne compleanni, inviti rifiutati, impegni a
   orario segnati "Libero" e quelli con #aperto nel titolo. Gli eventi di un
   giorno intero (ferie) bloccano sempre: Google li crea già come "Libero". */
function occupa_(ev) {
  const tipo = String(ev.getEventType());
  if (tipo === "BIRTHDAY" || tipo === "WORKING_LOCATION") return false;
  if (String(ev.getMyStatus()) === "NO") return false;
  if (/#aperto/i.test(ev.getTitle())) return false;
  if (!ev.isAllDayEvent() && String(ev.getTransparency()) === "TRANSPARENT") return false;
  return true;
}

function unisci_(lista) {
  const out = [];
  lista.sort(function (x, y) { return x[0] - y[0]; }).forEach(function (i) {
    const u = out[out.length - 1];
    if (u && i[0] <= u[1]) u[1] = Math.max(u[1], i[1]);
    else out.push([i[0], i[1]]);
  });
  return out;
}

/* ---------- Prenotare e annullare ---------- */

function prenota_(d) {
  if (d.sitoWeb) throw errore_("richiesta", "Richiesta non valida."); // campo trappola
  const s = salone_();
  const servizio = s.servizi.filter(function (x) { return x.id === d.servizio; })[0];
  const nome = pulisci_(d.nome, 60), email = pulisci_(d.email, 120).toLowerCase();
  const telefono = pulisci_(d.telefono, 25), note = pulisci_(d.note, 300);
  const giorno = String(d.giorno || ""), inizio = Number(d.inizio);

  if (!servizio) throw errore_("servizio", "Scegli un servizio.");
  // Il nome finisce nell'email: niente link o numeri, così non si può usare per spam
  if (nome.length < 2 || /[0-9<>@\/:]|www\./i.test(nome)) throw errore_("nome", "Scrivi nome e cognome, senza numeri o simboli.");
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/.test(email)) throw errore_("email", "Controlla l'indirizzo email.");
  if (telefono && !/^[+\d][\d\s.\-\/]{5,}$/.test(telefono)) throw errore_("telefono", "Controlla il numero di telefono.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno) || Math.floor(inizio) !== inizio || inizio % s.passoMinuti) throw errore_("orario", "Scegli un orario.");

  const oggi = giorno_(new Date());
  if (giorno < oggi || giorno > piuGiorni_(oggi, s.giorniPrenotabili)) throw errore_("orario", "Questo giorno non è prenotabile.");
  const fine = inizio + servizio.minuti;
  const inOrario = s.orari.some(function (f) { return inizio >= hm_(f[0]) && fine <= hm_(f[1]); });
  if (!inOrario) throw errore_("orario", "L'orario scelto è fuori dall'orario di apertura.");

  const lucchetto = LockService.getScriptLock();
  if (!lucchetto.tryLock(20000)) throw errore_("occupato", "In questo momento arrivano molte richieste. Riprova tra poco.");
  let ev, codice;
  try {
    const occupati = occupati_(s, giorno, giorno)[giorno];
    const libero = occupati && !occupati.some(function (i) { return i[0] < fine && i[1] > inizio; });
    if (!libero) throw errore_("orario", "Questo orario non è più disponibile. Scegline un altro.");

    const cal = CalendarApp.getDefaultCalendar();
    const future = cal.getEvents(new Date(), istante_(piuGiorni_(oggi, s.giorniPrenotabili + 1), 0))
      .filter(function (x) { return x.getTag("cliente") === email; });
    if (future.length >= MAX_PER_EMAIL) throw errore_("limite", "Con questa email ci sono già " + MAX_PER_EMAIL + " appuntamenti in programma.");
    contaOggi_(oggi);

    ev = cal.createEvent(servizio.nome + ": " + nome, istante_(giorno, inizio), istante_(giorno, fine), {
      description: ["Prenotato dal sito", "Prezzo: " + servizio.prezzo + " €", "Email: " + email,
        telefono && "Telefono: " + telefono, note && "Note: " + note].filter(Boolean).join("\n")
    });
    const segreto = Utilities.getUuid().replace(/-/g, "");
    ev.setTag("cliente", email);
    ev.setTag("nome", nome);
    ev.setTag("servizio", servizio.id);
    ev.setTag("segreto", segreto);
    ev.setTag("creata", String(Date.now()));
    codice = Utilities.base64EncodeWebSafe(ev.getId()).replace(/=+$/, "") + "." + segreto;
  } finally {
    lucchetto.releaseLock();
  }

  let emailInviata = true;
  try { scrivi_(s, ev, "conferma"); }
  catch (err) { emailInviata = false; console.error("Conferma non inviata: " + err); }
  const r = riepilogo_(ev);
  r.codice = codice;
  r.emailInviata = emailInviata;
  return r;
}

function annulla_(codice) {
  const ev = trovaPrenotazione_(codice);
  if (ev.getStartTime() <= new Date()) throw errore_("passato", "L'appuntamento è già iniziato e non si può più annullare.");
  const r = riepilogo_(ev);
  const chi = ev.getTag("nome");
  ev.deleteEvent();
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
      "Annullato: " + chi + ", " + quando_(r), chi + " ha annullato dal sito: " + r.servizio + ", " + quando_(r) + ". L'orario è di nuovo libero.");
  } catch (err) { console.error("Avviso di annullamento non inviato: " + err); }
  return r;
}

function trovaPrenotazione_(codice) {
  const parti = String(codice || "").split(".");
  let ev = null;
  if (parti.length === 2 && parti[1].length === 32) {
    try {
      let b = parti[0]; while (b.length % 4) b += "=";
      ev = CalendarApp.getDefaultCalendar().getEventById(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString());
      if (ev && ev.getTag("segreto") !== parti[1]) ev = null;
      // Un evento cancellato può essere ancora leggibile: controlla che sia in agenda
      if (ev) {
        const id = ev.getId();
        const inAgenda = CalendarApp.getDefaultCalendar().getEvents(ev.getStartTime(), ev.getEndTime())
          .some(function (x) { return x.getId() === id; });
        if (!inAgenda) ev = null;
      }
    } catch (err) { ev = null; }
  }
  if (!ev) throw errore_("assente", "Appuntamento non trovato: forse è già stato annullato.");
  return ev;
}

function contaOggi_(oggi) {
  const p = PropertiesService.getScriptProperties();
  const v = (p.getProperty("contatore") || "").split("|");
  const n = v[0] === oggi ? Number(v[1]) : 0;
  if (n >= MAX_AL_GIORNO) throw errore_("limite", "Le prenotazioni online di oggi sono esaurite. Riprova domani.");
  p.setProperty("contatore", oggi + "|" + (n + 1));
}

/* ---------- Email ---------- */

/* Ogni ora: promemoria 24 ore prima. Se la prenotazione è stata fatta con meno
   di 24 ore di anticipo, arriva 3 ore prima. Usa l'orario attuale in agenda,
   quindi segue eventuali spostamenti. */
function inviaPromemoria() {
  const s = salone_();
  const ora = Date.now(), H = 3600000;
  CalendarApp.getDefaultCalendar().getEvents(new Date(ora), new Date(ora + 24 * H)).forEach(function (ev) {
    if (!ev.getTag("segreto") || ev.getTag("promemoria")) return;
    const inizio = ev.getStartTime().getTime(), creata = Number(ev.getTag("creata"));
    if (inizio <= ora) return;
    const da = creata <= inizio - 24 * H ? inizio - 24 * H : inizio - 3 * H;
    if (creata > da || ora < da) return;
    try { scrivi_(s, ev, "promemoria"); ev.setTag("promemoria", String(ora)); }
    catch (err) { console.error("Promemoria non inviato: " + err); }
  });
}

function scrivi_(s, ev, tipo) {
  const r = riepilogo_(ev);
  const codice = Utilities.base64EncodeWebSafe(ev.getId()).replace(/=+$/, "") + "." + ev.getTag("segreto");
  const link = s.sito + "?annulla=" + encodeURIComponent(codice);
  const z = function (d) { return Utilities.formatDate(d, "UTC", "yyyyMMdd'T'HHmmss'Z'"); };
  const agenda = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(r.servizio + " da " + s.nome) +
    "&dates=" + z(ev.getStartTime()) + "/" + z(ev.getEndTime()) + (s.indirizzo ? "&location=" + encodeURIComponent(s.indirizzo) : "");
  const nome = ev.getTag("nome").split(" ")[0];
  const conferma = tipo === "conferma";
  const titolo = conferma ? "Appuntamento confermato" : "Ti aspettiamo " + quando_(r);
  const intro = conferma ? "Ciao " + nome + ", il tuo appuntamento è confermato." : "Ciao " + nome + ", ti ricordiamo il tuo appuntamento.";
  const righe = [["Giorno", r.giornoTesto], ["Ora", r.ora + " – " + r.oraFine], ["Servizio", r.servizio], ["Prezzo", r.prezzo + " €"]];
  if (s.indirizzo) righe.push(["Dove", s.indirizzo]);
  if (s.telefono) righe.push(["Telefono", s.telefono]);

  MailApp.sendEmail({
    to: ev.getTag("cliente"),
    name: s.nome,
    subject: (conferma ? "Confermato: " : "Promemoria: ") + r.servizio + ", " + quando_(r),
    body: intro + "\n\n" + righe.map(function (x) { return x[0] + ": " + x[1]; }).join("\n") +
      "\n\nAggiungi al calendario: " + agenda + "\nNon puoi venire? Annulla qui: " + link + "\n\n" + s.nome,
    htmlBody: '<div style="background:#e6f1f6;padding:24px 12px;font-family:Arial,sans-serif;color:#0f2233">' +
      '<div style="max-width:480px;margin:auto;background:#fff">' +
      '<div style="background:#0b5f96;color:#fff;padding:24px"><div style="font-size:16px">' + html_(s.nome) + '</div>' +
      '<div style="font-size:26px;font-weight:bold;margin-top:8px">' + html_(titolo) + '</div></div>' +
      '<div style="padding:24px;font-size:16px;line-height:1.5"><p style="margin:0 0 16px">' + html_(intro) + '</p>' +
      '<table style="font-size:16px;border-collapse:collapse;width:100%">' + righe.map(function (x) {
        return '<tr><td style="padding:8px 16px 8px 0;border-top:1px solid #c9dce6;color:#486072">' + x[0] +
          '</td><td style="padding:8px 0;border-top:1px solid #c9dce6;font-weight:bold">' + html_(x[1]) + '</td></tr>';
      }).join("") + '</table>' +
      '<p style="margin:24px 0 12px"><a href="' + html_(agenda) + '" style="background:#0b5f96;color:#fff;padding:12px 18px;text-decoration:none;display:inline-block">Aggiungi al calendario</a></p>' +
      '<p style="margin:0">Non puoi venire? <a href="' + html_(link) + '" style="color:#0b5f96">Annulla l\'appuntamento</a></p>' +
      '</div></div></div>'
  });
}

/* ---------- Utilità ---------- */

function riepilogo_(ev) {
  const s = salone_();
  const sv = s.servizi.filter(function (x) { return x.id === ev.getTag("servizio"); })[0] || { nome: "Appuntamento", prezzo: "" };
  const da = ev.getStartTime(), g = giorno_(da);
  const G = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
  const M = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  return {
    servizio: sv.nome, prezzo: sv.prezzo, giorno: g,
    giornoTesto: G[giornoSettimana_(g)] + " " + Number(g.slice(8)) + " " + M[Number(g.slice(5, 7)) - 1],
    ora: Utilities.formatDate(da, FUSO, "HH:mm"), oraFine: Utilities.formatDate(ev.getEndTime(), FUSO, "HH:mm")
  };
}
function quando_(r) { return r.giornoTesto + " alle " + r.ora; }

/* Dati del salone dal sito, in cache per 5 minuti; se il sito non risponde usa l'ultima copia buona. */
function salone_() {
  const cache = CacheService.getScriptCache(), prop = PropertiesService.getScriptProperties();
  let testo = cache.get("salone");
  if (!testo) {
    try {
      const r = UrlFetchApp.fetch(URL_DATI, { muteHttpExceptions: true });
      if (r.getResponseCode() !== 200) throw new Error("HTTP " + r.getResponseCode());
      testo = r.getContentText("UTF-8");
      if (!JSON.parse(testo).servizi.length) throw new Error("nessun servizio");
      prop.setProperty("salone", testo);
    } catch (err) {
      console.error("Dati del salone non letti: " + err);
      testo = prop.getProperty("salone");
      if (!testo) throw err;
    }
    cache.put("salone", testo, 300);
  }
  return JSON.parse(testo);
}

function giorno_(d) { return Utilities.formatDate(d, FUSO, "yyyy-MM-dd"); }
function minuti_(d) { return hm_(Utilities.formatDate(d, FUSO, "HH:mm")); }
function hm_(t) { const p = t.split(":"); return Number(p[0]) * 60 + Number(p[1]); }
function istante_(g, min) {
  const due = function (n) { return ("0" + n).slice(-2); };
  return Utilities.parseDate(g + " " + due(Math.floor(min / 60)) + ":" + due(min % 60), FUSO, "yyyy-MM-dd HH:mm");
}
function piuGiorni_(g, n) {
  const d = new Date(g + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function giornoSettimana_(g) { return new Date(g + "T12:00:00Z").getUTCDay(); }
function pulisci_(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }
function html_(v) {
  return String(v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
}
function errore_(campo, messaggio) { const e = new Error(messaggio); e.campo = campo; return e; }
function rispondi_(f) {
  let r;
  try { r = f(); r.ok = true; }
  catch (err) {
    if (!err.campo) console.error(err.stack || err);
    r = { ok: false, campo: err.campo || "servizio-non-disponibile", errore: err.campo ? err.message : "Il servizio non risponde. Riprova tra poco." };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}
