/* ============================================================================
   ФинСпектр · анализ чувствительности
   ----------------------------------------------------------------------------
   Слой чистой математики для управленческого контура: двумерная таблица
   «цена × объём», tornado-вклад сценарных рычагов и точка безубыточности с
   запасом финансовой прочности. Модуль не знает ни о состоянии интерфейса,
   ни о реестре рычагов: пересчёт приходит колбэком solve(overrides), который
   возвращает { np, ebitda } для сценария. Поэтому одна и та же математика
   работает и на движке, и на синтетических данных в тестах.
   ========================================================================== */
(function (root) {
  'use strict';

  /* Шаги сетки: проценты к факту. 100 % — отчётные цена и объём. */
  const PRICE_STEPS = [90, 95, 100, 105, 110];
  const VOLUME_STEPS = [90, 95, 100, 105, 110];
  /* Плечо tornado по умолчанию: ±10 % к факту. */
  const SHIFT = 10;
  /* Строки, без которых сетка, tornado и безубыточность считаются по нулям:
     2400 раскрывается до всех вводимых строк ОФР, амортизация нужна EBITDA. */
  const NEED = { c: ['2400'], e: ['amort'] };

  const num = function (v, dflt) { return (typeof v === 'number' && isFinite(v)) ? v : dflt; };
  const clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };

  /* ------------------------------------------------- сетка «цена × объём» */
  /* solve({ price, volume }) → { np, ebitda }. Строки — объём, столбцы — цена. */
  function priceVolumeGrid(solve, prices, volumes) {
    const ps = prices || PRICE_STEPS, vs = volumes || VOLUME_STEPS;
    const np = [], ebitda = [];
    vs.forEach(function (v) {
      const rowNp = [], rowEbitda = [];
      ps.forEach(function (p) {
        const r = solve({ price: p, volume: v });
        rowNp.push(r.np);
        rowEbitda.push(r.ebitda);
      });
      np.push(rowNp);
      ebitda.push(rowEbitda);
    });
    return { prices: ps.slice(), volumes: vs.slice(), np: np, ebitda: ebitda };
  }

  /* --------------------------------------------------------------- tornado */
  /* levers: [{ key, label, neutral? }]. Для каждого рычага берётся сдвиг
     ±shift процентов к факту при прочих нейтральных; вклад — отклонение ЧП
     и EBITDA от базового сценария. Строки сортируются по силе влияния на ЧП. */
  function tornado(levers, shift, solve) {
    const st = num(shift, SHIFT);
    const base = solve({});
    const rows = (levers || []).map(function (l) {
      const n = l.neutral === undefined ? 100 : l.neutral;
      const up = solve(buildOver(l.key, n + st));
      const down = solve(buildOver(l.key, n - st));
      const npUp = up.np - base.np, npDown = down.np - base.np;
      const ebitdaUp = up.ebitda - base.ebitda, ebitdaDown = down.ebitda - base.ebitda;
      return {
        key: l.key, label: l.label,
        npUp: npUp, npDown: npDown, ebitdaUp: ebitdaUp, ebitdaDown: ebitdaDown,
        npHigh: Math.max(npUp, npDown), npLow: Math.min(npUp, npDown),
        ebitdaHigh: Math.max(ebitdaUp, ebitdaDown), ebitdaLow: Math.min(ebitdaUp, ebitdaDown),
        swing: Math.abs(npUp - npDown), swingEbitda: Math.abs(ebitdaUp - ebitdaDown)
      };
    });
    rows.sort(function (x, y) { return y.swing - x.swing || y.swingEbitda - x.swingEbitda; });
    return rows;
  }
  function buildOver(key, value) {
    const o = {};
    o[key] = value;
    return o;
  }

  /* --------------------------------------------------- безубыточность/ЗФП */
  /* Затраты делятся на переменную и постоянную часть по varShare. Выручка и
     переменные затраты масштабируются ценой и объёмом так же, как в сценарии;
     постоянные затраты от объёма не зависят. Возвращает точку безубыточности
     в деньгах, безубыточный объём в процентах к базовому, маржинальность и
     запас финансовой прочности. При неположительном маржинальном доходе
     точка безубыточности не достигается — поля null. */
  function breakeven(o) {
    const src = o || {};
    const price = num(src.price, 100) / 100;
    const volume = num(src.volume, 100) / 100;
    const v = clamp(num(src.varShare, 60), 0, 100) / 100;
    const sales = num(src.sales, 0);
    const costs = num(src.costs, 0);
    const revenue = sales * price * volume;
    const variable = costs * v * volume;
    const fixed = costs * (1 - v);
    const contribution = revenue - variable;
    const out = {
      revenue: revenue, variable: variable, fixed: fixed, contribution: contribution,
      cmRatio: null, beRevenue: null, beVolume: null, safety: null, reachable: false
    };
    if (!(revenue > 0) || !(contribution > 0)) return out;
    const cmRatio = contribution / revenue;
    const beRevenue = fixed / cmRatio;
    /* Маржинальный доход на единицу базового объёма: fixed / perUnit даёт
       безубыточный объём в долях базового, даже когда объём сдвинут. */
    const perUnit = sales * price - costs * v;
    out.cmRatio = cmRatio * 100;
    out.beRevenue = beRevenue;
    out.beVolume = perUnit > 0 ? fixed / perUnit * 100 : null;
    out.safety = (revenue - beRevenue) / revenue * 100;
    out.reachable = true;
    return out;
  }

  const api = {
    PRICE_STEPS: PRICE_STEPS,
    VOLUME_STEPS: VOLUME_STEPS,
    SHIFT: SHIFT,
    NEED: NEED,
    priceVolumeGrid: priceVolumeGrid,
    tornado: tornado,
    breakeven: breakeven
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinSensitivity = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
