/* ============================================================================
   ФинСпектр · реестр формул коэффициентов
   ----------------------------------------------------------------------------
   Каждая формула — чистая функция контекста года (c). Метаданные коэффициента
   (название, норматив, группа) живут в src/data.js и ссылаются на формулу по
   идентификатору. Помощники передаёт ядро: собственных копий num/div здесь нет.
   ========================================================================== */
(function (root) {
  'use strict';

  function createRatioFormulas(h) {
    const num = h.num, div = h.div, clamp = h.clamp, pct = h.pct, days = h.days, addNull = h.addNull;
    return {
      cal: (c => div(c.cash + c.stInv, c.CL)),
      cbl: (c => div(c.cash + c.stInv + c.ar, c.CL)),
      ctl: (c => div(c.CA, c.CL)),
      wc: (c => c.wc),
      wcShare: (c => pct(div(c.wc, c.A))),
      sos: (c => c.sos),
      sosInv: (c => div(c.sos, c.inv)),
      permInv: (c => div(c.ownWc, c.inv)),
      maneuver: (c => c.E > 0 ? div(c.sos, c.E) : null),
      payAbility: (c => div(c.CL, c.sales / 12)),
      restore: ((c, all) => { if (!c.prev) return null; const k0 = div(c.prev['1200'], c.prev['1500']), k1 = div(c.CA, c.CL); if (k0 === null || k1 === null) return null; return (k1 + 0.5 * (k1 - k0)) / 2; }),
      liquidAssets: (c => pct(div(c.cash + c.stInv, c.A))),
      autonomy: (c => div(c.E, c.A)),
      leverage: (c => div(c.L, c.E)),
      debtRatio: (c => div(c.L, c.A)),
      financing: (c => div(c.E, c.L)),
      finStab: (c => div(c.E + c.b['1400'], c.A)),
      permIndex: (c => div(c.NCA, c.E)),
      debtEbitda: (c => c.ebitda > 0 ? div(c.debt, c.ebitda) : null),
      netDebtEbitda: (c => c.ebitda > 0 ? div(c.debt - c.cash - c.stInv, c.ebitda) : null),
      icr: (c => c.interest > 0 ? div(c.ebit, c.interest) : null),
      debtService: (c => div(c.debt, c.sales)),
      shortDebtShare: (c => pct(div(c.CL, c.A))),
      equityGrowth: (c => c.E > 0 ? pct(div(c.retained, c.E)) : null),
      realAssets: (c => pct(div(c.b['1150'] + c.inv + c.b['1120'], c.A))),
      gpm: (c => pct(div(c.gp, c.sales))),
      ebitdaMargin: (c => pct(div(c.ebitda, c.sales))),
      opm: (c => pct(div(c.op, c.sales))),
      ros: (c => pct(div(c.np, c.sales))),
      roa: (c => pct(div(c.np, c.Aavg))),
      roaEbit: (c => pct(div(c.ebit, c.Aavg))),
      roe: (c => c.Eavg > 0 ? pct(div(c.np, c.Eavg)) : null),
      roic: (c => c.invested > 0 ? pct(div(c.nopat, c.invested)) : null),
      costReturn: (c => pct(div(c.op, c.costs))),
      prodReturn: (c => c.headcount > 0 ? div(c.sales, c.headcount) : null),
      fixedAssetReturn: (c => pct(div(c.np, c.b['1150']))),
      spread: (c => { const r = pct(div(c.nopat, c.invested)); return r === null ? null : r - num(c.params.wacc); }),
      assetTurn: (c => div(c.sales, c.Aavg)),
      faTurn: (c => div(c.sales, c.b['1150'])),
      equityTurn: (c => c.Eavg > 0 ? div(c.sales, c.Eavg) : null),
      wcTurn: (c => div(c.sales, c.caAvg)),
      dio: (c => days(div(c.invAvg, c.cogs))),
      dso: (c => days(div(c.arAvg, c.sales))),
      dpo: (c => days(div(c.apAvg, c.cogs))),
      opCycle: (c => addNull(days(div(c.invAvg, c.cogs)), days(div(c.arAvg, c.sales)))),
      ccc: (c => { const dio = days(div(c.invAvg, c.cogs)), dso = days(div(c.arAvg, c.sales)), dpo = days(div(c.apAvg, c.cogs)); if (dio === null || dso === null || dpo === null) return null; return dio + dso - dpo; }),
      invTurn: (c => div(c.cogs, c.invAvg)),
      arTurn: (c => div(c.sales, c.arAvg)),
      arApRatio: (c => div(c.ar, c.ap)),
      cashTurn: (c => div(c.sales, c.cash)),
      ebitda: (c => c.ebitda),
      dOL: (c => div(c.sales - c.variable, c.op)),
      dFL: (c => div(c.ebit, c.ebt)),
      bep: (c => { const cm = div(c.sales - c.variable, c.sales); return cm && cm > 0 ? c.fixed / cm : null; }),
      safetyMargin: (c => { const cm = div(c.sales - c.variable, c.sales); if (!cm || cm <= 0) return null; const bep = c.fixed / cm; return pct(div(c.sales - bep, c.sales)); }),
      cmRatio: (c => pct(div(c.sales - c.variable, c.sales))),
      eva: (c => c.invested > 0 ? c.nopat - c.invested * num(c.params.wacc) / 100 : null),
      sgr: (c => { if (c.Eavg <= 0) return null; const roe = div(c.np, c.Eavg); if (roe === null) return null; const rr = c.np > 0 ? clamp(1 - div(c.dividends, c.np), 0, 1) : 1; return pct(roe * rr); }),
      retention: (c => c.np > 0 ? clamp(1 - div(c.dividends, c.np), 0, 1) : null),
      fcfProxy: (c => c.ebitda - c.capex - (c.wc - (c.prev ? c.prev['1200'] - c.prev['1500'] : c.wc)) - Math.max(0, c.p['2410'])),
      salesGrowth: (c => c.prev ? pct(div(c.sales, c.prev['2110'])) : null),
      profitGrowth: (c => (c.prev && c.prev['2400'] > 0 && c.np > 0) ? pct(div(c.np, c.prev['2400'])) : null),
      assetGrowth: (c => c.prev ? pct(div(c.A, c.prev['1600'])) : null),
    };
  }

  const api = { createRatioFormulas: createRatioFormulas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinRatios = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
