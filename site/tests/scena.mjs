/* La scena del tavolo (web/scena.js, web/volti.js e la loro parte di style.css):
 * ogni personaggio ha la sua faccia, nessuno siede sopra un altro (al tavolo, in home
 * e a fine round), le facce non svelano una dichiarazione coperta, i disegni rispettano
 * la CSP e lo stile non lascia pezzi della scena in modalita' ufficio.
 *
 *   node site/tests/scena.mjs
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { BOT_NAMES } from "../js/room.js";
import { MISSIONS } from "../js/campaign.js";
import { TABLES } from "../js/climb.js";
import { TUTORIAL_BOTS } from "../js/tutorial.js";
import { FELTS } from "../js/looks.js";

const require = createRequire(import.meta.url);
const VOLTI = require("../../web/volti.js");
const SCENA = require("../../web/scena.js");
const I18N = require("../../web/i18n.js");
const text = (file) => readFileSync(new URL("../../" + file, import.meta.url), "utf8");

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}
const same = (a, b, message) => check(JSON.stringify(a) === JSON.stringify(b), `${message}: ${JSON.stringify(a)} invece di ${JSON.stringify(b)}`);

/* ------------------------------------------------------------------ i volti -- */

/* I nomi si leggono da dove il gioco li prende. Il cast della sfida del giorno non e' esportato. */
const cast = [...text("site/js/daily.js").match(/const CAST = \{([\s\S]*?)\n\};/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const names = new Set([
  ...Object.values(BOT_NAMES).flat(), ...cast, ...TUTORIAL_BOTS,
  ...[...MISSIONS, ...TABLES].flatMap((m) => m.opponents.map(([name]) => name)),
]);
check(cast.length >= 9 && names.size >= 25, `trovati solo ${names.size} personaggi: il controllo non li legge piu' tutti`);
for (const name of names) {
  const face = VOLTI.diBot(name);
  check(VOLTI._volti.includes(face), `«${name}» non ha un volto in volti.js`);
  same(VOLTI.diBot(name + " 2"), face, `il secondo «${name}» al tavolo ha un'altra faccia`);
}
same(new Set([...names].map(VOLTI.diBot)).size, names.size, "due personaggi hanno la stessa faccia");
for (const name of ["Anna", "", null, undefined, "constructor", "__proto__", "toString 2"]) same(VOLTI.diBot(name), "", `«${name}» non e' un personaggio`);

/** Quello che la CSP non lascia passare, o che lascerebbe un disegno rotto. */
function drawing(svg, what) {
  check(!/\sstyle\s*=|<style|<script|\son\w+\s*=|<foreignObject|xlink:href|href="(?!#)/i.test(svg), `${what}: c'e' uno stile o uno script nell'SVG`);
  check(!/undefined|NaN|\[object/.test(svg), `${what}: un valore mancante nel disegno`);
  const open = [];
  for (const [, close, tag, auto] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    if (close) check(open.pop() === tag, `${what}: </${tag}> chiude un altro elemento`);
    else if (!auto) open.push(tag);
  }
  same(open, [], `${what}: elementi non chiusi`);
  const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  same(new Set(ids).size, ids.length, `${what}: id ripetuti`);
  for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) check(ids.includes(id), `${what}: url(#${id}) non punta a niente`);
}

for (const face of VOLTI._volti) {
  const svg = VOLTI.svg(face, "happy");
  drawing(svg, `volto ${face}`);
  check(svg.includes('data-mood="happy"'), `${face}: l'umore non arriva al disegno`);
  for (const mood of ["calm", "happy", "sad"]) check(svg.includes(`"m ${mood}"`), `${face}: manca l'umore ${mood}`);
  const colours = VOLTI.colori(face);
  for (const [, name] of svg.matchAll(/var\((--[\w-]+)\)/g)) check(/^#[0-9a-f]{3,8}$/i.test(colours[name] || ""), `${face}: ${name} non ha un colore`);
}
drawing(VOLTI.svg("inventato", "calm"), "volto che non c'e'");
for (const rank of ["K", "Q", "J"]) { check(VOLTI.figura(rank).includes("<svg"), `manca la figura ${rank}`); drawing(VOLTI.figura(rank), `figura ${rank}`); }
for (const suit of ["H", "D", "C", "S"]) { check(VOLTI.seme(suit).includes("<svg"), `manca il seme ${suit}`); drawing(VOLTI.seme(suit), `seme ${suit}`); }
for (const odd of ["7", "", undefined, "constructor", "toString"]) { same(VOLTI.figura(odd), "", "una figura che non esiste"); same(VOLTI.seme(odd), "", "un seme che non esiste"); }

/* Le persone: la faccia viene dal nome, uguale per tutti, e finche' ce n'e' non si ripete. */
const people = ["Anna", "Marco", "Giulia", "Luca", "Sara", "Pietro", "Elena"].map((name) => ({ name, is_bot: false }));
same(SCENA.facce(people), SCENA.facce(people.map((p) => ({ ...p, connected: false, score: 9 }))), "la faccia dipende solo dal nome");
for (let n = 1; n <= 6; n++) same(new Set(SCENA.facce(people.slice(0, n))).size, n, `${n} persone, facce diverse`);
same(new Set(SCENA.facce(people)).size, 6, "la settima persona riprende una faccia");
same(new Set(SCENA.facce(Array.from({ length: 6 }, () => ({ name: "Anna", is_bot: false })))).size, 6, "sei persone con lo stesso nome");
check(new Set(people.map((p) => VOLTI.ospite(p.name))).size >= 3, "i nomi finiscono quasi tutti sulla stessa faccia");
same(SCENA.facce([{ name: "La Sfinge", is_bot: true }, { name: "La Sfinge", is_bot: false }]).map((f) => f.startsWith("ospite")), [false, true], "una persona che si chiama come un bot resta una persona");
for (const face of SCENA.facce([{ name: "Un bot nuovo", is_bot: true }, { name: "", is_bot: false }])) check(VOLTI._volti.includes(face), "un nome mai visto ha comunque un volto");

/* ------------------------------------------------------------ chi siede dove -- */

const STAGE = { largo: { half: 915 / 2, height: 412 }, stretto: { half: 260, height: 752 } };
for (let n = 1; n <= 6; n++) {
  for (const [kind, { half, height }] of Object.entries(STAGE)) {
    const seats = SCENA.posti(n)[kind], where = `${n} avversari, palco ${kind}`;
    same(seats.length, n, `${where}: posti`);
    seats.forEach((seat, i) => {
      check(Object.values(seat).every((v) => typeof v === "boolean" || Number.isFinite(v)), `${where}: misure non valide`);
      check(Math.abs(seat.x) + seat.w / 2 <= half + 2, `${where}: il busto ${i + 1} esce dallo schermo`);
      check(seat.y > 60 && seat.t > 60 && seat.t < height * .62, `${where}: il posto ${i + 1} e' fuori altezza`);
      check(seat.larga >= 104, `${where}: la targhetta ${i + 1} non ha posto`);
      same(seat.x + seats[n - 1 - i].x, 0, `${where}: il posto ${i + 1} non e' simmetrico`);
      if (!i) return;
      const gap = seat.x - seats[i - 1].x;
      check(gap > 0, `${where}: i posti non vanno da sinistra a destra`);
      check(gap >= (seat.w + seats[i - 1].w) / 2 - 2, `${where}: i busti ${i} e ${i + 1} si coprono`);
      check(seat.y - seat.w * 1.11 > -60, `${where}: la testa ${i + 1} esce in alto`);
    });
  }
  const tall = SCENA.posti(n).stretto;
  tall.forEach((seat, i) => {
    same(!!seat.sotto, n > 4 && i % 2 === 1, `${n} avversari in verticale: la fila della targhetta ${i + 1}`);
    if (seat.sotto) check(seat.t >= tall[i - 1].t + 50, `${n} avversari in verticale: la targhetta ${i + 1} sta sotto la vicina`);
  });

  /* La presa: la prima carta e' la mia, le altre nell'ordine dei posti, tutte staccate. */
  const slots = SCENA.presa(n), row = [...slots].sort((a, b) => a.x - b.x), width = 92 * SCENA.scalaPresa(n);
  same(slots.length, n + 1, `presa con ${n} avversari`);
  same(slots.slice(1).map((s) => s.x), [...slots.slice(1)].map((s) => s.x).sort((a, b) => a - b), `presa con ${n} avversari: l'ordine non e' quello dei posti`);
  same([slots[0].r, row.indexOf(slots[0])], [0, Math.floor(n / 2)], `presa con ${n} avversari: la mia carta sta dritta nel mezzo`);
  row.forEach((slot, i) => {
    check(Math.abs(slot.x) + width / 2 < 260, `presa con ${n} avversari: una carta esce dal palco stretto`);
    if (i) check(slot.x - row[i - 1].x >= width, `presa con ${n} avversari: due carte si coprono`);
  });
}
for (const n of [0, -3, 9]) check(SCENA.posti(n).largo.length > 0, `posti(${n}) non deve fermare il tavolo`);

/* In home: chi aspetta sta a sinistra, perche' a destra ci sono titolo e pulsanti; in verticale in fila. */
const waiting = SCENA.casa();
check(waiting.length >= 3 && waiting.every((p) => VOLTI._volti.includes(p.volto) && p.carte > 0 && ["calm", "happy"].includes(p.umore)), `in home: ${JSON.stringify(waiting)}`);
same(new Set(waiting.map((p) => p.volto)).size, waiting.length, "in home due volte la stessa faccia");
for (const [x, w, half, where] of [["x", "w", STAGE.largo.half, "largo"], ["xx", "ww", STAGE.stretto.half, "stretto"]]) {
  waiting.forEach((p, i) => {
    check([p.x, p.y, p.w, p.xx, p.yy, p.ww].every(Number.isFinite), `home, palco ${where}: misure non valide`);
    check(Math.abs(p[x]) + p[w] / 2 <= half + 10, `home, palco ${where}: ${p.volto} esce dallo schermo`);
    if (i) check(p[x] - waiting[i - 1][x] >= .8 * (p[w] + waiting[i - 1][w]) / 2, `home, palco ${where}: ${waiting[i - 1].volto} copre ${p.volto}`);
  });
}
check(waiting.every((p) => p.x + p.w / 2 < 130), "home: qualcuno finisce sotto la colonna dei pulsanti");

/* A fine round: tu grande a sinistra, gli altri dietro al tavolo; le targhette non si toccano. */
for (let n = 1; n <= 6; n++) {
  const { eroe, posti, giu, lato } = SCENA.finale(n), where = `fine round con ${n} avversari`;
  same(posti.length, n, `${where}: posti`);
  check([giu, lato, ...Object.values(eroe)].every(Number.isFinite) && posti.every((p) => Object.values(p).every((v) => typeof v === "boolean" || Number.isFinite(v))), `${where}: misure non valide`);
  check(posti[0].x - posti[0].larga / 2 >= eroe.x + 170 / 2, `${where}: la prima targhetta copre la tua`); // 170: la tua, in app.js
  check(posti.some((p) => p.parla), `${where}: nessuno puo' dire la sua`);
  posti.forEach((p, i) => {
    check(p.x + p.larga / 2 <= STAGE.largo.half && p.x + p.w / 2 <= STAGE.largo.half, `${where}: il posto ${i + 1} esce dallo schermo`);
    check(p.y - 1.11 * p.w > 60 || p.x > 100, `${where}: la testa ${i + 1} finisce sulle scritte`);
    check(!p.parla || p.x > 150, `${where}: la nuvoletta ${i + 1} copre le scritte`);
    if (i) check(p.x - posti[i - 1].x >= (p.larga + posti[i - 1].larga) / 2 + 2, `${where}: le targhette ${i} e ${i + 1} si toccano`);
  });
  const tall = SCENA.posti(n).stretto; // in verticale si resta ai posti di sempre
  same(posti.map((p) => [p.xx, p.yy, p.tt, p.ww, p.ll, p.sotto]), tall.map((p) => [p.x, p.y, p.t, p.w, p.larga, !!p.sotto]), `${where}: i posti in verticale`);
}
for (const n of [0, -3, 9]) check(SCENA.finale(n).posti.length > 0, `finale(${n}) non deve fermare il tavolo`);

const rain = SCENA.coriandoli();
same(rain, SCENA.coriandoli(), "i coriandoli cadono a caso");
check(rain.length >= 20 && rain.every((c) => c.x >= 0 && c.x <= 100 && c.r <= 0 && [0, 1, 2].includes(c.tipo)), `coriandoli: ${JSON.stringify(rain[0])}`);
check([0, 1, 2, 3].every((q) => rain.some((c) => c.x >= q * 25 && c.x < q * 25 + 25)), "i coriandoli non coprono tutto lo schermo");

/* ----------------------------------------------------------------- gli umori -- */

const phases = ["bidding", "playing", "round_over", "game_over"];
/* Una dichiarazione coperta: la faccia non cambia qualunque cosa sia successa, tranne che per la presa di adesso. */
for (const fase of phases) {
  for (const tipo of ["normal", "no_trump", "blind"]) {
    const moods = new Set();
    for (let tricks = 0; tricks <= 7; tricks++) for (const left of [0, 3, 7]) moods.add(SCENA.umore({ bid: null, bid_hidden: true, tricks, cards_left: left }, { fase, tipo }));
    same([...moods], ["calm"], `dichiarazione coperta, ${fase} ${tipo}: la faccia la svela`);
  }
}
const mood = (p, how) => SCENA.umore({ cards_left: 3, ...p }, { fase: "playing", tipo: "normal", ...how });
same(mood({ bid: 2, tricks: 1 }), "calm", "in corsa");
same(mood({ bid: 2, tricks: 2 }, { vince: true }), "happy", "ha preso quella che gli serviva");
same(mood({ bid: 1, tricks: 2 }, { vince: true }), "sad", "ne ha presa una di troppo");
same(mood({ bid: 3, tricks: 1, cards_left: 1 }), "sad", "non ci arriva piu'");
same(mood({ bid: 1, tricks: 1 }, { fase: "round_over" }), "happy", "fine round centrato");
same(mood({ bid: 1, tricks: 0 }, { fase: "game_over" }), "sad", "fine partita mancato");
same(mood({ bid: 7, tricks: 0, cards_left: 0 }, { fase: "bidding" }), "calm", "mentre si dichiara nessuno fa facce");
same(mood({ bid: null, tricks: 1 }, { tipo: "misere", vince: true }), "sad", "a perdere, chi prende non e' contento");
same(mood({ bid: null, tricks: 0 }, { tipo: "misere", fase: "round_over" }), "happy", "a perdere senza prese");

/* ------------------------------------------------------- ventagli e gettoni -- */

const count = (s, what) => s.split(what).length - 1;
same([0, 1, 7, 10, 400, -2, "5", null, NaN, "<b>", Infinity].map((n) => count(SCENA.ventaglio(n), 'class="dorso"')), [0, 1, 7, 10, 10, 0, 5, 0, 0, 0, 10], "carte nel ventaglio");
const tokens = (...a) => [...SCENA.gettoni(...a).matchAll(/<i class="([^"]*)">/g)].map((m) => m[1]);
same(tokens(3, 1), ["on", "", ""], "tre dichiarate, una fatta");
same(tokens(1, 3), ["on", "over", "over"], "due di troppo");
same(tokens(0, 0), [], "nessuna dichiarata, nessuna fatta");
same(tokens(null, 2), ["on", "on"], "coperta: si vedono solo le prese fatte");
same(tokens(null, 2, { misere: true }), ["over", "over"], "a perdere ogni presa e' di troppo");
same(tokens(2, 2, { nuovo: true }), ["on", "on nuovo"], "salta solo l'ultimo gettone");
same(tokens(1e9, 1e9).length, 10, "numeri assurdi da un altro telefono");
same(tokens("<img>", "<img>"), [], "testo al posto dei numeri");
for (const svg of [SCENA.ventaglio(7), SCENA.gettoni(3, 1)]) drawing(svg, "ventaglio o gettoni");

/* ---------------------------------------------------------------- i disegni -- */

for (const scene of SCENA.AMBIENTI) {
  for (let n = 1; n <= 6; n++) drawing(SCENA.dietro(scene, n) + SCENA.tavolo(scene, "x-"), `${scene} con ${n} avversari`);
  drawing(SCENA.miniatura(scene, "m-") + SCENA.miniatura(scene, "p-"), `${scene} in piccolo, due volte nella pagina`);
  // Tavolo, home, fine del round e della partita stanno insieme nella stessa pagina: ognuno col suo prefisso (app.js).
  const page = ["", "h-", "f-", "e-"].map((prefix) => SCENA.dietro(scene, prefix ? 0 : 6, prefix) + SCENA.tavolo(scene, prefix)).join("") + SCENA.fuochi(scene) + SCENA.fuochi(scene);
  drawing(page + SCENA.miniatura(scene, "m-") + SCENA.miniatura(scene, "p-"), `${scene}, tutte le scene della pagina insieme`);
  for (const lang of ["it", "en"]) check(I18N.t("scene." + scene, {}, lang) !== "scene." + scene, `l'ambiente ${scene} non ha un nome`);
}

check(SCENA.fuochi("estate").includes("<svg") && SCENA.fuochi("circolo") === "", "i fuochi d'artificio sono solo quelli dell'estate");
const appJs = text("web/app.js");
for (const [what, prefix] of [["home", "h-"], ["fine round", "f-"], ["fine partita", "e-"]]) check(appJs.includes(`"${prefix}"`), `${what}: app.js non usa piu' il prefisso «${prefix}» provato qui sopra`);

/* ------------------------------------------------------------------ lo stile -- */

const css = text("web/style.css").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim().replace(/\s+/g, " "), body }));
const varsOf = (sel) => new Set(rules.filter((r) => r.sel.split(", ").includes(sel)).flatMap((r) => [...r.body.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1])));

/* Un ambiente nuovo deve dare un valore a tutto quello che danno gli altri. */
const wanted = varsOf(`[data-scena="${SCENA.AMBIENTI[0]}"]`);
check(wanted.size >= 30, `trovate solo ${wanted.size} variabili dell'ambiente`);
for (const scene of SCENA.AMBIENTI) {
  same([...varsOf(`[data-scena="${scene}"]`)].sort(), [...wanted].sort(), `le variabili di ${scene}`);
  for (const felt of FELTS) check(varsOf(`[data-scena="${scene}"][data-felt="${felt}"]`).has("--p1"), `${scene}: il tavolo ${felt} vinto nella campagna non cambia niente`);
}

/* In modalita' ufficio [data-scena] non c'e': fuori dalla scena i suoi pezzi sono spenti, e chi li
 * riaccende lo fa sotto [data-scena] (o dentro una classe che sta solo li' dentro). */
const only = ["scena-dietro", "scena-tavolo", "gente", "insegna", "posto-mio", "tondi", "velo", "menu-tondo", "menu-stanza", "menu-solo", "chiudi", "preview-scene", "fan", "tok", "tocca", "ix", "pip", "busto",
  "home-scena", "modo", "con-amici", "amici-via", "matita", "finale", "chiudi-tabella"];
const off = rules.filter((r) => /display:\s*none/.test(r.body) && !r.sel.includes("[data-scena]")).flatMap((r) => r.sel.split(", "));
for (const cls of only) {
  check(off.some((sel) => sel === "." + cls || sel.endsWith(" ." + cls)), `.${cls} si vede anche fuori dalla scena`);
  let lit = false;
  for (const { sel, body } of rules) {
    const on = body.match(/(?:^|[;\s])display:\s*([\w-]+)/);
    if (!on || on[1] === "none") continue;
    for (const part of sel.split(/, (?![^(]*\))/)) {
      const last = part.split(/[\s>+~]+(?![^(]*\))/).pop();
      if (!new RegExp(`\\.${cls}(?![\\w-])`).test(last)) continue;
      check(part.includes("[data-scena"), `«${part}» accende .${cls} anche in modalita' ufficio`);
      lit = true;
    }
  }
  check(lit, `.${cls} non si vede mai, nemmeno nella scena`);
}

/* La fine del round si vede solo quando app.js l'ha disegnata, e allora la tabella aspetta «Tutti i punti»: se no
 * si vedrebbero tutt'e due, o un disegno vecchio (chi guarda e basta, la mano guidata). */
const hides = (sel) => rules.some((r) => /display:\s*none/.test(r.body) && r.sel.split(", ").includes(sel));
check(hides("[data-scena] .overlay:not(.con-finale) > .finale"), "senza niente da disegnare resta il disegno di prima");
check(hides("[data-scena] .con-finale:not(.tabella) > .dialog"), "a fine round si vedono insieme il disegno e la tabella");

/* Le carte in mano escono dal fondo: con overflow hidden il fuoco da tastiera (o di un lettore di schermo) fa scorrere il tavolo. */
check(rules.some((r) => r.sel === "[data-scena] .table-area" && /overflow:\s*clip/.test(r.body)) && !rules.some((r) => r.sel === "[data-scena] .table-area" && /overflow:\s*(hidden|auto|scroll)/.test(r.body)),
  "il tavolo puo' scorrere sotto le dita: serve overflow: clip");

/* Chi ha chiesto meno movimento: le animazioni della scena valgono piu' di quelle generali, e vanno spente apposta. */
const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{/g)].map((m) => css.slice(m.index, css.indexOf("\n}", m.index))).join("\n");
for (const sel of ["[data-scena] .trick .card {", "[data-scena] .trick .card.collect {", ".tok i.nuovo", "[data-scena] .basso.turn .tocca",
  ".coriandoli i", ".fuochi g", ".finale .eroe .turno", ".fin-testa h2", ".fin-medaglia", ".fumetto"]) {
  check(reduced.includes(sel), `«${sel}» si muove anche per chi ha chiesto meno movimento`);
}

if (failures.length) {
  console.error(`scena: ${failures.length} controlli falliti su ${checks}`);
  for (const f of failures.slice(0, 40)) console.error("  - " + f);
  process.exit(1);
}
console.log(`scena: ${checks} controlli ok`);
