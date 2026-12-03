// Akkumulation und Börsenbestände: Auswertung der frei verfügbaren On-Chain-Daten (CoinMetrics Community)
// und Abgleich mit Meldungen über "Akkumulation großer Adressen". Ohne DOM; Action und Browser nutzen es.
//
// Hinweis: Werte großer Adressen (Wale, "Accumulation Addresses") sind nur kostenpflichtig verfügbar.
// Frei verfügbar ist der BTC-Bestand auf Börsen. Fließen Coins dauerhaft von Börsen ab, wird eher gehortet;
// steigen die Bestände, liegen mehr Coins verkaufsbereit. Beides ist ein Indiz, kein Beweis.

// Richtung einer Meldung: berichtet sie von Käufen oder von Verkäufen großer Adressen?
const SELL = /shed|sell|sold|dump|offload|pull(s|ed)? back|distribut|take profit|profit-taking|verkauf|exit/i;
const BUY = /accumulat|akkumul|buy|bought|scoop|add(s|ed)?\b|absorb|stack|inflow|kauf/i;
export function newsDirection(titles) {
  let buy = 0, sell = 0;
  for (const t of titles) { if (SELL.test(t)) sell++; else if (BUY.test(t)) buy++; }
  return { buy, sell };
}

const val = (s, daysAgo) => { const i = s.length - 1 - daysAgo; return i >= 0 ? s[i][1] : null; };

/** series: [[t, BTC auf Börsen]], inflow/outflow: [[t, BTC]] (täglich). */
export function exchangeStats(series, inflow = [], outflow = []) {
  if (!series || series.length < 35) return null;
  const last = series[series.length - 1];
  const ch = (d) => { const v = val(series, d); return v ? { btc: Math.round(last[1] - v), pct: Math.round((last[1] / v - 1) * 1000) / 10 } : null; };
  // Einordnung der 30-Tage-Veränderung im Vergleich zu allen 30-Tage-Veränderungen des letzten Jahres
  const changes = [];
  for (let i = 30; i < series.length; i++) changes.push(series[i][1] / series[i - 30][1] - 1);
  const c30 = changes[changes.length - 1];
  const pctile = Math.round((changes.filter((x) => x <= c30).length / changes.length) * 100);
  const outMap = new Map(outflow.map(([t, v]) => [t, v]));
  const net = inflow.filter(([t]) => outMap.has(t)).map(([t, v]) => [t, v - outMap.get(t)]);
  const sumNet = (d) => (net.length >= d ? Math.round(net.slice(-d).reduce((a, [, v]) => a + v, 0)) : null);
  const c = ch(30);
  let signal, tone, text;
  if (c.pct <= -1 || pctile <= 20) { signal = 'accum'; tone = 'good'; text = 'Coins fließen von den Börsen ab: Anleger nehmen BTC eher in Eigenverwahrung (Akkumulation).'; }
  else if (c.pct >= 1 || pctile >= 80) { signal = 'distrib'; tone = 'serious'; text = 'Coins fließen auf die Börsen: Es liegen mehr BTC verkaufsbereit (eher Verteilung als Akkumulation).'; }
  else { signal = 'neutral'; tone = 'neutral'; text = 'Börsenbestände kaum verändert: kein klares Signal für Akkumulation oder Verkaufsdruck.'; }
  // Bestand und gemessene Flüsse können sich widersprechen (z. B. wenn Datenanbieter neue Börsenadressen zuordnen)
  const net30 = sumNet(30);
  const conflict = net30 !== null && Math.abs(net30) >= 5000 && Math.sign(net30) !== Math.sign(c.btc) && Math.abs(c.btc) >= 5000;
  if (conflict) { tone = 'neutral'; text += ` Aber: Die gemessenen Zu- und Abflüsse der letzten 30 Tage zeigen das Gegenteil (netto ${net30 > 0 ? '+' : ''}${net30.toLocaleString('de-DE')} BTC). Bestandssprünge können auch entstehen, wenn Datenanbieter Börsenadressen neu zuordnen. Das Signal ist daher unsicher.`; }
  return { date: last[0], level: Math.round(last[1]), ch7: ch(7), ch30: c, ch90: ch(90), pctile, net7: sumNet(7), net30, signal, tone, text, conflict };
}

/** Abgleich: Was melden die News, was zeigen die Daten? news: Ergebnis von scoreNarrative (Akkumulation). */
export function crossCheck(stats, news) {
  if (!stats) return null;
  if (!(news && news.p >= 5 && news.ratio >= 1.3)) return null;
  const d = news.dir;
  if (d && d.sell >= d.buy) return { tone: d.sell > d.buy ? 'serious' : 'neutral', text: `Viele Meldungen über große Adressen, aber gemischt: ${d.buy} berichten von Käufen, ${d.sell} von Verkäufen. Kein eindeutiges Bild.` };
  if (stats.conflict) return { tone: 'neutral', text: 'Meldungen über Akkumulation; die Börsendaten sind derzeit widersprüchlich und taugen nicht als Bestätigung.' };
  if (stats.signal === 'accum') return { tone: 'good', text: 'Meldungen über Akkumulation und Abflüsse von Börsen passen zusammen.' };
  if (stats.signal === 'distrib') return { tone: 'serious', text: 'Widerspruch: Meldungen sprechen von Akkumulation, die Börsenbestände steigen aber. Kennzahlen wie „Accumulation Addresses“ zählen auch Umbuchungen von Börsen, ETFs und Verwahrern mit, daher mit Vorsicht lesen.' };
  return { tone: 'neutral', text: 'Meldungen über Akkumulation, die Börsenbestände bestätigen das bisher nicht eindeutig.' };
}
