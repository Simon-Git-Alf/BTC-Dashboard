// Veränderungen sichtbar machen: News-Ranking, Zeitleiste aus Momentaufnahmen, Satzvergleich der KI-Einschätzungen.
// Ohne DOM; wird von der GitHub Action und vom Browser genutzt.

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9äöüß ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set('the a an of to in on for and or is are was be by with as at from after over says said new just in der die das und oder ist sind ein eine zu im am mit von auf für bei nach'.split(' '));
const stem = (w) => w.replace(/(ies|es|s|y)$/, '');
const tokens = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map(stem));
const shared = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i; };
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };

/** Kurze, stabile Kennung einer Meldung aus ihrem Titel. */
export function newsId(title) {
  const t = [...tokens(title)].slice(0, 12).join(' ');
  let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const SOURCE_W = [
  [/watcher guru/i, 3], [/reuters|bloomberg|financial times|ft\.com|wall street journal|wsj|cnbc|associated press|ap news|handelsblatt|faz|tagesschau/i, 2.5],
  [/coindesk|cointelegraph|decrypt|bitcoin magazine|the block/i, 1.6], [/zerohedge|wolf street|naked capitalism|lyn alden|arthur hayes|blocktrainer|mises/i, 1.3],
  [/hacker news|reddit|stocktwits/i, 0.8],
];
const TOPIC_W = [
  ['Sicherheit/Hacks', /hack|exploit|stolen|drain|depeg|insolven|bankrupt|freeze|halt withdraw/i, 2],
  ['Kryptografie', /encryption|rsa|quantum|ecdsa|cryptograph|verschlüssel/i, 2],
  ['ETF/Flüsse', /\betf\b|inflow|outflow|blackrock|fidelity|zuflüss|abflüss/i, 1.6],
  ['Notenbanken/Zinsen', /\bfed\b|federal reserve|powell|rate cut|rate hike|\becb\b|\bezb\b|\bboj\b|bank of japan|zins/i, 1.6],
  ['Regulierung', /\bsec\b|regulat|\bban\b|lawsuit|court|gesetz|verbot|regulier|mica\b/i, 1.5],
  ['Crash/Liquidationen', /crash|plunge|liquidat|sell-?off|capitulat|absturz|einbruch/i, 1.5],
  ['Strategy/Treasuries', /saylor|strategy|microstrategy|\bmstr\b|treasury compan/i, 1.4],
  ['KI/Chips/China', /\bai\b|nvidia|chip|china|tariff|export control|ki-/i, 1.2],
  ['Makro/Schulden', /bond|yield|debt|treasur|inflation|recession|anleihe|schulden|rezession/i, 1.2],
];
const sourceWeight = (src) => { for (const [re, w] of SOURCE_W) if (re.test(src)) return w; return 1; };
const topicOf = (title) => { let best = ['Allgemein', 1]; for (const [n, re, w] of TOPIC_W) if (re.test(title) && w > best[1]) best = [n, w]; return best; };

/**
 * Bewertet und bündelt Meldungen aus allen Quellen. items: [{title, url, source, date, tone}].
 * index: { [id]: firstSeen } aus früheren Läufen. Liefert Top-Liste und aktualisierten Index.
 */
export function rankNews(items, index = {}, now = Date.now()) {
  const clusters = [];
  for (const it of items) {
    if (!it || !it.title || it.title.length < 12) continue;
    const tk = tokens(it.title);
    // gleiche Geschichte: ähnliche Wortwahl oder mindestens 4 gemeinsame Kernbegriffe
    const c = clusters.find((x) => jaccard(x.tk, tk) >= 0.45 || shared(x.tk, tk) >= 4);
    if (c) { c.items.push(it); if (sourceWeight(it.source) > sourceWeight(c.lead.source)) c.lead = it; }
    else clusters.push({ tk, items: [it], lead: it });
  }
  const out = clusters.map((c) => {
    const lead = c.lead;
    const id = newsId(lead.title);
    const ids = c.items.map((x) => newsId(x.title));
    const known = ids.map((x) => index[x]).filter(Boolean);
    const firstSeen = known.length ? Math.min(...known) : now;
    const dates = c.items.map((x) => x.date).filter((x) => x && x <= now + 3600e3);
    const date = dates.length ? Math.max(...dates) : firstSeen;
    const sources = [...new Set(c.items.map((x) => x.source))];
    const [topic, tw] = topicOf(c.items.map((x) => x.title).join(' '));
    const age = Math.max(0, (now - date) / 3600e3);
    const score = Math.max(...c.items.map((x) => sourceWeight(x.source))) * tw * Math.exp(-age / 18) * (1 + 0.3 * (sources.length - 1));
    return { id, title: lead.title, url: lead.url || null, source: lead.source, sources, count: sources.length, date, firstSeen, topic, tone: lead.tone ?? 0, score: Math.round(score * 1000) / 1000, ids };
  }).filter((x) => now - x.date < 72 * 3600e3).sort((a, b) => b.score - a.score);
  const newIndex = {};
  for (const [k, v] of Object.entries(index)) if (now - v < 7 * 864e5) newIndex[k] = v;
  for (const x of out) for (const i of x.ids) if (!newIndex[i]) newIndex[i] = x.firstSeen;
  return { top: out.slice(0, 30).map(({ ids, ...rest }) => rest), index: newIndex };
}

/**
 * Ereignisse zwischen aufeinanderfolgenden Momentaufnahmen seit `since` (ms).
 * snapshot: { t, price, heat, zone, trend, fng, regime, factor, bubble, radar: {key: [level, label, display]}, aiAt }
 */
export function timelineEvents(history, since) {
  const ev = [];
  const LV = { ok: 'OK', warn: 'Warnung', alert: 'Alarm', na: 'k. A.' };
  const rank = { ok: 0, warn: 1, alert: 2, na: -1 };
  const relevant = history.filter((h) => h && h.t);
  for (let i = 1; i < relevant.length; i++) {
    const a = relevant[i - 1], b = relevant[i];
    if (b.t <= since) continue;
    const add = (kind, text, weight = 1) => ev.push({ t: b.t, kind, text, weight });
    if (a.zone && b.zone && a.zone !== b.zone) add('bitcoin', `Gesamtbild: „${a.zone}“ → „${b.zone}“`, 3);
    if (a.regime && b.regime && a.regime !== b.regime) add('bitcoin', `Marktphase: ${REGIME[a.regime] || a.regime} → ${REGIME[b.regime] || b.regime}`, 3);
    if (a.trend && b.trend && a.trend !== b.trend) add('bitcoin', `Trend: ${a.trend} → ${b.trend}`, 2);
    if (a.factor && b.factor && Math.abs(b.factor - a.factor) >= 0.15) add('kauf', `Kauf-Faktor ${fmt(a.factor, 2)} → ${fmt(b.factor, 2)} (${b.factor > a.factor ? 'Rate steigt' : 'Rate sinkt'})`, 3);
    if (a.price && b.price && Math.abs(b.price / a.price - 1) >= 0.03) add('bitcoin', `Bitcoin ${b.price > a.price ? 'steigt' : 'fällt'} ${fmt((b.price / a.price - 1) * 100, 1, true)} % auf ${fmt(b.price, 0)} $`, Math.abs(b.price / a.price - 1) >= 0.06 ? 3 : 2);
    if (a.fng !== null && b.fng !== null && a.fng !== undefined && b.fng !== undefined && Math.abs(b.fng - a.fng) >= 8) add('stimmung', `Fear & Greed ${a.fng} → ${b.fng}`, 1);
    if (a.bubble !== null && b.bubble !== null && a.bubble !== undefined && b.bubble !== undefined && Math.abs(b.bubble - a.bubble) >= 5) add('markt', `KI-Blasen-Risiko ${a.bubble} → ${b.bubble}/100`, 1);
    for (const [k, cur] of Object.entries(b.radar || {})) {
      const old = (a.radar || {})[k];
      // Angst-Themen erscheinen nur, solange sie aktiv sind
      if (!old && k.startsWith('nar-') && a.radar && Object.keys(a.radar).length) { add('markt', `Neues Angst-Thema: ${cur[1].replace(/^Angst-Thema: /, '')} (${LV[cur[0]]}, Aufmerksamkeit ${cur[2]})`, cur[0] === 'alert' ? 3 : 2); continue; }
      if (!old || old[0] === cur[0]) continue;
      const worse = rank[cur[0]] > rank[old[0]];
      add('markt', `${cur[1]}: ${LV[old[0]]} → ${LV[cur[0]]}${cur[2] !== undefined ? ` (${cur[2]})` : ''}`, worse && cur[0] === 'alert' ? 3 : 2);
    }
    if (b.radar && Object.keys(b.radar).length) for (const [k, old] of Object.entries(a.radar || {})) {
      if (k.startsWith('nar-') && !b.radar[k]) add('markt', `Angst-Thema abgeklungen: ${old[1].replace(/^Angst-Thema: /, '')}`, 1);
    }
    const CH = { accum: 'Abfluss von Börsen (Akkumulation)', distrib: 'Zufluss auf Börsen (Verkaufsbereitschaft)', neutral: 'kein klares Signal' };
    if (a.chain && b.chain && a.chain !== b.chain) add('bitcoin', `Börsenbestände: ${CH[a.chain]} → ${CH[b.chain]}`, 2);
    if (b.aiAt && a.aiAt !== b.aiAt) add('stimmung', 'Neue KI-Einschätzung der Lage', 1);
  }
  return ev.sort((x, y) => y.t - x.t);
}
const REGIME = { bear: 'Bärenmarkt', bull: 'Bullenmarkt', neutral: 'Übergangsphase' };
const fmt = (v, d, sign = false) => `${sign && v > 0 ? '+' : ''}${Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })}`;

/** Satzweiser Vergleich zweier Texte: welche Sätze sind neu, welche weggefallen. */
export function diffSentences(oldText, newText) {
  const split = (t) => String(t || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ0-9„"])/).filter(Boolean);
  const o = split(oldText), n = split(newText);
  const ot = o.map(tokens), nt = n.map(tokens);
  const matched = new Set();
  const sentences = n.map((s, i) => {
    let best = -1, bs = 0;
    ot.forEach((t, j) => { const sc = jaccard(nt[i], t); if (sc > bs) { bs = sc; best = j; } });
    if (bs >= 0.55) { matched.add(best); return { text: s, isNew: false }; }
    return { text: s, isNew: true };
  });
  const removed = o.filter((_, j) => !matched.has(j));
  return { sentences, removed, changed: sentences.some((x) => x.isNew) || removed.length > 0 };
}
