const test = require("node:test"), a = require("node:assert"), finto = require("./finto-google.js");
const H = 3600000, base = { azione: "prenota", servizio: "taglio-uomo", giorno: "2026-12-30", inizio: 600, nome: "Anna Bianchi", email: "anna@example.com" };
const nuovo = () => finto({ ora: Date.parse("2026-12-27T15:00:00Z") });

test("solo da martedì a sabato, senza titoli degli impegni", () => {
  const s = nuovo(); s.evento("Dentista", s.roma("2026-12-29 10:00"), s.roma("2026-12-29 11:15"));
  const r = s.get({ azione: "disponibilita" }), g = Object.keys(r.giorni);
  a.ok(!g.includes("2026-12-27") && !g.includes("2026-12-28") && g.includes("2026-12-29"));
  a.deepEqual(r.giorni["2026-12-29"], [[600, 675]]); a.ok(!JSON.stringify(r).includes("Dentista"));
});
test("prenota, blocca l'orario e manda la conferma", () => {
  const s = nuovo(), r = s.post(base);
  a.ok(r.ok, r.errore); a.equal(r.ora, "10:00"); a.equal(r.oraFine, "10:20"); a.equal(r.giornoTesto, "mercoledì 30 dicembre");
  a.equal(s.eventi[0].getStartTime().toISOString(), "2026-12-30T09:00:00.000Z");
  a.equal(s.mail[0].to, "anna@example.com"); a.match(s.mail[0].body, /mercoledì 30 dicembre[\s\S]*10:00/);
  a.equal(s.post({ ...base, inizio: 610, email: "b@example.com" }).campo, "orario");
  a.ok(s.post({ ...base, inizio: 620, email: "b@example.com" }).ok);
});
test("impegni personali, ferie, compleanni", () => {
  const s = nuovo();
  s.evento("Ferie", s.mezzanotte("2026-12-30"), s.mezzanotte("2027-01-01"), { tutto: 1, trasp: "TRANSPARENT" });
  s.evento("Compleanno", s.mezzanotte("2027-01-02"), s.mezzanotte("2027-01-03"), { tutto: 1, tipo: "BIRTHDAY" });
  s.evento("Rifiutato", s.roma("2027-01-02 09:00"), s.roma("2027-01-02 12:00"), { stato: "NO" });
  s.evento("Viaggio", s.roma("2027-01-05 18:00"), s.roma("2027-01-06 10:05"));
  const g = s.get({ azione: "disponibilita" }).giorni;
  a.deepEqual(g["2026-12-29"], []); a.deepEqual(g["2026-12-30"], [[0, 1440]]); a.deepEqual(g["2026-12-31"], [[0, 1440]]);
  a.deepEqual(g["2027-01-01"], []); a.deepEqual(g["2027-01-02"], []); a.deepEqual(g["2027-01-05"], [[1080, 1440]]); a.deepEqual(g["2027-01-06"], [[0, 605]]);
});
test("rispetta apertura, pausa, chiusure, preavviso", () => {
  const s = nuovo();
  a.ok(!s.post({ ...base, inizio: 770 }).ok); a.ok(s.post({ ...base, inizio: 760 }).ok);       // 12:50 no, 12:40 sì
  a.ok(!s.post({ ...base, inizio: 860 }).ok); a.ok(!s.post({ ...base, inizio: 1130 }).ok);      // pausa, dopo le 19
  a.ok(!s.post({ ...base, giorno: "2026-12-28" }).ok); a.ok(!s.post({ ...base, giorno: "2026-12-26" }).ok); a.ok(!s.post({ ...base, giorno: "2027-06-01" }).ok);
  a.ok(!s.post({ ...base, inizio: 603 }).ok);
  s.ora = Date.parse("2026-12-30T08:30:00Z"); a.ok(!s.post(base).ok); a.ok(s.post({ ...base, inizio: 630 }).ok);
});
test("rifiuta dati sporchi", () => {
  const s = nuovo();
  a.equal(s.post({ ...base, email: "a@b.it,c@d.it" }).campo, "email"); a.equal(s.post({ ...base, nome: "vinci su www.x.it" }).campo, "nome");
  a.ok(!s.post({ ...base, sitoWeb: "x" }).ok); a.equal(s.post({ ...base, servizio: "x" }).campo, "servizio"); a.equal(s.mail.length, 0);
});
test("massimo 3 appuntamenti per email", () => {
  const s = nuovo(); [600, 620, 640].forEach(i => a.ok(s.post({ ...base, inizio: i }).ok)); a.equal(s.post({ ...base, inizio: 660 }).campo, "limite");
});
test("annulla con il codice e libera l'orario", () => {
  const s = nuovo(), r = s.post(base);
  a.ok(!s.post({ azione: "annulla", codice: r.codice.slice(0, -1) + "!" }).ok); a.equal(s.get({ azione: "dettaglio", codice: r.codice }).ora, "10:00");
  a.ok(s.post({ azione: "annulla", codice: r.codice }).ok); a.equal(s.eventi.length, 0); a.equal(s.mail[1].to, "salone@example.com");
  a.equal(s.post({ azione: "annulla", codice: r.codice }).campo, "assente"); a.ok(s.post(base).ok);
});
test("promemoria una volta, 24 ore prima, con l'orario spostato", () => {
  const s = nuovo(); s.post(base); s.promemoria(); a.equal(s.mail.length, 1);
  s.eventi[0].sposta(s.roma("2026-12-30 11:00"), s.roma("2026-12-30 11:20"));
  s.ora = Date.parse("2026-12-29T10:30:00Z"); s.promemoria(); s.promemoria(); a.equal(s.mail.length, 2); a.match(s.mail[1].body, /11:00/); a.match(s.mail[1].subject, /Promemoria/);
});
test("prenotazione all'ultimo: promemoria 3 ore prima", () => {
  const s = nuovo(); s.ora = Date.parse("2026-12-30T07:00:00Z"); a.ok(s.post({ ...base, inizio: 900 }).ok); // 15:00
  s.promemoria(); a.equal(s.mail.length, 1); s.ora += 4.5 * H; s.promemoria(); a.equal(s.mail.length, 2);
});
test("email non inviata: l'appuntamento resta", () => { const s = nuovo(); s.mailRotta = true; const r = s.post(base); a.ok(r.ok); a.equal(r.emailInviata, false); });
test("setup non duplica il promemoria", () => { const s = nuovo(); s.setup(); s.setup(); a.equal(s.trigger.length, 1); });
