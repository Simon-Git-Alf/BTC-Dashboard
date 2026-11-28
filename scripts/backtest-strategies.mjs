// Historischer Vergleich von Kaufstrategien (180-Tage-Fenster, Start alle 30 Tage). Aufruf: node scripts/backtest-strategies.mjs
import { readFileSync } from 'node:fs';
import { sma, ema } from '../assets/indicators.js';
import { factorGroups, combine, targetFromScore } from '../assets/advisor.js';
import { regimeAt } from '../assets/forecast.js';
const mk = JSON.parse(readFileSync(new URL('../data/market.json', import.meta.url)));
const candles = mk.candles.map(([t,o,h,l,c,v])=>({t,o,h,l,c,v}));
const C = candles.map(c=>c.c), L = candles.map(c=>c.l), n = C.length;
const s200 = sma(C,200), e21 = ema(C,21);
const wk=[], wIdx=new Array(n); for (let i=0;i<n;i++){const dt=new Date(candles[i].t),ws=Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth(),dt.getUTCDate()-((dt.getUTCDay()+6)%7)); if(!wk.length||wk[wk.length-1].t!==ws) wk.push({t:ws,c:C[i]}); else wk[wk.length-1].c=C[i]; wIdx[i]=wk.length-2;}
const w200 = sma(wk.map(x=>x.c),200);
const rsi=new Array(n).fill(null);{let g=0,l=0;for(let i=1;i<n;i++){const d=C[i]-C[i-1];if(i<=14){g+=Math.max(d,0);l+=Math.max(-d,0);if(i===14){g/=14;l/=14;rsi[i]=100-100/(1+g/(l||1e-9));}}else{g=(g*13+Math.max(d,0))/14;l=(l*13+Math.max(-d,0))/14;rsi[i]=100-100/(1+g/(l||1e-9));}}}
const fngMap = new Map(mk.fng.map(f=>[new Date(f.t).toISOString().slice(0,10), f.v]));
const G = (i) => { const wi=wIdx[i]; const inp={mayer:s200[i]?C[i]/s200[i]:null,w200ratio:wi>=0&&w200[wi]?C[i]/w200[wi]:null,fng:fngMap.get(new Date(candles[i].t).toISOString().slice(0,10))??null,funding:null,rsiD:rsi[i],dist200:s200[i]?(C[i]/s200[i]-1)*100:null,slope200:s200[i-30]?(s200[i]/s200[i-30]-1)*100:null,distEma21:e21[i]?(C[i]/e21[i]-1)*100:null,slopeEma21:e21[i-5]?(e21[i]/e21[i-5]-1)*100:null};
  let cnt=0; const raw=regimeAt(C,s200,i); for(let j=Math.max(31,i-14);j<=i;j++) if(regimeAt(C,s200,j)===raw) cnt++;
  const gr=factorGroups(inp); return { gr, S: combine(gr, cnt>=10?raw:'neutral').score }; };
const W=180, first = s200.findIndex(x=>x!==null)+31;
const strategies = {
  'Sparplan wöchentlich': (s) => { let b=0; for (let w=0; w<25; w++) b += (1/25)/C[s+w*7]; return b; },
  'Zielquote (bisher)': (s) => { let b=0,sp=0; for(let d=0;d<W;d++){const i=s+d; let x=Math.max(0,targetFromScore(G(i).S)-sp); if((C[i]/C[i-1]-1)<=-0.08) x=Math.min(x,0.05); if(x>0){b+=x/C[i];sp+=x;}} return b+(1-sp)/C[s+W-1]; },
  'Adaptiver Sparplan (Gesamtscore)': (s) => adapt(s, (g)=>g.S),
  'Adaptiver Sparplan (nur Bewertung+Stimmung)': (s) => adapt(s, (g)=>avg([g.gr.val.f,g.gr.sent.f])),
  'Adaptiver Sparplan (Bewertung, Trend bremst)': (s) => adapt(s, (g)=>avg([g.gr.val.f,g.gr.sent.f]) + 0.5*Math.min(0,g.gr.trend.f)),
  'Sparplan + Limits (50/50)': (s) => { let b=0; for (let w=0; w<25; w++) b += (0.5/25)/C[s+w*7];
     const lv=[0.9,0.8,0.7].map(f=>C[s]*f), sh=[0.5/3,0.5/3,0.5/3]; const mn=Math.min(...L.slice(s,s+W)); lv.forEach((l,k)=>{ b+= sh[k]/(mn<=l?l:C[s+W-1]); }); return b; },
  'Adaptiv (Bewertung, Trend bremst) + Limits': (s) => { let b=adapt(s,(g)=>avg([g.gr.val.f,g.gr.sent.f]) + 0.5*Math.min(0,g.gr.trend.f), 0.6);
     const lv=[0.9,0.8,0.7].map(f=>C[s]*f); const mn=Math.min(...L.slice(s,s+W)); lv.forEach(l=>{ b+= (0.4/3)/(mn<=l?l:C[s+W-1]); }); return b; },
};
function avg(a){const v=a.filter(x=>x!==null&&x!==undefined);return v.length?v.reduce((x,y)=>x+y,0)/v.length:0;}
// Wöchentlicher Basisbetrag; Multiplikator 0..2.5 je nach Signal; Budget (scale) wird nie überschritten, Rest am Ende
function adapt(s, sig, scale=1){ let b=0,sp=0; for(let w=0;w<25;w++){const i=s+w*7; const m=Math.max(0,Math.min(2.5,1+1.5*sig(G(i)))); let x=Math.min(scale-sp,(scale/25)*m); if(x>0){b+=x/C[i];sp+=x;}} if(sp<scale) b+=(scale-sp)/C[s+W-1]; return b; }
const res = {};
for (const [name, fn] of Object.entries(strategies)) res[name] = [];
const lumps = [];
for (let s=first; s+W<n; s+=30) { const mn=Math.min(...C.slice(s,s+W)); for (const [name, fn] of Object.entries(strategies)) { const cost=1/fn(s); res[name].push({ over:(cost/mn-1)*100, vsLump:(cost/C[s]-1)*100 }); } lumps.push((C[s]/mn-1)*100); }
const q=(a,p)=>{const x=[...a].sort((u,v)=>u-v);return x[Math.floor((x.length-1)*p)];};
const dcaOver = res['Sparplan wöchentlich'].map(r=>r.over);
console.log(`Läufe: ${lumps.length}. Komplettkauf: über Tief Median ${q(lumps,.5).toFixed(1)} %, 90%-Quantil ${q(lumps,.9).toFixed(1)} %, schlimmster ${Math.max(...lumps).toFixed(1)} %`);
for (const [name, arr] of Object.entries(res)) { const o=arr.map(r=>r.over); const beat=arr.filter((r,k)=>r.over<dcaOver[k]).length/arr.length;
  console.log(`${name.padEnd(46)} über Tief: Median ${q(o,.5).toFixed(1)} %, 90%-Q ${q(o,.9).toFixed(1)} %, schlimmster ${Math.max(...o).toFixed(1)} % | besser als Sparplan in ${(beat*100).toFixed(0)} %`); }
// Tempo-Sparplan: Rest gleichmäßig auf verbleibende Wochen, Signal kippt den Wochenbetrag moderat (Faktor lo..hi)
function pace(s, sig, k, lo, hi){ let b=0,sp=0; for(let w=0;w<25;w++){const i=s+w*7; const left=25-w; const m=Math.max(lo,Math.min(hi,1+k*sig(G(i)))); let x=Math.min(1-sp,((1-sp)/left)*m); if(w===24) x=1-sp; if(x>0){b+=x/C[i];sp+=x;}} return b; }
const vs = {
  'Tempo-Sparplan, Bewertung+Stimmung, mild (0,5 bis 1,5)': (s)=>pace(s,(g)=>avg([g.gr.val.f,g.gr.sent.f]),0.5,0.5,1.5),
  'Tempo-Sparplan, Bewertung+Stimmung, stark (0,25 bis 2)': (s)=>pace(s,(g)=>avg([g.gr.val.f,g.gr.sent.f]),1,0.25,2),
  'Tempo-Sparplan, Gesamtscore, mild': (s)=>pace(s,(g)=>g.S,0.5,0.5,1.5),
  'Tempo-Sparplan, Bewertung, Trend bremst, mild': (s)=>pace(s,(g)=>avg([g.gr.val.f,g.gr.sent.f]) + 0.5*Math.min(0,g.gr.trend.f),0.5,0.5,1.5),
};
console.log('--- Tempo-Varianten');
for (const [name, fn] of Object.entries(vs)) { const o=[]; let beat=0, k=0; for (let s=first; s+W<n; s+=30) { const mn=Math.min(...C.slice(s,s+W)); const ov=(1/fn(s)/mn-1)*100; o.push(ov); if (ov < dcaOver[k]) beat++; k++; }
  console.log(`${name.padEnd(56)} über Tief: Median ${q(o,.5).toFixed(1)} %, 90%-Q ${q(o,.9).toFixed(1)} %, schlimmster ${Math.max(...o).toFixed(1)} % | besser als Sparplan in ${(beat/o.length*100).toFixed(0)} %`); }
