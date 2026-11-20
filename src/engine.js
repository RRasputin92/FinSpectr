/* ============================================================================
   ФинСпектр · аналитическое ядро
   Чистые функции без DOM. Работает в браузере (globalThis.FinEngine)
   и в Node (module.exports) — чтобы математику можно было тестировать.
   Единицы: тыс. ₽ (как в формах бухгалтерской отчётности ФНС).
   ========================================================================== */
(function (root) {
  'use strict';

  /* ---------------------------------------------------------------- строки */
  // input: вводится пользователем; sum: считается из перечисленных кодов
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

  const ALL_LINES = BALANCE.concat(PNL);
  const LINE_BY_CODE = {};
  ALL_LINES.forEach(function (l) { LINE_BY_CODE[l.code] = l; });

  /* --------------------------------------------------------------- отрасли */
  // Справочные ориентиры. Значения редакционные, помечены в UI как ориентировочные
  // и полностью переопределяются пользователем в панели параметров.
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
  const IND_BY_ID = {};
  INDUSTRIES.forEach(function (i) { IND_BY_ID[i.id] = i; });

  /* -------------------------------------------------------------- утилиты */
  const num = function (v) { const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const div = function (a, b) { if (b === 0 || b === null || b === undefined || !isFinite(b)) return null; const r = a / b; return isFinite(r) ? r : null; };
  const clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  const sum = function (obj, codes) { return codes.reduce(function (s, c) { const neg = c[0] === '-'; const k = neg ? c.slice(1) : c; return s + (neg ? -num(obj[k]) : num(obj[k])); }, 0); };
  const avg2 = function (a, b) { return (b === null || b === undefined) ? a : (a + b) / 2; };

  /* ------------------------------------------------- нормализация отчётности */
  function normalize(raw) {
    const o = {};
    ALL_LINES.forEach(function (l) { if (l.input) o[l.code] = num(raw && raw[l.code]); });
    // порядок важен: сначала промежуточные итоги, затемgrand
    ['1100', '1200', '1600', '1300', '1400', '1500', '1700', '2100', '2200', '2300', '2400', '2500'].forEach(function (code) {
      o[code] = sum(o, LINE_BY_CODE[code].sum);
    });
    return o;
  }

  /* -------------------------------------------------------------- контекст */
  function makeCtx(company, idx, params) {
    const years = company.years;
    const y = years[idx];
    const cur = normalize(y.data);
    const prevRaw = idx > 0 ? normalize(years[idx - 1].data) : null;
    const x = y.extra || {};
    const b = cur, p = cur;
    const A = b['1600'], L = b['1400'] + b['1500'], E = b['1300'];
    const CA = b['1200'], CL = b['1500'], NCA = b['1100'];
    const cash = b['1250'], stInv = b['1240'], ar = b['1230'], inv = b['1210'], ap = b['1520'];
    const debt = b['1410'] + b['1510'];
    const sales = p['2110'], gp = p['2100'], op = p['2200'], ebt = p['2300'], np = p['2400'];
    const interest = p['2330'], cogs = p['2120'], sellExp = p['2210'], admExp = p['2220'];
    const amort = num(x.amort);
    const ebit = ebt + interest;
    const ebitda = ebit + amort;
    const wc = CA - CL;
    const ownWc = E + b['1400'] - NCA;         // перманентный капитал − внеоборотные
    const sos = E - NCA;                       // собственные оборотные средства
    const costs = cogs + sellExp + admExp;
    const taxRate = clamp(num(params.taxRate) / 100, 0, 0.99);
    const nopat = ebit * (1 - taxRate);
    const invested = E + debt - cash - stInv;
    const Aavg = prevRaw ? avg2(A, prevRaw['1600']) : A;
    const Eavg = prevRaw ? avg2(E, prevRaw['1300']) : E;
    const invAvg = prevRaw ? avg2(inv, prevRaw['1210']) : inv;
    const arAvg = prevRaw ? avg2(ar, prevRaw['1230']) : ar;
    const apAvg = prevRaw ? avg2(ap, prevRaw['1520']) : ap;
    const caAvg = prevRaw ? avg2(CA, prevRaw['1200']) : CA;
    const wcAvg = prevRaw ? avg2(wc, prevRaw['1200'] - prevRaw['1500']) : wc;
    const fixed = costs * clamp(num(params.fixedShare) / 100, 0, 0.95);
    const variable = costs - fixed;
    return {
      year: y.year, idx: idx, b: b, p: p, prev: prevRaw, x: x, params: params,
      A: A, L: L, E: E, CA: CA, CL: CL, NCA: NCA, cash: cash, stInv: stInv, ar: ar, inv: inv, ap: ap,
      debt: debt, sales: sales, gp: gp, op: op, ebt: ebt, np: np, interest: interest, cogs: cogs,
      costs: costs, amort: amort, ebit: ebit, ebitda: ebitda, wc: wc, ownWc: ownWc, sos: sos,
      nopat: nopat, invested: invested, taxRate: taxRate, fixed: fixed, variable: variable,
      Aavg: Aavg, Eavg: Eavg, invAvg: invAvg, arAvg: arAvg, apAvg: apAvg, caAvg: caAvg, wcAvg: wcAvg,
      retained: b['1370'], headcount: num(x.headcount), dividends: num(x.dividends), capex: num(x.invest)
    };
  }

  /* ------------------------------------------------------------ коэффициенты */
  // dir: 'high' — чем больше тем лучше; 'low' — чем меньше; 'range' — коридор
  // norm: [min,max] (null = без границы); grp: группа; unit: x | % | дн | тыс | ₽/чел
  const G = {
    liq: { id: 'liq', name: 'Ликвидность и платёжеспособность', color: 'cyan', icon: 'drop' },
    stab: { id: 'stab', name: 'Финансовая устойчивость и структура капитала', color: 'blue', icon: 'shield' },
    prof: { id: 'prof', name: 'Рентабельность и отдача', color: 'green', icon: 'trend' },
    act: { id: 'act', name: 'Деловая активность и оборачиваемость', color: 'violet', icon: 'cycle' },
    flow: { id: 'flow', name: 'Денежные потоки, рычаги и стоимость', color: 'amber', icon: 'pulse' }
  };

  const RATIOS = [
    /* ---- ликвидность ---- */
    { id: 'cal', grp: 'liq', name: 'Коэффициент абсолютной ликвидности', short: 'К ал', unit: 'x', dir: 'range', norm: [0.2, 0.5], f: c => div(c.cash + c.stInv, c.CL), d: '(ДС + краткосрочные фин. вложения) / краткосрочные обязательства. Способность погасить долг немедленно.' },
    { id: 'cbl', grp: 'liq', name: 'Коэффициент быстрой (критической) ликвидности', short: 'К бл', unit: 'x', dir: 'range', norm: [0.7, 1.2], f: c => div(c.cash + c.stInv + c.ar, c.CL), d: 'Ликвидные оборотные активы без запасов / краткосрочные обязательства.' },
    { id: 'ctl', grp: 'liq', name: 'Коэффициент текущей ликвидности', short: 'К тл', unit: 'x', dir: 'range', norm: [1.5, 2.5], f: c => div(c.CA, c.CL), d: 'Оборотные активы / краткосрочные обязательства. Классический норматив ≥ 2 (ФУДН).' },
    { id: 'wc', grp: 'liq', name: 'Чистый оборотный капитал', short: 'ЧОК', unit: 'thous', dir: 'high', norm: [0, null], f: c => c.wc, d: 'Оборотные активы − краткосрочные обязательства. Подушка операционной ликвидности.' },
    { id: 'wcShare', grp: 'liq', name: 'Доля ЧОК в активах', short: 'ЧОК/А', unit: '%', dir: 'range', norm: [10, 40], f: c => pct(div(c.wc, c.A)), d: 'Манёвренность активов, норматив Бивера ≥ 0,4 в долях.' },
    { id: 'sos', grp: 'liq', name: 'Собственные оборотные средства', short: 'СОС', unit: 'thous', dir: 'high', norm: [0, null], f: c => c.sos, d: 'Собственный капитал − внеоборотные активы. Отрицательные СОС — признак неустойчивости.' },
    { id: 'sosInv', grp: 'liq', name: 'Обеспеченность запасов собственными средствами', short: 'СОС/З', unit: 'x', dir: 'high', norm: [0.1, null], f: c => div(c.sos, c.inv), d: 'Норматив ≥ 0,1 — минимальная граница финансовой устойчивости по методике ФУДН.' },
    { id: 'permInv', grp: 'liq', name: 'Обеспеченность запасов перманентным капиталом', short: 'ПК/З', unit: 'x', dir: 'high', norm: [1, null], f: c => div(c.ownWc, c.inv), d: 'Покрытие запасов устойчивыми источниками финансирования.' },
    { id: 'maneuver', grp: 'liq', name: 'Коэффициент манёвренности собственного капитала', short: 'К ман', unit: 'x', dir: 'range', norm: [0.2, 0.5], f: c => c.E > 0 ? div(c.sos, c.E) : null, d: 'Какая часть собственного капитала в мобильной форме.' },
    { id: 'payAbility', grp: 'liq', name: 'Степень платёжеспособности по текущим обязательствам', short: 'мес.', unit: 'мес', dir: 'low', norm: [null, 3], f: c => div(c.CL, c.sales / 12), d: 'За сколько месяцев выручка покрывает текущие обязательства (методика ФУДН).' },
    { id: 'restore', grp: 'liq', name: 'Коэффициент восстановления платёжеспособности', short: 'К восст', unit: 'x', dir: 'high', norm: [1, null], f: (c, all) => { if (!c.prev) return null; const k0 = div(c.prev['1200'], c.prev['1500']), k1 = div(c.CA, c.CL); if (k0 === null || k1 === null) return null; return (k1 + 0.5 * (k1 - k0)) / 2; }, d: 'Прогноз Ктл на 6 месяцев вперёд по методике ФУДН. ≥ 1 — платёжеспособность восстанавливается.' },
    { id: 'liquidAssets', grp: 'liq', name: 'Доля высоколиквидных активов', short: 'А1/А', unit: '%', dir: 'range', norm: [5, 25], f: c => pct(div(c.cash + c.stInv, c.A)), d: 'Группа А1 в валюте баланса.' },

    /* ---- устойчивость ---- */
    { id: 'autonomy', grp: 'stab', name: 'Коэффициент автономии (независимости)', short: 'К авт', unit: 'x', dir: 'high', norm: [0.5, null], f: c => div(c.E, c.A), d: 'Собственный капитал / активы. Норматив ≥ 0,5 — половина имущества сформирована собственниками.' },
    { id: 'leverage', grp: 'stab', name: 'Коэффициент финансового левериджа', short: 'ЗК/СК', unit: 'x', dir: 'low', norm: [null, 1], f: c => div(c.L, c.E), d: 'Заёмный капитал / собственный. Плечо выше 1 — зависимость от кредиторов.' },
    { id: 'debtRatio', grp: 'stab', name: 'Коэффициент долговой нагрузки (концентрации ЗК)', short: 'ЗК/А', unit: 'x', dir: 'low', norm: [null, 0.5], f: c => div(c.L, c.A), d: 'Обязательства / активы. Норматив Бивера ≤ 0,37…0,5.' },
    { id: 'financing', grp: 'stab', name: 'Коэффициент финансирования', short: 'К фин', unit: 'x', dir: 'high', norm: [1, null], f: c => div(c.E, c.L), d: 'Собственный капитал / заёмный, обратный левериджу.' },
    { id: 'finStab', grp: 'stab', name: 'Коэффициент финансовой устойчивости', short: 'К фу', unit: 'x', dir: 'high', norm: [0.75, null], f: c => div(c.E + c.b['1400'], c.A), d: 'Доля активов, финансируемая устойчивыми источниками (СК + долгосрочный долг).' },
    { id: 'permIndex', grp: 'stab', name: 'Индекс постоянного актива', short: 'И па', unit: 'x', dir: 'low', norm: [null, 1], f: c => div(c.NCA, c.E), d: 'Внеоборотные активы / собственный капитал. > 1 — внеоборотные активы финансируются долгом.' },
    { id: 'debtEbitda', grp: 'stab', name: 'Долг / EBITDA', short: 'Д/EBITDA', unit: 'x', dir: 'low', norm: [null, 3], f: c => c.ebitda > 0 ? div(c.debt, c.ebitda) : null, d: 'Ключевой банковский ковенант. ≤ 3 — комфортная долговая нагрузка.' },
    { id: 'netDebtEbitda', grp: 'stab', name: 'Чистый долг / EBITDA', short: 'ЧД/EBITDA', unit: 'x', dir: 'low', norm: [null, 2.5], f: c => c.ebitda > 0 ? div(c.debt - c.cash - c.stInv, c.ebitda) : null, d: 'Долг за вычетом денежных средств и краткосрочных вложений к EBITDA.' },
    { id: 'icr', grp: 'stab', name: 'Коэффициент покрытия процентов (ICR)', short: 'ICR', unit: 'x', dir: 'high', norm: [3, null], f: c => c.interest > 0 ? div(c.ebit, c.interest) : null, d: 'EBIT / проценты к уплате. < 1,5 — риск обслуживания долга.' },
    { id: 'debtService', grp: 'stab', name: 'Долг / выручка', short: 'Д/В', unit: 'x', dir: 'low', norm: [null, 0.5], f: c => div(c.debt, c.sales), d: 'Сколько годовых выручек нужно для погашения кредитного портфеля.' },
    { id: 'shortDebtShare', grp: 'stab', name: 'Доля краткосрочных обязательств в пассиве', short: 'КО/П', unit: '%', dir: 'low', norm: [null, 50], f: c => pct(div(c.CL, c.A)), d: 'Перекос в короткие долги повышает риск рефинансирования.' },
    { id: 'equityGrowth', grp: 'stab', name: 'Коэффициент накопления прибыли', short: 'НП/СК', unit: '%', dir: 'high', norm: [30, null], f: c => c.E > 0 ? pct(div(c.retained, c.E)) : null, d: 'Доля заработанного капитала в собственном капитале.' },
    { id: 'realAssets', grp: 'stab', name: 'Степень реальной стоимости имущества', short: 'Реал/А', unit: '%', dir: 'high', norm: [50, null], f: c => pct(div(c.b['1150'] + c.inv + c.b['1120'], c.A)), d: 'Доля производственного потенциала (ОС + запасы + НЗП) в имуществе.' },

    /* ---- рентабельность ---- */
    { id: 'gpm', grp: 'prof', name: 'Валовая рентабельность', short: 'GPM', unit: '%', dir: 'high', norm: [20, null], f: c => pct(div(c.gp, c.sales)), d: 'Валовая прибыль / выручка.' },
    { id: 'ebitdaMargin', grp: 'prof', name: 'Рентабельность по EBITDA', short: 'EBITDA %', unit: '%', dir: 'high', norm: [12, null], f: c => pct(div(c.ebitda, c.sales)), d: 'EBITDA / выручка. Требует данных об амортизации.' },
    { id: 'opm', grp: 'prof', name: 'Операционная рентабельность', short: 'OPM', unit: '%', dir: 'high', norm: [8, null], f: c => pct(div(c.op, c.sales)), d: 'Прибыль от продаж / выручка.' },
    { id: 'ros', grp: 'prof', name: 'Рентабельность продаж по чистой прибыли', short: 'ROS', unit: '%', dir: 'high', norm: [5, null], f: c => pct(div(c.np, c.sales)), d: 'Чистая прибыль / выручка — итоговая маржа.' },
    { id: 'roa', grp: 'prof', name: 'Рентабельность активов (ROA)', short: 'ROA', unit: '%', dir: 'high', norm: [5, null], f: c => pct(div(c.np, c.Aavg)), d: 'Чистая прибыль / среднегодовые активы.' },
    { id: 'roaEbit', grp: 'prof', name: 'Экономическая рентабельность активов', short: 'ROA ebit', unit: '%', dir: 'high', norm: [8, null], f: c => pct(div(c.ebit, c.Aavg)), d: 'EBIT / активы — отдача имущества до налогов и процентов.' },
    { id: 'roe', grp: 'prof', name: 'Рентабельность собственного капитала (ROE)', short: 'ROE', unit: '%', dir: 'high', norm: [15, null], f: c => c.Eavg > 0 ? pct(div(c.np, c.Eavg)) : null, d: 'Чистая прибыль / среднегодовой собственный капитал. Главный интерес собственника.' },
    { id: 'roic', grp: 'prof', name: 'Рентабельность инвестированного капитала (ROIC)', short: 'ROIC', unit: '%', dir: 'high', norm: [12, null], f: c => c.invested > 0 ? pct(div(c.nopat, c.invested)) : null, d: 'NOPAT / (СК + долг − деньги). Сравнивается со WACC. При отрицательном инвестированном капитале не считается.' },
    { id: 'costReturn', grp: 'prof', name: 'Рентабельность затрат', short: 'Р з', unit: '%', dir: 'high', norm: [8, null], f: c => pct(div(c.op, c.costs)), d: 'Прибыль от продаж / полная себестоимость.' },
    { id: 'prodReturn', grp: 'prof', name: 'Выработка на одного работника', short: 'В/чел', unit: 'rub', dir: 'high', norm: [null, null], f: c => c.headcount > 0 ? div(c.sales, c.headcount) : null, d: 'Выручка / численность. Нужны дополнительные данные.' },
    { id: 'fixedAssetReturn', grp: 'prof', name: 'Рентабельность основных средств', short: 'Р ос', unit: '%', dir: 'high', norm: [10, null], f: c => pct(div(c.np, c.b['1150'])), d: 'Чистая прибыль / основные средства.' },
    { id: 'spread', grp: 'prof', name: 'Спред ROIC − WACC', short: 'Спред', unit: '%', dir: 'high', norm: [0, null], f: c => { const r = pct(div(c.nopat, c.invested)); return r === null ? null : r - num(c.params.wacc); }, d: 'Положительный спред = бизнес создаёт стоимость выше требуемой доходности.' },

    /* ---- деловая активность ---- */
    { id: 'assetTurn', grp: 'act', name: 'Оборачиваемость активов (фондоотдача капитала)', short: 'К об А', unit: 'x', dir: 'high', norm: [0.8, null], f: c => div(c.sales, c.Aavg), d: 'Выручка / среднегодовые активы — интенсивность использования имущества.' },
    { id: 'faTurn', grp: 'act', name: 'Фондоотдача основных средств', short: 'Ф от', unit: 'x', dir: 'high', norm: [2, null], f: c => div(c.sales, c.b['1150']), d: 'Выручка / основные средства.' },
    { id: 'equityTurn', grp: 'act', name: 'Оборачиваемость собственного капитала', short: 'К об СК', unit: 'x', dir: 'high', norm: [1.5, null], f: c => c.Eavg > 0 ? div(c.sales, c.Eavg) : null, d: 'Выручка / собственный капитал.' },
    { id: 'wcTurn', grp: 'act', name: 'Оборачиваемость оборотного капитала', short: 'К об ОА', unit: 'x', dir: 'high', norm: [2, null], f: c => div(c.sales, c.caAvg), d: 'Выручка / среднегодовые оборотные активы.' },
    { id: 'dio', grp: 'act', name: 'Период оборота запасов (DIO)', short: 'DIO', unit: 'days', dir: 'low', norm: [null, 90], f: c => days(div(c.invAvg, c.cogs)), d: 'Средние запасы / себестоимость × 365.' },
    { id: 'dso', grp: 'act', name: 'Период оборота дебиторской задолженности (DSO)', short: 'DSO', unit: 'days', dir: 'low', norm: [null, 60], f: c => days(div(c.arAvg, c.sales)), d: 'Средняя ДЗ / выручка × 365 — сколько дней ждём оплату.' },
    { id: 'dpo', grp: 'act', name: 'Период оборота кредиторской задолженности (DPO)', short: 'DPO', unit: 'days', dir: 'high', norm: [30, 75], f: c => days(div(c.apAvg, c.cogs)), d: 'Средняя КЗ / себестоимость × 365 — бесплатный товарный кредит.' },
    { id: 'opCycle', grp: 'act', name: 'Операционный цикл', short: 'О цикл', unit: 'days', dir: 'low', norm: [null, 150], f: c => addNull(days(div(c.invAvg, c.cogs)), days(div(c.arAvg, c.sales))), d: 'DIO + DSO — от закупки сырья до получения денег.' },
    { id: 'ccc', grp: 'act', name: 'Финансовый цикл (CCC)', short: 'CCC', unit: 'days', dir: 'low', norm: [null, 90], allowNeg: true, f: c => { const dio = days(div(c.invAvg, c.cogs)), dso = days(div(c.arAvg, c.sales)), dpo = days(div(c.apAvg, c.cogs)); if (dio === null || dso === null || dpo === null) return null; return dio + dso - dpo; }, d: 'DIO + DSO − DPO. Отрицательный цикл = поставщики финансируют бизнес.' },
    { id: 'invTurn', grp: 'act', name: 'Оборачиваемость запасов', short: 'К об З', unit: 'x', dir: 'high', norm: [4, null], f: c => div(c.cogs, c.invAvg), d: 'Себестоимость / средние запасы, оборотов в год.' },
    { id: 'arTurn', grp: 'act', name: 'Оборачиваемость дебиторской задолженности', short: 'К об ДЗ', unit: 'x', dir: 'high', norm: [6, null], f: c => div(c.sales, c.arAvg), d: 'Выручка / средняя ДЗ.' },
    { id: 'arApRatio', grp: 'act', name: 'Соотношение ДЗ и КЗ', short: 'ДЗ/КЗ', unit: 'x', dir: 'range', norm: [0.9, 1.2], f: c => div(c.ar, c.ap), d: 'Норматив ≈ 1: компания кредитует и кредитуется сопоставимо.' },
    { id: 'cashTurn', grp: 'act', name: 'Оборачиваемость денежных средств', short: 'К об ДС', unit: 'x', dir: 'high', norm: [6, null], f: c => div(c.sales, c.cash), d: 'Выручка / денежные средства.' },

    /* ---- потоки, рычаги, стоимость ---- */
    { id: 'ebitda', grp: 'flow', name: 'EBITDA', short: 'EBITDA', unit: 'thous', dir: 'high', norm: [0, null], f: c => c.ebitda, d: 'EBIT + амортизация. Прибыль до вычетов, база для оценки.' },
    { id: 'dOL', grp: 'flow', name: 'Сила операционного рычага', short: 'DOL', unit: 'x', dir: 'low', norm: [null, 3], f: c => div(c.sales - c.variable, c.op), d: 'Маржинальная прибыль / прибыль от продаж. Насколько прибыль чувствительна к выручке.' },
    { id: 'dFL', grp: 'flow', name: 'Сила финансового рычага', short: 'DFL', unit: 'x', dir: 'low', norm: [null, 1.5], f: c => div(c.ebit, c.ebt), d: 'EBIT / прибыль до налогообложения — эффект процентной нагрузки.' },
    { id: 'bep', grp: 'flow', name: 'Точка безубыточности', short: 'BEP', unit: 'thous', dir: 'low', norm: [null, null], f: c => { const cm = div(c.sales - c.variable, c.sales); return cm && cm > 0 ? c.fixed / cm : null; }, d: 'Постоянные затраты / коэффициент маржинальной прибыли.' },
    { id: 'safetyMargin', grp: 'flow', name: 'Запас финансовой прочности', short: 'ЗФП', unit: '%', dir: 'high', norm: [20, null], f: c => { const cm = div(c.sales - c.variable, c.sales); if (!cm || cm <= 0) return null; const bep = c.fixed / cm; return pct(div(c.sales - bep, c.sales)); }, d: 'На сколько процентов может упасть выручка до убытка.' },
    { id: 'cmRatio', grp: 'flow', name: 'Коэффициент маржинальной прибыли', short: 'CM %', unit: '%', dir: 'high', norm: [30, null], f: c => pct(div(c.sales - c.variable, c.sales)), d: 'Доля выручки, остающаяся после переменных затрат.' },
    { id: 'eva', grp: 'flow', name: 'Экономическая добавленная стоимость (EVA)', short: 'EVA', unit: 'thous', dir: 'high', norm: [0, null], f: c => c.invested > 0 ? c.nopat - c.invested * num(c.params.wacc) / 100 : null, d: 'NOPAT − инвестированный капитал × WACC. Создание стоимости.' },
    { id: 'sgr', grp: 'flow', name: 'Устойчивый темп роста (SGR)', short: 'SGR', unit: '%', dir: 'high', norm: [5, null], f: c => { if (c.Eavg <= 0) return null; const roe = div(c.np, c.Eavg); if (roe === null) return null; const rr = c.np > 0 ? clamp(1 - div(c.dividends, c.np), 0, 1) : 1; return pct(roe * rr); }, d: 'ROE × коэффициент реинвестирования: рост без внешнего капитала.' },
    { id: 'retention', grp: 'flow', name: 'Коэффициент реинвестирования прибыли', short: 'RR', unit: 'x', dir: 'range', norm: [0.5, 1], f: c => c.np > 0 ? clamp(1 - div(c.dividends, c.np), 0, 1) : null, d: 'Какая доля чистой прибыли остаётся в бизнесе.' },
    { id: 'fcfProxy', grp: 'flow', name: 'Условный свободный денежный поток', short: 'FCF*', unit: 'thous', dir: 'high', norm: [0, null], f: c => c.ebitda - c.capex - (c.wc - (c.prev ? c.prev['1200'] - c.prev['1500'] : c.wc)) - Math.max(0, c.p['2410']), d: 'EBITDA − CAPEX − ΔЧОК − налог. Прирост ЧОК — отток, высвобождение — приток.' },
    { id: 'salesGrowth', grp: 'flow', name: 'Темп роста выручки', short: 'T вр', unit: '%', dir: 'high', norm: [100, null], f: c => c.prev ? pct(div(c.sales, c.prev['2110'])) : null, d: 'Выручка отчётного года к предыдущему, %.' },
    { id: 'profitGrowth', grp: 'flow', name: 'Темп роста чистой прибыли', short: 'T чп', unit: '%', dir: 'high', norm: [100, null], f: c => (c.prev && c.prev['2400'] > 0 && c.np > 0) ? pct(div(c.np, c.prev['2400'])) : null, d: 'Чистая прибыль к предыдущему году, %.' },
    { id: 'assetGrowth', grp: 'flow', name: 'Темп роста активов', short: 'T а', unit: '%', dir: 'range', norm: [100, 130], f: c => c.prev ? pct(div(c.A, c.prev['1600'])) : null, d: 'Валюта баланса к предыдущему году, %.' }
  ];

  function pct(v) { return v === null ? null : v * 100; }
  function days(v) { return v === null ? null : v * 365; }
  function addNull(a, b) { return (a === null || b === null) ? null : a + b; }

  const RATIO_BY_ID = {};
  RATIOS.forEach(function (r) { RATIO_BY_ID[r.id] = r; });

  /* --------------------------------------------------------- статус и нормы */
  function normFor(r, params, industryId) {
    const ov = params.norms && params.norms[r.id];
    if (ov && (ov[0] !== null || ov[1] !== null)) return ov;
    if (params.industryNorms && IND_BY_ID[industryId]) {
      const bm = IND_BY_ID[industryId].bm[r.id];
      if (bm !== undefined && r.dir !== 'range') return r.dir === 'high' ? [bm, null] : [null, bm];
    }
    return r.norm;
  }
  // allowNeg — для показателей, где отрицательное значение само по себе хорошо (CCC).
  function statusOf(v, norm, dir, allowNeg) {
    if (v === null || v === undefined || !isFinite(v)) return 'na';
    const lo = norm[0], hi = norm[1];
    if (lo === null && hi === null) return 'na';
    if (lo !== null && hi !== null) {
      if (v >= lo && v <= hi) return 'good';
      const span = Math.max(Math.abs(hi - lo), Math.abs(lo) * 0.5, 0.1);
      const dist = v < lo ? (lo - v) / span : (v - hi) / span;
      return dist <= 0.5 ? 'warn' : 'bad';
    }
    if (lo !== null) {
      if (v >= lo) return 'good';
      const span = Math.max(Math.abs(lo), 0.1);
      return (lo - v) / span <= 0.35 ? 'warn' : 'bad';
    }
    // Отрицательное значение при «чем меньше, тем лучше» — следствие отрицательного капитала или убытка,
    // а не достижение: без этой проверки плечо −5 при E < 0 получало оценку «норма».
    if (v <= hi) return (v < 0 && dir === 'low' && !allowNeg) ? 'bad' : 'good';
    const span = Math.max(Math.abs(hi), 0.1);
    return (v - hi) / span <= 0.35 ? 'warn' : 'bad';
  }
  // 0..1 — насколько коэффициент близок к «отлично»
  function health(v, norm, dir, allowNeg) {
    if (v === null || !isFinite(v)) return null;
    const lo = norm[0], hi = norm[1];
    if (lo !== null && hi !== null) {
      if (v >= lo && v <= hi) return 1;
      const span = Math.max(hi - lo, Math.abs(lo), 0.1);
      return clamp(1 - (v < lo ? (lo - v) : (v - hi)) / span, 0, 1);
    }
    // Норматив «не ниже lo»: выполнен — 1, ниже — убываем на 0,6 нормы (при lo = 0 — от 0 до 1).
    if (lo !== null) {
      if (v >= lo) return 1;
      return clamp(1 - (lo - v) / (Math.abs(lo) * 1.6 || 1), 0, 1);
    }
    if (v < 0 && dir === 'low' && !allowNeg) return 0;
    return clamp(1 - (v - hi) / (Math.abs(hi) * 1.6 || 1), 0, 1);
  }

  /* ------------------------------------------------------- модели банкротства */
  function zoneOf(v, cuts, labels) { // cuts ascending
    for (let i = 0; i < cuts.length; i++) if (v < cuts[i]) return { zone: i, label: labels[i] };
    return { zone: cuts.length, label: labels[labels.length - 1] };
  }
  const ZL = ['Высокий риск', 'Серая зона', 'Низкий риск'];

  function models(c, params) {
    const out = [];
    const TA = c.A || 1;
    const x1 = div(c.wc, TA) || 0, x2 = div(c.retained, TA) || 0, x3 = div(c.ebit, TA) || 0,
      x4 = div(c.E, c.L), x5 = div(c.sales, TA) || 0;
    const push = function (m) { out.push(m); };

    /* Альтман, 5-факторная (публичные производственные компании) */
    if (x4 !== null) {
      // Z′ (Altman, 1983) — модификация для непубличных компаний: X₄ — балансовый СК.
      const t = [[0.717, x1, 'ЧОК / Активы'], [0.847, x2, 'Нераспр. прибыль / Активы'], [3.107, x3, 'EBIT / Активы'], [0.420, x4, 'СК / Обязательства'], [0.998, x5, 'Выручка / Активы']];
      const z = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(z, [1.23, 2.90], ZL);
      push({ id: 'altman5', name: 'Модель Альтмана Z′ · непубличные компании', formula: 'Z′ = 0,717·X₁ + 0,847·X₂ + 3,107·X₃ + 0,420·X₄ + 0,998·X₅', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Z′ < 1,23 — высокая вероятность банкротства; 1,23…2,90 — неопределённость; > 2,90 — устойчивость. Коэффициенты и пороги — из модификации для непубличных компаний, где X₄ — балансовый, а не рыночный капитал.', kind: 'z' });
    }
    /* Альтман Z'' — непроизводственные / развивающиеся рынки */
    if (x4 !== null) {
      const t = [[6.56, x1, 'ЧОК / Активы'], [3.26, x2, 'Нераспр. прибыль / Активы'], [6.72, x3, 'EBIT / Активы'], [1.05, x4, 'СК / Обязательства']];
      const z = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(z, [1.1, 2.6], ZL);
      push({ id: 'altmanZ2', name: 'Модель Альтмана Z″ · непроизводственные компании', formula: 'Z″ = 6,56·X₁ + 3,26·X₂ + 6,72·X₃ + 1,05·X₄', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Для рынков капитала с низкой ликвидностью к Z″ добавляют 3,25 (поправка на страновой риск).', kind: 'z' });
    }
    /* Таффлер */
    {
      const a = div(c.op, c.CL) || 0, b = div(c.CA, c.L) || 0, d = div(c.CL, TA) || 0, e = div(c.sales, TA) || 0;
      const t = [[0.53, a, 'Прибыль от продаж / КО'], [0.13, b, 'Оборотные активы / Обязательства'], [0.18, d, 'КО / Активы'], [0.16, e, 'Выручка / Активы']];
      const z = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(z, [0.2, 0.3], ZL);
      push({ id: 'taffler', name: 'Модель Таффлера', formula: 'Z = 0,53·X₁ + 0,13·X₂ + 0,18·X₃ + 0,16·X₄', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Z > 0,3 — низкий риск; Z < 0,2 — высокий.', kind: 'z' });
    }
    /* Лис */
    {
      const t = [[0.063, div(c.wc, TA) || 0, 'ЧОК / Активы'], [0.092, div(c.op, TA) || 0, 'Прибыль от продаж / Активы'], [0.057, div(c.retained, TA) || 0, 'Нераспр. прибыль / Активы'], [0.001, x4 === null ? 0 : x4, 'СК / Обязательства']];
      const z = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(z, [0.037, 0.06], ['Высокий риск', 'Пограничное состояние', 'Низкий риск']);
      push({ id: 'lis', name: 'Модель Лиса', formula: 'Z = 0,063·X₁ + 0,092·X₂ + 0,057·X₃ + 0,001·X₄', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Пороговое значение 0,037.', kind: 'z' });
    }
    /* Спрингейт */
    {
      const t = [[1.03, x1, 'ЧОК / Активы'], [3.07, x3, 'EBIT / Активы'], [0.66, div(c.ebt, c.CL) || 0, 'Прибыль до налога / КО'], [0.4, x5, 'Выручка / Активы']];
      const z = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(z, [0.862, 1.5], ZL);
      push({ id: 'springate', name: 'Модель Спрингейта', formula: 'Z = 1,03·A + 3,07·B + 0,66·C + 0,4·D', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Z < 0,862 — компания в зоне банкротства.', kind: 'z' });
    }
    /* Ольсон O-score */
    {
      const SIZE = Math.log10(Math.max(TA, 1) / 1000); // активы в млн ₽ как прокси нормировки
      const TLTA = div(c.L, TA) || 0, WCTA = x1, CLCA = div(c.CL, c.CA) || 0;
      const NITA = div(c.np, TA) || 0, FUTL = div(c.np + c.amort, c.L), OENEG = c.L > TA ? 1 : 0;
      const INTWO = (c.np < 0 && c.prev && c.prev['2400'] < 0) ? 1 : 0;
      // CHIN — динамика чистой прибыли: (ЧП₁ − ЧП₀) / (|ЧП₁| + |ЧП₀|)
      const prevNp = c.prev ? num(c.prev['2400']) : null;
      const CHIN = (prevNp === null || Math.abs(c.np) + Math.abs(prevNp) === 0) ? 0 : (c.np - prevNp) / (Math.abs(c.np) + Math.abs(prevNp));
      if (FUTL !== null) {
        // Коэффициенты оригинала: −1,72 у OENEG, −0,521 у CHIN; отдельного фактора CL > CA нет.
        const o = -1.32 - 0.407 * SIZE + 6.03 * TLTA - 1.43 * WCTA + 0.0757 * CLCA - 1.72 * OENEG - 2.37 * NITA - 1.83 * FUTL + 0.285 * INTWO - 0.521 * CHIN;
        const p = 1 / (1 + Math.exp(-o));
        // Вероятность растёт к 1 при ухудшении: инвертируем зону, чтобы 0 оставался высоким риском.
        const zz = zoneOf(p, [0.15, 0.38], ['Низкий риск', 'Повышенный риск', 'Высокий риск']);
        push({ id: 'ohlson', name: 'Модель Ольсона · O-score', formula: 'P = 1 / (1 + e^−O)', value: p * 100, unit: '%', zone: 2 - zz.zone, label: zz.label, note: 'Логит-модель: вероятность банкротства в течение года. Факторы оригинала: OENEG (обязательства > активов), INTWO (убыток два года), CHIN (динамика ЧП). Адаптация: размер активов нормирован к млн ₽ вместо ln(TA/GNP).', kind: 'p', terms: [{ w: 1, x: o, label: 'O-score (логит)', c: o }] });
      }
    }
    /* Бивер — набор из 5 индикаторов */
    {
      const kb = div(c.np + c.amort, c.L);
      const items = [
        { name: 'Коэффициент Бивера', v: kb, fmt: 'x', good: 0.4, bad: 0.1, dir: 'high' },
        { name: 'Рентабельность активов, %', v: pct(div(c.np, TA)), fmt: '%', good: 6, bad: 0, dir: 'high' },
        { name: 'Финансовый леверидж (ЗК/А), %', v: pct(div(c.L, TA)), fmt: '%', good: 37, bad: 80, dir: 'low' },
        { name: 'Доля ЧОК в активах', v: div(c.wc, TA), fmt: 'x', good: 0.4, bad: 0.05, dir: 'high' },
        { name: 'Коэффициент текущей ликвидности', v: div(c.CA, c.CL), fmt: 'x', good: 2, bad: 1, dir: 'high' }
      ];
      let bad = 0, warn = 0;
      items.forEach(function (i) {
        if (i.v === null) { i.state = 'na'; return; }
        const ok = i.dir === 'high' ? i.v >= i.good : i.v <= i.good;
        const trouble = i.dir === 'high' ? i.v <= i.bad : i.v >= i.bad;
        i.state = ok ? 'good' : (trouble ? 'bad' : 'warn');
        if (i.state === 'bad') bad++; else if (i.state === 'warn') warn++;
      });
      const zone = bad >= 3 ? 0 : (bad >= 1 || warn >= 3 ? 1 : 2);
      push({ id: 'beaver', name: 'Система показателей Бивера', formula: '5 индикаторов · три состояния', value: bad, unit: 'шт', zone: zone, label: ['Кризисное состояние', 'Неустойчивое состояние', 'Благополучное состояние'][zone], note: 'Сравнение с эталонами «благополучие / за 5 лет / за 1 год до банкротства».', kind: 'beaver', items: items });
    }
    /* Сайфуллин — Кадыков */
    {
      const k1 = div(c.sos, c.CA) || 0, k2 = div(c.CA, c.CL) || 0, k3 = div(c.sales, TA) || 0,
        k4 = div(c.op, c.sales) || 0, k5 = div(c.np, c.E) || 0;
      const t = [[2, k1, 'Обеспеченность СОС'], [0.1, k2, 'Текущая ликвидность'], [0.08, k3, 'Оборот активов'], [0.45, k4, 'Рентабельность продаж'], [1, k5, 'Рентабельность СК']];
      const r = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(r, [1, 1.6], ['Неудовлетворительное', 'Удовлетворительное', 'Устойчивое']);
      push({ id: 'saifulin', name: 'Модель Сайфуллина — Кадыкова', formula: 'R = 2·K₁ + 0,1·K₂ + 0,08·K₃ + 0,45·K₄ + K₅', value: r, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'R < 1 — финансовое состояние неудовлетворительное.', kind: 'z' });
    }
    /* Иркутская модель (ГМУ) */
    {
      const t = [[8.38, div(c.wc, TA) || 0, 'ЧОК / Активы'], [1, div(c.np, c.E) || 0, 'ЧП / СК'], [0.054, div(c.sales, TA) || 0, 'Выручка / Активы'], [0.63, div(c.np, c.costs) || 0, 'ЧП / Затраты']];
      const r = t.reduce((s, i) => s + i[0] * i[1], 0);
      const zz = zoneOf(r, [0, 0.18, 0.32, 0.42], ['Максимальный риск', 'Высокий риск', 'Средний риск', 'Низкий риск', 'Минимальный риск']);
      const zone = zz.zone >= 3 ? 2 : (zz.zone === 2 ? 1 : 0);
      push({ id: 'irkutsk', name: 'Иркутская модель (ИГЭА)', formula: 'R = 8,38·K₁ + K₂ + 0,054·K₃ + 0,63·K₄', value: r, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zone, label: zz.label, note: 'R > 0,42 — минимальная вероятность банкротства (до 10 %).', kind: 'z' });
    }
    /* Федорова, 2-факторная */
    {
      const ctl = div(c.CA, c.CL) || 0;
      // Классическая запись — доля долга в долях единицы (0…1). Вариант ×100 даёт
      // заметно более чувствительную шкалу и включается переключателем в параметрах.
      const debt = (params.fedorovaScale === 'percent' ? pct(div(c.L, TA)) : div(c.L, TA)) || 0;
      const z = -0.3877 - 1.0736 * ctl + 0.0579 * debt;
      // Чем выше Z, тем хуже состояние — зона тоже инвертируется.
      const zz = zoneOf(z, [-0.2, 0], ['Низкий риск', 'Пограничное', 'Высокий риск']);
      push({ id: 'fedorova', name: 'Двухфакторная модель Федоровой', formula: 'Z = −0,3877 − 1,0736·Ктл + 0,0579·(ЗК/А, %)', value: z, unit: 'x',                 terms: [{ w: -1.0736, x: ctl, label: 'Текущая ликвидность', c: -1.0736 * ctl }, { w: 0.0579, x: debt, label: 'Доля ЗК, %', c: 0.0579 * debt }], zone: 2 - zz.zone, label: zz.label, note: 'Z > 0 — высокая вероятность банкротства. Доля заёмного капитала — в долях единицы (0…1); при таком масштабе модель реагирует в основном на низкую ликвидность, поэтому в параметрах можно включить запись ×100.', kind: 'z' });
    }
    return out;
  }

  /* ------------------------------------------- класс платёжеспособности (ДН) */
  function donorClass(c) {
    // Балльная классификация Донцовой — Никифоровой по ликвидности и устойчивости
    const ctl = div(c.CA, c.CL), cal = div(c.cash + c.stInv, c.CL), autonomy = div(c.E, c.A), sosInv = div(c.sos, c.inv);
    let pts = 0;
    pts += ctl === null ? 0 : (ctl >= 2 ? 30 : ctl >= 1.5 ? 20 : ctl >= 1 ? 10 : 0);
    pts += cal === null ? 0 : (cal >= 0.25 ? 20 : cal >= 0.2 ? 14 : cal >= 0.1 ? 6 : 0);
    pts += autonomy === null ? 0 : (autonomy >= 0.5 ? 30 : autonomy >= 0.4 ? 20 : autonomy >= 0.25 ? 10 : 0);
    pts += sosInv === null ? 0 : (sosInv >= 0.5 ? 20 : sosInv >= 0.1 ? 12 : sosInv > 0 ? 5 : 0);
    const cls = pts >= 85 ? 1 : pts >= 65 ? 2 : pts >= 45 ? 3 : pts >= 25 ? 4 : 5;
    const names = ['', '1 класс · высшая надёжность', '2 класс · надёжное', '3 класс · удовлетворительное', '4 класс · проблемное', '5 класс · кризисное'];
    return { points: pts, cls: cls, name: names[cls], zone: cls <= 2 ? 2 : cls === 3 ? 1 : 0 };
  }

  /* ------------------------------------------------------- интегральный рейтинг */
  const GROUP_WEIGHTS = { liq: 20, stab: 25, prof: 25, act: 15, flow: 15 };
  function scoreGroups(ratioRows, params) {
    const w = params.weights || GROUP_WEIGHTS;
    const res = {};
    Object.keys(G).forEach(function (g) {
      const rows = ratioRows.filter(r => r.grp === g && r.status !== 'na' && r.health !== null);
      const v = rows.length ? rows.reduce((s, r) => s + r.health, 0) / rows.length : null;
      res[g] = { value: v, weight: num(w[g]), count: rows.length };
    });
    let tw = 0, acc = 0;
    Object.keys(res).forEach(function (g) { if (res[g].value !== null) { tw += res[g].weight; acc += res[g].value * res[g].weight; } });
    const total = tw ? acc / tw : 0;
    return { groups: res, total: Math.round(total * 100) };
  }
  function ratingOf(score) {
    if (score >= 80) return { code: 'AAA', label: 'Отличное', zone: 2, color: 'green' };
    if (score >= 65) return { code: 'AA', label: 'Хорошее', zone: 2, color: 'lime' };
    if (score >= 50) return { code: 'BBB', label: 'Удовлетворительное', zone: 1, color: 'amber' };
    if (score >= 35) return { code: 'BB', label: 'Слабое', zone: 1, color: 'amber' };
    if (score >= 20) return { code: 'B', label: 'Предкризисное', zone: 0, color: 'red' };
    return { code: 'CCC', label: 'Кризисное', zone: 0, color: 'red' };
  }

  /* ------------------------------------------------------ структурный анализ */
  function vertical(ctxs) {
    const assetCodes = ['1110', '1150', '1170', '1190', '1210', '1230', '1240', '1250', '1260'];
    const passCodes = ['1300', '1410', '1420', '1510', '1520', '1530'];
    return {
      asset: assetCodes.map(code => ({ code: code, label: LINE_BY_CODE[code].label, values: ctxs.map(c => pct(div(c.b[code], c.A))) })),
      pass: passCodes.map(code => ({ code: code, label: LINE_BY_CODE[code].label, values: ctxs.map(c => pct(div(c.b[code], c.A))) })),
      pnl: ['2120', '2210', '2220', '2200', '2400'].map(code => ({ code: code, label: LINE_BY_CODE[code].label, values: ctxs.map(c => pct(div(c.p[code], c.sales))) }))
    };
  }
  function horizontal(ctxs, codes) {
    return codes.map(function (code) {
      const vals = ctxs.map(c => (LINE_BY_CODE[code].sec <= 5 ? c.b[code] : c.p[code]));
      return {
        code: code, label: LINE_BY_CODE[code].label, values: vals,
        chain: vals.map((v, i) => i === 0 ? null : (vals[i - 1] !== 0 ? (v / vals[i - 1]) * 100 : null)),
        abs: vals.map((v, i) => i === 0 ? null : v - vals[i - 1]),
        cagr: vals.length > 1 && vals[0] > 0 && vals[vals.length - 1] > 0 ? (Math.pow(vals[vals.length - 1] / vals[0], 1 / (vals.length - 1)) - 1) * 100 : null
      };
    });
  }
  function goldenRule(c) {
    if (!c.prev) return null;
    const tp = c.prev['2400'] > 0 && c.np > 0 ? c.np / c.prev['2400'] * 100 : null;
    const ts = c.prev['2110'] > 0 ? c.sales / c.prev['2110'] * 100 : null;
    const ta = c.prev['1600'] > 0 ? c.A / c.prev['1600'] * 100 : null;
    const ok = tp !== null && ts !== null && ta !== null && tp > ts && ts > ta && ta > 100;
    return { tp: tp, ts: ts, ta: ta, ok: ok, partial: ts !== null && ta !== null && ts > ta && ta > 100 };
  }
  function dupont(c) {
    if (c.Eavg <= 0) return null;
    const margin = div(c.np, c.sales), turn = div(c.sales, c.Aavg), lev = div(c.Aavg, c.Eavg);
    if (margin === null || turn === null || lev === null) return null;
    const roe = margin * turn * lev * 100;
    const taxBurden = div(c.np, c.ebt), intBurden = div(c.ebt, c.ebit), opMargin = div(c.ebit, c.sales);
    return {
      margin: margin * 100, turn: turn, lev: lev, roe: roe,
      five: (taxBurden !== null && intBurden !== null && opMargin !== null) ? { tax: taxBurden, interest: intBurden, margin: opMargin * 100, turn: turn, lev: lev } : null
    };
  }

  /* ------------------------------------------------------------- главный API */
  function analyze(company, params) {
    const prm = params || defaultParams();
    const ctxs = company.years.map((y, i) => makeCtx(company, i, prm));
    const last = ctxs[ctxs.length - 1];
    const industryId = company.industry;

    const rows = RATIOS.map(function (r) {
      const norm = normFor(r, prm, industryId);
      const values = ctxs.map(c => { let v; try { v = r.f(c, ctxs); } catch (e) { v = null; } return (v === null || !isFinite(v)) ? null : v; });
      const v = values[values.length - 1];
      const st = statusOf(v, norm, r.dir, r.allowNeg);
      const prevV = values.length > 1 ? values[values.length - 2] : null;
      const delta = (v !== null && prevV !== null) ? v - prevV : null;
      const bm = (IND_BY_ID[industryId] && IND_BY_ID[industryId].bm[r.id] !== undefined) ? IND_BY_ID[industryId].bm[r.id] : null;
      return {
        id: r.id, grp: r.grp, name: r.name, short: r.short, unit: r.unit, dir: r.dir, desc: r.d,
        norm: norm, baseNorm: r.norm, values: values, value: v, status: st, health: health(v, norm, r.dir, r.allowNeg),
        delta: delta, bm: bm, trend: delta === null ? 0 : (r.dir === 'low' ? -Math.sign(delta) : Math.sign(delta))
      };
    });
    const byId = {}; rows.forEach(r => byId[r.id] = r);

    const ms = models(last, prm);
    const dn = donorClass(last);
    const sc = scoreGroups(rows, prm);
    // модели риска корректируют интегральный балл (до ±12 пунктов)
    const riskVotes = ms.filter(m => m.kind !== 'beaver').concat([dn]);
    const riskAvg = riskVotes.length ? riskVotes.reduce((s, m) => s + m.zone, 0) / riskVotes.length : 1;
    let adjusted = clamp(Math.round(sc.total * 0.8 + (riskAvg / 2) * 100 * 0.2), 0, 100);
    if (last.E <= 0) adjusted = Math.min(adjusted, 22);          // отрицательные чистые активы
    else if (last.np < 0) adjusted = Math.min(adjusted, 48);     // убыток отчётного года
    if (last.A <= 0) adjusted = 0;
    const rating = ratingOf(adjusted);

    const checks = [];
    const diff = last.A - last.b['1700'];
    checks.push({ id: 'balance', ok: Math.abs(diff) < 0.5, label: 'Актив = Пассив', detail: Math.abs(diff) < 0.5 ? 'Баланс сходится' : 'Расхождение ' + fmtNum(diff) + ' тыс. ₽', severity: Math.abs(diff) < 0.5 ? 'ok' : 'bad' });
    checks.push({ id: 'equity', ok: last.E > 0, label: 'Собственный капитал > 0', detail: last.E > 0 ? 'Чистые активы положительны' : 'Чистые активы отрицательны — признаки несостоятельности', severity: last.E > 0 ? 'ok' : 'bad' });
    checks.push({ id: 'naEq', ok: last.E >= last.b['1310'], label: 'Чистые активы ≥ уставного капитала', detail: last.E >= last.b['1310'] ? 'Требование ст. 30 ФЗ об ООО выполнено' : 'Нарушение: требуется уменьшение УК или ликвидация', severity: last.E >= last.b['1310'] ? 'ok' : 'warn' });
    checks.push({ id: 'profit', ok: last.np > 0, label: 'Прибыльность периода', detail: last.np > 0 ? 'Чистая прибыль ' + fmtNum(last.np) : 'Убыток ' + fmtNum(last.np), severity: last.np > 0 ? 'ok' : 'bad' });
    const gr = goldenRule(last);
    if (gr) checks.push({ id: 'golden', ok: gr.ok, label: '«Золотое правило экономики»', detail: gr.ok ? 'T прибыли > T выручки > T активов > 100 %' : (gr.partial ? 'Выполнено частично (прибыль отстаёт)' : 'Нарушено: экстенсивный рост'), severity: gr.ok ? 'ok' : (gr.partial ? 'warn' : 'bad') });
    checks.push({ id: 'sos', ok: last.sos > 0, label: 'СОС > 0', detail: last.sos > 0 ? 'Собственные оборотные средства есть' : 'Внеоборотные активы финансируются не собственным капиталом', severity: last.sos > 0 ? 'ok' : 'warn' });
    checks.push({ id: 'amort', ok: last.amort > 0, label: 'Данные об амортизации', detail: last.amort > 0 ? 'EBITDA рассчитывается корректно' : 'Не заполнена амортизация — EBITDA = EBIT', severity: last.amort > 0 ? 'ok' : 'info' });

    return {
      company: company, params: prm, ctxs: ctxs, last: last, rows: rows, byId: byId,
      models: ms, donor: dn, score: sc, rating: rating, ratingScore: adjusted,
      vertical: vertical(ctxs),
      horizontal: horizontal(ctxs, ['1600', '1100', '1200', '1300', '1400', '1500', '2110', '2100', '2200', '2300', '2400']),
      golden: gr, dupont: dupont(last), checks: checks,
      conclusions: conclusions(rows, ms, dn, rating, adjusted, last, ctxs, prm, company),
      methodologyCount: RATIOS.length + ms.length + 6
    };
  }

  function defaultParams() {
    return {
      taxRate: 25, wacc: 18, inflation: 7.5, fixedShare: 35,
      units: 'thousand', decimals: 2, industryNorms: false, compareIndustry: true,
      weights: Object.assign({}, GROUP_WEIGHTS), norms: {}, fedorovaScale: 'shares',
      density: 'cozy', sparks: true, theme: 'dark'
    };
  }

  /* --------------------------------------------------------------- выводы */
  function fmtNum(v, dec) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const d = dec === undefined ? 0 : dec;
    return v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function rv(rows, id, dec) { const r = rows.find(x => x.id === id); return r ? fmtNum(r.value, dec === undefined ? 2 : dec) : '—'; }

  function conclusions(rows, ms, dn, rating, score, last, ctxs, prm, company) {
    const out = [];
    const by = {}; rows.forEach(r => by[r.id] = r);
    const st = id => by[id] ? by[id].status : 'na';
    const nm = id => by[id] ? by[id].name : id;

    out.push({
      grp: 'summary', title: 'Интегральная оценка',
      text: 'Финансовое состояние «' + company.name + '» по итогам ' + last.year + ' года оценено в ' + score + ' баллов из 100 — ' + rating.label.toLowerCase() + ' (условный рейтинг ' + rating.code + '). ' +
        'Класс платёжеспособности по Донцовой — Никифоровой: ' + dn.name + ' (' + dn.points + ' баллов из 100). ' +
        'Из ' + ms.length + ' моделей прогнозирования банкротства ' + ms.filter(m => m.zone === 0).length + ' указывают на высокий риск, ' +
        ms.filter(m => m.zone === 2).length + ' — на низкий.',
      tone: rating.zone === 2 ? 'good' : rating.zone === 1 ? 'warn' : 'bad'
    });

    const liqBad = rows.filter(r => r.grp === 'liq' && r.status === 'bad');
    out.push({
      grp: 'liq', title: 'Ликвидность и платёжеспособность',
      text: 'Текущая ликвидность ' + rv(rows, 'ctl') + ' при нормативе 1,5…2,5; абсолютная — ' + rv(rows, 'cal') + ' (норма 0,2…0,5); быстрая — ' + rv(rows, 'cbl') + '. ' +
        'Чистый оборотный капитал ' + fmtNum(last.wc) + ' тыс. ₽, собственные оборотные средства ' + fmtNum(last.sos) + ' тыс. ₽. ' +
        (st('ctl') === 'bad' ? 'Оборотных активов недостаточно для покрытия краткосрочных обязательств — требуется реструктуризация долга или пополнение оборотного капитала. ' : 'Краткосрочные обязательства покрываются оборотными активами. ') +
        (st('cal') === 'bad' && by.cal.value !== null && by.cal.value < 0.2 ? 'Денежных средств хватает лишь на ' + fmtNum(by.cal.value * 100, 1) + ' % текущих долгов — риск кассовых разрывов. ' : '') +
        (liqBad.length ? 'Проблемные индикаторы: ' + liqBad.map(r => r.short).join(', ') + '.' : 'Все индикаторы группы в допустимых границах.'),
      tone: liqBad.length ? 'bad' : (rows.some(r => r.grp === 'liq' && r.status === 'warn') ? 'warn' : 'good')
    });

    const stabBad = rows.filter(r => r.grp === 'stab' && r.status === 'bad');
    out.push({
      grp: 'stab', title: 'Финансовая устойчивость',
      text: 'Автономия ' + rv(rows, 'autonomy') + ' (норматив ≥ 0,5), плечо ЗК/СК ' + rv(rows, 'leverage') + ', доля заёмного капитала ' + fmtNum((div(last.L, last.A) || 0) * 100, 1) + ' %. ' +
        (last.ebitda > 0 ? 'Долг/EBITDA ' + rv(rows, 'debtEbitda') + ', покрытие процентов ' + rv(rows, 'icr') + '. ' : 'EBITDA не положительна — долговая нагрузка не может быть обслужена операционным потоком. ') +
        (st('autonomy') === 'bad' ? 'Собственный капитал не покрывает половину имущества: зависимость от кредиторов критическая. ' : 'Структура капитала приемлема. ') +
        (stabBad.length ? 'Внимание: ' + stabBad.map(r => r.short).join(', ') + '.' : ''),
      tone: stabBad.length ? 'bad' : (rows.some(r => r.grp === 'stab' && r.status === 'warn') ? 'warn' : 'good')
    });

    const d = dupont(last);
    out.push({
      grp: 'prof', title: 'Рентабельность и факторный анализ',
      text: 'ROS ' + rv(rows, 'ros', 1) + ' %, ROA ' + rv(rows, 'roa', 1) + ' %, ROE ' + rv(rows, 'roe', 1) + ' %, ROIC ' + rv(rows, 'roic', 1) + ' % при WACC ' + prm.wacc + ' %. ' +
        (d ? 'Разложение DuPont: ROE = маржа ' + fmtNum(d.margin, 1) + ' % × оборачиваемость ' + fmtNum(d.turn, 2) + ' × мультипликатор капитала ' + fmtNum(d.lev, 2) + '. ' : '') +
        (by.spread.value !== null ? (by.spread.value > 0 ? 'Спред ROIC − WACC положительный (' + fmtNum(by.spread.value, 1) + ' п.п.) — бизнес создаёт стоимость. ' : 'Спред ROIC − WACC отрицательный (' + fmtNum(by.spread.value, 1) + ' п.п.) — доходность ниже стоимости капитала, стоимость разрушается. ') : '') +
        'EVA ' + fmtNum(by.eva.value) + ' тыс. ₽.',
      tone: st('roe') === 'bad' || (by.spread.value !== null && by.spread.value < 0) ? 'bad' : (st('ros') === 'warn' ? 'warn' : 'good')
    });

    out.push({
      grp: 'act', title: 'Деловая активность',
      text: 'Оборачиваемость активов ' + rv(rows, 'assetTurn') + ' об./год. Финансовый цикл ' + rv(rows, 'ccc', 0) + ' дн. (запасы ' + rv(rows, 'dio', 0) + ' дн. + дебиторка ' + rv(rows, 'dso', 0) + ' дн. − кредиторка ' + rv(rows, 'dpo', 0) + ' дн.). ' +
        (by.ccc.value !== null ? (by.ccc.value < 0 ? 'Отрицательный финансовый цикл: поставщики фактически финансируют операционную деятельность. ' : 'Каждый день сокращения цикла высвобождает ≈ ' + fmtNum(last.sales / 365) + ' тыс. ₽ оборотных средств. ') : '') +
        (st('dso') === 'bad' ? 'Дебиторская задолженность оборачивается медленнее норматива — необходим пересмотр кредитной политики. ' : ''),
      tone: st('ccc') === 'bad' ? 'warn' : 'good'
    });

    const gr = goldenRule(last);
    if (gr) out.push({
      grp: 'flow', title: 'Динамика и «золотое правило»',
      text: 'Темпы роста: прибыль ' + fmtNum(gr.tp, 1) + ' %, выручка ' + fmtNum(gr.ts, 1) + ' %, активы ' + fmtNum(gr.ta, 1) + ' %. ' +
        (gr.ok ? 'Соотношение Tп > Tв > Tа > 100 % выполнено — интенсивный тип развития. ' : 'Соотношение нарушено: рост активов не сопровождается адекватным ростом прибыли, развитие экстенсивное. ') +
        'Устойчивый темп роста SGR ' + rv(rows, 'sgr', 1) + ' % — такой рост компания может финансировать без привлечения внешнего капитала. Запас финансовой прочности ' + rv(rows, 'safetyMargin', 1) + ' %.',
      tone: gr.ok ? 'good' : 'warn'
    });

    // рекомендации
    const rec = [];
    if (st('cal') === 'bad' || st('ctl') === 'bad') rec.push('Сформировать платёжный календарь и целевой остаток денежных средств не ниже ' + fmtNum(last.CL * 0.2) + ' тыс. ₽ (20 % краткосрочных обязательств).');
    if (st('dso') === 'bad' || st('dso') === 'warn') rec.push('Сократить DSO до 60 дней: скидка за раннюю оплату, факторинг, регламент кредитных лимитов. Высвобождение ≈ ' + fmtNum(Math.max(0, (by.dso.value - 60)) * last.sales / 365) + ' тыс. ₽.');
    if (st('dio') === 'bad') rec.push('Нормировать запасы: распродажа неликвидов и переход на закупки под заказ дают до ' + fmtNum(Math.max(0, (by.dio.value - 90)) * last.cogs / 365) + ' тыс. ₽.');
    if (st('autonomy') === 'bad') rec.push('Увеличить собственный капитал (капитализация прибыли, взносы участников) минимум до ' + fmtNum(last.A * 0.5) + ' тыс. ₽ для достижения норматива автономии 0,5.');
    if (by.debtEbitda.value !== null && by.debtEbitda.value > 3) rec.push('Снизить Долг/EBITDA до 3,0: рефинансирование коротких кредитов в длинные и график погашения из операционного потока.');
    if (by.spread.value !== null && by.spread.value < 0) rec.push('ROIC ниже WACC: пересмотреть ценообразование и структуру затрат, отказаться от проектов с доходностью ниже ' + prm.wacc + ' %.');
    if (st('safetyMargin') === 'bad' || st('safetyMargin') === 'warn') rec.push('Низкий запас прочности: снизить постоянные затраты или увеличить маржинальность — текущая точка безубыточности ' + fmtNum(by.bep.value) + ' тыс. ₽.');
    if (last.E < last.b['1310']) rec.push('Чистые активы ниже уставного капитала: привести УК в соответствие с чистыми активами (ст. 30 ФЗ № 14-ФЗ).');
    if (!rec.length) rec.push('Критических отклонений не выявлено. Поддерживать текущую политику, ежеквартально контролировать ликвидность и долговые ковенанты.');
    out.push({ grp: 'rec', title: 'Рекомендации', items: rec, tone: 'info' });
    return out;
  }

  /* ------------------------------------------------------------ демо-данные */
  function mkYear(year, o, extra) { return { year: year, data: o, extra: extra || {} }; }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h >>> 0; }
  function rng(seed) { let s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  const ACT_CODES = ['1110', '1120', '1150', '1160', '1170', '1180', '1190', '1210', '1220', '1230', '1240', '1250', '1260'];
  const PAS_CODES = ['1410', '1420', '1430', '1450', '1510', '1520', '1530', '1540', '1550'];
  const EQ_CODES = ['1310', '1340', '1350', '1360'];
  // Балансирующая статья — нераспределённая прибыль: актив всегда равен пассиву
  function balancePlug(d) {
    const A = ACT_CODES.reduce((s, c) => s + num(d[c]), 0);
    const L = PAS_CODES.reduce((s, c) => s + num(d[c]), 0);
    const Eq = EQ_CODES.reduce((s, c) => s + num(d[c]), 0) - num(d['1320']);
    d['1370'] = Math.round(A - L - Eq);
    return d;
  }

  function seedCompanies() {
    const list = [];
    const mk = function (cfg) {
      const years = [];
      const rand = rng(hashStr(cfg.id + cfg.name));
      const vol = cfg.vol === undefined ? 0.06 : cfg.vol;
      for (let i = 0; i < cfg.n; i++) {
        const d = {};
        // согласованный шум: выручка и себестоимость движутся вместе,
        // иначе маржа «прыгает» неестественно
        const nz = function (m) { return i === 0 ? 1 : 1 + (rand() - 0.5) * vol * (m === undefined ? 1 : m); };
        const f = { sales: nz(1), cost: nz(0.28), sell: nz(0.5), adm: nz(0.6), ar: nz(1.2), inv: nz(1.2), cash: nz(1.6), debt: nz(0.8), ap: nz(1.2), oth: nz(1) };
        const fam = {
          2110: f.sales, 2120: f.sales * f.cost, 2210: f.sales * f.sell, 2220: f.adm,
          2310: f.oth, 2320: f.cash, 2330: f.debt, 2340: f.oth, 2350: f.oth,
          1230: f.ar * f.sales, 1210: f.inv, 1220: f.inv, 1250: f.cash, 1240: f.cash,
          1410: f.debt, 1510: f.debt, 1520: f.ap * f.sales, 1260: f.oth, 1190: f.oth
        };
        Object.keys(cfg.base).forEach(function (code) {
          const noise = fam[code] === undefined ? nz(0.7) : fam[code];
          const drift = (cfg.drift && cfg.drift[code]) ? Math.pow(cfg.drift[code], i) : 1;
          d[code] = Math.round(cfg.base[code] * Math.pow(cfg.k, i) * noise * drift);
        });
        if (cfg.tweak) cfg.tweak(d, i);
        // налог считается от прибыли до налогообложения — как в реальной отчётности
        const ebt = num(d['2110']) - num(d['2120']) - num(d['2210']) - num(d['2220']) + num(d['2310']) + num(d['2320']) - num(d['2330']) + num(d['2340']) - num(d['2350']);
        d['2410'] = ebt > 0 ? Math.round(ebt * (cfg.tax === undefined ? 0.2 : cfg.tax)) : 0;
        balancePlug(d);
        years.push(mkYear(cfg.y0 + i, d, {
          amort: Math.round((cfg.base['1150'] || 0) * 0.12 * Math.pow(cfg.k, i)),
          headcount: Math.round((cfg.hc || 40) * Math.pow(1.04, i)),
          dividends: Math.round((cfg.div || 0) * Math.pow(cfg.k, i)),
          invest: Math.round((cfg.base['1150'] || 0) * (cfg.capex || 0.08) * Math.pow(cfg.k, i))
        }));
      }
      list.push({
        id: cfg.id, name: cfg.name, inn: cfg.inn, industry: cfg.industry, region: cfg.region,
        form: cfg.form || 'ООО', tags: cfg.tags || [], note: cfg.note || '', years: years,
        created: cfg.created || '2026-01-12', starred: !!cfg.starred
      });
    };

    mk({
      id: 'c1', name: 'Промтехнология', inn: '7728145920', industry: 'manufact', region: 'Москва', form: 'АО',
      tags: ['ключевой клиент', 'кредит'], note: 'Поставщик оборудования для пищепрома. Заявка на увеличение кредитной линии до 120 млн ₽.',
      y0: 2022, n: 4, k: 1.13, hc: 210, div: 6000, capex: 0.11, starred: true, drift: { 1230: 1.04, 2120: 1.012, 1250: 1.05 },
      base: {
        1110: 4200, 1120: 1800, 1150: 168000, 1170: 6000, 1180: 2400, 1190: 3100,
        1210: 74000, 1220: 3200, 1230: 62000, 1240: 9000, 1250: 21000, 1260: 4200,
        1310: 12000, 1350: 24000, 1360: 1800, 1370: 128000,
        1410: 62000, 1420: 5400, 1510: 28000, 1520: 52000, 1530: 2600, 1540: 3200,
        2110: 486000, 2120: 352000, 2210: 34000, 2220: 41000, 2320: 900, 2330: 9800, 2340: 5200, 2350: 6100, 2410: 9600
      },
      tweak: function (d, i) { if (i === 3) { d['1230'] = Math.round(d['1230'] * 1.14); d['1250'] = Math.round(d['1250'] * 1.2); } }
    });
    mk({
      id: 'c2', name: 'Астра-Ритейл', inn: '5032077411', industry: 'trade', region: 'Московская область',
      tags: ['сеть', 'оборотка'], note: '42 магазина у дома. Сезонный пик — IV квартал.',
      y0: 2022, n: 4, k: 1.21, hc: 480, div: 3000, capex: 0.14, drift: { 1210: 1.03, 1520: 1.02, 2210: 1.02 },
      base: {
        1110: 2100, 1150: 88000, 1160: 4000, 1190: 2600,
        1210: 96000, 1220: 4100, 1230: 38000, 1240: 4000, 1250: 17000, 1260: 3800,
        1310: 5000, 1350: 8000, 1370: 52000,
        1410: 44000, 1420: 2200, 1510: 36000, 1520: 92000, 1530: 1400,
        2110: 742000, 2120: 596000, 2210: 78000, 2220: 26000, 2330: 8400, 2340: 3100, 2350: 4200, 2410: 5900
      }
    });
    mk({
      id: 'c3', name: 'СтройМост-Инжиниринг', inn: '2312098774', industry: 'build', region: 'Краснодарский край',
      tags: ['госконтракты', 'риск'], note: 'Подрядчик мостовых сооружений. Кассовые разрывы по 44-ФЗ.', starred: true,
      y0: 2022, n: 4, k: 1.07, hc: 320, capex: 0.09, vol: 0.12, drift: { 1230: 1.06, 1210: 1.04, 2120: 1.02 },
      base: {
        1110: 900, 1150: 121000, 1190: 5400,
        1210: 148000, 1220: 6800, 1230: 196000, 1250: 8600, 1260: 12000,
        1310: 10000, 1370: 21000,
        1410: 96000, 1420: 4100, 1510: 88000, 1520: 174000, 1530: 9000, 1540: 6200,
        2110: 612000, 2120: 528000, 2210: 9000, 2220: 38000, 2330: 26000, 2340: 7400, 2350: 12800, 2410: 1400
      },
      tweak: function (d, i) {
        if (i === 2) { d['2330'] = Math.round(d['2330'] * 1.3); d['1520'] = Math.round(d['1520'] * 1.12); }
        if (i === 3) { d['2120'] = Math.round(d['2120'] * 1.06); d['2330'] = Math.round(d['2330'] * 1.55); d['1520'] = Math.round(d['1520'] * 1.22); d['1510'] = Math.round(d['1510'] * 1.25); d['1250'] = Math.round(d['1250'] * 0.55); }
      }
    });
    mk({
      id: 'c4', name: 'Софтверк', inn: '7811456203', industry: 'it', region: 'Санкт-Петербург',
      tags: ['IT-аккредитация', 'рост'], note: 'Продуктовая разработка SaaS для логистики. ARR растёт на 45 % в год.',
      y0: 2022, n: 4, k: 1.34, hc: 96, div: 0, capex: 0.2, starred: true, drift: { 1250: 1.08, 2120: 0.97, 2220: 0.99 },
      base: {
        1110: 26000, 1120: 14000, 1150: 12000, 1170: 3000, 1190: 1800,
        1210: 1400, 1230: 34000, 1240: 18000, 1250: 46000, 1260: 2600,
        1310: 1000, 1350: 12000, 1370: 78000,
        1410: 9000, 1420: 1600, 1510: 4000, 1520: 22000, 1530: 16000,
        2110: 268000, 2120: 132000, 2210: 24000, 2220: 36000, 2320: 2400, 2330: 1200, 2340: 1800, 2350: 2600, 2410: 4200
      }
    });
    mk({
      id: 'c5', name: 'ТрансЛогистик-Юг', inn: '6164113290', industry: 'transport', region: 'Ростовская область',
      tags: ['лизинг'], note: 'Парк 64 тягача, лизинг до 2029 года.',
      y0: 2022, n: 4, k: 1.09, hc: 145, div: 1200, capex: 0.16,
      base: {
        1150: 244000, 1160: 2000, 1190: 6400,
        1210: 21000, 1220: 3400, 1230: 46000, 1250: 11000, 1260: 3200,
        1310: 4000, 1350: 16000, 1370: 44000,
        1410: 142000, 1420: 6800, 1510: 34000, 1520: 48000, 1530: 900,
        2110: 386000, 2120: 302000, 2210: 12000, 2220: 28000, 2330: 19000, 2340: 4200, 2350: 5800, 2410: 4100
      }
    });
    mk({
      id: 'c6', name: 'АгроНива', inn: '3663088140', industry: 'agro', region: 'Воронежская область',
      tags: ['субсидии', 'сезонность'], note: '18 тыс. га, элеватор. Субсидии по льготным кредитам.',
      y0: 2022, n: 4, k: 1.11, hc: 260, capex: 0.13,
      base: {
        1110: 600, 1150: 312000, 1160: 1800, 1190: 9000,
        1210: 186000, 1220: 5200, 1230: 54000, 1240: 2000, 1250: 13000, 1260: 7400,
        1310: 8000, 1350: 42000, 1370: 132000,
        1410: 168000, 1420: 2400, 1510: 62000, 1520: 64000, 1530: 18000,
        2110: 428000, 2120: 318000, 2210: 26000, 2220: 24000, 2320: 1400, 2330: 16000, 2340: 22000, 2350: 9000, 2410: 3200
      }
    });
    mk({
      id: 'c7', name: 'Городские сети', inn: '5406712380', industry: 'energy', region: 'Новосибирская область',
      tags: ['тариф', 'регуляторика'], note: 'Теплоснабжение трёх районов. Инвестпрограмма согласована до 2028 года.',
      y0: 2022, n: 4, k: 1.05, hc: 520, capex: 0.18,
      base: {
        1150: 684000, 1170: 4000, 1190: 18000,
        1210: 42000, 1220: 6000, 1230: 88000, 1250: 9000, 1260: 5200,
        1310: 24000, 1350: 186000, 1370: 38000,
        1410: 288000, 1420: 22000, 1510: 64000, 1520: 132000, 1530: 12000,
        2110: 596000, 2120: 508000, 2210: 8000, 2220: 42000, 2330: 26000, 2340: 9000, 2350: 11000, 2410: 2200
      }
    });
    mk({
      id: 'c8', name: 'Пекарня «Тёплый хлеб»', inn: '2465119073', industry: 'horeca', region: 'Красноярск', form: 'ИП',
      tags: ['микробизнес', 'убыток'], note: 'Семь точек. Убыток из-за роста аренды и фонда оплаты труда.',
      y0: 2023, n: 3, k: 1.16, hc: 46, capex: 0.2,
      base: {
        1150: 24000, 1190: 700,
        1210: 4200, 1230: 2600, 1250: 1100, 1260: 400,
        1310: 500, 1370: 6200,
        1410: 9000, 1510: 6400, 1520: 8200, 1530: 200,
        2110: 74000, 2120: 46000, 2210: 18000, 2220: 7600, 2330: 2400, 2340: 300, 2350: 900, 2410: 0
      },
      tweak: function (d, i) { if (i === 2) { d['2210'] = Math.round(d['2210'] * 1.4); d['2120'] = Math.round(d['2120'] * 1.14); d['1520'] = Math.round(d['1520'] * 1.7); d['1510'] = Math.round(d['1510'] * 1.6); d['1410'] = Math.round(d['1410'] * 1.35); d['1250'] = 600; d['1210'] = Math.round(d['1210'] * 0.8); } }
    });
    return list;
  }

  /* ------------------------------------------- проверка внешних данных */
  // Приводит компанию из внешнего JSON / localStorage к форме, на которую
  // рассчитан остальной код: непустой years[], числовые data и extra,
  // известная отрасль. Компания без распознаваемых периодов отбрасывается,
  // поэтому дальше по коду years всегда существует.
  function sanitizeYears(list) {
    if (!Array.isArray(list)) return null;
    const seen = {}, out = [];
    list.forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      const year = parseInt(raw.year, 10);
      if (!isFinite(year) || year < 1900 || year > 2200 || seen[year]) return;
      seen[year] = 1;
      const data = {};
      if (raw.data && typeof raw.data === 'object') {
        Object.keys(raw.data).forEach(function (k) {
          const line = LINE_BY_CODE[k];
          if (line && line.input) data[k] = num(raw.data[k]);
        });
      }
      const extra = {};
      if (raw.extra && typeof raw.extra === 'object') {
        EXTRAS.forEach(function (x) { if (raw.extra[x.key] !== undefined) extra[x.key] = num(raw.extra[x.key]); });
      }
      out.push({ year: year, data: data, extra: extra });
    });
    out.sort(function (a, b) { return a.year - b.year; });
    return out.length ? out : null;
  }
  function sanitizeCompany(raw, fallbackId) {
    if (!raw || typeof raw !== 'object') return null;
    const years = sanitizeYears(raw.years);
    if (!years) return null;
    return {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id : fallbackId,
      name: String(raw.name == null ? '' : raw.name).trim() || 'Без названия',
      inn: String(raw.inn == null ? '' : raw.inn).replace(/\s/g, ''),
      industry: IND_BY_ID[raw.industry] ? raw.industry : INDUSTRIES[0].id,
      region: String(raw.region == null ? '' : raw.region),
      form: String(raw.form == null ? '' : raw.form) || 'ООО',
      tags: Array.isArray(raw.tags) ? raw.tags.filter(function (t) { return typeof t === 'string' && t; }) : [],
      note: String(raw.note == null ? '' : raw.note),
      years: years,
      created: typeof raw.created === 'string' ? raw.created : '',
      starred: !!raw.starred
    };
  }
  // То же самое, но с отчётом о потерях: компании без распознаваемых периодов
  // всё равно отбрасываются, однако их имена возвращаются — интерфейс показывает
  // пользователю, что часть сохранённых данных не восстановилась.
  function sanitizeCompaniesReport(list) {
    if (!Array.isArray(list)) return { companies: [], dropped: [] };
    const out = [], used = {}, dropped = [];
    list.forEach(function (raw, i) {
      const co = sanitizeCompany(raw, 'c' + (i + 1));
      if (!co) { dropped.push((raw && typeof raw.name === 'string' && raw.name.trim()) || 'Без названия'); return; }
      if (used[co.id]) co.id = co.id + '_' + (i + 1);
      used[co.id] = 1;
      out.push(co);
    });
    return { companies: out, dropped: dropped };
  }
  function sanitizeCompanies(list) { return sanitizeCompaniesReport(list).companies; }

  /* --------------------------------------------------------------- экспорт */
  function csvOf(analysis, params) {
    const dec = params.decimals;
    const head = ['Код/ID', 'Показатель', 'Ед.'].concat(analysis.ctxs.map(c => String(c.year))).concat(['Норматив', 'Оценка']);
    const lines = [head.join(';')];
    const stName = { good: 'норма', warn: 'внимание', bad: 'риск', na: '—' };
    analysis.rows.forEach(function (r) {
      lines.push([r.id, '"' + r.name + '"', unitLabel(r.unit)]
        .concat(r.values.map(v => v === null ? '' : fmtNum(v, dec).replace(/\s/g, '')))
        .concat([normLabel(r.norm, r.dir), stName[r.status]]).join(';'));
    });
    lines.push('');
    lines.push('Модель;Значение;Зона');
    analysis.models.forEach(m => lines.push(['"' + m.name + '"', fmtNum(m.value, 3).replace(/\s/g, ''), '"' + m.label + '"'].join(';')));
    return '\ufeff' + lines.join('\r\n');
  }
  function unitLabel(u) { return { x: 'раз', '%': '%', days: 'дн.', thous: 'тыс. ₽', rub: 'тыс. ₽/чел.', 'мес': 'мес.', 'шт': 'шт.' }[u] || u; }
  function normLabel(norm, dir) {
    if (norm[0] === null && norm[1] === null) return '—';
    if (norm[0] !== null && norm[1] !== null) return norm[0] + '…' + norm[1];
    if (norm[0] !== null) return '≥ ' + norm[0];
    return '≤ ' + norm[1];
  }

  const api = {
    BALANCE: BALANCE, PNL: PNL, ALL_LINES: ALL_LINES, LINE_BY_CODE: LINE_BY_CODE, EXTRAS: EXTRAS,
    INDUSTRIES: INDUSTRIES, IND_BY_ID: IND_BY_ID, GROUPS: G, RATIOS: RATIOS, RATIO_BY_ID: RATIO_BY_ID,
    GROUP_WEIGHTS: GROUP_WEIGHTS, defaultParams: defaultParams, normalize: normalize, makeCtx: makeCtx,
    analyze: analyze, balancePlug: balancePlug, models: models, donorClass: donorClass, dupont: dupont, goldenRule: goldenRule,
    statusOf: statusOf, health: health, normFor: normFor, ratingOf: ratingOf, seedCompanies: seedCompanies,
    sanitizeYears: sanitizeYears, sanitizeCompany: sanitizeCompany, sanitizeCompanies: sanitizeCompanies,
    sanitizeCompaniesReport: sanitizeCompaniesReport,
    csvOf: csvOf, fmtNum: fmtNum, unitLabel: unitLabel, normLabel: normLabel, num: num, div: div, pct: pct
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
