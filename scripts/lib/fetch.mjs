// Gemeinsame Abruf-Helfer für die Datenskripte der GitHub Action.
export const UA = 'linux:btc-dashboard:v1.1 (personal market dashboard)';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url, { timeout = 20000, headers = {} } = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': UA, Accept: '*/*', ...headers } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export const fetchJSON = async (url, opts) => JSON.parse(await fetchText(url, opts));

// Versucht mehrere Varianten nacheinander, liefert das erste Ergebnis.
export async function firstOf(fns) {
  let last;
  for (const fn of fns) {
    try { return await fn(); } catch (e) { last = e; }
  }
  throw last || new Error('keine Quelle');
}

// ---------- RSS ----------
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).trim();

export function parseRss(xml) {
  const items = [];
  const re = /<(item|entry)[\s>][\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[0];
    const title = (block.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1];
    let link = (block.match(/<link[^>]*>([\s\S]*?)<\/link>/) || [])[1];
    if (!link) link = (block.match(/<link[^>]*href="([^"]+)"/) || [])[1];
    const date = (block.match(/<(pubDate|published|updated|dc:date)>([\s\S]*?)<\/\1>/) || [])[2];
    const source = (block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1];
    if (title) items.push({ title: decode(title), url: link ? decode(link) : null, date: date ? Date.parse(decode(date)) : null, publisher: source ? decode(source) : null });
  }
  return items;
}

// Google-News-Suche (RSS), Zeitraum über "when:Nd".
export async function googleNews(query, { days = 2, lang = 'en', limit = 8 } = {}) {
  const loc = lang === 'de' ? 'hl=de&gl=DE&ceid=DE:de' : 'hl=en-US&gl=US&ceid=US:en';
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:${days}d`)}&${loc}`;
  const items = parseRss(await fetchText(url));
  return items.slice(0, limit).map((i) => ({
    // Google hängt " - Quelle" an den Titel; die Quelle steht separat im Feld publisher
    title: i.publisher && i.title.endsWith(` - ${i.publisher}`) ? i.title.slice(0, -(i.publisher.length + 3)) : i.title,
    url: i.url, date: i.date, source: i.publisher || 'Google News',
  }));
}

// ---------- Kursreihen ----------
// Yahoo Finance Chart-API (inoffiziell, ohne Key). Liefert [{t, c}] mit Tagesschlusskursen.
export async function yahooDaily(symbol, range = '2y') {
  const u = (h) => `https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const j = await firstOf([() => fetchJSON(u('query1')), () => fetchJSON(u('query2'))]);
  const r = j.chart.result[0];
  const closes = r.indicators.quote[0].close;
  const out = [];
  r.timestamp.forEach((t, i) => { if (closes[i] !== null && closes[i] !== undefined) out.push({ t: t * 1000, c: closes[i] }); });
  if (out.length < 5) throw new Error('zu wenige Werte');
  return { series: out, currency: r.meta.currency, name: r.meta.longName || r.meta.shortName || symbol };
}

// Stooq CSV als Fallback (Date,Open,High,Low,Close,Volume).
export async function stooqDaily(symbol) {
  const csv = await fetchText(`https://stooq.com/q/d/l/?s=${encodeURIComponent(symbol)}&i=d`);
  const rows = csv.trim().split('\n').slice(1).map((l) => l.split(','));
  const out = rows.filter((r) => r.length >= 5 && r[4] !== '' && !Number.isNaN(+r[4])).map((r) => ({ t: Date.parse(r[0]), c: +r[4] }));
  if (out.length < 5) throw new Error('zu wenige Werte');
  return { series: out.slice(-520), currency: null, name: symbol };
}

// FRED CSV ohne API-Key. Liefert [{t, v}], fehlende Werte ('.') werden übersprungen.
export async function fredSeries(id, startYearsAgo = 6) {
  const start = new Date(Date.now() - startYearsAgo * 365 * 864e5).toISOString().slice(0, 10);
  const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`);
  const rows = csv.trim().split('\n').slice(1).map((l) => l.split(','));
  const out = rows.filter((r) => r[1] && r[1] !== '.' && !Number.isNaN(+r[1])).map((r) => ({ t: Date.parse(r[0]), v: +r[1] }));
  if (!out.length) throw new Error('leer');
  return out;
}
