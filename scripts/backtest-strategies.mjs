// Historischer Test der Kaufplan-Logik (4-Monats-Zeiträume, Start alle 14 Tage).
// Aufruf: node scripts/backtest-strategies.mjs
import { readFileSync } from 'node:fs';
import { planBacktest } from '../assets/advisor.js';

const mk = JSON.parse(readFileSync(new URL('../data/market.json', import.meta.url)));
const candles = mk.candles.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
const r = planBacktest(candles);
const row = (x) => `${x.name.padEnd(30)} Median ${x.median.toFixed(1)} %  schlechteste 10 % ${x.p90.toFixed(1)} %  schlimmster ${x.worst.toFixed(1)} %${x.beat === null ? '' : `  besser als Sparplan ${(x.beat * 100).toFixed(0)} %`}`;
console.log(`${r.n} Zeiträume seit ${new Date(r.from).toISOString().slice(0, 10)} (Ø-Preis über dem Tiefstkurs)`);
r.all.forEach((x) => console.log(row(x)));
if (r.bear) { console.log(`Nur Starts im Bärenmarkt (${r.nBear}):`); r.bear.forEach((x) => console.log(row(x))); }
