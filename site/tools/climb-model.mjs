/* Il modello della Scalata (fase 5a): chi gioca, i tavoli, i talismani e la salita.
 *
 * Solo per le simulazioni di site/tools/climb-sim.mjs: nessun modulo dell'app lo importa.
 * Quello che si approva (tavoli, talismani, carte azione) passera' in site/js/climb.js
 * nella fase 5b; qui sta tutto insieme perche' le misure si rifanno a ogni ritocco.
 *
 * Chi gioca al posto tuo e' un bot, con i modelli della sfida del giorno (daily.js):
 *   principiante  il bot facile: dichiara e gioca a caso fra le mosse lecite;
 *   medio         il bot normale che sbaglia una mossa su dieci;
 *   umano         il bot esperto che sbaglia una mossa su dieci: "un giocatore bravo";
 *   bravo         il bot esperto che non sbaglia: il tetto di quello che i bot sanno fare.
 * Un errore e' una dichiarazione sbagliata di uno, o una carta a caso fra quelle lecite.
 *
 * Limiti: misura i bot. Un giocatore vero conta le carte uscite e legge le dichiarazioni
 * degli altri, che i bot non fanno: sulla bravura vera questi numeri sono prudenti.
 */

import fs from "node:fs";
import { Game, Phase, RoundKind, rankOf, scoreRound, suitOf } from "../js/engine.js";
import * as bots from "../js/bots.js";
import { taskPlay } from "../js/aims.js";
import { hashSeed, seededRandom } from "../js/rng.js";

const N = RoundKind.NORMAL;
const B = RoundKind.BLIND;
const M = RoundKind.MISERE;
const X = RoundKind.NO_TRUMP;

export const PLAYERS = {
  principiante: { level: "facile", err: 0 },
  medio: { level: "normale", err: 0.1 },
  umano: { level: "esperto", err: 0.1 },
  bravo: { level: "esperto", err: 0 },
  // Per misurare quanto contano gli errori: stesso bot esperto, piu' sbagli.
  umano20: { level: "esperto", err: 0.2 },
  umano30: { level: "esperto", err: 0.3 },
};

const pick = (random, xs) => xs[Math.floor(random() * xs.length)];

/* ------------------------------------------------------------------ tavoli */

/**
 * I nove tavoli. Chi distribuisce parte svantaggiato (nel duello da 5-4-3-2-1 fino a 7 punti), quindi il
 * duello ha i round a coppie uguali. I tavoli sono scelti perche' i punti di riferimento di 'umano' senza
 * talismani salgano piano, da 31 a 38 (e 44 nel duello). Gli avversari quasi non cambiano i punti di chi
 * gioca (misurato: facili, normali o esperti, a parita' di tavolo la differenza e' di 2-4 punti su 35),
 * quindi la salita sta nella soglia, nei round speciali e nelle regole, non nei bot.
 *   schedule    i round, [carte, tipo]
 *   opponents   i livelli dei bot
 *   modifiers   un modificatore (o null) per round
 *   specials    carte speciali nel mazzo
 *   duel        il tavolo finale: si vince battendo il maestro, non una soglia
 */
const DEFAULT_TABLES = [
  { id: "circolo-1", schedule: [[3, N], [3, N], [3, N], [3, N]], opponents: ["facile", "facile", "normale"] },
  { id: "circolo-2", schedule: [[4, N], [3, N], [3, N], [4, N]], opponents: ["facile", "normale", "normale"] },
  { id: "circolo-3", schedule: [[3, N], [4, N], [4, N], [3, N]], opponents: ["normale", "normale", "normale"] },
  { id: "torneo-1", schedule: [[3, N], [4, N], [3, N], [3, N], [3, B]], opponents: ["normale", "normale", "esperto"] },
  { id: "torneo-2", schedule: [[3, N], [4, N], [3, N], [3, N], [3, X]], opponents: ["normale", "esperto", "esperto"] },
  { id: "torneo-3", schedule: [[3, N], [4, N], [3, N], [3, N], [3, N], [3, M]], opponents: ["esperto", "esperto", "esperto"] },
  { id: "maestri-1", schedule: [[3, N], [4, N], [3, N], [4, N]], modifiers: [null, "double", "hidden_bids", null], opponents: ["esperto", "esperto", "esperto"] },
  { id: "maestri-2", schedule: [[4, N], [4, N], [3, N], [3, N], [3, N]], specials: { J: 1, F: 1, M: 1 }, modifiers: [null, "first_last", null, "no_hook", null], opponents: ["esperto", "esperto", "esperto"] },
  // Il duello: round a coppie uguali, cosi' chi distribuisce ne ha di grandi e di piccoli quanto l'altro.
  { id: "finale", schedule: [[5, N], [5, N], [3, N], [3, N], [2, N], [2, N]], opponents: ["esperto"], duel: true },
];

/** Per provare formati diversi senza toccare il file: CLIMB_TABLES=percorso.json (round come ["3","normal"] o [3,"normal"]). */
export const TABLES = process.env.CLIMB_TABLES
  ? JSON.parse(fs.readFileSync(process.env.CLIMB_TABLES, "utf8"))
  : DEFAULT_TABLES;

/* --------------------------------------------------------- giocare un tavolo */

/** Come gioca chi ha un talismano che premia una cosa: i suggerimenti di campaign-sim.mjs. */
function estimate(game, i, level, random) {
  const hand = game.players[i].hand;
  const inHand = new Set(hand);
  const unseen = game.deck.filter((c) => !inHand.has(c));
  return bots.estimateTricks(hand, game.n, game.trump, unseen, bots.SAMPLES[level], random);
}

/**
 * Suggerimenti per chi ha certi talismani. `key` e' un insieme di lettere:
 *   z  cerca gli zeri: zero appena la mano e' debole
 *   b  cerca le dichiarazioni alte: gonfia di un terzo di presa la stima appena la mano ha qualcosa
 *   l  gioca per l'ultima presa del round
 *   j  l'azione Jolly: nel primo round del tavolo la carta piu' debole della mano diventa un Jolly
 */
export function hintFor(key) {
  if (!key) return null;
  const zeros = key.includes("z");
  const big = key.includes("b");
  const lastTrick = key.includes("l");
  return {
    bid: zeros || big ? (game, i, level, random) => {
      if (game.spec.blindBidding || level === "facile") return null;
      const e = estimate(game, i, level, random);
      if (zeros && e <= 1.0 && game.legalBids(i).includes(0)) return 0;
      if (big && e >= 1.0) return bots.nearestLegal(game, i, e + 0.35);
      return bots.nearestLegal(game, i, e);
    } : null,
    play: lastTrick ? taskPlay({ lastTrick: true }) : null,
    swap: key.includes("j"),
  };
}

/** L'azione Jolly: la carta piu' debole della mano (le briscole contano di piu') diventa un Jolly. "*J9" non esce mai da un mazzo. */
function swapForJolly(game) {
  const me = game.players[0];
  const value = (c) => (c.charAt(0) === "*" ? 99 : rankOf(c) + (suitOf(c) === game.trump ? 20 : 0));
  const weakest = me.hand.reduce((a, b) => (value(b) < value(a) ? b : a));
  me.hand = me.hand.map((c) => (c === weakest ? "*J9" : c));
}

/**
 * Un tavolo giocato da `who` (una chiave di PLAYERS) contro gli avversari della definizione.
 * `seed` decide le mani, i bot e gli errori di chi gioca: stesso seme, stessa partita.
 * Restituisce la partita finita.
 */
export function playTable(def, who, seed, hint = null) {
  const model = PLAYERS[who];
  const deal = seededRandom(hashSeed(`mani:${seed}`));
  const others = seededRandom(hashSeed(`bot:${seed}`));
  const mine = seededRandom(hashSeed(`io:${seed}`));
  const players = [
    { id: "me", name: "me", isBot: true, botLevel: model.level },
    ...def.opponents.map((level, k) => ({ id: `b${k}`, name: `b${k}`, isBot: true, botLevel: level })),
  ];
  const options = { mode: "fast", schedule: def.schedule, random: deal };
  if (def.modifiers) options.modifiers = def.modifiers;
  if (def.specials) options.specials = def.specials;
  const game = new Game(players, options);
  let swapped = false;

  for (let moves = 0; !game.isOver; moves++) {
    if (moves > 5000) throw new Error("partita infinita");
    if (game.phase === Phase.ROUND_OVER) {
      game.advanceRound();
      continue;
    }
    const i = game.currentActor();
    if (i !== 0) {
      bots.act(game, i, others);
      continue;
    }
    if (game.phase === Phase.BIDDING) {
      if (hint && hint.swap && !swapped && game.results.length === 0) {
        swapped = true;
        swapForJolly(game);
      }
      let bid = hint && hint.bid ? hint.bid(game, 0, model.level, mine) : null;
      if (bid === null || bid === undefined || !game.legalBids(0).includes(bid)) bid = bots.chooseBid(game, 0, mine);
      if (model.err && mine() < model.err) {
        const near = game.legalBids(0).filter((b) => Math.abs(b - bid) === 1);
        if (near.length) bid = pick(mine, near);
      }
      game.placeBid("me", bid);
      continue;
    }
    if (model.err && mine() < model.err) {
      const card = pick(mine, game.legalCards(0));
      game.playCard("me", card, card.startsWith("*M") ? pick(mine, ["J", "F"]) : null);
      continue;
    }
    const aimed = hint && hint.play ? hint.play(game, 0) : null;
    if (aimed) {
      game.playCard("me", aimed.card, aimed.as || null);
      continue;
    }
    const move = bots.chooseMove(game, 0, mine);
    game.playCard("me", move.card, move.as);
  }
  return game;
}

/* ------------------------------------------------------------------ eventi */

const KIND_CODE = { [N]: "n", [X]: "x", [B]: "b", [M]: "m" };

/**
 * Quello che i talismani vedono di un tavolo, in poco spazio (si salva su disco):
 * per ogni round il tipo, le carte, dichiarazione, prese, punti, se distribuivi tu,
 * se hai vinto la prima e l'ultima presa, quante prese con la briscola e con un Re o un Asso.
 */
export function compact(game, me = 0) {
  const n = game.n;
  const rounds = game.results.map((res, r) => {
    const spec = game.schedule[r];
    const row = res.rows[me];
    return [KIND_CODE[res.kind], spec.cards, row.bid, row.tricks, row.delta, r % n === me ? 1 : 0, 0, 0, 0, 0];
  });
  const byRound = rounds.map(() => []);
  for (const h of game.history) byRound[h.round].push(h);
  byRound.forEach((tricks, r) => {
    const spec = game.schedule[r];
    const mineWon = (h) => h.winner === me;
    const win = (h) => h.plays.find((p) => p.player === h.winner).card;
    const row = rounds[r];
    row[6] = tricks.length && mineWon(tricks[0]) ? 1 : 0;
    row[7] = tricks.length && mineWon(tricks[tricks.length - 1]) ? 1 : 0;
    for (const h of tricks) {
      if (!mineWon(h)) continue;
      const card = win(h);
      if (card.charAt(0) === "*") continue;
      if (spec.trump && suitOf(card) === spec.trump) row[8] += 1;
      if (rankOf(card) >= 13) row[9] += 1;
    }
  });
  return { score: game.players[me].score, master: game.n === 2 ? game.players[1].score : null, rounds };
}

/** Un round in chiaro: i campi con un nome, per scrivere i talismani. */
function readable(row) {
  const [kind, cards, bid, tricks, delta, dealer, first, last, trumpWins, highWins] = row;
  return {
    kind, cards, bid, tricks, delta, dealer: !!dealer, first: !!first, last: !!last, trumpWins, highWins,
    bidding: kind !== "m",
    hit: kind !== "m" && bid === tricks,
    miss: kind !== "m" && bid !== tricks,
    near: kind !== "m" && Math.abs(bid - tricks) === 1,
  };
}

export function expand(data) {
  return { score: data.score, master: data.master, rounds: data.rounds.map(readable) };
}

/* --------------------------------------------------------------- talismani */

const count = (rounds, test) => rounds.filter(test).length;
const total = (rounds, f) => rounds.reduce((a, r) => a + f(r), 0);

/**
 * I talismani: id, nome, e `bonus(ev)`, i punti in piu' che danno a un tavolo.
 * `hint` e' come gioca chi li ha (vedi hintFor): non c'e' per tutti.
 */
export const TALISMANS = [
  // Il pool della Scalata: undici talismani che pagano a ogni tavolo.
  { id: "zero", name: "Zero d'oro", text: "+3 per ogni zero centrato", hint: "z",
    bonus: (ev) => 3 * count(ev.rounds, (r) => r.hit && r.bid === 0) },
  { id: "audace", name: "Audace", text: "+4 per ogni presa vinta in un round in cui hai centrato la dichiarazione",
    bonus: (ev) => 4 * total(ev.rounds, (r) => (r.hit ? r.tricks : 0)) },
  { id: "ferma", name: "Mano ferma", text: "+2 per ogni dichiarazione centrata",
    bonus: (ev) => 2 * count(ev.rounds, (r) => r.hit) },
  { id: "serie", name: "Serie", text: "+7 per ogni dichiarazione centrata subito dopo un'altra centrata",
    bonus: (ev) => {
      let prev = false;
      let sum = 0;
      for (const r of ev.rounds) {
        if (!r.bidding) continue;
        if (r.hit && prev) sum += 7;
        prev = r.hit;
      }
      return sum;
    } },
  { id: "briscola", name: "Briscola d'oro", text: "+2 per ogni presa vinta con la briscola",
    bonus: (ev) => 2 * total(ev.rounds, (r) => r.trumpWins) },
  { id: "ultima", name: "Ultima parola", text: "+3 quando vinci l'ultima presa di un round",
    bonus: (ev) => 3 * count(ev.rounds, (r) => r.cards >= 2 && r.last) },
  { id: "primoultimo", name: "Prima e ultima", text: "+8 quando vinci la prima e l'ultima presa di un round",
    bonus: (ev) => 8 * count(ev.rounds, (r) => r.cards >= 2 && r.first && r.last) },
  { id: "quasi", name: "Quasi", text: "+2 per ogni dichiarazione sbagliata di una sola presa",
    bonus: (ev) => 2 * count(ev.rounds, (r) => r.near) },
  { id: "mazziere", name: "Mazziere", text: "+6 quando centri la dichiarazione mentre distribuisci",
    bonus: (ev) => 6 * count(ev.rounds, (r) => r.hit && r.dealer) },
  { id: "nobile", name: "Re e Asso", text: "+4 per ogni presa vinta con un Re o un Asso",
    bonus: (ev) => 4 * total(ev.rounds, (r) => r.highWins) },
  { id: "soglia", name: "Portafortuna", text: "+5 a ogni tavolo, qualunque cosa succeda",
    bonus: () => 5 },
  // Provati e scartati: pagano troppo di rado, o premiano lo sbagliare (vedi i numeri nel resoconto).
  { id: "cieco", name: "Occhi chiusi", text: "+8 per ogni dichiarazione centrata al BUIO", pool: false,
    bonus: (ev) => 8 * count(ev.rounds, (r) => r.hit && r.kind === "b") },
  { id: "piuma", name: "Piuma", text: "+5 per ogni round A PERDERE senza prese", pool: false,
    bonus: (ev) => 5 * count(ev.rounds, (r) => r.kind === "m" && r.tricks === 0) },
  { id: "cappotto", name: "Cappotto", text: "+20 quando fai cappotto A PERDERE", pool: false,
    bonus: (ev) => 20 * count(ev.rounds, (r) => r.kind === "m" && r.tricks === r.cards) },
  { id: "consolazione", name: "Consolazione", text: "+2 per ogni dichiarazione sbagliata", pool: false,
    bonus: (ev) => 2 * count(ev.rounds, (r) => r.miss) },
  { id: "pulito", name: "Tavolo pulito", text: "+15 se centri tutte le dichiarazioni del tavolo", pool: false,
    bonus: (ev) => (count(ev.rounds, (r) => r.bidding) >= 3 && ev.rounds.every((r) => !r.miss) ? 15 : 0) },
];

export const TALISMAN = Object.fromEntries(TALISMANS.map((t) => [t.id, t]));

/** Moltiplicatori per tarare i valori (climb-sim.mjs equilibra): 1 = il valore scritto nel talismano. */
export const SCALE = {};

/** I punti di un tavolo: quelli del motore, piu' i talismani di chi li ha. */
export function tablePoints(ev, owned) {
  return ev.score + owned.reduce((sum, id) => sum + TALISMAN[id].bonus(ev), 0);
}

/** Il guadagno di un Rimborso su questo tavolo: la dichiarazione sbagliata di una presa che rende di piu'. */
export function refundGain(ev) {
  let best = 0;
  for (const r of ev.rounds) {
    if (!r.near) continue;
    const kind = r.kind === "n" ? N : r.kind === "x" ? X : B;
    best = Math.max(best, scoreRound(kind, r.bid, r.bid, r.cards) - r.delta);
  }
  return best;
}

/* ---------------------------------------------------------------- statistiche */

export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function sd(xs) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}
/** Il quantile q (0..1) di una serie, per interpolazione. */
export function quantile(xs, q) {
  const s = [...xs].sort((a, b) => a - b);
  const at = q * (s.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return s[lo] + (s[hi] - s[lo]) * (at - lo);
}
