/* ============================================================================
   ФинСпектр · полнота исходных данных
   ----------------------------------------------------------------------------
   Пустая ячейка отчётности и явный ноль — разные вещи: экспорт ФНС часто
   опускает нулевые строки, а аналитик может не успеть заполнить форму.
   Модуль отвечает на два вопроса без DOM:

   1) какие вводимые строки не заполнены (при расчёте они считаются нулём);
   2) какие коэффициенты нельзя оценивать, пока строки не заполнены.

   Зависимость задаётся теми строками, которые формула действительно читает;
   итоги раскрываются до вводимых строк по sum из src/data.js. Поэтому пропуск
   любой строки внутри итога делает неполными все коэффициенты на этом итоге,
   а строки, которых нет ни в одной формуле (2510, 2520), на оценку не влияют.
   ========================================================================== */
(function (root) {
  'use strict';

  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.FinData;
  const ALL = DATA.BALANCE.concat(DATA.PNL);
  const INPUTS = ALL.filter(l => l.input);
  const BY_CODE = {};
  ALL.forEach(l => { BY_CODE[l.code] = l; });

  // c — строки текущего года (можно итоги), p — строки предыдущего года
  // (только то, что усредняется или служит базой), e — дополнительные
  // показатели из блока «Дополнительные данные».
  const NEEDS = {
    /* ликвидность */
    cal: { c: ['1250', '1240', '1500'] },
    cbl: { c: ['1250', '1240', '1230', '1500'] },
    ctl: { c: ['1200', '1500'] },
    wc: { c: ['1200', '1500'] },
    wcShare: { c: ['1200', '1500', '1600'] },
    sos: { c: ['1300', '1100'] },
    sosInv: { c: ['1300', '1100', '1210'] },
    permInv: { c: ['1300', '1400', '1100', '1210'] },
    maneuver: { c: ['1300', '1100'] },
    payAbility: { c: ['1500', '2110'] },
    restore: { c: ['1200', '1500'], p: ['1200', '1500'] },
    liquidAssets: { c: ['1250', '1240', '1600'] },

    /* устойчивость */
    autonomy: { c: ['1300', '1600'] },
    leverage: { c: ['1400', '1500', '1300'] },
    debtRatio: { c: ['1400', '1500', '1600'] },
    financing: { c: ['1300', '1400', '1500'] },
    finStab: { c: ['1300', '1400', '1600'] },
    permIndex: { c: ['1100', '1300'] },
    debtEbitda: { c: ['1410', '1510', '2300'], e: ['amort'] },
    netDebtEbitda: { c: ['1410', '1510', '2300', '1250', '1240'], e: ['amort'] },
    icr: { c: ['2300'] },
    debtService: { c: ['1410', '1510', '2110'] },
    shortDebtShare: { c: ['1500', '1600'] },
    equityGrowth: { c: ['1370', '1300'] },
    realAssets: { c: ['1150', '1210', '1120', '1600'] },

    /* рентабельность */
    gpm: { c: ['2100'] },
    ebitdaMargin: { c: ['2300'], e: ['amort'] },
    opm: { c: ['2200'] },
    ros: { c: ['2400'] },
    roa: { c: ['2400', '1600'], p: ['1600'] },
    roaEbit: { c: ['2300', '1600'], p: ['1600'] },
    roe: { c: ['2400', '1300'], p: ['1300'] },
    roic: { c: ['2300', '1300', '1410', '1510', '1250', '1240'] },
    costReturn: { c: ['2200'] },
    prodReturn: { c: ['2110'], e: ['headcount'] },
    fixedAssetReturn: { c: ['2400', '1150'] },
    spread: { c: ['2300', '1300', '1410', '1510', '1250', '1240'] },

    /* деловая активность */
    assetTurn: { c: ['2110', '1600'], p: ['1600'] },
    faTurn: { c: ['2110', '1150'] },
    equityTurn: { c: ['2110', '1300'], p: ['1300'] },
    wcTurn: { c: ['2110', '1200'], p: ['1200'] },
    dio: { c: ['1210', '2120'], p: ['1210'] },
    dso: { c: ['1230', '2110'], p: ['1230'] },
    dpo: { c: ['1520', '2120'], p: ['1520'] },
    opCycle: { c: ['1210', '1230', '2120', '2110'], p: ['1210', '1230'] },
    ccc: { c: ['1210', '1230', '1520', '2120', '2110'], p: ['1210', '1230', '1520'] },
    invTurn: { c: ['2120', '1210'], p: ['1210'] },
    arTurn: { c: ['2110', '1230'], p: ['1230'] },
    arApRatio: { c: ['1230', '1520'] },
    cashTurn: { c: ['2110', '1250'] },

    /* потоки, рычаги, стоимость */
    ebitda: { c: ['2300'], e: ['amort'] },
    dOL: { c: ['2200'] },
    dFL: { c: ['2300'] },
    bep: { c: ['2200'] },
    safetyMargin: { c: ['2200'] },
    cmRatio: { c: ['2200'] },
    eva: { c: ['2300', '1300', '1410', '1510', '1250', '1240'] },
    sgr: { c: ['2400', '1300'], p: ['1300'], e: ['dividends'] },
    retention: { c: ['2400'], e: ['dividends'] },
    fcfProxy: { c: ['2300', '2410', '1200', '1500'], p: ['1200', '1500'], e: ['amort', 'invest'] },
    salesGrowth: { c: ['2110'], p: ['2110'] },
    profitGrowth: { c: ['2400'], p: ['2400'] },
    assetGrowth: { c: ['1600'], p: ['1600'] }
  };

  /* Факторное разложение ROE — не строка таблицы коэффициентов, но такой же
     расчёт по строкам: чистая прибыль и выручка отчётного года, средние по
     активам и капиталу; итоги раскрываются до вводимых строк. */
  const DUPONT = { c: ['2400', '2110', '1600', '1300'], p: ['1600', '1300'] };

  const EXTRA_LABEL = {};
  DATA.EXTRAS.forEach(x => { EXTRA_LABEL[x.key] = x.label; });

  /* ------------------------------------------------ наличие строк в периоде */
  // Число (включая 0) — строка заполнена; пусто, прочерк и текст — пропуск.
  const toNum = function (v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = parseFloat(v.replace(/\s/g, '').replace(',', '.'));
      return isFinite(n) ? n : null;
    }
    return null;
  };

  function presence(data, extra) {
    const filled = {};
    const missing = [];
    INPUTS.forEach(function (l) {
      if (toNum(data && data[l.code]) === null) missing.push(l.code);
      else filled[l.code] = true;
    });
    const extrasMissing = [];
    const extrasFilled = {};
    DATA.EXTRAS.forEach(function (x) {
      if (toNum(extra && extra[x.key]) === null) extrasMissing.push(x.key);
      else extrasFilled[x.key] = true;
    });
    return {
      filled: filled, missing: missing,
      extrasFilled: extrasFilled, extrasMissing: extrasMissing,
      total: INPUTS.length, count: INPUTS.length - missing.length
    };
  }

  /* ------------------------------------------- раскрытие итогов до строк */
  const leafCache = {};
  function leaves(code, seen) {
    const key = code[0] === '-' ? code.slice(1) : code;
    if (leafCache[key]) return leafCache[key];
    const line = BY_CODE[key];
    if (!line) return [];
    if (line.input) return (leafCache[key] = [key]);
    const skip = seen || {};
    if (skip[key]) return [];
    skip[key] = true;
    const out = [];
    (line.sum || []).forEach(function (c) { leaves(c, skip).forEach(l => { if (out.indexOf(l) < 0) out.push(l); }); });
    return (leafCache[key] = out);
  }

  // Все вводимые строки, от которых зависит хотя бы один коэффициент.
  // Используются и для сводки «какие значимые строки пропущены».
  const NEED_LEAVES = [];
  Object.keys(NEEDS).forEach(function (id) {
    (NEEDS[id].c || []).concat(NEEDS[id].p || []).forEach(function (code) {
      leaves(code).forEach(function (leaf) {
        if (NEED_LEAVES.indexOf(leaf) < 0) NEED_LEAVES.push(leaf);
      });
    });
  });

  const byCode = (a, b) => a.localeCompare(b, 'ru');
  function uniq(list) { return list.filter((x, i) => list.indexOf(x) === i); }

  function missingOf(codes, pres) {
    const out = [];
    (codes || []).forEach(function (code) {
      leaves(code).forEach(function (leaf) { if (!pres.filled[leaf]) out.push(leaf); });
    });
    return uniq(out);
  }

  function missingCritical(pres) {
    return NEED_LEAVES.filter(code => !pres.filled[code]).sort(byCode);
  }

  /** Строки и дополнительные показатели, без которых расчёт по need неполный. */
  function missingOfNeed(need, pres, prevPres) {
    if (!need) return [];
    let out = missingOf(need.c, pres);
    if (need.p && prevPres) out = uniq(out.concat(missingOf(need.p, prevPres)));
    (need.e || []).forEach(function (key) {
      if (!pres.extrasFilled[key]) out.push('@' + key);
    });
    return uniq(out).sort(byCode);
  }

  /** Строки и дополнительные показатели, без которых коэффициент неполный. */
  function ratioMissing(id, pres, prevPres) {
    return missingOfNeed(NEEDS[id], pres, prevPres);
  }

  /** То же для факторного разложения ROE. */
  function dupontMissing(pres, prevPres) {
    return missingOfNeed(DUPONT, pres, prevPres);
  }

  function labelOf(code) {
    if (code[0] === '@') return EXTRA_LABEL[code.slice(1)] || code.slice(1);
    const line = BY_CODE[code];
    return line ? line.code + ' · ' + line.label : code;
  }

  /** Сводка для активного года: полнота формы, пропуски, покрытие оценками. */
  function summary(presences, rows) {
    const last = presences[presences.length - 1];
    const critical = missingCritical(last);
    const assessed = (rows || []).filter(r => r.status !== 'na').length;
    const partial = (rows || []).filter(r => r.partial).length;
    const coverage = rows && rows.length ? assessed / rows.length : 0;
    let level = 'ok';
    if (critical.length || partial) {
      level = (critical.length > 2 || coverage < 0.5) ? 'low' : 'partial';
    }
    return {
      total: last.total, filled: last.count,
      assumed: last.missing.slice(), extrasAssumed: last.extrasMissing.slice(),
      criticalMissing: critical, partial: partial, coverage: coverage, level: level,
      missingLabels: last.missing.map(labelOf)
    };
  }

  const api = {
    INPUTS: INPUTS, TOTAL: INPUTS.length, NEEDS: NEEDS,
    presence: presence, leaves: leaves,
    ratioMissing: ratioMissing, dupontMissing: dupontMissing, missingCritical: missingCritical,
    summary: summary, labelOf: labelOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinCompleteness = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
