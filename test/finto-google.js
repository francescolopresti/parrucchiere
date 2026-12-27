// Finto ambiente Google per provare backend-google/Code.gs senza account.
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
module.exports = function (opz) {
  const st = { ora: opz.ora, eventi: [], mail: [], prop: {}, trigger: [], mailRotta: false };
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(st.ora); } static now() { return st.ora; } }
  const parti = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map(p => [p.type, p.value]));
  const formatDate = (d, tz, f) => { const p = parti(d, tz); return f.replace(/yyyy|MM|dd|HH|mm|ss|'(.)'/g, (k, l) => l || { yyyy: p.year, MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second }[k]); };
  const parseDate = (s, tz) => { const u = Date.parse(s.replace(" ", "T") + ":00Z"); let t = u; for (let i = 0; i < 2; i++) { const p = parti(new Date(t), tz); t += u - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); } return new D(t); };
  const TZ = "America/New_York"; // apposta diverso da Roma
  st.evento = (titolo, da, a, x = {}) => {
    const tag = {}, id = crypto.randomUUID() + "@google.com";
    const ev = { id, getId: () => id, getTitle: () => titolo, getStartTime: () => da, getEndTime: () => a, isAllDayEvent: () => !!x.tutto, getAllDayStartDate: () => da, getAllDayEndDate: () => a,
      getEventType: () => x.tipo || "DEFAULT", getMyStatus: () => x.stato || "OWNER", getTransparency: () => x.trasp || "OPAQUE", getTag: k => tag[k] || null, setTag: (k, v) => { tag[k] = v; },
      deleteEvent: () => { st.eventi = st.eventi.filter(e => e !== ev); }, descrizione: x.description, sposta: (n, m) => { da = n; a = m; } };
    st.eventi.push(ev); return ev;
  };
  st.roma = (s) => parseDate(s, "Europe/Rome"); st.mezzanotte = (g) => parseDate(g + " 00:00", TZ);
  const cal = { getName: () => "Prova", getEvents: (a, b) => st.eventi.filter(e => e.getStartTime() < b && e.getEndTime() > a), createEvent: (t, a, b, o) => st.evento(t, a, b, o), getEventById: i => st.eventi.find(e => e.id === i) || null };
  const props = { getProperty: k => st.prop[k] || null, setProperty: (k, v) => { st.prop[k] = v; } };
  const ctx = vm.createContext({
    Date: D, console: { log() {}, error() {} },
    CalendarApp: { getDefaultCalendar: () => cal, getAllOwnedCalendars: () => [cal] },
    MailApp: { sendEmail: (o, s, b) => { if (st.mailRotta) throw Error("quota"); st.mail.push(typeof o === "string" ? { to: o, subject: s, body: b } : o); }, getRemainingDailyQuota: () => 99 },
    PropertiesService: { getScriptProperties: () => props }, CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => fs.readFileSync(path.join(__dirname, "../dati/salone.json"), "utf8") }) },
    Session: { getScriptTimeZone: () => TZ, getEffectiveUser: () => ({ getEmail: () => "salone@example.com" }) },
    ScriptApp: { getProjectTriggers: () => st.trigger, newTrigger: n => ({ timeBased: () => ({ everyHours: () => ({ create: () => st.trigger.push({ getHandlerFunction: () => n }) }) }) }), deleteTrigger: t => { st.trigger = st.trigger.filter(x => x !== t); } },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => t }) },
    Utilities: { formatDate, parseDate, getUuid: () => crypto.randomUUID(), base64EncodeWebSafe: s => { const b = Buffer.from(s).toString("base64url"); return b + "=".repeat((4 - b.length % 4) % 4); }, base64DecodeWebSafe: s => Buffer.from(s, "base64url"), newBlob: b => ({ getDataAsString: () => b.toString() }) }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../backend-google/Code.gs"), "utf8"), ctx);
  st.get = p => JSON.parse(ctx.doGet({ parameter: p })); st.post = o => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } }));
  st.promemoria = () => ctx.inviaPromemoria(); st.setup = () => ctx.setup();
  return st;
};
