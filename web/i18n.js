/* Dichiaro — lingue (italiano e inglese). Nessuna dipendenza.
 *
 * Tre cose:
 *   1. il dizionario: t("chiave", {parametri}) per il testo che scrive il client;
 *   2. data-i18n / data-i18n-html / data-i18n-attr per il testo scritto in
 *      index.html (l'italiano resta li', e viene letto da li' la prima volta);
 *   3. engine(testo): le frasi che arrivano dai motori (diario, errori, etichette)
 *      sono italiano scritto nel motore, che e' lo stesso in JS e in Python e
 *      non si tocca. Qui si traducono a vista con una tabella di modelli.
 *
 * site/tests/i18n.mjs controlla che ogni chiave abbia le due lingue e che ogni
 * frase dei motori e della rete abbia la sua traduzione.
 */
(function () {
  "use strict";

  const LANGS = ["it", "en"];

  /* --------------------------------------------------------------- dizionario
   * [italiano, inglese]. Con null al posto dell'italiano il testo sta in
   * index.html (o in site/build.py) e si legge da li'. {x} sono parametri; i
   * parametri che finiscono in "Html" sono HTML gia' pronto, gli altri si
   * proteggono prima di entrare in una pagina. */
  const S = {
    /* barra in alto */
    "top.office": ["Modalità ufficio", "Office mode"],
    "top.office_off": ["Vista normale", "Normal view"],
    "top.office_title": [null, "Press Esc twice to turn it on quickly"],
    "top.rules": [null, "Rules"],
    "top.leave": [null, "Leave"],
    "nav.home": [null, "Back to Home"],
    "top.lang_title": ["Cambia lingua", "Change language"],

    /* modalità ufficio: testi che non devono dire cosa c'è dentro */
    "office.brand": ["Attività", "Activity"],
    "office.tagline": ["Riepilogo settimanale delle attività del team.", "Weekly team activity summary."],
    "office.title": ["Riepilogo attività", "Activity summary"],

    /* titolo della scheda */
    "title.idle": ["Dichiaro — il gioco di carte", "Dichiaro — the card game"],
    "title.turn": ["▶ Tocca a te · Dichiaro", "▶ Your turn · Dichiaro"],

    /* home */
    "home.tagline": [null, "Declare how many tricks you'll take. Getting it wrong costs."],
    "home.name": [null, "Your name"],
    "home.name_hint": [null, "What's your name?"],
    "home.create": [null, "Create a table"],
    "home.friends_sub": [null, "A 4-letter code, no account needed"],
    "home.have_code": [null, "I have a code"],
    "home.code_back": [null, "Back"],
    "home.code": [null, "Table code"],
    "home.solo": [null, "On your own"],
    "home.friends": [null, "With friends"],
    "home.bots_kicker": [null, "The classic game"],
    "home.bots": [null, "Game against the bots"],
    "home.bots_sub": [null, "10 or 20 rounds, 2 to 7 players"],
    "home.bots_hint": [null, "Works offline too."],
    "home.play_sub": [null, "Against the bots, 10 or 20 rounds"],
    "home.special": [null, "Special game"],
    "home.special_sub": [null, "Joker, Escape, Fool and the odd modifier"],
    "home.special_short": [null, "With Joker and Fool"],
    "home.join": [null, "Join"],
    "home.p2p_note": [null, "No-server version: games go straight from browser to browser."],
    "home.app_note": [null, "No account and no server: with friends you play phone to phone."],
    "home.looking": ["Cerco il tavolo {room}…", "Looking for table {room}…"],
    "home.opening": ["Apro il tavolo…", "Opening the table…"],
    "home.licenses": [null, "Licenses"],
    "home.accept": [null, 'By creating or joining a table you accept the <a href="termini.html">Terms</a>.'],
    "toast.name": ["Scrivi il tuo nome.", "Enter your name."],
    "toast.code": ["Il codice tavolo ha 4 caratteri.", "The table code has 4 characters."],
    "toast.resumed": ["Riprendi da dove avevi lasciato.", "Picking up where you left off."],
    "toast.copied": ["Link copiato: {url}", "Link copied: {url}"],
    "prompt.copy": ["Copia il link:", "Copy the link:"],
    "conn.closed": ["connessione chiusa", "connection closed"],
    "conn.lost": [null, "Connection lost — retrying…"],

    /* «Esci» a partita in corso: che cosa si perde */
    "leave.confirm_game": ["Uscire dalla partita? Non potrai riprenderla.", "Leave the game? You won't be able to resume it."],
    "leave.confirm_host": ["Uscire? Il tavolo è tuo: si chiude per tutti.", "Leave? It's your table: it closes for everyone."],
    "leave.confirm_guest": [
      "Uscire dalla partita? Al tuo posto gioca un bot, finché non rientri con il codice {room}.",
      "Leave the game? A bot plays for you until you come back with the code {room}.",
    ],

    /* riquadro del giocatore: nascondere, segnalare, escludere */
    "player.open": ["Opzioni per {name}", "Options for {name}"],
    "player.sub": [
      "Se ha un nome offensivo o manda frasi a raffica puoi nascondere i suoi messaggi, solo per te, o segnalarlo.",
      "If their name is offensive or they keep sending phrases you can hide their messages, just for you, or report them.",
    ],
    "player.sub_host": [
      "Se ha un nome offensivo o manda frasi a raffica puoi nascondere i suoi messaggi, segnalarlo o escluderlo dal tavolo.",
      "If their name is offensive or they keep sending phrases you can hide their messages, report them or remove them from the table.",
    ],
    "player.block": ["Nascondi i suoi messaggi", "Hide their messages"],
    "player.unblock": ["Mostra di nuovo i suoi messaggi", "Show their messages again"],
    "player.report": [null, "Report"],
    "player.exclude": [null, "Remove from the table"],
    "player.exclude_confirm": [
      "Escludere {name} dal tavolo? Non potrà rientrare. Si bloccano anche gli ingressi: li riapri dalla lobby.",
      "Remove {name} from the table? They won't be able to come back. The table also locks: you can unlock it from the lobby.",
    ],
    "report.subject": ["Segnalazione da Dichiaro, tavolo {room}", "Report from Dichiaro, table {room}"],
    "report.body": [
      "Giocatore segnalato: {name}\nTavolo: {room}\nQuando: {when}\n\nCosa è successo (scrivilo qui):\n\n\nUltimi messaggi in chat:\n{said}\n",
      "Reported player: {name}\nTable: {room}\nWhen: {when}\n\nWhat happened (write it here):\n\n\nLatest chat messages:\n{said}\n",
    ],
    "report.nothing": ["(nessun messaggio in chat)", "(no chat messages)"],

    /* «Qualcosa non va?», nelle Regole */
    "problem.open": [null, "Something wrong? Write to the developer"],
    "problem.subject": ["Dichiaro: qualcosa non va", "Dichiaro: something is wrong"],
    "problem.body": [
      "Cosa è successo (scrivilo qui):\n\n\n---\nServe a capire il problema. Se vuoi, cancellalo.\nVersione: {build}\nDispositivo: {device}\nSchermo: {screen}\nUltimi errori:\n{errors}\n",
      "What happened (write it here):\n\n\n---\nThis helps to find the problem. You can delete it.\nVersion: {build}\nDevice: {device}\nScreen: {screen}\nLatest errors:\n{errors}\n",
    ],
    "problem.none": ["(nessuno)", "(none)"],

    /* campagna (i testi delle missioni stanno in site/js/campaign.js) */
    "camp.title": [null, "Campaign"],
    "camp.style": [null, "Customize"],
    "camp.home": [null, "Home"],
    "camp.rewards": [null, "Rewards"],
    "camp.goal": [null, "Goal"],
    "camp.bonus": [null, "Bonus stars"],
    "camp.start": [null, "Start"],
    "camp.cancel": [null, "Cancel"],
    "camp.retry": [null, "Try again"],
    "camp.next": [null, "Next mission"],
    "camp.back": [null, "Back to the campaign"],
    "scene.title": [null, "Setting"],
    "scene.note": [null, "Only you see it: the others at the table keep their own."],
    "scene.estate": ["Sera d'estate", "Summer evening"],
    "scene.circolo": ["Il circolo dal vivo", "At the club"],
    "camp.style_hint": [null, "Everyone sees your title and your table at the tables you create; only you see your card style."],
    "camp.kind_title": [null, "Title"],
    "camp.kind_felt": [null, "Table"],
    "camp.kind_cards": [null, "Cards"],
    "camp.peek": [null, "Preview"],
    "feel.title": [null, "Sound and vibration"],
    "feel.sound": [null, "Sound"],
    "feel.haptics": [null, "Vibration"],
    "feel.note": [null, "Volume follows your media volume."],
    "feel.note_office": [null, "Office mode is always silent."],
    "stats.open": [null, "Stats"],
    "stats.open_label": ["Statistiche e traguardi: {n} su {total}", "Stats and achievements: {n} of {total}"],
    "stats.title": [null, "Stats"],
    "stats.tab_numbers": [null, "Numbers"],
    "stats.tab_achievements": [null, "Achievements"],
    "stats.games": [null, "Games"],
    "stats.mode_bots": ["Contro i bot", "Against the bots"],
    "stats.mode_friends": ["Con gli amici", "With friends"],
    "stats.mode_special": ["Partita speciale", "Special game"],
    "stats.played": ["giocate", "played"],
    "stats.won": ["{n} vinte", "{n} won"],
    "stats.won_share": ["{n} vinte · {share}", "{n} won · {share}"],
    "stats.won_share_one": ["{n} vinta · {share}", "{n} won · {share}"],
    "stats.bids": [null, "Bids"],
    "stats.hit_share": ["dichiarazioni centrate", "bids hit"],
    "stats.hits_of": ["{hits} su {rounds}", "{hits} of {rounds}"],
    "stats.best_streak": ["centrate di fila, al massimo", "best run of hits"],
    "stats.streak_now": ["adesso {n}", "now {n}"],
    "stats.zeros": ["zeri centrati", "zeros hit"],
    "stats.clean": ["A PERDERE senza prese", "MISÈRE with no tricks"],
    "stats.records": [null, "Records, campaign, challenge and Climb"],
    "stats.best_score": ["miglior punteggio", "best score"],
    "stats.perfect": ["partite perfette", "perfect games"],
    "stats.stars": ["stelle della campagna", "campaign stars"],
    "stats.daily": ["sfide del giorno riuscite", "daily challenges beaten"],
    "stats.climb": ["tavoli in una Scalata", "tables in one Climb"],
    "stats.climb_n": ["salite {played}, vinte {won}", "climbs {played}, won {won}"],
    "stats.of": ["su {n}", "of {n}"],
    "stats.note": [null, "Counted on this device only, from the games you see through to the end."],
    "backup.hint": [null, "New phone? Copy your progress here and paste it there."],
    "backup.copy": [null, "Copy progress"],
    "backup.paste": [null, "Paste progress"],
    "backup.text": [
      "I miei progressi di Dichiaro, {date}. Per riprenderli: Statistiche, «Incolla i progressi», e incolla tutto questo testo.\n\n{code}",
      "My Dichiaro progress, {date}. To get it back: Stats, “Paste progress”, and paste this whole text.\n\n{code}",
    ],
    "backup.copied": ["Progressi copiati: incollali in un messaggio o in una nota.", "Progress copied: paste it into a message or a note."],
    "backup.no_copy": ["Qui non riesco a copiare i progressi.", "Can't copy your progress here."],
    "backup.ask": ["Incolla qui il testo copiato sull'altro dispositivo.", "Paste here the text you copied on the other device."],
    "backup.bad": ["In questo testo non ci sono progressi, o ne manca un pezzo.", "There is no progress in this text, or part of it is missing."],
    "backup.confirm": [
      "I progressi incollati prendono il posto di quelli su questo dispositivo, che si perdono. Continuo?",
      "The pasted progress replaces the progress on this device, which will be lost. Continue?",
    ],
    "stats.group_games": ["Partite", "Games"],
    "stats.group_rounds": ["Dichiarazioni", "Bids"],
    "stats.group_solo": ["Campagna, sfida e Scalata", "Campaign, challenge and Climb"],
    "stats.got_on": ["preso il {date}", "earned on {date}"],
    "stats.progress": ["{value} su {goal}", "{value} of {goal}"],
    "stats.locked": ["da prendere", "not earned yet"],
    "stats.toast": ["Traguardo: {name}", "Achievement: {name}"],
    "stats.toast_many": ["{n} traguardi: {names}", "{n} achievements: {names}"],
    "camp.progress": ["{done}/{total} missioni · {stars}/{max} ★", "{done}/{total} missions · {stars}/{max} ★"],
    "camp.chapter": ["Capitolo {n} · {title}", "Chapter {n} · {title}"],
    "camp.chapter_of": ["Capitolo {n} di {total}", "Chapter {n} of {total}"],
    "camp.stars_of": ["{stars} stelle su {max}", "{stars} of {max} stars"],
    "camp.locked": ["Finisci «{title}» per aprire questo capitolo.", "Finish “{title}” to open this chapter."],
    "camp.chapter_reward": ["Premio del capitolo: {items}", "Chapter reward: {items}"],
    "camp.need_chapter": ["finisci «{title}»", "finish “{title}”"],
    "camp.need_stars": ["{n} ★", "{n} ★"],
    // Per i mazzi da sbloccare: la frase intera, in minuscolo (la riga in vetrina la scrive con la maiuscola).
    "camp.need_stars_deck": ["servono {n} ★", "needs {n} ★"],
    "camp.deck_got": ["Sbloccate", "Unlocked"],
    "camp.stars_label": ["{n} stelle su 3", "{n} stars out of 3"],
    "camp.format": ["{rounds} round · {players} giocatori", "{rounds} rounds · {players} players"],
    "camp.opponents": ["avversari: {names}", "opponents: {names}"],
    "camp.won": ["Missione compiuta!", "Mission accomplished!"],
    "camp.lost": ["Missione non riuscita", "Mission failed"],
    "camp.unlocked_kicker": ["Hai sbloccato", "Unlocked"],
    "camp.star_got": ["presa", "earned"],
    "camp.star_missed": ["mancata", "missed"],
    "camp.you": ["Tu", "You"],
    "camp.none": ["Nessuno", "None"],
    "camp.classic": ["Classico", "Classic"],
    "camp.mission_n": ["Missione {n} · {title}", "Mission {n} · {title}"],
    "camp.mission_of": ["Missione {n} di {total}", "Mission {n} of {total}"],
    "camp.all_done": ["Tutte le missioni vinte", "Every mission won"],
    "camp.chapter_of": ["Capitolo {n} di {total}", "Chapter {n} of {total}"],
    "camp.chapters": [null, "Chapters"],
    "camp.play": ["Gioca", "Play"],
    "camp.continue": ["Continua", "Continue"],
    "camp.begin": ["Inizia", "Start"],
    "camp.prize": ["Premio", "Prize"],
    "camp.note_task_one": [
      "La carta del compito ti arriva sempre in mano, e al tavolo è evidenziata: {cards}.",
      "The task card is always dealt to you, and it is highlighted at the table: {cards}.",
    ],
    "camp.note_task_many": [
      "Le carte del compito ti arrivano sempre in mano, e al tavolo sono evidenziate: {cards}.",
      "The task cards are always dealt to you, and they are highlighted at the table: {cards}.",
    ],
    "camp.note_marked_one": ["La carta del compito è evidenziata al tavolo: {cards}.", "The task card is highlighted at the table: {cards}."],
    "camp.note_marked_many": ["Le carte del compito sono evidenziate al tavolo: {cards}.", "The task cards are highlighted at the table: {cards}."],
    "camp.note_special": ["Ti arriva sempre in mano: {card}, che {desc}.", "Always dealt to you: the {card}, which {desc}."],
    "camp.note_specials": ["Carte speciali nel mazzo: {cards}.", "Special cards in the deck: {cards}."],
    "camp.note_mods": ["Modificatori: {mods}.", "Modifiers: {mods}."],
    "camp.note_puzzle": [
      "Mano preparata: a ogni tentativo le stesse carte, e i maestri rispondono sempre allo stesso modo. Riprova finché non trovi la strada.",
      "Prepared hand: every attempt deals the same cards, and the masters always reply the same way. Try again until you find the way.",
    ],
    // In missione, toccando l'obiettivo in alto.
    "camp.goals_hint": ["Tocca per vedere come vanno obiettivo e stelle", "Tap to see how the goal and stars are going"],
    "camp.goals_now": [
      "★ = riuscito se la partita finisse adesso. Si aggiorna alla fine di ogni round; le stelle bonus valgono solo con l'obiettivo.",
      "★ = done if the game ended now. It updates at the end of every round; bonus stars only count with the goal.",
    ],
    "camp.goals_wait": [
      "Come stanno andando si vede dalla fine del primo round. Le stelle bonus valgono solo con l'obiettivo.",
      "You'll see how they're going from the end of the first round. Bonus stars only count with the goal.",
    ],
    "camp.unlock_confirm": [
      "Sbloccare tutta la campagna per provarla? Missioni, stelle e premi risulteranno fatti su questo dispositivo.",
      "Unlock the whole campaign for testing? Missions, stars and rewards will show as done on this device.",
    ],
    "camp.reset_confirm": [
      "Riportare la campagna a zero su questo dispositivo?",
      "Reset the campaign on this device?",
    ],

    /* la scalata */
    "climb.kicker": ["Otto tavoli e un duello", "Eight tables and a duel"],
    "climb.title": [null, "The Climb"],
    "climb.kit_tal": [null, "Talismans"],
    "climb.kit_act": [null, "Action card"],
    "climb.brief_goal_h": [null, "To beat"],
    "climb.brief_tal_h": [null, "Your talismans"],
    "climb.skip_all": [null, "Take nothing"],
    "climb.off_h2": [null, "Pick a reward"],
    "climb.rep_h2": [null, "Your hand is full"],
    "climb.rep_new": [null, "New"],
    "climb.e_tables": [null, "Tables cleared"],
    "climb.e_lives": [null, "Lives left"],
    "climb.e_code": [null, "Climb code"],
    "climb.e_tal": [null, "Talismans"],
    "climb.again": [null, "Replay this climb"],
    "climb.new": [null, "New climb"],
    "climb.sub_new": ["Tre vite. Dopo ogni tavolo, un premio da scegliere.", "Three lives. After every table, a reward to pick."],
    "climb.sub_now": ["Tavolo {n} di {total}", "Table {n} of {total}"],
    "climb.sub_duel": ["Il duello", "The duel"],
    "climb.lives_one": ["1 vita su {total}", "1 life of {total}"],
    "climb.lives_many": ["{n} vite su {total}", "{n} lives of {total}"],
    "climb.best": ["Record: {n} su {total}", "Best: {n} of {total}"],
    "climb.won": ["Già vinta", "Already won"],
    "climb.code": ["Codice {code}", "Code {code}"],
    "climb.code_ask": [
      "Il codice di questa salita è {code}. Se un amico ti ha dato il suo, scrivilo qui: avrai le stesse mani e gli stessi premi.",
      "This climb's code is {code}. If a friend gave you theirs, type it here: you'll get the same cards and the same rewards.",
    ],
    "climb.code_ends": ["La salita di adesso finisce qui.", "Your current climb ends here."],
    "climb.code_bad": ["Il codice di una salita ha 4 caratteri.", "A climb code has 4 characters."],
    "climb.table_n": ["Tavolo {n}", "Table {n}"],
    "climb.hint": ["Servono {need} punti: quelli della partita più i bonus dei talismani.", "You need {need} points: the game's points plus your talisman bonuses."],
    "climb.hint_duel": ["Più punti del Maestro: i tuoi, con i bonus, contro i suoi più {edge}.", "More points than Il Maestro: yours, with bonuses, against his plus {edge}."],
    "climb.pts": ["punti", "pts"],
    "climb.duel_word": ["Duello", "Duel"],
    "climb.st_done": ["superato con {points} punti", "cleared with {points} points"],
    "climb.st_missed": ["mancato con {points} punti", "missed with {points} points"],
    "climb.st_now": ["da giocare", "to play"],
    "climb.st_locked": ["ancora chiuso", "not open yet"],
    "climb.kit_n": ["{n} su {max}", "{n} of {max}"],
    "climb.empty": ["Vuoto", "Empty"],
    "climb.go": ["Gioca il tavolo {n}", "Play table {n}"],
    "climb.go_duel": ["Gioca il duello", "Play the duel"],
    "climb.vs": ["Contro {names}.", "Against {names}."],
    "climb.and": ["e", "and"],
    "climb.round_last": ["L'ultimo round", "The last round"],
    "climb.round_n": ["Il round {n}", "Round {n}"],
    "climb.note_blind": ["{round} è al buio: dichiari senza guardare le carte.", "{round} is blind: you declare without looking at your cards."],
    "climb.note_no_trump": ["{round} è senza briscola.", "{round} has no trump."],
    "climb.note_misere": ["{round} è A PERDERE: non si dichiara e ogni presa vale −5 punti.", "{round} is MISÈRE: nobody declares and every trick is worth −5 points."],
    "climb.brief_goal": ["{need} punti: quelli della partita più i bonus dei talismani.", "{need} points: the game's points plus your talisman bonuses."],
    "climb.duel_eye": ["Il duello", "The duel"],
    "climb.duel_story": [
      "Una partita a due contro il Maestro, che parte con {edge} punti di vantaggio. Se perdi, perdi una vita e giochi la rivincita con un'altra mano, finché hai vite.",
      "A two-player game against Il Maestro, who starts {edge} points ahead. If you lose, you lose a life and play a rematch with another deal, as long as you have lives.",
    ],
    "climb.duel_goal": ["Più punti del Maestro: i tuoi con i bonus contro i suoi più {edge}.", "More points than Il Maestro: yours with bonuses against his plus {edge}."],
    "climb.room_chip": ["Scalata · tavolo {n}", "Climb · table {n}"],
    "climb.room_duel": ["Scalata · duello", "Climb · duel"],
    "climb.chip": ["{points} su {need}", "{points} of {need}"],
    "climb.chip_label": ["{points} punti su {need} · {lives}", "{points} points of {need} · {lives}"],
    "climb.leave_confirm": [
      "Lasciare il tavolo? Conta come mancato e perdi una vita.",
      "Leave the table? It counts as missed and you lose a life.",
    ],
    "climb.forfeit_toast": ["Hai lasciato un tavolo della Scalata: conta come mancato.", "You left a Climb table: it counts as missed."],
    "climb.win_t": ["Tavolo superato", "Table cleared"],
    "climb.fail_t": ["Tavolo mancato", "Table missed"],
    "climb.duel_won": ["Duello vinto", "Duel won"],
    "climb.duel_lost": ["Duello perso", "Duel lost"],
    "climb.duel_where": ["Il Maestro · mano {n}", "Il Maestro · deal {n}"],
    "climb.base": ["Punti della partita", "Game points"],
    "climb.total": ["Totale", "Total"],
    "climb.u_times_one": ["1 volta", "once"],
    "climb.u_times": ["{n} volte", "{n} times"],
    "climb.u_tricks_one": ["1 presa", "1 trick"],
    "climb.u_tricks": ["{n} prese", "{n} tricks"],
    "climb.table_pts": ["Punti del tavolo", "Table points"],
    "climb.you": ["Tu", "You"],
    "climb.target": ["soglia {n}", "target {n}"],
    "climb.duel_need": ["Maestro {total} ({score} + vantaggio {edge})", "Il Maestro {total} ({score} + head start {edge})"],
    "climb.short": ["mancano {n}", "{n} short"],
    "climb.ripe_line": ["Con il Ripescaggio arrivi a {n}: il tavolo è tuo.", "With Second Chance you reach {n}: the table is yours."],
    "climb.ripe_line_duel": ["Con il Ripescaggio arrivi a {n}: il duello è tuo.", "With Second Chance you reach {n}: the duel is yours."],
    "climb.ripe_use": ["Usa il Ripescaggio", "Use Second Chance"],
    "climb.ripe_skip": ["Non lo uso: perdo una vita", "Keep it and lose a life"],
    "climb.lose_if": ["Se non lo usi perdi una vita", "If you don't use it you lose a life"],
    "climb.lose_life": ["Perdi una vita ({from} → {to})", "You lose a life ({from} → {to})"],
    "climb.reward": ["Scegli il premio ›", "Pick a reward ›"],
    "climb.rematch": ["Rivincita", "Rematch"],
    "climb.quit": ["Lascio la salita", "Leave the climb"],
    "climb.off_eye": ["Dopo il tavolo {n}", "After table {n}"],
    "climb.off_sub": [
      "Uno solo. I talismani restano fino alla fine della salita; ne puoi avere {max}.",
      "Just one. Talismans stay until the end of the climb; you can hold {max}.",
    ],
    "climb.off_tal": ["Talismano", "Talisman"],
    "climb.off_act": ["Carta azione", "Action card"],
    "climb.off_have": ["Hai già", "You have"],
    "climb.rep_sub": ["Per prendere {name} devi lasciare un talismano. Quale?", "To take {name} you must drop a talisman. Which one?"],
    "climb.rep_leave": ["Lascia", "Drop"],
    "climb.rep_leave_btn": ["Lascia {name}", "Drop {name}"],
    "climb.rep_skip": ["Lascia stare {name}", "Skip {name}"],
    "climb.end_win": ["La Scalata è tua", "The Climb is yours"],
    "climb.end_win_sub": ["Hai battuto il Maestro alla mano {n}.", "You beat Il Maestro on deal {n}."],
    "climb.end_loss": ["Salita finita", "Climb over"],
    "climb.end_loss_table": [
      "Hai perso l'ultima vita al tavolo {n}, {zone}: {points} punti su {need}.",
      "You lost your last life at table {n}, {zone}: {points} points of {need}.",
    ],
    "climb.end_loss_duel": ["Hai perso l'ultima vita contro il Maestro: {points} punti su {need}.", "You lost your last life to Il Maestro: {points} points of {need}."],
    "climb.end_left": ["Hai lasciato la salita al duello.", "You left the climb at the duel."],
    "climb.tal_have": ["Ce l'hai dal tavolo {n}", "You have it since table {n}"],

    /* la sfida del giorno */
    "daily.title": [null, "Daily challenge"],
    "daily.new": [null, "New"],
    "daily.badges": [null, "Badges"],
    "daily.same_cards": [null, "Same cards for everyone"],
    "daily.short": ["Uguale per tutti", "Same for everyone"],
    "daily.wait": ["Preparo la sfida…", "Preparing the challenge…"],
    "daily.failed": ["Non riesco a preparare la sfida. Riprova più tardi.", "Couldn't prepare the challenge. Try again later."],
    "daily.play": ["Gioca la sfida", "Play the challenge"],
    "daily.retry": ["Riprova", "Try again"],
    "daily.recover": [null, "past days can be made up"],
    "daily.share": [null, "Share"],
    "daily.year_prev": [null, "Previous year"],
    "daily.year_next": [null, "Next year"],
    "daily.badges_hint": [
      null,
      "Every month has its badge: bronze for 7 challenges completed, silver for 15, gold for all of them, platinum for all of them with three stars. Missed days can be made up until the end of the month.",
    ],
    // L'iniziale dei giorni, da lunedi'.
    "daily.week": ["L M M G V S D", "M T W T F S S"],
    "daily.meta": ["{rounds} round · contro {count} bot {level}", "{rounds} rounds · against {count} {level} bots"],
    "daily.level_normale": ["normali", "normal"],
    "daily.level_esperto": ["esperti", "expert"],
    "daily.rule": ["Regola del giorno: {rule}", "Rule of the day: {rule}"],
    "daily.rule_trump": ["briscola a {suit} invece che a cuori", "{suit} are trumps instead of hearts"],
    "daily.rule_double": ["doppia posta", "double stakes"],
    "daily.rule_no_hook": ["senza l'impiccato", "free last bid"],
    "daily.rule_first_last": ["prima e ultima presa", "first and last trick"],
    "daily.rule_hidden_bids": ["dichiarazioni coperte", "hidden bids"],
    "daily.special_round": ["Il {n}° round è {kind}.", "Round {n} is {kind}."],
    "daily.eyebrow": ["Sfida del giorno · {date}", "Daily challenge · {date}"],
    "daily.won": ["Sfida riuscita!", "Challenge complete!"],
    "daily.lost": ["Sfida non riuscita", "Challenge failed"],
    "daily.badge_kicker": ["Nuovo distintivo", "New badge"],
    "daily.copied": ["Risultato copiato: incollalo dove vuoi.", "Result copied: paste it anywhere."],
    "daily.copy_prompt": ["Copia il risultato:", "Copy the result:"],
    "daily.share_label": ["{date}, la tua sfida", "{date}, your result"],
    "daily.today": ["Oggi", "Today"],
    "daily.next_bronzo": ["{month}: {have} di {need} per il bronzo", "{month}: {have} of {need} for bronze"],
    "daily.next_argento": ["{month}: {have} di {need} per l'argento", "{month}: {have} of {need} for silver"],
    "daily.next_oro": ["{month}: {have} di {need} per l'oro", "{month}: {have} of {need} for gold"],
    "daily.next_platino": ["{month}: {have} di {need} a tre stelle per il platino", "{month}: {have} of {need} with three stars for platinum"],
    "daily.all_done": ["{month}: platino!", "{month}: platinum!"],
    "daily.tier_bronzo": ["Bronzo", "Bronze"],
    "daily.tier_argento": ["Argento", "Silver"],
    "daily.tier_oro": ["Oro", "Gold"],
    "daily.tier_platino": ["Platino", "Platinum"],
    "daily.badge_of": ["{tier} di {month}", "{month} {tier}"],
    "daily.badge_stats": ["{done} sfide · {stars} stelle", "{done} challenges · {stars} stars"],
    "daily.badge_on": ["preso il {date}", "earned on {date}"],
    "daily.badge_before": ["prima della sfida", "before the challenge"],
    "daily.badge_before_long": ["La sfida del giorno non c'era ancora.", "The daily challenge didn't exist yet."],
    "daily.badge_none": ["nessuno", "none"],
    "daily.badge_missed": ["Nessun distintivo · {done} sfide riuscite", "No badge · {done} challenges completed"],
    "daily.badge_later": ["da giocare", "to come"],
    "daily.badge_future": ["Si gioca dal primo del mese.", "Playable from the first of the month."],
    "daily.badge_progress": ["{have} su {need}", "{have} of {need}"],
    "daily.not_played": ["da giocare", "not played"],
    "daily.not_yet": ["non ancora", "not yet"],

    /* i premi della campagna: i titoli si leggono anche sotto il nome degli altri */
    "title.circolo": ["Giocatore di circolo", "Club player"],
    "title.campione": ["Campione del torneo", "Tournament champion"],
    "title.maestro": ["Maestro di Dichiaro", "Dichiaro master"],
    "title.leggenda": ["Leggenda", "Legend"],
    "felt.notte": ["Tavolo blu notte", "Midnight blue table"],
    "felt.bordeaux": ["Tavolo bordeaux", "Burgundy table"],
    "felt.oro": ["Tavolo oro nero", "Black and gold table"],
    "cards.quattro": ["Carte a quattro colori", "Four-colour cards"],
    "cards.antiche": ["Carte antiche", "Vintage cards"],
    "cards.figure": ["Carte con le figure", "Picture cards"],
    "cards.oro": ["Carte d'oro", "Golden cards"],

    /* le carte lette ad alta voce dai lettori di schermo */
    "card.name": ["{rank} di {suit}", "{rank} of {suit}"],
    "card.back": ["Carta coperta", "Face-down card"],
    "card.special": ["{name}: {desc}", "{name}: {desc}"],
    "card.special_as": ["{name}, giocato come {as}", "{name}, played as {as}"],
    "card.task": ["{name}, carta del compito", "{name}, task card"],
    "card.jolly": ["Jolly", "Joker"],
    "card.jolly_desc": ["prende la presa", "takes the trick"],
    "card.fuga": ["Fuga", "Escape"],
    "card.fuga_desc": ["non prende mai", "never takes the trick"],
    "card.matto": ["Matto", "Fool"],
    "card.played_as": ["{name} come {as}", "{name} as {as}"],
    "card.matto_desc": ["vale come Jolly o come Fuga, scegli tu", "counts as a Joker or an Escape, your choice"],
    "rank.jack": ["Fante", "Jack"],
    "rank.queen": ["Donna", "Queen"],
    "rank.king": ["Re", "King"],
    "rank.ace": ["Asso", "Ace"],
    "suit.hearts": ["cuori", "hearts"],
    "suit.diamonds": ["quadri", "diamonds"],
    "suit.clubs": ["fiori", "clubs"],
    "suit.spades": ["picche", "spades"],

    /* avviso di aggiornamento (solo app Android, da Play) */
    "update.title": [null, "An update is available"],
    "update.text": [null, "There's a newer version of Dichiaro. Update it to get the latest fixes and to play with people who already have it."],
    "update.now": [null, "Update"],
    "update.later": [null, "Later"],

    /* ultima presa */
    "last.button": [null, "Last trick"],
    "last.title": [null, "Last trick"],
    "last.order": [null, "In the order they were played."],
    "last.winner": ["Ha preso {name}", "{name} took it"],
    "last.winner_you": ["L'hai presa tu", "You took it"],

    /* sala d'attesa */
    "lobby.table": [null, "Table"],
    "lobby.share": [null, "Share the code, or"],
    "lobby.copy": [null, "copy the invite link"],
    "lobby.locked": [null, "Table locked: nobody new can join with the code."],
    "lobby.lock": ["Blocca gli ingressi", "Lock the table"],
    "lobby.unlock": ["Sblocca gli ingressi", "Unlock the table"],
    "lobby.add_bot": [null, "Add bot"],
    "lobby.players": ["Giocatori {n}/{max}", "Players {n}/{max}"],
    "lobby.length": [null, "Length"],
    "lobby.start": [null, "Start the game"],
    "lobby.special": [null, "Cards and modifiers"],
    "lobby.special_change": [null, "Change"],
    "lobby.special_summary": ["{cards} · {mods}", "{cards} · {mods}"],
    "lobby.special_no_cards": ["Nessuna carta speciale", "No special cards"],
    "lobby.special_mods": ["{n} modificatori", "{n} modifiers"],
    "lobby.special_mods_one": ["1 modificatore", "1 modifier"],
    "lobby.special_no_mods": ["nessun modificatore", "no modifiers"],

    /* Partita speciale: il riquadro delle scelte, i modificatori e il Matto */
    "special.title": [null, "Special game"],
    "special.cards": [null, "Special cards"],
    "special.cards_hint": [null, "One of each, shuffled into the deck. They can always be played, even when you should follow suit."],
    "special.mods": [null, "Modifiers"],
    "special.mods_hint": [null, "About one round in three has one, never two together."],
    "special.done": [null, "Done"],
    "mod.chip": ["✦ {name}", "✦ {name}"],
    "mod.trump": ["Briscola diversa", "Different trumps"],
    "mod.trump_desc": ["la briscola del round è picche, quadri o fiori", "the round's trump is spades, diamonds or clubs"],
    "mod.trump_round": ["questo round la briscola è {suitHtml}", "this round, trumps are {suitHtml}"],
    // La riga sopra la mano mentre si dichiara, sul telefono: nome e regola.
    "mod.hint": ["✦ <b>{name}</b>: {ruleHtml}.", "✦ <b>{name}</b>: {ruleHtml}."],
    "mod.double": ["Doppia posta", "Double stakes"],
    "mod.double_desc": ["chi centra la dichiarazione prende il doppio", "hitting your bid scores double"],
    "mod.no_hook": ["Senza impiccato", "Free last bid"],
    "mod.no_hook_desc": ["chi chiude il giro dichiara quello che vuole", "the last to bid can say any number"],
    "mod.first_last": ["Prima e ultima presa", "First and last trick"],
    "mod.first_last_desc": ["+5 l'una a chi le prende, se centra la dichiarazione", "+5 each to whoever takes them, if they hit their bid"],
    "mod.hidden_bids": ["Dichiarazioni coperte", "Hidden bids"],
    "mod.hidden_bids_desc": ["quelle degli altri si scoprono a fine round", "the others' bids are revealed at the end of the round"],
    "matto.title": [null, "Play the Fool as…"],
    "matto.jolly": [null, "Joker · takes"],
    "matto.fuga": [null, "Escape · loses"],
    "lobby.host_note": [null, "The table lives in this tab: if you close it, the game ends for everyone."],
    "lobby.wait_host": ["Aspetta che l'host faccia partire la partita.", "Wait for the host to start the game."],
    "lobby.need": [
      "Servono almeno {n} giocatori: aggiungi un bot o invita qualcuno.",
      "You need at least {n} players: add a bot or invite someone.",
    ],
    "lobby.ready_bots": [
      "{n} giocatori al tavolo. Puoi partire quando vuoi: chi arriva dopo prende il posto di un bot.",
      "{n} players at the table. You can start whenever you like: anyone who arrives later takes a bot's seat.",
    ],
    "lobby.ready_free": [
      "{n} giocatori al tavolo, {free} posti liberi. A partita iniziata si entra solo al posto di un bot.",
      "{n} players at the table, {free} free seats. Once the game has started you can only join in place of a bot.",
    ],
    "level.facile": ["facile", "easy"],
    "level.normale": ["normale", "normal"],
    "level.esperto": ["esperto", "expert"],
    "level.asso": ["asso", "ace"],
    "mode.fast": [null, "Fast · 10 rounds"],
    "mode.long": [null, "Long · 20 rounds"],

    /* barra delle informazioni e posti */
    "chip.table": ["Tavolo {room}", "Table {room}"],
    "chip.offline": ["Contro i bot", "Against the bots"],
    "chip.trump": ["Briscola {suitHtml}", "Trump {suitHtml}"],
    "chip.no_trump": ["Senza briscola", "No trump"],
    "chip.special": ["Partita speciale", "Special game"],
    "chip.round": ["Round {n}/{total} · {title}", "Round {n}/{total} · {title}"],
    "tag.bot": ["bot · {level}", "bot · {level}"],
    "tag.you": ["tu", "you"],
    "seat.remove": ["Rimuovi", "Remove"],
    "seat.free": ["Posto libero", "Free seat"],
    "seat.dealer": ["mazziere", "dealer"],
    "seat.score": ["{score} pt", "{score} pts"],
    "seat.score_one": ["{score} pt", "{score} pt"],
    "seat.left": ["uscito · gioca un bot · {score} pt", "left · a bot is playing · {score} pts"],
    "seat.left_one": ["uscito · gioca un bot · {score} pt", "left · a bot is playing · {score} pt"],
    "seat.bot_in": ["gioca un bot", "a bot is playing"],
    "seat.cards": [" · {n} carte", " · {n} cards"],
    "bid.tricks": ["Prese fatte: {n}", "Tricks taken: {n}"],
    "center.cards": ["{n} carte", "{n} cards"],
    "center.cards_one": ["{n} carta", "{n} card"],
    "center.round": ["Round {n} di {total}", "Round {n} of {total}"],

    /* stato della mano */
    "hand.blind": ["<b>BUIO</b> — dichiara senza guardare le carte.", "<b>BLIND</b> — declare without looking at your cards."],
    "hand.game_over": ["Partita finita.", "Game over."],
    "hand.round_over": ["Round concluso.", "Round over."],
    "hand.waiting": ["<b>{name}</b> sta dichiarando.", "Waiting for <b>{name}</b> to declare."],
    "hand.cards_trump": ["Queste sono le tue carte. Briscola {suitHtml}.", "These are your cards. Trump {suitHtml}."],
    "hand.cards_no_trump": [
      "Queste sono le tue carte. <b>Nessuna briscola</b> in questo round.",
      "These are your cards. <b>No trump</b> this round.",
    ],
    "hand.your_turn": ["Tocca a te", "Your turn"],
    "hand.lead": [" Seme di uscita: {suitHtml}.", " Lead suit: {suitHtml}."],
    "hand.you_lead": [" Esci tu: scegli il seme.", " You lead: pick the suit."],
    "hand.plays": ["Gioca <b>{name}</b>.", "<b>{name}</b> to play."],

    /* barra laterale */
    "sign.trump": ["Briscola", "Trump"],
    "slot.lead": ["Esce", "Led"],
    "slot.you_lead": ["Esci tu", "You lead"],
    "side.open": [null, "Score and log"],
    "side.scores": [null, "Score"],
    "side.log": [null, "Log"],
    "chat.button": [null, "Chat"],
    "chat.title": [null, "Say something to the table"],

    /* chat: solo frasi pronte (gli id stanno in site/js/chat.js, l'italiano anche li') */
    "say.ciao": ["Ciao a tutti!", "Hi everyone!"],
    "say.fortuna": ["Buona fortuna!", "Good luck!"],
    "say.bella_mano": ["Bella mano!", "Nice hand!"],
    "say.ben_giocata": ["Ben giocata!", "Well played!"],
    "say.centrata": ["Centrata!", "Nailed it!"],
    "say.per_un_pelo": ["Per un pelo!", "So close!"],
    "say.ops": ["Ops!", "Oops!"],
    "say.scusa": ["Scusa!", "Sorry!"],
    "say.grazie": ["Grazie!", "Thanks!"],
    "say.che_fortuna": ["Che fortuna!", "Lucky!"],
    "say.che_sfortuna": ["Che sfortuna…", "Unlucky…"],
    "say.pensare": ["Fammi pensare…", "Let me think…"],
    "say.tocca_a_te": ["Tocca a te!", "Your turn!"],
    "say.mano_dura": ["Che mano difficile…", "Tough hand…"],
    "say.ci_riprovo": ["Ci riprovo!", "I'll try again!"],
    "say.prossima": ["La prossima è mia!", "The next one's mine!"],
    "say.torno": ["Torno subito", "Be right back"],
    "say.bella_partita": ["Bella partita!", "Good game!"],
    "say.rivincita": ["Rivincita?", "Rematch?"],
    "say.a_presto": ["Ciao, alla prossima!", "Bye, see you next time!"],

    /* dichiarazione */
    "bid.title": ["Quante prese farai?", "How many tricks?"],
    "bid.title_blind": ["Al buio: quante prese?", "Blind: how many tricks?"],
    "bid.ctx": [
      "Round da {cards} carte. Dichiarate finora: {declared}.",
      "{cards}-card round. Declared so far: {declared}.",
    ],
    "bid.ctx_blind": [
      "{cards} carte coperte. Dichiarate finora: {declared}.",
      "{cards} face-down cards. Declared so far: {declared}.",
    ],
    "bid.ctx_hidden": [
      "Round da {cards} carte. Le dichiarazioni degli altri sono coperte.",
      "{cards}-card round. The others' bids are hidden.",
    ],
    "bid.hidden_title": ["Ha dichiarato: si scopre a fine round", "Has declared: revealed at the end of the round"],
    "bid.missing_one": [" Dopo di te manca 1 giocatore.", " 1 more player to declare after you."],
    "bid.missing": [" Dopo di te mancano {n} giocatori.", " {n} more players to declare after you."],
    "bid.banned": [
      " Chiudi tu il giro: non puoi dire {banned}, la somma farebbe esattamente {cards}.",
      " You close the round: you can't say {banned}, the total would be exactly {cards}.",
    ],
    "bid.banned_title": [
      "Con {value} la somma delle dichiarazioni farebbe esattamente {cards}: non e' permesso.",
      "With {value} the total of the declarations would be exactly {cards}: not allowed.",
    ],
    "bid.confirm": [null, "Confirm"],
    "bid.cancel": [null, "Cancel"],
    "bid.chosen_zero": ["Dichiari <b>nessuna presa</b>?", "Declare <b>no tricks</b>?"],
    "bid.chosen_one": ["Dichiari <b>{n}</b> presa?", "Declare <b>{n}</b> trick?"],
    "bid.chosen": ["Dichiari <b>{n}</b> prese?", "Declare <b>{n}</b> tricks?"],

    /* fine round e fine partita */
    "res.title": ["Round {n} — {title}", "Round {n} — {title}"],
    "res.next": ["Prossimo round", "Next round"],
    "res.hint": [
      "Se nessuno tocca niente, il round successivo parte da solo.",
      "If nobody touches anything, the next round starts by itself.",
    ],
    "res.title_mod": ["Round {n} — {title} · {mod}", "Round {n} — {title} · {mod}"],
    "res.first_last": [
      "★ punti della prima e ultima presa, solo a chi ha centrato.",
      "★ points for the first and last trick, only for those who hit their bid.",
    ],
    "res.double": ["Doppia posta: chi ha centrato ha preso il doppio.", "Double stakes: whoever hit their bid scored double."],
    "tbl.player": ["Giocatore", "Player"],
    "tbl.declared": ["Dichiarate", "Declared"],
    "tbl.tricks": ["Prese", "Tricks"],
    "tbl.round": ["Round", "Round"],
    "tbl.total": ["Totale", "Total"],
    "tbl.points": ["Punti", "Points"],
    "end.title": ["Partita finita", "Game over"],
    "end.winner": ["Vince {name} con {points} punti", "{name} wins with {points} points"],
    "end.winners": ["Vincono {names} con {points} punti", "{names} win with {points} points"],
    "log.game_over": ["Partita finita. {winner}.", "Game over. {winner}."],
    "end.rematch": ["Gioca di nuovo", "Play again"],
    "end.lobby": [null, "Back to the lobby"],
    "end.wait": ["Aspetta che l'host decida se rigiocare.", "Wait for the host to decide whether to play again."],
    "end.same": [
      "Stessi giocatori e stessa durata, punteggi da zero.",
      "Same players, same length, scores back to zero.",
    ],
    "end.need": [
      "Per rigiocare servono almeno {n} giocatori: passa dalla lobby.",
      "To play again you need at least {n} players: go through the lobby.",
    ],

    /* la fine del round e della partita, disegnate nella scena */
    "fin.hit": ["Centrato!", "Nailed it!"],
    "fin.miss": ["Mancato!", "Missed!"],
    "fin.clean": ["Pulito!", "Clean!"],
    "fin.sweep": ["Cappotto!", "Clean sweep!"],
    "fin.ouch": ["Ahi!", "Ouch!"],
    "fin.said_zero": ["Hai dichiarato zero prese", "You declared no tricks"],
    "fin.said_one": ["Hai dichiarato 1 presa", "You declared 1 trick"],
    "fin.said": ["Hai dichiarato {n} prese", "You declared {n} tricks"],
    "fin.took_zero": [" e non ne hai fatta nessuna.", " and took none."],
    "fin.took_one": [" e ne hai fatta 1.", " and took 1."],
    "fin.took": [" e ne hai fatte {n}.", " and took {n}."],
    "fin.clean_sub": ["Nessuna presa, nessun punto perso.", "No tricks, no points lost."],
    "fin.sweep_sub": ["Le hai prese tutte: {points} punti in più.", "You took them all: {points} extra points."],
    "fin.ouch_one": ["Hai fatto 1 presa: toglie 5 punti.", "You took 1 trick: it costs 5 points."],
    "fin.ouch_sub": ["Hai fatto {n} prese: ognuna toglie 5 punti.", "You took {n} tricks: each one costs 5 points."],
    "fin.points_one": ["punto", "point"],
    "fin.points": ["punti", "points"],
    "fin.of": ["{n} su {bid}", "{n} of {bid}"],
    "fin.tricks_one": ["{n} presa", "{n} trick"],
    "fin.tricks": ["{n} prese", "{n} tricks"],
    "fin.first": ["Sei in testa, con {n} punti di vantaggio.", "You're in the lead, {n} points ahead."],
    "fin.first_one": ["Sei in testa, con 1 punto di vantaggio.", "You're in the lead, 1 point ahead."],
    "fin.first_tie": ["Sei in testa, a pari punti.", "You're tied for the lead."],
    // {from}: «dalla Sfinge», «da Anna» (app.js, behind); in inglese il nome e basta.
    "fin.behind": ["Sei al {pos} posto, a {n} punti {from}.", "You're {pos}, {n} points behind {from}."],
    "fin.behind_one": ["Sei al {pos} posto, a 1 punto {from}.", "You're {pos}, 1 point behind {from}."],
    "fin.all": ["Tutti i punti", "All the scores"],
    "fin.last": ["Vedi com'è finita", "See how it ended"],
    "fin.won": ["Hai vinto!", "You won!"],
    "fin.tie": ["Pareggio!", "It's a tie!"],
    "fin.wins": ["Vince {name}!", "{name} wins!"],
    "fin.won_sub": ["{points} punti, {n} più di chi ti segue.", "{points} points, {n} more than the next one."],
    "fin.lost_sub": ["{points} punti. Tu sei al {pos} posto, con {mine}.", "{points} points. You're {pos}, with {mine}."],
    "fin.place": ["{pos} posto", "{pos} place"],
    "fin.lobby": ["Lobby", "Lobby"],
    "fin.home": ["Home", "Home"],
    // Cosa dice un bot quando il round gli e' andato bene, o male.
    "fin.sapevo": ["Lo sapevo!", "Knew it!"],
    "fin.previsto": ["Come previsto.", "Just as planned."],
    "fin.ragioniere_ok": ["I conti tornano.", "It all adds up."],
    "fin.ragioniere_no": ["I conti non tornano…", "That doesn't add up…"],
    "fin.professoressa_ok": ["Dieci e lode!", "Full marks!"],
    "fin.professoressa_no": ["Tutto da ripassare…", "Back to the books…"],
    "fin.postino_ok": ["Consegnato!", "Delivered!"],
    "fin.postino_no": ["Indirizzo sbagliato…", "Wrong address…"],
    "fin.oracolo_ok": ["L'avevo previsto.", "I saw it coming."],
    "fin.oracolo_no": ["Non l'avevo previsto…", "Didn't see that coming…"],
    "fin.ingegnere_ok": ["Calcolo esatto.", "Precisely calculated."],
    "fin.ingegnere_no": ["Errore di calcolo…", "Miscalculation…"],
    "fin.pina_ok": ["Che vi dicevo?", "What did I tell you?"],
    "fin.pina_no": ["Santa pazienza…", "Oh, give me patience…"],

    /* mano guidata: il tutorial (site/js/tutorial.js) */
    "tut.guide": ["Mano guidata", "Guided hand"],
    "tut.skip": [null, "Skip"],
    "tut.next": [null, "Next"],
    "tut.try": [null, "Try the guided hand"],
    "tut.welcome_title": [null, "New to Dichiaro?"],
    "tut.welcome_text": [null, "A guided hand of a couple of minutes: you declare, play and see how points work."],
    "tut.welcome_hint": [null, "You can find it again in “Rules”."],
    "tut.start": [null, "Start"],
    "tut.no": [null, "I know how to play"],
    "tut.tricks": [
      "Si gioca a prese: una carta a testa, la più forte prende tutto.",
      "It's a trick-taking game: one card each, the strongest takes them all.",
    ],
    "tut.tricks_do": ["Prima di giocare dichiari quante ne farai.", "Before playing you declare how many tricks you'll take."],
    "tut.trump": ["I cuori ♥\uFE0E sono la briscola: battono ogni altro seme.", "Hearts ♥\uFE0E are trumps: they beat every other suit."],
    "tut.trump_do": ["Il tuo K♥\uFE0E è una carta forte.", "Your K♥\uFE0E is a strong card."],
    "tut.hook": ["{a} dice 1, {b} 0. Tu parli per ultimo.", "{a} says 1, {b} 0. You declare last."],
    "tut.hook_do": [
      "Il totale non può fare 3, quante sono le prese: il 2 è spento.",
      "The total can't be 3, the number of tricks: so 2 is off.",
    ],
    "tut.bid": ["Col K♥\uFE0E una presa è quasi sicura.", "With the K♥\uFE0E one trick is almost certain."],
    "tut.bid_do": ["Dichiara 1.", "Declare 1."],
    "tut.confirm_do": ["Tocca Confermo.", "Tap Confirm."],
    "tut.follow": ["{a} ha aperto a fiori ♣\uFE0E.", "{a} led clubs ♣\uFE0E."],
    "tut.follow_do": [
      "Se hai quel seme devi giocarlo: tocca il 9♣\uFE0E.",
      "If you have that suit you must play it: tap the 9♣\uFE0E.",
    ],
    "tut.taken": [
      "L'A♣\uFE0E è il fiore più alto: la presa va a {a}.",
      "The A♣\uFE0E is the highest club: {a} takes the trick.",
    ],
    "tut.taken_do": ["Chi prende apre la prossima.", "The winner leads the next one."],
    "tut.ruff": [
      "{a} apre a picche ♠\uFE0E, che non hai: puoi giocare ciò che vuoi.",
      "{a} leads spades ♠\uFE0E, which you don't have: play anything you like.",
    ],
    "tut.ruff_do": ["La briscola vince: tocca il K♥\uFE0E.", "A trump wins: tap the K♥\uFE0E."],
    "tut.stop": ["Presa tua! Il tuo 1/1 vuol dire: una fatta, una dichiarata.", "Your trick! Your 1/1 means: one taken, one declared."],
    "tut.stop_do": ["Ora basta: apri col 4♦\uFE0E, che è basso.", "No more now: lead the 4♦\uFE0E, it's low."],
    "tut.points_title": ["Come si fanno i punti", "How points work"],
    "tut.points": [
      "Hai fatto quello che hai detto: 10 punti + 5 per ogni presa dichiarata = 15. {b} ha sbagliato: solo 1 punto per presa.",
      "You took what you declared: 10 points + 5 per declared trick = 15. {b} missed: only 1 point per trick.",
    ],
    "tut.end_title": [null, "You know how to play"],
    "tut.end_text": [null, "In a real game the hands go from 7 cards down to 1, then come three special rounds."],
    "tut.sp_no_trump": [null, "No trumps"],
    "tut.sp_no_trump_desc": [null, "The led suit wins."],
    "tut.sp_blind": [null, "Blind"],
    "tut.sp_blind_desc": [null, "Declare without seeing your cards."],
    "tut.sp_misere": [null, "Misère"],
    "tut.sp_misere_desc": [null, "Each trick −5. Take them all: +35."],
    "tut.play": [null, "Play against bots"],

    /* regole */
    "rules.title": [null, "The rules"],
    "rules.close": [null, "Close"],
    "rules.body": [
      null,
      `<h3 class="eyebrow">The deck</h3>
      <p>52 French-suited cards, no jokers. Values from 2 to ace: <b>2 &lt; 3 &lt; … &lt; 10 &lt; J &lt; Q &lt; K &lt; A</b>. Trump is always <b class="red">hearts ♥&#xFE0E;</b>.</p>

      <h3 class="eyebrow">The trick</h3>
      <p>Whoever leads chooses the suit. <b>You must follow that suit</b> if you have it; if you don't, you play whatever you like, trump included. The highest trump wins, otherwise the highest card of the led suit. The winner leads the next trick.</p>

      <h3 class="eyebrow">The declaration</h3>
      <p>Before playing, everyone declares how many tricks they will take, starting from the left of the dealer.</p>
      <p><b>The last to speak is the dealer, and they can't make the total come out even:</b> the sum
      of the declarations can't be exactly the number of tricks at stake. With five players in a
      5-card round, if the first four each say 1, the dealer can't say 1. That way at least one
      player is bound to get it wrong.</p>
      <ul>
        <li><b>Declaration hit:</b> 10 points + 5 for every declared trick. Say 0 and take 0 → <b>10</b>. Say 1 and take 1 → <b>15</b>. Say 2 and take 2 → <b>20</b>, and so on.</li>
        <li><b>Declaration missed:</b> just 1 point for every trick you took.</li>
      </ul>

      <h3 class="eyebrow">The rounds</h3>
      <p>The hands go down: 7 cards each, then 6, 5, 4, 3, 2, 1. Then the three special rounds, with 7 cards:</p>
      <ul>
        <li><b>NO TRUMP</b> — there is no trump; the highest card of the led suit always wins.</li>
        <li><b>BLIND</b> — you declare <i>without looking at your cards</i>. You only see them once everyone has declared.</li>
        <li><b>MISÈRE</b> — nobody declares: every trick you take is worth <b class="red">−5 points</b>.
        But if you take <b>all</b> of them you turn the round around and score <b>+35</b>: all or nothing.</li>
      </ul>
      <h3 class="eyebrow">Latecomers</h3>
      <p>You need at least two players to start, so games often begin with bots. Anyone who joins
      with the code after the game has begun <b>takes a bot's seat</b>, with its cards and its
      score. Nobody is left out for being late.</p>

      <h3 class="eyebrow">Leaving</h3>
      <p>If someone closes the tab or loses the connection, <b>a bot plays in their place</b> and
      the game doesn't stop. If they come back before someone else sits there, they take their
      seat back; otherwise the seat is free for whoever arrives.</p>

      <p><b>Fast game:</b> 10 rounds (7→1 plus the three special ones).<br>
         <b>Long game:</b> 20 rounds (the fast one, then the climb back 1→7 and the three special ones again).</p>
      <p>The player with the most points at the end wins.</p>

      <h3 class="eyebrow">Special game</h3>
      <p>You play against the bots, with the usual rules plus whatever you choose in the lobby.</p>
      <p><b>Special cards</b>, one of each, shuffled into the deck. They can always be played, even
      when you should follow suit: the suit to follow is set by the first normal card.</p>
      <ul>
        <li><b>Joker ★</b> — takes the trick. If two come out, the first one wins.</li>
        <li><b>Escape ○</b> — never takes the trick. A trick made only of Escapes goes to whoever led it.</li>
        <li><b>Fool ◐</b> — when you play it, you choose: it counts as a Joker or as an Escape.</li>
      </ul>
      <p><b>Modifiers</b>: about one round in three has one, never two together. You see it at the top and in the middle of the table.</p>
      <ul>
        <li><b>Different trumps</b> — for that round, trumps are spades, diamonds or clubs.</li>
        <li><b>Double stakes</b> — whoever hits their bid scores double.</li>
        <li><b>Free last bid</b> — the last to bid can say any number.</li>
        <li><b>First and last trick</b> — worth 5 extra points each, but only for whoever hits their bid.</li>
        <li><b>Hidden bids</b> — the others' bids are revealed at the end of the round, and the last to bid can say any number.</li>
      </ul>`,
    ],
  };

  /* ------------------------------------------------- frasi dei motori e della rete
   * [italiano, inglese]. Le frasi sono quelle scritte in site/js/engine.js,
   * site/js/room.js, site/js/net-p2p.js, trans/engine.py, server/*.py. {x} cattura
   * un pezzo variabile; title, kind e suit si traducono a loro volta. Vince il
   * primo modello che corrisponde: i piu' specifici vanno prima. */
  const E = [
    /* diario */
    ["Round {n}/{total} — {title}", "Round {n}/{total} — {title}"],
    ["A PERDERE: nessuna dichiarazione, ogni presa vale -5.", "MISÈRE: no declarations, every trick is worth -5."],
    ["{name} esce: al suo posto gioca un bot.", "{name} left: a bot plays in their place."],
    ["{name} rientra al tavolo.", "{name} is back at the table."],
    ["{name} non risponde: gioca un bot finche' non torna.", "{name} isn't answering: a bot plays until they're back."],
    ["{name} prende il posto di {was}.", "{name} takes over {was}'s seat.", "{name} sostituisce {was}."],
    ["{name} dichiara {value}.", "{name} declares {value}."],
    ["{name} ha dichiarato.", "{name} has declared."],
    ["Dichiarazioni chiuse: {total} prese dichiarate su {cards}.", "Declarations closed: {total} tricks declared out of {cards}."],
    ["Dichiarazioni chiuse: restano coperte fino a fine round.", "Declarations closed: they stay hidden until the end of the round."],
    ["{name} gioca {card}.", "{name} plays {card}."],
    ["Presa a {name}.", "Trick to {name}.", "Prende {name}."],
    ["Fine round {n}: {summary}.", "End of round {n}: {summary}."],
    ["Partita finita. Vince {names}.", "Game over. {names} wins."],

    /* errori di gioco */
    ["non e' il momento di dichiarare", "it's not the time to declare"],
    ["non e' il tuo turno di dichiarare", "it's not your turn to declare"],
    [
      "chiudi tu il giro: con {value} la somma farebbe esattamente {cards}, e non e' permesso",
      "you close the round: with {value} the total would be exactly {cards}, and that's not allowed",
    ],
    ["dichiarazione non valida: {value}", "invalid declaration: {value}"],
    ["non e' il momento di giocare una carta", "it's not the time to play a card"],
    ["non e' il tuo turno", "it's not your turn"],
    ["non hai {card} in mano", "you don't have {card} in your hand"],
    ["devi rispondere a {suit}", "you must follow {suit}"],
    ["il Matto vale come Jolly o come Fuga: scegli tu", "the Fool counts as a Joker or an Escape: you choose"],
    ["carta non giocabile", "that card can't be played"],
    ["il round non e' finito", "the round isn't over"],

    /* tavolo */
    ["solo chi ha creato il tavolo puo' farlo", "only the person who created the table can do that"],
    ["la partita non e' iniziata", "the game hasn't started"],
    ["partita gia' iniziata e non ci sono posti liberi da prendere", "the game has already started and there are no free seats to take"],
    ["partita gia' iniziata", "the game has already started"],
    ["a questo tavolo si gioca la partita classica", "this table plays the classic game"],
    ["tavolo pieno (max {n} giocatori)", "table full (max {n} players)"],
    ["livello sconosciuto: {level}", "unknown level: {level}"],
    ["giocatore non trovato", "player not found"],
    ["chi ha creato il tavolo ti ha escluso", "the person who created the table removed you"],
    ["chi ha creato il tavolo ha bloccato gli ingressi", "the person who created the table has locked it"],
    ["{name} gioca al posto di chi e' stato escluso.", "{name} plays in place of the removed player."],
    ["modalita' sconosciuta: {mode}", "unknown mode: {mode}"],
    ["modalita' sconosciuta", "unknown mode"],
    ["servono almeno {n} giocatori (aggiungi un bot)", "you need at least {n} players (add a bot)"],
    ["la partita non e' ancora finita", "the game isn't over yet"],
    ["non sei a questo tavolo", "you're not at this table"],
    ["messaggio sconosciuto: {type}", "unknown message: {type}"],
    ["messaggio sconosciuto", "unknown message"],
    ["messaggio non valido", "invalid message"],
    ["solo messaggi di testo", "text messages only"],
    ["sei gia' al tavolo", "you're already at the table"],
    ["prima entra in un tavolo", "join a table first"],
    ["mossa non valida", "invalid move"],
    ["mentre eri assente il tuo posto e' stato preso", "your seat was taken while you were away"],
    ["tavolo {code} inesistente", "table {code} doesn't exist"],
    ["il server e' pieno: riprova fra poco", "the server is full: try again shortly"],
    ["non riesco a generare un codice libero", "I can't generate a free code"],

    /* etichette */
    ["Partita veloce (10 round)", "Fast game (10 rounds)"],
    ["Partita lunga (20 round)", "Long game (20 rounds)"],
    // Il motore scrive «1 carte»: qui si legge al singolare.
    ["{kind} · 1 carte", "{kind} · 1 card", "{kind} · 1 carta"],
    ["1 carte", "1 card", "1 carta"],
    ["{kind} · {cards} carte", "{kind} · {cards} cards"],
    ["{cards} carte", "{cards} cards"],
    ["Normale", "Normal"],
    ["NO BRISCOLA", "NO TRUMP"],
    ["BUIO", "BLIND"],
    ["A PERDERE", "MISÈRE"],
    ["cuori", "hearts"],
    ["quadri", "diamonds"],
    ["fiori", "clubs"],
    ["picche", "spades"],

    /* rete */
    [
      "non riesco a raggiungere il servizio che mette in contatto i browser. " +
        "Puo' essere momentaneamente giu', oppure la rete che stai usando lo blocca.",
      "I can't reach the service that puts the browsers in touch. " +
        "It may be down for a moment, or the network you're on is blocking it.",
    ],
    [
      "il tavolo esiste, ma i vostri browser non riescono a collegarsi fra loro. " +
        "Succede quando non siete sulla stessa rete (4G, hotspot, reti aziendali): " +
        "provate sulla stessa Wi-Fi.",
      "the table exists, but your browsers can't connect to each other. " +
        "This happens when you're not on the same network (4G, hotspot, corporate networks): " +
        "try on the same Wi-Fi.",
    ],
    [
      "il tavolo esiste, ma il collegamento non passa nemmeno dal relay: " +
        "probabilmente la rete che stai usando blocca anche quello.",
      "the table exists, but the connection doesn't even go through the relay: " +
        "the network you're on is probably blocking that too.",
    ],
    ["l'host ha chiuso la stanza", "the host closed the room"],
    [
      "l'host non risponde piu': ha chiuso la scheda o ha perso la connessione",
      "the host is no longer responding: they closed the tab or lost the connection",
    ],
    [
      "la tua versione di Dichiaro e' piu' vecchia di quella di chi ha creato il tavolo: " +
        "aggiornala (dal Play Store, o ricarica la pagina nel browser) e riprova.",
      "your version of Dichiaro is older than the one of whoever created the table: " +
        "update it (from the Play Store, or reload the page in your browser) and try again.",
    ],
    [
      "chi ha creato il tavolo ha una versione di Dichiaro piu' vecchia della tua: " +
        "digli di aggiornarla (dal Play Store, o di ricaricare la pagina nel browser).",
      "whoever created the table has an older version of Dichiaro than yours: " +
        "tell them to update it (from the Play Store, or to reload the page in their browser).",
    ],
    ["questo browser non supporta WebRTC", "this browser doesn't support WebRTC"],
    ["libreria di connessione non caricata", "connection library not loaded"],
    ["troppi messaggi", "too many messages"],
    ["messaggio troppo grande", "message too large"],
    ["non legge i messaggi", "not reading messages"],
  ];

  /* Che forma ha il pezzo variabile: di default qualunque cosa, ma carte e
   * numeri sono solo carte e numeri, cosi' un nome non confonde un modello. */
  const SHAPES = {
    card: "(?:(?:10|[2-9JQKA])[HDCS]|\\*[JFM][1-4])",
    n: "-?\\d+", total: "-?\\d+", cards: "-?\\d+", value: "-?\\d+",
  };
  const TRANSLATED_PARTS = new Set(["title", "kind", "suit"]);

  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* Il terzo testo, se c'e', e' come la frase si legge in italiano: con i nomi che
   * hanno l'articolo, "Presa a Il Ragioniere" non si dice. Il motore non cambia. */
  const COMPILED = E.map(([it, en, show]) => {
    const names = [];
    const source = escapeRegex(it).replace(/\\\{(\w+)\\\}/g, (_m, name) => {
      names.push(name);
      return `(?<${name}>${SHAPES[name] || ".+?"})`;
    });
    return { it, en, show: show || it, names, re: new RegExp("^" + source + "$", "s") };
  });

  /* ------------------------------------------------------------------- stato */

  let current = "it";
  const listeners = [];

  function detect() {
    try {
      const saved = localStorage.getItem("trans.lang");
      if (LANGS.includes(saved)) return saved;
    } catch { /* memoria negata: si va a lingua del dispositivo */ }
    const wanted = (typeof navigator !== "undefined" && (navigator.language || "")) || "";
    return /^it\b/i.test(wanted) ? "it" : "en";
  }

  const escapeHtml = (text) =>
    String(text).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fill(template, params, protect) {
    return template.replace(/\{(\w+)\}/g, (match, name) => {
      if (!params || !(name in params)) return match;
      const value = String(params[name]);
      return protect && !name.endsWith("Html") ? escapeHtml(value) : value;
    });
  }

  /** Testo per textContent. */
  function t(key, params) {
    const entry = S[key];
    if (!entry) return key;
    const text = entry[current === "en" ? 1 : 0];
    return fill(text === null || text === undefined ? entry[1] : text, params, false);
  }

  /** Testo per innerHTML: i parametri si proteggono, tranne quelli che finiscono in "Html". */
  function th(key, params) {
    const entry = S[key];
    if (!entry) return escapeHtml(key);
    const text = entry[current === "en" ? 1 : 0];
    return fill(text === null || text === undefined ? entry[1] : text, params, true);
  }

  /* Nel diario la carta si legge come sul tavolo: "9♣", "Jolly", non "9C" o "*J1".
   * Il segno del seme col selettore di testo, se no qualche telefono lo fa emoji. */
  const SUIT_SIGNS = { H: "♥\uFE0E", D: "♦\uFE0E", C: "♣\uFE0E", S: "♠\uFE0E" };
  const SPECIAL_NAMES = { J: "card.jolly", F: "card.fuga", M: "card.matto" };

  /* Il Matto vale come Jolly o come Fuga: la frase del motore non lo dice, il
   * tavolo si' (play.as). Chi lo sa lo passa qui, e il diario lo scrive. */
  function cardText(code, mattoAs) {
    if (code.startsWith("*")) {
      const name = t(SPECIAL_NAMES[code.charAt(1)]);
      if (code.charAt(1) !== "M" || !(mattoAs === "J" || mattoAs === "F")) return name;
      return t("card.played_as", { name, as: t(SPECIAL_NAMES[mattoAs]) });
    }
    return code.slice(0, -1) + SUIT_SIGNS[code.slice(-1)];
  }

  /* Le frasi dei motori: in inglese si traducono, in tutte e due le lingue le carte
   * si scrivono per bene. Solo dentro le frasi note: un nome come "AS" resta com'e'. */
  function translate(text, depth, mattoAs) {
    const en = current === "en";
    for (const item of COMPILED) {
      const match = item.re.exec(text);
      if (!match) continue;
      const parts = {};
      for (const name of item.names) {
        const value = match.groups[name];
        if (name === "card") parts[name] = cardText(value, mattoAs);
        else parts[name] = depth < 2 && TRANSLATED_PARTS.has(name) ? translate(value, depth + 1) : value;
      }
      return fill(en ? item.en : item.show, parts, false);
    }
    return text;
  }

  /** `mattoAs`: come e' stato giocato il Matto della frase ("J" o "F"), se si sa. */
  function engine(text, mattoAs) {
    if (typeof text !== "string") return text;
    return translate(text, 0, mattoAs);
  }

  /* --------------------------------------------------------------- la pagina */

  function applyTo(root) {
    if (typeof document === "undefined") return;
    const scope = root || document;
    const inOffice = document.documentElement.dataset.mode === "office";

    scope.querySelectorAll("[data-i18n], [data-i18n-html]").forEach((el) => {
      // Il testo italiano e' quello scritto nella pagina: si ricorda la prima volta.
      if (inOffice && el.hasAttribute("data-office-key")) return;
      const html = el.hasAttribute("data-i18n-html");
      const key = el.getAttribute(html ? "data-i18n-html" : "data-i18n");
      if (el.dataset.i18nOrig === undefined) el.dataset.i18nOrig = html ? el.innerHTML : el.textContent;
      const text = current === "it" && S[key] && S[key][0] === null ? el.dataset.i18nOrig : t(key);
      if (html) el.innerHTML = text;
      else el.textContent = text;
    });

    // data-i18n-attr="placeholder:chat.placeholder;title:top.office_title"
    scope.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      el.getAttribute("data-i18n-attr").split(";").forEach((pair) => {
        const [attr, key] = pair.split(":").map((s) => s.trim());
        if (!attr || !key) return;
        const slot = "i18nOrig" + attr.replace(/(^|-)(\w)/g, (_m, _d, c) => c.toUpperCase());
        if (el.dataset[slot] === undefined) el.dataset[slot] = el.getAttribute(attr) || "";
        const text = current === "it" && S[key] && S[key][0] === null ? el.dataset[slot] : t(key);
        el.setAttribute(attr, text);
      });
    });
  }

  function setLang(lang, quiet) {
    if (!LANGS.includes(lang)) return;
    current = lang;
    try { localStorage.setItem("trans.lang", lang); } catch { /* modalita' privata */ }
    if (typeof document !== "undefined") document.documentElement.lang = lang;
    applyTo();
    if (!quiet) listeners.slice().forEach((fn) => fn(lang));
  }

  function init() {
    current = detect();
    if (typeof document !== "undefined") document.documentElement.lang = current;
  }
  init();

  const api = {
    LANGS,
    lang: () => current,
    t, th, engine,
    apply: applyTo,
    setLang,
    toggle: () => setLang(current === "it" ? "en" : "it"),
    onChange: (fn) => { listeners.push(fn); },
    // Per i test.
    _dictionary: S,
    _engine: E,
    _which: (text) => COMPILED.findIndex((item) => item.re.test(text)),
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else window.I18N = api;
})();
