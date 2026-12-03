// Makro-, Risiko- und Wettmarktdaten für das Dashboard (data/macro.json).
// Läuft täglich in der GitHub Action. Jede Quelle ist optional: Fehler werden protokolliert, nicht abgebrochen.
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { fetchJSON, yahooDaily, fredSeries, googleNews, sleep } from './lib/fetch.mjs';
import { sma, rsi } from '../assets/indicators.js';
import { scenarioFor } from './lib/scenarios.mjs';
import { exchangeStats } from '../assets/onchain.js';

const DATA = new URL('../data/', import.meta.url);
const status = [];
const ok = (name, info = '') => status.push({ name, ok: true, info });
const fail = (name, e) => status.push({ name, ok: false, error: e.message || String(e) });
const round = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const pct = (a, b) => (a / b - 1) * 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const scale = (v, lo, hi) => clamp(((v - lo) / (hi - lo)) * 100, 0, 100);

// Kennzahlen aus einer Tagesreihe [{t,c}]
function stats(series) {
  const c = series.map((p) => p.c);
  const n = c.length;
  const last = c[n - 1];
  const s200 = sma(c, 200)[n - 1];
  const s50 = sma(c, 50)[n - 1];
  const r = rsi(c, 14)[n - 1];
  const hi = Math.max(...c.slice(-252));
  const back = (d) => (n > d ? pct(last, c[n - 1 - d]) : null);
  return {
    last: round(last), d1: round(back(1)), m1: round(back(21)), m3: round(back(63)), y1: round(back(252)),
    distSma200: s200 ? round(pct(last, s200)) : null, distSma50: s50 ? round(pct(last, s50)) : null,
    rsi: round(r, 1), drawdown: round(pct(last, hi)), high52: round(hi),
  };
}
// Verlauf für Mini-Charts: wöchentliche Punkte des letzten Jahres
const spark = (series, days = 365) => {
  const cut = series[series.length - 1].t - days * 864e5;
  return series.filter((p, i) => p.t >= cut && (i % 5 === 0 || i === series.length - 1)).map((p) => [p.t, round(p.c ?? p.v, 4)]);
};

async function yahoo(symbol, range = '2y') {
  try {
    const r = await yahooDaily(symbol, range);
    ok(`Yahoo ${symbol}`);
    return r;
  } catch (e) { fail(`Yahoo ${symbol}`, e); return null; }
}

async function fred(id, years = 6) {
  try {
    const s = await fredSeries(id, years);
    ok(`FRED ${id}`);
    return s;
  } catch (e) { fail(`FRED ${id}`, e); return null; }
}

async function news(label, query, opts) {
  try {
    const items = await googleNews(query, opts);
    ok(`News: ${label}`, `${items.length}`);
    return items;
  } catch (e) { fail(`News: ${label}`, e); return []; }
}

// ---------------- KI-Sektor ----------------
const AI_TICKERS = [
  ['NVDA', 'Nvidia'], ['MSFT', 'Microsoft'], ['GOOGL', 'Alphabet'], ['AMZN', 'Amazon'], ['META', 'Meta'],
  ['ORCL', 'Oracle'], ['AVGO', 'Broadcom'], ['AMD', 'AMD'], ['TSM', 'TSMC'], ['CRWV', 'CoreWeave'], ['SOXX', 'Halbleiter-ETF'], ['QQQ', 'Nasdaq 100'],
];

async function aiSector() {
  const rows = [];
  for (const [sym, name] of AI_TICKERS) {
    const r = await yahoo(sym);
    if (r) {
      const st = stats(r.series);
      // Fallhöhe: Kursgewinn gegenüber dem Niveau vor rund 2 Jahren (Beginn der Datenreihe)
      const base = r.series[0].c;
      rows.push({ symbol: sym, name, ...st, base2y: round(base), fall: round(pct(st.last, base), 1), peakRunup: round(pct(st.high52, base), 1),
        spark: ['NVDA', 'QQQ', 'SOXX', 'ORCL'].includes(sym) ? spark(r.series) : undefined, _series: r.series });
    }
    await sleep(400);
  }
  const stocks = rows.filter((r) => !['SOXX', 'QQQ', 'CRWV'].includes(r.symbol));
  const avg = (f) => { const v = stocks.map(f).filter((x) => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const parts = [
    { label: 'Abstand zur 200-Tage-Linie (Ø)', raw: avg((r) => r.distSma200), s: null, lo: -15, hi: 40, unit: '%' },
    { label: 'Performance 1 Jahr (Ø)', raw: avg((r) => r.y1), s: null, lo: -10, hi: 80, unit: '%' },
    { label: 'RSI 14 (Ø)', raw: avg((r) => r.rsi), s: null, lo: 35, hi: 75, unit: '' },
    { label: 'Anteil über 200-Tage-Linie', raw: stocks.length ? (stocks.filter((r) => r.distSma200 > 0).length / stocks.length) * 100 : null, s: null, lo: 20, hi: 100, unit: '%' },
  ];
  parts.forEach((p) => { p.s = p.raw === null ? null : round(scale(p.raw, p.lo, p.hi), 0); p.raw = round(p.raw, 1); });
  const used = parts.filter((p) => p.s !== null);
  const score = used.length ? used.reduce((a, p) => a + p.s, 0) / used.length : null;
  return { score: round(score, 0), parts, rows };
}

// ---------------- Strategy (MSTR) ----------------
async function strategy(btcCandles) {
  const out = { price: null, holdings: null };
  const r = await yahoo('MSTR');
  if (r) {
    Object.assign(out, { price: stats(r.series), spark: spark(r.series) });
    // MSTR relativ zu BTC (Tagesschluss, gleiche Kalendertage)
    if (btcCandles && btcCandles.length) {
      const btc = new Map(btcCandles.map((c) => [new Date(c[0]).toISOString().slice(0, 10), c[4]]));
      const ratio = r.series.map((p) => {
        const b = btc.get(new Date(p.t).toISOString().slice(0, 10));
        return b ? { t: p.t, c: p.c / b * 1e4 } : null;
      }).filter(Boolean);
      if (ratio.length > 30) {
        const st = stats(ratio);
        out.vsBtc = { m1: st.m1, m3: st.m3, y1: st.y1, drawdown: st.drawdown };
      }
    }
  }
  try {
    const t = await fetchJSON('https://api.coingecko.com/api/v3/companies/public_treasury/bitcoin');
    const s = t.companies.find((c) => /strategy|microstrategy/i.test(c.name));
    out.treasury = { totalCompanies: round(t.total_holdings, 0), totalValueUsd: round(t.total_value_usd, 0) };
    if (s) {
      out.holdings = {
        btc: s.total_holdings, valueUsd: round(s.total_current_value_usd, 0), costUsd: round(s.total_entry_value_usd, 0),
        avgCost: s.total_holdings ? round(s.total_entry_value_usd / s.total_holdings, 0) : null, supplyPct: s.percentage_of_total_supply,
      };
      out.holdings.unrealizedPct = out.holdings.costUsd ? round(pct(out.holdings.valueUsd, out.holdings.costUsd), 1) : null;
    }
    out.topCompanies = t.companies.slice(0, 6).map((c) => ({ name: c.name, btc: c.total_holdings }));
    ok('CoinGecko Treasuries');
  } catch (e) { fail('CoinGecko Treasuries', e); }
  return out;
}

// ---------------- Stablecoins ----------------
async function stablecoins() {
  try {
    const p = await fetchJSON('https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin,dai&vs_currencies=usd');
    ok('CoinGecko Stablecoins');
    return [['USDT', p.tether], ['USDC', p['usd-coin']], ['DAI', p.dai]].filter(([, v]) => v).map(([k, v]) => ({ symbol: k, price: v.usd, dev: round((v.usd - 1) * 100, 3) }));
  } catch (e) { fail('CoinGecko Stablecoins', e); return []; }
}

// ---------------- FRED: Kredit, Zinsen, Verschuldung ----------------
const FRED = {
  hyOas: ['BAMLH0A0HYM2', 'Risikoaufschlag High-Yield-Anleihen (USA)', '%'],
  igOas: ['BAMLC0A0CM', 'Risikoaufschlag Investment-Grade-Anleihen (USA)', '%'],
  bbbOas: ['BAMLC0A4CBBB', 'Risikoaufschlag BBB-Anleihen (USA)', '%'],
  stress: ['STLFSI4', 'St. Louis Fed Financial Stress Index', ''],
  nfci: ['NFCI', 'Chicago Fed Financial Conditions', ''],
  y10: ['DGS10', 'Rendite 10-jährige US-Staatsanleihe', '%'],
  curve: ['T10Y2Y', 'Zinskurve 10J minus 2J (USA)', '%-Pkt.'],
  debt: ['GFDEBTN', 'US-Staatsschulden gesamt', 'Mio. $'],
  debtGdp: ['GFDEGDQ188S', 'US-Staatsschulden in % des BIP', '%'],
  interest: ['A091RC1Q027SBEA', 'US-Zinsausgaben des Bundes (annualisiert)', 'Mrd. $'],
  jp10: ['IRLTLT01JPM156N', 'Rendite 10-jährige japanische Staatsanleihe', '%'],
  de10: ['IRLTLT01DEM156N', 'Rendite 10-jährige Bundesanleihe', '%'],
  fedBs: ['WALCL', 'Bilanzsumme der US-Notenbank', 'Mio. $'],
};

async function fredAll() {
  const out = {};
  for (const [key, [id, label, unit]] of Object.entries(FRED)) {
    const s = await fred(id, key === 'debtGdp' || key === 'interest' || key === 'debt' ? 12 : 4);
    if (s) {
      const last = s[s.length - 1];
      const ago = (days) => { const t = last.t - days * 864e5; const p = [...s].reverse().find((x) => x.t <= t); return p ? p.v : null; };
      out[key] = { id, label, unit, value: last.v, date: last.t, m1: ago(30), y1: ago(365), spark: s.filter((_, i) => i % Math.max(1, Math.floor(s.length / 80)) === 0 || i === s.length - 1).map((p) => [p.t, p.v]) };
    }
    await sleep(300);
  }
  return out;
}

// ---------------- Wettmärkte ----------------
const parseArr = (v) => { try { return Array.isArray(v) ? v : JSON.parse(v); } catch { return []; } };

async function polymarket() {
  try {
    const ev = await fetchJSON('https://gamma-api.polymarket.com/events?closed=false&tag_slug=bitcoin&limit=100&order=volume24hr&ascending=false');
    const soon = Date.now() + 36 * 3600e3;
    const cand = ev.filter((e) => /bitcoin|btc/i.test(e.title) && /price|hit|above|below|reach/i.test(e.title) && Date.parse(e.endDate) > soon)
      .sort((a, b) => Date.parse(a.endDate) - Date.parse(b.endDate));
    // Je Typ das nächstliegende Event: Kurs an einem Datum, Höchst-/Tiefstkurs im Monat, im Jahr
    const pick = [];
    const take = (re, minDays = 1.5) => { const e = cand.find((x) => re.test(x.title) && !pick.includes(x) && Date.parse(x.endDate) > Date.now() + minDays * 864e5); if (e) pick.push(e); };
    take(/above .* on|price on/i);
    take(/hit in (january|february|march|april|may|june|july|august|september|october|november|december)/i, 7);
    take(/(in|by) 20\d\d|this year|end of/i, 7);
    const events = pick.map((e) => ({
      title: e.title, url: `https://polymarket.com/event/${e.slug}`, end: e.endDate, volume: round(+e.volume, 0),
      markets: (e.markets || []).filter((m) => !m.closed && m.active !== false).map((m) => {
        const outs = parseArr(m.outcomes), prices = parseArr(m.outcomePrices).map(Number);
        const yi = outs.findIndex((o) => /^yes$/i.test(o));
        return { label: m.groupItemTitle || m.question, threshold: m.groupItemThreshold !== undefined ? +m.groupItemThreshold : null, prob: yi >= 0 ? round(prices[yi] * 100, 1) : null, volume: round(+m.volume, 0) };
      }).filter((m) => m.prob !== null).map((m) => {
        const num = parseFloat(String(m.label).replace(/[^\d.]/g, ''));
        const down = /↓|below|less|dip/i.test(m.label);
        return { ...m, level: Number.isFinite(num) ? num : null, dir: down ? 'down' : /↑|above|reach|hit/i.test(m.label) ? 'up' : null };
      }).sort((a, b) => (a.dir === b.dir ? (a.level ?? 0) - (b.level ?? 0) : a.dir === 'down' ? -1 : 1)),
    })).filter((e) => e.markets.length);
    ok('Polymarket', `${events.length} Events`);
    return events;
  } catch (e) { fail('Polymarket', e); return []; }
}

async function kalshi() {
  const out = [];
  for (const [series, label] of [['KXBTCMAXM', 'Höchstkurs im Monat'], ['KXBTCMINMON', 'Tiefstkurs im Monat'], ['KXBTCMAXY', 'Höchstkurs im Jahr'], ['KXBTCMINY', 'Tiefstkurs im Jahr']]) {
    try {
      const j = await fetchJSON(`https://api.elections.kalshi.com/trade-api/v2/events?series_ticker=${series}&status=open&with_nested_markets=true&limit=4`);
      for (const e of j.events || []) {
        const closesSoon = (e.markets || []).some((m) => Date.parse(m.close_time) < Date.now() + 3 * 864e5);
        if (closesSoon) continue;
        const markets = (e.markets || []).map((m) => {
          const bid = parseFloat(m.yes_bid_dollars), ask = parseFloat(m.yes_ask_dollars), last = parseFloat(m.last_price_dollars);
          // Mittelkurs nur bei engem Spread; sonst ist der Wert nicht aussagekräftig
          let p = null;
          if (Number.isFinite(bid) && Number.isFinite(ask) && ask > 0 && ask - bid <= 0.1) p = (bid + ask) / 2;
          else if (Number.isFinite(ask) && ask > 0 && ask <= 0.03) p = ask / 2; // sehr unwahrscheinliche Marken
          const strike = m.strike_type === 'less' ? (m.cap_strike ?? m.floor_strike) : (m.floor_strike ?? m.cap_strike);
          const dir = m.strike_type === 'less' || /below/i.test(m.yes_sub_title || '') ? 'down' : 'up';
          const label = strike ? `${dir === 'down' ? 'unter' : 'über'} ${Math.round(strike).toLocaleString('de-DE')} $` : (m.yes_sub_title || m.title);
          return { label, strike, dir, prob: p === null ? null : round(p * 100, 1), volume: round(parseFloat(m.volume_fp ?? m.volume ?? 0), 0) };
        }).filter((m) => m.prob !== null && m.volume > 0).sort((a, b) => (a.strike ?? 0) - (b.strike ?? 0));
        if (markets.length) { out.push({ title: `${e.title}${e.sub_title ? ` (${e.sub_title})` : ''}`, kind: label, end: (e.markets[0] && e.markets[0].close_time) || null, url: `https://kalshi.com/markets/${series.toLowerCase()}`, markets }); break; }
      }
      ok(`Kalshi ${series}`);
    } catch (e) { fail(`Kalshi ${series}`, e); }
  }
  return out;
}

// ---------------- Risiko-Radar ----------------
// ---------------- KI-Blasen-Risiko ----------------
// Risiko eines (weiteren) deutlichen Einbruchs: Fallhöhe, Trendbruch, Kreditstress, Blasen-Schlagzeilen.
function corrReturns(a, b, days = 90) {
  const mb = new Map(b.map((p) => [new Date(p.t).toISOString().slice(0, 10), p.c]));
  const pairs = [];
  for (let i = 1; i < a.length; i++) {
    const d0 = new Date(a[i - 1].t).toISOString().slice(0, 10), d1 = new Date(a[i].t).toISOString().slice(0, 10);
    if (mb.has(d0) && mb.has(d1)) pairs.push([Math.log(a[i].c / a[i - 1].c), Math.log(mb.get(d1) / mb.get(d0))]);
  }
  const x = pairs.slice(-days);
  if (x.length < 30) return null;
  const mx = x.reduce((s, p) => s + p[0], 0) / x.length, my = x.reduce((s, p) => s + p[1], 0) / x.length;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [u, v] of x) { sxy += (u - mx) * (v - my); sxx += (u - mx) ** 2; syy += (v - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}

function bubbleRisk(ai, aiNews, btcCandles) {
  const stocks = ai.rows.filter((r) => !['SOXX', 'QQQ', 'CRWV'].includes(r.symbol));
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const fall = avg(stocks.map((r) => r.fall).filter((v) => v !== null));          // verbleibender Gewinn vs. vor 2 Jahren
  const runup = avg(stocks.map((r) => r.peakRunup).filter((v) => v !== null));    // Gewinn bis zum 52-Wochen-Hoch
  const dd = avg(stocks.map((r) => r.drawdown).filter((v) => v !== null));
  const below = stocks.length ? (stocks.filter((r) => r.distSma200 < 0).length / stocks.length) * 100 : null;
  const credit = ai.rows.filter((r) => ['ORCL', 'CRWV'].includes(r.symbol)).map((r) => r.drawdown);
  const creditDd = credit.length ? Math.min(...credit) : null;
  const newsCount = (aiNews || []).filter((n) => /bubble|blase|burst|platz|crash|selloff|sell-off/i.test(n.title)).length;
  const parts = [
    { key: 'fall', label: 'Fallhöhe: Gewinn über dem Niveau von vor 2 Jahren (Ø)', raw: fall, unit: '%', s: fall === null ? null : scale(fall, 0, 150), w: 0.35,
      note: 'Je mehr Kursgewinn noch im Markt steckt, desto tiefer kann es beim Platzen gehen.' },
    { key: 'trend', label: 'Trendbruch: Anteil unter der 200-Tage-Linie', raw: below, unit: '%', s: below, w: 0.25,
      note: 'Brechen die Leitwerte ihren langfristigen Trend, beginnt oft die Phase des Platzens.' },
    { key: 'credit', label: 'Kreditstress: Oracle/CoreWeave vom Hoch (schwächster Wert)', raw: creditDd, unit: '%', s: creditDd === null ? null : scale(-creditDd, 10, 60), w: 0.25,
      note: 'Schuldenfinanzierte KI-Infrastruktur reagiert zuerst, wenn Finanzierung knapp wird.' },
    { key: 'news', label: 'Blasen- und Crash-Schlagzeilen (2 Tage)', raw: newsCount, unit: '', s: scale(newsCount, 0, 10), w: 0.15,
      note: 'Häufen sich Blasen-Schlagzeilen, ist das Thema im Markt angekommen.' },
  ];
  const used = parts.filter((p) => p.s !== null);
  const wSum = used.reduce((a, p) => a + p.w, 0);
  const risk = wSum ? used.reduce((a, p) => a + p.s * p.w, 0) / wSum : null;
  parts.forEach((p) => { p.raw = p.raw === null ? null : round(p.raw, 1); p.s = p.s === null ? null : round(p.s, 0); });

  // Phase anhand von Aufblähung, Rückgang und Trend
  let phase;
  if (runup !== null && runup < 30) phase = { key: 'none', label: 'Keine Blase erkennbar', text: 'Die Kurse der KI-Werte sind in den letzten zwei Jahren nicht außergewöhnlich gestiegen.' };
  else if (dd > -10 && below < 40) phase = { key: 'hot', label: 'Überhitzung', text: 'Starker Anstieg, Trend intakt. Das Risiko liegt in der Fallhöhe, ein Auslöser fehlt noch.' };
  else if (dd > -25) phase = { key: 'burst', label: 'Platzen beginnt', text: 'Die Leitwerte fallen deutlich vom Hoch und brechen ihre Trends. In dieser Phase beschleunigen sich Rückgänge oft.' };
  else if (below >= 60) phase = { key: 'selloff', label: 'Ausverkauf läuft', text: 'Breiter Rückgang deutlich unter die Hochs, die meisten Werte unter der 200-Tage-Linie. Ein Teil der Luft ist raus, die Fallhöhe entscheidet über den weiteren Verlauf.' };
  else phase = { key: 'base', label: 'Bodenbildung möglich', text: 'Deutlicher Rückgang, aber erste Werte erholen sich über ihre 200-Tage-Linie.' };

  const qqq = ai.rows.find((r) => r.symbol === 'QQQ');
  const corr = btcCandles && qqq ? corrReturns(qqq._series, btcCandles.map((c) => ({ t: c[0], c: c[4] }))) : null;
  return {
    risk: round(risk, 0), parts, phase, runup: round(runup, 1), fall: round(fall, 1), drawdown: round(dd, 1),
    corrBtcQqq: round(corr, 2),
    contagion: corr === null ? null : corr > 0.5 ? 'hoch' : corr > 0.25 ? 'mittel' : 'gering',
  };
}

function radar(m) {
  const items = [];
  const add = (key, label, value, display, level, note) => items.push({ key, label, value, display, level, note });
  const lv = (v, warn, alert, higherIsWorse = true) => (v === null || v === undefined ? 'na'
    : higherIsWorse ? (v >= alert ? 'alert' : v >= warn ? 'warn' : 'ok') : (v <= alert ? 'alert' : v <= warn ? 'warn' : 'ok'));
  const f = m.fred;
  const vix = m.vix && m.vix.last;
  add('vix', 'Aktien-Volatilität (VIX)', vix, vix, lv(vix, 20, 30), 'Über 20 nervös, über 30 Panik.');
  if (f.hyOas) {
    const chg = f.hyOas.m1 !== null ? f.hyOas.value - f.hyOas.m1 : null;
    const l = lv(f.hyOas.value, 4, 5.5);
    add('hy', 'Ramsch-Anleihen-Spread', f.hyOas.value, `${f.hyOas.value} %`, chg !== null && chg > 1 ? 'alert' : l, `Aufschlag für riskante Firmenanleihen. 30 Tage: ${chg === null ? 'k. A.' : `${chg > 0 ? '+' : ''}${round(chg, 2)} %-Pkt.`}`);
  }
  if (f.bbbOas) add('bbb', 'BBB-Anleihen-Spread', f.bbbOas.value, `${f.bbbOas.value} %`, lv(f.bbbOas.value, 1.6, 2.3), 'Unterste Investment-Grade-Stufe; hier stehen viele schuldenfinanzierte Konzerne.');
  if (f.stress) add('stress', 'Finanzstress-Index (St. Louis Fed)', f.stress.value, round(f.stress.value, 2), lv(f.stress.value, 0, 1.5), 'Über 0 überdurchschnittlicher Stress.');
  if (f.nfci) add('nfci', 'Finanzierungsbedingungen (Chicago Fed)', f.nfci.value, round(f.nfci.value, 2), lv(f.nfci.value, 0, 0.5), 'Über 0 straffer als im Schnitt.');
  if (f.y10) add('y10', 'US-Rendite 10 Jahre', f.y10.value, `${f.y10.value} %`, lv(f.y10.value, 4.75, 5.25), 'Hohe Renditen belasten Schuldner und Risiko-Assets.');
  if (m.usdjpy) add('usdjpy', 'Yen-Aufwertung (USD/JPY, 1 Monat)', m.usdjpy.m1, `${m.usdjpy.m1 > 0 ? '+' : ''}${m.usdjpy.m1} %`, lv(m.usdjpy.m1, -3, -6, false), `USD/JPY bei ${m.usdjpy.last}. Fällt der Kurs schnell, wertet der Yen auf und Carry-Trades geraten unter Druck.`);
  if (f.jp10) add('jp10', 'Japan-Rendite 10 Jahre', f.jp10.value, `${round(f.jp10.value, 2)} %`, lv(f.jp10.value, 1.75, 2.5), 'Steigende JGB-Renditen können Yen-Carry-Trades auflösen.');
  for (const s of m.stablecoins) add(`peg-${s.symbol}`, `${s.symbol}-Bindung an den Dollar`, s.dev, `${s.price.toFixed(4)} $`, lv(Math.abs(s.dev), 0.5, 2), 'Abweichung über 0,5 % ist ein Warnsignal.');
  const st = m.strategy;
  if (st.price) {
    add('mstr-dd', 'Strategy: Abstand zum 52-Wochen-Hoch', st.price.drawdown, `${st.price.drawdown} %`, lv(st.price.drawdown, -50, -70, false), 'Starker Kursverfall erschwert neue Kapitalaufnahme.');
    if (st.vsBtc) add('mstr-btc', 'Strategy relativ zu Bitcoin (3 Monate)', st.vsBtc.m3, `${st.vsBtc.m3 > 0 ? '+' : ''}${st.vsBtc.m3} %`, lv(st.vsBtc.m3, -20, -35, false), 'Fällt die Aktie deutlich stärker als BTC, schrumpft die Prämie auf die Bitcoin-Bestände.');
  }
  if (st.holdings && st.holdings.avgCost && m.btcPrice) {
    const d = pct(m.btcPrice, st.holdings.avgCost);
    add('mstr-cost', 'BTC-Kurs vs. Strategy-Einstandspreis', d, `${d > 0 ? '+' : ''}${round(d, 1)} %`, lv(d, 10, 0, false), `Durchschnittlicher Kaufpreis ca. ${Math.round(st.holdings.avgCost).toLocaleString('de-DE')} $. Darunter liegen die Bestände im Verlust.`);
  }
  const qqq = m.ai.rows.find((r) => r.symbol === 'QQQ');
  if (qqq) add('qqq', 'Nasdaq 100: Abstand zum Hoch', qqq.drawdown, `${qqq.drawdown} %`, lv(qqq.drawdown, -10, -20, false), 'Technologiewerte als Risikobarometer.');
  const nvda = m.ai.rows.find((r) => r.symbol === 'NVDA');
  if (nvda) add('nvda', 'Nvidia: Abstand zum Hoch', nvda.drawdown, `${nvda.drawdown} %`, lv(nvda.drawdown, -25, -40, false), 'Leitaktie des KI-Booms.');

  if (m.bubble && m.bubble.risk !== null) add('bubble', 'KI-Blase: Risiko eines (weiteren) Einbruchs', m.bubble.risk, `${m.bubble.risk}/100 · ${m.bubble.phase.label}`, lv(m.bubble.risk, 45, 65), `Ansteckung BTC (Korrelation zum Nasdaq, 90 Tage): ${m.bubble.corrBtcQqq ?? 'k. A.'}.`);
  const soxx = m.chips && m.chips.rows.find((r) => r.symbol === 'SOXX');
  if (soxx) add('chips', 'Chip-Konflikt: Halbleiter-ETF (1 Monat)', soxx.m1, `${soxx.m1 > 0 ? '+' : ''}${soxx.m1} %`, lv(soxx.m1, -10, -20, false), 'Marktreaktion auf Exportkontrollen, Gegenmaßnahmen und KI-Nachfrage.');

  for (const it of items) it.scenario = scenarioFor(it.key, m);
  const w = { ok: 0, warn: 1, alert: 2, na: 0 };
  const scored = items.filter((i) => i.level !== 'na');
  const score = scored.length ? (scored.reduce((a, i) => a + w[i.level], 0) / (scored.length * 2)) * 100 : null;
  return { items, score: round(score, 0), alerts: items.filter((i) => i.level === 'alert').length, warnings: items.filter((i) => i.level === 'warn').length };
}

// ---------------- On-Chain: BTC-Bestand auf Börsen (CoinMetrics Community, ohne Key) ----------------
async function coinmetrics(metric, days = 400) {
  const d = await fetchJSON(`https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=${metric}&frequency=1d&page_size=${days}&paging_from=end`);
  return d.data.map((r) => [Date.parse(r.time), +r[metric]]).filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
}
async function onchain() {
  try {
    const [sup, inf, outf] = [await coinmetrics('SplyExNtv'), await coinmetrics('FlowInExNtv', 60), await coinmetrics('FlowOutExNtv', 60)];
    const stats = exchangeStats(sup, inf, outf);
    ok('CoinMetrics Börsenbestände', `${sup.length} Tage`);
    return stats ? { ...stats, spark: sup.slice(-365).map(([t, v]) => [t, Math.round(v)]) } : null;
  } catch (e) { fail('CoinMetrics Börsenbestände', e); return null; }
}

// ---------------- Ablauf ----------------
export async function buildMacro() {
  await mkdir(DATA, { recursive: true });
  let btcCandles = null;
  try { btcCandles = JSON.parse(await readFile(new URL('market.json', DATA), 'utf8')).candles; } catch { /* optional */ }
  const btcPrice = btcCandles ? btcCandles[btcCandles.length - 1][4] : null;

  const ai = await aiSector();
  const vixR = await yahoo('^VIX', '1y');
  const dxyR = await yahoo('DX-Y.NYB', '2y');
  const goldR = await yahoo('GC=F', '2y');
  const jpyR = await yahoo('JPY=X', '2y');
  // Chip-Konflikt USA/China: Halbleiter, Ausrüster, China-Aktien
  const chipRows = [];
  for (const [sym, name] of [['SOXX', 'Halbleiter-ETF'], ['NVDA', 'Nvidia'], ['AMD', 'AMD'], ['TSM', 'TSMC'], ['ASML', 'ASML'], ['FXI', 'China Large Caps (FXI)'], ['KWEB', 'China Internet (KWEB)']]) {
    const known = ai.rows.find((r) => r.symbol === sym);
    if (known) { chipRows.push({ ...known, spark: undefined }); continue; }
    const r = await yahoo(sym);
    if (r) chipRows.push({ symbol: sym, name, ...stats(r.series) });
    await sleep(300);
  }
  const st = await strategy(btcCandles);
  const stable = await stablecoins();
  const fredData = await fredAll();
  const [poly, kal] = [await polymarket(), await kalshi()];
  const chain = await onchain();

  const newsTopics = {
    ai: [...await news('KI-Blase (EN)', '"AI bubble" OR "AI capex" OR "AI spending"', { limit: 8 }), ...await news('KI-Blase (DE)', 'KI-Blase OR "KI-Investitionen"', { lang: 'de', limit: 4 })],
    strategy: await news('Strategy', '"Strategy" Saylor bitcoin OR MicroStrategy OR MSTR', { days: 3, limit: 8 }),
    credit: await news('Kredit/CDS', '"credit default swaps" (Oracle OR Meta OR Microsoft OR Alphabet OR Amazon OR CoreWeave OR hyperscaler) OR "AI debt" bonds', { days: 4, limit: 8 }),
    debt: [...await news('Verschuldung (EN)', '"global debt" OR "sovereign debt" OR "bond market" OR "Treasury yields"', { limit: 8 }), ...await news('Verschuldung (DE)', 'Staatsverschuldung OR Anleihemarkt OR Staatsanleihen', { lang: 'de', limit: 4 })],
    chips: [
      ...await news('Chip-Konflikt (EN)', 'chip "export controls" China OR "chip ban" China OR Nvidia China export OR "rare earths" China export', { days: 3, limit: 8 }),
      ...await news('Chip-Konflikt (DE)', 'Exportkontrollen Chips China OR Chip-Exportverbot OR "seltene Erden" China', { lang: 'de', days: 3, limit: 4 }),
    ],
    blackswan: [
      ...await news('Black Swan Krypto', 'crypto hack OR exploit OR depeg OR insolvency', { days: 3, limit: 6 }),
      ...await news('Black Swan Liquidationen', 'bitcoin liquidations OR "forced selling" OR "margin call"', { days: 3, limit: 4 }),
    ],
  };

  const bubble = bubbleRisk(ai, newsTopics.ai, btcCandles);
  ai.rows.forEach((r) => { delete r._series; });
  const macro = {
    updated: new Date().toISOString(),
    bubble,
    ai, strategy: st, stablecoins: stable, fred: fredData,
    vix: vixR ? { ...stats(vixR.series), spark: spark(vixR.series) } : null,
    dxy: dxyR ? stats(dxyR.series) : null,
    gold: goldR ? stats(goldR.series) : null,
    usdjpy: jpyR ? { ...stats(jpyR.series), spark: spark(jpyR.series) } : null,
    chips: { rows: chipRows },
    predictions: { polymarket: poly, kalshi: kal },
    onchain: chain,
    news: newsTopics,
    btcPrice,
  };
  macro.radar = radar(macro);
  macro.sources = status;
  await writeFile(new URL('macro.json', DATA), JSON.stringify(macro));
  console.log(`macro.json: KI-Score ${ai.score}, Risiko-Score ${macro.radar.score} (${macro.radar.alerts} Alarm, ${macro.radar.warnings} Warnung), Polymarket ${poly.length}, Kalshi ${kal.length}`);
  for (const s of status) console.log(`  ${s.ok ? 'OK ' : 'ERR'} ${s.name} ${s.ok ? s.info : s.error}`);
  return macro;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildMacro().catch((e) => { console.error(e); process.exit(1); });
}
