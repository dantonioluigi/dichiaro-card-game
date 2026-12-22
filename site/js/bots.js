/* Bot di TRANS in JavaScript — porto di trans/bots.py.
 *
 * Stessi tre livelli e stesse euristiche della versione Python: la
 * dichiarazione si stima con playout Monte Carlo sulle mani possibili, il
 * gioco decide se conviene prendere e con quale carta. Il quarto livello,
 * l'asso, c'e' solo qui: sta in asso.js.
 *
 * In piu' del Python sanno giocare la Partita speciale: le carte che restano
 * da vedere vengono dal mazzo della partita (game.deck), le speciali si
 * giocano sempre e il Matto vale come Jolly quando il bot vuole la presa,
 * come Fuga quando non la vuole.
 */

import { aceMove } from "./asso.js";
import {
  Phase,
  RoundKind,
  Special,
  isSpecial,
  leadOf,
  legalFrom,
  playKey,
  shuffle,
  rankOf,
  specialOf,
  suitOf,
  trickKey,
} from "./engine.js";

export const LEVELS = ["facile", "normale", "esperto", "asso"];

/** Le mani immaginate per stimare le prese, per livello (la sfida del giorno le rifa' uguali). */
export const SAMPLES = { facile: 0, normale: 40, esperto: 140 };

/* ------------------------------------------------------------------ utili */

function bestInTrick(trick, trump) {
  if (!trick.length) return null;
  const lead = leadOf(trick);
  let best = trick[0];
  for (const play of trick.slice(1)) {
    if (playKey(play, lead, trump) > playKey(best, lead, trump)) best = play;
  }
  return best;
}

/** La carta batte tutto quello che c'e' gia' sul tavolo? */
function currentlyWins(card, trick, trump) {
  const best = bestInTrick(trick, trump);
  if (!best) return true; // apre lui la presa
  // Se finora sul tavolo ci sono solo speciali, il seme lo decide questa carta.
  const lead = leadOf([...trick, { card }]);
  return trickKey(card, lead, trump) > playKey(best, lead, trump);
}

/** Il Matto come lo giocherebbe il bot: Jolly se vuole la presa, Fuga se no. */
function asPlayed(card, want) {
  if (specialOf(card) !== Special.MATTO) return card;
  return want ? "*J" + card.slice(2) + "m" : "*F" + card.slice(2) + "m";
}

function strength(card, lead, trump) {
  return trickKey(card, lead || suitOf(card), trump);
}

function minBy(items, score) {
  return items.reduce((a, b) => (score(b) < score(a) ? b : a));
}

function maxBy(items, score) {
  return items.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/* ------------------------------------------------------------ dichiarazione */

/* Nelle mani immaginate le carte sono numeri, seme * 16 + valore: e' il conto piu' lungo
 * che fa il telefono (la sfida del giorno), e coi codici di testo costava oltre dieci volte tanto. */
const SUITS = "HDCS";
const TAKES = 100;  // il Jolly, e il Matto: chi lo ha puo' sempre prendere
const DODGES = 101; // la Fuga

function asNumber(card) {
  if (isSpecial(card)) return specialOf(card) === Special.FUGA ? DODGES : TAKES;
  return SUITS.indexOf(suitOf(card)) * 16 + rankOf(card);
}

/**
 * Gioca una mano intera con una politica rozza ma uguale per tutti: si prende
 * la presa se costa poco, altrimenti si scarta la carta piu' bassa. Serve solo
 * a stimare quanto vale una mano, non a giocare bene.
 *
 * `hands` ha le mani in fila, `each` carte a testa; apre il primo giocatore, e il
 * risultato sono le sue prese. A ogni carta giocata quelle dopo scalano di un posto:
 * a parita' di forza vince la prima della mano, quindi l'ordine conta.
 */
function greedyPlayout(hands, nPlayers, each, trump) {
  let leader = 0;
  let taken = 0;
  for (let left = each; left > 0; left--) {
    let lead = -1; // il seme da seguire: ancora nessuno, o solo speciali
    let winner = -1;
    let top = 0;
    for (let step = 0; step < nPlayers; step++) {
      const p = (leader + step) % nPlayers;
      const from = p * each;
      const to = from + left;
      let follow = false;
      if (lead >= 0) {
        for (let i = from; i < to && !follow; i++) follow = hands[i] < TAKES && hands[i] >> 4 === lead;
      }
      // La carta piu' bassa fra quelle che prendono; se nessuna prende, la piu' bassa.
      let pick = -1;
      let key = 0;
      let wins = false;
      for (let i = from; i < to; i++) {
        const card = hands[i];
        const suit = card >> 4;
        if (follow && card < TAKES && suit !== lead) continue;
        // Come trickKey: briscola, seme di uscita, altro.
        const force = card === TAKES ? 1000 : card === DODGES ? -1
          : (suit === trump ? 200 : lead < 0 || suit === lead ? 100 : 0) + (card & 15);
        const beats = winner < 0 || force > top;
        if (pick < 0 || (beats === wins ? force < key : beats)) {
          pick = i;
          key = force;
          wins = beats;
        }
      }
      if (lead < 0 && hands[pick] < TAKES) lead = hands[pick] >> 4;
      if (wins) {
        winner = p;
        top = key;
      }
      for (let i = pick; i < to - 1; i++) hands[i] = hands[i + 1];
    }
    leader = winner;
    if (winner === 0) taken += 1;
  }
  return taken;
}

/** Prese medie che questa mano porta a casa, via Monte Carlo. */
export function estimateTricks(hand, nPlayers, trump, unseen, samples, random = Math.random) {
  const each = hand.length;
  const dealt = each * (nPlayers - 1);
  if (!each || samples <= 0 || unseen.length < dealt) return each / Math.max(nPlayers, 1);

  const mine = hand.map(asNumber);
  const rest = unseen.map(asNumber);
  const trumpSuit = trump ? SUITS.indexOf(trump) : -1;
  const hands = new Uint8Array(each * nPlayers);
  let total = 0;
  for (let s = 0; s < samples; s++) {
    const pool = shuffle(rest, random);
    for (let i = 0; i < each; i++) hands[i] = mine[i];
    for (let i = 0; i < dealt; i++) hands[each + i] = pool[i];
    total += greedyPlayout(hands, nPlayers, each, trumpSuit);
  }
  return total / samples;
}

/** La dichiarazione legale piu' vicina a quella che il bot vorrebbe fare. */
export function nearestLegal(game, playerIndex, wanted) {
  const options = game.legalBids(playerIndex);
  if (!options.length) throw new Error("nessuna dichiarazione possibile");
  // Come la tupla (abs(b - wanted), b) del Python: distanza, poi il piu' basso.
  return options.reduce((best, b) => {
    const da = Math.abs(best - wanted);
    const db = Math.abs(b - wanted);
    return db < da || (db === da && b < best) ? b : best;
  });
}

export function chooseBid(game, playerIndex, random = Math.random) {
  const player = game.players[playerIndex];
  const spec = game.spec;
  const level = LEVELS.includes(player.botLevel) ? player.botLevel : "normale";
  if (level === "asso") return aceMove(game, playerIndex, random).bid;

  if (spec.blindBidding) {
    // Al buio non si vede niente: quota equa, con un filo di varianza.
    const fair = spec.cards / game.n;
    return nearestLegal(game, playerIndex, fair + (random() * 1.2 - 0.6));
  }

  if (level === "facile") {
    const options = game.legalBids(playerIndex);
    const naive = spec.cards / game.n;
    const pool = options.filter((b) => Math.abs(b - naive) <= 1);
    const from = pool.length ? pool : options;
    return from[Math.floor(random() * from.length)];
  }

  const inHand = new Set(player.hand);
  const unseen = game.deck.filter((c) => !inHand.has(c));
  const expected = estimateTricks(player.hand, game.n, game.trump, unseen, SAMPLES[level], random);
  return nearestLegal(game, playerIndex, expected);
}

/* ------------------------------------------------------------------ gioco */

/**
 * A perdere, prendere tutte le prese vale +35 invece di -5 a presa.
 *
 * Ci si prova solo a colpo sicuro: non averne ancora persa una e avere in mano
 * solo carte imbattibili. Senza, il bot a sei prese su sette giocherebbe per
 * perdere l'ultima, portandosi a casa -30 invece di +35.
 */
function moonIsOn(game, playerIndex) {
  const player = game.players[playerIndex];
  if (!player.hand.length) return false;
  const played = game.spec.cards - player.hand.length;
  if (player.tricks !== played) return false; // una presa gia' persa
  const level = LEVELS.includes(player.botLevel) ? player.botLevel : "normale";
  return player.hand.every((card) => isSafe(card, game, playerIndex, level));
}

/** Al bot conviene prendere questa presa? */
function wantsTrick(game, playerIndex) {
  const spec = game.spec;
  const player = game.players[playerIndex];
  if (spec.kind === RoundKind.MISERE) return moonIsOn(game, playerIndex);
  if (player.bid === null) return false;

  const needed = player.bid - player.tricks;
  // Dichiarazione gia' raggiunta: prendere ancora la fa saltare. Se e' gia'
  // saltata, ogni presa in piu' vale comunque 1 punto.
  if (needed <= 0) return needed < 0;
  return true;
}

function unseenCards(game, playerIndex) {
  const known = new Set([
    ...game.players[playerIndex].hand,
    ...game.playedCards,
    ...game.currentTrick.map((p) => p.card),
  ]);
  return game.deck.filter((c) => !known.has(c));
}

/** La carta batte tutto quello che gli avversari possono ancora avere? */
function isSafe(card, game, playerIndex, level) {
  const trump = game.trump;
  card = asPlayed(card, true);
  if (specialOf(card) === Special.JOLLY) return true; // un Jolly giocato dopo non lo batte
  if (level !== "esperto") {
    return rankOf(card) >= 12 || (trump !== null && suitOf(card) === trump);
  }
  const lead = game.leadSuit || suitOf(card);
  const threshold = trickKey(card, lead, trump);
  // Un Jolly o un Matto ancora in giro batte qualunque carta normale.
  return !unseenCards(game, playerIndex).some((other) => trickKey(asPlayed(other, true), lead, trump) > threshold);
}

function leadCard(game, playerIndex, legal, want, level) {
  const trump = game.trump;
  if (want) {
    if (level === "esperto") {
      // Il Jolly e' sicuro sempre: meglio tenerlo e uscire con una carta normale.
      const sure = legal.filter((c) => isSafe(c, game, playerIndex, level));
      const natural = sure.filter((c) => !isSpecial(c));
      if (natural.length) return maxBy(natural, (c) => strength(c, suitOf(c), trump));
      if (sure.length) return maxBy(sure, (c) => strength(c, suitOf(c), trump));
    }
    const side = legal.filter((c) => !trump || suitOf(c) !== trump);
    if (side.length && Math.max(...side.map(rankOf)) >= 13) {
      return maxBy(side, rankOf);
    }
    return maxBy(legal, (c) => strength(c, suitOf(c), trump));
  }
  // Uscire perdendo: carta bassa, evitando briscola e Jolly (la Fuga e'
  // l'uscita perfetta: non prende mai).
  const noJolly = legal.filter((c) => specialOf(c) !== Special.JOLLY);
  const options = noJolly.length ? noJolly : legal;
  const side = options.filter((c) => !trump || suitOf(c) !== trump);
  const pool = side.length ? side : options;
  return minBy(pool, (c) => rankOf(c) * 1000 + strength(c, suitOf(c), trump));
}

/** La mossa del bot: la carta e, se e' il Matto, come la gioca. */
export function chooseMove(game, playerIndex, random = Math.random) {
  const legal = game.legalCards(playerIndex);
  if (!legal.length) throw new Error("nessuna carta giocabile");
  const player = game.players[playerIndex];
  const level = LEVELS.includes(player.botLevel) ? player.botLevel : "normale";
  if (legal.length === 1 && specialOf(legal[0]) !== Special.MATTO) return { card: legal[0], as: null };
  if (level === "asso") return aceMove(game, playerIndex, random);
  if (level === "facile") {
    const card = legal[Math.floor(random() * legal.length)];
    if (specialOf(card) !== Special.MATTO) return { card, as: null };
    return { card, as: random() < 0.5 ? Special.JOLLY : Special.FUGA };
  }

  // Il Matto entra nei conti come il Jolly o la Fuga che diventerebbe.
  const want = wantsTrick(game, playerIndex);
  const view = legal.map((c) => asPlayed(c, want));
  const picked = pickCard(game, playerIndex, view, want, level);
  const card = legal[view.indexOf(picked)];
  return { card, as: specialOf(card) === Special.MATTO ? (want ? Special.JOLLY : Special.FUGA) : null };
}

/** Solo la carta: per chi non gioca la Partita speciale. */
export function chooseCard(game, playerIndex, random = Math.random) {
  return chooseMove(game, playerIndex, random).card;
}

function pickCard(game, playerIndex, legal, want, level) {
  if (legal.length === 1) return legal[0];
  const trump = game.trump;
  const trick = game.currentTrick;
  const lead = game.leadSuit;
  const lastToPlay = trick.length === game.n - 1;

  if (!trick.length) return leadCard(game, playerIndex, legal, want, level);

  const winners = legal.filter((c) => currentlyWins(c, trick, trump));
  const losers = legal.filter((c) => !winners.includes(c));

  if (want) {
    if (!winners.length) {
      // Questa e' persa: via la carta normale piu' bassa, le speciali servono dopo.
      const natural = legal.filter((c) => !isSpecial(c));
      return minBy(natural.length ? natural : legal, (c) => strength(c, lead, trump));
    }
    if (lastToPlay) return minBy(winners, (c) => strength(c, lead, trump));
    // Restano giocatori dopo di noi: serve una carta che regga davvero.
    const safe = winners.filter((c) => isSafe(c, game, playerIndex, level));
    return minBy(safe.length ? safe : winners, (c) => strength(c, lead, trump));
  }

  // Vogliamo perdere la presa: scarichiamo la carta piu' alta che non prende.
  if (losers.length) return maxBy(losers, (c) => strength(c, lead, trump));
  return maxBy(legal, (c) => strength(c, lead, trump));
}

/** Fa muovere il bot di turno. */
export function act(game, playerIndex, random = Math.random) {
  const player = game.players[playerIndex];
  if (game.phase === Phase.BIDDING) {
    const bid = chooseBid(game, playerIndex, random);
    game.placeBid(player.id, bid);
    return { action: "bid", value: bid };
  }
  if (game.phase === Phase.PLAYING) {
    const { card, as } = chooseMove(game, playerIndex, random);
    game.playCard(player.id, card, as);
    return as ? { action: "play", card, as } : { action: "play", card };
  }
  throw new Error(`il bot non puo' agire in fase ${game.phase}`);
}

/** La prima mossa che le regole permettono: per quando act() si rompe e la partita deve andare avanti. */
export function playAnything(game, playerIndex) {
  const { id } = game.players[playerIndex];
  if (game.phase === Phase.BIDDING) {
    game.placeBid(id, game.legalBids(playerIndex)[0]);
    return;
  }
  const card = game.legalCards(playerIndex)[0];
  game.playCard(id, card, specialOf(card) === Special.MATTO ? Special.FUGA : null);
}
