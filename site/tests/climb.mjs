/* La Scalata: tavoli e talismani coerenti, bonus giudicati bene su partite costruite a mano, premi
 * e vite (con la rivincita nel duello e il Ripescaggio), stato salvato letto senza fidarsi, e ogni
 * tavolo giocato fino in fondo (coi bot che muovono anche al posto di chi gioca), poi una salita
 * intera.
 *
 *   node site/tests/climb.mjs
 */

import {
  abandon, ACTION, ACTIONS, DUEL, DUEL_EDGE, LIVES, MAX_TALISMANS, RESCUE_POINTS, TABLES, TALISMAN, TALISMANS,
  bonusLines, canRescue, climbTable, forfeitTable, livePoints, needFor, newRun, nodes, offersFor, parseRun,
  pickOffer, recordTable, settle, startTable, sumLines, tableEvents, tableSetup, tablesCleared, useRescue,
} from "../js/climb.js";
import { RoundKind, buildDeck } from "../js/engine.js";
import * as bots from "../js/bots.js";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const texts = (pair) => Array.isArray(pair) && pair.length === 2 && pair.every((t) => typeof t === "string" && t.trim());

/* ------------------------------------------------------------------- i dati */

check(TABLES.length === 9 && DUEL === 8 && TABLES[DUEL].duel === true, "servono otto tavoli e il duello, ultimo");
check(new Set(TABLES.map((t) => t.id)).size === TABLES.length, "due tavoli con lo stesso id");
check(same(TABLES.slice(0, DUEL).map((t) => t.need), [10, 20, 30, 40, 45, 55, 60, 70]), "le soglie non sono quelle simulate");
check(TABLES.slice(0, DUEL).every((t, i) => i === 0 || t.need > TABLES[i - 1].need), "le soglie non salgono");
check(LIVES === 3 && MAX_TALISMANS === 5 && DUEL_EDGE === 40 && RESCUE_POINTS === 6, "vite, talismani, vantaggio o Ripescaggio non sono quelli simulati");
for (const t of TABLES) {
  check(texts(t.title) && texts(t.zone), `tavolo ${t.id}: manca un testo in una lingua`);
  check(t.opponents.length >= 1 && t.opponents.every(([name, level]) => name && ["facile", "normale", "esperto"].includes(level)), `tavolo ${t.id}: avversari sbagliati`);
  check(t.duel ? t.opponents.length === 1 : t.opponents.length === 3, `tavolo ${t.id}: numero di avversari`);
  check(t.schedule.every(([cards, kind]) => Number.isInteger(cards) && cards >= 1 && Object.values(RoundKind).includes(kind)), `tavolo ${t.id}: round sbagliati`);
  const deck = buildDeck(t.specials || null).length;
  check(t.schedule.every(([cards]) => cards * (t.opponents.length + 1) <= deck), `tavolo ${t.id}: piu' carte di quante ne ha il mazzo`);
  if (t.modifiers) check(t.modifiers.length === t.schedule.length, `tavolo ${t.id}: un modificatore per round`);
  check(t.duel || Number.isInteger(t.need), `tavolo ${t.id}: manca la soglia`);
}
check(TALISMANS.length === 11 && new Set(TALISMANS.map((t) => t.id)).size === 11, "servono 11 talismani diversi");
check(same(TALISMANS.map((t) => t.value), [3, 4, 2, 7, 2, 3, 8, 2, 6, 4, 5]), "i valori dei talismani non sono quelli equilibrati");
for (const t of TALISMANS) {
  check(texts(t.name) && texts(t.text), `talismano ${t.id}: manca un testo in una lingua`);
  check(t.text[0].startsWith(`+${t.value}`) && t.text[1].startsWith(`+${t.value}`), `talismano ${t.id}: il testo non dice il valore`);
  check(["times", "tricks", "none"].includes(t.unit), `talismano ${t.id}: unita'`);
}
check(ACTIONS.length === 1 && ACTION.ripescaggio.points === 6 && texts(ACTION.ripescaggio.name) && texts(ACTION.ripescaggio.text), "la carta azione e' una: il Ripescaggio");
{
  // Il testo inglese chiama i round coi nomi inglesi e i personaggi restano come al tavolo.
  const ITALIAN = /A PERDERE|NO BRISCOLA|\bBUIO\b|\bbriscola\b|\bpunti\b|\bpresa\b/;
  const english = [...TABLES.flatMap((t) => [t.title[1], t.zone[1]]), ...TALISMANS.flatMap((t) => [t.name[1], t.text[1]]),
    ...ACTIONS.flatMap((a) => [a.name[1], a.text[1]])];
  check(!english.some((x) => ITALIAN.test(x)), `testi inglesi con parole italiane: ${english.filter((x) => ITALIAN.test(x)).join(" | ")}`);
}
check(needFor(0) === 10 && needFor(7) === 70 && needFor(DUEL, 45) === 86 && needFor(DUEL, 0) === 41, "la soglia del duello e' il Maestro piu' 40 piu' uno");

/* ---------------------------------------- i bonus, su partite costruite a mano */

// Due giocatori, tu al posto 0. Round: 0 normale (briscola cuori), 1 zero centrato, 2 A PERDERE,
// 3 senza briscola (una presa mancata di uno), 4 una carta sola (centrato mentre distribuisci).
const trick = (round, winner, card) => ({ round, winner, plays: [{ player: winner, card }, { player: 1 - winner, card: "2C" }] });
const row = (bid, tricks, delta = 0) => ({ bid, tricks, delta });
const fake = (rounds, history, scores = [40, 30]) => ({
  indexOf: (id) => (id === "me" ? 0 : -1),
  players: scores.map((score) => ({ score })),
  schedule: rounds.map(([cards, , trump]) => ({ cards, trump: trump || null })),
  results: rounds.map(([, kind, , mine, other]) => ({ kind, rows: [mine, other || row(0, 0)] })),
  history,
});
const GAME = fake(
  [
    [3, RoundKind.NORMAL, "H", row(2, 2)], [3, RoundKind.NORMAL, "S", row(0, 0)], [2, RoundKind.MISERE, "D", row(0, 1)],
    [2, RoundKind.NO_TRUMP, null, row(1, 2)], [1, RoundKind.NORMAL, "C", row(1, 1)],
  ],
  [
    trick(0, 0, "KH"), trick(0, 1, "9S"), trick(0, 0, "3C"),
    trick(1, 1, "4D"), trick(1, 1, "5D"), trick(1, 1, "6D"),
    trick(2, 0, "7C"), trick(2, 1, "8C"),
    trick(3, 0, "AS"), trick(3, 0, "*J1"),
    trick(4, 0, "5D"), trick(4, 0, "QD"), // la Donna non e' un Re
    trick(5, 0, "KS"), // il round dopo l'ultimo risultato non conta ancora
  ],
);
const EV = tableEvents(GAME, "me");
check(EV.base === 40 && EV.master === 30 && EV.rounds.length === 5, "tableEvents: punti, Maestro o numero di round");
const bonus = (id) => sumLines(bonusLines(EV, [id]));
const EXPECTED = { zero: 3, audace: 12, ferma: 6, serie: 7, briscola: 2, ultima: 6, primoultimo: 16, quasi: 2, mazziere: 12, nobile: 8, soglia: 5 };
for (const [id, points] of Object.entries(EXPECTED)) check(bonus(id) === points, `talismano ${id}: ${bonus(id)} punti invece di ${points}`);
check(same(Object.keys(EXPECTED).sort(), TALISMANS.map((t) => t.id).sort()), "manca un caso per un talismano");
{
  // Le righe del conto: solo i talismani che hai e che scattano, nell'ordine in cui li hai presi.
  const lines = bonusLines(EV, ["nobile", "ferma", "briscola", "soglia"]);
  check(same(lines, [{ id: "nobile", count: 2, points: 8 }, { id: "ferma", count: 3, points: 6 }, { id: "briscola", count: 1, points: 2 }, { id: "soglia", count: 1, points: 5 }]),
        `le righe del conto: ${JSON.stringify(lines)}`);
  const missed = tableEvents(fake([[3, RoundKind.NORMAL, "H", row(1, 0)]], [trick(0, 1, "2C")]), "me");
  check(bonusLines(missed, ["ferma", "zero"]).length === 0, "un talismano che non scatta compare nel conto");
  check(sumLines(bonusLines(EV, TALISMANS.map((t) => t.id))) === Object.values(EXPECTED).reduce((a, b) => a + b, 0), "la somma dei bonus non torna");
  check(same(bonusLines(EV, ["inesistente"]), []), "un talismano sconosciuto da' punti");
}
{
  // Le carte speciali non hanno seme ne' valore: la presa col Jolly non da' bonus di briscola o di Re e Asso.
  const ev = tableEvents(fake([[1, RoundKind.NORMAL, "H", row(1, 1)]], [trick(0, 0, "*J1")]), "me");
  check(sumLines(bonusLines(ev, ["briscola", "nobile"])) === 0, "una carta speciale conta come briscola o come Re");
  // Un round A PERDERE fra due centrate non spezza la serie (non si dichiara, quindi non si centra).
  const bridge = tableEvents(fake(
    [[2, RoundKind.NORMAL, "H", row(1, 1)], [2, RoundKind.MISERE, "H", row(0, 1)], [2, RoundKind.NORMAL, "H", row(1, 1)], [2, RoundKind.NORMAL, "H", row(0, 1)]],
    []), "me");
  check(sumLines(bonusLines(bridge, ["serie"])) === 7, "la serie si spezza con un round A PERDERE");
  // Prima di finire il primo round non c'e' niente da contare, salvo il Portafortuna.
  const start = tableEvents(fake([], []), "me");
  check(sumLines(bonusLines(start, TALISMANS.map((t) => t.id))) === 5, "a inizio tavolo contano solo i +5 del Portafortuna");
  // Chi non e' in due al tavolo non ha il Maestro.
  const three = { ...GAME, players: [{ score: 1 }, { score: 2 }, { score: 3 }] };
  check(tableEvents(three, "me").master === null, "il Maestro c'e' anche a tre");
}

/* ------------------------------------------------ le vite, i premi e il duello */

const lost = (run, points = 0) => recordTable(run, { base: points, lines: [], master: null });
const won = (run) => recordTable(run, { base: TABLES[run.k].duel ? 200 : TABLES[run.k].need + 5, lines: [], master: 50 });

{
  const run = newRun("abcd");
  check(run.code === "ABCD" && run.lives === 3 && run.k === 0 && run.phase === "map" && !run.end && !run.inTable, "una salita nuova");
  // Una salita e' piena di dati semplici: si salva e si rilegge uguale.
  check(same(parseRun(JSON.stringify(run)), run), "la salita nuova non sopravvive al salvataggio");
  // Ogni passo vale solo nella sua fase: fuori fase lo stato resta quello che era.
  const map = newRun("ABCD");
  const offers = { ...map, phase: "offers", offers: ["serie", "zero", "ferma"] };
  const result = lost(startTable(map));
  check(startTable(offers) === offers && startTable({ ...map, end: { win: true } }).inTable === false, "si comincia un tavolo fuori dalla mappa");
  check(recordTable(offers, { base: 99, lines: [], master: null }) === offers && recordTable(result, { base: 99, lines: [], master: null }) === result, "si registra un esito fuori dalla mappa");
  check(settle(map) === map && settle(offers) === offers, "si chiude un esito che non c'e'");
  check(pickOffer(map, null) === map && pickOffer(result, null) === result, "si sceglie un premio fuori dalla fase dei premi");
  check(forfeitTable({ ...startTable(map), end: { win: false } }).lives === 3, "si lascia un tavolo a salita finita");
  // Un esito inventato non da' punti ai talismani che non esistono.
  const hacked = recordTable(startTable(map), { base: 2, lines: [{ id: "serie", count: 1, points: 7 }, { id: "inesistente", count: 9, points: 999 }], master: null });
  check(hacked.pending.points === 9 && hacked.pending.lines.length === 1, "un bonus inventato conta");
}
{
  // Passare: niente vita persa, poi i premi, poi il tavolo dopo.
  let run = startTable(newRun("ABCD"));
  check(run.inTable === true, "startTable non segna che si sta giocando");
  run = recordTable(run, { base: 30, lines: [{ id: "serie", count: 1, points: 7 }, { id: "ferma", count: 3, points: 6 }], master: null });
  check(run.phase === "result" && run.pending.points === 43 && run.pending.need === 10 && run.pending.pass && !run.inTable, "l'esito del primo tavolo");
  run = settle(run);
  check(run.lives === 3 && run.phase === "offers" && run.offers.length === 3 && run.k === 0 && run.log.length === 1 && run.pending === null, "dopo un tavolo passato");
  check(run.log[0].pass === true && run.log[0].points === 43 && run.log[0].need === 10, "il registro del tavolo passato");
  const take = run.offers.find((id) => TALISMAN[id]);
  run = pickOffer(run, take);
  check(run.phase === "map" && run.k === 1 && run.owned.includes(take) && run.offers.length === 0, "scelto un premio si passa al tavolo dopo");
}
{
  // Mancare: una vita in meno, ma si va avanti e il premio arriva lo stesso.
  let run = settle(lost(startTable(newRun("ABCD")), 4));
  check(run.lives === 2 && run.phase === "offers" && run.offers.length === 3, "un tavolo mancato costa una vita e da' i premi lo stesso");
  check(!run.log[0].pass && nodes(run)[0].state === "missed", "il tavolo mancato non risulta mancato sulla mappa");
  run = pickOffer(run, null);
  check(run.phase === "map" && run.k === 1 && run.owned.length === 0 && run.actions.length === 0, "non prendere niente passa al tavolo dopo");
  // Fra mancati e passati la salita finisce solo a zero vite.
  let r = newRun("ABCD");
  for (let k = 0; k < 2; k++) r = pickOffer(settle(lost(startTable(r))), null);
  check(r.lives === 1 && r.phase === "map" && r.k === 2, "con una vita la salita continua");
  r = settle(lost(startTable(r)));
  check(r.lives === 0 && r.phase === "done" && r.end.win === false && r.offers.length === 0, "a zero vite la salita finisce senza premi");
  check(nodes(r)[2].state === "missed" && nodes(r)[3].state === "locked", "a salita finita la mappa mostra dov'e' finita");
}
{
  // Il Ripescaggio: serve se i suoi +6 bastano; si usa una volta sola; non si ha se non l'hai preso.
  const base = { ...startTable(newRun("ABCD")), actions: ["ripescaggio"] };
  const close = lost(base, 5); // soglia 10: mancano 5
  check(canRescue(close) === true, "il Ripescaggio non e' offerto con meno di 6 punti da recuperare");
  const saved = useRescue(close);
  check(saved.pending.pass && saved.pending.rescued && saved.pending.points === 11 && saved.actions.length === 0 && !canRescue(saved), "usato il Ripescaggio");
  const kept = settle(saved);
  check(kept.lives === 3 && kept.log[0].pass && kept.log[0].rescued, "col Ripescaggio il tavolo e' passato e non si perde la vita");
  check(canRescue(lost(base, 4)) === true && canRescue(lost(base, 3)) === false, "il Ripescaggio deve bastare: 4+6 = 10 si', 3+6 no");
  check(canRescue(lost(startTable(newRun("ABCD")), 5)) === false, "il Ripescaggio si usa senza averlo");
  check(canRescue(won(base)) === false, "il Ripescaggio si offre a un tavolo passato");
  check(useRescue(lost(base, 1)).pending.pass === false, "useRescue usa il Ripescaggio anche se non basta");
  const declined = settle(close);
  check(declined.lives === 2 && declined.actions.includes("ripescaggio"), "rifiutato il Ripescaggio: si perde la vita e lo si tiene");
}
{
  // I premi: un talismano si aggiunge; con cinque in mano ne sostituisce uno; la carta azione e' una alla volta.
  const ids = TALISMANS.map((t) => t.id);
  const offering = (extra) => ({ ...newRun("ABCD"), phase: "offers", ...extra });
  let run = offering({ owned: ids.slice(0, 2), offers: [ids[5], ids[6], "ripescaggio"] });
  check(pickOffer(run, ids[7]) === run, "si prende un premio che non e' fra le offerte");
  check(pickOffer(run, ids[5]).owned.join() === [ids[0], ids[1], ids[5]].join(), "il talismano scelto si aggiunge");
  check(same(pickOffer(run, "ripescaggio").actions, ["ripescaggio"]) && pickOffer(run, "ripescaggio").owned.length === 2, "la carta azione va fra le azioni");
  run = offering({ owned: ids.slice(0, 5), offers: [ids[5], ids[6], ids[7]] });
  check(pickOffer(run, ids[5]) === run, "con cinque talismani se ne prende un sesto senza lasciarne uno");
  check(pickOffer(run, ids[5], ids[9]) === run, "si lascia un talismano che non si ha");
  check(same(pickOffer(offering({ k: 2, owned: [ids[0]], offers: [ids[5], ids[6], ids[7]] }), ids[6]).got, { [ids[6]]: 3 }), "da che tavolo hai il talismano");
  const swapped = pickOffer(run, ids[5], ids[1]);
  check(swapped.owned.join() === [ids[0], ids[5], ids[2], ids[3], ids[4]].join() && swapped.k === 1 && swapped.phase === "map", "sostituito un talismano");
  check(pickOffer(run, null).owned.join() === ids.slice(0, 5).join(), "non prendere niente lascia i talismani");
  {
    const held = offering({ k: 4, owned: ids.slice(0, 5), got: Object.fromEntries(ids.slice(0, 5).map((id, i) => [id, i + 1])), offers: [ids[5], ids[6], ids[7]] });
    const next = pickOffer(held, ids[5], ids[1]);
    check(!(ids[1] in next.got) && next.got[ids[5]] === 5 && next.got[ids[0]] === 1, `i tavoli dei talismani dopo uno scambio: ${JSON.stringify(next.got)}`);
  }
  check(pickOffer({ ...run, phase: "map" }, ids[5], ids[1]).phase === "map" && pickOffer({ ...run, phase: "map" }, ids[5], ids[1]).owned.join() === ids.slice(0, 5).join(),
        "un premio fuori dalla fase dei premi cambia qualcosa");
  const twice = offering({ actions: ["ripescaggio"], offers: ["ripescaggio", ids[0], ids[1]] });
  check(pickOffer(twice, "ripescaggio") === twice, "due Ripescaggio in mano");
}
{
  // Le offerte: tre, mai talismani che hai, mai un secondo Ripescaggio, sempre le stesse per lo stesso codice.
  const withAction = (owned, actions) => offersFor("ABCD", 3, owned, actions);
  check(same(withAction([], []), offersFor("ABCD", 3, [], [])), "le offerte non sono sempre le stesse");
  check(!same(offersFor("ABCD", 3, [], []), offersFor("ABCD", 4, [], [])) || !same(offersFor("ABCD", 3, [], []), offersFor("WXYZ", 3, [], [])), "le offerte non cambiano mai");
  let actionsSeen = 0;
  let total = 0;
  for (let k = 0; k < 8; k++) {
    for (let c = 0; c < 400; c++) {
      const code = `A${c.toString(36).toUpperCase().padStart(3, "X")}`;
      const owned = TALISMANS.slice(0, c % 6).map((t) => t.id);
      const offers = offersFor(code, k, owned, []);
      total++;
      check(offers.length === 3 && new Set(offers).size === 3, `offerte ${code}/${k}: ${offers}`);
      check(offers.every((id) => (TALISMAN[id] ? !owned.includes(id) : !!ACTION[id])), `offerte ${code}/${k}: un talismano gia' tuo`);
      check(offers.filter((id) => ACTION[id]).length <= 1, `offerte ${code}/${k}: due carte azione`);
      if (offers.some((id) => ACTION[id])) actionsSeen++;
      check(!offersFor(code, k, owned, ["ripescaggio"]).some((id) => ACTION[id]), `offerte ${code}/${k}: un Ripescaggio con uno gia' in mano`);
    }
  }
  // Una probabilita' su dodici per ognuno dei tre posti: il 23% circa delle volte ce n'e' uno.
  const share = actionsSeen / total;
  check(share > 0.17 && share < 0.29, `la carta azione compare nel ${Math.round(100 * share)}% delle offerte`);
  // Con cinque talismani in mano ne restano sei da offrire: ci sono ancora tre premi.
  check(offersFor("ABCD", 7, TALISMANS.slice(0, 5).map((t) => t.id), []).length === 3, "con cinque talismani non ci sono tre premi");
}
{
  // Il duello: si vince battendo il Maestro (che ha gia' 40 punti); perso, si perde una vita e si rigioca con altre mani.
  const toDuel = { ...newRun("ABCD"), k: DUEL, owned: [], lives: 2 };
  let run = startTable(toDuel);
  run = recordTable(run, { base: 40, lines: [{ id: "serie", count: 2, points: 14 }], master: 45 }); // 54 contro 86
  check(run.pending.need === 86 && run.pending.points === 54 && !run.pending.pass, "il duello si perde con meno del Maestro piu' 40");
  run = settle(run);
  check(run.lives === 1 && run.phase === "map" && run.k === DUEL && run.attempt === 1 && !run.end, "perso il duello: una vita in meno e la rivincita");
  check(nodes(run)[DUEL].state === "now" && !same(tableSetup(run).options.random(), tableSetup(toDuel).options.random()), "la rivincita ha le stesse mani");
  let again = recordTable(startTable(run), { base: 70, lines: [{ id: "ferma", count: 8, points: 16 }], master: 45 }); // 86: pari alla soglia
  check(again.pending.pass && again.pending.need === 86, "86 punti contro 45+40 sono la vittoria");
  again = settle(again);
  check(again.phase === "done" && again.end.win === true && again.lives === 1 && tablesCleared(again) === 0, "vinto il duello la salita e' vinta");
  check(nodes(again)[DUEL].state === "done", "il duello vinto non risulta fatto sulla mappa");
  // Pari al Maestro non basta: serve un punto in piu' di lui piu' 40.
  check(!recordTable(startTable(run), { base: 85, lines: [], master: 45 }).pending.pass, "un punto in meno passa il duello");
  // All'ultima vita, il duello perso finisce la salita.
  const last = settle(recordTable(startTable({ ...toDuel, lives: 1 }), { base: 1, lines: [], master: 45 }));
  check(last.phase === "done" && last.end.win === false && last.lives === 0, "perso il duello all'ultima vita non finisce la salita");
  // Il Ripescaggio vale anche nel duello.
  const close = recordTable(startTable({ ...toDuel, actions: ["ripescaggio"] }), { base: 80, lines: [], master: 45 });
  check(canRescue(close) && useRescue(close).pending.pass, "il Ripescaggio non vale nel duello");
}
{
  // Uscire da un tavolo senza finirlo (o chiudere l'app) vale come mancato; non si puo' farlo fuori dal tavolo.
  const playing = startTable(newRun("ABCD"));
  const out = forfeitTable(playing);
  check(out.lives === 2 && out.phase === "offers" && !out.inTable && out.log[0].forfeit === undefined && !out.log[0].pass, "uscire da un tavolo non costa una vita");
  check(forfeitTable(newRun("ABCD")).lives === 3, "forfeitTable toglie una vita a chi non sta giocando");
  const duelOut = forfeitTable(startTable({ ...newRun("ABCD"), k: DUEL }));
  check(duelOut.lives === 2 && duelOut.phase === "map" && duelOut.attempt === 1, "lasciare il duello non porta alla rivincita");
  check(canRescue({ ...startTable(newRun("ABCD")), actions: ["ripescaggio"], phase: "result", pending: { ...forfeitTable(playing), points: 9, need: 10, pass: false, forfeit: true } }) === false,
        "un tavolo lasciato si ripesca");
  // Lasciare la salita dopo un duello perso: finita, con le vite che restano.
  const quit = abandon(settle(recordTable(startTable({ ...newRun("ABCD"), k: DUEL }), { base: 1, lines: [], master: 45 })));
  check(quit.phase === "done" && quit.end.win === false && quit.lives === 2 && quit.pending === null, "lasciare la salita");
  check(abandon(quit) === quit, "si lascia una salita gia' finita");
  // Si salta il premio dopo l'ultimo tavolo: anche dopo il tavolo 8 si va al duello.
  const eight = pickOffer(settle(won({ ...startTable(newRun("ABCD")), k: 7 })), null);
  check(eight.k === DUEL && eight.phase === "map", "dopo l'ottavo tavolo non si va al duello");
}
{
  // La mappa: ogni tavolo e il suo stato, con i punti fatti.
  let run = newRun("ABCD");
  check(nodes(run).map((x) => x.state).join() === ["now", ...Array(8).fill("locked")].join(), "la mappa all'inizio");
  run = pickOffer(settle(won(startTable(run))), null);
  run = pickOffer(settle(lost(startTable(run), 7)), null);
  const map = nodes(run);
  check(map[0].state === "done" && map[0].points === 15 && map[1].state === "missed" && map[1].points === 7 && map[2].state === "now" && map[3].state === "locked",
        `la mappa a meta': ${map.map((x) => x.state)}`);
  check(map[DUEL].need === null && map[3].need === 40, "la mappa non dice le soglie");
  check(tablesCleared(run) === 1, "i tavoli superati");
}

/* ------------------------------------------------------------ il salvataggio */

{
  // Quello che non torna si scarta.
  const good = settle(lost(startTable(newRun("ABCD")), 4));
  check(same(parseRun(JSON.parse(JSON.stringify(good))), good) && same(parseRun(JSON.stringify(good)), good), "una salita nei premi non si rilegge uguale");
  const mid = recordTable(startTable({ ...newRun("ABCD"), owned: ["serie"], actions: ["ripescaggio"] }), { base: 3, lines: [{ id: "serie", count: 1, points: 7 }], master: null });
  check(same(parseRun(JSON.stringify(mid)), mid), "una salita a un esito da decidere non si rilegge uguale");
  const finished = settle(won(startTable({ ...newRun("ABCD"), k: DUEL })));
  check(same(parseRun(JSON.stringify(finished)), finished), "una salita finita non si rilegge uguale");
  check(parseRun(null) === null && parseRun("") === null && parseRun("non json") === null && parseRun("[]") === null && parseRun("{}") === null, "una salita vuota o rotta viene letta");
  const holding = { ...JSON.parse(JSON.stringify(good)), owned: ["serie", "ferma"], got: { serie: 1, ferma: 2, zero: 3 } };
  check(same(parseRun(holding).got, { serie: 1, ferma: 2 }), "i tavoli dei talismani che non hai restano");
  check(same(parseRun({ ...holding, got: { serie: 0, ferma: 9 } }).got, {}) && same(parseRun({ ...holding, got: null }).got, {}), "tavoli dei talismani fuori misura");
  const bad = (patch) => parseRun({ ...JSON.parse(JSON.stringify(good)), ...patch });
  check(bad({ code: "ab" }) === null && bad({ code: "ABCDE" }) === null && bad({ v: 2 }) === null, "codice o versione sbagliati");
  check(bad({ lives: 4 }) === null && bad({ lives: -1 }) === null && bad({ lives: 1.5 }) === null, "vite sbagliate");
  check(bad({ k: 9 }) === null && bad({ attempt: -1 }) === null && bad({ phase: "boh" }) === null, "tavolo, mano o fase sbagliati");
  check(bad({ owned: ["inesistente"] }) === null && bad({ owned: ["serie", "serie"] }) === null && bad({ owned: TALISMANS.slice(0, 6).map((t) => t.id) }) === null, "talismani sbagliati");
  check(bad({ actions: ["ripescaggio", "ripescaggio"] }) === null && bad({ actions: ["nulla"] }) === null, "carte azione sbagliate");
  check(bad({ offers: [] }) === null && bad({ offers: ["serie", "serie", "ferma", "zero"] }) === null && bad({ offers: ["xx"] }) === null, "offerte sbagliate");
  check(parseRun({ ...JSON.parse(JSON.stringify(mid)), pending: null }) === null, "un esito da decidere senza esito");
  check(parseRun({ ...JSON.parse(JSON.stringify(finished)), end: null }).end.win === false, "una salita finita senza esito vale come persa");
  check(parseRun({ ...JSON.parse(JSON.stringify(good)), log: [{ k: 99, points: 1, need: 1 }, { k: 0, points: "x", need: 1 }, null] }).log.length === 0, "voci del registro sbagliate");
}

/* ---------------------------------------------- ogni tavolo, giocato fino in fondo */

const join = (link) => link.send({ type: "join", room: null, name: "Luigi", player_id: null, secret: null });

/** Gioca un tavolo della salita con i bot (anche al posto di chi gioca): i messaggi che arrivano. */
async function playOut(run, who = 0) {
  const inbox = [];
  let open = false;
  const link = climbTable({ onOpen: () => { open = true; }, onMessage: (m) => inbox.push(m), onClose: () => {} }, run);
  await new Promise((resolve) => setTimeout(resolve, 0));
  link.send({ type: "join", room: null, name: "Luigi", player_id: null, secret: null });
  const table = link.table;
  let guard = 0;
  while (table.game && !table.game.isOver) {
    if (++guard > 5000) throw new Error(`la partita del tavolo ${run.k} non finisce`);
    const game = table.game;
    if (game.phase === "round_over") { link.send({ type: "next_round" }); continue; }
    const i = game.currentActor();
    bots.act(game, i, i > who && table.botRandom ? table.botRandom : Math.random);
    table.broadcast();
  }
  return { inbox, link, table, open };
}

for (let k = 0; k < TABLES.length; k++) {
  const def = TABLES[k];
  const where = `tavolo ${def.id}`;
  const run = { ...newRun("ABCD"), k, owned: ["soglia", "serie", "ferma", "nobile"] };
  const { inbox, link, table, open } = await playOut(run);
  check(open, `${where}: il tavolo non si apre`);
  check(table.game && table.game.isOver, `${where}: la partita non finisce`);
  const names = table.seats.slice(1).map((s) => s.name);
  check(same(names, def.opponents.map(([name]) => name)), `${where}: avversari ${names}`);
  check(table.seats.slice(1).every((s, i) => s.isBot && s.botLevel === def.opponents[i][1]), `${where}: livelli dei bot sbagliati`);
  check(table.game.schedule.length === def.schedule.length && table.game.schedule.every((s, i) => s.cards === def.schedule[i][0] && s.kind === def.schedule[i][1]),
        `${where}: i round non sono quelli del tavolo`);
  const specials = Object.entries(def.specials || {}).flatMap(([kind, n]) => Array.from({ length: n }, (_, i) => `*${kind}${i + 1}`));
  check(specials.every((c) => table.game.deck.includes(c)) && table.game.deck.length === 52 + specials.length, `${where}: il mazzo non ha le carte speciali`);
  check(same(table.game.schedule.map((s) => s.modifier || null), def.modifiers || table.game.schedule.map(() => null)), `${where}: modificatori diversi da quelli del tavolo`);

  const me = inbox.find((m) => m.type === "welcome")?.player_id;
  const progress = inbox.filter((m) => m.type === "climb_progress");
  const results = inbox.filter((m) => m.type === "climb_result");
  check(results.length === 1 && results[0].k === k, `${where}: l'esito arriva ${results.length} volte`);
  // All'inizio contano solo i +5 del Portafortuna; poi un messaggio per round finito (l'ultimo prima dell'esito).
  check(progress[0] && progress[0].rounds === 0 && progress[0].points === 5 && progress[0].lines.length === 1 && progress[0].lines[0].id === "soglia" && progress[0].fresh.length === 0,
        `${where}: il primo aggiornamento non parte dal Portafortuna: ${JSON.stringify(progress[0])}`);
  check(progress.at(-1).rounds === def.schedule.length, `${where}: l'ultimo aggiornamento non ha tutti i round`);
  check(progress.length >= def.schedule.length + 1, `${where}: ${progress.length} aggiornamenti per ${def.schedule.length} round`);
  if (def.duel) check(progress.at(-1).need === table.game.players[1].score + 41, `${where}: la soglia del duello non segue il Maestro`);
  else check(progress.every((p) => p.need === def.need), `${where}: la soglia cambia durante il tavolo`);
  // L'esito coincide con quello che si ricava dalla partita; i bonus freschi sono quelli del round.
  const ev = tableEvents(table.game, me);
  const result = results[0];
  check(result && result.base === ev.base && result.master === ev.master && same(result.lines, bonusLines(ev, run.owned)), `${where}: l'esito non coincide con la partita`);
  check(result && livePoints(run, ev).points === progress.at(-1).points && progress.at(-1).points === result.base + sumLines(result.lines), `${where}: i punti dell'ultimo aggiornamento non coincidono con l'esito`);
  check(progress.every((p, i) => i === 0 || JSON.stringify(p) !== JSON.stringify(progress[i - 1])), `${where}: due aggiornamenti uguali di fila`);
  const fresh = progress.flatMap((p) => p.fresh);
  check(fresh.every((f) => TALISMAN[f.id] && f.id !== "soglia" && f.points > 0), `${where}: bonus freschi sbagliati`);
  const freshTotal = fresh.reduce((sum, f) => sum + f.points, 0);
  check(freshTotal === sumLines(result.lines) - 5, `${where}: i bonus freschi (${freshTotal}) non sommano ai bonus (${sumLines(result.lines) - 5})`);
  // Niente lobby: bot in piu', rivincita e ritorno in lobby non passano.
  link.send({ type: "add_bot", level: "facile" });
  link.send({ type: "new_game" });
  check(table.seats.length === def.opponents.length + 1 && table.game.isOver, `${where}: dal tavolo della salita si cambia il tavolo`);
  link.send({ type: "chat", text: "bella partita" });
  check(inbox.filter((m) => m.type === "climb_result").length === 1, `${where}: l'esito riparte dopo la fine`);
  link.close();
}

{
  // Stesso codice, stesse mani; mano nuova a ogni rivincita; mani diverse per codici diversi.
  const hands = (code, k, attempt = 0) => {
    const link = climbTable({ onOpen() {}, onMessage() {}, onClose() {} }, { ...newRun(code), k, attempt });
    join(link);
    const out = link.table.game.players.map((p) => p.hand.join(" "));
    link.close();
    return out;
  };
  check(same(hands("ABCD", 3), hands("ABCD", 3)), "due volte lo stesso tavolo non hanno le stesse carte");
  check(!same(hands("ABCD", 3), hands("ABCE", 3)), "codici diversi, stesse carte");
  check(!same(hands("ABCD", 3), hands("ABCD", 4)), "tavoli diversi, stesse carte");
  check(!same(hands("ABCD", DUEL), hands("ABCD", DUEL, 1)), "la rivincita ha le stesse carte");
  check(tableSetup({ ...newRun("ABCD"), k: 3 }).options.schedule === TABLES[3].schedule, "il tavolo non usa i round della salita");
  const bad = [];
  climbTable({ onOpen() {}, onMessage() {}, onClose: (r) => bad.push(r) }, { ...newRun("ABCD"), k: 12 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  check(bad.length === 1 && bad[0].fatal, "un tavolo che non c'e' non chiude con un errore");
}

/* ------------------------------------------------------- una salita intera */

{
  // Si gioca una salita vera, tavolo per tavolo, scegliendo sempre il primo premio e usando il
  // Ripescaggio quando serve. Non conta come va a finire: contano le regole lungo la strada.
  for (const code of ["ABCD", "XYZ2", "K7QD"]) {
    let run = newRun(code);
    let guard = 0;
    let rematches = 0;
    while (run.phase !== "done") {
      if (++guard > 40) throw new Error(`la salita ${code} non finisce`);
      check(run.lives >= 0 && run.lives <= LIVES && run.owned.length <= MAX_TALISMANS && run.actions.length <= 1, `salita ${code}: vite, talismani o azioni fuori misura`);
      if (run.phase === "map") {
        run = startTable(run);
        const { inbox, link } = await playOut(run);
        const result = inbox.find((m) => m.type === "climb_result");
        link.close();
        run = recordTable(run, result);
      } else if (run.phase === "result") {
        if (canRescue(run)) run = useRescue(run);
        const wasDuel = run.pending.k === DUEL;
        const was = run;
        run = settle(run);
        if (wasDuel && run.phase === "map") rematches++;
        check(was.pending.pass ? run.lives === was.lives : run.lives === was.lives - 1, `salita ${code}: la vita non segue l'esito`);
      } else if (run.phase === "offers") {
        const take = run.offers.find((id) => TALISMAN[id]) || run.offers[0];
        run = pickOffer(run, take, run.owned.length >= MAX_TALISMANS ? run.owned[0] : null);
      }
    }
    check(run.end && typeof run.end.win === "boolean", `salita ${code}: finita senza esito`);
    check(run.end.win ? run.lives > 0 : run.lives === 0, `salita ${code}: l'esito non torna con le vite`);
    check(run.log.every((x) => x.points >= 0 && x.need > 0), `salita ${code}: il registro ha punti o soglie strani`);
    check(same(parseRun(JSON.stringify(run)), run), `salita ${code}: la salita finita non si salva e rilegge`);
    check(run.k <= DUEL && (run.end.win ? run.log.at(-1).k === DUEL && run.log.at(-1).pass : true), `salita ${code}: vinta senza vincere il duello`);
    void rematches;
  }
}

if (failures.length) {
  console.error(`\n✗ ${failures.length} problemi su ${checks} controlli:\n`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`✓ scalata — ${checks} controlli superati`);
process.exit(0);
