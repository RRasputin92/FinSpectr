/* ============================================================================
   ФинСпектр · управленческий анализ
   ----------------------------------------------------------------------------
   Слой данных модуля: целевые KPI (показатель, цель, период, ЦФО), рычаги
   DuPont, методы прогноза и чистые функции прогнозирования. Модуль читает
   результаты Модулей 1–2 и ничего в них не меняет: числа РСБУ остаются
   прежними, сценарий и рычаги живут только в интерфейсе.
   ========================================================================== */
(function (root) {
  'use strict';

  /* Целевые KPI: target — [нижняя, верхняя] граница, null = без границы.
     dir: high — не ниже цели, low — не выше цели, range — коридор.
     source: откуда берётся факт — реестр коэффициентов или экономический слой. */
  const MGMT_KPIS = [
    { id: 'roe', grp: 'prof', name: 'Рентабельность собственного капитала', short: 'ROE', unit: '%', dir: 'high', target: [15, null], cfo: 'Собственники', period: 'год', source: { kind: 'ratio', id: 'roe' },
      note: 'Главный целевой показатель для собственников: чистая прибыль на среднегодовой капитал.' },
    { id: 'ros', grp: 'prof', name: 'Рентабельность продаж', short: 'ROS', unit: '%', dir: 'high', target: [8, null], cfo: 'Коммерция', period: 'год', source: { kind: 'ratio', id: 'ros' },
      note: 'Итоговая маржа: сколько чистой прибыли остаётся с каждого рубля выручки.' },
    { id: 'ctl', grp: 'liq', name: 'Текущая ликвидность', short: 'К тл', unit: 'x', dir: 'range', target: [1.5, 2.5], cfo: 'Финансы', period: 'год', source: { kind: 'ratio', id: 'ctl' },
      note: 'Коридор покрытия краткосрочных обязательств оборотными активами.' },
    { id: 'autonomy', grp: 'stab', name: 'Автономия', short: 'К авт', unit: 'x', dir: 'high', target: [0.5, null], cfo: 'Финансы', period: 'год', source: { kind: 'ratio', id: 'autonomy' },
      note: 'Доля имущества, сформированного собственным капиталом.' },
    { id: 'debtEbitda', grp: 'stab', name: 'Долг / EBITDA', short: 'Д/EBITDA', unit: 'x', dir: 'low', target: [null, 3], cfo: 'Казначейство', period: 'год', source: { kind: 'ratio', id: 'debtEbitda' },
      note: 'Банковский ковенант: комфортная долговая нагрузка — не выше 3,0.' },
    { id: 'icr', grp: 'stab', name: 'Покрытие процентов', short: 'ICR', unit: 'x', dir: 'high', target: [3, null], cfo: 'Финансы', period: 'год', source: { kind: 'ratio', id: 'icr' },
      note: 'EBIT / проценты к уплате: запас по обслуживанию долга.' },
    { id: 'safetyMargin', grp: 'flow', name: 'Запас финансовой прочности', short: 'ЗФП', unit: '%', dir: 'high', target: [20, null], cfo: 'Производство', period: 'год', source: { kind: 'ratio', id: 'safetyMargin' },
      note: 'Сколько процентов выручки можно потерять до операционного убытка.' },
    { id: 'assetTurn', grp: 'act', name: 'Оборачиваемость активов', short: 'К об А', unit: 'x', dir: 'high', target: [0.9, null], cfo: 'Управление', period: 'год', source: { kind: 'ratio', id: 'assetTurn' },
      note: 'Выручка на рубль активов: интенсивность использования имущества.' },
    { id: 'vaShare', grp: 'eco', name: 'Доля добавленной стоимости', short: 'ДС / выручка', unit: '%', dir: 'high', target: [30, null], cfo: 'Производство', period: 'год', source: { kind: 'econ', id: 'vaShare' },
      note: 'Часть выручки, остающаяся после материальных затрат; оценка из экономического модуля.' },
    { id: 'materialReturn', grp: 'eco', name: 'Материалоотдача', short: 'выручка / материалы', unit: 'x', dir: 'high', target: [2, null], cfo: 'Снабжение', period: 'год', source: { kind: 'econ', id: 'materialReturn' },
      note: 'Выручка на рубль материальных затрат: отдача закупок и нормирования.' }
  ];

  /* Рычаги управляемого DuPont: каждый задаётся в процентах к фактическому
     значению, 100 % — факт. */
  const MGMT_LEVERS = [
    { id: 'margin', name: 'Чистая маржа', short: 'Маржа', hint: 'Цена, структура затрат и налоги' },
    { id: 'turn', name: 'Оборачиваемость активов', short: 'Оборачиваемость', hint: 'Скорость использования имущества' },
    { id: 'lev', name: 'Мультипликатор капитала', short: 'Рычаг', hint: 'Доля заёмного финансирования' }
  ];

  const FORECAST_METHODS = [
    { id: 'trend', name: 'Линейный тренд', short: 'Тренд', hint: 'Прямая по фактическим периодам: устойчивое направление без сезонности.' },
    { id: 'sma', name: 'Скользящее среднее', short: 'Среднее', hint: 'Среднее последних трёх периодов: сглаживает выбросы, но запаздывает.' },
    { id: 'exp', name: 'Экспоненциальное сглаживание', short: 'Экспонента', hint: 'Больший вес свежим данным плюс дрейф за весь период.' }
  ];

  /* Применяет рычаги к фактическому разложению ROE.
     margin — в процентах, turn и lev — в разах; возвращает те же единицы. */
  function applyDupontLevers(base, levers) {
    if (!base) return null;
    const l = levers || {};
    const k = function (id) {
      const v = l[id];
      return (v === undefined || v === null || !isFinite(v)) ? 100 : v;
    };
    const margin = base.margin * k('margin') / 100;
    const turn = base.turn * k('turn') / 100;
    const lev = base.lev * k('lev') / 100;
    return { margin: margin, turn: turn, lev: lev, roe: margin * turn * lev };
  }

  /* Прогноз ряда на periods периодов вперёд. Возвращает [] если истории
     меньше двух точек — без двух наблюдений тренд не определить. */
  function forecastSeries(values, periods, method) {
    const clean = (Array.isArray(values) ? values : []).filter(function (v) {
      return v !== null && v !== undefined && isFinite(v);
    });
    const n = clean.length;
    const h = Math.max(1, Math.round(periods) || 1);
    if (n < 2) return [];
    const out = [];

    if (method === 'sma') {
      const win = Math.min(3, n);
      const hist = clean.slice();
      for (let i = 0; i < h; i++) {
        const tail = hist.slice(-win);
        const avg = tail.reduce(function (a, b) { return a + b; }, 0) / tail.length;
        out.push(avg);
        hist.push(avg);
      }
    } else if (method === 'exp') {
      const alpha = 0.4;
      let s = clean[0];
      for (let i = 1; i < n; i++) s = alpha * clean[i] + (1 - alpha) * s;
      const drift = (clean[n - 1] - clean[0]) / (n - 1);
      for (let i = 1; i <= h; i++) out.push(s + drift * i);
    } else {
      // Линейная регрессия по номеру периода, t = 0…n−1.
      const t0 = (n - 1) / 2;
      const mean = clean.reduce(function (a, b) { return a + b; }, 0) / n;
      let sxy = 0, sxx = 0;
      clean.forEach(function (v, i) {
        const t = i - t0;
        sxy += t * v;
        sxx += t * t;
      });
      const slope = sxx ? sxy / sxx : 0;
      const intercept = mean - slope * t0;
      for (let i = 1; i <= h; i++) out.push(intercept + slope * (n - 1 + i));
    }

    return out.map(function (v) { return isFinite(v) ? v : null; });
  }

  const api = {
    MGMT_KPIS: MGMT_KPIS,
    MGMT_LEVERS: MGMT_LEVERS,
    FORECAST_METHODS: FORECAST_METHODS,
    applyDupontLevers: applyDupontLevers,
    forecastSeries: forecastSeries
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinManagement = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
