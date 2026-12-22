/* Il foglio di stile non deve far lavorare il browser a vuoto: un'animazione che non finisce
 * mai puo' cambiare solo opacity e transform, che la scheda grafica fa da sola. Animare
 * box-shadow o simili (come facevano la pulsazione del panno, del posto e della medaglia)
 * obbliga a ridisegnare lo schermo a ogni fotogramma finche' la pagina e' aperta: con il
 * panno di 950x390 px si misurarono due core di CPU a tavolo fermo e lo scatto che si vede.
 *
 *   node site/tests/css.mjs
 */

import { readFileSync } from "node:fs";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}

const css = readFileSync(new URL("../../web/style.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Il testo fra le graffe che si aprono a `from` (che e' l'indice della graffa aperta). */
function body(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(from + 1, i);
  }
  throw new Error("graffe non chiuse");
}

/* Le proprieta' di ogni @keyframes, per nome. */
const keyframes = new Map();
for (const match of css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
  const inner = body(css, match.index + match[0].length - 1);
  const props = new Set([...inner.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]));
  keyframes.set(match[1], props);
}

/* Le animazioni che non finiscono: la dichiarazione `animation` con `infinite`. */
const endless = new Map(); // nome -> prima dichiarazione
for (const match of css.matchAll(/(?:^|[;{\s])animation\s*:\s*([^;}]*)/g)) {
  const value = match[1];
  if (!/\binfinite\b/.test(value)) continue;
  for (const name of keyframes.keys()) {
    if (new RegExp(`(^|[\\s,])${name}(?=[\\s,]|$)`).test(value)) endless.set(name, value.trim());
  }
}

const FROM_THE_GPU = new Set(["opacity", "transform", "translate", "rotate", "scale"]);
for (const [name, value] of endless) {
  const heavy = [...keyframes.get(name)].filter((prop) => !FROM_THE_GPU.has(prop));
  check(heavy.length === 0, `l'animazione infinita «${name}» (${value}) cambia ${heavy.join(", ")}: ridisegna lo schermo a ogni fotogramma`);
}

/* Che il controllo non giri a vuoto: le pulsazioni ci sono, e sono quelle di opacita'. */
for (const name of ["glow", "feltGlow", "foil-glint", "spin"]) {
  check(endless.has(name), `l'animazione infinita «${name}» non si trova: il controllo non guarda piu' le pulsazioni`);
}
check(endless.size >= 4, `trovate solo ${endless.size} animazioni infinite`);
check(keyframes.size >= 10, `trovati solo ${keyframes.size} @keyframes`);

/* Il bagliore del tavolo sta fuori dal panno (che ritaglia quello che sporge), nel suo involucro. */
const html = readFileSync(new URL("../../web/index.html", import.meta.url), "utf8");
check(/<div class="felt-wrap">\s*<div class="felt">[\s\S]*?<\/div>\s*<!--[\s\S]*?-->\s*<div class="felt-glow" aria-hidden="true"><\/div>\s*<\/div>/.test(html),
  "il bagliore del tavolo non e' piu' il fratello del panno, dentro .felt-wrap");

/* I mazzi di carte vestono le carte sotto la radice (quello che hai scelto) e, con lo stesso aspetto,
 * le tre carte di prova di .deck-fan (l'anteprima di un mazzo, anche non tuo). Due cose devono restare vere:
 *  - ogni regola sulla radice ha il suo gemello su .deck-fan, se no un mazzo si vedrebbe diverso
 *    nell'anteprima da come sta in partita;
 *  - la radice non veste le carte di .deck-fan (:not(.deck-fan) >), se no l'anteprima di un mazzo
 *    avrebbe l'aspetto di quello che indossi; e il lampo dell'oro resta alle sole carte vere. */
const ROOT_DECK = /^:root\[data-cards="(\w+)"\]:not\(\[data-mode="office"\]\) /;
const GUARD = ":not(.deck-fan) > ";
let twins = 0;
let glints = 0;
const decksWithTwin = new Set();
let switchedOff = 0;
for (const match of css.matchAll(/([^{}]+)\{/g)) {
  const selectors = match[1].split(",").map((sel) => sel.trim());
  // Solo le regole che vestono le carte: i campioni astratti dei premi (.prize-art[data-cards]) sono un'altra cosa.
  if (!selectors.some((sel) => sel.startsWith(":root[data-cards=") || sel.startsWith(".deck-fan[data-cards="))) continue;
  const declarations = body(css, match.index + match[0].length - 1).replace(/\s+/g, " ").trim();
  const fans = selectors.filter((sel) => sel.startsWith(".deck-fan[data-cards="));
  const roots = selectors.filter((sel) => sel.startsWith(":root[data-cards="));
  check(roots.length + fans.length === selectors.length, `una regola dei mazzi con un selettore che non e' ne' della radice ne' di .deck-fan: ${match[1].trim()}`);
  for (const sel of roots) {
    const head = sel.match(ROOT_DECK);
    // Con «meno animazioni» il lampo si spegne: quella regola non veste niente, spegne soltanto.
    if (!head && declarations === "animation: none; display: none;") {
      switchedOff++;
      continue;
    }
    check(!!head, `regola dei mazzi senza l'esclusione della modalita' ufficio: ${sel}`);
    if (!head) continue;
    const rest = sel.slice(head[0].length);
    check(rest.startsWith(GUARD), `la regola veste anche le carte di prova (manca :not(.deck-fan) >): ${sel}`);
    const tail = rest.slice(GUARD.length);
    if (tail.endsWith("::after")) {
      glints++;
      check(fans.length === 0, `il lampo dell'oro vale anche per le carte di prova: ${sel}`);
      continue;
    }
    const twin = `.deck-fan[data-cards="${head[1]}"] > ${tail}`;
    check(fans.includes(twin), `la regola non ha il gemello per le carte di prova (${twin}): ${sel}`);
    twins++;
    decksWithTwin.add(head[1]);
  }
  for (const sel of fans) {
    const m = sel.match(/^\.deck-fan\[data-cards="(\w+)"\] > (.*)$/);
    check(!!m && roots.includes(`:root[data-cards="${m[1]}"]:not([data-mode="office"]) ${GUARD}${m[2]}`), `gemello senza la regola della radice: ${sel}`);
  }
}
check(switchedOff === 1, `regole che spengono il lampo con "meno animazioni": ${switchedOff} (attesa 1)`);
check(twins >= 11 && glints === 3, `regole dei mazzi trovate: ${twins} con gemello, ${glints} lampi (attese 11 e 3): il controllo non guarda piu' i mazzi`);
check([...decksWithTwin].sort().join() === "antiche,figure,oro,quattro", `mazzi con le carte di prova: ${[...decksWithTwin].sort().join()}`);
check(/\[data-mode="office"\]\s+\.deck-fan\s*\{[^}]*display\s*:\s*none/.test(css), "in modalita' ufficio le carte di prova non sono nascoste");
/* Il tratteggio del mazzo guardato e l'anello di focus sono due outline: se il tratteggio vince sempre,
 * chi naviga da tastiera non vede dove si trova. */
check(/#styleCards \.ghost\.peek:not\(:focus-visible\)\s*\{[^}]*outline\s*:\s*2px dashed/.test(css),
  "il tratteggio del mazzo guardato copre l'anello di focus da tastiera (manca :not(:focus-visible))");

/* Sui telefoni: il contatore di Campagna e Scalata va a capo invece di uscire dallo schermo, e
 * nelle targhette «bot ·» lascia il posto al numero di carte (in verticale e in orizzontale). */
const narrow = [...css.matchAll(/@media \(max-width: 560px\) \{/g)].map((m) => body(css, m.index + m[0].length - 1)).join("\n");
check(/\.campaign \.camp-head\s*\{[^}]*flex-wrap\s*:\s*wrap/.test(narrow) && /\.campaign \.camp-head h2\s*\{[^}]*white-space\s*:\s*nowrap/.test(narrow),
  "in verticale il contatore della Campagna puo' uscire dallo schermo");
const phones = [...css.matchAll(/@media [^{]+\{/g)].filter((m) => /\.player-seat \.bot-word\s*\{\s*display\s*:\s*none/.test(body(css, m.index + m[0].length - 1)));
check(phones.length === 2, `misure in cui «bot ·» si nasconde: ${phones.length} (attese 2)`);

if (failures.length) {
  console.error(`css: ${failures.length} controlli falliti su ${checks}`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`css: ${checks} controlli ok (${endless.size} animazioni infinite, ${keyframes.size} @keyframes, ${twins} regole dei mazzi con gemello)`);
