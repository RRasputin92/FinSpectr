/* ==========================================================================
   ФинСпектр · графика, форматирование, экспорт (SVG-чарты, DOCX, CSV, XML)
   ========================================================================== */
(function (root) {
  'use strict';
  const E = root.FinEngine;

  /* ------------------------------------------------------------- палитра */
  const PAL_KEYS = ['cyan', 'blue', 'green', 'lime', 'amber', 'red', 'magenta', 'violet', 'teal', 'text', 'text-2', 'muted', 'dim', 'line', 'line-2', 'surface', 'surface-3', 'ink-860', 'ink-820', 'brand-orange', 'brand-red'];
  let PAL = {};
  function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    PAL = {};
    PAL_KEYS.forEach(k => { PAL[k] = (cs.getPropertyValue('--' + k) || '').trim() || '#888'; });
    PAL.series = [PAL.cyan, PAL.green, PAL.amber, PAL.magenta, PAL.blue, PAL.violet, PAL.lime, PAL.red];
    return PAL;
  }
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* Светлая палитра «бумаги»: графики отчёта всегда стоят на кремовом листе,
     поэтому они не зависят от темы интерфейса (в тёмной теме подписи не читались). */
  // Палитра аналитических графиков из brandbook: navy, paper, red и orange.
  // Дополнительные оттенки — только для статусов и нескольких серий, чтобы
  // графики оставались различимыми и не конкурировали с акцентным оранжевым.
  const PAL_LIGHT = {
    cyan: '#F77F00', blue: '#003049', green: '#1F7651', lime: '#54701D', amber: '#9B5600',
    red: '#C2212A', magenta: '#A94542', violet: '#456D82', teal: '#147676',
    text: '#003049', 'text-2': '#234B61', muted: '#405E6D', dim: '#526B79',
    line: 'rgba(0, 48, 73, .12)', 'line-2': 'rgba(0, 48, 73, .24)', surface: '#FFFFFF', 'surface-2': '#FAFAFF', 'surface-3': '#E7ECEF', 'brand-orange': '#F77F00', 'brand-red': '#D62828'
  };
  PAL_LIGHT.series = [PAL_LIGHT.cyan, PAL_LIGHT.green, PAL_LIGHT.amber, PAL_LIGHT.magenta, PAL_LIGHT.blue, PAL_LIGHT.violet, PAL_LIGHT.lime, PAL_LIGHT.red];
  function withPalette(pal, fn) { const prev = PAL; PAL = pal; try { return fn(); } finally { PAL = prev; } }

  /* --------------------------------------------------------- подсказки */
  const TIPS = [];
  function tip(obj) { TIPS.push(obj); return TIPS.length - 1; }
  function tipAttr(obj) { return ' data-tip="' + tip(obj) + '"'; }

  /* ------------------------------------------------------ форматирование */
  function fmt(v, dec) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return E.fmtNum(v, dec === undefined ? 2 : dec);
  }
  function compact(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',') + 'M';
    if (a >= 1e4) return Math.round(v / 1e3) + 'k';
    if (a >= 1e3) return (v / 1e3).toFixed(1).replace('.', ',') + 'k';
    if (a >= 100) return Math.round(v).toString();
    if (a >= 10) return v.toFixed(0);
    return v.toFixed(a < 1 ? 2 : 1).replace('.', ',');
  }
  function unitName(u, units) {
    if (u === 'thous' || u === 'rub') return units === 'million' ? 'млн ₽' : 'тыс. ₽';
    return E.unitLabel(u);
  }
  function toUnits(v, u, units) {
    if (v === null) return null;
    return (units === 'million' && (u === 'thous' || u === 'rub')) ? v / 1000 : v;
  }

  /* ------------------------------------------------------------- SVG-хелперы */
  function svg(w, h, inner, cls) {
    return '<svg class="chart ' + (cls || '') + '" viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '" ' +
      'preserveAspectRatio="xMidYMid meet" role="img" style="max-height:' + h + 'px;font-family:ui-monospace,Menlo,Consolas,monospace">' + inner + '</svg>';
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return step * p;
  }
  function patternDefs(id) {
    let d = '<defs>';
    for (let i = 0; i < 8; i++) {
      d += '<pattern id="pat' + id + '_' + i + '" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(' + (i * 22 + 20) + ')">' +
        '<rect width="6" height="6" fill="' + PAL.series[i] + '"/>' +
        (i % 3 === 1 ? '<circle cx="3" cy="3" r="1.1" fill="rgba(0,0,0,.32)"/>' : i % 3 === 2 ? '<rect width="2.4" height="6" fill="rgba(255,255,255,.28)"/>' : '<rect width="6" height="1.6" fill="rgba(0,0,0,.22)"/>') +
        '</pattern>';
    }
    return d + '</defs>';
  }

  /* --------------------------------------------------------- столбчатая */
  function barChart(o) {
    const W = o.width || 560, H = o.height || 240, padL = 46, padR = 12, padT = 18, padB = 30;
    const years = o.years, series = o.series;
    const all = series.reduce((a, s) => a.concat(s.values.filter(v => v !== null)), []);
    let max = Math.max(0, ...all), min = Math.min(0, ...all);
    max = niceMax(max || 1); min = min < 0 ? -niceMax(-min) : 0;
    const iw = W - padL - padR, ih = H - padT - padB;
    const y0 = padT + ih * (max / (max - min));
    const scaleY = v => padT + ih * ((max - v) / (max - min));
    let s = patternDefs(o.id || 'b');
    for (let g = 0; g <= 4; g++) {
      const v = min + (max - min) * g / 4, y = scaleY(v);
      s += '<line class="grid-line" x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + PAL.line + '" stroke-dasharray="2 4"/>' +
        '<text x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="' + PAL.muted + '" font-size="10">' + compact(v) + '</text>';
    }
    s += '<line x1="' + padL + '" y1="' + y0.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y0.toFixed(1) + '" stroke="' + PAL['line-2'] + '"/>';
    const gw = iw / years.length, bw = Math.min(30, (gw - 12) / series.length);
    years.forEach(function (yr, i) {
      const gx = padL + gw * i + (gw - bw * series.length) / 2;
      s += '<text x="' + (padL + gw * i + gw / 2) + '" y="' + (H - 9) + '" text-anchor="middle" fill="' + PAL['text-2'] + '" font-size="10.5">' + yr + '</text>';
      series.forEach(function (se, j) {
        const v = se.values[i];
        if (v === null || v === undefined) return;
        const x = gx + bw * j, y = scaleY(Math.max(0, v)), h = Math.abs(scaleY(v) - y0);
        s += '<rect class="bar bar-anim" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw - 3).toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" rx="3" fill="' + se.color + '"' +
          ' style="animation-delay:' + (i * 70 + j * 40) + 'ms"' + tipAttr({ t: yr + ' · ' + se.name, rows: [[se.name, fmt(v, o.dec === undefined ? 0 : o.dec) + ' ' + (o.unit || ''), se.color]] }) + '/>';
        if (o.values !== false && h > 14 && bw > 17) {
          s += '<text class="val-label" x="' + (x + (bw - 3) / 2).toFixed(1) + '" y="' + (v >= 0 ? y - 4 : y + h + 10).toFixed(1) + '" text-anchor="middle" fill="' + PAL['text-2'] + '" font-size="9.5">' + compact(v) + '</text>';
        }
      });
    });
    return svg(W, H, s);
  }

  /* ------------------------------------------------------------- линейная */
  function lineChart(o) {
    const W = o.width || 560, H = o.height || 230, padL = 46, padR = 14, padT = 16, padB = 28;
    const years = o.years, series = o.series.filter(s => s.values.some(v => v !== null));
    if (!series.length) return emptyChart(W, H, 'Нет данных для построения');
    const all = series.reduce((a, s) => a.concat(s.values.filter(v => v !== null)), []);
    let max = Math.max(...all), min = Math.min(...all);
    if (o.zero) { max = Math.max(max, 0); min = Math.min(min, 0); }
    const pad = (max - min) * 0.18 || Math.abs(max) * 0.2 || 1;
    max = max + pad; min = min - pad;
    const iw = W - padL - padR, ih = H - padT - padB;
    const X = i => padL + (years.length === 1 ? iw / 2 : iw * i / (years.length - 1));
    const Y = v => padT + ih * ((max - v) / (max - min));
    let s = '<defs>';
    series.forEach((se, j) => {
      s += '<linearGradient id="lg' + (o.id || 'l') + j + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + se.color + '" stop-opacity=".38"/>' +
        '<stop offset="100%" stop-color="' + se.color + '" stop-opacity="0"/></linearGradient>';
    });
    s += '</defs>';
    for (let g = 0; g <= 4; g++) {
      const v = min + (max - min) * g / 4, y = Y(v);
      s += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + PAL.line + '" stroke-dasharray="2 4"/>' +
        '<text x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="' + PAL.muted + '" font-size="10">' + compact(v) + '</text>';
    }
    if (min < 0 && max > 0) s += '<line x1="' + padL + '" y1="' + Y(0).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + Y(0).toFixed(1) + '" stroke="' + PAL['line-2'] + '"/>';
    if (o.norm !== undefined && o.norm !== null && o.norm >= min && o.norm <= max) {
      s += '<line x1="' + padL + '" y1="' + Y(o.norm).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + Y(o.norm).toFixed(1) + '" stroke="' + PAL.lime + '" stroke-dasharray="5 4" stroke-width="1.4"/>' +
        '<text x="' + (W - padR) + '" y="' + (Y(o.norm) - 5).toFixed(1) + '" text-anchor="end" fill="' + PAL.lime + '" font-size="9.5">норматив ' + fmt(o.norm, 2) + '</text>';
    }
    years.forEach((yr, i) => { s += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" fill="' + PAL['text-2'] + '" font-size="10.5">' + yr + '</text>'; });
    series.forEach(function (se, j) {
      const pts = se.values.map((v, i) => v === null ? null : [X(i), Y(v)]).filter(Boolean);
      if (!pts.length) return;
      const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      if (o.area !== false && pts.length > 1) {
        s += '<path d="' + d + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (padT + ih) + ' L' + pts[0][0].toFixed(1) + ' ' + (padT + ih) + ' Z" fill="url(#lg' + (o.id || 'l') + j + ')"/>';
      }
      s += '<path class="line-anim" d="' + d + '" fill="none" stroke="' + se.color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="animation-delay:' + j * 120 + 'ms"/>';
      se.values.forEach(function (v, i) {
        if (v === null) return;
        s += '<circle class="dot" cx="' + X(i).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="4" fill="' + PAL['ink-860'] + '" stroke="' + se.color + '" stroke-width="2.2"' +
          tipAttr({ t: years[i] + ' · ' + se.name, rows: [[se.name, fmt(v, o.dec === undefined ? 2 : o.dec) + ' ' + (o.unit || ''), se.color]] }) + '/>';
      });
    });
    return svg(W, H, s);
  }

  function emptyChart(W, H, msg) {
    return svg(W, H, '<text x="' + W / 2 + '" y="' + H / 2 + '" text-anchor="middle" fill="' + PAL.dim + '" font-size="12">' + esc(msg) + '</text>');
  }

  /* ---------------------------------------------------------------- радар */
  function radarChart(o) {
    const W = o.width || 340, H = o.height || 300, cx = W / 2, cy = H / 2 + 4, R = Math.min(W, H) / 2 - 46;
    const n = o.axes.length;
    const ang = i => -Math.PI / 2 + i * 2 * Math.PI / n;
    const pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
    let s = '';
    for (let g = 1; g <= 4; g++) {
      const r = R * g / 4;
      s += '<polygon points="' + o.axes.map((_, i) => pt(i, r).map(v => v.toFixed(1)).join(',')).join(' ') + '" fill="none" stroke="' + PAL.line + '"' + (g === 4 ? ' stroke-width="1.4"' : ' stroke-dasharray="2 4"') + '/>';
    }
    o.axes.forEach(function (a, i) {
      const p = pt(i, R), lp = pt(i, R + 24);
      s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="' + PAL.line + '"/>';
      const anchor = Math.abs(lp[0] - cx) < 12 ? 'middle' : (lp[0] > cx ? 'start' : 'end');
      s += '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 3).toFixed(1) + '" text-anchor="' + anchor + '" fill="' + PAL['text-2'] + '" font-size="10">' + esc(a.label) + '</text>';
    });
    o.series.forEach(function (se, j) {
      const pts = se.values.map((v, i) => pt(i, R * Math.max(0.02, Math.min(1, v === null ? 0 : v))));
      s += '<polygon points="' + pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ') + '" fill="' + se.color + '" fill-opacity="' + (j === 0 ? .22 : .1) + '" stroke="' + se.color + '" stroke-width="2"' + (j ? ' stroke-dasharray="5 4"' : '') + '/>';
      pts.forEach(function (p, i) {
        s += '<circle class="dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.4" fill="' + se.color + '"' +
          tipAttr({ t: o.axes[i].label, rows: o.series.map(x => [x.name, Math.round((x.values[i] || 0) * 100) + ' %', x.color]) }) + '/>';
      });
    });
    return svg(W, H, s);
  }

  /* -------------------------------------------------------- 100% стековая */
  function stackedChart(o) {
    const W = o.width || 520, rowH = 30, gap = 12, padL = 44, padR = 10, padT = 6;
    const H = padT + o.years.length * (rowH + gap) + 26;
    const iw = W - padL - padR;
    let s = patternDefs(o.id || 's');
    o.years.forEach(function (yr, i) {
      const y = padT + i * (rowH + gap);
      const total = o.rows.reduce((a, r) => a + Math.max(0, r.values[i] || 0), 0) || 1;
      let x = padL;
      s += '<text x="' + (padL - 8) + '" y="' + (y + rowH / 2 + 4) + '" text-anchor="end" fill="' + PAL['text-2'] + '" font-size="10.5">' + yr + '</text>';
      o.rows.forEach(function (r, j) {
        const v = Math.max(0, r.values[i] || 0), w = iw * v / total;
        if (w < 0.4) return;
        s += '<rect class="bar" x="' + x.toFixed(1) + '" y="' + y + '" width="' + w.toFixed(1) + '" height="' + rowH + '" fill="' + (o.patterns ? 'url(#pat' + (o.id || 's') + '_' + (j % 8) + ')' : r.color) + '" opacity=".92"' +
          tipAttr({ t: yr + ' · ' + r.label, rows: [[r.label, fmt(v, 1) + ' %', r.color], ['Сумма', fmt(total, 1) + ' %', PAL.muted]] }) + '/>';
        if (w > 34) s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (y + rowH / 2 + 4) + '" text-anchor="middle" font-size="10" font-weight="600" fill="rgba(6,12,22,.82)">' + Math.round(v) + '%</text>';
        x += w;
      });
      s += '<rect x="' + padL + '" y="' + y + '" width="' + iw + '" height="' + rowH + '" fill="none" stroke="' + PAL.line + '" rx="4"/>';
    });
    let lx = padL;
    const ly = H - 8;
    o.rows.forEach(function (r, j) {
      if (lx > W - 90) return;
      s += '<rect x="' + lx + '" y="' + (ly - 8) + '" width="9" height="9" rx="2" fill="' + r.color + '"/>' +
        '<text x="' + (lx + 13) + '" y="' + ly + '" fill="' + PAL.muted + '" font-size="9.5">' + esc(r.short || r.label) + '</text>';
      lx += 18 + (r.short || r.label).length * 5.4;
    });
    return svg(W, H, s);
  }

  /* --------------------------------------------------------------- водопад */
  function waterfall(o) {
    const W = o.width || 540, H = o.height || 250, padL = 46, padR = 12, padT = 18, padB = 46;
    let run = 0; const pts = [];
    o.steps.forEach(function (st) {
      if (st.type === 'total') { pts.push({ st: st, from: 0, to: st.value }); run = st.value; }
      else { const from = run; run += st.value; pts.push({ st: st, from: from, to: run }); }
    });
    const vals = pts.reduce((a, p) => a.concat([p.from, p.to]), [0]);
    let max = niceMax(Math.max(...vals)), min = Math.min(0, ...vals);
    if (min < 0) min = -niceMax(-min);
    const iw = W - padL - padR, ih = H - padT - padB;
    const Y = v => padT + ih * ((max - v) / (max - min || 1));
    const bw = iw / pts.length;
    let s = '';
    for (let g = 0; g <= 4; g++) {
      const v = min + (max - min) * g / 4, y = Y(v);
      s += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + PAL.line + '" stroke-dasharray="2 4"/>' +
        '<text x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="' + PAL.muted + '" font-size="10">' + compact(v) + '</text>';
    }
    pts.forEach(function (p, i) {
      const x = padL + bw * i + bw * 0.18, w = bw * 0.64;
      const yTop = Y(Math.max(p.from, p.to)), yBot = Y(Math.min(p.from, p.to));
      const color = p.st.type === 'total' ? PAL.blue : (p.st.value >= 0 ? PAL.green : PAL.red);
      s += '<rect class="bar bar-anim" x="' + x.toFixed(1) + '" y="' + yTop.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(2, yBot - yTop).toFixed(1) + '" rx="3" fill="' + color + '" style="animation-delay:' + i * 60 + 'ms"' +
        tipAttr({ t: p.st.label, rows: [[p.st.type === 'total' ? 'Итого' : 'Изменение', fmt(p.st.value, 0) + ' ' + (o.unit || ''), color]] }) + '/>';
      if (i < pts.length - 1) s += '<line x1="' + (x + w).toFixed(1) + '" y1="' + Y(p.to).toFixed(1) + '" x2="' + (padL + bw * (i + 1) + bw * 0.18).toFixed(1) + '" y2="' + Y(p.to).toFixed(1) + '" stroke="' + PAL['line-2'] + '" stroke-dasharray="3 3"/>';
      const words = p.st.label.split(' ');
      s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (H - 26) + '" text-anchor="middle" fill="' + PAL.muted + '" font-size="9">' + esc(words[0]) + '</text>';
      if (words[1]) s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (H - 15) + '" text-anchor="middle" fill="' + PAL.muted + '" font-size="9">' + esc(words.slice(1).join(' ')) + '</text>';
      s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (yTop - 4).toFixed(1) + '" text-anchor="middle" fill="' + PAL['text-2'] + '" font-size="9">' + compact(p.st.value) + '</text>';
    });
    return svg(W, H, s);
  }

  /* ---------------------------------------------------------------- датчик */
  function gauge(o) {
    const S = 168, cx = S / 2, cy = S / 2, R = 64, sw = 15;
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const frac = Math.max(0, Math.min(1, o.value / 100));
    const arc = (from, to, r) => {
      const p0 = [cx + Math.cos(from) * r, cy + Math.sin(from) * r], p1 = [cx + Math.cos(to) * r, cy + Math.sin(to) * r];
      const large = (to - from) > Math.PI ? 1 : 0;
      return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
    };
    const valuePath = arc(a0, a0 + (a1 - a0) * frac, R);
    let s = '<defs><linearGradient id="gg" x1="0" y1="1" x2="1" y2="0">' +
      '<stop offset="0%" stop-color="' + PAL['brand-red'] + '"/><stop offset="42%" stop-color="' + PAL['brand-orange'] + '"/><stop offset="73%" stop-color="' + PAL.lime + '"/><stop offset="100%" stop-color="' + PAL.green + '"/></linearGradient>' +
      '<filter id="gglow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>';
    // Светлая внутренняя «линза» отделяет число от шкалы и сохраняет читаемость.
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="49" fill="' + PAL.surface + '" opacity=".88" stroke="' + PAL.line + '" stroke-width="1"/>';
    s += '<path d="' + arc(a0, a1, R) + '" fill="none" stroke="' + PAL['surface-3'] + '" stroke-width="' + sw + '" stroke-linecap="round"/>';
    if (frac > 0) {
      s += '<path d="' + valuePath + '" fill="none" stroke="url(#gg)" stroke-width="' + (sw + 8) + '" stroke-linecap="round" opacity=".18" filter="url(#gglow)"/>';
      s += '<path d="' + valuePath + '" fill="none" stroke="url(#gg)" stroke-width="' + sw + '" stroke-linecap="round"/>';
    }
    for (let i = 0; i <= 10; i++) {
      const a = a0 + (a1 - a0) * i / 10, r0 = R - sw / 2 - 5, r1 = r0 - (i % 5 === 0 ? 7 : 4);
      s += '<line x1="' + (cx + Math.cos(a) * r0).toFixed(1) + '" y1="' + (cy + Math.sin(a) * r0).toFixed(1) + '" x2="' + (cx + Math.cos(a) * r1).toFixed(1) + '" y2="' + (cy + Math.sin(a) * r1).toFixed(1) + '" stroke="' + PAL.line + '" stroke-width="1.2" stroke-linecap="round"/>';
    }
    const a = a0 + (a1 - a0) * frac;
    const dx = (cx + Math.cos(a) * R).toFixed(1), dy = (cy + Math.sin(a) * R).toFixed(1);
    s += '<circle cx="' + dx + '" cy="' + dy + '" r="8.5" fill="' + o.color + '" opacity=".18"/>';
    s += '<circle cx="' + dx + '" cy="' + dy + '" r="6" fill="' + PAL.surface + '" stroke="' + o.color + '" stroke-width="3"/>';
    s += '<circle cx="' + dx + '" cy="' + dy + '" r="2.5" fill="' + o.color + '"/>';
    return '<svg viewBox="0 0 ' + S + ' ' + S + '" width="100%" height="100%" style="font-family:ui-monospace,Menlo,monospace">' + s + '</svg>';
  }

  /* ------------------------------------------------------------- спарклайн */
  function spark(values, color, w, h) {
    w = w || 68; h = h || 22;
    const vs = values.filter(v => v !== null && isFinite(v));
    if (vs.length < 2) return '<svg class="spark" width="' + w + '" height="' + h + '"></svg>';
    const max = Math.max(...vs), min = Math.min(...vs), span = (max - min) || Math.abs(max) || 1;
    const X = i => 2 + (w - 4) * i / (values.length - 1);
    const Y = v => h - 3 - (h - 6) * ((v - min) / span);
    let d = '', started = false, last = null;
    values.forEach(function (v, i) {
      if (v === null || !isFinite(v)) return;
      d += (started ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1) + ' '; started = true; last = [X(i), Y(v)];
    });
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>' +
      (last ? '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="2.2" fill="' + color + '"/>' : '') + '</svg>';
  }

  /* -------------------------------------------------------------- иконки */
  /* Набор иконок: линейные глифы 16×16 с круглыми концами (stroke 1.5 в обёртке
     icon()). Геометрия выверена под мелкие кегли: отступы ≥1 юнита, ручные
     «точки» (drag/dice) залиты currentColor. Все формы — один контурный класс. */
  const ICONS = {
    search: '<circle cx="7" cy="7" r="4.7"/><path d="M10.6 10.6L14 14"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    close: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
    sun: '<circle cx="8" cy="8" r="3.1"/><path d="M8 1.4v1.7M8 12.9v1.7M1.4 8h1.7M12.9 8h1.7M3.3 3.3l1.2 1.2M11.5 11.5l1.2 1.2M12.7 3.3l-1.2 1.2M4.5 11.5l-1.2 1.2"/>',
    moon: '<path d="M8 2a4 4 0 006 6 6 6 0 11-6-6z"/>',
    sliders: '<path d="M2 4h5.5M9.5 2.2v3.6M11.5 4h2.5M2 8h3M7 6.2v3.6M9 8h5M2 12h4M8.5 10.2v3.6M10.5 12h3.5"/>',
    doc: '<path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3M6 8h4M6 11h4"/>',
    book: '<path d="M8 5.4C6.9 4.3 5.4 3.8 3.9 3.8H2.4v8.4h1.5c1.5 0 3 .5 4.1 1.6"/><path d="M8 5.4c1.1-1.1 2.6-1.6 4.1-1.6h1.5v8.4h-1.5c-1.5 0-3 .5-4.1 1.6"/><path d="M8 5.4v8.4"/>',
    table: '<rect x="2" y="2.8" width="12" height="10.4" rx="1.6"/><path d="M2 6.4h12M6.4 6.4v6.8"/>',
    chart: '<path d="M2.6 2.6v10.8h10.8"/><path d="M5.4 13.4V9.2M8 13.4V4.4M10.6 13.4V7"/>',
    shield: '<path d="M8 1.9l4.9 2v4.3c0 2.9-2 4.9-4.9 5.9-2.9-1-4.9-3-4.9-5.9V3.9z"/><path d="M6 8l1.6 1.6L10.4 6.6"/>',
    trash: '<path d="M2.8 4.6h10.4"/><path d="M6.4 4.6V3.4a1 1 0 011-1h1.2a1 1 0 011 1v1.2"/><path d="M4.5 4.6l.6 7.8a1 1 0 001 .9h3.8a1 1 0 001-.9l.6-7.8"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M10.5 5.5V4A1.5 1.5 0 009 2.5H4A1.5 1.5 0 002.5 4v5A1.5 1.5 0 004 10.5h1.5"/>',
    download: '<path d="M8 2.8v7.6M4.8 7.4L8 10.6l3.2-3.2"/><path d="M2.8 13.2h10.4"/>',
    upload: '<path d="M8 10.6V2.8M4.8 6L8 2.8 11.2 6"/><path d="M2.8 13.2h10.4"/>',
    star: '<path d="M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.5 4.3 13.5l.8-4.2L2 6.4l4.2-.5z"/>',
    check: '<path d="M3 8.5l3.2 3.2L13 5"/>',
    warn: '<path d="M8.79 3.98L13.11 11.82A.9.9 0 0112.31 13.2H3.69A.9.9 0 012.89 11.82L7.21 3.98A.9.9 0 018.79 3.98z"/><path d="M8 6.4v3.4M8 11.6v.1"/>',
    info: '<circle cx="8" cy="8" r="5.9"/><path d="M8 7.3v4.2M8 4.8v.1"/>',
    cycle: '<path d="M13 8a5 5 0 11-1.6-3.7"/><path d="M13 2.5V5h-2.5"/>',
    trend: '<path d="M2 12l4-4 3 2.4L14 4"/><path d="M10.5 4H14v3.5"/>',
    drop: '<path d="M8 2.2s4 4.3 4 7a4 4 0 11-8 0c0-2.7 4-7 4-7z"/>',
    pulse: '<path d="M1.5 8h3l2-4 2.5 8 2-4h3.5"/>',
    menu: '<path d="M2 4h12M2 8h12M2 12h12"/>',
    print: '<path d="M4.6 6.2V2.8h6.8v3.4"/><rect x="2.6" y="6.2" width="10.8" height="5" rx="1.3"/><path d="M4.6 9.9h6.8v3.5H4.6z"/>',
    dice: '<rect x="2.5" y="2.5" width="11" height="11" rx="2.6"/><circle cx="5.9" cy="5.9" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="10.1" cy="10.1" r="1" fill="currentColor" stroke="none"/>',
    reset: '<path d="M3 8a5 5 0 105-5"/><path d="M3 3v3h3"/>',
    grid: '<rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/>',
    drag: '<circle cx="5.9" cy="4" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.1" cy="4" r="1.1" fill="currentColor" stroke="none"/><circle cx="5.9" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.1" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="5.9" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.1" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
    sparkle: '<path d="M8 2l1.4 4.6L14 8l-4.6 1.4L8 14l-1.4-4.6L2 8l4.6-1.4z"/><path d="M13 2v2.4M11.8 3.2h2.4"/>'
  };
  function icon(name, size, stroke) {
    return '<svg width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 16 16" fill="none" stroke="' + (stroke || 'currentColor') + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  /* ------------------------------------------------------------ ZIP (store) */
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(files) {
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    const u16 = v => [v & 255, (v >> 8) & 255];
    const u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
    files.forEach(function (f) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const local = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      chunks.push(new Uint8Array(local), name, data);
      central.push({ name: name, crc: crc, size: data.length, offset: offset });
      offset += local.length + name.length + data.length;
    });
    const cdStart = offset;
    let cdSize = 0;
    central.forEach(function (c) {
      const head = [].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(c.crc), u32(c.size), u32(c.size), u16(c.name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset));
      chunks.push(new Uint8Array(head), c.name);
      cdSize += head.length + c.name.length;
    });
    const end = [].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0));
    chunks.push(new Uint8Array(end));
    let total = 0; chunks.forEach(c => total += c.length);
    const out = new Uint8Array(total);
    let p = 0; chunks.forEach(c => { out.set(c, p); p += c.length; });
    return out;
  }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  /* ------------------------------------------------------------------ DOCX */
  const WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const xesc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function wRun(text, o) {
    o = o || {};
    let rPr = '<w:rPr>';
    if (o.b) rPr += '<w:b/>';
    if (o.i) rPr += '<w:i/>';
    if (o.color) rPr += '<w:color w:val="' + o.color + '"/>';
    if (o.size) rPr += '<w:sz w:val="' + o.size + '"/><w:szCs w:val="' + o.size + '"/>';
    if (o.mono) rPr += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>';
    rPr += '</w:rPr>';
    return '<w:r>' + rPr + '<w:t xml:space="preserve">' + xesc(text) + '</w:t></w:r>';
  }
  function wPara(text, o) {
    o = o || {};
    // Порядок элементов pPr — по схеме OOXML: pStyle, keepNext, pBdr, shd,
    // tabs, spacing, ind, jc. Word терпит иначе, но валидаторы — нет.
    let pPr = '<w:pPr>';
    if (o.style) pPr += '<w:pStyle w:val="' + o.style + '"/>';
    if (o.keepNext) pPr += '<w:keepNext/>';
    if (o.border || o.borderBottom) pPr += '<w:pBdr>' +
      (o.border ? '<w:left w:val="single" w:sz="18" w:space="6" w:color="' + o.border + '"/>' : '') +
      (o.borderBottom ? '<w:bottom w:val="double" w:sz="6" w:space="6" w:color="' + o.borderBottom + '"/>' : '') +
      '</w:pBdr>';
    if (o.shade) pPr += '<w:shd w:val="clear" w:fill="' + o.shade + '"/>';
    if (o.tabs) pPr += '<w:tabs>' + o.tabs.map(function (t) {
      return '<w:tab w:val="' + (t.val || 'right') + '" w:leader="' + (t.leader || 'none') + '" w:pos="' + t.pos + '"/>';
    }).join('') + '</w:tabs>';
    pPr += '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after || 120) + '"/>';
    if (o.indent) pPr += '<w:ind w:left="' + o.indent + '"/>';
    if (o.align) pPr += '<w:jc w:val="' + o.align + '"/>';
    pPr += '</w:pPr>';
    const runs = Array.isArray(text) ? text.map(t => typeof t === 'string' ? wRun(t, o) : wRun(t.t, Object.assign({}, o, t))).join('') : wRun(text, o);
    return '<w:p>' + pPr + runs + '</w:p>';
  }
  function wTable(rows, opts) {
    opts = opts || {};
    const cols = rows[0].length;
    const widths = opts.widths || new Array(cols).fill(Math.floor(9200 / cols));
    let x = '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>' +
      '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFB6A4"/><w:left w:val="single" w:sz="4" w:color="BFB6A4"/><w:bottom w:val="single" w:sz="4" w:color="BFB6A4"/><w:right w:val="single" w:sz="4" w:color="BFB6A4"/><w:insideH w:val="single" w:sz="4" w:color="D6CDBB"/><w:insideV w:val="single" w:sz="4" w:color="D6CDBB"/></w:tblBorders>' +
      '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
      '<w:tblGrid>' + widths.map(w => '<w:gridCol w:w="' + w + '"/>').join('') + '</w:tblGrid>';
    rows.forEach(function (r, ri) {
      x += '<w:tr>' + (ri === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : '');
      r.forEach(function (cell, ci) {
        const c = typeof cell === 'object' && cell !== null ? cell : { t: cell };
        const head = ri === 0;
        if (!c.color && c.tone) c.color = { good: '1F7651', warn: '9B5600', bad: 'C2212A' }[c.tone];
        x += '<w:tc><w:tcPr><w:tcW w:w="' + widths[ci] + '" w:type="dxa"/>' +
          (head ? '<w:shd w:val="clear" w:fill="E9E1D2"/>' : (c.fill ? '<w:shd w:val="clear" w:fill="' + c.fill + '"/>' : '')) +
          '<w:vAlign w:val="center"/></w:tcPr>' +
          wPara(String(c.t == null ? '' : c.t), { b: head || c.b, align: c.align || (ci === 0 ? 'left' : 'right'), size: 17, color: c.color, after: 20, before: 20, mono: ci > 0 && c.align !== 'left' }) +
          '</w:tc>';
      });
      x += '</w:tr>';
    });
    return x + '</w:tbl>' + wPara('', { after: 100 });
  }
  function wImage(rid, w, h, id) {
    const cx = Math.round(w * 9525), cy = Math.round(h * 9525);
    return '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr><w:r><w:drawing>' +
      '<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/>' +
      '<wp:docPr id="' + id + '" name="Chart' + id + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
      '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="chart' + id + '.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }

  // Поле Word: PAGE и NUMPAGES считает сам Word при вёрстке, поэтому номера
  // страниц в колонтитуле верны и при печати, и при экспорте в PDF.
  const wFld = (instr, cached, o) => '<w:fldSimple w:instr="' + xesc(instr) + '">' + wRun(cached, o) + '</w:fldSimple>';
  // Содержание: поле TOC по стилям заголовков. Пока поле не обновлено, в нём
  // лежит список разделов, чтобы документ не печатался с пустой страницей.
  function wToc(heads) {
    let x = wPara('Содержание', { style: 'TOCHeading', size: 30, b: true, after: 240 });
    heads.forEach(function (t, i) {
      x += '<w:p><w:pPr><w:pStyle w:val="TOC1"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9200"/></w:tabs>' +
        '<w:spacing w:after="80"/></w:pPr>';
      if (i === 0) x += '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
        '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r>' +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
      x += wRun(t, { size: 21 }) + '<w:r><w:tab/></w:r>';
      if (i === heads.length - 1) x += '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
      x += '</w:p>';
    });
    return x;
  }
  const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  // Колонтитул: слева раздел и компания, справа шифр системы. Нумерация — поля
  // PAGE/NUMPAGES: их считает сам Word при вёрстке, в заготовке цифры не хранятся.
  function wHeader(meta) {
    const co = meta.company ? ' · ' + meta.company : '';
    return XMLH + '<w:hdr ' + WNS + '><w:p><w:pPr><w:pBdr>' +
      '<w:bottom w:val="single" w:sz="4" w:space="4" w:color="BFB6A4"/></w:pBdr>' +
      '<w:tabs><w:tab w:val="right" w:pos="9200"/></w:tabs><w:spacing w:after="0"/></w:pPr>' +
      wRun('Финансовый анализ' + co, { size: 17, color: '5A6472' }) +
      '<w:r><w:tab/></w:r>' + wRun('ФинСпектр 1.0', { size: 17, color: '7A6A4F' }) +
      '</w:p></w:hdr>';
  }
  function wFooter(meta) {
    return XMLH + '<w:ftr ' + WNS + '><w:p><w:pPr>' +
      '<w:tabs><w:tab w:val="right" w:pos="9200"/></w:tabs><w:spacing w:before="60" w:after="0"/></w:pPr>' +
      wRun('Дата: ' + (meta.date || ''), { size: 17, color: '5A6472' }) +
      '<w:r><w:tab/></w:r>' + wRun('стр. ', { size: 17, color: '5A6472' }) +
      wFld(' PAGE ', '1', { size: 17, color: '1A2130', b: true }) +
      wRun(' из ', { size: 17, color: '5A6472' }) +
      wFld(' NUMPAGES ', '1', { size: 17, color: '5A6472' }) +
      '</w:p></w:ftr>';
  }
  // Титульная страница без колонтитула: пустые части для режима titlePg.
  const EMPTY_HF = XMLH + '<w:hdr ' + WNS + '><w:p/></w:hdr>';
  const EMPTY_FTR = XMLH + '<w:ftr ' + WNS + '><w:p/></w:ftr>';
  // Шапка документа: то же, что титульный блок HTML-отчёта (название, период, дата).
  function wTitle(b) {
    const c = b.company || {};
    const years = b.years || [];
    const industry = (E.IND_BY_ID[c.industry] || {}).name || '';
    const sub = [industry, years.length ? 'период ' + years[0] + '–' + years[years.length - 1] : ''].filter(Boolean).join(' · ');
    let out = wPara('АНАЛИТИЧЕСКИЙ ОТЧЁТ', { mono: true, size: 16, color: '7A6A4F', after: 40 }) +
      wPara('Финансовое состояние', { size: 22, color: '55606F', after: 20 }) +
      wPara(c.name || 'Без названия', { style: 'DocTitle', size: 34, b: true, after: 80 }) +
      (sub ? wPara(sub, { size: 21, color: '55606F', after: 40 }) : '') +
      wPara('ИНН ' + (c.inn || '—') + (c.region ? ' · ' + c.region : ''), { mono: true, size: 19, color: '55606F', after: 20 }) +
      wPara('Дата: ' + (b.date || '') + ' · Система: ФинСпектр 1.0', { mono: true, size: 19, color: '55606F', after: 160, borderBottom: '1A2130' });
    // Балл и пометка предварительного класса — прямо на титуле, как в HTML.
    if (b.score !== undefined) {
      const p = !!b.provisional;
      out += wPara('Интегральный рейтинг: ' + b.score + ' / 100 · ' + (b.rating || '') + (p ? ' · КЛАСС ПРЕДВАРИТЕЛЬНЫЙ' : '') +
        (b.band ? ' · ' + b.band : ''),
        { size: 22, b: true, before: 140, indent: 120, after: p ? 60 : 160,
          color: p ? '9B5600' : '1A2130', shade: p ? 'FBF4E6' : 'F3EDE1', border: p ? '9B5600' : '1A2130' });
      if (p && b.base) {
        out += wPara('База рейтинга: ' + b.base + '. Подробности — в разделе «Полнота и ограничения».',
          { size: 18, color: '9B5600', indent: 120, after: 160 });
      }
    }
    // Сценарий «что если» — отдельной плашкой на титуле: документ с прогнозными
    // числами не должен выглядеть как отчётность.
    if (b.scenario) {
      const fact = !!b.scenarioByFact;
      out += wPara(b.scenario, {
        size: 19, b: true, before: 90, indent: 120, after: 140,
        color: fact ? '1F7651' : '9B5600',
        shade: fact ? 'EDF7F0' : 'FBF4E6',
        border: fact ? '1F7651' : '9B5600'
      });
    }
    return out;
  }

  // blocks: [{type:'title'|'h1'|'h2'|'h3'|'p'|'table'|'callout'|'list'|'image'|'pagebreak'}]
  async function buildDocx(blocks, meta) {
    const media = [], rels = [];
    let body = '';
    let imgId = 0;
    // Разделы для содержания — те же h2, что и в HTML-отчёте.
    const heads = blocks.filter(b => b.type === 'h2').map(b => b.text);
    const tb = blocks.find(b => b.type === 'title') || {};
    const hf = { company: (tb.company || {}).name || '', date: tb.date || '' };
    for (const b of blocks) {
      if (b.type === 'h1') body += wPara(b.text, { style: 'Heading1', size: 34, b: true, after: 160 });
      else if (b.type === 'h2') body += wPara(b.text, { style: 'Heading2', size: 26, b: true, before: 260, after: 120, color: '1A2130' });
      else if (b.type === 'h3') body += wPara(b.text, { size: 22, b: true, before: 180, after: 80 });
      else if (b.type === 'p') body += wPara(b.text, { size: 21, after: 120, align: b.align });
      else if (b.type === 'small') body += wPara(b.text, { size: 17, color: '5A6472', after: 100 });
      else if (b.type === 'callout') body += wPara(b.text, { size: 21, shade: b.tone === 'bad' ? 'FCEEF0' : b.tone === 'good' ? 'EDF7F0' : 'FBF4E6', border: b.tone === 'bad' ? 'C2212A' : b.tone === 'good' ? '1F7651' : '9B5600', indent: 120, after: 160 });
      else if (b.type === 'list') b.items.forEach(it => { body += wPara([{ t: '• ', b: true }, { t: it }], { size: 21, indent: 200, after: 80 }); });
      else if (b.type === 'table') body += wTable(b.rows, { widths: b.widths });
      else if (b.type === 'title') {
        // Титул, затем отдельная страница содержания — как в печатном отчёте.
        body += wTitle(b) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
          wToc(heads) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      }
      else if (b.type === 'pagebreak') body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      else if (b.type === 'image' && b.svg) {
        try {
          const png = await svgToPng(b.svg, b.w || 620, b.h || 260, 2);
          imgId++;
          const rid = 'rIdImg' + imgId;
          media.push({ name: 'word/media/chart' + imgId + '.png', data: png.bytes });
          rels.push('<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/chart' + imgId + '.png"/>');
          const scale = Math.min(1, 600 / (b.w || 620));
          body += wImage(rid, (b.w || 620) * scale, png.h * scale, imgId);
          if (b.caption) body += wPara(b.caption, { size: 17, color: '5A6472', align: 'center', after: 200, i: true });
        } catch (e) { /* график пропускаем, документ остаётся валидным */ }
      }
    }
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ' + WNS + '><w:body>' + body +
      '<w:sectPr>' +
      '<w:headerReference w:type="default" r:id="rIdHdr"/><w:footerReference w:type="default" r:id="rIdFtr"/>' +
      '<w:headerReference w:type="first" r:id="rIdHdrFirst"/><w:footerReference w:type="first" r:id="rIdFtrFirst"/>' +
      '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="850" w:bottom="1000" w:left="1000" w:header="708" w:footer="708" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>';
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ' + WNS + '>' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>' +
      // Титул — без outlineLvl: иначе название компании попадало в содержание.
      '<w:style w:type="paragraph" w:styleId="DocTitle"><w:name w:val="DocTitle"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9200"/></w:tabs><w:spacing w:after="80"/></w:pPr><w:rPr><w:sz w:val="21"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="240"/></w:pPr></w:style>' +
      '</w:styles>';
    const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
      '<Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
      '<Override PartName="/word/footer2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>';
    const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
    const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      '<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      '<Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
      '<Relationship Id="rIdHdrFirst" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/>' +
      '<Relationship Id="rIdFtrFirst" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer2.xml"/>' +
      rels.join('') + '</Relationships>';
    const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xesc(meta.title) + '</dc:title><dc:creator>' + xesc(meta.author || 'ФинСпектр') + '</dc:creator>' +
      '<cp:lastModifiedBy>ФинСпектр</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString() + '</dcterms:created></cp:coreProperties>';
    // updateFields: Word обновляет содержание при открытии, поэтому в PDF
    // попадают настоящие номера страниц, а не заготовка.
    const settings = XMLH + '<w:settings ' + WNS + '><w:zoom w:percent="100"/>' +
      '<w:defaultTabStop w:val="708"/><w:updateFields w:val="true"/><w:compat/></w:settings>';
    const files = [
      { name: '[Content_Types].xml', data: ct },
      { name: '_rels/.rels', data: rootRels },
      { name: 'docProps/core.xml', data: core },
      { name: 'word/document.xml', data: doc },
      { name: 'word/styles.xml', data: styles },
      { name: 'word/settings.xml', data: settings },
      { name: 'word/header1.xml', data: wHeader(hf) },
      { name: 'word/footer1.xml', data: wFooter(hf) },
      { name: 'word/header2.xml', data: EMPTY_HF },
      { name: 'word/footer2.xml', data: EMPTY_FTR },
      { name: 'word/_rels/document.xml.rels', data: docRels }
    ].concat(media);
    return new Blob([zipStore(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  function svgToPng(svgStr, w, h, scale) {
    return new Promise(function (resolve, reject) {
      const s = svgStr.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
      const blob = new Blob([s], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = function () {
        try {
          const cv = document.createElement('canvas');
          cv.width = Math.round(w * (scale || 2)); cv.height = Math.round(h * (scale || 2));
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#FFFDF8'; ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          cv.toBlob(function (b) {
            if (!b) return reject(new Error('toBlob failed'));
            b.arrayBuffer().then(ab => resolve({ bytes: new Uint8Array(ab), w: w, h: h }));
          }, 'image/png');
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('svg load failed')); };
      img.src = url;
    });
  }

  /* -------------------------------------------------------------- XML ФНС */
  // Соответствие атрибутов формата ФНС (КНД 0710099) кодам строк отчётности
  const XML_MAP = {
    'НемАкт': '1110', 'НематАктив': '1110', 'РезИссл': '1120', 'ОснСр': '1150', 'ОснСред': '1150',
    'ДохВлож': '1160', 'ФинВложДолг': '1170', 'ОтлНалАкт': '1180', 'ПрочВнеАкт': '1190', 'ВнеАкт': '1100',
    'Запасы': '1210', 'НДС': '1220', 'ДебЗад': '1230', 'ФинВлож': '1240', 'ФинВложКрат': '1240',
    'ДенСр': '1250', 'ДенСред': '1250', 'ПрочОбАкт': '1260', 'ОбАкт': '1200', 'Актив': '1600', 'БалансАктив': '1600',
    'УстКап': '1310', 'СобАкции': '1320', 'Переоц': '1340', 'ДобКап': '1350', 'РезКап': '1360',
    'НераспПриб': '1370', 'НераспрПриб': '1370', 'КапРез': '1300',
    'ЗаемСрДолг': '1410', 'ЗаемСр': '1410', 'ОтлНалОб': '1420', 'ОценОбДолг': '1430', 'ПрочОбДолг': '1450', 'ДолгОб': '1400',
    'ЗаемСрКрат': '1510', 'КредЗад': '1520', 'ДохБудПер': '1530', 'ОценОбКрат': '1540', 'ПрочОбКрат': '1550', 'КратОб': '1500',
    'Пассив': '1700', 'БалансПассив': '1700',
    'Выручка': '2110', 'Себестоим': '2120', 'СебестПрод': '2120', 'ВалПриб': '2100', 'КомРасх': '2210',
    'УпрРасх': '2220', 'ПрибПрод': '2200', 'ДохУчаст': '2310', 'ПроцПолуч': '2320', 'ПроцУпл': '2330',
    'ПрочДох': '2340', 'ПрочРасх': '2350', 'ПрибДоНал': '2300', 'НалПриб': '2410', 'ЧистПриб': '2400',
    'СовФинРез': '2500'
  };
  /* ------------------------------------------------------- кодировки */
  // Выгрузки ФНС приходят в windows-1251, собственный экспорт — в UTF-8.
  // Порядок определения: BOM → валидный UTF-8 → объявленная в прологе
  // кодировка → windows-1251.
  function decodeText(src) {
    if (typeof src === 'string') return src;
    const bytes = (src instanceof Uint8Array) ? src : new Uint8Array(src);
    // UTF-16 по BOM: строгий UTF-8 прочитал бы такие байты мусором. Сам BOM снимает TextDecoder.
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes);
    // Для UTF-8 отдельной ветки не нужно: BOM отбрасывает TextDecoder.
    const prolog = new TextDecoder('latin1').decode(bytes.subarray(0, 512));
    const m = /encoding\s*=\s*["']([A-Za-z0-9._:-]+)["']/i.exec(prolog);
    const declared = m ? m[1].toLowerCase() : '';
    // UTF-16 без BOM распознаётся только по объявлению в прологе.
    if (declared.indexOf('utf-16') === 0) {
      try { return new TextDecoder(declared).decode(bytes); } catch (e) { /* неизвестная метка */ }
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* не UTF-8 */ }
    // Объявленная кодировка (koi8-r и подобные), иначе windows-1251 как в выгрузках ФНС.
    try { return new TextDecoder(declared || 'windows-1251').decode(bytes); } catch (e) { /* неизвестная метка */ }
    return new TextDecoder('windows-1251').decode(bytes);
  }
  function parseXmlBytes(src) { return parseXml(decodeText(src)); }

  function parseXml(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Файл не является корректным XML');
    const found = {};
    let year = null;
    const nodes = doc.getElementsByTagName('*');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      for (let a = 0; a < el.attributes.length; a++) {
        const at = el.attributes[a], nm = at.name.replace(/^.*:/, '');
        const val = at.value.replace(/\s/g, '').replace(',', '.');
        if (/^(ОтчетГод|ОтчГод|Год|Период)$/.test(nm) && /^\d{4}$/.test(at.value)) year = parseInt(at.value, 10);
        if (XML_MAP[nm] && /^-?\d+(\.\d+)?$/.test(val)) found[XML_MAP[nm]] = parseFloat(val);
        else if (E.LINE_BY_CODE[nm] && /^-?\d+(\.\d+)?$/.test(val)) found[nm] = parseFloat(val);
        if (/^(КодСтр|КодСтроки|Код)$/.test(nm) && E.LINE_BY_CODE[at.value]) {
          const vAttr = ['Значение', 'Сумма', 'Знач', 'Value'].map(k => el.getAttribute(k)).find(v => v !== null && v !== '');
          if (vAttr !== undefined) found[at.value] = parseFloat(String(vAttr).replace(/\s/g, '').replace(',', '.'));
        }
      }
      // <Строка Код="1110">123</Строка>
      const codeAttr = el.getAttribute && (el.getAttribute('Код') || el.getAttribute('КодСтр'));
      if (codeAttr && E.LINE_BY_CODE[codeAttr] && el.textContent && /^-?[\d\s.,]+$/.test(el.textContent.trim())) {
        found[codeAttr] = parseFloat(el.textContent.trim().replace(/\s/g, '').replace(',', '.'));
      }
    }
    const keys = Object.keys(found);
    if (!keys.length) throw new Error('В XML не найдено ни одной распознаваемой строки отчётности');
    return { data: found, year: year, count: keys.length };
  }
  function sampleXml(company, yearObj) {
    const d = E.normalize(yearObj.data);
    const inv = Object.keys(XML_MAP).filter(k => XML_MAP[k] && E.LINE_BY_CODE[XML_MAP[k]].input);
    const used = {};
    let attrs = '';
    inv.forEach(function (k) { const code = XML_MAP[k]; if (used[code]) return; used[code] = 1; attrs += ' ' + k + '="' + Math.round(d[code] || 0) + '"'; });
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Файл ИдФайл="NO_BUHOTCH_' + company.inn + '_' + yearObj.year + '" ВерсФорм="5.01" ВерсПрог="ФинСпектр 1.0">\n' +
      '  <Документ КНД="0710099" ОтчетГод="' + yearObj.year + '" ДатаДок="31.12.' + yearObj.year + '">\n' +
      '    <СвНП><НПЮЛ НаимОрг="' + esc(company.name).replace(/&quot;/g, '') + '" ИННЮЛ="' + esc(company.inn) + '"/></СвНП>\n' +
      '    <БухОтчетность>\n      <Баланс' + attrs + '/>\n    </БухОтчетность>\n  </Документ>\n</Файл>\n';
  }

  /* ------------------------------------------------------------------ XLSX */
  // Чтение .xlsx без зависимостей: разбираем ZIP-каталог, распаковываем записи через
  // DecompressionStream('deflate-raw') и вытаскиваем значения первого листа регуляркой.
  function unzip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= 0 && i >= u8.length - 65557; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Файл не является .xlsx (ZIP-заголовок не найден). Если это старый .xls, пересохраните его в Excel как «Книга Excel (.xlsx)»');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder('utf-8');
    const entries = {};
    for (let i = 0; i < count; i++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const nlen = dv.getUint16(p + 28, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      entries[name] = {
        method: dv.getUint16(p + 10, true),
        csize: dv.getUint32(p + 20, true),
        lho: dv.getUint32(p + 42, true)
      };
      p += 46 + nlen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    return {
      names: Object.keys(entries),
      bytes: function (name) {
        const e = entries[name];
        if (!e) return null;
        if (dv.getUint32(e.lho, true) !== 0x04034b50) throw new Error('Повреждённая запись архива: ' + name);
        const start = e.lho + 30 + dv.getUint16(e.lho + 26, true) + dv.getUint16(e.lho + 28, true);
        return { method: e.method, data: u8.subarray(start, start + e.csize) };
      }
    };
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream !== 'function') throw new Error('Браузер не умеет распаковывать .xlsx — нужен современный Chrome, Edge или Firefox');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  const unxml = s => String(s)
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  function colIndex(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) n = n * 26 + (ref.charCodeAt(i) - 64);
    return n - 1;
  }

  // Пустая строка в таблице строк (<si/> или <si><t></t></si>) тоже занимает
  // индекс. Если её пропустить, все следующие строки сдвигаются на одну —
  // и в книге «пропадают» коды строк, подписи годов и реквизиты.
  function parseSharedStrings(xml) {
    const shared = [];
    (xml.match(/<si\b[^>]*\/>|<si\b[^>]*>[\s\S]*?<\/si>/g) || []).forEach(function (si) {
      shared.push(unxml(cellRuns(si)));
    });
    return shared;
  }

  // Текст «богатой» ячейки: все куски <r><t>…</t></r> подряд, без фонетики.
  // Сноски Excel держит отдельным куском («г.» + «2»), поэтому куски склеиваем.
  function cellRuns(body) {
    const clean = String(body || '')
      .replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
      .replace(/<phoneticPr\b[^>]*\/>/g, '');
    const parts = clean.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || [];
    return parts.map(function (t) {
      return t.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, '');
    }).join('');
  }

  // Строки одного листа: массив массивов строк (пустые ячейки — '').
  // Ячейку ищем по её собственному открывающему тегу и закрывающему </c>:
  // внутри «богатой» ячейки есть самозакрытые теги (<rFont .../>, <color ... />),
  // и поиск по первому "/>" обрывал её, теряя текст из выгрузки ФНС.
  function sheetRows(xml, shared) {
    const rows = [];
    (xml.match(/<row\b[\s\S]*?<\/row>/g) || []).forEach(function (rowXml) {
      const cells = [];
      const cellTag = /<c\b([^>]*?)(\/?)>/g;
      let m;
      while ((m = cellTag.exec(rowXml))) {
        const attrs = m[1];
        let body = '';
        if (m[2] !== '/') {
          const end = rowXml.indexOf('</c>', cellTag.lastIndex);
          body = rowXml.slice(cellTag.lastIndex, end < 0 ? rowXml.length : end);
          cellTag.lastIndex = end < 0 ? rowXml.length : end + 4;
        }
        const ref = (attrs.match(/\br="([A-Z]+)\d+"/) || [])[1] || '';
        const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
        let val = '';
        if (type === 'inlineStr') {
          val = cellRuns(body);
        } else {
          const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          if (v !== undefined) val = type === 's' ? (shared[parseInt(v, 10)] || '') : v;
        }
        const idx = ref ? colIndex(ref) : cells.length;
        cells[idx >= 0 ? idx : cells.length] = unxml(val).trim();
      }
      rows.push(cells);
    });
    return rows;
  }

  // Все листы книги: [{ name, rows }]. Отчётность ФНС раскладывает баланс и ОФР
  // по разным листам, поэтому одного первого листа недостаточно.
  async function parseXlsxBook(buf) {
    const zip = unzip(buf);
    const dec = new TextDecoder('utf-8');
    async function readXml(name) {
      const f = zip.bytes(name);
      if (!f) return '';
      return dec.decode(f.method === 0 ? f.data : await inflateRaw(f.data));
    }
    const shared = parseSharedStrings(await readXml('xl/sharedStrings.xml'));
    const wb = await readXml('xl/workbook.xml');
    const rels = await readXml('xl/_rels/workbook.xml.rels');
    const relMap = {};
    (rels.match(/<Relationship\b[^>]*>/g) || []).forEach(function (tag) {
      const id = (tag.match(/\bId="([^"]*)"/) || [])[1];
      const target = (tag.match(/\bTarget="([^"]*)"/) || [])[1];
      if (id && target) relMap[id] = target;
    });
    function sheetPath(target) {
      let t = String(target || '').replace(/\\/g, '/');
      t = /^\/?xl\//.test(t) ? t.replace(/^\/?xl\//, '') : t.replace(/^\//, '');
      return 'xl/' + t.replace(/^\.\//, '');
    }
    const sheets = [];
    (wb.match(/<sheet\b[^>]*>/g) || []).forEach(function (tag) {
      const nm = (tag.match(/\bname="([^"]*)"/) || [])[1];
      const rid = (tag.match(/\br:id="([^"]*)"/) || [])[1];
      const target = rid && relMap[rid];
      if (!target) return;
      sheets.push({ name: unxml(nm || ''), path: sheetPath(target) });
    });
    if (!sheets.length) {
      zip.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
        .sort((a, b) => parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10))
        .forEach((path, i) => sheets.push({ name: 'Лист ' + (i + 1), path: path }));
    }
    if (!sheets.length) throw new Error('В файле нет листа Excel (папка xl/worksheets пуста)');
    const book = [];
    for (const sh of sheets) {
      const f = zip.bytes(sh.path);
      if (!f) continue;
      const xml = dec.decode(f.method === 0 ? f.data : await inflateRaw(f.data));
      book.push({ name: sh.name, rows: sheetRows(xml, shared) });
    }
    return book;
  }

  // Возвращает строки первого листа: массив массивов строк (пустые ячейки — '').
  async function parseXlsx(buf) {
    const book = await parseXlsxBook(buf);
    return book.length ? book[0].rows : [];
  }

  /* ------------------------------------------- отчётность ФНС / ГИР БО
     Формы «Бухгалтерский баланс» и «Отчёт о финансовых результатах»: строка
     содержит наименование, код строки (1150, 2110…) и значения по колонкам
     «На 31 декабря 2025 г.» / «За 2025 г.». Коды совпадают с кодами движка,
     поэтому достаточно разложить их в шаблон «Код | Показатель | годы». */

  // Коды строк форм: разделы I–V баланса (1100–1700), ОФР (2100–2500),
  // изменения капитала (3300–3600) и движение денежных средств (4100–4500).
  const REPORT_CODE = /^(1[0-7]\d{2}|2[1-5]\d{2}|3[3-6]\d{2}|4[1-5]\d{2})$/;

  function reportNum(raw) {
    if (raw === undefined || raw === null) return null;
    let t = String(raw).replace(/\u00a0/g, ' ').trim();
    if (!t || t === '-' || t === '—' || t === '–' || t === 'x' || t === 'X') return null;
    const neg = /^\(.*\)$/.test(t);
    t = t.replace(/[()]/g, '').replace(/\s/g, '').replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    const n = parseFloat(t);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  // Подпись колонки периода: «На 31 декабря 2025 г.2», «За 2025 г.», «2025»,
  // «31.12.2025» — сноски в конце подписи году не мешают.
  function isYearCell(text) {
    const t = String(text == null ? '' : text).replace(/\u00a0/g, ' ').trim();
    if (!t || t.length > 70) return false;
    if (!/(?:19|20)\d{2}/.test(t)) return false;
    return /^(на|за|по|после|до)(?![а-яёa-z])/i.test(t) ||
      /^(?:19|20)\d{2}\s*(?:г\.?)?$/i.test(t) ||
      /^\d{1,2}[.\s]/.test(t);
  }

  // Колонки с годами в строке заголовка формы: подпись периода → год колонки.
  function reportYearCols(row) {
    const seen = {}, out = [];
    (row || []).forEach(function (v, i) {
      const t = String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
      const m = isYearCell(t) && t.match(/(?:19|20)\d{2}/);
      const y = m ? parseInt(m[0], 10) : 0;
      if (y && !seen[y]) { seen[y] = 1; out.push({ i: i, year: y }); }
    });
    return out.length >= 2 ? out : [];
  }

  function cellText(row, i) {
    return String((row && row[i] != null) ? row[i] : '').trim();
  }

  function nextValue(row, i) {
    for (let j = i + 1; j < (row || []).length; j++) {
      const t = cellText(row, j);
      if (t && t !== '-' && t !== '—' && t !== '–') return t;
    }
    return '';
  }

  function reportCodeOf(text) {
    const t = String(text == null ? '' : text).replace(/[\s\u00a0'’"]/g, '');
    return REPORT_CODE.test(t) ? t : '';
  }

  function readReportRow(row, cols) {
    if (!row) return null;
    let ci = -1, code = '';
    for (let i = 0; i < row.length; i++) {
      const c = reportCodeOf(row[i]);
      if (!c) continue;
      if (cols.some(o => o.i === i)) continue;
      ci = i; code = c; break;
    }
    if (ci < 0) return null;
    const vals = {};
    cols.forEach(function (o) {
      const n = reportNum(row[o.i]);
      if (n !== null) vals[o.year] = n;
    });
    if (!Object.keys(vals).length) {
      // Вложенные строки пояснений сдвинуты: берём числа после кода подряд.
      const nums = [];
      for (let i = ci + 1; i < row.length && nums.length < cols.length; i++) {
        const n = reportNum(row[i]);
        if (n !== null) nums.push(n);
      }
      nums.forEach(function (n, k) { if (cols[k]) vals[cols[k].year] = n; });
    }
    return Object.keys(vals).length ? { code: code, vals: vals } : null;
  }

  // Заголовок листа: строка с двумя и более годами. Явные подписи периодов
  // («На 31 декабря…», «За …») надёжнее, поэтому такие строки в приоритете.
  function reportHeadRow(rows) {
    let fallback = null;
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const cols = reportYearCols(rows[i]);
      if (!cols.length) continue;
      if (cols.some(o => /^(на|за|по)(?![а-яёa-z])/i.test(cellText(rows[i], o.i)))) return { idx: i, cols: cols };
      if (!fallback) fallback = { idx: i, cols: cols };
    }
    return fallback;
  }

  const META_LABEL = /^(инн|кпп|огрн|огрнип|окпо|оквэд|нет|да)(?![а-яёa-z])/i;

  function metaValue(rows, ri, ci) {
    const right = nextValue(rows[ri], ci);
    if (right && !META_LABEL.test(right)) return right;
    for (let k = ri + 1; k < Math.min(rows.length, ri + 3); k++) {
      const t = cellText(rows[k], ci);
      if (t && !META_LABEL.test(t)) return t;
    }
    return right || '';
  }

  // Значение реквизита без разделителей: «231 001 001» → «231001001».
  // Номер может стоять в самой подписи («КПП   231001001») или справа от неё.
  function metaDigits(rows, ri, ci, len) {
    const same = /(\d[\d\s\u00a0]{4,})\s*$/.exec(cellText(rows, ri, ci));
    const val = String(same ? same[1] : metaValue(rows, ri, ci)).replace(/\D/g, '');
    return len && val.length !== len ? '' : val;
  }
  function metaText(rows, ri, ci) {
    const val = String(metaValue(rows, ri, ci)).replace(/\s+/g, ' ').trim();
    return /^[-—–]+$/.test(val) ? '' : val;
  }
  // ОКОПФ выгрузки: «12300 Общества с ограниченной ответственностью».
  function formOfOkopf(text) {
    const t = String(text || '');
    if (/12247|публичн\w*\s+акционерн/i.test(t)) return 'ПАО';
    if (/12267|акционерн\w*\s+общество/i.test(t)) return 'АО';
    if (/12300|ограниченной\s+ответственност/i.test(t)) return 'ООО';
    return '';
  }
  // «Тыс. руб.» в отчёте — множитель к рублям, в которых работает движок.
  function unitScale(text) {
    const t = String(text || '').toLowerCase();
    if (/тыс\.?\s*(руб|₽)/.test(t)) return 1000;
    if (/млн\.?\s*(руб|₽)/.test(t)) return 1000000;
    return 0;
  }
  // Регион из адреса: «350000, Краснодарский край, г. Краснодар…» → «Краснодарский край».
  const REGION_PART = /(край|область|республика|автономн\w*\s+округ|москва|санкт-петербург|севастополь)/i;
  function regionOf(address) {
    const parts = String(address || '').split(',');
    for (let i = 0; i < parts.length; i++) {
      const t = parts[i].replace(/\d{5,6}/g, '').replace(/^(?:г\.\s*о\.|г\.)\s*/i, '').trim();
      if (t && REGION_PART.test(t)) return t;
    }
    return '';
  }
  // Реквизиты компании: значение может стоять справа от подписи (выгрузка ГИР БО)
  // или под ней. Подписи раздела «Наименование показателя» пропускаем.
  function collectMeta(rows, meta) {
    rows.forEach(function (row, ri) {
      (row || []).forEach(function (v, ci) {
        const t = cellText(row, ci).replace(/\u00a0/g, ' ');
        if (!t || t.length > 90) return;
        if (!meta.name && /^(полное\s+)?наименование(?![а-яёa-z])/i.test(t) && !/показател|строк|раздел/i.test(t)) {
          const val = metaValue(rows, ri, ci);
          if (val && /[а-яёa-z]/i.test(val) && !/^(наименование|организации|юридического)/i.test(val)) meta.name = val;
        }
        if (!meta.inn && /^инн(?![а-яёa-z])/i.test(t)) {
          const same = /^инн\D*(\d{10}|\d{12})\s*$/i.exec(t);
          if (same) meta.inn = same[1];
          else {
            const val = String(metaValue(rows, ri, ci)).replace(/\D/g, '');
            if (val.length === 10 || val.length === 12) meta.inn = val;
          }
        }
        if (!meta.kpp && /^кпп(?![а-яёa-z])/i.test(t)) meta.kpp = metaDigits(rows, ri, ci, 9);
        if (!meta.ogrn && /^огрн(?:\s*\/\s*огрнип)?(?![а-яёa-z])/i.test(t)) {
          const val = metaDigits(rows, ri, ci);
          if (val.length === 13 || val.length === 15) meta.ogrn = val;
        }
        if (!meta.okpo && /^(?:код\s+по\s+)?окпо(?![а-яёa-z])/i.test(t)) meta.okpo = metaDigits(rows, ri, ci, 8);
        if (!meta.okved && /^(?:код\s+по\s+)?оквэд\d?(?![а-яёa-z])/i.test(t)) {
          const val = metaText(rows, ri, ci);
          if (/^\d{2}(?:\.\d{1,3}){0,3}$/.test(val)) meta.okved = val;
        }
        if (!meta.address && /^(?:местонахождение|адрес)(?![а-яёa-z])/i.test(t)) {
          meta.address = metaText(rows, ri, ci);
          if (meta.address) meta.region = meta.region || regionOf(meta.address);
        }
        if (!meta.form && /организационно-правовая\s+форма/i.test(t)) meta.form = formOfOkopf(metaText(rows, ri, ci));
        if (!meta.scale && /^единица\s+измерения/i.test(t)) meta.scale = unitScale(metaText(rows, ri, ci));
      });
    });
  }

  // Код строки, который движок примет при импорте: вводимая строка формы
  // (1150, 2110…) или дополнительный показатель шаблона (x_amort…).
  function knownCode(code) {
    const raw = String(code == null ? '' : code).trim();
    if (raw.slice(0, 2) === 'x_') return E.EXTRAS.some(x => x.key === raw.slice(2));
    return !!(E.LINE_BY_CODE[raw] && E.LINE_BY_CODE[raw].input);
  }

  // Шаблон ФинСпектр «Код | Показатель | 2023 | 2024»: строка заголовка с годами
  // в любой подписи («2024», «2024 год», «на 31.12.2024») и строка с известным
  // кодом под ней. Лист «Сведения об организации» из выгрузки ФНС не подходит:
  // в нём нет строк отчётности с кодом.
  function parseTemplate(book) {
    for (const sheet of (book || [])) {
      const rows = (sheet && sheet.rows) || [];
      for (let i = 0; i < Math.min(rows.length, 40); i++) {
        const head = (rows[i] || []).map(v => String(v == null ? '' : v).trim());
        if (!E.yearColumns(head).length) continue;
        const data = rows.slice(i + 1);
        if (!data.some(r => knownCode(r && r[0]))) continue;
        return { sheet: sheet.name || '', head: head, rows: data };
      }
    }
    return null;
  }

  function parseReport(book) {
    const meta = { name: '', inn: '', kpp: '', ogrn: '', okpo: '', okved: '', address: '', region: '', form: '', scale: 0 };
    const codes = {};
    const years = {};
    const sheets = [];
    const stats = [];
    (book || []).forEach(function (sheet) {
      const rows = (sheet && sheet.rows) || [];
      collectMeta(rows, meta);
      const head = reportHeadRow(rows);
      if (!head) return;
      let found = 0;
      rows.slice(head.idx + 1).forEach(function (row) {
        const r = readReportRow(row, head.cols);
        if (!r) return;
        found++;
        const dst = codes[r.code] || (codes[r.code] = {});
        Object.keys(r.vals).forEach(function (y) { if (dst[y] === undefined) dst[y] = r.vals[y]; });
      });
      // Сколько строк разобрано на каждом листе: видно, что перенеслось, а что нет.
      stats.push({ name: sheet.name || '', rows: found, total: rows.length });
      // Годы берём только с листов, где действительно разобраны строки отчётности:
      // даты на служебных листах не должны попадать в набор периодов.
      if (!found) return;
      sheets.push(sheet.name || '');
      head.cols.forEach(function (o) { years[o.year] = 1; });
    });
    return {
      meta: meta,
      years: Object.keys(years).map(Number).sort((a, b) => a - b),
      codes: codes,
      forms: sheets.length,
      sheets: sheets,
      stats: stats
    };
  }

  // Приращение ответа из одной строки потока: Ollama отдаёт NDJSON
  // ({"message":{"content":"…"}}), OpenAI-совместимые серверы — SSE
  // ("data: {…}", конец потока — "data: [DONE]"). Мусор и пустые строки — пустая строка.
  function streamDelta(line) {
    let t = String(line == null ? '' : line).trim();
    if (!t) return '';
    if (t.slice(0, 5) === 'data:') t = t.slice(5).trim();
    if (!t || t === '[DONE]' || t[0] !== '{') return '';
    let d;
    try { d = JSON.parse(t); } catch (e) { return ''; }
    if (d.message && typeof d.message.content === 'string') return d.message.content;
    const choice = (d.choices && d.choices[0]) || null;
    const part = choice && (choice.delta || choice.message);
    return (part && typeof part.content === 'string') ? part.content : '';
  }

  root.FinLib = {
    readPalette: readPalette, get PAL() { return PAL; }, PAL_LIGHT: PAL_LIGHT, withPalette: withPalette, esc: esc, fmt: fmt, compact: compact,
    unitName: unitName, toUnits: toUnits, tip: tip, TIPS: TIPS, icon: icon,
    barChart: barChart, lineChart: lineChart, radarChart: radarChart, stackedChart: stackedChart,
    waterfall: waterfall, gauge: gauge, spark: spark, emptyChart: emptyChart,
    zipStore: zipStore, download: download, buildDocx: buildDocx, svgToPng: svgToPng,
    parseXml: parseXml, parseXmlBytes: parseXmlBytes, decodeText: decodeText, sampleXml: sampleXml, XML_MAP: XML_MAP,
    parseXlsx: parseXlsx, parseXlsxBook: parseXlsxBook, parseReport: parseReport, parseTemplate: parseTemplate, knownCode: knownCode, unzip: unzip,
    streamDelta: streamDelta
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
