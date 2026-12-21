/* ============================================================================
   ФинСпектр · аналитическое ядро
   Чистые функции без DOM. Работает в браузере (globalThis.FinEngine)
   и в Node (module.exports) — чтобы математику можно было тестировать.
   Единицы: тыс. ₽ (как в формах бухгалтерской отчётности ФНС).
   ========================================================================== */
(function (root) {
  'use strict';

  /* ------------------------------------------------------- данные и формулы */
  // Данные вынесены в src/data.js, формулы коэффициентов — в src/ratios.js.
  // В браузере оба файла подключены тегами script до ядра, в Node —
  // подгружаются через require; сам движок остаётся чистыми функциями.
  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.FinData;
  const COMP = (typeof module !== 'undefined' && module.exports)
    ? require('./completeness.js') : root.FinCompleteness;
  const createRatioFormulas = (typeof module !== 'undefined' && module.exports)
    ? require('./ratios.js').createRatioFormulas : root.FinRatios.createRatioFormulas;
  const createBankruptcyModels = (typeof module !== 'undefined' && module.exports)
    ? require('./models.js').createBankruptcyModels : root.FinModels.createBankruptcyModels;
  const createSeedData = (typeof module !== 'undefined' && module.exports)
    ? require('./seed.js').createSeedData : root.FinSeed.createSeedData;
  const STD = (typeof module !== 'undefined' && module.exports)
    ? require('./standards.js') : root.FinStandards;
  const ECON = (typeof module !== 'undefined' && module.exports)
    ? require('./economics.js') : root.FinEconomics;
  const MGMT = (typeof module !== 'undefined' && module.exports)
    ? require('./management.js') : root.FinManagement;
  const BALANCE = DATA.BALANCE, PNL = DATA.PNL, EXTRAS = DATA.EXTRAS;

  /* ---------------------------------------------------------------- строки */
  // input: вводится пользователем; sum: считается из перечисленных кодов
  const ALL_LINES = BALANCE.concat(PNL);
  const LINE_BY_CODE = {};
  ALL_LINES.forEach(function (l) { LINE_BY_CODE[l.code] = l; });

  /* --------------------------------------------------------------- отрасли */
  // Справочные ориентиры. Значения редакционные, помечены в UI как ориентировочные
  // и полностью переопределяются пользователем в панели параметров.
  const INDUSTRIES = DATA.INDUSTRIES;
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
    // Полнота: пустая ячейка отличается от явного нуля. presence нужен
    // коэффициентам, чтобы не оценивать показатель по незаполненным строкам.
    // Сценарий пересчитывает строки числами; y.basis хранит фактические данные,
    // поэтому рычаг, умноживший пустую строку, не делает её заполненной.
    const presence = COMP.presence(y.basis || y.data, x);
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
      presence: presence,
      // Исходные значения года: проверки отчётности сверяют их, а не результаты пересчёта.
      raw: y.basis || y.data || {},
      A: A, L: L, E: E, CA: CA, CL: CL, NCA: NCA, cash: cash, stInv: stInv, ar: ar, inv: inv, ap: ap,
      debt: debt, sales: sales, gp: gp, op: op, ebt: ebt, np: np, interest: interest, cogs: cogs,
      costs: costs, amort: amort, ebit: ebit, ebitda: ebitda, wc: wc, ownWc: ownWc, sos: sos,
      nopat: nopat, invested: invested, taxRate: taxRate, fixed: fixed, variable: variable,
      Aavg: Aavg, Eavg: Eavg, invAvg: invAvg, arAvg: arAvg, apAvg: apAvg, caAvg: caAvg, wcAvg: wcAvg,
      retained: b['1370'], headcount: num(x.headcount), dividends: num(x.dividends), capex: num(x.invest)
    };
  }

  const G = DATA.GROUPS;

  /* ------------------------------------------------------------ коэффициенты */
  // Метаданные — в данных, формулы — в реестре; здесь они соединяются.
  const RATIO_FNS = createRatioFormulas({ num: num, div: div, clamp: clamp, pct: pct, days: days, addNull: addNull });
  const RATIOS = DATA.RATIOS.map(function (m) {
    return Object.assign({}, m, { f: RATIO_FNS[m.formula] });
  });
  // Экономические показатели — тот же приём: метаданные в слое модуля,
  // формулы подключаются по ключу formula.
  const ECON_FNS = ECON.createEconFormulas({ num: num, div: div, pct: pct });
  const ECON_ROWS = ECON.ECON_INDICATORS.map(function (m) {
    return Object.assign({}, m, { f: ECON_FNS[m.formula] });
  });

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
  // allowNeg — для показателей, где отрицательное значение само по себе хорошо
  // (CCC и чистый денежный запас в ЧД/EBITDA), а не следствие убытка или отрицательного капитала.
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
  // Реестр моделей — в src/models.js: { id, name, compute(ctx) }. Здесь только
  // общие факторы X и сбор результатов; состав моделей задаётся реестром.
  const MODELS = createBankruptcyModels({ div: div, num: num, pct: pct });

  function models(c, params, prevPresence) {
    const TA = c.A || 1;
    const x = {
      TA: TA,
      x1: div(c.wc, TA) || 0, x2: div(c.retained, TA) || 0, x3: div(c.ebit, TA) || 0,
      x4: div(c.E, c.L), x5: div(c.sales, TA) || 0
    };
    const out = [];
    MODELS.forEach(function (entry) {
      let result = null;
      entry.compute({ c: c, params: params, x: x, push: function (m) { result = m; } });
      if (result) {
        // Модель, опирающаяся на пропущенные строки, остаётся справочной и не
        // голосует за рейтинг: пустая ячейка — не ноль.
        const missing = COMP.missingFor(entry.need, c.presence, prevPresence || null);
        result.partial = missing.length > 0;
        result.missing = missing;
        result.id = entry.id;
        result.name = entry.name;
        out.push(result);
      }
    });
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
    // Баллы по неполным строкам — справочные: класс не подтверждает надёжность.
    const missing = COMP.missingFor(COMP.CALCS.donor, c.presence, null);
    return {
      points: pts, cls: cls, name: names[cls], zone: cls <= 2 ? 2 : cls === 3 ? 1 : 0,
      partial: missing.length > 0, missing: missing
    };
  }

  /* ------------------------------------------------------- интегральный рейтинг */
  const GROUP_WEIGHTS = DATA.GROUP_WEIGHTS;
  // Ниже этого покрытия класс считается предварительным: из балла выпала
  // целая группа (измерение, а не отдельный коэффициент) либо внутри групп
  // посчитана лишь часть коэффициентов.
  const COVERAGE_MIN = 0.9;
  function scoreGroups(ratioRows, params) {
    const w = params.weights || GROUP_WEIGHTS;
    const res = {};
    let weightTotal = 0, ratioAcc = 0;
    Object.keys(G).forEach(function (g) {
      const all = ratioRows.filter(r => r.grp === g);
      const rows = all.filter(r => r.status !== 'na' && r.health !== null);
      const v = rows.length ? rows.reduce((s, r) => s + r.health, 0) / rows.length : null;
      const weight = num(w[g]);
      // Пропуском считается только коэффициент, отмеченный partial, — тот,
      // которому не хватило заполненных строк. Коэффициент, не считающийся
      // при полных данных (Долг/EBITDA при EBITDA ≤ 0 и т. п.), полноту
      // базы не уменьшает: строки для него есть, формула не применима.
      const complete = all.filter(r => !r.partial);
      // Группа попадает в базу, даже если из её коэффициентов посчитан один:
      // поэтому рядом с долей весов считаем и долю коэффициентов внутри группы.
      res[g] = {
        value: v, weight: weight, count: rows.length, total: all.length,
        complete: complete.length,
        ratioCoverage: all.length ? complete.length / all.length : 0
      };
      weightTotal += weight;
      ratioAcc += weight * res[g].ratioCoverage;
    });
    let tw = 0, acc = 0;
    Object.keys(res).forEach(function (g) { if (res[g].value !== null) { tw += res[g].weight; acc += res[g].value * res[g].weight; } });
    const total = tw ? acc / tw : 0;
    // Доля весов, на которой реально посчитан балл: перенормировка при
    // выпавшей группе делает знаменатель меньше 100 %.
    return {
      groups: res, total: Math.round(total * 100),
      weightUsed: tw, weightTotal: weightTotal,
      coverage: weightTotal > 0 ? tw / weightTotal : 0,
      // Взвешенная по группам доля посчитанных коэффициентов: группа с одним
      // коэффициентом из шести весит в базе целиком, и без этого числа
      // покрытие оставалось бы 100 %.
      ratioCoverage: weightTotal > 0 ? ratioAcc / weightTotal : 0
    };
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
  /** Факторное разложение ROE. prevPresence — полнота предыдущего года:
      средние по активам и капиталу читают строки обоих лет. */
  function dupont(c, prevPresence) {
    if (c.Eavg <= 0) return null;
    const margin = div(c.np, c.sales), turn = div(c.sales, c.Aavg), lev = div(c.Aavg, c.Eavg);
    if (margin === null || turn === null || lev === null) return null;
    const roe = margin * turn * lev * 100;
    const taxBurden = div(c.np, c.ebt), intBurden = div(c.ebt, c.ebit), opMargin = div(c.ebit, c.sales);
    // Разложение — такой же расчёт по строкам, как коэффициент: пропуск
    // делает ROE справочным, а не проверенным.
    const missing = COMP.missingFor(COMP.CALCS.dupont, c.presence, prevPresence || null);
    return {
      margin: margin * 100, turn: turn, lev: lev, roe: roe,
      partial: missing.length > 0, missing: missing,
      five: (taxBurden !== null && intBurden !== null && opMargin !== null) ? { tax: taxBurden, interest: intBurden, margin: opMargin * 100, turn: turn, lev: lev } : null
    };
  }

  /* ------------------------------------------------- проверки исходных значений */
  // Отрицательные значения допустимы только там, где они имеют смысл:
  // непокрытый убыток и результат переоценки. Остальные строки вводятся
  // положительными — расходы учитываются знаком в формуле, а не в ячейке.
  const NEG_OK = ['1370', '2510', '2520'];
  // Итоги, которые сверяются с суммами строк, если источник их передал
  // (например, выгрузка с уже посчитанными итогами). Пересчёт из строк
  // остаётся основным: пустая ячейка не превращается в итог.
  const TOTAL_CODES = ['1100', '1200', '1600', '1300', '1400', '1500', '1700', '2100', '2200', '2300', '2400', '2500'];

  function givenTotals(raw) {
    const out = [];
    if (!raw) return out;
    TOTAL_CODES.forEach(function (code) {
      const v = raw[code];
      if (v === undefined || v === null || v === '') return;
      out.push({ code: code, value: num(v) });
    });
    return out;
  }
  /** Расхождения «итог из источника ≠ сумма строк», допуск 0,5 тыс. ₽. */
  function totalsMismatch(c) {
    return givenTotals(c.raw).map(function (t) {
      return { code: t.code, given: t.value, sum: c.b[t.code], diff: t.value - c.b[t.code] };
    }).filter(t => Math.abs(t.diff) >= 0.5);
  }
  /** Строки, введённые отрицательными там, где это невозможно. */
  function negativeLines(c) {
    const raw = c.raw || {};
    return ALL_LINES.filter(l => l.input && NEG_OK.indexOf(l.code) < 0).map(function (l) {
      return { code: l.code, label: l.label, value: num(raw[l.code]) };
    }).filter(x => x.value < 0);
  }
  /** Налог на прибыль против 2300 × ставка. Допуск — округление в отчётности
      и различия ПБУ 18/02, поэтому не больше 6 п. п. от прибыли до налога. */
  function taxCheck(c) {
    const tax = c.p['2410'];
    const expect = Math.max(0, c.ebt) * c.taxRate;
    const tol = Math.max(0.5, Math.abs(c.ebt) * 0.06);
    return { rate: c.taxRate, tax: tax, ebt: c.ebt, expect: expect, diff: tax - expect, ok: Math.abs(tax - expect) <= tol };
  }

  /* ------------------------------------------------------------- главный API */
  /** Строки коэффициентов: значения по годам, норматив, статус, здоровье.
      Чистая функция — зависит только от контекстов, параметров и отрасли. */
  function ratioRows(ctxs, prm, industryId, idx) {
    const li = (idx === undefined || idx === null || idx < 0 || idx >= ctxs.length) ? ctxs.length - 1 : idx;
    return RATIOS.map(function (r) {
      const norm = normFor(r, prm, industryId);
      const values = ctxs.map(c => { let v; try { v = r.f(c, ctxs); } catch (e) { v = null; } return (v === null || !isFinite(v)) ? null : v; });
      // Пропуски считаются и по каждому году: в таблице видно, где значение
      // опирается на незаполненные строки, а не только в отчётном году.
      const missingYears = ctxs.map((c, i) => COMP.missingFor(COMP.NEEDS[r.id], c.presence, i > 0 ? ctxs[i - 1].presence : null));
      const miss = missingYears[li];
      const partial = miss.length > 0;
      const v = values[li];
      // Неполный коэффициент не получает оценку: значение остаётся справочным,
      // но не влияет на группу, балл и рейтинг.
      const st = partial ? 'na' : statusOf(v, norm, r.dir, r.allowNeg);
      const prevV = li > 0 ? values[li - 1] : null;
      const delta = (v !== null && prevV !== null) ? v - prevV : null;
      const bm = (IND_BY_ID[industryId] && IND_BY_ID[industryId].bm[r.id] !== undefined) ? IND_BY_ID[industryId].bm[r.id] : null;
      return {
        id: r.id, grp: r.grp, name: r.name, short: r.short, unit: r.unit, dir: r.dir, desc: r.d,
        norm: norm, baseNorm: r.norm, values: values, value: v, status: st,
        health: partial ? null : health(v, norm, r.dir, r.allowNeg),
        partial: partial, missing: miss, missingYears: missingYears, partialYears: missingYears.map(x => x.length > 0),
        delta: delta, bm: bm, trend: delta === null ? 0 : (r.dir === 'low' ? -Math.sign(delta) : Math.sign(delta))
      };
    });
  }

  /** Риск-профиль: модели банкротства, класс ДН, интегральный балл. */
  function riskProfile(rows, last, prm, prevPresence) {
    const ms = models(last, prm, prevPresence);
    const dn = donorClass(last);
    const sc = scoreGroups(rows, prm);
    // Голосуют только модели и класс ДН, целиком обеспеченные заполненными
    // строками: иначе пропуск превратился бы в уверенную зону.
    const riskVotes = ms.filter(m => m.kind !== 'beaver' && !m.partial);
    if (!dn.partial) riskVotes.push(dn);
    const riskAvg = riskVotes.length ? riskVotes.reduce((s, m) => s + m.zone, 0) / riskVotes.length : null;
    // Без полных голосов риск-компонента не участвует: балл равен оценке групп.
    const riskPart = riskAvg === null ? null : (riskAvg / 2) * 100 * 0.2;
    // Перевод оценки групп в балл — одна формула для балла и обеих границ
    // диапазона: округление суммы групп до смешивания, иначе на полной базе
    // диапазон расходился бы с баллом на пункт.
    const mix = function (pts) {
      const p = Math.round(pts);
      return riskPart === null ? p : clamp(Math.round(p * 0.8 + riskPart), 0, 100);
    };
    // Потолок (нет активов / нет капитала / убыток) ограничивает и балл,
    // и верхнюю границу диапазона; нижнюю он не поднимает.
    const cap = last.A <= 0 ? 0 : last.E <= 0 ? 22 : last.np < 0 ? 48 : 100;
    const adjusted = Math.min(mix(sc.total), cap);
    const rating = ratingOf(adjusted);
    // Класс на неполной базе — предварительный: выпала целая группа весов
    // или внутри групп оценена лишь часть коэффициентов.
    const provisional = sc.coverage < COVERAGE_MIN || sc.ratioCoverage < COVERAGE_MIN;
    // Диапазон балла: незаполненные данные могли бы дать от 0 до 100, поэтому
    // группа с долей r посчитанных коэффициентов даёт интервал
    // [v·r, v·r + 100·(1−r)], а выпавшая — [0, 100]. Балл и класс не меняются:
    // диапазон лишь показывает, насколько вывод зависит от базы.
    let loG = 0, hiG = 0;
    Object.keys(sc.groups).forEach(function (g) {
      const x = sc.groups[g], w = x.weight;
      if (x.value === null) { hiG += w * 100; return; }
      const r = x.total ? x.complete / x.total : 0;
      loG += w * x.value * 100 * r;
      hiG += w * (x.value * 100 * r + 100 * (1 - r));
    });
    const wSum = sc.weightTotal || 1;
    const rawHigh = mix(hiG / wSum);
    // Балл обязан лежать внутри границ: так округление и потолок не могут
    // вывести его за них, а на полной базе диапазон — точка. capped — потолок
    // срезал верхнюю границу: по нему отличаем схлопнутый диапазон
    // предварительного класса от полной базы.
    const band = {
      low: Math.min(mix(loG / wSum), adjusted),
      high: Math.max(Math.min(rawHigh, cap), adjusted),
      capped: rawHigh > cap,
      provisional: provisional
    };
    const droppedGroups = Object.keys(sc.groups).filter(g => sc.groups[g].value === null).map(g => G[g].name);
    // Группы, попавшие в базу, но не целиком: «3 из 6 коэффициентов».
    const sparseGroups = Object.keys(sc.groups)
      .filter(g => sc.groups[g].value !== null && sc.groups[g].complete < sc.groups[g].total)
      .map(g => ({ name: G[g].name, count: sc.groups[g].complete, total: sc.groups[g].total, weight: sc.groups[g].weight }));
    return {
      models: ms, donor: dn, score: sc, ratingScore: adjusted, rating: rating,
      coverage: sc.coverage, ratioCoverage: sc.ratioCoverage,
      provisional: provisional, band: band, droppedGroups: droppedGroups, sparseGroups: sparseGroups,
      votes: riskVotes.length, votesTotal: ms.filter(m => m.kind !== 'beaver').length + 1
    };
  }

  /** Проверки отчётности и «золотое правило экономики». */
  function integrityChecks(last, completeness) {
    const checks = [];
    const diff = last.A - last.b['1700'];
    checks.push({ id: 'balance', ok: Math.abs(diff) < 0.5, label: 'Актив = Пассив', detail: Math.abs(diff) < 0.5 ? 'Баланс сходится' : 'Расхождение ' + fmtNum(diff) + ' тыс. ₽', severity: Math.abs(diff) < 0.5 ? 'ok' : 'bad' });
    const sums = totalsMismatch(last);
    const given = givenTotals(last.raw);
    checks.push({
      id: 'sums', ok: sums.length === 0, label: 'Итоги = суммы строк',
      detail: sums.length
        ? sums.slice(0, 3).map(x => 'стр. ' + x.code + ': в источнике ' + fmtNum(x.given) + ', по строкам ' + fmtNum(x.sum)).join('; ')
        : (given.length
          ? 'Заявленные итоги (' + given.length + ') совпадают с суммами строк'
          : 'Итоги пересчитаны из строк — расхождений нет'),
      severity: sums.length ? 'bad' : 'ok'
    });
    checks.push({ id: 'equity', ok: last.E > 0, label: 'Собственный капитал > 0', detail: last.E > 0 ? 'Чистые активы положительны' : 'Чистые активы отрицательны — признаки несостоятельности', severity: last.E > 0 ? 'ok' : 'bad' });
    checks.push({ id: 'naEq', ok: last.E >= last.b['1310'], label: 'Чистые активы ≥ уставного капитала', detail: last.E >= last.b['1310'] ? 'Требование ст. 30 ФЗ об ООО выполнено' : 'Нарушение: требуется уменьшение УК или ликвидация', severity: last.E >= last.b['1310'] ? 'ok' : 'warn' });
    checks.push({ id: 'profit', ok: last.np > 0, label: 'Прибыльность периода', detail: last.np > 0 ? 'Чистая прибыль ' + fmtNum(last.np) : 'Убыток ' + fmtNum(last.np), severity: last.np > 0 ? 'ok' : 'bad' });
    const tx = taxCheck(last);
    checks.push({
      id: 'tax', ok: tx.ok, label: 'Налог на прибыль = 2300 × ставка',
      detail: '2410 = ' + fmtNum(tx.tax) + ', ставка ' + fmtNum(tx.rate * 100, 1) + ' % от 2300 (' + fmtNum(tx.ebt) + ') = ' + fmtNum(tx.expect) +
        (tx.ok ? '' : ' — расхождение ' + fmtNum(tx.diff) + ' тыс. ₽'),
      severity: tx.ok ? 'ok' : 'warn'
    });
    const negs = negativeLines(last);
    checks.push({
      id: 'negatives', ok: negs.length === 0, label: 'Нет отрицательных значений, которых быть не может',
      detail: negs.length
        ? negs.slice(0, 4).map(x => x.code + ' = ' + fmtNum(x.value)).join('; ') + ' — активы и расходы вводятся положительными'
        : 'Отрицательных строк нет',
      severity: negs.length ? 'bad' : 'ok'
    });
    const gr = goldenRule(last);
    if (gr) checks.push({ id: 'golden', ok: gr.ok, label: '«Золотое правило экономики»', detail: gr.ok ? 'T прибыли > T выручки > T активов > 100 %' : (gr.partial ? 'Выполнено частично (прибыль отстаёт)' : 'Нарушено: экстенсивный рост'), severity: gr.ok ? 'ok' : (gr.partial ? 'warn' : 'bad') });
    if (completeness) {
      const gaps = completeness.criticalMissing.length;
      checks.push({
        id: 'completeness', ok: gaps === 0, label: 'Полнота исходных данных',
        detail: 'Заполнено ' + completeness.filled + ' из ' + completeness.total + ' строк' +
          (completeness.assumed.length ? ', ' + completeness.assumed.length + ' принято за ноль' : '') +
          (gaps ? '; ' + completeness.partial + ' коэффициентов без оценки' : ''),
        severity: gaps ? 'warn' : 'ok'
      });
    }
    checks.push({ id: 'sos', ok: last.sos > 0, label: 'СОС > 0', detail: last.sos > 0 ? 'Собственные оборотные средства есть' : 'Внеоборотные активы финансируются не собственным капиталом', severity: last.sos > 0 ? 'ok' : 'warn' });
    checks.push({ id: 'amort', ok: last.amort > 0, label: 'Данные об амортизации', detail: last.amort > 0 ? 'EBITDA рассчитывается корректно' : 'Не заполнена амортизация — EBITDA = EBIT', severity: last.amort > 0 ? 'ok' : 'info' });
    return { checks: checks, golden: gr };
  }

  function analyze(company, params, idx) {
    const prm = params || defaultParams();
    const ctxs = company.years.map((y, i) => makeCtx(company, i, prm));
    // Отчётный год задаётся отдельно от истории: выбранный год становится
    // текущим, а остальные годы остаются в контекстах целиком. Раньше «текущим»
    // был последний год, поэтому выбор года обрезал все поздние годы.
    const li = (idx === undefined || idx === null || idx < 0 || idx >= ctxs.length) ? ctxs.length - 1 : idx;
    const last = ctxs[li];
    const industryId = company.industry;

    const rows = ratioRows(ctxs, prm, industryId, li);
    const byId = {}; rows.forEach(r => byId[r.id] = r);
    const completeness = COMP.summary(ctxs.map(c => c.presence), rows, li);
    // Полнота предыдущего года нужна средним, разложению ROE и моделям с динамикой.
    const prevPresence = li > 0 ? ctxs[li - 1].presence : null;
    // Разложение ROE считается один раз: тот же объект уходит и в выводы.
    const dup = dupont(last, prevPresence);

    const risk = riskProfile(rows, last, prm, prevPresence);
    const ms = risk.models, dn = risk.donor, sc = risk.score;
    const adjusted = risk.ratingScore, rating = risk.rating;
    const integrity = integrityChecks(last, completeness);
    const checks = integrity.checks, gr = integrity.golden;
    return {
      company: company, params: prm, ctxs: ctxs, last: last, lastIdx: li, rows: rows, byId: byId,
      completeness: completeness,
      models: ms, donor: dn, score: sc, rating: rating, ratingScore: adjusted,
      weightCoverage: risk.coverage, ratingRatioCoverage: risk.ratioCoverage,
      ratingProvisional: risk.provisional, ratingBand: risk.band,
      ratingDroppedGroups: risk.droppedGroups, ratingSparseGroups: risk.sparseGroups,
      riskVotes: risk.votes, riskVotesTotal: risk.votesTotal,
      vertical: vertical(ctxs),
      horizontal: horizontal(ctxs, ['1600', '1100', '1200', '1300', '1400', '1500', '2110', '2100', '2200', '2300', '2400']),
      golden: gr, dupont: dup, checks: checks,
      conclusions: conclusions(rows, ms, dn, rating, adjusted, last, dup, prm, company, risk),
      methodologyCount: RATIOS.length + ms.length + 6
    };
  }

  function defaultParams() {
    return {
      taxRate: 25, wacc: 18, inflation: 7.5, fixedShare: 35,
      units: 'thousand', decimals: 2, industryNorms: false, compareIndustry: true,
      weights: Object.assign({}, GROUP_WEIGHTS), norms: {}, fedorovaScale: 'shares',
      density: 'cozy', sparks: true, theme: 'light'
    };
  }

  /* --------------------------------------------------------------- выводы */
  function fmtNum(v, dec) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const d = dec === undefined ? 0 : dec;
    return v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function rv(rows, id, dec) { const r = rows.find(x => x.id === id); return r ? fmtNum(r.value, dec === undefined ? 2 : dec) : '—'; }

  /** Почему база неполная: выпавшие группы и группы, оценённые частично. */
  function coverageGaps(droppedGroups, sparseGroups) {
    const parts = [];
    if (droppedGroups && droppedGroups.length) parts.push('не оценены: ' + droppedGroups.join(', '));
    if (sparseGroups && sparseGroups.length) {
      parts.push('неполные группы: ' + sparseGroups.map(g => g.name + ' (' + g.count + ' из ' + g.total + ')').join(', '));
    }
    return parts.length ? parts.join('; ') : 'не хватает коэффициентов';
  }

  function conclusions(rows, ms, dn, rating, score, last, d, prm, company, risk) {
    const out = [];
    const by = {}; rows.forEach(r => by[r.id] = r);
    const st = id => by[id] ? by[id].status : 'na';
    const nm = id => by[id] ? by[id].name : id;

    out.push({
      grp: 'summary', title: 'Интегральная оценка',
      text: 'Финансовое состояние «' + company.name + '» по итогам ' + last.year + ' года оценено в ' + score + ' баллов из 100 — ' + rating.label.toLowerCase() + ' (условный рейтинг ' + rating.code + '). ' +
        (dn.partial
          ? 'Класс платёжеспособности по Донцовой — Никифоровой не определён: не заполнено ' + dn.missing.map(COMP.labelOf).join(', ') + '. '
          : 'Класс платёжеспособности по Донцовой — Никифоровой: ' + dn.name + ' (' + dn.points + ' баллов из 100). ') +
        'Из ' + ms.length + ' моделей прогнозирования банкротства ' +
        ms.filter(m => m.zone === 0 && !m.partial).length + ' указывают на высокий риск, ' +
        ms.filter(m => m.zone === 2 && !m.partial).length + ' — на низкий.' +
        (ms.filter(m => m.partial).length ? ' ' + ms.filter(m => m.partial).length + ' моделей без оценки: не заполнены строки.' : '') +
        ' База рейтинга — ' + Math.round(risk.coverage * 100) + ' % весов групп, оценено ' +
        Math.round(risk.ratioCoverage * 100) + ' % коэффициентов' +
        (risk.provisional
          ? ': класс предварительный — ' + coverageGaps(risk.droppedGroups, risk.sparseGroups) + '.'
          : '.'),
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

    out.push({
      grp: 'prof', title: 'Рентабельность и факторный анализ',
      text: 'ROS ' + rv(rows, 'ros', 1) + ' %, ROA ' + rv(rows, 'roa', 1) + ' %, ROE ' + rv(rows, 'roe', 1) + ' %, ROIC ' + rv(rows, 'roic', 1) + ' % при WACC ' + prm.wacc + ' %. ' +
        (d ? 'Разложение DuPont: ROE = маржа ' + fmtNum(d.margin, 1) + ' % × оборачиваемость ' + fmtNum(d.turn, 2) + ' × мультипликатор капитала ' + fmtNum(d.lev, 2) + '. ' : '') +
        (d && d.partial ? 'Факторный ROE справочный: не заполнено ' + d.missing.map(COMP.labelOf).join(', ') + '. ' : '') +
        (by.spread.value !== null ? (by.spread.value > 0 ? 'Спред ROIC − WACC положительный (' + fmtNum(by.spread.value, 1) + ' п. п.) — бизнес создаёт стоимость. ' : 'Спред ROIC − WACC отрицательный (' + fmtNum(by.spread.value, 1) + ' п. п.) — доходность ниже стоимости капитала, стоимость разрушается. ') : '') +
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
  // Демо-портфель вынесен в src/seed.js; ядро получает готовую фабрику.
  const seedData = createSeedData({ num: num, inputCodes: ALL_LINES.filter(l => l.input).map(l => l.code) });
  const seedCompanies = seedData.seedCompanies;
  function balancePlug(d) { return seedData.balancePlug(d); }

  /* -------------------------------------------- стандарты отчётности */
  // Маппинг статей МСФО на строки РСБУ живёт в src/standards.js. Функции здесь
  // только собирают суммы: числа РСБУ не пересчитываются, оценочные строки
  // помечаются флагом, чтобы интерфейс показал необходимость корректировки.
  function standardRows(norm) {
    return STD.IFRS_LINES.map(function (line) {
      let value = null;
      if (line.src && line.src.length) {
        value = 0;
        line.src.forEach(function (p) {
          value += (p.sign === -1 ? -1 : 1) * num(norm ? norm[p.code] : 0);
        });
      }
      return Object.assign({}, line, { value: value });
    });
  }
  /* ----------------------------------------- экономический анализ */
  /** Экономические показатели по годам: значения, изменение за год.
      Чистая функция контекстов — коэффициенты и модели не затрагивает. */
  function economicRows(ctxs, idx) {
    const li = (idx === undefined || idx === null || idx < 0 || idx >= ctxs.length) ? ctxs.length - 1 : idx;
    const lastPres = ctxs[li].presence;
    const prevPres = li > 0 ? ctxs[li - 1].presence : null;
    return ECON_ROWS.map(function (r) {
      const values = ctxs.map(function (c) {
        let v; try { v = r.f(c, ctxs); } catch (e) { v = null; }
        return (v === null || !isFinite(v)) ? null : v;
      });
      const value = values[li];
      const prev = li > 0 ? values[li - 1] : null;
      // Показатель, считанный по пропущенным строкам, — справочный.
      const missing = COMP.missingFor(r.need, lastPres, prevPres);
      return {
        id: r.id, grp: r.grp, name: r.name, short: r.short, unit: r.unit, dir: r.dir, note: r.note,
        values: values, value: value, delta: (value !== null && prev !== null) ? value - prev : null,
        partial: missing.length > 0, missing: missing
      };
    });
  }

  /* --------------------------------------- управленческий анализ */
  /** Целевые KPI против факта: значение, цель, отклонение, светофор.
      Факт берётся из коэффициентов или экономического слоя, поэтому
      числа РСБУ и результаты Модулей 1–2 остаются неизменными. */
  function managementKpis(a) {
    const econ = {};
    economicRows(a.ctxs, a.lastIdx).forEach(function (r) { econ[r.id] = r; });
    const rows = MGMT.MGMT_KPIS.map(function (d) {
      const src = d.source.kind === 'ratio' ? a.byId[d.source.id] : econ[d.source.id];
      const values = src ? src.values : [];
      const value = src ? src.value : null;
      const prev = (a.lastIdx || 0) > 0 ? values[a.lastIdx - 1] : null;
      const norm = d.target.slice();
      // KPI, опирающийся на пропущенные строки, не получает светофор.
      const partial = !!(src && src.partial);
      const status = partial ? 'na' : statusOf(value, norm, d.dir);
      let deviation = null;
      if (value !== null && isFinite(value)) {
        if (d.dir === 'range') {
          if (value < norm[0]) deviation = (value - norm[0]) / (Math.abs(norm[0]) || 1) * 100;
          else if (value > norm[1]) deviation = (value - norm[1]) / (Math.abs(norm[1]) || 1) * 100;
          else deviation = 0;
        } else if (d.dir === 'high') {
          deviation = (value - norm[0]) / (Math.abs(norm[0]) || 1) * 100;
        } else {
          deviation = (norm[1] - value) / (Math.abs(norm[1]) || 1) * 100;
        }
      }
      return {
        id: d.id, grp: d.grp, name: d.name, short: d.short, unit: d.unit, dir: d.dir,
        cfo: d.cfo, period: d.period, target: norm, note: d.note,
        values: values, value: value, prev: prev,
        delta: (value !== null && prev !== null) ? value - prev : null,
        deviation: partial ? null : deviation, status: status,
        partial: partial, missing: (src && src.missing) ? src.missing : []
      };
    });
    const counts = { good: 0, warn: 0, bad: 0, na: 0 };
    rows.forEach(function (r) { counts[r.status] += 1; });
    const score = Math.round((counts.good + counts.warn * 0.5) / rows.length * 100);
    return { rows: rows, counts: counts, score: score };
  }

  function mappingStats() {
    const out = { total: STD.IFRS_LINES.length, direct: 0, aggregate: 0, estimated: 0, unmapped: 0 };
    STD.IFRS_LINES.forEach(function (l) {
      out[l.method] = (out[l.method] || 0) + 1;
      if (!l.src || !l.src.length) out.unmapped += 1;
    });
    return out;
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
      kpp: String(raw.kpp == null ? '' : raw.kpp).replace(/\s/g, ''),
      ogrn: String(raw.ogrn == null ? '' : raw.ogrn).replace(/\s/g, ''),
      okpo: String(raw.okpo == null ? '' : raw.okpo).replace(/\s/g, ''),
      okved: String(raw.okved == null ? '' : raw.okved).trim(),
      address: String(raw.address == null ? '' : raw.address).trim(),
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

  /* -------------------------------------------------- обмен отчётностью CSV */
  // Пустая ячейка выгружается пустой: при обратной загрузке она остаётся
  // пропуском, а не становится явным нулём (правило «пустая ячейка ≠ ноль»).
  function csvNumber(v) { return (typeof v === 'number' && isFinite(v)) ? String(v) : ''; }
  function statementCsv(company) {
    const years = company.years.map(y => y.year);
    const rows = [['Код', 'Показатель'].concat(years).join(';')];
    ALL_LINES.filter(l => l.input).forEach(function (l) {
      rows.push([l.code, '"' + l.label + '"'].concat(company.years.map(y => csvNumber(y.data[l.code]))).join(';'));
    });
    EXTRAS.forEach(function (x) {
      rows.push(['x_' + x.key, '"' + x.label + '"'].concat(company.years.map(y => csvNumber((y.extra || {})[x.key]))).join(';'));
    });
    return rows.join('\r\n');
  }
  // Разбор с учётом кавычек: подписи шаблона содержат запятые («численность, чел.»),
  // поэтому резать строку по любому из разделителей нельзя — колонки съезжают.
  function csvDelimiter(line) {
    const counts = { ';': 0, ',': 0, '\t': 0 };
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { q = !q; continue; }
      if (!q && counts[ch] !== undefined) counts[ch]++;
    }
    // при равенстве приоритет у «;», затем у табуляции, затем у запятой
    return [';', '\t', ','].reduce((best, d) => counts[d] > counts[best] ? d : best);
  }
  function splitCsvLine(line, delim) {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }
  function readStatementCsv(text) {
    const lines = String(text).replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
    if (!lines.length) throw new Error('Файл пуст');
    const delim = csvDelimiter(lines[0]);
    return { head: splitCsvLine(lines[0], delim).map(s => s.trim()), rows: lines.slice(1).map(ln => splitCsvLine(ln, delim)) };
  }
  // План импорта: что именно запишется, без изменения компании. Тот же проход,
  // что и у записи, поэтому предпросмотр и импорт не могут разойтись.
  // Незнакомые коды и пустые ячейки считаются, а не теряются молча.
  // Годы в заголовке в свободной форме: «2024», «2024 год», «на 31.12.2024».
  // Берём последний год из подписи, чтобы дата 31.12.2024 не читалась как 2031.
  function yearColumns(head) {
    const out = [];
    (head || []).forEach(function (v, i) {
      const m = String(v == null ? '' : v).match(/(?:19|20)\d{2}/g);
      if (m) out.push({ y: parseInt(m[m.length - 1], 10), i: i });
    });
    return out;
  }
  function planStatement(company, head, rows, opts) {
    const o = opts || {};
    const scale = isFinite(o.scale) && o.scale > 0 ? o.scale : 1;
    const yearCols = yearColumns(head);
    if (!yearCols.length) throw new Error('В заголовке не найдены колонки с годами (например 2023;2024)');
    const byYear = {};
    company.years.forEach(y => { byYear[y.year] = y; });
    const plan = {
      years: yearCols.map(yc => ({ year: yc.y, exists: !!byYear[yc.y] })),
      cells: [], unknown: [], rowsRead: rows.length, rowsRecognized: 0, emptyCells: 0
    };
    const seenUnknown = {};
    rows.forEach(function (cells) {
      const code = String(cells[0] || '').trim();
      const isExtra = code.slice(0, 2) === 'x_';           // x_amort, x_headcount…
      const key = isExtra ? code.slice(2) : code;
      const knownExtra = isExtra && EXTRAS.some(x => x.key === key);
      if (!knownExtra && !(LINE_BY_CODE[key] && LINE_BY_CODE[key].input)) {
        if (code && !seenUnknown[code]) { seenUnknown[code] = 1; plan.unknown.push(code); }
        return;
      }
      plan.rowsRecognized++;
      yearCols.forEach(function (yc) {
        const raw = String(cells[yc.i] === undefined ? '' : cells[yc.i]).replace(/\s/g, '').replace(',', '.');
        const val = parseFloat(raw) * scale;
        if (raw === '' || !isFinite(val)) { plan.emptyCells++; return; }
        const y = byYear[yc.y];
        const bag = y ? (isExtra ? (y.extra || {}) : y.data) : null;
        plan.cells.push({
          year: yc.y, key: key, field: isExtra ? 'extra' : 'code', val: val,
          before: bag ? bag[key] : undefined
        });
      });
    });
    if (Array.isArray(o.years)) plan.cells = plan.cells.filter(c => o.years.indexOf(c.year) >= 0);
    plan.changed = plan.cells.filter(c => c.before !== c.val);
    plan.added = plan.changed.filter(c => c.before === undefined || c.before === null).length;
    plan.overwritten = plan.changed.length - plan.added;
    plan.same = plan.cells.length - plan.changed.length;
    return plan;
  }
  function applyStatementPlan(company, plan) {
    const byYear = {};
    company.years.forEach(y => { byYear[y.year] = y; });
    plan.cells.forEach(function (c) {
      let y = byYear[c.year];
      if (!y) { y = byYear[c.year] = { year: c.year, data: {}, extra: {} }; company.years.push(y); }
      if (c.field === 'extra') { y.extra = y.extra || {}; y.extra[c.key] = c.val; } else y.data[c.key] = c.val;
    });
    company.years.sort((a, b) => a.year - b.year);
    return plan.cells.length;
  }
  // Запись таблицы отчётности в компанию: строка 1 — заголовок с годами, колонка 1 —
  // код строки (1150, x_amort…). Пустые и нечисловые ячейки пропускаются.
  function statementRows(company, head, rows) {
    return applyStatementPlan(company, planStatement(company, head, rows));
  }

  /* --------------------------------------------------------------- экспорт */
  function csvOf(analysis, params) {
    const dec = params.decimals;
    const head = ['Код/ID', 'Показатель', 'Ед.'].concat(analysis.ctxs.map(c => String(c.year))).concat(['Норматив', 'Оценка']);
    const lines = [head.join(';')];
    const stName = { good: 'норма', warn: 'внимание', bad: 'риск', na: '—' };
    analysis.rows.forEach(function (r) {
      lines.push([r.id, '"' + r.name + '"', unitLabel(r.unit)]
        .concat(r.values.map(v => v === null ? '' : fmtNum(v, dec).replace(/\s/g, '')))
        .concat([normLabel(r.norm, r.dir), r.partial ? 'неполные данные' : stName[r.status]]).join(';'));
    });
    lines.push('');
    lines.push('Модель;Значение;Зона');
    analysis.models.forEach(m => lines.push(['"' + m.name + '"', fmtNum(m.value, 3).replace(/\s/g, ''), '"' + m.label + '"'].join(';')));
    // Балл выгружается с базой: сравнивать рейтинги с разной базой нельзя,
    // а класс на неполных данных — предварительный.
    lines.push('');
    // Хвост блока — как в массовой сводке: «База весов, %; Диапазон балла;
    // Класс рейтинга». Имена и порядок колонок совпадают, значения тоже:
    // диапазон форматирует одна функция bandText.
    lines.push('Рейтинг;Балл;Код;Оценка;База весов, %;База коэффициентов, %;Диапазон балла;Класс рейтинга');
    lines.push(['Интегральный рейтинг', analysis.ratingScore, analysis.rating.code, '"' + analysis.rating.label + '"',
      Math.round(analysis.weightCoverage * 100), Math.round(analysis.ratingRatioCoverage * 100),
      bandText(analysis.ratingBand),
      analysis.ratingProvisional ? 'предварительный' : 'итоговый'].join(';'));
    return '\ufeff' + lines.join('\r\n');
  }
  // Диапазон балла одной строкой — единственный форматер для интерфейса,
  // отчёта и выгрузок. У полной базы по умолчанию «—» (CSV): панель
  // передаёт empty: '', потому что там пустой диапазон не выводится, а бейдж
  // рядом с баллом — prefix: true, чтобы получить «диапазон 41–48».
  // point — для сравнения: у компании с полной базой диапазон тоже нужен,
  // хотя в интерфейсе он схлопнут и не выводится.
  // Схлопнутый диапазон предварительного класса — не полная база: потолок
  // фиксирует балл при любом заполнении пропусков, поэтому точка выводится
  // с пометкой «(потолок)», а не как «—».
  function bandText(band, opts) {
    const o = opts || {};
    if (!band) return '';
    const pre = o.prefix ? 'диапазон ' : '';
    if (band.high > band.low) return pre + band.low + '–' + band.high;
    if (!band.provisional) {
      if (o.point) return pre + band.low + '–' + band.high;
      return o.empty === undefined ? '—' : o.empty;
    }
    return pre + (band.capped ? band.low + ' (потолок)' : band.low + '–' + band.high);
  }
  /* ----------------------------------------------- сравнение двух рейтингов */
  /** Сопоставимость двух рейтингов: баллы сравниваются напрямую только у
      итоговых классов. При неполной базе сравниваются диапазоны: пересечение —
      порядок не определён, непересечение — порядок устойчив, потому что
      границы не сдвинутся ни при каком заполнении пропусков. */
  function ratingCompare(a, b) {
    const x = a.ratingBand, y = b.ratingBand;
    const full = !a.ratingProvisional && !b.ratingProvisional;
    const low = Math.max(x.low, y.low), high = Math.min(x.high, y.high);
    const overlap = low <= high;
    return {
      full: full, overlap: overlap,
      low: overlap ? low : null, high: overlap ? high : null,
      delta: full ? a.ratingScore - b.ratingScore : null,
      // 'below' — a ниже b, 'above' — выше; null, если порядок не определён.
      order: overlap ? null : (x.high < y.low ? 'below' : 'above'),
      comparable: full || !overlap
    };
  }
  /* База рейтинга одной строкой: доля весов групп и, если она неполна, доля
     посчитанных коэффициентов. Одна формулировка для панели, отчёта и
     контекста модели. */
  function basePct(a) {
    return Math.round(a.weightCoverage * 100) + ' % весов' +
      (a.ratingRatioCoverage < 1 ? ' · ' + Math.round(a.ratingRatioCoverage * 100) + ' % коэффициентов' : '');
  }
  function unitLabel(u) { return { x: 'раз', '%': '%', pp: 'п. п.', days: 'дн.', thous: 'тыс. ₽', rub: 'тыс. ₽/чел.', 'мес': 'мес.', 'шт': 'шт.' }[u] || u; }
  function normLabel(norm, dir) {
    if (norm[0] === null && norm[1] === null) return '—';
    if (norm[0] !== null && norm[1] !== null) return norm[0] + '…' + norm[1];
    if (norm[0] !== null) return '≥ ' + norm[0];
    return '≤ ' + norm[1];
  }

  const api = {
    DATA: DATA, BALANCE: BALANCE, PNL: PNL, ALL_LINES: ALL_LINES, MODELS: MODELS, LINE_BY_CODE: LINE_BY_CODE, EXTRAS: EXTRAS,
    INDUSTRIES: INDUSTRIES, IND_BY_ID: IND_BY_ID, GROUPS: G, RATIOS: RATIOS, RATIO_BY_ID: RATIO_BY_ID,
    GROUP_WEIGHTS: GROUP_WEIGHTS, defaultParams: defaultParams, normalize: normalize, makeCtx: makeCtx,
    STANDARDS: STD.STANDARDS, IFRS_METHODS: STD.IFRS_METHODS, IFRS_STATEMENTS: STD.IFRS_STATEMENTS,
    IFRS_LINES: STD.IFRS_LINES, IFRS_ADJUSTMENTS: STD.IFRS_ADJUSTMENTS,
    standardRows: standardRows, mappingStats: mappingStats,
    ECON_GROUPS: ECON.ECON_GROUPS, ECON_INDICATORS: ECON.ECON_INDICATORS, economicRows: economicRows,
    MGMT_KPIS: MGMT.MGMT_KPIS, MGMT_LEVERS: MGMT.MGMT_LEVERS, FORECAST_METHODS: MGMT.FORECAST_METHODS,
    managementKpis: managementKpis, applyDupontLevers: MGMT.applyDupontLevers, forecastSeries: MGMT.forecastSeries,
    analyze: analyze, balancePlug: balancePlug, models: models, donorClass: donorClass, dupont: dupont, goldenRule: goldenRule,
    totalsMismatch: totalsMismatch, givenTotals: givenTotals, negativeLines: negativeLines, taxCheck: taxCheck,
    NEG_OK: NEG_OK, TOTAL_CODES: TOTAL_CODES,
    statusOf: statusOf, health: health, normFor: normFor, ratingOf: ratingOf, scoreGroups: scoreGroups, COVERAGE_MIN: COVERAGE_MIN, seedCompanies: seedCompanies,
    sanitizeYears: sanitizeYears, sanitizeCompany: sanitizeCompany, sanitizeCompanies: sanitizeCompanies,
    sanitizeCompaniesReport: sanitizeCompaniesReport,
    completeness: COMP, COMPLETENESS: COMP,
    csvOf: csvOf, statementCsv: statementCsv, readStatementCsv: readStatementCsv, statementRows: statementRows, yearColumns: yearColumns,
    planStatement: planStatement, applyStatementPlan: applyStatementPlan,
    csvDelimiter: csvDelimiter, splitCsvLine: splitCsvLine, coverageGaps: coverageGaps, bandText: bandText,
    basePct: basePct, ratingCompare: ratingCompare,
    fmtNum: fmtNum, unitLabel: unitLabel, normLabel: normLabel, num: num, div: div, pct: pct
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
