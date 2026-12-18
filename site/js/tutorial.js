/*
 * La mano guidata (tutorial): tre carte a copione sul tavolo vero.
 *
 * Il tavolo e' quello di sempre (room.js): le carte sono distribuite a mano
 * (dealFn), i bot seguono il copione (botScript) e aspettano «Avanti». Di quello
 * che manda chi impara passano solo «Avanti» e la mossa indicata: la mano non
 * puo' uscire dal copione. A ogni stato si aggiunge il passo della guida
 * (state.tutorial), che il client disegna.
 *
 * Chi impara e' il mazziere: dichiara per ultimo, cosi' vede il numero spento.
 */

import { Table, handleClientMessage, newRoomCode } from "./room.js";

/** Le mani di chi impara e dei due bot, ognuna nell'ordine in cui si gioca. */
export const TUTORIAL_HANDS = [["9C", "KH", "4D"], ["AC", "7S", "8D"], ["6C", "QS", "JD"]];
/** Quante prese dichiara ogni posto. */
export const TUTORIAL_BIDS = [1, 1, 0];
export const TUTORIAL_BOTS = ["Zia Rosetta", "Nonno Pino"];
export const TUTORIAL_STEPS = 10;

/** Le prese gia' chiuse. */
const taken = (players) => players.reduce((n, p) => n + p.tricks, 0);

/**
 * Il passo della guida per lo stato che vede chi impara (game = state.game).
 * `acked`: i passi a cui ha gia' risposto con «Avanti».
 *   n            per la barra, su TUTORIAL_STEPS
 *   next         c'e' «Avanti»
 *   card / bid   la carta o il numero da evidenziare
 *   hold         la presa appena chiusa resta sul panno
 */
export function tutorialStep(game, acked) {
  if (game.phase === "round_over" || game.phase === "game_over") {
    return acked.has("points") ? { id: "end", n: 10 } : { id: "points", n: 9, next: true };
  }
  if (game.phase === "bidding") {
    if (!acked.has("tricks")) return { id: "tricks", n: 1, next: true };
    if (!acked.has("trump")) return { id: "trump", n: 2, next: true, card: "KH" };
    if (!game.legal_bids.length) return { id: "trump", n: 2 }; // i bot stanno dichiarando
    if (!acked.has("hook")) return { id: "hook", n: 3, next: true, bid: game.forbidden_bid };
    return { id: "bid", n: 4, bid: TUTORIAL_BIDS[0] };
  }
  const done = taken(game.players);
  if (done === 1 && !acked.has("taken") && !game.trick.length) return { id: "taken", n: 6, next: true, hold: true };
  const card = game.legal_cards.length ? TUTORIAL_HANDS[0][done] : undefined;
  if (done === 0) return card ? { id: "follow", n: 5, card } : { id: "playing", n: 4 };
  if (done === 1) return card ? { id: "ruff", n: 7, card } : { id: "taken", n: 6 };
  return card ? { id: "stop", n: 8, card } : { id: "stop", n: 8 };
}

/** Quello che il passo lascia fare. */
function allowed(message, step) {
  if (message.type === "tutorial_next") return !!step.next;
  if (message.type === "bid") return step.id === "bid" && message.value === step.bid;
  if (message.type === "play") return !step.next && message.card === step.card;
  return false;
}

export function tutorialTable(handlers) {
  let table = new Table(newRoomCode());
  table.gameOptions = {
    dealer: 0,
    schedule: [[TUTORIAL_HANDS[0].length, "normal"]],
    dealFn: () => TUTORIAL_HANDS.map((hand) => [...hand]),
  };
  const acked = new Set();
  let step = null;
  table.botScript = (game, seat) => {
    if (game.phase === "bidding") return acked.has("trump") ? { bid: TUTORIAL_BIDS[seat] } : null;
    const done = taken(game.players);
    if (done === 1 && !game.currentTrick.length && !acked.has("taken")) return null;
    return { card: TUTORIAL_HANDS[seat][done] };
  };

  const session = {
    playerId: null,
    sink: (msg) => {
      if (!table) return;
      if (msg.type !== "state") return handlers.onMessage(msg);
      if (!msg.game) return; // la lobby non si mostra: si parte subito
      step = tutorialStep(msg.game, acked);
      handlers.onMessage({ ...msg, tutorial: { ...step, of: TUTORIAL_STEPS } });
    },
  };

  setTimeout(() => {
    if (table) handlers.onOpen();
  }, 0);

  return {
    /** Per i test: il tavolo vero. */
    get table() {
      return table;
    },
    send(message) {
      if (!table || !message || typeof message !== "object") return;
      if (message.type === "join") {
        if (session.playerId) return;
        handleClientMessage(table, session, message, session.sink);
        if (!session.playerId) return;
        for (const name of TUTORIAL_BOTS) {
          table.addBot(session.playerId, "facile");
          const seat = table.seats[table.seats.length - 1];
          seat.name = table._uniqueName(name, seat.id);
        }
        table.start(session.playerId);
        table.broadcast();
        table.pump();
        return;
      }
      if (!step || !allowed(message, step)) return; // fuori copione: non succede niente
      if (message.type !== "tutorial_next") return handleClientMessage(table, session, message, session.sink);
      acked.add(step.id);
      table.broadcast();
      table.pump();
    },
    close() {
      table = null;
    },
  };
}
