/* Dichiaro — la scena: il posto dove si gioca, chi siede dove e che faccia fa. La stessa scena fa da
 * sfondo alla home e alla fine del round. Nessuna dipendenza oltre ai volti (volti.js).
 *
 * Un «ambiente» e' il disegno intorno al tavolo: «estate» (una terrazza sul mare, il tavolo di
 * maiolica) e «circolo» (la sala, il panno sotto la lampada). Si sceglie in Personalizza e vale
 * solo su questo dispositivo. Colori e caratteri stanno in style.css, sotto [data-scena].
 *
 * Le misure sono in unita' di un palco largo 915 e alto 412 (un telefono in orizzontale): lo stile
 * le moltiplica per --u, cosi' la scena e' la stessa a ogni grandezza. Le x di posti e carte si
 * contano dal centro. Chi guarda in verticale ha un palco stretto (520) con i suoi posti (tx, ty...).
 *
 * Qui dentro solo calcoli e disegni: niente pagina, quindi si prova da node (site/tests/scena.mjs).
 */
(function () {
  "use strict";

  const VOLTI = typeof module === "object" && module.exports ? require("./volti.js") : window.VOLTI;

  const AMBIENTI = ["estate", "circolo"]; // il primo e' quello di partenza
  const W = 915, H = 412, CX = 457.5;

  /* ---------------------------------------------------------- chi siede dove -- */

  /** Il bordo del tavolo a una certa distanza dal centro: e' un'ellisse. */
  const bordo = (dx) => 400 - 288 * Math.sqrt(1 - (dx / 600) ** 2);

  // Per numero di avversari, da sinistra a destra: [distanza dal centro, larghezza del busto,
  // targhetta su due righe]. Prima il palco largo, poi quello stretto.
  const LARGO = {
    1: [[0, 108]],
    2: [[-207, 130], [207, 130]],
    3: [[-334, 130], [0, 108], [334, 130]],
    4: [[-381, 128], [-193, 118], [193, 118], [381, 128]],
    5: [[-397, 114, 1], [-225, 110], [0, 102], [225, 110], [397, 114, 1]],
    6: [[-399, 108, 1], [-261, 104, 1], [-114, 104], [114, 104], [261, 104, 1], [399, 108, 1]],
  };
  const STRETTO = {
    1: [[0, 114]],
    2: [[-114, 130], [114, 130]],
    3: [[-172, 124], [0, 118], [172, 124]],
    4: [[-197, 112, 1], [-66, 112, 1], [66, 112, 1], [197, 112, 1]],
    5: [[-207, 98, 1], [-104, 98, 1], [0, 98, 1], [104, 98, 1], [207, 98, 1]],
    6: [[-215, 86, 1], [-129, 86, 1], [-43, 86, 1], [43, 86, 1], [129, 86, 1], [215, 86, 1]],
  };

  const tondo = (n) => Math.round(n * 10) / 10;

  /** I posti degli avversari, dal primo alla tua sinistra all'ultimo alla tua destra.
   *  x, y: il centro del busto e il suo bordo in basso, un po' sotto il bordo del tavolo che lo
   *  copre; t: dove comincia la targhetta; larga: quanto posto ha (lo stile le da' un massimo). */
  function posti(n) {
    const lista = (tavola, meta) => {
      const righe = tavola[Math.min(6, Math.max(1, n))];
      return righe.map(([x, w, due], i) => {
        const y = bordo(x);
        // Lo spazio della targhetta: fin quasi al vicino, e mai oltre il bordo dello schermo.
        const vicino = Math.min(...righe.map(([z], k) => (k === i ? Infinity : Math.abs(z - x))), 2 * (meta - Math.abs(x)));
        return { x, y: tondo(y + 11), t: tondo(y - 3), w, due: !!due, larga: tondo(Math.max(104, vicino - 6)) };
      });
    };
    const largo = lista(LARGO, W / 2), stretto = lista(STRETTO, 260);
    // In verticale, in cinque o sei, le targhette stanno su due file: una si' e una no scende sotto le vicine.
    if (stretto.length > 4) {
      stretto.forEach((posto, i) => {
        if (!(i % 2)) return;
        posto.sotto = true;
        posto.t = Math.max(posto.t, 50 + Math.max(...[i - 1, i + 1].filter((k) => k < stretto.length).map((k) => stretto[k].t)));
      });
    }
    return { largo, stretto };
  }

  /** Dove cadono le carte di una presa: una per posto, tu nel mezzo (l'indice e' il posto: 0 sei
   *  tu, poi gli avversari da sinistra). x dal centro, y dalla riga delle carte, r in gradi. */
  function presa(n) {
    const passo = n >= 6 ? 71 : n === 5 ? 76 : 79;
    const curva = n >= 6 ? .274 : .243; // quanto scendono quelle ai lati, sotto le targhette
    const mio = Math.floor(n / 2); // quante carte stanno alla mia sinistra
    const carte = Array.from({ length: n + 1 }, (_, i) => {
      const x = (i - n / 2) * passo;
      return { x: tondo(x), y: tondo(Math.max(0, Math.abs(x) - 78) * curva - 10), r: tondo(x * .058) };
    });
    const [mia] = carte.splice(mio, 1);
    // La tua e' un poco piu' vicina a te, e dritta.
    return [{ x: mia.x, y: 11, r: 0 }, ...carte];
  }
  const scalaPresa = (n) => (n >= 6 ? .66 : n === 5 ? .7 : .76);

  /* ------------------------------------------------------ home e fine round -- */

  /** Chi aspetta al tavolo della home: a sinistra, perche' a destra ci sono titolo e pulsanti; in
   *  verticale in fila. x, y e w come in posti(); carte: quante ne ha in mano. */
  const casa = () => [
    ["ragioniere", "calm", 5, -367.5, 308, 158], ["sfinge", "calm", 4, -231.5, 282, 168],
    ["pina", "happy", 5, -91.5, 254, 154], ["professoressa", "happy", 4, 44.5, 250, 160],
  ].map(([volto, umore, carte, x, y, w], i) => {
    const xx = [-192, -64, 64, 192][i];
    return { volto, umore, carte, x, y, w, xx, yy: tondo(bordo(xx) + 24), ww: 148 };
  });

  // La fine del round: tu grande a sinistra, gli altri dietro al tavolo a destra. In cinque o sei il
  // tavolo sale un po' e si sposta di lato, se no le targhette di destra finiscono sotto i pulsanti.
  const FINALE = {
    1: [[240, 130]],
    2: [[20, 128], [244, 124]],
    3: [[-52, 122], [134, 122], [318, 122]],
    4: [[-85.5, 114], [50.5, 114], [192.5, 114], [334.5, 114]],
    5: [[-120, 100], [0, 100], [120, 100], [240, 100], [360, 100]],
    6: [[-132, 90], [-31, 90], [70, 90], [171, 90], [272, 90], [373, 90]],
  };

  /** I posti della fine del round, per `n` avversari da sinistra. giu e lato: di quanto si sposta il
   *  tavolo; per ognuno x, y e w del busto, t e larga della targhetta; parla: sopra la sua testa c'e'
   *  posto per una nuvoletta (a sinistra ci sono le scritte). In verticale i posti di sempre. */
  function finale(n) {
    const quanti = Math.min(6, Math.max(1, n)), stretti = quanti > 4;
    const giu = stretti ? 150 : 166, lato = stretti ? 60 : 0;
    const alti = posti(quanti).stretto;
    return {
      giu, lato, eroe: { x: -299.5, y: stretti ? 392 : 366, t: stretti ? 352 : 336, w: 278 },
      posti: FINALE[quanti].map(([x, w], i) => {
        const y = Math.min(bordo(x - lato) + giu, 320), v = alti[i]; // non piu' giu': sotto ci sono i pulsanti
        return { x, y: tondo(y + 10), t: tondo(y - 14), w, larga: stretti ? (quanti === 6 ? 97 : 116) : 134, xx: v.x, yy: v.y, tt: v.t, ww: v.w, ll: v.larga, sotto: !!v.sotto, parla: x >= 180 };
      }),
    };
  }

  /** I coriandoli: sparsi senza caso, cosi' ogni volta cadono bene. x in centesimi della larghezza. */
  const coriandoli = (n = 26) => Array.from({ length: n }, (_, i) => ({
    x: tondo(((i * .7549 + .07) % 1) * 100), y: (i * 61) % 250, a: (i * 47) % 360, r: -tondo(((i * .5698) % 1) * 36) / 10, tipo: i % 3,
  }));

  /* ------------------------------------------------------------- chi sono -- */

  /** Il volto di ognuno: i bot hanno il loro, le persone uno degli ospiti. Due persone con lo
   *  stesso ospite prendono il primo libero: l'ordine e' quello del tavolo, uguale per tutti. */
  function facce(players) {
    const presi = new Set();
    return players.map((p) => {
      const suo = p.is_bot ? VOLTI.diBot(p.name) : "";
      if (suo) return suo;
      let n = Number(VOLTI.ospite(p.name).slice(6));
      for (let i = 0; i < 6 && presi.has(n); i++) n = (n + 1) % 6;
      presi.add(n);
      return "ospite" + n;
    });
  }

  /** L'umore di un giocatore, da quello che al tavolo vedono tutti: niente facce che svelano una
   *  dichiarazione coperta.
   *  @param vince  ha appena preso la presa che si vede ancora sul tavolo */
  function umore(p, { fase, tipo, vince = false }) {
    const sa = typeof p.bid === "number";
    if (tipo === "misere") {
      if (vince) return "sad";
      return fase === "round_over" || fase === "game_over" ? (p.tricks ? "sad" : "happy") : "calm";
    }
    if (fase === "bidding") return "calm";
    if (!sa) return vince ? "happy" : "calm";
    if (fase === "round_over" || fase === "game_over") return p.tricks === p.bid ? "happy" : "sad";
    if (p.tricks > p.bid) return "sad";                    // ne ha prese troppe: ormai e' fatta
    if (vince) return "happy";
    if (p.bid - p.tricks > (p.cards_left || 0)) return "sad"; // non ci arriva piu'
    return "calm";
  }

  /* ------------------------------------------------------------- i segni -- */

  /** Le carte coperte che un giocatore ha in mano, a ventaglio sul petto. */
  function ventaglio(n) {
    const quante = Math.max(0, Math.min(10, Math.trunc(Number(n)) || 0));
    if (!quante) return "";
    const giro = Math.min(13, 60 / quante);
    let carte = "";
    for (let i = 0; i < quante; i++) {
      carte += `<g transform="rotate(${tondo((i - (quante - 1) / 2) * giro)} 40 52)"><rect class="dorso" x="31" y="6" width="18" height="26" rx="3"/>` +
        '<path class="righe" d="M34 17l8-8M34 23l12-12M36 28l10-10M42 29l4-4"/></g>';
    }
    return `<svg class="fan" viewBox="0 0 80 36" aria-hidden="true" focusable="false">${carte}</svg>`;
  }

  /** I gettoni sotto la targhetta: uno per presa dichiarata, pieno quando e' fatta, rosso quando
   *  e' di troppo. Con la dichiarazione coperta si vedono solo le prese fatte.
   *  @param nuovo  l'ultima presa e' di adesso: il suo gettone salta */
  function gettoni(bid, tricks, { misere = false, nuovo = false } = {}) {
    const fatte = Math.max(0, Math.min(10, Math.trunc(Number(tricks)) || 0));
    const dette = typeof bid === "number" ? Math.max(0, Math.min(10, Math.trunc(bid))) : null;
    let out = "";
    for (let i = 0; i < Math.max(fatte, dette || 0); i++) {
      const cls = i >= fatte ? "" : misere || (dette !== null && i >= dette) ? "over" : "on";
      out += `<i class="${cls}${nuovo && i === fatte - 1 ? " nuovo" : ""}"></i>`;
    }
    return `<span class="tok" aria-hidden="true">${out}</span>`;
  }

  /* -------------------------------------------------------------- i disegni -- */

  // Gli id dei gradienti hanno un prefisso: la stessa scena puo' stare due volte nella pagina
  // (al tavolo e in Personalizza), e un riferimento a un disegno nascosto non colora niente.
  const tela = (cls, dentro, riquadro = `0 0 ${W} ${H}`) =>
    `<svg class="${cls}" viewBox="${riquadro}" aria-hidden="true" focusable="false">${dentro}</svg>`;
  const tappe = (list) => list.map(([a, c, o]) => `<stop offset="${a}" stop-color="${c}"${o === undefined ? "" : ` stop-opacity="${o}"`}/>`).join("");
  const riga = (id, y1, y2, list) => `<linearGradient id="${id}" x1="0" y1="${y1}" x2="0" y2="${y2}" gradientUnits="userSpaceOnUse">${tappe(list)}</linearGradient>`;
  const luce = (id, list) => `<radialGradient id="${id}">${tappe(list)}</radialGradient>`;

  /* Il tavolo e' mezza ellisse con i fianchi che scendono dritti: sotto il centro lo schermo puo'
   * essere piu' alto del palco, e il tavolo deve arrivare in fondo. */
  const orlo = (rx, ry, cy, giu = 2400) => `M${CX - rx} ${giu}V${cy}A${rx} ${ry} 0 0 1 ${CX + rx} ${cy}V${giu}`;
  /* Lo stesso bordo in due meta' che partono dal centro in alto: un motivo a tratti viene simmetrico. */
  const meta = (rx, ry, cy) => `M${CX} ${cy - ry}A${rx} ${ry} 0 0 1 ${CX + rx} ${cy}V${cy + 420}M${CX} ${cy - ry}A${rx} ${ry} 0 0 0 ${CX - rx} ${cy}V${cy + 420}`;

  /* --- Sera d'estate --- */

  const limone = (x, y, k, r) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})"><path d="M-17 0C-15-13-6-16 2-15c8 1 15 6 19 14 3 1 5 3 4 5-2 2-5 2-7 1-5 7-12 10-19 9C-10 13-16 9-17 0z" fill="#ffd23f"/><path d="M2-15c8 1 15 6 19 14 3 1 5 3 4 5-2 2-5 2-7 1-5 7-12 10-19 9C10 8 12-6 2-15z" fill="#f0a81c"/><path d="M-10-5c2-4 6-6 10-6" fill="none" stroke="#fff3b0" stroke-width="3" stroke-linecap="round"/></g>`;
  const foglia = (x, y, k, r, c, d) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})"><path d="M0 0C10-14 32-16 48 0 32 16 10 14 0 0z" fill="${c}"/><path d="M0 0c16 3 32 3 48 0C32 16 10 14 0 0z" fill="${d}"/></g>`;
  const RAMO = '<path d="M-10 6C40 20 90 14 150-8" fill="none" stroke="#4a2f2a" stroke-width="5" stroke-linecap="round"/>' +
    [[4, 10, 1, 40], [22, 14, 1.1, 78], [48, 16, 1, 60], [70, 12, 1.1, 20], [92, 8, 1, 62], [112, 2, .9, 24], [30, 6, .9, -10], [78, 4, .8, 100]]
      .map(([x, y, k, a], i) => foglia(x, y, k, a, i % 2 ? "#2c9468" : "#1f7a55", i % 2 ? "#1c6b4a" : "#125340")).join("") +
    limone(60, 34, 1, 70) + limone(108, 26, .85, 100);
  const ramo = (lato) => tela("ramo " + lato, lato === "dx" ? `<g transform="translate(170 0) scale(-1 1)">${RAMO}</g>` : RAMO, "0 0 170 70");

  /* Le lucine: due festoni sopra il palco e altri due ai lati, per gli schermi piu' larghi. */
  const luci = (p) => {
    const giri = [[-265, 96], [96, CX], [CX, 819], [819, 1180]], punti = [];
    giri.forEach(([a, b], g) => { for (let i = g ? 1 : 0; i <= 9; i++) { const t = i / 9; punti.push([tondo(a + (b - a) * t), tondo(8 + 88 * t * (1 - t))]); } });
    const filo = giri.map(([a, b]) => `M${a} 8Q${(a + b) / 2} 52 ${b} 8`).join("");
    return `<defs>${luce(p + "lume", [[0, "#fff0b0", .85], [1, "#fff0b0", 0]])}</defs><path d="${filo}" fill="none" stroke="#1b1a3f" stroke-width="1.8"/>` +
      punti.map(([x, y], i) => `<circle cx="${x}" cy="${y + 7}" r="15" fill="url(#${p}lume)"/><path d="M${x - 2} ${y - 1}h4v5h-4z" fill="#1b1a3f"/><circle cx="${x}" cy="${y + 8}" r="4.6" fill="${["#fff0b8", "#ffd98a", "#ffc3a0"][i % 3]}"/>`).join("");
  };

  const casetta = ([x, y, w, h]) => `<path d="M${x} ${y + h}V${y}l${w / 2}-5 ${w / 2} 5v${h}z" fill="#7a4d9a"/><rect x="${x + w / 2 - 1.5}" y="${y + 4}" width="3.5" height="5" fill="#ffe08a"/>`;
  /* Il sole che tramonta, la costa col paese, i faraglioni. Cielo e mare li fa lo stile. */
  const costa = (p) => `<defs><radialGradient id="${p}alone" cx="457" cy="112" r="230" gradientUnits="userSpaceOnUse">${tappe([[0, "#fff2b0", .9], [.35, "#ffd27a", .42], [1, "#ffd27a", 0]])}</radialGradient></defs>` +
    [[60, -40, 1.3], [170, -84, 1], [262, -30, 1], [330, -120, 1.4], [420, -66, 1], [540, -104, 1.2], [604, -36, 1], [700, -78, 1.4], [786, -130, 1], [852, -48, 1.2], [235, -160, 1.2], [480, -190, 1], [650, -170, 1.1]]
      .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity=".7"/>`).join("") +
    `<circle cx="457" cy="112" r="230" fill="url(#${p}alone)"/><path d="M427 117a30 30 0 0 1 60 0z" fill="#fff4c4"/><path d="M427.500 108a29.700 29.700 0 0 1 59 0l.4 9h-60z" fill="#fff4c4"/>` +
    [[430, 119, 54], [440, 124, 34], [420, 129, 74], [446, 134, 22]].map(([x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="2.6" rx="1.3" fill="#fff0b8" opacity=".85"/>`).join("") +
    '<path d="M-420 117c44-34 96-54 156-57 62 2 110 14 156 24 40 2 74-4 108-10v43z" fill="#5a3a86"/>' +
    '<path d="M0 117V74c14-4 22-16 40-17 10-12 26-16 40-10 16-8 34-2 46 10 18 0 30 12 44 20 14 4 24 14 34 24 10 4 18 10 26 16z" fill="#5a3a86"/>' +
    '<path d="M-420 122V100c120-14 280-14 420-4 30-6 60-4 92 4 24 6 44 12 62 22z" fill="#3b2b6d"/>' +
    [[24, 66, 13, 16], [38, 60, 11, 22], [50, 68, 14, 14], [92, 56, 12, 18], [105, 62, 13, 14], [140, 76, 12, 12]].map(casetta).join("") +
    '<path d="M70 72V44c0-10 5-17 5-17s5 7 5 17v28z" fill="#33265f"/><path d="M122 72V52c0-8 4-14 4-14s4 6 4 14v20z" fill="#33265f"/>' +
    '<path d="M690 117c8-10 12-33 24-35 8 2 10 14 16 16 6-12 12-22 22-20 12 4 14 26 24 39z" fill="#5a3a86"/><path d="M714 82c8 2 10 14 16 16l-4 19h-16z" fill="#7a4d9a"/>' +
    '<path d="M800 117c20-15 50-21 80-23 16-2 26-6 35-10 60-16 130-14 190 0 70 12 140 14 230 33z" fill="#4a3179"/>';

  /* Il tavolo di maiolica: il fascione bianco a mattonelle, poi il piano dipinto. */
  const maiolica = (p) => {
    const m = meta(588, 277, 401);
    return `<defs><radialGradient id="${p}piano" cx="457" cy="205" r="480" gradientUnits="userSpaceOnUse" gradientTransform="matrix(1 0 0 .6 0 82)">${tappe([[0, "var(--p1)"], [.36, "var(--p2)"], [.72, "var(--p3)"], [1, "var(--p4)"]])}</radialGradient>` +
      luce(p + "luce", [[0, "#ffd9a0", .55], [1, "#ffd9a0", 0]]) + "</defs>" +
      `<path d="${orlo(606, 290, 396)}" fill="#1a1140" opacity=".5"/><path d="${orlo(600, 288, 400)}" fill="var(--mb)"/>` +
      `<path d="${m}" fill="none" stroke="#fffaf0" stroke-width="22"/>` +
      `<path d="${m}" fill="none" stroke="var(--mz)" stroke-width="16" stroke-dasharray="15 15" stroke-dashoffset="7.5"/>` +
      `<path d="${m}" fill="none" stroke="var(--mg)" stroke-width="7" stroke-linecap="round" stroke-dasharray=".1 29.9" stroke-dashoffset="-15"/>` +
      `<path d="${m}" fill="none" stroke="#fffaf0" stroke-width="5" stroke-linecap="round" stroke-dasharray=".1 29.9"/>` +
      `<path d="${orlo(575, 265, 402)}" fill="none" stroke="var(--mb)" stroke-width="2.5"/><path d="${orlo(573, 262, 408)}" fill="url(#${p}piano)"/>` +
      `<path d="${orlo(548, 250, 414)}" fill="none" stroke="var(--filo)" stroke-opacity=".5" stroke-width="2"/><path d="${orlo(538, 243, 416)}" fill="none" stroke="var(--filo)" stroke-opacity=".3" stroke-width="1.4" stroke-dasharray="6 7"/>` +
      `<ellipse cx="457" cy="212" rx="330" ry="104" fill="url(#${p}luce)"/>`;
  };

  /* --- Il circolo dal vivo --- */

  const quadretto = (x, seme) => `<g transform="translate(${x - 21} 18)"><rect width="42" height="54" rx="2" fill="#f0c768"/><rect x="21" width="21" height="54" rx="2" fill="#b98a35"/><rect x="5" y="5" width="32" height="44" fill="#2a100f"/><g transform="translate(10 16) scale(.22)" color="#f0c768">${VOLTI.seme(seme).replace("<svg", '<svg width="100" height="100"')}</g></g>`;
  /* Le luci alle pareti e i quadri: stanno dove non siede nessuno, quindi dipendono da quanti si e'. */
  const parete = (p, n) => {
    const quadri = n === 4 ? [172, 743] : n === 2 ? [96, 819] : [];
    const luci = quadri.length ? quadri : [130, 785];
    return `<defs>${luce(p + "appl", [[0, "#ffd98a", .6], [1, "#ffd98a", 0]])}</defs>` +
      luci.map((x) => `<circle cx="${x}" cy="52" r="104" fill="url(#${p}appl)"/>`).join("") + quadri.map((x, i) => quadretto(x, i ? "C" : "S")).join("");
  };

  /* La lampada sopra il tavolo e il suo cono di luce. L'origine e' il centro del paralume. */
  const lampada = (p, cls) => tela("lampada " + cls,
    `<defs>${riga(p + "cono", 40, 300, [[0, "#ffeeb0", .62], [1, "#ffeeb0", .02]])}<linearGradient id="${p}lamp">${tappe([[0, "#1f7d57"], [.5, "#186c4a"], [1, "#0c4631"]])}</linearGradient></defs>` +
    `<path d="M-70 40h139l132 260h-403z" fill="url(#${p}cono)"/><path d="M-1.500-900h3V0h-3z" fill="#2a0d0c"/><path d="M-5.500-6h11V6h-11z" fill="#f0c768"/>` +
    `<path d="M-54 4h107l30 34h-167z" fill="url(#${p}lamp)"/><path d="M-54 4h40l-22 34h-48z" fill="#6fd8a6" opacity=".14"/><path d="M-88 36h175v7H-88z" fill="#f0c768"/><path d="M-1 36h88v7H-1z" fill="#b98a35"/><ellipse cx="0" cy="45" rx="76" ry="6" fill="#fff6cf"/>`,
    "-200 0 400 300");

  /* Il tavolo del circolo: noce, un filo d'ottone, il panno sotto la luce. */
  const panno = (p) => `<defs>${riga(p + "legno", 112, 230, [[0, "#b5733f"], [.35, "#8a4f2b"], [1, "#54301c"]])}<radialGradient id="${p}piano" cx="457" cy="215" r="470" gradientUnits="userSpaceOnUse" gradientTransform="matrix(1 0 0 .62 0 82)">${tappe([[0, "var(--p1)"], [.3, "var(--p2)"], [.62, "var(--p3)"], [1, "var(--p4)"]])}</radialGradient>` +
    luce(p + "luce", [[0, "#fff1b8", .5], [1, "#fff1b8", 0]]) + "</defs>" +
    `<path d="${orlo(606, 290, 396)}" fill="#160708" opacity=".45"/><path d="${orlo(600, 288, 400)}" fill="url(#${p}legno)"/><path d="${orlo(598, 286, 400)}" fill="none" stroke="#e0a66b" stroke-width="1.6"/>` +
    `<path d="${orlo(581, 271, 402)}" fill="none" stroke="#f0c768" stroke-width="2.6"/><path d="${orlo(569, 261, 404)}" fill="var(--mb)"/><path d="${orlo(566, 259, 408)}" fill="url(#${p}piano)"/>` +
    `<path d="${orlo(542, 248, 416)}" fill="none" stroke="var(--filo)" stroke-opacity=".34" stroke-width="1.6"/><ellipse cx="457" cy="214" rx="330" ry="108" fill="url(#${p}luce)"/>`;

  /** Quello che sta dietro alle persone, per `n` avversari. */
  function dietro(ambiente, n, p = "t-") {
    if (ambiente === "circolo") {
      return '<div class="muro"></div>' + tela("quadro", parete(p, n)) + lampada(p + "a", "sola") + lampada(p + "b", "sinistra") + lampada(p + "c", "destra");
    }
    return '<div class="cielo"></div><div class="mare"></div>' + tela("quadro", costa(p)) + tela("luci", luci(p)) + ramo("sx") + ramo("dx");
  }

  /** I fuochi sul mare, quando si centra: solo d'estate. */
  const fuochi = (ambiente) => (ambiente !== "estate" ? "" : tela("quadro",
    [[268, 42, 32, "#ffe38a"], [742, 152, 26, "#9fe3ff"], [892, 190, 24, "#ff9aa8"], [36, 92, 26, "#ff9aa8"]].map(([x, y, r, colore]) => "<g>" + Array.from({ length: 14 }, (_, k) => {
      const a = (k / 14) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
      return `<path d="M${tondo(x + c * r * .35)} ${tondo(y + s * r * .35)}L${tondo(x + c * r)} ${tondo(y + s * r)}" stroke="${colore}" stroke-width="3" stroke-linecap="round"/>`;
    }).join("") + "</g>").join("")));

  /** Il tavolo, davanti alle persone. */
  const tavolo = (ambiente, p = "t-") => tela("quadro", ambiente === "circolo" ? panno(p) : maiolica(p)) + '<div class="ombra"></div>';

  /** La scena in piccolo, per sceglierla in Personalizza: un disegno solo, con due persone. */
  function miniatura(ambiente, p) {
    const circolo = ambiente === "circolo";
    const fondo = circolo
      ? `<defs><radialGradient id="${p}muro" cx="457" cy="60" r="520" gradientUnits="userSpaceOnUse">${tappe([[0, "#b04a35"], [.45, "#7c2b26"], [1, "#35100f"]])}</radialGradient></defs><rect width="${W}" height="${H}" fill="url(#${p}muro)"/>${parete(p, 2)}` +
        `<svg x="${CX - 200}" width="400" height="300" viewBox="-200 0 400 300">${lampada(p, "").replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg>`
      : `<defs>${riga(p + "cielo", 0, 118, [[0, "#3a3490"], [.34, "#8a4aa3"], [.66, "#f0707a"], [1, "#ffc067"]])}${riga(p + "mare", 116, 250, [[0, "#ff9d6b"], [.28, "#c0639a"], [1, "#4a4aa6"]])}</defs>` +
        `<rect width="${W}" height="118" fill="url(#${p}cielo)"/><rect y="116" width="${W}" height="${H - 116}" fill="url(#${p}mare)"/>${costa(p)}${luci(p)}`;
    return tela("mini", fondo + (circolo ? panno(p) : maiolica(p))).replace("<svg", '<svg preserveAspectRatio="xMidYMid slice"');
  }

  const api = { AMBIENTI, posti, presa, scalaPresa, casa, finale, coriandoli, facce, umore, ventaglio, gettoni, dietro, fuochi, tavolo, miniatura, bordo, W, H };

  if (typeof module === "object" && module.exports) module.exports = api;
  else window.SCENA = api;
})();
