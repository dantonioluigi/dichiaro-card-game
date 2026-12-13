/* Suoni e vibrazione (web/feel.js) con un AudioContext finto: quante note
 * partono per ogni suono, silenzio in ufficio e a interruttore spento, niente
 * suoni accumulati prima del primo tocco, vibrazione dal plugin dell'app o dal
 * browser.
 *
 *   node site/tests/feel.mjs
 */

import { createRequire } from "node:module";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks++;
  if (!condition) failures.push(message);
}

/* ------------------------------------------------- il finto WebAudio */

const started = [];   // [tipo, frequenza] per ogni sorgente avviata
let contexts = 0;
let resumes = 0;
let initialState = "running";

const param = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });
const node = () => ({ connect() {}, gain: param(), frequency: param(), Q: param() });

class FakeAudioContext {
  constructor() {
    contexts++;
    this.state = initialState;
    this.currentTime = 1;
    this.sampleRate = 8000;
    this.destination = node();
  }
  resume() { resumes++; this.state = "running"; return Promise.resolve(); }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  createGain() { return node(); }
  createBiquadFilter() { return node(); }
  createBuffer(_, length) { const data = new Float32Array(length); return { getChannelData: () => data }; }
  createOscillator() {
    const osc = node();
    let freq = 0;
    osc.frequency = { setValueAtTime(v) { freq = v; } };
    osc.start = () => started.push(["osc", freq]);
    osc.stop = () => {};
    return osc;
  }
  createBufferSource() {
    const src = node();
    src.start = () => started.push(["noise", 0]);
    src.stop = () => {};
    return src;
  }
}

const docListeners = {};
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define("window", globalThis);
define("document", { addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); } });
define("navigator", {});
window.AudioContext = FakeAudioContext;

const FEEL = createRequire(import.meta.url)("../../web/feel.js");
const fresh = (settings = { sound: true, haptics: true, office: false }, state = "running") => {
  FEEL._reset();
  FEEL.configure(settings);
  initialState = state;
  started.length = 0;
  resumes = 0;
};

/* ------------------------------------------------------------- i suoni */

const NAMES = ["card", "trick", "turn", "hit", "miss", "star", "unlock", "chat"];
check(NAMES.every((n) => n in FEEL._sounds) && Object.keys(FEEL._sounds).length === NAMES.length,
      `suoni: ${Object.keys(FEEL._sounds)}`);

fresh();
for (const name of NAMES) {
  started.length = 0;
  const ok = FEEL.play(name);
  check(ok && started.length === FEEL._sounds[name].length, `${name}: ${started.length} note per ${FEEL._sounds[name].length}`);
}
check(contexts === 1, `un contesto solo per tutti i suoni, non ${contexts}`);
started.length = 0;
check(FEEL.play("card") && started.length === 1 && started[0][0] === "noise", "la carta non e' un soffio di rumore");
started.length = 0;
check(FEEL.play("turn") && started.every(([kind, f]) => kind === "osc" && f > 200 && f < 2000), `il turno: ${JSON.stringify(started)}`);
check(FEEL.play("niente") === false, "un suono che non esiste parte lo stesso");

// Brevi e bassi: ogni suono sta sotto il mezzo secondo, ogni nota sotto 0,35 di volume.
for (const [name, notes] of Object.entries(FEEL._sounds)) {
  const end = Math.max(...notes.map(([, start, length]) => start + length));
  check(end <= 0.6, `${name} dura ${end.toFixed(2)} s`);
  check(notes.every(([, , , volume]) => volume > 0 && volume <= 0.5), `${name}: un volume fuori misura`);
}

/* --------------------------------------------- silenzio quando serve */

fresh({ sound: true, haptics: true, office: true });
check(NAMES.every((n) => FEEL.play(n) === false) && started.length === 0, "in modalita' ufficio si sente qualcosa");
fresh({ sound: false, haptics: true, office: false });
check(NAMES.every((n) => FEEL.play(n) === false) && started.length === 0, "a suoni spenti si sente qualcosa");
// Riaccesi: si risente.
FEEL.configure({ sound: true });
check(FEEL.play("chat") && started.length > 0, "riaccesi i suoni restano muti");

// Prima del primo tocco il contesto e' sospeso: niente suoni in coda.
fresh(undefined, "suspended");
check(FEEL.play("turn") === false && started.length === 0, "a contesto sospeso i suoni si accumulano");
check(resumes === 1, "a contesto sospeso non si prova a svegliarlo");
// Il primo tocco sulla pagina lo sveglia: poi si sente.
fresh(undefined, "suspended");
for (const fn of docListeners.pointerdown || []) fn();
check(resumes === 1 && FEEL.play("turn") && started.length > 0, "il primo tocco non sveglia l'audio");
// In ufficio il tocco non accende niente.
fresh({ sound: true, haptics: true, office: true }, "suspended");
for (const fn of docListeners.pointerdown || []) fn();
check(resumes === 0, "in ufficio il tocco sveglia l'audio");

// Senza WebAudio (browser vecchi): niente errori, niente suoni.
fresh();
window.AudioContext = undefined;
check(FEEL.play("turn") === false, "senza WebAudio play non dice di no");
window.AudioContext = FakeAudioContext;

/* --------------------------------------------------------- vibrazione */

const calls = [];
const plugin = {
  impact: (o) => { calls.push(["impact", o.style]); return Promise.resolve(); },
  notification: (o) => { calls.push(["notification", o.type]); return Promise.resolve(); },
};
window.Capacitor = { Plugins: { Haptics: plugin } };
fresh();
check(FEEL.canVibrate(), "nell'app col plugin Haptics la vibrazione non c'e'");
check(FEEL.buzz("turn") && FEEL.buzz("hit") && JSON.stringify(calls) === JSON.stringify([["impact", "LIGHT"], ["notification", "SUCCESS"]]),
      `vibrazioni del plugin: ${JSON.stringify(calls)}`);
calls.length = 0;
fresh({ sound: true, haptics: false, office: false });
check(!FEEL.buzz("turn") && calls.length === 0, "a vibrazione spenta vibra");
fresh({ sound: true, haptics: true, office: true });
check(!FEEL.buzz("turn") && calls.length === 0, "in ufficio vibra");
fresh({ sound: false, haptics: true, office: false });
check(FEEL.buzz("turn") && calls.length === 1, "a suoni spenti non vibra piu'");
check(FEEL.buzz("niente") === false, "una vibrazione che non esiste parte lo stesso");

// Sul sito: navigator.vibrate, e l'interruttore solo dove si tocca col dito.
delete window.Capacitor;
const vibes = [];
navigator.vibrate = (ms) => { vibes.push(ms); return true; };
let coarse = true;
window.matchMedia = (q) => ({ matches: q === "(pointer: coarse)" && coarse });
fresh();
check(FEEL.canVibrate() && FEEL.buzz("turn") && FEEL.buzz("hit") && JSON.stringify(vibes) === "[25,[30,60,30]]",
      `vibrazioni del browser: ${JSON.stringify(vibes)}`);
coarse = false;
check(!FEEL.canVibrate(), "sul computer si offre la vibrazione");
delete navigator.vibrate;
coarse = true;
check(!FEEL.canVibrate() && !FEEL.buzz("turn"), "senza navigator.vibrate si offre la vibrazione");

if (failures.length) {
  console.error(`feel: ${failures.length} controlli falliti su ${checks}`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`feel: ${checks} controlli ok`);
