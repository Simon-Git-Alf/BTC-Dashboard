// Regressionstests für den Kaufplan (planToday). Aufruf: node scripts/test-plan.mjs
import { readFileSync } from 'node:fs';
import { analyze } from '../assets/analysis.js';
import { planToday, dayStart } from '../assets/advisor.js';
const mk = JSON.parse(readFileSync(new URL('../data/market.json', import.meta.url)));
const macro = JSON.parse(readFileSync(new URL('../data/macro.json', import.meta.url)));
const candles = mk.candles.map(([t,o,h,l,c,v])=>({t,o,h,l,c,v}));
const a0 = analyze({ candles, fng: mk.fng });
const d = { candles, fng: mk.fng, macro, source: 'Binance' };
const D = (s) => { const [y,m,dd] = s.split('-').map(Number); return new Date(y, m-1, dd).getTime(); };
const base = { budget: 10000, start: D('2026-11-28'), end: D('2027-03-31'), reservePct: 0.25, levels: [45000, 40000], invested: 0, reserveUsed: 0, todayBought: 0, lastBuy: null, minBuy: 0, cheapRelease: false };
const now = new Date(2026, 10, 28, 12).getTime();
const withPrice = (p, chg = a0.values.change24h) => ({ ...a0, price: p, values: { ...a0.values, change24h: chg } });
let ok = 0, bad = 0;
const check = (name, cond, info = '') => { if (cond) ok++; else bad++; console.log(`${cond ? 'OK  ' : 'FEHL'} ${name}${info ? ' | ' + info : ''}`); };
const eur = (x) => Math.round(x);

let r = planToday({ a: withPrice(44000), d, cfg: { ...base, levels: [40000, 45000], invested: 1250, reserveUsed: 1250 }, now });
check('1 Reserve: Limits sortiert, 45k erledigt, 40k offen, kein Doppelkauf', r.levels[0].level === 45000 && r.levels[0].filled && !r.levels[1].filled && !r.reserveAction, JSON.stringify(r.levels.map(l=>[l.level,l.filled,l.hitNow])));
r = planToday({ a: withPrice(44000), d, cfg: { ...base, invested: 1240, reserveUsed: 1240 }, now });
check('1b Teilfüllung 1240 €: nur Rest 10 € nachkaufen', r.reserveAction && eur(r.reserveAction.amount) === 10, r.reserveAction && r.reserveAction.amount);
r = planToday({ a: withPrice(39000), d, cfg: base, now });
check('1c Kurs unter beiden Limits: beide Tranchen (2500 €)', r.reserveAction && eur(r.reserveAction.amount) === 2500, r.reserveAction && r.reserveAction.amount);
r = planToday({ a: a0, d, cfg: { ...base, start: D('2027-01-01') }, now });
check('2 Start in der Zukunft: nichts kaufen', r.phase === 'pending' && r.today === 0, r.label);
r = planToday({ a: a0, d, cfg: { ...base, start: D('2026-12-10'), end: D('2026-12-01') }, now });
check('2b Start nach Ende: Fehler, nichts kaufen', r.phase === 'error' && r.today === 0 && r.errors.length === 1, r.errors[0]);
const dPeg = { ...d, macro: { ...macro, radar: { ...macro.radar, items: [...macro.radar.items, { key: 'peg-USDT', label: 'USDT-Bindung', level: 'alert' }] } } };
r = planToday({ a: withPrice(44000), d: dPeg, cfg: base, now });
check('3 Stablecoin-Alarm: heute 0, Woche 0, keine Reserve-Aktion', r.today === 0 && r.week === 0 && !r.reserveAction && r.label === 'Heute nicht kaufen', `${r.today} ${r.week}`);
// 4 Nachlauf: 35 Tage nach Planende täglich der Empfehlung folgen
let cfg = { ...base, start: D('2026-08-01'), end: D('2026-11-27'), invested: 6000, reserveUsed: 0 };
let spent = 0;
for (let k = 0; k < 40; k++) { const t = new Date(2026, 10, 28 + k, 12).getTime(); const x = planToday({ a: a0, d, cfg, now: t }); const buy = x.today; cfg = { ...cfg, invested: cfg.invested + buy, lastBuy: buy > 0 ? dayStart(t) : cfg.lastBuy }; spent += buy; }
check('4 Nachlauf: Rest (4000 €) wird innerhalb 35 Tagen vollständig investiert', Math.abs(spent - 4000) < 1, `investiert ${spent.toFixed(2)} €`);
// 5 Nach Eintragen gilt der Tag als erledigt
r = planToday({ a: a0, d, cfg: base, now }); const t1 = r.today;
r = planToday({ a: a0, d, cfg: { ...base, invested: t1, todayBought: t1, lastBuy: dayStart(now) }, now });
check('5 Nach Eintragen: heute nichts weiter', r.today < 0.01 && r.label === 'Für heute erledigt', `vorher ${t1.toFixed(2)}, danach ${r.today.toFixed(4)}`);
// 6 Ende inklusive und letzter Tag
r = planToday({ a: a0, d, cfg: { ...base, invested: 7000 }, now: new Date(2027, 2, 31, 1, 30).getTime() });
check('6 Letzter Tag (31.03., 01:30 Uhr): noch aktiv, kauft Rest', r.phase === 'active' && r.progress.daysLeft === 1 && eur(r.today) === 500, `${r.phase} ${r.progress.daysLeft} ${r.today}`);
r = planToday({ a: withPrice(a0.price, -9), d, cfg: { ...base, invested: 7000 }, now: new Date(2027, 2, 31, 12).getTime() });
check('6b Letzter Tag mit −9 %: nur die Hälfte', eur(r.today) === 250, r.today);
r = planToday({ a: a0, d, cfg: { ...base, invested: 7000 }, now: new Date(2027, 2, 30, 23, 30).getTime() });
check('6c Vorletzter Tag: 2 Tage übrig', r.progress.daysLeft === 2, r.progress.daysLeft);
// 7 Plausibilitätswarnungen
r = planToday({ a: a0, d, cfg: { ...base, invested: 100, reserveUsed: 2000 }, now });
check('7 Reserve > investiert: Warnung', r.warnings.some(w => /Reserve/.test(w)), r.warnings.join(' / '));
r = planToday({ a: a0, d, cfg: { ...base, invested: 12000 }, now });
check('7b Investiert > Budget: Warnung', r.warnings.some(w => /Budget/.test(w)));
// 9 macro.radar ohne items
r = planToday({ a: a0, d: { ...d, macro: { radar: {} } }, cfg: base, now });
check('9 Makrodaten ohne items: kein Absturz', r.phase === 'active');
// 13 Reserve 0 % / Budget 0
r = planToday({ a: a0, d, cfg: { ...base, reservePct: 0 }, now });
check('13 Reserve 0 %: keine Limits angezeigt', r.levels.length === 0);
r = planToday({ a: a0, d, cfg: { ...base, budget: 0 }, now });
check('13b Budget 0: nichts kaufen, keine Limits', r.today === 0 && r.levels.length === 0);
// Normalfall
r = planToday({ a: a0, d, cfg: base, now });
check('Normalfall: Tagesrate = 7500 / 124 Tage × Faktor', Math.abs(r.today - 7500 / 124 * r.m) < 0.01, `${r.today.toFixed(2)} € (Faktor ${r.m.toFixed(2)}, ${r.progress.daysLeft} Tage)`);
// Veralteter Kurs
r = planToday({ a: withPrice(44000), d: { ...d, source: 'Zwischenspeicher (…)' }, cfg: base, now });
check('20 Veralteter Kurs: Warnung und Hinweis am Limit', r.warnings.some(w => /veraltet|alt sein/.test(w)) && /veraltet/.test(r.reserveAction.text));
// Bullenmarkt-Freigabe
console.log(`\n${ok} OK, ${bad} Fehler`);
// Zusatz: Nachlauf mit korrekt als Reserve eingetragenen Käufen ebenfalls vollständig
{ let c2 = { ...base, start: D('2026-08-01'), end: D('2026-11-27'), invested: 6000, reserveUsed: 0 }, sp = 0;
  for (let k = 0; k < 40; k++) { const t = new Date(2026, 10, 28 + k, 12).getTime(); const x = planToday({ a: a0, d, cfg: c2, now: t }); c2 = { ...c2, invested: c2.invested + x.today, lastBuy: x.today > 0 ? dayStart(t) : c2.lastBuy }; sp += x.today; }
  check('4b Nachlauf: nie über Budget, auch bei weiterem Eintragen', Math.abs(sp - 4000) < 1 && c2.invested <= 10000.01, `investiert ${sp.toFixed(2)} €, gesamt ${c2.invested.toFixed(2)}`); }
// Zusatz: ganzer Plan, täglich befolgt, endet exakt beim Budget (Kernbudget bis Ende, Reserve im Nachlauf)
{ let c3 = { ...base }, sp = 0, days = 0;
  for (let k = 0; k < 170; k++) { const t = new Date(2026, 10, 28 + k, 12).getTime(); const x = planToday({ a: a0, d, cfg: c3, now: t }); c3 = { ...c3, invested: c3.invested + x.today, lastBuy: x.today > 0 ? dayStart(t) : c3.lastBuy }; sp += x.today; if (x.today > 0) days = k; }
  check('Gesamter Plan täglich befolgt: genau das Budget investiert', Math.abs(c3.invested - 10000) < 1, `${c3.invested.toFixed(2)} € investiert, letzter Kauf an Tag ${days}`); }
// Zusatz: Bullenmarkt-Freigabe verteilt Reserve und bleibt im Budget
console.log(`\n${ok} OK, ${bad} Fehler (inkl. Zusatztests)`);

// ---------- Mindestkauf (5 % des Budgets = 500 €) ----------
{ const mb = { ...base, minBuy: 500 };
  let x = planToday({ a: a0, d, cfg: mb, now });
  check('M1 Erster Tag: unter 500 € kein Kauf, nächster Kauf angekündigt', x.today === 0 && x.nextBuy && x.nextBuy.days >= 5, `fällig ${x.due.toFixed(2)} €, nächster in ${x.nextBuy && x.nextBuy.days} Tagen`);
  const t9 = new Date(2026, 10, 28 + 9, 12).getTime();
  x = planToday({ a: a0, d, cfg: mb, now: t9 });
  check('M2 Nach 10 Tagen ohne Kauf: Kauf ≥ 500 €', x.today >= 500, `${x.today.toFixed(2)} €`);
  // Ganzer Plan mit Mindestkauf, täglich befolgt
  let c = { ...mb }, buys = [];
  for (let k = 0; k < 175; k++) { const t = new Date(2026, 10, 28 + k, 12).getTime(); const y = planToday({ a: a0, d, cfg: c, now: t }); if (y.today > 0) { buys.push({ k, amt: y.today, last: y.dayTarget >= y.progress.coreLeft - 0.01 }); c = { ...c, invested: c.invested + y.today, lastBuy: dayStart(t) }; } }
  const small = buys.filter((b, i) => b.amt < 499.99 && i < buys.length - 1);
  check('M3 Ganzer Plan: genau das Budget investiert', Math.abs(c.invested - 10000) < 1, `${c.invested.toFixed(2)} € in ${buys.length} Käufen`);
  check('M4 Alle Käufe ≥ 500 € (außer dem allerletzten Restkauf)', small.length === 0, small.map(b => b.amt.toFixed(0)).join(', ') || `kleinster ${Math.min(...buys.map(b=>b.amt)).toFixed(0)} €`);
  // Reserve-Rest unter Mindestkauf wird nicht einzeln gekauft
  x = planToday({ a: withPrice(44000), d, cfg: { ...mb, invested: 1240, reserveUsed: 1240 }, now });
  check('M5 Reserve-Rest 10 € unter Mindestkauf: kein Einzelkauf', !x.reserveAction);
  x = planToday({ a: withPrice(44000), d, cfg: mb, now });
  check('M6 Volle Reserve-Tranche (1.250 €) wird gekauft', x.reserveAction && Math.round(x.reserveAction.amount) === 1250);
}
console.log(`\n${ok} OK, ${bad} Fehler (mit Mindestkauf)`);

// ---------------- v1.12: verpasste Tranche, günstige Bewertung, Steuer-Stichtag, Quanten-Vorbehalt ----------------
{
  const today0 = dayStart(Date.now()), lastC = candles[candles.length - 1];
  const real = { budget: 60000, start: D('2026-11-28'), end: D('2027-03-31'), reservePct: 0.25, levels: [45000, 40000], invested: 10000, reserveUsed: 0, todayBought: 0, lastBuy: today0 - 10 * 864e5, minBuy: 3000 };
  const minLow = Math.min(...candles.filter((k) => k.t >= real.start - 864e5).map((k) => k.l));
  const dQ = { ...d, macro: { ...macro, radar: { ...macro.radar, items: [...macro.radar.items, { key: 'nar-crypto', label: 'Angst-Thema: Kryptografie', level: 'alert' }] } } };
  const at = (p) => withPrice(p);
  // Verpasste Tranche: Limit 1 wurde seit Planstart berührt (Tief ${minLow})
  let x = planToday({ a: at(minLow * 1.04 > 45000 ? 46500 : 46500), d, cfg: { ...real, cheapRelease: false }, now: Date.now() });
  check('V1 Limit 45.000 seit Planstart berührt, Kurs 46.500 (≤ +5 %): Tranche nachholen', minLow > 45000 || (x.reserveAction && x.reserveAction.type === 'catchup' && Math.round(x.reserveAction.amount) === 7500), x.reserveAction && x.reserveAction.text);
  x = planToday({ a: at(48000), d, cfg: { ...real, cheapRelease: false }, now: Date.now() });
  check('V2 Kurs 48.000 (> +5 %): keine Nachhol-Tranche', !x.reserveAction);
  x = planToday({ a: at(46500), d: dQ, cfg: { ...real, cheapRelease: false }, now: Date.now() });
  check('V3 Quanten-Alarm: keine Nachhol-Tranche, Faktor höchstens 1', !x.reserveAction && x.m <= 1, `m ${x.m}`);
  x = planToday({ a: at(44000), d: dQ, cfg: { ...real, cheapRelease: false }, now: Date.now() });
  check('V4 Quanten-Alarm, Kurs echt unter Limit: Tranche bleibt erlaubt', x.reserveAction && x.reserveAction.type === 'limit');
  // Günstige Bewertung
  x = planToday({ a: a0, d, cfg: real, now: Date.now() });
  const y = planToday({ a: a0, d: dQ, cfg: real, now: Date.now() });
  check('V5 Freigabe: Reserve 15.000 → 10.000 nur bei ≥ 21 günstigen Tagen; nie bei Quanten-Alarm', (x.progress.cheapRelease === 0 || Math.round(x.progress.reserveBudget) === 10000) && y.progress.cheapRelease === 0, `Freigabe ${Math.round(x.progress.cheapRelease)}`);
  // Steuer-Stichtag (fiktives Datum 10 Tage ab heute, damit der Test zeitunabhängig ist)
  const tcfg = { ...real, cheapRelease: false, taxAhead: 31, taxDate: today0 + 10 * 864e5 };
  x = planToday({ a: a0, d, cfg: tcfg, now: Date.now() });
  check('V6 Stichtag in 10 Tagen: Vorziehen aktiv, Teilbetrag ≥ Mindestkauf und ≤ Fehlbetrag', x.tax && x.tax.amount >= 3000 - 0.01 && x.tax.amount <= x.tax.shortfall + 0.01 && x.today >= x.tax.amount - 0.01, x.tax && `${Math.round(x.tax.amount)} von ${Math.round(x.tax.shortfall)}`);
  x = planToday({ a: a0, d: dQ, cfg: tcfg, now: Date.now() });
  check('V7 Quanten-Alarm: kein Vorziehen', x.tax && x.tax.amount === 0 && x.tax.blocked === 'quantum');
  x = planToday({ a: a0, d, cfg: { ...tcfg, todayBought: 3000, invested: 13000, lastBuy: today0 }, now: Date.now() });
  check('V8 Heute schon gekauft: kein zweiter Vorzieh-Kauf', x.tax && x.tax.amount === 0);
  x = planToday({ a: a0, d, cfg: { ...tcfg, taxDate: today0 - 864e5 }, now: Date.now() });
  check('V9 Stichtag vorbei: normale Rate', !x.tax || x.tax.amount === 0);
  // Ganzer Plan mit Vorziehen: Budget bleibt exakt eingehalten
  let c = { ...tcfg, invested: 0, lastBuy: null, start: today0, end: today0 + 99 * 864e5, taxDate: today0 + 20 * 864e5 };
  let inv = 0;
  for (let k = 0; k < 140; k++) { const t = today0 + k * 864e5 + 12 * 3600e3; const z = planToday({ a: a0, d, cfg: c, now: t }); if (z.today > 0) { inv += z.today; c = { ...c, invested: c.invested + z.today, lastBuy: dayStart(t) }; } }
  check('V10 Ganzer Plan mit Vorziehen: Kernbudget plus ungenutzte Reserve genau einmal investiert', Math.abs(inv - 60000) < 1, `${inv.toFixed(2)} €`);
  console.log(`\n${ok} OK, ${bad} Fehler (mit v1.12)`);
  if (bad) process.exit(1);
}
if (bad) process.exit(1);
