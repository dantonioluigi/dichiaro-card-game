/* Simulazioni della Scalata (fase 5a): migliaia di tavoli e di salite giocate dai bot.
 *
 *   node site/tools/climb-sim.mjs base         punti per tavolo e per giocatore, senza talismani
 *   node site/tools/climb-sim.mjs par          punti di riferimento di un giocatore (--who) per ogni tavolo
 *   node site/tools/climb-sim.mjs valori       quanto rende ogni talismano, tavolo per tavolo
 *   node site/tools/climb-sim.mjs salita       una Scalata giocata migliaia di volte da un giocatore
 *   node site/tools/climb-sim.mjs taratura     cerca la pendenza delle soglie che da' la vittoria voluta
 *   node site/tools/climb-sim.mjs livelli      la vittoria per bravura di chi gioca e per modo di scegliere i premi
 *   node site/tools/climb-sim.mjs fortuna      a parita' di carte, quanto conta la bravura contro la fortuna
 *   node site/tools/climb-sim.mjs costruzioni  tutte le combinazioni di 5 talismani: dominanti, morti, combo
 *   node site/tools/climb-sim.mjs azioni       quanto valgono le carte azione, per chi sceglie i premi
 *   node site/tools/climb-sim.mjs finale       il duello col maestro: vantaggio del maestro e rivincita
 *   node site/tools/climb-sim.mjs premi        quanto vale in vittorie un talismano, e un Rimborso al posto di uno
 *   node site/tools/climb-sim.mjs equilibra    regola i valori dei talismani finche' nessuno e' meglio degli altri
 *   node site/tools/climb-sim.mjs calibra      soglie dalla probabilita' di passare (--p0, --p1) invece che da --z0/--dz
 *
 * Opzioni (ognuna col suo valore): --seeds 2000  --who umano  --picks avido|caso|nessuno  --adapt 0|1
 *   --z0 -1  --dz 0.25  (le soglie)  --lives 3  --edge 0  (punti di vantaggio del maestro)  --retry 0|1  (rivincita)
 *   --azioni rimborso,jolly|nessuna  --vr 20  --vj 10  (quanto valgono per chi sceglie)
 *   --rflat N  (il Rimborso da' N punti fissi)  --rcap N  (il Rimborso da' al massimo N punti)
 *   --soglie 15,20,...  (otto soglie scritte a mano al posto di quelle da --z0/--dz)  --p0 0.93 --p1 0.40  (per calibra)
 *
 * Le partite si giocano una volta sola e si salvano in site/tools/.cache-climb: il seme n del
 * tavolo k e' la stessa partita per ogni giocatore e ogni prova, quindi i confronti sono a
 * parita' di carte. La cache vale finche' non cambiano i tavoli, i modelli di giocatore o
 * VERSION / HINT_VERSION: se si tocca il modo di giocare, alzarle.
 *
 * Limiti: misura i bot (vedi climb-model.mjs).
 */

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { availableParallelism } from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashSeed } from "../js/rng.js";
import { PLAYERS, SCALE, TABLES, TALISMANS, compact, expand, hintFor, mean, playTable, quantile, refundGain, sd } from "./climb-model.mjs";
import { seededRandom } from "../js/rng.js";

const VERSION = "v1"; // le partite senza suggerimenti
const HINT_VERSION = "h2"; // come giocano i suggerimenti z, b, l: alzarla se si cambiano
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, ".cache-climb");
const CHUNK = 250;

/* ----------------------------------------------------- partite e cache su disco */

function chunkFile(k, who, hint, from) {
  const key = hashSeed(JSON.stringify([TABLES[k], PLAYERS[who], hint, from, CHUNK, VERSION, ...(hint ? [HINT_VERSION] : [])])).toString(16);
  return path.join(CACHE, `t${k}-${who}-${hint || "x"}-${from}-${key}.json`);
}

/** Un gruppo di partite: la definizione e' in TABLES, il seme e' "tavolo:numero". */
function playChunk({ k, who, hint, from, to }) {
  const rows = [];
  for (let s = from; s < to; s++) rows.push(compact(playTable(TABLES[k], who, `${k}:${s}`, hintFor(hint))));
  return rows;
}

let workers = null;
/** Esegue i gruppi su tutti i processori; chiama `done(task, rows)` a ogni gruppo finito. */
function runChunks(tasks, done) {
  if (!tasks.length) return Promise.resolve();
  let next = 0;
  let finished = 0;
  return new Promise((resolve, reject) => {
    const count = Math.min(availableParallelism(), tasks.length);
    workers = Array.from({ length: count }, () => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { worker: true } });
      const feed = () => {
        if (next >= tasks.length) return;
        worker.postMessage(tasks[next++]);
      };
      worker.on("message", ({ task, rows }) => {
        done(task, rows);
        finished++;
        if (finished % 20 === 0 || finished === tasks.length) process.stderr.write(`  ${finished}/${tasks.length} gruppi\r`);
        if (finished === tasks.length) {
          process.stderr.write("\n");
          Promise.all(workers.map((w) => w.terminate())).then(resolve, reject);
        } else feed();
      });
      worker.on("error", reject);
      feed();
      return worker;
    });
  });
}

/** Per ogni partita: punti del motore, punti del maestro, bonus di ogni talismano, guadagno di un Rimborso. */
function reduce(data) {
  const ev = expand(data);
  return { score: ev.score, master: ev.master, b: TALISMANS.map((t) => t.bonus(ev) * (SCALE[t.id] ?? 1)), refund: refundGain(ev) };
}

/**
 * Le partite dei tavoli `tables` giocate da `who` (con i suggerimenti `hint`) per i semi 0..seeds-1.
 * Restituisce un array per tavolo.
 */
export async function load(tables, who, hint, seeds) {
  fs.mkdirSync(CACHE, { recursive: true });
  const tasks = [];
  for (const k of tables) {
    for (let from = 0; from < seeds; from += CHUNK) {
      const task = { k, who, hint, from, to: Math.min(from + CHUNK, seeds) };
      if (!fs.existsSync(chunkFile(k, who, hint, from))) tasks.push(task);
    }
  }
  await runChunks(tasks, (task, rows) => fs.writeFileSync(chunkFile(task.k, task.who, task.hint, task.from), JSON.stringify(rows)));
  const out = {};
  for (const k of tables) {
    out[k] = [];
    for (let from = 0; from < seeds; from += CHUNK) {
      const rows = JSON.parse(fs.readFileSync(chunkFile(k, who, hint, from), "utf8"));
      for (const row of rows) out[k].push(reduce(row));
    }
  }
  return out;
}

/* ----------------------------------------------------------------- resoconti */

const f1 = (x) => x.toFixed(1);
const pct = (x) => `${Math.round(100 * x)}%`;

async function cmdBase(seeds) {
  const who = ["principiante", "medio", "umano", "bravo"];
  console.log("Punti del motore per tavolo, senza talismani: media ± deviazione [10% / mediana / 90%]");
  const all = {};
  for (const w of who) all[w] = await load(TABLES.map((_, k) => k), w, "", seeds);
  TABLES.forEach((t, k) => {
    const prese = t.schedule.reduce((a, [c]) => a + c, 0);
    console.log(`\n${String(k + 1)}. ${t.id} (${t.schedule.length} round, ${prese} prese, ${t.opponents.length + 1} giocatori)`);
    for (const w of who) {
      const xs = all[w][k].map((r) => r.score);
      const line = `   ${w.padEnd(12)} ${f1(mean(xs)).padStart(5)} ± ${f1(sd(xs)).padStart(4)}  [${[0.1, 0.5, 0.9].map((q) => f1(quantile(xs, q)).padStart(5)).join(" / ")}]`;
      if (t.duel) {
        const wins = all[w][k].filter((r) => r.score > r.master).length / seeds;
        const ties = all[w][k].filter((r) => r.score === r.master).length / seeds;
        console.log(`${line}   batte il maestro ${pct(wins)} (pari ${pct(ties)}), maestro ${f1(mean(all[w][k].map((r) => r.master)))}`);
      } else console.log(line);
    }
  });
}

/** I punti di riferimento dei tavoli (o dei formati di CLIMB_TABLES) per un solo giocatore. */
async function cmdPar(seeds, who) {
  const data = await load(TABLES.map((_, k) => k), who, "", seeds);
  TABLES.forEach((t, k) => {
    const xs = data[k].map((r) => r.score);
    const prese = t.schedule.reduce((a, [c]) => a + Number(c), 0);
    const kinds = t.schedule.map(([c, kind]) => `${c}${{ normal: "", no_trump: "X", blind: "B", misere: "M" }[kind]}`).join(",");
    const mods = t.modifiers ? " " + t.modifiers.map((m) => (m ? m.slice(0, 3) : "-")).join("") : "";
    console.log(`${String(k + 1).padStart(2)} ${(t.id || "").padEnd(12)} [${kinds}]${mods}`.padEnd(48) + `${String(prese).padStart(2)} prese  ${f1(mean(xs)).padStart(5)} ± ${f1(sd(xs)).padStart(4)}  [${[0.1, 0.5, 0.9].map((q) => f1(quantile(xs, q)).padStart(5)).join(" / ")}]`);
  });
}

async function cmdValori(seeds) {
  const w = "umano";
  const ks = TABLES.map((_, k) => k);
  const base = await load(ks, w, "", seeds);
  const last = TABLES.length - 1;
  console.log(`Punti in piu' a tavolo che dà ogni talismano a '${w}' (media su ${seeds} partite), tavoli 1-${last}; l'ultima colonna e' il duello`);
  console.log(`${"".padEnd(14)}${ks.map((k) => String(k + 1).padStart(6)).join("")}   media 1-${last}`);
  const rows = TALISMANS.filter((t) => t.pool !== false);
  rows.forEach((t) => {
    const i = TALISMANS.indexOf(t);
    const per = ks.map((k) => mean(base[k].map((r) => r.b[i])));
    console.log(`${t.id.padEnd(14)}${per.map((x) => f1(x).padStart(6)).join("")}   ${f1(mean(per.slice(0, last))).padStart(6)}`);
  });
  console.log(`${"rimborso".padEnd(14)}${ks.map((k) => f1(mean(base[k].map((r) => r.refund))).padStart(6)).join("")}   (guadagno del miglior quasi-centro, se serve)`);
  console.log("\nScartati (pagano troppo di rado):");
  TALISMANS.filter((t) => t.pool === false).forEach((t) => {
    const i = TALISMANS.indexOf(t);
    const per = ks.map((k) => mean(base[k].map((r) => r.b[i])));
    console.log(`${t.id.padEnd(14)}${per.map((x) => f1(x).padStart(6)).join("")}   ${f1(mean(per.slice(0, last))).padStart(6)}`);
  });
  console.log("\nChi li gioca di proposito (suggerimento): bonus + variazione dei punti del motore = guadagno netto a tavolo, media sui tavoli 1-" + last);
  for (const t of rows.filter((x) => x.hint)) {
    const i = TALISMANS.indexOf(t);
    const adapted = await load(ks, w, t.hint, seeds);
    const bonus = mean(ks.slice(0, last).map((k) => mean(adapted[k].map((r) => r.b[i]))));
    const engine = mean(ks.slice(0, last).map((k) => mean(adapted[k].map((r) => r.score)) - mean(base[k].map((r) => r.score))));
    const passive = mean(ks.slice(0, last).map((k) => mean(base[k].map((r) => r.b[i]))));
    console.log(`${t.id.padEnd(14)} passivo ${f1(passive).padStart(5)}   di proposito: bonus ${f1(bonus).padStart(5)}  motore ${(engine >= 0 ? "+" : "") + f1(engine)}  netto ${f1(bonus + engine).padStart(5)}`);
  }
}

/* -------------------------------------------------------------------- la salita */

const TABLE_COUNT = TABLES.length;
const KS = TABLES.map((_, k) => k);
const MAX_TALISMANS = 5;
const MAX_ACTIONS = 2;
const IDX = Object.fromEntries(TALISMANS.map((t, i) => [t.id, i]));
const POOL = TALISMANS.filter((t) => t.pool !== false).map((t) => t.id);
const without = (xs, x) => xs.filter((_, i) => i !== xs.indexOf(x));
/** Le combinazioni delle lettere dei suggerimenti dei talismani del pool: oggi solo "z" (Zero d'oro). */
const HINT_LETTERS = [...new Set(POOL.map((id) => TALISMANS[IDX[id]].hint).filter(Boolean))].sort();
const HINT_SETS = ["", ...HINT_LETTERS.flatMap((_, i) => [...combos(HINT_LETTERS, i + 1)].map((c) => c.join("")))];

/** Le lettere dei suggerimenti dei talismani posseduti: come gioca chi li ha, se se ne accorge. */
function hintKeyOf(owned) {
  const letters = new Set(owned.map((id) => TALISMANS[IDX[id]].hint).filter(Boolean));
  return [...letters].sort().join("");
}

/**
 * I tre premi di dopo il tavolo k: dipendono dal seme e da cosa hai gia', non da come hai giocato.
 * Le carte azione prendono il posto di un talismano a caso: i talismani offerti sono gli stessi
 * qualunque carta azione ci sia, cosi' le prove si confrontano a parita' di offerte.
 */
function offersFor(seed, k, owned, actions, cfg) {
  const random = seededRandom(hashSeed(`offerte:${seed}:${k}`));
  const pool = [...POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const slots = seededRandom(hashSeed(`azioni:${seed}:${k}`));
  const p = cfg.actions.length / (POOL.length + cfg.actions.length);
  const used = new Set();
  return pool
    .filter((id) => !owned.includes(id))
    .slice(0, 3)
    .map((id) => {
      const roll = slots();
      const action = cfg.actions[Math.floor(slots() * Math.max(1, cfg.actions.length))];
      if (!action || roll >= p || used.has(action) || actions.includes(action) || actions.length + used.size >= MAX_ACTIONS) return id;
      used.add(action);
      return action;
    });
}

/** Quanto rende un talismano nei tavoli che restano, in punti: `per[t][k]` e' la media a tavolo senza cambiare gioco. */
function remainingValue(per, id, from) {
  const i = IDX[id];
  let sum = 0;
  for (let k = from; k < TABLE_COUNT; k++) sum += per[i][k];
  return sum;
}

/** Sceglie uno dei premi offerti. Restituisce { talisman, replace } o { action } o null. */
function choose(policy, offers, owned, actions, k, cfg, random) {
  if (policy === "nessuno" || !offers.length) return null;
  if (policy === "caso") {
    const id = offers[Math.floor(random() * offers.length)];
    if (cfg.actions.includes(id)) return { action: id };
    if (owned.length < MAX_TALISMANS) return { talisman: id };
    return { talisman: id, replace: owned[Math.floor(random() * owned.length)] };
  }
  // avido: il valore piu' alto fra i premi, contando solo i tavoli che restano
  let best = null;
  const consider = (candidate) => {
    if (!best || candidate.value > best.value) best = candidate;
  };
  for (const id of offers) {
    if (cfg.actions.includes(id)) {
      consider({ action: id, value: cfg.actionValue[id] });
      continue;
    }
    const value = remainingValue(cfg.per, id, k + 1);
    if (owned.length < MAX_TALISMANS) consider({ talisman: id, value });
    else {
      const worst = owned.reduce((a, b) => (remainingValue(cfg.per, b, k + 1) < remainingValue(cfg.per, a, k + 1) ? b : a));
      const gain = value - remainingValue(cfg.per, worst, k + 1);
      if (gain > 0) consider({ talisman: id, replace: worst, value: gain });
    }
  }
  return best;
}

/** Quanto da' un Rimborso: i punti del miglior quasi-centro (con tetto, se --rcap) o un tanto fisso (--rflat). */
const refundOf = (game, cfg) => (cfg.rflat > 0 ? cfg.rflat : Math.min(game.refund, cfg.rcap > 0 ? cfg.rcap : Infinity));

/**
 * Una salita col seme `seed`. `cfg.data[hint][k][seed]` sono le partite gia' giocate.
 * Restituisce { win, reached (tavoli superati), lives, trace: [{ k, attempt, points, need, pass, refunded }] }.
 */
export function climbOnce(seed, cfg) {
  const pickRandom = seededRandom(hashSeed(`scelta:${seed}`));
  let owned = [...(cfg.fixed || [])];
  let actions = [...(cfg.startActions || [])];
  let lives = cfg.lives;
  let cleared = 0;
  const trace = [];

  const playOne = (k, at, attempt) => {
    const duel = !!TABLES[k].duel;
    const game = cfg.data[cfg.adapt ? hintKeyOf(owned) : ""][k][at];
    let points = game.score;
    for (const id of owned) points += game.b[IDX[id]];
    // Jolly: la carta piu' debole del primo round e' un Jolly (misurato a parte: qui si somma la differenza)
    if (!duel && cfg.jolly && actions.includes("jolly")) {
      points += cfg.jolly[k][at].score - cfg.data[""][k][at].score;
      actions = without(actions, "jolly");
    }
    const need = duel ? game.master + 1 + cfg.edge : cfg.thresholds[k];
    let pass = points >= need;
    let refunded = false;
    if (!pass && actions.includes("rimborso") && points + refundOf(game, cfg) >= need) {
      pass = true;
      refunded = true;
      actions = without(actions, "rimborso");
    }
    const row = { k, attempt, points, need, pass, refunded };
    trace.push(row);
    return row;
  };

  for (let k = 0; k < TABLE_COUNT; k++) {
    const duel = !!TABLES[k].duel;
    let row = playOne(k, seed, 0);
    if (row.pass) cleared++;
    else if (cfg.immortal && !duel) {
      // solo per misurare: si va avanti come se non si perdesse una vita
    } else {
      lives--;
      if (duel && cfg.retry) {
        // la rivincita: un'altra partita col maestro, finche' restano vite
        for (let attempt = 1; lives > 0; attempt++) {
          row = playOne(k, (seed * 7919 + attempt * 104729) % cfg.seeds, attempt);
          if (row.pass) {
            cleared++;
            break;
          }
          lives--;
        }
      }
      if (lives === 0) return { win: false, reached: cleared, lives, trace };
    }
    if (duel) return { win: row.pass, reached: cleared, lives, trace };
    const picked = choose(cfg.policy, offersFor(seed, k, owned, actions, cfg), owned, actions, k, cfg, pickRandom);
    if (picked) {
      if (picked.action) actions = [...actions, picked.action];
      else owned = [...owned.filter((id) => id !== picked.replace), picked.talisman];
    }
  }
  return { win: false, reached: cleared, lives, trace };
}

/** Le soglie dei tavoli 1-8: media piu' z deviazioni standard dei punti di 'umano' senza talismani. */
function thresholdsFrom(base, z0, dz) {
  return TABLES.map((t, k) => {
    if (t.duel) return null;
    const xs = base[k].map((r) => r.score);
    return Math.round(mean(xs) + (z0 + dz * k) * sd(xs));
  });
}

/** Le soglie si fissano sempre su 'umano': chi gioca meglio o peggio le trova uguali. */
export async function reference(seeds, o) {
  if (o.soglie) return [...o.soglie, null]; // --soglie 15,20,25,...: le otto soglie dei tavoli, il duello non ne ha
  return thresholdsFrom(await load(KS, "umano", "", seeds), o.z0, o.dz);
}

/** Le partite di `who`: senza suggerimenti, o con tutte le combinazioni (adapt), e con il Jolly se serve. */
export async function bundleFor(who, seeds, adapt, o) {
  const data = {};
  for (const h of adapt ? HINT_SETS : [""]) data[h] = await load(KS, who, h, seeds);
  const per = TALISMANS.map((_, i) => KS.map((k) => mean(data[""][k].map((r) => r.b[i]))));
  if (adapt) {
    // chi gioca apposta per un talismano lo vale per quello che rende cosi', meno quello che perde nel motore
    TALISMANS.forEach((t, i) => {
      if (!t.hint || !data[t.hint]) return;
      KS.forEach((k) => {
        const engine = mean(data[t.hint][k].map((r) => r.score)) - mean(data[""][k].map((r) => r.score));
        per[i][k] = mean(data[t.hint][k].map((r) => r.b[i])) + engine;
      });
    });
  }
  const jolly = o.actions.includes("jolly") ? await load(KS, who, "j", seeds) : null;
  return { data, per, jolly };
}

export function cfgOf(o, seeds, thresholds, bundle, policy, adapt, extra = {}) {
  return {
    seeds, thresholds, ...bundle, policy, adapt,
    lives: o.lives, edge: o.edge, retry: o.retry, actions: o.actions, rflat: o.rflat, rcap: o.rcap,
    actionValue: { rimborso: o.vr, jolly: o.vj },
    ...extra,
  };
}

export function runMany(seeds, cfg) {
  const out = {
    wins: 0, reached: [], won: new Uint8Array(seeds),
    passFirst: new Array(TABLE_COUNT).fill(0), played: new Array(TABLE_COUNT).fill(0),
    duelReached: 0, duelWon: 0,
  };
  for (let seed = 0; seed < seeds; seed++) {
    const r = climbOnce(seed, cfg);
    if (r.win) {
      out.wins++;
      out.won[seed] = 1;
    }
    out.reached.push(r.reached);
    for (const t of r.trace) {
      if (t.attempt !== 0) continue;
      out.played[t.k]++;
      if (t.pass) out.passFirst[t.k]++;
    }
    if (r.trace.some((t) => TABLES[t.k].duel)) {
      out.duelReached++;
      if (r.win) out.duelWon++;
    }
  }
  return out;
}

const rate = (res, seeds) => pct(res.wins / seeds).padStart(4);

async function cmdSalita(seeds, o) {
  const thresholds = await reference(seeds, o);
  const bundle = await bundleFor(o.who, seeds, o.adapt, o);
  const res = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, o.picks, o.adapt));
  console.log(`giocatore ${o.who}, premi '${o.picks}', gioco adattato ${o.adapt ? "si'" : "no"}, vite ${o.lives}, soglie z0 ${o.z0} dz ${o.dz}, maestro +${o.edge}${o.retry ? ", con rivincita" : ""}, carte azione: ${o.actions.join(",") || "nessuna"}`);
  console.log(`soglie tavoli 1-${TABLE_COUNT - 1}: ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")}`);
  console.log(`VITTORIA ${pct(res.wins / seeds)}   tavoli superati in media ${f1(mean(res.reached))} su ${TABLE_COUNT}`);
  console.log("passa il tavolo al primo colpo: " + res.passFirst.map((n, k) => `${k + 1}:${pct(res.played[k] ? n / res.played[k] : 0)}`).join(" "));
  console.log(`arriva al duello ${pct(res.duelReached / seeds)}, lo vince ${pct(res.duelReached ? res.duelWon / res.duelReached : 0)} di quelli che ci arrivano`);
}

async function cmdTaratura(seeds, o) {
  const base = await load(KS, "umano", "", seeds);
  const bundle = await bundleFor(o.who, seeds, o.adapt, o);
  console.log(`taratura: ${o.who}, premi '${o.picks}', gioco adattato ${o.adapt ? "si'" : "no"}, vite ${o.lives}, z0 ${o.z0}, maestro +${o.edge}${o.retry ? ", con rivincita" : ""}, carte azione: ${o.actions.join(",") || "nessuna"}`);
  for (let dz = 0; dz <= 0.5001; dz += 0.05) {
    const thresholds = thresholdsFrom(base, o.z0, dz);
    const res = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, o.picks, o.adapt));
    console.log(`dz ${dz.toFixed(2)}  soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ").padEnd(32)} vittoria ${rate(res, seeds)}  tavoli ${f1(mean(res.reached))}  duello ${pct(res.duelReached ? res.duelWon / res.duelReached : 0)} su ${pct(res.duelReached / seeds)}`);
  }
}

const PLAYER_ORDER = ["principiante", "medio", "umano30", "umano20", "umano", "bravo"];

async function cmdLivelli(seeds, o) {
  const thresholds = await reference(seeds, o);
  console.log(`soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")} (fissate su 'umano', senza talismani); vite ${o.lives}; maestro +${o.edge}; carte azione: ${o.actions.join(",") || "nessuna"}`);
  console.log("vittoria % (tavoli superati in media su " + TABLE_COUNT + ")\n");
  console.log(`${"".padEnd(14)}${"senza premi".padEnd(16)}${"premi a caso".padEnd(16)}${"premi scelti".padEnd(16)}scelti + gioco adattato`);
  for (const who of PLAYER_ORDER) {
    const adaptable = ["umano20", "umano", "bravo"].includes(who);
    const bundle = await bundleFor(who, seeds, adaptable, o);
    const cell = (policy, adapt) => {
      const r = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, policy, adapt));
      return `${rate(r, seeds)} (${f1(mean(r.reached))})`.padEnd(16);
    };
    console.log(`${who.padEnd(14)}${cell("nessuno", false)}${cell("caso", false)}${cell("avido", false)}${adaptable ? cell("avido", true).trim() : "-"}`);
  }
}

/** A parita' di carte (stesso seme: stesse mani, stesse offerte), quanto pesa la bravura e quanto la fortuna. */
async function cmdFortuna(seeds, o) {
  const thresholds = await reference(seeds, o);
  const who = ["principiante", "umano30", "umano20", "umano", "bravo"];
  const runs = {};
  for (const w of who) runs[w] = runMany(seeds, cfgOf(o, seeds, thresholds, await bundleFor(w, seeds, false, o), "avido", false));
  console.log(`premi scelti, gioco non adattato; soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")}\n`);
  console.log("LA FORTUNA: la stessa persona su salite diverse (semi diversi). Tavoli superati, percentuale di salite:");
  console.log(`${"".padEnd(14)}${[...Array(TABLE_COUNT + 1).keys()].map((n) => String(n).padStart(4)).join("")}   vince`);
  for (const w of who) {
    const hist = new Array(TABLE_COUNT + 1).fill(0);
    runs[w].reached.forEach((n) => hist[n]++);
    console.log(`${w.padEnd(14)}${hist.map((n) => String(Math.round((100 * n) / seeds)).padStart(4)).join("")}   ${rate(runs[w], seeds)}`);
  }
  console.log("\nLA BRAVURA: due persone di livello diverso sulla STESSA salita (stesse carte):");
  console.log(`${"piu' bravo".padEnd(12)}${"meno bravo".padEnd(14)}${"il piu' bravo va avanti".padEnd(26)}${"pari".padEnd(8)}${"il meno bravo va avanti".padEnd(26)}se ne vince uno solo, vince il piu' bravo`);
  const pairs = [["umano", "umano20"], ["umano20", "umano30"], ["bravo", "umano"], ["umano", "umano30"], ["bravo", "umano30"], ["umano", "principiante"]];
  for (const [a, b] of pairs) {
    let ahead = 0, tie = 0, behind = 0, onlyA = 0, onlyB = 0;
    for (let s = 0; s < seeds; s++) {
      const d = runs[a].reached[s] - runs[b].reached[s];
      if (d > 0) ahead++; else if (d < 0) behind++; else tie++;
      if (runs[a].won[s] && !runs[b].won[s]) onlyA++;
      if (!runs[a].won[s] && runs[b].won[s]) onlyB++;
    }
    console.log(`${a.padEnd(12)}${b.padEnd(14)}${pct(ahead / seeds).padEnd(26)}${pct(tie / seeds).padEnd(8)}${pct(behind / seeds).padEnd(26)}${onlyA + onlyB ? pct(onlyA / (onlyA + onlyB)) : "-"}  (${onlyA} contro ${onlyB})`);
  }
}

function* combos(xs, k, from = 0, chosen = []) {
  if (chosen.length === k) {
    yield [...chosen];
    return;
  }
  for (let i = from; i < xs.length; i++) {
    chosen.push(xs[i]);
    yield* combos(xs, k, i + 1, chosen);
    chosen.pop();
  }
}

/** Tutte le combinazioni di 5 talismani, ciascuna presa dal primo tavolo: chi domina, chi e' morto, quali coppie si esaltano. */
async function cmdCostruzioni(seeds, o) {
  const thresholds = await reference(seeds, o);
  const bundle = await bundleFor(o.who, seeds, o.adapt, { ...o, actions: [] });
  const builds = [...combos(POOL, MAX_TALISMANS)];
  const rows = builds.map((build) => {
    const r = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, "nessuno", o.adapt, { fixed: build, actions: [] }));
    return { build, win: r.wins / seeds, reached: mean(r.reached) };
  });
  rows.sort((a, b) => b.win - a.win);
  const wins = rows.map((r) => r.win);
  console.log(`${builds.length} combinazioni di ${MAX_TALISMANS} su ${POOL.length}, tenute dal primo tavolo, gioco ${o.adapt ? "adattato" : "non adattato"} (${o.who}); soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")}`);
  console.log(`vittoria: minimo ${pct(wins[wins.length - 1])}, 10% ${pct(quantile(wins, 0.1))}, mediana ${pct(quantile(wins, 0.5))}, 90% ${pct(quantile(wins, 0.9))}, massimo ${pct(wins[0])}`);
  console.log("\nle 8 migliori:");
  rows.slice(0, 8).forEach((r) => console.log(`  ${pct(r.win).padStart(4)}  ${r.build.join(" ")}`));
  console.log("le 4 peggiori:");
  rows.slice(-4).forEach((r) => console.log(`  ${pct(r.win).padStart(4)}  ${r.build.join(" ")}`));

  const top = rows.slice(0, Math.ceil(rows.length * 0.1));
  const bottom = rows.slice(-Math.ceil(rows.length * 0.1));
  console.log("\nper talismano: vittoria media con / senza, e presenza nel 10% migliore / nel 10% peggiore");
  const meanWin = (list) => (list.length ? mean(list.map((r) => r.win)) : 0);
  const effect = {};
  for (const id of POOL) {
    const withId = rows.filter((r) => r.build.includes(id));
    const lacking = rows.filter((r) => !r.build.includes(id));
    effect[id] = meanWin(withId) - meanWin(lacking);
    const inTop = top.filter((r) => r.build.includes(id)).length / top.length;
    const inBottom = bottom.filter((r) => r.build.includes(id)).length / bottom.length;
    console.log(`  ${id.padEnd(12)} ${pct(meanWin(withId)).padStart(4)} / ${pct(meanWin(lacking)).padStart(4)}   (${(effect[id] >= 0 ? "+" : "") + (100 * effect[id]).toFixed(1)} punti)   migliori ${pct(inTop).padStart(4)}   peggiori ${pct(inBottom).padStart(4)}`);
  }
  // le coppie che si esaltano: quanto la coppia vale piu' (o meno) della somma dei due da soli
  const pairs = [];
  for (let i = 0; i < POOL.length; i++) {
    for (let j = i + 1; j < POOL.length; j++) {
      const a = POOL[i], b = POOL[j];
      const m = (ha, hb) => meanWin(rows.filter((r) => r.build.includes(a) === ha && r.build.includes(b) === hb));
      pairs.push({ a, b, extra: m(true, true) - m(true, false) - m(false, true) + m(false, false) });
    }
  }
  pairs.sort((x, y) => y.extra - x.extra);
  const fmt = (p) => `${p.a}+${p.b} ${(p.extra >= 0 ? "+" : "") + (100 * p.extra).toFixed(1)}`;
  console.log(`\ncoppie che si esaltano (punti di vittoria in piu' della somma dei due): ${pairs.slice(0, 4).map(fmt).join("; ")}`);
  console.log(`coppie che si pestano i piedi: ${pairs.slice(-4).map(fmt).join("; ")}`);
}

/** Il valore di vittoria che ogni talismano aggiunge alle combinazioni che lo hanno, rispetto a quelle che non lo hanno. */
function marginals(seeds, o, thresholds, bundle) {
  const builds = [...combos(POOL, MAX_TALISMANS)];
  const rows = builds.map((build) => {
    const r = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, "nessuno", o.adapt, { fixed: build, actions: [] }));
    return { build, win: r.wins / seeds };
  });
  const meanWin = (list) => (list.length ? mean(list.map((r) => r.win)) : 0);
  const effect = {};
  for (const id of POOL) effect[id] = meanWin(rows.filter((r) => r.build.includes(id))) - meanWin(rows.filter((r) => !r.build.includes(id)));
  return { effect, rows, mean: meanWin(rows) };
}

/** Regola i moltiplicatori dei talismani finche' nessuno e' meglio o peggio degli altri (nelle combinazioni da 5). */
async function cmdEquilibra(seeds, o) {
  const thresholds = await reference(seeds, o);
  for (let round = 0; round < o.rounds; round++) {
    // i bonus si ricalcolano a ogni giro, con i moltiplicatori di quel giro
    const bundle = await bundleFor(o.who, seeds, o.adapt, { ...o, actions: [] });
    const { effect, rows, mean: avg } = marginals(seeds, o, thresholds, bundle);
    const worst = Math.max(...POOL.map((id) => Math.abs(effect[id])));
    console.log(`giro ${round}: vittoria media ${pct(avg)}, scarto massimo ${(100 * worst).toFixed(1)} punti; ` + POOL.map((id) => `${id} ${(100 * effect[id] >= 0 ? "+" : "") + (100 * effect[id]).toFixed(1)}`).join(", "));
    for (const id of POOL) SCALE[id] = (SCALE[id] ?? 1) * (1 - 2.2 * effect[id]);
    void rows;
  }
  console.log("\nmoltiplicatori: " + POOL.map((id) => `${id} ${SCALE[id].toFixed(2)}`).join(", "));
}

/** Quanto vale ogni premio in probabilita' di vittoria: da 0 a 5 talismani presi a caso, e il Rimborso al posto di un talismano. */
async function cmdPremi(seeds, o) {
  const thresholds = await reference(seeds, o);
  const bundle = await bundleFor(o.who, seeds, o.adapt, { ...o, actions: ["rimborso"] });
  const random = seededRandom(hashSeed("premi"));
  const subset = (n) => {
    const pool = [...POOL];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, n);
  };
  const SAMPLES = 120;
  const builds = [0, 1, 2, 3, 4, 5].map((n) => Array.from({ length: n ? SAMPLES : 1 }, () => subset(n)));
  const win = (build, extra = {}) => runMany(seeds, cfgOf(o, seeds, thresholds, bundle, "nessuno", o.adapt, { fixed: build, actions: ["rimborso"], ...extra })).wins / seeds;
  console.log(`${o.who}, gioco adattato ${o.adapt ? "si'" : "no"}; soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")}; vite ${o.lives}; maestro +${o.edge}`);
  console.log("talismani tenuti dal primo tavolo (combinazioni a caso), vittoria media:");
  const base = builds.map((list) => mean(list.map((b) => win(b))));
  base.forEach((w, n) => console.log(`  ${n} talismani: ${pct(w)}${n ? `   (${n > 1 ? "+" : ""}${(100 * (w - base[n - 1])).toFixed(1)} punti rispetto a ${n - 1})` : ""}`));
  console.log("\nUn Rimborso tenuto dal primo tavolo, in piu' ai talismani (si usa quando serve):");
  for (const [label, extra] of [["i punti del miglior quasi-centro (oggi)", {}], ["al massimo 10 punti", { rcap: 10 }], ["al massimo 6 punti", { rcap: 6 }], ["10 punti fissi", { rflat: 10 }], ["6 punti fissi", { rflat: 6 }]]) {
    const cells = [2, 3, 4].map((n) => {
      const w = mean(builds[n].map((b) => win(b, { startActions: ["rimborso"], ...extra })));
      return `con ${n} talismani ${pct(w)} (+${(100 * (w - base[n])).toFixed(1)})`;
    });
    console.log(`  ${label.padEnd(40)} ${cells.join("   ")}`);
  }
}

/**
 * Soglie dalla probabilita' di passare: al tavolo k, la soglia e' il punteggio che il giocatore di riferimento
 * (--who, coi premi e il gioco di --picks / --adapt) supera con probabilita' p(k), che scende da --p0 a --p1.
 * Si ripete quattro volte, perche' i punti dipendono da cosa ha in mano e questo non dipende dalle soglie.
 */
async function cmdCalibra(seeds, o) {
  const bundle = await bundleFor(o.who, seeds, o.adapt, o);
  const last = TABLE_COUNT - 1;
  const target = (k) => o.p0 + ((o.p1 - o.p0) * k) / (last - 1);
  const thresholds = (await reference(seeds, o)).map((x) => x);
  for (let it = 0; it < 4; it++) {
    const pts = Array.from({ length: last }, () => []);
    for (let seed = 0; seed < seeds; seed++) {
      const r = climbOnce(seed, cfgOf(o, seeds, thresholds, bundle, o.picks, o.adapt, { immortal: true }));
      for (const t of r.trace) if (t.attempt === 0 && t.k < last) pts[t.k].push(t.points);
    }
    for (let k = 0; k < last; k++) thresholds[k] = Math.round(quantile(pts[k], 1 - target(k)));
  }
  const res = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, o.picks, o.adapt));
  console.log(`probabilita' di passare dal ${pct(o.p0)} al ${pct(o.p1)}; giocatore ${o.who}, premi '${o.picks}', gioco adattato ${o.adapt ? "si'" : "no"}, vite ${o.lives}, maestro +${o.edge}${o.retry ? ", con rivincita" : ""}, azioni: ${o.actions.join(",") || "nessuna"}`);
  console.log(`soglie ${thresholds.slice(0, last).join(" ")}`);
  console.log(`VITTORIA ${pct(res.wins / seeds)}   tavoli superati in media ${f1(mean(res.reached))}`);
  console.log("passa il tavolo al primo colpo: " + res.passFirst.map((n, k) => `${k + 1}:${pct(res.played[k] ? n / res.played[k] : 0)}`).join(" "));
  console.log(`arriva al duello ${pct(res.duelReached / seeds)}, lo vince ${pct(res.duelReached ? res.duelWon / res.duelReached : 0)} di quelli che ci arrivano`);
}

async function cmdAzioni(seeds, o) {
  const thresholds = await reference(seeds, o);
  const bundle = await bundleFor(o.who, seeds, o.adapt, { ...o, actions: ["rimborso", "jolly"] });
  const run = (actions, vr, vj) => runMany(seeds, cfgOf(o, seeds, thresholds, bundle, o.picks, o.adapt, { actions, actionValue: { rimborso: vr, jolly: vj } }));
  console.log(`${o.who}, premi '${o.picks}', gioco adattato ${o.adapt ? "si'" : "no"}; soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")}; maestro +${o.edge}`);
  console.log(`senza carte azione:            vittoria ${rate(run([], 0, 0), seeds)}`);
  for (const vr of [0, 10, 20, 30, 45]) console.log(`Rimborso (vale ${String(vr).padStart(2)} per chi sceglie): vittoria ${rate(run(["rimborso"], vr, 0), seeds)}`);
  for (const vj of [0, 5, 10, 20, 30]) console.log(`Jolly    (vale ${String(vj).padStart(2)} per chi sceglie): vittoria ${rate(run(["jolly"], 0, vj), seeds)}`);
  console.log(`Rimborso e Jolly (20 e 10):     vittoria ${rate(run(["rimborso", "jolly"], 20, 10), seeds)}`);
}

async function cmdFinale(seeds, o) {
  const thresholds = await reference(seeds, o);
  const bundle = await bundleFor(o.who, seeds, o.adapt, o);
  console.log(`${o.who}, premi '${o.picks}', gioco adattato ${o.adapt ? "si'" : "no"}; soglie ${thresholds.slice(0, TABLE_COUNT - 1).join(" ")}; carte azione: ${o.actions.join(",") || "nessuna"}`);
  console.log("vantaggio del maestro | rivincita | vittoria | arriva al duello | lo vince (di chi ci arriva)");
  for (const retry of [false, true]) {
    for (const edge of [0, 4, 8, 12, 16, 20]) {
      const r = runMany(seeds, cfgOf(o, seeds, thresholds, bundle, o.picks, o.adapt, { edge, retry }));
      console.log(`  +${String(edge).padEnd(3)} ${(retry ? "con rivincita" : "una volta sola").padEnd(16)} ${rate(r, seeds)}   ${pct(r.duelReached / seeds).padStart(4)}   ${pct(r.duelReached ? r.duelWon / r.duelReached : 0).padStart(4)}`);
    }
  }
}

/* -------------------------------------------------------------------- comando */

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const seeds = parseInt(opt("seeds", "2000"), 10);
  const actions = opt("azioni", "rimborso");
  const options = {
    who: opt("who", "umano"),
    picks: opt("picks", "avido"),
    z0: parseFloat(opt("z0", "-1")),
    dz: parseFloat(opt("dz", "0.25")),
    lives: parseInt(opt("lives", "3"), 10),
    adapt: opt("adapt", "0") === "1",
    edge: parseInt(opt("edge", "0"), 10),
    retry: opt("retry", "0") === "1",
    actions: actions === "nessuna" ? [] : actions.split(","),
    rflat: parseFloat(opt("rflat", "0")),
    rcap: parseFloat(opt("rcap", "0")),
    soglie: opt("soglie", "") ? opt("soglie", "").split(",").map(Number) : null,
    rounds: parseInt(opt("giri", "6"), 10),
    p0: parseFloat(opt("p0", "0.93")),
    p1: parseFloat(opt("p1", "0.45")),
    vr: parseFloat(opt("vr", "20")),
    vj: parseFloat(opt("vj", "10")),
  };
  const commands = {
    base: () => cmdBase(seeds),
    par: () => cmdPar(seeds, options.who),
    valori: () => cmdValori(seeds),
    salita: () => cmdSalita(seeds, options),
    taratura: () => cmdTaratura(seeds, options),
    livelli: () => cmdLivelli(seeds, options),
    fortuna: () => cmdFortuna(seeds, options),
    costruzioni: () => cmdCostruzioni(seeds, options),
    azioni: () => cmdAzioni(seeds, options),
    premi: () => cmdPremi(seeds, options),
    equilibra: () => cmdEquilibra(seeds, options),
    calibra: () => cmdCalibra(seeds, options),
    finale: () => cmdFinale(seeds, options),
  };
  const run = commands[args[0]];
  if (!run) {
    console.error("comandi: " + Object.keys(commands).join(", "));
    process.exit(2);
  }
  await run();
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
} else if (workerData && workerData.worker) {
  parentPort.on("message", (task) => parentPort.postMessage({ task, rows: playChunk(task) }));
}
