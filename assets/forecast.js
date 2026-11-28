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

/**
 * Simuliert Kurspfade. Historische Tagesrenditen der letzten ~4 Jahre werden ohne Trend (mittelwertbereinigt)
 * und auf die aktuelle 30-Tage-Volatilität skaliert in 5-Tages-Blöcken gezogen (erhält Volatilitäts-Cluster und dicke Ränder).
 */
export function simulate({ closes, price, vol30, horizon = 90, paths = 2000, seed = 1 }) {
  const rets = [];
  for (let i = Math.max(1, closes.length - 1460); i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
  const target = vol30 ? vol30 / 100 / Math.sqrt(365) : sd;
  const k = target / sd;
  const r = rets.map((x) => (x - mean) * k);
  const rand = rng(seed);
  const B = 5;
  const P = new Float32Array(paths * horizon);
  const minP = new Float64Array(paths), minDay = new Int32Array(paths), finalP = new Float64Array(paths);
  for (let p = 0; p < paths; p++) {
    let lp = Math.log(price), mn = price, md = 0, d = 0;
    while (d < horizon) {
      const start = Math.floor(rand() * (r.length - B));
      for (let j = 0; j < B && d < horizon; j++, d++) {
        lp += r[start + j];
        const v = Math.exp(lp);
        P[p * horizon + d] = v;
        if (v < mn) { mn = v; md = d + 1; }
      }
    }
    minP[p] = mn; minDay[p] = md; finalP[p] = P[p * horizon + horizon - 1];
  }
  return { P, minP, minDay, finalP, paths, horizon, price, sigmaYear: target * Math.sqrt(365) };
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

/**
 * Kaufleiter: ein Teil wird als Sparplan wöchentlich investiert, der Rest als Limit-Kauforders auf Stufen,
 * die aus der Tiefpunkt-Verteilung und technischen Marken abgeleitet werden. Tiefere Stufen bekommen mehr Gewicht.
 */
export function buildLadder(sim, low, { supports = [], dcaShare = 0.3 } = {}) {
  const S = sim.price;
  const raw = [
    { q: 'q75', label: 'Flacher Rücksetzer', value: low.q75 },
    { q: 'q50', label: 'Mittleres Szenario', value: low.q50 },
    { q: 'q25', label: 'Tiefes Szenario', value: low.q25 },
    { q: 'q10', label: 'Crash-Szenario', value: low.q10 },
  ].filter((x) => x.value < S * 0.995);
  // Auf nahe technische Marken (±3 %) einrasten, das macht die Stufen nachvollziehbarer
  for (const st of raw) {
    const near = supports.filter((s) => s.value < S && Math.abs(s.value / st.value - 1) < 0.03).sort((a, b) => Math.abs(a.value - st.value) - Math.abs(b.value - st.value))[0];
    if (near) { st.value = near.value; st.anchor = near.label; }
  }
  // doppelte Stufen (z. B. gleiche Marke) zusammenfassen
  const steps = [];
  for (const st of raw) if (!steps.some((x) => Math.abs(x.value / st.value - 1) < 0.01)) steps.push(st);
  const weights = [1, 1.5, 2, 2.5].slice(0, steps.length);
  const wSum = weights.reduce((a, b) => a + b, 0) || 1;
  steps.forEach((st, i) => {
    st.share = (1 - dcaShare) * (weights[i] / wSum);
    st.prob = low.probBelow(st.value);
    st.dist = (st.value / S - 1) * 100;
  });
  return { dcaShare: steps.length ? dcaShare : 1, steps };
}

/** Testet Leiter, reinen Sparplan und Sofortkauf auf allen simulierten Pfaden. */
export function evaluate(sim, ladder) {
  const { P, paths, horizon, price } = sim;
  const weeks = Math.max(1, Math.floor(horizon / 7));
  const planCost = new Float64Array(paths), dcaCost = new Float64Array(paths);
  for (let p = 0; p < paths; p++) {
    const base = p * horizon;
    // Sparplan: gleiche Beträge zu Wochenbeginn (Woche 0 = heute)
    let dcaBtc = 0;
    for (let w = 0; w < weeks; w++) dcaBtc += (1 / weeks) / (w === 0 ? price : P[base + w * 7 - 1]);
    dcaCost[p] = 1 / dcaBtc;
    let btc = ladder.dcaShare * dcaBtc; // Sparplan-Anteil
    let mn = Infinity;
    for (let d = 0; d < horizon; d++) mn = Math.min(mn, P[base + d]);
    for (const st of ladder.steps) {
      // Limit-Order wird ausgeführt, wenn der Kurs die Stufe erreicht; sonst am Ende zum dann gültigen Kurs nachkaufen
      btc += st.share / (mn <= st.value ? st.value : P[base + horizon - 1]);
    }
    planCost[p] = 1 / btc;
  }
  const summarize = (arr) => {
    const rel = Array.from(arr, (c) => (c / price - 1) * 100).sort((a, b) => a - b);
    return { p10: quantile(rel, 0.1), median: quantile(rel, 0.5), p90: quantile(rel, 0.9), beatLump: rel.filter((x) => x < 0).length / rel.length };
  };
  return { plan: summarize(planCost), dca: summarize(dcaCost) };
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
