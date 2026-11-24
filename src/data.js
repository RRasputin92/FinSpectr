/* ============================================================================
   ФинСпектр · данные аналитического ядра
   ----------------------------------------------------------------------------
   Слой данных отделён от логики: строки отчётности, отрасли, группы и
   метаданные коэффициентов. Здесь нет ни одной функции — файл можно
   сериализовать в JSON и править, не трогая движок.
   Формулы коэффициентов лежат в src/ratios.js и подключаются по полю formula.
   ========================================================================== */
(function (root) {
  'use strict';

  const BALANCE = [
    { code: '1110', label: 'Нематериальные активы', sec: 1, input: true },
    { code: '1120', label: 'Результаты исследований и разработок', sec: 1, input: true },
    { code: '1150', label: 'Основные средства', sec: 1, input: true },
    { code: '1160', label: 'Доходные вложения в мат. ценности', sec: 1, input: true },
    { code: '1170', label: 'Финансовые вложения (долгосрочные)', sec: 1, input: true },
    { code: '1180', label: 'Отложенные налоговые активы', sec: 1, input: true },
    { code: '1190', label: 'Прочие внеоборотные активы', sec: 1, input: true },
    { code: '1100', label: 'Итого по разделу I · Внеоборотные активы', sec: 1, sum: ['1110', '1120', '1150', '1160', '1170', '1180', '1190'], total: true },
    { code: '1210', label: 'Запасы', sec: 2, input: true },
    { code: '1220', label: 'НДС по приобретённым ценностям', sec: 2, input: true },
    { code: '1230', label: 'Дебиторская задолженность', sec: 2, input: true },
    { code: '1240', label: 'Финансовые вложения (краткосрочные)', sec: 2, input: true },
    { code: '1250', label: 'Денежные средства и эквиваленты', sec: 2, input: true },
    { code: '1260', label: 'Прочие оборотные активы', sec: 2, input: true },
    { code: '1200', label: 'Итого по разделу II · Оборотные активы', sec: 2, sum: ['1210', '1220', '1230', '1240', '1250', '1260'], total: true },
    { code: '1600', label: 'БАЛАНС · АКТИВ', sec: 2, sum: ['1100', '1200'], grand: true },
    { code: '1310', label: 'Уставный капитал', sec: 3, input: true },
    { code: '1320', label: 'Собственные акции, выкупленные у акционеров', sec: 3, input: true, neg: true },
    { code: '1340', label: 'Переоценка внеоборотных активов', sec: 3, input: true },
    { code: '1350', label: 'Добавочный капитал', sec: 3, input: true },
    { code: '1360', label: 'Резервный капитал', sec: 3, input: true },
    { code: '1370', label: 'Нераспределённая прибыль (непокрытый убыток)', sec: 3, input: true },
    { code: '1300', label: 'Итого по разделу III · Капитал и резервы', sec: 3, sum: ['1310', '-1320', '1340', '1350', '1360', '1370'], total: true },
    { code: '1410', label: 'Заёмные средства (долгосрочные)', sec: 4, input: true },
    { code: '1420', label: 'Отложенные налоговые обязательства', sec: 4, input: true },
    { code: '1430', label: 'Оценочные обязательства (долгосрочные)', sec: 4, input: true },
    { code: '1450', label: 'Прочие долгосрочные обязательства', sec: 4, input: true },
    { code: '1400', label: 'Итого по разделу IV · Долгосрочные обязательства', sec: 4, sum: ['1410', '1420', '1430', '1450'], total: true },
    { code: '1510', label: 'Заёмные средства (краткосрочные)', sec: 5, input: true },
    { code: '1520', label: 'Кредиторская задолженность', sec: 5, input: true },
    { code: '1530', label: 'Доходы будущих периодов', sec: 5, input: true },
    { code: '1540', label: 'Оценочные обязательства (краткосрочные)', sec: 5, input: true },
    { code: '1550', label: 'Прочие краткосрочные обязательства', sec: 5, input: true },
    { code: '1500', label: 'Итого по разделу V · Краткосрочные обязательства', sec: 5, sum: ['1510', '1520', '1530', '1540', '1550'], total: true },
    { code: '1700', label: 'БАЛАНС · ПАССИВ', sec: 5, sum: ['1300', '1400', '1500'], grand: true }
  ];

  const PNL = [
    { code: '2110', label: 'Выручка', sec: 6, input: true },
    { code: '2120', label: 'Себестоимость продаж', sec: 6, input: true, neg: true },
    { code: '2100', label: 'Валовая прибыль (убыток)', sec: 6, sum: ['2110', '-2120'], total: true },
    { code: '2210', label: 'Коммерческие расходы', sec: 6, input: true, neg: true },
    { code: '2220', label: 'Управленческие расходы', sec: 6, input: true, neg: true },
    { code: '2200', label: 'Прибыль (убыток) от продаж', sec: 6, sum: ['2100', '-2210', '-2220'], total: true },
    { code: '2310', label: 'Доходы от участия в других организациях', sec: 7, input: true },
    { code: '2320', label: 'Проценты к получению', sec: 7, input: true },
    { code: '2330', label: 'Проценты к уплате', sec: 7, input: true, neg: true },
    { code: '2340', label: 'Прочие доходы', sec: 7, input: true },
    { code: '2350', label: 'Прочие расходы', sec: 7, input: true, neg: true },
    { code: '2300', label: 'Прибыль (убыток) до налогообложения', sec: 7, sum: ['2200', '2310', '2320', '-2330', '2340', '-2350'], total: true },
    { code: '2410', label: 'Налог на прибыль', sec: 7, input: true, neg: true },
    { code: '2400', label: 'Чистая прибыль (убыток)', sec: 7, sum: ['2300', '-2410'], grand: true },
    { code: '2510', label: 'Результат от переоценки внеоборотных активов', sec: 8, input: true },
    { code: '2520', label: 'Результат от прочих операций, не включаемый в чистую прибыль', sec: 8, input: true },
    { code: '2500', label: 'Совокупный финансовый результат периода', sec: 8, sum: ['2400', '2510', '2520'], total: true }
  ];

  const EXTRAS = [
    { key: 'amort', label: 'Амортизация за год', hint: 'из пояснений / формы №5', def: 0 },
    { key: 'headcount', label: 'Среднесписочная численность, чел.', hint: 'для выработки', def: 0 },
    { key: 'dividends', label: 'Выплаченные дивиденды', hint: 'для SGR и удержания прибыли', def: 0 },
    { key: 'invest', label: 'Капитальные вложения (CAPEX)', hint: 'для свободного денежного потока', def: 0 }
  ];

  const INDUSTRIES = [
    { id: 'manufact', name: 'Обрабатывающее производство', bm: { cal: 0.25, cbl: 0.9, ctl: 1.9, autonomy: 0.5, leverage: 1.0, ros: 9, roe: 16, roa: 7, dso: 52, dpo: 48, dio: 68, ccc: 72, assetTurn: 1.05, debtEbitda: 2.6, icr: 4 } },
    { id: 'trade', name: 'Оптовая и розничная торговля', bm: { cal: 0.2, cbl: 0.8, ctl: 1.5, autonomy: 0.35, leverage: 1.8, ros: 4, roe: 20, roa: 8, dso: 34, dpo: 45, dio: 42, ccc: 31, assetTurn: 2.4, debtEbitda: 3.0, icr: 3.5 } },
    { id: 'build', name: 'Строительство и девелопмент', bm: { cal: 0.18, cbl: 0.85, ctl: 1.6, autonomy: 0.28, leverage: 2.6, ros: 7, roe: 18, roa: 5, dso: 74, dpo: 82, dio: 120, ccc: 112, assetTurn: 0.85, debtEbitda: 3.6, icr: 2.6 } },
    { id: 'it', name: 'IT и разработка ПО', bm: { cal: 0.6, cbl: 1.6, ctl: 2.4, autonomy: 0.6, leverage: 0.7, ros: 18, roe: 26, roa: 15, dso: 45, dpo: 30, dio: 8, ccc: 23, assetTurn: 1.3, debtEbitda: 1.2, icr: 9 } },
    { id: 'transport', name: 'Транспорт и логистика', bm: { cal: 0.2, cbl: 0.8, ctl: 1.4, autonomy: 0.4, leverage: 1.5, ros: 8, roe: 14, roa: 6, dso: 40, dpo: 38, dio: 20, ccc: 22, assetTurn: 0.95, debtEbitda: 3.2, icr: 3 } },
    { id: 'agro', name: 'Сельское хозяйство и АПК', bm: { cal: 0.15, cbl: 0.6, ctl: 1.8, autonomy: 0.5, leverage: 1.0, ros: 12, roe: 15, roa: 8, dso: 48, dpo: 40, dio: 150, ccc: 158, assetTurn: 0.6, debtEbitda: 3.0, icr: 3.2 } },
    { id: 'energy', name: 'Энергетика и ЖКХ', bm: { cal: 0.12, cbl: 0.7, ctl: 1.2, autonomy: 0.45, leverage: 1.2, ros: 10, roe: 11, roa: 5, dso: 56, dpo: 60, dio: 25, ccc: 21, assetTurn: 0.5, debtEbitda: 2.8, icr: 3.5 } },
    { id: 'services', name: 'Услуги и профессиональная деятельность', bm: { cal: 0.4, cbl: 1.3, ctl: 2.0, autonomy: 0.5, leverage: 1.0, ros: 13, roe: 22, roa: 12, dso: 42, dpo: 32, dio: 12, ccc: 22, assetTurn: 1.5, debtEbitda: 1.6, icr: 6 } },
    { id: 'mining', name: 'Добыча полезных ископаемых', bm: { cal: 0.25, cbl: 0.9, ctl: 1.6, autonomy: 0.55, leverage: 0.9, ros: 22, roe: 17, roa: 11, dso: 44, dpo: 46, dio: 60, ccc: 58, assetTurn: 0.55, debtEbitda: 2.0, icr: 6 } },
    { id: 'horeca', name: 'Гостиницы и общественное питание', bm: { cal: 0.3, cbl: 0.7, ctl: 1.1, autonomy: 0.35, leverage: 1.9, ros: 8, roe: 18, roa: 7, dso: 12, dpo: 35, dio: 18, ccc: -5, assetTurn: 1.6, debtEbitda: 2.8, icr: 3 } }
  ];
  const GROUPS = {
    liq: { id: 'liq', name: 'Ликвидность и платёжеспособность', color: 'cyan', icon: 'drop' },
    stab: { id: 'stab', name: 'Финансовая устойчивость и структура капитала', color: 'blue', icon: 'shield' },
    prof: { id: 'prof', name: 'Рентабельность и отдача', color: 'green', icon: 'trend' },
    act: { id: 'act', name: 'Деловая активность и оборачиваемость', color: 'violet', icon: 'cycle' },
    flow: { id: 'flow', name: 'Денежные потоки, рычаги и стоимость', color: 'amber', icon: 'pulse' }
  };

  /* -------------------------------------------------------- веса групп */
  const GROUP_WEIGHTS = { liq: 20, stab: 25, prof: 25, act: 15, flow: 15 };

  /* ------------------------------------------------------------ коэффициенты */
  // dir: 'high' — чем больше тем лучше; 'low' — чем меньше; 'range' — коридор
  // norm: [min,max] (null = без границы); grp: группа; unit: x | % | pp | days | thous | rub | мес
  // formula — идентификатор функции в реестре src/ratios.js.
  const RATIOS = [
    /* ---- ликвидность ---- */
    { id: 'cal', grp: 'liq', name: 'Коэффициент абсолютной ликвидности', short: 'К ал', unit: 'x', dir: 'range', norm: [0.2, 0.5], formula: 'cal', d: '(ДС + краткосрочные фин. вложения) / краткосрочные обязательства. Способность погасить долг немедленно.' },
    { id: 'cbl', grp: 'liq', name: 'Коэффициент быстрой (критической) ликвидности', short: 'К бл', unit: 'x', dir: 'range', norm: [0.7, 1.2], formula: 'cbl', d: 'Ликвидные оборотные активы без запасов / краткосрочные обязательства.' },
    { id: 'ctl', grp: 'liq', name: 'Коэффициент текущей ликвидности', short: 'К тл', unit: 'x', dir: 'range', norm: [1.5, 2.5], formula: 'ctl', d: 'Оборотные активы / краткосрочные обязательства. Классический норматив ≥ 2 (ФУДН).' },
    { id: 'wc', grp: 'liq', name: 'Чистый оборотный капитал', short: 'ЧОК', unit: 'thous', dir: 'high', norm: [0, null], formula: 'wc', d: 'Оборотные активы − краткосрочные обязательства. Подушка операционной ликвидности.' },
    { id: 'wcShare', grp: 'liq', name: 'Доля ЧОК в активах', short: 'ЧОК/А', unit: '%', dir: 'range', norm: [10, 40], formula: 'wcShare', d: 'Манёвренность активов, норматив Бивера ≥ 0,4 в долях.' },
    { id: 'sos', grp: 'liq', name: 'Собственные оборотные средства', short: 'СОС', unit: 'thous', dir: 'high', norm: [0, null], formula: 'sos', d: 'Собственный капитал − внеоборотные активы. Отрицательные СОС — признак неустойчивости.' },
    { id: 'sosInv', grp: 'liq', name: 'Обеспеченность запасов собственными средствами', short: 'СОС/З', unit: 'x', dir: 'high', norm: [0.1, null], formula: 'sosInv', d: 'Норматив ≥ 0,1 — минимальная граница финансовой устойчивости по методике ФУДН.' },
    { id: 'permInv', grp: 'liq', name: 'Обеспеченность запасов перманентным капиталом', short: 'ПК/З', unit: 'x', dir: 'high', norm: [1, null], formula: 'permInv', d: 'Покрытие запасов устойчивыми источниками финансирования.' },
    { id: 'maneuver', grp: 'liq', name: 'Коэффициент манёвренности собственного капитала', short: 'К ман', unit: 'x', dir: 'range', norm: [0.2, 0.5], formula: 'maneuver', d: 'Какая часть собственного капитала в мобильной форме.' },
    { id: 'payAbility', grp: 'liq', name: 'Степень платёжеспособности по текущим обязательствам', short: 'мес.', unit: 'мес', dir: 'low', norm: [null, 3], formula: 'payAbility', d: 'За сколько месяцев выручка покрывает текущие обязательства (методика ФУДН).' },
    { id: 'restore', grp: 'liq', name: 'Коэффициент восстановления платёжеспособности', short: 'К восст', unit: 'x', dir: 'high', norm: [1, null], formula: 'restore', d: 'Прогноз Ктл на 6 месяцев вперёд по методике ФУДН. ≥ 1 — платёжеспособность восстанавливается.' },
    { id: 'liquidAssets', grp: 'liq', name: 'Доля высоколиквидных активов', short: 'А1/А', unit: '%', dir: 'range', norm: [5, 25], formula: 'liquidAssets', d: 'Группа А1 в валюте баланса.' },

    /* ---- устойчивость ---- */
    { id: 'autonomy', grp: 'stab', name: 'Коэффициент автономии (независимости)', short: 'К авт', unit: 'x', dir: 'high', norm: [0.5, null], formula: 'autonomy', d: 'Собственный капитал / активы. Норматив ≥ 0,5 — половина имущества сформирована собственниками.' },
    { id: 'leverage', grp: 'stab', name: 'Коэффициент финансового левериджа', short: 'ЗК/СК', unit: 'x', dir: 'low', norm: [null, 1], formula: 'leverage', d: 'Заёмный капитал / собственный. Плечо выше 1 — зависимость от кредиторов.' },
    { id: 'debtRatio', grp: 'stab', name: 'Коэффициент долговой нагрузки (концентрации ЗК)', short: 'ЗК/А', unit: 'x', dir: 'low', norm: [null, 0.5], formula: 'debtRatio', d: 'Обязательства / активы. Норматив Бивера ≤ 0,37…0,5.' },
    { id: 'financing', grp: 'stab', name: 'Коэффициент финансирования', short: 'К фин', unit: 'x', dir: 'high', norm: [1, null], formula: 'financing', d: 'Собственный капитал / заёмный, обратный левериджу.' },
    { id: 'finStab', grp: 'stab', name: 'Коэффициент финансовой устойчивости', short: 'К фу', unit: 'x', dir: 'high', norm: [0.75, null], formula: 'finStab', d: 'Доля активов, финансируемая устойчивыми источниками (СК + долгосрочный долг).' },
    { id: 'permIndex', grp: 'stab', name: 'Индекс постоянного актива', short: 'И па', unit: 'x', dir: 'low', norm: [null, 1], formula: 'permIndex', d: 'Внеоборотные активы / собственный капитал. > 1 — внеоборотные активы финансируются долгом.' },
    { id: 'debtEbitda', grp: 'stab', name: 'Долг / EBITDA', short: 'Д/EBITDA', unit: 'x', dir: 'low', norm: [null, 3], formula: 'debtEbitda', d: 'Ключевой банковский ковенант. ≤ 3 — комфортная долговая нагрузка.' },
    { id: 'netDebtEbitda', grp: 'stab', name: 'Чистый долг / EBITDA', short: 'ЧД/EBITDA', unit: 'x', dir: 'low', norm: [null, 2.5], allowNeg: true, formula: 'netDebtEbitda', d: 'Долг за вычетом денежных средств и краткосрочных вложений к EBITDA. Отрицательное значение — чистый денежный запас, а не риск.' },
    { id: 'icr', grp: 'stab', name: 'Коэффициент покрытия процентов (ICR)', short: 'ICR', unit: 'x', dir: 'high', norm: [3, null], formula: 'icr', d: 'EBIT / проценты к уплате. < 1,5 — риск обслуживания долга.' },
    { id: 'debtService', grp: 'stab', name: 'Долг / выручка', short: 'Д/В', unit: 'x', dir: 'low', norm: [null, 0.5], formula: 'debtService', d: 'Сколько годовых выручек нужно для погашения кредитного портфеля.' },
    { id: 'shortDebtShare', grp: 'stab', name: 'Доля краткосрочных обязательств в пассиве', short: 'КО/П', unit: '%', dir: 'low', norm: [null, 50], formula: 'shortDebtShare', d: 'Перекос в короткие долги повышает риск рефинансирования.' },
    { id: 'equityGrowth', grp: 'stab', name: 'Коэффициент накопления прибыли', short: 'НП/СК', unit: '%', dir: 'high', norm: [30, null], formula: 'equityGrowth', d: 'Доля заработанного капитала в собственном капитале.' },
    { id: 'realAssets', grp: 'stab', name: 'Степень реальной стоимости имущества', short: 'Реал/А', unit: '%', dir: 'high', norm: [50, null], formula: 'realAssets', d: 'Доля производственного потенциала (ОС + запасы + НЗП) в имуществе.' },

    /* ---- рентабельность ---- */
    { id: 'gpm', grp: 'prof', name: 'Валовая рентабельность', short: 'GPM', unit: '%', dir: 'high', norm: [20, null], formula: 'gpm', d: 'Валовая прибыль / выручка.' },
    { id: 'ebitdaMargin', grp: 'prof', name: 'Рентабельность по EBITDA', short: 'EBITDA %', unit: '%', dir: 'high', norm: [12, null], formula: 'ebitdaMargin', d: 'EBITDA / выручка. Требует данных об амортизации.' },
    { id: 'opm', grp: 'prof', name: 'Операционная рентабельность', short: 'OPM', unit: '%', dir: 'high', norm: [8, null], formula: 'opm', d: 'Прибыль от продаж / выручка.' },
    { id: 'ros', grp: 'prof', name: 'Рентабельность продаж по чистой прибыли', short: 'ROS', unit: '%', dir: 'high', norm: [5, null], formula: 'ros', d: 'Чистая прибыль / выручка — итоговая маржа.' },
    { id: 'roa', grp: 'prof', name: 'Рентабельность активов (ROA)', short: 'ROA', unit: '%', dir: 'high', norm: [5, null], formula: 'roa', d: 'Чистая прибыль / среднегодовые активы.' },
    { id: 'roaEbit', grp: 'prof', name: 'Экономическая рентабельность активов', short: 'ROA ebit', unit: '%', dir: 'high', norm: [8, null], formula: 'roaEbit', d: 'EBIT / активы — отдача имущества до налогов и процентов.' },
    { id: 'roe', grp: 'prof', name: 'Рентабельность собственного капитала (ROE)', short: 'ROE', unit: '%', dir: 'high', norm: [15, null], formula: 'roe', d: 'Чистая прибыль / среднегодовой собственный капитал. Главный интерес собственника.' },
    { id: 'roic', grp: 'prof', name: 'Рентабельность инвестированного капитала (ROIC)', short: 'ROIC', unit: '%', dir: 'high', norm: [12, null], formula: 'roic', d: 'NOPAT / (СК + долг − деньги). Сравнивается со WACC. При отрицательном инвестированном капитале не считается.' },
    { id: 'costReturn', grp: 'prof', name: 'Рентабельность затрат', short: 'Р з', unit: '%', dir: 'high', norm: [8, null], formula: 'costReturn', d: 'Прибыль от продаж / полная себестоимость.' },
    { id: 'prodReturn', grp: 'prof', name: 'Выработка на одного работника', short: 'В/чел', unit: 'rub', dir: 'high', norm: [null, null], formula: 'prodReturn', d: 'Выручка / численность. Нужны дополнительные данные.' },
    { id: 'fixedAssetReturn', grp: 'prof', name: 'Рентабельность основных средств', short: 'Р ос', unit: '%', dir: 'high', norm: [10, null], formula: 'fixedAssetReturn', d: 'Чистая прибыль / основные средства.' },
    { id: 'spread', grp: 'prof', name: 'Спред ROIC − WACC', short: 'Спред', unit: 'pp', dir: 'high', norm: [0, null], formula: 'spread', d: 'Положительный спред = бизнес создаёт стоимость выше требуемой доходности.' },

    /* ---- деловая активность ---- */
    { id: 'assetTurn', grp: 'act', name: 'Оборачиваемость активов (фондоотдача капитала)', short: 'К об А', unit: 'x', dir: 'high', norm: [0.8, null], formula: 'assetTurn', d: 'Выручка / среднегодовые активы — интенсивность использования имущества.' },
    { id: 'faTurn', grp: 'act', name: 'Фондоотдача основных средств', short: 'Ф от', unit: 'x', dir: 'high', norm: [2, null], formula: 'faTurn', d: 'Выручка / основные средства.' },
    { id: 'equityTurn', grp: 'act', name: 'Оборачиваемость собственного капитала', short: 'К об СК', unit: 'x', dir: 'high', norm: [1.5, null], formula: 'equityTurn', d: 'Выручка / собственный капитал.' },
    { id: 'wcTurn', grp: 'act', name: 'Оборачиваемость оборотного капитала', short: 'К об ОА', unit: 'x', dir: 'high', norm: [2, null], formula: 'wcTurn', d: 'Выручка / среднегодовые оборотные активы.' },
    { id: 'dio', grp: 'act', name: 'Период оборота запасов (DIO)', short: 'DIO', unit: 'days', dir: 'low', norm: [null, 90], formula: 'dio', d: 'Средние запасы / себестоимость × 365.' },
    { id: 'dso', grp: 'act', name: 'Период оборота дебиторской задолженности (DSO)', short: 'DSO', unit: 'days', dir: 'low', norm: [null, 60], formula: 'dso', d: 'Средняя ДЗ / выручка × 365 — сколько дней ждём оплату.' },
    { id: 'dpo', grp: 'act', name: 'Период оборота кредиторской задолженности (DPO)', short: 'DPO', unit: 'days', dir: 'range', norm: [30, 75], formula: 'dpo', d: 'Средняя КЗ / себестоимость × 365 — товарный кредит: короткий срок означает потерю финансирования, длинный — риск для поставщиков.' },
    { id: 'opCycle', grp: 'act', name: 'Операционный цикл', short: 'О цикл', unit: 'days', dir: 'low', norm: [null, 150], formula: 'opCycle', d: 'DIO + DSO — от закупки сырья до получения денег.' },
    { id: 'ccc', grp: 'act', name: 'Финансовый цикл (CCC)', short: 'CCC', unit: 'days', dir: 'low', norm: [null, 90], allowNeg: true, formula: 'ccc', d: 'DIO + DSO − DPO. Отрицательный цикл = поставщики финансируют бизнес.' },
    { id: 'invTurn', grp: 'act', name: 'Оборачиваемость запасов', short: 'К об З', unit: 'x', dir: 'high', norm: [4, null], formula: 'invTurn', d: 'Себестоимость / средние запасы, оборотов в год.' },
    { id: 'arTurn', grp: 'act', name: 'Оборачиваемость дебиторской задолженности', short: 'К об ДЗ', unit: 'x', dir: 'high', norm: [6, null], formula: 'arTurn', d: 'Выручка / средняя ДЗ.' },
    { id: 'arApRatio', grp: 'act', name: 'Соотношение ДЗ и КЗ', short: 'ДЗ/КЗ', unit: 'x', dir: 'range', norm: [0.9, 1.2], formula: 'arApRatio', d: 'Норматив ≈ 1: компания кредитует и кредитуется сопоставимо.' },
    { id: 'cashTurn', grp: 'act', name: 'Оборачиваемость денежных средств', short: 'К об ДС', unit: 'x', dir: 'high', norm: [6, null], formula: 'cashTurn', d: 'Выручка / денежные средства.' },

    /* ---- потоки, рычаги, стоимость ---- */
    { id: 'ebitda', grp: 'flow', name: 'EBITDA', short: 'EBITDA', unit: 'thous', dir: 'high', norm: [0, null], formula: 'ebitda', d: 'EBIT + амортизация. Прибыль до вычетов, база для оценки.' },
    { id: 'dOL', grp: 'flow', name: 'Сила операционного рычага', short: 'DOL', unit: 'x', dir: 'low', norm: [null, 3], formula: 'dOL', d: 'Маржинальная прибыль / прибыль от продаж. Насколько прибыль чувствительна к выручке.' },
    { id: 'dFL', grp: 'flow', name: 'Сила финансового рычага', short: 'DFL', unit: 'x', dir: 'low', norm: [null, 1.5], formula: 'dFL', d: 'EBIT / прибыль до налогообложения — эффект процентной нагрузки.' },
    { id: 'bep', grp: 'flow', name: 'Точка безубыточности', short: 'BEP', unit: 'thous', dir: 'low', norm: [null, null], formula: 'bep', d: 'Постоянные затраты / коэффициент маржинальной прибыли.' },
    { id: 'safetyMargin', grp: 'flow', name: 'Запас финансовой прочности', short: 'ЗФП', unit: '%', dir: 'high', norm: [20, null], formula: 'safetyMargin', d: 'На сколько процентов может упасть выручка до убытка.' },
    { id: 'cmRatio', grp: 'flow', name: 'Коэффициент маржинальной прибыли', short: 'CM %', unit: '%', dir: 'high', norm: [30, null], formula: 'cmRatio', d: 'Доля выручки, остающаяся после переменных затрат.' },
    { id: 'eva', grp: 'flow', name: 'Экономическая добавленная стоимость (EVA)', short: 'EVA', unit: 'thous', dir: 'high', norm: [0, null], formula: 'eva', d: 'NOPAT − инвестированный капитал × WACC. Создание стоимости.' },
    { id: 'sgr', grp: 'flow', name: 'Устойчивый темп роста (SGR)', short: 'SGR', unit: '%', dir: 'high', norm: [5, null], formula: 'sgr', d: 'ROE × коэффициент реинвестирования: рост без внешнего капитала.' },
    { id: 'retention', grp: 'flow', name: 'Коэффициент реинвестирования прибыли', short: 'RR', unit: 'x', dir: 'range', norm: [0.5, 1], formula: 'retention', d: 'Какая доля чистой прибыли остаётся в бизнесе.' },
    { id: 'fcfProxy', grp: 'flow', name: 'Условный свободный денежный поток', short: 'FCF*', unit: 'thous', dir: 'high', norm: [0, null], formula: 'fcfProxy', d: 'EBITDA − CAPEX − ΔЧОК − налог. Прирост ЧОК — отток, высвобождение — приток.' },
    { id: 'salesGrowth', grp: 'flow', name: 'Темп роста выручки', short: 'T вр', unit: '%', dir: 'high', norm: [100, null], formula: 'salesGrowth', d: 'Выручка отчётного года к предыдущему, %.' },
    { id: 'profitGrowth', grp: 'flow', name: 'Темп роста чистой прибыли', short: 'T чп', unit: '%', dir: 'high', norm: [100, null], formula: 'profitGrowth', d: 'Чистая прибыль к предыдущему году, %.' },
    { id: 'assetGrowth', grp: 'flow', name: 'Темп роста активов', short: 'T а', unit: '%', dir: 'range', norm: [100, 130], formula: 'assetGrowth', d: 'Валюта баланса к предыдущему году, %.' }
  ];

  const api = {
    BALANCE: BALANCE, PNL: PNL, EXTRAS: EXTRAS, INDUSTRIES: INDUSTRIES,
    GROUPS: GROUPS, GROUP_WEIGHTS: GROUP_WEIGHTS, RATIOS: RATIOS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
