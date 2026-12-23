/* TRANS — client. Nessun framework: stato singolo, render idempotente. */
(() => {
  "use strict";

  // \uFE0E forza la resa testuale: senza, ♥ e ♦ escono come emoji e non si
  // lasciano colorare di rosso.
  const SUITS = { H: "♥\uFE0E", D: "♦\uFE0E", C: "♣\uFE0E", S: "♠\uFE0E" };
  const RED = new Set(["H", "D"]);
  const COURT = new Set(["J", "Q", "K"]);
  const TRICK_HOLD_MS = 1700;   // quanto resta visibile la presa appena chiusa
  const COLLECT_MS = 420;       // l'ultimo tratto: la presa vola da chi l'ha vinta
  const DEAL_MS = 1100;         // la distribuzione di una mano, ultima carta compresa
  const REVEAL_MS = 750;        // al buio: le carte che si girano
  const RECONNECT_MAX = 8000;
  const LAST_ROOM_MS = 3 * 60 * 60 * 1000; // dopo tre ore il tavolo di prima non c'e' piu'
  const DOUBLE_TAP_MS = 400;    // due tocchi piu' vicini di cosi' sono un gesto solo

  const $ = (id) => document.getElementById(id);

  // Le lingue stanno in i18n.js: t() per textContent, th() per innerHTML (protegge
  // i parametri), tr() per le frasi che scrivono i motori e la rete.
  const { t, th } = I18N;
  const tr = I18N.engine;
  const levelLabel = (level) =>
    ["facile", "normale", "esperto", "asso"].includes(level) ? t("level." + level) : String(level);

  const store = {
    get(key, fallback = "") {
      try { return localStorage.getItem("trans." + key) || fallback; } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem("trans." + key, value); } catch { /* modalita' privata */ }
    },
  };

  /* Gli errori restano qui, gli ultimi tre: partono solo se chi gioca li manda (writeProblem). */
  const ERRORS_KEPT = 3;
  const readErrors = () => {
    try { return JSON.parse(store.get("errors", "[]")); } catch { return []; }
  };
  function noteError(err) {
    const text = `${err}\n${(err && err.stack) || ""}`.slice(0, 400);
    const kept = readErrors().filter((e) => e.text !== text); // lo stesso errore a raffica conta uno
    store.set("errors", JSON.stringify([...kept, { at: new Date().toISOString(), text }].slice(-ERRORS_KEPT)));
  }
  window.addEventListener("error", (e) => noteError(e.error || e.message));
  window.addEventListener("unhandledrejection", (e) => noteError(e.reason));
  // La versione dei file la scrive la build nell'indirizzo: app.js?v=...
  const BUILD = (/[?&]v=(\w+)/.exec((document.currentScript || {}).src) || [])[1] || "";

  const GAME_ICON = document.querySelector('link[rel="icon"]').href;

  // In modalita' ufficio la scheda non deve dire cosa c'e' dentro. Il turno
  // si annuncia come un messaggio non letto, "(1)": e' il segnale che ogni app
  // da ufficio usa gia', quindi non stona.
  const OFFICE_ICON =
    "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>" +
    "<rect width='32' height='32' rx='7' fill='%235B5FC7'/>" +
    "<path d='M9 11h14M9 16h14M9 21h9' stroke='white' stroke-width='2.5' " +
    "stroke-linecap='round'/></svg>";

  // Nell'app la modalita' ufficio non c'e': site/build.py toglie il pulsante, e senza il
  // pulsante non si accende in nessun modo, nemmeno se era rimasta accesa.
  const hasOffice = !!$("btnOffice");

  // Due Esc ravvicinati accendono la modalita' ufficio. Solo accendono: un
  // tasto di emergenza premuto due volte nel panico non deve spegnerla.
  const PANIC_WINDOW_MS = 450;

  const app = {
    link: null,
    state: null,
    playerId: store.get("pid"),
    // Il segreto di rientro: l'id e' pubblico, questo no. Resta solo su questo dispositivo.
    secret: store.get("secret"),
    name: store.get("name"),
    room: "",
    wantConnection: false,
    retry: 500,
    retryTimer: null,
    pendingBid: null,
    bidAt: 0,          // quando si e' scelto il numero
    office: hasOffice && store.get("office") === "1",
    myTurn: false,
    lastEscape: 0,
    heldSignature: "",
    heldUntil: 0,
    holdTimer: null,
    lastTrick: null,   // la presa mostrata nel riquadro "Ultima presa", se aperto
    handByKeyboard: false, // l'ultima carta e' stata giocata da tastiera
    player: null,      // il giocatore del riquadro "nascondi / segnala / escludi"
    view: "home",      // senza tavolo: la home o la campagna
    run: null,         // la missione in corso: { mission, result }; alla scalata { climb: true, k, live, done }
    backup: "",        // i progressi in un testo da copiare, pronto quando si aprono le Statistiche
    climbRun: null,    // la salita che si vede (salvata in trans.climb a ogni passo)
    climbNew: null,    // il talismano che si vuole prendere con i cinque posti pieni
    climbLeave: null,  // quello che si e' scelto di lasciare
    offline: false,    // partita contro i bot nella pagina, senza rete
    collectTimer: null,
    trickShown: [],    // le carte gia' cadute sul panno: non ricadono a ogni ridisegno
    dealtRound: null,  // il round di cui si e' gia' vista la distribuzione
    dealAt: 0,
    blindRound: null,  // il round giocato al buio, finche' le carte sono coperte
    revealAt: 0,
    campChapter: null, // il capitolo aperto nella campagna
    peekCards: null, // il mazzo non ancora tuo che si sta guardando in Personalizza
    dailyDay: null,    // il giorno scelto nella sfida del giorno
    badgeYear: null,   // l'anno e il mese scelti nella bacheca dei distintivi
    badgeMonth: null,
    pendingMatto: null, // il Matto toccato: si aspetta "come Jolly" o "come Fuga"
    chatRoom: null,    // il tavolo di cui si guardano i messaggi
    chatSeen: null,    // l'ora dell'ultimo messaggio gia' visto (null: appena entrati)
    seatPos: {},       // id -> posizione del posto sul tavolo, per le nuvolette
    bubbles: {},       // id -> la nuvoletta che si vede adesso
    cueLive: false,    // suoni solo per quello che cambia mentre guardi, non entrando
    cuedRound: false,  // il fine round di cui si e' gia' sentito l'esito
    mattoAs: {},       // round -> come e' stato giocato il Matto ("J" o "F"), per il diario
    mattoRound: -1,
    stats: null,       // statistiche e traguardi, letti da trans.stats (si rileggono se un'altra scheda li cambia)
    statsTab: "numbers",
    coach: null,       // il passo della mano guidata che si vede (state.tutorial), o null
    scene: "",         // la scena disegnata adesso: ambiente e numero di avversari
    people: [],        // i busti al tavolo, uno per posto: restano da un ridisegno all'altro
    peopleKey: "",
    tricksSeen: [],    // le prese di ognuno all'ultimo ridisegno: un gettone nuovo salta una volta
    blinkTimer: null,
    homeScene: "",     // l'ambiente disegnato in home
    homePeople: [],
    finali: {},        // riquadro -> la fine (del round, della partita) che ci e' disegnata adesso
  };

  // La chat: solo frasi pronte ed emoji. Stessa lista di site/js/chat.js e di
  // server/room.py: al tavolo viaggia l'id, e la frase si scrive nella lingua di
  // chi legge (i18n.js, "say.<id>").
  const CHAT_SAYS = [
    "ciao", "fortuna", "bella_mano", "ben_giocata", "centrata", "per_un_pelo", "ops", "scusa",
    "grazie", "che_fortuna", "che_sfortuna", "pensare", "tocca_a_te", "mano_dura", "ci_riprovo",
    "prossima", "torno", "bella_partita", "rivincita", "a_presto",
  ];
  const CHAT_EMOJI = ["👍", "👏", "😄", "😅", "😮", "🤔", "😎", "🙈", "😬", "🔥", "🍀", "🙌"];
  const BUBBLE_MS = 3500;

  // Le segnalazioni arrivano a chi sviluppa il gioco: e' il contatto dell'informativa.
  const REPORT_EMAIL = "luigidantonii98@gmail.com";

  // I giocatori di cui hai nascosto i messaggi. Gli id valgono per un tavolo: la
  // lista serve a non rileggerli se la pagina si ricarica o la rete cade.
  const BLOCKED_MAX = 200;
  const blocked = new Set(readBlocked());

  function readBlocked() {
    try {
      const list = JSON.parse(store.get("blocked", "[]"));
      return Array.isArray(list) ? list.filter((id) => typeof id === "string").slice(-BLOCKED_MAX) : [];
    } catch {
      return [];
    }
  }

  function saveBlocked() {
    store.set("blocked", JSON.stringify([...blocked].slice(-BLOCKED_MAX)));
  }

  /* ------------------------------------------------------------ carte -- */

  // Tutto quello che arriva dal tavolo e' dato altrui: in P2P chi apre la stanza
  // e' un avversario, e quello che manda finisce nel DOM. Una carta con una forma
  // diversa da questa diventa "?" invece di essere scritta come HTML.
  const CARD_RE = /^(10|[2-9JQKA])[HDCS]$/;

  function parseCode(code) {
    if (typeof code !== "string" || !CARD_RE.test(code)) return { rank: "?", suit: "?" };
    return { rank: code.slice(0, -1), suit: code.slice(-1) };
  }

  // Le carte della Partita speciale: "*J1" Jolly, "*F1" Fuga, "*M1" Matto. Anche
  // queste passano da un'espressione fissa prima di finire nel DOM.
  const SPECIAL_RE = /^\*([JFM])[1-4]$/;
  const specialOf = (code) => (typeof code === "string" && SPECIAL_RE.test(code) ? code.charAt(1) : null);
  // [nome, cosa fa]: chiavi scritte per intero, cosi' i18n.mjs le trova.
  const SPECIAL_TEXT = {
    J: ["card.jolly", "card.jolly_desc"],
    F: ["card.fuga", "card.fuga_desc"],
    M: ["card.matto", "card.matto_desc"],
  };
  // Jolly una stella (prende), Fuga un cerchio vuoto (non prende), Matto mezzo e mezzo.
  const SPECIAL_ICONS = {
    J: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.85 6.05 6.6.8-4.87 4.56 1.27 6.55L12 17.3l-5.85 3.26 1.27-6.55L2.55 9.45l6.6-.8z"/></svg>',
    F: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.4" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>',
    M: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.4" fill="none" stroke="currentColor" stroke-width="2.2"/><path fill="currentColor" d="M12 4.6a7.4 7.4 0 0 1 0 14.8z"/></svg>',
  };
  // I modificatori: [nome, regola]. La briscola diversa arriva come trump_S/D/C.
  const MODIFIER_TEXT = {
    trump: ["mod.trump", "mod.trump_desc"],
    double: ["mod.double", "mod.double_desc"],
    no_hook: ["mod.no_hook", "mod.no_hook_desc"],
    first_last: ["mod.first_last", "mod.first_last_desc"],
    hidden_bids: ["mod.hidden_bids", "mod.hidden_bids_desc"],
  };
  const modifierKind = (id) => (typeof id === "string" && id.startsWith("trump_") ? "trump" : id);
  // Solo id nostri: un "__proto__" mandato da un tavolo altrui non deve trovare niente.
  const modifierText = (id) => (Object.hasOwn(MODIFIER_TEXT, modifierKind(id)) ? MODIFIER_TEXT[modifierKind(id)] : null);

  /** Un numero dallo stato, mai testo: dentro l'HTML entra solo una cifra. */
  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? String(Math.trunc(n)) : "0";
  }

  // Per chi usa un lettore di schermo: "Fante di picche", non "J ♠ ♠ J ♠".
  const RANK_KEYS = { J: "rank.jack", Q: "rank.queen", K: "rank.king", A: "rank.ace" };
  const SUIT_KEYS = { H: "suit.hearts", D: "suit.diamonds", C: "suit.clubs", S: "suit.spades" };

  function cardName(rank, suit) {
    if (!SUIT_KEYS[suit]) return "?";
    return t("card.name", { rank: RANK_KEYS[rank] ? t(RANK_KEYS[rank]) : rank, suit: t(SUIT_KEYS[suit]) });
  }

  /** @param as  solo per il Matto gia' giocato: "J" o "F", come lo ha giocato chi l'aveva */
  function cardEl(code, classes = "", as = null) {
    const special = specialOf(code);
    if (special) return specialEl(code, special, classes, as);
    const { rank, suit } = parseCode(code);
    const task = isTaskCard(code);
    const el = document.createElement("div");
    const court = COURT.has(rank);
    el.className = "card " + (RED.has(suit) ? "red " : "") + (court ? "court " : "") + (task ? "task " : "") + classes;
    el.dataset.card = code;
    el.dataset.suit = suit; // per lo stile "quattro colori"
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", task ? t("card.task", { name: cardName(rank, suit) }) : cardName(rank, suit));
    const symbol = SUITS[suit] || "?";
    el.innerHTML =
      (court ? figureSvg(rank, suit) + VOLTI.figura(rank) : `<span class="pip">${VOLTI.seme(suit)}</span>`) +
      `<span class="ix"><b>${rank}</b>${VOLTI.seme(suit)}</span>` +
      `<span class="corner"><span>${rank}</span><span>${symbol}</span></span>` +
      `<span class="pip-big">${symbol}</span>` +
      `<span class="corner br"><span>${rank}</span><span>${symbol}</span></span>` +
      (task ? '<span class="disc task-mark" aria-hidden="true">★</span>' : "");
    return el;
  }

  /* Re, regina e fante disegnati (i simboli fig-* in index.html): li mostra lo
   * stile "Carte con le figure", con gli altri stili restano nascosti. */
  function figureSvg(rank, suit) {
    return '<svg class="figure" viewBox="0 0 100 145" aria-hidden="true" focusable="false">' +
      `<use href="#fig-${rank}"/><use href="#fig-medal-${suit}"/></svg>`;
  }

  /** Nella campagna, le carte del compito della missione: si vedono in mano e sul tavolo. */
  function isTaskCard(code) {
    const mission = runMission();
    return !!(mission && Array.isArray(mission.marked) && mission.marked.includes(code));
  }

  function specialEl(code, kind, classes, as) {
    const [nameKey, descKey] = SPECIAL_TEXT[kind];
    const el = document.createElement("div");
    el.className = `card special sp-${kind} ` + classes;
    el.dataset.card = code;
    el.setAttribute("role", "img");
    const played = kind === "M" && (as === "J" || as === "F") ? as : null;
    el.setAttribute("aria-label", played
      ? t("card.special_as", { name: t(nameKey), as: t(SPECIAL_TEXT[played][0]) })
      : t("card.special", { name: t(nameKey), desc: t(descKey) }));
    const icon = SPECIAL_ICONS[kind];
    el.innerHTML =
      `<span class="corner">${icon}</span>` +
      `<span class="sp-face">${icon}<span class="sp-name">${escapeHtml(t(nameKey))}</span></span>` +
      `<span class="corner br">${icon}</span>` +
      (played ? `<span class="sp-as sp-as-${played}">${escapeHtml(t(SPECIAL_TEXT[played][0]))}</span>` : "");
    return el;
  }

  function suitHtml(code) {
    const symbol = SUITS[code] || "?";
    return `<span class="suit${RED.has(code) ? " red" : ""}">${symbol}</span>`;
  }

  function backEl(classes = "") {
    const el = document.createElement("div");
    el.className = "card back " + classes;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", t("card.back"));
    return el;
  }

  /* ---------------------------------------------------------- iniziali -- */

  // Ogni giocatore ha un tondo con l'iniziale. Il colore viene dal nome, quindi
  // e' sempre lo stesso per lo stesso nome; il tuo e' d'oro.
  const AVATAR_TONES = 6;

  function initialOf(name) {
    const first = Array.from(String(name || "").trim())[0];
    return first ? first.toLocaleUpperCase() : "?";
  }

  function avatarClass(name, self) {
    if (self) return "disc avatar self";
    let hash = 0;
    for (const ch of String(name || "")) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return "disc avatar av-" + (hash % AVATAR_TONES);
  }

  /* -------------------------------------------------------- trasporto -- */

  /* La UI non sa con chi sta parlando. Di default apre un WebSocket verso il
   * server Python; sulla versione statica (GitHub Pages) la pagina installa in
   * window.TRANS_TRANSPORT un trasporto peer-to-peer che parla lo stesso
   * identico protocollo. Da qui in giu' il codice e' lo stesso. */

  const websocketTransport = {
    create(handlers) {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${location.host}/ws`);
      let over = false;
      ws.onopen = () => handlers.onOpen();
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        // Un errore definitivo (per esempio: l'host ti ha escluso) chiude per sempre,
        // come nella versione peer-to-peer: niente tentativi di rientro.
        if (msg && msg.type === "error" && msg.fatal) {
          over = true;
          ws.close();
          handlers.onClose({ fatal: true, message: msg.message });
          return;
        }
        handlers.onMessage(msg);
      };
      ws.onclose = () => { if (!over) handlers.onClose(); };
      return {
        send(message) {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
        },
        close() {
          ws.close();
        },
      };
    },
  };

  /* Collegarsi puo' richiedere qualche secondo, e puo' anche non riuscire mai.
   * Senza questo, chi preme il bottone vede la pagina immobile e non sa se
   * stia succedendo qualcosa. */
  function setBusy(message) {
    const status = $("homeStatus");
    if (status) {
      status.textContent = message;
      status.hidden = false;
    }
    $("homeError").hidden = true;
    $("btnCreate").disabled = true;
    $("btnJoin").disabled = true;
  }

  function clearBusy() {
    const status = $("homeStatus");
    if (status) status.hidden = true;
    $("btnCreate").disabled = false;
    $("btnJoin").disabled = false;
  }

  /** @param lostAt  da quando si prova a rientrare a un tavolo gia' aperto; 0 se e' un ingresso */
  function connect(room, name, lostAt = 0) {
    clearTimeout(app.retryTimer);
    app.offline = false;
    app.wantConnection = true;
    app.room = room || "";
    app.name = name || app.name;
    store.set("name", app.name);
    setBusy(app.room ? t("home.looking", { room: app.room }) : t("home.opening"));

    const transport = window.TRANS_TRANSPORT || websocketTransport;
    app.link = transport.create({
      room: app.room || null,
      name: app.name,
      playerId: app.playerId || null,
      lostAt,

      onOpen: () => {
        lostAt = 0;
        app.retry = 500;
        $("connBanner").hidden = true;
        send({
          type: "join",
          room: app.room || null,
          name: app.name,
          player_id: app.playerId || null,
          secret: app.secret || null,
          look: visibleLook(),
        });
      },

      onMessage: handleMessage,

      onClose: (reason) => {
        app.link = null;
        if (!app.wantConnection) return;
        // Alcune chiusure non hanno senso da riprovare: stanza inesistente,
        // host che ha chiuso la scheda, partita gia' cominciata.
        if (reason && reason.fatal) {
          app.wantConnection = false;
          app.state = null;
          store.set("room", "");
          $("connBanner").hidden = true;
          showScreen("home");
          clearBusy();
          const text = reason.message ? tr(reason.message) : t("conn.closed");
          showHomeError(text);
          toast(text, "error");
          return;
        }
        $("connBanner").hidden = false;
        const since = lostAt || Date.now();
        app.retryTimer = setTimeout(() => {
          if (app.wantConnection) connect(app.room, app.name, since);
        }, app.retry);
        app.retry = Math.min(app.retry * 2, RECONNECT_MAX);
      },
    });
  }

  /** Il tavolo altrui che si e' lasciato senza toccare «Esci», se e' di poco fa. */
  function lastRoom() {
    try {
      const [room, at] = JSON.parse(store.get("room", "[]"));
      return typeof room === "string" && Date.now() - at < LAST_ROOM_MS ? room : "";
    } catch {
      return "";
    }
  }

  function send(message) {
    if (app.link) app.link.send(message);
  }

  function handleMessage(msg) {
    // Un errore nel disegno non deve arrivare al tavolo: li' varrebbe come un collegamento
    // caduto, e al posto di chi gioca si siederebbe un bot.
    try {
      receive(msg);
    } catch (err) {
      noteError(err);
      console.error(err);
    }
  }

  function receive(msg) {
    // Una missione non e' un tavolo a cui tornare: niente id, segreto o codice salvati.
    if (msg.type === "welcome") app.cueLive = false;
    if (msg.type === "welcome" && (app.run || app.offline)) { clearBusy(); return; }
    if (msg.type === "campaign_result") {
      if (app.run && msg.mission === app.run.mission) (app.run.daily ? dailyResult : missionResult)(msg);
      return;
    }
    if (msg.type === "campaign_progress") {
      if (app.run && msg.mission === app.run.mission) missionProgress(msg);
      return;
    }
    if (msg.type === "climb_result") {
      if (climbPlaying() && msg.k === app.run.k) climbResult(msg);
      return;
    }
    if (msg.type === "climb_progress") {
      if (climbPlaying() && msg.k === app.run.k) climbProgress(msg);
      return;
    }
    if (msg.type === "welcome") {
      app.playerId = msg.player_id;
      // Un host con codice vecchio non lo manda: allora non c'e' niente da presentare.
      app.secret = typeof msg.secret === "string" ? msg.secret : "";
      // Solo un tavolo altrui: il proprio finisce con la pagina, non ci si puo' tornare.
      if (app.room) store.set("room", JSON.stringify([app.room, Date.now()]));
      app.room = msg.room;
      app.name = msg.name;
      store.set("pid", msg.player_id);
      store.set("secret", app.secret);
      store.set("name", msg.name);
      history.replaceState(null, "", "#" + msg.room);
      clearBusy();
      return;
    }
    if (msg.type === "error") {
      clearBusy();
      const text = tr(msg.message);
      toast(text, "error");
      showHomeError(text);
      return;
    }
    if (msg.type === "state") { app.state = msg; render(); saveGame(); return; }
  }

  /* La partita di un tavolo nella pagina si salva a ogni mossa: il telefono puo' chiudere
   * l'app quando vuole, e riaprendola si continua da li'. Prima si disegna: uno stato che
   * non si riesce a mostrare non va ripreso. La mano guidata e i tavoli in rete no. */
  const savedGame = () => {
    try { return JSON.parse(store.get("saved", "null")); } catch { return null; }
  };
  function saveGame() {
    if (!app.link || !app.link.save) return;
    const table = app.link.save();
    const { climb, daily, mission } = app.run || {};
    store.set("saved", table ? JSON.stringify({ climb, daily: daily && daily.date, mission, table }) : "");
  }

  /** Riprende la partita salvata, se c'e' e si apre. */
  function resumeGame() {
    const saved = savedGame();
    if (!saved || !window.TRANS_TRANSPORT) return false;
    store.set("saved", ""); // se riprendendola qualcosa si rompe, la prossima volta si riparte puliti
    try {
      if (saved.climb) {
        app.climbRun = activeClimb();
        if (app.climbRun && app.climbRun.inTable) startClimbTable(saved.table);
      } else if (saved.daily) startDaily(saved.daily, saved.table);
      else if (saved.mission) startMission(saved.mission, saved.table);
      else openPageTable({ local: true, resume: saved.table }, "");
    } catch (err) {
      noteError(err);
      app.link = null;
      app.run = null;
      app.offline = false;
    }
    if (!app.link) return false;
    toast(t("toast.resumed"));
    return true;
  }

  /** Via dal tavolo: una partita lasciata con «Esci» non si riprende. */
  function closeTable() {
    if (app.link && app.link.save) store.set("saved", "");
    if (app.link) app.link.close();
    app.link = null;
  }

  /* ------------------------------------------------------------ render -- */

  function render() {
    const state = app.state;
    if (!state) {
      const view = app.view === "campaign" || app.view === "daily" || app.view === "climb" ? app.view : "home";
      showScreen(view);
      if (view === "campaign") renderCampaign();
      if (view === "daily") renderDaily();
      if (view === "climb") renderClimb();
      return;
    }
    showScreen(state.screen);
    $("btnLeave").hidden = false;
    // La mano guidata non conta nelle statistiche: e' a copione.
    if (state.game && !state.tutorial) trackStats(state);
    if (state.screen === "lobby") renderLobby(state);
    else renderGame(state);
    app.cueLive = true;
  }

  // Chi ospita il tavolo fa da arbitro: se il telefono spegne lo schermo la
  // pagina si ferma e la partita finisce per tutti. Finche' si e' a un tavolo
  // lo schermo resta acceso. Il blocco cade da solo quando la pagina va in
  // secondo piano, quindi va richiesto di nuovo al ritorno.
  let wakeLock = null;
  let wakeLockPending = false;

  async function keepAwake(on) {
    try {
      if (!on) {
        const lock = wakeLock;
        wakeLock = null;
        if (lock) await lock.release();
        return;
      }
      if (wakeLock || wakeLockPending || !navigator.wakeLock) return;
      wakeLockPending = true;
      try {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => { wakeLock = null; });
      } finally {
        wakeLockPending = false;
      }
    } catch { /* non supportato o negato: si gioca lo stesso */ }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") keepAwake(!$("screenLobby").hidden || !$("screenGame").hidden);
  });

  function showScreen(which) {
    keepAwake(which === "lobby" || which === "game");
    $("screenHome").hidden = which !== "home";
    $("screenCampaign").hidden = which !== "campaign";
    $("screenDaily").hidden = which !== "daily";
    $("screenClimb").hidden = which !== "climb";
    $("screenLobby").hidden = which !== "lobby";
    $("screenGame").hidden = which !== "game";
    document.documentElement.classList.toggle("at-table", which === "game");
    document.documentElement.classList.toggle("at-home", which === "home");
    if (which !== "game") { toggleMenu(false); toggleScores(false); }
    $("btnMenuStyle").hidden = which !== "game" || !campaignAvailable();
    $("topbarInfo").hidden = which === "home" || which === "campaign" || which === "daily" || which === "climb";
    // A un tavolo la barra serve al gioco: Personalizza c'e' in home e nella campagna.
    $("btnStyle").hidden = !campaignAvailable() || !(which === "home" || which === "campaign");
    if (which !== "game") {
      setFelt(null);
      markTurn(false);
      // La prossima partita parte con le carte distribuite, anche se ricomincia dal round 1.
      app.dealtRound = null;
      app.trickShown = [];
      // Fuori dal tavolo di gioco nessun pannello deve restare aperto: dopo
      // "Torna alla lobby" quello della fine partita copriva la lobby e non
      // lasciava toccare niente. In partita li decide renderGame.
      hideOverlays();
    }
    // Le scelte della Partita speciale si fanno in lobby: a partita iniziata il riquadro si chiude.
    if (which !== "lobby") $("specialOverlay").hidden = true;
    if (which !== "game") document.documentElement.classList.remove("climb-hud");
    if (which === "home" || which === "campaign" || which === "daily" || which === "climb") {
      $("btnLeave").hidden = true;
      // Il riquadro del giocatore si apre anche dalla lobby: si chiude solo uscendo.
      closePlayer();
    }
  }

  function hideOverlays() {
    ["bidPanel", "mattoPanel", "resultOverlay", "endOverlay", "tutorialEndOverlay"].forEach((id) => { $(id).hidden = true; });
    app.pendingMatto = null;
    $("handStatus").hidden = false;
    closeLastTrick();
  }

  /* --- lobby --- */

  /** Il primo cartellino in alto fuori dalle missioni: tavolo, bot o Partita speciale. */
  function tableChip(state) {
    if (!app.offline) return t("chip.table", { room: state.room });
    return state.special ? t("chip.special") : t("chip.offline");
  }

  function renderLobby(state) {
    $("chipRoom").textContent = tableChip(state);
    $("chipRoom").classList.remove("spare");
    $("chipRoom").hidden = false;
    $("chipGoal").hidden = true;
    $("chipRound").textContent = tr(state.mode_label);
    $("chipTrump").innerHTML = th("chip.trump", { suitHtml: suitHtml("H") });
    $("chipMod").hidden = true;
    $("lobbyCode").textContent = state.room;
    renderSpecialChoice(state);

    const list = $("seatList");
    list.innerHTML = "";
    state.seats.forEach((seat) => {
      const row = document.createElement("li");
      row.className = "seat-row";
      const avatar = document.createElement("span");
      avatar.className = avatarClass(seat.name, seat.id === state.you);
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = initialOf(seat.name);
      row.appendChild(avatar);
      // Nome sopra ed etichette sotto: la scheda resta stretta e i posti
      // stanno in due colonne.
      const text = document.createElement("span");
      text.className = "seat-text";
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = seat.name;
      text.appendChild(who);
      const tags = document.createElement("span");
      tags.className = "seat-tags";
      if (seat.is_bot) tags.appendChild(tag(t("tag.bot", { level: levelLabel(seat.bot_level) })));
      if (seat.is_host) tags.appendChild(tag("host", "host"));
      if (seat.id === state.you) tags.appendChild(tag(t("tag.you")));
      if (!seat.is_bot && !seat.connected) tags.appendChild(tag("offline", "off"));
      // Il titolo vinto nella campagna, se lo mostra: solo id noti, testo nostro.
      // Va per ultimo perche' e' l'unico che si accorcia se non c'e' posto.
      const title = lookName("title", seat.look && seat.look.title);
      if (title) tags.appendChild(tag(title, "title-tag"));
      text.appendChild(tags);
      row.appendChild(text);

      if (state.is_host && seat.is_bot) {
        const kick = document.createElement("button");
        kick.className = "kick";
        kick.type = "button";
        kick.title = t("seat.remove");
        kick.textContent = "×";
        kick.onclick = () => send({ type: "remove_player", player_id: seat.id });
        row.appendChild(kick);
      }
      // Una persona: nasconderne i messaggi, segnalarla e, per l'host, escluderla.
      if (!seat.is_bot && seat.id !== state.you) {
        const more = document.createElement("button");
        more.className = "kick more";
        more.type = "button";
        more.title = t("player.open", { name: seat.name });
        more.setAttribute("aria-label", more.title);
        more.textContent = "⋯";
        more.onclick = () => openPlayer({ id: seat.id, name: seat.name });
        row.appendChild(more);
      }
      list.appendChild(row);
    });

    // I posti liberi restano disegnati: si vede quanti ne mancano, e un bot in
    // piu' riempie un posto gia' al suo posto invece di allungare la lista.
    const free = state.max_players - state.seats.length;
    for (let i = 0; i < free; i++) {
      const row = document.createElement("li");
      row.className = "seat-row empty";
      const avatar = document.createElement("span");
      avatar.className = "disc avatar";
      avatar.setAttribute("aria-hidden", "true");
      row.appendChild(avatar);
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = t("seat.free");
      row.appendChild(who);
      list.appendChild(row);
    }
    $("seatCount").textContent = t("lobby.players", {
      n: num(state.seats.length), max: num(state.max_players),
    });

    document.querySelectorAll("#botControls .ghost").forEach((b) => {
      b.disabled = !state.is_host || free <= 0;
      b.hidden = !state.bot_levels.includes(b.dataset.level); // il server Python non ha l'asso
    });
    document.querySelectorAll("#modeControls .mode").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === state.mode);
      b.disabled = !state.is_host;
    });

    // Presente solo nella versione peer-to-peer: la partita vive nella scheda
    // dell'host, e va detto a chi la sta tenendo aperta.
    const hostNote = $("p2pHostNote");
    if (hostNote) hostNote.hidden = !state.is_host || app.offline;
    // Offline il tavolo e' solo tuo: niente codice ne' link d'invito da passare.
    $("lobbyCode").hidden = app.offline;
    $("lobbyShare").hidden = app.offline;
    $("lobbyOpen").hidden = !!state.locked;
    $("lobbyLocked").hidden = !state.locked;
    $("btnLock").hidden = !state.is_host || app.offline;
    $("btnLock").textContent = t(state.locked ? "lobby.unlock" : "lobby.lock");

    const enough = state.seats.length >= state.min_players;
    $("btnStart").disabled = !state.is_host || !enough;
    const bots = state.seats.filter((s) => s.is_bot).length;
    $("lobbyHint").textContent = !state.is_host
      ? t("lobby.wait_host")
      : !enough
        ? t("lobby.need", { n: num(state.min_players) })
        : bots
          ? t("lobby.ready_bots", { n: state.seats.length })
          : t("lobby.ready_free", { n: state.seats.length, free });
  }

  /* --- Partita speciale: le scelte della lobby --- */

  /** Le scelte del tavolo, solo id noti: arrivano dal tavolo e finiscono nel DOM. */
  function specialChoice(state) {
    const raw = state && state.special;
    if (!raw) return null;
    const known = (list, ids) => ids.filter((id) => Array.isArray(list) && list.includes(id));
    return { cards: known(raw.cards, Object.keys(SPECIAL_TEXT)), modifiers: known(raw.modifiers, Object.keys(MODIFIER_TEXT)) };
  }

  function renderSpecialChoice(state) {
    const choice = specialChoice(state);
    $("specialControls").hidden = !choice;
    if (!choice) { $("specialOverlay").hidden = true; return; }
    const cards = choice.cards.length
      ? choice.cards.map((kind) => t(SPECIAL_TEXT[kind][0])).join(", ")
      : t("lobby.special_no_cards");
    const n = choice.modifiers.length;
    const mods = n === 0 ? t("lobby.special_no_mods")
      : n === 1 ? t("lobby.special_mods_one") : t("lobby.special_mods", { n });
    $("specialSummary").textContent = t("lobby.special_summary", { cards, mods });
    $("btnSpecialOpen").disabled = !state.is_host;
    if (!$("specialOverlay").hidden) fillSpecial(state);
  }

  function openSpecial() {
    if (!app.state || !specialChoice(app.state)) return;
    fillSpecial(app.state);
    $("specialOverlay").hidden = false;
  }

  /** Un interruttore per carta e per modificatore, ognuno con la sua regola accanto. */
  function fillSpecial(state) {
    const choice = specialChoice(state);
    if (!choice) return;
    const option = (box, list, id, [nameKey, descKey], icon, field) => {
      const on = list.includes(id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "special-option" + (on ? " on" : "");
      btn.setAttribute("aria-pressed", String(on));
      btn.disabled = !state.is_host;
      btn.innerHTML =
        `<span class="opt-icon${icon ? " sp-" + id : ""}" aria-hidden="true">${icon || "✦"}</span>` +
        `<span class="opt-copy"><b>${escapeHtml(t(nameKey))}</b><span>${escapeHtml(t(descKey))}</span></span>` +
        `<span class="disc opt-check" aria-hidden="true">${on ? "✓" : ""}</span>`;
      btn.onclick = () => {
        const next = { cards: [...choice.cards], modifiers: [...choice.modifiers] };
        next[field] = on ? next[field].filter((x) => x !== id) : [...next[field], id];
        store.set("special", JSON.stringify(next));
        send({ type: "set_special", cards: next.cards, modifiers: next.modifiers });
      };
      box.appendChild(btn);
    };
    const cards = $("specialCards");
    cards.innerHTML = "";
    for (const kind of Object.keys(SPECIAL_TEXT)) option(cards, choice.cards, kind, SPECIAL_TEXT[kind], SPECIAL_ICONS[kind], "cards");
    const mods = $("specialMods");
    mods.innerHTML = "";
    for (const kind of Object.keys(MODIFIER_TEXT)) option(mods, choice.modifiers, kind, MODIFIER_TEXT[kind], null, "modifiers");
  }

  /** Le scelte dell'ultima Partita speciale, per ritrovarle alla prossima. */
  function savedSpecial() {
    try {
      const saved = JSON.parse(store.get("special", "null"));
      return saved && typeof saved === "object" ? saved : true;
    } catch {
      return true;
    }
  }

  function tag(text, extra = "") {
    const el = document.createElement("span");
    el.className = "pill tag " + extra;
    el.textContent = text;
    return el;
  }

  /* --- partita --- */

  function seatPosition(offset, total) {
    const angle = (90 + (offset * 360) / total) * (Math.PI / 180);
    return { x: 50 + 40 * Math.cos(angle), y: 50 + 36 * Math.sin(angle) };
  }

  function renderGame(state) {
    const g = state.game;
    const me = g.you;
    app.coach = state.tutorial || null;

    // In missione al posto del codice del tavolo c'e' l'obiettivo, sempre davanti:
    // toccandolo si vede come stanno andando obiettivo e stelle.
    const mission = runMission();
    // Alla scalata il cartellino d'avorio dice i punti di adesso, la soglia e le vite; non si tocca.
    const climbing = climbPlaying();
    $("chipGoal").hidden = !(mission || climbing);
    $("chipRoom").hidden = !!mission;
    $("chipGoal").classList.toggle("static", climbing);
    document.documentElement.classList.toggle("climb-hud", climbing);
    if (climbing) {
      $("chipGoal").removeAttribute("aria-haspopup");
      fillClimbChip();
    } else {
      $("chipGoal").setAttribute("aria-haspopup", "dialog");
      $("chipGoal").removeAttribute("aria-label");
    }
    if (mission) {
      $("chipGoal").textContent = "🎯 " + L(mission.goal.text);
      $("chipGoal").title = t("camp.goals_hint");
    } else if (!climbing) {
      $("chipRoom").textContent = app.coach ? t("tut.guide") : tableChip(state);
    }
    // Alla guida niente numero del round e niente «Esci»: c'e' «Salta», nel suo riquadro.
    $("chipRound").hidden = !!app.coach;
    if (app.coach) $("btnLeave").hidden = true;
    setFelt(state.felt);
    $("chipRound").textContent = t("chip.round", {
      n: num(g.round.number), total: num(g.round.total), title: tr(g.round.title),
    });
    const trumpChip = $("chipTrump");
    trumpChip.innerHTML = g.round.trump
      ? th("chip.trump", { suitHtml: suitHtml(g.round.trump) })
      : th("chip.no_trump");
    // Partita speciale: il modificatore del round resta scritto in alto per tutto il round.
    const modText = modifierText(g.round.modifier);
    trumpChip.classList.toggle("hot", !g.round.trump || modifierKind(g.round.modifier) === "trump");
    $("chipMod").hidden = !modText;
    $("chipMod").textContent = modText ? t("mod.chip", { name: t(modText[0]) }) : "";
    $("chipMod").title = modText ? t(modText[1]) : "";
    // Sul telefono non ci stanno tutti: il cartellino del tavolo cede il posto.
    $("chipRoom").classList.toggle("spare", !!modText);
    $("menuRoom").textContent = tableChip(state);

    // Presa chiusa e turno che arriva: si sentono qui, una volta sola.
    const held = app.heldSignature;
    const view = trickView(g);
    const wonTrick = app.cueLive && app.heldSignature !== held && view.winner !== null && view.winner === me;
    const mine = myTurnNow(g);
    const turnStarts = app.cueLive && mine && !app.myTurn;
    markTurn(mine);
    // Chi prende la presa apre la prossima: il suono della presa vale anche come turno.
    if (wonTrick) later("trick", 280);
    if (turnStarts) {
      if (!wonTrick) feel.play("turn");
      feel.buzz("turn");
    }
    renderPeople(g, me, view, app.heldSignature !== held ? view.winner : null);
    renderSign(g);
    renderSeats(g, me);
    renderChat(state);
    renderTrick(g, me);
    renderCenter(g);
    renderHand(g);
    renderScores(g, me);
    rememberMatto(g);
    renderLog(g, state.chat);
    renderOverlays(state, g);
    renderCoach(g);
    $("btnLastTrick").hidden = !g.last_trick;
    $("btnRoundLast").hidden = !g.last_trick;
  }

  /* -------------------------------------------------------------- la scena -- */

  // Il disegno intorno al tavolo (scena.js) e i volti (volti.js). L'ambiente si sceglie in
  // Personalizza e vale solo qui: agli altri non si manda niente.
  const { SCENA, VOLTI } = window;
  const SCENE_NAMES = { estate: "scene.estate", circolo: "scene.circolo" };
  const sceneId = () => (SCENA.AMBIENTI.includes(store.get("scena")) ? store.get("scena") : SCENA.AMBIENTI[0]);
  // La scena si misura sul riquadro del tavolo: un browser che non lo sa fare tiene il tavolo di prima.
  const sceneWorks = () => !window.CSS || !window.CSS.supports || window.CSS.supports("width", "1cqw");

  /** L'ambiente scelto; in modalita' ufficio nessuno. */
  function applyScene() {
    const root = document.documentElement;
    if (app.office || !sceneWorks()) delete root.dataset.scena;
    else root.dataset.scena = sceneId();
    const g = app.state && app.state.game;
    if (g) { drawScene(g.players.length - 1); renderOverlays(app.state, g); }
    drawHome();
    renderProfile();
  }

  /** Sfondo e tavolo: un disegno grande, che si rifa' solo quando cambia. */
  function drawScene(opponents) {
    const key = sceneId() + ":" + opponents;
    if (app.scene === key) return;
    app.scene = key;
    $("scenaBack").innerHTML = SCENA.dietro(sceneId(), opponents);
    $("scenaTable").innerHTML = SCENA.tavolo(sceneId());
    for (const n of [1, 2, 3, 4, 5, 6]) $("screenGame").classList.toggle("con-" + n, n === opponents);
  }

  /** Mette in un riquadro i figli nuovi, lasciando dov'erano quelli rimasti uguali. A ogni mossa cambiano
   *  una carta e due targhette: rifare anche le altre, disegnate, e' quasi tutto il lavoro del telefono. */
  function putChildren(box, fresh) {
    const old = Array.from(box.children);
    fresh.forEach((el, i) => {
      if (!old[i]) box.appendChild(el);
      else if (!old[i].isEqualNode(el)) box.replaceChild(el, old[i]);
      else { old[i].onclick = el.onclick; old[i].onkeydown = el.onkeydown; } // i gesti di adesso, non quelli di prima
    });
    for (const el of old.slice(fresh.length)) box.removeChild(el);
  }

  const setVars = (el, vars) => { for (const [name, value] of Object.entries(vars)) el.style.setProperty("--" + name, String(value)); };

  /** Il busto di qualcuno, coi suoi colori. */
  function personEl(face, vars = {}) {
    const el = document.createElement("div");
    el.className = "persona";
    el.innerHTML = '<div class="alone"></div>' + VOLTI.svg(face, "");
    for (const [name, value] of Object.entries(VOLTI.colori(face))) el.style.setProperty(name, value);
    setVars(el, vars);
    return el;
  }

  /** In un tondo la faccia di chi porta questo nome, la stessa che vedono gli altri al tavolo; fuori
   *  dalla scena l'iniziale. */
  function putFace(el, name) {
    if (!document.documentElement.dataset.scena) { el.textContent = initialOf(name); return; }
    const face = VOLTI.ospite(name);
    el.innerHTML = VOLTI.svg(face, "calm");
    for (const [prop, value] of Object.entries(VOLTI.colori(face))) el.style.setProperty(prop, value);
  }

  /** La home nell'ambiente scelto: il tavolo, del colore che hai scelto, e chi ti aspetta con le carte in mano. */
  function drawHome() {
    const scene = document.documentElement.dataset.scena || "";
    const { felt } = loadLook();
    if (felt) $("screenHome").dataset.felt = felt;
    else delete $("screenHome").dataset.felt;
    if (scene && app.homeScene !== scene) {
      app.homeScene = scene;
      $("homeBack").innerHTML = SCENA.dietro(scene, 0, "h-");
      $("homeTable").innerHTML = SCENA.tavolo(scene, "h-");
      $("homePeople").innerHTML = "";
      $("homeFans").innerHTML = "";
      app.homePeople = SCENA.casa().map(({ volto, umore, carte, ...place }) => {
        const el = personEl(volto, place);
        el.dataset.mood = umore;
        $("homePeople").appendChild(el);
        const fan = document.createElement("div");
        fan.className = "mazzo";
        fan.innerHTML = SCENA.ventaglio(carte);
        setVars(fan, place);
        $("homeFans").appendChild(fan);
        return el;
      });
    }
    if (scene && !app.blinkTimer) blinkLater();
  }

  /** Dove sta un posto (0 sei tu, poi gli avversari da sinistra), per il palco largo e per quello
   *  stretto di chi gioca in verticale. */
  function placeVars(offset, places) {
    const wide = places.largo[offset - 1], tall = places.stretto[offset - 1];
    return { x: wide.x, y: wide.y, t: wide.t, w: wide.w, l: wide.larga, xx: tall.x, yy: tall.y, tt: tall.t, ww: tall.w, ll: tall.larga };
  }

  /** Le persone al tavolo. I busti restano gli stessi da un ridisegno all'altro: cambiano solo
   *  l'umore, il turno e chi se n'e' andato.
   *  @param winner  il posto di chi ha appena preso (il suo busto fa un salto), o null */
  function renderPeople(g, me, view, winner) {
    const total = g.players.length;
    const anchor = me == null ? 0 : me;
    drawScene(total - 1);
    const faces = SCENA.facce(g.players);
    const key = JSON.stringify([faces, anchor]);
    if (app.peopleKey !== key) {
      app.peopleKey = key;
      const places = SCENA.posti(total - 1);
      $("scenaPeople").innerHTML = "";
      $("scenaSelf").innerHTML = "";
      app.people = faces.map((face, i) => {
        const offset = (i - anchor + total) % total;
        const el = personEl(face, offset ? placeVars(offset, places) : {});
        $(offset ? "scenaPeople" : "scenaSelf").appendChild(el);
        return el;
      });
    }
    g.players.forEach((p, i) => {
      const el = app.people[i];
      el.dataset.mood = SCENA.umore(p, { fase: g.phase, tipo: g.round.kind, vince: view.winner === i });
      el.classList.toggle("turno", !!p.is_turn);
      el.classList.toggle("assente", !p.is_bot && p.connected === false);
    });
    if (winner !== null && app.people[winner] && !reducedMotion()) {
      app.people[winner].animate(
        [{ translate: "0 0" }, { translate: "0 -9px", offset: .35 }, { translate: "0 2px", offset: .65 }, { translate: "0 0" }],
        { duration: 600, easing: "cubic-bezier(.3, 0, .3, 1)" });
    }
    if (!app.blinkTimer) blinkLater();
  }

  /** Ogni tanto qualcuno sbatte le palpebre. Uno alla volta e con un timer: un'animazione che non
   *  finisce, dentro un disegno, farebbe lavorare il telefono a tavolo fermo. */
  function blinkLater() {
    app.blinkTimer = setTimeout(() => {
      app.blinkTimer = null;
      const people = !$("screenGame").hidden ? app.people : !$("screenHome").hidden ? app.homePeople : [];
      if (!people.length || !document.documentElement.dataset.scena) return; // riparte dal prossimo ridisegno
      const el = people[Math.floor(Math.random() * people.length)];
      const eyes = el && el.dataset.mood !== "happy" && el.querySelector(".eyes"); // chi ha gli occhiali da sole no
      if (eyes && document.visibilityState === "visible" && !reducedMotion()) {
        eyes.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.08)" }, { transform: "scaleY(1)" }], 170);
      }
      blinkLater();
    }, 1400 + Math.random() * 2600);
  }

  /** In alto fra le persone: a che round si e', con quante carte e quale briscola. */
  function renderSign(g) {
    const trump = g.round.trump;
    const rule = modifierKind(g.round.modifier);
    // Nella nota solo le regole che contano mentre si gioca: la briscola diversa e' gia' accesa qui
    // accanto, «senza impiccato» riguarda le dichiarazioni e sta sul panno finche' si fanno.
    // Il buio conta solo finche' si dichiara (e li' lo dice la domanda): cede il posto a una regola.
    const mod = rule === "trump" || rule === "no_hook" ? null : modifierText(g.round.modifier);
    const kind = g.round.kind === "misere" || (g.round.kind === "blind" && !mod) ? tr(g.round.kind_label) : "";
    const note = mod ? t("mod.chip", { name: t(mod[0]) }) : kind;
    const strange = !trump || rule === "trump";
    $("tableSign").innerHTML =
      // Alla mano guidata niente numero del round: ce n'e' uno solo.
      (app.coach ? "" : `<div class="ins-round"><span>${th("center.round", { n: num(g.round.number), total: num(g.round.total) })}</span>` +
        `<span class="ins-carte">${th(Number(g.round.cards) === 1 ? "center.cards_one" : "center.cards", { n: num(g.round.cards) })}</span></div>`) +
      `<div class="ins-briscola${strange ? " strana" : ""}">` +
      (trump
        ? VOLTI.seme(trump, "seme-" + trump) + `<span>${escapeHtml(t("sign.trump"))}<span class="sr-only"> ${escapeHtml(SUIT_KEYS[trump] ? t(SUIT_KEYS[trump]) : "")}</span></span>`
        : `<span>${escapeHtml(t("chip.no_trump"))}</span>`) + "</div>" +
      (note ? `<div class="ins-nota">${escapeHtml(note)}</div>` : "");
  }

  /** I tasti tondi del telefono: il menu al posto della barra, il cassetto di punteggio e diario. */
  function toggleMenu(open = !$("btnMenu").classList.contains("aperto")) {
    $("btnMenu").classList.toggle("aperto", open);
    $("btnMenu").setAttribute("aria-expanded", String(open));
    $("topbarActions").classList.toggle("aperto", open);
  }

  function toggleScores(open = !$("screenGame").classList.contains("cassetto")) {
    const inside = $("sidebar").contains(document.activeElement);
    $("screenGame").classList.toggle("cassetto", open);
    $("btnScores").setAttribute("aria-expanded", String(open));
    // Chi usa la tastiera o la voce entra nel cassetto, e chiudendolo torna al tasto che l'ha aperto.
    if (open) $("btnCloseScores").focus();
    else if (inside) $("btnScores").focus();
  }

  /* ------------------------------------------------------- mano guidata -- */

  // Le frasi di ogni passo (tutorial.js), scritte per intero cosi' i18n.mjs le trova.
  // La seconda, in oro, dice cosa fare.
  const TUTORIAL_TEXT = {
    tricks: ["tut.tricks", "tut.tricks_do"],
    trump: ["tut.trump", "tut.trump_do"],
    hook: ["tut.hook", "tut.hook_do"],
    bid: ["tut.bid", "tut.bid_do"],
    confirm: ["tut.bid", "tut.confirm_do"],
    playing: ["tut.bid"], // dichiarato: giocano i bot
    follow: ["tut.follow", "tut.follow_do"],
    taken: ["tut.taken", "tut.taken_do"],
    ruff: ["tut.ruff", "tut.ruff_do"],
    stop: ["tut.stop", "tut.stop_do"],
    points: ["tut.stop", "tut.stop_do"], // dietro al riquadro dei punti
    end: ["tut.stop", "tut.stop_do"],
  };

  /** I nomi dei due bot, come {a} e {b} nelle frasi della guida. */
  const coachNames = (g) => ({ a: g.players[1].name, b: g.players[2].name });

  /** La guida, al posto del punteggio: le frasi del passo, la barra e «Avanti». */
  function renderCoach(g) {
    const step = app.coach;
    $("screenGame").classList.toggle("tut", !!step);
    $("coach").hidden = !step;
    if (!step) return;
    const id = step.id === "bid" && app.pendingBid === step.bid ? "confirm" : step.id;
    const box = $("coachText");
    box.innerHTML = "";
    for (const key of TUTORIAL_TEXT[id] || []) {
      const line = document.createElement("p");
      line.className = "coach-text";
      suitText(line, t(key, coachNames(g)));
      box.appendChild(line);
    }
    $("coachBar").style.width = Math.round((100 * step.n) / step.of) + "%";
    $("btnCoachNext").hidden = !step.next;
  }

  function renderSeats(g, me) {
    app.seatPos = {};
    const total = g.players.length;
    const anchor = me == null ? 0 : me;
    const places = SCENA.posti(total - 1);
    // Il gettone di una presa appena fatta salta una volta sola.
    const seen = app.tricksSeen;
    app.tricksSeen = g.players.map((p) => p.tricks);

    putChildren($("seatsRing"), g.players.map((p, i) => {
      const offset = ((i - anchor) % total + total) % total;
      const pos = seatPosition(offset, total);
      const el = document.createElement("div");
      el.className = "player-seat" + (p.is_turn ? " turn" : "") + (i === me ? " self" : "");
      el.style.setProperty("--x", pos.x + "%");
      el.style.setProperty("--y", pos.y + "%");
      // Il posto nella scena: il tuo e' in basso, gli altri dietro al tavolo.
      if (offset) {
        pos.scene = placeVars(offset, places);
        setVars(el, Object.fromEntries(Object.entries(pos.scene).map(([name, value]) => ["s" + name, value])));
        if (places.largo[offset - 1].due) el.classList.add("due");
        // In verticale nome e conto vanno su due righe dove i vicini sono stretti, e per chi ha un
        // titolo o un nome lungo.
        const long = String(p.name).length > 11;
        if (long) el.classList.add("lunga");
        if (places.stretto[offset - 1].due || long || (p.look && p.look.title)) el.classList.add("due-v");
        if (places.stretto[offset - 1].sotto) el.classList.add("sotto");
        if (total > 3 && offset === 1) el.classList.add("primo");
        if (total > 3 && offset === total - 1) el.classList.add("ultimo");
      } else el.classList.add("basso");
      if (p.id) app.seatPos[p.id] = pos;

      const marks = [];
      if (p.is_dealer) marks.push(`<span class="dot dealer" title="${escapeHtml(t("seat.dealer"))}">◆</span>`);

      // Chi e' uscito resta al tavolo col suo nome e i suoi punti, ma deve
      // vedersi che al posto suo sta giocando il computer.
      const replaced = !p.is_bot && p.connected === false;
      if (replaced) el.classList.add("replaced");
      // In inglese «1 pt», non «1 pts».
      const one = Math.abs(p.score) === 1;
      const who = p.is_bot
        // Sui telefoni resta il livello: «bot ·» toglieva il posto al numero di carte (style.css).
        ? escapeHtml(t("tag.bot", { level: levelLabel(p.bot_level) })).replace(/^bot · /, '<span class="bot-word">$&</span>')
        : replaced
          ? th(one ? "seat.left_one" : "seat.left", { score: num(p.score) })
          : th(one ? "seat.score_one" : "seat.score", { score: num(p.score) });

      const bid = renderBidBadge(g, p);
      const title = lookName("title", p.look && p.look.title);
      if (title) el.classList.add("look-" + p.look.title);
      const fresh = g.phase !== "bidding" && seen.length === total && p.tricks > seen[i];
      el.innerHTML =
        (offset ? SCENA.ventaglio(p.cards_left) : `<span class="tocca" aria-hidden="true">${escapeHtml(t("hand.your_turn"))}</span>`) +
        `<div class="targa">` +
        `<span class="${avatarClass(p.name, i === me)}" aria-hidden="true">${escapeHtml(initialOf(p.name))}</span>` +
        `<div class="seat-body">` +
        `<div class="nm">${escapeHtml(p.name)} ${marks.join("")}</div>` +
        (title ? `<div class="seat-title">${escapeHtml(title)}</div>` : "") +
        (replaced ? `<div class="seat-title via" aria-hidden="true">${escapeHtml(t("seat.bot_in"))}</div>` : "") +
        `<div class="meta">${who}${p.cards_left ? th("seat.cards", { n: num(p.cards_left) }) : ""}</div>` +
        `</div>` + bid + `</div>` +
        SCENA.gettoni(p.bid_hidden ? null : p.bid, p.tricks, { misere: g.round.kind === "misere", nuovo: fresh });
      // Toccando una persona si apre il suo riquadro (anche da tastiera). I bot no.
      if (i !== me && !p.is_bot && p.id) {
        el.classList.add("tappable");
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", t("player.open", { name: p.name }));
        const open = () => openPlayer({ id: p.id, name: p.name });
        el.onclick = open;
        el.onkeydown = (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          open();
        };
      }
      return el;
    }));
  }

  function renderBidBadge(g, p) {
    if (g.round.kind === "misere") {
      const cls = p.tricks > 0 ? "over" : "done";
      // Solo il numero, come nel gettone di sempre: «3 prese» era largo e troncava nome e carte.
      const label = escapeHtml(t("bid.tricks", { n: num(p.tricks) }));
      return `<div class="bid-badge ${cls}" title="${label}"><span aria-hidden="true">${num(p.tricks)}</span><span class="sr-only">${label}</span></div>`;
    }
    // Dichiarazioni coperte: si vede che ha dichiarato e quante prese ha fatto, non quante ne ha dette.
    if (p.bid_hidden) {
      const shown = g.phase === "bidding" ? "?" : `${num(p.tricks)}/?`;
      return `<div class="bid-badge covered" title="${escapeHtml(t("bid.hidden_title"))}">${shown}</div>`;
    }
    if (p.bid === null || p.bid === undefined) {
      return g.phase === "bidding" ? `<div class="bid-badge">…</div>` : "";
    }
    let cls = "";
    if (g.phase !== "bidding") cls = p.tricks === p.bid ? "done" : p.tricks > p.bid ? "over" : "";
    return `<div class="bid-badge ${cls}">${num(p.tricks)}/${num(p.bid)}</div>`;
  }

  function trickView(g) {
    if (g.trick.length) { app.heldSignature = ""; return { plays: g.trick, winner: null }; }
    if (g.last_trick) {
      const signature = JSON.stringify(g.last_trick);
      // Nella mano guidata la presa resta finche' non si tocca «Avanti»; poi vola
      // subito da chi l'ha vinta.
      const hold = !!(app.coach && app.coach.hold);
      const released = !hold && app.heldUntil === Infinity && signature === app.heldSignature;
      if (signature !== app.heldSignature || released) {
        app.heldSignature = signature;
        app.heldUntil = hold ? Infinity : Date.now() + (released ? COLLECT_MS : TRICK_HOLD_MS);
        clearTimeout(app.holdTimer);
        clearTimeout(app.collectTimer);
        if (!hold) {
          app.holdTimer = setTimeout(render, app.heldUntil - Date.now() + 40);
          // Un ridisegno anche poco prima della fine: le carte partono verso chi ha preso.
          if (!released) app.collectTimer = setTimeout(render, TRICK_HOLD_MS - COLLECT_MS);
        }
      }
      if (Date.now() < app.heldUntil) {
        return { plays: g.last_trick.plays, winner: g.last_trick.winner };
      }
    }
    return { plays: [], winner: null };
  }

  function renderTrick(g, me) {
    const area = $("trickArea");
    const view = trickView(g);
    const total = g.players.length;
    const anchor = me == null ? 0 : me;

    // Piu' siamo, meno spazio angolare c'e' fra un posto e l'altro: le carte
    // vanno spinte verso l'esterno, se no si accavallano.
    const spread = total <= 4 ? 0.44 : 0.44 + (total - 4) * 0.055;

    // Gli ultimi istanti di una presa chiusa: le carte volano al posto di chi l'ha
    // vinta. Se intanto si ridisegna, l'animazione riparte da dove era arrivata.
    const now = Date.now();
    const collectFrom = app.heldUntil - COLLECT_MS;
    const collecting = view.winner !== null && view.winner !== undefined && now >= collectFrom;
    const target = collecting
      ? seatPosition(((view.winner - anchor) % total + total) % total, total)
      : null;

    // Nella scena ogni posto ha il suo spazio sulla riga delle carte, e la carta parte da chi la
    // gioca: dal petto di chi sta di fronte, dalla tua mano se sei tu.
    const slots = SCENA.presa(total - 1);
    const places = SCENA.posti(total - 1);
    const from = (offset) => (offset
      ? { x: places.largo[offset - 1].x, y: places.largo[offset - 1].y - 253, xx: places.stretto[offset - 1].x, yy: places.stretto[offset - 1].y - 290 }
      : null);
    const mySlot = $("mySlot");
    const waiting = me != null && g.legal_cards.length > 0 && !(view.winner !== null && view.winner !== undefined);
    mySlot.hidden = !waiting;
    if (waiting) {
      setVars(mySlot, { sx: slots[0].x, sy: slots[0].y, k: SCENA.scalaPresa(total - 1) });
      mySlot.innerHTML = g.lead_suit
        ? `<span>${escapeHtml(t("slot.lead"))}</span>${VOLTI.seme(g.lead_suit, "seme-" + g.lead_suit)}`
        : `<span>${escapeHtml(t("slot.you_lead"))}</span>`;
    }

    const shown = [];
    let fresh = 0;
    const cards = view.plays.map((play, n) => {
      const offset = ((play.player - anchor) % total + total) % total;
      const seat = seatPosition(offset, total);
      // Solo l'ultima carta giocata cade sul panno: le altre ci sono gia'.
      const key = play.player + ":" + play.card;
      shown.push(key);
      const motion = collecting ? "collect" : app.trickShown.includes(key) ? "still" : "";
      const el = cardEl(play.card, (play.player === view.winner ? "winning " : "") + motion, play.as);
      // Dal centro verso chi l'ha giocata; il CSS la stringe in verticale dove il
      // panno e' basso (telefono in orizzontale).
      el.style.setProperty("--dx", ((seat.x - 50) * spread).toFixed(2));
      el.style.setProperty("--dy", ((seat.y - 50) * spread).toFixed(2));
      el.style.setProperty("--rot", ((n * 7) % 13 - 6) + "deg");
      const slot = slots[offset], start = from(offset) || { x: 0, y: 150, xx: 0, yy: 190 };
      setVars(el, {
        sx: slot.x, sy: slot.y, sr: slot.r + "deg", k: SCENA.scalaPresa(total - 1),
        fx: start.x - slot.x, fy: start.y - slot.y, gx: start.xx - slot.x, gy: start.yy - slot.y,
      });
      if (collecting) {
        el.style.setProperty("--to-x", target.x + "%");
        el.style.setProperty("--to-y", target.y + "%");
        const to = from(((view.winner - anchor) % total + total) % total) || { x: -390, y: 150, xx: -210, yy: 150 };
        setVars(el, { wx: to.x - slot.x, wy: to.y - slot.y, vx: to.xx - slot.x, vy: to.yy - slot.y });
        el.style.setProperty("--t0", -(now - collectFrom) + "ms");
      }
      if (motion === "") fresh++;
      // Quella caduta per ultima ora e' ferma: e' la stessa, non va rifatta.
      if (motion === "still" && area.children[n]) area.children[n].classList.add("still");
      return el;
    });
    putChildren(area, cards);
    app.trickShown = shown;
    if (fresh && app.cueLive) feel.play("card");
  }

  function renderCenter(g) {
    const center = $("tableCenter");
    const view = trickView(g);
    const mod = view.plays.length ? "" : modifierLine(g);
    // Sul telefono, col modificatore, il numero del round lascia il posto al suo nome.
    center.classList.toggle("with-mod", !!mod);
    // Nella scena il numero del round sta gia' in alto: qui restano solo i round speciali e le loro
    // regole, e solo finche' si dichiara.
    center.classList.toggle("muto", g.phase !== "bidding" || (g.round.kind === "normal" && !mod));
    if (view.plays.length) { center.innerHTML = ""; return; }
    const label = g.round.kind === "normal" ? "" : g.round.kind_label;
    center.innerHTML = (label
      ? `${escapeHtml(tr(label))}<span class="sub">${th("center.cards", { n: num(g.round.cards) })}</span>`
      : `<span class="sub">${th("center.round", { n: num(g.round.number), total: num(g.round.total) })}</span>`) +
      mod;
  }

  /** La regola del modificatore del round, come HTML; per la briscola diversa dice il seme. */
  function modifierRule(g) {
    const text = modifierText(g.round.modifier);
    if (!text) return "";
    return modifierKind(g.round.modifier) === "trump" && g.round.trump
      ? th("mod.trump_round", { suitHtml: suitHtml(g.round.trump) })
      : escapeHtml(t(text[1]));
  }

  /** Partita speciale: il modificatore del round al centro del panno, con la sua regola. */
  function modifierLine(g) {
    const text = modifierText(g.round.modifier);
    if (!text) return "";
    return `<span class="mod-line">${escapeHtml(t("mod.chip", { name: t(text[0]) }))}</span><span class="mod-rule">${modifierRule(g)}</span>`;
  }

  function renderHand(g) {
    const hand = $("hand");
    const active = document.activeElement;
    const focused = active && active.dataset && hand.contains(active) ? active.dataset.card : null;
    const status = $("handStatus");

    // A ogni round le carte arrivano dal mazzo; al buio, si girano quando tutti
    // hanno dichiarato. I ridisegni intanto non le fanno ripartire: --t0 dice
    // quanto dell'animazione e' gia' passato.
    const now = Date.now();
    const round = num(g.round.number);
    if (app.dealtRound !== round) {
      app.dealtRound = round;
      app.dealAt = now;
      app.blindRound = null;
    }
    if (g.hand_hidden) app.blindRound = round;
    else if (app.blindRound === round) {
      app.blindRound = null;
      app.revealAt = now;
    }
    const motion = now - app.dealAt < DEAL_MS ? "deal" : now - app.revealAt < REVEAL_MS ? "reveal" : "";
    const since = motion === "deal" ? now - app.dealAt : now - app.revealAt;
    const count = g.hand_hidden ? g.round.cards : g.hand.length;
    hand.style.setProperty("--n", String(Math.max(count, 1)));
    // Nella scena la riga sopra la mano serve mentre si dichiara: chi parla, o la regola del round.
    status.classList.toggle("dichiara", g.phase === "bidding" && !(myTurnToBid(g) && !modifierText(g.round.modifier)));
    // Il ventaglio: le carte ai lati ruotano e scendono un poco.
    const fan = (el, i) => {
      const off = i - (count - 1) / 2;
      const step = Math.min(4, 26 / Math.max(count, 1));
      el.style.setProperty("--fan", (off * step).toFixed(2) + "deg");
      el.style.setProperty("--arc", (off * off * 0.018).toFixed(3));
      el.style.setProperty("--off", off.toFixed(1));
      el.style.setProperty("--i", String(i));
      if (motion) el.style.setProperty("--t0", -since + "ms");
    };

    if (g.hand_hidden) {
      putChildren(hand, Array.from({ length: g.round.cards }, (_, i) => {
        const back = backEl(motion === "deal" ? "deal" : "");
        fan(back, i);
        return back;
      }));
      status.innerHTML = th("hand.blind");
      return;
    }

    const legal = new Set(g.legal_cards);
    const myTurn = g.phase === "playing" && legal.size > 0;
    // La mano guidata indica una carta: solo quella si illumina e si gioca.
    const wanted = app.coach && app.coach.card;
    hand.classList.toggle("coaching", !!wanted);
    putChildren(hand, g.hand.map((code, i) => {
      const playable = legal.has(code) && (!wanted || code === wanted);
      const picked = code === app.pendingMatto ? "picked " : "";
      const target = wanted === code ? " coach-target" : "";
      const el = cardEl(code, (myTurn ? (playable ? "playable " : "blocked ") : "") + picked + motion + target);
      fan(el, i);
      if (myTurn && playable) {
        el.onclick = () => playFromHand(code, false);
        // Da tastiera: Tab porta sulle carte giocabili, Invio o spazio le giocano.
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.onkeydown = (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          playFromHand(code, true);
        };
      }
      return el;
    }));
    // Una carta rifatta perde il fuoco: chi gioca da tastiera deve restare dov'era, e al turno
    // dopo ritrovarsi sulla prima giocabile invece di ripartire col Tab dalla barra in alto.
    const able = Array.from(hand.children).filter((el) => el.tabIndex === 0);
    const again = able.find((el) => el.dataset.card === focused);
    const lost = !document.activeElement || document.activeElement === document.body;
    if (again && again !== document.activeElement) again.focus();
    else if (!again && able.length && app.handByKeyboard && lost) able[0].focus();

    status.innerHTML = handStatusText(g, myTurn);
  }

  /** Una carta dalla mano. Il Matto prima chiede quanto vale: Jolly o Fuga. */
  function playFromHand(code, byKeyboard) {
    app.handByKeyboard = byKeyboard;
    if (specialOf(code) === "M") {
      app.pendingMatto = code;
      render();
      if (byKeyboard) $("btnMattoJolly").focus();
      return;
    }
    app.pendingMatto = null;
    send({ type: "play", card: code });
  }

  function playMatto(as) {
    const card = app.pendingMatto;
    if (!card) return;
    app.pendingMatto = null;
    $("mattoPanel").hidden = true;
    $("handStatus").hidden = false;
    send({ type: "play", card, as });
  }

  function cancelMatto() {
    if (!app.pendingMatto) return;
    app.pendingMatto = null;
    if (app.state) render();
  }

  function handStatusText(g, myTurn) {
    if (g.phase === "game_over") return th("hand.game_over");
    if (g.phase === "round_over") return th("hand.round_over");
    const actor = g.players.find((p) => p.is_turn);
    if (g.phase === "bidding") {
      if (!myTurnToBid(g)) {
        return th("hand.waiting", { name: actor ? actor.name : "…" });
      }
      // Il pannello sopra dice gia' "quante prese?": qui ricordiamo la briscola.
      const cards = g.round.trump
        ? th("hand.cards_trump", { suitHtml: suitHtml(g.round.trump) })
        : th("hand.cards_no_trump");
      // Partita speciale: sul telefono la regola del modificatore al centro non
      // ci sta, e la si legge qui mentre si dichiara (il CSS sceglie quale riga).
      const text = modifierText(g.round.modifier);
      if (!text) return cards;
      const hint = th("mod.hint", { name: t(text[0]), ruleHtml: modifierRule(g) });
      return `<span class="mod-hint">${hint}</span><span class="cards-hint">${cards}</span>`;
    }
    if (myTurn) {
      const lead = g.lead_suit
        ? th("hand.lead", { suitHtml: suitHtml(g.lead_suit) })
        : th("hand.you_lead");
      return `<span class="pill gold turn-badge">${th("hand.your_turn")}</span>` + lead;
    }
    return th("hand.plays", { name: actor ? actor.name : "…" });
  }

  function myTurnToBid(g) {
    return g.phase === "bidding" && g.legal_bids.length > 0;
  }

  /** Tocca a me, che sia da dichiarare o da giocare. */
  function myTurnNow(g) {
    return g.legal_bids.length > 0 || g.legal_cards.length > 0;
  }

  /* Il turno va gridato in tre posti: il tavolo, la riga sopra la mano e il
   * titolo della scheda — perche' spesso si sta guardando un'altra finestra. */
  function markTurn(mine) {
    app.myTurn = mine;
    $("screenGame").classList.toggle("your-turn", mine);
    let wanted;
    if (app.office) wanted = mine ? `(1) ${t("office.title")}` : t("office.title");
    else wanted = mine ? t("title.turn") : t("title.idle");
    if (document.title !== wanted) document.title = wanted;
  }

  /* ------------------------------------------------------ modalita' ufficio */

  function applyMode() {
    const root = document.documentElement;
    if (app.office) root.dataset.mode = "office";
    else delete root.dataset.mode;

    // Prima i testi della pagina nella lingua scelta, poi, in ufficio, quelli
    // neutri al loro posto: marchio e titolone della home, che si leggono da lontano.
    I18N.apply(document);
    document.querySelectorAll("[data-office-key]").forEach((el) => {
      const translated = el.hasAttribute("data-i18n");
      if (app.office) {
        if (!translated && el.dataset.gameHtml === undefined) el.dataset.gameHtml = el.innerHTML;
        el.textContent = t(el.dataset.officeKey);
      } else if (!translated && el.dataset.gameHtml !== undefined) {
        el.innerHTML = el.dataset.gameHtml;
        delete el.dataset.gameHtml;
      }
    });

    document.querySelector('link[rel="icon"]').href = app.office ? OFFICE_ICON : GAME_ICON;
    if (hasOffice) $("btnOffice").textContent = app.office ? t("top.office_off") : t("top.office");
    applyScene();
    markTurn(app.myTurn);
  }

  function setOffice(on) {
    if (!hasOffice) return;
    app.office = on;
    store.set("office", on ? "1" : "0");
    applyMode();
    applyFeel();
  }

  /* ------------------------------------------------ suoni e vibrazione -- */

  // feel.js: suoni sintetizzati e vibrazione. Gli interruttori stanno in
  // Personalizza; accesi finche' non si spengono, in ufficio sempre muti.
  const feel = window.FEEL || { play: () => false, buzz: () => false, configure() {}, canVibrate: () => false };
  const FEEL_KEYS = { sound: "btnSound", haptics: "btnHaptics" };

  function applyFeel() {
    feel.configure({ sound: store.get("sound") !== "0", haptics: store.get("haptics") !== "0", office: app.office });
    for (const [key, id] of Object.entries(FEEL_KEYS)) {
      const on = store.get(key) !== "0";
      $(id).classList.toggle("active", on);
      $(id).setAttribute("aria-pressed", String(on));
    }
    $("btnHaptics").hidden = !feel.canVibrate();
  }

  function toggleFeel(key) {
    const on = store.get(key) === "0";
    store.set(key, on ? "1" : "0");
    applyFeel();
    // Accendendo si sente com'e': e' anche la prova del volume.
    if (on && key === "sound") feel.play("turn");
    if (on && key === "haptics") feel.buzz("turn");
  }

  /** Un suono fra poco: quando la carta e' atterrata o la stella si accende. */
  function later(name, ms) {
    setTimeout(() => feel.play(name), ms);
  }

  const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Quando si accendono le stelle dell'esito: i ritardi di .result-stars .lit in style.css.
  const STAR_AT = [150, 450, 750];

  /** All'esito: un tintinnio per stella mentre si accende, poi il premio. */
  function cueResult() {
    const result = app.run && app.run.result;
    if (!result) return;
    const lit = [result.goal, ...(result.stars || [])].map((on, i) => (on ? i : -1)).filter((i) => i >= 0 && i < STAR_AT.length);
    // Con meno animazioni le stelle compaiono insieme: un tintinnio solo.
    if (reducedMotion()) {
      if (lit.length) feel.play("star");
    } else {
      lit.forEach((i) => later("star", STAR_AT[i] + 150));
    }
    if (!$("campResultPrize").hidden) later("unlock", reducedMotion() ? 300 : 950);
  }

  function renderScores(g, me) {
    putChildren($("scoreTable"), g.standings.map((row, i) => {
      const tr = document.createElement("tr");
      if (me != null && g.players[me] && g.players[me].id === row.id) tr.className = "me";
      tr.innerHTML =
        `<td class="rank">${i + 1}.</td>` +
        `<td>${escapeHtml(row.name)}</td>` +
        `<td class="pts">${num(row.score)}</td>`;
      return tr;
    }));
  }

  /** Chi ha vinto, dalla classifica: "Vince Anna con 113 punti", pareggi compresi. */
  function winnerText(g) {
    const standings = Array.isArray(g.standings) ? g.standings : [];
    if (!standings.length) return "";
    const best = Math.max(...standings.map((s) => Number(s.score) || 0));
    const names = standings.filter((s) => (Number(s.score) || 0) === best).map((s) => String(s.name));
    if (names.length === 1) return t("end.winner", { name: names[0], points: num(best) });
    const list = new Intl.ListFormat(I18N.lang(), { type: "conjunction" }).format(names);
    return t("end.winners", { names: list, points: num(best) });
  }

  // La riga che il motore scrive a fine partita ("Vince Anna (113 punti)"): nel
  // diario la si riscrive dalla classifica, come nella schermata finale.
  const GAME_OVER_LINE = /^Partita finita\. Vince .*\.$/s;
  const ROUND_LINE = /^Round (\d+)\/\d+ — /;
  const RED_SIGN = /[♥♦]\uFE0E/;
  const RED_SIGNS = /[♥♦]\uFE0E/g;

  /** Come e' stato giocato il Matto in ogni round: il tavolo lo mostra, il diario no. */
  function rememberMatto(g) {
    // Una partita nuova riparte dal primo round: quello che si sapeva non vale piu'.
    if (g.round_index < app.mattoRound) app.mattoAs = {};
    app.mattoRound = g.round_index;
    for (const play of [...g.trick, ...(g.last_trick ? g.last_trick.plays : [])]) {
      if (play.card.startsWith("*M") && play.as) app.mattoAs[g.round.number] = play.as;
    }
  }

  /** Scrive un testo con cuori e quadri rossi, come sulle carte. */
  function suitText(el, text) {
    if (RED_SIGN.test(text)) el.innerHTML = escapeHtml(text).replace(RED_SIGNS, '<span class="red-suit">$&</span>');
    else el.textContent = text;
  }

  function renderLog(g, chat) {
    const box = $("log");
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const lines = [];
    const over = g.phase === "game_over" ? winnerText(g) : "";
    // Ogni riga sta nel round aperto dall'ultima "Round N/T" sopra di lei; quelle
    // prima della prima, nel round precedente.
    const opened = g.log.map((line) => ROUND_LINE.exec(line)).find(Boolean);
    let round = opened ? Number(opened[1]) - 1 : g.round.number;
    g.log.forEach((line) => {
      const head = ROUND_LINE.exec(line);
      if (head) round = Number(head[1]);
      const div = document.createElement("div");
      const text = over && GAME_OVER_LINE.test(line) ? t("log.game_over", { winner: over }) : tr(line, app.mattoAs[round]);
      suitText(div, text);
      lines.push(div);
    });
    const you = app.state ? app.state.you : null;
    (chat || []).forEach((c) => {
      if (c.id && blocked.has(c.id)) return; // chi legge ha scelto di non vederli
      const div = document.createElement("div");
      div.className = "chat-line";
      // Il nome di un altro apre il suo riquadro. Un host vecchio non manda l'id:
      // allora il nome resta solo testo.
      const other = c.id && c.id !== you;
      const who = document.createElement(other ? "button" : "b");
      who.textContent = c.name + ":";
      if (other) {
        who.type = "button";
        who.className = "chat-who";
        who.dataset.id = c.id; // due persone con lo stesso nome: righe uguali, riquadri diversi
        who.title = t("player.open", { name: c.name });
        who.onclick = () => openPlayer({ id: c.id, name: c.name });
      }
      const text = document.createElement("span");
      text.textContent = " " + chatText(c);
      div.appendChild(who);
      div.appendChild(text);
      lines.push(div);
    });
    // Il diario scorre: le righe uscite in alto se ne vanno, le altre restano dove sono.
    while (box.children[0] && lines[0] && !box.children[0].isEqualNode(lines[0])) box.removeChild(box.children[0]);
    putChildren(box, lines);
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  /* --- overlay --- */

  function renderOverlays(state, g) {
    const holding = trickView(g).plays.length > 0;

    // Dichiarazione
    const bidding = myTurnToBid(g);
    $("bidPanel").hidden = !bidding;
    if (bidding) {
      $("bidTitle").textContent = t(g.round.blind ? "bid.title_blind" : "bid.title");
      const declared = g.players.reduce((s, p) => s + (p.bid || 0), 0);
      // A dichiarazioni coperte chi ha gia' parlato ha bid null ma bid_hidden.
      const missing = g.players.filter((p) => p.bid === null && !p.bid_hidden).length - 1;
      const banned = g.forbidden_bid;
      const context = g.round.modifier === "hidden_bids"
        ? t("bid.ctx_hidden", { cards: num(g.round.cards) })
        : t(g.round.blind ? "bid.ctx_blind" : "bid.ctx", { cards: num(g.round.cards), declared: num(declared) });
      $("bidSub").textContent = banned === null || banned === undefined
        ? context + (missing > 0 ? t(missing === 1 ? "bid.missing_one" : "bid.missing", { n: missing }) : "")
        : context + t("bid.banned", { banned: num(banned), cards: num(g.round.cards) });

      // Il numero vietato resta visibile, barrato: sparire e basta confonde.
      const legal = new Set(g.legal_bids);
      if (app.pendingBid !== null && !legal.has(app.pendingBid)) app.pendingBid = null;

      const grid = $("bidGrid");
      grid.innerHTML = "";
      // Nella mano guidata si tocca solo il numero indicato, quando tocca a quello.
      grid.classList.toggle("coaching", !!app.coach && app.coach.id === "bid");
      for (let value = 0; value <= g.round.cards; value++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = value;
        if (legal.has(value)) {
          // Un click sceglie soltanto: a dichiarare ci pensa il secondo passo.
          if (value === app.pendingBid) btn.className = "chosen";
          if (mayBid(value)) {
            btn.onclick = () => {
              app.pendingBid = app.pendingBid === value ? null : value;
              render();
              app.bidAt = Date.now(); // dopo il disegno: conta da quando «Confermo» si vede
            };
          } else {
            btn.disabled = true;
          }
        } else {
          btn.disabled = true;
          btn.className = "banned";
          btn.title = t("bid.banned_title", { value, cards: num(g.round.cards) });
        }
        if (app.coach && app.coach.bid === value && app.pendingBid !== value) btn.className = (btn.className + " coach-target").trim();
        grid.appendChild(btn);
      }
      renderBidConfirm(g);
    } else {
      app.pendingBid = null;
      $("bidConfirm").hidden = true;
    }

    // Il Matto toccato: finche' resta giocabile si sceglie come vale.
    if (app.pendingMatto && !g.legal_cards.includes(app.pendingMatto)) app.pendingMatto = null;
    $("mattoPanel").hidden = !app.pendingMatto;
    // La domanda e' gia' il pannello: la riga "tocca a te" spingerebbe su il panno.
    $("handStatus").hidden = !!app.pendingMatto;

    // Fine round. Alla guida, dopo i punti, al posto del riquadro c'e' la fine.
    const coach = app.coach;
    const ended = !!coach && coach.id === "end";
    const roundOver = g.phase === "round_over" && !holding && !ended;
    $("resultOverlay").hidden = !roundOver;
    if (!roundOver) hideAllScores();
    $("tutorialEndOverlay").hidden = !ended;
    if (g.phase !== "round_over") app.cuedRound = false;
    else if (roundOver && !app.cuedRound) {
      app.cuedRound = true;
      const row = g.last_result && g.players[g.you] && g.last_result.rows.find((r) => r.player_id === g.players[g.you].id);
      if (row && app.cueLive && row.delta > 0) { feel.play("hit"); feel.buzz("hit"); }
      else if (row && app.cueLive && row.delta < 0) feel.play("miss");
    }
    if (roundOver && g.last_result) {
      const modText = modifierText(g.round.modifier);
      $("resultTitle").textContent = modText
        ? t("res.title_mod", { n: num(g.last_result.round), title: tr(g.round.title), mod: t(modText[0]) })
        : t("res.title", { n: num(g.last_result.round), title: tr(g.round.title) });
      fillResultTable($("resultTable"), g.last_result.rows, g.round.kind === "misere");
      // Partita speciale: perche' i punti di questo round sono diversi dal solito.
      const kind = modifierKind(g.round.modifier);
      const note = kind === "first_last" ? t("res.first_last") + " " : kind === "double" ? t("res.double") + " " : "";
      $("resultHint").textContent = note + t("res.hint");
      // Mano guidata: la spiegazione dei punti, e «Avanti» al posto di «Prossimo round».
      $("resultHint").hidden = !!coach;
      $("btnNextRound").hidden = !!coach;
      $("tutorialNote").hidden = !coach;
      $("btnTutorialNext").hidden = !coach;
      if (coach) {
        $("resultTitle").textContent = t("tut.points_title");
        $("tutorialNote").textContent = t("tut.points", coachNames(g));
      }
      drawFinale("resultOverlay", "f-", coach ? null : roundView(g, note));
    }

    // Fine partita. In missione al suo posto c'e' l'esito della campagna.
    const over = g.phase === "game_over" && !app.run;
    $("endOverlay").hidden = !over;
    $("campResultOverlay").hidden = !(app.run && app.run.result);
    $("climbResultOverlay").hidden = !(climbPlaying() && app.run.done);

    if (over) {
      $("endWinner").textContent = winnerText(g);
      const rows = g.standings.map((s) => ({ name: s.name, total: s.score }));
      fillResultTable($("endTable"), rows, false, true);

      // Chi si e' scollegato durante la partita non torna al tavolo: se restano
      // in troppo pochi, rigiocare com'e' non si puo'.
      const staying = g.players.filter((p) => p.is_bot || p.connected !== false).length;
      const canReplay = state.is_host && staying >= state.min_players;
      $("btnRematch").disabled = !canReplay;
      $("btnNewGame").disabled = !state.is_host;
      $("endHint").textContent = !state.is_host
        ? t("end.wait")
        : canReplay
          ? t("end.same")
          : t("end.need", { n: num(state.min_players) });
      drawFinale("endOverlay", "e-", endView(g));
    }
  }

  /* --- la fine del round e della partita, nella scena --- */

  /** Il posto in classifica come si dice: «2º», «2nd». Chi ha gli stessi punti sta allo stesso posto. */
  const placeName = (scores, score) => {
    const n = 1 + scores.filter((s) => s > score).length;
    return I18N.lang() === "en" ? n + (["st", "nd", "rd"][n - 1] || "th") : n + "º";
  };

  /** «a 5 punti dalla Sfinge»: in italiano la preposizione si unisce all'articolo, che hanno solo i nomi dei bot. */
  function behind(p) {
    if (I18N.lang() !== "it") return p.name;
    const [, article, rest] = (p.is_bot && /^(Il |La |L')(.+)$/.exec(p.name)) || [];
    return article ? { "Il ": "dal ", "La ": "dalla ", "L'": "dall'" }[article] + rest : "da " + p.name;
  }

  /** Un punteggio, col segno meno vero; per i punti di un round anche col piu': «+15», «−10». */
  const score = (value) => num(value).replace("-", "\u2212");
  const signed = (value) => (Number(value) > 0 ? "+" : "") + score(value);

  /** Com'e' andato il round a chi guarda: la parola grande, la frase, e se e' da festeggiare. */
  function outcome(row, g) {
    const tricks = Number(row.tricks) || 0, bid = Number(row.bid) || 0;
    if (g.round.kind === "misere") {
      if (!tricks) return { good: true, word: t("fin.clean"), text: t("fin.clean_sub") };
      if (row.delta > 0) return { good: true, word: t("fin.sweep"), text: t("fin.sweep_sub", { points: num(row.delta) }) };
      return { good: false, word: t("fin.ouch"), text: t(tricks === 1 ? "fin.ouch_one" : "fin.ouch_sub", { n: num(tricks) }) };
    }
    return {
      good: bid === tricks,
      word: t(bid === tricks ? "fin.hit" : "fin.miss"),
      text: t(bid === 0 ? "fin.said_zero" : bid === 1 ? "fin.said_one" : "fin.said", { n: num(bid) }) +
        t(tricks === 0 ? "fin.took_zero" : tricks === 1 ? "fin.took_one" : "fin.took", { n: num(tricks) }),
    };
  }

  /** A che punto e' la partita per chi guarda, in una frase. */
  function standingLine(g, rows, mine) {
    const others = rows.filter((r) => r !== mine), ahead = others.filter((r) => r.total > mine.total);
    if (!ahead.length) {
      const gap = mine.total - Math.max(...others.map((r) => r.total));
      return t(!gap ? "fin.first_tie" : gap === 1 ? "fin.first_one" : "fin.first", { n: num(gap) });
    }
    const next = ahead.reduce((a, b) => (b.total < a.total ? b : a)), gap = next.total - mine.total;
    return t(gap === 1 ? "fin.behind_one" : "fin.behind", {
      pos: placeName(rows.map((r) => r.total), mine.total), n: num(gap),
      from: behind(g.players.find((p) => p.id === next.player_id) || next),
    });
  }

  // La sua frase per chi e' contento e per chi non lo e', a turno con quelle di tutti: chi sta a destra parla spesso.
  const BOT_SAYS = {
    ragioniere: ["fin.ragioniere_ok", "fin.ragioniere_no"], professoressa: ["fin.professoressa_ok", "fin.professoressa_no"],
    postino: ["fin.postino_ok", "fin.postino_no"], oracolo: ["fin.oracolo_ok", "fin.oracolo_no"],
    ingegnere: ["fin.ingegnere_ok", "fin.ingegnere_no"], pina: ["fin.pina_ok", "fin.pina_no"],
  };
  const ANY_BOT_SAYS = { ok: ["fin.sapevo", "fin.previsto"], no: ["say.prossima", "say.che_sfortuna", "say.ops"] };

  /** Gli altri, da quello alla tua sinistra: il volto e la targhetta di ognuno. */
  function aroundMe(g, plateOf) {
    const faces = SCENA.facce(g.players), total = g.players.length;
    return g.players.map((_, k) => (g.you + k) % total).map((i) => ({ face: faces[i], bot: !!g.players[i].is_bot, ...plateOf(g.players[i]) }));
  }

  /** La fine del round: quello che si disegna, gia' scritto nella lingua di chi legge. */
  function roundView(g, note) {
    const { rows, round } = g.last_result, me = g.players[g.you];
    const mine = me && rows.find((r) => r.player_id === me.id);
    if (!mine || rows.length !== g.players.length) return null;
    const misere = g.round.kind === "misere";
    const [hero, ...others] = aroundMe(g, (p) => {
      const row = rows.find((r) => r.player_id === p.id) || mine, tricks = Number(row.tricks) || 0;
      const ok = misere ? !tricks || row.delta > 0 : row.bid === row.tricks;
      return {
        name: p.name, ok, mood: ok ? "happy" : "sad", points: signed(row.delta), star: Number(row.bonus) > 0,
        sub: misere ? t(tricks === 1 ? "fin.tricks_one" : "fin.tricks", { n: num(tricks) }) : t("fin.of", { n: num(tricks), bid: num(row.bid) }),
      };
    });
    const last = Number(g.round.number) >= Number(g.round.total);
    // Uno dei bot dice la sua, se sotto le scritte non c'e' gia' la nota di una regola del round.
    const talkers = SCENA.finale(others.length).posti.map((place, i) => (place.parla && others[i].bot ? i : -1)).filter((i) => i >= 0);
    let says = null;
    if (!note && talkers.length) {
      const i = talkers[Number(round) % talkers.length], { face, ok } = others[i];
      const lines = [...(Object.hasOwn(BOT_SAYS, face) ? [BOT_SAYS[face][ok ? 0 : 1]] : []), ...ANY_BOT_SAYS[ok ? "ok" : "no"]];
      says = { i, text: t(lines[Math.floor(Number(round) / talkers.length) % lines.length]) };
    }
    return {
      ...outcome(mine, g), hero, others, says, note: note.trim(), label: $("resultTitle").textContent,
      goal: $("chipGoal").hidden ? "" : $("chipGoal").innerHTML,
      medal: { points: signed(mine.delta), label: t(Math.abs(mine.delta) === 1 ? "fin.points_one" : "fin.points"), ok: hero.ok },
      line: standingLine(g, rows, mine),
      buttons: [["next", t(last ? "fin.last" : "res.next")], ["table", t("fin.all")]],
    };
  }

  /** La fine della partita: in grande chi ha vinto (tu, se ci sei), gli altri dal secondo in giu'. */
  function endView(g) {
    const me = g.players[g.you];
    if (!me || g.standings.length !== g.players.length) return null;
    const rows = g.standings.map((s) => ({ id: s.id, total: Number(s.score) || 0 })), scores = rows.map((r) => r.total);
    const best = Math.max(...scores), winners = rows.filter((r) => r.total === best);
    const mine = rows.find((r) => r.id === me.id) || winners[0], hero = winners.includes(mine) ? mine : winners[0];
    const won = hero === mine, tie = winners.length > 1;
    const people = new Map(aroundMe(g, (p) => {
      const { total } = rows.find((r) => r.id === p.id) || mine;
      return { id: p.id, name: p.name, ok: true, me: p.id === me.id, mood: total === best ? "happy" : "calm", points: score(total), sub: rows.length > 4 ? placeName(scores, total) : t("fin.place", { pos: placeName(scores, total) }) };
    }).map((p) => [p.id, p]));
    return {
      good: won, word: tie ? t("fin.tie") : won ? t("fin.won") : t("fin.wins", { name: people.get(hero.id).name }),
      text: tie ? winnerText(g) + "."
        : won ? t("fin.won_sub", { points: score(best), n: num(best - Math.max(...scores.filter((s) => s < best))) })
          : t("fin.lost_sub", { points: score(best), pos: placeName(scores, mine.total), mine: score(mine.total) }),
      hero: people.get(hero.id), others: rows.filter((r) => r !== hero).map((r) => people.get(r.id)),
      says: null, note: "", label: t("end.title"), goal: "", medal: { points: score(best), label: t("fin.points"), ok: true }, line: $("endHint").textContent,
      buttons: [["rematch", t("end.rematch"), $("btnRematch").disabled], ["lobby", t("fin.lobby"), $("btnNewGame").disabled], ["home", t("fin.home")]],
    };
  }

  // I pulsanti del disegno fanno quello che fanno quelli della tabella di sempre.
  const FINALE_BUTTONS = { next: "btnNextRound", rematch: "btnRematch", lobby: "btnNewGame", home: "btnEndHome" };
  const showAllScores = () => $("resultOverlay").classList.add("tabella");

  /** Un pezzo della pagina: contenuto gia' protetto, misure per lo stile. */
  function piece(tag, cls, html = "", vars = {}) {
    const el = document.createElement(tag);
    el.className = cls;
    el.innerHTML = html;
    setVars(el, vars);
    return el;
  }

  /** Disegna la fine in un riquadro, o la toglie: allora si vede la tabella di sempre. Si rifa' solo se
   *  cambia qualcosa: quello che arriva intanto (una frase in chat) non fa ripartire le animazioni. */
  function drawFinale(id, prefix, data) {
    const view = document.documentElement.dataset.scena ? data : null;
    $(id).classList.toggle("con-finale", !!view);
    if (!view) { $(id).classList.remove("tabella"); return; }
    const key = JSON.stringify([sceneId(), view]);
    if (app.finali[id] === key) return;
    app.finali[id] = key;

    const { giu, lato, eroe, posti } = SCENA.finale(view.others.length);
    const scene = piece("div", "finale-scena"), ui = piece("div", "finale-ui");
    const inScene = (...pieces) => pieces.forEach((el) => scene.appendChild(el));
    const inUi = (...pieces) => pieces.forEach((el) => ui.appendChild(el));
    inScene(piece("div", "scena-dietro", SCENA.dietro(sceneId(), 0, prefix)));
    if (view.good) {
      const rain = piece("div", "coriandoli");
      SCENA.coriandoli().forEach(({ tipo, ...vars }) => rain.appendChild(piece("i", "c" + tipo, "", vars)));
      inScene(piece("div", "fuochi", SCENA.fuochi(sceneId())), rain);
    }
    const seat = (p, place, cls) => {
      const people = piece("div", "gente " + cls), el = personEl(p.face, place);
      el.dataset.mood = p.mood;
      el.classList.toggle("turno", cls === "eroe" && p.mood === "happy"); // la luce intorno
      people.appendChild(el);
      return people;
    };
    view.others.forEach((p, i) => inScene(seat(p, posti[i], "altri")));
    inScene(seat(view.hero, eroe, "eroe"), piece("div", "scena-tavolo", SCENA.tavolo(sceneId(), prefix)));

    const text = (s) => escapeHtml(s).replace(/^[+\u2212]/, "<i>$&</i>"); // il segno ha un carattere suo
    const plate = (p, place, cls = "") => piece("div", `esito ${p.ok ? "ok" : "no"}${p.me ? " io" : ""} ${cls}`,
      `<b>${escapeHtml(p.name)}</b><span>${escapeHtml(p.sub)}</span><em>${text(p.points)}${p.star ? "<u>★</u>" : ""}</em>`, place);
    const head = piece("div", `fin-testa ${view.good ? "ok" : "no"}${/[gjpqy]/.test(view.word) ? " coda" : ""}`, `<h2>${escapeHtml(view.word)}</h2><p>${escapeHtml(view.text)}</p>` + (view.note ? `<p class="fin-nota">${escapeHtml(view.note)}</p>` : ""));
    head.setAttribute("role", "status");
    inUi(piece("div", "fin-cima", `<span>${escapeHtml(view.label)}</span>` + (view.goal ? `<span>${view.goal}</span>` : "")), head);
    inUi(plate(view.hero, { x: eroe.x, t: eroe.t, larga: 170 }, "suo"));
    const lastSeat = posti.length - 1;
    view.others.forEach((p, i) => inUi(plate(p, posti[i], [posti[i].sotto && "sotto", i === 0 && "primo", i === lastSeat && "ultimo"].filter(Boolean).join(" "))));
    if (view.says) {
      const place = posti[view.says.i], down = view.others[view.says.i].mood === "sad" ? 7 : 0;
      inUi(piece("div", "fumetto", escapeHtml(view.says.text), { x: place.x, xx: place.xx, a: place.y - 1.11 * place.w + down, aa: place.yy - 1.11 * place.ww + down }));
    }
    const foot = piece("div", "fin-giu", `<div class="fin-medaglia ${view.medal.ok ? "ok" : "no"}"><b>${text(view.medal.points)}</b><span>${escapeHtml(view.medal.label)}</span></div><p>${escapeHtml(view.line)}</p>`);
    view.buttons.forEach(([what, label, off], i) => {
      const button = piece("button", i ? "fin-altro" : "fin-avanti", escapeHtml(label));
      button.type = "button";
      button.disabled = !!off;
      button.dataset.fa = what;
      button.onclick = what === "table" ? showAllScores : () => $(FINALE_BUTTONS[what]).click();
      foot.appendChild(button);
    });
    inUi(foot);

    const box = $(id === "endOverlay" ? "endFinale" : "roundFinale");
    box.innerHTML = "";
    box.classList.toggle("tanti", posti.length > 4);
    setVars(box, { fg: giu, fl: lato });
    box.appendChild(scene);
    box.appendChild(ui);
    // Una parola lunga («Vince La Professoressa!») si stringe, per finire prima della medaglia. La misura e' in
    // unita' della scena (il tuo busto ne e' largo 278, 236 in verticale): vale anche se poi si gira il telefono.
    const tall = box.offsetWidth < .85 * box.offsetHeight, unit = scene.querySelector(".eroe .persona").offsetWidth / (tall ? 236 : 278);
    const room = 452 * unit, wide = head.querySelector("h2").offsetWidth;
    if (room > 0 && wide > room) setVars(head, { strin: (room / wide).toFixed(3) });
  }

  const hideAllScores = () => $("resultOverlay").classList.remove("tabella");

  /* --- ultima presa --- */

  // Una foto al momento del tocco: se intanto se ne chiude un'altra, il
  // riquadro non cambia sotto gli occhi di chi sta leggendo.
  function openLastTrick(g) {
    if (!g.last_trick) return;
    app.lastTrick = {
      plays: g.last_trick.plays,
      winner: g.last_trick.winner,
      names: g.players.map((p) => p.name),
      me: g.you,
    };
    fillLastTrick();
    $("lastTrickOverlay").hidden = false;
  }

  function closeLastTrick() {
    $("lastTrickOverlay").hidden = true;
    app.lastTrick = null;
  }

  function fillLastTrick() {
    const shot = app.lastTrick;
    if (!shot) return;
    const box = $("lastTrickCards");
    box.innerHTML = "";
    shot.plays.forEach((play) => {
      const won = play.player === shot.winner;
      const figure = document.createElement("figure");
      if (won) figure.className = "winner-seat";
      figure.appendChild(cardEl(play.card, won ? "winning" : "", play.as));
      const caption = document.createElement("figcaption");
      caption.textContent = shot.names[play.player] ?? "?"; // il nome e' di un altro: mai come HTML
      figure.appendChild(caption);
      box.appendChild(figure);
    });
    $("lastTrickWinner").textContent = shot.winner === shot.me
      ? t("last.winner_you")
      : t("last.winner", { name: shot.names[shot.winner] ?? "?" });
  }

  /* --- chat: frasi pronte ed emoji, in una nuvoletta sopra chi parla --- */

  /** La frase nella lingua di chi legge. Senza un id noto (un host vecchio) resta il testo. */
  function chatText(c) {
    if (CHAT_EMOJI.includes(c.say)) return c.say;
    if (CHAT_SAYS.includes(c.say)) return t("say." + c.say);
    return c.text || "";
  }

  /** Solo con un'altra persona al tavolo: ai bot non si scrive. */
  function chatAllowed(state) {
    const people = (state && (state.game ? state.game.players : state.seats)) || [];
    return people.some((p) => p.id !== state.you && !p.is_bot);
  }

  function renderChat(state) {
    const allowed = chatAllowed(state);
    $("btnChat").hidden = !allowed;
    $("btnRoundChat").hidden = !allowed;
    if (!allowed) closeChat();
    // Le nuvolette solo per i messaggi nuovi: entrando, quelli vecchi stanno nel diario.
    if (app.chatRoom !== state.room) {
      app.chatRoom = state.room;
      app.chatSeen = null;
    }
    const chat = state.chat || [];
    const seen = app.chatSeen;
    app.chatSeen = chat.reduce((max, c) => Math.max(max, c.ts || 0), seen ?? 0);
    if (seen === null) return;
    const fresh = chat.filter((c) => c.ts > seen && c.id && !blocked.has(c.id));
    fresh.forEach(showBubble);
    const g = state.game;
    const meId = g && g.players && g.players[g.you] ? g.players[g.you].id : app.playerId;
    if (app.cueLive && fresh.some((c) => c.id !== meId)) feel.play("chat");
  }

  function showBubble(c) {
    const pos = app.seatPos[c.id];
    if (!pos) return;
    if (app.bubbles[c.id]) app.bubbles[c.id].remove();
    const el = document.createElement("div");
    // In alto sul tavolo la nuvoletta uscirebbe dal panno: va sotto il posto.
    el.className = "bubble" + (pos.y < 40 ? " below" : "") + (CHAT_EMOJI.includes(c.say) ? " emoji" : "");
    el.style.setProperty("--x", pos.x + "%");
    el.style.setProperty("--y", pos.y + "%");
    // Nella scena esce dal petto di chi parla, o sopra la tua testa.
    if (pos.scene) setVars(el, { sx: pos.scene.x, st: pos.scene.t, sxx: pos.scene.xx, stt: pos.scene.tt });
    else el.classList.add("mia");
    const who = document.createElement("span");
    who.className = "sr-only";
    who.textContent = c.name + ": ";
    const text = document.createElement("span");
    text.textContent = chatText(c);
    el.appendChild(who);
    el.appendChild(text);
    $("bubbles").appendChild(el);
    app.bubbles[c.id] = el;
    setTimeout(() => {
      el.remove();
      if (app.bubbles[c.id] === el) delete app.bubbles[c.id];
    }, BUBBLE_MS);
  }

  function openChat() {
    const button = (id, text, cls) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.textContent = text;
      b.onclick = () => sendSay(id);
      return b;
    };
    $("chatEmoji").innerHTML = "";
    CHAT_EMOJI.forEach((e) => $("chatEmoji").appendChild(button(e, e, "ghost say emoji")));
    $("chatSays").innerHTML = "";
    CHAT_SAYS.forEach((id) => $("chatSays").appendChild(button(id, t("say." + id), "ghost say")));
    $("chatOverlay").hidden = false;
  }

  function closeChat() {
    $("chatOverlay").hidden = true;
  }

  /** Manda l'id; il testo serve solo agli host vecchi, che leggono quello. */
  function sendSay(id) {
    closeChat();
    // Una seconda frase entro un secondo la scarta l'host (CHAT_GAP in chat.js).
    send({ type: "chat", say: id, text: CHAT_EMOJI.includes(id) ? id : t("say." + id) });
  }

  /* --- riquadro del giocatore: nascondere, segnalare, escludere --- */

  // Google Play chiede, a chi ha una chat, un modo per bloccare e segnalare chi la
  // usa male. Qui: nascondere i suoi messaggi (solo per te), segnalarlo a chi
  // sviluppa il gioco e, se hai creato il tavolo, escluderlo.
  function openPlayer(target) {
    app.player = target;
    fillPlayer();
    $("playerOverlay").hidden = false;
  }

  function closePlayer() {
    $("playerOverlay").hidden = true;
    app.player = null;
  }

  function fillPlayer() {
    const target = app.player;
    if (!target) return;
    const state = app.state;
    const canExclude = !!(state && state.is_host && target.id !== state.you);
    $("playerDialogName").textContent = target.name;
    $("playerSub").textContent = t(canExclude ? "player.sub_host" : "player.sub");
    $("btnBlock").textContent = t(blocked.has(target.id) ? "player.unblock" : "player.block");
    $("btnExclude").hidden = !canExclude;
  }

  function toggleBlocked() {
    const target = app.player;
    if (!target) return;
    if (blocked.has(target.id)) blocked.delete(target.id);
    else blocked.add(target.id);
    saveBlocked();
    closePlayer();
    if (app.state) render();
  }

  /** Prepara un'email a chi sviluppa il gioco: la scrive e la manda chi segnala. */
  function reportPlayer() {
    const target = app.player;
    if (!target) return;
    const state = app.state || {};
    const said = (state.chat || []).filter((c) => c.id === target.id).slice(-5).map((c) => "- " + chatText(c));
    const room = state.room || "";
    const subject = t("report.subject", { room });
    const body = t("report.body", {
      name: target.name,
      room,
      when: new Date().toISOString(),
      said: said.length ? said.join("\n") : t("report.nothing"),
    });
    closePlayer();
    location.href = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /** «Qualcosa non va?»: un'email con quello che serve a capire. Prima di inviarla si vede tutta. */
  function writeProblem() {
    const errors = readErrors().map((e) => `${e.at} ${e.text}`).join("\n\n");
    const body = t("problem.body", {
      build: BUILD,
      device: navigator.userAgent,
      screen: `${window.innerWidth}×${window.innerHeight}`,
      errors: errors || t("problem.none"),
    });
    location.href = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(t("problem.subject"))}&body=${encodeURIComponent(body)}`;
  }

  function excludePlayer() {
    const target = app.player;
    if (!target) return;
    // Non si torna indietro: chi viene escluso non rientra a questo tavolo.
    if (!window.confirm(t("player.exclude_confirm", { name: target.name }))) return;
    closePlayer();
    send({ type: "remove_player", player_id: target.id });
  }

  /* Dichiarare non si disfa: prima si sceglie, poi si conferma. */
  function renderBidConfirm(g) {
    const row = $("bidConfirm");
    const chosen = app.pendingBid;
    const coached = !!app.coach && app.coach.id === "bid" && chosen === app.coach.bid;
    $("btnBidConfirm").classList.toggle("coach-target", coached);
    row.hidden = chosen === null;
    if (chosen === null) return;
    $("bidChosen").innerHTML =
      chosen === 0
        ? th("bid.chosen_zero")
        : th(chosen === 1 ? "bid.chosen_one" : "bid.chosen", { n: num(chosen) });
  }

  /** Alla mano guidata si sceglie solo il numero indicato, al suo passo. */
  function mayBid(value) {
    return !app.coach || (app.coach.id === "bid" && value === app.coach.bid);
  }

  function confirmBid() {
    if (app.pendingBid === null) return;
    const value = app.pendingBid;
    app.pendingBid = null;
    $("bidConfirm").hidden = true;
    send({ type: "bid", value });
  }

  function cancelBid() {
    if (app.pendingBid === null) return;
    app.pendingBid = null;
    render();
  }

  function fillResultTable(table, rows, misere, finalOnly = false) {
    table.innerHTML = "";
    const head = document.createElement("tr");
    head.innerHTML = finalOnly
      ? `<th class="eyebrow dim">${th("tbl.player")}</th><th class="eyebrow dim">${th("tbl.points")}</th>`
      : `<th class="eyebrow dim">${th("tbl.player")}</th><th class="eyebrow dim">${misere ? "—" : th("tbl.declared")}</th>` +
        `<th class="eyebrow dim">${th("tbl.tricks")}</th><th class="eyebrow dim">${th("tbl.round")}</th><th class="eyebrow dim">${th("tbl.total")}</th>`;
    table.appendChild(head);

    rows.forEach((row) => {
      const tr = document.createElement("tr");
      if (finalOnly) {
        tr.innerHTML = `<td>${escapeHtml(row.name)}</td><td class="up">${num(row.total)}</td>`;
      } else {
        const cls = row.delta > 0 ? "up" : row.delta < 0 ? "down" : "flat";
        const sign = row.delta > 0 ? "+" : "";
        tr.innerHTML =
          `<td>${escapeHtml(row.name)}</td>` +
          `<td>${row.bid === null || row.bid === undefined ? "—" : num(row.bid)}</td>` +
          `<td>${num(row.tricks)}</td>` +
          `<td class="${cls}">${sign}${num(row.delta)}` +
          // Prima e ultima presa: quanto del round viene dal premio.
          (Number(row.bonus) > 0 ? ` <span class="bonus">★+${num(row.bonus)}</span>` : "") + `</td>` +
          `<td>${num(row.total)}</td>`;
      }
      table.appendChild(tr);
    });
  }

  /* ------------------------------------------------------------- utils -- */

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  let toastTimer = null;
  /** Il messaggio breve in basso: neutro per le conferme, rosso per gli errori (kind "error"). */
  function toast(message, kind) {
    const el = $("toast");
    el.className = kind === "error" ? "toast error" : kind === "prize" ? "toast prize" : "toast";
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function showHomeError(message) {
    if (!$("screenHome").hidden) {
      const el = $("homeError");
      el.textContent = message;
      el.hidden = false;
    }
  }

  /* ------------------------------------------- aggiornamento dell'app -- */

  // Solo nell'app Android: la build include il plugin AppUpdate, che chiede a Play
  // se esiste una versione piu' nuova. Sul sito il plugin non c'e', in un APK
  // installato a mano Play non vede aggiornamenti: in entrambi i casi non si
  // mostra niente.
  const PLAY_UPDATE_AVAILABLE = 2; // updateAvailability
  const UPDATE_DONE = 0;           // esiti di performImmediateUpdate
  const UPDATE_DECLINED = 1;

  async function checkForUpdate() {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AppUpdate;
    if (!plugin) return;
    try {
      const info = await plugin.getAppUpdateInfo();
      // La risposta di Play puo' arrivare a tavolo gia' aperto: niente finestre
      // addosso a chi sta giocando.
      if (info.updateAvailability !== PLAY_UPDATE_AVAILABLE) return;
      if ($("screenHome").hidden || app.wantConnection) return;
      $("btnUpdate").onclick = () => startUpdate(plugin, info);
      $("btnUpdateLater").onclick = () => { $("updateOverlay").hidden = true; };
      $("updateOverlay").hidden = false;
    } catch (err) {
      // Senza Play o senza i servizi Google non c'e' nessuno a cui chiedere.
      console.warn("Dichiaro: controllo aggiornamenti non riuscito", err);
    }
  }

  async function startUpdate(plugin, info) {
    $("updateOverlay").hidden = true;
    try {
      // L'aggiornamento "immediato" e' la schermata di Play: scarica, installa e
      // riavvia l'app. Il risultato arriva solo se l'app non viene riavviata.
      const result = info.immediateUpdateAllowed ? await plugin.performImmediateUpdate() : null;
      if (result && (result.code === UPDATE_DONE || result.code === UPDATE_DECLINED)) return;
    } catch (err) {
      console.warn("Dichiaro: aggiornamento in app non riuscito", err);
    }
    // Play non lo consente o e' fallito: resta la scheda dell'app nello store.
    try {
      await plugin.openAppStore();
    } catch (err) {
      console.warn("Dichiaro: non riesco ad aprire lo store", err);
    }
  }

  /* ----------------------------------------------------------- campagna -- */

  // campaign.js e' un modulo: c'e' solo nel sito statico e nell'app (non col
  // server Python) e arriva dopo questo script, quindi si chiede al momento.
  const camp = () => window.TRANS_CAMPAIGN || null;
  const campaignAvailable = () => !!(camp() && window.TRANS_TRANSPORT);

  /** Il testo nella lingua scelta, da una coppia [italiano, inglese]. */
  const L = (pair) => (Array.isArray(pair) ? pair[I18N.lang() === "en" ? 1 : 0] : "");

  // I nomi dei premi stanno in i18n.js: servono anche a chi non ha la campagna,
  // per leggere i titoli degli altri giocatori.
  const LOOK_NAMES = {
    title: { circolo: "title.circolo", campione: "title.campione", maestro: "title.maestro", leggenda: "title.leggenda" },
    felt: { notte: "felt.notte", bordeaux: "felt.bordeaux", oro: "felt.oro" },
    cards: { quattro: "cards.quattro", antiche: "cards.antiche", figure: "cards.figure", oro: "cards.oro" },
  };

  /** Tre carte di prova vestite di uno stile, come sul tavolino di Personalizza. Solo da
   *  guardare: il nome e come si sblocca li dice il testo accanto. */
  function deckFan(style) {
    const fan = document.createElement("div");
    fan.className = "deck-fan";
    fan.dataset.cards = style;
    fan.setAttribute("aria-hidden", "true");
    // Le figure si vedono meglio su re, donna e fante; gli altri stili su un numero e due figure.
    for (const code of style === "figure" ? ["KH", "QS", "JC"] : ["AS", "QD", "8C"]) fan.appendChild(cardEl(code));
    return fan;
  }

  const ICON_LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const ICON_TICK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  /** Come si sblocca un mazzo, in minuscolo: «finisci «I compiti»», «servono 60 ★». */
  function deckNeed(reward) {
    const C = camp();
    if (reward.unlock.chapter) {
      const chapter = C.CHAPTERS.find((c) => c.id === reward.unlock.chapter);
      return t("camp.need_chapter", { title: L(chapter && chapter.title) });
    }
    return t("camp.need_stars_deck", { n: reward.unlock.stars });
  }

  function lookName(kind, value) {
    const names = LOOK_NAMES[kind];
    return names && typeof value === "string" && Object.hasOwn(names, value) ? t(names[value]) : "";
  }

  function loadProgress() {
    const C = camp();
    return C ? C.parseProgress(store.get("campaign", "")) : null;
  }

  function saveProgress(progress) {
    store.set("campaign", JSON.stringify(progress));
  }

  /** I premi che hai scelto di mostrare, ma solo se li hai davvero sbloccati. */
  function loadLook() {
    const C = camp();
    return C ? C.cleanEquipped(store.get("look", ""), loadProgress()) : {};
  }

  function saveLook(look) {
    store.set("look", JSON.stringify(look));
    applyCards();
  }

  /** Quello che vedono gli altri al tavolo: titolo e tavolo. Lo stile delle carte resta tuo. */
  function visibleLook() {
    const look = loadLook();
    const out = {};
    if (look.title) out.title = look.title;
    if (look.felt) out.felt = look.felt;
    return out;
  }

  function applyCards() {
    // In Personalizza si puo' guardare un mazzo non ancora tuo: lo si vede sul tavolo
    // di prova, ma lo stile scelto (e salvato) resta quello di prima.
    const cards = app.peekCards || loadLook().cards;
    const root = document.documentElement;
    if (cards) root.dataset.cards = cards;
    else delete root.dataset.cards;
  }

  /** Il tavolo e' di chi lo crea: il colore arriva con lo stato. Fuori dal gioco, quello di sempre. */
  function setFelt(felt) {
    const root = document.documentElement;
    if (typeof felt === "string" && Object.hasOwn(LOOK_NAMES.felt, felt)) root.dataset.felt = felt;
    else delete root.dataset.felt;
  }

  function runMission() {
    const C = camp();
    if (app.run && app.run.daily) return app.run.dailyMission;
    return app.run && C ? C.MISSIONS.find((m) => m.id === app.run.mission) || null : null;
  }

  /** La prossima missione: la prima aperta e non ancora vinta, se no la prima con stelle da prendere. */
  function nextUp(C, progress) {
    const open = C.MISSIONS.filter((m) => C.missionOpen(progress, m.id));
    return open.find((m) => C.missionStars(progress, m.id) === 0)
      || open.find((m) => C.missionStars(progress, m.id) < 3)
      || null;
  }

  /** In home, chi sei: la faccia (o l'iniziale del nome) e il titolo che mostri agli altri. */
  function renderProfile() {
    putFace($("profileAvatar"), $("playerName").value.trim() || app.name);
    const title = lookName("title", loadLook().title);
    $("profileTitle").textContent = title;
    $("profileTitle").hidden = !title;
  }

  function renderHomeCampaign() {
    const C = camp();
    renderProfile();
    renderHomeDaily();
    renderHomeClimb();
    $("campaignPanel").hidden = !campaignAvailable();
    if (!campaignAvailable()) return;
    const progress = loadProgress();
    const stars = C.totalStars(progress);
    const done = C.missionsDone(progress);
    $("campaignMini").textContent = t("camp.stars_of", { stars: num(stars), max: num(C.STAR_TOTAL) });
    $("campaignBarHome").style.width = Math.round((100 * stars) / C.STAR_TOTAL) + "%";
    // Dove eri rimasto: la missione da giocare adesso, e il suo capitolo.
    const next = nextUp(C, progress);
    $("campaignNext").textContent = next
      ? t("camp.mission_n", { n: C.MISSIONS.indexOf(next) + 1, title: L(next.title) })
      : t("camp.all_done");
    const chapter = C.CHAPTERS.findIndex((c) => c.id === (next || C.MISSIONS[C.MISSIONS.length - 1]).chapter);
    $("campaignChapter").textContent = t("camp.chapter_of", { n: chapter + 1, total: C.CHAPTERS.length });
    $("campaignCta").textContent = t(done || stars ? "camp.continue" : "camp.begin");
    // Nella scena una riga sola: prima le missioni da vincere, poi le stelle che mancano.
    const toWin = !!next && C.missionStars(progress, next.id) === 0;
    $("campaignShort").textContent = toWin
      ? t("camp.mission_of", { n: num(C.MISSIONS.indexOf(next) + 1), total: num(C.MISSIONS.length) })
      : next ? t("camp.stars_of", { stars: num(stars), max: num(C.STAR_TOTAL) }) : t("camp.all_done");
    $("campaignBarShort").style.width = Math.round(100 * (toWin ? done / C.MISSIONS.length : stars / C.STAR_TOTAL)) + "%";
  }

  function showCampaign() {
    app.view = "campaign";
    showScreen("campaign");
    renderCampaign();
  }

  function showHomeView() {
    app.view = "home";
    app.campChapter = null; // si torna nella campagna dal capitolo della prossima missione
    showScreen("home");
    drawHome();
    renderHomeCampaign();
    renderStatsButton();
  }

  /** Il sentiero tratteggiato fra le tappe di un capitolo, in percentuale della sua scatola. */
  function trailSvg(points) {
    const stops = [...points, { x: 100, y: points[points.length - 1].y }];
    let prev = { x: 0, y: points[0].y };
    let d = `M 0 ${prev.y}`;
    for (const p of stops) {
      const mid = (prev.x + p.x) / 2;
      d += ` C ${mid} ${prev.y} ${mid} ${p.y} ${p.x} ${p.y}`;
      prev = p;
    }
    return `<svg class="camp-trail" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  }

  function renderCampaign() {
    const C = camp();
    if (!C) return;
    const progress = loadProgress();
    const stars = C.totalStars(progress);
    $("campSummary").textContent = t("camp.progress", {
      done: num(C.missionsDone(progress)), total: num(C.MISSIONS.length), stars: num(stars), max: num(C.STAR_TOTAL),
    });
    $("campBar").style.width = Math.round((100 * stars) / C.STAR_TOTAL) + "%";
    const chapterTitle = (id) => L((C.CHAPTERS.find((c) => c.id === id) || {}).title);

    // Un capitolo alla volta: si apre su quello della prossima missione, poi resta
    // quello scelto dalle schede dei capitoli.
    const next = nextUp(C, progress);
    if (!C.CHAPTERS.some((c) => c.id === app.campChapter)) {
      app.campChapter = next ? next.chapter : C.CHAPTERS[C.CHAPTERS.length - 1].id;
    }
    $("screenCampaign").dataset.chapter = app.campChapter;

    const box = $("campChapters");
    box.innerHTML = "";
    const tabs = $("campTabs");
    tabs.innerHTML = "";
    C.CHAPTERS.forEach((chapter, ci) => {
      const open = C.chapterOpen(progress, chapter.id);
      const current = chapter.id === app.campChapter;
      const section = document.createElement("section");
      section.className = "camp-chapter" + (open ? "" : " locked");
      section.hidden = !current;

      const head = document.createElement("div");
      head.className = "camp-chapter-head";
      const eyebrow = document.createElement("span");
      eyebrow.className = "eyebrow";
      eyebrow.textContent = t("camp.chapter_of", { n: ci + 1, total: C.CHAPTERS.length });
      head.appendChild(eyebrow);
      const title = document.createElement("h3");
      title.textContent = L(chapter.title);
      head.appendChild(title);
      const story = document.createElement("p");
      story.className = "hint";
      story.textContent = open ? L(chapter.story) : t("camp.locked", { title: L(C.CHAPTERS[ci - 1].title) });
      head.appendChild(story);
      section.appendChild(head);

      // Il sentiero: le missioni una in alto e una in basso, il premio in fondo.
      const missions = C.MISSIONS.filter((m) => m.chapter === chapter.id);
      const points = [];
      for (let i = 0; i <= missions.length; i++) {
        points.push({ x: ((i + 0.5) * 100) / (missions.length + 1), y: i % 2 ? 62 : 30 });
      }
      const path = document.createElement("div");
      path.className = "camp-path";
      path.innerHTML = trailSvg(points);

      missions.forEach((m, i) => {
        const got = C.missionStars(progress, m.id);
        const number = C.MISSIONS.indexOf(m) + 1;
        const state = !open ? "locked" : got ? "done" : m === next ? "now" : "open";
        const card = document.createElement("button");
        card.type = "button";
        card.className = "camp-mission " + state;
        card.disabled = !open;
        card.style.left = points[i].x + "%";
        card.style.top = points[i].y + "%";
        card.title = L(m.goal.text);
        card.setAttribute("aria-label", [
          t("camp.mission_n", { n: number, title: L(m.title) }), L(m.goal.text), t("camp.stars_label", { n: got }),
        ].join(" · "));
        const under = state === "now"
          ? escapeHtml(t("camp.play")) + " ›"
          : state === "locked" ? "" : "★".repeat(got) + "☆".repeat(3 - got);
        card.innerHTML =
          `<span class="disc m-disc">${number}</span>` +
          `<span class="m-stars">${under}</span>` +
          `<span class="m-title">${escapeHtml(L(m.title))}</span>`;
        card.onclick = () => openMission(m.id);
        path.appendChild(card);
      });

      // Il premio si vede da subito: e' quello che fa venire voglia di arrivarci.
      const won = C.REWARDS.filter((r) => r.unlock.chapter === chapter.id);
      const items = won.map((r) => lookName(r.kind, r.value));
      const felt = won.find((r) => r.kind === "felt");
      const cards = won.find((r) => r.kind === "cards");
      const art = felt ? ` data-felt="${escapeHtml(felt.value)}"` : cards ? ` data-cards="${escapeHtml(cards.value)}"` : "";
      const prize = document.createElement("div");
      // Gia' tuo anche se il premio l'avevi vinto con la prima campagna.
      const got = won.length ? won.every((r) => C.rewardUnlocked(progress, r)) : C.chapterDone(progress, chapter.id);
      prize.className = "camp-prize" + (got ? " got" : "");
      prize.style.left = points[missions.length].x + "%";
      prize.style.top = points[missions.length].y + "%";
      prize.title = t("camp.chapter_reward", { items: items.join(", ") });
      prize.innerHTML =
        `<span class="prize-art"${art}><span></span></span>` +
        `<span class="eyebrow">${escapeHtml(t("camp.prize"))}</span>` +
        `<span class="prize-name">${items.map(escapeHtml).join("<br>")}</span>`;
      // Le carte vere, a ventaglio, al posto del campione astratto (in ufficio resta il
      // campione: li' le carte sono sobrie, uguali per tutti gli stili).
      if (cards) prize.querySelector(".prize-art").appendChild(deckFan(cards.value));
      path.appendChild(prize);
      section.appendChild(path);
      box.appendChild(section);

      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = (current ? "active" : "") + (open ? "" : " locked");
      // Sul telefono in orizzontale le schede stanno nella riga del titolo: li' i
      // capitoli non aperti mostrano solo il numero (il nome intero resta per chi
      // usa un lettore di schermo, e nel titolo sopra il sentiero).
      tab.innerHTML = `<span class="tab-n">${ci + 1}</span><span class="tab-t"> · ${escapeHtml(L(chapter.title))}</span>`;
      tab.setAttribute("aria-label", t("camp.chapter", { n: ci + 1, title: L(chapter.title) }));
      tab.title = L(chapter.title);
      tab.setAttribute("aria-pressed", String(current));
      tab.onclick = () => {
        app.campChapter = chapter.id;
        renderCampaign();
      };
      tabs.appendChild(tab);
    });

    const rewards = $("campRewards");
    rewards.innerHTML = "";
    C.REWARDS.forEach((reward) => {
      const got = C.rewardUnlocked(progress, reward);
      const li = document.createElement("li");
      li.className = got ? "got" : "";
      // Per l'anteprima accanto al nome: il panno, la carta o il nastrino del titolo.
      li.dataset.kind = reward.kind;
      li.dataset.value = reward.value;
      if (reward.kind === "felt") li.dataset.felt = reward.value;
      const need = reward.unlock.chapter
        ? t("camp.need_chapter", { title: chapterTitle(reward.unlock.chapter) })
        : t("camp.need_stars", { n: reward.unlock.stars });
      li.textContent = `${got ? "✓" : "🔒"} ${lookName(reward.kind, reward.value)} — ${need}`;
      rewards.appendChild(li);
    });

    // I mazzi di carte in vetrina: tre carte vere nel loro stile, il lucchetto o la spunta e come
    // si sblocca. Le righe qui sopra restano per la modalita' ufficio (li' le carte sono sobrie).
    const decks = $("campDecks");
    decks.innerHTML = "";
    C.REWARDS.filter((r) => r.kind === "cards").forEach((reward) => {
      const got = C.rewardUnlocked(progress, reward);
      const li = document.createElement("li");
      li.className = got ? "got" : "";
      li.dataset.value = reward.value;
      const stage = document.createElement("span");
      stage.className = "deck-stage";
      stage.appendChild(deckFan(reward.value));
      const badge = document.createElement("span");
      badge.className = "deck-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.innerHTML = got ? ICON_TICK : ICON_LOCK;
      stage.appendChild(badge);
      const name = document.createElement("span");
      name.className = "deck-name";
      name.textContent = lookName("cards", reward.value);
      const need = document.createElement("span");
      need.className = "deck-need";
      need.textContent = got ? t("camp.deck_got") : deckNeed(reward);
      li.append(stage, name, need);
      decks.appendChild(li);
    });
  }

  // Per provare la campagna senza giocarla tutta: sette tocchi sul titolo
  // "Campagna" e, dopo una conferma, tutto risulta fatto (o, se lo e' gia', si
  // riparte da zero). Nascosto ma senza segreti: i progressi stanno solo su questo
  // dispositivo, e chi sa usare la console del browser poteva gia' cambiarli.
  const SECRET_TAPS = 7;
  const SECRET_WINDOW_MS = 4000;
  let secretTaps = [];

  function secretTap() {
    const C = camp();
    if (!C) return;
    const now = Date.now();
    secretTaps = secretTaps.filter((at) => now - at < SECRET_WINDOW_MS);
    secretTaps.push(now);
    if (secretTaps.length < SECRET_TAPS) return;
    secretTaps = [];
    const progress = loadProgress();
    const everything = C.totalStars(progress) === C.STAR_TOTAL;
    if (!window.confirm(t(everything ? "camp.reset_confirm" : "camp.unlock_confirm"))) return;
    if (everything) {
      saveProgress(C.emptyProgress());
      saveLook({});
    } else {
      saveProgress(C.completeProgress());
    }
    renderCampaign();
    renderHomeCampaign();
  }

  let pendingMission = null;

  function fillGoals(list, items) {
    list.innerHTML = "";
    for (const [text, done] of items) {
      const li = document.createElement("li");
      li.className = done ? "done" : "";
      li.textContent = (done ? "★ " : "☆ ") + L(text);
      list.appendChild(li);
    }
  }

  /** Prima di partire: la storia, chi c'e' al tavolo, l'obiettivo e le stelle bonus. */
  function openMission(id) {
    const C = camp();
    const mission = C && C.MISSIONS.find((m) => m.id === id);
    if (!mission) return;
    const progress = loadProgress();
    if (!C.missionOpen(progress, id)) return;
    pendingMission = id;
    const saved = progress.missions[id];
    const rounds = mission.schedule ? mission.schedule.length : mission.mode === "long" ? 20 : 10;
    const chapter = C.CHAPTERS.findIndex((c) => c.id === mission.chapter);
    $("missionNumber").textContent = String(C.MISSIONS.indexOf(mission) + 1);
    $("missionChapter").textContent = t("camp.chapter", { n: chapter + 1, title: L(C.CHAPTERS[chapter].title) });
    $("missionTitle").textContent = L(mission.title);
    $("missionStory").textContent = L(mission.story);
    $("missionMeta").textContent =
      t("camp.format", { rounds, players: mission.opponents.length + 1 }) + " · " +
      t("camp.opponents", { names: mission.opponents.map(([name, level]) => `${name} (${levelLabel(level)})`).join(", ") });
    const notes = missionNotes(mission);
    const list = $("missionNotes");
    list.innerHTML = "";
    for (const note of notes) {
      const li = document.createElement("li");
      li.textContent = note;
      list.appendChild(li);
    }
    list.hidden = notes.length === 0;
    fillGoals($("missionGoal"), [[mission.goal.text, !!(saved && saved.done)]]);
    fillGoals($("missionStars"), mission.stars.map((star, i) => [star.text, !!(saved && saved.stars[i])]));
    $("missionOverlay").hidden = false;
  }

  /** Quello che cambia al tavolo: carte del compito, carte speciali, modificatori, mani preparate. */
  function missionNotes(mission) {
    const notes = [];
    const mine = Array.isArray(mission.mine) ? mission.mine : [];
    const marked = Array.isArray(mission.marked) ? mission.marked : [];
    const names = (codes) => codes.map((code) => {
      const { rank, suit } = parseCode(code);
      return cardName(rank, suit);
    }).join(", ");
    const task = marked.filter((code) => mine.includes(code));
    if (task.length) notes.push(t(task.length > 1 ? "camp.note_task_many" : "camp.note_task_one", { cards: names(task) }));
    const shown = marked.filter((code) => !mine.includes(code));
    if (shown.length) notes.push(t(shown.length > 1 ? "camp.note_marked_many" : "camp.note_marked_one", { cards: names(shown) }));
    for (const code of mine) {
      const kind = specialOf(code);
      if (kind) notes.push(t("camp.note_special", { card: t(SPECIAL_TEXT[kind][0]), desc: t(SPECIAL_TEXT[kind][1]) }));
    }
    const inDeck = Object.keys(mission.specials || {})
      .filter((kind) => Object.hasOwn(SPECIAL_TEXT, kind) && !mine.some((code) => specialOf(code) === kind));
    if (inDeck.length) notes.push(t("camp.note_specials", { cards: inDeck.map((kind) => t(SPECIAL_TEXT[kind][0])).join(", ") }));
    const mods = [...new Set((mission.modifiers || []).filter((id) => modifierText(id)))];
    if (mods.length) {
      notes.push(t("camp.note_mods", {
        mods: mods.map((id) => {
          const name = t(modifierText(id)[0]);
          const suit = modifierKind(id) === "trump" ? SUIT_KEYS[id.slice(6)] : null;
          return suit ? `${name} (${t(suit)})` : name;
        }).join(", "),
      }));
    }
    if (mission.puzzle) notes.push(t("camp.note_puzzle"));
    return notes;
  }

  function closeMission() {
    $("missionOverlay").hidden = true;
    pendingMission = null;
  }

  /** La missione si gioca nella pagina, contro i bot: niente rete, niente codice da passare. */
  function startMission(id, resume = null) {
    if (!campaignAvailable()) return;
    $("missionOverlay").hidden = true;
    $("campResultOverlay").hidden = true;
    pendingMission = null;
    closeGoals();
    if (app.link) app.link.close();
    app.run = { mission: id, result: null, live: null };
    app.state = null;
    app.wantConnection = false;
    const name = homeName() || app.name || t("camp.you");
    app.offline = false;
    app.link = window.TRANS_TRANSPORT.create({
      mission: id,
      resume,
      onOpen: () => send({ type: "join", room: null, name, player_id: null, secret: null, look: visibleLook() }),
      onMessage: handleMessage,
      onClose: (reason) => {
        if (!reason || !reason.fatal) return;
        toast(reason.message ? tr(reason.message) : t("conn.closed"), "error");
        leaveMission();
      },
    });
  }

  /** A ogni round il tavolo della missione dice come stanno andando obiettivo e stelle. */
  function missionProgress(msg) {
    app.run.live = {
      rounds: Number.isInteger(msg.rounds) ? msg.rounds : 0,
      goal: msg.goal === true,
      stars: Array.isArray(msg.stars) ? msg.stars.map((s) => s === true) : [],
    };
    if (!$("goalsOverlay").hidden) fillGoalsLive();
  }

  function openGoals() {
    if (!runMission()) return;
    fillGoalsLive();
    $("goalsOverlay").hidden = false;
  }

  function closeGoals() {
    $("goalsOverlay").hidden = true;
  }

  /** Obiettivo e stelle, segnati se finora riescono; prima della fine del primo round, nessuno. */
  function fillGoalsLive() {
    const C = camp();
    const mission = runMission();
    if (!mission) return;
    const live = app.run.live || { rounds: 0, goal: false, stars: [] };
    if (app.run.daily) {
      $("goalsChapter").textContent = t("daily.eyebrow", { date: dayName(app.run.daily.date) });
    } else {
      const chapter = C.CHAPTERS.findIndex((c) => c.id === mission.chapter);
      $("goalsChapter").textContent = t("camp.chapter", { n: chapter + 1, title: L(C.CHAPTERS[chapter].title) });
    }
    $("goalsTitle").textContent = L(mission.title);
    fillGoals($("goalsGoal"), [[mission.goal.text, live.goal]]);
    fillGoals($("goalsStars"), mission.stars.map((star, i) => [star.text, !!live.stars[i]]));
    $("goalsNote").textContent = t(live.rounds > 0 ? "camp.goals_now" : "camp.goals_wait");
  }

  /** L'esito arriva dal tavolo della missione: si salva subito, poi si mostra. */
  function missionResult(msg) {
    const C = camp();
    const evaluation = { goal: msg.goal === true, stars: Array.isArray(msg.stars) ? msg.stars.map((s) => s === true) : [] };
    const { progress, unlocked } = C.recordResult(loadProgress(), msg.mission, evaluation, Number(msg.score));
    saveProgress(progress);
    app.campChapter = null; // tornando alla campagna, il capitolo della prossima missione
    app.run.result = { ...msg, ...evaluation, unlocked };
    fillMissionResult();
    if (app.state) render();
    cueResult();
    syncStats(true, RESULT_SETTLED_MS);
  }

  function fillMissionResult() {
    const C = camp();
    const mission = runMission();
    const result = app.run && app.run.result;
    if (!mission || !result) return;
    const day = app.run.daily ? app.run.daily.date : null;
    $("campResultTitle").textContent = t(day ? (result.goal ? "daily.won" : "daily.lost") : result.goal ? "camp.won" : "camp.lost");
    $("campResultTitle").classList.toggle("won", !!result.goal);
    $("campResultWhere").textContent = day
      ? t("daily.eyebrow", { date: dayName(day) })
      : t("camp.mission_n", { n: C.MISSIONS.indexOf(mission) + 1, title: L(mission.title) });

    // Tre stelle, ognuna con la sua frase: l'obiettivo e le due bonus. Quelle
    // prese si accendono una dopo l'altra, quelle mancate arrivano spente.
    const items = [[mission.goal.text, result.goal], ...mission.stars.map((star, i) => [star.text, !!result.stars[i]])];
    const stars = $("campResultStars");
    stars.innerHTML = "";
    items.forEach(([text, done], i) => {
      const li = document.createElement("li");
      li.className = (done ? "lit " : "") + "s" + (i + 1);
      li.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';
      const label = document.createElement("span");
      label.textContent = L(text);
      const state = document.createElement("span");
      state.className = "sr-only";
      state.textContent = " (" + t(done ? "camp.star_got" : "camp.star_missed") + ")";
      label.appendChild(state);
      li.appendChild(label);
      stars.appendChild(li);
    });
    stars.setAttribute("aria-label", t("camp.stars_label", { n: items.filter(([, done]) => done).length }));

    // La classifica della partita appena finita, con te in evidenza.
    const g = app.state && app.state.game;
    const rank = $("campResultRank");
    rank.innerHTML = "";
    const mine = g && g.players[g.you] ? g.players[g.you].id : null;
    ((g && g.standings) || []).forEach((row, i) => {
      const li = document.createElement("li");
      if (row.id === mine) li.className = "me";
      li.innerHTML = `<span>${i + 1}. ${escapeHtml(row.name)}</span><b>${num(row.score)}</b>`;
      rank.appendChild(li);
    });
    rank.hidden = !rank.children.length;

    // Il premio: in campagna quello appena sbloccato, nella sfida il distintivo.
    const unlocked = (result.unlocked || []).filter((r) => lookName(r.kind, r.value));
    const month = day ? day.slice(0, 7) : null;
    const badge = day && result.badge ? badgeName(result.badge, month) : "";
    const prize = day ? !!badge : unlocked.length > 0;
    $("campResultPrize").hidden = !prize;
    $("campResultSheet").classList.toggle("has-prize", prize);
    $("campResultArt").innerHTML = !prize ? ""
      : (day ? `<span class="won-art won-medal">${medalSvg(result.badge, month, badge).replace(/(id="|#)m(?=[A-Z])/g, "$1w")}</span>` : prizeArt(showcase(unlocked))) +
        '<span class="won-spark s1" aria-hidden="true">✦</span><span class="won-spark s2" aria-hidden="true">✦</span>' +
        '<span class="won-spark s3" aria-hidden="true">✦</span>';
    $("campResultKicker").textContent = t(day ? "daily.badge_kicker" : "camp.unlocked_kicker");
    $("campResultUnlocked").textContent = day ? badge : unlocked.map((r) => lookName(r.kind, r.value)).join(", ");

    // Al massimo un pulsante d'oro, quello da toccare adesso: vinta, la prossima
    // missione (dopo il gran finale nessuno); persa, «Riprova» (la prossima, se
    // e' aperta, resta li' accanto); nella sfida del giorno «Condividi».
    const next = !day && !!C.nextMission(loadProgress(), mission.id);
    $("btnCampNext").hidden = !next;
    $("btnCampNext").className = next && result.goal ? "primary" : "ghost";
    $("btnCampShare").hidden = !day;
    $("btnCampRetry").className = result.goal || day ? "ghost" : "primary";
    $("btnCampBack").hidden = !!day;
    $("btnDailyBack").hidden = !day;
  }

  /** Fra piu' premi insieme si mostra il piu' bello da vedere: il panno, poi le carte, poi il titolo. */
  function showcase(items) {
    return items.find((r) => r.kind === "felt") || items.find((r) => r.kind === "cards") || items[0];
  }

  /** L'anteprima del premio: il panno, due carte di quello stile o il nastrino del titolo. */
  function prizeArt(item) {
    const value = escapeHtml(item.value);
    if (item.kind === "felt") return `<span class="won-art won-felt" data-felt="${value}"><span></span></span>`;
    if (item.kind === "cards") {
      // Col mazzo delle figure il re e' quello disegnato.
      const king = item.value === "figure" ? figureSvg("K", "C") : "";
      return `<span class="won-art won-cards" data-style="${value}">` +
        `<span class="won-card" data-suit="C">${king}K<i>♣\uFE0E</i></span><span class="won-card red" data-suit="H">A<i>♥\uFE0E</i></span></span>`;
    }
    return `<span class="won-art won-title">${escapeHtml(lookName(item.kind, item.value))}</span>`;
  }

  /** «Ho un codice»: al posto dei due pulsanti, il campo del codice ed «Entra». */
  function showJoin(on, focus = true) {
    $("friendsActions").hidden = on;
    $("joinRow").hidden = !on;
    if (on) showFriends(true, false);
    if (focus) $(on ? "codeJoin" : "btnHaveCode").focus();
  }

  /** «Con gli amici», nella scena: la fascia dei tavoli prende il posto dei due pulsanti grandi.
   *  In modalita' ufficio la fascia si vede sempre, e la classe non cambia niente. */
  function showFriends(on, focus = true) {
    $("screenHome").classList.toggle("amici", on);
    $("btnFriends").setAttribute("aria-expanded", String(on));
    if (focus) $(on ? "btnCreate" : "btnFriends").focus();
  }

  /** Un passo indietro: dal codice ai due pulsanti, dai due pulsanti alla home. */
  function friendsBack() {
    if (!$("joinRow").hidden) showJoin(false);
    else showFriends(false);
  }

  /** Per giocare con gli altri serve un nome: se manca, si va a scriverlo. */
  function askName() {
    toast(t("toast.name"), "error");
    $("playerName").focus();
  }

  /** Il nome scritto in home, una volta sola per tutte le modalita'. */
  function homeName() {
    const name = $("playerName").value.trim();
    if (name && name !== app.name) {
      app.name = name;
      store.set("name", name);
    }
    return name;
  }

  /**
   * "Partita contro i bot": un tavolo nella pagina (localTable), senza rete ne'
   * servizi esterni. Si passa dalla lobby per scegliere bot e durata. Col server
   * Python il tavolo nella pagina non c'e': allora e' un tavolo normale del server.
   *
   * La "Partita speciale" e' lo stesso tavolo, con carte speciali e modificatori
   * scelti in lobby (si riparte dalle scelte dell'ultima volta).
   */
  function startOffline(special = false) {
    const name = homeName() || app.name || t("camp.you");
    if (!window.TRANS_TRANSPORT) return connect("", name);
    openPageTable({ local: true, ...(special ? { special: savedSpecial() } : {}) }, name);
  }

  /** Un tavolo che vive nella pagina, senza rete: partita contro i bot o mano guidata. */
  function openPageTable(options, name) {
    if (app.link) app.link.close();
    app.run = null;
    app.offline = true;
    app.state = null;
    app.coach = null;
    app.wantConnection = false;
    app.link = window.TRANS_TRANSPORT.create({
      ...options,
      onOpen: () => send({ type: "join", room: null, name, player_id: null, secret: null, look: visibleLook() }),
      onMessage: handleMessage,
      onClose: () => {},
    });
  }

  // Quello che il gioco salva di chi ha gia' giocato: se non c'e' niente, e' la prima volta.
  const PLAYED_KEYS = ["name", "pid", "stats", "campaign", "daily", "climb", "saved"];

  /** La mano guidata (tutorial.js): tre carte a copione, poi i punti e i round speciali. */
  function startTutorial() {
    const name = homeName() || app.name || t("camp.you");
    store.set("tutorial", "1");
    $("tutorialWelcomeOverlay").hidden = true;
    $("rulesOverlay").hidden = true;
    clearBusy();
    openPageTable({ tutorial: true }, name);
  }

  /** «So già giocare»: la proposta non torna; la mano si ritrova in Regole. */
  function dismissWelcome() {
    store.set("tutorial", "1");
    $("tutorialWelcomeOverlay").hidden = true;
  }

  /** Fuori dalla missione o dalla sfida: "Esci" riporta alla campagna o alla
   * sfida del giorno; con toHome (il link a fine sfida) si va alla home. */
  function leaveMission(toHome = false) {
    const day = app.run && app.run.daily ? app.run.daily.date : null;
    closeTable();
    app.run = null;
    app.state = null;
    $("campResultOverlay").hidden = true;
    closeGoals();
    if (toHome === true) showHomeView();
    else if (day) showDaily(day);
    else showCampaign();
  }

  function openStyle() {
    app.peekCards = null;
    applyCards();
    // Titolo e tavolo valgono dal prossimo tavolo che crei: in mezzo a una partita non si scelgono.
    for (const id of ["styleHint", "titleGroup", "feltGroup"]) $(id).hidden = !$("screenGame").hidden;
    fillStyle();
    $("styleOverlay").hidden = false;
  }

  /** Chiude Personalizza: un mazzo guardato senza sceglierlo torna a quello di prima. */
  function closeStyle() {
    if (app.peekCards) {
      app.peekCards = null;
      applyCards();
    }
    $("styleOverlay").hidden = true;
  }

  /** Gli ambienti, da scegliere guardandoli; il tavolo di prova e' quello dell'ambiente scelto. */
  function fillScenes() {
    $("sceneGroup").hidden = app.office || !sceneWorks();
    const box = $("styleScene");
    box.innerHTML = "";
    for (const id of SCENA.AMBIENTI) {
      const chosen = sceneId() === id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "scene-btn" + (chosen ? " active" : "");
      btn.setAttribute("aria-pressed", String(chosen));
      btn.dataset.value = id;
      btn.dataset.scena = id; // ognuno coi suoi colori
      btn.innerHTML = SCENA.miniatura(id, `m-${id}-`) + `<span>${escapeHtml(t(SCENE_NAMES[id]))}</span>`;
      btn.onclick = () => {
        store.set("scena", id);
        applyScene();
        fillStyle();
        // I pulsanti sono stati ridisegnati: chi usa la tastiera resta su quello che ha scelto.
        const again = Array.from(box.children).find((b) => b.dataset.value === id);
        if (again) again.focus();
      };
      box.appendChild(btn);
    }
    $("previewScene").innerHTML = SCENA.miniatura(sceneId(), "p-");
    const cards = $("previewCards");
    cards.innerHTML = "";
    for (const code of ["AS", "QD", "8C"]) cards.appendChild(cardEl(code));
  }

  /** Per ogni tipo di premio: quello di sempre e quelli sbloccati, gia' scelti in evidenza. */
  function fillStyle() {
    fillScenes();
    const C = camp();
    if (!C) return;
    const can = C.equippable(loadProgress());
    const look = loadLook();
    const boxes = { title: "styleTitle", felt: "styleFelt", cards: "styleCards" };
    for (const kind of ["title", "felt", "cards"]) {
      const box = $(boxes[kind]);
      box.innerHTML = "";
      for (const value of [null, ...can[kind]]) {
        const btn = document.createElement("button");
        btn.type = "button";
        const chosen = (look[kind] || null) === value;
        btn.className = "ghost" + (chosen ? " active" : "");
        btn.textContent = value ? lookName(kind, value) : t(kind === "title" ? "camp.none" : "camp.classic");
        btn.setAttribute("aria-pressed", String(chosen));
        // Il campione disegnato nel pulsante: il panno o la carta di quello stile.
        if (value) btn.dataset.value = value;
        if (kind === "felt") btn.dataset.felt = value || "classico";
        btn.onclick = () => {
          const next = { ...loadLook() };
          if (value) next[kind] = value;
          else delete next[kind];
          // Scegliere un mazzo (o tornare al classico) chiude l'anteprima di un altro.
          if (kind === "cards") app.peekCards = null;
          saveLook(next);
          fillStyle();
          renderProfile();
          drawHome(); // il tavolo che si vede in home e' il tuo
        };
        box.appendChild(btn);
      }
      // I mazzi non ancora tuoi si vedono, col lucchetto: un tocco li mostra sul tavolo di
      // prova, senza cambiare quello che hai scelto; un secondo tocco torna indietro.
      if (kind === "cards") {
        for (const reward of C.REWARDS.filter((r) => r.kind === "cards" && !can.cards.includes(r.value))) {
          const name = lookName("cards", reward.value);
          const peeking = app.peekCards === reward.value;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "ghost locked" + (peeking ? " peek" : "");
          btn.textContent = name;
          btn.dataset.value = reward.value; // il campione nel pulsante, come per quelli sbloccati
          btn.setAttribute("aria-pressed", String(peeking));
          btn.setAttribute("aria-label", `${name}, ${deckNeed(reward)}`);
          btn.insertAdjacentHTML("beforeend", `<span class="lk" aria-hidden="true">${ICON_LOCK}</span>`);
          btn.onclick = () => {
            app.peekCards = peeking ? null : reward.value;
            applyCards();
            fillStyle();
            // I pulsanti sono stati ridisegnati: chi usa la tastiera ritrova il fuoco sul mazzo che ha toccato.
            const again = Array.from(box.children).find((b) => b.dataset.value === reward.value && String(b.className).startsWith("ghost locked"));
            if (again) again.focus();
          };
          box.appendChild(btn);
        }
      }
    }

    // L'anteprima: il tuo tavolo, le tue carte e la targhetta che vedono gli altri.
    const preview = $("stylePreview");
    if (look.felt && $("screenGame").hidden) preview.dataset.felt = look.felt;
    else delete preview.dataset.felt; // al tavolo resta quello su cui si gioca
    const name = $("playerName").value.trim() || app.name || t("camp.you");
    putFace($("previewAvatar"), name);
    $("previewName").textContent = name;
    $("previewTitle").textContent = lookName("title", look.title);
    // Si guarda un mazzo non ancora tuo: al posto della targhetta, come averlo.
    const peeked = C.REWARDS.find((r) => r.kind === "cards" && r.value === app.peekCards && !can.cards.includes(r.value));
    $("previewPlate").hidden = !!peeked;
    $("previewNote").hidden = !peeked;
    if (peeked) $("previewNeed").textContent = deckNeed(peeked);
  }

  /* ---------------------------------------------------- sfida del giorno -- */

  // daily.js e' un modulo, come la campagna: c'e' solo nel sito statico e nell'app.
  const daily = () => window.TRANS_DAILY || null;
  // Chiavi scritte per intero, come SUIT_KEYS: il test delle lingue le trova.
  const TIER_KEYS = { bronzo: "daily.tier_bronzo", argento: "daily.tier_argento", oro: "daily.tier_oro", platino: "daily.tier_platino" };
  const NEXT_KEYS = { bronzo: "daily.next_bronzo", argento: "daily.next_argento", oro: "daily.next_oro", platino: "daily.next_platino" };
  const DAILY_LEVELS = { normale: "daily.level_normale", esperto: "daily.level_esperto" };
  const RULE_KEYS = {
    double: "daily.rule_double", no_hook: "daily.rule_no_hook", first_last: "daily.rule_first_last", hidden_bids: "daily.rule_hidden_bids",
  };
  const dailyAvailable = () => !!(daily() && window.TRANS_TRANSPORT);

  function loadDaily() {
    const D = daily();
    return D ? D.parseDaily(store.get("daily", "")) : null;
  }

  function saveDaily(progress) {
    store.set("daily", JSON.stringify(progress));
  }

  /** Le sfide gia' preparate nel mese: si tengono per non rifare i conti. */
  function savedChallenges() {
    try {
      const data = JSON.parse(store.get("challenges", "{}"));
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  // Le sfide preparate in questa sessione: se il salvataggio non riesce (memoria
  // piena, navigazione privata) non si rifanno i conti a ogni apertura.
  const readyChallenges = new Map();

  function cachedChallenge(date) {
    const D = daily();
    if (readyChallenges.has(date)) return readyChallenges.get(date);
    const saved = savedChallenges();
    return D && Object.hasOwn(saved, date) ? D.parseChallenge(saved[date], date) : null;
  }

  function saveChallenge(spec) {
    // Restano solo quelle del mese in corso: gli altri giorni non si giocano piu'.
    const month = daily().dateKey().slice(0, 7);
    const kept = Object.fromEntries(Object.entries(savedChallenges()).filter(([date]) => date.slice(0, 7) === month));
    kept[spec.date] = spec;
    store.set("challenges", JSON.stringify(kept));
  }

  // Una preparazione alla volta per giorno: riaprire la schermata non rifa' i conti.
  const preparing = new Map();

  /**
   * La sfida di un giorno: dal salvataggio, o preparata in sottofondo. Con
   * mainThread false (all'avvio) solo in un worker: se il worker non c'e', null,
   * e si prepara aprendo la schermata.
   */
  function prepareChallenge(date, mainThread = true) {
    const cached = cachedChallenge(date);
    if (cached) return Promise.resolve(cached);
    let job = preparing.get(date);
    if (!job) {
      job = daily().computeChallenge(date, { mainThread }).then((spec) => {
        preparing.delete(date);
        if (spec) {
          readyChallenges.set(date, spec);
          saveChallenge(spec);
        }
        return spec;
      }, (err) => {
        preparing.delete(date);
        throw err;
      });
      preparing.set(date, job);
    }
    return mainThread ? job.then((spec) => spec || prepareChallenge(date, true)) : job;
  }

  /** Giorno, mese e giorno della settimana nella lingua scelta. */
  function dateParts(date) {
    const [year, month, day] = date.split("-").map(Number);
    const when = new Date(Date.UTC(year, month - 1, day));
    const format = (options) => new Intl.DateTimeFormat(I18N.lang(), { timeZone: "UTC", ...options }).format(when);
    return {
      year,
      day,
      month: format({ month: "long" }),
      monthShort: format({ month: "short" }).replace(".", ""),
      weekday: format({ weekday: "long" }),
    };
  }

  const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

  /** "8 dicembre", "December 8". */
  function dayName(date) {
    const p = dateParts(date);
    return I18N.lang() === "en" ? `${p.month} ${p.day}` : `${p.day} ${p.month}`;
  }

  /** "Bronzo di dicembre", "December Bronze". */
  function badgeName(tier, month) {
    return t("daily.badge_of", { tier: t(TIER_KEYS[tier]), month: dateParts(`${month}-01`).month });
  }

  /** Come va il mese, in una riga: "Dicembre: 3 di 7 per il bronzo". */
  function monthLine(status) {
    const month = capital(dateParts(`${status.month}-01`).month);
    if (!status.next) return t("daily.all_done", { month });
    return t(NEXT_KEYS[status.next.tier], { month, have: num(status.next.have), need: num(status.next.need) });
  }

  /** In home: il foglietto con la data, "Nuova" finche' oggi non hai giocato, e come va il mese. */
  function renderHomeDaily() {
    const D = daily();
    const on = dailyAvailable();
    $("dailyPanel").hidden = !on;
    // Con la sfida i riquadri di "Da solo" sono quattro, due per riga.
    $("soloPanel").classList.toggle("quad", on);
    $("soloPanel").classList.toggle("trio", !!window.TRANS_TRANSPORT && !on);
    if (!on) return;
    const today = D.dateKey();
    const progress = loadDaily();
    const parts = dateParts(today);
    $("dailySlipMonth").textContent = parts.monthShort;
    $("dailySlipDay").textContent = String(parts.day);
    $("dailyNew").hidden = !!progress.days[today];
    const month = monthLine(D.monthStatus(progress, today.slice(0, 7)));
    $("dailyMini").textContent = month;
    $("dailyMonthShort").textContent = parts.monthShort;
    $("dailyDayShort").textContent = String(parts.day);
    $("dailyNewShort").hidden = !!progress.days[today];
    $("dailyShort").textContent = progress.days[today] ? month : t("daily.short");
  }

  function showDaily(date = null) {
    if (!dailyAvailable()) return;
    app.view = "daily";
    app.dailyDay = date;
    showScreen("daily");
    renderDaily();
  }

  /** Il biglietto del giorno scelto, il mese, il distintivo da prendere e il risultato da condividere. */
  function renderDaily() {
    const D = daily();
    if (!D) return;
    const today = D.dateKey();
    // A mezzanotte, o tornando un altro giorno, il giorno scelto puo' non valere piu'.
    if (!app.dailyDay || !D.playable(app.dailyDay, today)) app.dailyDay = today;
    const date = app.dailyDay;
    const progress = loadDaily();
    renderTicket(date, progress);
    renderMonth(today, date, progress);
    const status = D.monthStatus(progress, today.slice(0, 7));
    $("dailyNext").textContent = monthLine(status);
    $("dailyBar").style.width = status.next ? Math.round((100 * Math.min(status.next.have, status.next.need)) / status.next.need) + "%" : "100%";
    $("dailyMedal").className = "disc mini-medal " + (status.next ? status.next.tier : "platino");
    const best = progress.days[date] && progress.days[date].best;
    $("dailyShare").hidden = !best;
    if (best) {
      $("dailyShareLabel").textContent = t("daily.share_label", { date: date === today ? t("daily.today") : dayName(date) });
      $("dailyShareText").textContent = D.shareText(date, best, I18N.lang());
    }
  }

  // Le etichette dei round speciali come le scrive il motore: le traduce I18N.engine.
  const ROUND_LABELS = { blind: "BUIO", no_trump: "NO BRISCOLA", misere: "A PERDERE" };

  /** Quello che cambia al tavolo quel giorno: la regola, il round speciale, la carta col sigillo. */
  function dailyNotes(spec, mission) {
    const notes = [];
    if (spec.rule) {
      const kind = modifierKind(spec.rule);
      if (kind === "trump") {
        notes.push(t("daily.rule", { rule: t("daily.rule_trump", { suit: t(SUIT_KEYS[spec.rule.slice(6)]) }) }));
      } else {
        notes.push(`${t("daily.rule", { rule: t(RULE_KEYS[kind]) })} (${t(modifierText(spec.rule)[1])})`);
      }
    }
    spec.schedule.forEach(([, kind], i) => {
      if (ROUND_LABELS[kind]) notes.push(t("daily.special_round", { n: i + 1, kind: tr(ROUND_LABELS[kind]) }));
    });
    return [...notes, ...missionNotes(mission)];
  }

  function renderTicket(date, progress) {
    const D = daily();
    const parts = dateParts(date);
    $("ticketWeekday").textContent = parts.weekday;
    $("ticketDay").textContent = String(parts.day);
    $("ticketMonth").textContent = parts.month;
    const spec = cachedChallenge(date);
    $("ticketWait").hidden = !!spec;
    $("ticketGoals").hidden = !spec;
    $("btnDailyPlay").disabled = !spec;
    if (!spec) {
      // Si prepara (in un worker, se c'e'): intanto il biglietto dice che arriva.
      $("ticketTitle").textContent = "";
      $("ticketMeta").textContent = "";
      $("ticketWait").textContent = t("daily.wait");
      prepareChallenge(date).then(
        () => { if (!$("screenDaily").hidden && app.dailyDay === date) renderDaily(); },
        () => { if (app.dailyDay === date) $("ticketWait").textContent = t("daily.failed"); },
      );
      return;
    }
    const mission = D.dailyMission(spec);
    const saved = progress.days[date];
    $("ticketTitle").textContent = L(mission.title);
    $("ticketMeta").textContent = t("daily.meta", {
      rounds: num(spec.schedule.length), count: num(spec.opponents.length), level: t(DAILY_LEVELS[spec.opponents[0][1]]),
    });
    fillGoals($("ticketGoal"), [[mission.goal.text, !!(saved && saved.done)]]);
    fillGoals($("ticketStars"), mission.stars.map((star, i) => [star.text, !!(saved && saved.stars[i])]));
    const notes = dailyNotes(spec, mission);
    const list = $("ticketNotes");
    list.innerHTML = "";
    for (const note of notes) {
      const li = document.createElement("li");
      li.textContent = note;
      list.appendChild(li);
    }
    list.hidden = notes.length === 0;
    $("btnDailyPlay").textContent = t(saved ? "daily.retry" : "daily.play");
  }

  /** Il calendario del mese: i giorni giocati con le stelle, oggi in evidenza, i giorni dopo spenti. */
  function renderMonth(today, selected, progress) {
    const D = daily();
    const month = today.slice(0, 7);
    const parts = dateParts(today);
    $("monthTitle").textContent = `${capital(parts.month)} ${parts.year}`;
    const week = $("monthWeek");
    week.innerHTML = "";
    for (const letter of t("daily.week").split(" ")) {
      const span = document.createElement("span");
      span.textContent = letter;
      week.appendChild(span);
    }
    const grid = $("monthGrid");
    grid.innerHTML = "";
    const [year, m] = month.split("-").map(Number);
    const offset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7; // da lunedi'
    for (let i = 0; i < offset; i++) grid.appendChild(document.createElement("span"));
    for (const date of D.monthDays(month)) {
      const btn = document.createElement("button");
      btn.type = "button";
      const saved = progress.days[date];
      const stars = D.dayStars(progress, date);
      const later = date > today;
      btn.className = "day" + (saved ? " played" : "") + (date === today ? " today" : "") + (date === selected ? " selected" : "");
      btn.disabled = later;
      const n = document.createElement("span");
      n.className = "day-n";
      n.textContent = String(Number(date.slice(8)));
      const marks = document.createElement("span");
      marks.className = "day-stars";
      marks.textContent = saved ? "★".repeat(stars) + "☆".repeat(3 - stars) : "";
      btn.append(n, marks);
      btn.setAttribute("aria-label", `${dayName(date)}, ${saved ? t("camp.stars_label", { n: stars }) : t(later ? "daily.not_yet" : "daily.not_played")}`);
      btn.setAttribute("aria-pressed", String(date === selected));
      btn.onclick = () => {
        app.dailyDay = date;
        renderDaily();
      };
      grid.appendChild(btn);
    }
  }

  /** La sfida si gioca nella pagina, come le missioni: stesse carte e stessi bot a ogni tentativo. */
  function startDaily(date, resume = null) {
    const D = daily();
    // Una partita cominciata prima di mezzanotte si finisce, anche se il mese e' chiuso.
    if (!dailyAvailable() || (!resume && !D.playable(date, D.dateKey()))) return false;
    const spec = cachedChallenge(date);
    if (!spec) return false;
    $("campResultOverlay").hidden = true;
    closeBadges();
    closeGoals();
    if (app.link) app.link.close();
    const mission = D.dailyMission(spec);
    app.run = { mission: mission.id, daily: spec, dailyMission: mission, result: null, live: null };
    app.state = null;
    app.wantConnection = false;
    app.offline = false;
    const name = homeName() || app.name || t("camp.you");
    app.link = window.TRANS_TRANSPORT.create({
      daily: spec,
      resume,
      onOpen: () => send({ type: "join", room: null, name, player_id: null, secret: null, look: visibleLook() }),
      onMessage: handleMessage,
      onClose: (reason) => {
        if (!reason || !reason.fatal) return;
        toast(reason.message ? tr(reason.message) : t("conn.closed"), "error");
        leaveMission();
      },
    });
    return true;
  }

  /** L'esito della sfida: si salva subito (stelle, partita migliore, distintivo), poi si mostra. */
  function dailyResult(msg) {
    const D = daily();
    const evaluation = { goal: msg.goal === true, stars: Array.isArray(msg.stars) ? msg.stars.map((s) => s === true) : [] };
    const squares = Array.isArray(msg.squares) ? msg.squares.map((s) => s === true) : [];
    const { progress, badge } = D.recordDaily(loadDaily(), app.run.daily.date, evaluation, squares, Number(msg.score), D.dateKey());
    saveDaily(progress);
    app.run.result = { ...msg, ...evaluation, badge };
    fillMissionResult();
    if (app.state) render();
    cueResult();
    syncStats(true, RESULT_SETTLED_MS);
  }

  /** Dove si gioca. Nell'app l'indirizzo della pagina e' https://localhost: quello da passare
   * agli altri e' il sito pubblico, che la build dell'app incorpora. */
  const gameUrl = () => window.TRANS_SHARE_URL || location.origin + location.pathname;

  /** Il risultato da condividere: col menu del telefono dove il browser lo permette, se no si copia. */
  async function shareDay(date) {
    const D = daily();
    const saved = D && loadDaily().days[date];
    if (!saved || !saved.best) return;
    const text = `${D.shareText(date, saved.best, I18N.lang())}\n${gameUrl()}`;
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return; // chiuso senza scegliere: va bene cosi'
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(t("daily.copied"));
    } catch {
      prompt(t("daily.copy_prompt"), text);
    }
  }

  /* --- la bacheca dei distintivi --- */

  // I colori di ogni distintivo (nastro, metallo, campo, inchiostro, luce, perline,
  // foglie), dalla direzione artistica della Fase 1. Il nastro riprende i panni.
  const MEDALS = {
    bronzo: { rb: "#7a2434", rs: "#c4912b", rc: "#e8c462", metal: ["#5a3418", "#c98a4b", "#8a5426", "#f0b27a", "#7a4520", "#d69a5c", "#5a3418"],
      field: ["#d79a5f", "#8a5426"], ink: "#4a2a12", hl: "#ffd9ae", bead: "#f3c08b", leaf: "#b77a40", iri: 0 },
    argento: { rb: "#1f3f70", rs: "#dfe3ea", rc: "#9fb0c8", metal: ["#5d6570", "#e6e9ee", "#9aa3ad", "#ffffff", "#8a939e", "#d5dae0", "#5d6570"],
      field: ["#f2f4f7", "#9aa3ad"], ink: "#3e4650", hl: "#ffffff", bead: "#ffffff", leaf: "#b8c0c9", iri: 0 },
    oro: { rb: "#1f7351", rs: "#e8c462", rc: "#0d3a2a", metal: ["#9a6a15", "#f2d67a", "#c4912b", "#fff2ad", "#b78722", "#f5da83", "#a5741a"],
      field: ["#fbe7a1", "#c4912b"], ink: "#5e3d05", hl: "#fff6cf", bead: "#fff2ad", leaf: "#d9b04f", iri: 0 },
    platino: { rb: "#15151a", rs: "#dfe7f1", rc: "#e8c462", metal: ["#5e6a78", "#dfe7f1", "#a7b4c4", "#ffffff", "#c7d3e3", "#eef3fa", "#8592a3"],
      field: ["#f7faff", "#b4c0cf"], ink: "#3d4656", hl: "#ffffff", bead: "#ffffff", leaf: "#c9d4e2", iri: 1 },
  };

  // Il motivo di ogni mese, da gennaio: tratto e puntini (su 24x24).
  const MONTH_MOTIFS = [
    ["M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5", ""],
    ["M3 9c3-2 6-2 9 0 3-2 6-2 9 0 0 4-2 7-5 7-2 0-3-1.5-4-3-1 1.5-2 3-4 3-3 0-5-3-5-7zM7 11.5h2.5M14.5 11.5H17", ""],
    ["M5 20C9 15 13 11 19 5M12 12l-3-1M15 9l1 3", "M8 11h.01M10 14h.01M13 10h.01M16 7h.01M17 12h.01M12 16h.01"],
    ["M2 7c5 0 8 3 10 6 2-3 5-6 10-6-4 2-6 5-7 9l-3-2-3 2c-1-4-3-7-7-9z", ""],
    ["M12 21v-7M12 14c-3 0-5-2-5-5 0-2 2-4 5-4s5 2 5 4c0 3-2 5-5 5zM12 5c-1 2-1 4 0 5 1-1 1-3 0-5M9 18c-2 0-3-1-4-3 2 0 3 1 4 3zM15 18c2 0 3-1 4-3-2 0-3 1-4 3z", ""],
    ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1", ""],
    ["M2 15c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3M2 19.5c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3M13 9c0-3 2.5-5 6-5", ""],
    ["M3 9a9 9 0 0 0 18 0zM5.5 9a6.5 6.5 0 0 0 13 0", "M9 12.5h.01M12 14.5h.01M15 12.5h.01"],
    ["M12 8V3M12 4c2-1 4-1 5 1", "M8 9h.01M12 9h.01M16 9h.01M10 12.5h.01M14 12.5h.01M12 16h.01"],
    ["M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l9-9", ""],
    ["M12 4c4 3 7 6 7 10a7 7 0 0 1-14 0c0-4 3-7 7-10zM6 15.5c3 1.5 9 1.5 12 0", ""],
    ["M9 13l1.2 2.6 2.8.3-2.1 1.9.6 2.8L9 19.2l-2.5 1.4.6-2.8L5 15.9l2.8-.3zM13 11c3-2 5-4 8-8M14.5 14c2.5-1 4.5-2.5 6.5-5M11 9c1.5-2 3-4 4-6", ""],
  ];

  /** Il motivo del mese, per un medaglione piccolo. */
  function motifSvg(index) {
    const [line, dots] = MONTH_MOTIFS[index];
    return '<svg class="motif" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      `<path d="${line}" stroke-width="1.6"/>` + (dots ? `<path d="${dots}" stroke-width="3.2"/>` : "") + "</svg>";
  }

  let laurel = null;
  /** I due rami d'alloro attorno al campo: si calcolano una volta. */
  function laurelPaths() {
    if (laurel) return laurel;
    const f = (n) => n.toFixed(1);
    const cx = 100, cy = 174, r = 46;
    const branch = (from, to, count) => {
      let leaves = "";
      for (let i = 0; i < count; i++) {
        const th = ((from + ((to - from) * i) / (count - 1)) * Math.PI) / 180;
        const s = to > from ? 1 : -1;
        const bx = cx + r * Math.cos(th), by = cy + r * Math.sin(th);
        const tx = -Math.sin(th) * s, ty = Math.cos(th) * s, nx = Math.cos(th), ny = Math.sin(th);
        const len = 11 - i * 0.6, w = 4;
        for (const side of [1, -1]) {
          const phi = ((42 * Math.PI) / 180) * side;
          const ux = tx * Math.cos(phi) + nx * Math.sin(phi), uy = ty * Math.cos(phi) + ny * Math.sin(phi);
          const ex = bx + ux * len, ey = by + uy * len, mx = (bx + ex) / 2, my = (by + ey) / 2, px = -uy * w, py = ux * w;
          leaves += `M${f(bx)} ${f(by)}Q${f(mx + px)} ${f(my + py)} ${f(ex)} ${f(ey)}Q${f(mx - px)} ${f(my - py)} ${f(bx)} ${f(by)}Z`;
        }
      }
      const a = (from * Math.PI) / 180, b = (to * Math.PI) / 180;
      const stem = `M${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}A${r} ${r} 0 0 ${to > from ? 1 : 0} ${f(cx + r * Math.cos(b))} ${f(cy + r * Math.sin(b))}`;
      return { leaves, stem };
    };
    const left = branch(102, 192, 6), right = branch(78, -12, 6);
    laurel = { stems: left.stem + right.stem, leaves: left.leaves + right.leaves };
    return laurel;
  }

  /** La medaglia del mese in grande: nastro, metallo, perline, alloro, mese e anno, motivo. */
  function medalSvg(tier, month, label) {
    const c = MEDALS[tier];
    const index = Number(month.slice(5, 7)) - 1;
    const [line, dots] = MONTH_MOTIFS[index];
    const arc = `${dateParts(`${month}-01`).month} · ${month.slice(0, 4)}`.toUpperCase();
    const { stems, leaves } = laurelPaths();
    const ribbon = [[0, "rb"], [0.17, "rb"], [0.17, "rs"], [0.24, "rs"], [0.24, "rb"], [0.45, "rb"], [0.45, "rc"], [0.55, "rc"],
      [0.55, "rb"], [0.76, "rb"], [0.76, "rs"], [0.83, "rs"], [0.83, "rb"], [1, "rb"]]
      .map(([at, key]) => `<stop offset="${at}" stop-color="${c[key]}"/>`).join("");
    const metal = c.metal.map((color, i) => `<stop offset="${[0, 0.18, 0.36, 0.52, 0.68, 0.84, 1][i]}" stop-color="${color}"/>`).join("");
    const motif = (color, width, shift) => `<g transform="translate(${77 - shift} ${156 - shift}) scale(1.9)" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${shift ? "" : ' opacity=".8"'}>` +
      `<path d="${line}"/>${dots ? `<path d="${dots}" stroke-width="${width * 2}"/>` : ""}</g>`;
    const text = (fill, move) => `<text font-family="Bodoni Moda, Georgia, serif" font-size="10.5" font-weight="700" letter-spacing="1.4" fill="${fill}"${move}>` +
      `<textPath href="#mArc" startOffset="50%" text-anchor="middle">${escapeHtml(arc)}</textPath></text>`;
    return `<svg viewBox="0 0 200 256" role="img" aria-label="${escapeHtml(label)}"><defs>` +
      `<linearGradient id="mRib" x1="0" y1="0" x2="1" y2="0">${ribbon}</linearGradient>` +
      '<linearGradient id="mShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></linearGradient>' +
      `<linearGradient id="mMetal" x1="0" y1="0" x2="1" y2="1">${metal}</linearGradient>` +
      '<linearGradient id="mIri" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b7a6ff" stop-opacity=".4"/><stop offset=".35" stop-color="#9ff3e1" stop-opacity=".28"/><stop offset=".7" stop-color="#ffd6f0" stop-opacity=".32"/><stop offset="1" stop-color="#a6c8ff" stop-opacity=".34"/></linearGradient>' +
      `<radialGradient id="mField" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="${c.field[0]}"/><stop offset="1" stop-color="${c.field[1]}"/></radialGradient>` +
      '<path id="mArc" d="M48 174 A52 52 0 0 1 152 174"/></defs>' +
      '<polygon points="64,0 136,0 136,80 100,100 64,80" fill="url(#mRib)"/>' +
      '<polygon points="64,0 136,0 136,80 100,100 64,80" fill="url(#mShade)"/>' +
      '<circle cx="100" cy="99" r="8" fill="none" stroke="url(#mMetal)" stroke-width="4"/>' +
      '<circle cx="100" cy="174" r="74" fill="url(#mMetal)"/>' +
      (c.iri ? '<circle cx="100" cy="174" r="74" fill="url(#mIri)"/>' : "") +
      `<circle cx="100" cy="174" r="73.2" fill="none" stroke="${c.ink}" stroke-opacity=".55" stroke-width="1.5"/>` +
      `<circle cx="100" cy="174" r="66" fill="none" stroke="${c.bead}" stroke-width="4.6" stroke-linecap="round" stroke-dasharray="0.1 8.2"/>` +
      `<circle cx="100" cy="174" r="59" fill="url(#mField)" stroke="${c.hl}" stroke-opacity=".75" stroke-width="1.2"/>` +
      `<path d="${stems}" fill="none" stroke="${c.ink}" stroke-width="1.6" stroke-linecap="round"/>` +
      `<path d="${leaves}" fill="${c.leaf}" stroke="${c.ink}" stroke-width=".7"/>` +
      text(c.hl, ' transform="translate(.6 .8)"') + text(c.ink, "") +
      motif(c.hl, 1.9, 0) + motif(c.ink, 1.5, 1) +
      '<ellipse cx="72" cy="140" rx="36" ry="10" transform="rotate(-38 72 140)" fill="#fff" opacity=".2"/></svg>';
  }

  /**
   * Il distintivo di un mese nella bacheca: preso, in corso, mancato, prima che
   * la sfida esistesse o ancora da venire. Il mese senza distintivo resta in
   * rilievo, senza rimproveri.
   */
  function badgeInfo(progress, month, today) {
    const D = daily();
    const current = today.slice(0, 7);
    if (month < D.FIRST_MONTH) return { look: "before", caption: t("daily.badge_before"), detail: t("daily.badge_before_long") };
    if (month > current) return { look: "future", caption: t("daily.badge_later"), detail: t("daily.badge_future") };
    const status = D.monthStatus(progress, month);
    if (status.tier) {
      const earned = status.earned[status.tier];
      const stats = t("daily.badge_stats", { done: num(status.done), stars: num(status.stars) });
      return {
        look: status.tier, tier: status.tier, caption: t(TIER_KEYS[status.tier]),
        detail: earned ? `${stats} · ${t("daily.badge_on", { date: dayName(earned) })}` : stats,
      };
    }
    if (month === current) {
      return {
        look: "ongoing", tier: status.next.tier, share: status.next.have / status.next.need,
        caption: t("daily.badge_progress", { have: num(status.next.have), need: num(status.next.need) }),
        detail: monthLine(status),
      };
    }
    return { look: "none", caption: t("daily.badge_none"), detail: t("daily.badge_missed", { done: num(status.done) }) };
  }

  function openBadges() {
    const D = daily();
    if (!D) return;
    const today = D.dateKey();
    app.badgeYear = Number(today.slice(0, 4));
    app.badgeMonth = today.slice(0, 7);
    renderBadges();
    $("badgesOverlay").hidden = false;
  }

  function closeBadges() {
    $("badgesOverlay").hidden = true;
  }

  /** Cambiando anno si guarda il mese piu' recente che ha senso: quello di oggi, o dicembre. */
  function badgeYear(step) {
    const today = daily().dateKey();
    app.badgeYear += step;
    app.badgeMonth = app.badgeYear === Number(today.slice(0, 4)) ? today.slice(0, 7) : `${app.badgeYear}-12`;
    renderBadges();
  }

  function renderBadges() {
    const D = daily();
    if (!D) return;
    const today = D.dateKey();
    const first = Number(D.FIRST_MONTH.slice(0, 4));
    const now = Number(today.slice(0, 4));
    const year = Math.min(Math.max(app.badgeYear || now, first), now);
    app.badgeYear = year;
    if (!app.badgeMonth || !app.badgeMonth.startsWith(`${year}-`)) app.badgeMonth = year === now ? today.slice(0, 7) : `${year}-12`;
    $("badgesYear").textContent = String(year);
    $("btnYearPrev").disabled = year <= first;
    $("btnYearNext").disabled = year >= now;
    const progress = loadDaily();
    const grid = $("badgesGrid");
    grid.innerHTML = "";
    for (let i = 0; i < 12; i++) {
      const month = `${year}-${String(i + 1).padStart(2, "0")}`;
      const info = badgeInfo(progress, month, today);
      const name = capital(dateParts(`${month}-01`).month);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `badge-cell ${info.look}` + (month === app.badgeMonth ? " selected" : "");
      // Il mese in corso: un anello che si riempie verso il prossimo distintivo.
      // "ongoing", non "progress": .progress e' la barra alta 4 px e schiacciava la casella.
      const ring = info.look === "ongoing"
        ? `<svg class="ring" viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="26" pathLength="100" stroke-dasharray="${Math.round(100 * info.share)} 100"/></svg>`
        : "";
      btn.innerHTML = `<span class="disc badge-disc">${ring}${motifSvg(i)}</span>` +
        `<span class="badge-month">${escapeHtml(name)}</span><span class="badge-caption">${escapeHtml(info.caption)}</span>`;
      btn.setAttribute("aria-label", `${name}: ${info.caption}`);
      btn.setAttribute("aria-pressed", String(month === app.badgeMonth));
      btn.onclick = () => {
        app.badgeMonth = month;
        renderBadges();
      };
      grid.appendChild(btn);
    }
    // Il mese scelto in grande: la medaglia presa, o in rilievo quella che manca.
    const month = app.badgeMonth;
    const info = badgeInfo(progress, month, today);
    const title = info.tier && info.look !== "ongoing"
      ? badgeName(info.tier, month)
      : `${capital(dateParts(`${month}-01`).month)} ${month.slice(0, 4)}`;
    const big = $("badgeBig");
    big.className = "badge-big" + (info.look === info.tier ? "" : " unearned");
    big.innerHTML = medalSvg(info.tier || "bronzo", month, title);
    $("badgeName").textContent = title;
    $("badgeCaption").textContent = info.detail;
  }

  /* ----------------------------------------------------------- scalata -- */

  // climb.js e' un modulo, come campaign.js: c'e' dove c'e' il tavolo nella pagina.
  const climbMod = () => window.TRANS_CLIMB || null;
  const climbAvailable = () => !!(climbMod() && window.TRANS_TRANSPORT);
  const climbPlaying = () => !!(app.run && app.run.climb);

  // Le icone a linea dei talismani e della carta azione (24x24, come le altre del gioco).
  const CLIMB_ICONS = {
    zero: '<ellipse cx="12" cy="12" rx="5.5" ry="8"/>',
    audace: '<path d="M13 3 5.5 13.5H11L10 21l7.5-10.5H12z"/>',
    ferma: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>',
    serie: '<circle cx="8.8" cy="12" r="4.6"/><circle cx="15.2" cy="12" r="4.6"/>',
    briscola: '<path d="M12 3l6.5 9L12 21 5.5 12z"/>',
    ultima: '<path d="M6 21V3.5M6 4.5h12l-3 4 3 4H6"/>',
    primoultimo: '<path d="M5 5v14M19 5v14"/><circle cx="12" cy="12" r="2.4"/>',
    quasi: '<circle cx="11" cy="13" r="7"/><circle cx="18" cy="5.8" r="1.7"/>',
    mazziere: '<rect x="5" y="6" width="10" height="14" rx="2" transform="rotate(-10 10 13)"/><rect x="10" y="4" width="10" height="14" rx="2" transform="rotate(10 15 11)"/>',
    nobile: '<path d="M4 18.5h16L21 8l-5 4-4-7-4 7-5-4z"/>',
    soglia: '<circle cx="9.5" cy="9.5" r="3.4"/><circle cx="14.5" cy="9.5" r="3.4"/><circle cx="9.5" cy="14.5" r="3.4"/><circle cx="14.5" cy="14.5" r="3.4"/><path d="M12 12.5c0 4 1.5 6 4 8.5"/>',
    ripescaggio: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6"/><path d="M6 6l3.4 3.4M18 6l-3.4 3.4M6 18l3.4-3.4M18 18l-3.4-3.4"/>',
    trofeo: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6M10 17h4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    croce: '<path d="M6 6l12 12M18 6L6 18"/>',
    piu: '<path d="M12 5v14M5 12h14"/>',
  };
  const HEART_PATH = "M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z";

  /** `small`: il segno piccolo sotto un medaglione (spunta o croce), piu' marcato. */
  function climbIcon(id, small = false) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${small ? 2.6 : 1.7}" stroke-linecap="round" ` +
      `stroke-linejoin="round" aria-hidden="true" focusable="false"${small ? ' width="12" height="12"' : ""}>${CLIMB_ICONS[id] || ""}</svg>`;
  }

  const livesLabel = (n, total) => t(n === 1 ? "climb.lives_one" : "climb.lives_many", { n: num(n), total: num(total) });

  function heartsHtml(n, total) {
    let hearts = "";
    for (let i = 0; i < total; i++) {
      hearts += `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="heart${i < n ? "" : " off"}" d="${HEART_PATH}"/></svg>`;
    }
    return `<span class="lives" role="img" aria-label="${escapeHtml(livesLabel(n, total))}">${hearts}</span>`;
  }

  /** I nomi di un talismano o della carta azione. */
  function climbName(id) {
    const C = climbMod();
    const def = C && (C.TALISMAN[id] || C.ACTION[id]);
    return def ? L(def.name) : "";
  }

  const climbText = (id) => {
    const C = climbMod();
    const def = C && (C.TALISMAN[id] || C.ACTION[id]);
    return def ? L(def.text) : "";
  };

  /* --- il salvataggio: trans.climb, letto senza fidarsi (parseRun) --- */

  function readClimb() {
    const C = climbMod();
    return C ? C.parseRun(store.get("climb", "")) : null;
  }

  function saveClimb(run) {
    const over = run.end && !(app.climbRun && app.climbRun.end);
    app.climbRun = run;
    store.set("climb", JSON.stringify(run));
    if (over && loadStats()) {
      saveStats(statsModule().addClimb(loadStats(), run));
      syncStats(true, 900);
    }
    return run;
  }

  /** La salita da continuare: quella salvata, se non e' finita. */
  function activeClimb() {
    const run = readClimb();
    return run && !run.end ? run : null;
  }

  /** Un tavolo cominciato e che non si puo' riprendere (si e' giocato ad altro) vale come mancato. */
  function reconcileClimb() {
    const C = climbMod();
    const run = readClimb();
    if (!C || !run || !run.inTable || climbPlaying() || (savedGame() || {}).climb) return;
    saveClimb(C.forfeitTable(run));
    toast(t("climb.forfeit_toast"));
  }

  /** Il tavolo che viene dopo: quello da giocare, o il prossimo mentre si scelgono i premi. */
  const climbNext = (run) => (run.phase === "offers" ? Math.min(run.k + 1, climbMod().DUEL) : run.k);

  const climbWhere = (run, index) => {
    const C = climbMod();
    return index === C.DUEL ? t("climb.sub_duel") : t("climb.sub_now", { n: num(index + 1), total: num(C.DUEL) });
  };

  /* --- la fascia in home --- */

  function renderHomeClimb() {
    const C = climbMod();
    const on = climbAvailable();
    $("climbPanel").hidden = !on;
    if (!on) return;
    const run = activeClimb();
    const { won, best } = (loadStats() || { climb: {} }).climb;
    $("climbSub").hidden = !!run;
    $("climbSub").textContent = t("climb.sub_new");
    $("climbNow").hidden = !run && !won && !best;
    $("climbNowText").textContent = run ? climbWhere(run, climbNext(run)) : won ? t("climb.won") : t("climb.best", { n: num(best), total: num(C.DUEL) });
    $("climbNowLives").innerHTML = run ? heartsHtml(run.lives, C.LIVES) : "";
    $("climbCta").textContent = t(run ? "camp.continue" : "camp.play");
    $("climbShort").textContent = $("climbNow").hidden ? t("climb.kicker") : $("climbNowText").textContent;
    $("climbLivesShort").innerHTML = $("climbNowLives").innerHTML;
  }

  /* --- la mappa --- */

  function openClimb() {
    const C = climbMod();
    if (!climbAvailable()) return;
    if ((savedGame() || {}).climb && resumeGame()) return;
    reconcileClimb();
    app.climbRun = activeClimb() || C.newRun();
    showClimb();
  }

  function showClimb() {
    app.view = "climb";
    showScreen("climb");
    renderClimb();
    resumeClimb();
  }

  /** Un pulsante-icona per un talismano o per la carta azione: si tocca per leggerlo. */
  function climbSlot(id, action) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "slot" + (action ? " action" : "");
    el.innerHTML = `<span class="tile-icon" aria-hidden="true">${climbIcon(id)}</span><span class="slot-name">${escapeHtml(climbName(id))}</span>`;
    el.setAttribute("aria-label", `${climbName(id)}: ${climbText(id)}`);
    el.onclick = () => openClimbTal(id);
    return el;
  }

  function climbEmptySlot() {
    const el = document.createElement("span");
    el.className = "slot empty";
    el.innerHTML = `<span class="tile-icon" aria-hidden="true">${climbIcon("piu")}</span><span class="slot-name">${escapeHtml(t("climb.empty"))}</span>`;
    return el;
  }

  function renderClimb() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run) return;
    const next = climbNext(run);
    const def = C.TABLES[next];
    const duel = next === C.DUEL;

    $("climbSummary").innerHTML = `${escapeHtml(climbWhere(run, next))} · ${heartsHtml(run.lives, C.LIVES)}`;
    $("climbBar").style.width = Math.round((100 * C.tablesCleared(run)) / C.DUEL) + "%";
    $("btnClimbCode").textContent = t("climb.code", { code: run.code });
    $("climbZone").textContent = duel ? L(def.title) : `${t("climb.table_n", { n: num(next + 1) })} · ${L(def.zone)}`;
    $("climbHint").textContent = duel ? t("climb.hint_duel", { edge: num(C.DUEL_EDGE) }) : t("climb.hint", { need: num(def.need) });

    // Il sentiero: i tavoli una volta in alto e una in basso, come nella campagna.
    const nodes = C.nodes(run);
    const points = nodes.map((_, i) => ({ x: ((i + 0.5) * 100) / nodes.length, y: i % 2 ? 62 : 30 }));
    const path = $("climbPath");
    path.innerHTML = trailSvg(points);
    nodes.forEach((node, i) => {
      const table = C.TABLES[i];
      const isDuel = i === C.DUEL;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "camp-mission " + node.state;
      card.disabled = node.state !== "now" || !!run.end;
      card.style.left = points[i].x + "%";
      card.style.top = points[i].y + "%";
      const state = node.state === "done" ? t("climb.st_done", { points: num(node.points) })
        : node.state === "missed" ? t("climb.st_missed", { points: num(node.points) })
          : t(node.state === "now" ? "climb.st_now" : "climb.st_locked");
      card.setAttribute("aria-label", `${isDuel ? L(table.title) : t("climb.table_n", { n: num(i + 1) })} · ${state}`);
      const small = (id) => climbIcon(id, true);
      const under = node.state === "done" ? `${small("check")} <b>${num(node.points)}</b>`
        : node.state === "missed" ? `${small("croce")} <b>${num(node.points)}</b>`
          : isDuel ? `<b>${escapeHtml(t("climb.duel_word"))}</b>`
            : `<b>${num(node.need)}</b> <span class="m-unit">${escapeHtml(t("climb.pts"))}</span>`;
      card.innerHTML =
        `<span class="disc m-disc">${isDuel ? climbIcon("trofeo") : num(i + 1)}</span>` +
        `<span class="m-need">${under}</span>` +
        `<span class="m-title">${escapeHtml(L(table.title))}</span>`;
      card.onclick = openClimbBrief;
      path.appendChild(card);
    });

    // I talismani che hai (cinque posti) e la carta azione (uno).
    const slots = $("climbSlots");
    slots.innerHTML = "";
    run.owned.forEach((id) => slots.appendChild(climbSlot(id, false)));
    for (let i = run.owned.length; i < C.MAX_TALISMANS; i++) slots.appendChild(climbEmptySlot());
    $("climbKitN").textContent = t("climb.kit_n", { n: num(run.owned.length), max: num(C.MAX_TALISMANS) });
    const action = $("climbAction");
    action.innerHTML = "";
    action.appendChild(run.actions.length ? climbSlot(run.actions[0], true) : climbEmptySlot());

    // Sul telefono in orizzontale le caselle salgono nella riga del titolo, solo icone.
    const mini = $("climbMini");
    mini.innerHTML = "";
    const miniSlot = (id, action2) => {
      const el = document.createElement(id ? "button" : "span");
      el.className = "mini-slot" + (action2 ? " action" : "") + (id ? "" : " empty");
      el.innerHTML = `<span class="tile-icon" aria-hidden="true">${climbIcon(id || "piu")}</span>`;
      if (id) {
        el.type = "button";
        el.title = climbName(id);
        el.setAttribute("aria-label", `${climbName(id)}: ${climbText(id)}`);
        el.onclick = () => openClimbTal(id);
      } else {
        el.setAttribute("aria-hidden", "true");
      }
      return el;
    };
    run.owned.forEach((id) => mini.appendChild(miniSlot(id, false)));
    for (let i = run.owned.length; i < C.MAX_TALISMANS; i++) mini.appendChild(miniSlot(null, false));
    const sep = document.createElement("span");
    sep.className = "mini-sep";
    sep.setAttribute("aria-hidden", "true");
    mini.appendChild(sep);
    mini.appendChild(miniSlot(run.actions[0] || null, true));

    const go = $("btnClimbGo");
    go.hidden = !!run.end;
    go.textContent = run.phase !== "map" ? t("camp.continue") : duel ? t("climb.go_duel") : t("climb.go", { n: num(next + 1) });
  }

  /** Quello che resta in sospeso (l'esito, i premi, la fine) si riapre da solo. */
  function resumeClimb() {
    const run = app.climbRun;
    if (!run) return;
    closeClimbOverlays();
    if (run.phase === "result") {
      fillClimbResult();
      $("climbResultOverlay").hidden = false;
    } else if (run.phase === "offers") {
      openClimbOffers();
    } else if (run.phase === "done") {
      openClimbEnd();
    }
  }

  function closeClimbOverlays() {
    for (const id of ["climbBriefOverlay", "climbResultOverlay", "climbOffersOverlay", "climbReplaceOverlay", "climbEndOverlay", "climbTalOverlay"]) {
      $(id).hidden = true;
    }
  }

  /* --- prima del tavolo --- */

  const joinNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${t("climb.and")} ${names[names.length - 1]}`);

  function openClimbBrief() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || run.phase !== "map" || run.end) return;
    const def = C.TABLES[run.k];
    const duel = !!def.duel;
    $("climbBriefMedal").innerHTML = duel ? climbIcon("trofeo") : num(run.k + 1);
    $("climbBriefEye").textContent = duel ? t("climb.duel_eye") : L(def.zone);
    $("climbBriefMeta").textContent = t("camp.format", { rounds: def.schedule.length, players: def.opponents.length + 1 });
    $("climbBriefTitle").textContent = duel ? L(def.title) : t("climb.table_n", { n: num(run.k + 1) });
    $("climbBriefStory").textContent = duel
      ? t("climb.duel_story", { edge: num(C.DUEL_EDGE) })
      : t("climb.vs", { names: joinNames(def.opponents.map(([name]) => name)) });

    // I round che cambiano le regole, poi i modificatori e le carte speciali del tavolo.
    const notes = [];
    def.schedule.forEach(([, kind], i) => {
      const key = { blind: "climb.note_blind", no_trump: "climb.note_no_trump", misere: "climb.note_misere" }[kind];
      if (!key) return;
      const round = i === def.schedule.length - 1 ? t("climb.round_last") : t("climb.round_n", { n: num(i + 1) });
      notes.push(t(key, { round }));
    });
    notes.push(...missionNotes({ specials: def.specials, modifiers: def.modifiers }));
    const list = $("climbBriefNotes");
    list.innerHTML = "";
    for (const note of notes) {
      const li = document.createElement("li");
      li.textContent = note;
      list.appendChild(li);
    }
    list.hidden = notes.length === 0;

    const goal = $("climbBriefGoal");
    goal.innerHTML = "";
    const li = document.createElement("li");
    li.textContent = duel ? t("climb.duel_goal", { edge: num(C.DUEL_EDGE) }) : t("climb.brief_goal", { need: num(def.need) });
    goal.appendChild(li);

    const tal = $("climbBriefTal");
    tal.innerHTML = "";
    for (const id of run.owned) {
      const item = document.createElement("li");
      item.innerHTML = `${climbIcon(id)}${escapeHtml(climbName(id))}`;
      tal.appendChild(item);
    }
    $("climbBriefTalH").hidden = !run.owned.length;
    tal.hidden = !run.owned.length;
    $("climbBriefOverlay").hidden = false;
  }

  function closeClimbBrief() {
    $("climbBriefOverlay").hidden = true;
  }

  /* --- il tavolo --- */

  /** Si gioca nella pagina, contro i bot, come una missione. Da qui uscire senza finire costa il tavolo. */
  function startClimbTable(resume = null) {
    const C = climbMod();
    let run = app.climbRun;
    if (!C || !run || run.phase !== "map" || run.end || !climbAvailable()) return;
    run = saveClimb(C.startTable(run));
    closeClimbOverlays();
    closeGoals();
    if (app.link) app.link.close();
    app.run = { climb: true, k: run.k, result: null, live: null, done: false };
    app.state = null;
    app.wantConnection = false;
    app.offline = false;
    const name = homeName() || app.name || t("camp.you");
    app.link = window.TRANS_TRANSPORT.create({
      climb: run,
      resume,
      onOpen: () => send({ type: "join", room: null, name, player_id: null, secret: null, look: visibleLook() }),
      onMessage: handleMessage,
      onClose: (reason) => {
        if (!reason || !reason.fatal) return;
        toast(reason.message ? tr(reason.message) : t("conn.closed"), "error");
        leaveClimbTable(false);
      },
    });
  }

  /** Il cartellino in alto: punti di adesso, soglia e vite. */
  function fillClimbChip() {
    const C = climbMod();
    const run = app.climbRun;
    if (!climbPlaying() || !C || !run) return;
    const live = app.run.live;
    const points = live ? live.points : 0;
    const need = live ? live.need : C.needFor(run.k, 0);
    const chip = $("chipGoal");
    chip.innerHTML = `${escapeHtml(t("climb.chip", { points: num(points), need: num(need) }))} ${heartsHtml(run.lives, C.LIVES)}`;
    chip.setAttribute("aria-label", t("climb.chip_label", { points: num(points), need: num(need), lives: livesLabel(run.lives, C.LIVES) }));
    chip.removeAttribute("title");
    $("chipRoom").textContent = run.k === C.DUEL ? t("climb.room_duel") : t("climb.room_chip", { n: num(run.k + 1) });
  }

  /** A ogni round il tavolo dice i punti di adesso e quali bonus sono appena scattati. */
  function climbProgress(msg) {
    app.run.live = { points: Number(msg.points) || 0, need: Number(msg.need) || 0, rounds: Number(msg.rounds) || 0 };
    fillClimbChip();
    if (!$("resultOverlay").hidden && app.state && app.state.game) renderOverlays(app.state, app.state.game);
    bonusToast(msg.fresh);
  }

  function bonusToast(fresh) {
    const C = climbMod();
    if (!C || !Array.isArray(fresh) || !fresh.length) return;
    const stack = $("bonusStack");
    let shown = false;
    for (const bonus of fresh) {
      if (!bonus || !C.TALISMAN[bonus.id]) continue;
      const el = document.createElement("div");
      el.className = "bonus-toast";
      el.innerHTML = `${climbIcon(bonus.id)}<span>${escapeHtml(climbName(bonus.id))}</span><b>+${num(bonus.points)}</b>`;
      stack.appendChild(el);
      setTimeout(() => el.remove(), 3200);
      shown = true;
    }
    if (shown) feel.play("star");
  }

  /* --- l'esito --- */

  /** Il tavolo e' finito: l'esito si salva subito, poi si mostra. */
  function climbResult(msg) {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || run.phase !== "map") return; // il tavolo giusto lo controlla handleMessage
    saveClimb(C.recordTable(run, msg));
    app.run.done = true;
    fillClimbResult();
    if (app.state) render();
    const pending = app.climbRun.pending;
    if (pending) later(pending.pass ? "unlock" : "miss", reducedMotion() ? 200 : 500);
    syncStats(true, RESULT_SETTLED_MS);
  }

  function sumRow(cls, iconId, name, note, points) {
    const li = document.createElement("li");
    li.className = cls;
    li.innerHTML =
      (iconId ? `<span class="sum-ico">${climbIcon(iconId)}</span>` : "") +
      `<span class="sum-name">${escapeHtml(name)}${note ? `<span class="sum-n">${escapeHtml(note)}</span>` : ""}</span>` +
      `<span class="sum-pts">${points}</span>`;
    return li;
  }

  /** Quanto e' scattato un talismano, nella sua unita': «3 volte», «2 prese». */
  function climbCount(id, count) {
    const unit = climbMod().TALISMAN[id].unit;
    if (unit === "none") return "";
    if (unit === "tricks") return t(count === 1 ? "climb.u_tricks_one" : "climb.u_tricks", { n: num(count) });
    return t(count === 1 ? "climb.u_times_one" : "climb.u_times", { n: num(count) });
  }

  function fillClimbResult() {
    const C = climbMod();
    const run = app.climbRun;
    const p = run && run.pending;
    if (!C || !p) return;
    const def = C.TABLES[p.k];
    const duel = !!def.duel;
    const rescue = C.canRescue(run);
    const after = p.pass ? run.lives : run.lives - 1;

    $("climbResultTitle").textContent = t(p.pass ? (duel ? "climb.duel_won" : "climb.win_t") : duel ? "climb.duel_lost" : "climb.fail_t");
    $("climbResultTitle").classList.toggle("won", p.pass);
    $("climbResultWhere").textContent = duel ? t("climb.duel_where", { n: num(p.attempt + 1) }) : `${t("climb.table_n", { n: num(p.k + 1) })} · ${L(def.zone)}`;

    const sum = $("climbSum");
    sum.innerHTML = "";
    sum.appendChild(sumRow("base", null, t("climb.base"), "", num(p.base)));
    for (const line of p.lines) sum.appendChild(sumRow("", line.id, climbName(line.id), climbCount(line.id, line.count), "+" + num(line.points)));
    if (p.rescued) sum.appendChild(sumRow("", "ripescaggio", climbName("ripescaggio"), "", "+" + num(C.RESCUE_POINTS)));
    sum.appendChild(sumRow("total", null, t("climb.total"), "", num(p.points)));

    const ripe = $("climbRipe");
    ripe.hidden = !rescue;
    if (rescue) {
      ripe.innerHTML = `<span class="tile-icon" aria-hidden="true">${climbIcon("ripescaggio")}</span><span><b>${escapeHtml(climbName("ripescaggio"))}</b>` +
        `<span>${escapeHtml(t(duel ? "climb.ripe_line_duel" : "climb.ripe_line", { n: num(p.points + C.RESCUE_POINTS) }))}</span></span>`;
    }

    // Il calibro: i punti contro la soglia (nel duello, contro il Maestro piu' il vantaggio).
    $("climbGaugeBox").className = "gauge-box " + (p.pass ? "good" : "bad");
    $("climbGaugeLabel").textContent = t(duel ? "climb.you" : "climb.table_pts");
    $("climbGaugeNum").textContent = num(p.points);
    const top = Math.max(p.points, p.need, 1) * 1.18;
    $("climbGaugeFill").style.width = ((100 * p.points) / top).toFixed(1) + "%";
    $("climbGaugeMark").style.left = ((100 * p.need) / top).toFixed(1) + "%";
    const master = Number(p.master) || 0;
    let need = duel ? t("climb.duel_need", { total: num(master + C.DUEL_EDGE), score: num(master), edge: num(C.DUEL_EDGE) }) : t("climb.target", { n: num(p.need) });
    if (!p.pass) need += " · " + t("climb.short", { n: num(p.need - p.points) });
    $("climbGaugeNeed").textContent = need;
    $("climbGaugeLives").innerHTML = heartsHtml(rescue ? run.lives : after, C.LIVES);
    $("climbGaugeNote").textContent = rescue ? t("climb.lose_if") : p.pass ? "" : t("climb.lose_life", { from: num(run.lives), to: num(after) });

    // Un solo pulsante d'oro, quello da toccare adesso.
    const skip = $("btnClimbSkip");
    skip.hidden = true;
    let label;
    if (rescue) {
      label = t("climb.ripe_use");
      skip.textContent = t("climb.ripe_skip");
      skip.hidden = false;
    } else if (p.pass) {
      label = t(duel ? "camp.continue" : "climb.reward");
    } else if (after === 0) {
      label = t("camp.continue");
    } else if (duel) {
      label = t("climb.rematch");
      skip.textContent = t("climb.quit");
      skip.hidden = false;
    } else {
      label = t("climb.reward");
    }
    $("btnClimbNext").textContent = label;
  }

  /** «Usa il Ripescaggio» se serve, se no si chiude l'esito. */
  function onClimbNext() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || run.phase !== "result") return;
    if (C.canRescue(run)) {
      saveClimb(C.useRescue(run));
      fillClimbResult();
      feel.play("unlock");
      return;
    }
    settleClimb();
  }

  /** Il pulsante piccolo: non usare il Ripescaggio (perdi la vita) o lasciare la salita dopo il duello perso. */
  function onClimbSkip() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || run.phase !== "result") return;
    if (C.canRescue(run)) settleClimb();
    else {
      saveClimb(C.abandon(run));
      leaveClimbTable(false);
    }
  }

  /** L'esito e' chiuso: una vita in meno se mancato, poi i premi, la rivincita o la fine. */
  function settleClimb() {
    const C = climbMod();
    const before = app.climbRun;
    const run = saveClimb(C.settle(before));
    // Duello perso con vite ancora in mano: si gioca subito la rivincita, con un'altra mano.
    if (run.phase === "map" && run.k === C.DUEL && !run.end) {
      startClimbTable();
      return;
    }
    leaveClimbTable(false);
  }

  /** Si torna alla mappa. Con `forfeit` il tavolo lasciato a meta' vale come mancato. */
  function leaveClimbTable(forfeit) {
    const C = climbMod();
    closeTable();
    app.run = null;
    app.state = null;
    document.documentElement.classList.remove("climb-hud");
    let run = app.climbRun || readClimb();
    if (run && run.inTable) {
      if (forfeit) {
        run = C.forfeitTable(run);
        toast(t("climb.forfeit_toast"));
      } else {
        run = { ...run, inTable: false };
      }
    }
    if (run) saveClimb(run);
    if (!run) { showHomeView(); return; }
    showClimb();
  }

  /** «Esci» a un tavolo della scalata: a partita finita si torna alla mappa, a meta' costa il tavolo. */
  function leaveClimb() {
    if (app.run && app.run.done) {
      leaveClimbTable(false);
      return;
    }
    if (!window.confirm(t("climb.leave_confirm"))) return;
    leaveClimbTable(true);
  }

  /* --- i premi --- */

  function offerEl(id, pick = false) {
    const C = climbMod();
    const action = !!C.ACTION[id];
    const el = document.createElement("button");
    el.type = "button";
    el.className = "offer" + (action ? " action" : "") + (pick ? " pick" : "");
    el.innerHTML =
      `<span class="tile-icon" aria-hidden="true">${climbIcon(id)}</span>` +
      `<span class="eyebrow offer-kind">${escapeHtml(t(action ? "climb.off_act" : "climb.off_tal"))}</span>` +
      `<span class="offer-name">${escapeHtml(climbName(id))}</span>` +
      `<span class="offer-text">${escapeHtml(climbText(id))}</span>`;
    return el;
  }

  function openClimbOffers() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || run.phase !== "offers") return;
    $("climbReplaceOverlay").hidden = true;
    $("climbOffersEye").textContent = t("climb.off_eye", { n: num(run.k + 1) });
    $("climbOffersSub").textContent = t("climb.off_sub", { max: num(C.MAX_TALISMANS) });
    const box = $("climbOffers");
    box.innerHTML = "";
    for (const id of run.offers) {
      const el = offerEl(id);
      el.onclick = () => takeOffer(id);
      box.appendChild(el);
    }
    const have = $("climbHave");
    have.hidden = !run.owned.length;
    have.innerHTML = `<b>${escapeHtml(t("climb.off_have"))}</b> ` +
      run.owned.map((id) => `<span>${climbIcon(id)}${escapeHtml(climbName(id))}</span>`).join("");
    // Con i cinque posti pieni si puo' anche non prendere niente.
    $("btnClimbTakeNothing").hidden = run.owned.length < C.MAX_TALISMANS;
    $("climbOffersOverlay").hidden = false;
  }

  function takeOffer(id) {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || run.phase !== "offers" || !run.offers.includes(id)) return;
    // Un talismano in piu' dei cinque posti: prima si sceglie quale lasciare.
    if (!C.ACTION[id] && run.owned.length >= C.MAX_TALISMANS) {
      app.climbNew = id;
      app.climbLeave = null;
      openClimbReplace();
      return;
    }
    saveClimb(C.pickOffer(run, id));
    afterOffer(true);
  }

  function afterOffer(took) {
    closeClimbOverlays();
    renderClimb();
    if (took) feel.play("star");
  }

  function openClimbReplace() {
    const C = climbMod();
    const run = app.climbRun;
    const id = app.climbNew;
    if (!C || !run || run.phase !== "offers" || !id) return;
    $("climbOffersOverlay").hidden = true;
    $("climbReplaceSub").textContent = t("climb.rep_sub", { name: climbName(id) });
    const fresh = $("climbReplaceNew");
    fresh.innerHTML = "";
    const el = document.createElement("div");
    el.className = "offer pick";
    el.innerHTML =
      `<span class="tile-icon" aria-hidden="true">${climbIcon(id)}</span><span class="col">` +
      `<span class="eyebrow offer-kind">${escapeHtml(t("climb.off_tal"))}</span><span class="offer-name">${escapeHtml(climbName(id))}</span>` +
      `<span class="offer-text">${escapeHtml(climbText(id))}</span></span>`;
    fresh.appendChild(el);

    const row = $("climbReplaceRow");
    row.innerHTML = "";
    for (const own of run.owned) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pickable" + (app.climbLeave === own ? " pick" : "");
      btn.setAttribute("aria-pressed", String(app.climbLeave === own));
      btn.innerHTML =
        `<span class="tile-icon" aria-hidden="true">${climbIcon(own)}</span><span class="slot-name">${escapeHtml(climbName(own))}</span>` +
        `<span class="leave">${app.climbLeave === own ? escapeHtml(t("climb.rep_leave")) : "&nbsp;"}</span>`;
      btn.onclick = () => {
        app.climbLeave = own;
        openClimbReplace();
      };
      row.appendChild(btn);
    }
    $("btnClimbReplaceBack").textContent = t("climb.rep_skip", { name: climbName(id) });
    const confirm = $("btnClimbReplace");
    confirm.disabled = !app.climbLeave;
    confirm.textContent = app.climbLeave ? t("climb.rep_leave_btn", { name: climbName(app.climbLeave) }) : t("climb.rep_leave");
    $("climbReplaceOverlay").hidden = false;
  }

  function confirmClimbReplace() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || !app.climbNew || !app.climbLeave) return;
    const next = C.pickOffer(run, app.climbNew, app.climbLeave);
    if (next === run) return;
    saveClimb(next);
    app.climbNew = null;
    app.climbLeave = null;
    afterOffer(true);
  }

  /* --- la fine --- */

  function openClimbEnd() {
    const C = climbMod();
    const run = app.climbRun;
    if (!C || !run || !run.end) return;
    const win = run.end.win;
    const last = run.log[run.log.length - 1];
    $("climbEndTitle").textContent = t(win ? "climb.end_win" : "climb.end_loss");
    $("climbEndTitle").classList.toggle("won", win);
    let lede;
    if (win) lede = t("climb.end_win_sub", { n: num(run.attempt + 1) });
    else if (run.lives > 0 || !last) lede = t("climb.end_left");
    else if (last.k === C.DUEL) lede = t("climb.end_loss_duel", { points: num(last.points), need: num(last.need) });
    else lede = t("climb.end_loss_table", { n: num(last.k + 1), zone: L(C.TABLES[last.k].zone), points: num(last.points), need: num(last.need) });
    $("climbEndLede").textContent = lede;
    $("climbEndTables").textContent = `${num(C.tablesCleared(run))} / ${num(C.DUEL)}`;
    $("climbEndLives").innerHTML = heartsHtml(run.lives, C.LIVES);
    $("climbEndCode").textContent = run.code;
    const tal = $("climbEndTal");
    tal.innerHTML = "";
    for (const id of run.owned) {
      const el = document.createElement("span");
      el.className = "tile-icon";
      el.title = climbName(id);
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", climbName(id));
      el.innerHTML = climbIcon(id);
      tal.appendChild(el);
    }
    $("climbEndTal").parentElement.hidden = !run.owned.length;
    $("climbEndOverlay").hidden = false;
  }

  /** Una salita nuova: con un codice (stesse mani e stessi premi) o una a caso. */
  function newClimb(code) {
    saveClimb(climbMod().newRun(code));
    closeClimbOverlays();
    renderClimb();
  }

  /** Il codice della salita: si legge, o si scrive quello di un amico. A meta' salita si lascia quella di adesso. */
  function askClimbCode() {
    const run = app.climbRun;
    const started = run.log.length > 0;
    const code = (prompt(t("climb.code_ask", { code: run.code }) + (started ? " " + t("climb.code_ends") : ""), "") || "").trim().toUpperCase();
    if (!code) return;
    if (!/^[A-Z0-9]{4}$/.test(code)) {
      toast(t("climb.code_bad"));
      return;
    }
    if (started) saveClimb(climbMod().abandon(run));
    newClimb(code);
  }

  /* --- la scheda di un talismano --- */

  function openClimbTal(id) {
    const run = app.climbRun;
    if (!climbName(id)) return;
    $("climbTalIcon").innerHTML = climbIcon(id);
    $("climbTalName").textContent = climbName(id);
    $("climbTalText").textContent = climbText(id);
    const from = run && run.got ? run.got[id] : null;
    $("climbTalMeta").textContent = from ? t("climb.tal_have", { n: num(from) }) : "";
    $("climbTalMeta").hidden = !from;
    $("climbTalOverlay").hidden = false;
  }

  function closeClimbTal() {
    $("climbTalOverlay").hidden = true;
  }

  /** Cambiando lingua si rifa' quello che si vede della scalata. */
  function refreshClimb() {
    if (!climbMod()) return;
    renderHomeClimb();
    if (!$("screenClimb").hidden) renderClimb();
    if (!$("climbBriefOverlay").hidden) openClimbBrief();
    if (!$("climbResultOverlay").hidden) fillClimbResult();
    if (!$("climbOffersOverlay").hidden) openClimbOffers();
    if (!$("climbReplaceOverlay").hidden) openClimbReplace();
    if (!$("climbEndOverlay").hidden) openClimbEnd();
    if (climbPlaying()) fillClimbChip();
  }

  /* ------------------------------------------------ statistiche e traguardi -- */

  const statsModule = () => window.TRANS_STATS || null;
  // Dopo l'esito di una missione: stelle e premio suonano prima, il traguardo dopo.
  const RESULT_SETTLED_MS = 1400;
  const STATS_MODE_KEYS = { bots: "stats.mode_bots", friends: "stats.mode_friends", special: "stats.mode_special" };
  const ACH_GROUPS = [["games", "stats.group_games"], ["rounds", "stats.group_rounds"], ["solo", "stats.group_solo"]];

  /** Quale partita e': nella pagina contro i bot, speciale, campagna, sfida, o online con gli amici. */
  function statsMode(state) {
    if (app.run) return app.run.daily ? "daily" : "campaign";
    if (state.special) return "special";
    return app.offline ? "bots" : "friends";
  }

  function loadStats() {
    const S = statsModule();
    if (!S) return null;
    if (!app.stats) app.stats = S.parseStats(store.get("stats", ""));
    return app.stats;
  }

  function saveStats(stats) {
    app.stats = stats;
    store.set("stats", JSON.stringify(stats));
  }

  function statsContext() {
    return { campaign: loadProgress(), daily: loadDaily() };
  }

  function todayKey() {
    const D = daily();
    return D ? D.dateKey() : new Date().toISOString().slice(0, 10);
  }

  /** Uno stato del tavolo: si conta quello che c'e' di nuovo, e i traguardi arrivati si annunciano. */
  function trackStats(state) {
    const S = statsModule();
    const before = S ? loadStats() : null;
    if (!before) return;
    const seen = S.observe(before, state, statsMode(state));
    if (seen === before) return;
    const { stats, fresh } = S.unlock(seen, statsContext(), todayKey());
    saveStats(stats);
    announce(fresh);
  }

  /** I traguardi che vengono dai progressi di campagna e sfida: dopo un esito, e all'avvio in silenzio. */
  function syncStats(loud, delay = 0) {
    const S = statsModule();
    const before = loadStats();
    if (!before) return;
    const { stats, fresh } = S.unlock(before, statsContext(), todayKey());
    if (fresh.length) saveStats(stats);
    if (loud && fresh.length) setTimeout(() => announce(fresh), delay);
    renderStatsButton();
  }

  function announce(ids) {
    const S = statsModule();
    if (!ids.length || !S) return;
    const names = ids.map((id) => L(S.ACHIEVEMENTS.find((a) => a.id === id).name));
    toast(ids.length === 1
      ? t("stats.toast", { name: names[0] })
      : t("stats.toast_many", { n: num(ids.length), names: names.join(", ") }), "prize");
    later("unlock", 300);
    renderStatsButton();
    if (!$("statsOverlay").hidden) fillStats();
  }

  /** Il pulsante accanto al nome: quanti traguardi hai preso. */
  function renderStatsButton() {
    const S = statsModule();
    const stats = loadStats();
    $("btnStats").hidden = !stats;
    if (!stats) return;
    const list = S.progress(stats, statsContext());
    const done = list.filter((x) => x.done).length;
    $("statsCount").textContent = `${num(done)}/${num(list.length)}`;
    $("btnStats").setAttribute("aria-label", t("stats.open_label", { n: num(done), total: num(list.length) }));
  }

  function openStats(tab = "numbers") {
    if (!loadStats()) return;
    app.statsTab = tab;
    $("statsOverlay").hidden = false;
    fillStats();
    // Il testo si prepara adesso: Safari lascia copiare solo dentro il tocco, senza attese.
    $("btnBackupCopy").disabled = true;
    backupText().then((text) => {
      app.backup = text;
      $("btnBackupCopy").disabled = false;
    }, () => { /* un browser senza CompressionStream: il pulsante resta spento */ });
  }

  function closeStats() {
    $("statsOverlay").hidden = true;
  }

  function statTile(value, label, sub = "", head = "") {
    return `<div class="stat">${head ? `<span class="stat-head">${escapeHtml(head)}</span>` : ""}` +
      `<span class="stat-num">${escapeHtml(value)}</span><span class="stat-label">${escapeHtml(label)}</span>` +
      (sub ? `<span class="stat-sub">${escapeHtml(sub)}</span>` : "") + "</div>";
  }

  const percent = (share) => (share === null ? "—" : `${num(Math.round(share * 100))}%`);

  function fillStats() {
    const S = statsModule();
    const stats = loadStats();
    if (!S || !stats || $("statsOverlay").hidden) return;
    const numbers = app.statsTab !== "achievements";
    for (const [id, on] of [["tabNumbers", numbers], ["tabAchievements", !numbers]]) {
      $(id).classList.toggle("active", on);
      $(id).setAttribute("aria-selected", String(on));
    }
    $("statsNumbers").hidden = !numbers;
    $("statsAchievements").hidden = numbers;

    const ctx = statsContext();
    const sum = S.summary(stats);
    $("statsModes").innerHTML = sum.byMode.map((m) => statTile(
      num(m.played), t("stats.played"),
      m.played
        ? t(m.won === 1 ? "stats.won_share_one" : "stats.won_share", { n: num(m.won), share: percent(m.won / m.played) })
        : t("stats.won", { n: num(m.won) }),
      t(STATS_MODE_KEYS[m.mode]),
    )).join("");
    $("statsBids").innerHTML = [
      statTile(percent(sum.hitShare), t("stats.hit_share"), t("stats.hits_of", { hits: num(sum.hits), rounds: num(sum.rounds) })),
      statTile(num(sum.bestStreak), t("stats.best_streak"), t("stats.streak_now", { n: num(sum.streak) })),
      statTile(num(sum.zeros), t("stats.zeros")),
      statTile(num(sum.clean), t("stats.clean"), t("stats.of", { n: num(sum.misere) })),
    ].join("");
    const C = camp();
    const solo = [
      statTile(sum.bestScore === null ? "—" : num(sum.bestScore), t("stats.best_score")),
      statTile(num(sum.perfect), t("stats.perfect")),
    ];
    if (C && ctx.campaign) solo.push(statTile(num(C.totalStars(ctx.campaign)), t("stats.stars"), t("stats.of", { n: num(C.STAR_TOTAL) })));
    if (ctx.daily) solo.push(statTile(num(Object.values(ctx.daily.days).filter((d) => d.done).length), t("stats.daily")));
    if (climbMod()) solo.push(statTile(`${num(sum.climb.best)}/${num(climbMod().DUEL)}`, t("stats.climb"), t("stats.climb_n", { played: num(sum.climb.played), won: num(sum.climb.won) })));
    $("statsRecords").innerHTML = solo.join("");

    const list = S.progress(stats, ctx);
    const byId = Object.fromEntries(list.map((x) => [x.id, x]));
    $("achCount").textContent = `${num(list.filter((x) => x.done).length)}/${num(list.length)}`;
    $("achList").innerHTML = ACH_GROUPS.map(([group, key]) => {
      const items = S.ACHIEVEMENTS.filter((a) => a.group === group);
      return `<h3 class="eyebrow">${escapeHtml(t(key))}</h3><div class="ach-grid">` + items.map((a) => {
        const p = byId[a.id];
        const state = p.done
          ? (p.day ? t("stats.got_on", { date: dayName(p.day) }) : "")
          : p.goal > 1 ? t("stats.progress", { value: num(p.value), goal: num(p.goal) }) : t("stats.locked");
        const disc = "disc ach-disc" + (a.mark.length >= 3 ? " long" : "");
        return `<div class="ach${p.done ? " done" : ""}"><span class="${disc}" aria-hidden="true">${escapeHtml(a.mark)}</span>` +
          `<span class="ach-copy"><span class="ach-name">${escapeHtml(L(a.name))}</span>` +
          `<span class="ach-text">${escapeHtml(L(a.text))}</span>` +
          (state ? `<span class="ach-state">${escapeHtml(state)}</span>` : "") + "</span></div>";
      }).join("") + "</div>";
    }).join("");
  }

  /* --- i progressi su un altro dispositivo: un testo da copiare e incollare (nella WebView non si scaricano file) --- */

  // Niente pid e secret: due dispositivi con la stessa identita' si ruberebbero il posto al tavolo.
  const BACKUP_KEYS = ["name", "stats", "campaign", "daily", "climb", "look", "special"];

  const through = async (data, stream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());

  /** JSON compresso (un anno di sfide non starebbe in un messaggio di WhatsApp) e in base64, con un inizio e una fine. */
  async function backupText() {
    const data = Object.fromEntries(BACKUP_KEYS.map((key) => [key, store.get(key)]));
    data.stats = JSON.stringify({ ...loadStats(), open: null }); // la partita aperta ha i pid del tavolo
    const bytes = await through(JSON.stringify(data), new CompressionStream("gzip"));
    return `DICHIARO:${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}:`;
  }

  /** I progressi dentro un testo incollato, anche con altro intorno o andato a capo; null se non ci sono tutti. */
  async function readBackup(text) {
    try {
      const bytes = Uint8Array.from(atob(/DICHIARO:([\w+/=\s]+):/.exec(text)[1]), (c) => c.charCodeAt(0));
      const data = JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream("gzip"))));
      return typeof data.stats === "string" ? data : null;
    } catch {
      return null;
    }
  }

  async function copyBackup() {
    try {
      await navigator.clipboard.writeText(t("backup.text", { date: dayName(todayKey()), code: app.backup }));
      toast(t("backup.copied"));
    } catch {
      toast(t("backup.no_copy"));
    }
  }

  /** I valori si scrivono come sono: chi li legge non si fida gia' adesso (parseStats, parseRun, parseDaily...). */
  async function pasteBackup() {
    const text = prompt(t("backup.ask"));
    if (!text) return;
    const data = await readBackup(text);
    if (!data) {
      toast(t("backup.bad"));
      return;
    }
    if (!window.confirm(t("backup.confirm"))) return;
    for (const key of BACKUP_KEYS) store.set(key, typeof data[key] === "string" ? data[key] : "");
    store.set("saved", ""); // la partita in corso era dei progressi di prima
    location.reload();
  }

  /* -------------------------------------------------------------- init -- */

  function wire() {
    // Si guarda prima di tutto il resto: all'avvio qualcosa puo' salvare.
    const firstTime = !store.get("tutorial") && !PLAYED_KEYS.some((key) => store.get(key));
    applyMode();
    applyFeel();
    document.documentElement.classList.remove("attesa");
    $("playerName").value = app.name;
    $("playerName").addEventListener("input", renderProfile);
    $("playerName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("playerName").blur(); });
    // Arrivati da un link condiviso, o tornati dopo che Android ha chiuso l'app a un tavolo:
    // il codice e' gia' scritto, manca solo «Entra».
    const code = location.hash.replace("#", "").toUpperCase() || lastRoom();
    if (code) {
      $("codeJoin").value = code;
      showJoin(true, false);
    }
    $("btnHaveCode").onclick = () => showJoin(true);
    $("btnJoinBack").onclick = () => showJoin(false);
    $("btnFriends").onclick = () => showFriends(true);
    $("btnFriendsBack").onclick = friendsBack;

    $("btnCreate").onclick = () => {
      const name = homeName();
      if (!name) return askName();
      $("homeError").hidden = true;
      connect("", name);
    };

    $("btnJoin").onclick = () => {
      const name = homeName();
      const code = $("codeJoin").value.trim().toUpperCase();
      if (!name) return askName();
      if (code.length !== 4) return toast(t("toast.code"), "error");
      $("homeError").hidden = true;
      connect(code, name);
    };

    $("codeJoin").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btnJoin").click(); });
    $("btnBots").onclick = () => startOffline(false);
    // La Partita speciale vive solo nel tavolo della pagina: col server Python non c'e'.
    $("btnSpecialGame").hidden = !window.TRANS_TRANSPORT;
    $("btnSpecialGame").onclick = () => startOffline(true);
    $("btnSpecialOpen").onclick = openSpecial;
    $("btnCloseSpecial").onclick = () => { $("specialOverlay").hidden = true; };
    $("specialOverlay").onclick = (e) => { if (e.target === $("specialOverlay")) $("specialOverlay").hidden = true; };
    $("btnMattoJolly").onclick = () => playMatto("J");
    $("btnMattoFuga").onclick = () => playMatto("F");
    $("btnMattoCancel").onclick = cancelMatto;
    // "Anche senza rete" e' vero solo dove il tavolo vive nella pagina (sito statico e app).
    $("botsHint").hidden = !window.TRANS_TRANSPORT;

    /** Via dal tavolo, alla home. Chi lo ospita lo chiude per tutti. */
    function leaveTable() {
      app.offline = false;
      app.wantConnection = false;
      closeTable();
      store.set("room", "");
      $("connBanner").hidden = true;
      clearBusy();
      app.state = null;
      app.coach = null;
      app.room = "";
      history.replaceState(null, "", location.pathname);
      showJoin(false, false);
      showFriends(false, false);
      showHomeView();
    }
    /** Che cosa si perde uscendo adesso, o niente: un tocco storto non deve costare la partita. */
    function leaveQuestion() {
      const state = app.state;
      const lobby = !!state && state.screen === "lobby";
      if (!state || (!lobby && state.game.phase === "game_over")) return "";
      const others = (state.seats || state.game.players).some((p) => !p.is_bot && p.connected && p.id !== state.you);
      const onServer = !window.TRANS_TRANSPORT; // li' il tavolo resta anche se esce chi l'ha creato
      if (others && state.is_host && !onServer) return "leave.confirm_host";
      if (lobby) return "";
      return others || onServer ? "leave.confirm_guest" : "leave.confirm_game";
    }
    $("btnLeave").onclick = () => {
      if (climbPlaying()) return leaveClimb();
      const question = leaveQuestion();
      if (question && !window.confirm(t(question, { room: app.room }))) return;
      if (app.run) leaveMission();
      else leaveTable();
    };
    // A fine partita il riquadro copre "Esci": la home ha il suo link, per tutti.
    $("btnEndHome").onclick = leaveTable;

    // La mano guidata: si propone al primo avvio, a chi non ha ancora niente di salvato,
    // e si rifa' da Regole. Chi arriva da un invito va dritto al tavolo.
    if (firstTime && !code && window.TRANS_TRANSPORT) $("tutorialWelcomeOverlay").hidden = false;
    $("btnTutorialStart").onclick = startTutorial;
    $("btnTutorialNo").onclick = dismissWelcome;
    $("btnTutorialTry").onclick = startTutorial;
    $("btnCoachSkip").onclick = leaveTable;
    $("btnCoachNext").onclick = () => send({ type: "tutorial_next" });
    $("btnTutorialNext").onclick = () => send({ type: "tutorial_next" });
    $("btnTutorialPlay").onclick = () => { $("tutorialEndOverlay").hidden = true; startOffline(false); };
    $("btnTutorialHome").onclick = leaveTable;

    // Campagna: il pannello in home c'e' solo dove esiste il tavolo nella pagina.
    renderHomeCampaign();
    applyCards();
    $("campTitle").onclick = secretTap;
    $("btnCampaign").onclick = showCampaign;
    // La Scalata: la fascia in home, la mappa e i riquadri (prima del tavolo, esito, premi, fine).
    $("btnClimb").onclick = openClimb;
    $("btnClimbHome").onclick = () => { closeClimbOverlays(); showHomeView(); };
    $("btnClimbGo").onclick = () => {
      const run = app.climbRun;
      if (run && run.phase === "map" && !run.end) openClimbBrief();
      else resumeClimb();
    };
    $("btnClimbBriefStart").onclick = () => startClimbTable();
    $("btnClimbBriefCancel").onclick = closeClimbBrief;
    $("climbBriefOverlay").onclick = (e) => { if (e.target === $("climbBriefOverlay")) closeClimbBrief(); };
    $("btnClimbNext").onclick = onClimbNext;
    $("btnClimbSkip").onclick = onClimbSkip;
    $("btnClimbTakeNothing").onclick = () => {
      const C = climbMod();
      if (!C || !app.climbRun) return;
      saveClimb(C.pickOffer(app.climbRun, null));
      afterOffer(false);
    };
    $("btnClimbReplace").onclick = confirmClimbReplace;
    $("btnClimbReplaceBack").onclick = openClimbOffers;
    $("btnClimbEndHome").onclick = () => { closeClimbOverlays(); showHomeView(); };
    $("btnClimbCode").onclick = askClimbCode;
    $("btnClimbAgain").onclick = () => newClimb(app.climbRun.code);
    $("btnClimbNew").onclick = () => newClimb();
    $("btnClimbTalClose").onclick = closeClimbTal;
    $("climbTalOverlay").onclick = (e) => { if (e.target === $("climbTalOverlay")) closeClimbTal(); };
    $("btnCampHome").onclick = showHomeView;
    $("btnStyle").onclick = openStyle;
    $("btnStyle").hidden = !campaignAvailable() || $("screenHome").hidden; // si parte dalla home
    $("btnCloseStyle").onclick = closeStyle;
    $("btnSound").onclick = () => toggleFeel("sound");
    $("btnHaptics").onclick = () => toggleFeel("haptics");
    $("styleOverlay").onclick = (e) => { if (e.target === $("styleOverlay")) closeStyle(); };
    $("btnMissionStart").onclick = () => { if (pendingMission) startMission(pendingMission); };
    $("btnMissionCancel").onclick = closeMission;
    $("missionOverlay").onclick = (e) => { if (e.target === $("missionOverlay")) closeMission(); };
    $("btnCampRetry").onclick = () => {
      if (!app.run) return;
      // La sfida di un giorno ormai passato (dopo mezzanotte, a fine mese) non si rigioca.
      if (app.run.daily) {
        if (!startDaily(app.run.daily.date)) leaveMission();
      } else {
        startMission(app.run.mission);
      }
    };
    $("btnCampNext").onclick = () => {
      const C = camp();
      const next = app.run && C ? C.nextMission(loadProgress(), app.run.mission) : null;
      leaveMission();
      if (next) openMission(next.id);
    };
    $("btnCampBack").onclick = () => leaveMission();

    // Sfida del giorno: anche lei c'e' solo dove il tavolo vive nella pagina.
    $("btnDaily").onclick = () => showDaily();
    $("btnDailyHome").onclick = showHomeView;
    // Dopo mezzanotte il giorno sul biglietto puo' non valere piu': si torna a oggi.
    $("btnDailyPlay").onclick = () => { if (app.dailyDay && !startDaily(app.dailyDay)) renderDaily(); };
    $("btnDailyShare").onclick = () => { if (app.dailyDay) shareDay(app.dailyDay); };
    $("btnCampShare").onclick = () => { if (app.run && app.run.daily) shareDay(app.run.daily.date); };
    // Finita la sfida del giorno si torna alla home: la sfida resta a un tocco.
    $("btnDailyBack").onclick = () => leaveMission(true);
    $("btnBadges").onclick = openBadges;
    $("btnCloseBadges").onclick = closeBadges;
    $("badgesOverlay").onclick = (e) => { if (e.target === $("badgesOverlay")) closeBadges(); };
    $("btnYearPrev").onclick = () => badgeYear(-1);
    $("btnYearNext").onclick = () => badgeYear(1);
    // Statistiche e traguardi: all'avvio arrivano in silenzio quelli dei progressi gia' salvati.
    $("btnStats").onclick = () => openStats();
    $("btnCloseStats").onclick = closeStats;
    $("btnBackupCopy").onclick = copyBackup;
    $("btnBackupPaste").onclick = pasteBackup;
    $("statsOverlay").onclick = (e) => { if (e.target === $("statsOverlay")) closeStats(); };
    $("tabNumbers").onclick = () => { app.statsTab = "numbers"; fillStats(); };
    $("tabAchievements").onclick = () => { app.statsTab = "achievements"; fillStats(); };
    syncStats(false);
    // La sfida di oggi si prepara in sottofondo (solo in un worker): aprendola e' gia' pronta.
    if (dailyAvailable()) setTimeout(() => prepareChallenge(daily().dateKey(), false).catch(() => {}), 1500);

    $("btnCopyLink").onclick = async () => {
      const url = gameUrl() + "#" + app.room;
      try {
        await navigator.clipboard.writeText(url);
        toast(t("toast.copied", { url }));
      } catch {
        prompt(t("prompt.copy"), url);
      }
    };

    document.querySelectorAll("#botControls .ghost").forEach((btn) => {
      btn.onclick = () => send({ type: "add_bot", level: btn.dataset.level });
    });
    document.querySelectorAll("#modeControls .mode").forEach((btn) => {
      btn.onclick = () => send({ type: "set_mode", mode: btn.dataset.mode });
    });

    // «Confermo» compare dove c'erano i numeri: il secondo tocco di un doppio tocco su un
    // numero dichiarava senza chiedere.
    $("btnBidConfirm").onclick = () => { if (Date.now() - app.bidAt >= DOUBLE_TAP_MS) confirmBid(); };
    $("btnBidCancel").onclick = cancelBid;

    $("btnLock").onclick = () => send({ type: "set_locked", on: !(app.state && app.state.locked) });
    $("btnStart").onclick = () => send({ type: "start" });
    $("btnNextRound").onclick = () => send({ type: "next_round" });
    $("btnHideAllScores").onclick = hideAllScores;
    $("resultOverlay").onclick = (e) => { if (e.target === $("resultOverlay") || e.target === $("roundFinale")) hideAllScores(); };
    $("btnRematch").onclick = () => send({ type: "rematch" });
    $("btnNewGame").onclick = () => send({ type: "new_game" });

    if (hasOffice) $("btnOffice").onclick = () => setOffice(!app.office);
    // Sul telefono, al tavolo: il menu si chiude scegliendo, o toccando altrove.
    $("btnMenu").onclick = () => toggleMenu();
    $("btnMenuStyle").onclick = openStyle;
    document.addEventListener("click", (e) => { if (!e.target.closest("#btnMenu")) toggleMenu(false); });
    $("btnScores").onclick = () => toggleScores();
    $("btnCloseScores").onclick = () => toggleScores(false);
    $("scoresVeil").onclick = () => toggleScores(false);
    $("btnRoundLast").onclick = () => $("btnLastTrick").onclick();
    $("btnRoundChat").onclick = openChat;
    $("btnLang").onclick = () => I18N.toggle();
    // Cambiando lingua si rifa' tutto cio' che e' scritto dal client.
    I18N.onChange(() => {
      applyMode();
      if (app.state) render();
      fillLastTrick();
      fillPlayer();
      renderHomeCampaign();
      refreshClimb();
      if (!$("screenCampaign").hidden) renderCampaign();
      if (!$("missionOverlay").hidden && pendingMission) openMission(pendingMission);
      if (!$("styleOverlay").hidden) fillStyle();
      if (!$("screenDaily").hidden) renderDaily();
      if (!$("badgesOverlay").hidden) renderBadges();
      renderStatsButton();
      fillStats();
      fillMissionResult();
    });
    $("btnBlock").onclick = toggleBlocked;
    $("btnReport").onclick = reportPlayer;
    $("btnExclude").onclick = excludePlayer;
    $("btnClosePlayer").onclick = closePlayer;
    $("playerOverlay").onclick = (e) => { if (e.target === $("playerOverlay")) closePlayer(); };
    $("btnLastTrick").onclick = () => { if (app.state && app.state.game) openLastTrick(app.state.game); };
    $("btnCloseLastTrick").onclick = closeLastTrick;
    $("lastTrickOverlay").onclick = (e) => { if (e.target === $("lastTrickOverlay")) closeLastTrick(); };
    $("chipGoal").onclick = openGoals;
    $("btnCloseGoals").onclick = closeGoals;
    $("goalsOverlay").onclick = (e) => { if (e.target === $("goalsOverlay")) closeGoals(); };
    $("btnRules").onclick = () => {
      // La mano guidata parte da qui solo lontano dal tavolo: se no lo si lascerebbe.
      $("btnTutorialTry").hidden = !window.TRANS_TRANSPORT || !!app.state;
      $("rulesOverlay").hidden = false;
    };
    $("btnCloseRules").onclick = () => { $("rulesOverlay").hidden = true; };
    $("btnProblem").onclick = writeProblem;
    $("rulesOverlay").onclick = (e) => { if (e.target === $("rulesOverlay")) $("rulesOverlay").hidden = true; };

    $("btnChat").onclick = openChat;
    $("btnCloseChat").onclick = closeChat;
    $("chatOverlay").onclick = (e) => { if (e.target === $("chatOverlay")) closeChat(); };

    /** Esc e il tasto indietro: chiude quello che e' aperto sopra lo schermo; se non c'e' niente, in home
     *  torna indietro di un passo da «Con gli amici». */
    function closeOverlays() {
      const covered = Array.from(document.querySelectorAll(".overlay")).some((el) => !el.hidden);
      if (!covered && !$("screenHome").hidden && $("screenHome").classList.contains("amici")) friendsBack();
      toggleMenu(false);
      toggleScores(false);
      hideAllScores();
      $("rulesOverlay").hidden = true;
      closeLastTrick();
      closeGoals();
      closePlayer();
      closeChat();
      closeMission();
      closeClimbBrief();
      closeClimbTal();
      closeStyle();
      $("specialOverlay").hidden = true;
      closeBadges();
      closeStats();
      cancelBid();
      cancelMatto();
      // Il benvenuto e la fine della guida: chiuderli vale «So già giocare» e «Torna alla home».
      if ($("tutorialWelcomeOverlay").hidden === false) dismissWelcome();
      if ($("tutorialEndOverlay").hidden === false) leaveTable();
    }

    // Nell'app il tasto indietro non lascia mai la pagina del gioco: chi ospita
    // chiuderebbe il tavolo a tutti. Senza nessuno in ascolto il plugin App torna
    // indietro nella cronologia (dopo «← Dichiaro» dai Termini, per esempio).
    // Qui chiude solo il riquadro aperto, come Esc ma senza la modalita' ufficio.
    // Le altre pagine (Termini, Licenze) non lo ascoltano: da li' si torna indietro.
    const appPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (appPlugin && typeof appPlugin.addListener === "function") {
      Promise.resolve(appPlugin.addListener("backButton", closeOverlays)).catch(() => {});
    }

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const now = Date.now();
        if (now - app.lastEscape < PANIC_WINDOW_MS) setOffice(true);
        app.lastEscape = now;
        closeOverlays();
        return;
      }
      // Mentre si scrive in chat i tasti sono della chat.
      if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if ($("bidPanel").hidden) return;

      if (e.key === "Enter") {
        confirmBid();
        return;
      }
      // Le cifre scelgono, non dichiarano: serve comunque il secondo passo.
      if (/^[0-9]$/.test(e.key)) {
        const value = Number(e.key);
        const g = app.state && app.state.game;
        if (g && g.legal_bids.includes(value) && mayBid(value)) {
          app.pendingBid = value;
          render();
        }
      }
    });

    // Chi il nome e un posto li ha gia' ci rientra da solo. Se no si riprende la partita lasciata a meta'.
    if (code && app.playerId && app.name) connect(code, app.name);
    else if (!code) resumeGame();
    reconcileClimb();
    renderHomeClimb();

    checkForUpdate();
  }

  window.addEventListener("beforeunload", () => { app.wantConnection = false; });
  // Sul sito, un'altra scheda ha appena salvato le statistiche: si rileggono, se no le si sovrascrive.
  window.addEventListener("storage", (e) => { if (e.key === "trans.stats") app.stats = null; });
  document.addEventListener("DOMContentLoaded", wire);
})();
