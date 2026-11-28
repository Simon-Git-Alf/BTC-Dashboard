// Läuft täglich in der GitHub Action.
// 1) Speichert Kurs- und Fear-&-Greed-Daten als Fallback (data/market.json).
// 2) Sammelt qualitative Stimmen aus News, Reddit und Stocktwits und bewertet sie (data/sentiment.json).
// 3) Optional: Erzeugt mit Claude ein kurzes deutsches Sentiment-Statement, falls ANTHROPIC_API_KEY gesetzt ist.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { getCandles, getFearGreed, CANDLE_SOURCES } from '../assets/sources.js';
import { analyze } from '../assets/analysis.js';

const UA = 'btc-dashboard/1.0 (daily sentiment job)';
const DATA = new URL('../data/', import.meta.url);
const sourceStatus = [];
const status = (name, ok, count, error) => sourceStatus.push({ name, ok, count, error: error || null });

async function fetchText(url, timeout = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: '*/*' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

// ---------------- Lexikon-basierte Tonalität ----------------
const BULL = ['bull', 'bullish', 'rally', 'rallies', 'surge', 'surges', 'soar', 'soars', 'record high', 'all-time high', 'ath', 'breakout',
  'breaks out', 'pump', 'moon', 'adoption', 'inflow', 'inflows', 'approval', 'approved', 'gain', 'gains', 'jump', 'jumps', 'climb', 'climbs',
  'rebound', 'rebounds', 'recover', 'recovers', 'recovery', 'uptrend', 'accumulate', 'accumulation', 'buying', 'buy the dip', 'hodl',
  'reserve', 'higher', 'optimism', 'optimistic', 'strong', 'green',
  'steigt', 'steigen', 'rallye', 'rekord', 'allzeithoch', 'gewinne', 'zuflüsse', 'erholung', 'kaufen', 'optimistisch'];
const BEAR = ['bear', 'bearish', 'crash', 'crashes', 'plunge', 'plunges', 'dump', 'dumps', 'sell-off', 'selloff', 'sell off', 'falls', 'fall',
  'drop', 'drops', 'slump', 'slumps', 'decline', 'declines', 'fear', 'fears', 'liquidation', 'liquidations', 'outflow', 'outflows', 'ban',
  'hack', 'hacked', 'lawsuit', 'warning', 'warns', 'bubble', 'capitulation', 'correction', 'tumble', 'tumbles', 'sink', 'sinks', 'slide',
  'lower', 'weak', 'risk', 'recession', 'panic', 'red', 'bottom',
  'fällt', 'fallen', 'absturz', 'einbruch', 'verluste', 'abflüsse', 'warnung', 'angst', 'blase', 'panik', 'korrektur'];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BULL_RE = BULL.map((w) => new RegExp(`(^|[^\\p{L}])${esc(w)}($|[^\\p{L}])`, 'iu'));
const BEAR_RE = BEAR.map((w) => new RegExp(`(^|[^\\p{L}])${esc(w)}($|[^\\p{L}])`, 'iu'));

function tone(text) {
  const p = BULL_RE.filter((r) => r.test(text)).length;
  const n = BEAR_RE.filter((r) => r.test(text)).length;
  return Math.max(-1, Math.min(1, (p - n) / 2)); // -1 .. +1
}

// ---------------- RSS ----------------
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).trim();

function parseRss(xml) {
  const items = [];
  const re = /<(item|entry)[\s>][\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[0];
    const title = (block.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1];
    let link = (block.match(/<link[^>]*>([\s\S]*?)<\/link>/) || [])[1];
    if (!link) link = (block.match(/<link[^>]*href="([^"]+)"/) || [])[1];
    const date = (block.match(/<(pubDate|published|updated|dc:date)>([\s\S]*?)<\/\1>/) || [])[2];
    if (title) items.push({ title: decode(title), url: link ? decode(link) : null, date: date ? Date.parse(decode(date)) : null });
  }
  return items;
}

const FEEDS = [
  ['CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/'],
  ['Cointelegraph', 'https://cointelegraph.com/rss/tag/bitcoin'],
  ['Bitcoin Magazine', 'https://bitcoinmagazine.com/.rss/full/'],
  ['Decrypt', 'https://decrypt.co/feed'],
  ['Google News (EN)', 'https://news.google.com/rss/search?q=bitcoin+when:1d&hl=en-US&gl=US&ceid=US:en'],
  ['Google News (DE)', 'https://news.google.com/rss/search?q=bitcoin+when:1d&hl=de&gl=DE&ceid=DE:de'],
];

const SUBREDDITS = ['Bitcoin', 'BitcoinMarkets', 'CryptoCurrency'];

async function collectNews() {
  const out = [];
  const since = Date.now() - 36 * 3600e3;
  await Promise.all(FEEDS.map(async ([name, url]) => {
    try {
      let items = parseRss(await fetchText(url));
      items = items.filter((i) => !i.date || i.date >= since);
      if (!name.startsWith('Google')) items = items.filter((i) => /bitcoin|btc/i.test(i.title));
      items = items.slice(0, 15);
      items.forEach((i) => out.push({ ...i, source: name, kind: 'news', tone: tone(i.title), weight: 1 }));
      status(name, true, items.length);
    } catch (e) { status(name, false, 0, e.message); }
  }));
  return out;
}

async function collectReddit() {
  const out = [];
  await Promise.all(SUBREDDITS.map(async (sub) => {
    const name = `Reddit r/${sub}`;
    try {
      let posts;
      try {
        const j = JSON.parse(await fetchText(`https://www.reddit.com/r/${sub}/top.json?t=day&limit=30`));
        posts = j.data.children.map((c) => c.data).filter((p) => !p.stickied)
          .map((p) => ({ title: p.title, url: `https://www.reddit.com${p.permalink}`, score: p.score, comments: p.num_comments }));
      } catch {
        // Fallback: RSS-Feed (ohne Upvotes)
        posts = parseRss(await fetchText(`https://www.reddit.com/r/${sub}/top/.rss?t=day`)).map((p) => ({ ...p, score: 1, comments: 0 }));
      }
      posts = posts.slice(0, 20);
      posts.forEach((p) => out.push({ ...p, source: name, kind: 'forum', tone: tone(p.title), weight: 1 + Math.log10(1 + Math.max(0, p.score || 0)) }));
      status(name, true, posts.length);
    } catch (e) { status(name, false, 0, e.message); }
  }));
  return out;
}

async function collectStocktwits() {
  try {
    const j = JSON.parse(await fetchText('https://api.stocktwits.com/api/2/streams/symbol/BTC.X.json'));
    let bull = 0, bear = 0;
    const msgs = [];
    for (const m of j.messages || []) {
      const s = m.entities && m.entities.sentiment && m.entities.sentiment.basic;
      if (s === 'Bullish') bull++;
      if (s === 'Bearish') bear++;
      msgs.push(m.body);
    }
    status('Stocktwits', true, msgs.length);
    return { bull, bear, total: msgs.length, samples: msgs.slice(0, 15) };
  } catch (e) {
    status('Stocktwits', false, 0, e.message);
    return null;
  }
}

// ---------------- Claude-Statement (optional) ----------------
async function aiStatement(context) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic();
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: 'Du bist ein nüchterner Krypto-Marktanalyst. Du schreibst auf Deutsch, knapp und sachlich, ohne Gedankenstriche und ohne Floskeln. Du gibst keine Anlageberatung und erfindest keine Fakten: Du stützt dich ausschließlich auf die gelieferten Daten und Schlagzeilen.',
      messages: [{
        role: 'user',
        content: `Fasse die aktuelle Stimmung am Bitcoin-Markt in 3 bis 4 Sätzen zusammen. Nenne die dominierenden Themen aus Nachrichten und Foren, ordne ein, ob die Stimmung zu den technischen Indikatoren passt oder ihnen widerspricht, und schließe mit einem Satz, worauf man in den nächsten Tagen achten sollte. Antworte nur mit dem Fließtext.\n\n<daten>\n${JSON.stringify(context, null, 1)}\n</daten>`,
      }],
    });
    if (response.stop_reason === 'refusal') return null;
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    return text ? { model: response.model, statement: text, generated: new Date().toISOString() } : null;
  } catch (e) {
    console.error('Claude-Statement fehlgeschlagen:', e.message);
    return null;
  }
}

// ---------------- Ablauf ----------------
async function main() {
  await mkdir(DATA, { recursive: true });

  // Kurs- und Fear-&-Greed-Daten (US-Runner: Binance.com ist dort meist gesperrt, daher Mirror zuerst)
  const order = ['Binance (Mirror)', 'Binance', 'Kraken', 'CoinGecko'];
  const sources = order.map((n) => CANDLE_SOURCES.find(([name]) => name === n));
  let market = null;
  try {
    const { source, candles } = await getCandles(sources, (n, e) => console.warn(`Kursquelle ${n}: ${e}`));
    let fng = [];
    try { fng = await getFearGreed(400); } catch (e) { console.warn('Fear & Greed:', e.message); }
    market = { updated: new Date().toISOString(), source, candles: candles.map((c) => [c.t, c.o, c.h, c.l, c.c, Math.round(c.v)]), fng };
    await writeFile(new URL('market.json', DATA), JSON.stringify(market));
    console.log(`market.json: ${candles.length} Kerzen von ${source}, ${fng.length} F&G-Werte`);
  } catch (e) {
    console.error('Kursdaten fehlgeschlagen:', e.message);
    try { market = JSON.parse(await readFile(new URL('market.json', DATA), 'utf8')); } catch { /* keine alten Daten */ }
  }

  const [news, reddit, stocktwits] = await Promise.all([collectNews(), collectReddit(), collectStocktwits()]);

  // Duplikate (gleicher Titel) entfernen
  const seen = new Set();
  const items = [...news, ...reddit].filter((i) => {
    const k = i.title.toLowerCase().slice(0, 80);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const wSum = items.reduce((a, i) => a + i.weight, 0);
  const avgTone = wSum ? items.reduce((a, i) => a + i.tone * i.weight, 0) / wSum : 0;
  const textScore = items.length ? 50 + avgTone * 50 : null;
  let score = textScore;
  if (stocktwits && stocktwits.bull + stocktwits.bear >= 5) {
    const st = (stocktwits.bull / (stocktwits.bull + stocktwits.bear)) * 100;
    score = score === null ? st : score * 0.75 + st * 0.25;
  }

  const countTone = (arr) => ({
    positive: arr.filter((i) => i.tone > 0).length,
    negative: arr.filter((i) => i.tone < 0).length,
    neutral: arr.filter((i) => i.tone === 0).length,
  });

  const sentiment = {
    updated: new Date().toISOString(),
    score: score === null ? null : Math.round(score * 10) / 10,
    method: 'Lexikon-Tonalität der Schlagzeilen und Foren-Titel (Reddit nach Upvotes gewichtet), 25 % Stocktwits Bull/Bear-Anteil',
    counts: { news: countTone(items.filter((i) => i.kind === 'news')), forum: countTone(items.filter((i) => i.kind === 'forum')) },
    stocktwits: stocktwits ? { bull: stocktwits.bull, bear: stocktwits.bear, total: stocktwits.total } : null,
    headlines: items
      .sort((a, b) => b.weight - a.weight || (b.date || 0) - (a.date || 0))
      .slice(0, 40)
      .map(({ title, url, source, kind, tone: t, score: s, comments }) => ({ title, url, source, kind, tone: t, score: s ?? null, comments: comments ?? null })),
    sources: sourceStatus.sort((a, b) => a.name.localeCompare(b.name)),
    ai: null,
  };

  // Kontext für das KI-Statement: Indikatoren + Schlagzeilen
  if (market && market.candles && market.candles.length > 200) {
    const candles = market.candles.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
    const a = analyze({ candles, fng: market.fng || [], sentiment });
    const ctx = {
      datum: new Date().toISOString().slice(0, 10),
      kurs_usd: Math.round(a.price),
      veraenderung_7d_pct: a.values.change7d && +a.values.change7d.toFixed(1),
      ueberhitzungs_score_0_100: Math.round(a.heat),
      zone: a.zone.label,
      trend: a.trendLabel,
      rsi_tag: a.values.rsiD && +a.values.rsiD.toFixed(1),
      rsi_woche: a.values.rsiW && +a.values.rsiW.toFixed(1),
      mayer_multiple: a.mayer && +a.mayer.toFixed(2),
      fear_greed: a.fngNow,
      text_sentiment_0_100: sentiment.score,
      stocktwits: sentiment.stocktwits,
      schlagzeilen_und_forentitel: sentiment.headlines.slice(0, 30).map((h) => `[${h.source}] ${h.title}`),
      stocktwits_beispiele: stocktwits ? stocktwits.samples : [],
    };
    sentiment.ai = await aiStatement(ctx);
  }

  await writeFile(new URL('sentiment.json', DATA), JSON.stringify(sentiment, null, 1));
  console.log(`sentiment.json: ${sentiment.headlines.length} Einträge, Score ${sentiment.score}, KI-Statement: ${sentiment.ai ? 'ja' : 'nein'}`);
  for (const s of sourceStatus) console.log(`  ${s.ok ? 'OK ' : 'ERR'} ${s.name} ${s.ok ? s.count : s.error}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
