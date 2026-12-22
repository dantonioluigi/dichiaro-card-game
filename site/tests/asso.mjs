/* L'asso (js/asso.js): mosse sempre legali, niente sbirciate, e piu' forte degli esperti.
 *
 *   node site/tests/asso.mjs
 */

import * as bots from "../js/bots.js";
import { aceMove } from "../js/asso.js";
import { Game, Phase, shuffle } from "../js/engine.js";
import { seededRandom } from "../js/rng.js";
import { defaultChoice, specialOptions } from "../js/special.js";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}
const seats = (levels) => levels.map((botLevel, i) => ({ id: `p${i}`, name: `p${i}`, isBot: true, botLevel }));

/* ------------------------------------------------------ legale e senza sbirciare */

/** La stessa partita vista da `me`: le carte che non puo' vedere rimescolate fra gli altri, quelle uscite via dal mazzo. */
function reshuffled(game, me, random) {
  const copy = Object.assign(Object.create(Object.getPrototypeOf(game)), game);
  const blind = game.phase === Phase.BIDDING && game.spec.blindBidding;
  copy.players = game.players.map((p, i) => ({ ...p, hand: [...p.hand], bid: game.bidsHidden && i !== me && p.bid !== null ? (p.bid + 1) % (game.spec.cards + 1) : p.bid }));
  const hidden = copy.players.filter((p, i) => i !== me || blind);
  const out = new Set([...game.playedCards, ...(blind ? [] : game.players[me].hand)]);
  const rest = shuffle(game.deck.filter((c) => !out.has(c)), random);
  for (const p of hidden) p.hand = rest.splice(0, p.hand.length);
  copy.deck = game.deck.filter((c) => !game.playedCards.includes(c));
  return copy;
}

let games = 0;
let looks = 0;
for (const special of [false, true]) {
  for (let n = 2; n <= 7; n++) {
    for (let k = 0; k < 2; k++) {
      const random = seededRandom(n * 100 + k + (special ? 50 : 0));
      const game = new Game(seats(Array(n).fill("asso")), { mode: "fast", random, dealer: k, ...(special ? specialOptions("fast", defaultChoice(), random) : {}) });
      games++;
      while (!game.isOver) {
        if (game.phase === Phase.ROUND_OVER) { game.advanceRound(); continue; }
        const me = game.currentActor();
        // Una mossa su sei: con le carte degli altri cambiate (e al buio anche le sue) sceglie uguale.
        if (random() < 1 / 6) {
          looks++;
          const seed = Math.floor(random() * 1e9);
          const [real, other] = [game, reshuffled(game, me, random)].map((g) => JSON.stringify(aceMove(g, me, seededRandom(seed))));
          check(real === other, `${n} giocatori, ${game.phase}${game.spec.blindBidding ? " al buio" : ""}${game.bidsHidden ? " coperte" : ""}: sbircia (${real} / ${other})`);
        }
        bots.act(game, me, random); // il motore rifiuta una mossa non legale
      }
      check(game.results.length === game.schedule.length, `${n} giocatori: la partita non finisce`);
    }
  }
}

/* ------------------------------------------------------------- mosse da manuale */

{
  /** Un round da due carte a due, col mazziere p1: comincia p0. */
  const table = (mine, theirs, extra = {}) => new Game(seats(["asso", "asso"]), { schedule: [[mine.length, extra.kind || "normal"]], dealer: 1, dealFn: () => [mine, theirs], ...extra });
  const random = () => seededRandom(1);
  let game = table(["AH", "KH"], ["2C", "3D"]);
  check(aceMove(game, 0, random()).bid === 2, "con Asso e Re di briscola non dichiara 2");
  game = table(["2C", "2S"], ["AC", "3D"]);
  check(aceMove(game, 0, random()).bid === 0, "con due 2 non dichiara 0");
  // Una presa da fare e l'Asso di briscola in mano, che ne prende comunque una: il Re di picche ne farebbe due.
  game = table(["KS", "AH", "2C"], ["3S", "4S", "5S"]);
  game.placeBid("p0", 1);
  game.placeBid("p1", 0);
  check(aceMove(game, 0, random()).card !== "KS", "apre col Re di picche avendo gia' una presa sicura");
  // Dichiarazione gia' fatta: il Matto si gioca come Fuga. Da fare: come Jolly.
  for (const [bid, as, other] of [[0, "F", "2C"], [2, "J", "AH"]]) {
    game = table(["*M1", other], ["3C", "4C"], { specials: { M: 1 } });
    game.placeBid("p0", bid);
    game.placeBid("p1", game.legalBids(1)[0]);
    const moves = [aceMove(game, 0, random())];
    game.playCard("p0", moves[0].card, moves[0].as);
    game.playCard("p1", "3C");
    if (game.currentActor() !== 0) game.playCard("p1", "4C");
    moves.push(aceMove(game, 0, random()));
    check(moves.find((m) => m.card === "*M1").as === as, `dichiarato ${bid}: il Matto giocato come ${JSON.stringify(moves)}`);
  }
}

/* ------------------------------------------------------------------- la forza */

{
  // Contro tre esperti la parte di ciascuno e' il 25%; l'asso sta sul 45 (seme fisso: il risultato non cambia).
  let won = 0;
  const total = 100;
  for (let k = 0; k < total; k++) {
    const random = seededRandom(k + 1);
    const seat = k % 4;
    const game = new Game(seats([0, 1, 2, 3].map((i) => (i === seat ? "asso" : "esperto"))), { mode: "fast", random, dealer: Math.floor(k / 4) % 4 });
    while (!game.isOver) {
      if (game.phase === Phase.ROUND_OVER) game.advanceRound();
      else bots.act(game, game.currentActor(), random);
    }
    const best = Math.max(...game.players.map((p) => p.score));
    if (game.players[seat].score === best) won += 1 / game.players.filter((p) => p.score === best).length;
  }
  check(won / total > 0.36, `contro tre esperti vince il ${Math.round((100 * won) / total)}% delle partite`);
  console.log(`contro tre esperti: ${Math.round((100 * won) / total)}% di ${total} partite`);
}

if (failures.length) {
  console.error(`\n✗ ${failures.length} problemi su ${checks} controlli:\n`);
  for (const f of failures.slice(0, 20)) console.error("  - " + f);
  process.exit(1);
}
console.log(`✓ asso — ${checks} controlli superati (${games} partite, ${looks} mosse rifatte con altre carte coperte)`);
