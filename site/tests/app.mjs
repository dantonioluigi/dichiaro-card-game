/* L'interfaccia vera (web/app.js) contro il tavolo vero (site/js/room.js).
 *
 * Non c'e' un browser: il DOM e' un finto che si limita a ricordare cosa gli
 * viene assegnato (hidden, textContent...). Basta per vedere se l'app mostra o
 * nasconde i pannelli giusti mentre il tavolo cambia stato. Nasce da un guasto
 * reale: dopo "Torna alla lobby" il pannello della fine partita restava sopra
 * la lobby e non lasciava toccare niente.
 *
 *   node site/tests/app.mjs
 */

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { gunzipSync, gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");

/* ------------------------------------------------------------- il finto DOM */

let stores = new Map(); // id -> proprieta' assegnate all'elemento, nella pagina dell'app aperta per ultima
const indexHtml = fs.readFileSync(path.join(root, "web", "index.html"), "utf8");
// I pulsanti dei livelli dei bot, uno per ognuno di index.html.
const levelButtons = [...indexHtml.matchAll(/data-level="(\w+)"/g)].map(([, level]) => ({ dataset: { level } }));
// I riquadri di index.html: partono chiusi, come nella pagina vera.
const overlays = [...indexHtml.matchAll(/<div class="overlay" id="(\w+)" hidden>/g)].map(([, id]) => id);

/** Un oggetto che accetta qualunque uso: legge e chiama senza rompersi. */
function ghost(store = {}) {
  const fn = function () { return ghost(); };
  return new Proxy(fn, {
    get(_, prop) {
      if (prop in store) return store[prop];
      if (prop === Symbol.toPrimitive) return () => "";
      if (prop === Symbol.iterator) return function* () {};
      if (prop === "length") return 0;
      if (prop === "then") return undefined;
      return ghost();
    },
    set(_, prop, value) {
      store[prop] = value;
      if (prop === "innerHTML" && store.children) store.children.length = 0;
      return true;
    },
    apply() { return ghost(); },
  });
}

const classListOf = (classes) => ({
  add: (...names) => names.forEach((n) => classes.add(n)),
  remove: (...names) => names.forEach((n) => classes.delete(n)),
  contains: (name) => classes.has(name),
  toggle(name, on = !classes.has(name)) {
    if (on) classes.add(name);
    else classes.delete(name);
    return !!on;
  },
});

/** <html> com'e' in index.html: la home, che aspetta app.js per mostrarsi. */
function newRoot() {
  const classes = new Set(indexHtml.match(/<html [^>]*class="([^"]*)"/)[1].split(" "));
  return { dataset: {}, classes, classList: classListOf(classes) };
}

function elementIn(page, id) {
  if (!page.has(id)) {
    // Gli attributi si annotano come negli elementi creati: «attr:aria-label».
    // Degli elementi fissi si ricordano anche classi, dati, stile e figli aggiunti.
    const classes = new Set();
    const store = {
      setAttribute(name, value) { store["attr:" + name] = String(value); },
      classes,
      classList: classListOf(classes),
      dataset: {},
      contains: () => false, // qui niente e nessuno ha il fuoco (document.activeElement)
      focus() { focusedId = id; },
      click() { if (!store.disabled && store.onclick) store.onclick({ target: page.get(id).proxy }); }, // spento, non fa niente
      style: { setProperty(name, value) { this[name] = String(value); } },
      children: [],
      appendChild(child) { store.children.push(child); return child; },
      replaceChild(child, old) { store.children[store.children.indexOf(old)] = child; return old; },
      removeChild(child) { store.children.splice(store.children.indexOf(child), 1); return child; },
    };
    page.set(id, { store, proxy: ghost(store) });
  }
  return page.get(id).proxy;
}
const element = (id) => elementIn(stores, id);
const prop = (id, name) => (stores.get(id) || { store: {} }).store[name];

const missing = new Set(); // gli elementi che questa pagina non ha: nell'app la build ne toglie qualcuno

const created = []; // gli elementi che l'app crea (carte, didascalie...) con quello che gli assegna
const focused = []; // gli elementi creati a cui l'app ha dato il fuoco (.focus()), in ordine
let focusedId = ""; // l'ultimo elemento fisso a cui l'app ha dato il fuoco
const listeners = {};
let rootStore = newRoot(); // <html> dell'app aperta per ultima: modalita' ufficio, tavolo e dorso
const localStore = new Map([["trans.pid", "p-test"], ["trans.name", "Luigi"]]);

// Node ha gia' alcuni di questi nomi (navigator...) come proprieta' di sola lettura.
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

define("window", globalThis);
define("document", {
  getElementById: element,
  createElement: () => {
    const store = { dataset: {}, style: { setProperty(name, value) { this[name] = String(value); } } };
    store.setAttribute = (name, value) => { store["attr:" + name] = String(value); };
    store.focus = () => { focused.push(store); };
    store.__store = store;
    // Uguali se l'app ha assegnato le stesse cose (i gesti a parte), come farebbe il browser.
    const assigned = (s) => JSON.stringify({ ...s, __store: null });
    store.isEqualNode = (other) => assigned(store) === assigned(other.__store);
    created.push(store);
    return ghost(store);
  },
  querySelector: () => ghost({ href: "" }),
  querySelectorAll: (selector) => (selector === "#botControls .ghost" ? levelButtons : []),
  addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
  documentElement: ghost(rootStore),
  visibilityState: "visible",
  title: "",
});
define("navigator", { language: "it-IT", languages: ["it-IT"] });
define("addEventListener", (type, fn) => { (listeners[type] ||= []).push(fn); });
define("localStorage", {
  getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
  setItem: (k, v) => localStore.set(k, String(v)),
});
const loc = { hash: "#ABCD", pathname: "/", origin: "https://gioco.example", search: "", hostname: "gioco.example", port: "" };
define("location", loc);
const historyCalls = [];
define("history", { replaceState: (...args) => historyCalls.push(args) });
define("Peer", class {});
define("requestAnimationFrame", (fn) => setTimeout(fn, 0));

define("I18N", createRequire(import.meta.url)("../../web/i18n.js"));
// I volti e la scena del tavolo, quelli veri (web/volti.js, web/scena.js).
define("VOLTI", createRequire(import.meta.url)("../../web/volti.js"));
define("SCENA", createRequire(import.meta.url)("../../web/scena.js"));

// Suoni e vibrazione: quello vero (web/feel.js), con un registro di cosa l'app
// chiede. Qui non c'e' WebAudio, quindi non suona niente: conta la richiesta.
const FEEL = createRequire(import.meta.url)("../../web/feel.js");
const cues = [];
for (const fn of ["play", "buzz"]) {
  const real = FEEL[fn];
  FEEL[fn] = (name) => { cues.push(`${fn}:${name}`); return real(name); };
}
define("FEEL", FEEL);

/* I suoni "fra poco" (later() in app.js) si catturano invece di aspettarli: con
 * un'attesa vera scatterebbero anche i timer delle app aperte prima nel test.
 * Ritorna i ritardi chiesti, in ordine; i suoni intanto sono finiti in `cues`. */
function catchLater(action) {
  const real = globalThis.setTimeout;
  const caught = [];
  globalThis.setTimeout = (cb, ms, ...args) => {
    if (String(cb).includes("feel.play")) { caught.push([ms, cb]); return 0; }
    return real(cb, ms, ...args);
  };
  try { action(); } finally { globalThis.setTimeout = real; }
  caught.sort((a, b) => a[0] - b[0]).forEach(([, cb]) => cb());
  return caught.map(([ms]) => ms);
}

// Il trasporto finto: i messaggi dell'app vanno dritti al tavolo, quelli del
// tavolo dritti all'app.
const { Table, handleClientMessage, localTable } = await import("../js/room.js");
const { CHAT_GAP } = await import("../js/chat.js");
const bots = await import("../js/bots.js");

const table = new Table("ABCD");
let appHandlers = null;
const session = { playerId: null, sink: (msg) => appHandlers && appHandlers.onMessage(msg) };
const deliver = (msg) => session.sink(msg);

// La campagna, quando il test la carica: le missioni usano il loro tavolo vero.
let campaignModule = null;
let campaignLink = null;
let campaignHandlers = null;
let offlineLink = null;
let offlineHandlers = null;
// La mano guidata, quando il test la carica: il suo tavolo vero.
let tutorialModule = null;
let tutorialLink = null;
// La Scalata, quando il test la carica: i suoi tavoli veri.
let climbModule = null;
let climbLink = null;
let climbHandlers = null;
// La sfida del giorno, quando il test la carica: il suo tavolo vero. Le mani
// si fotografano appena il tavolo parte, prima che un bot giochi.
let dailyModule = null;
let dailyHandlers = null;
let dailyLink = null;
const dailyDeals = [];

function openTable(handlers) {
  if (handlers.daily && dailyModule) {
    dailyHandlers = handlers;
    const link = dailyModule.dailyTable(handlers, handlers.daily);
    dailyLink = {
      get table() { return link.table; },
      send(msg) {
        link.send(msg);
        if (msg && msg.type === "join" && link.table.game) dailyDeals.push(link.table.game.players.map((p) => [...p.hand]));
      },
      save: () => link.save(),
      close() { link.close(); },
    };
    return dailyLink;
  }
  if (handlers.tutorial && tutorialModule) {
    tutorialLink = tutorialModule.tutorialTable(handlers);
    return tutorialLink;
  }
  if (handlers.climb && climbModule) {
    climbHandlers = handlers;
    climbLink = climbModule.climbTable(handlers, handlers.climb);
    return climbLink;
  }
  if (handlers.mission && campaignModule) {
    campaignHandlers = handlers;
    campaignLink = campaignModule.campaignTable(handlers, handlers.mission);
    return campaignLink;
  }
  // "Partita contro i bot": il tavolo nella pagina, quello vero.
  if (handlers.local) {
    offlineHandlers = handlers;
    offlineLink = localTable(handlers);
    return offlineLink;
  }
  appHandlers = handlers;
  setTimeout(() => handlers.onOpen(), 0);
  return {
    send: (msg) => handleClientMessage(table, session, msg, deliver),
    close() {},
  };
}

// I tavoli della pagina: chiudendo l'app finiscono con lei.
const pageLinks = [];
window.TRANS_TRANSPORT = {
  create(handlers) {
    pageLinks.push(openTable(handlers));
    return pageLinks.at(-1);
  },
};

// L'app si puo' "riaprire" piu' volte nello stesso processo: ogni volta parte
// da una pagina nuova, come dopo aver chiuso e riaperto l'app sul telefono.
const appSource = fs.readFileSync(path.join(root, "web", "app.js"), "utf8");
// Ogni copia ha la sua pagina, <html> compreso: quelle aperte prima restano vive
// (timer dei bot, prese ancora sul tavolo) e, sugli stessi elementi, ridisegnavano
// le loro schermate sopra quella nuova (la lobby spariva 16 ms dopo essersi aperta,
// e al tavolo ogni tanto mancava il colore scelto).
function loadApp() {
  for (const link of pageLinks.splice(0)) link.close();
  stores = new Map();
  rootStore = newRoot();
  const own = stores;
  const page = {
    ...document, getElementById: (id) => (missing.has(id) ? null : elementIn(own, id)), documentElement: ghost(rootStore),
    querySelectorAll: (selector) => (selector === ".overlay" ? overlays.map((id) => elementIn(own, id)) : document.querySelectorAll(selector)),
  };
  element("screenHome").hidden = false; // come in index.html: la home e' lo schermo di partenza
  for (const id of overlays) element(id).hidden = true;
  listeners.DOMContentLoaded = [];
  vm.runInThisContext(`(function (document) {${appSource}\n})`, { filename: "web/app.js" })(page);
  for (const fn of listeners.DOMContentLoaded) fn();
}

/* ----------------------------------------------------------------- il test */

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(condition, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (condition()) return true;
    await sleep(20);
  }
  return condition();
}
const click = (id) => prop(id, "onclick")();
/** Lascia passare il tempo in cui due tocchi valgono per uno (DOUBLE_TAP_MS in app.js). */
const doubleTap = async () => { const at = Date.now(); await until(() => Date.now() - at > 400); };

/* ------------------------------------------------ avviso di aggiornamento */

// Play parla solo con l'app installata dallo store: qui un plugin finto che
// annota cosa gli si chiede. Sul sito (window.Capacitor assente) non esiste.
function playSays(info, { result = { code: 0 }, failInfo = false } = {}) {
  const calls = [];
  globalThis.Capacitor = {
    Plugins: {
      AppUpdate: {
        getAppUpdateInfo: async () => { calls.push("info"); if (failInfo) throw new Error("niente Play"); return info; },
        performImmediateUpdate: async () => { calls.push("immediato"); return result; },
        openAppStore: async () => { calls.push("store"); },
      },
    },
  };
  return calls;
}
async function openOnHome() { loc.hash = ""; loadApp(); await sleep(30); }
const updateShown = () => prop("updateOverlay", "hidden") === false;
const AVAILABLE = { updateAvailability: 2, immediateUpdateAllowed: true };

delete globalThis.Capacitor;
await openOnHome();
check(!updateShown(), "sul sito (senza plugin) e' comparso l'avviso di aggiornamento");

{
  // Suoni e vibrazione: accesi finche' non si spengono; accendendo si sente com'e'.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check(same(FEEL.settings(), { sound: true, haptics: true, office: false }), `all'inizio: ${JSON.stringify(FEEL.settings())}`);
  check(prop("btnHaptics", "hidden") === true, "sul computer (niente vibrazione) c'e' l'interruttore della vibrazione");
  cues.length = 0;
  click("btnSound");
  check(localStore.get("trans.sound") === "0" && FEEL.settings().sound === false && cues.length === 0,
        `suoni spenti: ${localStore.get("trans.sound")} / ${JSON.stringify(FEEL.settings())} / ${cues}`);
  // Riaprendo l'app restano spenti.
  await openOnHome();
  check(FEEL.settings().sound === false, "riaprendo l'app i suoni spenti si riaccendono");
  click("btnSound");
  check(localStore.get("trans.sound") === "1" && FEEL.settings().sound === true && same(cues, ["play:turn"]),
        `suoni riaccesi: ${localStore.get("trans.sound")} / ${cues}`);
  // In ufficio tutto muto, finche' ci si resta.
  click("btnOffice");
  check(FEEL.settings().office === true, "in modalita' ufficio i suoni non sanno di essere in ufficio");
  click("btnOffice");
  check(FEEL.settings().office === false, "uscendo dall'ufficio i suoni restano muti");
  // Nell'app, col plugin Haptics, c'e' anche la vibrazione.
  globalThis.Capacitor = { Plugins: { Haptics: { impact: async () => {}, notification: async () => {} } } };
  await openOnHome();
  check(prop("btnHaptics", "hidden") === false, "nell'app manca l'interruttore della vibrazione");
  cues.length = 0;
  click("btnHaptics");
  check(localStore.get("trans.haptics") === "0" && FEEL.settings().haptics === false && cues.length === 0, "la vibrazione non si spegne");
  click("btnHaptics");
  check(FEEL.settings().haptics === true && same(cues, ["buzz:turn"]), `vibrazione riaccesa: ${cues}`);
  delete globalThis.Capacitor;
}

let calls = playSays({ updateAvailability: 1 });
await openOnHome();
check(calls.join() === "info" && !updateShown(), "senza aggiornamenti e' comparso l'avviso");

calls = playSays(AVAILABLE);
await openOnHome();
check(updateShown(), "con un aggiornamento disponibile l'avviso non compare");
await click("btnUpdateLater");
check(!updateShown() && calls.join() === "info", "\"Piu' tardi\" non chiude l'avviso o avvia l'aggiornamento");

calls = playSays(AVAILABLE);
await openOnHome();
await click("btnUpdate");
check(!updateShown() && calls.join() === "info,immediato", `"Aggiorna" doveva avviare l'aggiornamento di Play, ha fatto: ${calls}`);

calls = playSays(AVAILABLE, { result: { code: 1 } });
await openOnHome();
await click("btnUpdate");
check(calls.join() === "info,immediato", `chi annulla la schermata di Play non deve finire nello store, ha fatto: ${calls}`);

calls = playSays(AVAILABLE, { result: { code: 2 } });
await openOnHome();
await click("btnUpdate");
check(calls.join() === "info,immediato,store", `se Play non riesce si apre lo store, ha fatto: ${calls}`);

calls = playSays({ updateAvailability: 2, immediateUpdateAllowed: false });
await openOnHome();
await click("btnUpdate");
check(calls.join() === "info,store", `senza aggiornamento immediato si apre lo store, ha fatto: ${calls}`);

{
  const warn = console.warn;
  console.warn = () => {}; // l'app lo segnala, ed e' quello che deve fare
  calls = playSays(AVAILABLE, { failInfo: true });
  await openOnHome();
  console.warn = warn;
  check(calls.join() === "info" && !updateShown(), "senza i servizi di Play l'app dovrebbe restare muta");
}

// Con un tavolo che si apre da solo non si butta una finestra addosso a chi gioca.
calls = playSays(AVAILABLE);
loc.hash = "#ABCD";
loadApp();

// L'app entra al tavolo da sola (indirizzo #ABCD, nome e id gia' salvati).
check(await until(() => prop("screenLobby", "hidden") === false), "l'app non e' arrivata alla lobby");
check(prop("screenGame", "hidden") === true, "in lobby lo schermo di gioco dovrebbe essere nascosto");
check(!updateShown(), "l'avviso di aggiornamento e' comparso mentre l'app entrava al tavolo");
// Tornando in home dal link, il codice e' gia' scritto e la riga per entrare e' aperta.
check(prop("joinRow", "hidden") === false && prop("friendsActions", "hidden") === true && prop("codeJoin", "value") === "ABCD",
      `home dopo il link: riga ${prop("joinRow", "hidden")}, codice ${prop("codeJoin", "value")}`);

/* ------------------------------------------- nascondere, segnalare, escludere */

// Anna entra in lobby: per chi ha creato il tavolo, accanto a lei c'e' "⋯".
const annaInbox = [];
const annaSession = { playerId: null, sink: (m) => annaInbox.push(m) };
const annaSays = (msg) => handleClientMessage(table, annaSession, msg, (m) => annaInbox.push(m));
created.length = 0;
annaSays({ type: "join", room: "ABCD", name: "Anna" });
const annaId = annaSession.playerId;
const more = created.find((s) => s.className === "kick more");
check(more && typeof more.onclick === "function", "in lobby accanto a un'altra persona manca il pulsante ⋯");
more.onclick();
check(prop("playerOverlay", "hidden") === false && prop("playerDialogName", "textContent") === "Anna",
      "il pulsante ⋯ non apre il riquadro di Anna");
click("btnClosePlayer");
check(prop("playerOverlay", "hidden") === true, "«Chiudi» non chiude il riquadro del giocatore");

table.addBot(table.hostId, "normale");
table.broadcast();
click("btnStart");
check(await until(() => prop("screenGame", "hidden") === false), "la partita non e' partita");

{
  // Con un'altra persona al tavolo c'e' la chat: solo frasi pronte.
  check(prop("btnChat", "hidden") === false, "con Anna al tavolo manca il pulsante della chat");

  // In partita Anna manda una frase: una nuvoletta sul suo posto, e nel diario il
  // suo nome apre il riquadro. Il testo libero di un client vecchio non passa.
  created.length = 0;
  annaSays({ type: "chat", text: "brutta frase" });
  check(!created.some((s) => String(s.textContent).includes("brutta frase")), "il testo libero e' arrivato al tavolo");
  cues.length = 0;
  annaSays({ type: "chat", say: "ops", text: "Oops!" });
  const opsAt = Date.now(); // il tavolo l'ha segnata con Date.now(), un attimo prima
  check(cues.includes("play:chat"), `la frase di Anna non si sente: ${cues}`);
  const name = created.find((s) => s.className === "chat-who");
  check(name && name.textContent === "Anna:", "nel diario il nome di Anna non apre il suo riquadro");
  check(created.some((s) => s.textContent === " Ops!"), "la frase di Anna non compare nel diario");
  const bubble = created.find((s) => typeof s.className === "string" && s.className.startsWith("bubble"));
  check(bubble && created.some((s) => s.className === "sr-only" && s.textContent === "Anna: ")
        && created.some((s) => s.textContent === "Ops!"), "la frase di Anna non compare in una nuvoletta");
  // Lo stato arriva di nuovo (una mossa, un rientro): la stessa frase non fa un'altra nuvoletta.
  created.length = 0;
  cues.length = 0;
  table.broadcast();
  check(!created.some((s) => typeof s.className === "string" && s.className.startsWith("bubble")),
        "la stessa frase rifa' la nuvoletta a ogni stato");
  check(cues.length === 0, `lo stesso stato una seconda volta suona: ${cues}`);
  name.onclick();
  check(prop("btnExclude", "hidden") === false, "chi ha creato il tavolo non vede «Escludi dal tavolo»");
  check(prop("btnBlock", "textContent") === "Nascondi i suoi messaggi", "manca «Nascondi i suoi messaggi»");

  // Nascondere vale solo qui: il messaggio sparisce dal diario, la chat del tavolo resta.
  created.length = 0;
  click("btnBlock");
  check(prop("playerOverlay", "hidden") === true, "dopo «Nascondi» il riquadro resta aperto");
  check(!created.some((s) => s.textContent === " Ops!"), "dopo «Nascondi» il messaggio di Anna si vede ancora");
  check(JSON.parse(localStore.get("trans.blocked") || "[]").includes(annaId), "la scelta di nascondere non resta sul dispositivo");
  check(table.chat.length === 1, "nascondere ha toccato la chat degli altri");
  // Le sue frasi nuove non fanno piu' nuvolette, qui. Il tavolo accetta una frase
  // al secondo a testa, misurato con Date.now(): si aspetta su quell'orologio. Un
  // sleep fisso non basta, perche' i timer di Node contano dall'inizio del giro in
  // corso: sotto carico scattavano prima del secondo e la frase era scartata.
  check(await until(() => Date.now() - opsAt > CHAT_GAP * 1000 + 20), "il secondo fra due frasi non passa");
  created.length = 0;
  annaSays({ type: "chat", say: "grazie" });
  check(table.chat.length === 2 && !created.some((s) => typeof s.className === "string" && s.className.startsWith("bubble")),
        "dopo «Nascondi» le frasi di Anna fanno ancora nuvolette");

  // Il suo posto sul tavolo apre lo stesso riquadro: da li' si segnala.
  const seat = created.find((s) => typeof s.className === "string" && s.className.startsWith("player-seat")
    && String(s.innerHTML).includes("Anna"));
  check(seat && typeof seat.onclick === "function", "toccando Anna sul tavolo non si apre niente");
  // Ai lati una targhetta larga usciva dal panno: lo stile ferma il centro a mezza
  // targhetta dal bordo (clamp su --x). Posto e nuvoletta passano la posizione come
  // --x; con left la regola non si applicherebbe.
  check(seat && /^\d+(\.\d+)?%$/.test(seat.style["--x"] || "") && seat.style.left === undefined,
        `il posto di Anna non passa la sua posizione come --x: ${seat && JSON.stringify(seat.style)}`);
  check(bubble && bubble.style["--x"] === seat.style["--x"] && bubble.style.left === undefined,
        "la nuvoletta di Anna non sta sopra il suo posto");
  const css = fs.readFileSync(path.join(root, "web", "style.css"), "utf8");
  check(/\.player-seat, \.bubble \{\s*left: clamp\(calc\(var\(--seat-max\) \/ 2 \+ 12px\), var\(--x\), calc\(100% - var\(--seat-max\) \/ 2 - 12px\)\);/.test(css)
        && !/(?<!\[data-scena\] )\.player-seat \{[^}]*max-width: (?!var\(--seat-max\))/.test(css), // la scena ha le sue misure
        "lo stile non tiene piu' i posti dentro il panno");
  const openSeat = () => (seat && typeof seat.onclick === "function" ? seat.onclick() : null);
  openSeat();
  check(prop("btnBlock", "textContent") === "Mostra di nuovo i suoi messaggi", "manca il modo di rivedere i suoi messaggi");
  loc.href = "";
  click("btnReport");
  const mail = String(loc.href || "");
  check(mail.startsWith("mailto:luigidantonii98@gmail.com?subject="), `«Segnala» non prepara l'email allo sviluppatore: ${mail.slice(0, 60)}`);
  const text = decodeURIComponent(mail);
  check(text.includes("Anna") && text.includes("Ops!") && text.includes("Grazie!") && text.includes("ABCD"),
        "l'email di segnalazione non dice chi, cosa e a quale tavolo");

  // Escludere chiede conferma: senza, non succede niente.
  openSeat();
  globalThis.confirm = () => false;
  click("btnExclude");
  check(table.seats[1].id === annaId && !annaInbox.some((m) => m.fatal), "Anna e' stata esclusa senza conferma");
  globalThis.confirm = () => true;
  click("btnExclude");
  check(annaInbox.some((m) => m.type === "error" && m.fatal), "Anna non ha saputo di essere stata esclusa");
  check(table.seats[1].isBot && table.seats[1].id !== annaId && table.chat.length === 0,
        "dopo l'esclusione il posto di Anna non e' passato a un bot, o i suoi messaggi restano");

  // Le mie frasi: si scelgono nel riquadro della chat, e partono con l'id.
  click("btnChat");
  check(prop("chatOverlay", "hidden") === false, "il pulsante della chat non apre le frasi");
  const phrases = created.filter((s) => typeof s.className === "string" && s.className.startsWith("ghost say"));
  check(phrases.length === 32, `nel riquadro della chat ci sono ${phrases.length} frasi ed emoji, non 32`);
  const hello = phrases.find((s) => s.textContent === "Ciao a tutti!");
  created.length = 0;
  hello.onclick();
  check(prop("chatOverlay", "hidden") === true, "mandata la frase, il riquadro della chat resta aperto");
  check(table.chat.at(-1)?.say === "ciao" && table.chat.at(-1)?.name === "Luigi", "la mia frase non arriva al tavolo");
  // I miei messaggi non hanno il pulsante: non ci si segnala da soli.
  check(created.some((s) => s.textContent === "Luigi:") && !created.some((s) => s.className === "chat-who"),
        "il mio nome nel diario apre il riquadro per segnalarmi");
  // Una seconda frase subito dopo non arriva al tavolo: l'host la scarta.
  const sent = table.chat.length;
  click("btnChat");
  created.filter((s) => typeof s.className === "string" && s.className === "ghost say emoji")[0].onclick();
  check(table.chat.length === sent, "due frasi di fila sono partite entrambe");
}

// Una mossa di chi tocca: l'umano con la prima mossa legale, il bot col suo cervello.
function step() {
  const game = table.game;
  if (game.phase === "round_over") { handleClientMessage(table, session, { type: "next_round" }, deliver); return; }
  const actor = game.currentActor();
  const seat = table.seats[actor];
  if (seat.isBot) { bots.act(game, actor); table.broadcast(); return; }
  const view = table.snapshotFor(seat.id).game;
  const move = view.legal_bids.length
    ? { type: "bid", value: view.legal_bids[0] }
    : { type: "play", card: view.legal_cards[0] };
  handleClientMessage(table, session, move, deliver);
}

/* ------------------------------------------------------------ ultima presa */

// A inizio round non c'e' ancora niente da rivedere.
check(prop("btnLastTrick", "hidden") === true, "il pulsante \"Ultima presa\" compare prima che si chiuda una presa");

let guard = 0;
while (!table.game.lastTrick) {
  if (++guard > 200) throw new Error("la prima presa non si chiude");
  step();
}
check(await until(() => prop("btnLastTrick", "hidden") === false, 500), "chiusa una presa il pulsante \"Ultima presa\" non compare");

// Da qui niente attese: il bot del tavolo ha i suoi timer e farebbe altre prese.
{
  const shot = table.game.lastTrick;
  const mine = table.snapshotFor(table.hostId).game;
  created.length = 0;
  click("btnLastTrick");
  check(prop("lastTrickOverlay", "hidden") === false, "\"Ultima presa\" non apre il riquadro");

  const cards = created.filter((s) => typeof s.className === "string" && s.className.startsWith("card"));
  const names = created.filter((s) => "textContent" in s && !("className" in s)).map((s) => s.textContent);
  check(cards.length === shot.plays.length, `il riquadro ha ${cards.length} carte, la presa ne aveva ${shot.plays.length}`);
  check(
    JSON.stringify(names) === JSON.stringify(shot.plays.map((p) => mine.players[p.player].name)),
    `i nomi sotto le carte non seguono l'ordine di gioco: ${names}`,
  );
  const ringed = cards.map((s, i) => (s.className.includes("winning") ? i : -1)).filter((i) => i >= 0);
  check(
    ringed.length === 1 && shot.plays[ringed[0]].player === shot.winner,
    `la carta evidenziata non e' quella di chi ha vinto: ${ringed}`,
  );
  const winnerName = mine.players[shot.winner].name;
  const line = shot.winner === mine.you ? "L'hai presa tu" : `Ha preso ${winnerName}`;
  check(prop("lastTrickWinner", "textContent") === line, `chi ha preso: atteso "${line}", scritto "${prop("lastTrickWinner", "textContent")}"`);

  // Cambiando lingua col riquadro aperto cambia anche la frase scritta dal client.
  I18N.toggle();
  const english = shot.winner === mine.you ? "You took it" : `${winnerName} took it`;
  check(prop("lastTrickWinner", "textContent") === english, `in inglese: atteso "${english}", scritto "${prop("lastTrickWinner", "textContent")}"`);
  I18N.toggle();

  click("btnCloseLastTrick");
  check(prop("lastTrickOverlay", "hidden") === true, "\"Chiudi\" non chiude il riquadro dell'ultima presa");
}

/* ------------------------------------------------------------- da tastiera */

// La prima carta dell'umano si gioca come farebbe chi non usa il mouse: Tab per
// arrivarci, Invio per giocarla. E deve avere un nome per i lettori di schermo.
function playFromKeyboard(mine) {
  created.length = 0;
  I18N.toggle(); I18N.toggle(); // ridisegna la mano e torna all'italiano
  const target = mine.legal_cards[0];
  const el = created.filter((s) => s.dataset.card === target && s.tabIndex === 0).pop();
  check(el, `la carta giocabile ${target} non si raggiunge col Tab`);
  if (!el) return step();
  check(el["attr:role"] === "button", "la carta giocabile non si presenta come pulsante");
  const label = el["attr:aria-label"] || "";
  check(/^(\d+|Fante|Donna|Re|Asso) di (cuori|quadri|fiori|picche)$/.test(label), `nome della carta per i lettori di schermo: "${label}"`);
  const blocked = created.filter((s) => typeof s.className === "string" && s.className.includes("blocked"));
  check(blocked.every((s) => s.tabIndex !== 0), "una carta che non si puo' giocare si raggiunge col Tab");

  const before = mine.hand.length;
  el.onkeydown({ key: "a", preventDefault() {} });
  check(table.snapshotFor(table.hostId).game.hand.length === before, "un tasto qualsiasi ha giocato la carta");
  let prevented = false;
  el.onkeydown({ key: "Enter", preventDefault() { prevented = true; } });
  const after = table.snapshotFor(table.hostId).game;
  check(after.hand.length === before - 1 && !after.hand.includes(target), "Invio sulla carta giocabile non l'ha giocata");
  check(prevented, "Invio sulla carta deve fermare l'azione predefinita del browser");
}

// Si gioca fino in fondo.
cues.length = 0;
let sawNewRound = false;
let keyboardPlayed = false;
while (!table.game.isOver) {
  if (++guard > 20000) throw new Error("la partita non finisce");
  const mine = table.snapshotFor(table.hostId).game;
  if (!keyboardPlayed && mine.legal_cards.length) {
    keyboardPlayed = true;
    playFromKeyboard(mine);
    continue;
  }
  const passing = table.game.phase === "round_over";
  step();
  // Col round nuovo la presa di prima non vale piu': il pulsante sparisce.
  if (passing && !sawNewRound) {
    sawNewRound = true;
    check(prop("btnLastTrick", "hidden") === true, "nel round nuovo il pulsante \"Ultima presa\" mostra ancora la presa del round prima");
  }
}

check(keyboardPlayed, "all'umano non e' mai toccato giocare una carta");
check(await until(() => prop("endOverlay", "hidden") === false), "a fine partita il pannello finale non si vede");

{
  // Lungo la partita: ogni carta, il turno (con la vibrazione), le prese vinte e
  // l'esito di ogni round. I suoni della presa partono poco dopo: si aspettano.
  await sleep(400);
  const count = (cue) => cues.filter((c) => c === cue).length;
  const host = table.game.players.findIndex((p) => p.id === table.hostId);
  const rounds = table.game.results.length;
  const mineRows = table.game.results.map((r) => r.rows.find((row) => row.player_id === table.hostId));
  check(count("play:card") > rounds * 3, `carte sentite: ${count("play:card")} in ${rounds} round`);
  check(count("buzz:turn") >= rounds && count("play:turn") >= 1 && count("play:turn") <= count("buzz:turn"),
        `turni: ${count("play:turn")} suoni, ${count("buzz:turn")} vibrazioni`);
  const won = table.game.history.filter((t) => t.winner === host).length;
  check(won > 0 && count("play:trick") > 0 && count("play:trick") <= won, `prese vinte ${won}, suonate ${count("play:trick")}`);
  // Qui i round passano prima che la presa lasci il panno: l'esito del round si
  // prova a parte (partita speciale), qui solo che non suoni piu' del dovuto.
  check(count("play:hit") <= mineRows.filter((r) => r.delta > 0).length && count("buzz:hit") === count("play:hit")
        && count("play:miss") <= mineRows.filter((r) => r.delta < 0).length,
        `esiti dei round: ${count("play:hit")} centrati, ${count("play:miss")} mancati, su ${JSON.stringify(mineRows.map((r) => r.delta))}`);
}
check(prop("btnNewGame", "disabled") === false, "chi ha creato il tavolo non puo' tornare alla lobby");

{
  // Chi ha vinto si legge per bene, nella schermata e nel diario, anche in inglese:
  // "Vince Anna con 113 punti", non "Vince Anna (113 punti)". Le carte del diario
  // come sul tavolo: "9♣", non "9C".
  const diary = () => {
    created.length = 0;
    table.broadcast();
    return created.map((s) => s.textContent).filter((text) => typeof text === "string");
  };
  // A volte la partita finisce pari da sola: qui serve un vincitore solo (il pareggio e' piu' sotto).
  const [top, runnerUp] = table.game.standings();
  if (top.score === runnerUp.score) table.game.players.find((p) => p.id === top.id).score += 1;
  const [first, second] = table.game.standings();
  const best = first.score;
  let lines = diary();
  check(prop("endWinner", "textContent") === `Vince ${first.name} con ${best} punti`,
    `vincitore scritto male: ${prop("endWinner", "textContent")}`);
  check(lines.includes(`Partita finita. Vince ${first.name} con ${best} punti.`),
    `nel diario manca la riga del vincitore: ${lines.filter((l) => l.startsWith("Partita finita")).join(" | ")}`);
  check(lines.some((l) => / gioca (10|[2-9JQKA])[♣♠]\uFE0E\.$/.test(l)), "nel diario non c'e' nessuna carta col seme");
  // Cuori e quadri rossi come sulle carte: un <span> intorno al seme, il resto testo.
  check(created.some((s) => / gioca (10|[2-9JQKA])<span class="red-suit">[♥♦]\uFE0E<\/span>\.$/.test(String(s.innerHTML || ""))),
        "nel diario cuori e quadri non sono rossi");
  check(!lines.some((l) => / gioca (10|[2-9JQKA])[HDCS]\.$/.test(l)), "nel diario ci sono ancora i codici delle carte");

  I18N.toggle();
  lines = diary();
  check(prop("endWinner", "textContent") === `${first.name} wins with ${best} points`,
    `vincitore in inglese: ${prop("endWinner", "textContent")}`);
  check(lines.includes(`Game over. ${first.name} wins with ${best} points.`), "nel diario inglese manca la riga del vincitore");
  check(!lines.some((l) => l.includes("punti")), "nel diario inglese c'e' ancora «punti»");

  // Sulla targhetta: «1 pt», ma «2 pts».
  const meP = table.game.players.find((p) => !p.is_bot);
  const kept = meP.score;
  const plate = (score) => {
    meP.score = score;
    diary();
    const seat = created.find((s) => typeof s.className === "string" && s.className.startsWith("player-seat")
      && String(s.innerHTML).includes(meP.name));
    return String(seat && seat.innerHTML);
  };
  check(/>1 pt( ·|<)/.test(plate(1)) && />2 pts( ·|<)/.test(plate(2)),
        `in inglese i punti sulla targhetta non vanno: ${plate(1).match(/>[^<]*pt[^<]*</)}`);
  meP.score = kept;

  // Un pareggio: due nomi e il verbo al plurale, in tutte e due le lingue.
  const tied = table.game.players.find((p) => p.name === second.name);
  const before = tied.score;
  tied.score = best;
  lines = diary();
  const pair = [first.name, second.name].sort((a, b) => table.game.standings().findIndex((p) => p.name === a)
    - table.game.standings().findIndex((p) => p.name === b));
  check(prop("endWinner", "textContent") === `${pair[0]} and ${pair[1]} win with ${best} points`,
    `pareggio in inglese: ${prop("endWinner", "textContent")}`);
  I18N.toggle();
  diary();
  check(prop("endWinner", "textContent") === `Vincono ${pair[0]} e ${pair[1]} con ${best} punti`,
    `pareggio in italiano: ${prop("endWinner", "textContent")}`);
  tied.score = before;
  table.broadcast();
}

// "Torna alla lobby": il pannello finale deve sparire e la lobby deve restare libera.
click("btnLastTrick"); // anche il riquadro dell'ultima presa, se e' aperto
click("btnNewGame");
check(await until(() => prop("screenLobby", "hidden") === false), "non si e' tornati alla lobby");
check(prop("lastTrickOverlay", "hidden") === true, "il riquadro dell'ultima presa copre ancora la lobby");
check(prop("endOverlay", "hidden") === true, "il pannello della fine partita copre ancora la lobby");
check(prop("resultOverlay", "hidden") === true, "il pannello del round copre la lobby");
check(prop("bidPanel", "hidden") === true, "il pannello delle dichiarazioni copre la lobby");

// Dalla lobby si riparte, e in partita il pannello della fine non si vede piu'.
click("btnStart");
check(await until(() => prop("screenGame", "hidden") === false), "dopo la lobby la nuova partita non e' partita");
check(prop("endOverlay", "hidden") === true, "il pannello della fine partita e' rimasto aperto nella nuova partita");

/** La campagna nella home della scena: la riga corta e la barra. */
const shortCampaign = () => `${prop("campaignShort", "textContent")}, ${prop("campaignBarShort", "style").width}`;

/* ---------------------------------------------------------------- campagna */

{
  campaignModule = await import("../js/campaign.js"); // mette window.TRANS_CAMPAIGN
  // Chi non ha mai giocato: capitolo 1, nessuna stella, il pulsante dice «Inizia».
  localStore.delete("trans.campaign");
  loc.hash = "";
  loadApp();
  await sleep(10);
  check(prop("campaignChapter", "textContent") === "Capitolo 1 di 5" && prop("campaignMini", "textContent") === "0 stelle su 90"
        && prop("campaignCta", "textContent") === "Inizia",
        `campagna nuova in home: ${prop("campaignChapter", "textContent")} / ${prop("campaignMini", "textContent")} / ${prop("campaignCta", "textContent")}`);
  check(shortCampaign() === "Missione 1 di 30, 0%", `campagna nuova, in una riga: ${shortCampaign()}`);

  // Chi arriva dalla prima campagna (progressi v1): il primo capitolo di allora finito
  // con tutte le stelle. Le missioni ora stanno in capitoli diversi, ma stelle e premi
  // di allora restano.
  localStore.set("trans.campaign", JSON.stringify({
    v: 1,
    missions: Object.fromEntries(["prima-mano", "zero", "al-buio", "partita-circolo"]
      .map((id) => [id, { done: true, stars: [true, true], best: 50, tries: 1 }])),
  }));
  localStore.delete("trans.look");
  loc.hash = "";
  loadApp();
  await sleep(10);
  check(prop("campaignPanel", "hidden") === false, "in home manca il pannello della campagna");
  check(prop("btnStyle", "hidden") === false, "in home manca Personalizza in alto");
  check(prop("campaignMini", "textContent") === "12 stelle su 90" && prop("campaignCta", "textContent") === "Continua",
        `avanzamento in home: ${prop("campaignMini", "textContent")} / ${prop("campaignCta", "textContent")}`);
  check(prop("campaignChapter", "textContent") === "Capitolo 1 di 5" && prop("campaignNext", "textContent") === "Missione 2 · L'impiccato",
        `missione da giocare in home: ${prop("campaignChapter", "textContent")} / ${prop("campaignNext", "textContent")}`);
  check(shortCampaign() === "Missione 2 di 30, 13%", `campagna cominciata, in una riga: ${shortCampaign()}`);
  // Nella scena la home e' il tavolo dell'ambiente scelto, con chi aspetta.
  const homeIs = (scene) => prop("homeBack", "innerHTML") === SCENA.dietro(scene, 0, "h-") && prop("homeTable", "innerHTML") === SCENA.tavolo(scene, "h-")
    && prop("homePeople", "children").map((el) => el.dataset.mood).join() === SCENA.casa().map((p) => p.umore).join() && prop("homeFans", "children").length === SCENA.casa().length;
  check(homeIs("estate"), "la home non e' disegnata con l'ambiente di partenza");

  created.length = 0;
  click("btnCampaign");
  check(prop("screenCampaign", "hidden") === false && prop("screenHome", "hidden") === true, "«Apri la campagna» non apre la campagna");
  const isCard = (s) => typeof s.className === "string" && s.className.split(" ")[0] === "camp-mission";
  const cards = created.filter(isCard);
  check(cards.length === 30, `missioni nella schermata: ${cards.length}`);
  // Aperti il circolo e il torneo (dove ora sta "Al buio", gia' vinta); chiusi gli altri tre.
  check(cards.filter((c) => c.disabled === true).length === 18, "capitoli aperti sbagliati per chi arriva dalla prima campagna");

  // Le vetrine dei mazzi, in Premi: quattro, nell'ordine dei premi, ognuna con tre carte vere nel suo
  // stile. Solo il mazzo sbloccato ha la spunta; gli altri il lucchetto e come averli.
  const byClass = (name) => created.filter((s) => s.className === name);
  const deckTiles = created.filter((s) => s.dataset && s.dataset.value && !s.dataset.kind && (s.className === "got" || s.className === ""));
  check(deckTiles.map((s) => s.dataset.value + (s.className === "got" ? "*" : "")).join() === "quattro*,antiche,figure,oro",
        `vetrine dei mazzi in Premi: ${deckTiles.map((s) => s.dataset.value + (s.className === "got" ? "*" : "")).join()}`);
  check(byClass("deck-name").map((s) => s.textContent).join("|") === "Carte a quattro colori|Carte antiche|Carte con le figure|Carte d'oro",
        `nomi nelle vetrine: ${byClass("deck-name").map((s) => s.textContent).join("|")}`);
  check(byClass("deck-need").map((s) => s.textContent).join("|") === "Sbloccate|finisci «Il tavolo matto»|servono 60 ★|servono 90 ★",
        `condizioni nelle vetrine: ${byClass("deck-need").map((s) => s.textContent).join("|")}`);
  check(byClass("deck-badge").map((s) => (String(s.innerHTML).includes("<rect") ? "lucchetto" : "spunta")).join() === "spunta,lucchetto,lucchetto,lucchetto",
        "la spunta o il lucchetto non stanno sui mazzi giusti");
  // Le vetrine piu' il premio sulla mappa dei due capitoli che regalano un mazzo (compiti e tavolo matto).
  const fans = byClass("deck-fan");
  check(fans.map((s) => s.dataset.cards).sort().join() === "antiche,antiche,figure,oro,quattro,quattro",
        `ventagli di prova: ${fans.map((s) => s.dataset.cards).sort().join()}`);
  check(fans.every((s) => s["attr:aria-hidden"] === "true"), "i ventagli di prova non sono nascosti a chi usa un lettore di schermo");
  // Il mazzo con le figure si prova su re, donna e fante (le sole carte col disegno), gli altri su asso, donna e otto.
  const drawn = (rank) => created.filter((s) => String(s.innerHTML).includes(`href="#fig-${rank}"`)).length;
  check(drawn("K") === 1 && drawn("J") === 1 && drawn("Q") === 6,
        `carte di prova: re ${drawn("K")}, fante ${drawn("J")}, donne ${drawn("Q")} (attesi 1, 1, 6)`);
  check(created.filter((s) => s.dataset && ["AS", "8C"].includes(s.dataset.card)).length === 10,
        "le carte di prova degli altri mazzi non sono asso e otto");

  // Personalizza: solo i premi sbloccati, e quello scelto si applica subito.
  const pick = (text) => {
    // Solo quello che si tocca: un testo uguale in una didascalia non e' un pulsante.
    const button = created.filter((s) => s.textContent === text && typeof s.onclick === "function").pop();
    if (button) { created.length = 0; button.onclick(); }
    return !!button;
  };
  // Personalizza sta in alto, accanto a Regole: in home e nella campagna, non a un tavolo.
  check(prop("btnStyle", "hidden") === false, "nella campagna manca Personalizza in alto");
  created.length = 0;
  click("btnStyle");
  check(prop("styleOverlay", "hidden") === false, "«Personalizza» non si apre");
  // Tavoli e titoli non ancora sbloccati non si vedono. I mazzi si': col lucchetto, per guardarli.
  check(!created.some((s) => ["Tavolo bordeaux", "Tavolo oro nero", "Maestro di Dichiaro", "Leggenda"].includes(s.textContent)),
        "in Personalizza c'e' un tavolo o un titolo non ancora sbloccato");
  const lockedDecks = () => created.filter((s) => typeof s.className === "string" && s.className.startsWith("ghost locked"));
  check(lockedDecks().map((b) => b.dataset.value).join() === "antiche,figure,oro", `mazzi col lucchetto: ${lockedDecks().map((b) => b.dataset.value).join()}`);
  check(lockedDecks().map((b) => b["attr:aria-label"]).join("|") === "Carte antiche, finisci «Il tavolo matto»|Carte con le figure, servono 60 ★|Carte d'oro, servono 90 ★",
        `etichette dei mazzi col lucchetto: ${lockedDecks().map((b) => b["attr:aria-label"]).join("|")}`);
  check(lockedDecks().every((b) => b["attr:aria-pressed"] === "false") && lockedDecks().every((b) => String(b.className) === "ghost locked"),
        "all'inizio un mazzo col lucchetto risulta gia' guardato");
  check(created.filter((s) => s.textContent === "Carte a quattro colori" && s.className.startsWith("ghost") && !s.className.includes("locked")).length === 1,
        "il mazzo sbloccato non e' un pulsante normale");
  check(prop("previewNote", "hidden") === true && prop("previewPlate", "hidden") === false, "aprendo Personalizza l'avviso dell'anteprima c'e' gia'");

  // Un tocco su un mazzo non tuo lo mostra sul tavolo di prova, con come averlo; non cambia quello che hai scelto.
  const look0 = localStore.get("trans.look");
  const cards0 = rootStore.dataset.cards;
  focused.length = 0;
  check(pick("Carte con le figure"), "in Personalizza manca il mazzo con le figure, col lucchetto");
  check(rootStore.dataset.cards === "figure", `guardando le figure il tavolo di prova ha ${rootStore.dataset.cards}`);
  // I pulsanti si ridisegnano a ogni tocco: il fuoco da tastiera deve tornare sul mazzo toccato.
  check(focused.length === 1 && focused[0].dataset.value === "figure" && focused[0].className === "ghost locked peek",
        `dopo il tocco il fuoco non e' sul mazzo guardato: ${focused.map((f) => f.dataset.value + ":" + f.className).join()}`);
  check(localStore.get("trans.look") === look0, "guardare un mazzo cambia la scelta salvata");
  check(prop("previewNote", "hidden") === false && prop("previewPlate", "hidden") === true && prop("previewNeed", "textContent") === "servono 60 ★",
        `avviso dell'anteprima: ${prop("previewNote", "hidden")} / ${prop("previewPlate", "hidden")} / ${prop("previewNeed", "textContent")}`);
  check(lockedDecks().map((b) => `${b.dataset.value}:${b.className}:${b["attr:aria-pressed"]}`).join() === "antiche:ghost locked:false,figure:ghost locked peek:true,oro:ghost locked:false",
        `solo il mazzo guardato e' evidenziato: ${lockedDecks().map((b) => `${b.dataset.value}:${b.className}:${b["attr:aria-pressed"]}`).join()}`);
  // Un altro mazzo non tuo prende il posto del primo.
  check(pick("Carte d'oro") && rootStore.dataset.cards === "oro" && prop("previewNeed", "textContent") === "servono 90 ★",
        `dalle figure all'oro: ${rootStore.dataset.cards} / ${prop("previewNeed", "textContent")}`);
  check(pick("Carte antiche") && rootStore.dataset.cards === "antiche" && prop("previewNeed", "textContent") === "finisci «Il tavolo matto»",
        `dall'oro alle antiche: ${rootStore.dataset.cards} / ${prop("previewNeed", "textContent")}`);
  // Secondo tocco sullo stesso: si smette di guardare e tutto torna com'era.
  check(pick("Carte antiche") && rootStore.dataset.cards === cards0 && prop("previewNote", "hidden") === true && prop("previewPlate", "hidden") === false
        && lockedDecks().every((b) => b.className === "ghost locked"),
        `secondo tocco: ${rootStore.dataset.cards} / ${prop("previewNote", "hidden")}`);
  // Chiudere Personalizza guardando un mazzo (pulsante, Esc) non lo lascia addosso, ne' lo salva.
  pick("Carte d'oro");
  click("btnCloseStyle");
  check(rootStore.dataset.cards === cards0 && localStore.get("trans.look") === look0 && prop("styleOverlay", "hidden") === true,
        `chiudendo con un mazzo guardato: ${rootStore.dataset.cards} / ${localStore.get("trans.look")}`);
  created.length = 0;
  click("btnStyle");
  check(prop("previewNote", "hidden") === true && lockedDecks().every((b) => b.className === "ghost locked") && rootStore.dataset.cards === cards0,
        "riaprendo Personalizza l'anteprima di prima e' ancora accesa");
  pick("Carte con le figure");
  check(rootStore.dataset.cards === "figure", "guardare le figure, la seconda volta");
  for (const fn of listeners.keydown || []) fn({ key: "Escape", preventDefault() {} });
  check(rootStore.dataset.cards === cards0 && prop("styleOverlay", "hidden") === true && localStore.get("trans.look") === look0,
        `Esc con un mazzo guardato: ${rootStore.dataset.cards} / ${prop("styleOverlay", "hidden")}`);
  // Toccare lo sfondo chiude come il pulsante; toccare dentro il riquadro no.
  created.length = 0;
  click("btnStyle");
  pick("Carte d'oro");
  prop("styleOverlay", "onclick")({ target: {} });
  check(prop("styleOverlay", "hidden") === false && rootStore.dataset.cards === "oro", "toccando dentro il riquadro Personalizza si chiude o perde l'anteprima");
  prop("styleOverlay", "onclick")({ target: element("styleOverlay") });
  check(prop("styleOverlay", "hidden") === true && rootStore.dataset.cards === cards0 && localStore.get("trans.look") === look0,
        `toccando lo sfondo con un mazzo guardato: ${rootStore.dataset.cards} / ${prop("styleOverlay", "hidden")}`);
  created.length = 0;
  click("btnStyle");
  // In inglese: etichette e avviso nella lingua; cambiando lingua l'anteprima resta, tradotta.
  created.length = 0;
  I18N.setLang("en");
  check(lockedDecks().map((b) => b["attr:aria-label"]).join("|") === "Vintage cards, finish “The mad table”|Picture cards, needs 60 ★|Golden cards, needs 90 ★",
        `etichette in inglese: ${lockedDecks().map((b) => b["attr:aria-label"]).join("|")}`);
  check(pick("Golden cards") && prop("previewNeed", "textContent") === "needs 90 ★", `avviso in inglese: ${prop("previewNeed", "textContent")}`);
  created.length = 0;
  I18N.setLang("it");
  check(prop("previewNote", "hidden") === false && prop("previewNeed", "textContent") === "servono 90 ★" && rootStore.dataset.cards === "oro",
        `cambiando lingua con un mazzo guardato: ${prop("previewNeed", "textContent")} / ${rootStore.dataset.cards}`);
  click("btnCloseStyle");
  created.length = 0;
  click("btnStyle");

  // L'ambiente del tavolo: due pulsanti, quello scelto si applica subito e resta su questo dispositivo.
  const scenes = () => created.filter((s) => typeof s.className === "string" && s.className.split(" ")[0] === "scene-btn").slice(-2);
  const scenesNow = () => scenes().map((s) => `${s.dataset.value}:${s.className.includes("active")}:${s["attr:aria-pressed"]}`).join();
  check(rootStore.dataset.scena === "estate" && scenesNow() === "estate:true:true,circolo:false:false",
        `ambiente di partenza: ${rootStore.dataset.scena} / ${scenesNow()}`);
  check(String(scenes()[1].innerHTML).includes("Il circolo dal vivo"), `il pulsante non dice come si chiama l'ambiente: ${String(scenes()[1].innerHTML).slice(-60)}`);
  focused.length = 0;
  scenes()[1].onclick();
  check(localStore.get("trans.scena") === "circolo" && rootStore.dataset.scena === "circolo" && scenesNow() === "estate:false:false,circolo:true:true",
        `scegliendo il circolo: ${localStore.get("trans.scena")} / ${rootStore.dataset.scena} / ${scenesNow()}`);
  check(focused.length === 1 && focused[0].dataset.value === "circolo", "dopo la scelta il fuoco non e' sull'ambiente toccato");
  check(homeIs("circolo"), "cambiando ambiente la home resta quella di prima, o ci si siede altra gente");
  // In ufficio niente scena, e uscendo torna quella scelta.
  click("btnOffice");
  check(!("scena" in rootStore.dataset), "in modalita' ufficio resta l'ambiente disegnato");
  click("btnStyle");
  check(prop("sceneGroup", "hidden") === true, "in modalita' ufficio Personalizza fa scegliere un ambiente che non si vede");
  click("btnOffice");
  check(rootStore.dataset.scena === "circolo", `uscendo dall'ufficio: ${rootStore.dataset.scena}`);
  // Una scelta che non esiste (un ambiente tolto, un valore scritto male) vale come quella di partenza.
  localStore.set("trans.scena", "constructor");
  click("btnStyle");
  check(prop("sceneGroup", "hidden") === false && scenesNow() === "estate:true:true,circolo:false:false", `con un ambiente inventato: ${scenesNow()}`);
  scenes()[1].onclick();

  // Scegliere un mazzo tuo mentre se ne guarda un altro: vale la scelta, l'anteprima si chiude.
  pick("Carte d'oro");
  check(pick("Tavolo blu notte") && pick("Carte a quattro colori") && pick("Giocatore di circolo"), "in Personalizza mancano i premi sbloccati");
  const look = JSON.parse(localStore.get("trans.look") || "{}");
  check(look.felt === "notte" && look.cards === "quattro" && look.title === "circolo", `premi scelti non salvati: ${JSON.stringify(look)}`);
  check(prop("screenHome", "dataset").felt === "notte", "in home il tavolo non ha il colore scelto");
  check(rootStore.dataset.cards === "quattro", "lo stile delle carte scelto non si applica");
  check(prop("previewNote", "hidden") === true && lockedDecks().every((b) => b.className === "ghost locked"),
        "scegliendo un mazzo tuo l'anteprima dell'altro resta accesa");
  click("btnCloseStyle");

  // Una missione del secondo capitolo: riquadro, partita offline, esito salvato.
  const card = cards.find((c) => String(c.innerHTML).includes("Mani pulite"));
  card.onclick();
  check(prop("missionOverlay", "hidden") === false && prop("missionTitle", "textContent") === "Mani pulite",
        "la missione non apre il suo riquadro");
  click("btnMissionStart");
  check(await until(() => prop("screenGame", "hidden") === false), "la missione non parte");
  check(String(prop("chipGoal", "textContent")).startsWith("🎯 Prendi al massimo 4 prese") && prop("chipGoal", "hidden") === false
        && prop("chipRoom", "hidden") === true, `obiettivo in alto: ${prop("chipGoal", "textContent")}`);

  // Toccando l'obiettivo: obiettivo e stelle, nessuno ancora riuscito prima della fine del primo round.
  const goalsShown = () => created.filter((s) => typeof s.textContent === "string" && /^[★☆] /.test(s.textContent))
    .map((s) => (s.className === "done" ? "+" : "-") + s.textContent.slice(2));
  created.length = 0;
  click("chipGoal");
  check(prop("goalsOverlay", "hidden") === false && prop("goalsTitle", "textContent") === "Mani pulite",
        "toccando l'obiettivo non si apre il riquadro della missione");
  check(JSON.stringify(goalsShown()) === JSON.stringify(["-Prendi al massimo 4 prese in tutto", "-Prendine al massimo 2", "-Vinci la partita"]),
        `obiettivo e stelle prima del primo round: ${goalsShown()}`);
  check(String(prop("goalsNote", "textContent")).startsWith("Come stanno andando si vede dalla fine del primo round"),
        `nota prima del primo round: ${prop("goalsNote", "textContent")}`);
  // Il tavolo dice com'e' andata finora: il riquadro aperto si aggiorna.
  created.length = 0;
  campaignHandlers.onMessage({ type: "campaign_progress", mission: "mani-pulite", rounds: 1, goal: true, stars: [false, true] });
  check(JSON.stringify(goalsShown()) === JSON.stringify(["+Prendi al massimo 4 prese in tutto", "-Prendine al massimo 2", "+Vinci la partita"]),
        `obiettivo e stelle dopo un round: ${goalsShown()}`);
  check(String(prop("goalsNote", "textContent")).startsWith("★ = riuscito se la partita finisse adesso"),
        `nota dopo un round: ${prop("goalsNote", "textContent")}`);
  created.length = 0;
  campaignHandlers.onMessage({ type: "campaign_progress", mission: "zero", rounds: 2, goal: false, stars: [false, false] });
  check(goalsShown().length === 0, "il riquadro prende lo stato di un'altra missione");
  click("btnCloseGoals");
  check(prop("goalsOverlay", "hidden") === true, "il riquadro degli obiettivi non si chiude");
  click("chipGoal");
  for (const fn of listeners.keydown || []) fn({ key: "Escape", preventDefault() {} });
  check(prop("goalsOverlay", "hidden") === true, "Esc non chiude il riquadro degli obiettivi");
  // Resta aperto mentre si gioca: lo aggiornano i messaggi veri del tavolo (si riparte da zero).
  click("chipGoal");
  campaignHandlers.onMessage({ type: "campaign_progress", mission: "mani-pulite", rounds: 0, goal: false, stars: [false, false] });
  check(String(prop("goalsNote", "textContent")).startsWith("Come stanno andando"), "il riquadro non torna allo stato iniziale");
  check(rootStore.dataset.felt === "notte", "nella missione il tavolo non ha il colore scelto");
  check(prop("scenaBack", "innerHTML") === SCENA.dietro("circolo", 3) && prop("scenaTable", "innerHTML") === SCENA.tavolo("circolo"),
        "nella missione il tavolo non e' disegnato con l'ambiente scelto");
  check(prop("screenGame", "classes").has("con-3") && prop("scenaPeople", "children").length === 3 && prop("scenaSelf", "children").length === 1,
        `intorno al tavolo: ${prop("scenaPeople", "children").length} avversari e ${prop("scenaSelf", "children").length} di noi`);
  check(prop("btnStyle", "hidden") === true, "durante la partita Personalizza occupa la barra in alto");
  const table = campaignLink.table;
  // Un ridisegno senza novita' lascia dov'erano carte e targhette: rifarle e' quasi tutto il lavoro del telefono.
  {
    await sleep(1200); // le carte hanno finito di arrivare dal mazzo
    const now = (id) => [...prop(id, "children")];
    const redraw = async () => { table.broadcast(); await sleep(20); };
    await redraw();
    const before = { hand: now("hand"), scores: now("scoreTable"), log: now("log") };
    await redraw();
    for (const [id, was] of [["hand", before.hand], ["scoreTable", before.scores], ["log", before.log]]) {
      check(was.length > 0 && now(id).length === was.length && now(id).every((el, i) => el === was[i]), `un ridisegno senza novita' rifa' #${id}`);
    }
    // Quello che cambia davvero (qui il nome delle carte per chi ascolta, in inglese) si rifa'.
    I18N.setLang("en");
    check(now("hand").every((el, i) => el !== before.hand[i] && / of /.test(el.__store["attr:aria-label"])), "cambiando lingua le carte in mano restano quelle di prima");
    I18N.setLang("it");
  }
  check(JSON.stringify(table.seats[0].look) === JSON.stringify({ title: "circolo", felt: "notte" }),
        `il tavolo non ha ricevuto i premi da mostrare: ${JSON.stringify(table.seats[0].look)}`);
  check(table.seats.slice(1).map((s) => s.name).join() === "Il Ragioniere,La Professoressa,Il Conte", "avversari della missione sbagliati");

  let guard = 0;
  while (!table.game.isOver) {
    if (++guard > 5000) throw new Error("la missione non finisce");
    const game = table.game;
    if (game.phase === "round_over") { campaignLink.send({ type: "next_round" }); continue; }
    bots.act(game, game.currentActor()); // anche al posto di chi gioca
    table.broadcast();
  }
  check(await until(() => prop("campResultOverlay", "hidden") === false), "a fine missione non compare l'esito");
  check(prop("endOverlay", "hidden") === true, "in missione compare anche il pannello normale di fine partita");
  const saved = JSON.parse(localStore.get("trans.campaign")).missions["mani-pulite"];
  check(saved && saved.tries === 1, "l'esito della missione non e' stato salvato");
  check(prop("campResultTitle", "textContent") === (saved.done ? "Missione compiuta!" : "Missione non riuscita"),
        "il titolo dell'esito non corrisponde a quello salvato");
  check(prop("btnCampNext", "hidden") === false, "dopo una missione aperta manca «Prossima missione»");
  // Le tre stelle (obiettivo e due bonus) accese come quelle salvate, la classifica
  // con te in evidenza, e un solo pulsante d'oro: avanti se vinta, «Riprova» se persa.
  const starRows = created.filter((s) => /^(lit )?s[123]$/.test(s.className)).slice(-3);
  check(starRows.length === 3 && starRows.map((s) => s.className.startsWith("lit ")).join() === [saved.done, ...saved.stars].join(),
        `stelle all'esito: ${starRows.map((s) => s.className)} invece di ${[saved.done, ...saved.stars]}`);
  const rankRows = created.filter((s) => /^<span>\d+\. /.test(s.innerHTML));
  const lastRank = rankRows.slice(rankRows.findLastIndex((s) => s.innerHTML.startsWith("<span>1. ")));
  check(lastRank.length > 1 && lastRank.filter((s) => s.className === "me").map((s) => s.innerHTML.includes(". Luigi<")).join() === "true",
        `classifica all'esito senza te in evidenza: ${lastRank.map((s) => s.className + " " + s.innerHTML)}`);
  check(prop("btnCampNext", "className") === (saved.done ? "primary" : "ghost")
        && prop("btnCampRetry", "className") === (saved.done ? "ghost" : "primary"),
        `pulsante d'oro all'esito: avanti ${prop("btnCampNext", "className")}, riprova ${prop("btnCampRetry", "className")}`);

  check(String(prop("goalsNote", "textContent")).startsWith("★ = riuscito"), "durante la missione il riquadro aperto non si aggiorna");

  // Chiudere il torneo sblocca un titolo e un panno: all'esito si vede il panno,
  // che e' il premio piu' bello da guardare, con i nomi di tutti e due.
  const keep = ["trans.campaign", "trans.look"].map((k) => [k, localStore.get(k)]);
  const almost = JSON.parse(localStore.get("trans.campaign"));
  for (const m of campaignModule.MISSIONS.filter((m) => m.chapter === "torneo")) {
    almost.missions[m.id] = { done: true, stars: [false, false], best: 30, tries: 1 };
  }
  delete almost.missions["mani-pulite"];
  localStore.set("trans.campaign", JSON.stringify(almost));
  // Persa: niente premio, la prossima resta li' accanto ma l'oro va a «Riprova».
  campaignHandlers.onMessage({ type: "campaign_result", mission: "mani-pulite", goal: false, stars: [false, false], score: 5, margin: -20, won: false });
  check(prop("campResultPrize", "hidden") === true && prop("btnCampNext", "hidden") === false
        && prop("btnCampNext", "className") === "ghost" && prop("btnCampRetry", "className") === "primary",
        `missione persa: premio nascosto ${prop("campResultPrize", "hidden")}, avanti ${prop("btnCampNext", "className")}, riprova ${prop("btnCampRetry", "className")}`);
  campaignHandlers.onMessage({ type: "campaign_result", mission: "mani-pulite", goal: true, stars: [false, false], score: 30, margin: 1, won: true });
  check(prop("campResultPrize", "hidden") === false && prop("campResultKicker", "textContent") === "Hai sbloccato"
        && prop("campResultUnlocked", "textContent") === "Campione del torneo, Tavolo bordeaux",
        `premio all'esito: ${prop("campResultKicker", "textContent")} / ${prop("campResultUnlocked", "textContent")}`);
  check(String(prop("campResultArt", "innerHTML")).includes('class="won-art won-felt" data-felt="bordeaux"'),
        `il premio mostrato non e' il panno: ${prop("campResultArt", "innerHTML")}`);
  check(prop("btnCampNext", "className") === "primary" && prop("btnCampRetry", "className") === "ghost",
        `missione vinta: avanti ${prop("btnCampNext", "className")}, riprova ${prop("btnCampRetry", "className")}`);
  for (const [k, v] of keep) v === undefined ? localStore.delete(k) : localStore.set(k, v);

  click("btnCampBack");
  check(prop("screenCampaign", "hidden") === false && prop("campResultOverlay", "hidden") === true,
        "«Campagna» non riporta alla campagna");
  check(prop("goalsOverlay", "hidden") === true, "fuori dalla missione resta aperto il riquadro degli obiettivi");
  check(!("felt" in rootStore.dataset), "fuori dal tavolo resta il colore del tavolo");

  // "Esci" durante una missione: si torna alla campagna, non alla home.
  created.length = 0;
  renderCampaignAgain();
  const again = created.filter(isCard).find((c) => String(c.innerHTML).includes("Prima mano"));
  again.onclick();
  const pidBefore = localStore.get("trans.pid");
  historyCalls.length = 0;
  click("btnMissionStart");
  check(await until(() => prop("screenGame", "hidden") === false), "la seconda missione non parte");
  click("btnLeave");
  check(prop("screenCampaign", "hidden") === false && prop("screenHome", "hidden") === true,
        "«Esci» in missione non torna alla campagna");
  // Una missione non e' un tavolo a cui tornare: ne' id salvato, ne' codice nell'indirizzo.
  check(localStore.get("trans.pid") === pidBefore && historyCalls.length === 0,
        "la missione ha salvato un id o scritto un codice di tavolo nell'indirizzo");
}

{
  // Il gesto nascosto: sette tocchi sul titolo "Campagna", con conferma.
  const stars = () => campaignModule.totalStars(campaignModule.parseProgress(localStore.get("trans.campaign") || ""));
  const tap = (n) => { for (let i = 0; i < n; i++) click("campTitle"); };
  const before = stars();
  globalThis.confirm = () => true;
  tap(6);
  check(stars() === before, "sei tocchi bastano gia' a sbloccare tutto");
  globalThis.confirm = () => false;
  tap(7);
  check(stars() === before, "rifiutando la conferma la campagna e' cambiata lo stesso");
  globalThis.confirm = () => true;
  tap(7);
  check(stars() === campaignModule.STAR_TOTAL, "sette tocchi e conferma non sbloccano tutto");
  check(prop("campaignMini", "textContent") === "90 stelle su 90" && prop("campaignChapter", "textContent") === "Capitolo 5 di 5",
        `dopo lo sblocco la home mostra ancora i vecchi progressi: ${prop("campaignMini", "textContent")} / ${prop("campaignChapter", "textContent")}`);
  check(shortCampaign() === "Tutte le missioni vinte, 100%", `campagna finita, in una riga: ${shortCampaign()}`);
  // Tutte vinte ma non tutte a tre stelle: la riga corta conta le stelle, come la barra.
  const all = localStore.get("trans.campaign"), some = JSON.parse(all);
  for (const id of ["prima-mano", "zero"]) some.missions[id].stars = [false, false];
  localStore.set("trans.campaign", JSON.stringify(some));
  renderCampaignAgain();
  click("btnCampHome");
  check(shortCampaign() === "86 stelle su 90, 96%", `tutte vinte ma non tutte le stelle: ${shortCampaign()}`);
  localStore.set("trans.campaign", all);

  // Una missione dei compiti: le note nella scheda, e in mano le carte del compito col sigillo.
  created.length = 0;
  renderCampaignAgain();
  const tasks = created.filter((s) => typeof s.className === "string" && s.className.startsWith("camp-mission"))
    .find((c) => String(c.innerHTML).includes("Due compiti"));
  tasks.onclick();
  check(prop("missionOverlay", "hidden") === false && prop("missionNotes", "hidden") === false, "la scheda dei compiti non ha le note");
  const notes = created.filter((s) => s.textContent && String(s.textContent).startsWith("Le carte del compito ti arrivano"));
  check(notes.length === 1 && notes[0].textContent.includes("Asso di picche, Donna di picche"),
        `nota delle carte del compito: ${notes.map((n) => n.textContent)}`);
  created.length = 0;
  click("btnMissionStart");
  check(await until(() => prop("screenGame", "hidden") === false), "la missione dei compiti non parte");
  check(await until(() => created.some((s) => s.dataset && s.dataset.card === "AS")), "in mano non compare l'Asso di picche");
  const marked = created.filter((s) => s.dataset && ["AS", "QS"].includes(s.dataset.card));
  check(marked.length >= 2 && marked.every((s) => s.className.split(" ").includes("task") && String(s.innerHTML).includes("task-mark")),
        "le carte del compito in mano non hanno il sigillo");
  check(marked.some((s) => s["attr:aria-label"] === "Asso di picche, carta del compito"), "il lettore di schermo non dice che e' la carta del compito");
  // Re, donne e fanti portano la figura (si vede solo col mazzo delle figure); le altre carte no.
  const queen = marked.find((s) => s.dataset.card === "QS");
  const ace = marked.find((s) => s.dataset.card === "AS");
  check(queen && queen.className.split(" ").includes("court") && String(queen.innerHTML).includes('href="#fig-Q"')
        && String(queen.innerHTML).includes('href="#fig-medal-S"'), `la donna di picche non ha la figura: ${queen && queen.innerHTML}`);
  check(ace && !ace.className.split(" ").includes("court") && !String(ace.innerHTML).includes("figure"),
        "l'asso ha la figura come le carte di corte");
  const others = created.filter((s) => s.dataset && /^[2-9JQKA1]/.test(s.dataset.card || "") && !["AS", "QS"].includes(s.dataset.card));
  check(others.length > 0 && others.every((s) => !s.className.split(" ").includes("task")), "il sigillo finisce anche su carte che non sono del compito");
  click("btnLeave");
  check(prop("screenCampaign", "hidden") === false, "«Esci» dai compiti non torna alla campagna");

  // Vinto il gran finale non c'e' una prossima missione, e «Riprova» non e' d'oro.
  created.length = 0;
  renderCampaignAgain();
  const last = campaignModule.MISSIONS[campaignModule.MISSIONS.length - 1];
  created.filter((s) => typeof s.className === "string" && s.className.startsWith("camp-mission")).find((c) => String(c.innerHTML).includes("Il gran finale")).onclick();
  click("btnMissionStart");
  check(await until(() => prop("screenGame", "hidden") === false), "il gran finale non parte");
  // Con meno animazioni le stelle compaiono insieme: un tintinnio solo (niente premio: era gia' tutto sbloccato).
  globalThis.matchMedia = (q) => ({ matches: q === "(prefers-reduced-motion: reduce)" });
  cues.length = 0;
  catchLater(() => campaignHandlers.onMessage({ type: "campaign_result", mission: last.id, goal: true, stars: [true, true], score: 90, margin: 30, won: true }));
  delete globalThis.matchMedia;
  check(JSON.stringify(cues.filter((c) => c === "play:star" || c === "play:unlock")) === '["play:star"]',
        `esito con meno animazioni: ${cues}`);
  check(prop("campResultOverlay", "hidden") === false && prop("btnCampNext", "hidden") === true && prop("btnCampRetry", "className") === "ghost",
        `dopo il gran finale: prossima nascosta ${prop("btnCampNext", "hidden")}, riprova ${prop("btnCampRetry", "className")}`);
  click("btnCampBack");
  check(prop("screenCampaign", "hidden") === false, "dopo il gran finale «Campagna» non torna alla campagna");

  // La sessantesima stella sblocca le figure: all'esito il re disegnato, poi il mazzo in Personalizza.
  const before60 = ["trans.campaign", "trans.look"].map((k) => [k, localStore.get(k)]);
  const fiftyNine = campaignModule.completeProgress();
  let off = campaignModule.STAR_TOTAL - 59;
  for (const m of campaignModule.MISSIONS) for (let i = 0; i < 2; i++) if (off > 0) { fiftyNine.missions[m.id].stars[i] = false; off--; }
  localStore.set("trans.campaign", JSON.stringify(fiftyNine));
  check(stars() === 59, `stelle prima della sessantesima: ${stars()}`);
  created.length = 0;
  renderCampaignAgain();
  const first = campaignModule.MISSIONS[0];
  created.filter((s) => typeof s.className === "string" && s.className.startsWith("camp-mission")).find((c) => String(c.innerHTML).includes(first.title[0])).onclick();
  click("btnMissionStart");
  check(await until(() => prop("screenGame", "hidden") === false), "la missione della sessantesima stella non parte");
  cues.length = 0;
  let early = [];
  const delays = catchLater(() => {
    campaignHandlers.onMessage({ type: "campaign_result", mission: first.id, goal: true, stars: [true, false], score: 40, margin: 5, won: true });
    early = cues.filter((c) => c === "play:star" || c === "play:unlock");
  });
  // Due stelle accese (obiettivo e prima bonus): due tintinnii mentre si accendono, poi il premio.
  const shine = cues.filter((c) => c === "play:star" || c === "play:unlock");
  check(early.length === 0 && JSON.stringify(shine) === '["play:star","play:star","play:unlock"]',
        `esito con due stelle e un premio: subito ${early}, poi ${shine}`);
  check(delays.length === 3 && delays[0] >= 150 && delays[0] < delays[1] && delays[1] < delays[2],
        `le stelle suonano tutte insieme o prima di accendersi: ${delays}`);
  check(stars() === 60 && prop("campResultUnlocked", "textContent") === "Carte con le figure",
        `con 60 stelle: ${stars()} / ${prop("campResultUnlocked", "textContent")}`);
  check(String(prop("campResultArt", "innerHTML")).includes('data-style="figure"') && String(prop("campResultArt", "innerHTML")).includes('href="#fig-K"'),
        `il premio delle figure non mostra il re disegnato: ${prop("campResultArt", "innerHTML")}`);
  click("btnCampBack");
  created.length = 0;
  click("btnStyle");
  const figureButton = created.filter((s) => s.textContent === "Carte con le figure").pop();
  check(!!figureButton, "con 60 stelle in Personalizza manca il mazzo con le figure");
  if (figureButton) figureButton.onclick();
  check(rootStore.dataset.cards === "figure" && JSON.parse(localStore.get("trans.look") || "{}").cards === "figure",
        `il mazzo con le figure non si applica: ${rootStore.dataset.cards} / ${localStore.get("trans.look")}`);
  click("btnCloseStyle");
  for (const [k, v] of before60) v === undefined ? localStore.delete(k) : localStore.set(k, v);

  // Dalla missione alla lobby contro i bot, senza riaprire l'app: in alto niente obiettivo.
  click("btnCampHome");
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false), "dopo una missione la lobby contro i bot non si apre");
  check(prop("chipRoom", "hidden") === false && prop("chipGoal", "hidden") === true,
        "nella lobby dopo una missione resta in alto l'obiettivo");
  click("btnLeave");
  click("btnCampaign");

  tap(7);
  check(stars() === 0 && !localStore.get("trans.look")?.includes("quattro"), "con tutto sbloccato il gesto non riparte da zero");
}

/* -------------------------------------------------- uscire, cadere, rientrare */

{
  // La rete finta di questa parte: si annota ogni collegamento, e lo si fa cadere a mano.
  const network = window.TRANS_TRANSPORT.create;
  const links = [];
  window.TRANS_TRANSPORT.create = (handlers) => {
    const link = { handlers, sent: [], closed: false, send(m) { link.sent.push(m); }, close() { link.closed = true; } };
    links.push(link);
    return link;
  };
  const before = [...localStore];
  const asked = [];
  let answer = false;
  globalThis.confirm = (text) => { asked.push(text); return answer; };
  const saved = () => JSON.parse(localStore.get("trans.room") || "null");
  const reopen = async () => { stores = new Map(); loc.hash = ""; loadApp(); await sleep(10); };

  // Gli ingressi li blocca solo chi ha creato il tavolo; gli altri leggono che sono bloccati.
  {
    await reopen();
    element("playerName").value = "Luigi";
    click("btnCreate");
    const link = links.pop();
    const mine = new Table("WXYZ");
    const me = mine.join(null, "Luigi", () => {});
    const show = (id) => link.handlers.onMessage(mine.snapshotFor(id));
    show(me.id);
    check(prop("btnLock", "hidden") === false && prop("btnLock", "textContent") === "Blocca gli ingressi" && prop("lobbyLocked", "hidden") === true
          && prop("lobbyOpen", "hidden") === false, "in lobby manca «Blocca gli ingressi»");
    click("btnLock");
    check(JSON.stringify(link.sent.at(-1)) === '{"type":"set_locked","on":true}', `«Blocca gli ingressi» manda ${JSON.stringify(link.sent.at(-1))}`);
    mine.setLocked(me.id, true);
    show(me.id);
    check(prop("btnLock", "textContent") === "Sblocca gli ingressi" && prop("lobbyLocked", "hidden") === false && prop("lobbyOpen", "hidden") === true,
          "a ingressi bloccati la lobby dice ancora di condividere il codice");
    click("btnLock");
    check(link.sent.at(-1).on === false, "«Sblocca gli ingressi» non sblocca");
    show(mine.join(me.id, "Luigi", () => {}, me.secret) && "un ospite");
    check(prop("btnLock", "hidden") === true, "un ospite vede «Blocca gli ingressi»");
    click("btnLeave");
  }

  // Il tavolo e' di Anna; Luigi entra col codice.
  const annas = new Table("ABCD");
  const anna = annas.join(null, "Anna", () => {});
  const luigi = annas.join(null, "Luigi", () => {});
  const enters = (link) => {
    link.handlers.onOpen();
    link.handlers.onMessage({ type: "welcome", room: "ABCD", player_id: luigi.id, secret: luigi.secret, name: "Luigi" });
    link.handlers.onMessage(annas.snapshotFor(luigi.id));
  };
  localStore.delete("trans.room");
  localStore.set("trans.name", "Luigi");
  await reopen();
  check(links.length === 0, "senza un tavolo lasciato a meta' l'app si collega da sola");
  element("playerName").value = "Luigi";
  element("codeJoin").value = "abcd";
  click("btnJoin");
  enters(links[0]);
  check(saved()?.[0] === "ABCD", `il codice del tavolo di Anna non resta sul telefono: ${localStore.get("trans.room")}`);
  click("btnLeave");
  check(asked.length === 0 && prop("screenHome", "hidden") === false && saved() === null,
        `dalla lobby di un altro si esce senza domande, e il tavolo si dimentica: ${asked} / ${localStore.get("trans.room")}`);

  // A partita in corso cade la rete: resta il tavolo, con l'avviso, e si rientra da soli.
  click("btnJoin");
  annas.start(anna.id);
  enters(links[1]);
  check(prop("screenGame", "hidden") === false && prop("connBanner", "hidden") !== false, "la partita da ospite non parte");
  links[1].handlers.onClose({ fatal: false, message: "giu'" });
  check(prop("connBanner", "hidden") === false && prop("screenGame", "hidden") === false, "caduta la rete l'ospite finisce fuori dal tavolo");
  check(await until(() => links.length === 3), "caduta la rete l'app non riprova");
  check(links[2].handlers.room === "ABCD" && Date.now() - links[2].handlers.lostAt < 5000, `riprova male: ${links[2].handlers.lostAt}`);
  const since = links[2].handlers.lostAt;
  links[2].handlers.onClose({ fatal: false });
  check(await until(() => links.length === 4) && links[3].handlers.lostAt === since, "a ogni tentativo i due minuti ricominciano da capo");
  enters(links[3]);
  const join = links[3].sent.find((m) => m.type === "join");
  check(join?.player_id === luigi.id && join.secret === luigi.secret && prop("connBanner", "hidden") === true,
        `rientra senza farsi riconoscere: ${JSON.stringify(join)}`);

  // Un errore nel disegno resta una nota sul telefono: se arrivasse al tavolo, che lo prende
  // per un collegamento caduto, al posto di chi gioca si siederebbe un bot.
  const consoleError = console.error;
  console.error = () => {};
  localStore.delete("trans.errors");
  const notesNow = () => JSON.parse(localStore.get("trans.errors") || "[]");
  for (let i = 0; i < 2; i++) links[3].handlers.onMessage({ ...annas.snapshotFor(luigi.id), game: { phase: "bidding" } });
  check(notesNow().length === 1, `lo stesso errore due volte: ${notesNow().length} note`);
  listeners.error.at(-1)({ error: new Error("bot rotto") });
  listeners.unhandledrejection.at(-1)({ reason: "promessa persa" });
  console.error = consoleError;
  const notes = notesNow();
  check(notes.length === 3 && notes[0].text.startsWith("TypeError") && notes[1].text.startsWith("Error: bot rotto") && notes[2].text.startsWith("promessa persa"),
        `errori annotati: ${JSON.stringify(notes.map((n) => n.text.slice(0, 40)))}`);
  links[3].handlers.onMessage(annas.snapshotFor(luigi.id));

  // «Qualcosa non va?» nelle Regole prepara l'email con quegli errori; la manda chi gioca.
  loc.href = "";
  click("btnProblem");
  const mail = decodeURIComponent(String(loc.href));
  check(mail.startsWith("mailto:luigidantonii98@gmail.com?subject=Dichiaro: qualcosa non va&body=Cosa è successo")
        && mail.includes("bot rotto") && mail.includes("promessa persa") && !mail.includes("Luigi") && !mail.includes(luigi.secret),
        `email del problema: ${mail}`);
  localStore.delete("trans.errors");

  // Android chiude l'app: riaprendola si torna al tavolo da soli, se non e' passato troppo.
  await reopen();
  check(links.length === 5 && links[4].handlers.room === "ABCD" && !links[4].handlers.lostAt, "riaprendo l'app non si torna al tavolo");
  enters(links[4]);

  // «Esci» a partita in corso chiede, e dice che cosa succede.
  click("btnLeave");
  check(asked.join() === "Uscire dalla partita? Al tuo posto gioca un bot, finché non rientri con il codice ABCD."
        && prop("screenGame", "hidden") === false && links[4].closed === false, `da ospite, senza conferma: ${asked}`);
  links[4].handlers.onMessage({ ...annas.snapshotFor(anna.id) });
  click("btnLeave");
  check(asked[1] === "Uscire? Il tavolo è tuo: si chiude per tutti.", `da chi ha creato il tavolo: ${asked[1]}`);
  const p2p = window.TRANS_TRANSPORT;
  window.TRANS_TRANSPORT = undefined; // col server Python il tavolo resta
  click("btnLeave");
  window.TRANS_TRANSPORT = p2p;
  check(asked[2] === asked[0], `col server: ${asked[2]}`);
  luigi.connected = false; // l'altro se n'e' andato: resta una partita coi bot
  links[4].handlers.onMessage(annas.snapshotFor(anna.id));
  click("btnLeave");
  check(asked[3] === "Uscire dalla partita? Non potrai riprenderla.", `da soli coi bot: ${asked[3]}`);
  luigi.connected = true;
  links[4].handlers.onMessage(annas.snapshotFor(luigi.id));
  answer = true;
  click("btnLeave");
  check(links[4].closed && saved() === null && prop("screenHome", "hidden") === false, "confermando «Esci» si resta al tavolo");
  await reopen();
  check(links.length === 5, "dopo «Esci» riaprendo l'app si torna al tavolo");

  // Un tavolo di ieri non c'e' piu'; e uno che si chiude davvero si dimentica.
  localStore.set("trans.room", JSON.stringify(["ABCD", Date.now() - 4 * 3600 * 1000]));
  await reopen();
  check(links.length === 5, "si torna a un tavolo di ore fa");
  localStore.set("trans.room", JSON.stringify(["ABCD", Date.now()]));
  await reopen();
  links[5].handlers.onClose({ fatal: true, message: "l'host ha chiuso la stanza" });
  check(saved() === null && prop("screenHome", "hidden") === false && prop("codeJoin", "value") === "ABCD",
        "di un tavolo chiuso resta il codice da riaprire");

  window.TRANS_TRANSPORT.create = network;
  globalThis.confirm = () => true;
  localStore.clear();
  for (const [k, v] of before) localStore.set(k, v);
}

/* ------------------------------------------------- partita contro i bot, offline */

{
  // La home chiede il nome una volta sola: vale per tutte le strade.
  loc.hash = "";
  loadApp();
  await sleep(10);
  check(prop("botsHint", "hidden") === false, "manca 'anche senza rete' dove il tavolo vive nella pagina");
  // «Ho un codice» apre la riga del codice al posto dei due pulsanti; la × la richiude.
  click("btnHaveCode");
  check(prop("joinRow", "hidden") === false && prop("friendsActions", "hidden") === true, "«Ho un codice» non apre la riga del codice");
  click("btnJoinBack");
  check(prop("joinRow", "hidden") === true && prop("friendsActions", "hidden") === false, "la × non richiude la riga del codice");
  // Un errore si vede come errore; la conferma di una copia no (piu' sotto, la sfida del giorno).
  element("playerName").value = "";
  click("btnJoin");
  check(prop("toast", "textContent") === "Scrivi il tuo nome." && prop("toast", "className") === "toast error",
        `nome mancante: ${prop("toast", "textContent")} / ${prop("toast", "className")}`);
  element("playerName").value = "Mario";
  const pidBefore = localStore.get("trans.pid");
  historyCalls.length = 0;
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false), "«Partita contro i bot» non porta alla lobby");
  check(localStore.get("trans.name") === "Mario", "il nome della home non e' stato usato e ricordato");
  check(prop("lobbyCode", "hidden") === true && prop("lobbyShare", "hidden") === true && prop("btnLock", "hidden") === true,
        "offline la lobby mostra ancora codice, link d'invito o blocco degli ingressi");
  check(localStore.get("trans.pid") === pidBefore && historyCalls.length === 0,
        "la partita offline ha salvato un tavolo a cui tornare");

  // La lobby disegna tutti i posti, anche quelli liberi: un bot in piu' riempie
  // un posto che c'era gia', cosi' la griglia non si allunga e non spinge i
  // pulsanti fuori dallo schermo. In alto il conto dei giocatori.
  check(await until(() => prop("seatCount", "textContent") === "Giocatori 1/7"),
        `conto dei giocatori nella lobby: ${prop("seatCount", "textContent")}`);
  const before = created.length;
  offlineLink.send({ type: "add_bot", level: "facile" });
  check(await until(() => prop("seatCount", "textContent") === "Giocatori 2/7"),
        `dopo un bot il conto dice: ${prop("seatCount", "textContent")}`);
  const rows = created.slice(before).filter((s) => /^seat-row\b/.test(String(s.className || "")));
  const empty = rows.filter((s) => s.className === "seat-row empty");
  const renders = rows.length / 7;
  check(rows.length > 0 && Number.isInteger(renders), `ogni lobby deve disegnare 7 posti, non ${rows.length}`);
  check(empty.length === renders * 5, `con 2 giocatori i posti liberi disegnati sono ${empty.length / renders}, non 5`);
  const free = created.slice(before).filter((s) => s.className === "who" && s.textContent === "Posto libero");
  check(free.length === empty.length, "i posti liberi non dicono «Posto libero»");

  // Un tavolo dice che livelli di bot ha: col server Python l'asso non c'e', e il suo pulsante sparisce.
  check(levelButtons.map((b) => b.dataset.level).join() === bots.LEVELS.join() && levelButtons.every((b) => b.hidden === false), `livelli dei bot in lobby: ${JSON.stringify(levelButtons)}`);
  offlineHandlers.onMessage({ ...offlineLink.table.snapshotFor(offlineLink.table.hostId), bot_levels: ["facile", "normale", "esperto"] });
  check(levelButtons.filter((b) => b.hidden).map((b) => b.dataset.level).join() === "asso", "col server Python compare un livello che non ha");

  // Bot e partita si scelgono dalla lobby come sempre; in alto niente codice del tavolo.
  offlineLink.send({ type: "start" });
  check(await until(() => prop("screenGame", "hidden") === false), "la partita offline non parte");
  check(prop("chipRoom", "textContent") === "Contro i bot", `in alto: ${prop("chipRoom", "textContent")}`);
  check(prop("chipRoom", "hidden") === false && prop("chipGoal", "hidden") === true, "contro i bot in alto c'e' un obiettivo da missione");
  check(prop("btnChat", "hidden") === true, "contro i soli bot c'e' il pulsante della chat");

  globalThis.confirm = () => false;
  click("btnLeave");
  check(prop("screenGame", "hidden") === false, "«Esci» senza conferma butta via la partita");
  globalThis.confirm = () => true;
  click("btnLeave");
  check(prop("screenHome", "hidden") === false, "«Esci» dalla partita offline non torna alla home");
}

/* ---------------------------------------------------------- partita speciale */

{
  loc.hash = "";
  localStore.delete("trans.special");
  loadApp();
  await sleep(10);
  check(prop("btnSpecialGame", "hidden") === false, "manca la Partita speciale dove il tavolo vive nella pagina");
  click("btnSpecialGame");
  check(await until(() => prop("screenLobby", "hidden") === false), "«Partita speciale» non porta alla lobby");
  check(prop("chipRoom", "textContent") === "Partita speciale", `in alto nella lobby: ${prop("chipRoom", "textContent")}`);
  check(prop("specialControls", "hidden") === false, "nella lobby mancano carte e modificatori");
  check(prop("specialSummary", "textContent") === "Jolly, Fuga, Matto · 5 modificatori",
        `riassunto delle scelte: ${prop("specialSummary", "textContent")}`);

  // Il riquadro: un interruttore per carta e per modificatore, ognuno con la sua regola.
  created.length = 0;
  click("btnSpecialOpen");
  check(prop("specialOverlay", "hidden") === false, "il riquadro delle scelte non si apre");
  const options = created.filter((e) => e.className === "special-option on");
  check(options.length === 8 && options.every((e) => e["attr:aria-pressed"] === "true"), `interruttori accesi: ${options.length}`);
  check(options.some((e) => String(e.innerHTML).includes("chi centra la dichiarazione prende il doppio")),
        "nel riquadro manca la regola della doppia posta");
  const table = offlineLink.table;
  const jolly = options.find((e) => String(e.innerHTML).includes("<b>Jolly</b>"));
  check(!!jolly, "nel riquadro manca il Jolly");
  if (jolly) jolly.onclick();
  check(JSON.stringify(table.special?.cards) === '["F","M"]', `spegnere il Jolly non arriva al tavolo: ${JSON.stringify(table.special)}`);
  check(prop("specialSummary", "textContent") === "Fuga, Matto · 5 modificatori", `riassunto dopo: ${prop("specialSummary", "textContent")}`);
  check(JSON.parse(localStore.get("trans.special") || "{}").cards?.join() === "F,M", "la scelta non viene ricordata per la prossima volta");

  // A partita iniziata il riquadro si chiude da solo.
  offlineLink.send({ type: "add_bot", level: "facile" });
  table.gameOptions = {}; // il mazziere e' chi gioca, cosi' dichiara prima il bot
  offlineLink.send({ type: "start" });
  check(prop("screenGame", "hidden") === false && prop("specialOverlay", "hidden") === true,
        "a partita iniziata il riquadro delle scelte resta aperto");
  check(prop("chipRoom", "textContent") === "Partita speciale", `in alto in partita: ${prop("chipRoom", "textContent")}`);
  check(prop("chipRoom", "hidden") === false && prop("chipGoal", "hidden") === true, "nella Partita speciale in alto c'e' un obiettivo da missione");

  // Un round a dichiarazioni coperte, con il Matto in mano a chi gioca.
  const game = table.game;
  const me = game.players.findIndex((p) => !p.isBot);
  const bot = 1 - me;
  game.schedule[game.roundIndex] = { ...game.spec, modifier: "hidden_bids" };
  game.players[me].hand[0] = "*M1";
  created.length = 0;
  table.broadcast();
  check(prop("chipMod", "hidden") === false && prop("chipMod", "textContent") === "✦ Dichiarazioni coperte",
        `modificatore in alto: ${prop("chipMod", "textContent")}`);
  check(String(prop("tableCenter", "innerHTML")).includes("quelle degli altri si scoprono a fine round"),
        "al centro del tavolo manca la regola del modificatore");
  const matto = created.find((e) => e.dataset && e.dataset.card === "*M1");
  check(matto && /^card special sp-M\b/.test(matto.className) && matto["attr:aria-label"] === "Matto: vale come Jolly o come Fuga, scegli tu",
        `il Matto in mano: ${matto && matto.className} / ${matto && matto["attr:aria-label"]}`);

  if (game.currentActor() === bot) bots.act(game, bot);
  created.length = 0;
  table.broadcast();
  check(created.some((e) => String(e.innerHTML).includes('class="bid-badge covered"')), "la dichiarazione coperta del bot non si vede come tale");
  // A PERDERE: nel gettone c'e' solo il numero («3 prese» troncava nome e carte), la frase intera
  // resta per chi passa col mouse e per i lettori di schermo. «bot ·» sta a parte: sui telefoni si nasconde.
  const spec = game.schedule[game.roundIndex];
  game.schedule[game.roundIndex] = { ...spec, kind: "misere" };
  created.length = 0;
  table.broadcast();
  const misere = created.map((e) => String(e.innerHTML)).filter((h) => h.includes("bid-badge"));
  check(misere.length === 2 && misere.every((h) => /<div class="bid-badge done" title="Prese fatte: 0"><span aria-hidden="true">0<\/span><span class="sr-only">Prese fatte: 0<\/span><\/div>/.test(h)),
        `il gettone di un round A PERDERE: ${misere[0]}`);
  check(misere.some((h) => h.includes('<div class="meta"><span class="bot-word">bot · </span>facile')), "il livello del bot non e' separato da «bot ·»");
  game.schedule[game.roundIndex] = spec;
  created.length = 0;
  table.broadcast();
  check(String(prop("bidSub", "textContent")).includes("Le dichiarazioni degli altri sono coperte"),
        `riga della dichiarazione: ${prop("bidSub", "textContent")}`);
  // Sul telefono la regola si legge sopra la mano: le due righe ci sono, il CSS sceglie.
  const status = String(prop("handStatus", "innerHTML"));
  check(status.includes('<span class="mod-hint">✦ <b>Dichiarazioni coperte</b>: quelle degli altri si scoprono a fine round.</span>') &&
        status.includes('<span class="cards-hint">Queste sono le tue carte.'), `riga sopra la mano: ${status}`);
  offlineLink.send({ type: "bid", value: 1 });
  while (game.phase === "bidding") { bots.act(game, game.currentActor()); table.broadcast(); }
  if (game.currentActor() === bot) { bots.act(game, bot); table.broadcast(); }

  // Il Matto: toccarlo chiede come vale, la scelta arriva al tavolo.
  created.length = 0;
  table.broadcast();
  const playable = created.find((e) => e.dataset && e.dataset.card === "*M1" && typeof e.onclick === "function");
  check(!!playable, "il Matto non e' giocabile quando tocca a chi gioca");
  if (playable) {
    playable.onclick();
    check(prop("mattoPanel", "hidden") === false, "toccando il Matto non si sceglie come vale");
    check(prop("handStatus", "hidden") === true, "con la scelta del Matto aperta resta la riga «tocca a te»");
    created.length = 0;
    click("btnMattoJolly");
    check(prop("handStatus", "hidden") === false, "dopo la scelta del Matto la riga sopra la mano non torna");
    check(created.some((e) => e.dataset && e.dataset.card === "*M1" && e["attr:aria-label"] === "Matto, giocato come Jolly"),
          "sul tavolo il Matto non dice come e' stato giocato");
    const plays = game.currentTrick.length ? game.currentTrick : (game.lastTrick ? game.lastTrick.plays : []);
    check(plays.some((p) => p.card === "*M1" && p.as === "J"), "il Matto non e' stato giocato come Jolly");
    // Anche nel diario: «gioca Matto come Jolly», non solo «gioca Matto».
    check(created.some((e) => typeof e.textContent === "string" && /^.+ gioca Matto come Jolly\.$/.test(e.textContent)),
          "nel diario il Matto non dice come e' stato giocato");
    check(prop("mattoPanel", "hidden") === true, "dopo la scelta il riquadro del Matto resta aperto");
  }

  // Briscola diversa: il seme del round si legge al centro e sopra la mano.
  const trumpSnap = table.snapshotFor(game.players[me].id);
  Object.assign(trumpSnap.game, { phase: "bidding", trick: [], last_trick: null, legal_bids: [0, 1], legal_cards: [] });
  trumpSnap.game.round = { ...trumpSnap.game.round, modifier: "trump_S", trump: "S" };
  offlineHandlers.onMessage(trumpSnap);
  const centerHtml = String(prop("tableCenter", "innerHTML"));
  check(centerHtml.includes("✦ Briscola diversa") && centerHtml.includes("questo round la briscola è") && centerHtml.includes("♠"),
        `al centro con la briscola diversa: ${centerHtml}`);
  const trumpHint = String(prop("handStatus", "innerHTML"));
  check(trumpHint.includes("✦ <b>Briscola diversa</b>: questo round la briscola è") && trumpHint.includes("♠"),
        `sopra la mano con la briscola diversa: ${trumpHint}`);

  // Entrando (o rientrando) a un tavolo lo stato che si trova non suona; poi si'.
  const waiting = { ...trumpSnap, game: { ...trumpSnap.game, legal_bids: [] } };
  offlineHandlers.onMessage(waiting);
  offlineHandlers.onMessage({ type: "welcome", player_id: game.players[me].id, room: "LOCAL", name: "Mario" });
  cues.length = 0;
  offlineHandlers.onMessage(trumpSnap);
  check(cues.length === 0, `entrando al tavolo suona lo stato trovato: ${cues}`);
  offlineHandlers.onMessage(waiting);
  offlineHandlers.onMessage(trumpSnap);
  check(JSON.stringify(cues) === '["play:turn","buzz:turn"]', `il turno che arriva: ${cues}`);
  // Ridisegnare mentre tocca ancora a te non risuona.
  offlineHandlers.onMessage(trumpSnap);
  check(cues.length === 2, `il turno risuona a ogni ridisegno: ${cues}`);
  // La propria frase in chat non suona (la si e' appena scelta); quella di un altro si'.
  const said = (chat) => ({ ...trumpSnap, chat });
  const now = Date.now() / 1000;
  offlineHandlers.onMessage(said([]));
  cues.length = 0;
  offlineHandlers.onMessage(said([{ id: game.players[me].id, name: "Mario", say: "grazie", ts: now + 1 }]));
  check(!cues.includes("play:chat"), `la propria frase suona: ${cues}`);
  offlineHandlers.onMessage(said([{ id: game.players[me].id, name: "Mario", say: "grazie", ts: now + 1 },
    { id: game.players[bot].id, name: "Bot", say: "ops", ts: now + 2 }]));
  check(cues.includes("play:chat"), `la frase di un altro non suona: ${cues}`);

  // Fine round con prima e ultima presa: il premio si vede, e si spiega.
  const snap = table.snapshotFor(game.players[me].id);
  snap.game.phase = "round_over";
  snap.game.legal_bids = [];
  snap.game.legal_cards = [];
  snap.game.trick = [];
  snap.game.last_trick = null;
  snap.game.round.modifier = "first_last";
  snap.game.last_result = {
    round: snap.game.round.number,
    rows: [
      { player_id: game.players[me].id, name: "Mario", bid: 1, tricks: 1, delta: 20, total: 20, bonus: 5 },
      { player_id: game.players[bot].id, name: "Bot", bid: 0, tricks: 1, delta: 1, total: 1, bonus: 0 },
    ],
  };
  created.length = 0;
  cues.length = 0;
  offlineHandlers.onMessage(snap);
  check(prop("resultOverlay", "hidden") === false, "il riquadro di fine round non compare");
  // Centrata: il suono e la vibrazione, una volta sola anche se lo stato torna.
  check(JSON.stringify(cues) === '["play:hit","buzz:hit"]', `fine round centrato: ${cues}`);
  offlineHandlers.onMessage(snap);
  check(cues.length === 2, `lo stesso fine round suona di nuovo: ${cues}`);
  // Mancata, al round dopo: due note che scendono, niente vibrazione.
  const missed = structuredClone(snap);
  offlineHandlers.onMessage({ ...trumpSnap, game: { ...trumpSnap.game, legal_bids: [] } });
  missed.game.last_result.rows[0] = { ...missed.game.last_result.rows[0], tricks: 0, delta: -10, bonus: 0 };
  cues.length = 0;
  offlineHandlers.onMessage(missed);
  check(JSON.stringify(cues) === '["play:miss"]', `fine round mancato: ${cues}`);
  offlineHandlers.onMessage(snap);
  check(String(prop("resultTitle", "textContent")).endsWith("· Prima e ultima presa"), `titolo del round: ${prop("resultTitle", "textContent")}`);
  check(created.some((e) => String(e.innerHTML).includes('<span class="bonus">★+5</span>')), "nella tabella del round manca il premio");
  check(String(prop("resultHint", "textContent")).startsWith("★ punti della prima e ultima presa"), `nota: ${prop("resultHint", "textContent")}`);

  click("btnLeave");
  check(prop("screenHome", "hidden") === false, "«Esci» dalla Partita speciale non torna alla home");

  // La prossima Partita speciale riparte dalle scelte dell'ultima volta.
  click("btnSpecialGame");
  check(await until(() => prop("screenLobby", "hidden") === false), "la seconda Partita speciale non parte");
  check(JSON.stringify(offlineLink.table.special?.cards) === '["F","M"]', "la Partita speciale non riparte dalle ultime scelte");
  click("btnLeave");

  // La partita contro i bot di sempre non ha niente di tutto questo.
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false), "«Partita contro i bot» non porta alla lobby");
  check(prop("specialControls", "hidden") === true && offlineLink.table.special === null, "la partita classica ha le scelte speciali");
  click("btnLeave");
}

/* ------------------------------------------------------- sfida del giorno */

{
  // Col server Python il modulo non c'e': niente riquadro in home.
  localStore.delete("trans.daily");
  localStore.delete("trans.challenges");
  await openOnHome();
  check(prop("dailyPanel", "hidden") === true, "senza il modulo della sfida il riquadro in home c'e' lo stesso");

  dailyModule = await import("../js/daily.js"); // mette window.TRANS_DAILY
  const D = dailyModule;
  const today = D.dateKey();
  const month = today.slice(0, 7);
  const monthName = new Intl.DateTimeFormat("it", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const Month = monthName[0].toUpperCase() + monthName.slice(1);

  // Dati rovinati in memoria: la home si apre lo stesso, da zero.
  localStore.set("trans.daily", "{rotto");
  localStore.set("trans.challenges", "[1,2");
  await openOnHome();
  check(prop("dailyPanel", "hidden") === false, "in home manca la sfida del giorno");
  check(prop("dailySlipDay", "textContent") === String(Number(today.slice(8))), `il foglietto non ha la data di oggi: ${prop("dailySlipDay", "textContent")}`);
  check(prop("dailyNew", "hidden") === false, "prima di giocare manca «Nuova»");
  check(prop("dailyMini", "textContent") === `${Month}: 0 di 7 per il bronzo`, `come va il mese in home: ${prop("dailyMini", "textContent")}`);
  check(prop("dailyShort", "textContent") === "Uguale per tutti" && prop("dailyNewShort", "hidden") === false && prop("dailyDayShort", "textContent") === String(Number(today.slice(-2))),
        `la sfida in una riga: ${prop("dailyShort", "textContent")} / ${prop("dailyDayShort", "textContent")}`);

  // La schermata: il biglietto si prepara (qui senza worker, nella pagina), poi si gioca.
  created.length = 0;
  click("btnDaily");
  check(prop("screenDaily", "hidden") === false && prop("screenHome", "hidden") === true, "«Sfida del giorno» non apre la sua schermata");
  check(prop("ticketWait", "hidden") === false && prop("btnDailyPlay", "disabled") === true, "mentre si prepara la sfida si puo' gia' giocare");
  check(await until(() => prop("ticketWait", "hidden") === true, 60000), "la sfida di oggi non arriva");
  const saved = JSON.parse(localStore.get("trans.challenges") || "{}");
  const spec = D.challengeFor(today);
  check(JSON.stringify(saved[today]) === JSON.stringify(spec), "la sfida preparata nella pagina non e' quella di tutti");
  const mission = D.dailyMission(spec);
  check(prop("ticketTitle", "textContent") === mission.title[0], `titolo del biglietto: ${prop("ticketTitle", "textContent")}`);
  check(prop("btnDailyPlay", "disabled") === false && prop("btnDailyPlay", "textContent") === "Gioca la sfida", "il biglietto pronto non si gioca");
  // Il calendario si disegna mentre la sfida si prepara e di nuovo quando arriva: conta l'ultimo.
  const drawn = created.filter((s) => typeof s.className === "string" && /^day( |$)/.test(s.className));
  check(drawn.length === 2 * D.monthDays(month).length, `giorni nel calendario: ${drawn.length}`);
  const days = drawn.slice(-D.monthDays(month).length);
  check(days.filter((d) => d.className.includes("today")).length === 1 && days.find((d) => d.className.includes("today")).className.includes("selected"),
        "nel calendario oggi non e' evidenziato e scelto");
  check(days.filter((d) => d.disabled === true).length === D.monthDays(month).filter((d) => d > today).length,
        "i giorni dopo oggi si possono scegliere");

  // Una partita vera, fino all'esito: si salva subito, una casella per round.
  dailyDeals.length = 0;
  click("btnDailyPlay");
  check(await until(() => prop("screenGame", "hidden") === false), "la sfida non parte");
  check(String(prop("chipGoal", "textContent")).startsWith("🎯 " + mission.goal.text[0]), `obiettivo in alto: ${prop("chipGoal", "textContent")}`);
  const prep = D.prepare(D.format(today, spec.k));
  check(JSON.stringify(dailyDeals[0]) === JSON.stringify(prep.hands[0]), "al tavolo le carte non sono quelle della sfida");
  let guard = 0;
  while (!dailyLink.table.game.isOver) {
    if (++guard > 5000) throw new Error("la sfida non finisce");
    const game = dailyLink.table.game;
    if (game.phase === "round_over") { dailyLink.send({ type: "next_round" }); continue; }
    bots.act(game, game.currentActor());
    dailyLink.table.broadcast();
  }
  check(await until(() => prop("campResultOverlay", "hidden") === false), "a fine sfida non compare l'esito");
  const record = () => JSON.parse(localStore.get("trans.daily") || "{}");
  const day = record().days && record().days[today];
  check(day && day.tries === 1 && day.best && day.best.squares.length === spec.schedule.length, `sfida non salvata: ${JSON.stringify(day)}`);
  check(prop("campResultTitle", "textContent") === (day.done ? "Sfida riuscita!" : "Sfida non riuscita"), "il titolo dell'esito non e' quello salvato");
  check(prop("btnCampShare", "hidden") === false && prop("btnDailyBack", "hidden") === false
        && prop("btnCampNext", "hidden") === true && prop("btnCampBack", "hidden") === true, "i pulsanti dell'esito sono quelli della campagna");

  // Condividere: menu del telefono se c'e', se no si copia (e chiudere il menu non copia).
  const copied = [];
  const shared = [];
  navigator.clipboard = { writeText: async (text) => { copied.push(text); } };
  click("btnCampShare");
  await sleep(5);
  const text = `${D.shareText(today, record().days[today].best, "it")}\nhttps://gioco.example/`; // anche dove si gioca
  check(copied.length === 1 && copied[0] === text && text.startsWith("Dichiaro · "), `testo copiato: ${copied}`);
  check(prop("toast", "textContent") === "Risultato copiato: incollalo dove vuoi.", "copiando non si dice niente");
  check(prop("toast", "className") === "toast", `la copia riuscita ha il colore di un errore: ${prop("toast", "className")}`);
  navigator.share = async (data) => { shared.push(data.text); };
  click("btnCampShare");
  await sleep(5);
  check(shared.length === 1 && shared[0] === text && copied.length === 1, "col menu del telefono si copia anche");
  navigator.share = async () => { throw Object.assign(new Error("chiuso"), { name: "AbortError" }); };
  click("btnCampShare");
  await sleep(5);
  check(copied.length === 1, "chiudendo il menu senza scegliere il risultato si copia lo stesso");
  navigator.share = async () => { throw new Error("non va"); };
  click("btnCampShare");
  await sleep(5);
  check(copied.length === 2, "se il menu non va non si copia");
  delete navigator.share;

  // Riprova: stesse carte. Col settimo giorno riuscito del mese arriva il bronzo.
  const others = D.monthDays(month).filter((d) => d !== today).slice(0, 6);
  localStore.set("trans.daily", JSON.stringify({
    v: 1, earned: {},
    // Oggi conta come non riuscita (la partita qui sopra e' a caso): il settimo giorno e' quello che arriva.
    days: {
      ...Object.fromEntries(others.map((d) => [d, { done: true, stars: [false, false], tries: 1, best: { stars: 1, score: 10, squares: [true] } }])),
      [today]: { ...record().days[today], done: false, stars: [false, false] },
    },
  }));
  click("btnCampRetry");
  check(await until(() => dailyDeals.length === 2), "«Riprova» non riparte dalla sfida");
  check(JSON.stringify(dailyDeals[1]) === JSON.stringify(dailyDeals[0]), "riprovando le carte cambiano");
  created.length = 0;
  dailyHandlers.onMessage({
    type: "campaign_result", mission: mission.id, goal: true, stars: [true, false], score: 40, margin: 6, won: true,
    squares: spec.schedule.map(() => true),
  });
  check(prop("campResultPrize", "hidden") === false && prop("campResultKicker", "textContent") === "Nuovo distintivo"
        && prop("campResultUnlocked", "textContent") === `Bronzo di ${monthName}` && String(prop("campResultArt", "innerHTML")).includes("<svg"),
        `distintivo all'esito: ${prop("campResultKicker", "textContent")} / ${prop("campResultUnlocked", "textContent")}`);
  check(prop("btnCampShare", "className") !== "ghost" && prop("btnCampRetry", "className") === "ghost",
        "nella sfida il pulsante d'oro non e' «Condividi»");
  check(record().earned[month] && record().earned[month].bronzo === today && record().days[today].tries === 2, "il bronzo non e' stato salvato");
  // Anche persa, nella sfida il pulsante d'oro resta «Condividi».
  dailyHandlers.onMessage({
    type: "campaign_result", mission: mission.id, goal: false, stars: [false, false], score: 0, margin: -20, won: false,
    squares: spec.schedule.map(() => false),
  });
  check(prop("campResultTitle", "textContent") === "Sfida non riuscita" && prop("campResultPrize", "hidden") === true
        && prop("btnCampRetry", "className") === "ghost", `sfida persa: ${prop("campResultTitle", "textContent")}, riprova ${prop("btnCampRetry", "className")}`);

  // «Torna alla home» porta davvero alla home; da li' la sfida dice «Riprova» e
  // ha il risultato da condividere.
  created.length = 0;
  click("btnDailyBack");
  check(prop("screenHome", "hidden") === false && prop("screenDaily", "hidden") === true && prop("campResultOverlay", "hidden") === true,
        "dall'esito della sfida «Torna alla home» non porta alla home");
  click("btnDaily");
  check(prop("screenDaily", "hidden") === false, "dalla home la sfida non si riapre");
  check(prop("btnDailyPlay", "textContent") === "Riprova", "dopo aver giocato il biglietto non dice «Riprova»");
  check(prop("dailyShare", "hidden") === false && prop("dailyShareText", "textContent") === D.shareText(today, record().days[today].best, "it"),
        "nella schermata manca il risultato da condividere");
  check(prop("dailyNext", "textContent") === `${Month}: 7 di 15 per l'argento`, `distintivo da prendere: ${prop("dailyNext", "textContent")}`);

  // "Esci" durante la sfida riporta alla sfida, non alla campagna.
  click("btnDailyPlay");
  check(await until(() => dailyDeals.length === 3 && prop("screenGame", "hidden") === false), "dal biglietto non si riprova");
  click("btnLeave");
  check(prop("screenDaily", "hidden") === false && prop("screenCampaign", "hidden") === true, "«Esci» dalla sfida non torna alla sfida");

  // La bacheca: dodici mesi, quello in corso col bronzo, e si chiude con Esc.
  created.length = 0;
  click("btnBadges");
  check(prop("badgesOverlay", "hidden") === false, "«Distintivi» non si apre");
  const cells = created.filter((s) => typeof s.className === "string" && s.className.startsWith("badge-cell"));
  check(cells.length === 12, `mesi nella bacheca: ${cells.length}`);
  const here = cells[Number(month.slice(5)) - 1];
  check(here.className.split(" ").includes("bronzo") && here.className.includes("selected"), `il mese in corso nella bacheca: ${here.className}`);
  check(cells.slice(Number(month.slice(5))).every((c) => c.className.includes("future")), "i mesi che vengono non sono «da giocare»");
  // Le classi delle caselle non devono essere quelle di un componente generico: la
  // casella del mese in corso si chiamava "progress", come la barra alta 4 px, e
  // finiva schiacciata.
  const generic = new Set([...fs.readFileSync(path.join(root, "web", "style.css"), "utf8")
    .matchAll(/^\.([a-z][a-z0-9-]*)\s*[{,]/gm)].map((m) => m[1]));
  const looks = [...[...appSource.matchAll(/\blook: "([a-z]+)"/g)].map((m) => m[1]), ...D.TIERS, "selected"];
  check(looks.length >= 4 && looks.every((look) => !generic.has(look)),
        `una casella della bacheca usa una classe generica: ${looks.filter((look) => generic.has(look))}`);
  check(prop("badgeName", "textContent") === `Bronzo di ${monthName}` && String(prop("badgeBig", "innerHTML")).includes("<svg"),
        `distintivo in grande: ${prop("badgeName", "textContent")}`);
  check(prop("badgesYear", "textContent") === today.slice(0, 4) && prop("btnYearNext", "disabled") === true, "l'anno della bacheca");
  for (const fn of listeners.keydown || []) fn({ key: "Escape", preventDefault() {} });
  check(prop("badgesOverlay", "hidden") === true, "Esc non chiude la bacheca");

  // In inglese il biglietto cambia lingua.
  I18N.setLang("en");
  check(prop("ticketTitle", "textContent") === mission.title[1] && prop("btnDailyPlay", "textContent") === "Try again", `il biglietto non passa all'inglese: ${prop("ticketTitle", "textContent")} / ${prop("btnDailyPlay", "textContent")} / ${mission.title[1]}`);
  I18N.setLang("it");

  // Se il salvataggio non riesce (memoria piena, navigazione privata) la sfida si
  // prepara una volta sola e si gioca lo stesso.
  const setItem = localStorage.setItem;
  localStorage.setItem = (k, v) => { if (k === "trans.challenges") throw new Error("QuotaExceededError"); setItem(k, v); };
  localStore.delete("trans.challenges");
  const compute = window.TRANS_DAILY.computeChallenge;
  let computed = 0;
  window.TRANS_DAILY.computeChallenge = (...args) => { computed++; return compute(...args); };
  await openOnHome();
  click("btnDaily");
  check(await until(() => prop("ticketWait", "hidden") === true, 60000), "senza salvataggio la sfida non arriva");
  await sleep(300);
  check(computed === 1 && prop("ticketWait", "hidden") === true && prop("btnDailyPlay", "disabled") === false,
        `senza salvataggio la sfida si rifa' di continuo: ${computed} volte`);
  window.TRANS_DAILY.computeChallenge = compute;
  localStorage.setItem = setItem;
  localStore.set("trans.challenges", JSON.stringify({ [today]: spec })); // per le copie dell'app aperte prima

  // In home: oggi giocato, niente piu' «Nuova».
  click("btnDailyHome");
  check(prop("screenHome", "hidden") === false && prop("dailyNew", "hidden") === true, "dopo aver giocato in home resta «Nuova»");
  check(prop("dailyMini", "textContent") === `${Month}: 7 di 15 per l'argento`, `come va il mese dopo il bronzo: ${prop("dailyMini", "textContent")}`);
  check(prop("dailyShort", "textContent") === prop("dailyMini", "textContent") && prop("dailyNewShort", "hidden") === true, `la sfida gia' giocata, in una riga: ${prop("dailyShort", "textContent")}`);
}

/* -------------------------------------------------- statistiche e traguardi */

{
  const S = await import("../js/stats.js"); // mette window.TRANS_STATS
  const { Game, Phase } = await import("../js/engine.js");
  const { seededRandom } = await import("../js/rng.js");
  // Le copie dell'app aperte nelle prove di sopra non ricevono piu' niente:
  // da qui le statistiche le scrive solo quella nuova.
  appHandlers = null;
  for (const link of [offlineLink, campaignLink, dailyLink]) if (link) link.close();
  localStore.delete("trans.stats");

  // All'avvio arrivano in silenzio i traguardi dei progressi gia' salvati (la sfida di sopra).
  await openOnHome();
  const startStats = S.parseStats(localStore.get("trans.stats") || "");
  check(startStats.unlocked.daily_first && prop("toast", "className") !== "toast prize",
        `traguardi dai progressi all'avvio: ${JSON.stringify(startStats.unlocked)} / ${prop("toast", "className")}`);
  check(prop("btnStats", "hidden") === false && /^\d+\/24$/.test(prop("statsCount", "textContent"))
        && String(prop("btnStats", "attr:aria-label")).startsWith("Statistiche e traguardi: "),
        `il pulsante in home: ${prop("statsCount", "textContent")} / ${prop("btnStats", "attr:aria-label")}`);

  // Una partita contro i bot, mossa per mossa: ogni stato arriva all'app come dal tavolo nella pagina.
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false), "per le statistiche la lobby non si apre");
  const random = seededRandom(7);
  const ids = ["p-io", "p-b1", "p-b2"];
  const game = new Game(ids.map((id, i) => ({ id, name: ["Mario", "Nonna Pina", "Il Conte"][i], isBot: i > 0 })), { mode: "fast", random });
  const snapshot = () => ({
    type: "state", screen: "game", room: "STAT", you: "p-io", host: "p-io", is_host: true, mode: "fast",
    chat: [], min_players: 2, max_players: 7, felt: null, game: game.snapshot("p-io"),
  });
  const deliverOffline = () => offlineHandlers.onMessage(snapshot());
  deliverOffline();
  while (game.phase !== Phase.GAME_OVER) {
    if (game.phase === Phase.ROUND_OVER) game.advanceRound();
    else bots.act(game, game.currentActor(), random);
    deliverOffline();
  }
  deliverOffline();
  const read = () => S.parseStats(localStore.get("trans.stats") || "");
  const after = read();
  const hits = game.results.filter((r) => r.rows[0].bid !== null && r.rows[0].bid === r.rows[0].tricks).length;
  check(after.games.bots.played === 1 && after.rounds + after.misere === game.results.length && after.hits === hits,
        `la partita nelle statistiche: ${JSON.stringify(after.games.bots)}, round ${after.rounds + after.misere}/${game.results.length}, centrate ${after.hits}/${hits}`);
  check(after.unlocked.first_game && prop("toast", "className") === "toast prize" && String(prop("toast", "textContent")).includes("Prima partita"),
        `l'avviso del traguardo: ${prop("toast", "className")} / ${prop("toast", "textContent")}`);

  // La stessa fine partita di nuovo, e dopo aver riaperto l'app: non conta due volte.
  deliverOffline();
  loadApp();
  await sleep(10);
  click("btnBots");
  await until(() => prop("screenLobby", "hidden") === false);
  deliverOffline();
  check(read().games.bots.played === 1 && read().rounds === after.rounds, `la stessa partita contata di nuovo: ${JSON.stringify(read().games.bots)}`);

  // Sul sito un'altra scheda salva le sue partite: questa le rilegge invece di sovrascriverle.
  const other = read();
  other.games.friends = { played: 4, won: 2 };
  localStore.set("trans.stats", JSON.stringify(other));
  for (const fn of listeners.storage || []) fn({ key: "trans.stats" });
  offlineHandlers.onMessage({ ...snapshot(), room: "STA2" });
  check(read().games.friends.played === 4 && read().games.bots.played === 1,
        `le partite salvate da un'altra scheda: ${JSON.stringify(read().games)}`);
  click("btnLeave");

  // In home il pulsante sta su una riga sua: accanto al nome lasciava al campo
  // 27 px sui telefoni in orizzontale (misurato in Chrome).
  const css = fs.readFileSync(path.join(root, "web", "style.css"), "utf8");
  check(/\.home-name \{ flex-wrap: wrap;/.test(css) && /\.stats-btn \{\s*flex: 1 1 100%;/.test(css),
        "il pulsante delle statistiche stringe il campo del nome");

  // Il dialogo: i numeri, poi i traguardi; si chiude con Esc.
  created.length = 0;
  click("btnStats");
  check(prop("statsOverlay", "hidden") === false && prop("statsNumbers", "hidden") === false && prop("statsAchievements", "hidden") === true,
        "«Statistiche» non si apre sui numeri");
  const modes = String(prop("statsModes", "innerHTML"));
  check(modes.includes('<span class="stat-head">Contro i bot</span><span class="stat-num">1</span>') && modes.includes("Con gli amici"),
        `le partite per modalita': ${modes.slice(0, 160)}`);
  check(String(prop("statsBids", "innerHTML")).includes(`${hits} su ${after.rounds}`), "le dichiarazioni centrate non tornano");
  click("tabAchievements");
  const list = String(prop("achList", "innerHTML"));
  check(prop("statsAchievements", "hidden") === false && prop("tabAchievements", "attr:aria-selected") === "true"
        && list.includes('<div class="ach done"><span class="disc ach-disc" aria-hidden="true">1</span><span class="ach-copy"><span class="ach-name">Prima partita</span>')
        && list.includes("Cinquanta vittorie") && list.includes("da prendere"),
        `i traguardi: ${list.slice(0, 200)}`);
  check(prop("achCount", "textContent") === prop("statsCount", "textContent"), "il conto dei traguardi non e' lo stesso in home e nel dialogo");
  I18N.toggle();
  check(String(prop("achList", "innerHTML")).includes("First game") && String(prop("statsModes", "innerHTML")).includes("Against the bots")
        && prop("statsCount", "textContent") === prop("achCount", "textContent"),
        "cambiando lingua le statistiche restano in italiano");
  I18N.toggle();
  for (const fn of listeners.keydown || []) fn({ key: "Escape", preventDefault() {} });
  check(prop("statsOverlay", "hidden") === true, "Esc non chiude le statistiche");
}

/* ---------------------------------------------- il tasto indietro nell'app */

{
  // Col plugin App di Capacitor il tasto indietro chiude i riquadri, come Esc, ma
  // non lascia mai la pagina (chi ospita chiuderebbe il tavolo) e premuto due
  // volte non accende la modalita' ufficio.
  const heard = {};
  globalThis.Capacitor = { Plugins: { App: { addListener: (name, fn) => { heard[name] = fn; return Promise.resolve({ remove() {} }); } } } };
  localStore.set("trans.office", "0");
  await openOnHome();
  check(typeof heard.backButton === "function", "nell'app nessuno ascolta il tasto indietro: il plugin tornerebbe indietro nella cronologia");
  click("btnStats");
  check(prop("statsOverlay", "hidden") === false, "per il tasto indietro le statistiche non si aprono");
  const back = heard.backButton || (() => {});
  back({ canGoBack: true });
  back({ canGoBack: true });
  check(prop("statsOverlay", "hidden") === true, "il tasto indietro non chiude il riquadro aperto");
  check(localStore.get("trans.office") === "0", "due volte il tasto indietro accende la modalita' ufficio");
  delete globalThis.Capacitor;
}

/* --------------------------------------- nell'app niente modalita' ufficio */

{
  // Chi l'aveva lasciata accesa prima dell'aggiornamento ritrova il gioco, e due Esc (una tastiera attaccata) non fanno niente.
  const office = () => rootStore.dataset.mode === "office" || FEEL.settings().office;
  localStore.set("trans.office", "1");
  await openOnHome();
  check(office(), "sul sito la modalita' ufficio lasciata accesa non torna");
  missing.add("btnOffice");
  const before = listeners.keydown.length; // le pagine aperte prima ascoltano ancora: qui conta solo la tastiera di questa
  await openOnHome();
  check(!office() && !!rootStore.dataset.scena, "nell'app resta accesa una modalita' ufficio che non si puo' piu' spegnere");
  for (let i = 0; i < 2; i++) for (const fn of listeners.keydown.slice(before)) fn({ key: "Escape", preventDefault() {} });
  check(!office() && !!rootStore.dataset.scena, "nell'app due Esc accendono la modalita' ufficio");
  missing.clear();
  localStore.delete("trans.office");
}

{
  // A fine partita si torna alla home con un tocco, anche chi non ha creato il
  // tavolo: il riquadro copre «Esci» e i suoi due pulsanti restano spenti.
  const { Game, Phase } = await import("../js/engine.js");
  const { seededRandom } = await import("../js/rng.js");
  await openOnHome();
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false), "per la fine partita la lobby non si apre");
  const random = seededRandom(11);
  const game = new Game(["p-io", "p-b1"].map((id, i) => ({ id, name: ["Mario", "Il Conte"][i], isBot: i > 0 })), { mode: "fast", random });
  while (game.phase !== Phase.GAME_OVER) {
    if (game.phase === Phase.ROUND_OVER) game.advanceRound();
    else bots.act(game, game.currentActor(), random);
  }
  offlineHandlers.onMessage({
    type: "state", screen: "game", room: "FINE", you: "p-io", host: "p-b1", is_host: false, mode: "fast",
    chat: [], min_players: 2, max_players: 7, felt: null, game: game.snapshot("p-io"),
  });
  check(prop("endOverlay", "hidden") === false && prop("btnRematch", "disabled") === true && prop("btnNewGame", "disabled") === true
        && prop("btnEndHome", "disabled") !== true, "a fine partita, per chi non ospita, il link alla home non c'e' o e' spento");
  let closed = 0;
  const close = offlineLink.close.bind(offlineLink);
  offlineLink.close = () => { closed++; return close(); };
  click("btnEndHome");
  check(prop("screenHome", "hidden") === false && prop("endOverlay", "hidden") === true && closed === 1,
        `«Torna alla home» a fine partita: home ${prop("screenHome", "hidden") === false}, riquadro chiuso ${prop("endOverlay", "hidden")}, tavolo chiuso ${closed}`);

  // Le scritte: dicono dove portano. A fine partita il ritorno sta a sinistra, come nell'esito della missione.
  const html = fs.readFileSync(path.join(root, "web", "index.html"), "utf8");
  check(/<div class="end-actions result-actions">\s*(<!--[\s\S]*?-->\s*)?<button class="linklike" id="btnEndHome" type="button" data-i18n="nav.home">Torna alla home<\/button>/.test(html),
        "a fine partita «Torna alla home» non e' il link a sinistra della riga");
  check(/id="btnCampBack"[^>]*>Torna alla campagna</.test(html) && /id="btnDailyBack"[^>]*data-i18n="nav.home"[^>]*>Torna alla home</.test(html),
        "i link dell'esito non dicono dove portano");
  I18N.setLang("en");
  check(I18N.t("nav.home") === "Back to Home" && I18N.t("camp.back") === "Back to the campaign",
        `in inglese: ${I18N.t("nav.home")} / ${I18N.t("camp.back")}`);
  I18N.setLang("it");

  // I pezzi di pagina delle anteprime dei mazzi: il finto DOM inventa gli elementi che mancano, la pagina vera no.
  for (const id of ["campDecks", "previewPlate", "previewNote", "previewNeed"]) {
    check(html.split(`id="${id}"`).length === 2, `in index.html l'elemento ${id} non c'e' una volta sola`);
  }
  check(/id="previewNote" hidden/.test(html) && /data-i18n="camp\.peek"/.test(html), "l'avviso dell'anteprima non parte nascosto o non ha la sua scritta");
  check(html.indexOf('id="campDecks"') < html.indexOf('id="campRewards"'), "le vetrine dei mazzi non stanno sopra l'elenco dei premi");
}

/* ------------------------------------------------- «Con gli amici», nella scena */

{
  // Nella home della scena il pannello degli amici si apre col suo pulsante. Il tasto
  // indietro torna di un passo alla volta: dal codice ai due pulsanti, da li' alla home.
  const heard = {};
  globalThis.Capacitor = { Plugins: { App: { addListener: (name, fn) => { heard[name] = fn; return Promise.resolve({ remove() {} }); } } } };
  await openOnHome();
  const back = () => heard.backButton({ canGoBack: true });
  const at = () => `${prop("screenHome", "classes").has("amici") ? (prop("joinRow", "hidden") === false ? "codice" : "amici") : "home"} ${prop("btnFriends", "attr:aria-expanded")} ${focusedId}`;
  check(!rootStore.classes.has("attesa") && rootStore.classes.has("at-home"), `la home non si mostra: ${[...rootStore.classes]}`);
  check(at().startsWith("home "), `aprendo l'app: ${at()}`);
  click("btnFriends");
  check(at() === "amici true btnCreate", `«Con gli amici»: ${at()}`);
  click("btnFriendsBack");
  check(at() === "home false btnFriends", `la freccia: ${at()}`);
  click("btnFriends");
  click("btnHaveCode");
  check(at() === "codice true codeJoin", `«Ho un codice»: ${at()}`);
  click("btnRules");
  back();
  check(prop("rulesOverlay", "hidden") === true && at().startsWith("codice "), `indietro con le regole aperte: regole chiuse ${prop("rulesOverlay", "hidden")}, poi ${at()}`);
  back();
  check(at() === "amici true btnHaveCode", `indietro dal codice: ${at()}`);
  back();
  check(at() === "home false btnFriends", `indietro dagli amici: ${at()}`);
  back();
  check(at().startsWith("home ") && prop("screenHome", "hidden") === false, `indietro dalla home: ${at()}`);
  click("btnFriends");
  await sleep(500); // due Esc di fila (l'altro e' di una prova di prima) accendono la modalita' ufficio
  for (const fn of listeners.keydown) fn({ key: "Escape" });
  check(at().startsWith("home ") && !("mode" in rootStore.dataset), `Esc dagli amici: ${at()}`);
  // Usciti da un tavolo si torna alla home, non al pannello degli amici.
  click("btnFriends");
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false) && !rootStore.classes.has("at-home"), "in lobby la pagina e' ancora quella della home");
  click("btnLeave");
  check(at().startsWith("home ") && rootStore.classes.has("at-home"), `usciti da un tavolo: ${at()}`);
  // Un link condiviso apre gia' il pannello, col codice scritto.
  const name = localStore.get("trans.name");
  localStore.delete("trans.name");
  loc.hash = "#QWER";
  loadApp();
  check(at().startsWith("codice true") && prop("codeJoin", "value") === "QWER", `da un link condiviso: ${at()} / ${prop("codeJoin", "value")}`);
  localStore.set("trans.name", name);
  loc.hash = "";
  delete globalThis.Capacitor;
}

/* ------------------------------- la fine del round e della partita, disegnate */

const pieces = (cls) => created.filter((s) => typeof s.className === "string" && s.className.split(" ").includes(cls));
/** Quello che si legge in un pezzo. */
const words = (s) => (s ? String(s.innerHTML).replace(/<\/?i>/g, "").replace(/<[^>]*>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim() : "niente");

{
  const { Game, Phase } = await import("../js/engine.js");
  const { seededRandom } = await import("../js/rng.js");
  const heard = {};
  globalThis.Capacitor = { Plugins: { App: { addListener: (name, fn) => { heard[name] = fn; return Promise.resolve({ remove() {} }); } } } };
  localStore.set("trans.scena", "estate");
  await openOnHome();
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false), "per la fine disegnata la lobby non si apre");
  const sent = [];
  offlineLink.send = (msg) => { sent.push(msg.type); };

  // Un round finito com'e' davvero il messaggio del tavolo, coi numeri di ogni prova. Di ognuno: nome,
  // prese dichiarate e fatte, punti del round e in tutto. Le persone hanno un asterisco, la prima sei tu.
  function finished(rows, { over = false, you = 0, round = {}, bonus = {}, ...state } = {}) {
    const random = seededRandom(5);
    const game = new Game(rows.map(([name], i) => ({ id: "f" + i, name: name.replace("*", ""), isBot: !name.endsWith("*") })), { mode: "fast", random });
    while (game.phase !== Phase.ROUND_OVER) bots.act(game, game.currentActor(), random);
    const snap = JSON.parse(JSON.stringify(game.snapshot(you === null ? null : "f" + you)));
    Object.assign(snap.round, { kind: "normal", modifier: null, number: 3, total: 10, title: "7 carte" }, round);
    snap.last_result.round = snap.round.number;
    snap.last_trick = null; // se no l'ultima presa resta un attimo sul tavolo, e la fine aspetta
    rows.forEach(([, bid, tricks, delta, total], i) => {
      Object.assign(snap.last_result.rows[i], { bid, tricks, delta, total }, bonus[i] ? { bonus: bonus[i] } : {});
      Object.assign(snap.players[i], { bid, tricks, score: total });
    });
    snap.standings = snap.players.map(({ id, name, score }) => ({ id, name, score })).sort((a, b) => b.score - a.score);
    if (over) snap.phase = "game_over";
    return { type: "state", screen: "game", room: "FINE", you: "f0", host: "f0", is_host: true, mode: "fast", chat: [], min_players: 2, max_players: 7, felt: null, game: snap, ...state };
  }
  const show = (state) => { created.length = 0; offlineHandlers.onMessage(state); return state; };
  const drawn = (id = "resultOverlay") => prop(id, "hidden") === false && prop(id, "classes").has("con-finale");
  const tableOpen = () => prop("resultOverlay", "classes").has("tabella");
  /** La parola e la frase, i punti e la classifica. */
  const read = () => `${words(pieces("fin-testa")[0])} | ${words(pieces("fin-giu")[0])}`;
  const sfinge = (total) => ["La Sfinge", 1, 0, -5, total];
  const luca = ["Luca*", 0, 0, 10, -40]; // sempre ultimo: completa il tavolo

  // La parola, la frase, i punti e a che punto sei: singolare, plurale, zero, e «dalla», «dal», «dall'», «da».
  const misere = { round: { kind: "misere", title: "A PERDERE · 5 carte" } };
  for (const [rows, more, it, en] of [
    [[["Mario*", 2, 2, 14, 30], sfinge(25)], {}, "Centrato! Hai dichiarato 2 prese e ne hai fatte 2. | +14 punti Sei in testa, con 5 punti di vantaggio.",
      "Nailed it! You declared 2 tricks and took 2. | +14 points You're in the lead, 5 points ahead."],
    [[["Mario*", 0, 0, 10, 26], sfinge(25)], {}, "Centrato! Hai dichiarato zero prese e non ne hai fatta nessuna. | +10 punti Sei in testa, con 1 punto di vantaggio.",
      "Nailed it! You declared no tricks and took none. | +10 points You're in the lead, 1 point ahead."],
    [[["Mario*", 1, 1, 12, 25], sfinge(25)], {}, "Centrato! Hai dichiarato 1 presa e ne hai fatta 1. | +12 punti Sei in testa, a pari punti.",
      "Nailed it! You declared 1 trick and took 1. | +12 points You're tied for the lead."],
    [[["Mario*", 0, 1, -5, 20], sfinge(25)], {}, "Mancato! Hai dichiarato zero prese e ne hai fatta 1. | −5 punti Sei al 2º posto, a 5 punti dalla Sfinge.",
      "Missed! You declared no tricks and took 1. | −5 points You're 2nd, 5 points behind La Sfinge."],
    [[["Mario*", 3, 0, -15, 24], ["Il Ragioniere", 1, 1, 12, 25], sfinge(40)], {}, "Mancato! Hai dichiarato 3 prese e non ne hai fatta nessuna. | −15 punti Sei al 3º posto, a 1 punto dal Ragioniere.",
      "Missed! You declared 3 tricks and took none. | −15 points You're 3rd, 1 point behind Il Ragioniere."],
    [[["Mario*", 1, 3, -10, 10], ["L'Oracolo", 0, 0, 10, 12], sfinge(40), ["Nonna Pina", 0, 0, 10, 40]], {}, "Mancato! Hai dichiarato 1 presa e ne hai fatte 3. | −10 punti Sei al 4º posto, a 2 punti dall'Oracolo.",
      "Missed! You declared 1 trick and took 3. | −10 points You're 4th, 2 points behind L'Oracolo."],
    // Chi ha i tuoi stessi punti sta al tuo stesso posto; «Nonna Pina» non ha l'articolo.
    [[["Mario*", 1, 0, -1, 20], ["Nonna Pina", 0, 0, 10, 23], sfinge(20)], {}, "Mancato! Hai dichiarato 1 presa e non ne hai fatta nessuna. | −1 punto Sei al 2º posto, a 3 punti da Nonna Pina.",
      "Missed! You declared 1 trick and took none. | −1 point You're 2nd, 3 points behind Nonna Pina."],
    // Una persona resta «da», anche se si chiama come un bot.
    [[["Mario*", 1, 1, 1, 20], ["La Sfinge*", 0, 0, 10, 23], luca], {}, "Centrato! Hai dichiarato 1 presa e ne hai fatta 1. | +1 punto Sei al 2º posto, a 3 punti da La Sfinge.",
      "Nailed it! You declared 1 trick and took 1. | +1 point You're 2nd, 3 points behind La Sfinge."],
    [[["Mario*", null, 0, 0, 20], sfinge(10)], misere, "Pulito! Nessuna presa, nessun punto perso. | 0 punti Sei in testa, con 10 punti di vantaggio.",
      "Clean! No tricks, no points lost. | 0 points You're in the lead, 10 points ahead."],
    [[["Mario*", null, 1, -5, 20], sfinge(10)], misere, "Ahi! Hai fatto 1 presa: toglie 5 punti. | −5 punti Sei in testa, con 10 punti di vantaggio.",
      "Ouch! You took 1 trick: it costs 5 points. | −5 points You're in the lead, 10 points ahead."],
    [[["Mario*", null, 3, -15, 20], sfinge(10)], misere, "Ahi! Hai fatto 3 prese: ognuna toglie 5 punti. | −15 punti Sei in testa, con 10 punti di vantaggio.",
      "Ouch! You took 3 tricks: each one costs 5 points. | −15 points You're in the lead, 10 points ahead."],
    [[["Mario*", null, 5, 25, 45], sfinge(10)], misere, "Cappotto! Le hai prese tutte: 25 punti in più. | +25 punti Sei in testa, con 35 punti di vantaggio.",
      "Clean sweep! You took them all: 25 extra points. | +25 points You're in the lead, 35 points ahead."],
  ]) {
    show(finished(rows, more));
    check(drawn() && read() === it, `fine round: «${read()}» invece di «${it}»`);
    check(pieces("coriandoli").length === (/^(Centrato|Pulito|Cappotto)/.test(it) ? 1 : 0), `coriandoli con «${it.slice(0, 9)}»: ${pieces("coriandoli").length}`);
    created.length = 0;
    I18N.setLang("en");
    check(read() === en, `fine round in inglese: «${read()}» invece di «${en}»`);
    I18N.setLang("it");
  }

  // Intorno: ognuno con la sua faccia, il suo umore e la sua targhetta, tu per primo; la stella a chi ha il premio.
  const four = [["Mario*", 2, 2, 24, 30], sfinge(25), ["Anna*", 1, 1, 11, 20], ["Il Ragioniere", 0, 2, -10, 15]];
  show(finished(four, { bonus: { 0: 10 }, round: { modifier: "first_last" } }));
  check(pieces("esito").map(words).join(" | ") === "Mario 2 su 2 +24 ★ | La Sfinge 0 su 1 −5 | Anna 1 su 1 +11 | Il Ragioniere 2 su 0 −10", `targhette: ${pieces("esito").map(words).join(" | ")}`);
  check(pieces("esito").map((s) => s.className.split(" ").slice(1).filter((c) => c).join("+")).join() === "ok+suo,no+primo,ok,no+ultimo", `classi delle targhette: ${pieces("esito").map((s) => s.className)}`);
  check(pieces("persona").slice(-4).map((s) => s.dataset.mood).join() === "sad,happy,sad,happy", `umori, tu per ultimo: ${pieces("persona").slice(-4).map((s) => s.dataset.mood)}`);
  // La regola del round si legge sotto la frase, e allora nessuno dice la sua.
  check(words(pieces("fin-testa")[0]).endsWith(I18N.t("res.first_last")) && pieces("fumetto").length === 0, `con la prima e l'ultima presa: ${words(pieces("fin-testa")[0])} / ${pieces("fumetto").length}`);
  check(words(pieces("fin-cima")[0]).startsWith("Round 3 — 7 carte · "), `in alto: ${words(pieces("fin-cima")[0])}`);
  show(finished(four, { you: 2 })); // chi guarda sta sempre per primo, gli altri da quello alla sua sinistra
  check(pieces("esito").map((s) => words(s).split(/ \d/)[0]).join() === "Anna,Il Ragioniere,Mario,La Sfinge", `visto da un altro posto: ${pieces("esito").map(words)}`);

  // Un bot dice la sua, mai una persona; round dopo round non sempre la stessa cosa.
  const lines = new Set();
  for (let number = 1; number <= 10; number++) {
    show(finished([["Mario*", 1, 1, 11, 20], sfinge(9), ["Anna*", 1, 1, 11, 20], ["Il Ragioniere", 1, 1, 11, 15]], { round: { number } }));
    check(pieces("fumetto").length === 1, `round ${number}: nuvolette ${pieces("fumetto").length}`);
    lines.add(words(pieces("fumetto")[0]));
  }
  check(lines.size >= 3 && lines.has("I conti tornano."), `quello che dice il Ragioniere: ${[...lines]}`);
  show(finished([["Mario*", 1, 1, 11, 20], ["Anna*", 1, 1, 11, 20], luca]));
  check(drawn() && pieces("fumetto").length === 0, "a un tavolo di sole persone il gioco mette in bocca una frase a qualcuno");

  // «1 carta», e all'ultimo round il pulsante dice che cosa viene dopo.
  show(finished(four, { round: { number: 10, title: "1 carte" } }));
  check(words(pieces("fin-cima")[0]) === "Round 10 — 1 carta", `round da una carta: ${words(pieces("fin-cima")[0])}`);
  check(words(pieces("fin-avanti")[0]) === "Vedi com'è finita", `all'ultimo round il pulsante dice: ${words(pieces("fin-avanti")[0])}`);

  // Un nome non diventa mai un pezzo di pagina.
  show(finished([["Mario*", 1, 1, 11, 20], ["<img src=x>*", 1, 1, 11, 25], luca]));
  check(drawn() && created.every((s) => !String(s.innerHTML).includes("<img")) && read().includes("da &lt;img src=x&gt;"), `un nome con del codice: ${read()}`);

  // I pulsanti: avanti, e la tabella di sempre che si apre sopra e si richiude in quattro modi.
  const last = show(finished(four));
  check(words(pieces("fin-avanti")[0]) === "Prossimo round" && pieces("fin-altro").map(words).join() === "Tutti i punti", `pulsanti: ${pieces("fin-altro").map(words)}`);
  pieces("fin-avanti")[0].onclick();
  check(sent.splice(0).join() === "next_round", "«Prossimo round» non lo dice al tavolo");
  const openScores = pieces("fin-altro")[0].onclick;
  const tap = (id) => prop("resultOverlay", "onclick")({ target: element(id) });
  check(!tableOpen(), "la tabella parte aperta");
  for (const [how, close] of [["Chiudi", () => click("btnHideAllScores")], ["il tocco fuori", () => tap("resultOverlay")], ["il tocco sul disegno", () => tap("roundFinale")], ["il tasto indietro", () => heard.backButton({})]]) {
    openScores();
    check(tableOpen(), `«Tutti i punti» non apre la tabella (${how})`);
    tap("resultTable");
    check(tableOpen(), "toccando la tabella si chiude");
    close();
    check(!tableOpen() && drawn(), `${how} non chiude la tabella`);
  }
  // Quello che arriva intanto non rifa' il disegno (le animazioni ripartirebbero), e la tabella aperta resta aperta.
  openScores();
  show({ ...last, chat: [{ id: 1, player: "f2", name: "Anna", phrase: "ops" }] });
  check(pieces("finale-ui").length === 0 && tableOpen(), "una frase in chat rifa' il disegno o chiude la tabella");
  show({ ...last, game: { ...last.game, phase: "playing" } });
  check(prop("resultOverlay", "hidden") === true && !tableOpen(), "al round dopo la tabella resta aperta");

  // In ufficio e a chi guarda e basta: la tabella di sempre. Uscendo dall'ufficio torna il disegno.
  show(last);
  openScores();
  click("btnOffice");
  check(prop("resultOverlay", "hidden") === false && !drawn() && !tableOpen(), "in ufficio la fine del round e' ancora disegnata");
  click("btnOffice");
  check(drawn(), "uscendo dall'ufficio il disegno non torna");
  show(finished(four, { you: null }));
  check(prop("resultOverlay", "hidden") === false && !drawn() && created.filter((s) => /^<td>/.test(s.innerHTML)).length === 4, "chi guarda e basta non vede la tabella");
  // Cambiando ambiente a round finito si ridisegna col nuovo.
  show(last);
  created.length = 0;
  click("btnMenuStyle");
  pieces("scene-btn").find((s) => s.dataset.value === "circolo").onclick();
  check(pieces("scena-dietro").some((s) => s.innerHTML === SCENA.dietro("circolo", 0, "f-")) && drawn(), "cambiando ambiente la fine del round resta quella di prima");
  click("btnCloseStyle");

  /* La fine della partita: in grande chi ha vinto, gli altri dal secondo in giu'. */
  const end = (rows, more = {}) => { show(finished(rows, { over: true, ...more })); return words(pieces("fin-testa")[0]); };
  const plates = () => pieces("esito").map(words).join(" | ");
  const total = (name, score) => [name, 1, 1, 11, score];
  let head = end([total("Mario*", 54), total("Anna*", 40), total("La Sfinge", 42)]);
  check(drawn("endOverlay") && prop("resultOverlay", "hidden") === true && head === "Hai vinto! 54 punti, 12 più di chi ti segue.", `partita vinta: ${head}`);
  check(plates() === "Mario 1º posto 54 | La Sfinge 2º posto 42 | Anna 3º posto 40" && pieces("coriandoli").length === 1, `targhette a partita vinta: ${plates()}`);
  check(words(pieces("fin-giu")[0]) === `54 punti ${I18N.t("end.same")}` && [...pieces("fin-avanti"), ...pieces("fin-altro")].map(words).join() === "Gioca di nuovo,Lobby,Home",
        `sotto, a partita vinta: ${words(pieces("fin-giu")[0])} / ${[...pieces("fin-avanti"), ...pieces("fin-altro")].map(words)}`);
  created.length = 0;
  I18N.setLang("en");
  check(words(pieces("fin-testa")[0]) === "You won! 54 points, 12 more than the next one." && plates().includes("La Sfinge 2nd place 42"), `partita vinta, in inglese: ${words(pieces("fin-testa")[0])} / ${plates()}`);
  I18N.setLang("it");

  head = end([total("Mario*", 40), total("Anna*", 41), total("La Sfinge", 60)]);
  check(head === "Vince La Sfinge! 60 punti. Tu sei al 3º posto, con 40." && plates() === "La Sfinge 1º posto 60 | Anna 2º posto 41 | Mario 3º posto 40", `partita persa: ${head} / ${plates()}`);
  check(pieces("coriandoli").length === 0 && pieces("esito").filter((s) => s.className.split(" ").includes("io")).map((s) => words(s).split(" ")[0]).join() === "Mario", "a partita persa: coriandoli, o non si vede qual e' la tua targhetta");
  head = end([total("Mario*", 50), total("Anna*", 20), total("La Sfinge", 50)]);
  check(head === "Pareggio! Vincono Mario e La Sfinge con 50 punti." && plates().startsWith("Mario 1º posto 50 | La Sfinge 1º posto 50") && pieces("coriandoli").length === 1, `pari in testa: ${head} / ${plates()}`);
  head = end([total("Mario*", 20), total("Anna*", 50), total("La Sfinge", 50)]);
  check(head === "Pareggio! Vincono Anna e La Sfinge con 50 punti." && pieces("coriandoli").length === 0, `pari fra gli altri: ${head}`);
  head = end([total("Mario*", -5), total("Anna*", -20)]);
  check(head === "Hai vinto! −5 punti, 15 più di chi ti segue.", `vinta sotto zero: ${head}`);
  end(["Mario*", "Anna*", "Luca*", "La Sfinge", "Il Ragioniere"].map((name, i) => total(name, 50 - i)));
  check(plates().includes("Anna 2º 49"), `in cinque le targhette sono strette, basta il posto: ${plates()}`);

  // I pulsanti fanno quello che dicono. Chi non ospita puo' solo tornare in home.
  const press = (cls, label) => pieces(cls).find((s) => words(s) === label).onclick();
  end([total("Mario*", 54), total("Anna*", 40)]);
  press("fin-avanti", "Gioca di nuovo");
  press("fin-altro", "Lobby");
  const asked = sent.splice(0).join();
  check(asked === "rematch,new_game", `i pulsanti di fine partita: ${asked}`);
  end([total("Mario*", 54), total("Anna*", 40)], { host: "f1", is_host: false });
  check([...pieces("fin-avanti"), ...pieces("fin-altro")].map((s) => s.disabled).join() === "true,true,false" && words(pieces("fin-giu")[0]).endsWith(I18N.t("end.wait")),
        `per chi non ospita: ${words(pieces("fin-giu")[0])}`);
  press("fin-avanti", "Gioca di nuovo");
  check(!sent.length, "chi non ospita fa ricominciare la partita");
  press("fin-altro", "Home");
  check(prop("screenHome", "hidden") === false && prop("endOverlay", "hidden") === true, "«Home» a fine partita non porta alla home");
  delete globalThis.Capacitor;
}

function renderCampaignAgain() {
  click("btnCampHome");
  click("btnCampaign");
}

/* ---------------------------------------------------------------- scalata */

{
  const saved = () => JSON.parse(localStore.get("trans.climb") || "null");
  const text = (id) => String(prop(id, "textContent"));
  const html = (id) => String(prop(id, "innerHTML"));
  globalThis.confirm = () => true;

  // Col server Python il modulo non c'e': niente fascia in home.
  localStore.delete("trans.climb");
  localStore.delete("trans.stats");
  delete window.TRANS_CLIMB; // qui l'hanno gia' caricato le statistiche
  await openOnHome();
  check(prop("climbPanel", "hidden") === true, "senza il modulo della scalata la fascia in home c'e' lo stesso");

  climbModule = await import("../js/climb.js");
  const C = climbModule;
  window.TRANS_CLIMB = C;
  await openOnHome();
  check(prop("climbPanel", "hidden") === false, "in home manca la fascia della scalata");
  check(prop("climbNow", "hidden") === true && prop("climbSub", "hidden") === false && text("climbSub").startsWith("Tre vite.") && text("climbCta") === "Gioca",
        `scalata nuova in home: ${text("climbSub")} / ${text("climbCta")}`);
  check(text("climbShort") === "Otto tavoli e un duello" && html("climbLivesShort") === "", `scalata nuova, in una riga: ${text("climbShort")}`);

  // La mappa di una salita nuova: nove tavoli, il primo da giocare. Non si salva finche' non si gioca.
  created.length = 0;
  click("btnClimb");
  check(prop("screenClimb", "hidden") === false && prop("screenHome", "hidden") === true, "la fascia non apre la mappa");
  check(/^Codice [A-Z0-9]{4}$/.test(text("btnClimbCode")), `codice della salita: ${text("btnClimbCode")}`);
  const nodes = created.filter((x) => typeof x.className === "string" && x.className.split(" ")[0] === "camp-mission");
  check(nodes.length === 9 && nodes[0].className.endsWith(" now") && nodes[0].disabled === false && nodes.slice(1).every((x) => x.disabled === true && x.className.endsWith(" locked")),
        `i nove tavoli: ${nodes.map((x) => x.className + (x.disabled ? "!" : ""))}`);
  check(text("btnClimbGo") === "Gioca il tavolo 1" && text("climbKitN") === "0 su 5" && localStore.get("trans.climb") === undefined,
        `salita nuova: ${text("btnClimbGo")} / ${text("climbKitN")} / salvata ${localStore.get("trans.climb")}`);

  // Prima del tavolo: chi c'e', che cosa serve. Annulla non fa partire niente.
  click("btnClimbGo");
  check(prop("climbBriefOverlay", "hidden") === false && text("climbBriefTitle") === "Tavolo 1" && text("climbBriefStory") === "Contro Nonna Pina, Zio Tonino e Il Ragioniere.",
        `scheda del tavolo: ${text("climbBriefTitle")} / ${text("climbBriefStory")}`);
  check(created.some((x) => String(x.textContent).startsWith("10 punti: quelli della partita")), "la scheda non dice la soglia");
  click("btnClimbBriefCancel");
  check(prop("climbBriefOverlay", "hidden") === true && localStore.get("trans.climb") === undefined, "«Annulla» non chiude la scheda, o salva la salita");

  // Si gioca: il cartellino d'avorio dice punti, soglia e vite; Esci a meta' costa il tavolo.
  click("btnClimbGo");
  click("btnClimbBriefStart");
  check(await until(() => prop("screenGame", "hidden") === false), "il tavolo della scalata non parte");
  check(saved().inTable === true && saved().phase === "map", "giocando, la salita non risulta a un tavolo");
  check(prop("climbResultOverlay", "hidden") === true && prop("climbOffersOverlay", "hidden") === true, "al tavolo, prima della fine, c'e' un riquadro dell'esito o dei premi");
  check(prop("chipGoal", "hidden") === false && prop("chipRoom", "textContent") === "Scalata · tavolo 1" && html("chipGoal").startsWith("0 su 10 "),
        `cartellini alla scalata: ${prop("chipRoom", "textContent")} / ${html("chipGoal")}`);
  check(String(prop("chipGoal", "attr:aria-label")).startsWith("0 punti su 10 · 3 vite su 3"), `etichetta del cartellino: ${prop("chipGoal", "attr:aria-label")}`);
  created.length = 0;
  climbHandlers.onMessage({ type: "climb_progress", k: 0, rounds: 1, points: 24, need: 10, base: 17, lines: [], fresh: [{ id: "serie", points: 7 }, { id: "ferma", points: 2 }] });
  check(html("chipGoal").startsWith("24 su 10 "), `i punti non si aggiornano: ${html("chipGoal")}`);
  const toasts = created.filter((x) => x.className === "bonus-toast");
  check(toasts.length === 2 && String(toasts[0].innerHTML).includes("<span>Serie</span><b>+7</b>") && String(toasts[1].innerHTML).includes("<span>Mano ferma</span><b>+2</b>"),
        `bonus scattati: ${toasts.map((x) => x.innerHTML)}`);
  climbHandlers.onMessage({ type: "climb_progress", k: 5, rounds: 1, points: 99, need: 10, fresh: [] });
  check(html("chipGoal").startsWith("24 su 10 "), "il cartellino prende i punti di un altro tavolo");

  // Il tavolo vero, giocato fino in fondo: arriva l'esito della scalata, non quello della campagna.
  const table = climbLink.table;
  check(table.seats.slice(1).map((x) => x.name).join() === "Nonna Pina,Zio Tonino,Il Ragioniere", "avversari della scalata sbagliati");
  // La fine del round aspetta che l'ultima presa si sia vista; in alto porta anche i punti e le vite della salita.
  while (table.game.phase !== "round_over") bots.act(table.game, table.game.currentActor());
  created.length = 0;
  table.broadcast();
  check(prop("resultOverlay", "hidden") === true, "la fine del round copre l'ultima presa");
  check(await until(() => prop("resultOverlay", "hidden") === false) && prop("resultOverlay", "classes").has("con-finale"), "alla scalata la fine del round non e' disegnata");
  check(pieces("fin-cima").length === 1 && String(pieces("fin-cima")[0].innerHTML).endsWith(`<span>${html("chipGoal")}</span>`), `in alto alla fine del round: ${words(pieces("fin-cima")[0])}`);
  let guard = 0;
  while (!table.game.isOver) {
    if (++guard > 5000) throw new Error("il tavolo della scalata non finisce");
    const game = table.game;
    if (game.phase === "round_over") { climbLink.send({ type: "next_round" }); continue; }
    bots.act(game, game.currentActor());
    table.broadcast();
  }
  check(await until(() => prop("climbResultOverlay", "hidden") === false), "a fine tavolo non compare l'esito della scalata");
  check(prop("campResultOverlay", "hidden") === true && prop("endOverlay", "hidden") === true, "alla scalata compaiono anche l'esito della campagna o la fine partita");
  check(saved().phase === "result" && saved().inTable === false && saved().pending.k === 0, "l'esito del tavolo non e' stato salvato");
  const tableOutcome = saved().pending.pass;
  check(text("climbResultTitle") === (tableOutcome ? "Tavolo superato" : "Tavolo mancato") && text("btnClimbNext") === "Scegli il premio ›" && prop("btnClimbSkip", "hidden") === true,
        `esito del primo tavolo: ${text("climbResultTitle")} / ${text("btnClimbNext")}`);

  // Chiuso l'esito: tre premi (anche dopo un tavolo mancato); uno solo.
  created.length = 0;
  click("btnClimbNext");
  check(prop("screenClimb", "hidden") === false && prop("climbOffersOverlay", "hidden") === false && prop("climbResultOverlay", "hidden") === true, "chiuso l'esito non si va ai premi");
  check(saved().phase === "offers" && saved().lives === (tableOutcome ? 3 : 2) && saved().offers.length === 3, `dopo il primo tavolo: ${JSON.stringify(saved())}`);
  const offers = created.filter((x) => typeof x.className === "string" && x.className.split(" ")[0] === "offer");
  check(offers.length === 3, `premi offerti: ${offers.length}`);
  check(prop("btnClimbTakeNothing", "hidden") === true, "«Non prendo niente» compare con i posti liberi");
  offers[0].onclick();
  check(prop("climbOffersOverlay", "hidden") === true && saved().phase === "map" && saved().k === 1 && saved().owned.length + saved().actions.length === 1,
        `preso un premio: ${JSON.stringify(saved())}`);
  check(text("btnClimbGo") === "Gioca il tavolo 2", `dopo il premio: ${text("btnClimbGo")}`);

  // Esci a meta' tavolo: se non confermi resti; se confermi il tavolo e' mancato (una vita) e i premi arrivano lo stesso.
  const lives = saved().lives;
  click("btnClimbGo");
  click("btnClimbBriefStart");
  check(await until(() => prop("screenGame", "hidden") === false), "il secondo tavolo non parte");
  globalThis.confirm = () => false;
  click("btnLeave");
  check(prop("screenGame", "hidden") === false && saved().inTable === true && saved().lives === lives, "«Esci» senza conferma lascia il tavolo");
  globalThis.confirm = () => true;
  click("btnLeave");
  check(prop("screenClimb", "hidden") === false && prop("screenGame", "hidden") === true, "«Esci» non riporta alla mappa");
  check(saved().lives === lives - 1 && saved().phase === "offers" && saved().inTable === false && saved().log.at(-1).forfeit === undefined && saved().log.at(-1).pass === false,
        `tavolo lasciato: ${JSON.stringify(saved())}`);
  check(prop("climbOffersOverlay", "hidden") === false, "dopo un tavolo lasciato i premi non compaiono");

  // Un tavolo cominciato e senza la partita salvata (si e' giocato ad altro): all'avvio risulta mancato.
  localStore.set("trans.climb", JSON.stringify({ ...saved(), phase: "map", offers: [], k: 2, inTable: true, lives: 3 }));
  await openOnHome();
  check(saved().inTable === false && saved().lives === 2 && saved().phase === "offers", `app chiusa a meta' tavolo: ${JSON.stringify(saved())}`);
  check(text("climbNowText") === "Tavolo 4 di 8" && prop("climbNow", "hidden") === false && text("climbCta") === "Continua", `fascia con la salita in corso: ${text("climbNowText")}`);
  check(text("climbShort") === "Tavolo 4 di 8" && html("climbLivesShort") === html("climbNowLives") && html("climbLivesShort") !== "", `salita in corso, in una riga: ${text("climbShort")}`);

  // Il Ripescaggio: un tavolo mancato per poco. Si usa (niente vita persa) o si rifiuta (una vita in meno).
  const ripe = { ...C.newRun("RIPE"), k: 3, lives: 2, owned: ["ferma"], actions: ["ripescaggio"], got: { ferma: 1 } };
  const playTo = async (run, result) => {
    localStore.set("trans.climb", JSON.stringify(run));
    await openOnHome();
    click("btnClimb");
    click("btnClimbGo");
    click("btnClimbBriefStart");
    await until(() => prop("screenGame", "hidden") === false);
    climbHandlers.onMessage({ type: "climb_result", ...result });
    return until(() => prop("climbResultOverlay", "hidden") === false);
  };
  check(await playTo(ripe, { k: 3, base: 31, master: null, lines: [{ id: "ferma", count: 2, points: 4 }] }), "l'esito non compare");
  check(text("climbResultTitle") === "Tavolo mancato" && text("btnClimbNext") === "Usa il Ripescaggio" && prop("btnClimbSkip", "hidden") === false && text("btnClimbSkip") === "Non lo uso: perdo una vita"
        && prop("climbRipe", "hidden") === false && text("climbGaugeNote") === "Se non lo usi perdi una vita" && text("climbGaugeNeed") === "soglia 40 · mancano 5",
        `mancato per poco: ${text("climbResultTitle")} / ${text("btnClimbNext")} / ${text("climbGaugeNote")} / ${text("climbGaugeNeed")}`);
  click("btnClimbNext");
  check(text("climbResultTitle") === "Tavolo superato" && text("btnClimbNext") === "Scegli il premio ›" && prop("climbRipe", "hidden") === true && prop("btnClimbSkip", "hidden") === true && saved().actions.length === 0,
        `usato il Ripescaggio: ${text("climbResultTitle")} / ${text("btnClimbNext")}`);
  click("btnClimbNext");
  check(saved().lives === 2 && saved().phase === "offers" && saved().log.at(-1).rescued === true && prop("climbOffersOverlay", "hidden") === false, `col Ripescaggio: ${JSON.stringify(saved())}`);

  check(await playTo(ripe, { k: 3, base: 31, master: null, lines: [{ id: "ferma", count: 2, points: 4 }] }), "l'esito non compare (secondo giro)");
  click("btnClimbSkip");
  check(saved().lives === 1 && saved().actions.join() === "ripescaggio" && saved().phase === "offers", `Ripescaggio rifiutato: ${JSON.stringify(saved())}`);

  // Cinque talismani in mano: se ne prende un sesto lasciandone uno, oppure niente.
  const five = ["serie", "ferma", "nobile", "zero", "soglia"];
  localStore.set("trans.climb", JSON.stringify({ ...C.newRun("FULL"), k: 4, owned: five, got: Object.fromEntries(five.map((id, i) => [id, i + 1])), phase: "offers", offers: ["primoultimo", "mazziere", "quasi"] }));
  await openOnHome();
  created.length = 0;
  click("btnClimb");
  check(prop("climbOffersOverlay", "hidden") === false && prop("btnClimbTakeNothing", "hidden") === false, "con cinque talismani manca «Non prendo niente»");
  const fullOffers = created.filter((x) => typeof x.className === "string" && x.className.split(" ")[0] === "offer");
  created.length = 0;
  fullOffers[0].onclick();
  check(prop("climbReplaceOverlay", "hidden") === false && prop("climbOffersOverlay", "hidden") === true && prop("btnClimbReplace", "disabled") === true && saved().owned.join() === five.join(),
        "il sesto talismano non chiede quale lasciare");
  const pickable = created.filter((x) => typeof x.className === "string" && x.className.startsWith("pickable"));
  check(pickable.length === 5, `talismani da lasciare: ${pickable.length}`);
  pickable[1].onclick();
  check(prop("btnClimbReplace", "disabled") === false && text("btnClimbReplace") === "Lascia Mano ferma", `scelto cosa lasciare: ${text("btnClimbReplace")}`);
  click("btnClimbReplace");
  check(saved().owned.join() === ["serie", "primoultimo", "nobile", "zero", "soglia"].join() && saved().k === 5 && saved().phase === "map" && prop("climbReplaceOverlay", "hidden") === true,
        `sostituito: ${JSON.stringify(saved().owned)}`);
  // Lascia stare: si torna ai premi senza cambiare niente.
  localStore.set("trans.climb", JSON.stringify({ ...C.newRun("FULL"), k: 4, owned: five, phase: "offers", offers: ["primoultimo", "mazziere", "quasi"] }));
  await openOnHome();
  created.length = 0;
  click("btnClimb");
  created.filter((x) => typeof x.className === "string" && x.className.split(" ")[0] === "offer")[0].onclick();
  created.filter((x) => typeof x.className === "string" && x.className.startsWith("pickable"))[2].onclick();
  click("btnClimbReplaceBack");
  check(prop("climbOffersOverlay", "hidden") === false && prop("climbReplaceOverlay", "hidden") === true && saved().owned.join() === five.join(), "«Lascia stare» non torna ai premi");
  created.filter((x) => typeof x.className === "string" && x.className.split(" ")[0] === "offer")[1].onclick();
  check(prop("btnClimbReplace", "disabled") === true, "dopo «Lascia stare» il talismano da lasciare resta scelto");
  click("btnClimbReplaceBack");
  click("btnClimbTakeNothing");
  check(saved().k === 5 && saved().phase === "map" && saved().owned.join() === five.join(), `non preso niente: ${JSON.stringify(saved())}`);

  // Il duello: perso con vite in mano si rigioca subito, con un'altra mano; vinto finisce la salita.
  const duel = { ...C.newRun("DUEL"), k: 8, lives: 2, owned: five, got: {} };
  check(await playTo(duel, { k: 8, base: 40, master: 45, lines: [{ id: "serie", count: 2, points: 14 }] }), "l'esito del duello non compare");
  check(text("climbResultTitle") === "Duello perso" && text("btnClimbNext") === "Rivincita" && text("btnClimbSkip") === "Lascio la salita" && prop("btnClimbSkip", "hidden") === false
        && text("climbGaugeNeed") === "Maestro 85 (45 + vantaggio 40) · mancano 32" && text("climbGaugeNote") === "Perdi una vita (2 → 1)",
        `duello perso: ${text("climbResultTitle")} / ${text("btnClimbNext")} / ${text("climbGaugeNeed")} / ${text("climbGaugeNote")}`);
  const firstDeal = climbLink.table.game.players.map((x) => x.hand.join(" ")).join("|");
  click("btnClimbNext");
  check(await until(() => prop("screenGame", "hidden") === false && climbLink.table.game), "la rivincita non parte");
  check(saved().attempt === 1 && saved().lives === 1 && saved().inTable === true && saved().k === 8, `rivincita: ${JSON.stringify(saved())}`);
  check(climbLink.table.game.players.map((x) => x.hand.join(" ")).join("|") !== firstDeal, "la rivincita ha le stesse carte");
  check(prop("chipRoom", "textContent") === "Scalata · duello", `cartellino del duello: ${prop("chipRoom", "textContent")}`);
  climbHandlers.onMessage({ type: "climb_result", k: 8, base: 70, master: 45, lines: [{ id: "serie", count: 2, points: 14 }, { id: "ferma", count: 2, points: 4 }] }); // 88 contro 86
  check(await until(() => prop("climbResultOverlay", "hidden") === false) && text("climbResultTitle") === "Duello vinto" && text("btnClimbNext") === "Continua", `duello vinto: ${text("climbResultTitle")}`);
  click("btnClimbNext");
  check(prop("climbEndOverlay", "hidden") === false && text("climbEndTitle") === "La Scalata è tua" && text("climbEndLede") === "Hai battuto il Maestro alla mano 2." && text("climbEndTables") === "0 / 8" && text("climbEndCode") === "DUEL",
        `fine vinta: ${text("climbEndTitle")} / ${text("climbEndLede")} / ${text("climbEndTables")}`);
  check(saved().phase === "done" && saved().end.win === true, "la salita vinta non e' finita nel salvataggio");
  // Si conta una volta sola, e porta il traguardo; in home la fascia non la continua, ma dice che l'hai vinta.
  const climbStats = () => JSON.parse(localStore.get("trans.stats")).climb;
  check(JSON.stringify(climbStats()) === '{"played":1,"won":1,"best":0,"lives":1}' && !!JSON.parse(localStore.get("trans.stats")).unlocked.climb_win, `la salita vinta nelle statistiche: ${JSON.stringify(climbStats())}`);
  check(await until(() => text("toast") === "Traguardo: In cima"), `l'avviso del traguardo: ${text("toast")}`);
  await openOnHome();
  check(text("climbNowText") === "Già vinta" && html("climbNowLives") === "" && text("climbCta") === "Gioca" && climbStats().played === 1, `dopo una salita vinta, in home: ${text("climbNowText")} / ${text("climbCta")}`);

  // Persa all'ultima vita: nessuna rivincita.
  const last = { ...C.newRun("LAST"), k: 5, lives: 1, owned: ["serie"], got: { serie: 1 }, log: [{ k: 0, attempt: 0, points: 40, need: 10, pass: true, rescued: false }] };
  check(await playTo(last, { k: 5, base: 20, master: null, lines: [] }), "l'esito dell'ultima vita non compare");
  check(text("btnClimbNext") === "Continua" && prop("btnClimbSkip", "hidden") === true && text("climbGaugeNote") === "Perdi una vita (1 → 0)", `ultima vita: ${text("btnClimbNext")} / ${text("climbGaugeNote")}`);
  // Chiusa l'app davanti all'esito: riaperta la salita, l'esito e' ancora li', da chiudere.
  await openOnHome();
  click("btnClimb");
  check(prop("climbResultOverlay", "hidden") === false && text("climbResultTitle") === "Tavolo mancato" && saved().phase === "result", "riaprendo la salita l'esito in sospeso non compare");
  click("btnClimbNext");
  check(text("climbEndTitle") === "Salita finita" && text("climbEndLede") === "Hai perso l'ultima vita al tavolo 6, Il torneo: 20 punti su 55." && text("climbEndTables") === "1 / 8",
        `fine persa: ${text("climbEndTitle")} / ${text("climbEndLede")}`);
  I18N.setLang("en");
  check(text("climbEndTitle") === "Climb over" && text("climbEndLede") === "You lost your last life at table 6, The tournament: 20 points of 55.", `fine in inglese: ${text("climbEndTitle")} / ${text("climbEndLede")}`);
  I18N.setLang("it");
  // «Rigioca questa salita»: lo stesso codice; «Nuova salita»: un altro.
  click("btnClimbAgain");
  check(prop("climbEndOverlay", "hidden") === true && text("btnClimbCode") === "Codice LAST" && text("btnClimbGo") === "Gioca il tavolo 1", `rigioca: ${text("btnClimbCode")} / ${text("btnClimbGo")}`);
  check(JSON.stringify(climbStats()) === '{"played":2,"won":1,"best":1,"lives":1}', `la salita persa nelle statistiche: ${JSON.stringify(climbStats())}`);

  // Il codice di un amico si scrive toccando quello della salita. Uno sbagliato non cambia niente.
  const asked = [];
  let typed = null;
  globalThis.prompt = (message) => { asked.push(message); return typed; };
  for (typed of [null, "", "ABC", "AB-D", "ABCDE"]) click("btnClimbCode");
  check(text("btnClimbCode") === "Codice LAST" && saved().code === "LAST" && text("toast") === "Il codice di una salita ha 4 caratteri.", `codici sbagliati: ${text("btnClimbCode")} / ${text("toast")}`);
  check(asked[0].startsWith("Il codice di questa salita è LAST. ") && !asked[0].includes("finisce qui"), `la domanda del codice: ${asked[0]}`);
  typed = " k7qp ";
  click("btnClimbCode");
  await openOnHome();
  check(text("climbNowText") === "Tavolo 1 di 8", "la salita col codice di un amico si perde tornando in home");
  click("btnClimb");
  check(text("btnClimbCode") === "Codice K7QP" && climbStats().played === 2, `la salita col codice di un amico: ${text("btnClimbCode")}`);
  // A meta' salita lo dice: quella di adesso finisce, e si conta.
  localStore.set("trans.climb", JSON.stringify({ ...C.newRun("META"), k: 3, lives: 2, log: [true, false, true].map((pass, k) => ({ k, attempt: 0, points: 40, need: 10, pass, rescued: false })) }));
  await openOnHome();
  click("btnClimb");
  typed = "K7QP";
  click("btnClimbCode");
  check(asked.at(-1).startsWith("Il codice di questa salita è META. ") && asked.at(-1).endsWith("La salita di adesso finisce qui.") && text("btnClimbGo") === "Gioca il tavolo 1" && saved().code === "K7QP",
        `il codice a meta' salita: ${asked.at(-1)} / ${text("btnClimbGo")}`);
  check(JSON.stringify(climbStats()) === '{"played":3,"won":1,"best":2,"lives":1}', `la salita lasciata nelle statistiche: ${JSON.stringify(climbStats())}`);
  click("btnClimbHome");
  click("btnStats");
  check(html("statsRecords").includes(">2/8<") && html("statsRecords").includes("salite 3, vinte 1"), `la Scalata nelle statistiche: ${html("statsRecords")}`);
  click("btnCloseStats");
  // Lasciare la salita dopo un duello perso.
  const quit = { ...C.newRun("QUIT"), k: 8, lives: 3, owned: five, got: {} };
  check(await playTo(quit, { k: 8, base: 40, master: 45, lines: [] }), "l'esito non compare (lasciare)");
  click("btnClimbSkip");
  check(prop("climbEndOverlay", "hidden") === false && text("climbEndLede") === "Hai lasciato la salita al duello." && saved().end.win === false && saved().lives === 3, `lasciata la salita: ${text("climbEndLede")}`);
  click("btnClimbEndHome");
  check(prop("screenHome", "hidden") === false && prop("climbEndOverlay", "hidden") === true, "«Torna alla home» dalla fine della salita");

  // Mai vinta: in home si legge il record.
  localStore.delete("trans.climb");
  localStore.set("trans.stats", JSON.stringify({ v: 1, climb: { played: 1, won: 0, best: 5, lives: 0 } }));
  await openOnHome();
  check(prop("climbNow", "hidden") === false && text("climbNowText") === "Record: 5 su 8", `il record in home: ${text("climbNowText")}`);
  check(text("climbShort") === "Record: 5 su 8" && html("climbLivesShort") === "", `il record, in una riga: ${text("climbShort")}`);

  // Dati rovinati: la home si apre lo stesso, da una salita nuova.
  localStore.set("trans.climb", "{rotto");
  localStore.delete("trans.stats");
  await openOnHome();
  check(prop("climbNow", "hidden") === true && text("climbCta") === "Gioca", "con il salvataggio rotto la fascia non e' «nuova»");
  localStore.delete("trans.climb");
}

/* ----------------------------------------------- la partita lasciata a meta' */

{
  const kept = () => localStore.get("trans.saved") || "";
  const atTable = () => prop("screenGame", "hidden") === false;
  const climbNow = () => JSON.parse(localStore.get("trans.climb"));
  /** Tre mosse, e quello che c'e' sul tavolo: poi openOnHome chiude l'app e la riapre. */
  const playABit = async (link) => {
    check(await until(atTable), "la partita non parte");
    for (let i = 0; i < 3; i++) {
      bots.act(link.table.game, link.table.game.currentActor());
      link.table.broadcast();
    }
    return JSON.stringify(link.table.snapshotFor(link.table.hostId).game);
  };
  const same = (link, seen, what) => check(atTable() && JSON.stringify(link.table.snapshotFor(link.table.hostId).game) === seen, `${what}: riaprendo non c'e' la stessa partita`);
  globalThis.confirm = () => true;
  localStore.delete("trans.saved");
  localStore.set("trans.name", "Mario");
  loc.hash = "";

  // Contro i bot. La lobby non si salva; la partita si', a ogni mossa; «Esci» la lascia davvero.
  await openOnHome();
  click("btnBots");
  check(await until(() => prop("screenLobby", "hidden") === false) && kept() === "", "si salva anche la lobby");
  for (const level of ["facile", "esperto"]) offlineLink.send({ type: "add_bot", level });
  offlineLink.send({ type: "start" });
  let left = offlineLink;
  let seen = await playABit(left);
  created.length = 0;
  await openOnHome();
  same(offlineLink, seen, "contro i bot");
  check(offlineLink !== left && prop("toast", "textContent") === "Riprendi da dove avevi lasciato." && prop("chipRoom", "textContent") === "Contro i bot",
        `ripresa: ${prop("toast", "textContent")} / ${prop("chipRoom", "textContent")}`);
  // Uno stato che non si riesce a disegnare non prende il posto di quello buono.
  const good = kept();
  const consoleError = console.error;
  console.error = () => {};
  bots.act(offlineLink.table.game, offlineLink.table.game.currentActor());
  const whole = offlineLink.table.snapshotFor(offlineLink.table.hostId);
  offlineHandlers.onMessage({ ...whole, game: { ...whole.game, round: null } });
  console.error = consoleError;
  check(kept() === good && localStore.has("trans.errors"), "si e' salvato uno stato che non si disegna");
  localStore.delete("trans.errors");
  click("btnLeave");
  check(kept() === "" && prop("screenHome", "hidden") === false, "«Esci» non lascia davvero la partita");
  await openOnHome();
  check(prop("screenHome", "hidden") === false, "dopo «Esci» riaprendo si torna al tavolo");

  // A partita finita non c'e' niente da riprendere.
  click("btnSpecialGame");
  await until(() => prop("screenLobby", "hidden") === false);
  offlineLink.send({ type: "add_bot", level: "facile" });
  offlineLink.send({ type: "start" });
  seen = await playABit(offlineLink);
  await openOnHome();
  same(offlineLink, seen, "partita speciale");
  check(offlineLink.table.special !== null, "la Partita speciale riprende da partita normale");
  while (!offlineLink.table.game.isOver) {
    const { game } = offlineLink.table;
    if (game.phase === "round_over") game.advanceRound();
    else bots.act(game, game.currentActor());
  }
  offlineLink.table.broadcast();
  check(kept() === "", "si riprende una partita finita");
  click("btnEndHome");

  // Una missione e la sfida del giorno: si riprende con obiettivo e progressi.
  created.length = 0; // solo le missioni di questa pagina, non di quelle aperte prima
  click("btnCampaign");
  created.filter((x) => typeof x.className === "string" && x.className.startsWith("camp-mission"))[0].onclick();
  click("btnMissionStart");
  seen = await playABit(campaignLink);
  await openOnHome();
  same(campaignLink, seen, "missione");
  check(prop("chipGoal", "hidden") === false && campaignHandlers.mission === JSON.parse(kept()).mission, "la missione ripresa ha perso l'obiettivo");
  click("btnLeave");
  check(kept() === "" && prop("screenCampaign", "hidden") === false, "«Esci» dalla missione ripresa");
  click("btnCampHome");
  click("btnDaily");
  await until(() => prop("ticketWait", "hidden") === true, 60000);
  click("btnDailyPlay");
  seen = await playABit(dailyLink);
  await openOnHome();
  same(dailyLink, seen, "sfida del giorno");
  click("btnLeave");
  check(kept() === "" && prop("screenDaily", "hidden") === false, "«Esci» dalla sfida ripresa");

  // Scalata: chiudere l'app non costa piu' il tavolo.
  localStore.set("trans.climb", JSON.stringify({ ...climbModule.newRun("KEEP"), k: 1 }));
  const startClimb = async () => {
    await openOnHome();
    click("btnClimb");
    click("btnClimbGo");
    click("btnClimbBriefStart");
    return playABit(climbLink);
  };
  seen = await startClimb();
  await openOnHome();
  same(climbLink, seen, "scalata");
  check(climbNow().inTable === true && climbNow().lives === 3 && climbNow().k === 1, `scalata ripresa: ${JSON.stringify(climbNow())}`);
  // Da un invito si va dagli amici: il tavolo della scalata aspetta, e si riprende aprendo la Scalata.
  localStore.delete("trans.name");
  loc.hash = "#ABCD";
  loadApp();
  await sleep(30);
  check(!atTable() && climbNow().inTable === true && kept() !== "", "aprendo un invito si perde il tavolo della scalata");
  loc.hash = "";
  click("btnClimb");
  check(await until(atTable), "aprendo la Scalata non si riprende il tavolo");
  same(climbLink, seen, "scalata dopo l'invito");
  click("btnLeave");
  check(climbNow().lives === 2 && kept() === "", "«Esci» dalla scalata ripresa non costa il tavolo");
  localStore.set("trans.name", "Mario");

  // Un salvataggio che non si apre si butta: si riparte dalla home, e la scalata conta il tavolo mancato.
  localStore.set("trans.climb", JSON.stringify({ ...climbModule.newRun("KEEP"), k: 1 }));
  await startClimb();
  const old = JSON.parse(kept());
  delete old.table.game.history;
  localStore.set("trans.saved", JSON.stringify(old));
  await openOnHome();
  check(prop("screenHome", "hidden") === false && kept() === "" && climbNow().lives === 2 && climbNow().inTable === false, "un salvataggio di un'altra versione blocca l'avvio");
  check(localStore.has("trans.errors"), "un salvataggio che non si apre non lascia una nota");
  localStore.delete("trans.errors");
  localStore.set("trans.saved", "{rotto");
  await openOnHome();
  check(prop("screenHome", "hidden") === false, "un salvataggio rovinato blocca l'avvio");
  for (const key of ["saved", "climb"]) localStore.delete(`trans.${key}`);
}

/* -------------------------------------------- i progressi su un altro telefono */

{
  const before = new Map(localStore);
  const phone = (values) => {
    localStore.clear();
    for (const [k, v] of Object.entries(values)) localStore.set("trans." + k, typeof v === "string" ? v : JSON.stringify(v));
  };
  const all = () => JSON.stringify([...localStore].sort());
  const now = (key) => localStore.get("trans." + key);
  const old = {
    name: "Niccolò €", campaign: campaignModule.completeProgress(), climb: climbModule.newRun("K7QP"), look: { felt: "blu" },
    daily: { days: { "2026-12-08": { done: true, stars: [true, false], tries: 2, best: null } }, earned: {} },
    stats: { v: 1, rounds: 40, hits: 22, unlocked: { first_game: "2026-12-01" }, open: { key: "TAVO|pid-vecchio,pid-amico", mode: "friends", round: 3, seen: 3, bids: 3, missed: false, done: false } },
  };
  const secrets = { pid: "pid-vecchio", secret: "segreto-vecchio", room: "TAVO", saved: "tavolo-in-corso", errors: "[]", blocked: '["pid-nemico"]' };
  phone({ ...old, ...secrets });
  await openOnHome();
  let copied = "";
  navigator.clipboard = { writeText: async (text) => { copied = text; } };
  click("btnStats");
  check(prop("btnBackupCopy", "disabled") === true && await until(() => prop("btnBackupCopy", "disabled") === false), "«Copia» si puo' toccare prima che il testo sia pronto, o non lo e' mai");
  click("btnBackupCopy");
  await sleep(5);
  check(/^I miei progressi di Dichiaro, \d+ [a-z]+\. .*\n\nDICHIARO:[A-Za-z0-9+/=]+:$/.test(copied) && String(prop("toast", "textContent")).startsWith("Progressi copiati"), `il testo copiato: ${copied.slice(0, 150)}`);
  const inside = gunzipSync(Buffer.from(/DICHIARO:(.+):/.exec(copied)[1], "base64")).toString();
  check(JSON.parse(now("stats")).open.key === old.stats.open.key && !/pid-|segreto|TAVO|tavolo-in-corso/.test(inside), `nel testo ci sono identificativi: ${inside}`);
  navigator.clipboard = { writeText: async () => { throw new Error("no"); } };
  click("btnBackupCopy");
  await sleep(5);
  check(prop("toast", "textContent") === "Qui non riesco a copiare i progressi.", `copia non riuscita: ${prop("toast", "textContent")}`);

  // Sull'altro telefono: testi sbagliati e «no» non cambiano niente.
  let pasted = null;
  let yes = true;
  let reloads = 0;
  globalThis.prompt = () => pasted;
  globalThis.confirm = () => yes;
  loc.reload = () => { reloads++; };
  phone({ name: "Altro", special: { specials: {} }, stats: { v: 1, rounds: 3, hits: 1 }, pid: "pid-nuovo", secret: "segreto-nuovo" });
  await openOnHome();
  localStore.set("trans.saved", "partita di prima");
  const untouched = all();
  const code = (text) => `DICHIARO:${gzipSync(text).toString("base64")}:`;
  for (pasted of [null, "", "ciao", copied.slice(0, -40), copied.slice(0, -40) + "\nInviato alle 15:03", copied.replace("DICHIARO:", ""), code("null"), code("5"), code('{"stats":5}'), `DICHIARO:${btoa('{"stats":"{}"}')}:`]) {
    click("btnBackupPaste");
    await sleep(10);
    check(all() === untouched && reloads === 0, `un testo sbagliato cambia i progressi: ${String(pasted).slice(-60)}`);
  }
  check(prop("toast", "textContent") === "In questo testo non ci sono progressi, o ne manca un pezzo.", `testo sbagliato: ${prop("toast", "textContent")}`);
  pasted = `[22/12, 15:03] Luigi: ${copied.replace(/.{70}/g, "$&\r\n")}\nInviato da: telefono`;
  yes = false;
  click("btnBackupPaste");
  await sleep(10);
  check(all() === untouched && reloads === 0, "«Annulla» cambia i progressi");
  yes = true;
  click("btnBackupPaste");
  await until(() => reloads);
  check(reloads === 1 && now("name") === old.name && ["campaign", "climb", "look", "daily"].every((key) => now(key) === JSON.stringify(old[key])), `progressi ripresi: ${all()}`);
  const stats = JSON.parse(now("stats"));
  check(stats.hits === 22 && stats.unlocked.first_game === "2026-12-01" && stats.open === null, `statistiche riprese: ${now("stats")}`);
  check(now("pid") === "pid-nuovo" && now("secret") === "segreto-nuovo" && !now("saved") && !now("special"), `restano del telefono nuovo: ${all()}`);
  await openOnHome();
  check(prop("playerName", "value") === old.name && String(prop("statsCount", "textContent")).endsWith("/24") && prop("climbNowText", "textContent") === "Tavolo 1 di 8", `la home coi progressi ripresi: ${prop("playerName", "value")} / ${prop("climbNowText", "textContent")}`);
  localStore.clear();
  for (const [k, v] of before) localStore.set(k, v);
}

/* ----------------------------------------------------------- mano guidata */

{
  tutorialModule = await import("../js/tutorial.js");
  const saved = new Map(localStore);
  const fresh = () => { localStore.clear(); };
  const welcomeShown = () => prop("tutorialWelcomeOverlay", "hidden") === false;
  const heard = {};
  globalThis.Capacitor = { Plugins: { App: { addListener: (name, fn) => { heard[name] = fn; return Promise.resolve({ remove() {} }); } } } };

  // Proposta solo a chi non ha niente di salvato, e non a chi arriva da un invito.
  fresh();
  await openOnHome();
  check(welcomeShown(), "al primo avvio manca la proposta della mano guidata");
  for (const key of ["name", "pid", "stats", "campaign", "daily", "climb", "saved", "tutorial"]) {
    fresh();
    localStore.set("trans." + key, key === "tutorial" || key === "name" || key === "pid" ? "1" : "{}");
    await openOnHome();
    check(!welcomeShown(), `con «${key}» gia' salvato la mano guidata si propone lo stesso`);
  }
  fresh();
  loc.hash = "#WXYZ";
  loadApp();
  await sleep(30);
  check(!welcomeShown(), "chi arriva da un invito trova la proposta davanti");

  // «So già giocare» e il tasto indietro la chiudono per sempre.
  for (const [how, dismiss] of [["«So già giocare»", () => click("btnTutorialNo")], ["il tasto indietro", () => heard.backButton({})]]) {
    fresh();
    await openOnHome();
    dismiss();
    check(!welcomeShown() && localStore.get("trans.tutorial") === "1", `${how} non chiude la proposta per sempre`);
    await openOnHome();
    check(!welcomeShown(), `dopo ${how} la proposta torna`);
  }

  // La mano, come la vede chi impara.
  const kids = (id) => (prop(id, "children") || []).map((el) => el.__store);
  const lines = () => kids("coachText").map((el) =>
    (typeof el.innerHTML === "string" ? el.innerHTML.replace(/<[^>]+>/g, "") : String(el.textContent)).replace(/︎/g, ""));
  const cards = () => kids("hand").map((el) => ({ card: el.dataset.card, cls: String(el.className), el }));
  const bidButtons = () => kids("bidGrid");
  const wanted = () => cards().filter((c) => c.cls.includes("coach-target")).map((c) => c.card).join();
  const playable = () => cards().filter((c) => typeof c.el.onclick === "function" && c.el.tabIndex === 0).map((c) => c.card).join();
  const hasClass = (id, name) => !!prop(id, "classes") && prop(id, "classes").has(name);
  const coaching = (id) => hasClass(id, "coaching");
  const screenHas = (name) => hasClass("screenGame", name);
  const next = () => click("btnCoachNext");
  const atStep = (first) => until(() => (lines()[0] || "").startsWith(first));

  fresh();
  await openOnHome();
  click("btnTutorialStart");
  check(!welcomeShown() && localStore.get("trans.tutorial") === "1", "«Inizia» non chiude la proposta");
  check(await atStep("Si gioca a prese"), `la mano non parte: ${lines()}`);
  check(prop("screenGame", "hidden") === false && screenHas("tut") && prop("coach", "hidden") === false, "al tavolo manca la guida");
  check(prop("chipRoom", "textContent") === "Mano guidata" && prop("chipRound", "hidden") === true && prop("btnLeave", "hidden") === true,
        `in alto: ${prop("chipRoom", "textContent")} / round ${prop("chipRound", "hidden")} / esci ${prop("btnLeave", "hidden")}`);
  check(lines().length === 2 && prop("btnCoachNext", "hidden") === false && prop("coachBar", "style").width === "10%",
        `passo 1: ${lines()} / ${prop("coachBar", "style").width}`);
  check(wanted() === "" && !coaching("hand"), "al primo passo c'e' gia' una carta indicata");

  next();
  check(lines()[0].startsWith("I cuori ♥") && wanted() === "KH" && coaching("hand"), `passo 2: ${lines()} / ${wanted()}`);
  check(kids("coachText")[0].innerHTML.includes('<span class="red-suit">♥'), "nella guida il cuore non e' rosso");

  next();
  check(await atStep("Zia Rosetta dice 1, Nonno Pino 0"), `passo 3: ${lines()}`);
  check(prop("bidPanel", "hidden") === false && bidButtons().map((b) => b.textContent).join() === "0,1,2,3", "manca il pannello dei numeri");
  check(bidButtons()[2].className === "banned coach-target" && bidButtons().every((b) => b.disabled === true && !b.onclick) && !coaching("bidGrid"),
        `al passo del numero spento si tocca: ${bidButtons().map((b) => `${b.textContent}:${b.className}:${!!b.onclick}`)}`);

  next();
  check(lines().join(" / ") === "Col K♥ una presa è quasi sicura. / Dichiara 1." && prop("btnCoachNext", "hidden") === true, `passo 4: ${lines()}`);
  check(coaching("bidGrid") && bidButtons()[1].className === "coach-target" && typeof bidButtons()[1].onclick === "function"
        && [0, 3].every((i) => !bidButtons()[i].onclick && bidButtons()[i].disabled === true),
        `al passo della dichiarazione: ${bidButtons().map((b) => `${b.textContent}:${b.className}:${!!b.onclick}`)}`);
  // Da tastiera solo l'1: con lo 0 il pannello di conferma resta chiuso.
  const keys = listeners.keydown.at(-1);
  keys({ key: "0", target: { tagName: "DIV" } });
  check(prop("bidConfirm", "hidden") === true, "con lo 0 da tastiera si arriva a confermare");

  bidButtons()[1].onclick();
  check(lines()[1] === "Tocca Confermo." && prop("bidConfirm", "hidden") === false && hasClass("btnBidConfirm", "coach-target"),
        `conferma: ${lines()}`);
  check(bidButtons()[1].className === "chosen" && bidButtons().every((b) => !String(b.className).includes("coach-target")),
        `al passo «Confermo» il numero resta indicato: ${bidButtons().map((b) => b.className)}`);
  // «Confermo» compare dov'era il numero: il secondo tocco di un doppio tocco non dichiara.
  click("btnBidConfirm");
  check(prop("bidPanel", "hidden") === false, "un doppio tocco su un numero dichiara senza chiedere");
  await doubleTap();
  click("btnBidConfirm");
  check(prop("bidPanel", "hidden") === true, "dopo «Confermo» il pannello resta");
  check(lines().join() === "Col K♥ una presa è quasi sicura.", `mentre giocano i bot: ${lines()}`);

  check(await atStep("Zia Rosetta ha aperto a fiori"), `passo 5: ${lines()}`);
  check(wanted() === "9C" && playable() === "9C" && coaching("hand"), `rispondi al seme: ${wanted()} / ${playable()}`);
  cards().find((c) => c.card === "9C").el.onclick();

  check(lines()[0] === "L'A♣ è il fiore più alto: la presa va a Zia Rosetta.", `passo 6: ${lines()}`);
  // La presa resta sul panno ben oltre il solito, finche' non si tocca «Avanti».
  await sleep(1900);
  I18N.setLang("it");
  check(kids("trickArea").length === 3, `la presa non resta mentre la si spiega: ${kids("trickArea").length} carte`);
  next();
  check(kids("trickArea").every((el) => String(el.className).includes("collect")), "dopo «Avanti» la presa non vola da chi l'ha vinta");
  check(await until(() => kids("trickArea").every((el) => !String(el.className).includes("collect"))), "la presa non sparisce");

  check(await atStep("Zia Rosetta apre a picche"), `passo 7: ${lines()}`);
  check(wanted() === "KH" && playable() === "KH" && cards().find((c) => c.card === "4D").cls.includes("blocked"),
        `usa la briscola: ${wanted()} / ${playable()}`);
  cards().find((c) => c.card === "KH").el.onclick();
  check(lines()[0].startsWith("Presa tua!") && wanted() === "4D" && playable() === "4D", `passo 8: ${lines()} / ${wanted()}`);
  cards().find((c) => c.card === "4D").el.onclick();

  check(await until(() => prop("resultOverlay", "hidden") === false), "il riepilogo dei punti non compare");
  check(prop("resultTitle", "textContent") === "Come si fanno i punti" && String(prop("tutorialNote", "textContent")).includes("Nonno Pino ha sbagliato")
        && prop("tutorialNote", "hidden") === false, `riepilogo: ${prop("resultTitle", "textContent")} / ${prop("tutorialNote", "textContent")}`);
  check(!prop("resultOverlay", "classes").has("con-finale"), "alla mano guidata la fine del round e' il disegno, senza la spiegazione dei punti");
  check(prop("btnTutorialNext", "hidden") === false && prop("btnNextRound", "hidden") === true && prop("resultHint", "hidden") === true,
        "nel riepilogo della guida c'e' ancora «Prossimo round»");
  I18N.setLang("en");
  check(prop("resultTitle", "textContent") === "How points work" && String(prop("tutorialNote", "textContent")).includes("Nonno Pino missed")
        && lines()[0].startsWith("Your trick!"), `in inglese: ${prop("resultTitle", "textContent")} / ${lines()}`);
  I18N.setLang("it");

  click("btnTutorialNext");
  check(prop("tutorialEndOverlay", "hidden") === false && prop("resultOverlay", "hidden") === true, "dopo i punti non compare «Ora sai giocare»");
  check(!localStore.has("trans.stats") && !localStore.has("trans.pid") && !localStore.has("trans.name"),
        `la mano guidata ha salvato: ${[...localStore.keys()]}`);
  click("btnTutorialPlay");
  check(await until(() => prop("screenLobby", "hidden") === false) && prop("tutorialEndOverlay", "hidden") === true
        && prop("chipRoom", "textContent") === "Contro i bot", `«Gioca contro i bot»: ${prop("chipRoom", "textContent")}`);

  // Da Regole, lontano dal tavolo; a un tavolo il richiamo non c'e'.
  click("btnRules");
  check(prop("btnTutorialTry", "hidden") === true, "a un tavolo le Regole offrono la mano guidata");
  await openOnHome();
  click("btnRules");
  check(prop("btnTutorialTry", "hidden") === false, "dalle Regole in home manca «Prova la mano guidata»");
  click("btnTutorialTry");
  check(await atStep("Si gioca a prese") && prop("rulesOverlay", "hidden") === true, "da Regole la mano non parte");
  const link = tutorialLink;
  click("btnCoachSkip");
  check(prop("screenHome", "hidden") === false && link.table === null, "«Salta» non torna alla home o lascia il tavolo aperto");

  // Alla fine, «Torna alla home» e il tasto indietro fanno la stessa cosa.
  for (const [how, leave] of [["«Torna alla home»", () => click("btnTutorialHome")], ["il tasto indietro", () => heard.backButton({})]]) {
    click("btnRules");
    prop("coachText", "children").length = 0; // le frasi della mano di prima
    click("btnTutorialTry");
    await atStep("Si gioca a prese");
    const table = tutorialLink;
    // La mano intera, senza rifare i controlli di prima.
    next();
    next();
    await atStep("Zia Rosetta dice 1");
    next();
    bidButtons()[1].onclick();
    await doubleTap();
    click("btnBidConfirm");
    await atStep("Zia Rosetta ha aperto");
    cards().find((c) => c.card === "9C").el.onclick();
    next();
    await atStep("Zia Rosetta apre a picche");
    cards().find((c) => c.card === "KH").el.onclick();
    cards().find((c) => c.card === "4D").el.onclick();
    await until(() => prop("resultOverlay", "hidden") === false);
    click("btnTutorialNext");
    check(prop("tutorialEndOverlay", "hidden") === false, `manca la fine (${how})`);
    leave();
    check(prop("screenHome", "hidden") === false && prop("tutorialEndOverlay", "hidden") === true && table.table === null,
          `${how} non torna alla home`);
  }

  delete globalThis.Capacitor;
  localStore.clear();
  for (const [k, v] of saved) localStore.set(k, v);
}

check(!localStore.has("trans.errors"), `errori dell'app durante il test: ${localStore.get("trans.errors")}`);

if (failures.length) {
  console.error(`${failures.length} controlli falliti su ${checks}:`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`app.mjs: ${checks} controlli ok`);
process.exit(0);
