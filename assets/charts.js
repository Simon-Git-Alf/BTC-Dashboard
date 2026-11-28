// Schlanke SVG-Liniendiagramme mit Fadenkreuz-Tooltip (keine externen Bibliotheken).
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

const dateFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('de-DE', { month: 'short', year: '2-digit' });

function niceTicks(min, max, count = 5) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(v);
  return ticks;
}

/**
 * opts: { x: number[] (ms), series: [{name, color, values, width?}], yFormat, ttFormat, refLines: [{y,label}],
 *         bands: [{from,to}], yMin, yMax, endLabels: bool }
 */
export function lineChart(container, opts) {
  container.innerHTML = '';
  const W = container.clientWidth || 600;
  const H = container.clientHeight || 300;
  const m = { t: 10, r: opts.endLabels ? 64 : 12, b: 24, l: 52 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const { x, series } = opts;
  const n = x.length;
  if (!n) return;

  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.values) if (v !== null && v !== undefined) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (opts.yMin !== undefined) lo = opts.yMin;
  if (opts.yMax !== undefined) hi = opts.yMax;
  if (opts.yMin === undefined) { const pad = (hi - lo) * 0.06; lo -= pad; hi += pad; }

  const xs = (i) => m.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const ys = (v) => m.t + ih - ((v - lo) / (hi - lo)) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.label || 'Diagramm' }, container);

  for (const b of opts.bands || []) {
    el('rect', { class: 'band', x: m.l, width: iw, y: ys(b.to), height: Math.max(0, ys(b.from) - ys(b.to)) }, svg);
  }
  const ticks = niceTicks(lo, hi, opts.tickCount || 5);
  for (const t of ticks) {
    el('line', { class: 'gridline', x1: m.l, x2: m.l + iw, y1: ys(t), y2: ys(t) }, svg);
    const tx = el('text', { x: m.l - 6, y: ys(t) + 4, 'text-anchor': 'end' }, svg);
    tx.textContent = opts.yFormat ? opts.yFormat(t) : t;
  }
  el('line', { class: 'baseline', x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih }, svg);
  for (const r of opts.refLines || []) {
    el('line', { class: 'ref', x1: m.l, x2: m.l + iw, y1: ys(r.y), y2: ys(r.y) }, svg);
  }

  // X-Achse: ca. 5 Datums-Ticks
  const xt = Math.min(6, Math.max(2, Math.floor(iw / 110)));
  for (let k = 0; k <= xt; k++) {
    const i = Math.round((k / xt) * (n - 1));
    const t = el('text', { x: xs(i), y: H - 6, 'text-anchor': k === 0 ? 'start' : k === xt ? 'end' : 'middle' }, svg);
    t.textContent = monthFmt.format(new Date(x[i]));
  }

  for (const s of series) {
    let d = '', pen = false;
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`;
      pen = true;
    });
    el('path', { class: 'line', d, style: `stroke:${s.color};stroke-width:${s.width || 2}px` }, svg);
  }

  // Direkte Endbeschriftung (bei Überlappung nach unten verschieben)
  if (opts.endLabels) {
    const labels = series.map((s) => {
      let i = s.values.length - 1;
      while (i >= 0 && (s.values[i] === null || s.values[i] === undefined)) i--;
      return i >= 0 ? { s, y: ys(s.values[i]) } : null;
    }).filter(Boolean).sort((a, b) => a.y - b.y);
    let prev = -Infinity;
    for (const l of labels) {
      const y = Math.max(l.y, prev + 13);
      prev = y;
      const t = el('text', { class: 'endlabel', x: m.l + iw + 6, y: y + 4 }, svg);
      t.textContent = l.s.short || l.s.name;
    }
  }

  // Hover-Ebene
  const cross = el('line', { class: 'crosshair', y1: m.t, y2: m.t + ih, visibility: 'hidden' }, svg);
  const dots = series.map((s) => el('circle', { class: 'dot', r: 4, style: `fill:${s.color}`, visibility: 'hidden' }, svg));
  const hit = el('rect', { x: m.l, y: 0, width: iw, height: H, fill: 'transparent' }, svg);
  const tip = document.getElementById('tooltip');
  const fmt = opts.ttFormat || opts.yFormat || ((v) => v);

  const move = (clientX, clientY) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / iw) * (n - 1))));
    const cx = xs(i);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    let rows = '';
    series.forEach((s, k) => {
      const v = s.values[i];
      if (v === null || v === undefined) { dots[k].setAttribute('visibility', 'hidden'); return; }
      dots[k].setAttribute('cx', cx); dots[k].setAttribute('cy', ys(v)); dots[k].setAttribute('visibility', 'visible');
      rows += `<div class="tt-row"><span class="tt-key" style="--c:${s.color}">${s.name}</span><span>${fmt(v)}</span></div>`;
    });
    tip.innerHTML = `<div class="tt-date">${dateFmt.format(new Date(x[i]))}</div>${rows}`;
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = clientX + 14;
    if (left + tw > window.innerWidth - 8) left = clientX - tw - 14;
    let top = clientY - th - 12;
    if (top < 8) top = clientY + 16;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${top}px`;
  };
  const leave = () => {
    cross.setAttribute('visibility', 'hidden');
    dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
    tip.hidden = true;
  };
  hit.addEventListener('pointermove', (e) => move(e.clientX, e.clientY));
  hit.addEventListener('pointerdown', (e) => move(e.clientX, e.clientY));
  hit.addEventListener('pointerleave', leave);
}
