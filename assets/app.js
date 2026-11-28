import { getCandles, getFearGreed, getDerivatives, getCommunity, getJSON, CANDLE_SOURCES } from './sources.js';
import { analyze, oscillatorState, fngLabelDe } from './analysis.js';
import { lineChart } from './charts.js';

const $ = (id) => document.getElementById(id);
const nf = (d = 0) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (v, d = 0) => (v === null || v === undefined ? 'k. A.' : `${nf(d).format(v)} $`);
const eur = (v) => `${nf(0).format(v)} €`;
const num = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? 'k. A.' : nf(d).format(v));
const signed = (v, d = 1) => (v === null || v === undefined ? 'k. A.' : `${v > 0 ? '+' : ''}${nf(d).format(v)} %`);
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateTime = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });

const STATE_DE = { overbought: ['Überkauft', 'critical'], oversold: ['Überverkauft', 'good'], neutral: ['Neutral', 'neutral'], na: ['k. A.', 'neutral'] };
const status = [];

async function loadAll() {
  const cached = getJSON('data/market.json').catch(() => null);
  const sentimentP = getJSON('data/sentiment.json').catch(() => null);

  let candleRes = null;
  try {
    candleRes = await getCandles(CANDLE_SOURCES.filter(([n]) => n !== 'CoinGecko'), (n, e) => status.push({ name: n, ok: false, error: e }));
    status.push({ name: `Kurs: ${candleRes.source}`, ok: true });
  } catch {
    const c = await cached;
    if (c && c.candles) {
      candleRes = { source: `Zwischenspeicher (${dateTime.format(new Date(c.updated))})`, candles: c.candles.map(([t, o, h, l, cl, v]) => ({ t, o, h, l, c: cl, v })) };
      status.push({ name: 'Kurs: Zwischenspeicher der täglichen Action', ok: true });
    } else {
      candleRes = await getCandles(CANDLE_SOURCES.filter(([n]) => n === 'CoinGecko'));
      status.push({ name: 'Kurs: CoinGecko (nur 365 Tage, ohne 200W-Linie)', ok: true });
    }
  }

  const [fngR, derivR, comR, sentiment] = await Promise.allSettled([getFearGreed(400), getDerivatives(), getCommunity(), sentimentP]);
  let fng = [];
  if (fngR.status === 'fulfilled') { fng = fngR.value; status.push({ name: 'Fear & Greed: alternative.me', ok: true }); }
  else {
    const c = await cached;
    if (c && c.fng) { fng = c.fng; status.push({ name: 'Fear & Greed: Zwischenspeicher', ok: true }); }
    else status.push({ name: 'Fear & Greed', ok: false, error: fngR.reason && fngR.reason.message });
  }
  const derivs = derivR.status === 'fulfilled' ? derivR.value : null;
  status.push(derivs ? { name: 'Derivate: Binance Futures', ok: true } : { name: 'Derivate: Binance Futures', ok: false, error: derivR.reason && derivR.reason.message });
  const community = comR.status === 'fulfilled' ? comR.value : null;
  status.push(community ? { name: 'CoinGecko', ok: true } : { name: 'CoinGecko', ok: false, error: comR.reason && comR.reason.message });
  const sent = sentiment.status === 'fulfilled' ? sentiment.value : null;
  status.push(sent ? { name: `Sentiment-Datei (${dateTime.format(new Date(sent.updated))})`, ok: true } : { name: 'Sentiment-Datei (data/sentiment.json)', ok: false, error: 'nicht vorhanden' });

  // Laufende Tageskerze mit aktuellem Markpreis aktualisieren, falls neuer
  if (derivs && derivs.markPrice) {
    const lastC = candleRes.candles[candleRes.candles.length - 1];
    if (Date.now() - lastC.t < 864e5) {
      lastC.c = derivs.markPrice;
      lastC.h = Math.max(lastC.h, lastC.c);
      lastC.l = Math.min(lastC.l, lastC.c);
    }
  }
  return { candles: candleRes.candles, source: candleRes.source, fng, derivs, community, sentiment: sent };
}

function chip(node, text, tone) {
  node.textContent = text;
  node.className = `chip ${tone}`;
}

function renderHeader(a, d) {
  $('price').textContent = usd(a.price);
  const sub = [`<span class="${cls(a.values.change24h)}">${signed(a.values.change24h, 2)}</span> zum Vortag`];
  if (d.community && d.community.priceEur) sub.push(eur(d.community.priceEur));
  $('price-sub').innerHTML = sub.join(' · ');
  $('updated').textContent = `Stand ${dateTime.format(new Date())} · Kursdaten: ${d.source}`;
}

function renderHero(a) {
  $('heat-value').textContent = Math.round(a.heat);
  chip($('heat-zone'), a.zone.label, a.zone.tone);
  $('heat-marker').style.left = `${a.heat}%`;
  $('trend-label').textContent = a.trendLabel;
  $('trend-list').innerHTML = a.trendParts.filter((t) => t.ok !== null)
    .map((t) => `<li><span class="${t.ok ? 'ok' : 'no'}" aria-label="${t.ok ? 'ja' : 'nein'}">${t.ok ? '✓' : '✕'}</span>${t.label}</li>`).join('');
  $('rec-head').textContent = a.rec.headline;
  $('rec-text').textContent = a.rec.text;
  const fmtRaw = (p) => {
    if (p.raw === null || p.raw === undefined) return 'k. A.';
    if (['mayer', 'w200', 'pi'].includes(p.key)) return num(p.raw, 2);
    if (p.key === 'd50') return signed(p.raw, 1);
    if (p.key === 'funding') return `${num(p.raw, 4)} %`;
    return num(p.raw, 0);
  };
  $('heat-table').querySelector('tbody').innerHTML = a.heatParts.map((p) => `<tr><td>${p.label}</td><td class="num">${fmtRaw(p)}</td><td class="num">${p.s === null || p.s === undefined ? 'k. A.' : num(p.s, 0)}</td><td class="num">${num(p.w, 2)}</td></tr>`).join('');
}

function renderMood(a, d) {
  const s = a.sentimentSummary;
  const ai = d.sentiment && d.sentiment.ai;
  $('mood-statement').textContent = ai ? ai.statement : s.statement || 'Keine Sentimentdaten verfügbar.';
  const z = s.score === null ? 'neutral' : s.score < 35 ? 'good' : s.score > 70 ? 'critical' : s.score > 55 ? 'serious' : 'neutral';
  chip($('mood-chip'), s.score === null ? 'k. A.' : `${s.label} · ${Math.round(s.score)}/100`, z);
  $('mood-source').textContent = ai
    ? `KI-Zusammenfassung (${ai.model}) vom ${dateTime.format(new Date(ai.generated))} auf Basis der gesammelten Schlagzeilen und Indikatoren. Der Score kombiniert Fear & Greed, Text-Sentiment, Stocktwits und CoinGecko-Abstimmung.`
    : 'Regelbasierte Zusammenfassung. Der Score kombiniert Fear & Greed, Text-Sentiment, Stocktwits und CoinGecko-Abstimmung. Für ein KI-Statement in der GitHub Action ANTHROPIC_API_KEY als Secret hinterlegen.';
}

function tile({ label, value, state, tone, meter, zones, note }) {
  const m = meter === null || meter === undefined ? '' : `<div class="meter">${(zones || []).map(([f, t]) => `<div class="meter-zone" style="left:${f}%;width:${t - f}%"></div>`).join('')}<div class="meter-dot" style="left:${Math.max(0, Math.min(100, meter))}%"></div></div>`;
  return `<div class="tile"><div class="tile-label">${label}</div><div class="tile-value">${value}</div>${state ? `<span class="chip ${tone}">${state}</span>` : ''}${m}${note ? `<div class="tile-note">${note}</div>` : ''}</div>`;
}

function oscTile(label, v, lo, hi, note, d = 0) {
  const [state, tone] = STATE_DE[oscillatorState(v, lo, hi)];
  return tile({ label, value: num(v, d), state, tone, meter: v, zones: [[0, lo], [hi, 100]], note });
}

function renderTiles(a, d) {
  const v = a.values;
  const f = d.fng;
  const ago = (k) => (f.length > k ? f[f.length - 1 - k].v : null);
  const fNow = ago(0);
  const fTone = fNow === null ? 'neutral' : fNow < 25 ? 'good' : fNow > 75 ? 'critical' : fNow > 55 ? 'serious' : 'neutral';
  const tiles = [
    tile({ label: 'Fear & Greed Index', value: fNow ?? 'k. A.', state: fngLabelDe(fNow), tone: fTone, meter: fNow, zones: [[0, 25], [75, 100]],
      note: `Gestern ${ago(1) ?? 'k. A.'} · vor 1 Woche ${ago(7) ?? 'k. A.'} · vor 1 Monat ${ago(30) ?? 'k. A.'}` }),
    oscTile('RSI 14 (Tag)', v.rsiD, 30, 70, 'Unter 30 überverkauft, über 70 überkauft'),
    oscTile('RSI 14 (Woche)', v.rsiW, 40, 80, 'Zyklusbetrachtung: unter 40 günstig, über 80 heiß'),
    oscTile('Stoch RSI (K)', v.stochK, 20, 80, `D-Linie ${num(v.stochD, 0)} · sehr kurzfristig`),
    oscTile('Bollinger %B', v.bbPctB, 0, 100, `Bandbreite ${num(v.bbWidth, 1)} % · unter 0 / über 100 = außerhalb der Bänder`),
  ];
  const macdBull = v.macdHist > 0;
  tiles.push(tile({
    label: 'MACD (12, 26, 9)', value: num(v.macdHist, 0), state: macdBull ? 'Bullisch' : 'Bärisch', tone: macdBull ? 'good' : 'critical',
    note: `Histogramm. MACD ${num(v.macd, 0)} · Signal ${num(v.macdSignal, 0)} · ${Math.abs(v.macdHist) > Math.abs(v.macdHistPrev) ? 'Momentum nimmt zu' : 'Momentum nimmt ab'}`,
  }));
  tiles.push(tile({ label: 'Volatilität 30 Tage', value: `${num(v.vol30, 0)} %`, note: `annualisiert · ATR 14: ${usd(v.atr)}` }));
  $('tiles').innerHTML = tiles.join('');
}

function renderTables(a, d) {
  $('ma-table').querySelector('tbody').innerHTML = a.averages.map((m) => `<tr>
    <td>${m.label}<div class="tiny muted">${m.horizon}</div></td>
    <td class="num">${usd(m.value)}</td>
    <td class="num ${cls(m.dist)}">${signed(m.dist, 1)}</td>
    <td>${m.value === null ? 'k. A.' : m.dist >= 0 ? '<span class="up">▲ darüber</span>' : '<span class="down">▼ darunter</span>'}</td></tr>`).join('');
  const c = a.crossInfo;
  $('cross-info').innerHTML = c
    ? `Letztes Kreuzen SMA 50 / SMA 200: <strong>${c.type}</strong> am ${dateOnly.format(new Date(c.date))} (vor ${c.daysAgo} Tagen).`
    : 'Kein Kreuzen von SMA 50 und SMA 200 im Datenzeitraum.';

  const rows = [
    ['Mayer Multiple', num(a.mayer, 2), 'Kurs / SMA 200. Historisch unter 0,8 günstig, über 2,4 überhitzt.'],
    ['Kurs / 200-Wochen-Linie', a.values.sma200w ? num(a.price / a.values.sma200w, 2) : 'k. A.', 'Nähe 1,0 war historisch ein Zyklustief.'],
    ['Pi Cycle Verhältnis', num(a.piRatio, 2), 'SMA 111 / (2 × SMA 350). Werte nahe 1,0 markierten frühere Zyklushochs.'],
    ['Abstand zum Allzeithoch', signed(a.drawdown, 1), `Hoch ${usd(a.ath)} am ${dateOnly.format(new Date(a.athDate))} (im Datenzeitraum)`],
    ['Veränderung 7 / 30 Tage', `<span class="${cls(a.values.change7d)}">${signed(a.values.change7d)}</span> / <span class="${cls(a.values.change30d)}">${signed(a.values.change30d)}</span>`, ''],
    ['Veränderung 1 Jahr', `<span class="${cls(a.values.change1y)}">${signed(a.values.change1y, 0)}</span>`, ''],
  ];
  if (d.community && d.community.dominance) rows.push(['Bitcoin-Dominanz', `${num(d.community.dominance, 1)} %`, 'Anteil an der gesamten Krypto-Marktkapitalisierung (CoinGecko).']);
  $('cycle-table').querySelector('tbody').innerHTML = rows.map(([l, v, n]) => `<tr><td>${l}${n ? `<div class="tiny muted">${n}</div>` : ''}</td><td class="num">${v}</td></tr>`).join('');
}

function renderSignals(a) {
  const tag = { buy: ['Kauf', 'sig-buy'], sell: ['Verkauf', 'sig-sell'], info: ['Hinweis', 'sig-info'] };
  $('signals').innerHTML = a.signals.length
    ? a.signals.map((s) => `<li><span class="sig-tag ${tag[s.type][1]}">${tag[s.type][0]}</span><span>${escapeHtml(s.text)}</span></li>`).join('')
    : '<li class="muted">Aktuell keine ausgeprägten Kauf- oder Verkaufssignale. Die Indikatoren liegen im Normalbereich.</li>';
  const lv = (l) => `<li><span>${l.label}</span><span class="lv">${usd(l.value)}<small>${signed(l.dist, 1)}</small></span></li>`;
  $('res-list').innerHTML = a.resistances.slice(0, 5).map(lv).join('') || '<li class="muted">Kurs über allen Marken</li>';
  $('sup-list').innerHTML = a.supports.slice(0, 5).map(lv).join('') || '<li class="muted">Kurs unter allen Marken</li>';
}

function renderDerivs(a, d) {
  const x = d.derivs;
  if (!x) {
    $('deriv-tiles').innerHTML = '<p class="muted small">Binance Futures ist von deinem Netzwerk aus nicht erreichbar (in manchen Ländern gesperrt). Diese Werte fließen dann nicht in den Score ein.</p>';
    return;
  }
  const f = x.fundingRate !== null ? x.fundingRate * 100 : null;
  const fTone = f === null ? 'neutral' : f > 0.03 ? 'critical' : f < 0 ? 'good' : 'neutral';
  const fState = f === null ? '' : f > 0.03 ? 'Hoch, Longs überhebelt' : f < 0 ? 'Negativ, Shorts dominieren' : 'Normal';
  const ls = x.longShort;
  $('deriv-tiles').innerHTML = [
    tile({ label: 'Funding Rate (8 h)', value: f === null ? 'k. A.' : `${num(f, 4)} %`, state: fState, tone: fTone, note: f === null ? '' : `annualisiert ca. ${num(f * 3 * 365, 1)} %` }),
    tile({ label: 'Open Interest', value: x.openInterest ? `${num(x.openInterest / 1000, 1)} Tsd. BTC` : 'k. A.', note: x.openInterest ? `ca. ${num((x.openInterest * a.price) / 1e9, 1)} Mrd. $ (nur Binance BTCUSDT)` : '' }),
    tile({ label: 'Long/Short-Verhältnis (Konten)', value: num(ls, 2), state: ls ? (ls > 2 ? 'Stark long-lastig' : ls < 1 ? 'Short-lastig' : 'Ausgeglichen') : '', tone: ls > 2 ? 'serious' : ls < 1 ? 'good' : 'neutral', note: 'Anteil Konten long / short, Binance, Tageswert. Extreme gelten als Kontraindikator.' }),
  ].join('');
}

let headlineKind = 'all';
function renderHeadlines(d) {
  const s = d.sentiment;
  if (!s || !s.headlines || !s.headlines.length) {
    $('headlines').innerHTML = '<li class="muted">Noch keine Schlagzeilen gesammelt. Die GitHub Action erzeugt data/sentiment.json beim ersten Lauf.</li>';
    $('voice-summary').textContent = '';
    return;
  }
  const c = s.counts || {};
  const p = (o) => (o ? `${o.positive} positiv · ${o.neutral} neutral · ${o.negative} negativ` : 'k. A.');
  const st = s.stocktwits && s.stocktwits.bull + s.stocktwits.bear > 0 ? `Stocktwits: ${s.stocktwits.bull} bullisch / ${s.stocktwits.bear} bärisch` : '';
  $('voice-summary').innerHTML = [`<span>News: ${p(c.news)}</span>`, `<span>Foren: ${p(c.forum)}</span>`, st && `<span>${st}</span>`, `<span>Text-Score ${num(s.score, 0)}/100</span>`].filter(Boolean).join('');
  const items = s.headlines.filter((h) => headlineKind === 'all' || h.kind === headlineKind);
  $('headlines').innerHTML = items.map((h) => {
    const [t, c2] = h.tone > 0 ? ['positiv', 'pos'] : h.tone < 0 ? ['negativ', 'neg'] : ['neutral', 'neu'];
    const meta = [h.source, h.score !== null && h.kind === 'forum' ? `${num(h.score, 0)} Upvotes` : '', h.comments ? `${num(h.comments, 0)} Kommentare` : ''].filter(Boolean).join(' · ');
    const title = h.url ? `<a href="${escapeHtml(h.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.title)}</a>` : escapeHtml(h.title);
    return `<li><span class="tone ${c2}">${t}</span><span>${title}<span class="meta">${escapeHtml(meta)}</span></span></li>`;
  }).join('');
}

function renderStatus(d) {
  const all = [...status, ...((d.sentiment && d.sentiment.sources) || []).map((s) => ({ name: s.name, ok: s.ok, error: s.error }))];
  $('source-status').innerHTML = all.map((s) => `<li class="${s.ok ? 'ok' : 'err'}" title="${escapeHtml(s.error || '')}">${escapeHtml(s.name)}${s.ok ? '' : ' (nicht erreichbar)'}</li>`).join('');
}

let range = 365;
function renderCharts(a, d) {
  const c = d.candles;
  const start = Math.max(0, c.length - range);
  const x = c.slice(start).map((k) => k.t);
  // 200-Wochen-Linie auf Tage abbilden
  const wMap = new Map(a.weekly.map((w, i) => [w.t, a.sma200w[i]]));
  const w200 = c.map((k) => {
    const dd = new Date(k.t);
    const ws = Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth(), dd.getUTCDate() - ((dd.getUTCDay() + 6) % 7));
    return wMap.get(ws) ?? null;
  });
  const series = [
    { name: 'Kurs', short: 'Kurs', color: 'var(--s1)', values: c.slice(start).map((k) => k.c) },
    { name: 'SMA 50', short: 'SMA 50', color: 'var(--s2)', values: a.ma.sma50.slice(start) },
    { name: 'SMA 200', short: 'SMA 200', color: 'var(--s3)', values: a.ma.sma200.slice(start) },
    { name: '200-Wochen-Linie', short: '200 W', color: 'var(--s4)', values: w200.slice(start) },
  ];
  $('price-legend').innerHTML = series.map((s) => `<span style="--c:${s.color}">${s.name}</span>`).join('');
  const k = (v) => (Math.abs(v) >= 1000 ? `${nf(0).format(v / 1000)}k` : nf(0).format(v));
  lineChart($('price-chart'), { x, series, yFormat: k, ttFormat: (v) => usd(v), endLabels: true, label: 'Bitcoin-Kurs mit gleitenden Durchschnitten' });

  const rStart = Math.max(0, c.length - Math.min(range, 365));
  lineChart($('rsi-chart'), {
    x: c.slice(rStart).map((q) => q.t), series: [{ name: 'RSI 14', color: 'var(--s1)', values: a.rsiD.slice(rStart) }],
    yMin: 0, yMax: 100, refLines: [{ y: 30 }, { y: 70 }], bands: [{ from: 30, to: 70 }], yFormat: (v) => nf(0).format(v), ttFormat: (v) => nf(1).format(v), tickCount: 4, label: 'RSI 14 Tageschart',
  });
  if (d.fng.length) {
    const fs = d.fng.slice(-Math.min(range, 365));
    lineChart($('fng-chart'), {
      x: fs.map((q) => q.t), series: [{ name: 'Fear & Greed', color: 'var(--s2)', values: fs.map((q) => q.v) }],
      yMin: 0, yMax: 100, refLines: [{ y: 25 }, { y: 75 }], yFormat: (v) => nf(0).format(v), tickCount: 4, label: 'Fear and Greed Verlauf',
    });
  } else {
    $('fng-chart').innerHTML = '<p class="muted small">Keine Fear-&-Greed-Daten verfügbar.</p>';
  }
}

async function main() {
  let d;
  try {
    d = await loadAll();
  } catch (e) {
    $('error').hidden = false;
    $('error').textContent = `Daten konnten nicht geladen werden: ${e.message}. Bitte später erneut versuchen.`;
    $('updated').textContent = 'Keine Daten';
    return;
  }
  const a = analyze({ candles: d.candles, fng: d.fng, derivs: d.derivs, sentiment: d.sentiment, community: d.community });
  renderHeader(a, d);
  renderHero(a);
  renderMood(a, d);
  renderTiles(a, d);
  renderTables(a, d);
  renderSignals(a);
  renderDerivs(a, d);
  renderHeadlines(d);
  renderStatus(d);
  renderCharts(a, d);

  document.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-range]').forEach((x) => x.classList.toggle('active', x === b));
    range = +b.dataset.range;
    renderCharts(a, d);
  }));
  document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('active', x === b));
    headlineKind = b.dataset.kind;
    renderHeadlines(d);
  }));
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => renderCharts(a, d), 150); });
}

main();
