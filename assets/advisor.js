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

/**
 * Heutige Empfehlung für den Plan.
 * cfg: { budget, start (ms), end (ms), reservePct, levels: [l1, l2], invested, reserveUsed }
 */
export function planToday({ a, d, cfg, low = null, now = Date.now() }) {
  const C = d.candles.map((k) => k.c), n = C.length;
  const e21 = a.ma.ema21;
  const bottom = bottomSignal(C, e21, n - 1);
  const val = valuationSignal(a.mayer, a.values.sma200w ? a.price / a.values.sma200w : null);
  let m = multiplier(bottom.score, val);
  const reg = confirmedRegime(C, a.ma.sma200);

  const reserveBudget = cfg.budget * cfg.reservePct;
  const coreBudget = cfg.budget - reserveBudget;
  const coreInvested = Math.max(0, cfg.invested - cfg.reserveUsed);
  const coreLeft = Math.max(0, coreBudget - coreInvested);
  const daysLeft = Math.max(0, Math.ceil((cfg.end - now) / DAY));
  const daysTotal = Math.max(1, Math.ceil((cfg.end - cfg.start) / DAY));
  const guards = [];

  const v = a.values;
  const knife = v.change24h !== null && v.change24h <= -8;
  if (knife) { m = Math.min(m, 0.5); guards.push('Starker Tagesverlust (≥ 8 %): Tagesrate auf das Minimum gesenkt. Nicht ins fallende Messer greifen; nicht gekaufte Beträge verteilen sich automatisch auf die folgenden Tage.'); }
  const peg = d.macro && d.macro.radar && d.macro.radar.items.find((i) => i.key.startsWith('peg-') && i.level === 'alert');
  let today = daysLeft > 0 ? (coreLeft / daysLeft) * m : coreLeft;
  if (peg) { today = 0; guards.push(`${peg.label} im Alarm: heute nicht kaufen, bis sich die Lage klärt.`); }
  today = Math.min(today, coreLeft);
  const week = daysLeft > 0 ? Math.min(coreLeft, (coreLeft / daysLeft) * 7 * m) : coreLeft;

  // Reserve
  const reserveLeft = Math.max(0, reserveBudget - cfg.reserveUsed);
  const perLevel = reserveBudget / cfg.levels.length;
  const levels = cfg.levels.map((L, k) => {
    const filledBefore = cfg.reserveUsed >= perLevel * (k + 1) - 1;
    const hitNow = a.price <= L;
    const prob = low && daysLeft > 0 ? low.probBelow(L) : null;
    return { level: L, amount: perLevel, filled: filledBefore, hitNow: hitNow && !filledBefore, dist: (L / a.price - 1) * 100, prob };
  });
  let reserveAction = null;
  const hit = levels.filter((l) => l.hitNow);
  if (hit.length) reserveAction = { type: 'limit', amount: Math.min(reserveLeft, hit.reduce((s, l) => s + l.amount, 0)), text: `Reserve-Limit ${hit.map((l) => Math.round(l.level).toLocaleString('de-DE') + ' $').join(' und ')} erreicht: diese Tranche kaufen.` };
  else if (reserveLeft > 1 && (daysLeft === 0 || reg.confirmed === 'bull')) {
    reserveAction = { type: 'release', amount: reserveLeft / 35, text: daysLeft === 0 ? 'Plan-Ende erreicht: ungenutzte Reserve über 5 Wochen verteilt nachkaufen.' : 'Bullenmarkt bestätigt: Reserve wird über 5 Wochen verteilt freigegeben.' };
  }

  const progress = { invested: cfg.invested, pct: cfg.budget ? cfg.invested / cfg.budget : 0, daysLeft, daysTotal, elapsedPct: clamp(1 - daysLeft / daysTotal, 0, 1), coreLeft, reserveLeft, coreBudget, reserveBudget };
  const label = m >= 1.4 ? 'Mehr kaufen als üblich' : m >= 1.1 ? 'Etwas mehr als üblich' : m > 0.9 ? 'Normale Rate' : m > 0.6 ? 'Weniger als üblich' : 'Minimum (Abverkauf läuft)';
  return { today, week, m, label, bottom, val, reg, guards, levels, reserveAction, progress };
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
  return { n: all.length, nBear: bear.length, from: candles[first].t, all: summarize(all), bear: bear.length ? summarize(bear) : null, H };
}
