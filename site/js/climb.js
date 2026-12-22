/* La Scalata: otto tavoli di difficolta' crescente e un duello col Maestro, da soli,
 * sul dispositivo, contro bot con un nome.
 *
 * Ogni tavolo ha una soglia di punti da superare. I punti sono quelli della partita piu' i
 * bonus dei talismani, che si scelgono fra un tavolo e l'altro (uno su tre, al massimo
 * cinque in mano). Un tavolo mancato costa una vita, ma si va avanti; a zero vite la salita
 * finisce. Il duello si vince battendo il Maestro, che parte con 40 punti di vantaggio;
 * perso il duello si perde una vita e si gioca la rivincita con un'altra mano, finche'
 * restano vite. L'unica carta azione e' il Ripescaggio: +6 punti a un tavolo appena
 * giocato, una volta.
 *
 * I numeri (soglie, valori dei talismani, vantaggio del Maestro, tre vite) vengono da
 * site/tools/climb-sim.mjs: bot che giocano migliaia di salite. Un giocatore bravo ne vince
 * circa una su tre. I talismani agiscono sul punteggio della salita, fuori dal motore:
 * le partite restano identiche a quelle del motore Python.
 *
 * Qui stanno dati e funzioni pure, piu' il tavolo (climbTable, costruito come missionTable
 * della campagna): dove salvare lo stato lo decide chi le usa (web/app.js). I testi sono
 * coppie [italiano, inglese], come in campaign.js.
 */

import { NOT_IN_A_MISSION } from "./campaign.js";
import { RoundKind, rankOf, suitOf } from "./engine.js";
import { hashSeed, seededRandom } from "./rng.js";
import { Table, handleClientMessage, newRoomCode, resumeTable, saveTable } from "./room.js";

const N = RoundKind.NORMAL;
const B = RoundKind.BLIND;
const M = RoundKind.MISERE;
const X = RoundKind.NO_TRUMP;

export const LIVES = 3;
export const MAX_TALISMANS = 5;
/** I punti che il Maestro ha gia' in tasca all'inizio del duello. */
export const DUEL_EDGE = 40;
/** I punti del Ripescaggio. */
export const RESCUE_POINTS = 6;
/** Il tavolo contro il Maestro e' l'ultimo. */
export const DUEL = 8;

/* ------------------------------------------------------------------- tavoli */

const CLUB = ["Nonna Pina", "facile"];
const CLUB_2 = ["Zio Tonino", "facile"];
const n = (name) => [name, "normale"];
const e = (name) => [name, "esperto"];

/**
 * I nove tavoli. `need` e' la soglia di punti (quelli della partita piu' i bonus). Il
 * duello non ha soglia: si vince battendo il Maestro (vedi needFor). Gli avversari
 * cambiano poco i punti di chi gioca (misurato): la salita sta nella soglia e nelle regole.
 */
export const TABLES = [
  { id: "circolo-1", zone: ["Il circolo", "The club"], title: ["Circolo 1", "Club 1"], need: 10,
    schedule: [[3, N], [3, N], [3, N], [3, N]], opponents: [CLUB, CLUB_2, n("Il Ragioniere")] },
  { id: "circolo-2", zone: ["Il circolo", "The club"], title: ["Circolo 2", "Club 2"], need: 20,
    schedule: [[4, N], [3, N], [3, N], [4, N]], opponents: [CLUB, n("Il Ragioniere"), n("La Professoressa")] },
  { id: "circolo-3", zone: ["Il circolo", "The club"], title: ["Circolo 3", "Club 3"], need: 30,
    schedule: [[3, N], [4, N], [4, N], [3, N]], opponents: [n("Il Ragioniere"), n("La Professoressa"), n("Il Conte")] },
  { id: "torneo-1", zone: ["Il torneo", "The tournament"], title: ["Torneo 1", "Tournament 1"], need: 40,
    schedule: [[3, N], [4, N], [3, N], [3, N], [3, B]], opponents: [n("Il Ragioniere"), n("La Professoressa"), e("La Sfinge")] },
  { id: "torneo-2", zone: ["Il torneo", "The tournament"], title: ["Torneo 2", "Tournament 2"], need: 45,
    schedule: [[3, N], [4, N], [3, N], [3, N], [3, X]], opponents: [n("Il Conte"), e("La Sfinge"), e("Il Notaio")] },
  { id: "torneo-3", zone: ["Il torneo", "The tournament"], title: ["Torneo 3", "Tournament 3"], need: 55,
    schedule: [[3, N], [4, N], [3, N], [3, N], [3, N], [3, M]], opponents: [e("La Sfinge"), e("Il Notaio"), e("Donna Clelia")] },
  { id: "maestri-1", zone: ["I maestri", "The masters"], title: ["Maestri 1", "Masters 1"], need: 60,
    schedule: [[3, N], [4, N], [3, N], [4, N]], modifiers: [null, "double", "hidden_bids", null],
    opponents: [e("La Sfinge"), e("Il Maestro"), e("Il Notaio")] },
  { id: "maestri-2", zone: ["I maestri", "The masters"], title: ["Maestri 2", "Masters 2"], need: 70,
    schedule: [[4, N], [4, N], [3, N], [3, N], [3, N]], specials: { J: 1, F: 1, M: 1 },
    modifiers: [null, "first_last", null, "no_hook", null], opponents: [e("Donna Clelia"), e("Il Maestro"), e("Il Notaio")] },
  // Il duello: round a coppie uguali, cosi' chi distribuisce ne ha di grandi e di piccoli quanto l'altro.
  { id: "finale", duel: true, zone: ["Il duello", "The duel"], title: ["Il Maestro", "Il Maestro"],
    schedule: [[5, N], [5, N], [3, N], [3, N], [2, N], [2, N]], opponents: [e("Il Maestro")] },
];

/** I punti da fare: la soglia del tavolo, o battere il Maestro (che ha gia' il vantaggio). */
export function needFor(index, master = 0) {
  const table = TABLES[index];
  if (!table) return 0;
  return table.duel ? master + DUEL_EDGE + 1 : table.need;
}

/* ---------------------------------------------------------- cosa vede un tavolo */

/**
 * Quello che i talismani vedono di una partita (anche non finita): per ogni round
 * giocato il tipo, le carte, la dichiarazione, le prese, se distribuivi tu, se hai
 * vinto la prima e l'ultima presa, quante prese con la briscola e con un Re o un Asso.
 * Come site/tools/climb-model.mjs, da cui vengono i numeri: se si cambia qui, la' si rifanno.
 */
export function tableEvents(game, playerId) {
  const me = game.indexOf(playerId);
  const players = game.players.length;
  const rounds = game.results.map((result, index) => {
    const row = result.rows[me];
    const spec = game.schedule[index];
    const bidding = result.kind !== M;
    return {
      index, kind: result.kind, cards: spec.cards, bid: row.bid, tricks: row.tricks,
      bidding, hit: bidding && row.bid === row.tricks, near: bidding && Math.abs(row.bid - row.tricks) === 1,
      dealer: index % players === me, first: false, last: false, trumpWins: 0, highWins: 0,
    };
  });
  const byRound = rounds.map(() => []);
  for (const trick of game.history) if (byRound[trick.round]) byRound[trick.round].push(trick);
  byRound.forEach((tricks, r) => {
    const spec = game.schedule[r];
    const round = rounds[r];
    const mine = (trick) => trick.winner === me;
    round.first = tricks.length > 0 && mine(tricks[0]);
    round.last = tricks.length > 0 && mine(tricks[tricks.length - 1]);
    for (const trick of tricks) {
      if (!mine(trick)) continue;
      const card = trick.plays.find((p) => p.player === trick.winner).card; // una carta speciale non ha seme (null) e vale 0
      if (spec.trump && suitOf(card) === spec.trump) round.trumpWins += 1;
      if (rankOf(card) >= 13) round.highWins += 1;
    }
  });
  const rival = players === 2 ? game.players[1 - me].score : null;
  return { base: game.players[me].score, master: rival, rounds };
}

const count = (rounds, test) => rounds.filter(test).length;
const total = (rounds, f) => rounds.reduce((sum, r) => sum + f(r), 0);

/* ---------------------------------------------------------------- talismani */

/**
 * I talismani. `count(ev)` dice quante volte scatta (`unit`: times, tricks, none) e `value`
 * quanto vale ogni volta: il bonus e' value * count. I valori li ha regolati a mano e poi
 * con un ciclo automatico site/tools/climb-sim.mjs, finche' ognuno sposta la vittoria di
 * pochi punti percentuali: contano piu' i bonus regolari di quelli rari e grossi.
 */
export const TALISMANS = [
  { id: "zero", name: ["Zero d'oro", "Golden Zero"], value: 3, unit: "times",
    text: ["+3 per ogni zero centrato", "+3 for every zero you hit"],
    count: (ev) => count(ev.rounds, (r) => r.hit && r.bid === 0) },
  { id: "audace", name: ["Audace", "Bold"], value: 4, unit: "tricks",
    text: ["+4 per ogni presa di un round centrato", "+4 for every trick of a round you hit"],
    count: (ev) => total(ev.rounds, (r) => (r.hit ? r.tricks : 0)) },
  { id: "ferma", name: ["Mano ferma", "Steady Hand"], value: 2, unit: "times",
    text: ["+2 per ogni round centrato", "+2 for every round you hit"],
    count: (ev) => count(ev.rounds, (r) => r.hit) },
  { id: "serie", name: ["Serie", "Streak"], value: 7, unit: "times",
    text: ["+7 se centri subito dopo aver centrato", "+7 when you hit right after a hit"],
    count: (ev) => {
      let before = false;
      let sum = 0;
      for (const r of ev.rounds) {
        if (!r.bidding) continue; // l'A PERDERE non si dichiara: non spezza la serie
        if (r.hit && before) sum += 1;
        before = r.hit;
      }
      return sum;
    } },
  { id: "briscola", name: ["Briscola d'oro", "Golden Trump"], value: 2, unit: "tricks",
    text: ["+2 per ogni presa di briscola", "+2 for every trump trick"],
    count: (ev) => total(ev.rounds, (r) => r.trumpWins) },
  { id: "ultima", name: ["Ultima parola", "Last Word"], value: 3, unit: "times",
    text: ["+3 per l'ultima presa del round", "+3 for the last trick of a round"],
    count: (ev) => count(ev.rounds, (r) => r.cards >= 2 && r.last) },
  { id: "primoultimo", name: ["Prima e ultima", "First and Last"], value: 8, unit: "times",
    text: ["+8 se prendi la prima e l'ultima presa", "+8 if you win the first and the last trick"],
    count: (ev) => count(ev.rounds, (r) => r.cards >= 2 && r.first && r.last) },
  { id: "quasi", name: ["Quasi", "Close Call"], value: 2, unit: "times",
    text: ["+2 se sbagli di una sola presa", "+2 when you miss by a single trick"],
    count: (ev) => count(ev.rounds, (r) => r.near) },
  { id: "mazziere", name: ["Mazziere", "Dealer's Edge"], value: 6, unit: "times",
    text: ["+6 se centri mentre dai le carte", "+6 when you hit as the dealer"],
    count: (ev) => count(ev.rounds, (r) => r.hit && r.dealer) },
  { id: "nobile", name: ["Re e Asso", "Kings and Aces"], value: 4, unit: "tricks",
    text: ["+4 per ogni presa vinta con un Re o un Asso", "+4 for every trick won with a King or an Ace"],
    count: (ev) => total(ev.rounds, (r) => r.highWins) },
  { id: "soglia", name: ["Portafortuna", "Lucky Charm"], value: 5, unit: "none",
    text: ["+5 a ogni tavolo", "+5 at every table"],
    count: () => 1 },
];

export const TALISMAN = Object.fromEntries(TALISMANS.map((t) => [t.id, t]));

/** Le carte azione: una sola, e si tiene una alla volta. */
export const ACTIONS = [
  { id: "ripescaggio", name: ["Ripescaggio", "Second Chance"], points: RESCUE_POINTS,
    text: ["Una volta: +6 punti a un tavolo già giocato", "Once: +6 points to a table you've just played"] },
];
export const ACTION = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));

/**
 * I bonus di un tavolo, uno per ogni talismano che ha, nell'ordine in cui li hai presi:
 * [{ id, count, points }]. Quelli che non scattano restano fuori, tranne il Portafortuna.
 */
export function bonusLines(ev, owned) {
  const lines = [];
  for (const id of owned) {
    const talisman = TALISMAN[id];
    if (!talisman) continue;
    const times = talisman.count(ev);
    if (times > 0) lines.push({ id, count: times, points: talisman.value * times });
  }
  return lines;
}

export const sumLines = (lines) => lines.reduce((sum, line) => sum + line.points, 0);

/* ------------------------------------------------------------------- premi */

const shuffled = (items, random) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * I tre premi di dopo il tavolo `k`: dipendono dal codice e da cosa hai gia', non da come
 * hai giocato. Ogni posto puo' diventare una carta azione (una probabilita' su dodici),
 * ma non se ne hai gia' una. Gli id sono di talismani o di carte azione.
 */
export function offersFor(code, k, owned, actions) {
  const pool = shuffled(TALISMANS.map((t) => t.id), seededRandom(hashSeed(`offerte:${code}:${k}`)));
  const slots = seededRandom(hashSeed(`azioni:${code}:${k}`));
  const p = ACTIONS.length / (TALISMANS.length + ACTIONS.length);
  const used = new Set();
  return pool
    .filter((id) => !owned.includes(id))
    .slice(0, 3)
    .map((id) => {
      const roll = slots();
      const action = ACTIONS[Math.floor(slots() * ACTIONS.length)];
      if (roll >= p || used.has(action.id) || actions.includes(action.id)) return id;
      used.add(action.id);
      return action.id;
    });
}

/* ------------------------------------------------------------ la salita */

/** Una salita nuova. Il codice decide mani e premi: lo stesso codice, la stessa salita. */
export function newRun(code = newRoomCode()) {
  return {
    v: 1, code: String(code).toUpperCase(), lives: LIVES,
    k: 0,           // il tavolo da giocare (DUEL e' l'ultimo)
    attempt: 0,     // le mani del duello: la rivincita ne da' una nuova
    owned: [], actions: [],
    got: {},        // da quale tavolo (1-8) hai ogni talismano
    log: [],        // i tavoli finiti: { k, attempt, points, need, pass, rescued }
    phase: "map",   // map | result | offers | done
    inTable: false, // si sta giocando: se si esce senza finire, il tavolo e' perso
    pending: null,  // l'esito appena arrivato, prima di decidere sul Ripescaggio
    offers: [],
    end: null,      // { win } a salita finita
  };
}

/** Le opzioni e i bot del tavolo da giocare (vanno a new Game e a Table.botRandom). */
export function tableSetup(run) {
  const table = TABLES[run.k];
  const seed = `scalata:${run.code}:${run.k}:${run.attempt}`;
  const options = { random: seededRandom(hashSeed(seed)), schedule: table.schedule };
  if (table.specials) options.specials = { ...table.specials };
  if (table.modifiers) options.modifiers = [...table.modifiers];
  return { options, botRandom: seededRandom(hashSeed(`bot:${seed}`)) };
}

/** Si comincia a giocare: da qui, uscire senza finire costa il tavolo. */
export function startTable(run) {
  return run.phase === "map" && !run.end ? { ...run, inTable: true } : run;
}

/** L'esito di un tavolo finito: i punti, la soglia e se basta. Ancora niente e' deciso. */
export function recordTable(run, report) {
  if (run.phase !== "map" || run.end) return run;
  const lines = (report.lines || []).filter((line) => TALISMAN[line.id]);
  const base = Number(report.base) || 0;
  const points = base + sumLines(lines);
  const need = needFor(run.k, Number(report.master) || 0);
  return {
    ...run, inTable: false, phase: "result",
    pending: { k: run.k, attempt: run.attempt, base, lines, master: report.master ?? null, points, need,
      pass: points >= need, rescued: false, forfeit: false },
  };
}

/** Il Ripescaggio serve se manca poco: i suoi punti bastano a passare. */
export function canRescue(run) {
  const p = run.pending;
  return !!p && !p.pass && !p.forfeit && run.actions.includes("ripescaggio") && p.points + RESCUE_POINTS >= p.need;
}

export function useRescue(run) {
  if (!canRescue(run)) return run;
  const p = run.pending;
  return {
    ...run, actions: run.actions.filter((id) => id !== "ripescaggio"),
    pending: { ...p, points: p.points + RESCUE_POINTS, pass: true, rescued: true },
  };
}

/** Si esce da un tavolo (o l'app e' stata chiusa) senza finirlo: vale come mancato. */
export function forfeitTable(run) {
  if (!run.inTable || run.end) return run;
  const need = needFor(run.k, 0);
  return settle({
    ...run, inTable: false, phase: "result",
    pending: { k: run.k, attempt: run.attempt, base: 0, lines: [], master: null, points: 0, need, pass: false, rescued: false, forfeit: true },
  });
}

/**
 * Si chiude l'esito: un tavolo mancato costa una vita. A zero vite la salita finisce; se no,
 * dopo un tavolo (anche mancato) si scelgono i premi, dopo il duello si vince o si fa la rivincita.
 */
export function settle(run) {
  const p = run.pending;
  if (!p) return run; // c'e' un esito da chiudere solo nella fase "result"
  const lives = p.pass ? run.lives : run.lives - 1;
  const log = [...run.log, { k: p.k, attempt: p.attempt, points: p.points, need: p.need, pass: p.pass, rescued: p.rescued }];
  const next = { ...run, lives, log, pending: null };
  const duel = TABLES[p.k].duel === true;
  if (duel && p.pass) return { ...next, phase: "done", end: { win: true } };
  if (lives === 0) return { ...next, phase: "done", end: { win: false } };
  if (duel) return { ...next, phase: "map", attempt: run.attempt + 1 };
  return { ...next, phase: "offers", offers: offersFor(run.code, p.k, run.owned, run.actions) };
}

/**
 * Si sceglie un premio. Con cinque talismani in mano, un talismano nuovo ne sostituisce
 * uno (`replace`); `null` come id = non prendere niente.
 */
export function pickOffer(run, id, replace = null) {
  if (run.phase !== "offers") return run;
  const moved = { ...run, phase: "map", offers: [], k: run.k + 1 };
  if (id === null) return moved;
  if (!run.offers.includes(id)) return run;
  if (ACTION[id]) return run.actions.includes(id) ? run : { ...moved, actions: [...run.actions, id] };
  // Da che tavolo hai ogni talismano, nello stesso ordine di `owned`.
  const have = (owned) => ({
    ...moved, owned,
    got: Object.fromEntries(owned.filter((own) => own === id || run.got[own]).map((own) => [own, own === id ? run.k + 1 : run.got[own]])),
  });
  if (run.owned.length < MAX_TALISMANS) return have([...run.owned, id]);
  if (!run.owned.includes(replace)) return run;
  return have(run.owned.map((own) => (own === replace ? id : own)));
}

/** Si lascia la salita (dopo un duello perso): finisce com'e', con le vite che restano. */
export function abandon(run) {
  if (run.end) return run;
  return { ...run, phase: "done", end: { win: false }, inTable: false, pending: null, offers: [] };
}

/** Per la mappa: come sta ognuno dei nove tavoli. */
export function nodes(run) {
  return TABLES.map((table, k) => {
    const tries = run.log.filter((entry) => entry.k === k);
    const won = tries.find((entry) => entry.pass);
    const last = tries[tries.length - 1];
    let state = "locked";
    if (won) state = "done";
    else if (run.end) state = last || k < run.k ? "missed" : "locked";
    else if (k < run.k || (k === run.k && run.phase === "offers")) state = "missed";
    else if (k === run.k) state = "now";
    const shown = won || last;
    return { k, state, points: shown ? shown.points : null, need: table.duel ? null : table.need };
  });
}

/** Quanti tavoli (non il duello) sono stati superati. */
export const tablesCleared = (run) => run.log.filter((entry) => entry.pass && !TABLES[entry.k].duel).length;

/* ------------------------------------------------------------- salvataggio */

/** Legge lo stato salvato senza fidarsi: quello che non torna si scarta. */
export function parseRun(raw) {
  let data = raw;
  try {
    if (typeof raw === "string") data = raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || data.v !== 1) return null;
  if (typeof data.code !== "string" || !/^[A-Z0-9]{4}$/.test(data.code)) return null;
  const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  if (!int(data.lives, 0, LIVES) || !int(data.k, 0, TABLES.length - 1) || !int(data.attempt, 0, LIVES)) return null;
  if (!["map", "result", "offers", "done"].includes(data.phase)) return null;
  const known = (list, pool) => Array.isArray(list) && list.every((id) => pool.some((x) => x.id === id));
  if (!known(data.owned, TALISMANS) || new Set(data.owned).size !== data.owned.length || data.owned.length > MAX_TALISMANS) return null;
  if (!known(data.actions, ACTIONS) || new Set(data.actions).size !== data.actions.length) return null;
  const run = newRun(data.code);
  run.lives = data.lives;
  run.k = data.k;
  run.attempt = data.attempt;
  run.owned = [...data.owned];
  run.actions = [...data.actions];
  // Da che tavolo hai ogni talismano: se manca o non torna, non si dice.
  const got = data.got && typeof data.got === "object" ? data.got : {};
  run.got = Object.fromEntries(run.owned.filter((id) => int(got[id], 1, DUEL)).map((id) => [id, got[id]]));
  run.phase = data.phase;
  run.inTable = data.inTable === true;
  run.log = Array.isArray(data.log)
    ? data.log.filter((x) => x && int(x.k, 0, TABLES.length - 1) && Number.isFinite(x.points) && Number.isFinite(x.need))
      .map((x) => ({ k: x.k, attempt: int(x.attempt, 0, LIVES) ? x.attempt : 0, points: x.points, need: x.need, pass: x.pass === true, rescued: x.rescued === true }))
    : [];
  const p = data.pending;
  if (data.phase === "result") {
    if (!p || typeof p !== "object" || !Number.isFinite(p.points) || !Number.isFinite(p.need)) return null;
    run.pending = {
      k: run.k, attempt: run.attempt, base: Number(p.base) || 0,
      lines: Array.isArray(p.lines) ? p.lines.filter((l) => l && TALISMAN[l.id] && Number.isFinite(l.count) && Number.isFinite(l.points)).map((l) => ({ id: l.id, count: l.count, points: l.points })) : [],
      master: Number.isFinite(p.master) ? p.master : null, points: p.points, need: p.need,
      pass: p.pass === true, rescued: p.rescued === true, forfeit: p.forfeit === true,
    };
  }
  if (data.phase === "offers") {
    const pool = [...TALISMANS, ...ACTIONS];
    if (!known(data.offers, pool) || data.offers.length === 0 || data.offers.length > 3) return null;
    run.offers = [...data.offers];
  }
  if (data.phase === "done") run.end = { win: !!(data.end && data.end.win) };
  return run;
}

/* ------------------------------------------------------- il tavolo della salita */

/** I punti di adesso: quelli della partita (finora) piu' i bonus dei round finiti. */
export function livePoints(run, ev) {
  const lines = bonusLines(ev, run.owned);
  return { rounds: ev.rounds.length, base: ev.base, lines, points: ev.base + sumLines(lines), need: needFor(run.k, ev.master || 0) };
}

/**
 * Come missionTable (campaign.js): un tavolo nella pagina, senza rete, per il tavolo `run.k`
 * della salita. Al "join" siede chi gioca, si aggiungono gli avversari e si parte. Durante la
 * partita manda "climb_progress" (punti e bonus finora, e quali bonus sono scattati
 * nell'ultimo round); a partita finita, dopo l'ultimo stato, "climb_result".
 */
export function climbTable(handlers, run) {
  if (!run || !TABLES[run.k]) {
    setTimeout(() => handlers.onClose({ fatal: true, message: "tavolo sconosciuto" }), 0);
    return { send() {}, close() {} };
  }
  const def = TABLES[run.k];
  const setup = tableSetup(run);
  let table = new Table(newRoomCode());
  table.mode = "fast";
  table.gameOptions = setup.options;
  table.botRandom = setup.botRandom;
  let reported = false;
  let sent = "";
  let seen = null; // round e bonus gia' raccontati

  const session = {
    playerId: null,
    sink: (msg) => {
      if (!table) return;
      handlers.onMessage(msg);
      progress();
      report();
    },
  };

  function progress() {
    const game = table && table.game;
    if (!game || !session.playerId) return;
    const now = livePoints(run, tableEvents(game, session.playerId));
    // I bonus scattati nell'ultimo round. Non sono una novita' il Portafortuna, che e' fisso, e
    // quelli gia' presi in una partita ripresa: il primo stato fa da partenza.
    const fresh = [];
    if (seen && now.rounds > seen.rounds) {
      for (const line of now.lines) {
        const before = seen.points[line.id] || 0;
        if (line.id !== "soglia" && line.points > before) fresh.push({ id: line.id, points: line.points - before });
      }
    }
    if (!seen || now.rounds > seen.rounds) {
      seen = { rounds: now.rounds, points: Object.fromEntries(now.lines.map((line) => [line.id, line.points])) };
    }
    const msg = { type: "climb_progress", k: run.k, ...now, fresh };
    const key = JSON.stringify(msg);
    if (key === sent) return;
    sent = key;
    handlers.onMessage(msg);
  }

  function report() {
    const game = table && table.game;
    if (reported || !game || !game.isOver || !session.playerId) return;
    reported = true;
    const ev = tableEvents(game, session.playerId);
    handlers.onMessage({ type: "climb_result", k: run.k, base: ev.base, master: ev.master, lines: bonusLines(ev, run.owned) });
  }

  const open = handlers.resume ? resumeTable(table, session, handlers.resume) : handlers.onOpen;
  setTimeout(() => {
    if (table) open();
  }, 0);

  return {
    /** Per i test: il tavolo vero, per far muovere i bot anche al posto di chi gioca. */
    get table() {
      return table;
    },
    send(message) {
      if (!table || !message || typeof message !== "object") return;
      if (message.type === "join") {
        if (session.playerId) return;
        handleClientMessage(table, session, message, session.sink);
        if (!session.playerId) return;
        for (const [name, level] of def.opponents) {
          table.addBot(session.playerId, level);
          const seat = table.seats[table.seats.length - 1];
          seat.name = table._uniqueName(name, seat.id);
        }
        table.start(session.playerId);
        table.broadcast();
        table.pump();
        return;
      }
      if (NOT_IN_A_MISSION.has(message.type)) return;
      handleClientMessage(table, session, message, session.sink);
    },
    save: () => saveTable(table),
    close() {
      table = null;
    },
  };
}

/* ------------------------------------------------------------- per web/app.js */

// Come per la campagna: app.js e' uno script classico e trova il modulo qui.
if (typeof window !== "undefined") {
  window.TRANS_CLIMB = {
    LIVES, MAX_TALISMANS, DUEL, DUEL_EDGE, RESCUE_POINTS, TABLES, TALISMANS, TALISMAN, ACTIONS, ACTION,
    needFor, newRun, startTable, recordTable, canRescue, useRescue, forfeitTable, settle, pickOffer, abandon, nodes,
    tablesCleared, parseRun, bonusLines, sumLines,
  };
}
