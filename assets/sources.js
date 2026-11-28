// Datenquellen für Kurs, Fear & Greed, Derivate und Community-Stimmung.
// Wird im Browser und im Node-Skript der GitHub Action genutzt.

export async function getJSON(url, { timeout = 12000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const DAY = 864e5;

// Binance liefert max. 1000 Kerzen pro Anfrage; zwei Anfragen ergeben gut 5 Jahre.
async function binanceDaily(host) {
  const base = `${host}/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000`;
  const recent = await getJSON(base);
  const firstOpen = recent[0][0];
  const older = await getJSON(`${base}&endTime=${firstOpen - 1}`);
  return [...older, ...recent].map((k) => ({
    t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5],
  }));
}

// CoinGecko (kostenlos): nur Schlusskurse, max. 365 Tage. Hoch/Tief werden genähert.
async function coingeckoDaily() {
  const d = await getJSON('https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365&interval=daily');
  const vols = d.total_volumes || [];
  return d.prices.map(([t, c], i) => {
    const prev = i ? d.prices[i - 1][1] : c;
    return { t: Math.floor(t / DAY) * DAY, o: prev, h: Math.max(prev, c), l: Math.min(prev, c), c, v: vols[i] ? vols[i][1] : 0 };
  });
}

// Kraken: max. 720 Tageskerzen.
async function krakenDaily() {
  const d = await getJSON('https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440');
  const key = Object.keys(d.result).find((k) => k !== 'last');
  return d.result[key].map((k) => ({ t: k[0] * 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[6] }));
}

export const CANDLE_SOURCES = [
  ['Binance', () => binanceDaily('https://api.binance.com')],
  ['Binance (Mirror)', () => binanceDaily('https://data-api.binance.vision')],
  ['Kraken', krakenDaily],
  ['CoinGecko', coingeckoDaily],
];

export async function getCandles(sources = CANDLE_SOURCES, log = () => {}) {
  for (const [name, fn] of sources) {
    try {
      const c = await fn();
      if (c && c.length > 200) return { source: name, candles: dedupe(c) };
      log(name, 'zu wenige Daten');
    } catch (e) {
      log(name, e.message);
    }
  }
  throw new Error('Keine Kursquelle erreichbar');
}

function dedupe(candles) {
  const m = new Map();
  for (const c of candles) m.set(c.t, c);
  return [...m.values()].sort((a, b) => a.t - b.t);
}

export async function getFearGreed(limit = 400) {
  const d = await getJSON(`https://api.alternative.me/fng/?limit=${limit}&format=json`);
  return d.data.map((x) => ({ t: +x.timestamp * 1000, v: +x.value, label: x.value_classification })).reverse();
}

// Derivate: Funding Rate, Open Interest, Long/Short-Verhältnis (Binance Futures).
// Optional: Binance Futures ist in einigen Ländern (z. B. USA) gesperrt.
export async function getDerivatives() {
  const out = { fundingRate: null, openInterest: null, longShort: null, markPrice: null, source: 'Binance Futures' };
  const host = 'https://fapi.binance.com';
  const [pi, oi, ls] = await Promise.allSettled([
    getJSON(`${host}/fapi/v1/premiumIndex?symbol=BTCUSDT`),
    getJSON(`${host}/fapi/v1/openInterest?symbol=BTCUSDT`),
    getJSON(`${host}/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=1d&limit=1`),
  ]);
  if (pi.status === 'fulfilled') { out.fundingRate = +pi.value.lastFundingRate; out.markPrice = +pi.value.markPrice; }
  if (oi.status === 'fulfilled') out.openInterest = +oi.value.openInterest;
  if (ls.status === 'fulfilled' && ls.value[0]) out.longShort = +ls.value[0].longShortRatio;
  if (out.fundingRate === null && out.openInterest === null && out.longShort === null) {
    throw new Error('Binance Futures nicht erreichbar');
  }
  return out;
}

// Community-Abstimmung, Dominanz und EUR-Kurs von CoinGecko.
export async function getCommunity() {
  const [coin, global] = await Promise.allSettled([
    getJSON('https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false'),
    getJSON('https://api.coingecko.com/api/v3/global'),
  ]);
  const out = { upPct: null, priceEur: null, change24hEur: null, dominance: null };
  if (coin.status === 'fulfilled') {
    out.upPct = coin.value.sentiment_votes_up_percentage ?? null;
    const md = coin.value.market_data || {};
    out.priceEur = md.current_price ? md.current_price.eur : null;
    out.change24hEur = md.price_change_percentage_24h_in_currency ? md.price_change_percentage_24h_in_currency.eur : null;
  }
  if (global.status === 'fulfilled') out.dominance = global.value.data.market_cap_percentage.btc;
  if (out.upPct === null && out.dominance === null) throw new Error('CoinGecko nicht erreichbar');
  return out;
}

// 4-Stunden-Kerzen für kurzfristige Signale (ca. 50 Tage).
export async function getCandles4h() {
  const parse = (rows) => rows.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
  for (const host of ['https://api.binance.com', 'https://data-api.binance.vision']) {
    try { return parse(await getJSON(`${host}/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=300`)); } catch { /* nächste Quelle */ }
  }
  const d = await getJSON('https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=240');
  const key = Object.keys(d.result).find((k) => k !== 'last');
  return d.result[key].slice(-300).map((k) => ({ t: k[0] * 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[6] }));
}
