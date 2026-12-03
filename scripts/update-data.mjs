// Läuft täglich in der GitHub Action.
// 1) Speichert Kurs- und Fear-&-Greed-Daten als Fallback (data/market.json).
// 2) Sammelt qualitative Stimmen aus News, Reddit und Stocktwits und bewertet sie (data/sentiment.json).
// 3) Optional: Erzeugt mit Claude ein kurzes deutsches Sentiment-Statement, falls ANTHROPIC_API_KEY gesetzt ist.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { getCandles, getFearGreed, CANDLE_SOURCES } from '../assets/sources.js';
import { analyze } from '../assets/analysis.js';
import { buildMacro } from './update-macro.mjs';
import { rankNews } from '../assets/changes.js';
import { bottomSignal, valuationSignal, multiplier } from '../assets/advisor.js';
import { confirmedRegime } from '../assets/forecast.js';
import { googleNews } from './lib/fetch.mjs';
import { NARRATIVES, ACCUM, scoreNarrative, narrativeItems, relevant } from '../assets/narratives.js';
import { crossCheck, newsDirection } from '../assets/onchain.js';

const UA = 'linux:btc-dashboard:v1.1 (personal market dashboard)';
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
  'reclaims', 'record', 'surges', 'adopts', 'approves', 'inflow',
  'steigt', 'steigen', 'rallye', 'rekord', 'allzeithoch', 'gewinne', 'zuflüsse', 'erholung', 'kaufen', 'optimistisch'];
const BEAR = ['bear', 'bearish', 'crash', 'crashes', 'plunge', 'plunges', 'dump', 'dumps', 'sell-off', 'selloff', 'sell off', 'falls', 'fall',
  'drop', 'drops', 'slump', 'slumps', 'decline', 'declines', 'fear', 'fears', 'liquidation', 'liquidations', 'outflow', 'outflows', 'ban',
  'hack', 'hacked', 'lawsuit', 'warning', 'warns', 'bubble', 'capitulation', 'correction', 'tumble', 'tumbles', 'sink', 'sinks', 'slide',
  'lower', 'weak', 'risk', 'recession', 'panic', 'red', 'bottom',
  'depeg', 'depegs', 'fraud', 'failure', 'collapse', 'delist', 'liquidated', 'default', 'bankrupt', 'bankruptcy', 'shut down', 'crashes',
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

// ---------------- Medien-Kontrast ----------------
// Etablierte Medien über Google News (Quellenfilter), alternative Quellen über ihre RSS-Feeds.
const MAINSTREAM_QUERIES = [
  ['Etablierte Medien (EN)', 'bitcoin (site:reuters.com OR site:bloomberg.com OR site:cnbc.com OR site:ft.com OR site:wsj.com OR site:apnews.com OR site:nytimes.com)', 'en'],
  ['Etablierte Medien (DE)', 'Bitcoin (site:handelsblatt.com OR site:faz.net OR site:spiegel.de OR site:tagesschau.de OR site:sueddeutsche.de OR site:zeit.de OR site:boerse.ard.de)', 'de'],
];
const ALT_FEEDS = [
  ['ZeroHedge', 'https://feeds.feedburner.com/zerohedge/feed'],
  ['Wolf Street', 'https://wolfstreet.com/feed/'],
  ['Lyn Alden', 'https://www.lynalden.com/feed/'],
  ['Arthur Hayes', 'https://cryptohayes.medium.com/feed'],
  ['Blocktrainer', 'https://www.blocktrainer.de/feed/'],
  ['Mises DE', 'https://www.misesde.org/feed/'],
  ['Naked Capitalism', 'https://www.nakedcapitalism.com/feed'],
];
const RELEVANT = /bitcoin|btc|crypto|krypto|fed\b|federal reserve|inflation|debt|schulden|dollar|gold|yen|japan|china|chip|\bai\b|ki-|recession|rezession|bank|treasury|liquidity|liquidität|zins|rate|bond|anleihe|stablecoin|etf|saylor|strategy|nvidia/i;
const TOPICS = [
  ['Notenbanken/Zinsen', /fed\b|federal reserve|rate cut|rate hike|zins|ezb|ecb|boj|powell|notenbank/i],
  ['Inflation/Geldentwertung', /inflation|debase|geldentwertung|money printing|gelddrucken/i],
  ['Schulden/Anleihen', /debt|schulden|bond|anleihe|treasury|deficit|defizit/i],
  ['KI/Tech', /\bai\b|ki-|nvidia|chip|tech/i],
  ['China/Geopolitik', /china|taiwan|tariff|zoll|sanction|sanktion|export/i],
  ['ETF/Institutionelle', /etf|blackrock|institution|saylor|strategy/i],
  ['Regulierung', /regulat|sec\b|ban\b|verbot|regulierung|gesetz/i],
  ['Crash/Rezession', /crash|recession|rezession|collapse|panic|panik|liquidation/i],
  ['Gold/Sachwerte', /gold|silver|silber/i],
  ['Liquidität/Banken', /liquidity|liquidität|bank|repo/i],
];

async function collectMediaContrast() {
  const group = () => ({ items: [] });
  const main = group(), alt = group();
  const since = Date.now() - 72 * 3600e3;
  for (const [name, q, lang] of MAINSTREAM_QUERIES) {
    try {
      const loc = lang === 'de' ? 'hl=de&gl=DE&ceid=DE:de' : 'hl=en-US&gl=US&ceid=US:en';
      const items = parseRss(await fetchText(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:3d`)}&${loc}`)).filter((i) => RELEVANT.test(i.title)).slice(0, 15);
      items.forEach((i) => {
        const src = (i.title.match(/ - ([^-]+)$/) || [])[1] || name;
        main.items.push({ title: i.title.replace(/ - [^-]+$/, ''), url: i.url, source: src.trim(), date: i.date });
      });
      status(name, true, items.length);
    } catch (e) { status(name, false, 0, e.message); }
  }
  await Promise.all(ALT_FEEDS.map(async ([name, url]) => {
    try {
      const items = parseRss(await fetchText(url)).filter((i) => (!i.date || i.date >= since - 4 * 864e5) && RELEVANT.test(i.title)).slice(0, 8);
      items.forEach((i) => alt.items.push({ title: i.title, url: i.url, source: name, date: i.date }));
      status(`Alternativ: ${name}`, true, items.length);
    } catch (e) { status(`Alternativ: ${name}`, false, 0, e.message); }
  }));
  const finish = (g) => {
    g.items.forEach((i) => { i.tone = tone(i.title); });
    g.items.sort((a, b) => (b.date || 0) - (a.date || 0));
    g.positive = g.items.filter((i) => i.tone > 0).length;
    g.negative = g.items.filter((i) => i.tone < 0).length;
    g.neutral = g.items.length - g.positive - g.negative;
    g.score = g.items.length ? Math.round(50 + (g.items.reduce((a, i) => a + i.tone, 0) / g.items.length) * 50) : null;
    g.topics = TOPICS.map(([t, re]) => [t, g.items.filter((i) => re.test(i.title)).length]).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);
    g.items = g.items.slice(0, 25);
    return g;
  };
  return { mainstream: finish(main), alternative: finish(alt) };
}

const SUBREDDITS = ['Bitcoin', 'BitcoinMarkets', 'CryptoCurrency'];

// Reddit blockiert anonyme Anfragen von GitHub-Servern. Mit einer eigenen Reddit-App
// (Secrets REDDIT_CLIENT_ID und REDDIT_CLIENT_SECRET) wird die offizielle OAuth-API genutzt.
async function redditToken() {
  const id = process.env.REDDIT_CLIENT_ID, secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) return null;
  const r = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Token HTTP ${r.status}`);
  return (await r.json()).access_token;
}

async function collectReddit() {
  const out = [];
  let token = null;
  try { token = await redditToken(); } catch (e) { status('Reddit (Anmeldung)', false, 0, e.message); }
  if (!token) {
    if (!process.env.REDDIT_CLIENT_ID) status('Reddit', false, 0, 'blockiert GitHub-Server; REDDIT_CLIENT_ID/SECRET als Secret hinterlegen');
    return out;
  }
  for (const sub of SUBREDDITS) {
    const name = `Reddit r/${sub}`;
    try {
      const r = await fetch(`https://oauth.reddit.com/r/${sub}/top?t=day&limit=25`, { headers: { Authorization: `Bearer ${token}`, 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const posts = (await r.json()).data.children.map((c) => c.data).filter((p) => !p.stickied).slice(0, 20);
      posts.forEach((p) => out.push({ title: p.title, url: `https://www.reddit.com${p.permalink}`, score: p.score, comments: p.num_comments, source: name, kind: 'forum', tone: tone(p.title), weight: 1 + Math.log10(1 + Math.max(0, p.score || 0)) }));
      status(name, true, posts.length);
    } catch (e) { status(name, false, 0, e.message); }
    await new Promise((res) => setTimeout(res, 1000));
  }
  return out;
}

// Hacker News (Algolia-API): Tech-Community-Diskussionen zu Bitcoin der letzten 48 Stunden.
// Öffentlicher Telegram-Kanal über die Web-Vorschau t.me/s/<kanal> (kein Konto nötig).
const TELEGRAM_CHANNELS = [['Watcher Guru', 'WatcherGuru']];
const htmlText = (h) => h.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/\s+/g, ' ').trim();

async function collectTelegram() {
  const out = [];
  for (const [name, handle] of TELEGRAM_CHANNELS) {
    try {
      const html = await fetchText(`https://t.me/s/${handle}`);
      const parts = html.split('data-post="').slice(1);
      const msgs = parts.map((p) => {
        const post = p.slice(0, p.indexOf('"'));
        const tm = p.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
        const dt = p.match(/<time[^>]*datetime="([^"]+)"/);
        const clean = tm ? htmlText(tm[1]).replace(/📰\s*https?:\/\/\S+/g, '').replace(/@WatcherGuru/gi, '').replace(/^JUST IN:\s*/i, '').trim() : '';
        return tm ? { title: clean, url: `https://t.me/${post}`, date: dt ? Date.parse(dt[1]) : null } : null;
      }).filter((m) => m && m.title.length > 10);
      const since = Date.now() - 48 * 3600e3;
      const recent = msgs.filter((m) => !m.date || m.date >= since).reverse().slice(0, 30);
      recent.forEach((m) => out.push({ ...m, source: `${name} (Telegram)`, kind: 'news', tone: tone(m.title), weight: 1.2 }));
      status(`${name} (Telegram)`, true, recent.length);
    } catch (e) { status(`${name} (Telegram)`, false, 0, e.message); }
  }
  return out;
}

async function collectHackerNews() {
  try {
    const since = Math.floor(Date.now() / 1000) - 48 * 3600;
    const j = JSON.parse(await fetchText(`https://hn.algolia.com/api/v1/search?query=bitcoin&tags=story&numericFilters=created_at_i>${since}&hitsPerPage=30`));
    const posts = j.hits.filter((h) => h.title).sort((a, b) => (b.points || 0) - (a.points || 0)).slice(0, 15);
    status('Hacker News', true, posts.length);
    return posts.map((h) => ({ title: h.title, url: `https://news.ycombinator.com/item?id=${h.objectID}`, score: h.points, comments: h.num_comments, source: 'Hacker News', kind: 'forum', tone: tone(h.title), weight: 1 + Math.log10(1 + Math.max(0, h.points || 0)) / 2 }));
  } catch (e) {
    status('Hacker News', false, 0, e.message);
    return [];
  }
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
async function aiStatement(context, topNews = [], prevAi = null, themes = []) {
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
        content: `Schreibe die folgenden kurzen Abschnitte und beginne jeden mit seiner Markierung in einer eigenen Zeile.\n\n[VERAENDERUNG]\n2 bis 3 Sätze: Was hat sich seit der vorherigen Einschätzung (siehe <vorher>) an der Lage für Bitcoin geändert? Konkret benennen (neue Themen, verschärfte oder entspannte Risiken, Kurs und Stimmung). Wenn sich wenig geändert hat, das klar sagen. Wenn keine vorherige Einschätzung vorliegt, die wichtigsten Punkte der letzten 24 Stunden nennen.\n\n[STIMMUNG]\n3 bis 4 Sätze zur Stimmung am Bitcoin-Markt: dominierende Themen aus Nachrichten und Foren, ob die Stimmung zu den technischen Indikatoren passt oder ihnen widerspricht, und worauf man in den nächsten Tagen achten sollte.\n\n[MAKRO]\n4 bis 6 Sätze zu Makro und Risiken: KI-Blase (Phase und Risiko eines weiteren Einbruchs, Ansteckung für Bitcoin), Chip-Konflikt USA/China laut Schlagzeilen und Marktreaktion, Yen und Japan-Zinsen, Strategy (MSTR), Kreditmärkte und Verschuldung, Wettmärkte. Nenne die auffälligsten Warnsignale aus dem Risiko-Radar und ordne ein, was das für Bitcoin bedeuten kann. Wenn Daten fehlen, sag das statt zu raten.\n\n[MEDIEN]\n2 bis 3 Sätze: Wo unterscheiden sich etablierte Medien und alternative Quellen in Themen, Erzählung und Tonfall? Benenne konkrete Gegensätze, ohne Partei zu ergreifen und ohne Behauptungen einer Seite als Tatsache darzustellen.\n\n[NEWS]\nFür jede der nummerierten Top-Meldungen (siehe <top_meldungen>) genau eine Zeile im Format "Nummer: Satz" mit der Bedeutung für Bitcoin (direkt, indirekt oder kaum relevant, und warum), höchstens 20 Wörter. Ist eine Meldung unbestätigt, das erwähnen.${themes.length ? '\n\n[THEMEN]\nFür jedes nummerierte aktive Angst-Thema (siehe <angst_themen>) genau eine Zeile im Format "Nummer: Einstufung. Satz". Einstufung ist "berechtigt", "übertrieben" oder "unklar": Ist die Sorge für Bitcoin sachlich begründet, oder ist es vor allem Aufmerksamkeit? Der Satz nennt den Grund, höchstens 25 Wörter, nur auf Basis der Schlagzeilen.' : ''}\n\nAntworte nur mit den Abschnitten.\n\n<daten>\n${JSON.stringify(context, null, 1)}\n</daten>\n\n<top_meldungen>\n${topNews.map((n, i) => `${i + 1}: [${n.sources.join(', ')}] ${n.title}`).join('\n')}\n</top_meldungen>\n\n${themes.length ? `<angst_themen>\n${themes.map((t, i) => `${i + 1}: ${t.label} (Aufmerksamkeit ${t.value}/100). Schlagzeilen: ${t.headlines.map((h) => `[${h.source}] ${h.title}`).join(' | ')}`).join('\n')}\n</angst_themen>\n\n` : ''}<vorher>\n${prevAi ? JSON.stringify({ zeitpunkt: prevAi.generated, stimmung: prevAi.statement, makro: prevAi.macro }) : 'keine'}\n</vorher>`,
      }],
    });
    if (response.stop_reason === 'refusal') return null;
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (!text) return null;
    const part = (tag) => { const m = text.match(new RegExp(`\\[${tag}\\]\\s*([\\s\\S]*?)(?=\\n\\s*\\[[A-Z]+\\]|$)`)); return m ? m[1].trim() : null; };
    const statement = part('STIMMUNG') || text;
    const newsNotes = {};
    for (const line of (part('NEWS') || '').split('\n')) {
      const m = line.match(/^\s*(\d+)\s*[:.)]\s*(.+)$/);
      if (m && topNews[+m[1] - 1]) newsNotes[topNews[+m[1] - 1].id] = m[2].trim();
    }
    const narratives = {};
    for (const line of (part('THEMEN') || '').split('\n')) {
      const m = line.match(/^\s*(\d+)\s*[:.)]\s*(.+)$/);
      if (m && themes[+m[1] - 1]) narratives[themes[+m[1] - 1].key.replace(/^nar-/, '')] = m[2].trim();
    }
    return { model: response.model, statement, narratives, macro: part('MAKRO'), media: part('MEDIEN'), change: part('VERAENDERUNG'), newsNotes, generated: new Date().toISOString() };
  } catch (e) {
    console.error('Claude-Statement fehlgeschlagen:', e.message);
    return null;
  }
}

// Kompakte Makro-Zusammenfassung für das KI-Statement
function macroContext(m) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && o[k] !== undefined).map((k) => [k, o[k]]));
  return {
    ki_blase: m.bubble ? { risiko_0_100: m.bubble.risk, phase: m.bubble.phase.label, fallhoehe_pct: m.bubble.fall, korrelation_btc_nasdaq: m.bubble.corrBtcQqq } : null,
    ki_aktien: m.ai.rows.map((r) => ({ symbol: r.symbol, kurs: r.last, abstand_sma200_pct: r.distSma200, perf_1j_pct: r.y1, vom_hoch_pct: r.drawdown })),
    strategy: { aktie: pick(m.strategy.price, ['last', 'm1', 'y1', 'drawdown']), relativ_zu_btc: m.strategy.vsBtc, bestaende: m.strategy.holdings },
    risiko_radar: m.radar.items.map((i) => `${i.label}: ${i.display} (${i.level})`),
    chip_konflikt_maerkte: (m.chips ? m.chips.rows : []).map((r) => `${r.name}: 1 Monat ${r.m1} %, vom Hoch ${r.drawdown} %`),
    usd_jpy: m.usdjpy ? { kurs: m.usdjpy.last, monat_pct: m.usdjpy.m1 } : null,
    kredit_und_schulden: Object.fromEntries(Object.entries(m.fred).map(([k, v]) => [v.label, `${v.value} ${v.unit} (vor 1 Jahr: ${v.y1 ?? 'k. A.'})`])),
    boersenbestaende_btc: m.onchain ? { bestand: m.onchain.level, veraenderung_30t: m.onchain.ch30, veraenderung_90t: m.onchain.ch90, nettozufluss_7t_btc: m.onchain.net7, einordnung: m.onchain.text, abgleich_mit_meldungen: m.onchain.check && m.onchain.check.text } : null,
    wettmaerkte: [...m.predictions.polymarket, ...m.predictions.kalshi].map((e) => ({ titel: e.title, maerkte: e.markets.slice(0, 12).map((x) => `${x.label}: ${x.prob} %`) })),
    schlagzeilen: Object.fromEntries(Object.entries(m.news).map(([k, v]) => [k, v.slice(0, 6).map((n) => n.title)])),
  };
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

  let media = null;
  try { media = await collectMediaContrast(); } catch (e) { console.error('Medien-Kontrast fehlgeschlagen:', e.message); }

  let macro = null;
  try { macro = await buildMacro(); } catch (e) { console.error('Makrodaten fehlgeschlagen:', e.message); }

  const [news, reddit, hn, stocktwits, telegram] = await Promise.all([collectNews(), collectReddit(), collectHackerNews(), collectStocktwits(), collectTelegram()]);

  // Angst-Themen: Aufmerksamkeit je Thema messen, aktive Themen ins Risiko-Radar
  let hist = [];
  try { hist = JSON.parse(await readFile(new URL('history.json', DATA), 'utf8')); } catch { /* neu */ }
  const narr = [];
  for (const n of NARRATIVES) {
    try {
      const arts = await googleNews(n.query, { days: 1, limit: 100 });
      const r = scoreNarrative(n, arts, telegram, hist);
      narr.push(r);
      status(`Angst-Thema: ${n.label}`, true, `${r.p} Quellen, ${r.score}/100, ${r.level}`);
    } catch (e) { status(`Angst-Thema: ${n.label}`, false, 0, e.message); }
  }
  // Meldungen über Akkumulation großer Adressen, abgeglichen mit den Börsenbeständen
  let accum = null;
  try {
    const arts = await googleNews(ACCUM.query, { days: 1, limit: 100 });
    accum = scoreNarrative(ACCUM, arts, telegram, hist);
    accum.dir = newsDirection(arts.filter((x) => (!x.date || Date.now() - x.date < 864e5) && relevant(ACCUM, x.title)).map((x) => x.title));
    status('Akkumulations-Meldungen', true, `${accum.p} Quellen, ${accum.dir.buy} Kauf, ${accum.dir.sell} Verkauf`);
  } catch (e) { status('Akkumulations-Meldungen', false, 0, e.message); }
  if (macro && macro.onchain) {
    macro.onchain.news = accum ? { p: accum.p, base: accum.base, ratio: accum.ratio, score: accum.score, dir: accum.dir, headlines: accum.headlines } : null;
    macro.onchain.check = crossCheck(macro.onchain, accum);
  }
  const lastSnap = hist[hist.length - 1] || {};
  const prevNarr = Object.fromEntries(Object.entries(lastSnap.narr || {}).map(([k, v]) => [k, v.s]));
  const btcNow = market && market.candles && market.candles.length ? market.candles[market.candles.length - 1][4] : null;
  const narrItems = narrativeItems(narr, hist, btcNow, prevNarr);
  if (macro && macro.radar) {
    const r = macro.radar;
    r.items.push(...narrItems);
    const w = { ok: 0, warn: 1, alert: 2, na: 0 };
    const scored = r.items.filter((i) => i.level !== 'na');
    r.score = scored.length ? Math.round((scored.reduce((a, i) => a + w[i.level], 0) / (scored.length * 2)) * 100) : null;
    r.alerts = r.items.filter((i) => i.level === 'alert').length;
    r.warnings = r.items.filter((i) => i.level === 'warn').length;
    r.narratives = narr.map(({ headlines, ...x }) => x);
    await writeFile(new URL('macro.json', DATA), JSON.stringify(macro));
  }
  console.log(`Angst-Themen: ${narr.map((x) => `${x.key} ${x.p}/${x.raw}/${x.base} -> ${x.score} ${x.level}`).join(' | ')}`);

  // Duplikate (gleicher Titel) entfernen
  const seen = new Set();
  const items = [...telegram, ...news, ...reddit, ...hn].filter((i) => {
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

  let prevSentiment = null;
  try { prevSentiment = JSON.parse(await readFile(new URL('sentiment.json', DATA), 'utf8')); } catch { /* erster Lauf */ }

  // Top-Meldungen aus allen Quellen: gebündelt, nach Relevanz bewertet, mit Zeitpunkt des ersten Auftauchens
  const allNews = [
    ...telegram.map((x) => ({ ...x })),
    ...news,
    ...(media ? [...media.mainstream.items, ...media.alternative.items] : []),
    ...(macro && macro.news ? Object.values(macro.news).flat() : []),
  ].map((x) => ({ title: x.title, url: x.url, source: x.source, date: x.date || null, tone: x.tone ?? tone(x.title) }));
  let newsIndex = {};
  try { newsIndex = JSON.parse(await readFile(new URL('news-index.json', DATA), 'utf8')); } catch { /* neu */ }
  const ranked = rankNews(allNews, newsIndex);
  await writeFile(new URL('news-index.json', DATA), JSON.stringify(ranked.index));

  const sentiment = {
    updated: new Date().toISOString(),
    top: ranked.top,
    aiHistory: prevSentiment && prevSentiment.aiHistory ? prevSentiment.aiHistory : [],
    score: score === null ? null : Math.round(score * 10) / 10,
    method: 'Lexikon-Tonalität der Schlagzeilen und Foren-Titel (Reddit nach Upvotes gewichtet), 25 % Stocktwits Bull/Bear-Anteil',
    counts: { news: countTone(items.filter((i) => i.kind === 'news')), forum: countTone(items.filter((i) => i.kind === 'forum')) },
    stocktwits: stocktwits ? { bull: stocktwits.bull, bear: stocktwits.bear, total: stocktwits.total } : null,
    headlines: items
      .sort((a, b) => b.weight - a.weight || (b.date || 0) - (a.date || 0))
      .slice(0, 40)
      .map(({ title, url, source, kind, tone: t, score: s, comments }) => ({ title, url, source, kind, tone: t, score: s ?? null, comments: comments ?? null })),
    sources: sourceStatus.sort((a, b) => a.name.localeCompare(b.name)),
    mediaContrast: media,
    breaking: telegram.slice(0, 15).map(({ title, url, date, source, tone: t }) => ({ title, url, date, source, tone: t })),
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
      eilmeldungen_watcher_guru: telegram.slice(0, 15).map((m) => m.title),
      makro: macro ? macroContext(macro) : 'nicht verfügbar',
      medien_kontrast: media ? {
        etablierte_medien: { tonalitaet: media.mainstream.score, themen: media.mainstream.topics, schlagzeilen: media.mainstream.items.slice(0, 15).map((i) => `[${i.source}] ${i.title}`) },
        alternative_quellen: { tonalitaet: media.alternative.score, themen: media.alternative.topics, schlagzeilen: media.alternative.items.slice(0, 15).map((i) => `[${i.source}] ${i.title}`) },
      } : 'nicht verfügbar',
    };
    // KI dreimal täglich: bei manuellen Läufen immer, sonst nur wenn die letzte Einschätzung älter als 7,5 Stunden ist
    const prevAi = prevSentiment && prevSentiment.ai ? prevSentiment.ai : null;
    const age = prevAi && prevAi.generated ? (Date.now() - Date.parse(prevAi.generated)) / 3600e3 : Infinity;
    // Zusätzlich sofort, wenn ein Angst-Thema neu auf Alarm springt (frühestens 2 Std. nach der letzten Einschätzung)
    const newAlarm = narrItems.some((i) => i.level === 'alert' && !(lastSnap.radar && lastSnap.radar[i.key] && lastSnap.radar[i.key][0] === 'alert'));
    const runAi = process.env.RUN_AI === 'force' || age >= 7.5 || (newAlarm && age >= 2);
    if (runAi) {
      const ai = await aiStatement(ctx, sentiment.top.slice(0, 9), prevAi, narrItems);
      sentiment.ai = ai || prevAi;
      if (ai && prevAi) sentiment.aiHistory = [{ generated: prevAi.generated, statement: prevAi.statement, macro: prevAi.macro, media: prevAi.media }, ...(prevSentiment.aiHistory || [])].slice(0, 9);
    } else {
      sentiment.ai = prevAi;
      console.log(`KI-Statement: übersprungen (letzte vor ${age.toFixed(1)} Std.)`);
    }
    // Momentaufnahme für den Verlauf (Zeitleiste im Dashboard)
    try {
      const C = candles.map((k) => k.c);
      const val = valuationSignal(a.mayer, a.values.sma200w ? a.price / a.values.sma200w : null);
      const snap = {
        t: Date.now(), price: Math.round(a.price), heat: Math.round(a.heat), zone: a.zone.label, trend: a.trendLabel,
        fng: a.fngNow, regime: confirmedRegime(C, a.ma.sma200).raw,
        factor: Math.round(multiplier(bottomSignal(C, a.ma.ema21, C.length - 1).score, val) * 100) / 100,
        bubble: macro && macro.bubble ? macro.bubble.risk : null,
        radar: macro && macro.radar ? Object.fromEntries(macro.radar.items.map((i) => [i.key, [i.level, i.label, i.display]])) : {},
        aiAt: sentiment.ai ? sentiment.ai.generated : null,
        top: sentiment.top.slice(0, 9).map((x) => x.id),
        narr: Object.fromEntries([...narr, ...(accum ? [accum] : [])].map((x) => [x.key, { p: x.p, s: x.score }])),
        chain: macro && macro.onchain ? macro.onchain.signal : null,
      };
      hist = [...hist.filter((h) => Date.now() - h.t < 14 * 864e5), snap];
      await writeFile(new URL('history.json', DATA), JSON.stringify(hist));
      console.log(`history.json: ${hist.length} Momentaufnahmen`);
    } catch (e) { console.error('Verlauf fehlgeschlagen:', e.message); }
  }

  await writeFile(new URL('sentiment.json', DATA), JSON.stringify(sentiment, null, 1));
  console.log(`sentiment.json: ${sentiment.headlines.length} Einträge, Score ${sentiment.score}, KI-Statement: ${sentiment.ai ? 'ja' : 'nein'}`);
  for (const s of sourceStatus) console.log(`  ${s.ok ? 'OK ' : 'ERR'} ${s.name} ${s.ok ? s.count : s.error}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
