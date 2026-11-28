// Temporäres Diagnose-Skript: prüft, welche Datenquellen vom GitHub-Runner erreichbar sind.
const UA = 'linux:btc-dashboard:v1.0 (personal dashboard)';
const now = Math.floor(Date.now() / 1000);
const urls = [
  'https://www.reddit.com/r/Bitcoin/top/.rss?t=day',
  'https://old.reddit.com/r/Bitcoin/top/.rss?t=day',
  'https://old.reddit.com/r/Bitcoin/top.json?t=day&limit=3',
  'https://www.reddit.com/r/BitcoinMarkets/top.json?t=day&limit=3',
  'https://api.reddit.com/r/Bitcoin/top?t=day&limit=3',
  `https://hn.algolia.com/api/v1/search?query=bitcoin&tags=story&numericFilters=created_at_i>${now - 86400 * 2}&hitsPerPage=3`,
  'https://bitcointalk.org/index.php?type=rss;action=.xml;board=1;limit=5',
  'https://query1.finance.yahoo.com/v8/finance/chart/NVDA?range=1mo&interval=1d',
  'https://query2.finance.yahoo.com/v8/finance/chart/%5EVIX?range=5d&interval=1d',
  'https://query1.finance.yahoo.com/v8/finance/chart/%5EMOVE?range=5d&interval=1d',
  'https://query1.finance.yahoo.com/v8/finance/chart/MSTR?range=5d&interval=1d',
  'https://stooq.com/q/d/l/?s=nvda.us&i=d',
  'https://fred.stlouisfed.org/graph/fredgraph.csv?id=BAMLH0A0HYM2',
  'https://fred.stlouisfed.org/graph/fredgraph.csv?id=GFDEGDQ188S',
  'https://api.coingecko.com/api/v3/companies/public_treasury/bitcoin',
  'https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=usd',
  'https://gamma-api.polymarket.com/events?closed=false&tag_slug=bitcoin&limit=3&order=volume24hr&ascending=false',
  'https://gamma-api.polymarket.com/public-search?q=bitcoin%20price&limit_per_type=3',
  'https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTCD&status=open&limit=3',
  'https://api.elections.kalshi.com/trade-api/v2/events?series_ticker=KXBTCMAXY&status=open&with_nested_markets=true&limit=2',
  'https://api.elections.kalshi.com/trade-api/v2/series?category=Crypto&limit=50',
  'https://news.google.com/rss/search?q=%22AI+bubble%22+when:2d&hl=en-US&gl=US&ceid=US:en',
];
for (const u of urls) {
  try {
    const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(15000) });
    const t = await r.text();
    console.log(`\n### ${r.status} ${u}\nlen=${t.length} type=${r.headers.get('content-type')}\n${t.slice(0, 700).replace(/\s+/g, ' ')}`);
  } catch (e) {
    console.log(`\n### ERR ${u} ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 1500));
}
