// Temporäres Diagnose-Skript (2): Struktur der Wettmarkt-Antworten.
const get = async (u) => (await fetch(u, { headers: { 'User-Agent': 'btc-dashboard' }, signal: AbortSignal.timeout(20000) })).json();
const ev = await get('https://gamma-api.polymarket.com/events?closed=false&tag_slug=bitcoin&limit=8&order=volume24hr&ascending=false');
for (const e of ev) {
  console.log('\nPM EVENT', e.slug, '|', e.title, '| end', e.endDate, '| vol', e.volume, '| markets', (e.markets || []).length);
}
const m0 = ev[0].markets[0];
console.log('\nPM MARKET KEYS', Object.keys(m0).join(','));
for (const m of ev[0].markets.slice(0, 6)) console.log('PM', m.question, '|', m.groupItemTitle, '|', m.outcomes, m.outcomePrices, '| last', m.lastTradePrice, '| vol', m.volume, '| closed', m.closed, m.active);
const ser = await get('https://api.elections.kalshi.com/trade-api/v2/series?category=Crypto&limit=200');
console.log('\nKALSHI BTC SERIES', ser.series.filter((s) => /BTC/i.test(s.ticker)).map((s) => `${s.ticker}:${s.title}:${s.frequency}`).join(' || '));
const k = await get('https://api.elections.kalshi.com/trade-api/v2/events?series_ticker=KXBTCMAXY&status=open&with_nested_markets=true&limit=2');
const km = k.events[0].markets[0];
console.log('\nKALSHI EVENT', k.events[0].title, k.events[0].sub_title);
console.log('KALSHI MARKET KEYS', Object.keys(km).join(','));
for (const m of k.events[0].markets) console.log('K', m.ticker, m.title, '|', m.yes_sub_title, '| strike', m.floor_strike, m.cap_strike, m.strike_type, '| last', m.last_price_dollars, 'bid', m.yes_bid_dollars, 'ask', m.yes_ask_dollars, '| vol', m.volume_fp ?? m.volume, '| oi', m.open_interest_fp, m.status);
