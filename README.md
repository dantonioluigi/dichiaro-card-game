# Dichiaro

> **T**ra **R**e e **A**sso, **N**on **S**bagliare: il nome con cui è nato questo gioco, TRANS.

[![ci](https://github.com/dantonioluigi/dichiaro-card-game/actions/workflows/ci.yml/badge.svg)](https://github.com/dantonioluigi/dichiaro-card-game/actions/workflows/ci.yml)
[![release](https://github.com/dantonioluigi/dichiaro-card-game/actions/workflows/release.yml/badge.svg)](https://github.com/dantonioluigi/dichiaro-card-game/actions/workflows/release.yml)

Gioco di carte a **prese e dichiarazioni**: una via di mezzo fra briscola e tresette,
dove il punto non è prendere tanto, ma prendere **esattamente quanto avevi detto**.

Si gioca da soli contro bot con un nome e un carattere, con gli amici con un codice
di 4 lettere, nella campagna, nella Scalata, nella sfida del giorno e nella Partita speciale con
Jolly, Fuga e Matto. Niente account, niente pubblicità, niente tracciamento; in
italiano e in inglese.

### 🎴 [Si gioca qui →](https://dantonioluigi.github.io/dichiaro-card-game/)

C'è anche l'**app Android**, la stessa cosa dentro un involucro: vedi
[App Android](#app-android).

Sito e app **non hanno un server**. Contro i bot, la campagna, la Scalata, la sfida del giorno e
la Partita speciale girano dentro la pagina, anche senza rete; con gli amici le carte
viaggiano da telefono a telefono (o da browser a browser). Se vuoi ospitare le
partite per conto tuo, nel repo c'è anche il server Python completo: vedi
[Dove farlo girare](#dove-farlo-girare).

![il tavolo](docs/screenshot.png)

---

## Cosa c'è

![la home](docs/home.png)

| | |
|---|---|
| **Partita contro i bot** | 10 o 20 round, da 2 a 7 giocatori, bot di quattro livelli. Anche senza rete. |
| **Con gli amici** | Crea un tavolo e passa il codice di 4 lettere; i posti vuoti li prendono i bot. Chat rapida con frasi pronte ed emoji. |
| **Campagna** | 30 missioni in 5 capitoli, 90 stelle, premi da sbloccare: titoli, tavoli colorati e mazzi nuovi. |
| **La Scalata** | Otto tavoli e un duello col Maestro, tre vite e un premio da scegliere dopo ogni tavolo: talismani che cambiano il punteggio e una carta azione. Ogni salita ha il suo codice di 4 lettere. |
| **Sfida del giorno** | Ogni giorno la stessa partita per tutti, e un distintivo al mese. |
| **Partita speciale** | Tre carte in più nel mazzo (Jolly, Fuga, Matto) e un modificatore ogni tanto. |
| **Statistiche e traguardi** | Partite, dichiarazioni centrate, record e 24 traguardi, contati solo sul dispositivo. |

E poi **Personalizza** (ambiente, premi, suoni, vibrazione), il pulsante **IT | EN** e, solo sul
sito, la [**modalità ufficio**](#modalità-ufficio).

---

## Le regole

**Il mazzo.** 52 carte francesi, niente jolly (tranne nella
[Partita speciale](#partita-speciale)). Valori: `2 < 3 < … < 10 < J < Q < K < A`.
La **briscola è sempre cuori ♥**.

**La presa.** Chi esce sceglie il seme. Sei **obbligato a rispondere a quel seme** se
ce l'hai in mano; se non ce l'hai giochi quello che vuoi, briscola compresa.
Vince la briscola più alta, altrimenti la carta più alta del seme di uscita.
Chi prende esce nella presa successiva.

**La dichiarazione.** Prima di giocare ognuno dichiara quante prese farà,
partendo da sinistra del mazziere, che quindi parla per ultimo. Il primo mazziere
si estrae a sorte, poi tocca a chi sta alla sua sinistra. Si sceglie il numero e
poi si conferma: dichiarare non si disfa, un tocco storto sì.

**Il mazziere non può pareggiare il conto:** la somma delle dichiarazioni non
può fare esattamente il numero di prese in palio. In cinque, in un round da 5
carte, se i primi quattro dicono 1 a testa il mazziere non può dire 1: dovrà
dire 0, oppure 2 o più. Così almeno un giocatore sbaglia per forza, e chiudere
il giro diventa la posizione più scomoda del tavolo.

| Esito | Punti |
|---|---|
| Dichiari **0** e fai **0** | **10** |
| Dichiari **1** e fai **1** | **15** |
| Dichiari **2** e fai **2** | **20** |
| … e così via, +5 per ogni presa dichiarata | `10 + 5 × dichiarate` |
| **Sbagli** la dichiarazione | **1 punto per ogni presa fatta** |

Dichiarare tanto paga, ma sbagliare di una sola presa azzera quasi tutto: dire 4 e
farne 4 vale 30, dire 4 e farne 3 ne vale 3.

![la dichiarazione](docs/dichiarazione.png)

**I round.** Si scende di mano in mano (7 carte a testa, poi 6, 5, 4, 3, 2, 1)
e poi arrivano i tre round speciali, tutti da 7 carte:

| Round | Cosa cambia |
|---|---|
| **NO BRISCOLA** | Non c'è briscola. Vince sempre la carta più alta del seme di uscita. |
| **BUIO** | Dichiari **senza guardare le tue carte**. Le vedi solo dopo che hanno parlato tutti. |
| **A PERDERE** | Non si dichiara: ogni presa che incassi vale **−5 punti**. Ma chi le prende **tutte** ribalta il round e incassa **+35**. |

Quella del round A PERDERE, prenderle tutte, è una via di fuga stretta: sbagliarne
una sola dà il peggior punteggio del round, e infatti nelle simulazioni fra bot
riesce in meno dell'1% dei round a perdere.

**Durata.**

- **Partita veloce, 10 round:** `7, 6, 5, 4, 3, 2, 1` + NO BRISCOLA, BUIO, A PERDERE.
- **Partita lunga, 20 round:** la veloce, poi la risalita `1, 2, 3, 4, 5, 6, 7`
  e di nuovo i tre speciali.

Vince chi ha più punti alla fine, e da lì si riparte con **Gioca di nuovo**: stesso
tavolo, stessa durata, punteggi da zero, senza rifare la stanza.
Si gioca da **2 a 7 giocatori**, umani o bot mescolati.
Sette è il tetto: con sette carte a testa sono 49 delle 52 del mazzo, in otto non ci si sta.

---

## Al tavolo

**Ultima presa.** La presa chiusa resta sul tavolo meno di due secondi, poi i bot
continuano: per rivederla c'è il pulsante *Ultima presa* sotto il punteggio, che
mostra le carte nell'ordine in cui sono state giocate, di chi sono e quale ha vinto.

**Il diario** racconta la partita con i nomi e i semi veri («Il Conte gioca 9♣»),
anche le carte speciali («gioca Matto come Jolly»).

**Da tastiera.** Si gioca anche senza mouse: Tab porta sulle carte che puoi giocare,
Invio o spazio le giocano, e per dichiarare bastano le cifre e Invio. Le carte hanno
un nome per i lettori di schermo («Fante di picche»).

**L'ambiente.** Il gioco sta in un posto: la home, il tavolo e la fine del round sono
disegnati, con chi gioca seduto intorno e le carte in primo piano; le altre pagine ne
prendono i colori e i caratteri. Ce ne sono due, da scegliere in *Personalizza*: **Sera
d'estate** (una terrazza sul mare, quello di partenza) e **Il circolo dal vivo** (il
panno sotto la lampada). Vale solo sul proprio dispositivo: gli altri vedono il loro.
Ogni bot ha il suo volto; a una persona ne tocca uno fra sei, che dipende dal nome ed è
lo stesso per tutti. Le facce seguono quello che al tavolo si vede già: una dichiarazione
coperta non la svelano. In modalità ufficio resta tutto grigio, senza disegni. Per
aggiungere un ambiente: i disegni in `web/scena.js`, i colori sotto `[data-scena="…"]` in
`web/style.css` e il nome in `web/i18n.js`; quello che manca lo dice
`site/tests/scena.mjs`.

**Suoni e vibrazione.** Carta giocata, presa, il tuo turno, dichiarazione centrata o
mancata, stelle e premi hanno un suono breve, sintetizzato nella pagina (niente file
audio); quando tocca a te e quando centri il round il telefono vibra. Si spengono in
*Personalizza*, e in modalità ufficio tacciono sempre. Suonano solo le cose che
succedono mentre guardi, non quelle che trovi entrando a un tavolo.

**Chat rapida.** Ai tavoli con altre persone (con soli bot non serve e non c'è) il
pulsante «Chat» sotto il punteggio apre venti frasi pronte e dodici emoji: quella
scelta compare per qualche secondo in una nuvoletta sopra il posto di chi l'ha
mandata. Testo libero non ce n'è: al tavolo viaggia l'id della frase, ognuno la legge
nella sua lingua, e l'host (come il server Python) scarta gli id che non conosce e
più di un messaggio al secondo dalla stessa persona.

**Chi si comporta male.** Toccando un altro giocatore (il suo posto sul tavolo, il
suo nome nel diario o «⋯» in lobby) si apre un riquadro per **nascondere i suoi
messaggi**, solo per te, o **segnalarlo**: l'app prepara un'email per chi sviluppa il
gioco, con nome, tavolo e ultimi messaggi. Chi ha creato il tavolo può anche
**escluderlo**: riceve il motivo e non rientra; a partita iniziata il suo posto passa
a un bot con un nome da bot, e i suoi messaggi spariscono. Escludere qualcuno **blocca
gli ingressi** (col codice rientra solo chi ha già un posto), e si possono bloccare e
sbloccare dalla lobby quando si vuole. Le regole stanno nei
[Termini](site/termini.html), che si accettano creando o entrando in un tavolo.

**Chi arriva tardi.** Per iniziare servono almeno due giocatori, quindi spesso si
parte con dei bot. Chi entra col codice a partita già cominciata **prende il posto
di un bot**, con le sue carte e il suo punteggio.

**Chi esce.** Se qualcuno chiude l'app o perde la connessione, **al suo posto
gioca un bot** e la partita va avanti. Se rientra prima che qualcun altro si sieda
lì, il posto torna suo; altrimenti è libero per chi arriva. Se è caduta solo la rete
il gioco riprova a rientrare da sé per due minuti, e riaprendo l'app si torna al
tavolo di prima (per tre ore). *Esci* invece lascia il posto, e prima lo chiede.

**Chi non gioca.** Dopo 90 secondi di attesa gioca un bot anche al posto di chi è
collegato ma non fa la sua mossa, e ai turni dopo di 10, finché non torna a giocare.
Non succede a chi è da solo contro i bot.

**Se qualcosa si rompe.** Un bot che va in errore gioca la prima mossa valida, così la
partita non si ferma. Gli ultimi tre errori restano sul dispositivo: in *Regole*,
«Qualcosa non va?» prepara un'email con versione, schermo ed errori, e parte solo se
la manda chi gioca.

---

## Da solo

### Campagna

Trenta missioni in cinque capitoli contro bot con un nome, tutte sul dispositivo e
senza rete. Ogni capitolo porta una cosa nuova: *il circolo* le basi, *il torneo* i
round speciali, *i compiti* le carte da prendere o da lasciare (la carta del compito
arriva sempre in mano e al tavolo ha un sigillo), *il tavolo matto* Jolly, Fuga, Matto
e i modificatori, *i maestri* quattro rompicapo con la mano preparata (a ogni
tentativo stesse carte e stesse risposte dei bot), la risalita e il gran finale.

Ogni missione ha un obiettivo, che vale una stella, e due obiettivi bonus, per altre
due stelle (90 in tutto). Durante la missione l'obiettivo resta in alto: toccandolo
si vede come stanno andando obiettivo e stelle, aggiornati alla fine di ogni round.
Un capitolo si apre finendo quello prima.

**I premi.** Capitoli e stelle sbloccano **titoli** sotto il nome e **tavoli
colorati**, che vedono anche gli altri giocatori (il tavolo è quello di chi lo
crea), e **mazzi** che vedi solo tu: quattro colori, carte antiche, carte con le
figure (re, donna e fante disegnati, a 60 stelle) e carte d'oro (a 90). Si scelgono
con *Personalizza*, in alto accanto a *Regole*. I mazzi ancora da sbloccare si vedono
comunque: in *Premi* con tre carte vere e come averli, e in *Personalizza* un tocco sul
lucchetto li mostra sul tavolo di prova, senza sceglierli. Per provare i premi senza giocare
tutto: sette tocchi sul titolo *Campagna* e una conferma sbloccano tutto su quel
dispositivo (rifatto, si riparte da zero).

Missioni, obiettivi e premi stanno in `site/js/campaign.js`. La difficoltà è tarata con
`site/tools/campaign-sim.mjs`, che fa giocare ogni missione al posto tuo a bot di tre
livelli: per il più bravo nessuna stella bonus scende sotto il 5-10%. I semi dei
rompicapo li sceglie `site/tools/campaign-puzzles.mjs`, che risolve la mano mossa per
mossa: per caso l'obiettivo non riesce quasi mai, chi gioca bene lo prende al primo
colpo almeno una volta su dieci, e per le stelle bisogna riprovare. I premi viaggiano
come campi in più (`look`, solo id da `site/js/looks.js`): le versioni vecchie li
ignorano e giocano lo stesso, quindi `PROTOCOL` non cambia. I re, le donne e i fanti
li disegna `site/tools/figure.py`, che scrive i simboli SVG dentro `web/index.html`.


### La Scalata

Otto tavoli di difficoltà crescente e un duello finale col Maestro, contro i bot del
circolo, del torneo e dei maestri. Ogni tavolo ha una **soglia di punti** (10, 20, 30, 40,
45, 55, 60, 70): contano i punti della partita più i bonus dei **talismani**. Si hanno
**tre vite**; un tavolo mancato ne costa una, ma la salita continua e il premio arriva
lo stesso. Dopo ogni tavolo si sceglie **un premio su tre**: un talismano (se ne tengono
cinque, uno nuovo ne sostituisce uno) o l'unica carta azione, il **Ripescaggio** (+6 punti
a un tavolo appena giocato, una volta). Il duello si vince battendo il Maestro, che parte
con 40 punti di vantaggio; perso, costa una vita e si rigioca con un'altra mano.

Ogni salita ha un **codice** di 4 lettere che decide mani e premi: lo stesso codice è la
stessa salita. Si legge sulla mappa, sul pulsante accanto a «Gioca»; toccandolo si scrive
quello di un amico. Le salite finite si contano nelle statistiche, con i tavoli superati
nella migliore: è il record che si legge in home. Lasciare un tavolo a metà lo fa contare
come mancato; chiudere l'app no (vedi [La partita in corso](#la-partita-in-corso)). La
salita si salva sul dispositivo (`trans.climb`) a ogni passo.

Tavoli, talismani e regole stanno in `site/js/climb.js`, un modulo puro; `site/tests/climb.mjs`
li prova (ogni bonus su partite costruite a mano, vite, duello, salvataggio, ogni tavolo
giocato fino in fondo). I valori dei talismani sono stati tarati facendo giocare migliaia
di salite ai bot: nessun talismano sposta la vittoria di più di due punti percentuali.

### Sfida del giorno

Ogni giorno una partita uguale per tutti: stesse carte, stessi bot e stesse risposte
dei bot, a ogni tentativo. Si ricava dalla data del telefono (come Wordle) con
`site/js/daily.js`: formato, avversari, a volte un round speciale o una regola del
giorno, poi un obiettivo e due stelle bonus. Il telefono la tara da solo prima di
proporla, in un worker (`site/js/daily-worker.js`) per non bloccare la pagina: un bot
bravo deve riuscirci, uno a caso quasi mai, e ogni stella deve essere possibile.

Niente rete e niente server: la sfida, i tentativi e i risultati restano sul
dispositivo. I giorni del mese si recuperano fino alla fine del mese; si tiene la
partita migliore di ogni giorno, e si può condividere senza spoiler
(`Dichiaro · 8 dic · ★★☆ · 🟩🟩⬜🟩`, un quadratino per round, verde se hai centrato
la dichiarazione). Ogni mese ha il suo distintivo nella bacheca: bronzo con 7 sfide
riuscite, argento con 15, oro con tutte, platino con tutte a tre stelle.

La stessa versione del codice dà la stessa sfida: chi cambia `daily.js` deve alzare
`VERSION`. `site/tools/daily-sim.mjs` misura molti giorni di fila (tempi, obiettivi,
quanto riesce al primo tentativo a un bot bravo, a uno medio, a uno a caso).

### Partita speciale

Contro i bot, con tre carte in più nel mazzo:

| Carta | Cosa fa |
|---|---|
| **Jolly** | prende sempre la presa |
| **Fuga** | non la prende mai |
| **Matto** | vale come l'uno o come l'altra: lo scegli quando lo giochi |

Circa un round su tre ha anche un **modificatore**: briscola diversa, doppia posta
(chi centra prende il doppio), dichiarazioni coperte, prima e ultima presa, senza
impiccato (chi dichiara per ultimo dice quello che vuole). Dalla lobby si sceglie
quali carte e quali modificatori mettere in gioco, e la scelta si ricorda. Le regole
stanno in `site/js/special.js`; `site/tools/balance.mjs` fa giocare migliaia di
partite fra bot per tenerle in equilibrio.

### La mano guidata

Al primo avvio, a chi non ha ancora niente di salvato, il gioco propone tre carte
giocate insieme: cosa sono le prese, la briscola, come si dichiara (e perché un numero
è spento), l'obbligo di rispondere al seme, quando smettere di prendere e come si fanno
i punti; alla fine i tre round speciali. Si rifà quando si vuole da «Regole», e non conta
nelle statistiche. È il tavolo di sempre con le carte distribuite a mano e i bot che
seguono un copione (`site/js/tutorial.js`).

### La partita in corso

Le partite contro i bot, le missioni, la sfida del giorno e i tavoli della Scalata si
salvano a ogni mossa (`trans.saved`): se il telefono chiude l'app, o ricarichi la pagina,
riaprendo ti ritrovi alla stessa mano, e nei round dopo escono le stesse carte. «Esci»
invece la lascia davvero. Si salva una copia del tavolo (`saveTable` e `resumeTable` in
`site/js/room.js`); quella di una versione del gioco fatta in un altro modo non si riapre,
e si butta. I tavoli con gli altri vivono sul dispositivo di chi li ha creati: quelli non
si salvano.

### Statistiche e traguardi

Dalla home, sotto il tuo nome: partite giocate e vinte per modalità, dichiarazioni
centrate, la serie migliore, zeri centrati, round A PERDERE puliti, miglior punteggio,
partite perfette, stelle della campagna, sfide riuscite e la Scalata migliore. Poi **24
traguardi**, dalla prima vittoria allo zero al buio, al capitolo a tre stelle; nessuno
chiede di giocare tutti i giorni. Quando ne prendi uno, al tavolo compare un avviso.

Si conta da quello che il dispositivo vede, a fine round e a fine partita, anche
online, e ogni partita una volta sola, anche se ricarichi o rientri. Tutto resta in
`localStorage` (`trans.stats`), niente rete. Il codice è in `site/js/stats.js`.

Per cambiare telefono, «Copia i progressi» mette nome, statistiche, campagna, sfide, Scalata e
stili in un testo, e «Incolla i progressi» li riprende sull'altro al posto dei suoi. Non ci sono
l'identificativo né il codice segreto di chi gioca (`BACKUP_KEYS` in `web/app.js`). È un testo e
non un file perché la WebView di Android non scarica file.

---

## Italiano e inglese

Il gioco parte nella lingua del dispositivo (italiano se è italiano, altrimenti
inglese) e il pulsante **IT | EN** in alto la cambia al volo; la scelta si ricorda.
Interfaccia, regole, diario, errori e messaggi di rete cambiano insieme.

Come è fatto, perché sia facile non rompere niente:

- `web/i18n.js` ha il dizionario `[italiano, inglese]`. Il testo scritto in
  `index.html` resta italiano lì dentro (`data-i18n`) e si legge da lì; il testo
  che scrive il client passa da `t()` (textContent) o `th()` (innerHTML: protegge i
  parametri, tranne quelli che finiscono in `Html`).
- Le frasi del diario e degli errori le scrivono i **motori** (JS e Python, che
  restano allineati dalle partite registrate) e la rete, in italiano. Non si
  toccano: il client le traduce a vista con una tabella di modelli.
- `site/tests/i18n.mjs` fallisce se una chiave manca in una lingua, se i
  segnaposto non coincidono, se una chiave non è usata o non esiste, o se una frase
  trovata nel codice (`site/tests/messages.json`, generato da `make_messages.py`) non
  ha il suo modello. Cambi una frase in un motore? Rigenera l'elenco e aggiungi la
  traduzione: la CI lo pretende.
- I nomi dei giocatori e dei personaggi non si traducono («Il Conte» resta Il Conte),
  e non possono far scambiare una frase per un'altra. Le frasi della chat sì: viaggia
  il loro id, non il testo. "Briscola" in inglese è *trump*; **A PERDERE** è *MISÈRE*.

## Modalità ufficio

Solo sul sito: nell'app non c'è (`site/build.py` toglie il pulsante, e senza non si accende).

In alto c'è **Modalità ufficio**: il tavolo diventa grigio con un accento viola,
le carte perdono il seme stampato al centro, niente pulsa, niente suona, e la scheda
si chiama "Riepilogo attività" con un'icona neutra. Quando tocca a te il titolo
diventa "(1) Riepilogo attività", come un messaggio non letto. Se il sistema è in
tema scuro, lo segue.

**Esc due volte** la accende al volo, da qualunque schermata. La accende
soltanto: premerlo di nuovo non la spegne. La scelta resta salvata nel browser
e vale solo per te, gli altri al tavolo non vedono differenze.

---

## App Android

Un involucro [Capacitor](https://capacitorjs.com) attorno alla versione senza
server: stessa interfaccia, stessi tavoli, e chi ha l'app gioca con chi usa il
browser.

**Installarla.** Ogni Release ha l'**AAB** (`dichiaro-X.Y.Z.aab`), quello da
caricare su Google Play, e un APK (`dichiaro-X.Y.Z-release.apk`) da aprire sul
telefono consentendo l'installazione da quella fonte. Per l'ultimo `main` ci sono
gli *Artifacts* dell'esecuzione del workflow `android` (Actions).

Senza chiavi configurate l'APK è di **debug**, firmato con la chiave di debug del
repo, che è pubblica: gli aggiornamenti si installano uno sopra l'altro, ma
chiunque potrebbe costruire un APK con la stessa firma. Va bene per passarlo agli
amici, non per altro. Per una build di rilascio imposta questi quattro segreti
del repo (Settings → Secrets and variables → Actions → Secrets):

| Segreto | Contenuto |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | il keystore, in base64 (`base64 -w0 mio.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | la password del keystore |
| `ANDROID_KEY_ALIAS` | l'alias della chiave |
| `ANDROID_KEY_PASSWORD` | la password della chiave |

Con quelli la CI produce un APK di rilascio firmato (non debuggable) e l'AAB. Il
keystore lo crei una volta (`keytool -genkeypair -v -keystore mio.keystore -alias
dichiaro -keyalg RSA -keysize 2048 -validity 10000`) e **va conservato in due
posti**: se lo perdi, gli APK installati fuori da Play non si aggiornano più (su
Play, con Play App Signing, puoi chiedere a Google di sostituire la chiave di
caricamento). Non committarlo.

**Cosa cambia rispetto al sito:**

- **Senza rete** si gioca contro i bot, la campagna, la Scalata, la sfida del giorno e la
  Partita speciale. Con gli amici serve la rete.
- **Il link d'invito non apre l'app.** Punta al sito pubblico, quindi chi lo
  riceve lo apre nel browser. Dentro l'app si entra col codice a 4 lettere.
- **Lo schermo resta acceso** finché sei a un tavolo. Chi ospita è l'arbitro: se
  il telefono si spegne, la partita finisce per tutti. Per lo stesso motivo
  chi ospita deve tenere l'app in primo piano.
- **Gira solo in orizzontale.** Lo schermo ha un layout apposta per i telefoni in
  orizzontale (tavolo e mano a sinistra, punteggio a destra; il diario resta
  nascosto, mentre sui tablet si vede, e la chat è un pulsante con le nuvolette
  sopra i posti). Il sito nel browser funziona in entrambe le posizioni.
- **Vibra** con il plugin `@capacitor/haptics`, che aggiunge il permesso `VIBRATE`:
  è un permesso normale, Android non chiede niente. Sul sito si usa
  `navigator.vibrate`, dove c'è.
- **Niente backup.** Sul telefono restano nome, id e segreto di rientro; il
  segreto vale per un solo dispositivo e non deve finire in un backup. I progressi si
  spostano a mano, da *Statistiche*.
- **Avvisa degli aggiornamenti.** All'avvio, dalla home, l'app chiede a Google Play
  se c'è una versione più nuova e, se c'è, mostra «C'è un aggiornamento da fare»:
  *Aggiorna* apre la schermata di Play, che scarica, installa e riavvia l'app.
  Lo fa il plugin [`@capawesome/capacitor-app-update`](https://github.com/capawesome-team/capacitor-plugins/tree/main/packages/app-update),
  e funziona solo con l'app installata da Play (non con un APK a mano, che non
  riceve mai l'avviso). Sul sito non esiste: la pagina si aggiorna ricaricandola.
- **Il tasto indietro non esce mai**, apposta: uscire per sbaglio dal telefono di
  chi ospita chiuderebbe il tavolo a tutti. Nella pagina del gioco chiude il
  riquadro aperto, come Esc; nelle pagine dei Termini e delle Licenze torna
  indietro. Dal tavolo si esce con *Esci*, dall'app con Home.
- **Da 4G serve il relay.** L'app usa le stesse variabili di repo di Pages
  (`TURN_ICE_SERVERS`, `TURN_CREDENTIALS_URL`): senza, con gli amici funziona solo
  fra telefoni che riescono a vedersi, di solito sulla stessa Wi‑Fi.

**Versione del tavolo.** Il tavolo vive sul telefono di chi lo crea e le regole le
applica lui, quindi chi gioca insieme deve vederle uguali. Chi entra manda la sua
`PROTOCOL` (`site/js/net-p2p.js`) e l'host la confronta con la propria: se è diversa
rifiuta l'ospite dicendo chi deve aggiornare. Il numero va **alzato a mano** quando
cambia qualcosa che due versioni al tavolo vedrebbero in modo diverso (una regola, un
punteggio, un messaggio del protocollo), e **non** per quello che resta sul telefono
di chi lo ha (grafica, suoni, statistiche, premi): altrimenti ogni correzione
costringerebbe tutti ad aggiornare.

**Niente pubblicità.** L'app non ha pubblicità né librerie pubblicitarie, e quindi
non raccoglie l'ID pubblicitario di Android: la scheda di Play e l'informativa sulla
privacy lo dichiarano, e `tests/test_build.py` fa fallire la CI se un SDK
pubblicitario rientra nell'app. Il lavoro già fatto per AdMob (consenso UMP,
interstitial a fine partita con intervallo minimo, App Open all'avvio, ID di prova
contro quelli veri) sta nella storia di git, commit `7e2da1b`, se un giorno servirà.

**Costruirla a mano:**

```bash
bash app/build.sh        # → app/dichiaro-1.0.0.apk (debug)

# di rilascio, con la tua chiave: APK firmato e AAB per Play
ANDROID_KEYSTORE=mio.keystore ANDROID_KEYSTORE_PASSWORD=… \
ANDROID_KEY_ALIAS=dichiaro ANDROID_KEY_PASSWORD=… bash app/build.sh
```

Servono Python 3, Node ≥ 22, JDK 21 e l'Android SDK con le licenze accettate.
`VERSION_NAME` e `VERSION_CODE` si passano come variabili d'ambiente; il codice
deve crescere perché Android accetti l'APK sopra quello vecchio. La CI lo ricava dal tag:
`vX.Y.Z-rcN` → `X·1000000 + Y·10000 + Z·100 + N`, e la finale `vX.Y.Z` usa `+99`, quindi
supera ogni rc (`v1.1.0-rc2` → 1010002, `v1.1.0` → 1010099). Per una build nuova serve un
tag nuovo: Play rifiuta due caricamenti con lo stesso codice. I tag accettati sono solo
`vX.Y.Z` e `vX.Y.Z-rcN`.

Il sito è lo stesso di Pages, costruito con `python site/build.py --app`: il link
d'invito punta al sito pubblico invece che a `https://localhost`, e la home dice
«da telefono a telefono» invece di «da browser a browser». Il progetto Android non è
nel repo, lo genera `cap add android` da `app/package.json` e
`app/capacitor.config.json`; se un giorno servirà codice nativo si toglie
`app/android/` dal `.gitignore` e si committa.

---

## Dove farlo girare

Ci sono due modi di far girare Dichiaro, e fanno cose diverse.

### Senza server, su GitHub Pages

È la versione pubblicata, ed è quella dentro l'app: motore, regole e bot girano
**dentro il browser**. Contro i bot, la campagna, la Scalata, la sfida e la Partita speciale si
giocano tutte nella pagina (`localTable`), senza rete. Con gli amici i giocatori si
collegano fra loro in WebRTC: chi apre la stanza fa da arbitro per tutti, e il link
contiene il codice del tavolo. Nessun processo da tenere acceso, nessun costo.

Due cose che non sono gratis, e vanno sapute:

- **Chi apre la stanza deve restare collegato.** Se chiude la scheda, la partita
  finisce per tutti. Non c'è nessun altro che tenga lo stato.
- **Il browser dell'host conosce le carte di tutti.** La UI non gliele mostra,
  ma sono nella memoria della sua pagina: chi sa aprire la console può
  guardarle. Fra amici è irrilevante; non è a prova di baro come il server.

**Serve un intermediario per la presentazione fra i browser**, perché due computer
non si trovano da soli. Dichiaro usa il broker pubblico di PeerJS, che vede solo la
stretta di mano: le carte poi viaggiano dirette. Se il broker è giù, o se la rete
che stai usando blocca quel tipo di collegamento (capita in azienda), il gioco lo
dice entro dodici secondi invece di restare lì. In quel caso puoi puntare a un
broker tuo: imposta la variabile di repo `BROKER_URL` (`https://tuo-broker`), e
[peerjs-server](https://github.com/peers/peerjs-server) è un container da due
righe. Si imposta in pubblicazione e non nell'indirizzo, di proposito: con un
`?broker=` in un link, chiunque potrebbe portare chi lo apre su un falso tavolo.
(In locale, su `localhost:PORTA`, `?broker=`, `?turn=`, `?ice=` e `?relay=1`
funzionano ancora, per provare.)

**Privacy.** In un collegamento peer-to-peer ogni giocatore può vedere l'indirizzo
IP degli altri (è come funziona WebRTC), e il broker pubblico vede i codici dei
tavoli e gli IP di chi si collega, per ogni tavolo creato con *Crea un tavolo*, anche
se poi ci sono solo bot: così chi ha il codice può entrare quando vuole. Le partite
che si giocano nella pagina non passano dal broker. Fra amici è irrilevante; con
sconosciuti, no. L'informativa (`site/privacy.html`) elenca tutti questi servizi, e
`tests/test_privacy.py` fallisce se il codice ne usa uno che la pagina non nomina.
Lo stesso test controlla che la sfida del giorno non usi la rete.

**Fra reti diverse serve un relay.** Sulla stessa Wi‑Fi i browser si parlano
direttamente. Da reti diverse spesso no (4G, hotspot del telefono, reti
aziendali), e allora il traffico deve passare da un server TURN che lo
inoltra. PeerJS ne elenca uno pubblico nella sua configurazione, ma quei server
sono stati dismessi: i nomi non risolvono più. Senza un relay proprio, il
gioco funziona solo fra browser che riescono a vedersi.

Il sito accetta un relay configurato in pubblicazione, in due modi: entrambi
variabili di repo (Settings → Secrets and variables → Actions → Variables),
entrambi finiscono nella pagina pubblica, quindi chiunque potrebbe consumarne
la quota.

- **`TURN_ICE_SERVERS`**: l'elenco di server già pronto che un pannello come
  quello di [Metered](https://www.metered.ca/tools/openrelay/) mostra alla
  voce *Show ICE Servers Array*. Credenziali statiche, non scadono, e il
  browser non deve chiedere niente a runtime per usarle. È la scelta più
  semplice.
- **`TURN_CREDENTIALS_URL`**: in alternativa, l'indirizzo di un endpoint che
  genera credenziali temporanee al volo (il meccanismo con *API Key* dello
  stesso pannello, o una risposta nel formato di Cloudflare
  `{"iceServers": …}`). Se sono presenti entrambe le variabili vince
  `TURN_ICE_SERVERS`.

Qualunque provider si scelga, conviene che offra le porte 80 e 443: sono
quelle che i firewall aziendali lasciano passare.

**Quanto consuma.** Misurato su un relay coturn, nel caso peggiore in cui
entrambi i browser passano dal relay:

| | byte passati dal relay |
|---|---|
| partita veloce a 4, tutte le mosse | ~550 KB per ospite |
| collegati e fermi | ~23 KB al minuto |
| partita veloce vera, ~20 minuti | ~940 KB per ospite |

Il relay entra in gioco solo quando i due browser non si vedono direttamente:
due giocatori sulla stessa rete non lo toccano. Con 10–15 persone al giorno a
tavoli da 4 fanno 220–300 MB al mese nel caso peggiore, la metà se il relay
serve a uno solo dei due lati. Il grosso dell'attesa sono i controlli con cui
WebRTC riconferma ogni ~5 secondi che la connessione è viva: li impone lo
standard, non si tolgono.

Lo stato del tavolo viaggia compresso (circa 4 volte più leggero) verso gli
ospiti che dichiarano di saperlo decomprimere: così un host con la scheda
aperta da ieri, sul codice vecchio, continua a parlare con ospiti sul codice
nuovo.

### Con il server Python

Se le limitazioni sopra danno fastidio (partite lunghe, gente che entra e
esce, o semplicemente non fidarsi), il server è l'opzione seria: tiene lui lo
stato, nessuno vede le carte degli altri, e chi si disconnette ritrova il suo
posto rientrando.

Il server gioca le **partite classiche**, con gli amici e con i bot. Campagna, sfida
del giorno, Partita speciale, statistiche e *Personalizza* esistono solo nella
versione senza server, dove il tavolo vive nella pagina.

```bash
git clone https://github.com/dantonioluigi/dichiaro-card-game.git
cd dichiaro-card-game
pip install -r requirements.txt
python -m server.main
```

Apri <http://localhost:8000>, scegli un nome e **Crea un tavolo**: ti ritrovi un
codice a 4 lettere. Passalo agli altri (o usa *copia il link d'invito*), riempi i
posti vuoti con i bot e parti.

Variabili d'ambiente utili:

| Variabile | Default | A cosa serve |
|---|---|---|
| `TRANS_HOST` | `0.0.0.0` | interfaccia di ascolto |
| `TRANS_PORT` | `8000` | porta |
| `TRANS_RELOAD` | *(vuoto)* | se valorizzata, ricarica a caldo durante lo sviluppo |
| `TRANS_ALLOWED_ORIGINS` | *(vuoto)* | elenco, separato da virgole, delle pagine che possono aprire il WebSocket (es. `https://gioco.example`). Vuoto: solo pagine servite da questo stesso indirizzo |
| `TRANS_FORWARDED_IPS` | `*` | da chi fidarsi per `X-Forwarded-For`. Con `*` chiunque può falsificare il proprio IP e aggirare il tetto di connessioni per IP: dietro un proxy mettici il suo indirizzo |

Qualunque host passi la porta in `PORT`, il server la prende da lì; `TRANS_PORT`
ha comunque la precedenza.

Con Docker:

```bash
docker build -t trans .
docker run --rm -p 8000:8000 trans
```

Serve un posto che tenga acceso un processo Python e lasci passare i WebSocket.
Il vincolo che decide tutto è **una sola istanza**: i tavoli vivono nella
memoria del processo, quindi due repliche dietro lo stesso indirizzo sono due
partite scollegate. Niente autoscaling, o sessioni sticky se proprio serve.

| Dove | Come | Da sapere |
|---|---|---|
| **Fly.io** | `fly deploy --config deploy/fly.toml` | La scelta più semplice: gira l'immagine Docker così com'è. [`deploy/fly.toml`](deploy/fly.toml) tiene la macchina sempre accesa (`auto_stop_machines = false`) perché spegnerla cancella le partite in corso. Ricordati `fly scale count 1`. |
| **Render** | Blueprint da [`render.yaml`](render.yaml) | **Il più simile a GitHub Pages:** colleghi il repo, ogni push ridistribuisce, l'URL è gratuito. Sul piano free però il servizio si spegne dopo ~15 minuti di inattività e il risveglio richiede una trentina di secondi. |
| **Un VPS** | [`deploy/docker-compose.yml`](deploy/docker-compose.yml) | Cinque euro al mese di Hetzner o simili e non ci pensi più. Metti un reverse proxy davanti (Caddy fa HTTPS da solo) e alza i timeout, se no taglia i WebSocket. |
| **Kubernetes** | il chart in [`helm/`](helm/trans-card-game/) | Se ne hai già uno. Il chart è già impostato per una replica sola: vedi [Su Kubernetes](#su-kubernetes). |
| **Cloud Run** | `gcloud run deploy` | Funziona, ma va messo `--max-instances=1 --min-instances=1`: con lo scale-to-zero di default le partite muoiono, e con più istanze si sdoppiano. |
| **Solo per una sera** | `cloudflared tunnel --url http://localhost:8000` | Il server gira sul tuo PC e ottieni un indirizzo pubblico temporaneo da mandare agli amici. Zero hosting. |

**Render, passo per passo.** Se cerchi l'esperienza di Pages (colleghi il repo,
pushi, il sito è online e non paghi):

1. Vai su [render.com](https://render.com) e collega l'account GitHub.
2. **New → Blueprint**, scegli `dichiaro-card-game`, **Apply**. Il file
   [`render.yaml`](render.yaml) in radice dice già tutto: build da `Dockerfile`,
   health check su `/health`, piano free.
3. Dopo qualche minuto ti trovi l'indirizzo `https://trans-card-game.onrender.com`
   (il nome esatto lo assegna Render, potrebbe avere un suffisso).
4. Da lì in poi ogni push su `main` viene ridistribuito da solo, come Pages.

La differenza con Pages sta nel prezzo del "gratis": il servizio si addormenta
dopo un quarto d'ora senza traffico, chi apre il link dopo una pausa aspetta una
trentina di secondi, e le partite lasciate a metà non tornano indietro. Per una
serata, accendetelo qualche minuto prima, oppure prendete il piano a pagamento più
basso, o Fly, dove la macchina resta accesa. I piani gratuiti cambiano spesso:
prima di sceglierne uno controlla le condizioni del momento.

---

## I bot

Quattro livelli, si scelgono uno per uno quando si aggiungono al tavolo. Ogni livello
ha i suoi personaggi del circolo, con lo stesso nome in italiano e in inglese:

| Livello | Chi sono | Come dichiara | Come gioca |
|---|---|---|---|
| `facile` | Nonna Pina, Zio Tonino, Zia Rosetta… | tira a indovinare intorno alla quota equa | carta legale a caso |
| `normale` | Il Ragioniere, La Professoressa, Il Conte… | stima le prese con playout Monte Carlo sulle mani possibili | prende con la carta più economica che basta, altrimenti scarica |
| `esperto` | La Sfinge, Il Maestro, Donna Clelia… | più simulazioni | tiene il conto delle carte già uscite e sa quando una carta è imbattibile |
| `asso` | La Volpe, L'Oracolo, Il Cardinale… | prova ogni dichiarazione su cento mani possibili, giocate fino in fondo | prova ogni carta allo stesso modo e gioca quella che in media rende di più |

Cambiando il livello di un bot cambia anche il nome; i nomi stanno in `BOT_NAMES`,
uguali in `site/js/room.js` e `server/room.py`.

L'asso (`site/js/asso.js`) c'è solo dove il tavolo vive nella pagina: col server
Python il suo pulsante non compare. Missioni, sfida del giorno e Scalata non lo usano: sono
tarate sugli altri tre. Sa solo quello che sa una persona seduta al suo posto, e un test
controlla che le carte coperte non cambino mai le sue scelte.

Per vedere quanto valgono davvero:

```bash
python -m trans.simulate --games 200 --levels esperto normale normale facile
```

```
200 partite · Partita veloce (10 round) · 4 giocatori

giocatore       vittorie   punti medi   dichiarazioni ok
esperto-0             71         69.7             56.4%
normale-2             61         67.9             51.3%
normale-1             62         66.9             53.0%
facile-3              10         39.5             33.7%
```

`facile` sta trenta punti sotto agli altri, mentre fra `normale` ed `esperto` il
divario resta piccolo: con mani così corte contare le carte aiuta poco. L'`asso`
invece contro tre esperti vince il 45% delle partite (la parte di ciascuno sarebbe il
25%), contro due il 54%, contro cinque il 33%.

Quel 56% va letto ricordando che il mazziere non può pareggiare il conto: **almeno
un giocatore per round sbaglia sempre**, quindi in quattro il tetto teorico è 75%.

---

## Sicurezza

Cosa è protetto, e cosa no (è un gioco fra amici, non una banca: le cose sono
dette per quello che sono).

- **L'id di un giocatore è pubblico, il segreto no.** L'id compare in ogni stato
  del tavolo, quindi non può provare chi sei. Al primo ingresso ricevi anche un
  segreto casuale (solo nel tuo "benvenuto", mai negli stati), che il tuo
  dispositivo conserva e presenta per rientrare. Chi conosce solo l'id non prende
  il posto di nessuno, nemmeno quello dell'host.
- **Quello che arriva dalla rete non entra nell'HTML.** Nel peer-to-peer l'host è
  un avversario, e lo stato che manda finisce nel DOM dell'ospite: carte e numeri
  sono validati prima di essere scritti, nomi e testi sono sempre con escape, titoli
  e tavoli viaggiano solo come id noti. In più la pagina ha una
  Content-Security-Policy (anche il server Python manda la sua): senza script in
  linea né risorse esterne, un campo dimenticato non basta a eseguire codice.
- **L'host peer-to-peer ha dei limiti.** Al massimo 12 connessioni, 30 messaggi di
  colpo poi 8 al secondo per ospite, 2 KB a messaggio, e chi non legge i propri
  stati viene escluso (il suo posto passa a un bot). Un ospite non può
  decomprimere più di 1 MiB di stato. Il riassemblaggio dei pacchetti grandi lo
  fa PeerJS prima che il nostro codice li veda: lì il limite sono le connessioni.
- **Il server Python** rifiuta campi del tipo sbagliato, messaggi oltre 2 KB,
  raffiche oltre 30 messaggi + 10 al secondo, più di 12 connessioni per IP, più
  di 500 tavoli, e pagine che non siano la sua. Entrare con un codice che non
  esiste dà errore invece di creare un tavolo.
- **I codici tavolo** (4 caratteri, 2²⁰ combinazioni) vengono da un generatore
  sicuro, ma sono corti: a partita iniziata chi indovina un codice si siede su un
  bot e ne vede la mano. Per un gioco fra amici basta; per altro, allungali.
- **Pubblico per scelta:** le credenziali TURN statiche (finiscono nella pagina e
  nell'app: usa `TURN_CREDENTIALS_URL` se vuoi credenziali a scadenza) e la chiave
  di debug dell'APK (vedi [App Android](#app-android)).
- **Non protetto:** l'host peer-to-peer conosce le carte di tutti, e ogni
  giocatore vede l'IP degli altri.

Le azioni di GitHub sono bloccate a un commit preciso e Dependabot le tiene
aggiornate; ogni job ha solo i permessi che usa.

---

## Com'è fatto

```
trans/              motore puro in Python, senza rete e senza UI
  cards.py          mazzo, valori, chi vince la presa
  rules.py          calendario dei round e punteggio
  engine.py         macchina a stati della partita
  bots.py           i tre livelli di bot (il quarto, l'asso, è solo in site/js)
  simulate.py       auto-partite per tarare i bot
server/             FastAPI: pagina + WebSocket
  room.py           tavoli, lobby, riconnessioni, turni dei bot
  main.py           endpoint HTTP e WebSocket
web/                client, HTML/CSS/JS senza build step
  app.js            tutta la UI, su un trasporto astratto
  i18n.js           italiano e inglese
  feel.js           suoni (WebAudio) e vibrazione
  volti.js          i personaggi disegnati: un volto per ogni bot, sei per le persone
  scena.js          gli ambienti: chi siede dove, che faccia fa, i disegni di home, tavolo e fine round
site/               versione senza server, per GitHub Pages e per l'app
  js/engine.js      porto in JS di trans/, più le carte speciali
  js/bots.js        porto in JS dei bot
  js/room.js        il tavolo, dentro il browser dell'host (o nella pagina)
  js/net-p2p.js     WebRTC fra i giocatori
  js/campaign.js    missioni, obiettivi, stelle e premi
  js/tasks.js       i compiti della campagna (carte da prendere o lasciare)
  js/aims.js        come gioca un bot che ha un compito (taratura di sfida e campagna)
  js/daily.js       sfida del giorno (e daily-worker.js, che la tara)
  js/special.js     Partita speciale: carte e modificatori
  js/stats.js       statistiche e traguardi
  js/chat.js        le frasi pronte della chat
  js/looks.js       titoli e tavoli che si vedono al tavolo
  tools/            simulazioni per tarare campagna, sfida e Partita speciale;
                    figure.py disegna re, donne e fanti
  build.py          assembla site/dist: ?v= sugli asset, Open Graph, sitemap, robots
                    (con --app: site/dist-app, per l'app Android)
  vendor/           PeerJS, copia locale per l'app
  tests/            test JS: motore contro Python, arbitro, UI, campagna, sfida…
app/                involucro Android (Capacitor): config, icone, build.sh
tests/              test Python: regole, motore, server, privacy, licenze, build e versioni
helm/               chart Kubernetes
render.yaml         blueprint Render (va in radice, lo cerca lì)
deploy/             fly.toml, docker-compose
.github/            ci, app Android, release su tag, pubblicazione su Pages
```

Quattro scelte che vale la pena conoscere:

- **Il motore non sa che esiste la rete.** `trans/` è deterministico a parità di seed,
  quindi le regole si testano senza server e i bot ci girano contro a velocità piena.
- **Chi arbitra è uno solo.** Il client non decide mai cosa è legale: manda
  l'intenzione (`bid`, `play`) e riceve uno stato già filtrato. La mano di un giocatore
  non passa mai a un altro, nemmeno nel round BUIO, dove resta coperta anche per il
  proprietario finché non ha dichiarato. L'arbitro è il server Python, oppure il
  tavolo nel browser dell'host.
- **Lo stato dei tavoli vive in memoria.** Un riavvio azzera le partite in corso: è
  voluto, tiene il deploy a un solo processo senza database.
- **Il client non sa con chi parla.** `web/app.js` scrive su un trasporto astratto:
  un WebSocket verso il server Python, un canale WebRTC verso il browser di chi ha
  aperto la stanza, o il tavolo nella pagina. I messaggi sono gli stessi, quindi la
  UI è una sola e non esiste in due copie.

### I due motori restano allineati

Le regole sono scritte due volte, in Python e in JavaScript, ed è esattamente il
tipo di duplicazione che marcisce in silenzio. Non è lasciata all'attenzione di chi
modifica.

`site/tests/make_fixtures.py` fa giocare al motore Python otto partite intere (da 2
a 7 giocatori, entrambe le durate) e registra tutto: le mani distribuite a ogni round,
ogni mossa, **le mosse che erano legali in quel momento** e i punti di ogni round.
`site/tests/run.mjs` rigioca quelle partite in JavaScript e pretende che coincidano,
turno per turno: oltre seimila confronti.

In CI il file delle partite registrate viene rigenerato e confrontato con quello nel
repo: se qualcuno cambia una regola in `trans/` senza riportarla in `site/js/`, la
build fallisce con la differenza in mano. Le carte speciali e i modificatori
esistono solo in JS: le partite classiche restano identiche al motore Python.

I bot invece non si confrontano mossa per mossa, perché usano generatori casuali
diversi. Su duecento partite per parte danno però le stesse classifiche e le stesse
percentuali di dichiarazioni centrate a un punto di distanza.

### Test

```bash
pip install -r requirements-dev.txt
python -m pytest
```

Coprono le regole (chi vince una presa, i punteggi, il calendario dei round),
il motore (turni, obbligo di seme, mosse illegali, partite complete da 2 a 7 giocatori),
il server via WebSocket (lobby, permessi dell'host, privatezza delle mani,
riconnessione, una partita intera contro i bot), la privacy, le licenze e la build
del sito e dell'app.

Il lato JavaScript ha i suoi:

```bash
python site/tests/make_fixtures.py   # registra le partite dal motore Python
node site/tests/run.mjs              # il motore JS deve dare gli stessi risultati
node site/tests/table.mjs            # arbitro P2P: permessi, mani private, partita intera
node site/tests/limits.mjs           # limiti dell'host, tetto alla decompressione
node site/tests/params.mjs           # parametri di prova solo in locale
node site/tests/host.mjs             # l'host con un finto PeerJS: flood, furto del posto, versione
node site/tests/i18n.mjs             # lingue: dizionario completo, ogni frase tradotta
node site/tests/app.mjs              # web/app.js su un finto DOM, contro il tavolo vero
node site/tests/campaign.mjs         # campagna: dati, obiettivi, premi, ogni missione fino in fondo
node site/tests/specials.mjs         # Partita speciale: carte, modificatori, bot che la giocano
node site/tests/daily.mjs            # sfida del giorno: uguale per tutti, tarata, distintivi
node site/tests/feel.mjs             # suoni e vibrazione, muti in ufficio e a interruttore spento
node site/tests/scena.mjs            # gli ambienti: volti, posti, umori, disegni, stile
node site/tests/stats.mjs            # statistiche e traguardi, ogni partita contata una volta
node site/tests/asso.mjs             # il quarto livello dei bot: legale, non sbircia, batte gli esperti
node site/tests/resume.mjs           # la partita salvata: fermata a meta' e ripresa, finisce uguale
python site/tests/make_messages.py   # se cambi una frase nel codice: rigenera messages.json
```

---

## Rilasci

Il rilascio parte da un tag, `vX.Y.Z` o `vX.Y.Z-rcN`:

```bash
git tag -a v1.1.0 -m "1.1.0"
git push origin v1.1.0
```

Da lì [`release.yml`](.github/workflows/release.yml) controlla il tag e manda avanti
**tre job in parallelo**:

| Job | Cosa fa |
|---|---|
| `image` | build multi-arch (`amd64` + `arm64`) del server Python e push su `ghcr.io/dantonioluigi/dichiaro-card-game`, taggata `1.1.0`, `1.1` e `latest` |
| `chart` | riscrive `version` e `appVersion` del chart col numero del tag, fa lint, impacchetta e pubblica su `oci://ghcr.io/dantonioluigi/charts` |
| `apk` | l'app Android (lo stesso workflow `android.yml` dei push): APK e AAB, firmati se ci sono i segreti |

Quando hanno finito, un ultimo job crea la GitHub Release con le note generate dai
commit, l'APK, l'AAB e il `.tgz` del chart. Un tag `-rcN` produce una pre-release e
non muove `latest`.

Su ogni push e ogni PR gira invece [`ci.yml`](.github/workflows/ci.yml): i test
Python su 3.10 e 3.12 con qualche partita fra bot, il lint del chart, e tutti i test
JavaScript con le due build del sito. [`android.yml`](.github/workflows/android.yml)
costruisce l'app e ne controlla le licenze, [`pages.yml`](.github/workflows/pages.yml)
pubblica il sito.

---

## Su Kubernetes

```bash
helm install trans oci://ghcr.io/dantonioluigi/charts/trans-card-game --version 1.0.0
```

Oppure dal repo, senza registry:

```bash
helm install trans ./helm/trans-card-game \
  --set ingress.enabled=true \
  --set ingress.hosts[0].host=trans.casa.it
```

Le voci di [`values.yaml`](helm/trans-card-game/values.yaml) che contano davvero:

| Valore | Default | Nota |
|---|---|---|
| `replicaCount` | `1` | **lascialo a 1.** I tavoli stanno nella memoria del processo: con due repliche due giocatori che digitano lo stesso codice finiscono su pod diversi e non si vedono. Il chart te lo dice anche a installazione fatta. |
| `ingress.annotations` | timeout a 3600s | i WebSocket restano aperti per tutta la partita; con i timeout di default l'ingress taglia la connessione a metà mano |
| `image.tag` | `""` | vuoto significa "usa `appVersion` del chart", cioè la versione rilasciata |
| `resources` | 50m / 96Mi | il processo è piccolo; il picco è quando i bot simulano le mani per dichiarare |

Il Deployment usa strategia `Recreate` e non `RollingUpdate`, per lo stesso
motivo: due pod attivi insieme sarebbero due partite diverse. Un aggiornamento
interrompe le partite in corso: è il prezzo di non avere un database.

---

## Licenza

MIT, vedi [LICENSE](LICENSE).

I componenti di terze parti (PeerJS nel sito; Capacitor, i suoi plugin, Apache
Cordova, AndroidX, Kotlin e le librerie Google nell'app) e le loro licenze sono in
[`site/licenze.html`](site/licenze.html), che viaggia con il sito e con l'app ed è
linkata dalla home accanto a *Privacy*. `tests/test_build.py` controlla che ci siano
tutte le dipendenze di `app/package.json`; in CI `app/check_licenses.py` guarda dentro
l'APK e fallisce se Gradle ha portato una libreria che la pagina non nomina.
