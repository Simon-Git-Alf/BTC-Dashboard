// Kaufplan für ein festes Budget: Tages-Sparplan bis zu einem Enddatum plus Crash-Reserve.
// Die Tagesrate = verbleibendes Kernbudget / verbleibende Tage × Faktor (0,5 bis 2).
// Der Faktor sinkt, solange sich ein Abverkauf verschärft, und steigt, wenn sich ein Boden bildet und die Bewertung günstig ist.
// Die Parameter sind vorab festgelegt und historisch getestet (siehe planBacktest); sie wurden nicht nachträglich optimiert.
import { ema, sma } from './indicators.js';
import { confirmedRegime } from './forecast.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const DAY = 864e5;
const avg = (a) => { const v = a.filter((x) => x !== null && x !== undefined && !Number.isNaN(x)); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; };
function interp(x, p) {
  if (x === null || x === undefined || Number.isNaN(x)) return null;
  if (x <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const [x0, y0] = p[i - 1], [x1, y1] = p[i]; return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0); }
  return p[p.length - 1][1];
}
const sdev = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };

/** Bodenbildungs-Signal für Tag i (−1 Abverkauf verschärft sich … +1 Boden bildet sich). Nur Kursdaten. */
export function bottomSignal(C, e21, i) {
  let since = 0;
  for (let j = i; j > Math.max(30, i - 60); j--) { const lo30 = Math.min(...C.slice(j - 30, j)); if (C[j] < lo30) break; since++; }
  const lr = (j) => Math.log(C[j] / C[j - 1]);
  const r10 = [], r30 = [];
  for (let j = i - 29; j <= i; j++) { r30.push(lr(j)); if (j > i - 10) r10.push(lr(j)); }
  const volRatio = sdev(r10) / sdev(r30);
  let capit = 0, capitDay = null;
  for (let j = i - 13; j <= i; j++) if (C[j] / C[j - 1] - 1 <= -0.08) { capit = Math.min(...C.slice(j, i + 1)) >= C[j] * 0.97 ? 1 : 0; capitDay = j; }
  const parts = {
    since: { label: 'Tage seit letztem neuen 30-Tage-Tief', raw: since, s: interp(since, [[0, -1], [3, -0.5], [7, 0], [14, 0.5], [21, 1]]) },
    ema: { label: 'Kurs zur 21-Tage-Linie', raw: (C[i] / e21[i] - 1) * 100, s: interp((C[i] / e21[i] - 1) * 100, [[-8, -1], [-2, -0.3], [0, 0], [2, 0.5], [5, 1]]) },
    vol: { label: 'Volatilität 10 zu 30 Tage', raw: volRatio, s: interp(volRatio, [[0.7, 1], [1.0, 0], [1.5, -1]]) },
    capit: { label: 'Kapitulationstag (≥ 8 % Tagesverlust) in 14 Tagen gehalten', raw: capitDay === null ? 'keiner' : capit ? 'ja, gehalten' : 'ja, unterschritten', s: capit },
  };
  return { score: avg(Object.values(parts).map((p) => p.s)), parts };
}

/** Bewertung (−1 teuer … +1 günstig) aus Mayer Multiple und Abstand zur 200-Wochen-Linie. */
export function valuationSignal(mayer, w200ratio) {
  return avg([
    interp(mayer, [[0.6, 1], [0.8, 0.8], [1.0, 0.3], [1.3, 0], [1.8, -0.5], [2.4, -1]]),
    interp(w200ratio, [[0.8, 1], [1.0, 0.6], [1.5, 0], [2.5, -0.5], [4, -1]]),
  ]);
}

/** Faktor für die Tagesrate. */
export const multiplier = (bottom, val) => clamp(1 + 0.5 * bottom + (bottom > 0 && val > 0 ? 0.5 * bottom * val : 0), 0.5, 2);

/** Lokaler Tagesbeginn (Mitternacht in der Zeitzone des Browsers). */
export const dayStart = (t) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
const daysBetween = (a, b) => Math.round((dayStart(b) - dayStart(a)) / DAY);
const RELEASE_DAYS = 35;
const MAX_ACCRUE = 14; // höchstens zwei Wochen Rate auf einmal nachkaufen
const CATCHUP = 1.05; // verpasste Reserve-Tranche nachholen, solange der Kurs höchstens 5 % über dem berührten Limit liegt
const CHEAP_VAL = 0.8, CHEAP_DAYS = 21, CHEAP_SHARE = 1 / 3; // sehr günstige Bewertung über 21 Tage: ein Drittel der Reserve freigeben

/**
 * Heutige Empfehlung für den Plan.
 * cfg: { budget, start, end (lokale Tagesbeginne; Ende inklusive), reservePct, levels: [$...], invested, reserveUsed, todayBought, lastBuy (lokaler Tag des letzten Kaufs aus dem Kernbudget), minBuy (€) }
 * todayBought: heute bereits eingetragene Käufe aus dem Kernbudget (sind auch in invested enthalten).
 */
export function planToday({ a, d, cfg, low = null, now = Date.now() }) {
  const C = d.candles.map((k) => k.c), n = C.length;
  const bottom = bottomSignal(C, a.ma.ema21, n - 1);
  const val = valuationSignal(a.mayer, a.values.sma200w ? a.price / a.values.sma200w : null);
  let m = multiplier(bottom.score, val);
  const reg = confirmedRegime(C, a.ma.sma200);
  const errors = [], warnings = [], guards = [];

  const radarItems = d.macro && d.macro.radar && Array.isArray(d.macro.radar.items) ? d.macro.radar.items : [];
  // Angst-Thema Kryptografie/Quantenrechner im Alarm: Sicherheit geht vor (keine Erhöhung, kein Vorziehen, keine vorzeitige Freigabe)
  const quantum = radarItems.find((i) => i.key === 'nar-crypto' && i.level === 'alert') || null;

  // Sehr günstige Bewertung über mindestens 21 Tage am Stück seit Planstart: ein Drittel der Reserve wandert ins Kernbudget.
  // Die 200-Wochen-Linie ändert sich in wenigen Wochen kaum, daher wird ihr heutiger Wert für die Vergangenheit genutzt.
  let cheapRun = 0, cheapBest = 0;
  for (let i = 0; i < n; i++) {
    if (d.candles[i].t < cfg.start - DAY) continue;
    const s2 = a.ma.sma200 ? a.ma.sma200[i] : null;
    const vi = s2 ? valuationSignal(C[i] / s2, a.values.sma200w ? C[i] / a.values.sma200w : null) : -1;
    cheapRun = vi >= CHEAP_VAL ? cheapRun + 1 : 0; cheapBest = Math.max(cheapBest, cheapRun);
  }
  const reserveBudget0 = cfg.budget * cfg.reservePct;
  const cheapRelease = cfg.cheapRelease !== false && cheapBest >= CHEAP_DAYS && !quantum ? reserveBudget0 * CHEAP_SHARE : 0;
  const reserveBudget = reserveBudget0 - cheapRelease;
  const coreBudget = cfg.budget - reserveBudget;
  const reserveUsed = Math.min(cfg.reserveUsed, reserveBudget);
  const coreInvested = Math.max(0, cfg.invested - reserveUsed);
  // Alles ist durch das tatsächlich verbleibende Gesamtbudget begrenzt (egal, wie Käufe eingetragen wurden)
  const totalLeft = Math.max(0, cfg.budget - cfg.invested);
  const reserveLeft = Math.min(Math.max(0, reserveBudget - reserveUsed), totalLeft);
  const coreLeft = Math.max(0, Math.min(coreBudget - coreInvested, totalLeft - reserveLeft));
  const todayBought = Math.min(cfg.todayBought || 0, coreInvested);

  if (cfg.start > cfg.end) errors.push('Planstart liegt nach dem Planende. Bitte die Daten korrigieren.');
  if (!(cfg.budget > 0)) errors.push('Bitte oben in den Plan-Einstellungen ein Budget eintragen.');
  if (cfg.invested > cfg.budget + 0.5) warnings.push('Investiert ist mehr als das Budget. Bitte Eingaben prüfen.');
  if (cfg.reserveUsed > cfg.invested + 0.5) warnings.push('„Davon aus der Reserve“ ist größer als „Bereits investiert“. Bitte Eingaben prüfen.');
  if (cfg.reserveUsed > reserveBudget0 + 0.5) warnings.push('Aus der Reserve wurde mehr gekauft, als die Reserve vorsieht.');
  const stale = /Zwischenspeicher/.test(d.source || '');
  if (stale) warnings.push('Live-Kurse nicht erreichbar, der Kurs kann bis zu einen Tag alt sein. Limits und Tagesverlust vor dem Kauf selbst prüfen.');

  const v = a.values;
  const knife = v.change24h !== null && v.change24h <= -8;
  if (knife) { m = Math.min(m, 0.5); guards.push('Starker Tagesverlust (≥ 8 %): Rate auf das Minimum gesenkt. Nicht gekaufte Beträge verteilen sich auf die folgenden Tage.'); }
  if (quantum) { m = Math.min(m, 1); guards.push('Angst-Thema Kryptografie/Quantenrechner im Alarm: keine erhöhte Rate, kein Vorziehen vor dem Steuer-Stichtag und keine vorzeitige Reserve-Freigabe. Sicherheit geht vor Steuerersparnis.'); }
  if (cheapRelease > 0) guards.push(`Bewertung seit mindestens ${CHEAP_DAYS} Tagen sehr günstig: ein Drittel der Reserve (${Math.round(cheapRelease).toLocaleString('de-DE')} €) ist ins Kernbudget gewandert. Der Rest bleibt für die Limits.`);
  const peg = radarItems.find((i) => String(i.key).startsWith('peg-') && i.level === 'alert') || null;

  // Phase des Plans
  const today0 = dayStart(now);
  const daysLeft = errors.length ? 0 : Math.max(0, daysBetween(today0, cfg.end) + 1); // inklusive heute und Endtag
  const daysTotal = Math.max(1, daysBetween(cfg.start, cfg.end) + 1);
  const notStarted = today0 < cfg.start;
  const releaseEnd = cfg.end + RELEASE_DAYS * DAY;
  const daysInRelease = Math.max(0, daysBetween(today0, releaseEnd));
  const bullRelease = !notStarted && daysLeft > 0 && reg.confirmed === 'bull' && reserveLeft > 1;

  // Ansparen bis zum Mindestbetrag: Seit dem letzten Kauf läuft pro Tag die normale Rate auf (× Faktor).
  // Gekauft wird erst, wenn der fällige Betrag den Mindestkauf erreicht, am letzten Tag einer Phase oder wenn der Rest kleiner ist.
  const minBuy = Math.max(0, cfg.minBuy || 0);
  let phase, pool0 = 0, rate = 0, daysPhase = 0, phaseStart = cfg.start, due = 0, lastDay = false, poolNow = 0;
  const coreLeft0 = coreLeft + todayBought; // Stand zu Tagesbeginn
  if (errors.length) phase = 'error';
  else if (notStarted) phase = 'pending';
  else if (daysLeft > 0) {
    phase = 'active';
    pool0 = coreLeft0 + (bullRelease ? reserveLeft : 0);
    poolNow = coreLeft + (bullRelease ? reserveLeft : 0);
    daysPhase = daysLeft;
    if (bullRelease) guards.push('Bullenmarkt bestätigt: die ungenutzte Reserve wird mit auf die restlichen Plantage verteilt.');
  } else {
    phase = 'release';
    pool0 = totalLeft + todayBought;
    poolNow = totalLeft;
    daysPhase = Math.max(1, daysInRelease);
    phaseStart = cfg.end + DAY;
  }
  let daysSince = 0;
  if (phase === 'active' || phase === 'release') {
    rate = pool0 / daysPhase;
    lastDay = daysPhase <= 1;
    const fromStart = Math.max(1, daysBetween(phaseStart, today0) + 1);
    const known = cfg.lastBuy !== null && cfg.lastBuy !== undefined && cfg.lastBuy >= phaseStart;
    daysSince = known ? Math.max(0, daysBetween(cfg.lastBuy, today0)) : fromStart;
    // Ohne Kaufdatum, aber mit bereits investiertem Kernbudget: nicht ab Planstart nachholen (das ergäbe einen Klumpenkauf),
    // sondern höchstens eine Woche ansammeln. Verpasste Tage verteilen sich ohnehin über die Tagesrate auf den Rest.
    const needMin = rate * m > 0 ? Math.ceil(minBuy / (rate * m)) : 0; // so viele Tage braucht der Mindestkauf
    if (!known && coreInvested > 0.5 && totalLeft > 0.5 && phase === 'active') { daysSince = Math.min(daysSince, Math.max(7, needMin)); warnings.push('Datum des letzten Kaufs fehlt. Bitte unter „Letzter Kauf aus dem Kernbudget am“ eintragen; bis dahin wird mit höchstens einer Woche gerechnet.'); }
    daysSince = Math.min(daysSince, fromStart, Math.max(MAX_ACCRUE, needMin));
    due = lastDay ? (knife ? pool0 * 0.5 : pool0) : rate * daysSince * m;
    due = Math.min(due, poolNow);
    if (lastDay && knife) guards.push('Letzter Tag mit starkem Tagesverlust: nur die Hälfte heute, der Rest wird danach verteilt.');
  }
  // Kleiner Rest wird nur gekauft, wenn danach nichts mehr folgt (Nachlauf bzw. keine Reserve mehr); sonst wandert er weiter.
  const finalPhase = phase === 'release' || (phase === 'active' && totalLeft - poolNow < 0.5);
  const reachesMin = due >= minBuy - 0.005 || (finalPhase && (lastDay || due >= poolNow - 0.005));
  let today = due > 0.005 && reachesMin ? due : 0;
  // Voraussichtlicher nächster Kauf, wenn heute unter dem Mindestbetrag
  let nextBuy = null;
  if (!reachesMin && rate * m > 0) {
    const days = Math.ceil((Math.min(minBuy, poolNow) - due) / (rate * m));
    nextBuy = { days: Math.max(1, days), amount: Math.min(poolNow, rate * m * (daysSince + Math.max(1, days))) };
  }
  let week = Math.min(poolNow, rate * 7 * m);
  const dayTarget = due;

  // Reserve-Limits (absteigend sortiert; Tranche k ist erledigt, wenn insgesamt k+1 Tranchen aus der Reserve gekauft wurden)
  const lv = reserveBudget > 0 ? [...cfg.levels].filter((x) => x > 0).sort((x, y) => y - x) : [];
  const perLevel = lv.length ? reserveBudget / lv.length : 0;
  const levels = lv.map((L, k) => {
    const cum = perLevel * (k + 1);
    const filled = reserveUsed >= cum - 0.5;
    // Wurde das Limit seit Planstart schon einmal berührt (Tagestief)?
    const touchedAt = d.candles.find((k) => k.t >= cfg.start - DAY && (k.l ?? k.c) <= L);
    const hitNow = !filled && a.price <= L;
    const catchUp = !filled && !hitNow && !!touchedAt && a.price <= L * CATCHUP && !quantum;
    return { level: L, amount: perLevel, cum, filled, hitNow, catchUp, touched: touchedAt ? touchedAt.t : null, dist: (L / a.price - 1) * 100, prob: low && daysLeft > 0 ? low.probBelow(L) : null };
  });
  let reserveAction = null;
  const hits = levels.filter((l) => l.hitNow || l.catchUp);
  if (phase === 'active' && !bullRelease && hits.length) {
    const amount = Math.max(0, Math.min(reserveLeft, Math.max(...hits.map((l) => l.cum)) - reserveUsed));
    const fmtL = (l) => Math.round(l.level).toLocaleString('de-DE') + ' $';
    const now2 = hits.filter((l) => l.hitNow), late = hits.filter((l) => !l.hitNow);
    const why = [now2.length ? `Reserve-Limit ${now2.map(fmtL).join(' und ')} erreicht` : '',
      late.length ? `Reserve-Limit ${late.map((l) => `${fmtL(l)} am ${new Date(l.touched).toLocaleDateString('de-DE')} berührt`).join(' und ')}, Kurs liegt noch höchstens 5 % darüber (verpasste Tranche nachholen)` : ''].filter(Boolean).join('; ');
    if (amount > 0.5 && (amount >= Math.min(minBuy, perLevel) - 0.5)) reserveAction = { type: late.length && !now2.length ? 'catchup' : 'limit', amount, text: `${why}: diese Tranche kaufen und unter „aus der Reserve“ eintragen.` };
  }

  // Steuer-Stichtag: Die planmäßigen Käufe der ersten cfg.taxAhead Tage nach dem Stichtag bis zum Tag davor kaufen, in Tranchen etwa alle 3 Tage.
  // Nicht bei Quanten-Alarm, starkem Tagesverlust oder Stablecoin-Alarm.
  let tax = null;
  if (cfg.taxAhead > 0 && cfg.taxDate && phase === 'active' && !bullRelease) {
    const lastTaxDay = cfg.taxDate - DAY;
    const daysToTax = daysBetween(today0, lastTaxDay) + 1;
    if (daysToTax >= 1) {
      const target = coreBudget * Math.min(1, (daysBetween(cfg.start, cfg.taxDate) + 1 + cfg.taxAhead) / daysTotal);
      const shortfall = Math.max(0, Math.min(coreLeft, target - coreInvested));
      tax = { target, shortfall, daysToTax, lastTaxDay, amount: 0, blocked: quantum ? 'quantum' : knife ? 'knife' : peg ? 'peg' : null };
      // Tranche nur, wenn der letzte Kauf mindestens 3 Tage her ist (oder am letzten Tag); keine Reste unter dem Mindestkauf
      if (shortfall > 0.5 && !tax.blocked && todayBought < 0.5 && (daysSince >= 3 || daysToTax <= 1)) {
        let part = daysToTax <= 3 ? shortfall : Math.min(shortfall, Math.max(minBuy, shortfall * 3 / daysToTax));
        if (shortfall - part < minBuy) part = shortfall;
        tax.amount = Math.min(part, poolNow); today = Math.max(today, tax.amount);
      } else if (shortfall > 0.5 && !tax.blocked) tax.next = Math.min(Math.max(1, 3 - daysSince), daysToTax);
      if (tax.amount > 0) guards.push(`Steuer-Stichtag ${new Date(cfg.taxDate).toLocaleDateString('de-DE')}: Die Käufe der ersten ${cfg.taxAhead} Tage nach dem Stichtag werden vorgezogen. Bis ${new Date(lastTaxDay).toLocaleDateString('de-DE')} noch ${Math.round(shortfall).toLocaleString('de-DE')} € offen, heute ein Teil davon. Ob die Steuerregel kommt, ist nicht beschlossen.`);
      else if (shortfall > 0.5 && tax.next) guards.push(`Steuer-Stichtag ${new Date(cfg.taxDate).toLocaleDateString('de-DE')}: noch ${Math.round(shortfall).toLocaleString('de-DE')} € vorzuziehen, nächste Tranche in ${tax.next} ${tax.next === 1 ? 'Tag' : 'Tagen'}.`);
      else if (shortfall > 0.5 && tax.blocked === 'quantum') guards.push('Vorziehen vor dem Steuer-Stichtag ausgesetzt, solange das Quanten-Thema im Alarm ist.');
    }
  }

  if (peg) { today = 0; week = 0; reserveAction = null; guards.push(`${peg.label} im Alarm: heute nichts kaufen, auch nicht aus der Reserve, bis sich die Lage klärt.`); }
  if (stale && reserveAction) { reserveAction.text += ' Achtung: Kurs möglicherweise veraltet, Limit vor dem Kauf prüfen.'; }

  const progress = { invested: cfg.invested, pct: cfg.budget ? Math.min(1, cfg.invested / cfg.budget) : 0, daysLeft, daysTotal,
    elapsedPct: clamp(1 - daysLeft / daysTotal, 0, 1), coreLeft, reserveLeft, coreBudget, reserveBudget, reserveBudget0, cheapRelease, todayBought, daysInRelease };
  let label;
  if (phase === 'error') label = 'Eingaben prüfen';
  else if (!notStarted && totalLeft <= 0.5) label = 'Budget vollständig investiert';
  else if (phase === 'pending') label = `Plan startet am ${new Date(cfg.start).toLocaleDateString('de-DE')}`;
  else if (peg) label = 'Heute nicht kaufen';
  else if (today <= 0.5 && todayBought > 0) label = 'Für heute erledigt';
  else if (tax && tax.amount > 0) label = 'Vorziehen vor dem Steuer-Stichtag';
  else if (today <= 0.5 && nextBuy) label = 'Betrag sammelt sich bis zum Mindestkauf';
  else if (phase === 'release') label = 'Nachlauf nach Planende';
  else label = m >= 1.4 ? 'Mehr kaufen als üblich' : m >= 1.1 ? 'Etwas mehr als üblich' : m > 0.9 ? 'Normale Rate' : m > 0.6 ? 'Weniger als üblich' : 'Minimum (Abverkauf läuft)';
  return { phase, today, week, m, label, tax, quantum: !!quantum, bottom, val, reg, guards, warnings, errors, levels, reserveAction, progress, dayTarget, due, minBuy, nextBuy, rate, daysSince };
}

// ---------------- Historischer Test ----------------
/**
 * Vergleicht über viele 4-Monats-Zeiträume: Tages-Sparplan, mit Bodensignal, mit 25 % Reserve, beides.
 * Reserve-Limits relativ zum Startkurs (−24 % und −33 %, entspricht etwa 45.000/40.000 $ bei 59.000 $);
 * ungenutzte Reserve wird nach Planende über 35 Tage nachgekauft. Kennzahl: Ø-Preis über dem Tiefstkurs.
 */
export function planBacktest(candles, { H = 120, X = 35, step = 14 } = {}) {
  const C = candles.map((k) => k.c), Lo = candles.map((k) => k.l), n = C.length;
  const s200 = sma(C, 200), e21 = ema(C, 21);
  const wk = [], wIdx = new Array(n);
  for (let i = 0; i < n; i++) {
    const dt = new Date(candles[i].t), ws = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    if (!wk.length || wk[wk.length - 1].t !== ws) wk.push({ t: ws, c: C[i] }); else wk[wk.length - 1].c = C[i];
    wIdx[i] = wk.length - 2;
  }
  const w200 = sma(wk.map((x) => x.c), 200);
  const mult = new Array(n).fill(1);
  const first = s200.findIndex((x) => x !== null) + 60;
  for (let i = first; i < n; i++) {
    const wi = wIdx[i];
    mult[i] = multiplier(bottomSignal(C, e21, i).score, valuationSignal(s200[i] ? C[i] / s200[i] : null, wi >= 0 && w200[wi] ? C[i] / w200[wi] : null));
  }
  const run = (s, tilt, reserve) => {
    let btc = 0, spent = 0; const core = 1 - reserve;
    for (let d = 0; d < H; d++) {
      const i = s + d;
      let x = ((core - spent) / (H - d)) * (tilt ? mult[i] : 1);
      if (d === H - 1) x = core - spent;
      x = Math.max(0, Math.min(x, core - spent)); btc += x / C[i]; spent += x;
    }
    if (reserve > 0) {
      const lv = [0.76, 0.67].map((f) => C[s] * f); let used = 0; const fl = [false, false];
      for (let d = 0; d < H; d++) lv.forEach((l, k) => { if (!fl[k] && Lo[s + d] <= l) { fl[k] = true; btc += (reserve / 2) / l; used += reserve / 2; } });
      const left = reserve - used; if (left > 0) for (let d = 0; d < X; d++) btc += (left / X) / C[s + H + d];
    }
    return 1 / btc;
  };
  const V = [['Tages-Sparplan', false, 0], ['Sparplan + Bodensignal', true, 0], ['Sparplan + 25 % Reserve', false, 0.25], ['Bodensignal + 25 % Reserve', true, 0.25]];
  const res = Object.fromEntries(V.map(([k]) => [k, []]));
  const bear = [];
  let idx = 0;
  for (let s = first; s + H + X < n; s += step, idx++) {
    const mn = Math.min(...C.slice(s, s + H + X));
    for (const [k, t, r] of V) res[k].push((run(s, t, r) / mn - 1) * 100);
    if (C[s] < s200[s] && s200[s] < s200[s - 30]) bear.push(idx);
  }
  const q = (a, p) => { const x = [...a].sort((u, v) => u - v); return x[Math.floor((x.length - 1) * p)]; };
  const base = res['Tages-Sparplan'];
  const summarize = (sel) => V.map(([k]) => {
    const a = sel.map((i) => res[k][i]), b = sel.map((i) => base[i]);
    return { name: k, median: q(a, 0.5), p90: q(a, 0.9), worst: Math.max(...a), beat: k === 'Tages-Sparplan' ? null : a.filter((x, i) => x < b[i]).length / a.length };
  });
  const all = res[V[0][0]].map((_, i) => i);
  if (!all.length) return { n: 0, nBear: 0, from: null, all: [], bear: null, H };
  return { n: all.length, nBear: bear.length, from: candles[first].t, all: summarize(all), bear: bear.length ? summarize(bear) : null, H };
}
