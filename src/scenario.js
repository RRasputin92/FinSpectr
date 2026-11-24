/* ============================================================================
   ФинСпектр · сценарный слой
   ----------------------------------------------------------------------------
   Единственный реестр рычагов и чистый пересчёт отчётного года под сценарий
   «что если». Значения, подписи и диапазоны рычагов перенесены сюда без
   изменений: из реестра по-прежнему собираются нейтральные значения, ползунки,
   сценарий в снимке рабочего места, признак активности и текст записки.

   Модуль не знает о состоянии интерфейса: параметры и сценарий приходят
   аргументами, движок берётся из FinEngine (в браузере он уже загружен, в
   тестах — подключён через require). Так ненейтральные сценарии можно
   проверять золотыми числами без DOM.
   ========================================================================== */
(function (root) {
  'use strict';

  const eng = function () {
    const E = root.FinEngine;
    if (!E) throw new Error('FinScenario: не загружен FinEngine');
    return E;
  };

  /* pnl помечает рычаги, меняющие финансовый результат. */
  const SC_LEVERS = [
    { key: 'sales', label: 'Выручка', min: 50, max: 150, pnl: true },
    { key: 'costs', label: 'Затраты', min: 50, max: 150, pnl: true },
    { key: 'debt', label: 'Кредитный портфель', min: 50, max: 200, pnl: true },
    { key: 'price', label: 'Цена реализации', min: 50, max: 150, pnl: true },
    { key: 'volume', label: 'Физический объём', min: 50, max: 150, pnl: true },
    { key: 'varShare', label: 'Доля переменных затрат', min: 0, max: 100, neutral: 60 },
    { key: 'rate', label: 'Ставка по кредитам', min: 50, max: 200, pnl: true },
    { key: 'term', label: 'Срок кредита', min: 50, max: 200 }
  ];
  const scNeutral = l => (l.neutral === undefined ? 100 : l.neutral);
  const SC_DEFAULT = SC_LEVERS.reduce(function (o, l) { o[l.key] = scNeutral(l); return o; }, {});
  const scDefaults = () => Object.assign({}, SC_DEFAULT);
  // При нейтральных значениях пересчёт не запускается вовсе и данные РСБУ не трогаются.
  // varShare сам чисел не меняет — он работает только вместе со сдвинутым объёмом.
  const scActive = sc => !!sc && SC_LEVERS.some(l => l.key !== 'varShare' && sc[l.key] !== scNeutral(l));
  const scPnlChanged = sc => SC_LEVERS.some(l => l.pnl && sc[l.key] !== scNeutral(l));
  const scSummary = sc => SC_LEVERS.filter(l => sc[l.key] !== scNeutral(l))
    .map(l => l.label.toLowerCase() + ' ' + sc[l.key] + ' %');
  const SC_HINT = '100 % — фактические данные: при них отчётный год считается ровно по РСБУ. ' +
    'Цена и объём раскладывают выручку, объём тянет за собой переменную часть затрат (её доля — «Доля переменных затрат»), ' +
    'ставка масштабирует проценты к уплате, срок перекладывает долг между краткосрочной и долгосрочной частью. ' +
    'Баланс уравнивается через нераспределённую прибыль.';

  /* Приведение чужих рычагов (из JSON или localStorage) к полному набору в
     допустимых диапазонах: неизвестные ключи отбрасываются, отсутствующие
     становятся нейтральными. */
  function sanitizeLevers(raw) {
    const out = {};
    SC_LEVERS.forEach(function (l) {
      const v = raw && raw[l.key];
      out[l.key] = (typeof v === 'number' && isFinite(v))
        ? Math.round(Math.max(l.min, Math.min(l.max, v)))
        : scNeutral(l);
    });
    return out;
  }

  /* Мост изменения чистой прибыли: шаги по ключевым строкам ОФР так, что их
     сумма равна ΔЧП. Налог идёт отдельным шагом, необъяснённый остаток
     (прочие доходы и расходы, курсовые разницы) — последним. */
  const NP_BRIDGE_LINES = [
    { key: '2110', label: 'Выручка', short: 'Выручка', sign: 1 },
    { key: '2120', label: 'Себестоимость', short: 'Себест.', sign: -1 },
    { key: '2210', label: 'Коммерческие расходы', short: 'Коммерч.', sign: -1 },
    { key: '2220', label: 'Управленческие расходы', short: 'Управл.', sign: -1 },
    { key: '2330', label: 'Проценты к уплате', short: 'Проценты', sign: -1 },
    { key: '2410', label: 'Налог на прибыль', short: 'Налог', sign: -1 }
  ];
  function npBridge(fact, cur) {
    const f = fact || {}, c = cur || {};
    const steps = NP_BRIDGE_LINES.map(function (l) {
      return { key: l.key, label: l.label, short: l.short, value: Math.round(((c[l.key] || 0) - (f[l.key] || 0)) * l.sign) };
    });
    const npFact = (f['2300'] || 0) - (f['2410'] || 0);
    const npCur = (c['2300'] || 0) - (c['2410'] || 0);
    const rest = (npCur - npFact) - steps.reduce((s, x) => s + x.value, 0);
    if (Math.abs(rest) >= 1) steps.push({ key: 'other', label: 'Прочее и корректировки', short: 'Прочее', value: Math.round(rest) });
    return { steps: steps, fact: npFact, cur: npCur, delta: npCur - npFact };
  }

  /* Пересчёт компании под сценарий: последний год (idx) меняется, история до
     него остаётся фактической. params нужен для ставки налога и заглушки
     баланса, scenario — рычаги в процентах к факту. */
  function effective(company, idx, params, scenario) {
    const E = eng();
    const years = company.years.slice(0, idx + 1).map(y => ({ year: y.year, data: Object.assign({}, y.data), extra: Object.assign({}, y.extra) }));
    const sc = Object.assign(scDefaults(), scenario || {});
    // Нейтраль: отчётный год отдаётся как есть, ни одна строка не пересчитывается.
    if (!scActive(sc)) return Object.assign({}, company, { years: years });
    // basis — фактические данные года: полнота считается по ним, иначе строка,
    // которую рычаг умножил, выглядела бы заполненной, даже если её не вводили.
    years[years.length - 1].basis = company.years[idx].data;
    const d = years[years.length - 1].data;
    const vol = sc.volume / 100;
    // Выручка раскладывается на цену и объём; затраты следуют за объёмом только
    // в переменной части, доля которой задаётся структурой затрат.
    if (sc.sales !== 100 || sc.price !== 100 || sc.volume !== 100) {
      d['2110'] = Math.round((d['2110'] || 0) * (sc.sales / 100) * (sc.price / 100) * vol);
    }
    if (sc.costs !== 100 || sc.volume !== 100) {
      const varShare = Math.min(1, Math.max(0, sc.varShare / 100));
      const costMult = (sc.costs / 100) * (1 - varShare + varShare * vol);
      ['2120', '2210', '2220'].forEach(k => d[k] = Math.round((d[k] || 0) * costMult));
    }
    const debtBefore = (d['1410'] || 0) + (d['1510'] || 0);
    if (sc.debt !== 100) {
      ['1410', '1510'].forEach(k => d[k] = Math.round((d[k] || 0) * sc.debt / 100));
    }
    // Срок перекладывает портфель между краткосрочной и долгосрочной частью,
    // не меняя суммы долга: короткий срок увеличивает текущую часть, длинный — уменьшает.
    const debtTotal = (d['1410'] || 0) + (d['1510'] || 0);
    if (sc.term !== 100 && debtTotal > 0) {
      const share = Math.max(0, Math.min(1, (d['1510'] || 0) / debtTotal * 100 / sc.term));
      d['1510'] = Math.round(debtTotal * share);
      d['1410'] = debtTotal - d['1510'];
    }
    // Проценты следуют за долгом и ставкой: иначе покрытие процентов и ЧП в стрессе завышены.
    if (sc.debt !== 100 || sc.rate !== 100) {
      d['2330'] = Math.round((d['2330'] || 0) * (sc.debt / 100) * (sc.rate / 100));
    }
    // Занятые деньги приходят на счёт, а не съедают капитал: прирост долга уходит в денежные средства.
    const delta = (d['1410'] || 0) + (d['1510'] || 0) - debtBefore;
    if (delta) d['1250'] = Math.max(0, (d['1250'] || 0) + delta);
    // Налог пересчитывается только когда рычаг меняет финансовый результат:
    // срок влияет на баланс, а не на прибыль, поэтому 2410 остаётся фактической.
    if (scPnlChanged(sc)) {
      const n = E.normalize(d);
      d['2410'] = n['2300'] > 0 ? Math.round(n['2300'] * params.taxRate / 100) : 0;
    }
    E.balancePlug(d);
    return Object.assign({}, company, { years: years });
  }

  const api = {
    SC_LEVERS: SC_LEVERS,
    SC_DEFAULT: SC_DEFAULT,
    SC_HINT: SC_HINT,
    scNeutral: scNeutral,
    scDefaults: scDefaults,
    scActive: scActive,
    scPnlChanged: scPnlChanged,
    scSummary: scSummary,
    sanitizeLevers: sanitizeLevers,
    npBridge: npBridge,
    effective: effective
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinScenario = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
