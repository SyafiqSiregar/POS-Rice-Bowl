// Shadcn-inspired zero-dependency offline SVG Chart primitives (100% CSP style-src 'self' safe).
// Components: createAreaChart, createBarChart, createDonutChart, createRadialGauge.
// Uses semantic CSS tokens (--chart-1 .. --chart-5, --bg-surface, --border, --text-main, --text-muted).

import { formatCompactRupiah, formatRupiah } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let uidCounter = 0;

export const CHART_TOKEN_VARS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

function svgEl(tag, attrs = {}) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) n.setAttribute(k, String(v));
  }
  return n;
}

function nextId(prefix) {
  uidCounter += 1;
  return `${prefix}_${uidCounter}`;
}

function niceCeil(val, fallback = 500_000) {
  if (val <= 0) return fallback;
  const steps = [20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000];
  for (const s of steps) {
    if (val <= s) return s;
  }
  return Math.ceil(val / 10_000_000) * 10_000_000;
}

// Monotone cubic Hermite spline (Fritsch-Carlson) so smooth area curves never overshoot below baseline.
function buildMonotonePath(pts) {
  const n = pts.length;
  if (!n) return '';
  if (n === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  if (n === 2) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;

  const dx = [];
  const dy = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    dy.push(pts[i + 1][1] - pts[i][1]);
    m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }

  const t = new Array(n).fill(0);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      t[i] = 0;
    } else {
      t[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
    } else {
      const a = t[i] / m[i];
      const b = t[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        t[i] = (3 * m[i] * a) / h;
        t[i + 1] = (3 * m[i] * b) / h;
      }
    }
  }

  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const cp1x = pts[i][0] + seg;
    const cp1y = pts[i][1] + t[i] * seg;
    const cp2x = pts[i + 1][0] - seg;
    const cp2y = pts[i + 1][1] - t[i + 1] * seg;
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

// Top-only rounded bar path (shadcn BarChart radius={[7, 7, 0, 0]}).
function buildTopRoundedBarPath(x, y, w, h, r = 7) {
  const rad = Math.min(r, w / 2, h);
  const right = x + w;
  const bottom = y + h;
  return [
    `M${x.toFixed(1)},${bottom.toFixed(1)}`,
    `L${x.toFixed(1)},${(y + rad).toFixed(1)}`,
    `Q${x.toFixed(1)},${y.toFixed(1)} ${(x + rad).toFixed(1)},${y.toFixed(1)}`,
    `L${(right - rad).toFixed(1)},${y.toFixed(1)}`,
    `Q${right.toFixed(1)},${y.toFixed(1)} ${right.toFixed(1)},${(y + rad).toFixed(1)}`,
    `L${right.toFixed(1)},${bottom.toFixed(1)}`,
    'Z',
  ].join(' ');
}

// Reusable SVG floating ChartTooltip card (shadcn aesthetic, zero inline style attributes).
function createSvgTooltip(svg, defs, { width = 176, rowsCount = 2 } = {}) {
  const filterId = nextId('sc_tip_shadow');
  const filter = svgEl('filter', { id: filterId, x: '-20%', y: '-20%', width: '140%', height: '150%' });
  filter.appendChild(svgEl('feDropShadow', { dx: '0', dy: '4', stdDeviation: '4', 'flood-color': '#1C1410', 'flood-opacity': '0.14' }));
  defs.appendChild(filter);

  const rowH = 18;
  const headerH = 26;
  const padB = 8;
  const height = headerH + rowsCount * rowH + padB;

  const g = svgEl('g', { class: 'sc-tooltip', opacity: '0', 'pointer-events': 'none' });
  const bg = svgEl('rect', {
    x: '0',
    y: '0',
    width,
    height,
    rx: '8',
    class: 'sc-tooltip-bg',
    filter: `url(#${filterId})`,
  });
  const titleEl = svgEl('text', { x: '11', y: '17', class: 'sc-tooltip-title' });
  const sep = svgEl('line', { x1: '0', x2: width, y1: headerH - 2, y2: headerH - 2, class: 'sc-tooltip-sep' });
  g.append(bg, titleEl, sep);

  const rowNodes = [];
  for (let i = 0; i < rowsCount; i++) {
    const ry = headerH + 12 + i * rowH;
    const dot = svgEl('rect', { x: '11', y: ry - 7, width: '8', height: '8', rx: '2', class: 'sc-tooltip-swatch' });
    const lbl = svgEl('text', { x: '24', y: ry, class: 'sc-tooltip-label' });
    const val = svgEl('text', { x: width - 11, y: ry, 'text-anchor': 'end', class: 'sc-tooltip-val' });
    g.append(dot, lbl, val);
    rowNodes.push({ dot, lbl, val });
  }

  svg.appendChild(g);

  return {
    width,
    height,
    show(x, y, title, rows, bounds) {
      const clampedX = Math.max(bounds.minX, Math.min(bounds.maxX - width, x));
      const clampedY = Math.max(bounds.minY, Math.min(bounds.maxY - height, y));
      g.setAttribute('transform', `translate(${clampedX.toFixed(1)}, ${clampedY.toFixed(1)})`);
      titleEl.textContent = title;
      rows.forEach((r, idx) => {
        if (!rowNodes[idx]) return;
        rowNodes[idx].dot.setAttribute('fill', r.color);
        rowNodes[idx].lbl.textContent = r.label;
        rowNodes[idx].val.textContent = r.value;
      });
      g.setAttribute('opacity', '1');
    },
    hide() {
      g.setAttribute('opacity', '0');
    },
  };
}

// 1. Shadcn Interactive Smooth AreaChart (multi-series with vertical gradient + crosshair tooltip)
export function createAreaChart({
  data = [],
  series = [], // [{ key, label, color }]
  xLabel = (d) => d.label,
  xTickStep = 1,
  ariaLabel = 'Grafik tren area',
  emptyMax = 500_000,
  height = 238,
} = {}) {
  const w = 660;
  const h = Math.max(180, Number(height) || 238);
  const padL = 52;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const baselineY = padT + chartH;

  const maxRaw = Math.max(
    0,
    ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))
  );
  const yMax = niceCeil(maxRaw, emptyMax);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'sc-chart-svg sc-area-svg',
    role: 'img',
    'aria-label': ariaLabel,
  });
  const defs = svgEl('defs');
  svg.appendChild(defs);

  // Horizontal dashed gridlines & Y ticks
  for (let i = 0; i <= 4; i++) {
    const ratio = i / 4;
    const y = padT + chartH * (1 - ratio);
    const val = Math.round(yMax * ratio);

    svg.appendChild(
      svgEl('line', {
        x1: padL,
        x2: w - padR,
        y1: y,
        y2: y,
        class: i === 0 ? 'sc-grid-base' : 'sc-grid-line',
      })
    );

    const tick = svgEl('text', { x: padL - 10, y: y + 4, 'text-anchor': 'end', class: 'sc-axis-tick' });
    tick.textContent = formatCompactRupiah(val);
    svg.appendChild(tick);
  }

  const count = data.length;
  const xFor = (idx) => (count <= 1 ? padL + chartW / 2 : padL + (chartW * idx) / (count - 1));
  const yFor = (val) => padT + chartH - (Math.min(yMax, Math.max(0, val)) / yMax) * chartH;

  // X-axis labels
  data.forEach((d, idx) => {
    if (xTickStep > 1 && idx % xTickStep !== 0 && idx !== count - 1) return;
    const tick = svgEl('text', { x: xFor(idx), y: h - 8, 'text-anchor': 'middle', class: 'sc-axis-tick' });
    tick.textContent = xLabel(d);
    svg.appendChild(tick);
  });

  // Series gradients + monotone area & stroke
  const seriesCoords = series.map((s) => {
    const gradId = nextId('sc_area_grad');
    const lg = svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
    lg.appendChild(svgEl('stop', { offset: '5%', 'stop-color': s.color, 'stop-opacity': '0.28' }));
    lg.appendChild(svgEl('stop', { offset: '95%', 'stop-color': s.color, 'stop-opacity': '0.01' }));
    defs.appendChild(lg);

    const pts = data.map((d, i) => [xFor(i), yFor(Number(d[s.key]) || 0)]);
    if (maxRaw > 0 && pts.length > 0) {
      const lineD = buildMonotonePath(pts);
      const areaD = `${lineD} L${pts[pts.length - 1][0].toFixed(1)},${baselineY.toFixed(1)} L${pts[0][0].toFixed(1)},${baselineY.toFixed(1)} Z`;
      svg.appendChild(svgEl('path', { d: areaD, fill: `url(#${gradId})`, class: 'sc-area-fill' }));
      svg.appendChild(
        svgEl('path', {
          d: lineD,
          fill: 'none',
          stroke: s.color,
          'stroke-width': '2.4',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          class: 'sc-area-line',
        })
      );
    }
    return { ...s, pts };
  });

  // Interactive hover crosshair + active glowing dots
  const cursorLine = svgEl('line', {
    x1: padL,
    x2: padL,
    y1: padT,
    y2: baselineY,
    class: 'sc-crosshair',
    opacity: '0',
    'pointer-events': 'none',
  });
  svg.appendChild(cursorLine);

  const activeDots = seriesCoords.map((s) => {
    const g = svgEl('g', { opacity: '0', 'pointer-events': 'none' });
    const halo = svgEl('circle', { r: '8', fill: s.color, 'fill-opacity': '0.2' });
    const dot = svgEl('circle', { r: '4.5', fill: s.color, class: 'sc-active-dot' });
    g.append(halo, dot);
    svg.appendChild(g);
    return g;
  });

  // Hit zones per datum for snappy desktop hover & mobile tap
  const tooltip = createSvgTooltip(svg, defs, { width: 174, rowsCount: series.length });
  const slotW = count > 1 ? chartW / (count - 1) : chartW;
  const hitLayer = svgEl('g', { class: 'sc-hit-layer' });

  function focusIndex(idx) {
    const d = data[idx];
    if (!d) return;
    const cx = xFor(idx);
    cursorLine.setAttribute('x1', cx.toFixed(1));
    cursorLine.setAttribute('x2', cx.toFixed(1));
    cursorLine.setAttribute('opacity', '1');

    let highestY = baselineY;
    const rows = seriesCoords.map((s, si) => {
      const val = Number(d[s.key]) || 0;
      const py = yFor(val);
      if (py < highestY) highestY = py;
      activeDots[si].setAttribute('transform', `translate(${cx.toFixed(1)}, ${py.toFixed(1)})`);
      activeDots[si].setAttribute('opacity', maxRaw > 0 || val > 0 ? '1' : '0.45');
      return { color: s.color, label: s.label, value: formatRupiah(val) };
    });

    const preferRight = cx + 14 + tooltip.width <= w - padR;
    const tipX = preferRight ? cx + 14 : cx - 14 - tooltip.width;
    const tipY = Math.max(padT, highestY - tooltip.height / 2);
    tooltip.show(tipX, tipY, xLabel(d), rows, { minX: padL + 4, maxX: w - padR, minY: padT, maxY: baselineY - 4 });
  }

  function clearFocus() {
    cursorLine.setAttribute('opacity', '0');
    activeDots.forEach((g) => g.setAttribute('opacity', '0'));
    tooltip.hide();
  }

  data.forEach((_, idx) => {
    const cx = xFor(idx);
    const rx = idx === 0 ? padL : cx - slotW / 2;
    const rw = idx === 0 || idx === count - 1 ? slotW / 2 + 8 : slotW;
    const hit = svgEl('rect', {
      x: Math.max(padL, rx).toFixed(1),
      y: padT,
      width: Math.max(12, rw).toFixed(1),
      height: chartH,
      fill: 'transparent',
      class: 'sc-hit-rect',
    });
    hit.addEventListener('pointerenter', () => focusIndex(idx));
    hit.addEventListener('click', () => focusIndex(idx));
    hitLayer.appendChild(hit);
  });

  svg.addEventListener('pointerleave', clearFocus);
  // Insert hitLayer below tooltip so tooltip never flickers on hover
  svg.insertBefore(hitLayer, svg.querySelector('.sc-tooltip'));

  return svg;
}

// 2. Shadcn Interactive BarChart (rounded top bars, gradient fill, column cursor, floating tooltip)
export function createBarChart({
  data = [], // [{ label, fullLabel, value }]
  seriesLabel = 'Omzet',
  color = 'var(--chart-1)',
  ariaLabel = 'Grafik batang omzet harian',
} = {}) {
  const w = 660;
  const h = 236;
  const padL = 52;
  const padR = 16;
  const padT = 22;
  const padB = 34;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const baselineY = padT + chartH;

  const maxRaw = Math.max(0, ...data.map((d) => Number(d.value) || 0));
  const yMax = niceCeil(maxRaw, 100_000);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'sc-chart-svg sc-bar-svg',
    role: 'img',
    'aria-label': ariaLabel,
  });
  const defs = svgEl('defs');
  const gradId = nextId('sc_bar_grad');
  const lg = svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
  lg.appendChild(svgEl('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '1' }));
  lg.appendChild(svgEl('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.78' }));
  defs.appendChild(lg);
  svg.appendChild(defs);

  // Horizontal dashed gridlines + Y-axis labels
  for (let i = 0; i <= 4; i++) {
    const ratio = i / 4;
    const y = padT + chartH * (1 - ratio);
    const val = Math.round(yMax * ratio);

    svg.appendChild(
      svgEl('line', {
        x1: padL,
        x2: w - padR,
        y1: y,
        y2: y,
        class: i === 0 ? 'sc-grid-base' : 'sc-grid-line',
      })
    );

    const tick = svgEl('text', { x: padL - 10, y: y + 4, 'text-anchor': 'end', class: 'sc-axis-tick' });
    tick.textContent = formatCompactRupiah(val);
    svg.appendChild(tick);
  }

  const slot = chartW / Math.max(1, data.length);
  const barW = Math.min(44, Math.max(16, slot * 0.54));

  const cursorCol = svgEl('rect', {
    x: padL,
    y: padT,
    width: slot,
    height: chartH,
    rx: '6',
    class: 'sc-bar-cursor',
    opacity: '0',
    'pointer-events': 'none',
  });
  svg.appendChild(cursorCol);

  const barEls = [];
  const hitLayer = svgEl('g', { class: 'sc-hit-layer' });

  data.forEach((d, idx) => {
    const val = Math.max(0, Number(d.value) || 0);
    const barH = val > 0 ? Math.max(6, Math.round((val / yMax) * chartH)) : 0;
    const cx = padL + slot * idx + slot / 2;
    const x = cx - barW / 2;
    const y = baselineY - barH;

    if (barH > 0) {
      const bar = svgEl('path', {
        d: buildTopRoundedBarPath(x, y, barW, barH, 7),
        fill: `url(#${gradId})`,
        class: 'sc-bar-path',
      });
      svg.appendChild(bar);
      barEls.push({ bar, idx });

      // Crisp top value label when <= 10 bars
      if (data.length <= 10) {
        const valLbl = svgEl('text', { x: cx, y: y - 6, 'text-anchor': 'middle', class: 'sc-bar-val' });
        valLbl.textContent = formatCompactRupiah(val);
        svg.appendChild(valLbl);
      }
    }

    const dayLbl = svgEl('text', { x: cx, y: h - 10, 'text-anchor': 'middle', class: 'sc-axis-tick' });
    dayLbl.textContent = d.label;
    svg.appendChild(dayLbl);

    const hit = svgEl('rect', {
      x: (padL + slot * idx).toFixed(1),
      y: padT,
      width: slot.toFixed(1),
      height: chartH,
      fill: 'transparent',
      class: 'sc-hit-rect',
    });
    hit.addEventListener('pointerenter', () => focusBar(idx));
    hit.addEventListener('click', () => focusBar(idx));
    hitLayer.appendChild(hit);
  });

  svg.appendChild(hitLayer);
  const tooltip = createSvgTooltip(svg, defs, { width: 172, rowsCount: 1 });

  function focusBar(idx) {
    const d = data[idx];
    if (!d) return;
    const colX = padL + slot * idx;
    const cx = colX + slot / 2;
    const val = Math.max(0, Number(d.value) || 0);
    const barY = baselineY - (val > 0 ? Math.max(6, Math.round((val / yMax) * chartH)) : 0);

    cursorCol.setAttribute('x', (colX + 2).toFixed(1));
    cursorCol.setAttribute('width', Math.max(8, slot - 4).toFixed(1));
    cursorCol.setAttribute('opacity', '1');

    barEls.forEach((b) => b.bar.classList.toggle('is-dim', b.idx !== idx));

    const preferRight = cx + barW / 2 + 10 + tooltip.width <= w - padR;
    const tipX = preferRight ? cx + barW / 2 + 10 : cx - barW / 2 - 10 - tooltip.width;
    const tipY = Math.max(padT, barY - 12);
    tooltip.show(
      tipX,
      tipY,
      d.fullLabel || d.label,
      [{ color, label: seriesLabel, value: formatRupiah(val) }],
      { minX: padL + 4, maxX: w - padR, minY: padT, maxY: baselineY - 4 }
    );
  }

  function clearFocus() {
    cursorCol.setAttribute('opacity', '0');
    barEls.forEach((b) => b.bar.classList.remove('is-dim'));
    tooltip.hide();
  }

  svg.addEventListener('pointerleave', clearFocus);
  return svg;
}

// 3. Shadcn Interactive Donut Chart (hover/tap slice pop + live center metric update)
export function createDonutChart({
  items = [], // [{ name, revenue, pct }]
  centerTitle = 'TOTAL',
  totalAmount = 0,
  size = 188,
  onHoverChange = null,
} = {}) {
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.34;
  const strokeW = Math.round(size * 0.13);
  const activeStrokeW = strokeW + 5;
  const circ = 2 * Math.PI * r;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    class: 'sc-donut-svg',
    role: 'img',
    'aria-label': `${centerTitle}: ${formatRupiah(totalAmount)}`,
  });

  svg.appendChild(
    svgEl('circle', {
      cx,
      cy,
      r,
      fill: 'none',
      'stroke-width': strokeW,
      class: 'sc-donut-track',
    })
  );

  const total = items.reduce((s, it) => s + (Number(it.revenue) || 0), 0);
  const sliceNodes = [];

  const subText = svgEl('text', { x: cx, y: cy - 8, 'text-anchor': 'middle', class: 'sc-donut-sub' });
  const valText = svgEl('text', { x: cx, y: cy + 12, 'text-anchor': 'middle', class: 'sc-donut-val' });
  const pctText = svgEl('text', { x: cx, y: cy + 27, 'text-anchor': 'middle', class: 'sc-donut-pct' });

  function formatCenterAmt(amt) {
    return amt >= 1_000_000 ? `Rp ${formatCompactRupiah(amt)}` : formatRupiah(amt);
  }

  function setCenterDefault() {
    subText.textContent = centerTitle;
    valText.textContent = formatCenterAmt(totalAmount);
    pctText.textContent = total > 0 ? '100%' : '';
  }

  function highlightSlice(activeIdx) {
    sliceNodes.forEach((s) => {
      const isAct = activeIdx !== null && s.idx === activeIdx;
      const isDim = activeIdx !== null && s.idx !== activeIdx;
      s.el.setAttribute('stroke-width', String(isAct ? activeStrokeW : strokeW));
      s.el.setAttribute('opacity', isDim ? '0.45' : '1');
    });

    if (activeIdx === null || !items[activeIdx]) {
      setCenterDefault();
      if (onHoverChange) onHoverChange(null);
      return;
    }

    const it = items[activeIdx];
    const shortName = it.name.length > 14 ? `${it.name.slice(0, 13)}…` : it.name;
    subText.textContent = shortName.toUpperCase();
    valText.textContent = formatCenterAmt(it.revenue);
    pctText.textContent = `${it.pct}% porsi`;
    if (onHoverChange) onHoverChange(activeIdx);
  }

  if (total > 0) {
    let offset = 0;
    const gap = items.filter((it) => it.revenue > 0).length > 1 ? 2.5 : 0;
    items.forEach((it, idx) => {
      const rev = Number(it.revenue) || 0;
      if (rev <= 0) return;
      const segLen = Math.max(2, (rev / total) * circ - gap);
      const seg = svgEl('circle', {
        cx,
        cy,
        r,
        fill: 'none',
        stroke: CHART_TOKEN_VARS[idx % CHART_TOKEN_VARS.length],
        'stroke-width': strokeW,
        'stroke-dasharray': `${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}`,
        'stroke-dashoffset': (-offset).toFixed(2),
        transform: `rotate(-90 ${cx} ${cy})`,
        class: 'sc-donut-slice',
      });
      seg.addEventListener('pointerenter', () => highlightSlice(idx));
      seg.addEventListener('click', () => highlightSlice(idx));
      svg.appendChild(seg);
      sliceNodes.push({ idx, el: seg });
      offset += (rev / total) * circ;
    });
  }

  setCenterDefault();
  svg.append(subText, valText, pctText);
  svg.addEventListener('pointerleave', () => highlightSlice(null));

  return { svg, highlightSlice };
}

// 4. Shadcn RadialBar Gauge (thick rounded-cap ring + inner guide + tabular center figure)
export function createRadialGauge({ pct = 100, label = 'SIAP JUAL', size = 148 } = {}) {
  const cx = size / 2;
  const cy = size / 2;
  const r = 52;
  const strokeW = 14;
  const circ = 2 * Math.PI * r;
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  const dash = (safePct / 100) * circ;
  const toneVar = safePct >= 80 ? 'var(--chart-2)' : safePct >= 50 ? 'var(--chart-4)' : 'var(--chart-1)';

  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    class: 'sc-radial-svg',
    role: 'img',
    'aria-label': `${label} ${safePct}%`,
  });

  // Subtle inner polar ring (shadcn RadialBarChart polar grid touch)
  svg.appendChild(svgEl('circle', { cx, cy, r: r - 12, fill: 'none', 'stroke-width': '1', class: 'sc-radial-inner' }));

  svg.appendChild(svgEl('circle', { cx, cy, r, fill: 'none', 'stroke-width': strokeW, class: 'sc-donut-track' }));

  if (safePct > 0) {
    svg.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r,
        fill: 'none',
        stroke: toneVar,
        'stroke-width': strokeW,
        'stroke-linecap': 'round',
        'stroke-dasharray': `${dash.toFixed(2)} ${(circ - dash).toFixed(2)}`,
        transform: `rotate(-90 ${cx} ${cy})`,
        class: 'sc-radial-arc',
      })
    );
  }

  const num = svgEl('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', class: 'sc-radial-val' });
  num.textContent = `${safePct}%`;
  const sub = svgEl('text', { x: cx, y: cy + 23, 'text-anchor': 'middle', class: 'sc-donut-sub' });
  sub.textContent = label;

  svg.append(num, sub);
  return svg;
}
