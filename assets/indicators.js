// Reine Rechenfunktionen für technische Indikatoren (ohne DOM, auch in Node nutzbar).
// Alle Funktionen liefern Arrays gleicher Länge wie die Eingabe; nicht berechenbare Werte sind null.

export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  if (values.length < n) return out;
  const k = 2 / (n + 1);
  let e = 0;
  for (let i = 0; i < n; i++) e += values[i];
  e /= n;
  out[n - 1] = e;
  for (let i = n; i < values.length; i++) {
    e = values[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

// EMA über eine Reihe, die vorne null-Werte enthalten darf.
function emaSparse(values, n) {
  const start = values.findIndex((v) => v !== null);
  const out = new Array(values.length).fill(null);
  if (start < 0) return out;
  const part = ema(values.slice(start), n);
  for (let i = 0; i < part.length; i++) out[start + i] = part[i];
  return out;
}

// RSI nach Wilder.
export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

// Stochastic RSI (K und D, Skala 0 bis 100).
export function stochRsi(closes, n = 14, kLen = 3, dLen = 3) {
  const r = rsi(closes, n);
  const raw = new Array(closes.length).fill(null);
  for (let i = 0; i < r.length; i++) {
    if (i < 2 * n) continue;
    const win = r.slice(i - n + 1, i + 1);
    if (win.some((v) => v === null)) continue;
    const lo = Math.min(...win), hi = Math.max(...win);
    raw[i] = hi === lo ? 50 : ((r[i] - lo) / (hi - lo)) * 100;
  }
  const k = smaSparse(raw, kLen);
  const d = smaSparse(k, dLen);
  return { k, d };
}

function smaSparse(values, n) {
  const start = values.findIndex((v) => v !== null);
  const out = new Array(values.length).fill(null);
  if (start < 0) return out;
  const part = sma(values.slice(start), n);
  for (let i = 0; i < part.length; i++) out[start + i] = part[i];
  return out;
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const ef = ema(closes, fast), es = ema(closes, slow);
  const line = closes.map((_, i) => (ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null));
  const sig = emaSparse(line, signal);
  const hist = line.map((v, i) => (v !== null && sig[i] !== null ? v - sig[i] : null));
  return { line, signal: sig, hist };
}

export function bollinger(closes, n = 20, mult = 2) {
  const mid = sma(closes, n);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  for (let i = n - 1; i < closes.length; i++) {
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / n);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

export function atr(highs, lows, closes, n = 14) {
  const tr = closes.map((c, i) =>
    i === 0 ? highs[i] - lows[i]
      : Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1])));
  const out = new Array(closes.length).fill(null);
  if (closes.length < n) return out;
  let a = tr.slice(0, n).reduce((x, y) => x + y, 0) / n;
  out[n - 1] = a;
  for (let i = n; i < tr.length; i++) {
    a = (a * (n - 1) + tr[i]) / n;
    out[i] = a;
  }
  return out;
}

// Annualisierte Volatilität der Tagesrenditen (Krypto handelt 365 Tage).
export function realizedVol(closes, n = 30) {
  if (closes.length <= n) return null;
  const rets = [];
  for (let i = closes.length - n; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
  const m = rets.reduce((a, b) => a + b, 0) / rets.length;
  const v = rets.reduce((a, b) => a + (b - m) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(v) * Math.sqrt(365) * 100;
}

// Tageskerzen zu Wochenkerzen (Woche beginnt Montag, UTC).
export function toWeekly(candles) {
  const weeks = [];
  let cur = null;
  for (const c of candles) {
    const d = new Date(c.t);
    const day = (d.getUTCDay() + 6) % 7; // Montag = 0
    const weekStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
    if (!cur || cur.t !== weekStart) {
      cur = { t: weekStart, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v };
      weeks.push(cur);
    } else {
      cur.h = Math.max(cur.h, c.h);
      cur.l = Math.min(cur.l, c.l);
      cur.c = c.c;
      cur.v += c.v;
    }
  }
  return weeks;
}

// Index des letzten Kreuzens von a über/unter b. Liefert {index, type: 'up'|'down'} oder null.
export function lastCross(a, b) {
  for (let i = a.length - 1; i > 0; i--) {
    if ([a[i], b[i], a[i - 1], b[i - 1]].some((v) => v === null)) return null;
    const now = a[i] - b[i], prev = a[i - 1] - b[i - 1];
    if (now > 0 && prev <= 0) return { index: i, type: 'up' };
    if (now < 0 && prev >= 0) return { index: i, type: 'down' };
  }
  return null;
}

export const last = (arr) => {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] !== null && arr[i] !== undefined) return arr[i];
  return null;
};
