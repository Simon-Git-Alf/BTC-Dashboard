// Kauf-Forecast: Monte-Carlo-Simulation mit historischen Tagesrenditen (Bootstrap),
// Verteilung von Tiefpunkt und Zeitpunkt, gestaffelte Kaufleiter und deren Test gegen einen Sofortkauf.
// Wahrscheinlichkeitsmodell, keine Vorhersage.

const de = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? 'k. A.' : x.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }));

// Kleiner, reproduzierbarer Zufallsgenerator (Mulberry32), damit sich die Anzeige nicht bei jedem Laden ändert.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const quantile = (sorted, q) => {
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};

/** Marktphase eines Tages aus Kurs und SMA 200 (Lage und Steigung über 30 Tage). */
export function regimeAt(closes, sma200, i) {
  const s = sma200[i], s30 = sma200[i - 30];
  if (s === null || s === undefined || s30 === null || s30 === undefined) return null;
  if (closes[i] < s && s < s30) return 'bear';
  if (closes[i] > s && s > s30) return 'bull';
  return 'neutral';
}
export const REGIME_DE = { bear: 'Bärenmarkt', bull: 'Bullenmarkt', neutral: 'Übergangsphase' };

/** Phase mit Bestätigung: gilt erst, wenn sie an mindestens 10 der letzten 15 Tage vorlag. Liefert auch die Dauer. */
export function confirmedRegime(closes, sma200, i = closes.length - 1) {
  const raw = regimeAt(closes, sma200, i);
  let since = 0;
  for (let j = i; j > 30 && regimeAt(closes, sma200, j) === raw; j--) since++;
  let cnt = 0;
  for (let j = Math.max(31, i - 14); j <= i; j++) if (regimeAt(closes, sma200, j) === raw) cnt++;
  if (raw === null) return { raw: null, since: 0, confirmed: 'neutral', isConfirmed: false };
  return { raw, since, confirmed: cnt >= 10 ? raw : 'neutral', isConfirmed: cnt >= 10 };
}

/**
 * Simuliert Kurspfade per Block-Bootstrap echter Tagesrenditen (zusammenhängende 5-Tages-Blöcke aus der Original-Historie).
 * Mit sma200: Phasenwechsel nach historischen Übergangswahrscheinlichkeiten (Markov-Kette je Block), Start in der heutigen Phase.
 * Trend je Phase wird nach statistischer Sicherheit geschrumpft (Faktor max(0, 1 - 1/t²)); Volatilität wird auf eine
 * Mischung aus aktueller 30-Tage- und langfristiger Volatilität skaliert (Volatilität kehrt zum Mittel zurück).
 */
export function simulate({ closes, price, vol30, horizon = 90, paths = 2000, seed = 1, sma200 = null }) {
  const B = 5;
  const n = closes.length;
  const ret = new Float64Array(n);
  for (let i = 1; i < n; i++) ret[i] = Math.log(closes[i] / closes[i - 1]);
  const first = sma200 ? 31 : Math.max(1, n - 1460);
  const reg = new Array(n).fill(null);
  if (sma200) for (let i = 31; i < n; i++) reg[i] = regimeAt(closes, sma200, i);
  const allIdx = []; for (let i = first; i < n; i++) allIdx.push(i);
  const sdOf = (arr) => { const m = arr.reduce((x, y) => x + y, 0) / arr.length; return { m, sd: Math.sqrt(arr.reduce((x, y) => x + (y - m) ** 2, 0) / (arr.length - 1)) }; };
  const glob = sdOf(allIdx.map((i) => ret[i]));
  // Ziel-Volatilität: Mischung aus aktueller und langfristiger (h=30: 60 % aktuell, h=90: 33 %, h=180: 20 %)
  const w = 45 / (45 + horizon);
  const s30 = vol30 ? vol30 / 100 / Math.sqrt(365) : glob.sd;
  const target = Math.sqrt(w * s30 ** 2 + (1 - w) * glob.sd ** 2);
  const k = target / glob.sd;

  // Startpunkte je Phase (Block beginnt an einem Tag dieser Phase, nächste Tage folgen im Original)
  const states = sma200 ? ['bear', 'neutral', 'bull'] : ['all'];
  const starts = {}, drift = {}, info = {}, poolMean = {};
  for (const st of states) {
    const idx = st === 'all' ? allIdx.filter((i) => i + B < n) : allIdx.filter((i) => reg[i - 1] === st && i + B < n);
    starts[st] = idx;
    // Mittel der Renditen, die aus diesem Pool tatsächlich gezogen werden (Blockstart plus 4 Folgetage)
    const blockRets = []; for (const i of idx) for (let j = 0; j < B; j++) blockRets.push(ret[i + j]);
    poolMean[st] = blockRets.length ? blockRets.reduce((x, y) => x + y, 0) / blockRets.length : glob.m;
    if (st === 'all' || idx.length < 60) { drift[st] = 0; info[st] = { days: idx.length, t: 0, shrink: 0, monthly: 0 }; continue; }
    const { m, sd } = sdOf(idx.map((i) => ret[i]));
    const t = (m - glob.m) / (sd / Math.sqrt(idx.length));
    const shrink = Math.max(0, 1 - 1 / (t * t));
    drift[st] = (m - glob.m) * shrink; // nur der phasentypische Teil über dem Gesamtmittel
    info[st] = { days: idx.length, t, shrink, monthly: (Math.exp(drift[st] * 30) - 1) * 100 };
  }
  // Übergangsmatrix auf Blockebene
  const trans = {};
  if (sma200) {
    for (const a of states) trans[a] = Object.fromEntries(states.map((b) => [b, 0]));
    for (let i = 31; i + B < n; i++) if (reg[i] && reg[i + B]) trans[reg[i]][reg[i + B]]++;
    for (const a of states) { const tot = states.reduce((x, b) => x + trans[a][b], 0) || 1; for (const b of states) trans[a][b] /= tot; }
  }
  const fallback = allIdx.filter((i) => i + B < n);
  let fallbackMean = 0; { let c = 0; for (const i of fallback) for (let j = 0; j < B; j++) { fallbackMean += ret[i + j]; c++; } fallbackMean = c ? fallbackMean / c : 0; }
  const nowReg = sma200 ? (reg[n - 1] || 'neutral') : 'all';
  const rand = rng(seed);
  const P = new Float32Array(paths * horizon);
  const minP = new Float64Array(paths), minDay = new Int32Array(paths), finalP = new Float64Array(paths);
  for (let p = 0; p < paths; p++) {
    let lp = Math.log(price), mn = price, md = 0, d = 0, st = nowReg;
    while (d < horizon) {
      const usePhase = starts[st] && starts[st].length >= 30;
      const pool = usePhase ? starts[st] : fallback;
      const pm = usePhase ? poolMean[st] : fallbackMean;
      const s0 = pool[Math.floor(rand() * pool.length)];
      for (let j = 0; j < B && d < horizon; j++, d++) {
        // Phasen-Mittel entfernen (Schwankung bleibt), dann den geschrumpften Phasentrend genau einmal addieren
        lp += (ret[s0 + j] - pm) * k + (usePhase ? drift[st] || 0 : 0);
        const v = Math.exp(lp);
        P[p * horizon + d] = v;
        if (v < mn) { mn = v; md = d + 1; }
      }
      if (sma200) { // nächste Phase ziehen
        let u = rand(), acc = 0;
        for (const b of states) { acc += trans[st][b]; if (u <= acc) { st = b; break; } }
      }
    }
    minP[p] = mn; minDay[p] = md; finalP[p] = P[p * horizon + horizon - 1];
  }
  return { P, minP, minDay, finalP, paths, horizon, price, sigmaYear: target * Math.sqrt(365), regime: sma200 ? nowReg : null, regimeInfo: info, trans,
    regimeDays: sma200 && info[nowReg] ? info[nowReg].days : 0, driftMonth: sma200 && info[nowReg] ? info[nowReg].monthly : 0 };
}

/** Verteilung des Tiefpunkts: Kursquantile und Zeitpunkt nach Wochen. */
export function lowStats(sim) {
  const sorted = Array.from(sim.minP).sort((a, b) => a - b);
  const q = (x) => quantile(sorted, x);
  const weeks = Math.ceil(sim.horizon / 7);
  const byWeek = new Array(weeks + 1).fill(0); // Index 0 = Tief ist der heutige Kurs (kein tieferer Kurs)
  for (let p = 0; p < sim.paths; p++) {
    const d = sim.minDay[p];
    byWeek[d === 0 ? 0 : Math.min(weeks, Math.ceil(d / 7))]++;
  }
  const probBelow = (L) => { let c = 0; for (let p = 0; p < sim.paths; p++) if (sim.minP[p] <= L) c++; return c / sim.paths; };
  // Wahrscheinlichstes Zeitfenster: zusammenhängende 3 Wochen mit größter Häufigkeit (ohne Woche 0)
  let best = { from: 1, to: Math.min(3, weeks), share: 0 };
  for (let w = 1; w <= weeks - 2; w++) {
    const share = (byWeek[w] + byWeek[w + 1] + byWeek[w + 2]) / sim.paths;
    if (share > best.share) best = { from: w, to: w + 2, share };
  }
  return {
    q10: q(0.1), q25: q(0.25), q50: q(0.5), q75: q(0.75), q90: q(0.9),
    byWeek: byWeek.map((c) => c / sim.paths), probBelow, best,
    noLowerShare: byWeek[0] / sim.paths,
  };
}

/** Crash-Checkliste: typische Kapitulationsmerkmale, jeweils mit aktuellem Stand. */
export function crashChecklist(a, { fng = [], derivs = null, c4 = null } = {}) {
  const v = a.values;
  const fv = fng.length ? fng[fng.length - 1].v : null;
  const items = [
    { label: 'Kurssturz: mehr als 10 % in 24 Std. oder mehr als 20 % in 7 Tagen', ok: (v.change24h !== null && v.change24h <= -10) || (v.change7d !== null && v.change7d <= -20), value: `${de(v.change24h, 1)} % / ${de(v.change7d, 1)} %` },
    { label: 'Fear & Greed bei 10 oder darunter (Kapitulation)', ok: fv !== null && fv <= 10, value: fv === null ? 'k. A.' : String(fv) },
    { label: 'RSI (Tag) unter 25', ok: v.rsiD !== null && v.rsiD < 25, value: de(v.rsiD, 0) },
    { label: 'Funding Rate negativ (Shorts dominieren)', ok: derivs && derivs.fundingRate !== null ? derivs.fundingRate < 0 : null, value: derivs && derivs.fundingRate !== null ? `${de(derivs.fundingRate * 100, 4)} %` : 'k. A.' },
    { label: 'Kurs unter der 200-Wochen-Linie', ok: v.sma200w ? a.price < v.sma200w : null, value: v.sma200w ? `${de(v.sma200w, 0)} $` : 'k. A.' },
    { label: 'Mayer Multiple unter 0,8', ok: a.mayer !== null ? a.mayer < 0.8 : null, value: de(a.mayer, 2) },
  ];
  // Stabilisierung: 4h-Schlusskurs über EMA 21 (4h) nach einem Rückgang
  let stab = null;
  if (c4 && c4.length > 30) {
    const closes = c4.map((k) => k.c);
    const k = 2 / 22;
    let e = closes.slice(0, 21).reduce((x, y) => x + y, 0) / 21;
    for (let i = 21; i < closes.length; i++) e = closes[i] * k + e * (1 - k);
    stab = closes[closes.length - 1] > e;
  }
  const hits = items.filter((i) => i.ok === true).length;
  return { items, hits, stabilized: stab };
}

