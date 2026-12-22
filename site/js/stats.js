/*
 * Statistiche e traguardi, tutto sul telefono (trans.stats). Niente rete.
 *
 * Si conta da quello che il telefono vede al tavolo: un round quando arriva il
 * suo risultato, una partita quando finisce. Ogni round e ogni partita contano
 * una volta sola, anche se la pagina si ricarica o si rientra al tavolo: la
 * partita in corso resta in `open` (tavolo, giocatori, ultimo round contato).
 *
 * Le partite giocate e vinte si contano per modalita' (bot, amici, speciale);
 * i round in ogni partita, anche in campagna e nella sfida del giorno. Campagna
 * e sfida hanno gia' i loro progressi: i traguardi li leggono da li'. Le salite
 * finite si contano qui: trans.climb tiene solo quella in corso.
 */

import { CHAPTERS, MISSIONS, missionStars, missionsDone } from "./campaign.js";
import { DUEL, LIVES, tablesCleared } from "./climb.js";
import { monthStatus } from "./daily.js";

export const VERSION = 1;
export const MODES = ["bots", "friends", "special"];
const ALL_MODES = new Set([...MODES, "campaign", "daily"]);

const count = (x) => (Number.isInteger(x) && x > 0 ? x : 0);

export function emptyStats() {
  return {
    v: VERSION,
    games: Object.fromEntries(MODES.map((m) => [m, { played: 0, won: 0 }])),
    rounds: 0,      // round con la dichiarazione
    hits: 0,        // dichiarazioni centrate
    zeros: 0,       // zeri centrati
    misere: 0,      // round A PERDERE
    clean: 0,       // round A PERDERE senza prese
    streak: 0,      // dichiarazioni centrate di fila, adesso
    bestStreak: 0,
    bestScore: null,
    bestBid: 0,     // la dichiarazione piu' alta centrata
    perfect: 0,     // partite con tutte le dichiarazioni centrate
    // La Scalata: salite finite e vinte, piu' tavoli superati in una, piu' vite rimaste vincendo.
    climb: { played: 0, won: 0, best: 0, lives: 0 },
    flags: { blindZero: false, sweep: false, win7: false, masters: false },
    unlocked: {},   // id del traguardo -> giorno in cui e' arrivato
    open: null,     // la partita in corso
  };
}

/** Legge lo stato salvato senza fidarsi: quello che non torna si scarta. */
export function parseStats(raw) {
  let data = raw;
  try {
    if (typeof raw === "string") data = JSON.parse(raw);
  } catch {
    return emptyStats();
  }
  const out = emptyStats();
  if (!data || typeof data !== "object" || data.v !== VERSION) return out;
  for (const mode of MODES) {
    const g = data.games && data.games[mode];
    if (!g || typeof g !== "object") continue;
    const played = count(g.played);
    out.games[mode] = { played, won: Math.min(count(g.won), played) };
  }
  for (const key of ["rounds", "zeros", "misere", "streak", "bestStreak", "bestBid", "perfect"]) out[key] = count(data[key]);
  out.hits = Math.min(count(data.hits), out.rounds);
  const climb = data.climb && typeof data.climb === "object" ? data.climb : {};
  const climbs = count(climb.played);
  out.climb = {
    played: climbs, won: Math.min(count(climb.won), climbs),
    best: Math.min(count(climb.best), DUEL), lives: Math.min(count(climb.lives), LIVES),
  };
  out.clean = Math.min(count(data.clean), out.misere);
  out.bestScore = Number.isInteger(data.bestScore) ? data.bestScore : null;
  if (data.flags && typeof data.flags === "object") {
    for (const key of Object.keys(out.flags)) out.flags[key] = data.flags[key] === true;
  }
  if (data.unlocked && typeof data.unlocked === "object") {
    const known = new Set(ACHIEVEMENTS.map((a) => a.id));
    for (const [id, day] of Object.entries(data.unlocked)) {
      if (known.has(id) && typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)) out.unlocked[id] = day;
    }
  }
  const open = data.open;
  if (open && typeof open === "object" && typeof open.key === "string" && ALL_MODES.has(open.mode)) {
    out.open = {
      key: open.key, mode: open.mode, round: count(open.round), seen: count(open.seen), bids: count(open.bids),
      missed: open.missed === true, done: open.done === true,
    };
  }
  return out;
}

/* ------------------------------------------------------------ i conteggi */

const isWinner = (g, me) => g.players.every((p) => p.score <= me.score);

/**
 * Guarda uno stato del tavolo (il messaggio "state" del server) e aggiunge
 * quello che c'e' di nuovo. `mode`: bots, friends, special, campaign o daily.
 * Restituisce lo stato nuovo (un oggetto nuovo solo se e' cambiato qualcosa).
 */
export function observe(stats, state, mode) {
  const g = state && state.game;
  if (!g || g.you === null || g.you === undefined || !g.players || !g.players[g.you]) return stats;
  const me = g.players[g.you];
  const key = `${state.room || ""}|${g.players.map((p) => p.id).join(",")}`;
  const last = g.last_result ? g.last_result.round : 0;

  let open = stats.open;
  // Un tavolo nuovo, o lo stesso che ricomincia (rivincita): un'altra partita.
  const fresh = !open || open.key !== key || last < open.round || (open.done && g.phase !== "game_over");
  if (fresh) open = { key, mode, round: 0, seen: 0, bids: 0, missed: false, done: false };
  const next = { ...stats, games: { ...stats.games }, flags: { ...stats.flags }, open: { ...open } };
  let changed = fresh;
  // Una partita trovata gia' finita (si rientra in una stanza dopo aver giocato
  // altrove): era gia' contata, o non l'hai vista. Non conta.
  if (fresh && g.phase === "game_over") {
    next.open.round = last;
    next.open.done = true;
    return next;
  }

  // Un round finito che non e' ancora contato.
  if (g.last_result && last > open.round) {
    changed = true;
    next.open.round = last;
    next.open.seen += 1;
    const rows = g.last_result.rows || [];
    const row = rows.find((r) => r.player_id === me.id);
    // Il round appena finito e' ancora quello descritto in g.round solo finche'
    // non parte il successivo: solo allora si sa se era al buio.
    const sameRound = g.round && g.round.number === last;
    if (row && row.bid === null) {
      // Senza dichiarazione: un round A PERDERE.
      next.misere += 1;
      if (row.tricks === 0) next.clean += 1;
      const all = rows.reduce((n, r) => n + (r.tricks || 0), 0);
      if (row.tricks === all) next.flags.sweep = true;
    } else if (row) {
      next.rounds += 1;
      next.open.bids += 1;
      if (row.bid === row.tricks) {
        next.hits += 1;
        next.streak += 1;
        next.bestStreak = Math.max(next.bestStreak, next.streak);
        next.bestBid = Math.max(next.bestBid, row.bid);
        if (row.bid === 0) {
          next.zeros += 1;
          if (sameRound && g.round.blind) next.flags.blindZero = true;
        }
      } else {
        next.streak = 0;
        next.open.missed = true;
      }
    }
  }

  // La partita finita, una volta sola.
  if (g.phase === "game_over" && !open.done) {
    changed = true;
    next.open.done = true;
    next.bestScore = next.bestScore === null ? me.score : Math.max(next.bestScore, me.score);
    const won = isWinner(g, me);
    if (MODES.includes(open.mode)) {
      next.games[open.mode] = {
        played: next.games[open.mode].played + 1,
        won: next.games[open.mode].won + (won ? 1 : 0),
      };
      if (won && g.players.length === 7) next.flags.win7 = true;
      const others = g.players.filter((p) => p !== me);
      if (won && others.length >= 3 && others.every((p) => p.is_bot && ["esperto", "asso"].includes(p.bot_level))) next.flags.masters = true;
    }
    // Tutte le dichiarazioni centrate, e la partita vista dal primo all'ultimo round.
    const total = g.round ? g.round.total : 0;
    if (next.open.bids > 0 && !next.open.missed && next.open.seen === total) next.perfect += 1;
  }
  return changed ? next : stats;
}

/** Una salita finita (`run.end`): si conta, e resta la migliore. */
export function addClimb(stats, run) {
  const { played, won, best, lives } = stats.climb;
  const { win } = run.end;
  return {
    ...stats,
    climb: { played: played + 1, won: won + (win ? 1 : 0), best: Math.max(best, tablesCleared(run)), lives: win ? Math.max(lives, run.lives) : lives },
  };
}

/* ------------------------------------------------------------ i traguardi */

const played = (s) => MODES.reduce((n, m) => n + s.games[m].played, 0);
const won = (s) => MODES.reduce((n, m) => n + s.games[m].won, 0);
const flag = (name) => (s) => (s.flags[name] ? 1 : 0);

function perfectChapter(campaign) {
  if (!campaign) return 0;
  return CHAPTERS.some((c) => MISSIONS.filter((m) => m.chapter === c.id).every((m) => missionStars(campaign, m.id) === 3)) ? 1 : 0;
}

function dailyDone(daily) {
  return daily ? Object.values(daily.days).filter((d) => d.done).length : 0;
}

function dailyBadge(daily) {
  if (!daily) return 0;
  if (Object.keys(daily.earned).length) return 1;
  const months = new Set(Object.keys(daily.days).map((d) => d.slice(0, 7)));
  return [...months].some((m) => monthStatus(daily, m).tier) ? 1 : 0;
}

/**
 * Una ventina di traguardi, in tre gruppi. `value` dice a che punto sei,
 * `goal` quanto serve; `mark` e' il segno nel tondo. Niente serie di giorni:
 * saltare un giorno non deve far perdere niente.
 */
export const ACHIEVEMENTS = [
  { id: "first_game", group: "games", mark: "1", goal: 1, value: played,
    name: ["Prima partita", "First game"], text: ["Finisci una partita.", "Finish a game."] },
  { id: "first_win", group: "games", mark: "♛", goal: 1, value: won,
    name: ["Prima vittoria", "First win"], text: ["Vinci una partita.", "Win a game."] },
  { id: "wins_10", group: "games", mark: "10", goal: 10, value: won,
    name: ["Dieci vittorie", "Ten wins"], text: ["Vinci 10 partite.", "Win 10 games."] },
  { id: "wins_50", group: "games", mark: "50", goal: 50, value: won,
    name: ["Cinquanta vittorie", "Fifty wins"], text: ["Vinci 50 partite.", "Win 50 games."] },
  { id: "games_100", group: "games", mark: "100", goal: 100, value: played,
    name: ["Di casa al circolo", "A club regular"], text: ["Finisci 100 partite.", "Finish 100 games."] },
  { id: "friends_win", group: "games", mark: "♥\uFE0E", goal: 1, value: (s) => s.games.friends.won,
    name: ["Fra amici", "Among friends"], text: ["Vinci una partita con gli amici.", "Win a game with friends."] },
  { id: "special_win", group: "games", mark: "★", goal: 1, value: (s) => s.games.special.won,
    name: ["Carte matte", "Wild cards"], text: ["Vinci una Partita speciale.", "Win a Special game."] },
  { id: "win_7", group: "games", mark: "7", goal: 1, value: flag("win7"),
    name: ["Tavolo pieno", "Full table"], text: ["Vinci una partita a 7 giocatori.", "Win a 7-player game."] },
  { id: "masters", group: "games", mark: "♠\uFE0E", goal: 1, value: flag("masters"),
    name: ["Contro i maestri", "Against the masters"],
    text: ["Vinci contro almeno tre bot, tutti esperti o assi.", "Win against at least three bots, all expert or ace."] },
  { id: "score_200", group: "games", mark: "200", goal: 200, value: (s) => Math.max(0, s.bestScore || 0),
    name: ["Serata d'oro", "Golden night"], text: ["Chiudi una partita con almeno 200 punti.", "End a game with at least 200 points."] },

  { id: "perfect", group: "rounds", mark: "✓", goal: 1, value: (s) => s.perfect,
    name: ["Partita perfetta", "Perfect game"],
    text: ["Centra tutte le dichiarazioni di una partita.", "Hit every bid in a game."] },
  { id: "streak_5", group: "rounds", mark: "5", goal: 5, value: (s) => s.bestStreak,
    name: ["Cinque di fila", "Five in a row"], text: ["Centra 5 dichiarazioni di fila.", "Hit 5 bids in a row."] },
  { id: "streak_10", group: "rounds", mark: "10", goal: 10, value: (s) => s.bestStreak,
    name: ["Dieci di fila", "Ten in a row"], text: ["Centra 10 dichiarazioni di fila.", "Hit 10 bids in a row."] },
  { id: "hits_100", group: "rounds", mark: "100", goal: 100, value: (s) => s.hits,
    name: ["Cento centrate", "A hundred hits"], text: ["Centra 100 dichiarazioni.", "Hit 100 bids."] },
  { id: "blind_zero", group: "rounds", mark: "0", goal: 1, value: flag("blindZero"),
    name: ["Zero al buio", "Blind zero"],
    text: ["Dichiara 0 in un round al buio, e non prendere niente.", "Bid 0 in a blind round and take nothing."] },
  { id: "big_bid", group: "rounds", mark: "5+", goal: 5, value: (s) => s.bestBid,
    name: ["Colpo grosso", "Big call"], text: ["Centra una dichiarazione da 5 o più.", "Hit a bid of 5 or more."] },
  { id: "sweep", group: "rounds", mark: "♣\uFE0E", goal: 1, value: flag("sweep"),
    name: ["Cappotto", "Clean sweep"],
    text: ["In un round A PERDERE prendi tutte le prese.", "Take every trick in a MISÈRE round."] },

  { id: "chapter_stars", group: "solo", mark: "★★★", goal: 1, value: (s, ctx) => perfectChapter(ctx.campaign),
    name: ["Capitolo perfetto", "Perfect chapter"],
    text: ["Tre stelle in ogni missione di un capitolo.", "Three stars in every mission of a chapter."] },
  { id: "campaign_done", group: "solo", mark: "30", goal: MISSIONS.length,
    value: (s, ctx) => (ctx.campaign ? missionsDone(ctx.campaign) : 0),
    name: ["Fine della campagna", "Campaign complete"],
    text: [`Supera tutte le ${MISSIONS.length} missioni.`, `Complete all ${MISSIONS.length} missions.`] },
  { id: "daily_first", group: "solo", mark: "♦\uFE0E", goal: 1, value: (s, ctx) => dailyDone(ctx.daily),
    name: ["Sfida accettata", "Challenge accepted"], text: ["Supera una sfida del giorno.", "Beat a daily challenge."] },
  { id: "daily_badge", group: "solo", mark: "◆", goal: 1, value: (s, ctx) => dailyBadge(ctx.daily),
    name: ["Il primo distintivo", "First badge"], text: ["Prendi un distintivo del mese.", "Earn a monthly badge."] },
  // Con tre vite, chi supera 6 tavoli su 8 arriva sempre al duello.
  { id: "climb_duel", group: "solo", mark: "6", goal: 6, value: (s) => s.climb.best,
    name: ["Davanti al Maestro", "Facing Il Maestro"], text: ["Supera 6 tavoli in una Scalata.", "Clear 6 tables in one Climb."] },
  { id: "climb_win", group: "solo", mark: "▲", goal: 1, value: (s) => s.climb.won,
    name: ["In cima", "At the top"], text: ["Vinci la Scalata.", "Win the Climb."] },
  { id: "climb_lives", group: "solo", mark: "3♥\uFE0E", goal: LIVES, value: (s) => s.climb.lives,
    name: ["Senza un graffio", "Not a scratch"],
    text: ["Vinci la Scalata con tutte e tre le vite.", "Win the Climb with all three lives."] },
];

/** A che punto e' ogni traguardo: { id, value, goal, done, day }. */
export function progress(stats, ctx = {}) {
  return ACHIEVEMENTS.map((a) => {
    const value = Math.max(0, a.value(stats, ctx) || 0);
    const done = !!stats.unlocked[a.id] || value >= a.goal;
    return { id: a.id, value: Math.min(value, a.goal), goal: a.goal, done, day: stats.unlocked[a.id] || null };
  });
}

/**
 * Segna come presi i traguardi raggiunti. `fresh`: quelli appena arrivati, da
 * annunciare. Un traguardo preso resta preso anche se i progressi cambiano.
 */
export function unlock(stats, ctx, today) {
  const fresh = progress(stats, ctx).filter((p) => p.done && !stats.unlocked[p.id]).map((p) => p.id);
  if (!fresh.length) return { stats, fresh };
  const unlocked = { ...stats.unlocked };
  for (const id of fresh) unlocked[id] = today;
  return { stats: { ...stats, unlocked }, fresh };
}

/** I numeri della scheda «Numeri». */
export function summary(stats) {
  const total = played(stats);
  const wins = won(stats);
  return {
    played: total,
    won: wins,
    winShare: total ? wins / total : null,
    byMode: MODES.map((mode) => ({ mode, ...stats.games[mode] })),
    rounds: stats.rounds,
    hits: stats.hits,
    hitShare: stats.rounds ? stats.hits / stats.rounds : null,
    bestStreak: stats.bestStreak,
    streak: stats.streak,
    bestScore: stats.bestScore,
    zeros: stats.zeros,
    misere: stats.misere,
    clean: stats.clean,
    perfect: stats.perfect,
    climb: stats.climb,
  };
}

/* ------------------------------------------------------------- per web/app.js */

// app.js e' uno script classico: trova le statistiche qui, come trova la
// campagna in window.TRANS_CAMPAIGN. Nei test (Node) window non c'e'.
if (typeof window !== "undefined") {
  window.TRANS_STATS = { VERSION, MODES, ACHIEVEMENTS, emptyStats, parseStats, observe, addClimb, progress, unlock, summary };
}
