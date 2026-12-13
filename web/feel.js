/* Dichiaro — suoni e vibrazione. Nessuna dipendenza e nessun file audio.
 *
 * Ogni suono e' sintetizzato con WebAudio: poche note brevi e basse, quindi
 * niente licenze e niente byte da scaricare. La vibrazione passa dal plugin
 * Haptics di Capacitor nell'app e da navigator.vibrate sul sito, dove c'e'.
 *
 *   FEEL.configure({ sound, haptics, office })   gli interruttori e la modalita' ufficio
 *   FEEL.play("card")                            un suono (vedi SOUNDS)
 *   FEEL.buzz("turn")                            una vibrazione (vedi BUZZ)
 *   FEEL.canVibrate()                            se ha senso offrire l'interruttore
 *
 * In modalita' ufficio e' tutto muto, sempre. site/tests/feel.mjs lo prova con
 * un AudioContext finto.
 */
(function () {
  "use strict";

  /* ------------------------------------------------------------------ suoni
   * Ogni suono e' una lista di note: [frequenza Hz, inizio s, durata s, volume
   * da 0 a 1, forma d'onda]. Con frequenza 0 la nota e' un soffio di rumore
   * filtrato: la carta che tocca il panno. I volumi restano bassi: il gioco
   * si fa anche coi tasti del volume alti per un video. */
  const SOUNDS = {
    // La carta sul panno: un soffio corto.
    card: [[0, 0, 0.07, 0.5]],
    // La presa e' tua: due note che salgono.
    trick: [[523.25, 0, 0.09, 0.32, "triangle"], [783.99, 0.07, 0.14, 0.28, "triangle"]],
    // Tocca a te: un rintocco solo, morbido.
    turn: [[659.25, 0, 0.22, 0.3, "sine"], [1318.5, 0, 0.12, 0.06, "sine"]],
    // Dichiarazione centrata: tre note di un accordo maggiore.
    hit: [[523.25, 0, 0.12, 0.28, "triangle"], [659.25, 0.09, 0.12, 0.28, "triangle"], [783.99, 0.18, 0.24, 0.3, "triangle"]],
    // Mancata: due note che scendono, piano.
    miss: [[392, 0, 0.14, 0.2, "sine"], [311.13, 0.12, 0.24, 0.2, "sine"]],
    // Una stella che si accende: un tintinnio alto.
    star: [[1046.5, 0, 0.16, 0.2, "sine"], [1567.98, 0.03, 0.2, 0.1, "sine"]],
    // Premio o traguardo sbloccato: un arpeggio che sale.
    unlock: [[523.25, 0, 0.1, 0.24, "triangle"], [659.25, 0.08, 0.1, 0.24, "triangle"],
      [783.99, 0.16, 0.1, 0.24, "triangle"], [1046.5, 0.24, 0.32, 0.26, "triangle"]],
    // Una frase in chat: un tocco leggero.
    chat: [[880, 0, 0.07, 0.16, "sine"], [1174.66, 0.05, 0.09, 0.12, "sine"]],
  };

  // Vibrazioni: nell'app uno stile del plugin, sul sito i millisecondi.
  const BUZZ = {
    turn: { impact: "LIGHT", ms: 25 },
    hit: { notification: "SUCCESS", ms: [30, 60, 30] },
  };

  const MASTER = 0.6;  // tetto di tutto: insieme ai volumi qui sopra, sempre discreto

  const settings = { sound: true, haptics: true, office: false };
  let context = null;
  let noise = null;

  function AudioCtor() {
    return typeof window === "object" && (window.AudioContext || window.webkitAudioContext) || null;
  }

  /* Il contesto nasce al primo tocco: i browser lo tengono sospeso finche'
   * chi gioca non ha toccato la pagina, e un contesto creato prima resta muto. */
  function ensureContext() {
    if (context) return context;
    const Ctor = AudioCtor();
    if (!Ctor) return null;
    try {
      context = new Ctor();
    } catch {
      return null;
    }
    return context;
  }

  function wake() {
    if (!settings.sound || settings.office) return;
    const ctx = ensureContext();
    if (ctx && ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
  }

  /** Un secondo di rumore bianco, fatto una volta e riusato da ogni carta. */
  function noiseBuffer(ctx) {
    if (noise) return noise;
    const length = Math.floor(ctx.sampleRate * 0.25);
    noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return noise;
  }

  function note(ctx, out, [freq, start, length, volume, wave], at) {
    const gain = ctx.createGain();
    const t0 = at + start;
    // Attacco rapido e coda esponenziale: niente "clic" all'inizio e alla fine.
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(volume, 0.0002), t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    gain.connect(out);
    let source;
    if (freq) {
      source = ctx.createOscillator();
      source.type = wave || "sine";
      source.frequency.setValueAtTime(freq, t0);
      source.connect(gain);
    } else {
      source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(2200, t0);
      filter.Q.setValueAtTime(0.9, t0);
      source.connect(filter);
      filter.connect(gain);
    }
    source.start(t0);
    source.stop(t0 + length + 0.02);
  }

  /** Suona `name`. Ritorna true se e' partito qualcosa (per i test). */
  function play(name) {
    const notes = SOUNDS[name];
    if (!notes || !settings.sound || settings.office) return false;
    const ctx = ensureContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      // Prima del primo tocco non si sente niente: meglio saltarlo che
      // accumulare suoni che partirebbero tutti insieme dopo.
      if (ctx.resume) ctx.resume().catch(() => {});
      return false;
    }
    try {
      const out = ctx.createGain();
      out.gain.setValueAtTime(MASTER, ctx.currentTime);
      out.connect(ctx.destination);
      const at = ctx.currentTime + 0.01;
      for (const n of notes) note(ctx, out, n, at);
      return true;
    } catch {
      return false;
    }
  }

  function hapticsPlugin() {
    const cap = typeof window === "object" && window.Capacitor;
    return (cap && cap.Plugins && cap.Plugins.Haptics) || null;
  }

  function canVibrate() {
    if (hapticsPlugin()) return true;
    if (typeof navigator !== "object" || typeof navigator.vibrate !== "function") return false;
    // Sul computer navigator.vibrate c'e' ma non fa niente: si offre solo col dito.
    return typeof window === "object" && !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  }

  /** Vibra per `name`. Ritorna true se ha chiesto una vibrazione (per i test). */
  function buzz(name) {
    const kind = BUZZ[name];
    if (!kind || !settings.haptics || settings.office) return false;
    const plugin = hapticsPlugin();
    try {
      if (plugin) {
        const done = kind.notification ? plugin.notification({ type: kind.notification }) : plugin.impact({ style: kind.impact });
        if (done && done.catch) done.catch(() => {});
        return true;
      }
      if (typeof navigator === "object" && typeof navigator.vibrate === "function") return navigator.vibrate(kind.ms) !== false;
    } catch {
      /* niente vibrazione: non e' un errore del gioco */
    }
    return false;
  }

  function configure(next) {
    for (const key of Object.keys(settings)) {
      if (key in next) settings[key] = !!next[key];
    }
    if ((settings.office || !settings.sound) && context && context.state === "running" && context.suspend) {
      context.suspend().catch(() => {});
    }
  }

  // Il primo tocco o tasto sveglia l'audio, in tempo per il primo suono.
  if (typeof document === "object" && document.addEventListener) {
    for (const type of ["pointerdown", "keydown", "touchstart"]) {
      document.addEventListener(type, wake, { capture: true, passive: true });
    }
  }

  const api = {
    play, buzz, configure, canVibrate,
    settings: () => ({ ...settings }),
    // Per i test.
    _sounds: SOUNDS,
    _buzz: BUZZ,
    _reset: () => { context = null; noise = null; },
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else window.FEEL = api;
})();
