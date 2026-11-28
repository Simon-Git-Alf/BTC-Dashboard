// Kurzfristige Signale (4-Stunden-Basis) und Einordnung der Wettmärkte.
// Reine Rechenfunktionen ohne DOM.
import { ema, rsi, macd, last } from './indicators.js';

const pct = (a, b) => (a / b - 1) * 100;
const de = (x, d = 0) => x.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (x) => `${de(Math.round(x))} $`;

// Standardnormalverteilung (Abramowitz/Stegun 26.2.17, Fehler < 1e-7)
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
}

/**
 * Kurzfrist-Kompass. c4 = 4h-Kerzen, a = Tagesanalyse (analyze()), fng = Fear&Greed-Reihe,
 * derivs = Derivatedaten, implied = implizite Kursverteilung aus Wettmärkten (oder null).
 */
export function shortTerm(c4, a, { fng = [], derivs = null, implied = null } = {}) {
  const closes = c4.map((k) => k.c);
  const n = closes.length;
  const price = closes[n - 1];
  const e9 = ema(closes, 9), e21 = ema(closes, 21);
  const r = rsi(closes, 14);
  const m = macd(closes);
  const signals = [];
  const add = (label, score, value, detail) => signals.push({ label, score, value, detail });

  // 1) Trend 4h: EMA 9 vs. EMA 21, seit wie vielen Kerzen
  if (last(e9) !== null && last(e21) !== null) {
    const up = last(e9) > last(e21);
    let k = 0;
    for (let i = n - 1; i > 0 && e9[i] !== null && e21[i] !== null && (e9[i] > e21[i]) === up; i--) k++;
    const above = price > last(e21);
    add('Trend 4h (EMA 9/21)', up ? (above ? 2 : 1) : (above ? -1 : -2), up ? 'aufwärts' : 'abwärts',
      `EMA 9 ${up ? 'über' : 'unter'} EMA 21 seit ${k} Kerzen (${de(k * 4)} Std.), Kurs ${above ? 'über' : 'unter'} EMA 21.`);
  }
  // 2) Momentum 4h: MACD-Histogramm
  const h = m.hist[n - 1], hp = m.hist[n - 2];
  if (h !== null && hp !== null) {
    const rising = h > hp;
    add('Momentum 4h (MACD)', h > 0 ? (rising ? 2 : 1) : (rising ? -1 : -2), h > 0 ? 'positiv' : 'negativ',
      `Histogramm ${h > 0 ? 'über' : 'unter'} null und ${rising ? 'steigend' : 'fallend'}.`);
  }
  // 3) RSI 4h (Überdehnung, antizyklisch)
  const rv = last(r);
  if (rv !== null) {
    const sc = rv < 25 ? 2 : rv < 35 ? 1 : rv > 75 ? -2 : rv > 65 ? -1 : 0;
    add('RSI 4h', sc, de(rv, 0), rv < 35 ? 'Kurzfristig überverkauft, Gegenbewegung wahrscheinlicher.' : rv > 65 ? 'Kurzfristig überkauft, Rücksetzer wahrscheinlicher.' : 'Im neutralen Bereich.');
  }
  // 4) Tagestrend: Kurs vs. EMA 21 (Tag)
  const e21d = last(a.ma.ema21);
  if (e21d) {
    const d = pct(price, e21d);
    add('Tagestrend (EMA 21)', d > 3 ? 2 : d > 0 ? 1 : d > -3 ? -1 : -2, `${d > 0 ? '+' : ''}${de(d, 1)} %`, `Kurs ${d > 0 ? 'über' : 'unter'} der 21-Tage-Linie bei ${usd(e21d)}.`);
  }
  // 5) Kursdynamik 24h / 7 Tage
  if (n > 42) {
    const d1 = pct(price, closes[n - 7]), d7 = pct(price, closes[n - 43]);
    const sc = (d1 > 2 ? 1 : d1 < -2 ? -1 : 0) + (d7 > 5 ? 1 : d7 < -5 ? -1 : 0);
    add('Kursdynamik', sc, `${d1 > 0 ? '+' : ''}${de(d1, 1)} % / ${d7 > 0 ? '+' : ''}${de(d7, 1)} %`, '24 Stunden / 7 Tage.');
  }
  // 6) Funding (Positionierung, antizyklisch)
  if (derivs && derivs.fundingRate !== null && derivs.fundingRate !== undefined) {
    const f = derivs.fundingRate * 100;
    add('Funding Rate', f < -0.005 ? 1 : f > 0.03 ? -1 : 0, `${de(f, 4)} %`, f < -0.005 ? 'Shorts zahlen, Short-Squeeze möglich.' : f > 0.03 ? 'Longs überhebelt, Liquidationsrisiko.' : 'Keine extreme Positionierung.');
  }
  // 7) Fear & Greed Extreme (antizyklisch)
  const fv = fng.length ? fng[fng.length - 1].v : null;
  if (fv !== null) add('Fear & Greed (Extreme)', fv <= 15 ? 1 : fv >= 85 ? -1 : 0, String(fv), fv <= 15 ? 'Extreme Angst geht oft kurzfristigen Erholungen voraus.' : fv >= 85 ? 'Extreme Gier geht oft Rücksetzern voraus.' : 'Kein Extrem.');
  // 8) Wettmarkt-Erwartung
  if (implied && implied.median) {
    const d = pct(implied.median, price);
    add('Wettmarkt-Median', d > 1.5 ? 1 : d < -1.5 ? -1 : 0, usd(implied.median), `Median für ${implied.dateLabel}, ${d > 0 ? '+' : ''}${de(d, 1)} % zum aktuellen Kurs.`);
  }

  const max = signals.length * 2;
  const score = max ? Math.round((signals.reduce((s, x) => s + x.score, 0) / max) * 100) : 0;
  const label = score >= 40 ? 'Bullisch' : score >= 15 ? 'Leicht bullisch' : score > -15 ? 'Neutral' : score > -40 ? 'Leicht bärisch' : 'Bärisch';

  // Statistische Spanne (±1 Standardabweichung, ca. 68 %) aus 30-Tage-Volatilität
  const sigmaDay = a.values.vol30 ? a.values.vol30 / 100 / Math.sqrt(365) : null;
  const range = (days) => (sigmaDay ? { lo: price * Math.exp(-sigmaDay * Math.sqrt(days)), hi: price * Math.exp(sigmaDay * Math.sqrt(days)) } : null);
  const last42 = c4.slice(-42);
  return {
    price, score, label, signals,
    range1: range(1), range7: range(7),
    swingHigh: Math.max(...last42.map((k) => k.h)), swingLow: Math.min(...last42.map((k) => k.l)),
    e9, e21,
  };
}

// Implizite Kursverteilung aus einem "Bitcoin above ___ on <Datum>"-Event (P(Kurs > Marke)).
export function impliedFromAbove(event) {
  if (!event) return null;
  const pts = event.markets.map((m) => ({ L: parseFloat(String(m.label).replace(/[^\d.]/g, '')), p: m.prob / 100 }))
    .filter((x) => Number.isFinite(x.L) && x.L > 0).sort((a, b) => a.L - b.L);
  if (pts.length < 3) return null;
  for (let i = 1; i < pts.length; i++) pts[i].p = Math.min(pts[i].p, pts[i - 1].p); // monoton fallend erzwingen
  const at = (q) => { // Marke, bei der P(Kurs > L) = q
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.p >= q && b.p <= q) return a.p === b.p ? (a.L + b.L) / 2 : a.L + ((a.p - q) / (a.p - b.p)) * (b.L - a.L);
    }
    return null;
  };
  const end = event.end ? new Date(event.end) : null;
  return {
    median: at(0.5), p25: at(0.75), p75: at(0.25), end,
    dateLabel: end ? end.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) : 'den Stichtag',
    title: event.title,
  };
}

// Wahrscheinlichkeit, dass eine Marke bis T berührt wird (Brownsche Bewegung ohne Drift, Spiegelungsprinzip).
export function touchProb(S, B, sigmaYear, years) {
  if (!(sigmaYear > 0) || !(years > 0)) return null;
  const z = Math.abs(Math.log(B / S)) / (sigmaYear * Math.sqrt(years));
  return Math.min(1, 2 * normCdf(-z));
}

/**
 * Einordnung der Wettmärkte: Markt-Wahrscheinlichkeit vs. Volatilitätsmodell für Tief-/Hochmarken.
 * Liefert Tabellenzeilen und Kernaussagen.
 */
export function predictionView(pred, a) {
  if (!pred) return null;
  const S = a.price, sigma = a.values.vol30 ? a.values.vol30 / 100 : null;
  const now = Date.now();
  const rows = [];
  const yearEnd = Date.UTC(new Date().getUTCFullYear(), 11, 31, 23, 59);
  const pushLadder = (src, e, markets, endTs, kind) => {
    const T = (endTs - now) / (365 * 864e5);
    for (const m of markets) {
      const B = m.strike ?? m.level;
      if (!B || !m.dir) continue;
      if ((m.dir === 'down' && B >= S) || (m.dir === 'up' && B <= S)) continue; // Marke liegt bereits auf der anderen Seite
      if (m.prob < 2 || m.prob >= 99.5) continue; // Kleinstwerte sind meist nur Mindestpreise im Orderbuch
      const model = touchProb(S, B, sigma, T);
      rows.push({ src, kind, dir: m.dir, level: B, market: m.prob, model: model === null ? null : model * 100, end: endTs, dist: pct(B, S) });
    }
  };
  for (const e of pred.kalshi || []) {
    const endTs = e.end ? Date.parse(e.end) : yearEnd;
    pushLadder('Kalshi', e, e.markets, endTs, e.kind);
  }
  for (const e of pred.polymarket || []) {
    if (/above .* on|price on/i.test(e.title)) continue; // Stichtagsmärkte separat
    pushLadder('Polymarket', e, e.markets.map((m) => ({ ...m, level: m.level })), e.end ? Date.parse(e.end) : yearEnd, e.title);
  }
  rows.sort((x, y) => (x.dir === y.dir ? (x.dir === 'down' ? y.level - x.level : x.level - y.level) : x.dir === 'down' ? -1 : 1));
  rows.forEach((r) => {
    const d = r.model === null ? null : r.market - r.model;
    // Abweichung zählt, wenn sie absolut groß ist oder der Markt ein Vielfaches des Modells einpreist
    const higher = d !== null && (d > 10 || (d > 3 && r.market > r.model * 2));
    const lower = d !== null && (d < -10 || (d < -3 && r.model > r.market * 2));
    r.verdict = d === null ? 'k. A.' : higher ? (r.dir === 'down' ? 'Markt pessimistischer' : 'Markt optimistischer') : lower ? (r.dir === 'down' ? 'Markt gelassener' : 'Markt skeptischer') : 'im Einklang';
  });

  // Kernaussage: Tiefmarke mit Markt-Wahrscheinlichkeit am nächsten an 50 %
  const downs = rows.filter((r) => r.dir === 'down');
  const key = downs.length ? downs.reduce((b, r) => (Math.abs(r.market - 50) < Math.abs(b.market - 50) ? r : b)) : null;
  const points = [];
  if (key) {
    const days = Math.max(1, Math.round((key.end - now) / 864e5));
    points.push(`Die Wettmärkte sehen ${de(key.market, 0)} % Wahrscheinlichkeit für einen Kurs unter ${usd(key.level)} in den nächsten ${days} Tagen (${key.src}). Allein aus der aktuellen Schwankungsbreite (${de(a.values.vol30, 0)} % p. a.) ergäben sich ${key.model === null ? 'k. A.' : `${de(key.model, 0)} %`}: ${key.verdict === 'im Einklang' ? 'der Markt preist also ungefähr das ein, was die Volatilität hergibt' : key.verdict === 'Markt pessimistischer' ? 'der Markt erwartet also mehr Abwärtsdruck, als die Volatilität allein nahelegt' : 'der Markt ist also gelassener, als die Volatilität allein nahelegt'}.`);
    const between = a.supports.filter((s) => s.value < S && s.value > key.level * 0.97).map((s) => `${s.label} (${usd(s.value)})`);
    const w200 = a.values.sma200w;
    const w200txt = !w200 ? '' : w200 > S
      ? ` Der Kurs liegt bereits ${de(pct(S, w200) * -1, 1)} % unter der 200-Wochen-Linie (${usd(w200)}). Das kam historisch nur in ausgeprägten Bärenmärkten vor (etwa 2018 und 2022), teils über viele Monate.`
      : ` Die 200-Wochen-Linie, in früheren Zyklen nahe an den Tiefs, liegt bei ${usd(w200)} (${de(pct(w200, S), 1)} %).`;
    points.push(`Technisch liegt ${usd(key.level)} ${de(Math.abs(key.dist), 1)} % unter dem aktuellen Kurs.${between.length ? ` Auf dem Weg dorthin bzw. knapp darunter liegen ${between.join(', ')}.` : ' Auf dem Weg dorthin liegen keine der im Dashboard berechneten Unterstützungen.'}${w200txt}`);
    const heat = a.heat;
    if (heat < 40) points.push(`Gleichzeitig zeigen die Indikatoren eine überverkaufte Lage (Score ${de(heat, 0)}). Das ist kein Widerspruch zu den Wettmärkten: Überverkauft heißt nicht, dass der Boden erreicht ist. In Bärenmärkten können überverkaufte Phasen lange anhalten, tiefere Tiefs sind möglich. Antizyklisch spricht die Lage für gestaffelte Käufe, das Abwärtsrisiko bis ${usd(key.level)} und darunter bleibt aber real.`);
    else if (heat > 60) points.push(`Die Indikatoren zeigen eine überhitzte Lage (Score ${de(heat, 0)}); ein Rückfall Richtung ${usd(key.level)} würde dazu passen.`);
    else points.push(`Die Indikatoren sind neutral (Score ${de(heat, 0)}); die Einschätzung der Wettmärkte ist damit vor allem eine Volatilitätsfrage.`);
  }
  const tail = downs.filter((r) => r.verdict === 'Markt pessimistischer' && r.dist < -20);
  if (tail.length >= 2) {
    const lo = Math.max(...tail.map((r) => r.level));
    points.push(`Bei tiefen Marken (unter ${usd(lo)} und darunter) preisen die Wettmärkte deutlich mehr Risiko ein als das Volatilitätsmodell. Sie rechnen also mit plötzlichen Crash-Szenarien, wie sie bei Bitcoin historisch mehrfach vorkamen (dicke Ränder), etwa durch Zwangsverkäufe oder ein Makro-Ereignis aus dem Risiko-Radar.`);
  }
  const ups = rows.filter((r) => r.dir === 'up');
  if (ups.length) {
    const u = ups[0];
    points.push(`Nach oben: ${de(u.market, 1)} % für über ${usd(u.level)} (${u.src}); das Volatilitätsmodell ergäbe ${u.model === null ? 'k. A.' : `${de(u.model, 1)} %`} (${u.verdict}).`);
  }
  return { rows, points, sigma };
}
