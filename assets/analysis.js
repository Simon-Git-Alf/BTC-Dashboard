// Gesamtauswertung: rechnet aus Kerzen, Fear & Greed, Derivate- und Sentimentdaten
// ein Gesamtbild. Ohne DOM, wird vom Browser und vom GitHub-Action-Skript genutzt.
import {
  sma, ema, rsi, stochRsi, macd, bollinger, atr, realizedVol, toWeekly, lastCross, last,
} from './indicators.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Lineare Abbildung eines Werts auf 0..100 (lo -> 0, hi -> 100).
const scale = (v, lo, hi) => clamp(((v - lo) / (hi - lo)) * 100, 0, 100);
const pct = (a, b) => (a / b - 1) * 100;
const de = (x, d) => x.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

export function oscillatorState(v, low, high) {
  if (v === null || v === undefined) return 'na';
  if (v >= high) return 'overbought';
  if (v <= low) return 'oversold';
  return 'neutral';
}

export const ZONES = [
  { max: 20, key: 'strong-buy', label: 'Stark überverkauft', action: 'Starke Kaufzone', tone: 'good' },
  { max: 40, key: 'buy', label: 'Leicht überverkauft', action: 'Kaufzone', tone: 'good' },
  { max: 60, key: 'neutral', label: 'Neutral', action: 'Halten / regulär sparen', tone: 'neutral' },
  { max: 80, key: 'sell', label: 'Leicht überkauft', action: 'Vorsicht / Teilgewinne erwägen', tone: 'serious' },
  { max: 101, key: 'strong-sell', label: 'Stark überkauft', action: 'Verkaufszone / Gewinne sichern', tone: 'critical' },
];

export const zoneFor = (score) => ZONES.find((z) => score < z.max);

export function fngLabelDe(v) {
  if (v === null || v === undefined) return 'k. A.';
  if (v < 25) return 'Extreme Angst';
  if (v < 45) return 'Angst';
  if (v <= 55) return 'Neutral';
  if (v <= 75) return 'Gier';
  return 'Extreme Gier';
}

export function analyze({ candles, fng = [], derivs = null, sentiment = null, community = null }) {
  const closes = candles.map((c) => c.c);
  const highs = candles.map((c) => c.h);
  const lows = candles.map((c) => c.l);
  const price = closes[closes.length - 1];
  const n = closes.length;

  const ma = {
    sma20: sma(closes, 20), sma50: sma(closes, 50), sma100: sma(closes, 100), sma200: sma(closes, 200),
    ema21: ema(closes, 21), ema50: ema(closes, 50), ema200: ema(closes, 200),
    sma111: sma(closes, 111), sma350: sma(closes, 350),
  };
  const weekly = toWeekly(candles);
  const wCloses = weekly.map((w) => w.c);
  const sma200w = sma(wCloses, 200);
  const rsiD = rsi(closes, 14);
  const rsiW = rsi(wCloses, 14);
  const st = stochRsi(closes);
  const m = macd(closes);
  const bb = bollinger(closes);
  const atr14 = atr(highs, lows, closes);
  const vol30 = realizedVol(closes, 30);

  const v = {
    price,
    change24h: n > 1 ? pct(price, closes[n - 2]) : null,
    change7d: n > 7 ? pct(price, closes[n - 8]) : null,
    change30d: n > 30 ? pct(price, closes[n - 31]) : null,
    change1y: n > 365 ? pct(price, closes[n - 366]) : null,
    rsiD: last(rsiD), rsiW: last(rsiW),
    stochK: last(st.k), stochD: last(st.d),
    macd: last(m.line), macdSignal: last(m.signal), macdHist: last(m.hist),
    macdHistPrev: m.hist[n - 2] ?? null,
    bbUpper: last(bb.upper), bbLower: last(bb.lower), bbMid: last(bb.mid),
    atr: last(atr14), vol30,
    sma200w: last(sma200w),
  };
  v.bbPctB = v.bbUpper !== null ? ((price - v.bbLower) / (v.bbUpper - v.bbLower)) * 100 : null;
  v.bbWidth = v.bbUpper !== null ? ((v.bbUpper - v.bbLower) / v.bbMid) * 100 : null;

  const averages = [
    ['SMA 20', 'sma20', 'kurzfristig'], ['EMA 21', 'ema21', 'kurzfristig'],
    ['SMA 50', 'sma50', 'mittelfristig'], ['EMA 50', 'ema50', 'mittelfristig'],
    ['SMA 100', 'sma100', 'mittelfristig'], ['SMA 200', 'sma200', 'langfristig'],
    ['EMA 200', 'ema200', 'langfristig'],
  ].map(([label, key, horizon]) => {
    const val = last(ma[key]);
    return { label, key, horizon, value: val, dist: val ? pct(price, val) : null };
  });
  averages.push({ label: 'SMA 200 Wochen', key: 'sma200w', horizon: 'Zyklus', value: v.sma200w, dist: v.sma200w ? pct(price, v.sma200w) : null });

  const s50 = last(ma.sma50), s200 = last(ma.sma200);
  const cross = lastCross(ma.sma50, ma.sma200);
  const crossInfo = cross ? {
    type: cross.type === 'up' ? 'Golden Cross' : 'Death Cross',
    daysAgo: n - 1 - cross.index,
    date: candles[cross.index].t,
  } : null;

  const mayer = s200 ? price / s200 : null;
  const piRatio = last(ma.sma111) && last(ma.sma350) ? last(ma.sma111) / (2 * last(ma.sma350)) : null;
  const ath = Math.max(...highs);
  const athIdx = highs.indexOf(ath);
  const drawdown = pct(price, ath);
  const fngNow = fng.length ? fng[fng.length - 1].v : null;

  // --- Überhitzungs-Score (0 = stark überverkauft, 100 = stark überkauft) ---
  // Gewichte: Zyklus/Bewertung und mittelfristige Oszillatoren stärker als sehr kurzfristige Signale.
  const parts = [
    { key: 'rsiD', label: 'RSI 14 (Tag)', w: 1.5, s: v.rsiD !== null ? scale(v.rsiD, 25, 80) : null, raw: v.rsiD },
    { key: 'rsiW', label: 'RSI 14 (Woche)', w: 1.5, s: v.rsiW !== null ? scale(v.rsiW, 35, 85) : null, raw: v.rsiW },
    { key: 'stoch', label: 'Stoch RSI', w: 0.5, s: v.stochK, raw: v.stochK },
    { key: 'bb', label: 'Bollinger %B', w: 0.75, s: v.bbPctB !== null ? clamp(v.bbPctB, 0, 100) : null, raw: v.bbPctB },
    { key: 'mayer', label: 'Mayer Multiple', w: 1.5, s: mayer ? scale(mayer, 0.7, 2.2) : null, raw: mayer },
    { key: 'w200', label: 'Kurs / 200-Wochen-Linie', w: 1.25, s: v.sma200w ? scale(price / v.sma200w, 1, 3.5) : null, raw: v.sma200w ? price / v.sma200w : null },
    { key: 'pi', label: 'Pi Cycle Verhältnis', w: 1, s: piRatio ? scale(piRatio, 0.45, 1) : null, raw: piRatio },
    { key: 'd50', label: 'Abstand zur SMA 50', w: 0.75, s: s50 ? scale(pct(price, s50), -20, 20) : null, raw: s50 ? pct(price, s50) : null },
    { key: 'fng', label: 'Fear & Greed', w: 1.25, s: fngNow, raw: fngNow },
  ];
  if (derivs && derivs.fundingRate !== null && derivs.fundingRate !== undefined) {
    // Funding pro 8h: -0,01 % sehr negativ, +0,05 % sehr hoch
    parts.push({ key: 'funding', label: 'Funding Rate', w: 0.75, s: scale(derivs.fundingRate * 100, -0.01, 0.05), raw: derivs.fundingRate * 100 });
  }
  const used = parts.filter((p) => p.s !== null && p.s !== undefined && !Number.isNaN(p.s));
  const wSum = used.reduce((a, p) => a + p.w, 0);
  const heat = wSum ? used.reduce((a, p) => a + p.s * p.w, 0) / wSum : 50;

  // --- Trend-Score (-100 bärisch bis +100 bullisch) ---
  const trendParts = [
    { label: 'Kurs über SMA 200', ok: s200 ? price > s200 : null, w: 2 },
    { label: 'SMA 50 über SMA 200', ok: s50 && s200 ? s50 > s200 : null, w: 2 },
    { label: 'Kurs über SMA 50', ok: s50 ? price > s50 : null, w: 1.5 },
    { label: 'Kurs über EMA 21', ok: last(ma.ema21) ? price > last(ma.ema21) : null, w: 1 },
    { label: 'MACD über Signallinie', ok: v.macdHist !== null ? v.macdHist > 0 : null, w: 1 },
    { label: 'SMA 200 steigt (30 Tage)', ok: ma.sma200[n - 31] ? s200 > ma.sma200[n - 31] : null, w: 1.5 },
  ];
  const tUsed = trendParts.filter((t) => t.ok !== null);
  const tSum = tUsed.reduce((a, t) => a + t.w, 0);
  const trend = tSum ? (tUsed.reduce((a, t) => a + (t.ok ? t.w : -t.w), 0) / tSum) * 100 : 0;
  const trendLabel = trend >= 50 ? 'Klarer Aufwärtstrend' : trend >= 15 ? 'Leichter Aufwärtstrend'
    : trend > -15 ? 'Seitwärts / unklar' : trend > -50 ? 'Leichter Abwärtstrend' : 'Klarer Abwärtstrend';

  const zone = zoneFor(heat);

  // --- Signale ---
  const signals = [];
  const add = (type, text) => signals.push({ type, text });
  if (v.rsiD !== null) {
    if (v.rsiD < 30) add('buy', `RSI (Tag) bei ${de(v.rsiD, 0)}: überverkauft, oft Nähe kurzfristiger Tiefs.`);
    else if (v.rsiD > 70) add('sell', `RSI (Tag) bei ${de(v.rsiD, 0)}: überkauft, Rücksetzer wahrscheinlicher.`);
  }
  if (v.rsiW !== null) {
    if (v.rsiW < 40) add('buy', `Wochen-RSI bei ${de(v.rsiW, 0)}: historisch eher Akkumulationsbereich.`);
    else if (v.rsiW > 80) add('sell', `Wochen-RSI bei ${de(v.rsiW, 0)}: Werte über 80 traten historisch nahe Zyklushochs auf.`);
  }
  if (v.macdHist !== null && v.macdHistPrev !== null) {
    if (v.macdHist > 0 && v.macdHistPrev <= 0) add('buy', 'MACD hat die Signallinie frisch nach oben gekreuzt.');
    if (v.macdHist < 0 && v.macdHistPrev >= 0) add('sell', 'MACD hat die Signallinie frisch nach unten gekreuzt.');
  }
  if (crossInfo && crossInfo.daysAgo <= 30) {
    add(crossInfo.type === 'Golden Cross' ? 'buy' : 'sell', `${crossInfo.type} (SMA 50 / SMA 200) vor ${crossInfo.daysAgo} Tagen.`);
  }
  if (v.bbPctB !== null) {
    if (v.bbPctB < 0) add('buy', 'Kurs unter dem unteren Bollinger-Band.');
    if (v.bbPctB > 100) add('sell', 'Kurs über dem oberen Bollinger-Band.');
  }
  if (v.bbWidth !== null && v.bbWidth < 8) add('info', `Bollinger-Bänder sehr eng (${de(v.bbWidth, 1)} %): größere Bewegung kündigt sich oft an, Richtung offen.`);
  if (mayer !== null) {
    if (mayer < 0.8) add('buy', `Mayer Multiple ${de(mayer, 2)}: historisch sehr günstiger Bereich.`);
    else if (mayer > 2.4) add('sell', `Mayer Multiple ${de(mayer, 2)}: historisch überhitzt.`);
  }
  if (v.sma200w && price < v.sma200w * 1.1) add('buy', 'Kurs nahe oder unter der 200-Wochen-Linie: historisch starke Kaufgelegenheit.');
  if (piRatio !== null && piRatio > 0.95) add('sell', 'Pi-Cycle-Top-Indikator kurz vor dem Kreuzen: historisch Signal für Zyklushochs.');
  if (fngNow !== null) {
    if (fngNow <= 20) add('buy', `Fear & Greed bei ${fngNow} (Extreme Angst): antizyklisch oft gute Einstiege.`);
    if (fngNow >= 80) add('sell', `Fear & Greed bei ${fngNow} (Extreme Gier): Euphorie, erhöhte Rückschlaggefahr.`);
  }
  if (derivs && derivs.fundingRate !== null && derivs.fundingRate !== undefined) {
    const f = derivs.fundingRate * 100;
    if (f > 0.03) add('sell', `Funding Rate hoch (${de(f, 3)} %): viele gehebelte Longs, Gefahr von Long-Liquidationen.`);
    if (f < 0) add('buy', `Funding Rate negativ (${de(f, 3)} %): Markt short-lastig, Short-Squeeze möglich.`);
  }

  // --- Unterstützungen / Widerstände ---
  const levels = [
    { label: 'Unteres Bollinger-Band', value: v.bbLower },
    { label: 'SMA 50', value: s50 },
    { label: 'SMA 200', value: s200 },
    { label: '200-Wochen-Linie', value: v.sma200w },
    { label: 'Oberes Bollinger-Band', value: v.bbUpper },
    { label: 'Allzeithoch (Datenzeitraum)', value: ath },
    { label: 'Tief 30 Tage', value: Math.min(...lows.slice(-30)) },
    { label: 'Hoch 30 Tage', value: Math.max(...highs.slice(-30)) },
  ].filter((l) => l.value)
    .map((l) => ({ ...l, dist: pct(l.value, price), side: l.value < price ? 'support' : 'resistance' }));
  const supports = levels.filter((l) => l.side === 'support').sort((a, b) => b.value - a.value);
  const resistances = levels.filter((l) => l.side === 'resistance').sort((a, b) => a.value - b.value);

  // --- Empfehlung ---
  const rec = recommendation(heat, trend, zone);

  return {
    price, values: v, ma, weekly, sma200w, rsiD, rsiW, macdSeries: m, bb, averages,
    crossInfo, mayer, piRatio, ath, athDate: candles[athIdx].t, drawdown,
    fngNow, heat, heatParts: parts, zone, trend, trendLabel, trendParts, signals,
    supports, resistances, rec, derivs, sentiment, community,
    sentimentSummary: summarizeSentiment({ fng, sentiment, community, derivs }),
  };
}

function recommendation(heat, trend, zone) {
  const up = trend >= 15, down = trend <= -15;
  let text;
  if (heat < 20) {
    text = down
      ? 'Indikatoren zeigen deutliche Überverkauftheit bei schwachem Trend. Historisch gute Phase, um gestaffelt (in Tranchen) zu kaufen; ein Boden kann aber noch tiefer liegen.'
      : 'Stark überverkauft, während der Trend intakt ist. Historisch eine der attraktivsten Einstiegskonstellationen.';
  } else if (heat < 40) {
    text = down
      ? 'Leicht überverkauft im Abwärtstrend. Sparplan fortsetzen oder leicht erhöhen, große Einzelkäufe eher in Tranchen aufteilen.'
      : 'Leicht überverkauft bei stabilem oder steigendem Trend. Rücksetzer bieten sich für Zukäufe an.';
  } else if (heat < 60) {
    text = up
      ? 'Neutrale Bewertung im Aufwärtstrend. Positionen halten, regulär weiter sparen, keine Eile.'
      : down
        ? 'Neutrale Bewertung, aber schwacher Trend. Abwarten, regulär sparen, Kaufzonen weiter unten im Blick behalten.'
        : 'Neutrale Lage ohne klare Richtung. Halten und regulär sparen.';
  } else if (heat < 80) {
    text = up
      ? 'Markt läuft heiß, Trend aber stark. Nicht hinterherkaufen, Stop-Marken nachziehen und erste Teilgewinne erwägen.'
      : 'Erhöhte Bewertung bei schwächelndem Trend. Neue Käufe zurückstellen, Teilgewinne erwägen.';
  } else {
    text = 'Viele Indikatoren im überkauften Bereich. Historisch Phasen, in denen Gewinnmitnahmen sinnvoll waren; neue Käufe meiden.';
  }
  return { headline: zone.action, text };
}

// Regelbasiertes Kurz-Statement zum Sentiment (wird genutzt, wenn kein KI-Statement vorliegt).
export function summarizeSentiment({ fng = [], sentiment = null, community = null, derivs = null }) {
  const bits = [];
  const scores = [];
  const fNow = fng.length ? fng[fng.length - 1].v : null;
  if (fNow !== null) {
    scores.push(fNow);
    const week = fng.length > 7 ? fng[fng.length - 8].v : null;
    let s = `Der Fear & Greed Index steht bei ${fNow} (${fngLabelDe(fNow)})`;
    if (week !== null) {
      const d = fNow - week;
      s += Math.abs(d) < 5 ? ', kaum verändert zur Vorwoche' : d > 0 ? `, ${d} Punkte mehr als vor einer Woche` : `, ${-d} Punkte weniger als vor einer Woche`;
    }
    bits.push(s + '.');
  }
  if (sentiment && typeof sentiment.score === 'number') {
    scores.push(sentiment.score);
    const t = sentiment.score >= 60 ? 'überwiegend positiv' : sentiment.score <= 40 ? 'überwiegend negativ' : 'gemischt';
    bits.push(`Schlagzeilen und Foren-Beiträge der letzten 24 Stunden sind ${t} (${de(sentiment.score, 0)}/100).`);
  }
  if (sentiment && sentiment.stocktwits && sentiment.stocktwits.bull + sentiment.stocktwits.bear > 0) {
    const r = sentiment.stocktwits.bull / (sentiment.stocktwits.bull + sentiment.stocktwits.bear) * 100;
    scores.push(r);
    bits.push(`Auf Stocktwits sind ${de(r, 0)} % der markierten Beiträge bullisch.`);
  }
  if (community && community.upPct !== null && community.upPct !== undefined) {
    scores.push(community.upPct);
    bits.push(`Bei CoinGecko stimmen ${de(community.upPct, 0)} % der Nutzer positiv ab.`);
  }
  if (derivs && derivs.longShort) {
    bits.push(`Long/Short-Verhältnis der Binance-Konten: ${de(derivs.longShort, 2)}.`);
  }
  const score = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const label = score === null ? 'k. A.' : score < 25 ? 'Sehr ängstlich' : score < 45 ? 'Vorsichtig' : score <= 55 ? 'Neutral' : score <= 75 ? 'Optimistisch' : 'Euphorisch';
  let take = '';
  if (score !== null) {
    take = score < 35 ? 'Die Stimmung ist gedrückt; antizyklisch betrachtet eher ein Umfeld für Käufer.'
      : score > 70 ? 'Die Stimmung ist euphorisch; antizyklisch ist hier Vorsicht angebracht.'
        : 'Die Stimmung gibt aktuell kein starkes Kontrasignal.';
  }
  return { score, label, statement: [...bits, take].filter(Boolean).join(' ') };
}
