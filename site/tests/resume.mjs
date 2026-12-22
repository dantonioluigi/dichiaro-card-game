/* La partita salvata: un tavolo nella pagina si ferma a meta', si riapre da saveTable e deve
 * andare avanti come se niente fosse. Ogni tipo di tavolo, in punti diversi della partita.
 *
 *   node site/tests/resume.mjs
 */

import * as bots from "../js/bots.js";
import { MISSIONS, campaignTable } from "../js/campaign.js";
import { TABLES, TALISMANS, climbTable, newRun, startTable } from "../js/climb.js";
import { challengeFor, dailyTable } from "../js/daily.js";
import { Phase } from "../js/engine.js";
import { seededRandom } from "../js/rng.js";
import { localTable, saveTable } from "../js/room.js";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Un tavolo aperto: `open(handlers)` e' la funzione vera, `inbox` quello che arriva a chi gioca. */
function sit(open, resume = null) {
  const inbox = [];
  const link = open({ resume, onOpen() {}, onMessage: (m) => inbox.push(m), onClose: (r) => failures.push(`chiuso: ${r.message}`) });
  if (!resume) {
    link.send({ type: "join", name: "Luigi" });
    if (!link.table.game) { // partita contro i bot: si passa dalla lobby
      for (const level of ["facile", "normale", "esperto"]) link.send({ type: "add_bot", level });
      check(link.save() === null, "si salva anche la lobby");
      link.send({ type: "start" });
    }
  }
  return { link, inbox, table: link.table, game: link.table.game };
}

/** Una mossa di chiunque tocchi: i bot col generatore del tavolo, chi gioca con `mine`. */
function step({ game, table }, mine) {
  if (game.phase === Phase.ROUND_OVER) return game.advanceRound();
  const actor = game.currentActor();
  return bots.act(game, actor, actor === 0 ? mine : table.botRandom || mine);
}
const dataOf = ({ game: { random, dealFn, ...data } }) => JSON.stringify(data);

const day = "2026-12-22";
const spec = challengeFor(day);
const climbRun = (k) => startTable({ ...newRun("AB12"), k });
const kinds = {
  "contro i bot": (h) => localTable({ ...h, local: true }),
  "partita speciale": (h) => localTable({ ...h, local: true, special: h.resume ? undefined : true }),
  "sfida del giorno": (h) => dailyTable(h, spec),
  ...Object.fromEntries(TABLES.map((_, k) => [`scalata, tavolo ${k + 1}`, (h) => climbTable(h, climbRun(k))])),
  ...Object.fromEntries(MISSIONS.map((m) => [`missione ${m.id}`, (h) => campaignTable(h, m.id)])),
};
const seeded = (name) => !name.startsWith("contro") && !name.startsWith("partita") && !(name.startsWith("missione") && !MISSIONS.find((m) => name.endsWith(` ${m.id}`)).puzzle);

let n = 0;
for (const [name, open] of Object.entries(kinds)) {
  for (const part of name.startsWith("missione") ? [0.6] : [0, 0.25, 0.5, 0.75, 0.97]) {
    n++;
    const you = seededRandom(n);
    const first = sit(open);
    const total = first.game.schedule.reduce((sum, r) => sum + (r.cards + (r.hasBidding ? 1 : 0)) * first.game.n + 1, 0);
    for (let i = 0; i < Math.floor(total * part) && !first.game.isOver; i++) step(first, you);
    if (first.game.isOver) { failures.push(`${name}: finita prima del taglio`); continue; }

    const saved = JSON.parse(JSON.stringify(first.link.save())); // come in localStorage
    const again = sit(open, saved);
    const where = `${name}, al ${Math.round(part * 100)}%`;
    check(dataOf(again) === dataOf(first), `${where}: la partita ripresa non e' la stessa`);
    check(JSON.stringify(again.table.snapshotFor(again.table.hostId)) === JSON.stringify(first.table.snapshotFor(first.table.hostId)),
          `${where}: al tavolo si vede altro`);

    // Con carte e bot fissati dal seme, le stesse mosse portano le due copie allo stesso finale.
    const [a, b] = [seededRandom(n + 1000), seededRandom(n + 1000)];
    while (!first.game.isOver) step(first, a);
    while (!again.game.isOver) step(again, b);
    if (seeded(name)) check(dataOf(again) === dataOf(first), `${where}: dopo la ripresa escono altre carte o i bot giocano altro`);
    check(again.link.save() === null, `${where}: a partita finita si salva ancora`);
    first.link.close();
    again.link.close();
    check(again.link.save() === null, `${where}: chiuso il tavolo si salva ancora`);
  }
}

/* --------------------------------------------- la ripresa vera, coi suoi tempi */

{
  // Scalata, con bonus gia' presi: riaprendo non si ripetono, e i bot riprendono a muovere da soli.
  const run = { ...climbRun(0), owned: TALISMANS.map((t) => t.id) };
  const open = (h) => climbTable(h, run);
  const first = sit(open);
  const you = seededRandom(7);
  while (first.game.results.length < 3) step(first, you);
  step(first, you); // il round dopo e' cominciato
  while (first.game.currentActor() === 0) step(first, you); // tocca a un bot
  const again = sit(open, JSON.parse(JSON.stringify(first.link.save())));
  const before = again.game.log.length;
  await sleep(1500);
  const states = again.inbox.filter((m) => m.type === "state");
  const progress = again.inbox.filter((m) => m.type === "climb_progress");
  check(states[0]?.screen === "game" && !again.inbox.some((m) => m.type === "error" || m.type === "welcome"), "riaperto il tavolo non arriva la partita");
  check(again.game.log.length > before && states.length > 1, "dopo la ripresa i bot non muovono");
  check(progress.length === 1 && progress[0].rounds === 3 && progress[0].lines.length > 1 && progress[0].fresh.length === 0, `i bonus gia' presi tornano come nuovi: ${JSON.stringify(progress)}`);
  // Tocca a chi gioca: riaprendo lo vede subito, senza aspettare la mossa di qualcuno. Ed e'
  // davvero seduto: la sua mossa arriva al tavolo.
  while (again.game.currentActor() !== 0) step(again, you);
  const third = sit(open, JSON.parse(JSON.stringify(again.link.save())));
  await sleep(20);
  check(third.inbox[0]?.type === "state" && third.inbox[0].game.players[0].is_turn, "riaprendo quando tocca a te non arriva niente");
  third.link.close();
  const me = again.game.players[0];
  if (again.game.phase === Phase.BIDDING) again.link.send({ type: "bid", value: again.game.legalBids(0)[0] });
  else again.link.send({ type: "play", card: again.game.legalCards(0)[0], as: "F" });
  check(me.bid !== null && again.game.currentActor() !== 0, "dopo la ripresa le mosse di chi gioca non arrivano");
  first.link.close();
  again.link.close();
}

{
  // Un salvataggio di una versione con altri campi, o rovinato, non si apre.
  const { link, table } = sit(kinds["contro i bot"]);
  const saved = JSON.stringify(saveTable(table));
  const refused = (change) => {
    const data = JSON.parse(saved);
    change(data);
    try {
      localTable({ resume: data, onOpen() {}, onMessage() {}, onClose() {} }).close();
      return false;
    } catch { return true; }
  };
  check(refused((s) => { delete s.game.history; }), "si apre un salvataggio a cui manca un campo");
  check(refused((s) => { s.game.nuovo = 1; }), "si apre un salvataggio con un campo sconosciuto");
  check(refused((s) => { s.hostId = "altro"; }), "si apre un salvataggio senza chi gioca");
  check(refused((s) => { s.game = null; }), "si apre un salvataggio senza partita");
  check(!refused(() => {}), "un salvataggio buono non si apre");
  link.close();
}

if (failures.length) {
  console.error(`\n✗ ${failures.length} problemi su ${checks} controlli:\n`);
  for (const f of failures.slice(0, 20)) console.error("  - " + f);
  process.exit(1);
}
console.log(`✓ partita ripresa — ${checks} controlli superati (${n} partite fermate a meta')`);
process.exit(0); // i bot dei tavoli lasciati hanno ancora timer in giro
