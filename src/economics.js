/* ============================================================================
   ФинСпектр · экономический анализ
   ----------------------------------------------------------------------------
   Слой данных модуля: группы показателей, их метаданные и чистые формулы
   контекста года. Показатели читают те же строки форм №1–№2, что и
   коэффициенты, и ничего в них не меняют: числа РСБУ остаются прежними.
   Добавленная стоимость оценивается как выручка минус материальные затраты,
   а материальные затраты — как себестоимость без амортизации, потому что
   оплата труда в формах отчётности отдельной строкой не выделена.
   ========================================================================== */
(function (root) {
  'use strict';

  const ECON_GROUPS = [
    { id: 'va', name: 'Добавленная стоимость', color: 'cyan', hint: 'Сколько стоимости компания создаёт сверх потреблённых ресурсов' },
    { id: 'res', name: 'Эффективность ресурсов', color: 'violet', hint: 'Отдача материалов, амортизации и активов' },
    { id: 'prod', name: 'Производительность', color: 'green', hint: 'Выпуск и прибыль на работника, динамика добавленной стоимости' }
  ];

  /* unit: thous — тыс. ₽; % — проценты; x — разы; rub — тыс. ₽/чел.
     dir: high — больше лучше, low — меньше лучше. */
  const ECON_INDICATORS = [
    /* ------------------------------------------------- добавленная стоимость */
    { id: 'va', grp: 'va', name: 'Добавленная стоимость', short: 'ДС', unit: 'thous', dir: 'high', formula: 'va',
      need: { c: ['2110', '2120'], e: ['amort'] },
      note: 'Выручка минус материальные затраты. Материальные затраты оценены как себестоимость без амортизации: оплата труда и прочие элементы в формах №1–№2 не выделены.' },
    { id: 'vaShare', grp: 'va', name: 'Доля добавленной стоимости в выручке', short: 'ДС / выручка', unit: '%', dir: 'high', formula: 'vaShare',
      need: { c: ['2110', '2120'], e: ['amort'] },
      note: 'Какая часть выручки остаётся после промежуточного потребления. Чем ниже доля, тем выше материалоёмкость производства.' },
    { id: 'vaProfit', grp: 'va', name: 'Прибыль от продаж в добавленной стоимости', short: 'прибыль / ДС', unit: '%', dir: 'high', formula: 'vaProfit',
      need: { c: ['2110', '2120', '2200'], e: ['amort'] },
      note: 'Доля созданной стоимости, которая осталась прибылью от продаж после оплаты труда и прочих затрат, не выделенных в отчётности.' },
    { id: 'vaPerCosts', grp: 'va', name: 'Добавленная стоимость на 1 ₽ затрат', short: 'ДС / затраты', unit: 'x', dir: 'high', formula: 'vaPerCosts',
      need: { c: ['2110', '2120', '2210', '2220'], e: ['amort'] },
      note: 'Затраты — себестоимость продаж, коммерческие и управленческие расходы вместе.' },

    /* ------------------------------------------------- эффективность ресурсов */
    { id: 'material', grp: 'res', name: 'Материальные затраты (оценка)', short: 'материалы', unit: 'thous', dir: 'low', formula: 'material',
      need: { c: ['2120'], e: ['amort'] },
      note: 'Себестоимость продаж без амортизации: амортизация не является промежуточным потреблением и в добавленную стоимость входит.' },
    { id: 'materialReturn', grp: 'res', name: 'Материалоотдача', short: 'выручка / материалы', unit: 'x', dir: 'high', formula: 'materialReturn',
      need: { c: ['2110', '2120'], e: ['amort'] },
      note: 'Сколько выручки приносит 1 ₽ материальных затрат.' },
    { id: 'materialShare', grp: 'res', name: 'Материалоёмкость', short: 'материалы / выручка', unit: '%', dir: 'low', formula: 'materialShare',
      need: { c: ['2110', '2120'], e: ['amort'] },
      note: 'Обратный показатель материалоотдачи: доля материалов в выручке.' },
    { id: 'amortReturn', grp: 'res', name: 'Амортизациоотдача', short: 'выручка / амортизация', unit: 'x', dir: 'high', formula: 'amortReturn',
      need: { c: ['2110'], e: ['amort'] },
      note: 'Требует заполненной амортизации за год: без неё показатель не рассчитывается.' },
    { id: 'vaPerAsset', grp: 'res', name: 'Добавленная стоимость на 1 ₽ активов', short: 'ДС / активы', unit: 'x', dir: 'high', formula: 'vaPerAsset',
      need: { c: ['2110', '2120', '1600'], p: ['1600'], e: ['amort'] },
      note: 'Активы берутся средней за год величиной — так же, как в коэффициентах рентабельности.' },

    /* -------------------------------------------------------- производительность */
    { id: 'vaPerHead', grp: 'prod', name: 'Добавленная стоимость на работника', short: 'ДС / чел.', unit: 'rub', dir: 'high', formula: 'vaPerHead',
      need: { c: ['2110', '2120'], e: ['amort', 'headcount'] },
      note: 'Требует среднесписочной численности за год; без неё показатель не рассчитывается.' },
    { id: 'profitPerHead', grp: 'prod', name: 'Прибыль на работника', short: 'прибыль / чел.', unit: 'rub', dir: 'high', formula: 'profitPerHead',
      need: { c: ['2400'], e: ['headcount'] },
      note: 'Чистая прибыль на одного работника: связывает результат периода с численностью.' },
    { id: 'vaGrowth', grp: 'prod', name: 'Темп роста добавленной стоимости', short: 'Δ ДС', unit: '%', dir: 'high', formula: 'vaGrowth',
      need: { c: ['2110', '2120'], p: ['2110', '2120'], e: ['amort'] },
      note: 'Цепной темп к предыдущему году; для первого периода не рассчитывается.' }
  ];

  /* Формулы — чистые функции контекста года (c) и массива контекстов (all).
     Помощники num/div/pct передаёт ядро, собственных копий здесь нет. */
  function createEconFormulas(h) {
    const num = h.num, div = h.div, pct = h.pct;
    const material = c => Math.max(0, num(c.cogs) - num(c.amort));
    const va = c => num(c.sales) - material(c);
    return {
      va: c => va(c),
      vaShare: c => pct(div(va(c), c.sales)),
      vaProfit: c => va(c) > 0 ? pct(div(c.op, va(c))) : null,
      vaPerCosts: c => div(va(c), c.costs),
      material: c => material(c),
      materialReturn: c => div(c.sales, material(c)),
      materialShare: c => pct(div(material(c), c.sales)),
      amortReturn: c => num(c.amort) > 0 ? div(c.sales, c.amort) : null,
      vaPerAsset: c => div(va(c), c.Aavg),
      vaPerHead: c => c.headcount > 0 ? div(va(c), c.headcount) : null,
      profitPerHead: c => c.headcount > 0 ? div(c.np, c.headcount) : null,
      vaGrowth: function (c, all) {
        const prev = all && c.idx > 0 ? all[c.idx - 1] : null;
        if (!prev) return null;
        const base = va(prev);
        return base > 0 ? pct(va(c) / base - 1) : null;
      }
    };
  }

  const api = {
    ECON_GROUPS: ECON_GROUPS,
    ECON_INDICATORS: ECON_INDICATORS,
    createEconFormulas: createEconFormulas
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinEconomics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
