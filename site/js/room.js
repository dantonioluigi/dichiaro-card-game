/* Il tavolo, dentro il browser di chi apre la stanza.
 *
 * Porto di server/room.py: stessa lobby, stessi turni dei bot, stesse pause,
 * stesso protocollo. Chi crea la stanza fa da arbitro per tutti; gli altri gli
 * mandano intenzioni e ricevono lo stato gia' filtrato, esattamente come fa il
 * server Python.
 *
 * Non essendoci thread, il posto del lock asyncio lo prende la regola di
 * ricontrollare lo stato dopo ogni attesa: fra un await e l'altro puo' essere
 * arrivato un messaggio da un altro giocatore.
 */

import { Game, MAX_PLAYERS, MIN_PLAYERS, MODE_LABELS, Phase } from "./engine.js";
import * as bots from "./bots.js";
import { CHAT_GAP, cleanSay, sayText } from "./chat.js";
import { cleanLook } from "./looks.js";
import { cleanChoice, defaultChoice, specialOptions } from "./special.js";

export const BOT_BID_DELAY = 550;
export const BOT_PLAY_DELAY = 750;
export const TRICK_PAUSE = 1400;
export const AUTO_ADVANCE_AFTER = 12000;
export const IDLE_AFTER = 90000; // quanto si aspetta chi e' collegato e non gioca...
export const IDLE_AGAIN = 10000; // ...e quanto ai turni dopo, finche' non torna a giocare

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // niente I/O/0/1

export class TableError extends Error {
  /** fatal: chi lo riceve non deve riprovare, per esempio perche' e' stato escluso. */
  constructor(message, { fatal = false } = {}) {
    super(message);
    this.fatal = fatal;
  }
}

/** Chi l'host ha tolto dal tavolo: lo legge subito e se prova a rientrare. */
function kickedError() {
  return new TableError("chi ha creato il tavolo ti ha escluso", { fatal: true });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Che turno e': cambia a ogni mossa. */
const turnOf = (game) =>
  [game.roundIndex, game.playedCards.length, game.players.filter((p) => p.bid !== null).length].join();

// Tutto quello che non deve essere indovinabile viene dal generatore sicuro del
// browser, non da Math.random. Se manca, meglio fermarsi che usarne uno debole.
function randomBytes(count) {
  const bytes = new Uint8Array(count);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function newRoomCode() {
  // L'alfabeto ha 32 simboli: b & 31 non ha scarti ne' sbilanciamenti.
  return Array.from(randomBytes(4), (b) => CODE_ALPHABET[b & 31]).join("");
}

/** L'id e' pubblico: lo vedono tutti al tavolo. Dice chi e' un posto, non lo prova. */
export function newPlayerId() {
  return hex(randomBytes(6));
}

/**
 * Il segreto di rientro: lo riceve solo chi si siede, nel suo "welcome", e non
 * compare in nessuno stato. Senza, l'id (pubblico) bastava a prendere il posto
 * di un altro, anche quello dell'host.
 */
export function newSecret() {
  return hex(randomBytes(16));
}

/** Confronto a tempo costante: non rivela da dove differiscono due segreti. */
function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Un campo del messaggio che deve essere testo di lunghezza ragionevole, o niente. */
function asText(value, max) {
  return typeof value === "string" && value.length <= max ? value : null;
}

// Controllo, formato (zero-width, override destra-sinistra) e separatori di riga:
// permettono nomi che sembrano uguali a un altro o che girano il testo intorno.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export function cleanName(raw) {
  return String(raw ?? "").normalize("NFKC").replace(INVISIBLE, "").replace(/\s+/g, " ").trim().slice(0, 16);
}

/**
 * I bot hanno i nomi dei personaggi del circolo, quelli della campagna, secondo il
 * livello: il primo libero della lista. Le stesse liste stanno in server/room.py, tranne gli
 * assi, che il server Python non ha.
 */
export const BOT_NAMES = {
  facile: ["Nonna Pina", "Zio Tonino", "Zia Rosetta", "Il Postino", "La Fioraia", "Il Barbiere"],
  normale: ["Il Ragioniere", "La Professoressa", "Il Conte", "Carmela", "Gino", "Il Farmacista"],
  esperto: ["La Sfinge", "Il Maestro", "Donna Clelia", "Il Notaio", "La Contessa", "Il Generale"],
  asso: ["La Volpe", "L'Oracolo", "Il Cardinale", "La Duchessa", "L'Ingegnere", "Il Croupier"],
};

export class Table {
  constructor(code) {
    this.code = code;
    this.seats = [];
    this.game = null;
    this.mode = "fast";
    // Solo le partite composte le usano (missioni, sfida del giorno, Scalata, mano guidata):
    // vanno a new Game. null = partita libera.
    this.gameOptions = null;
    // La Partita speciale: carte e modificatori scelti nella lobby. La apre solo
    // il tavolo nella pagina (localTable); online resta null e la partita e'
    // quella classica, identica al server Python.
    this.special = null;
    // I rompicapo della campagna: i bot scelgono con un generatore fisso, cosi' a
    // ogni tentativo rispondono alle stesse mosse allo stesso modo. Altrove null:
    // i bot usano Math.random.
    this.botRandom = null;
    // La mano guidata (tutorial.js): i bot seguono un copione. botScript(game, posto)
    // dice la mossa, { bid } o { card }, o null per aspettare il prossimo pump().
    this.botScript = null;
    this.hostId = null;
    this.chat = [];
    // Quando ha parlato l'ultima volta ogni posto: le nuvolette non vanno a raffica.
    this.lastChat = new Map();
    this.banned = new Set(); // id di chi l'host ha escluso: non rientra
    // L'id sta nel telefono di chi entra: chi e' stato escluso puo' buttarlo e ripresentarsi
    // come nuovo. Per questo un'esclusione blocca anche gli ingressi.
    this.locked = false;
    this._pumping = false;
    this._pumpAgain = false;
    this._advanceTimer = null;
    this._idle = null; // { game, turn, timer }: di chi si sta aspettando la mossa
  }

  /* ------------------------------------------------------------ anagrafica */

  get started() {
    return this.game !== null;
  }

  seatById(playerId) {
    return this.seats.find((s) => s.id === playerId) || null;
  }

  /** Un bot, o un umano che se n'e' andato: gioca il computer per lui. */
  playsItself(seat) {
    return seat.isBot || !seat.connected;
  }

  everyoneIsAutomatic() {
    return this.seats.every((s) => this.playsItself(s));
  }

  _uniqueName(wanted, excludeId = null) {
    let name = cleanName(wanted) || "Ospite";
    const taken = new Set(this.seats.filter((s) => s.id !== excludeId).map((s) => s.name));
    if (!taken.has(name)) return name;
    for (let i = 2; i < 100; i++) {
      if (!taken.has(`${name} ${i}`)) return `${name} ${i}`;
    }
    return `${name} ${Math.random().toString(36).slice(2, 5)}`;
  }

  _botName(level, excludeId = null) {
    const taken = new Set(this.seats.filter((s) => s.id !== excludeId).map((s) => s.name));
    const names = BOT_NAMES[level] || BOT_NAMES.normale;
    return names.find((name) => !taken.has(name)) || this._uniqueName(names[0], excludeId);
  }

  _promoteHost() {
    const current = this.hostId ? this.seatById(this.hostId) : null;
    if (current && current.connected) return;
    const next = this.seats.find((s) => !s.isBot && s.connected);
    this.hostId = next ? next.id : null;
  }

  _requireHost(requester) {
    if (requester !== this.hostId) throw new TableError("solo chi ha creato il tavolo puo' farlo");
  }

  _requireGame() {
    if (!this.game) throw new TableError("la partita non e' iniziata");
    return this.game;
  }

  /* ----------------------------------------------------------------- lobby */

  join(playerId, name, sink, secret = null, look = null) {
    if (playerId && this.banned.has(playerId)) throw kickedError();
    let seat = playerId ? this.seatById(playerId) : null;
    // L'id e' pubblico: per riprendere un posto serve anche il segreto. Chi non
    // lo ha (o ne ha uno sbagliato) e' un giocatore nuovo, non quello di prima.
    if (seat && !(seat.secret && sameSecret(seat.secret, secret))) seat = null;
    if (seat) {
      const wasAway = !seat.connected;
      seat.connected = true;
      seat.sink = sink;
      if (wasAway && this.game) this.game._log(`${seat.name} rientra al tavolo.`);
    } else if (this.locked) {
      throw new TableError("chi ha creato il tavolo ha bloccato gli ingressi");
    } else if (this.started) {
      seat = this._takeOverSeat(name, sink);
      if (!seat) {
        throw new TableError("partita gia' iniziata e non ci sono posti liberi da prendere");
      }
    } else {
      if (this.seats.length >= MAX_PLAYERS) throw new TableError(`tavolo pieno (max ${MAX_PLAYERS} giocatori)`);
      seat = {
        // Mai l'id proposto dal client: un id scelto da chi entra potrebbe
        // coincidere con quello di un altro posto.
        id: newPlayerId(),
        secret: newSecret(),
        name: this._uniqueName(name),
        isBot: false,
        botLevel: "normale",
        connected: true,
        sink,
      };
      this.seats.push(seat);
    }
    // I premi della campagna che ha scelto di mostrare: solo id noti (looks.js).
    seat.look = cleanLook(look);
    seat.idle = false;
    this._promoteHost();
    return seat;
  }

  /**
   * Chi arriva a partita iniziata si siede dove gioca il computer: prima al
   * posto di un bot vero, poi a quello lasciato da chi e' uscito.
   *
   * Il posto riceve un id nuovo. Chi era uscito, rientrando col vecchio id,
   * non lo ritrova: non puo' scalzare chi nel frattempo si e' seduto li'.
   */
  _takeOverSeat(name, sink) {
    const seat = this.seats.find((s) => s.isBot) || this.seats.find((s) => !s.connected);
    if (!seat) return null;
    const was = seat.name;
    const freshId = newPlayerId();
    const player = this.game ? this.game.players[this.game.indexOf(seat.id)] : null;

    seat.id = freshId;
    seat.secret = newSecret();
    seat.isBot = false;
    seat.name = this._uniqueName(name, freshId);
    seat.connected = true;
    seat.sink = sink;
    if (player) {
      player.id = freshId;
      player.isBot = false;
      player.name = seat.name;
      this.game._log(`${seat.name} prende il posto di ${was}.`);
    }
    return seat;
  }

  /**
   * Chi esce a partita iniziata non la blocca: al suo posto gioca un bot.
   *
   * `sink` e' il collegamento che cade. Chi rientra ne apre uno nuovo, e quello di
   * prima puo' cadere anche mezzo minuto dopo: non deve alzarlo dal posto ripreso.
   */
  leave(playerId, sink = null) {
    const seat = this.seatById(playerId);
    if (!seat || (sink && seat.sink !== sink)) return;
    const wasHere = seat.connected;
    seat.connected = false;
    seat.sink = null;
    if (!this.started) {
      this.seats = this.seats.filter((s) => s.id !== playerId);
    } else if (wasHere && !seat.isBot && !this.game.isOver) {
      // wasHere evita il doppio avviso: "close" ed "error" arrivano spesso insieme.
      this.game._log(`${seat.name} esce: al suo posto gioca un bot.`);
    }
    this._promoteHost();
  }

  addBot(requester, level = "normale") {
    this._requireHost(requester);
    if (this.started) throw new TableError("partita gia' iniziata");
    if (this.seats.length >= MAX_PLAYERS) throw new TableError(`tavolo pieno (max ${MAX_PLAYERS} giocatori)`);
    if (!bots.LEVELS.includes(level)) throw new TableError(`livello sconosciuto: ${level}`);
    this.seats.push({
      id: newPlayerId(),
      name: this._botName(level),
      isBot: true,
      botLevel: level,
      connected: false,
      sink: null,
    });
  }

  removeSeat(requester, targetId) {
    this._requireHost(requester);
    const target = this.seatById(targetId);
    if (!target) throw new TableError("giocatore non trovato");
    if (!target.isBot && target.id !== requester) return this._exclude(target);
    if (this.started) throw new TableError("partita gia' iniziata");
    this.seats = this.seats.filter((s) => s.id !== targetId);
    this._promoteHost();
  }

  /**
   * L'host toglie una persona dal tavolo: per un nome o dei messaggi offensivi.
   *
   * Le si dice perche', e il suo id non rientra piu'. I suoi messaggi spariscono
   * dalla chat. A partita iniziata il posto resta, ma lo gioca un bot con un nome
   * da bot e un id nuovo: il nome scelto da chi e' stato escluso non resta sul
   * tavolo, e il vecchio id non ritrova il posto.
   */
  _exclude(seat) {
    const oldId = seat.id;
    this.banned.add(oldId);
    this.locked = true;
    if (seat.sink) {
      try {
        seat.sink({ type: "error", message: kickedError().message, fatal: true });
      } catch (err) { /* collegamento gia' caduto: non cambia niente */ }
    }
    this.chat = this.chat.filter((m) => m.id !== oldId);
    if (!this.started) {
      this.seats = this.seats.filter((s) => s.id !== oldId);
    } else {
      const player = this.game.players[this.game.indexOf(oldId)];
      seat.id = newPlayerId();
      seat.secret = null;
      seat.isBot = true;
      seat.botLevel = "normale";
      seat.connected = false;
      seat.sink = null;
      seat.look = {};
      seat.name = this._botName(seat.botLevel, seat.id);
      player.id = seat.id;
      player.isBot = true;
      player.botLevel = seat.botLevel;
      player.name = seat.name;
      this.game._log(`${seat.name} gioca al posto di chi e' stato escluso.`);
    }
    this._promoteHost();
  }

  /** A ingressi bloccati non si siede nessuno di nuovo; chi ha gia' un posto ci rientra. */
  setLocked(requester, locked) {
    this._requireHost(requester);
    this.locked = locked;
  }

  setMode(requester, mode) {
    this._requireHost(requester);
    if (this.started) throw new TableError("partita gia' iniziata");
    if (typeof mode !== "string" || !Object.hasOwn(MODE_LABELS, mode)) {
      throw new TableError("modalita' sconosciuta");
    }
    this.mode = mode;
  }

  /** Carte speciali e modificatori della Partita speciale, scelti dall'host in lobby. */
  setSpecial(requester, choice) {
    this._requireHost(requester);
    if (!this.special) throw new TableError("a questo tavolo si gioca la partita classica");
    if (this.started) throw new TableError("partita gia' iniziata");
    this.special = cleanChoice(choice);
  }

  /* --------------------------------------------------------------- partita */

  start(requester) {
    this._requireHost(requester);
    if (this.started) throw new TableError("partita gia' iniziata");
    if (this.seats.length < MIN_PLAYERS) {
      throw new TableError(`servono almeno ${MIN_PLAYERS} giocatori (aggiungi un bot)`);
    }
    // Nella Partita speciale i modificatori si estraggono a ogni partita, anche alla rivincita.
    const special = this.special ? specialOptions(this.mode, this.special) : {};
    // Il primo mazziere si estrae: decide chi da' le carte anche nel round da una, dove a chi
    // chiude il giro riesce la meta' delle volte. Le partite composte contano sul primo posto.
    const dealer = this.gameOptions ? 0 : Math.floor(Math.random() * this.seats.length);
    this.game = new Game(
      this.seats.map((s) => ({ id: s.id, name: s.name, isBot: s.isBot, botLevel: s.botLevel })),
      { mode: this.mode, dealer, ...this.gameOptions, ...special }
    );
  }

  /** Ferma tutto: nessun timer resta in giro. */
  stop() {
    this._cancelAutoAdvance();
    this._cancelIdle();
    this.game = null;
  }

  backToLobby(requester) {
    this._requireHost(requester);
    this.stop();
    this.seats = this.seats.filter((s) => s.isBot || s.connected);
    this._promoteHost();
  }

  /**
   * Stessi giocatori, stessa durata, punteggi da zero.
   *
   * Passare dalla lobby per rigiocare identico e' un giro a vuoto: il tavolo
   * e' gia' quello giusto, cambiano solo i punti.
   */
  rematch(requester) {
    this._requireHost(requester);
    const game = this._requireGame();
    if (!game.isOver) throw new TableError("la partita non e' ancora finita");
    this.backToLobby(requester);
    this.start(requester);
  }

  bid(playerId, value) {
    this._requireGame().placeBid(playerId, Number(value));
    this.seatById(playerId).idle = false;
  }

  /** as: solo per il Matto della Partita speciale, "J" o "F". */
  play(playerId, card, as = null) {
    this._requireGame().playCard(playerId, card, as);
    this.seatById(playerId).idle = false;
  }

  nextRound(playerId) {
    const game = this._requireGame();
    if (!this.seatById(playerId)) throw new TableError("non sei a questo tavolo");
    this._cancelAutoAdvance();
    game.advanceRound();
  }

  /** Solo frasi pronte ed emoji (chat.js): un id sconosciuto, o il testo libero di
   * un client vecchio, si scarta. Una frase al secondo a testa. */
  say(playerId, raw) {
    const seat = this.seatById(playerId);
    if (!seat) return;
    const say = cleanSay(raw);
    if (!say) return;
    const now = Date.now() / 1000;
    if (now - (this.lastChat.get(seat.id) ?? -Infinity) < CHAT_GAP) return;
    this.lastChat.set(seat.id, now);
    // L'id serve a chi vuole nascondere i messaggi di qualcuno e all'host per escluderlo;
    // il testo ai client vecchi, che non conoscono le frasi.
    this.chat.push({ id: seat.id, name: seat.name, say, text: sayText(say), ts: now });
    if (this.chat.length > 50) this.chat = this.chat.slice(-50);
  }

  /* -------------------------------------------------------------- snapshot */

  snapshotFor(playerId) {
    const base = {
      type: "state",
      room: this.code,
      you: playerId,
      host: this.hostId,
      is_host: playerId !== null && playerId === this.hostId,
      mode: this.mode,
      mode_label: MODE_LABELS[this.mode],
      chat: this.chat.slice(-30),
      min_players: MIN_PLAYERS,
      max_players: MAX_PLAYERS,
      bot_levels: [...bots.LEVELS],
      locked: this.locked,
      // Il tavolo e' di chi lo crea: si vede col colore che ha scelto lui.
      felt: (this.seatById(this.hostId)?.look || {}).felt || null,
    };
    // Solo nella Partita speciale: lo stato delle partite normali resta quello del server Python.
    if (this.special) base.special = { cards: [...this.special.cards], modifiers: [...this.special.modifiers] };

    if (!this.game) {
      base.screen = "lobby";
      base.seats = this.seats.map((s) => ({
        id: s.id,
        name: s.name,
        is_bot: s.isBot,
        bot_level: s.isBot ? s.botLevel : null,
        connected: s.connected,
        is_host: s.id === this.hostId,
        look: s.look || {},
      }));
      return base;
    }

    base.screen = "game";
    base.game = this.game.snapshot(playerId);
    this.seats.forEach((seat, i) => {
      base.game.players[i].connected = seat.connected;
      base.game.players[i].auto = this.playsItself(seat);
      base.game.players[i].look = seat.look || {};
    });
    return base;
  }

  broadcast() {
    for (const seat of [...this.seats]) {
      if (!seat.sink || !seat.connected) continue;
      try {
        seat.sink(this.snapshotFor(seat.id));
      } catch (err) {
        seat.connected = false;
        seat.sink = null;
        this._promoteHost();
      }
    }
  }

  /* ------------------------------------------------------------ bot driver */

  pump() {
    // Un giro che finisce subito (es. tavolo senza partita) si spegne solo dopo, in
    // un microtask: una richiesta arrivata nel frattempo non va persa, fa ripartire
    // il giro. La campagna siede, aggiunge i bot e avvia tutto in un colpo solo, e
    // senza questo i bot non muovevano mai. (In Python il giro parte dopo, come
    // task, e legge lo stato gia' aggiornato.)
    if (this._pumping) {
      this._pumpAgain = true;
      return;
    }
    this._pumping = true;
    this._pumpLoop().finally(() => {
      this._pumping = false;
      if (this._pumpAgain) {
        this._pumpAgain = false;
        this.pump();
      }
    });
  }

  async _pumpLoop() {
    // Dopo una presa chiusa da un bot la pausa c'e' gia' stata, in fondo al giro.
    let paused = false;
    for (;;) {
      const game = this.game;
      if (!game || game.isOver) return;

      if (game.phase === Phase.ROUND_OVER) {
        if (!this.everyoneIsAutomatic()) {
          // C'e' un umano: gli lasciamo leggere il tabellone. L'attesa vive in
          // un timer a parte, se no bloccherebbe i bot quando qualcuno preme
          // "prossimo round" prima della scadenza. A copione non si avanza da soli:
          // chi sta imparando legge con calma.
          if (!this.botScript) this._scheduleAutoAdvance(game, game.roundIndex);
          return;
        }
        await sleep(TRICK_PAUSE);
        if (!this._advanceIfStuck(game, game.roundIndex)) return;
        continue;
      }

      const actor = game.currentActor();
      if (actor === null) return;
      if (!this.playsItself(this.seats[actor])) return this._watchIdle(game, actor);
      if (this.botScript && !this.botScript(game, actor)) return; // a copione si aspetta «Avanti»

      // Presa appena chiusa da un umano: il bot che apre la prossima aspetta come
      // dopo una chiusa da un bot. Cosi' la presa resta sul panno e vola da chi
      // l'ha vinta, invece di sparire sotto la carta nuova. A copione la presa
      // l'ha gia' tenuta sul panno la guida.
      if (!paused && !this.botScript && game.phase === Phase.PLAYING && game.currentTrick.length === 0 && game.lastTrick) {
        paused = true;
        await sleep(TRICK_PAUSE);
        continue;
      }
      paused = false;

      const trickWasClosing = game.currentTrick.length === game.n - 1;
      await sleep(game.phase === Phase.BIDDING ? BOT_BID_DELAY : BOT_PLAY_DELAY);

      // Dopo l'attesa lo stato puo' essere cambiato: si ricontrolla tutto.
      if (this.game !== game) return;
      const now = game.currentActor();
      if (now === null || !this.playsItself(this.seats[now])) return;
      if (this.botScript) {
        const move = this.botScript(game, now);
        if (!move) return;
        if (move.card) game.playCard(game.players[now].id, move.card);
        else game.placeBid(game.players[now].id, move.bid);
      } else {
        this._botMove(game, now);
      }
      this.broadcast();

      if (trickWasClosing) {
        await sleep(TRICK_PAUSE);
        paused = true;
      }
    }
  }

  /** Muove il bot. Se si rompe la partita non si ferma: vale la prima mossa legale. */
  _botMove(game, actor) {
    try {
      // Il generatore fisso vale solo per i bot: chi e' uscito e gioca in automatico
      // non deve spostare le risposte dei bot.
      bots.act(game, actor, this.botRandom && this.seats[actor].isBot ? this.botRandom : Math.random);
    } catch (err) {
      (globalThis.reportError || console.error)(err); // la pagina se lo annota (web/app.js)
      bots.playAnything(game, actor);
    }
  }

  /**
   * Chi e' collegato ma non gioca non blocca gli altri: dopo un po' la mossa la fa un
   * bot. Chi e' solo coi bot, invece, ci pensa quanto vuole.
   */
  _watchIdle(game, actor) {
    const turn = turnOf(game);
    const alone = this.seats.filter((s) => !this.playsItself(s)).length < 2;
    // Qui si ripassa a ogni messaggio (una frase in chat...): l'attesa non riparte da capo.
    if (!alone && this._idle && this._idle.game === game && this._idle.turn === turn) return;
    this._cancelIdle();
    if (alone) return;
    const seat = this.seats[actor];
    const timer = setTimeout(() => {
      if (this.game !== game || turnOf(game) !== turn) return;
      if (!seat.idle) game._log(`${seat.name} non risponde: gioca un bot finche' non torna.`);
      seat.idle = true;
      this._botMove(game, actor);
      this.broadcast();
      this.pump();
    }, seat.idle ? IDLE_AGAIN : IDLE_AFTER);
    this._idle = { game, turn, timer };
  }

  _cancelIdle() {
    if (this._idle) clearTimeout(this._idle.timer);
    this._idle = null;
  }

  _scheduleAutoAdvance(game, roundIndex) {
    this._cancelAutoAdvance();
    this._advanceTimer = setTimeout(() => {
      this._advanceTimer = null;
      if (this._advanceIfStuck(game, roundIndex)) this.pump();
    }, AUTO_ADVANCE_AFTER);
  }

  _cancelAutoAdvance() {
    if (this._advanceTimer !== null) clearTimeout(this._advanceTimer);
    this._advanceTimer = null;
  }

  /** Avanza solo se siamo ancora fermi sullo stesso round finito. */
  _advanceIfStuck(game, roundIndex) {
    if (this.game !== game || game.phase !== Phase.ROUND_OVER) return false;
    if (game.roundIndex !== roundIndex) return false;
    game.advanceRound();
    this.broadcast();
    return true;
  }
}

/**
 * Le sessioni che non si fanno sentire da troppo.
 *
 * WebRTC non avvisa quando la rete cade o il telefono va in background: la
 * connessione resta "aperta" e muta. Senza questo, il tavolo aspetterebbe per
 * sempre la mossa di qualcuno che non c'e' piu'.
 */
export function silentSessions(sessions, now, limitMs) {
  return sessions.filter((s) => s.playerId && now - s.lastHeard > limitMs);
}

/** Applica un messaggio del client al tavolo. */
function applyClientMessage(table, session, msg) {
  switch (msg.type) {
    case "add_bot":
      return table.addBot(session.playerId, msg.level || "normale");
    case "remove_player":
      return table.removeSeat(session.playerId, msg.player_id || "");
    case "set_mode":
      return table.setMode(session.playerId, msg.mode || "fast");
    case "set_locked":
      return table.setLocked(session.playerId, msg.on === true);
    case "start":
      return table.start(session.playerId);
    case "bid":
      return table.bid(session.playerId, msg.value ?? 0);
    case "play":
      return table.play(session.playerId, msg.card || "", msg.as ?? null);
    case "next_round":
      return table.nextRound(session.playerId);
    case "set_special":
      return table.setSpecial(session.playerId, msg);
    case "rematch":
      return table.rematch(session.playerId);
    case "new_game":
      return table.backToLobby(session.playerId);
    case "chat":
      return table.say(session.playerId, msg.say);
    default:
      throw new TableError(`messaggio sconosciuto: ${msg.type}`);
  }
}

/** Smista un messaggio del client. Gemello di server/main.py: e' l'unico
 * punto in cui si decide cosa un giocatore ha il diritto di fare. */
export function handleClientMessage(table, session, msg, deliver) {
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
    deliver({ type: "error", message: "messaggio non valido" });
    return;
  }

  if (msg.type === "join") {
    // Una connessione, un posto: un secondo "join" sulla stessa sessione
    // riempirebbe il tavolo di posti fantasma.
    if (session.playerId) {
      deliver({ type: "error", message: "sei gia' al tavolo" });
      return;
    }
    let seat;
    try {
      seat = table.join(
        asText(msg.player_id, 64),
        asText(msg.name, 64) ?? "",
        session.sink,
        asText(msg.secret, 64),
        msg.look
      );
    } catch (err) {
      deliver({ type: "error", message: err.message, ...(err.fatal ? { fatal: true } : {}) });
      return;
    }
    session.playerId = seat.id;
    session.secret = seat.secret;
    deliver({
      type: "welcome",
      room: table.code,
      player_id: seat.id,
      secret: seat.secret,
      name: seat.name,
    });
    table.broadcast();
    table.pump();
    return;
  }

  // Il battito vale anche prima di sedersi: e' solo "ci sei?".
  if (msg.type === "ping") {
    deliver({ type: "pong" });
    return;
  }
  if (!session.playerId) {
    deliver({ type: "error", message: "prima entra in un tavolo" });
    return;
  }
  // Escluso dall'host ma ancora collegato: quello che manda non conta piu'.
  if (table.banned.has(session.playerId)) return;

  try {
    applyClientMessage(table, session, msg);
  } catch (err) {
    deliver({ type: "error", message: err.message || "mossa non valida" });
    return;
  }
  table.broadcast();
  table.pump();
}


/** La partita in corso a un tavolo nella pagina, in soli dati; null se non ce n'e' una. */
export function saveTable(table) {
  if (!table || !table.game || table.game.isOver) return null;
  const { random, dealFn, ...game } = table.game;
  return {
    code: table.code, mode: table.mode, special: table.special, hostId: table.hostId,
    seats: table.seats.map(({ sink, ...seat }) => seat),
    game, random: random.state, botRandom: table.botRandom?.state,
  };
}

/**
 * Rimette la partita di saveTable su un tavolo appena fatto, con chi la giocava al suo posto.
 * Restituisce cosa fare quando il tavolo si apre. Un salvataggio di un'altra versione del
 * gioco puo' avere altri campi: non si riprende, e lancia un errore.
 */
export function resumeTable(table, session, saved) {
  const { code, mode, special, hostId, seats } = saved;
  Object.assign(table, { code, mode, special, hostId, seats });
  table.game = new Game(saved.game.players, { mode, ...table.gameOptions });
  const { random, dealFn, ...fresh } = table.game;
  const fields = (data) => Object.keys(data).sort().join();
  if (fields(saved.game) !== fields(fresh)) throw new Error("salvataggio di un'altra versione");
  Object.assign(table.game, saved.game);
  // Lo stato si rimette nei generatori del tavolo: quello delle carte lo usa anche dealFn.
  if (saved.random !== undefined) random.state = saved.random;
  if (saved.botRandom !== undefined) table.botRandom.state = saved.botRandom;
  session.playerId = hostId;
  Object.assign(table.seatById(hostId), { sink: session.sink, connected: true });
  return () => {
    table.broadcast();
    table.pump();
  };
}

/**
 * Un tavolo senza rete: lo ospita la pagina stessa e ci gioca chi la sta
 * usando, con i bot. Serve alla modalita' offline, alla Partita speciale e alla
 * campagna: stesso Table, stessi messaggi dei trasporti di rete, ma niente
 * broker e niente WebRTC.
 *
 * Dopo close() non arriva piu' niente: il Table continua ad avere timer dei bot
 * in giro, e un loro messaggio tardivo riaprirebbe la schermata appena lasciata.
 */
export function localTable(handlers) {
  let table = new Table(newRoomCode());
  // "Partita speciale": true per le scelte di partenza, o quelle ricordate dal client.
  if (handlers.special) table.special = handlers.special === true ? defaultChoice() : cleanChoice(handlers.special);
  const session = {
    playerId: null,
    sink: (msg) => {
      if (table) handlers.onMessage(msg);
    },
  };

  // Si riprende la partita salvata, o onOpen manda il "join". Asincrono come ogni trasporto
  // di rete: chi chiama create() sta ancora assegnando il collegamento.
  const open = handlers.resume ? resumeTable(table, session, handlers.resume) : handlers.onOpen;
  setTimeout(() => {
    if (table) open();
  }, 0);

  return {
    /** Per i test: il tavolo vero, come in campaignTable. */
    get table() {
      return table;
    },
    send(message) {
      if (table) handleClientMessage(table, session, message, session.sink);
    },
    save: () => saveTable(table),
    close() {
      table = null;
    },
  };
}
