import { getCandles, getCandles4h, getFearGreed, getDerivatives, getCommunity, getJSON, CANDLE_SOURCES } from './sources.js';
import { shortTerm, impliedFromAbove, predictionView } from './shortterm.js';
import { simulate, lowStats, crashChecklist, REGIME_DE } from './forecast.js';
import { planToday, planBacktest } from './advisor.js';
import { CHANGELOG, CURRENT_VERSION } from './changelog.js';
import { timelineEvents, diffSentences } from './changes.js';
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
  status.length = 0;
  const bust = `?t=${Date.now()}`;
  const cached = getJSON(`data/market.json${bust}`).catch(() => null);
  const sentimentP = getJSON(`data/sentiment.json${bust}`).catch(() => null);
  const macroP = getJSON(`data/macro.json${bust}`).catch(() => null);
  const historyP = getJSON(`data/history.json${bust}`).catch(() => []);
  const c4P = getCandles4h().catch(() => null);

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
  const macro = await macroP;
  status.push(macro ? { name: `Makro-Datei (${dateTime.format(new Date(macro.updated))})`, ok: true } : { name: 'Makro-Datei (data/macro.json)', ok: false, error: 'nicht vorhanden' });
  const c4 = await c4P;
  status.push(c4 ? { name: '4h-Kerzen', ok: true } : { name: '4h-Kerzen (Kurzfrist-Kompass)', ok: false, error: 'nicht erreichbar' });
  const history = (await historyP) || [];
  return { candles: candleRes.candles, source: candleRes.source, fng, derivs, community, sentiment: sent, macro, c4, history };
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
  if (ai) diffInto('mood-statement', 'statement', d); else $('mood-statement').textContent = s.statement || 'Keine Sentimentdaten verfügbar.';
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
  const all = [...status, ...((d.sentiment && d.sentiment.sources) || []), ...((d.macro && d.macro.sources) || [])].map((s) => ({ name: s.name, ok: s.ok, error: s.error }));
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

// ---------------- Makro ----------------
const LVL = { ok: ['OK', 'lvl-ok'], warn: ['Warnung', 'lvl-warn'], alert: ['Alarm', 'lvl-alert'], na: ['k. A.', 'lvl-na'] };
const pctS = (v, d = 1) => (v === null || v === undefined ? 'k. A.' : `<span class="${cls(v)}">${signed(v, d)}</span>`);

function renderRadar(d) {
  const m = d.macro;
  if (!m) {
    $('radar-list').innerHTML = '<li class="muted">Noch keine Makrodaten. Sie entstehen beim nächsten Lauf der GitHub Action.</li>';
    chip($('radar-chip'), 'k. A.', 'neutral');
    return;
  }
  const r = m.radar;
  const tone = r.alerts >= 2 ? 'critical' : r.alerts === 1 || r.warnings >= 4 ? 'serious' : r.warnings ? 'warning' : 'good';
  const label = r.alerts >= 2 ? 'Erhöhtes Risiko' : r.alerts === 1 || r.warnings >= 4 ? 'Angespannt' : r.warnings ? 'Leicht angespannt' : 'Ruhig';
  chip($('radar-chip'), `${label} · ${r.alerts} Alarm, ${r.warnings} Warnung`, tone);
  const order = { alert: 0, warn: 1, ok: 2, na: 3 };
  const aiN = d.sentiment && d.sentiment.ai;
  $('radar-list').innerHTML = [...r.items].sort((a, b) => order[a.level] - order[b.level]).map((i) =>
    `<li><span class="lvl ${LVL[i.level][1]}">${LVL[i.level][0]}</span><span>${escapeHtml(i.label)}</span><span class="rv">${escapeHtml(String(i.display ?? 'k. A.'))}</span><span class="rn">${escapeHtml(i.note || '')}${i.narrative ? narrativeHtml(i, aiN) : ''}</span>${i.scenario ? `<details${i.level === 'alert' && !i.narrative ? ' open' : ''}><summary>${i.narrative ? 'Was steckt dahinter, was müsste passieren?' : 'Was müsste passieren?'}</summary>${scenarioHtml(i.scenario)}</details>` : ''}</li>`).join('');
  const ai = d.sentiment && d.sentiment.ai;
  if (ai && ai.macro) diffInto('macro-statement', 'macro', d); else $('macro-statement').textContent = '';
  $('macro-statement').hidden = !(ai && ai.macro);
  $('macro-statement-src').textContent = ai && ai.macro ? `KI-Einordnung (${ai.model}) vom ${dateTime.format(new Date(ai.generated))}.` : '';
  $('macro-updated').textContent = `Makrodaten vom ${dateTime.format(new Date(m.updated))}. Börsenkurse sind Schlusskurse des letzten Handelstags.`;
}

// Angst-Thema: KI-Einstufung (berechtigt/übertrieben/unklar) und auslösende Schlagzeilen
function narrativeHtml(i, ai) {
  const key = i.key.replace(/^nar-/, '');
  const note = ai && ai.narratives && ai.narratives[key];
  const head = (i.headlines || []).map((h) => `<li>${h.url ? `<a href="${escapeHtml(h.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.title)}</a>` : escapeHtml(h.title)} <span class="muted">(${escapeHtml(h.source)})</span></li>`).join('');
  return `${note ? `<span class="nar-ai"><b>KI-Einstufung:</b> ${escapeHtml(note)}</span>` : ''}${head ? `<details class="nar-head"><summary>Auslösende Schlagzeilen</summary><ul>${head}</ul></details>` : ''}`;
}

// Mehrere Reihen [[t,v],...] auf gemeinsame Zeitachse bringen; optional auf 100 indexieren.
function alignSeries(list, index = false) {
  const xs = [...new Set(list.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
  const series = list.map((s) => {
    const m = new Map(s.points.map((p) => [p[0], p[1]]));
    let base = null, lastV = null;
    const values = xs.map((x) => {
      const v = m.has(x) ? m.get(x) : lastV;
      lastV = v;
      if (v === null || v === undefined) return null;
      if (index) { if (base === null) base = v; return (v / base) * 100; }
      return v;
    });
    return { ...s, values };
  });
  return { x: xs, series };
}

const PHASES = [['none', 'Keine Blase'], ['hot', 'Überhitzung'], ['burst', 'Platzen beginnt'], ['selloff', 'Ausverkauf'], ['base', 'Bodenbildung']];
function renderAi(d) {
  const m = d.macro;
  const bb = m && m.bubble;
  if (!m || !m.ai || !bb) { $('ai-table').querySelector('tbody').innerHTML = '<tr><td colspan="4" class="muted">Keine Daten (entstehen beim nächsten Lauf der Action)</td></tr>'; chip($('ai-chip'), 'k. A.', 'neutral'); return; }
  const r = bb.risk;
  const z = r === null ? ['k. A.', 'neutral'] : r >= 65 ? ['Hohes Risiko', 'critical'] : r >= 45 ? ['Erhöhtes Risiko', 'serious'] : r >= 25 ? ['Mäßiges Risiko', 'warning'] : ['Geringes Risiko', 'good'];
  chip($('ai-chip'), `${z[0]} · ${r ?? 'k. A.'}/100`, z[1]);
  $('ai-phases').innerHTML = PHASES.map(([k, l]) => `<span class="${k === bb.phase.key ? `on p-${k}` : ''}">${l}</span>`).join('');
  $('ai-phase-text').innerHTML = `<strong>${escapeHtml(bb.phase.label)}:</strong> ${escapeHtml(bb.phase.text)}`;
  $('ai-risk').textContent = r === null ? 'k. A.' : `${r}/100`;
  $('ai-contagion').textContent = bb.contagion ? bb.contagion[0].toUpperCase() + bb.contagion.slice(1) : 'k. A.';
  $('ai-corr').textContent = bb.corrBtcQqq === null ? '' : `Korrelation BTC zu Nasdaq 100 (90 Tage): ${num(bb.corrBtcQqq, 2)}. ${bb.corrBtcQqq > 0.5 ? 'Ein Tech-Einbruch würde Bitcoin sehr wahrscheinlich mitziehen.' : bb.corrBtcQqq > 0.25 ? 'Bitcoin läuft teilweise mit Tech-Aktien.' : 'Bitcoin bewegt sich derzeit weitgehend unabhängig von Tech-Aktien.'}`;
  $('ai-parts').innerHTML = bb.parts.map((p) => {
    const lvl = p.s === null ? ['●', 'flat'] : p.s >= 60 ? ['▲', 'down'] : p.s >= 35 ? ['●', 'flat'] : ['▼', 'up'];
    const val = p.raw === null ? 'k. A.' : p.unit === '%' ? `${num(p.raw, 0)} %` : num(p.raw, 0);
    return `<li><span class="arr ${lvl[1]}">${lvl[0]}</span><span>${escapeHtml(p.label)}</span><span class="sv">${val} · ${p.s ?? 'k. A.'}/100</span><span class="sd">${escapeHtml(p.note)}</span></li>`;
  }).join('');
  const rows = m.ai.rows;
  $('ai-table').querySelector('tbody').innerHTML = rows.map((x) => `<tr><td>${escapeHtml(x.name)} <span class="tiny muted">${x.symbol}</span></td><td class="num">${pctS(x.drawdown, 0)}</td><td class="num">${x.fall === undefined || x.fall === null ? 'k. A.' : signed(x.fall, 0)}</td><td>${x.distSma200 === null ? 'k. A.' : x.distSma200 >= 0 ? '<span class="up">▲ intakt</span>' : '<span class="down">▼ gebrochen</span>'}</td></tr>`).join('');
  // Abstand vom laufenden Hoch (Underwater-Chart)
  const colors = { NVDA: 'var(--s1)', SOXX: 'var(--s2)', QQQ: 'var(--s3)', ORCL: 'var(--s4)' };
  const sp = rows.filter((x) => x.spark && colors[x.symbol]).map((x) => {
    let mx = -Infinity;
    return { name: x.name, short: x.symbol, color: colors[x.symbol], points: x.spark.map(([t, v]) => { mx = Math.max(mx, v); return [t, (v / mx - 1) * 100]; }) };
  });
  if (sp.length) {
    const { x, series } = alignSeries(sp);
    $('ai-legend').innerHTML = series.map((s2) => `<span style="--c:${s2.color}">${escapeHtml(s2.name)}</span>`).join('') + '<span class="muted" style="--c:transparent">Linien: −20 % Bärenmarkt, −50 % Crash</span>';
    const lo = Math.min(-55, ...series.flatMap((s2) => s2.values.filter((v) => v !== null)));
    lineChart($('ai-chart'), { x, series, endLabels: true, yMin: Math.floor(lo / 10) * 10, yMax: 0, refLines: [{ y: -20 }, { y: -50 }], yFormat: (v) => `${nf(0).format(v)} %`, ttFormat: (v) => `${nf(1).format(v)} %`, label: 'Abstand vom Hoch der KI-Leitwerte' });
  }
  const item = m.radar.items.find((i) => i.key === 'bubble');
  $('ai-scenario').innerHTML = item && item.scenario ? scenarioHtml(item.scenario) : '';
}

function renderStrategy(d) {
  const st = d.macro && d.macro.strategy;
  if (!st) { $('mstr-tiles').innerHTML = '<p class="muted small">Keine Daten</p>'; return; }
  const p = st.price || {}, h = st.holdings || {}, vb = st.vsBtc || {};
  const avgDist = h.avgCost && d.candles.length ? (d.candles[d.candles.length - 1].c / h.avgCost - 1) * 100 : null;
  $('mstr-tiles').innerHTML = [
    tile({ label: 'Aktienkurs', value: usd(p.last, 2), note: `1 Monat ${signed(p.m1)} · 1 Jahr ${signed(p.y1, 0)}` }),
    tile({ label: 'Vom 52-Wochen-Hoch', value: signed(p.drawdown, 0), note: `Hoch ${usd(p.high52, 2)}` }),
    tile({ label: 'Relativ zu Bitcoin', value: signed(vb.m3, 0), note: `3 Monate · 1 Jahr ${signed(vb.y1, 0)}` }),
    tile({ label: 'Bitcoin-Bestand', value: h.btc ? `${nf(0).format(h.btc)} BTC` : 'k. A.', note: h.supplyPct ? `${num(h.supplyPct, 2)} % aller BTC` : '' }),
    tile({ label: 'Ø Einstandspreis', value: usd(h.avgCost), note: avgDist === null ? '' : `BTC aktuell ${signed(avgDist, 1)} dazu` }),
    tile({ label: 'Buchgewinn/-verlust', value: signed(h.unrealizedPct, 0), note: h.valueUsd ? `Wert ${num(h.valueUsd / 1e9, 1)} Mrd. $` : '' }),
  ].join('');
  if (st.spark && st.spark.length) {
    const { x, series } = alignSeries([{ name: 'MSTR', color: 'var(--s4)', points: st.spark }]);
    lineChart($('mstr-chart'), { x, series, yFormat: (v) => nf(0).format(v), ttFormat: (v) => usd(v, 2), label: 'Strategy Aktienkurs 1 Jahr' });
  }
}

function renderOnchain(d) {
  const c = d.macro && d.macro.onchain;
  if (!c) { $('chain-tiles').innerHTML = '<p class="muted small">Noch keine Daten. Sie entstehen beim nächsten Lauf der GitHub Action.</p>'; chip($('chain-chip'), 'k. A.', 'neutral'); return; }
  const LBL = { accum: 'Akkumulation', distrib: 'Zufluss auf Börsen', neutral: 'Kein klares Signal' };
  chip($('chain-chip'), LBL[c.signal], c.tone);
  $('chain-text').textContent = c.text;
  const btc = (v) => (v === null || v === undefined ? 'k. A.' : `${v > 0 ? '+' : ''}${nf(0).format(v)} BTC`);
  $('chain-tiles').innerHTML = [
    tile({ label: 'BTC auf Börsen', value: `${num(c.level / 1e6, 3)} Mio.`, note: `Stand ${dateOnly.format(new Date(c.date))}` }),
    tile({ label: '7 Tage', value: btc(c.ch7 && c.ch7.btc), note: c.ch7 ? signed(c.ch7.pct, 1) : '' }),
    tile({ label: '30 Tage', value: btc(c.ch30 && c.ch30.btc), note: `${c.ch30 ? signed(c.ch30.pct, 1) : ''} · ${c.pctile >= 50 ? `höher als ${c.pctile} %` : `niedriger als ${100 - c.pctile} %`} der 30-Tage-Werte im letzten Jahr` }),
    tile({ label: '90 Tage', value: btc(c.ch90 && c.ch90.btc), note: c.ch90 ? signed(c.ch90.pct, 1) : '' }),
    tile({ label: 'Netto-Zufluss 7 Tage', value: btc(c.net7), note: 'Zuflüsse minus Abflüsse; positiv = mehr auf die Börsen' }),
  ].join('');
  if (c.spark && c.spark.length) {
    const { x, series } = alignSeries([{ name: 'BTC auf Börsen', color: 'var(--s2)', points: c.spark }]);
    lineChart($('chain-chart'), { x, series, yFormat: (v) => `${num(v / 1e6, 2)} Mio.`, ttFormat: (v) => `${nf(0).format(v)} BTC`, label: 'BTC-Bestand auf Börsen, 1 Jahr' });
  }
  const n = c.news;
  const head = n && n.headlines && n.headlines.length ? `<details class="breakdown"><summary>Meldungen über große Adressen (24 Std.: ${n.p} Quellen, normal etwa ${num(n.base, 0)}${n.dir ? `; ${n.dir.buy} berichten von Käufen, ${n.dir.sell} von Verkäufen` : ''})</summary><ul class="small">${n.headlines.map((h) => `<li>${h.url ? `<a href="${escapeHtml(h.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.title)}</a>` : escapeHtml(h.title)} <span class="muted">(${escapeHtml(h.source)})</span></li>`).join('')}</ul></details>` : '';
  $('chain-news').innerHTML = (c.check ? `<p class="small"><span class="chip ${c.check.tone}">Abgleich</span> ${escapeHtml(c.check.text)}</p>` : '') + head;
}

function renderCredit(d) {
  const f = d.macro && d.macro.fred;
  if (!f) { $('credit-tiles').innerHTML = '<p class="muted small">Keine Daten</p>'; return; }
  const fmtVal = (o) => {
    if (o.unit === 'Mio. $') return `${num(o.value / 1e6, 2)} Bio. $`;
    if (o.unit === 'Mrd. $') return `${num(o.value / 1000, 2)} Bio. $`;
    return `${num(o.value, 2)}${o.unit ? ` ${o.unit}` : ''}`;
  };
  const yoy = (o) => (o.y1 === null || o.y1 === undefined ? '' : o.unit.startsWith('%') || o.unit === '' ? `vor 1 Jahr ${num(o.y1, 2)}` : `1 Jahr ${signed((o.value / o.y1 - 1) * 100, 1)}`);
  const keys = ['debt', 'debtGdp', 'interest', 'y10', 'curve', 'jp10', 'de10', 'fedBs', 'stress', 'nfci'];
  $('credit-tiles').innerHTML = keys.filter((k) => f[k]).map((k) => tile({ label: f[k].label, value: fmtVal(f[k]), note: `${yoy(f[k])} · Stand ${dateOnly.format(new Date(f[k].date))}` })).join('');
  const mk = (defs, el, legendEl) => {
    const list = defs.filter(([k]) => f[k]).map(([k, name, color]) => ({ name, color, points: f[k].spark }));
    if (!list.length) return;
    const { x, series } = alignSeries(list);
    $(legendEl).innerHTML = series.map((s) => `<span style="--c:${s.color}">${escapeHtml(s.name)}</span>`).join('');
    lineChart($(el), { x, series, yFormat: (v) => nf(1).format(v), ttFormat: (v) => `${nf(2).format(v)} %`, label: legendEl });
  };
  mk([['hyOas', 'High Yield', 'var(--s2)'], ['bbbOas', 'BBB', 'var(--s1)'], ['igOas', 'Investment Grade', 'var(--s3)']], 'spread-chart', 'spread-legend');
  mk([['y10', 'USA', 'var(--s1)'], ['de10', 'Deutschland', 'var(--s2)'], ['jp10', 'Japan', 'var(--s3)']], 'yield-chart', 'yield-legend');
}

function renderPredictions(d) {
  const p = d.macro && d.macro.predictions;
  const events = p ? [...p.polymarket.map((e) => ({ ...e, src: 'Polymarket' })), ...p.kalshi.map((e) => ({ ...e, src: 'Kalshi' }))] : [];
  if (!events.length) { $('pred-grid').innerHTML = '<p class="muted small">Keine Wettmarktdaten verfügbar.</p>'; return; }
  $('pred-grid').innerHTML = events.map((e) => {
    const end = e.end ? ` · endet ${dateOnly.format(new Date(e.end))}` : '';
    const vol = e.volume ? ` · Volumen ${num(e.volume / 1e6, 1)} Mio. $` : '';
    const rows = e.markets.slice(0, 26).map((m) => `<div class="pbar"><span class="lab" title="${escapeHtml(m.label)}">${escapeHtml(m.label)}</span><span class="track"><span class="fill" style="width:${Math.max(0, Math.min(100, m.prob))}%;display:block"></span></span><span class="pv">${num(m.prob, m.prob < 10 ? 1 : 0)} %</span></div>`).join('');
    return `<div class="pred"><h3><a href="${escapeHtml(e.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(e.title)}</a></h3><div class="meta">${e.src}${e.kind ? ` · ${escapeHtml(e.kind)}` : ''}${end}${vol}</div>${rows}</div>`;
  }).join('');
}

let newsTopic = 'ai';
function renderMacroNews(d) {
  const list = (d.macro && d.macro.news && d.macro.news[newsTopic]) || [];
  $('mnews').innerHTML = list.length ? list.map((n) => `<li><span>${n.url ? `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>` : escapeHtml(n.title)}<span class="meta">${escapeHtml(n.source || '')}${n.date ? ` · ${dateTime.format(new Date(n.date))}` : ''}</span></span></li>`).join('')
    : '<li class="muted">Keine aktuellen Meldungen zu diesem Thema.</li>';
}

function scenarioHtml(sc) {
  return `<div class="scenario"><dl><dt>Auslöser</dt><dd>${escapeHtml(sc.trigger)}</dd><dt>Messbar an</dt><dd>${escapeHtml(sc.watch)}</dd><dt>Folgen für BTC</dt><dd>${escapeHtml(sc.impact)}</dd></dl></div>`;
}

// ---------------- Kurzfrist-Kompass ----------------
function shortTermEvent(d) {
  const poly = (d.macro && d.macro.predictions && d.macro.predictions.polymarket) || [];
  return poly.find((e) => /above .* on|price on/i.test(e.title)) || null;
}

function renderShort(a, d) {
  if (!d.c4 || d.c4.length < 60) {
    $('short-signals').innerHTML = '<li class="muted">4-Stunden-Kerzen nicht erreichbar.</li>';
    chip($('short-chip'), 'k. A.', 'neutral');
    return;
  }
  const implied = impliedFromAbove(shortTermEvent(d));
  const st = shortTerm(d.c4, a, { fng: d.fng, derivs: d.derivs, implied });
  state.st = st;
  const tone = st.score >= 15 ? 'good' : st.score <= -15 ? 'critical' : 'neutral';
  chip($('short-chip'), st.label, tone);
  $('short-score').textContent = `${st.score > 0 ? '+' : ''}${st.score}`;
  $('short-marker').style.left = `${(st.score + 100) / 2}%`;
  const arr = (x) => (x > 0 ? ['▲', 'up'] : x < 0 ? ['▼', 'down'] : ['●', 'flat']);
  $('short-signals').innerHTML = st.signals.map((x) => { const [c, k] = arr(x.score); return `<li><span class="arr ${k}" aria-label="${k}">${c}</span><span>${escapeHtml(x.label)}</span><span class="sv">${escapeHtml(x.value)}</span><span class="sd">${escapeHtml(x.detail)}</span></li>`; }).join('');
  const rows = [];
  if (st.range1) rows.push(['Spanne 24 Std. (statistisch)', `${usd(st.range1.lo)} bis ${usd(st.range1.hi)}`]);
  if (st.range7) rows.push(['Spanne 7 Tage (statistisch)', `${usd(st.range7.lo)} bis ${usd(st.range7.hi)}`]);
  if (implied && implied.median) rows.push([`Wettmärkte ${implied.dateLabel}`, `Median ${usd(implied.median)}${implied.p25 && implied.p75 ? ` (${usd(implied.p25)} bis ${usd(implied.p75)})` : ''}`]);
  rows.push(['Hoch / Tief 7 Tage', `${usd(st.swingHigh)} / ${usd(st.swingLow)}`]);
  if (a.supports[0]) rows.push(['Nächste Unterstützung', `${usd(a.supports[0].value)} (${a.supports[0].label})`]);
  if (a.resistances[0]) rows.push(['Nächster Widerstand', `${usd(a.resistances[0].value)} (${a.resistances[0].label})`]);
  $('short-ranges').innerHTML = rows.map(([k, v]) => `<div><span class="muted">${escapeHtml(k)}</span><span>${escapeHtml(v)}</span></div>`).join('');
  renderShortChart(d, st);
}

function renderShortChart(d, st) {
  if (!d.c4 || !st) return;
  const N = 84; // 14 Tage
  const start = d.c4.length - N;
  const series = [
    { name: 'Kurs (4h)', short: 'Kurs', color: 'var(--s1)', values: d.c4.slice(start).map((k) => k.c) },
    { name: 'EMA 9', short: 'EMA 9', color: 'var(--s2)', values: st.e9.slice(start) },
    { name: 'EMA 21', short: 'EMA 21', color: 'var(--s3)', values: st.e21.slice(start) },
  ];
  $('short-legend').innerHTML = series.map((x) => `<span style="--c:${x.color}">${x.name}</span>`).join('');
  lineChart($('short-chart'), { x: d.c4.slice(start).map((k) => k.t), series, endLabels: true, yFormat: (v) => `${nf(0).format(v / 1000)}k`, ttFormat: (v) => usd(v), label: 'Kurs 4 Stunden mit EMA 9 und 21' });
}

// ---------------- Wettmärkte im Gesamtbild ----------------
function renderPredContext(a, d) {
  const pv = predictionView(d.macro && d.macro.predictions, a);
  if (!pv || !pv.rows.length) { $('pred-context').innerHTML = '<p class="muted small">Keine auswertbaren Wettmärkte.</p>'; $('pred-table-wrap').hidden = true; return; }
  $('pred-table-wrap').hidden = false;
  $('pred-context').innerHTML = `<div class="eyebrow">Wie passt das ins Gesamtbild?</div>${pv.points.map((p) => `<p class="small">${escapeHtml(p)}</p>`).join('')}`;
  $('pred-table').querySelector('tbody').innerHTML = pv.rows.map((r) => `<tr><td>${r.dir === 'down' ? 'unter' : 'über'} ${usd(r.level)}<div class="tiny muted">bis ${dateOnly.format(new Date(r.end))} · ${signed(r.dist, 1)}</div></td><td>${escapeHtml(r.src)}</td><td class="num">${num(r.market, 1)} %</td><td class="num">${r.model === null ? 'k. A.' : `${num(r.model, 1)} %`}</td><td>${escapeHtml(r.verdict)}</td></tr>`).join('');
}

// ---------------- Chip-Konflikt ----------------
function renderChips(d) {
  const c = d.macro && d.macro.chips;
  if (!c || !c.rows.length) { $('chips-table').querySelector('tbody').innerHTML = '<tr><td colspan="4" class="muted">Keine Daten</td></tr>'; chip($('chips-chip'), 'k. A.', 'neutral'); return; }
  $('chips-table').querySelector('tbody').innerHTML = c.rows.map((r) => `<tr><td>${escapeHtml(r.name)} <span class="tiny muted">${r.symbol}</span></td><td class="num">${pctS(r.m1)}</td><td class="num">${pctS(r.m3)}</td><td class="num">${pctS(r.drawdown, 0)}</td></tr>`).join('');
  const item = d.macro.radar.items.find((i) => i.key === 'chips');
  if (item) {
    chip($('chips-chip'), `${LVL[item.level][0]} · Halbleiter ${item.display}`, item.level === 'alert' ? 'critical' : item.level === 'warn' ? 'serious' : 'good');
    $('chips-scenario').innerHTML = item.scenario ? `<div class="eyebrow" style="margin-top:12px">Eskalationspfad</div>${scenarioHtml(item.scenario)}` : '';
  }
  const news = (d.macro.news && d.macro.news.chips) || [];
  $('chips-news').innerHTML = news.length ? news.map((n) => `<li><span>${n.url ? `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>` : escapeHtml(n.title)}<span class="meta">${escapeHtml(n.source || '')}${n.date ? ` · ${dateTime.format(new Date(n.date))}` : ''}</span></span></li>`).join('') : '<li class="muted">Keine aktuellen Meldungen.</li>';
}

// ---------------- Medien-Kontrast ----------------
function renderMedia(d) {
  const mc = d.sentiment && d.sentiment.mediaContrast;
  const ai = d.sentiment && d.sentiment.ai;
  if (ai && ai.media) diffInto('media-statement', 'media', d); else $('media-statement').textContent = '';
  $('media-statement').hidden = !(ai && ai.media);
  if (!mc) { $('media-cols').innerHTML = '<p class="muted small">Noch keine Daten. Sie entstehen beim nächsten Lauf der GitHub Action.</p>'; return; }
  const col = (g, title) => {
    const tot = g.positive + g.neutral + g.negative || 1;
    const bar = `<div class="tonebar" aria-hidden="true"><span class="p" style="width:${(g.positive / tot) * 100}%"></span><span class="z" style="width:${(g.neutral / tot) * 100}%"></span><span class="n" style="width:${(g.negative / tot) * 100}%"></span></div>`;
    const items = g.items.slice(0, 10).map((h) => {
      const [t, c2] = h.tone > 0 ? ['positiv', 'pos'] : h.tone < 0 ? ['negativ', 'neg'] : ['neutral', 'neu'];
      return `<li><span class="tone ${c2}">${t}</span><span>${h.url ? `<a href="${escapeHtml(h.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.title)}</a>` : escapeHtml(h.title)}<span class="meta">${escapeHtml(h.source)}</span></span></li>`;
    }).join('');
    return `<div class="media-col"><h3>${title}</h3><div class="meta">Tonalität ${g.score === null ? 'k. A.' : `${num(g.score, 0)}/100`} · ${g.positive} positiv, ${g.neutral} neutral, ${g.negative} negativ${g.topics && g.topics.length ? ` · Themen: ${escapeHtml(g.topics.join(', '))}` : ''}</div>${bar}<ul class="headlines">${items || '<li class="muted">Keine Beiträge</li>'}</ul></div>`;
  };
  $('media-cols').innerHTML = col(mc.mainstream, 'Etablierte Medien') + col(mc.alternative, 'Alternative Quellen');
}

// ---------------- Eilmeldungen ----------------
function renderBreaking(d) {
  const b = (d.sentiment && d.sentiment.breaking) || [];
  const src = d.sentiment && d.sentiment.sources && d.sentiment.sources.find((x) => /Telegram/.test(x.name));
  $('breaking-src').textContent = src ? `Watcher Guru (Telegram) · Stand ${dateTime.format(new Date(d.sentiment.updated))}` : '';
  if (!b.length) { $('breaking').innerHTML = `<li class="muted">${src && !src.ok ? 'Telegram-Kanal derzeit nicht erreichbar.' : 'Noch keine Eilmeldungen gesammelt.'}</li>`; return; }
  const tf = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  $('breaking').innerHTML = b.map((m) => {
    const [t, c] = m.tone > 0 ? ['positiv', 'pos'] : m.tone < 0 ? ['negativ', 'neg'] : ['neutral', 'neu'];
    return `<li><span class="when">${m.date ? tf.format(new Date(m.date)) : ''}</span><span>${m.url ? `<a href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.title)}</a>` : escapeHtml(m.title)}<span class="meta"><span class="tone ${c}">${t}</span></span></span></li>`;
  }).join('');
}

// ---------------- Kauf-Forecast ----------------
let fcHorizon = 90;
const PLAN_KEY = 'btc-dash-plan-v2';
const PLAN_FIELDS = ['pl-budget', 'pl-start', 'pl-end', 'pl-res', 'pl-min', 'pl-l1', 'pl-l2', 'pl-inv', 'pl-resused', 'pl-todaybought', 'pl-todaydate', 'pl-tax', 'pl-taxdate'];
// Datum als lokaler Tag (YYYY-MM-DD), unabhängig von UTC
const isoDay = (t) => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
function localDay(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
  if (!m || +m[1] < 2000 || +m[1] > 2100) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
}
function readPlan() {
  const num2 = (id) => { const v = parseFloat($(id).value); return Number.isFinite(v) && v >= 0 ? v : 0; };
  const start = localDay($('pl-start').value) ?? localDay(isoDay(Date.now()));
  const end = localDay($('pl-end').value) ?? localDay('2027-03-31');
  return {
    budget: num2('pl-budget'), start, end,
    reservePct: Math.min(0.6, num2('pl-res') / 100), levels: [num2('pl-l1'), num2('pl-l2')].filter((x) => x > 0),
    invested: num2('pl-inv'), reserveUsed: num2('pl-resused'),
    todayBought: $('pl-todaydate').value === isoDay(Date.now()) ? num2('pl-todaybought') : 0,
    lastBuy: localDay($('pl-todaydate').value),
    minBuy: num2('pl-budget') * Math.min(0.5, num2('pl-min') / 100),
    taxAhead: Math.min(31, num2('pl-tax')), taxDate: localDay($('pl-taxdate').value),
  };
}
// Speichern: im Browser (localStorage) und zusätzlich im Adress-Anker (#plan=…), der nie an einen Server geht.
// So überlebt der Plan auch Browser, die den Speicher löschen, sowie das Öffnen über Lesezeichen oder den Home-Bildschirm.
const planB64 = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function planFromHash() {
  const m = /[#&]plan=([A-Za-z0-9_-]+)/.exec(location.hash || '');
  if (!m) return null;
  try { const o = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); return o && typeof o === 'object' ? o : null; } catch { return null; }
}
function planStatus(text, warn = false) { const el = $('pl-status'); if (el) { el.textContent = text; el.classList.toggle('warn-text', warn); } }
function savePlan() {
  const o = { ...Object.fromEntries(PLAN_FIELDS.map((f) => [f, $(f).value])), ts: Date.now() };
  let ok = false;
  try { localStorage.setItem(PLAN_KEY, JSON.stringify(o)); ok = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null')?.ts === o.ts; } catch { ok = false; }
  try { history.replaceState(null, '', `${location.pathname}${location.search}#plan=${planB64(o)}`); } catch { /* ohne Anker */ }
  const tm = new Date(o.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  planStatus(ok ? `Gespeichert um ${tm}.` : `Dieser Browser speichert nicht dauerhaft (z. B. privates Fenster). Die Werte stecken aber in der Adresse: Lesezeichen jetzt neu setzen oder „Plan-Link kopieren“.`, !ok);
}
let backtestCache = null, backtestKey = null;

function renderForecast(a, d) {
  const closes = d.candles.map((k) => k.c);
  const seed = Math.floor(Date.now() / 864e5); // gleicher Tag = gleiche Simulation
  const sma200 = a.ma.sma200;
  const cfg = readPlan();
  const daysLeft = Math.max(1, Math.round((cfg.end - new Date(new Date().toDateString()).getTime()) / 864e5) + 1);

  // Simulation bis Planende (für die Chance der Reserve-Limits) und für den gewählten Zeitraum
  const simPlan = simulate({ closes, price: a.price, vol30: a.values.vol30, horizon: Math.min(730, daysLeft), paths: 2000, seed, sma200 });
  const lowPlan = lowStats(simPlan);
  const sim = simulate({ closes, price: a.price, vol30: a.values.vol30, horizon: fcHorizon, paths: 2000, seed: seed + 1, sma200 });
  const low = lowStats(sim);
  const plan = planToday({ a, d, cfg, low: lowPlan });
  state.plan = plan;
  const eur = (x) => `${nf(0).format(x)} €`;

  // --- Empfehlung ---
  const cls2 = plan.errors.length || plan.phase === 'pending' ? 'a-none' : plan.m >= 1.1 ? 'a-strong' : plan.m <= 0.6 ? 'a-weak' : '';
  const ra = plan.reserveAction;
  const head = plan.phase === 'error' ? 'Keine Empfehlung'
    : plan.phase === 'pending' ? 'Heute nichts kaufen'
      : plan.today > 0.5 ? `Heute ${eur(plan.today)} kaufen${ra ? ` + ${eur(ra.amount)} aus der Reserve` : ''}` : ra ? `Heute ${eur(ra.amount)} aus der Reserve kaufen` : plan.progress.todayBought > 0 ? 'Heute nichts weiter kaufen' : 'Heute kein Kauf';
  const sub = plan.phase === 'active' || plan.phase === 'release'
    ? `${escapeHtml(plan.label)} · Faktor ${num(plan.m, 2)}${plan.progress.todayBought > 0 ? ` · heute schon eingetragen ${eur(plan.progress.todayBought)}` : ''}`
    : escapeHtml(plan.label);
  const accrue = (plan.phase === 'active' || plan.phase === 'release') && plan.today <= 0.5 && plan.nextBuy
    ? `<div class="small">Fällig seit dem letzten Kauf: <strong>${eur(plan.due)}</strong> von mindestens ${eur(plan.minBuy)}. Nächster Kauf voraussichtlich in <strong>${plan.nextBuy.days} ${plan.nextBuy.days === 1 ? 'Tag' : 'Tagen'}</strong> (ca. ${eur(plan.nextBuy.amount)}), je nach Faktor früher oder später.</div>`
    : '';
  $('fc-advice').className = `advice ${cls2}`;
  $('fc-advice').innerHTML = `<div class="eyebrow">Empfehlung für heute, ${dateOnly.format(new Date())}</div>
    <div class="big">${head}<small>${sub}</small></div>
    ${accrue}
    ${ra ? `<div class="small"><strong>Reserve:</strong> ${escapeHtml(ra.text)} <strong>${eur(ra.amount)}</strong>${plan.today > 0.5 ? ' Bitte als zwei Käufe eintragen: zuerst den Kernbetrag, dann die Reserve mit Haken „aus der Reserve“.' : ''}</div>` : ''}
    <ul>${plan.errors.map((g) => `<li class="guard">${escapeHtml(g)}</li>`).join('')}${plan.warnings.map((g) => `<li><span class="warn">Hinweis:</span> ${escapeHtml(g)}</li>`).join('')}${plan.guards.map((g) => `<li class="guard">${escapeHtml(g)}</li>`).join('')}
      ${plan.phase === 'release' ? `<li><strong>Nachlauf:</strong> Das Planende ist erreicht. Restliches Kernbudget und ungenutzte Reserve werden über ${plan.progress.daysInRelease} weitere Tage verteilt.</li>` : ''}
      <li><strong>Bodenbildung:</strong> ${plan.bottom.score <= -0.3 ? 'Der Abverkauf verschärft sich noch, die Rate ist gesenkt.' : plan.bottom.score >= 0.3 ? 'Es gibt Anzeichen einer Bodenbildung, die Rate ist erhöht.' : 'Keine klare Richtung, Rate nahe normal.'} (Signal ${num(plan.bottom.score * 100, 0)}/100)</li>
      <li><strong>Bewertung:</strong> ${plan.val >= 0.3 ? 'günstig' : plan.val <= -0.3 ? 'teuer' : 'neutral'} (${num(plan.val * 100, 0)}/100). ${plan.val > 0 && plan.bottom.score > 0 ? 'Günstige Bewertung verstärkt die Erhöhung.' : ''}</li>
      <li><strong>Marktphase:</strong> ${REGIME_DE[plan.reg.raw] || 'k. A.'}${plan.reg.raw ? ` seit ${plan.reg.since} Tagen${plan.reg.isConfirmed ? '' : ' (noch unbestätigt)'}` : ''}.</li></ul>
    <div class="tiny muted">Gekauft wird erst ab dem Mindestkauf; bis dahin sammelt sich die tägliche Rate an. Nach dem Kauf unten eintragen, dann beginnt das Ansparen neu.</div>`;
  const amt = $('log-amount');
  if (document.activeElement !== amt) amt.value = plan.today > 0.5 ? Math.round(plan.today) : ra ? Math.round(ra.amount) : 0;
  if (document.activeElement !== $('log-reserve')) $('log-reserve').checked = !!ra && plan.today <= 0.5;

  // --- Plan-Stand ---
  const pr = plan.progress;
  $('fc-status').querySelector('tbody').innerHTML = [
    ['Investiert', `${eur(pr.invested)} von ${eur(cfg.budget)} (${num(pr.pct * 100, 0)} %)<div class="progress"><span style="width:${Math.min(100, pr.pct * 100)}%"></span></div>`],
    ['Zeit vergangen', `${num(pr.elapsedPct * 100, 0)} % · noch ${pr.daysLeft} Tage bis ${dateOnly.format(new Date(cfg.end))}<div class="progress"><span style="width:${pr.elapsedPct * 100}%"></span></div>`],
    ['Kernbudget übrig', `${eur(pr.coreLeft)} von ${eur(pr.coreBudget)}`],
    ['Normale Tagesrate', `${eur(pr.daysLeft ? pr.coreLeft / pr.daysLeft : pr.coreLeft)} (Faktor 1)`],
    ['Reserve übrig', `${eur(pr.reserveLeft)} von ${eur(pr.reserveBudget)}`],
    ...(pr.cheapRelease > 0 ? [['Reserve-Freigabe', `${eur(pr.cheapRelease)} ins Kernbudget (Bewertung sehr günstig)`]] : []),
    ...(plan.tax && plan.tax.shortfall > 0.5 ? [['Steuer-Stichtag', `noch ${eur(plan.tax.shortfall)} vorzuziehen bis ${dateOnly.format(new Date(plan.tax.lastTaxDay))}`]] : []),
  ].map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`).join('');

  // --- Reserve ---
  $('fc-reserve').querySelector('tbody').innerHTML = plan.levels.length ? plan.levels.map((l) => `<tr><td>${usd(l.level)}${l.filled ? ' <span class="tiny muted">(ausgeführt)</span>' : l.hitNow ? ' <strong class="up">jetzt erreicht</strong>' : l.catchUp ? ' <strong class="up">berührt, nachholen</strong>' : ''}</td><td class="num">${signed(l.dist, 1)}</td><td class="num">${l.prob === null ? 'k. A.' : `${num(l.prob * 100, 0)} %`}</td><td class="num">${eur(l.amount)}</td></tr>`).join('') : (plan.progress.reserveBudget > 0 ? '<tr><td colspan="4" class="muted">Keine Reserve-Limits gesetzt.</td></tr>' : '<tr><td colspan="4" class="muted">Keine Crash-Reserve eingestellt.</td></tr>');
  $('fc-reserve-rules').textContent = 'Freigabe-Regeln: Wird ein Limit erreicht, wird diese Tranche gekauft (Limits werden von oben nach unten abgearbeitet). Wurde ein Limit seit Planstart berührt und liegt der Kurs höchstens 5 % darüber, wird die verpasste Tranche nachgeholt. Ist die Bewertung mindestens 21 Tage am Stück sehr günstig, wandert ein Drittel der Reserve ins Kernbudget. Bei Quanten-Alarm im Risiko-Radar gibt es kein Nachholen und keine Freigabe. Bei bestätigtem Bullenmarkt wird die ungenutzte Reserve auf die restlichen Plantage verteilt, nach Planende über 5 Wochen. Die Chance ist aus der Simulation bis Planende geschätzt.';

  // --- Faktoren ---
  const bp = plan.bottom.parts;
  const fmtRaw = (k, r) => (typeof r === 'string' ? r : k === 'ema' ? signed(r, 1) : k === 'vol' ? num(r, 2) : num(r, 0));
  $('fc-factors').querySelector('tbody').innerHTML = Object.entries(bp).map(([k, p]) => `<tr><td>${escapeHtml(p.label)}</td><td class="num">${escapeHtml(fmtRaw(k, p.raw))}</td><td class="num ${cls(p.s)}">${p.s === null ? 'k. A.' : `${p.s > 0 ? '+' : ''}${num(p.s * 100, 0)}`}</td></tr>`).join('')
    + `<tr><td><strong>Bodenbildungs-Signal (Mittel)</strong></td><td class="num"></td><td class="num ${cls(plan.bottom.score)}"><strong>${num(plan.bottom.score * 100, 0)}</strong></td></tr>`
    + `<tr><td>Bewertung (Mayer Multiple ${num(a.mayer, 2)}, 200-Wochen-Linie)</td><td class="num"></td><td class="num ${cls(plan.val)}">${num(plan.val * 100, 0)}</td></tr>`
    + `<tr><td><strong>Faktor für die Tagesrate</strong></td><td class="num"></td><td class="num"><strong>${num(plan.m, 2)}</strong></td></tr>`;

  // --- Historischer Test ---
  const key = `${d.candles.length}-${d.candles[d.candles.length - 1].t}`;
  if (backtestKey !== key) { backtestCache = planBacktest(d.candles); backtestKey = key; }
  const bt = backtestCache;
  if (!bt.n) { $('fc-backtest').innerHTML = '<p class="small muted">Für den historischen Test reicht die verfügbare Kurshistorie gerade nicht aus (Live-Quelle mit kurzer Historie).</p>'; }
  else {
  const tbl = (rows) => `<table class="table"><thead><tr><th>Variante</th><th class="num">Median</th><th class="num">schlechteste 10 %</th><th class="num">schlimmster</th><th class="num">besser als Sparplan</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${escapeHtml(r.name)}</td><td class="num">${num(r.median, 1)} %</td><td class="num">${num(r.p90, 1)} %</td><td class="num">${num(r.worst, 1)} %</td><td class="num">${r.beat === null ? '' : `${num(r.beat * 100, 0)} %`}</td></tr>`).join('')}</tbody></table>`;
  $('fc-backtest').innerHTML = `<p class="small muted">${bt.n} Zeiträume à ${Math.round(bt.H / 30)} Monate seit ${dateOnly.format(new Date(bt.from))} (Start alle 14 Tage). Kennzahl: Wie weit lag der Ø-Kaufpreis über dem tiefsten Kurs des Zeitraums? Kleiner ist besser. Reserve-Limits im Test relativ zum Startkurs (−24 % und −33 %).</p>
    ${tbl(bt.all)}${bt.bear ? `<div class="eyebrow" style="margin-top:8px">Nur Starts im Bärenmarkt (${bt.nBear}), vergleichbar mit heute</div>${tbl(bt.bear)}` : ''}
    <p class="small">Einordnung: Das Bodenbildungs-Signal verändert das Ergebnis kaum (im Rahmen des Zufalls). Die Crash-Reserve wirkt wie eine Versicherung: über alle Zeiträume leicht teurer, aber deutlich mildere schlimmste Fälle; in Bärenmarkt-Phasen verbessert sie Median und schlimmsten Fall. Die Zeiträume überlappen sich, und es gab nur einen großen Bärenmarkt; die Aussagekraft ist begrenzt.</p>`;
  }

  // --- Tiefpunkt-Simulation ---
  $('fc-regime').textContent = sim.regime
    ? `Start in der Phase „${REGIME_DE[sim.regime]}“; die Phase kann im Verlauf wechseln (historische Übergangswahrscheinlichkeiten). Phasentrend statistisch geschrumpft: ${signed(sim.driftMonth, 1)} pro Monat. Volatilität: Mischung aus aktuellem und langfristigem Wert.`
    : 'Simulation ohne Phasenmodell.';
  const rows = [
    ['Wird in 75 % der Fälle erreicht', low.q75],
    ['Wird in 50 % der Fälle erreicht (Median)', low.q50],
    ['Wird in 25 % der Fälle erreicht', low.q25],
    ['Wird in 10 % der Fälle erreicht (Crash)', low.q10],
  ];
  $('fc-low').querySelector('tbody').innerHTML = rows.map(([l, v]) => `<tr><td>${l}</td><td class="num">${usd(v)}</td><td class="num">${signed((v / a.price - 1) * 100, 1)}</td></tr>`).join('')
    + `<tr><td colspan="3" class="tiny muted">Tiefster Kurs innerhalb von ${fcHorizon} Tagen. In ${num(low.noLowerShare * 100, 0)} % der Simulationen wird der heutige Kurs nicht mehr unterschritten.</td></tr>`;
  const maxW = Math.max(...low.byWeek);
  $('fc-weeks').innerHTML = low.byWeek.map((x, w) => `<span class="${w === 0 ? 'now' : w >= low.best.from && w <= low.best.to ? 'hl' : ''}" style="height:${(x / maxW) * 100}%" title="${w === 0 ? 'Heute ist das Tief' : `Woche ${w}`}: ${num(x * 100, 1)} %"></span>`).join('');
  $('fc-when').innerHTML = `Am häufigsten fällt das Tief in <strong>Woche ${low.best.from} bis ${low.best.to}</strong> (${num(low.best.share * 100, 0)} % der Simulationen). Die Verteilung ist breit; ein exaktes Timing ist kaum möglich. Deshalb verteilt der Plan die Käufe über die Zeit und hält eine Reserve für tiefe Kurse.`;

  // --- Crash-Checkliste ---
  const ck = crashChecklist(a, { fng: d.fng, derivs: d.derivs, c4: d.c4 });
  $('fc-crash').innerHTML = ck.items.map((i) => `<li><span class="${i.ok ? 'ok' : 'no'}" aria-label="${i.ok ? 'erfüllt' : 'nicht erfüllt'}">${i.ok === null ? '·' : i.ok ? '✓' : '✕'}</span>${escapeHtml(i.label)} <span class="muted">(${escapeHtml(String(i.value))})</span></li>`).join('');
  const stabTxt = ck.stabilized === null ? '' : ck.stabilized ? ' Der 4h-Kurs schließt über seiner 21er-EMA: erstes Stabilisierungszeichen.' : ' Der 4h-Kurs liegt noch unter seiner 21er-EMA: noch keine Stabilisierung.';
  $('fc-crash-text').textContent = `${ck.hits} von ${ck.items.length} Kapitulationsmerkmalen erfüllt.${ck.hits >= 4 ? ' Historisch lagen solche Phasen oft nahe an wichtigen Tiefs; Reserve-Limits stehen lassen.' : ''}` + stabTxt;
}

// ---------------- Technische Änderungen (eingeklappt in der Methodik) ----------------
function renderChangelog() {
  const fmtD = (d) => { const [y, m, dd] = d.split('-').map(Number); return dateOnly.format(new Date(y, m - 1, dd)); };
  $('changelog-version').textContent = `aktuell Version ${CURRENT_VERSION}`;
  $('changelog').innerHTML = CHANGELOG.map((e) => `<div class="changelog-entry"><h3>Version ${escapeHtml(e.version)} · ${fmtD(e.date)}: ${escapeHtml(e.title)}${e.important ? '<span class="tag-important">Kauflogik geändert</span>' : ''}</h3><ul>${e.items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>`).join('');
}

// ---------------- Seit deinem letzten Besuch: Markt, Bitcoin, Kaufplan ----------------
const SNAP_KEY = 'btc-dash-market-snapshot';
function marketSnapshot() {
  const p = state.plan;
  return {
    t: Date.now(), price: state.a.price,
    plan: p ? { buy: p.today > 0.5, today: Math.round(p.today), reserveHit: !!(p.reserveAction && p.reserveAction.type === 'limit'),
      nearest: p.levels.filter((l) => !l.filled).map((l) => l.dist).sort((x, y) => y - x)[0] ?? null } : null,
  };
}
function lastVisit() {
  try { const s = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null'); if (s && s.t) return s; } catch { /* kein Speicher */ }
  return null;
}
// Stand der KI-Einschätzung zum Zeitpunkt des letzten Besuchs (für die Änderungsmarkierung)
function aiAtVisit(d) {
  const prev = lastVisit();
  const ai = d.sentiment && d.sentiment.ai;
  if (!prev || !ai || !ai.generated || Date.parse(ai.generated) <= prev.t) return null;
  const hist = (d.sentiment.aiHistory || []).filter((h) => h.generated && Date.parse(h.generated) <= prev.t);
  return hist.sort((x, y) => Date.parse(y.generated) - Date.parse(x.generated))[0] || null;
}
function diffInto(id, field, d) {
  const ai = d.sentiment.ai;
  const old = aiAtVisit(d);
  const el = $(id);
  if (!old || !old[field]) { el.textContent = ai[field]; return; }
  const df = diffSentences(old[field], ai[field]);
  el.innerHTML = df.sentences.map((x) => (x.isNew ? `<mark class="chg" title="neu seit deinem letzten Besuch">${escapeHtml(x.text)}</mark>` : escapeHtml(x.text))).join(' ')
    + (df.removed.length ? `<details class="removed"><summary>Nicht mehr enthalten (${df.removed.length})</summary><ul>${df.removed.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul></details>` : '');
}

function renderChanges() {
  const { a, d } = state;
  const prev = lastVisit();
  const since = prev ? prev.t : Date.now() - 864e5;
  const h = (Date.now() - since) / 3600e3;
  const sinceTxt = !prev ? 'in den letzten 24 Stunden' : h < 1 ? 'seit deinem letzten Besuch vor weniger als einer Stunde' : h < 48 ? `seit deinem letzten Besuch vor ${Math.round(h)} Stunden` : `seit deinem letzten Besuch vor ${Math.round(h / 24)} Tagen`;
  const ai = d.sentiment && d.sentiment.ai;
  const tf = new Intl.DateTimeFormat('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

  // 1) Kaufplan (aktuell, nur wenn etwas zu tun ist) und Kursveränderung
  const plan = state.plan, todo = [];
  if (plan && plan.reserveAction && plan.reserveAction.type === 'limit') todo.push(`Reserve-Limit erreicht: ${nf(0).format(plan.reserveAction.amount)} € aus der Reserve kaufen.`);
  if (plan && plan.today > 0.5) todo.push(`Kauf fällig: heute ${nf(0).format(plan.today)} € laut Kaufplan.`);
  const near = plan ? plan.levels.filter((l) => !l.filled && !l.hitNow && l.dist > -5)[0] : null;
  if (near) todo.push(`Reserve-Limit ${usd(near.level)} nur noch ${num(Math.abs(near.dist), 1)} % entfernt.`);
  const refPrice = prev ? prev.price : (d.candles.length > 1 ? d.candles[d.candles.length - 2].c : null);
  const dp = refPrice ? (a.price / refPrice - 1) * 100 : null;

  // 2) Kurzfazit: KI-Einordnung, wenn sie seit dem letzten Besuch neu ist
  const aiNew = ai && ai.change && Date.parse(ai.generated) > since;
  const summary = aiNew ? `<p class="statement-sm">${escapeHtml(ai.change)}</p><p class="tiny muted">KI-Einordnung vom ${dateTime.format(new Date(ai.generated))}</p>`
    : `<p class="small muted">${ai && ai.generated ? `Seit deinem letzten Besuch gibt es noch keine neue KI-Einordnung (nächste etwa alle 8 Stunden; letzte vom ${dateTime.format(new Date(ai.generated))}).` : 'Noch keine KI-Einordnung vorhanden.'}</p>`;

  // 3) Top 9 News
  const top = ((d.sentiment && d.sentiment.top) || []).slice(0, 9);
  const notes = (ai && ai.newsNotes) || {};
  const newsHtml = top.length ? `<ol class="topnews">${top.map((n) => {
    const isNew = n.firstSeen > since;
    const src = n.count > 1 ? `${escapeHtml(n.source)} und ${n.count - 1} weitere Quelle${n.count > 2 ? 'n' : ''}` : escapeHtml(n.source);
    return `<li class="${isNew ? 'is-new' : 'is-old'}">${isNew ? '<span class="badge-new">neu</span>' : ''}<span class="tn-title">${n.url ? `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>` : escapeHtml(n.title)}</span>
      <span class="meta">${escapeHtml(n.topic)} · ${src} · ${n.date ? tf.format(new Date(n.date)) : ''}</span>${notes[n.id] ? `<span class="tn-note">Bedeutung für BTC: ${escapeHtml(notes[n.id])}</span>` : ''}</li>`;
  }).join('')}</ol>` : '<p class="small muted">Noch keine Top-Meldungen (entstehen beim nächsten Lauf der Action).</p>';
  const nNew = top.filter((n) => n.firstSeen > since).length;

  // 4) Zeitleiste aus den Momentaufnahmen der Action
  const ev = timelineEvents(d.history || [], since).slice(0, 25);
  const KIND = { kauf: 'Kauf', bitcoin: 'Bitcoin', markt: 'Markt', stimmung: 'Stimmung' };
  const tl = ev.length ? `<ul class="timeline">${ev.map((e) => `<li class="w${e.weight}"><span class="when">${tf.format(new Date(e.t))}</span><span class="kind">${KIND[e.kind] || ''}</span><span>${escapeHtml(e.text)}</span></li>`).join('')}</ul>` : '<p class="small muted">Keine größeren Veränderungen im Verlauf.</p>';

  const box = $('whatsnew');
  box.className = `whatsnew${todo.length ? ' important' : ''}`;
  box.innerHTML = `<h2>Was hat sich verändert, ${escapeHtml(sinceTxt)}?</h2>
    ${todo.length ? `<ul class="todo">${todo.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : ''}
    ${dp !== null ? `<p class="small">Bitcoin: <strong class="${cls(dp)}">${signed(dp, 1)}</strong> auf ${usd(a.price)} · ${ev.length} Veränderung${ev.length === 1 ? '' : 'en'} im Verlauf · ${nNew} neue Top-Meldung${nNew === 1 ? '' : 'en'}</p>` : ''}
    ${summary}
    <div class="eyebrow" style="margin-top:10px">Top 9 Meldungen nach Relevanz</div>${newsHtml}
    <details class="breakdown"${ev.some((e) => e.weight >= 3) ? ' open' : ''}><summary>Verlauf ${escapeHtml(sinceTxt)} (${ev.length})</summary>${tl}</details>
    <div class="actions"><button class="btn" type="button" id="whatsnew-ok">Gelesen</button><span class="tiny muted">Markiert den aktuellen Stand; danach zählen nur neue Veränderungen.</span></div>`;
  box.hidden = false;
  if (!prev) { try { localStorage.setItem(SNAP_KEY, JSON.stringify({ ...marketSnapshot(), t: since })); } catch { /* kein Speicher */ } }
  $('whatsnew-ok').addEventListener('click', () => {
    try { localStorage.setItem(SNAP_KEY, JSON.stringify(marketSnapshot())); } catch { /* kein Speicher */ }
    renderAll();
  });
  markSections(ev, aiNew);
}

// Dezente „geändert“-Markierung an Bereichen, die sich seit dem letzten Besuch verändert haben
function markSections(ev, aiNew) {
  document.querySelectorAll('.chg-dot').forEach((x) => x.remove());
  const mark = (id, title) => { const h = $(id); if (h) h.insertAdjacentHTML('beforeend', ` <span class="chg-dot" title="${escapeHtml(title)}">geändert</span>`); };
  const has = (re) => ev.some((e) => re.test(e.text));
  if (has(/Gesamtbild|Trend/)) mark('h-overall', 'Gesamtbild oder Trend hat sich verändert');
  if (aiNew) { mark('h-mood', 'Neue KI-Einschätzung'); mark('h-media', 'Neue KI-Einschätzung'); }
  if (ev.some((e) => e.kind === 'markt' && !/KI-Blasen/.test(e.text))) mark('h-radar', 'Signale im Risiko-Radar haben sich verändert');
  if (has(/KI-Blasen/)) mark('h-ai', 'KI-Blasen-Risiko hat sich verändert');
  if (has(/Börsenbestände/)) mark('h-chain', 'Signal der Börsenbestände hat sich verändert');
  if (has(/Kauf-Faktor|Marktphase/)) mark('h-fc', 'Kaufplan-Faktor oder Marktphase hat sich verändert');
}

// ---------------- Neue Version verfügbar? ----------------
// Vergleicht die Code-Kennung dieser Seite mit der zuletzt veröffentlichten (version.json, wird beim Veröffentlichen erzeugt).
async function checkForUpdate() {
  const own = document.querySelector('meta[name="build"]')?.content;
  if (!own || own === 'dev') return; // lokal bzw. ungebaut: nichts prüfen
  try {
    const v = await getJSON(`version.json?t=${Date.now()}`);
    if (!v || !v.code || v.code === own) { $('update').hidden = true; return; }
    $('update').innerHTML = `<h2>Neue Version verfügbar${v.version ? ` (Version ${escapeHtml(v.version)})` : ''}</h2>
      <p class="small">Seit dem Öffnen der Seite wurde eine neue Version veröffentlicht. Lade die Seite neu, um sie zu nutzen; danach siehst du, was sich geändert hat.</p>
      <div class="actions"><button class="btn" type="button" id="update-btn">Seite neu laden</button></div>`;
    $('update').hidden = false;
    $('update-btn').addEventListener('click', () => { location.replace(`${location.pathname}?v=${encodeURIComponent(v.code)}${location.hash}`); });
  } catch { /* Prüfung ist optional */ }
}

// ---------------- Ablauf ----------------
let state = null;

function renderAll() {
  const { a, d } = state;
  const steps = [
    ['Kopfzeile', () => renderHeader(a, d)], ['Gesamtbild', () => renderHero(a)], ['Stimmung', () => renderMood(a, d)],
    ['Kurzfrist-Kompass', () => renderShort(a, d)], ['Eilmeldungen', () => renderBreaking(d)], ['Kaufplan', () => renderForecast(a, d)],
    ['Risiko-Radar', () => renderRadar(d)], ['Wettmärkte-Einordnung', () => renderPredContext(a, d)], ['Chip-Konflikt', () => renderChips(d)],
    ['Medien-Kontrast', () => renderMedia(d)], ['KI-Blase', () => renderAi(d)], ['Strategy', () => renderStrategy(d)], ['Akkumulation', () => renderOnchain(d)], ['Kredit', () => renderCredit(d)],
    ['Wettmärkte', () => renderPredictions(d)], ['Makro-News', () => renderMacroNews(d)], ['Kacheln', () => renderTiles(a, d)],
    ['Tabellen', () => renderTables(a, d)], ['Signale', () => renderSignals(a)], ['Derivate', () => renderDerivs(a, d)],
    ['Stimmen', () => renderHeadlines(d)], ['Quellen', () => renderStatus(d)], ['Charts', () => renderCharts(a, d)],
    ['Veränderungen seit dem letzten Besuch', () => renderChanges()],
  ];
  const failed = [];
  for (const [name, fn] of steps) { try { fn(); } catch (e) { failed.push(name); console.error(name, e); } }
  if (failed.length) { $('error').hidden = false; $('error').textContent = `Einige Bereiche konnten nicht angezeigt werden: ${failed.join(', ')}. Die übrigen Daten sind aktuell.`; }
}

function renderChartsOnly() {
  if (!state) return;
  renderCharts(state.a, state.d);
  renderShortChart(state.d, state.st);
  renderAi(state.d);
  renderStrategy(state.d);
  renderOnchain(state.d);
  renderCredit(state.d);
}

async function load() {
  checkForUpdate();
  const btn = $('refresh-btn');
  btn.disabled = true;
  btn.textContent = '↻ Lädt …';
  try {
    const d = await loadAll();
    const a = analyze({ candles: d.candles, fng: d.fng, derivs: d.derivs, sentiment: d.sentiment, community: d.community });
    state = { a, d };
    $('error').hidden = true;
    renderAll();
  } catch (e) {
    $('error').hidden = false;
    $('error').textContent = `Daten konnten nicht geladen werden: ${e.message}. Bitte später erneut versuchen.`;
    if (!state) $('updated').textContent = 'Keine Daten';
  } finally {
    btn.disabled = false;
    btn.textContent = '↻ Jetzt aktualisieren';
  }
}

function bindOnce() {
  $('refresh-btn').addEventListener('click', load);
  let local = null;
  try { local = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null'); } catch { /* kein Speicher */ }
  const fromHash = planFromHash();
  // Die neueste Fassung gewinnt (alte Speicherstände ohne Zeitstempel zählen als älteste)
  const saved = [local, fromHash].filter(Boolean).sort((x, y) => (y.ts || 0) - (x.ts || 0))[0] || null;
  if (saved) for (const id of PLAN_FIELDS) if (saved[id] !== undefined && saved[id] !== null) $(id).value = saved[id];
  if (saved) savePlan();
  try { navigator.storage?.persist?.(); } catch { /* optional */ }
  $('pl-copy').addEventListener('click', async () => {
    savePlan();
    try { await navigator.clipboard.writeText(location.href); planStatus('Plan-Link kopiert. Als Lesezeichen speichern oder in einem anderen Browser öffnen, dann sind die Werte dort auch.'); } catch { planStatus('Kopieren nicht möglich. Die aktuelle Adresse in der Adresszeile enthält deine Werte.', true); }
  });
  window.addEventListener('pagehide', savePlan);
  if (localDay($('pl-start').value) === null) { $('pl-start').value = isoDay(Date.now()); savePlan(); }
  if (localDay($('pl-end').value) === null) { $('pl-end').value = '2027-03-31'; savePlan(); }
  if (!saved) planStatus('Keine gespeicherten Plan-Werte gefunden, es gelten die Standardwerte. Trag deine Werte ein, sie werden automatisch gespeichert.', true);
  // Datum von Hand geändert: der alte Tagesbetrag gehört nicht zum neuen Datum
  $('pl-todaydate').addEventListener('input', () => { $('pl-todaybought').value = '0'; });
  for (const id of PLAN_FIELDS) for (const ev of ['input', 'change']) $(id).addEventListener(ev, () => { savePlan(); if (state) renderForecast(state.a, state.d); });
  $('log-btn').addEventListener('click', () => {
    const v = parseFloat($('log-amount').value);
    if (!Number.isFinite(v) || v <= 0) { $('log-msg').textContent = 'Bitte einen Betrag größer 0 eingeben.'; return; }
    const add = (id, x) => { $(id).value = String(Math.round(((parseFloat($(id).value) || 0) + x) * 100) / 100); };
    add('pl-inv', v);
    if ($('log-reserve').checked) add('pl-resused', v);
    else {
      const today = isoDay(Date.now());
      if ($('pl-todaydate').value !== today) { $('pl-todaydate').value = today; $('pl-todaybought').value = '0'; }
      add('pl-todaybought', v);
    }
    savePlan();
    $('log-msg').textContent = `${nf(0).format(v)} € eingetragen${$('log-reserve').checked ? ' (Reserve)' : ''}.`;
    if (state) renderForecast(state.a, state.d);
  });
  document.querySelectorAll('[data-fh]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-fh]').forEach((x) => x.classList.toggle('active', x === b));
    fcHorizon = +b.dataset.fh;
    if (state) renderForecast(state.a, state.d);
  }));
  document.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-range]').forEach((x) => x.classList.toggle('active', x === b));
    range = +b.dataset.range;
    if (state) renderCharts(state.a, state.d);
  }));
  document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('active', x === b));
    headlineKind = b.dataset.kind;
    if (state) renderHeadlines(state.d);
  }));
  document.querySelectorAll('[data-topic]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-topic]').forEach((x) => x.classList.toggle('active', x === b));
    newsTopic = b.dataset.topic;
    if (state) renderMacroNews(state.d);
  }));
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(renderChartsOnly, 150); });
}

bindOnce();
try { renderChangelog(); } catch (e) { console.error('Was ist neu', e); }
load();
