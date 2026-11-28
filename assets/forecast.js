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

/**
 * Simuliert Kurspfade per Block-Bootstrap echter Tagesrenditen, skaliert auf die aktuelle 30-Tage-Volatilität.
 * Mit sma200 werden nur Renditen aus der gleichen Marktphase wie heute gezogen (Bär, Bulle, Übergang).
 * Deren Trend fließt halbiert ein (Schrumpfung wegen kleiner Stichprobe); ohne sma200 gibt es keinen Trend.
 */
export function simulate({ closes, price, vol30, horizon = 90, paths = 2000, seed = 1, sma200 = null }) {
  const start0 = sma200 ? 31 : Math.max(31, closes.length - 1460); // Phasenmodell: volle Historie, sonst letzte 4 Jahre
  const all = [];
  for (let i = start0; i < closes.length; i++) all.push({ r: Math.log(closes[i] / closes[i - 1]), reg: sma200 ? regimeAt(closes, sma200, i - 1) : null });
  const nowReg = sma200 ? regimeAt(closes, sma200, closes.length - 1) : null;
  let pool = all;
  let regime = null;
  if (nowReg) {
    const same = all.filter((x) => x.reg === nowReg);
    if (same.length >= 120) { pool = same; regime = nowReg; }
  }
  const rets = pool.map((x) => x.r);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
  const target = vol30 ? vol30 / 100 / Math.sqrt(365) : sd;
  const k = target / sd;
  const drift = regime ? mean * 0.5 : 0;
  const r = rets.map((x) => (x - mean) * k + drift);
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
  return { P, minP, minDay, finalP, paths, horizon, price, sigmaYear: target * Math.sqrt(365), regime, regimeDays: regime ? rets.length : 0, driftMonth: (Math.exp(drift * 30) - 1) * 100 };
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

// ---------------- Tägliche Kaufempfehlung ----------------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Bewertet alle gemessenen Faktoren und leitet ab, welcher Anteil des verbleibenden Budgets heute investiert werden sollte.
 * Ziel: das Risiko minimieren, deutlich zu hoch einzusteigen, ohne einen Anstieg komplett zu verpassen.
 */
export function buyAdvice({ a, st, macro, low30, ladder, crash, fng = [], c4 = null, regime = null }) {
  // Im Bärenmarkt zählen Abwärtsrisiko, Momentum und Makro mehr, eine günstige Bewertung allein weniger.
  const bear = regime === 'bear', bull = regime === 'bull';
  const W = bear ? { heat: 0.1, cycle: 0.08, capit: 0.1, fng: 0.07, short: 0.2, down: 0.22, macro: 0.15, bubble: 0.08 }
    : bull ? { heat: 0.2, cycle: 0.15, capit: 0.05, fng: 0.1, short: 0.15, down: 0.15, macro: 0.1, bubble: 0.1 }
      : { heat: 0.18, cycle: 0.12, capit: 0.1, fng: 0.1, short: 0.15, down: 0.17, macro: 0.1, bubble: 0.08 };
  const downNeutral = bear ? 0.25 : 0.35;
  const v = a.values;
  const S = a.price;
  const factors = [];
  const add = (key, label, f, w, value, text) => factors.push({ key, label, f: clamp(f, -1, 1), w, value, text });

  add('heat', 'Bewertung (Überhitzungs-Score)', (50 - a.heat) / 50, W.heat, `${de(a.heat, 0)}/100`,
    a.heat < 30 ? 'Indikatoren deutlich überverkauft: historisch günstige Zone.' : a.heat > 70 ? 'Indikatoren überhitzt: hohes Risiko, zu teuer zu kaufen.' : 'Bewertung im Mittelfeld.');

  let cyc = a.mayer === null ? 0 : a.mayer < 0.8 ? 1 : a.mayer < 1 ? 0.5 : a.mayer < 1.5 ? 0 : a.mayer < 2.4 ? -0.5 : -1;
  if (v.sma200w && S < v.sma200w) cyc += 0.3;
  add('cycle', 'Zyklus (Mayer Multiple, 200-Wochen-Linie)', cyc, W.cycle, `Mayer ${de(a.mayer, 2)}${v.sma200w ? `, ${S < v.sma200w ? 'unter' : 'über'} 200W` : ''}`,
    cyc > 0.4 ? 'Kurs im historisch günstigen Bereich des Zyklus.' : cyc < -0.3 ? 'Kurs weit über dem langfristigen Durchschnitt.' : 'Zyklisch neutral.');

  add('capit', 'Kapitulationsmerkmale', crash.hits / 4 - 0.25, W.capit, `${crash.hits} von ${crash.items.length}`,
    crash.hits >= 4 ? 'Viele Merkmale einer Kapitulation: oft nahe an Tiefs.' : crash.hits >= 2 ? 'Teilweise Kapitulationsmerkmale.' : 'Keine Kapitulation erkennbar.');

  const fv = fng.length ? fng[fng.length - 1].v : null;
  if (fv !== null) add('fng', 'Stimmung (Fear & Greed, antizyklisch)', (50 - fv) / 50, W.fng, String(fv),
    fv <= 20 ? 'Extreme Angst: antizyklisch ein Kaufargument.' : fv >= 75 ? 'Gier: antizyklisch Vorsicht.' : 'Keine extreme Stimmung.');

  if (st) add('short', 'Kurzfrist-Momentum (fallendes Messer?)', st.score / 100, W.short, `${st.score > 0 ? '+' : ''}${st.score}`,
    st.score <= -30 ? 'Kurzfristig klar abwärts: lieber gestaffelt und abwartend kaufen.' : st.score >= 30 ? 'Kurzfristig aufwärts: Gefahr, Erholung zu verpassen.' : 'Kurzfristig ohne klare Richtung.');

  const p10 = low30 ? low30.probBelow(S * 0.9) : null;
  if (p10 !== null) add('down', 'Abwärtsrisiko 30 Tage (Simulation)', (downNeutral - p10) / downNeutral, W.down, `${de(p10 * 100, 0)} % für −10 %`,
    p10 > 0.45 ? 'Hohe Wahrscheinlichkeit, in den nächsten 30 Tagen 10 % günstiger kaufen zu können.' : p10 < 0.2 ? 'Geringe Wahrscheinlichkeit deutlich tieferer Kurse.' : 'Mittleres Risiko weiterer Rückgänge.');

  if (macro && macro.radar) {
    const r = macro.radar;
    add('macro', 'Makro-Risiko (Radar)', r.alerts === 0 && r.warnings <= 2 ? 0.3 : -(r.alerts * 0.25 + r.warnings * 0.06), W.macro, `${r.alerts} Alarm, ${r.warnings} Warnung`,
      r.alerts >= 2 ? 'Mehrere Makro-Alarme: Schocks können Bitcoin kurzfristig mitreißen.' : r.alerts === 1 ? 'Ein Makro-Alarm: erhöhte Vorsicht.' : 'Makro ruhig.');
  }
  if (macro && macro.bubble && macro.bubble.risk !== null) {
    const b = macro.bubble;
    const k = b.corrBtcQqq === null ? 0.5 : b.corrBtcQqq > 0.5 ? 1 : b.corrBtcQqq > 0.25 ? 0.6 : 0.3;
    add('bubble', 'KI-Blase und Ansteckung', -(b.risk / 100) * k + 0.2, W.bubble, `${b.risk}/100, Korrelation ${de(b.corrBtcQqq, 2)}`,
      b.risk >= 60 && k >= 0.6 ? 'Einbruchrisiko bei Tech mit spürbarer Ansteckung für BTC.' : 'Geringe Belastung durch die KI-Blase.');
  }

  const wSum = factors.reduce((s, x) => s + x.w, 0);
  const score = factors.reduce((s, x) => s + x.f * x.w, 0) / wSum; // -1 .. +1
  factors.forEach((x) => { x.contrib = (x.f * x.w) / wSum; });
  let todayShare = clamp((bear ? 0.08 : bull ? 0.15 : 0.12) + 0.5 * score, 0.05, 0.55);

  // Schutzregeln
  const guards = [];
  let ema21_4h = null;
  if (c4 && c4.length > 30) {
    const k = 2 / 22; let e = c4.slice(0, 21).reduce((s, x) => s + x.c, 0) / 21;
    for (let i = 21; i < c4.length; i++) e = c4[i].c * k + e * (1 - k);
    ema21_4h = e;
  }
  const knife = (v.change24h !== null && v.change24h <= -8) || (st && st.signals.some((x) => /Trend 4h/.test(x.label) && x.score <= -2) && v.change24h !== null && v.change24h <= -4);
  if (knife) { todayShare = Math.min(todayShare, 0.05); guards.push(`Fallendes Messer: starker Rückgang bei klarem Abwärtstrend. Heute höchstens eine kleine Position, Rest erst nach einem 4h-Schluss über ${ema21_4h ? `${de(ema21_4h, 0)} $ (EMA 21, 4h)` : 'der EMA 21 (4h)'}.`); }
  const peg = macro && macro.radar && macro.radar.items.find((i) => i.key.startsWith('peg-') && i.level === 'alert');
  if (peg) { todayShare = 0; guards.push(`${peg.label} im Alarm: Stablecoin-Stress kann Panikverkäufe auslösen. Heute nicht kaufen.`); }
  if (a.heat > 80) { todayShare = Math.min(todayShare, 0.05); guards.push('Markt stark überhitzt: neue Käufe minimal halten.'); }

  // Rest: Limit-Orders (70 %) auf den Stufen der Kaufleiter, Trend-Reserve (30 %) für eine bestätigte Wende
  const rest = 1 - todayShare;
  const steps = ladder.steps.filter((x) => x.value < S * 0.99);
  const lw = steps.map((_, i) => 1 + i * (bear ? 0.8 : 0.5));
  const lSum = lw.reduce((s, x) => s + x, 0) || 1;
  const limitPart = steps.length ? rest * 0.7 : 0;
  const limits = steps.map((x, i) => ({ ...x, share: limitPart * (lw[i] / lSum) }));
  const ema21d = a.ma.ema21[a.ma.ema21.length - 1], sma50 = a.ma.sma50[a.ma.sma50.length - 1];
  const trigPart = rest - limitPart;
  const triggers = [];
  const t1 = Math.max(ema21d || 0, S * 1.02), t2 = Math.max(t1 * 1.03, Math.min(sma50 || t1 * 1.08, t1 * 1.08));
  triggers.push({ label: `Tagesschluss über der EMA 21 (Tag)`, value: t1, share: trigPart * 0.5 });
  triggers.push({ label: t2 === sma50 ? 'Tagesschluss über der SMA 50' : 'Zweite Bestätigung (8 % über erstem Auslöser)', value: t2, share: trigPart * 0.5 });

  const label = todayShare >= 0.45 ? 'Kräftig kaufen' : todayShare >= 0.3 ? 'Deutlicher Teilkauf' : todayShare >= 0.15 ? 'Teilkauf' : todayShare > 0 ? 'Kleine Position, sonst abwarten' : 'Heute nicht kaufen';
  const top = [...factors].sort((x, y) => Math.abs(y.contrib) - Math.abs(x.contrib)).slice(0, 3);
  return { score, todayShare, label, factors, guards, limits, triggers, top, regime };
}

/** Testet den Tagesplan (heute, Limits, Trend-Auslöser) auf den simulierten Pfaden gegen einen Sofortkauf. */
export function evaluateAdvice(sim, adv) {
  const { P, paths, horizon, price } = sim;
  const rel = [];
  for (let p = 0; p < paths; p++) {
    const base = p * horizon;
    let btc = adv.todayShare / price;
    let mn = Infinity;
    for (let d = 0; d < horizon; d++) mn = Math.min(mn, P[base + d]);
    const end = P[base + horizon - 1];
    for (const l of adv.limits) btc += l.share / (mn <= l.value ? l.value : end);
    for (const t of adv.triggers) {
      let fill = end;
      for (let d = 0; d < horizon; d++) if (P[base + d] >= t.value) { fill = P[base + d]; break; }
      btc += t.share / fill;
    }
    rel.push((1 / btc / price - 1) * 100);
  }
  rel.sort((x, y) => x - y);
  return { p10: quantile(rel, 0.1), median: quantile(rel, 0.5), p90: quantile(rel, 0.9), beatLump: rel.filter((x) => x < 0).length / rel.length };
}
