// Angst-Themen: erkennt selbstständig, wenn ein Sorgen-Thema rund um Bitcoin plötzlich viel Aufmerksamkeit bekommt
// (z. B. Kryptografie/Quantenrechner, Hacks, Verbote). Ein Thema erscheint nur im Risiko-Radar, solange es aktiv ist.
// Gewichtung nach Aufmerksamkeit: Zahl der Quellen in 24 Stunden, Anstieg gegenüber dem eigenen 7-Tage-Normalwert,
// Reichweite (Watcher Guru, große Wirtschaftsmedien). Ohne DOM; wird von der GitHub Action genutzt.

export const NARRATIVES = [
  {
    key: 'crypto', label: 'Kryptografie/Quantenrechner', base: 8,
    query: '(bitcoin OR crypto) (quantum OR encryption OR "RSA-2048" OR ECDSA OR cryptography)',
    re: /quantum|encryption|rsa-?2048|ecdsa|cryptograph|verschlüssel|quanten|post-quant/i,
    scenario: {
      trigger: 'Ein Durchbruch bei Quantenrechnern oder ein angeblicher Bruch eines Verschlüsselungsverfahrens macht Schlagzeilen. Selbst unbestätigte Meldungen können Verkäufe auslösen, weil viele die Technik nicht prüfen können.',
      watch: 'Unabhängige Bestätigung durch Kryptografen oder Behörden (z. B. BSI, NIST), Bewegungen sehr alter Coins, Reaktion der Bitcoin-Entwickler (Post-Quanten-Vorschläge wie BIP-360).',
      impact: 'Unbestätigte Meldungen: meist kurzer Angst-Rücksetzer, der wieder aufgeholt wird. Bestätigter Bruch von ECDSA (secp256k1): ernstes Risiko für Coins mit sichtbarem öffentlichem Schlüssel, starke Verkäufe bis zur Migration. Ein Bruch von RSA betrifft Bitcoin nicht direkt.',
    },
  },
  {
    key: 'hack', label: 'Hack/Börsenpleite', base: 12,
    query: '(bitcoin OR crypto) (hack OR hacked OR exploit OR stolen OR "withdrawals halted" OR insolvency)',
    re: /hack|exploit|stolen|drain|withdrawals? (halted|paused|suspended)|insolven|bankrupt/i,
    scenario: {
      trigger: 'Eine große Börse oder Verwahrstelle wird gehackt, stoppt Auszahlungen oder meldet Insolvenz.',
      watch: 'Größe des Schadens (über 500 Mio. $ ist systemrelevant), gestoppte Auszahlungen, Abflüsse von anderen Börsen, Notverkäufe von BTC durch die betroffene Firma.',
      impact: 'Kleine Hacks: kaum Wirkung. Große Pleiten (wie FTX 2022) lösten Abstürze von 20 % und mehr aus und verlängerten den Bärenmarkt.',
    },
  },
  {
    key: 'ban', label: 'Verbot/harte Regulierung', base: 8,
    query: '(bitcoin OR crypto) (ban OR banned OR crackdown OR "mining ban" OR seizure)',
    re: /\bban(s|ned)?\b|crackdown|verbot|seiz|beschlagnahm/i, exclude: /kiosk|\batms?\b|automat/i,
    scenario: {
      trigger: 'Ein großes Land verbietet Handel, Mining oder Verwahrung oder geht hart gegen Börsen vor.',
      watch: 'Betroffenes Land (USA, EU, China, Indien wiegen schwer), Umsetzung statt Ankündigung, Hashrate-Einbruch, Abflüsse aus Börsen.',
      impact: 'Frühere Verbote (z. B. China 2021) führten zu deutlichen, aber vorübergehenden Rückgängen. Ein Verbot in den USA oder der EU wäre schwerwiegender.',
    },
  },
  {
    key: 'depeg', label: 'Stablecoin-Vertrauen', base: 4,
    query: '(Tether OR USDT OR USDC OR stablecoin) (depeg OR "bank run" OR insolvency OR "reserve concerns")',
    re: /depeg|de-peg|bank run|reserve concern|redemption|entkoppl/i,
    scenario: {
      trigger: 'Zweifel an den Reserven eines großen Stablecoins (USDT, USDC) oder eine Abweichung vom Dollar.',
      watch: 'Kurs der Stablecoins (Radar oben), Rücknahmen in Milliardenhöhe, Stellungnahmen von Emittent und Aufsicht.',
      impact: 'Stablecoins sind die Hauptliquidität im Kryptomarkt. Ein echter Vertrauensverlust (wie USDC im März 2023 oder UST 2022) führt zu Panikverkäufen.',
    },
  },
  {
    key: 'forced', label: 'Zwangsverkäufe großer Halter', base: 8,
    query: 'bitcoin ("forced selling" OR "margin call" OR "Mt. Gox" OR "government sells" OR "sells bitcoin" OR "dumps bitcoin")',
    re: /forced sell|margin call|mt\.? ?gox|government (sells|moves)|sells? bitcoin|dumps? bitcoin|zwangsverk/i,
    scenario: {
      trigger: 'Ein großer Halter muss oder will verkaufen: Staaten mit beschlagnahmten Coins, Insolvenzmassen (Mt. Gox), Treasury-Firmen wie Strategy bei Finanzierungsdruck.',
      watch: 'Bewegungen auf bekannten Adressen, Höhe der Verkäufe im Verhältnis zum Tagesvolumen, Aussagen der Halter.',
      impact: 'Meist ein Überhang, der den Kurs einige Wochen drückt. Die Angst ist oft größer als der tatsächliche Verkaufsdruck.',
    },
  },
  {
    key: 'protocol', label: 'Netzwerk/Protokoll-Fehler', base: 4,
    query: 'bitcoin (bug OR vulnerability OR "chain split" OR "51% attack" OR "network outage" OR "hashrate drop")',
    re: /(bitcoin core|consensus|critical|inflation) bug|vulnerab|chain split|51% attack|network outage|hashrate (drop|plunge|falls|crash)|schwachstelle/i,
    scenario: {
      trigger: 'Eine Schwachstelle in Bitcoin Core, ein Netzwerkausfall oder ein starker Einbruch der Hashrate wird bekannt.',
      watch: 'Bestätigung durch Entwickler, Verfügbarkeit eines Updates, Blockzeiten und Hashrate.',
      impact: 'Bisher wurden kritische Fehler (z. B. 2010 und 2018) schnell behoben. Kurzfristig drohen Rücksetzer, langfristig hängt es an einer zügigen Lösung.',
    },
  },
];

// Überschrift muss Krypto betreffen (Google findet auch Treffer im Artikeltext)
const CRYPTO = /bitcoin|\bbtc\b|crypto|krypto|blockchain|stablecoin|tether|usdt|usdc|binance|coinbase|exchange|börse|wallet|satoshi|mining|miner/i;
export const relevant = (n, title) => n.re.test(title) && CRYPTO.test(title) && !(n.exclude && n.exclude.test(title));
const MAINSTREAM = /reuters|bloomberg|financial times|wall street journal|wsj|cnbc|associated press|ap news|new york times|handelsblatt|faz|tagesschau|spiegel/i;
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Bewertet ein Thema. articles: Google-News-Treffer [{title, source, date, url}], telegram: Watcher-Guru-Meldungen,
 * hist: frühere Momentaufnahmen mit narr: {key: {p, s}}. Liefert Aufmerksamkeit 0 bis 100 und Stufe.
 */
export function scoreNarrative(n, articles, telegram, hist = [], now = Date.now()) {
  const recent = articles.filter((a) => (!a.date || now - a.date < 24 * 3600e3) && relevant(n, a.title));
  const pubs = new Set(recent.map((a) => a.source));
  const p = pubs.size;
  const mainstream = [...pubs].filter((x) => MAINSTREAM.test(x));
  const wg = telegram.filter((t) => (!t.date || now - t.date < 24 * 3600e3) && n.re.test(t.title) && !(n.exclude && n.exclude.test(t.title)));
  // Normalwert: Median der letzten 7 Tage (mindestens 12 Messungen), sonst Startwert des Themas
  const past = hist.filter((h) => h.narr && h.narr[n.key] && now - h.t < 7 * 864e5 && now - h.t > 6 * 3600e3).map((h) => h.narr[n.key].p);
  const base = past.length >= 12 ? Math.max(2, median(past)) : n.base;
  const ratio = (p + 1) / (base + 1);
  const surge = clamp((ratio - 1) / 3, 0, 1) * 45;     // dreifacher Normalwert = voll
  const breadth = clamp(p / 30, 0, 1) * 25;            // 30 Quellen in 24 Std. = voll
  const reach = (wg.length ? 15 : 0) + (mainstream.length ? 15 : 0);
  const score = Math.round(surge + breadth + reach);
  // aktiv nur bei echtem Anstieg: deutlich über Normalwert und genug unabhängige Quellen
  const active = ratio >= 1.5 && p >= 5;
  const level = !active ? 'ok' : score >= 65 ? 'alert' : score >= 40 ? 'warn' : 'ok';
  const headlines = recent.slice(0, 4).map((a) => ({ title: a.title, url: a.url || null, source: a.source }));
  for (const t of wg.slice(0, 2)) headlines.unshift({ title: t.title, url: t.url || null, source: 'Watcher Guru (Telegram)' });
  return { key: n.key, label: n.label, p, raw: articles.length, articles: recent.length, base: Math.round(base * 10) / 10, ratio: Math.round(ratio * 10) / 10, wg: wg.length, mainstream: mainstream.slice(0, 3), score, level, headlines: headlines.slice(0, 5) };
}

/** Kursreaktion seit Beginn der aktuellen Phase des Themas (aus den Momentaufnahmen). */
export function sinceActive(key, hist, price) {
  let start = null;
  for (let i = hist.length - 1; i >= 0; i--) {
    const r = hist[i].radar && hist[i].radar[`nar-${key}`];
    if (r && (r[0] === 'warn' || r[0] === 'alert')) start = hist[i]; else break;
  }
  if (!start || !start.price || !price) return null;
  return { t: start.t, pct: Math.round((price / start.price - 1) * 1000) / 10 };
}

/** Radar-Einträge für aktive Themen (Stufe Warnung oder Alarm). */
export function narrativeItems(results, hist, price, prev = {}) {
  const fmt = (v) => `${v > 0 ? '+' : ''}${v.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
  return results.filter((r) => r.level !== 'ok').map((r) => {
    const n = NARRATIVES.find((x) => x.key === r.key);
    const since = sinceActive(r.key, hist, price);
    const old = prev[r.key];
    const trend = old === undefined ? '' : r.score > old + 4 ? ' · steigend' : r.score < old - 4 ? ' · abflauend' : ' · gleichbleibend';
    const parts = [
      `Aufmerksamkeit ${r.score}/100${trend}.`,
      `${r.p} Quellen in 24 Std. (normal etwa ${r.base.toLocaleString('de-DE')}, also ${r.ratio.toLocaleString('de-DE')}-fach).`,
      r.mainstream.length ? `Auch bei ${r.mainstream.join(', ')}.` : '',
      r.wg ? `Watcher Guru: ${r.wg} Meldung${r.wg > 1 ? 'en' : ''}.` : '',
      since ? `BTC seit Beginn: ${fmt(since.pct)}.` : '',
    ].filter(Boolean);
    return {
      key: `nar-${r.key}`, label: `Angst-Thema: ${r.label}`, value: r.score, display: `${r.score}/100`, level: r.level,
      note: parts.join(' '), scenario: n.scenario, headlines: r.headlines, narrative: true,
    };
  });
}

// Gegenstück ohne Radar-Eintrag: Meldungen über Akkumulation großer Adressen (Wale, Treasury-Firmen, Fonds)
export const ACCUM = {
  key: 'accum', label: 'Akkumulation großer Adressen', base: 8,
  query: 'bitcoin (whales OR "accumulation addresses" OR accumulating OR "whale buying" OR "long-term holders")',
  re: /whale|accumulat|akkumul|long-term holder|hodler|buys? the dip|stacking/i,
};
