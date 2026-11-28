// Kaufempfehlung nach Zielquote.
// Grundidee: Aus vier unabhängigen Faktorgruppen ergibt sich, welcher Anteil des Gesamtbudgets bei der aktuellen Lage
// investiert sein sollte (Zielquote). Gekauft wird nur die Differenz zum bereits investierten Anteil. So wird aus
// wiederholtem "abwarten" kein versteckter Sparplan. Jedes Signal zählt nur einmal; Signale, die direkt aus dem
// BTC-Kurs selbst entstehen (z. B. "BTC unter Strategy-Einstand"), fließen nicht als Risiko ein.
import { ema, sma } from './indicators.js';
import { regimeAt, confirmedRegime } from './forecast.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const de = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? 'k. A.' : x.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }));
const mean = (arr) => { const v = arr.filter((x) => x !== null && x !== undefined && !Number.isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

// Stückweise lineare Abbildung über Stützpunkte [[x, y], ...]
function interp(x, pts) {
  if (x === null || x === undefined || Number.isNaN(x)) return null;
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0); }
  }
  return pts[pts.length - 1][1];
}

const CURVES = {
  mayer: [[0.6, 1], [0.8, 0.8], [1.0, 0.3], [1.3, 0], [1.8, -0.5], [2.4, -1]],
  w200: [[0.8, 1], [1.0, 0.6], [1.5, 0], [2.5, -0.5], [4, -1]],
  fng: [[5, 1], [20, 0.6], [45, 0], [55, 0], [80, -0.6], [95, -1]],
  funding: [[-0.03, 1], [0, 0.3], [0.01, 0], [0.05, -1]],
  rsi: [[20, 1], [30, 0.5], [45, 0], [55, 0], [70, -0.5], [80, -1]],
  dist200: [[-30, -1], [-10, -0.6], [0, 0], [10, 0.5], [30, 1]],
  slope200: [[-5, -1], [0, 0], [5, 1]],
  distEma21: [[-10, -1], [0, 0], [5, 0.6], [10, 1]],
  slopeEma21: [[-4, -1], [0, 0], [4, 1]],
};

export const WEIGHTS = {
  bear: { val: 0.3, sent: 0.15, trend: 0.35, ext: 0.2 },
  neutral: { val: 0.35, sent: 0.2, trend: 0.25, ext: 0.2 },
  bull: { val: 0.35, sent: 0.2, trend: 0.25, ext: 0.2 },
};

/** Zielquote aus dem Gesamt-Score (−1 … +1): Anteil des Budgets, der bei dieser Lage investiert sein sollte. */
export const targetFromScore = (S) => clamp(0.4 + 0.55 * S, 0.1, 1);

/**
 * Faktorgruppen für einen Tag. inp: { price, mayer, w200ratio, fng, funding, rsiD, dist200, slope200, distEma21, slopeEma21, short4h, ext }
 * Jede Gruppe liefert einen Wert zwischen −1 (eher abwarten) und +1 (eher kaufen).
 */
export function factorGroups(inp) {
  const g = {};
  const val = [interp(inp.mayer, CURVES.mayer), interp(inp.w200ratio, CURVES.w200)];
  g.val = { f: mean(val), parts: { mayer: val[0], w200: val[1] } };
  const sent = [interp(inp.fng, CURVES.fng), interp(inp.funding, CURVES.funding), interp(inp.rsiD, CURVES.rsi)];
  g.sent = { f: mean(sent), parts: { fng: sent[0], funding: sent[1], rsi: sent[2] } };
  const tr = [interp(inp.dist200, CURVES.dist200), interp(inp.slope200, CURVES.slope200), interp(inp.distEma21, CURVES.distEma21), interp(inp.slopeEma21, CURVES.slopeEma21)];
  let trend = mean(tr);
  if (inp.short4h !== null && inp.short4h !== undefined && trend !== null) trend = 0.75 * trend + 0.25 * clamp(inp.short4h / 100, -1, 1);
  g.trend = { f: trend, parts: { dist200: tr[0], slope200: tr[1], distEma21: tr[2], slopeEma21: tr[3] } };
  if (inp.ext !== null && inp.ext !== undefined) g.ext = { f: inp.ext.f, parts: inp.ext.groups };
  return g;
}

export function combine(groups, regime) {
  const W = WEIGHTS[regime] || WEIGHTS.neutral;
  let s = 0, wSum = 0;
  for (const [k, gr] of Object.entries(groups)) if (gr.f !== null && gr.f !== undefined && W[k]) { s += gr.f * W[k]; wSum += W[k]; }
  const score = wSum ? s / wSum : 0;
  const contrib = Object.fromEntries(Object.entries(groups).map(([k, gr]) => [k, gr.f === null || !W[k] ? null : (gr.f * W[k]) / wSum]));
  return { score, contrib, weights: W };
}

/**
 * Externe Risiken aus dem Makro-Radar, dedupliziert in Themengruppen (Tech-Ausverkauf zählt einmal),
 * ohne Signale, die vom BTC-Kurs selbst abhängen (Strategy-Einstand, Strategy-Kurs).
 */
export function externalRisk(macro) {
  if (!macro || !macro.radar) return null;
  const items = macro.radar.items;
  const GROUPS = [
    ['Zinsen & Yen', /^(y10|jp10|usdjpy)$/],
    ['Kredit & Finanzstress', /^(hy|bbb|stress|nfci)$/],
    ['Stablecoins', /^peg-/],
    ['Aktien-Volatilität', /^vix$/],
    ['Tech/KI & Chips', /^(qqq|nvda|chips|bubble)$/],
  ];
  const lvl = { ok: 0.2, warn: -0.4, alert: -1, na: null };
  const order = { alert: 3, warn: 2, ok: 1, na: 0 };
  const groups = [];
  for (const [name, re] of GROUPS) {
    const its = items.filter((i) => re.test(i.key));
    if (!its.length) continue;
    const worst = its.reduce((a, b) => (order[b.level] > order[a.level] ? b : a));
    groups.push({ name, level: worst.level, f: lvl[worst.level], driver: worst.label });
  }
  const f = mean(groups.map((x) => x.f));
  return f === null ? null : { f, groups };
}

/**
 * Limit-Stufen an festen Marken (ändern sich nur langsam): Tiefs 30/90/365 Tage, 200-Wochen-Linie, Strategy-Einstand.
 * Fehlen Marken, wird mit den Quantilen der Tiefpunkt-Simulation aufgefüllt. Abstand mind. 5 %, 3 bis 50 % unter Kurs.
 */
export function anchoredLevels(a, d, low) {
  const S = a.price, lows = d.candles.map((k) => k.l);
  const minOf = (n) => Math.min(...lows.slice(-n));
  const cand = [
    { value: minOf(30), label: 'Tief der letzten 30 Tage' },
    { value: minOf(90), label: 'Tief der letzten 90 Tage' },
    { value: minOf(365), label: 'Tief der letzten 12 Monate' },
    { value: a.values.sma200w, label: '200-Wochen-Linie' },
  ];
  const st = d.macro && d.macro.strategy && d.macro.strategy.holdings;
  if (st && st.avgCost) cand.push({ value: st.avgCost, label: 'Strategy-Einstandspreis' });
  const ok = (x) => x.value && x.value < S * 0.97 && x.value > S * 0.5;
  const picked = [];
  for (const c of cand.filter(ok).sort((x, y) => y.value - x.value)) if (picked.every((p) => Math.abs(p.value / c.value - 1) >= 0.05)) picked.push(c);
  if (low) for (const [q, l] of [['q50', 'Simulation: Median-Tief'], ['q25', 'Simulation: tiefes Szenario'], ['q10', 'Simulation: Crash-Szenario']]) {
    if (picked.length >= 4) break;
    const c = { value: low[q], label: l };
    if (ok(c) && picked.every((p) => Math.abs(p.value / c.value - 1) >= 0.05)) picked.push(c);
  }
  return picked.sort((x, y) => y.value - x.value).slice(0, 4);
}

/**
 * Tagesempfehlung. Liefert Zielquote, heutigen Kauf (als Anteil des Gesamtbudgets), Limits, Trend-Reserve und Begründung.
 */
export function adviseToday({ a, d, st, low, investedFrac = 0 }) {
  const C = d.candles.map((k) => k.c);
  const n = C.length;
  const sma200 = a.ma.sma200, ema21 = a.ma.ema21;
  const reg = confirmedRegime(C, sma200);
  const ext = externalRisk(d.macro);
  const fv = d.fng.length ? d.fng[d.fng.length - 1].v : null;
  const inp = {
    price: a.price, mayer: a.mayer, w200ratio: a.values.sma200w ? a.price / a.values.sma200w : null,
    fng: fv, funding: d.derivs && d.derivs.fundingRate !== null && d.derivs.fundingRate !== undefined ? d.derivs.fundingRate * 100 : null,
    rsiD: a.values.rsiD,
    dist200: sma200[n - 1] ? (a.price / sma200[n - 1] - 1) * 100 : null,
    slope200: sma200[n - 31] ? (sma200[n - 1] / sma200[n - 31] - 1) * 100 : null,
    distEma21: ema21[n - 1] ? (a.price / ema21[n - 1] - 1) * 100 : null,
    slopeEma21: ema21[n - 6] ? (ema21[n - 1] / ema21[n - 6] - 1) * 100 : null,
    short4h: st ? st.score : null, ext,
  };
  const groups = factorGroups(inp);
  const { score, contrib, weights } = combine(groups, reg.confirmed);
  const target = targetFromScore(score);
  let buy = Math.max(0, target - investedFrac);

  const guards = [];
  const v = a.values;
  const knife = (v.change24h !== null && v.change24h <= -8) || (st && st.signals.some((x) => /Trend 4h/.test(x.label) && x.score <= -2) && v.change24h !== null && v.change24h <= -4);
  if (knife && buy > 0.05) { buy = 0.05; guards.push('Fallendes Messer (starker Tagesverlust bei klarem 4h-Abwärtstrend): heute höchstens 5 % des Budgets, der Rest der Zielquote erst nach Stabilisierung.'); }
  const peg = d.macro && d.macro.radar && d.macro.radar.items.find((i) => i.key.startsWith('peg-') && i.level === 'alert');
  if (peg) { buy = 0; guards.push(`${peg.label} im Alarm: Stablecoin-Stress kann Panikverkäufe auslösen. Heute nicht kaufen.`); }
  if (investedFrac >= target) guards.push(`Zielquote (${de(target * 100, 0)} %) ist mit ${de(investedFrac * 100, 0)} % bereits erreicht: heute nichts nachkaufen.`);

  // Rest außerhalb der Zielquote: Limits (65 %) und Trend-Reserve (35 %)
  const covered = Math.max(target, investedFrac);
  const rest = Math.max(0, 1 - covered);
  const levels = anchoredLevels(a, d, low);
  const lw = levels.map((_, i) => 1 + i * 0.5), lSum = lw.reduce((x, y) => x + y, 0) || 1;
  const limitPart = levels.length ? rest * 0.65 : 0;
  const limits = levels.map((l, i) => ({ ...l, share: limitPart * (lw[i] / lSum), dist: (l.value / a.price - 1) * 100, prob: low ? low.probBelow(l.value) : null }));
  const trigPart = rest - limitPart;
  const triggers = [
    { key: 'ema21', label: 'Tagesschluss über der 21-Tage-Linie (EMA 21)', value: ema21[n - 1], share: trigPart * 0.5, note: 'Die Linie bewegt sich mit dem Kurs; im Abwärtstrend sinkt sie mit.' },
    { key: 'sma50', label: 'Tagesschluss über der 50-Tage-Linie (SMA 50)', value: a.ma.sma50[n - 1], share: trigPart * 0.5, note: 'Zweite, stärkere Bestätigung der Wende.' },
  ];
  const label = buy >= 0.3 ? 'Deutlich kaufen' : buy >= 0.15 ? 'Teilkauf' : buy > 0.005 ? 'Kleiner Kauf, sonst abwarten' : 'Heute nicht kaufen';
  return { reg, inp, groups, score, contrib, weights, target, buy, guards, limits, triggers, label, investedFrac };
}

// ---------------- Historischer Test (nur kursbasierte Faktoren) ----------------
/**
 * Wendet die Zielquoten-Regel Tag für Tag auf die Vergangenheit an, nur mit dem Wissen des jeweiligen Tages.
 * Externe Risiken, Funding und 4h-Daten liegen historisch nicht vor und fehlen im Test.
 * Pro Startdatum (alle 30 Tage) wird ein Budget über 180 Tage investiert; am Ende wird der Rest zum Schlusskurs gekauft.
 * Vergleich: Komplettkauf am Start und wöchentlicher Sparplan über 180 Tage.
 */
export function backtest(candles, fng = [], { window = 180, step = 30 } = {}) {
  const C = candles.map((k) => k.c), n = C.length;
  const s200 = sma(C, 200), e21 = ema(C, 21);
  // 200-Wochen-Linie tagesgenau (nur abgeschlossene Wochen)
  const wk = []; const wIdx = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const dt = new Date(candles[i].t), ws = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    if (!wk.length || wk[wk.length - 1].t !== ws) wk.push({ t: ws, c: C[i] }); else wk[wk.length - 1].c = C[i];
    wIdx[i] = wk.length - 2; // letzte abgeschlossene Woche
  }
  const w200 = sma(wk.map((x) => x.c), 200);
  // RSI 14 (Wilder)
  const rsi = new Array(n).fill(null); { let g = 0, l = 0; for (let i = 1; i < n; i++) { const dd = C[i] - C[i - 1]; if (i <= 14) { g += Math.max(dd, 0); l += Math.max(-dd, 0); if (i === 14) { g /= 14; l /= 14; rsi[i] = 100 - 100 / (1 + g / (l || 1e-9)); } } else { g = (g * 13 + Math.max(dd, 0)) / 14; l = (l * 13 + Math.max(-dd, 0)) / 14; rsi[i] = 100 - 100 / (1 + g / (l || 1e-9)); } } }
  const fngMap = new Map(fng.map((f) => [new Date(f.t).toISOString().slice(0, 10), f.v]));
  const dayScore = (i) => {
    const reg = (() => { let cnt = 0; const raw = regimeAt(C, s200, i); for (let j = Math.max(31, i - 14); j <= i; j++) if (regimeAt(C, s200, j) === raw) cnt++; return cnt >= 10 ? raw : 'neutral'; })();
    const wi = wIdx[i];
    const inp = {
      mayer: s200[i] ? C[i] / s200[i] : null, w200ratio: wi >= 0 && w200[wi] ? C[i] / w200[wi] : null,
      fng: fngMap.get(new Date(candles[i].t).toISOString().slice(0, 10)) ?? null, funding: null, rsiD: rsi[i],
      dist200: s200[i] ? (C[i] / s200[i] - 1) * 100 : null, slope200: s200[i - 30] ? (s200[i] / s200[i - 30] - 1) * 100 : null,
      distEma21: e21[i] ? (C[i] / e21[i] - 1) * 100 : null, slopeEma21: e21[i - 5] ? (e21[i] / e21[i - 5] - 1) * 100 : null,
      short4h: null, ext: null,
    };
    return combine(factorGroups(inp), reg || 'neutral').score;
  };
  const first = s200.findIndex((x) => x !== null) + 31;
  const runs = [];
  for (let s = first; s + window < n; s += step) {
    let btc = 0, spent = 0;
    for (let dd = 0; dd < window; dd++) {
      const i = s + dd;
      const target = targetFromScore(dayScore(i));
      let buy = Math.max(0, target - spent);
      const chg = (C[i] / C[i - 1] - 1) * 100;
      if (chg <= -8) buy = Math.min(buy, 0.05);
      if (buy > 0) { btc += buy / C[i]; spent += buy; }
    }
    const endI = s + window - 1;
    if (spent < 1) { btc += (1 - spent) / C[endI]; }
    const costRule = 1 / btc;
    let dcaBtc = 0; const weeks = Math.floor(window / 7);
    for (let w = 0; w < weeks; w++) dcaBtc += (1 / weeks) / C[s + w * 7];
    const costDca = 1 / dcaBtc, costLump = C[s];
    const mn = Math.min(...C.slice(s, s + window));
    runs.push({ start: candles[s].t, vsLump: (costRule / costLump - 1) * 100, vsDca: (costRule / costDca - 1) * 100, overMin: (costRule / mn - 1) * 100, dcaOverMin: (costDca / mn - 1) * 100, lumpOverMin: (costLump / mn - 1) * 100, investedBeforeEnd: spent });
  }
  const q = (arr, p) => { const s2 = [...arr].sort((x, y) => x - y); return s2[Math.floor((s2.length - 1) * p)]; };
  const col = (k) => runs.map((r) => r[k]);
  return {
    runs,
    summary: runs.length ? {
      n: runs.length,
      vsLumpMedian: q(col('vsLump'), 0.5), vsDcaMedian: q(col('vsDca'), 0.5),
      beatDca: runs.filter((r) => r.vsDca < 0).length / runs.length, beatLump: runs.filter((r) => r.vsLump < 0).length / runs.length,
      overMinMedian: q(col('overMin'), 0.5), overMinWorst: Math.max(...col('overMin')),
      dcaOverMinMedian: q(col('dcaOverMin'), 0.5), dcaOverMinWorst: Math.max(...col('dcaOverMin')),
      lumpOverMinMedian: q(col('lumpOverMin'), 0.5), lumpOverMinWorst: Math.max(...col('lumpOverMin')),
      worstVsDca: Math.max(...col('vsDca')), bestVsDca: Math.min(...col('vsDca')),
      from: runs[0].start, to: runs[runs.length - 1].start,
    } : null,
  };
}
