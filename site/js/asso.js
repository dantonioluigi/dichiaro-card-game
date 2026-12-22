/* L'asso, il quarto livello dei bot.
 *
 * Gli altri tre (bots.js) seguono regole fisse e restano come sono: su di loro sono tarate le
 * missioni, la sfida del giorno e la Scalata. L'asso invece prova: distribuisce a caso le
 * carte che non ha visto, gioca la mano fino in fondo per ogni scelta che puo' fare, e tiene
 * quella che in media rende di piu'. Sa solo quello che sa una persona seduta al suo posto.
 *
 * Contro tre esperti vince il 45% delle partite (la parte di ciascuno e' il 25%). Provati su
 * migliaia di partite e tolti, perche' non vinceva di piu': il triplo delle mani, leggere le
 * mani degli altri dalle dichiarazioni, ricordare chi ha finito un seme, contare i punti in
 * piu' dei modificatori.
 *
 * Solo in JavaScript, come la Partita speciale: il server Python non lo ha.
 */

import { Phase, Special, isSpecial, rankOf, scoreRound, specialOf, suitOf } from "./engine.js";

const DEALS = 100; // mani immaginate per ogni mossa

// Le carte come numeri, seme * 16 + valore: si giocano migliaia di prese per ogni mossa.
const SUITS = "HDCS";
const JOLLY = 100;
const FUGA = 101;
const MATTO = 102;
const NUMBER = { [Special.JOLLY]: JOLLY, [Special.FUGA]: FUGA, [Special.MATTO]: MATTO };
const toNumber = (card) => (isSpecial(card) ? NUMBER[specialOf(card)] : SUITS.indexOf(suitOf(card)) * 16 + rankOf(card));

// La mano immaginata: otto posti di fila per giocatore. Sempre gli stessi array, per non rifarli ogni volta.
const ROW = 8;
const hands = new Uint8Array(7 * ROW);
const left = new Uint8Array(7);
const bids = new Int8Array(7);
const won = new Int8Array(7);

/** Quanto vale una carta nella presa, come playKey nel motore. */
function force(card, lead, trump) {
  if (card >= JOLLY) return card === JOLLY ? 1000 : -1;
  const suit = card >> 4;
  return (suit === trump ? 200 : suit === lead ? 100 : 0) + (card & 15);
}

/**
 * Che cosa gioca `p` nella mano immaginata; la carta esce dalla sua mano. Regole semplici: chi
 * vuole la presa la prende con la carta piu' piccola che regge, chi non la vuole si libera
 * della piu' alta che non prende.
 */
function play(p, lead, top, opens, closes, trump, misere) {
  const from = p * ROW;
  const to = from + left[p];
  const want = !misere && bids[p] !== won[p]; // saltata la dichiarazione, ogni presa vale comunque un punto
  let follow = false;
  if (lead >= 0) for (let i = from; i < to && !follow; i++) follow = hands[i] < JOLLY && hands[i] >> 4 === lead;
  let pick = from;
  let best = -Infinity;
  let played = 0;
  for (let i = from; i < to; i++) {
    let card = hands[i];
    if (follow && card < JOLLY && card >> 4 !== lead) continue;
    if (card === MATTO) card = want ? JOLLY : FUGA;
    const suit = card >> 4;
    const key = force(card, lead < 0 ? suit : lead, trump);
    const sideHigh = card < JOLLY && suit !== trump && (card & 15) >= (opens ? 13 : 12);
    let value;
    if (opens && want) value = card === JOLLY ? 0 : key + (sideHigh ? 1000 : 0); // il Jolly prende anche dopo: si tiene
    else if (opens) value = -key;
    else if (key > top) value = want ? (closes || sideHigh || suit === trump || card === JOLLY ? 4000 : 2000) - key : key - 2000;
    else value = want ? -key : key;
    if (value > best) {
      best = value;
      pick = i;
      played = card;
    }
  }
  for (let i = pick; i < to - 1; i++) hands[i] = hands[i + 1];
  left[p] -= 1;
  return played;
}

/** Gioca `tricks` prese e le segna in `won`; `forced` sono le carte gia' decise, da chi apre in poi. */
function playOut(n, trump, misere, leader, tricks, forced) {
  let at = 0;
  for (let t = 0; t < tricks; t++) {
    let lead = -1;
    let winner = -1;
    let top = 0;
    for (let k = 0; k < n; k++) {
      const p = (leader + k) % n;
      const card = at < forced.length ? forced[at++] : play(p, lead, top, k === 0, k === n - 1, trump, misere);
      if (lead < 0 && card < JOLLY) lead = card >> 4;
      const key = force(card, lead, trump);
      if (winner < 0 || key > top) {
        winner = p;
        top = key;
      }
    }
    won[winner] += 1;
    leader = winner;
  }
}

function mix(cards, random) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}

/** La scelta dell'asso: { bid } quando si dichiara, { card, as } quando si gioca. */
export function aceMove(game, me, random = Math.random) {
  const { n, spec, players } = game;
  const bidding = game.phase === Phase.BIDDING;
  const options = bidding
    ? game.legalBids(me).map((bid) => ({ bid }))
    : game.legalCards(me).flatMap((card) => (specialOf(card) === Special.MATTO
      ? [{ card, as: Special.JOLLY }, { card, as: Special.FUGA }] : [{ card, as: null }]));
  if (options.length === 1) return options[0];

  const trump = game.trump ? SUITS.indexOf(game.trump) : -1;
  const misere = !spec.hasBidding;
  const hand = bidding && spec.blindBidding ? [] : players[me].hand; // al buio non si guarda
  const mine = hand.map(toNumber);
  const seen = new Set([...hand, ...game.playedCards]);
  const unseen = Uint8Array.from(game.deck.filter((card) => !seen.has(card)), toNumber);
  // Chi non ha ancora dichiarato, o lo ha fatto coperto: la parte di ciascuno.
  const share = Math.round(spec.cards / n);
  const known = players.map((p, i) => (game.bidsHidden && i !== me ? share : p.bid ?? share));
  const onTable = game.currentTrick.map((p) => (p.as ? NUMBER[p.as] : toNumber(p.card)));
  const leader = bidding ? (game.dealer + 1) % n : (me - onTable.length + n) % n;
  const tricks = players[me].hand.length;

  const total = new Array(options.length).fill(0);
  for (let d = 0; d < DEALS; d++) {
    mix(unseen, random);
    options.forEach((option, o) => {
      let next = 0;
      for (let p = 0; p < n; p++) {
        left[p] = players[p].hand.length;
        for (let k = 0; k < left[p]; k++) hands[p * ROW + k] = p === me && hand.length ? mine[k] : unseen[next++];
        bids[p] = known[p];
        won[p] = bidding ? 0 : players[p].tricks;
      }
      const forced = [...onTable];
      if (bidding) {
        bids[me] = option.bid;
      } else {
        const k = hand.indexOf(option.card);
        hands.copyWithin(me * ROW + k, me * ROW + k + 1, me * ROW + tricks);
        left[me] -= 1;
        forced.push(option.as ? NUMBER[option.as] : mine[k]);
      }
      playOut(n, trump, misere, leader, tricks, forced);
      total[o] += scoreRound(spec.kind, bids[me], won[me], spec.cards);
    });
  }
  return options[total.indexOf(Math.max(...total))];
}
