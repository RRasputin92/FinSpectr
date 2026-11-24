/* ============================================================================
   ФинСпектр · стандарты отчётности и маппинг статей
   ----------------------------------------------------------------------------
   Слой данных без функций: перечень стандартов, статьи МСФО, их связь со
   строками РСБУ (код + знак) и перечень оценочных пересчётов.
   Маппинг не меняет числа РСБУ: сумма статьи МСФО собирается из тех же строк,
   а способ переноса говорит, нужна ли профессиональная корректировка.
   ========================================================================== */
(function (root) {
  'use strict';

  const STANDARDS = [
    {
      id: 'rsbu', name: 'РСБУ',
      full: 'Российские стандарты бухгалтерского учёта',
      basis: 'Формы №1–№5, приказ Минфина России №66н'
    },
    {
      id: 'ifrs', name: 'МСФО',
      full: 'Международные стандарты финансовой отчётности',
      basis: 'IAS 1, IFRS 9, IFRS 15, IFRS 16, IAS 2, IAS 12, IAS 16'
    }
  ];

  /* Способы переноса: 1:1 — без поправок, Σ — агрегация строк, ≈ — оценка. */
  const IFRS_METHODS = {
    direct: { name: 'Прямой перенос', short: '1:1' },
    aggregate: { name: 'Агрегация', short: 'Σ' },
    estimated: { name: 'Оценочный пересчёт', short: '≈' }
  };

  const IFRS_STATEMENTS = [
    { id: 'assets', name: 'Активы', hint: 'IAS 1.54 — классификация по ликвидности', total: 'totalAssets' },
    { id: 'equity', name: 'Капитал и обязательства', hint: 'IAS 1.54, 1.78 — капитал отдельно от обязательств', total: 'totalEquityLiabilities' },
    { id: 'pnl', name: 'Отчёт о прибылях и убытках', hint: 'IAS 1.82 — расходы показываются со знаком минус', total: 'netProfit' },
    { id: 'oci', name: 'Прочий совокупный доход', hint: 'IAS 1.82A, 1.91 — статьи, не относимые на прибыль', total: 'totalComprehensive' }
  ];

  /* src: строки РСБУ, из которых собирается статья; sign −1 меняет знак
     (в РСБУ расходы хранятся положительными). Пустой src — строки-аналога
     в РСБУ нет, значение появится только после оценочного пересчёта. */
  const IFRS_LINES = [
    /* ------------------------------------------------------------- активы */
    { id: 'ppe', stmt: 'assets', name: 'Основные средства', ref: 'IAS 16.73', method: 'estimated', src: [{ code: '1150', sign: 1 }], note: 'В РСБУ — по первоначальной стоимости; МСФО допускает переоценку и компонентный учёт.' },
    { id: 'intangibles', stmt: 'assets', name: 'Нематериальные активы и НИОКР', ref: 'IAS 38.118', method: 'aggregate', src: [{ code: '1110', sign: 1 }, { code: '1120', sign: 1 }], note: 'НМА и результаты разработок объединяются в одну статью.' },
    { id: 'investmentProperty', stmt: 'assets', name: 'Инвестиционная недвижимость', ref: 'IAS 40.76', method: 'estimated', src: [{ code: '1160', sign: 1 }], note: 'В РСБУ — доходные вложения по первоначальной стоимости; МСФО допускает справедливую стоимость.' },
    { id: 'investments', stmt: 'assets', name: 'Финансовые вложения (долгосрочные)', ref: 'IFRS 9.4.1', method: 'estimated', src: [{ code: '1170', sign: 1 }], note: 'Классификация и оценка по IFRS 9 отличаются от РСБУ: возможна амортизированная стоимость.' },
    { id: 'deferredTaxAsset', stmt: 'assets', name: 'Отложенные налоговые активы', ref: 'IAS 12.70', method: 'estimated', src: [{ code: '1180', sign: 1 }], note: 'В МСФО сальдируется с отложенным обязательством в пределах одного налогового органа.' },
    { id: 'inventories', stmt: 'assets', name: 'Запасы', ref: 'IAS 2.36', method: 'estimated', src: [{ code: '1210', sign: 1 }], note: 'IAS 2 запрещает LIFO и требует распределения накладных расходов иного состава.' },
    { id: 'vatReceivable', stmt: 'assets', name: 'НДС к возмещению', ref: 'IAS 1.54', method: 'direct', src: [{ code: '1220', sign: 1 }], note: 'Переносится без поправок.' },
    { id: 'tradeReceivables', stmt: 'assets', name: 'Дебиторская задолженность покупателей', ref: 'IFRS 9.5.5', method: 'estimated', src: [{ code: '1230', sign: 1 }], note: 'В МСФО резерв считается по модели ожидаемых кредитных убытков (ECL), в РСБУ — по правилам бухучёта.' },
    { id: 'cash', stmt: 'assets', name: 'Денежные средства и эквиваленты', ref: 'IAS 7.45', method: 'aggregate', src: [{ code: '1240', sign: 1 }, { code: '1250', sign: 1 }], note: 'Краткосрочные вложения и деньги объединяются в один эквивалент.' },
    { id: 'otherAssets', stmt: 'assets', name: 'Прочие активы', ref: 'IAS 1.112', method: 'aggregate', src: [{ code: '1190', sign: 1 }, { code: '1260', sign: 1 }], note: 'Прочие внеоборотные и оборотные активы без детализации.' },
    { id: 'totalAssets', stmt: 'assets', name: 'Итого активы', ref: 'IAS 1.55', method: 'direct', src: [{ code: '1600', sign: 1 }], total: true, note: 'Валюта баланса РСБУ; после оценочных пересчётов изменится.' },

    /* --------------------------------------------- капитал и обязательства */
    { id: 'shareCapital', stmt: 'equity', name: 'Уставный капитал за вычетом выкупленных акций', ref: 'IAS 1.54(r)', method: 'aggregate', src: [{ code: '1310', sign: 1 }, { code: '1320', sign: -1 }], note: 'Собственные акции, выкупленные у акционеров, вычитаются из капитала.' },
    { id: 'retainedEarnings', stmt: 'equity', name: 'Нераспределённая прибыль', ref: 'IAS 1.54(r)', method: 'estimated', src: [{ code: '1370', sign: 1 }], note: 'При первом применении МСФО (IFRS 1) сальдо корректируется на переходные разницы.' },
    { id: 'otherEquity', stmt: 'equity', name: 'Прочие компоненты капитала', ref: 'IAS 1.54(r)', method: 'aggregate', src: [{ code: '1340', sign: 1 }, { code: '1350', sign: 1 }, { code: '1360', sign: 1 }], note: 'Переоценка, добавочный и резервный капитал.' },
    { id: 'borrowingsNonCurrent', stmt: 'equity', name: 'Долгосрочные заёмные средства', ref: 'IAS 1.55', method: 'direct', src: [{ code: '1410', sign: 1 }], note: 'Переносится без поправок; дисконтирование по эффективной ставке — оценочно.' },
    { id: 'leaseLiabilities', stmt: 'equity', name: 'Обязательства по аренде', ref: 'IFRS 16.22', method: 'estimated', src: [], note: 'У арендатора в РСБУ аренда учитывается за балансом, поэтому строки-аналога нет.' },
    { id: 'deferredTaxLiability', stmt: 'equity', name: 'Отложенные налоговые обязательства', ref: 'IAS 12.70', method: 'estimated', src: [{ code: '1420', sign: 1 }], note: 'В МСФО сальдируется с отложенным активом; временны́е разницы пересчитываются.' },
    { id: 'provisions', stmt: 'equity', name: 'Оценочные обязательства', ref: 'IAS 37.84', method: 'aggregate', src: [{ code: '1430', sign: 1 }, { code: '1540', sign: 1 }], note: 'Долгосрочная и краткосрочная части объединяются.' },
    { id: 'tradePayables', stmt: 'equity', name: 'Кредиторская задолженность поставщикам', ref: 'IAS 1.55', method: 'direct', src: [{ code: '1520', sign: 1 }], note: 'Переносится без поправок.' },
    { id: 'borrowingsCurrent', stmt: 'equity', name: 'Краткосрочные заёмные средства', ref: 'IAS 1.55', method: 'direct', src: [{ code: '1510', sign: 1 }], note: 'Переносится без поправок.' },
    { id: 'otherLiabilities', stmt: 'equity', name: 'Прочие обязательства', ref: 'IAS 1.55', method: 'aggregate', src: [{ code: '1450', sign: 1 }, { code: '1530', sign: 1 }, { code: '1550', sign: 1 }], note: 'Доходы будущих периодов и прочие обязательства.' },
    { id: 'totalEquityLiabilities', stmt: 'equity', name: 'Итого капитал и обязательства', ref: 'IAS 1.55', method: 'direct', src: [{ code: '1700', sign: 1 }], total: true, note: 'Валюта пассива РСБУ; должна совпадать с итогом активов.' },

    /* ------------------------------------------- прибыли и убытки (ОФР) */
    { id: 'revenue', stmt: 'pnl', name: 'Выручка', ref: 'IFRS 15.31', method: 'estimated', src: [{ code: '2110', sign: 1 }], note: 'Момент признания по IFRS 15 может отличаться от РСБУ (переменное возмещение, лицензии).' },
    { id: 'costOfSales', stmt: 'pnl', name: 'Себестоимость продаж', ref: 'IAS 1.99', method: 'direct', src: [{ code: '2120', sign: -1 }], note: 'Показывается со знаком минус, как принято в МСФО.' },
    { id: 'grossProfit', stmt: 'pnl', name: 'Валовая прибыль', ref: 'IAS 1.103', method: 'aggregate', src: [{ code: '2100', sign: 1 }], total: true, note: 'Итог РСБУ; классификация затрат может отличаться.' },
    { id: 'sellingExpenses', stmt: 'pnl', name: 'Коммерческие расходы', ref: 'IAS 1.99', method: 'direct', src: [{ code: '2210', sign: -1 }], note: 'Показывается со знаком минус.' },
    { id: 'adminExpenses', stmt: 'pnl', name: 'Управленческие расходы', ref: 'IAS 1.99', method: 'direct', src: [{ code: '2220', sign: -1 }], note: 'Показывается со знаком минус.' },
    { id: 'operatingProfit', stmt: 'pnl', name: 'Прибыль от продаж', ref: 'IAS 1.85', method: 'aggregate', src: [{ code: '2200', sign: 1 }], total: true, note: 'Операционный результат РСБУ без прочих доходов и расходов.' },
    { id: 'equityIncome', stmt: 'pnl', name: 'Доходы от участия в других организациях', ref: 'IAS 28.16', method: 'direct', src: [{ code: '2310', sign: 1 }], note: 'Метод долевого участия в МСФО может дать иную сумму.' },
    { id: 'financeIncome', stmt: 'pnl', name: 'Проценты к получению', ref: 'IFRS 9.5.4', method: 'direct', src: [{ code: '2320', sign: 1 }], note: 'Переносится без поправок.' },
    { id: 'financeCosts', stmt: 'pnl', name: 'Проценты к уплате', ref: 'IFRS 9.5.4', method: 'direct', src: [{ code: '2330', sign: -1 }], note: 'Показывается со знаком минус.' },
    { id: 'otherIncome', stmt: 'pnl', name: 'Прочие доходы и расходы, нетто', ref: 'IAS 1.85', method: 'aggregate', src: [{ code: '2340', sign: 1 }, { code: '2350', sign: -1 }], note: 'Прочие доходы и расходы сворачиваются в нетто-строку.' },
    { id: 'profitBeforeTax', stmt: 'pnl', name: 'Прибыль до налогообложения', ref: 'IAS 1.81A', method: 'aggregate', src: [{ code: '2300', sign: 1 }], total: true, note: 'Итог РСБУ до налога на прибыль.' },
    { id: 'incomeTax', stmt: 'pnl', name: 'Расход по налогу на прибыль', ref: 'IAS 12.77', method: 'estimated', src: [{ code: '2410', sign: -1 }], note: 'В МСФО налог включает отложенную составляющую и пересчитывается по IAS 12.' },
    { id: 'netProfit', stmt: 'pnl', name: 'Чистая прибыль', ref: 'IAS 1.81A', method: 'direct', src: [{ code: '2400', sign: 1 }], total: true, note: 'Итог отчёта о финансовых результатах РСБУ.' },

    /* ------------------------------------------------- прочий совокупный доход */
    { id: 'revaluation', stmt: 'oci', name: 'Переоценка внеоборотных активов', ref: 'IAS 16.39', method: 'estimated', src: [{ code: '2510', sign: 1 }], note: 'В МСФО переоценка относится на прочий совокупный доход только по модели переоценки.' },
    { id: 'otherComprehensive', stmt: 'oci', name: 'Прочие операции, не включаемые в прибыль', ref: 'IAS 1.91', method: 'direct', src: [{ code: '2520', sign: 1 }], note: 'Переносится без поправок.' },
    { id: 'totalComprehensive', stmt: 'oci', name: 'Совокупный финансовый результат', ref: 'IAS 1.81A', method: 'direct', src: [{ code: '2500', sign: 1 }], total: true, note: 'Итог РСБУ: чистая прибыль плюс прочий совокупный доход.' }
  ];

  /* Оценочные пересчёты: что именно модуль не считает, а помечает. */
  const IFRS_ADJUSTMENTS = [
    { id: 'lease', name: 'Аренда у арендатора', ref: 'IFRS 16.22', lines: ['leaseLiabilities', 'ppe'], effect: '+ актив «право пользования», + обязательство по аренде', note: 'В РСБУ аренда отражается за балансом, поэтому статья МСФО пустая до оценки приведённой стоимости платежей.' },
    { id: 'ecl', name: 'Ожидаемые кредитные убытки', ref: 'IFRS 9.5.5', lines: ['tradeReceivables'], effect: '− дебиторская задолженность, − капитал', note: 'Резерв по ECL рассчитывается по вероятности дефолта и срокам, а не по правилам бухгалтерского резервирования РСБУ.' },
    { id: 'revaluation', name: 'Переоценка основных средств', ref: 'IAS 16.31', lines: ['ppe', 'revaluation'], effect: '± основные средства, ± капитал', note: 'Модель переоценки в МСФО не совпадает с переоценкой РСБУ по решению организации.' },
    { id: 'deferredTax', name: 'Отложенные налоги', ref: 'IAS 12.71', lines: ['deferredTaxAsset', 'deferredTaxLiability'], effect: 'сальдирование актива и обязательства, ± капитал', note: 'Состав временны́х разниц и право сальдирования в МСФО шире, чем в РСБУ.' },
    { id: 'revenue', name: 'Признание выручки', ref: 'IFRS 15.31', lines: ['revenue', 'tradeReceivables'], effect: '± выручка, ± дебиторская задолженность', note: 'Переменное возмещение, скидки и лицензии могут смещать момент признания выручки.' },
    { id: 'inventory', name: 'Оценка запасов', ref: 'IAS 2.9', lines: ['inventories', 'costOfSales'], effect: '± запасы, ± себестоимость', note: 'IAS 2 запрещает LIFO и иначе распределяет постоянные накладные расходы.' }
  ];

  const api = {
    STANDARDS: STANDARDS, IFRS_METHODS: IFRS_METHODS, IFRS_STATEMENTS: IFRS_STATEMENTS,
    IFRS_LINES: IFRS_LINES, IFRS_ADJUSTMENTS: IFRS_ADJUSTMENTS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinStandards = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
