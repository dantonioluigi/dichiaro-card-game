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

if (failures.length) {
  console.error(`css: ${failures.length} controlli falliti su ${checks}`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`css: ${checks} controlli ok (${endless.size} animazioni infinite, ${keyframes.size} @keyframes)`);
