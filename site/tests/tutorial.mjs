/* La mano guidata (site/js/tutorial.js): il copione sul tavolo vero.
 *
 * Si gioca come chi impara, leggendo solo quello che arriva al client: i bot
 * devono aspettare «Avanti», passare solo la mossa indicata e finire coi punti
 * che le frasi della guida spiegano.
 *
 *   node site/tests/tutorial.mjs
 */

import { AUTO_ADVANCE_AFTER, BOT_BID_DELAY, BOT_PLAY_DELAY, TRICK_PAUSE } from "../js/room.js";
import {
  TUTORIAL_BIDS, TUTORIAL_BOTS, TUTORIAL_HANDS, TUTORIAL_STEPS, tutorialStep, tutorialTable,
} from "../js/tutorial.js";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(condition, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (condition()) return true;
    await sleep(10);
  }
  return condition();
}
// Abbastanza perche' un bot, se potesse muovere, lo avrebbe fatto.
const LONGER_THAN_A_BOT = Math.max(BOT_BID_DELAY, BOT_PLAY_DELAY) + 250;

/** Chi impara: riceve i messaggi del tavolo e manda i suoi, come il client. */
function play() {
  const states = [];
  const errors = [];
  let welcomed = null;
  const link = tutorialTable({
    onOpen: () => link.send({ type: "join", room: null, name: "Tu", player_id: null, secret: null }),
    onMessage: (msg) => {
      if (msg.type === "state") states.push(msg);
      else if (msg.type === "welcome") welcomed = msg;
      else if (msg.type === "error") errors.push(msg.message);
    },
    onClose: () => {},
  });
  const last = () => states[states.length - 1];
  return {
    link,
    states,
    errors,
    get welcome() { return welcomed; },
    state: last,
    step: () => (last() ? last().tutorial : null),
    game: () => (last() ? last().game : null),
    send: (msg) => link.send(msg),
    next: () => link.send({ type: "tutorial_next" }),
    /** Aspetta il passo `id`. */
    at: (id, ms) => until(() => last() && last().tutorial.id === id, ms),
  };
}

const bids = (g) => g.players.map((p) => p.bid);
const tricks = (g) => g.players.map((p) => p.tricks);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const trickCards = (g) => g.trick.map((p) => p.card);

{
  const me = play();
  check(await me.at("tricks"), "la guida non parte dal primo passo");
  check(me.welcome && me.states.every((s) => s.screen === "game"), "prima della mano compare la lobby");
  const g = me.game();
  check(same(g.players.map((p) => p.name), ["Tu", ...TUTORIAL_BOTS]), `nomi al tavolo: ${g.players.map((p) => p.name)}`);
  check(same([...g.hand].sort(), [...TUTORIAL_HANDS[0]].sort()) && g.round.cards === 3 && g.round.total === 1 && g.round.trump === "H",
        `la mano: ${g.hand}, ${g.round.cards} carte, ${g.round.total} round`);
  check(g.players[0].is_dealer && g.players[1].is_turn, "non e' chi impara il mazziere, o non apre Zia Rosetta");
  check(me.step().next === true && me.step().n === 1 && me.step().of === TUTORIAL_STEPS, `primo passo: ${JSON.stringify(me.step())}`);

  // I bot non dichiarano prima di «Avanti», e le mosse fuori passo non contano.
  me.send({ type: "bid", value: 1 });
  me.send({ type: "play", card: "9C" });
  me.send({ type: "next_round" });
  await sleep(LONGER_THAN_A_BOT);
  check(same(bids(me.game()), [null, null, null]) && me.step().id === "tricks" && me.errors.length === 0,
        `prima di «Avanti»: ${JSON.stringify(bids(me.game()))} / ${me.step().id} / ${me.errors}`);

  me.next();
  check(me.step().id === "trump" && me.step().card === "KH" && me.step().next === true, `passo 2: ${JSON.stringify(me.step())}`);
  await sleep(LONGER_THAN_A_BOT);
  check(same(bids(me.game()), [null, null, null]), "i bot dichiarano mentre si legge la briscola");

  me.next();
  check(await me.at("hook"), "dopo le dichiarazioni dei bot non si spiega il numero spento");
  check(same(bids(me.game()), [null, TUTORIAL_BIDS[1], TUTORIAL_BIDS[2]]), `dichiarazioni dei bot: ${bids(me.game())}`);
  check(me.game().forbidden_bid === 2 && me.step().bid === 2 && me.step().next === true, `numero spento: ${JSON.stringify(me.step())}`);
  // Il passo 3 vuole «Avanti»: un numero adesso non passa.
  me.send({ type: "bid", value: 1 });
  check(me.game().players[0].bid === null, "si dichiara prima di «Avanti»");

  me.next();
  check(me.step().id === "bid" && me.step().bid === 1 && !me.step().next && me.step().n === 4, `passo 4: ${JSON.stringify(me.step())}`);
  me.next(); // qui «Avanti» non c'e'
  me.send({ type: "bid", value: 0 });
  me.send({ type: "bid", value: 3 });
  me.send({ type: "bid", value: "1" });
  check(me.game().players[0].bid === null && me.errors.length === 0, `passa una dichiarazione diversa da 1: ${bids(me.game())} / ${me.errors}`);

  me.send({ type: "bid", value: 1 });
  check(me.game().players[0].bid === 1, "la dichiarazione indicata non passa");
  check(me.step().id === "playing" && me.step().card === undefined, `dopo la dichiarazione: ${JSON.stringify(me.step())}`);
  check(await me.at("follow"), "i bot non aprono la prima presa");
  check(same(trickCards(me.game()), ["AC", "6C"]) && me.step().card === "9C" && me.step().n === 5, `prima presa: ${trickCards(me.game())}`);
  me.send({ type: "play", card: "KH" });
  check(me.game().trick.length === 2, "si gioca una carta diversa da quella indicata");

  // La presa chiusa resta: si aspetta «Avanti» e nessun bot apre la seconda.
  me.send({ type: "play", card: "9C" });
  check(me.step().id === "taken" && me.step().hold === true && me.step().next === true && me.step().n === 6, `presa: ${JSON.stringify(me.step())}`);
  await sleep(TRICK_PAUSE + LONGER_THAN_A_BOT);
  check(me.game().trick.length === 0 && same(tricks(me.game()), [0, 1, 0]), `durante la spiegazione della presa: ${trickCards(me.game())}`);

  const before = Date.now();
  me.next();
  check(me.step().id === "taken" && !me.step().next && !me.step().hold, `dopo «Avanti» sulla presa: ${JSON.stringify(me.step())}`);
  check(await me.at("ruff"), "Zia Rosetta non apre la seconda presa");
  // Niente pausa in piu' dopo «Avanti»: la presa e' gia' rimasta sul panno.
  check(Date.now() - before < 2 * BOT_PLAY_DELAY + TRICK_PAUSE / 2, `la seconda presa arriva tardi: ${Date.now() - before} ms`);
  check(same(trickCards(me.game()), ["7S", "QS"]) && me.step().card === "KH" && me.step().n === 7, `seconda presa: ${trickCards(me.game())}`);
  me.send({ type: "play", card: "4D" });
  check(me.game().trick.length === 2, "alla seconda presa passa una carta non indicata");

  me.send({ type: "play", card: "KH" });
  check(me.step().id === "stop" && me.step().card === "4D" && me.step().n === 8, `ultima carta: ${JSON.stringify(me.step())}`);
  check(same(tricks(me.game()), [1, 1, 0]), `dopo il K♥: ${tricks(me.game())}`);
  me.send({ type: "play", card: "4D" });
  check(await until(() => me.game().phase === "round_over"), "il round non si chiude");
  check(me.step().id === "points" && me.step().next === true && me.step().n === 9, `punti: ${JSON.stringify(me.step())}`);
  const rows = me.game().last_result.rows;
  check(same(rows.map((r) => [r.bid, r.tricks, r.delta]), [[1, 1, 15], [1, 1, 15], [0, 1, 1]]),
        `il conto che la guida spiega: ${JSON.stringify(rows.map((r) => [r.bid, r.tricks, r.delta]))}`);

  // Nessun avanzamento automatico, ne' «Prossimo round»: la mano finisce qui. Il giro dei
  // bot arriva a fine round dopo la pausa della presa: si guarda dopo, se no non si vede niente.
  await sleep(TRICK_PAUSE + LONGER_THAN_A_BOT);
  check(me.link.table._advanceTimer === null && AUTO_ADVANCE_AFTER > 0, "a fine mano parte il conto per andare avanti da soli");
  me.send({ type: "next_round" });
  check(me.game().phase === "round_over", "la mano guidata va al round dopo");
  me.next();
  check(me.step().id === "end" && me.step().n === TUTORIAL_STEPS && !me.step().next, `fine: ${JSON.stringify(me.step())}`);
  check(me.errors.length === 0, `errori durante la mano: ${me.errors}`);

  // Chiusa la guida non arriva piu' niente.
  const count = me.states.length;
  me.link.close();
  me.next();
  check(me.states.length === count && me.link.table === null, "dopo close() il tavolo risponde ancora");
}

{
  // Il passo si legge solo dallo stato: ricalcolarlo non cambia niente.
  const me = play();
  await me.at("tricks");
  const acked = new Set();
  check(tutorialStep(me.game(), acked).id === "tricks" && acked.size === 0, "tutorialStep tocca quello che legge");
  me.link.close();
}

if (failures.length) {
  console.error(`✗ mano guidata — ${failures.length} controlli falliti su ${checks}:`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`✓ mano guidata — ${checks} controlli superati`);
process.exit(0);
