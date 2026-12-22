/* Statistiche e traguardi (site/js/stats.js): cosa si conta, una volta sola,
 * e quando arriva un traguardo. Prima con stati costruiti a mano, poi con
 * partite vere del motore guardate da un giocatore.
 *
 *   node site/tests/stats.mjs
 */

import { Game, Phase } from "../js/engine.js";
import * as bots from "../js/bots.js";
import { seededRandom } from "../js/rng.js";
import { MISSIONS, completeProgress, emptyProgress } from "../js/campaign.js";
import { newRun } from "../js/climb.js";
import { emptyDaily } from "../js/daily.js";
import {
  ACHIEVEMENTS, MODES, addClimb, emptyStats, observe, parseStats, progress, summary, unlock,
} from "../js/stats.js";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}

/* ------------------------------------------------- stati fatti a mano */

const PLAYERS = ["me", "b", "c", "d"];

/** Uno stato del tavolo visto da "me". */
function state({ room = "ABCD", ids = PLAYERS, phase = "playing", last = null, round = {}, scores = {}, bots: levels = {} } = {}) {
  return {
    type: "state",
    room,
    game: {
      phase,
      you: 0,
      round: { number: 1, total: 10, cards: 3, blind: false, ...round },
      players: ids.map((id) => ({
        id, name: id, score: scores[id] ?? 0, is_bot: !!levels[id], bot_level: levels[id] || null,
      })),
      last_result: last,
    },
  };
}
/** Il risultato di un round: [bid, tricks] per giocatore, nell'ordine di PLAYERS. */
const result = (round, pairs, ids = PLAYERS) => ({
  round,
  rows: pairs.map(([bid, tricks], i) => ({ player_id: ids[i], name: ids[i], bid, tricks, delta: 0, total: 0 })),
});

let s = emptyStats();
const counted = (x) => x.rounds + x.misere;

// Un round centrato: contato una volta, anche se lo stato arriva di nuovo.
const r1 = state({ phase: "round_over", last: result(1, [[1, 1], [0, 1], [1, 0], [1, 1]]), round: { number: 1 } });
s = observe(s, r1, "bots");
check(s.rounds === 1 && s.hits === 1 && s.streak === 1 && s.bestBid === 1, `round centrato: ${JSON.stringify(s)}`);
const same = observe(s, r1, "bots");
check(same === s, "lo stesso stato di nuovo cambia le statistiche");
// Il round dopo, mentre si dichiara: il risultato e' ancora quello del round 1.
check(observe(s, state({ phase: "bidding", last: result(1, [[1, 1], [0, 1], [1, 0], [1, 1]]), round: { number: 2 } }), "bots") === s,
      "il round 1 si conta due volte");

// Pagina ricaricata: lo stato salvato e riletto non conta di nuovo.
const reread = parseStats(JSON.stringify(s));
check(observe(reread, r1, "bots") === reread && reread.open.round === 1, "dopo un ricarica il round 1 si riconta");

// Uno zero centrato al buio, poi un errore che rompe la serie.
s = observe(s, state({ phase: "round_over", last: result(2, [[0, 0], [1, 1], [1, 1], [1, 1]]), round: { number: 2, blind: true } }), "bots");
check(s.zeros === 1 && s.flags.blindZero && s.streak === 2 && s.bestStreak === 2, `zero al buio: ${JSON.stringify(s.flags)} ${s.streak}`);
s = observe(s, state({ phase: "round_over", last: result(3, [[2, 1], [0, 0], [1, 1], [0, 1]]), round: { number: 3 } }), "bots");
check(s.rounds === 3 && s.hits === 2 && s.streak === 0 && s.bestStreak === 2 && s.open.missed, `errore: ${s.hits}/${s.rounds}, serie ${s.streak}`);

// Uno zero visto solo a round successivo partito: non si sa se era al buio.
let late = observe(emptyStats(), state({ phase: "bidding", last: result(4, [[0, 0], [1, 1], [1, 1], [1, 1]]), round: { number: 5, blind: true } }), "bots");
check(late.zeros === 1 && !late.flags.blindZero, "uno zero del round prima preso per uno zero al buio");

// A PERDERE: niente dichiarazioni. Senza prese conta come pulito; tutte = cappotto.
s = observe(s, state({ phase: "round_over", last: result(4, [[null, 0], [null, 2], [null, 1], [null, 0]]) }), "bots");
check(s.misere === 1 && s.clean === 1 && s.rounds === 3 && s.streak === 0 && !s.flags.sweep, `A PERDERE pulito: ${s.misere}/${s.clean}`);
s = observe(s, state({ phase: "round_over", last: result(5, [[null, 3], [null, 0], [null, 0], [null, 0]]) }), "bots");
check(s.misere === 2 && s.clean === 1 && s.flags.sweep, "il cappotto a A PERDERE non si vede");
const most = observe(emptyStats(), state({ room: "MOST", phase: "round_over", last: result(1, [[null, 2], [null, 1], [null, 1], [null, 0]]) }), "bots");
check(most.misere === 1 && most.clean === 0 && !most.flags.sweep, "a A PERDERE due prese su quattro fanno cappotto");

// Fine partita: contata una volta, vinta col punteggio piu' alto (anche a pari merito).
const end = (extra = {}) => state({ phase: "game_over", last: result(10, [[1, 1], [1, 0], [0, 0], [1, 1]]), round: { number: 10 }, ...extra });
s = observe(s, end({ scores: { me: 120, b: 120, c: 30, d: 10 } }), "bots");
check(s.games.bots.played === 1 && s.games.bots.won === 1 && s.bestScore === 120, `partita a pari merito: ${JSON.stringify(s.games.bots)}`);
check(observe(s, end({ scores: { me: 120, b: 120, c: 30, d: 10 } }), "bots") === s, "la stessa fine partita si conta due volte");
check(s.perfect === 0, "partita perfetta con un errore e senza tutti i round visti");

// La rivincita: stesso tavolo e stessi giocatori, si riparte dal round 1.
s = observe(s, state({ phase: "bidding", last: null }), "bots");
check(s.open.round === 0 && !s.open.done && s.games.bots.played === 1, "la rivincita non e' una partita nuova");
s = observe(s, end({ scores: { me: 40, b: 120, c: 30, d: 10 } }), "bots");
check(s.games.bots.played === 2 && s.games.bots.won === 1 && s.bestScore === 120, `rivincita persa: ${JSON.stringify(s.games.bots)}`);

// Chi guarda soltanto (you null) non conta niente.
const watcher = state({ phase: "game_over" });
watcher.game.you = null;
check(observe(s, watcher, "friends") === s, "chi guarda conta una partita");
check(observe(s, { type: "state", screen: "lobby", room: "ABCD" }, "friends") === s, "la lobby cambia le statistiche");

// Rientrare in una stanza gia' finita dopo aver giocato altrove: la partita era gia' contata.
let back = observe(emptyStats(), state({ room: "BACK", phase: "playing", round: { number: 10 } }), "friends");
back = observe(back, end({ room: "BACK", scores: { me: 50 } }), "friends");
back = observe(back, state({ room: "ELSE", phase: "bidding" }), "bots");
const again = observe(back, end({ room: "BACK", scores: { me: 50 } }), "friends");
check(again.games.friends.played === 1 && again.rounds === back.rounds && again.open.done,
      `la stessa partita finita, ritrovata dopo un'altra: ${JSON.stringify(again.games.friends)}, round ${again.rounds}/${back.rounds}`);
check(observe(again, end({ room: "BACK", scores: { me: 50 } }), "friends") === again, "la partita ritrovata finita cambia ancora le statistiche");

// Modalita': amici e speciale a parte; campagna e sfida contano i round ma non le partite.
const played = (st, room, mode) => observe(observe(st, state({ room, phase: "playing", round: { number: 10 } }), mode), end({ room, scores: { me: 50 } }), mode);
let m = played(emptyStats(), "WXYZ", "friends");
m = played(m, "SPEC", "special");
m = played(m, "CAMP", "campaign");
m = played(m, "DAYS", "daily");
check(m.games.friends.played === 1 && m.games.special.won === 1 && m.games.bots.played === 0
      && summary(m).played === 2 && m.rounds === 4, `modalita': ${JSON.stringify(m.games)}, round ${m.rounds}`);

// Partita perfetta: tutti i round visti, tutti centrati.
let p = emptyStats();
for (let n = 1; n <= 3; n++) {
  p = observe(p, state({ room: "PERF", phase: n === 3 ? "game_over" : "round_over", last: result(n, [[1, 1], [0, 0], [0, 1], [0, 1]]), round: { number: n, total: 3 } }), "bots");
}
check(p.perfect === 1, `partita perfetta: ${p.perfect}, visti ${p.open.seen}`);
// Entrato a partita iniziata: la stessa fine non e' perfetta.
let joined = observe(emptyStats(), state({ room: "PERF", phase: "playing", last: result(2, [[1, 1], [0, 0], [0, 1], [0, 1]]), round: { number: 3, total: 3 } }), "friends");
joined = observe(joined, state({ room: "PERF", phase: "game_over", last: result(3, [[1, 1], [0, 0], [0, 1], [0, 1]]), round: { number: 3, total: 3 } }), "friends");
check(joined.perfect === 0 && joined.games.friends.played === 1, "entrato all'ultimo round: partita perfetta");

// Tavolo pieno e maestri: solo vincendo.
const seven = ["me", "b", "c", "d", "e", "f", "g"];
const exp = { b: "esperto", c: "esperto", d: "esperto" };
// Una partita vista mentre si gioca e poi alla fine.
const toEnd = (st, opts) => observe(observe(st, state({ ...opts, phase: "playing" }), "bots"), state({ ...opts, phase: "game_over" }), "bots");
let f = toEnd(emptyStats(), { room: "SEVN", ids: seven, scores: { me: 90 } });
check(f.flags.win7, "la vittoria a 7 non si vede");
f = toEnd(f, { room: "MAST", scores: { me: 90 }, bots: exp });
check(f.flags.masters, "la vittoria contro tre esperti non si vede");
check(toEnd(emptyStats(), { room: "ASSI", scores: { me: 90 }, bots: { ...exp, c: "asso" } }).flags.masters, "un asso fra gli esperti toglie il traguardo dei maestri");
let g = toEnd(emptyStats(), { room: "MAS2", scores: { me: 10, b: 90 }, bots: exp });
g = toEnd(g, { room: "MAS3", scores: { me: 90 }, bots: { ...exp, d: "normale" } });
check(g.games.bots.played === 2, `le partite dei maestri non contate: ${g.games.bots.played}`);
check(!g.flags.masters && !g.flags.win7, "maestri o tavolo pieno senza vincerli");

/* ------------------------------------------------------- lo stato salvato */

const junk = ["", "{", "null", "[]", JSON.stringify({ v: 99, rounds: 5 }), JSON.stringify({ v: 1, rounds: -3, hits: 4.5 })];
for (const raw of junk) {
  const x = parseStats(raw);
  check(JSON.stringify({ ...x, open: null }) === JSON.stringify(emptyStats()), `stato rovinato accettato: ${raw}`);
}
const odd = parseStats(JSON.stringify({
  v: 1, rounds: 3, hits: 9, misere: 1, clean: 4, games: { bots: { played: 2, won: 5 }, alieni: { played: 1 } },
  unlocked: { first_win: "2026-12-13", boh: "2026-12-13", first_game: "ieri" }, bestScore: 12.5,
  open: { key: "x", mode: "boh", round: 2 },
}));
check(odd.hits === 3 && odd.clean === 1 && odd.games.bots.won === 2 && !odd.games.alieni, `numeri che non tornano: ${JSON.stringify(odd)}`);
check(JSON.stringify(odd.unlocked) === '{"first_win":"2026-12-13"}' && odd.bestScore === null && odd.open === null,
      `traguardi o partita aperta non validi: ${JSON.stringify(odd.unlocked)} ${JSON.stringify(odd.open)}`);
check(JSON.stringify(parseStats(JSON.stringify(s))) === JSON.stringify(s), "salvare e rileggere cambia le statistiche");

/* ----------------------------------------------------------- i traguardi */

const ids = ACHIEVEMENTS.map((a) => a.id);
check(ids.length >= 18 && ids.length <= 24 && new Set(ids).size === ids.length, `traguardi: ${ids.length}`);
for (const a of ACHIEVEMENTS) {
  check(Array.isArray(a.name) && a.name.length === 2 && a.name.every((x) => typeof x === "string" && x)
        && Array.isArray(a.text) && a.text.length === 2 && a.text.every((x) => typeof x === "string" && x),
        `${a.id}: nome o testo senza le due lingue`);
  check(Number.isInteger(a.goal) && a.goal >= 1 && typeof a.mark === "string" && a.mark.length <= 3 && ["games", "rounds", "solo"].includes(a.group),
        `${a.id}: obiettivo, segno o gruppo`);
  // Niente serie di giorni: saltare un giorno non deve togliere niente.
  check(!/giorn[io] di fila|days in a row/i.test(a.text.join(" ")), `${a.id}: una serie di giorni`);
}

const none = { campaign: emptyProgress(), daily: emptyDaily() };
const fresh = unlock(emptyStats(), none, "2026-12-13");
check(fresh.fresh.length === 0 && progress(emptyStats(), none).every((x) => !x.done && x.value === 0), "traguardi presi senza giocare");

// Dai progressi gia' salvati: campagna finita e una sfida riuscita.
const daily = emptyDaily();
for (let d = 1; d <= 7; d++) daily.days[`2026-12-0${d}`] = { done: true, stars: [false, false], tries: 1, best: null };
const old = unlock(emptyStats(), { campaign: completeProgress(), daily }, "2026-12-13");
check(["campaign_done", "chapter_stars", "daily_first", "daily_badge"].every((id) => old.fresh.includes(id))
      && old.stats.unlocked.campaign_done === "2026-12-13", `dai progressi salvati: ${old.fresh}`);
check(unlock(old.stats, { campaign: completeProgress(), daily }, "2026-12-14").fresh.length === 0, "lo stesso traguardo arriva due volte");
// Una volta preso resta, anche se i progressi spariscono.
check(progress(old.stats, none).find((x) => x.id === "campaign_done").done, "un traguardo preso si perde");

// Dalle partite: prima vittoria, partita perfetta, zero al buio, cappotto, ecc.
const got = unlock(s, none, "2026-12-13").fresh;
for (const id of ["first_game", "first_win", "blind_zero", "sweep"]) check(got.includes(id), `manca il traguardo ${id}: ${got}`);
for (const id of ["wins_10", "perfect", "streak_5", "campaign_done"]) check(!got.includes(id), `traguardo ${id} senza merito`);
const half = progress(s, none).find((x) => x.id === "wins_10");
check(half.value === 1 && half.goal === 10 && !half.done, `a che punto: ${JSON.stringify(half)}`);
check(unlock(p, none, "2026-12-13").fresh.includes("perfect"), "la partita perfetta non porta il traguardo");
check(progress(emptyStats(), { campaign: emptyProgress(), daily: emptyDaily() }).find((x) => x.id === "campaign_done").goal === MISSIONS.length,
      "fine campagna: obiettivo sbagliato");

/* -------------------------------------------------------------- la Scalata */

{
  /** Una salita finita con `cleared` tavoli superati su otto. */
  const over = (cleared, lives, win) => ({
    ...newRun("CLMB"), phase: "done", lives, end: { win },
    log: Array.from({ length: 8 }, (_, k) => ({ k, attempt: 0, points: 0, need: 0, pass: k < cleared, rescued: false })),
  });
  const is = (stats, played, won, best, lives) => JSON.stringify(stats.climb) === JSON.stringify({ played, won, best, lives });
  let up = addClimb(emptyStats(), over(4, 0, false));
  check(is(up, 1, 0, 4, 0) && progress(up, none).find((x) => x.id === "climb_duel").value === 4, `una salita persa: ${JSON.stringify(up.climb)}`);
  up = addClimb(up, over(6, 2, false));
  check(is(up, 2, 0, 6, 0), `lasciata al duello, le vite non contano: ${JSON.stringify(up.climb)}`);
  up = addClimb(addClimb(up, over(7, 2, true)), over(6, 1, true));
  const fresh = unlock(up, none, "2026-12-22").fresh;
  check(is(up, 4, 2, 7, 2) && ["climb_duel", "climb_win"].every((id) => fresh.includes(id)) && !fresh.includes("climb_lives"),
        `vinta due volte, resta la migliore: ${JSON.stringify(up.climb)}, ${fresh}`);
  up = addClimb(up, over(8, 3, true));
  check(unlock(up, none, "2026-12-22").fresh.includes("climb_lives"), "vinta con tre vite: manca il traguardo");
  check(is(parseStats(JSON.stringify(up)), 5, 3, 8, 3) && summary(up).climb === up.climb, "la Scalata non torna dal salvataggio");
  check(is(parseStats({ v: 1, climb: { played: 2, won: 9, best: 99, lives: 7 } }), 2, 2, 8, 3), "numeri impossibili nella Scalata salvata");
  for (const climb of [undefined, null, "x", { played: -1, won: 1.5 }]) check(is(parseStats({ v: 1, climb }), 0, 0, 0, 0), `Scalata rovinata: ${JSON.stringify(climb)}`);
}

/* --------------------------------------------- partite vere, viste da "a" */

function playGame(seed, ids, mode = "fast", room = "REAL") {
  const random = seededRandom(seed);
  const game = new Game(ids.map((id, i) => ({ id, name: id.toUpperCase(), isBot: true, botLevel: bots.LEVELS[i % 3] })), { mode, random });
  let st = emptyStats();
  const look = () => { st = observe(st, { type: "state", room, game: game.snapshot("a") }, "bots"); };
  look();
  while (game.phase !== Phase.GAME_OVER) {
    if (game.phase === Phase.ROUND_OVER) game.advanceRound();
    else bots.act(game, game.currentActor(), random);
    look();
    // Ogni tanto la pagina si ricarica: si rilegge dal salvato.
    if (random() < 0.05) st = parseStats(JSON.stringify(st));
  }
  look();
  return { game, st };
}

for (let seed = 1; seed <= 6; seed++) {
  const { game, st } = playGame(seed, ["a", "b", "c", "d"].slice(0, 2 + (seed % 3)), seed % 2 ? "fast" : "long");
  const me = game.players[0];
  const misere = game.results.filter((r) => r.kind === "misere").length;
  const hits = game.results.filter((r) => r.kind !== "misere" && r.rows[0].bid === r.rows[0].tricks).length;
  check(counted(st) === game.results.length && st.misere === misere && st.hits === hits,
        `seme ${seed}: round ${counted(st)}/${game.results.length}, A PERDERE ${st.misere}/${misere}, centrate ${st.hits}/${hits}`);
  const best = Math.max(...game.players.map((x) => x.score));
  check(st.games.bots.played === 1 && st.games.bots.won === (me.score === best ? 1 : 0) && st.bestScore === me.score,
        `seme ${seed}: partita ${JSON.stringify(st.games.bots)}, punti ${st.bestScore}/${me.score}`);
  check(st.hits <= st.rounds && st.bestStreak <= st.hits && st.zeros <= st.hits, `seme ${seed}: numeri incoerenti`);
}

const { st: seven7 } = playGame(42, ["a", "b", "c", "d", "e", "f", "g"]);
check(counted(seven7) === 10 && seven7.games.bots.played === 1, `a 7 giocatori: ${counted(seven7)} round`);

if (failures.length) {
  console.error(`stats: ${failures.length} controlli falliti su ${checks}`);
  for (const f of failures) console.error(" - " + f);
  process.exit(1);
}
console.log(`stats: ${checks} controlli ok (${ACHIEVEMENTS.length} traguardi)`);
