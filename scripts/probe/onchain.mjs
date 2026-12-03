// Temporär: prüft freie On-Chain-Quellen für die Akkumulation großer Adressen
const get = async (u, t = 'json') => { const r = await fetch(u, { headers: { 'User-Agent': 'btc-dashboard probe' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return t === 'json' ? r.json() : r.text(); };
const tryIt = async (name, fn) => { try { console.log('OK ', name, await fn()); } catch (e) { console.log('ERR', name, e.message); } };
await tryIt('CoinMetrics Katalog', async () => {
  const d = await get('https://community-api.coinmetrics.io/v4/catalog-v2/asset-metrics?assets=btc&page_size=2000');
  const ms = d.data[0].metrics.map((m) => m.metric);
  return `${ms.length} Metriken | ${ms.filter((m) => /Bal|Sply|Adr/.test(m)).join(',')}`;
});
await tryIt('CoinMetrics Werte', async () => {
  const want = ['AdrBalNtv100Cnt', 'AdrBalNtv1KCnt', 'AdrBalNtv10KCnt', 'SplyAdrBalNtv100', 'SplyAdrBalNtv1K', 'SplyAdrBalNtv10K', 'SplyAdrTop1Pct', 'SplyAdrTop100', 'SplyAct1yr', 'SplyExNtv', 'FlowInExNtv', 'FlowOutExNtv'];
  const out = [];
  for (const m of want) {
    try { const d = await get(`https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=${m}&frequency=1d&page_size=40&paging_from=end`); const v = d.data; out.push(`${m}: ${v.length} Tage, ${v[0] && v[0].time.slice(0, 10)}=${v[0] && v[0][m]} -> ${v.at(-1) && v.at(-1).time.slice(0, 10)}=${v.at(-1) && v.at(-1)[m]}`); }
    catch (e) { out.push(`${m}: ${e.message}`); }
  }
  return '\n  ' + out.join('\n  ');
});
await tryIt('BitInfoCharts Reichenliste', async () => { const h = await get('https://bitinfocharts.com/top-100-richest-bitcoin-addresses.html', 'text'); const m = h.match(/Bitcoin distribution[\s\S]{0,3000}?<\/table>/i); return `${h.length} Zeichen, Verteilungstabelle: ${!!m}`; });
await tryIt('blockchain.info Charts', async () => { const d = await get('https://api.blockchain.info/charts/n-unique-addresses?timespan=30days&format=json'); return `${d.values.length} Werte`; });
await tryIt('bitcoin-data.com', async () => { const d = await get('https://bitcoin-data.com/v1/whales', 'text'); return d.slice(0, 200); });
await tryIt('Google News Akkumulation', async () => { const t = await get('https://news.google.com/rss/search?q=' + encodeURIComponent('bitcoin (whales OR accumulation OR "accumulation addresses") when:1d') + '&hl=en-US&gl=US&ceid=US:en', 'text'); return `${(t.match(/<item>/g) || []).length} Treffer`; });
