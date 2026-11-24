/* ============================================================================
   ФинСпектр · реестр моделей банкротства
   ----------------------------------------------------------------------------
   Каждая модель — запись { id, name, compute(ctx) }. compute получает контекст
   года (ctx.c), параметры (ctx.params), общие факторы X (ctx.x) и коллектор
   ctx.push: модель кладёт в него свой результат. null означает «модель не
   применима к этим данным» (например, нет собственного капитала для X₄).
   need — строки и доп. показатели, из которых модель берёт числа: если хоть
   одна не заполнена, модель получает partial и не голосует за рейтинг.
   Добавление модели — две строки здесь (need и compute), без правки analyze().
   ========================================================================== */
(function (root) {
  'use strict';

  function createBankruptcyModels(h) {
    const div = h.div, num = h.num, pct = h.pct;

    function zoneOf(v, cuts, labels) { // cuts ascending
      for (let i = 0; i < cuts.length; i++) if (v < cuts[i]) return { zone: i, label: labels[i] };
      return { zone: cuts.length, label: labels[labels.length - 1] };
    }
    const ZL = ['Высокий риск', 'Серая зона', 'Низкий риск'];

    return [
    /* Альтман, 5-факторная (публичные производственные компании) */
    {
      id: 'altman5',
      name: 'Модель Альтмана Z′ · непубличные компании',
      need: { c: ['1600', '1200', '1500', '1370', '2300', '2330', '1300', '1400', '2110'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      if (x4 !== null) {
        // Z′ (Altman, 1983) — модификация для непубличных компаний: X₄ — балансовый СК.
        const t = [[0.717, x1, 'ЧОК / Активы'], [0.847, x2, 'Нераспр. прибыль / Активы'], [3.107, x3, 'EBIT / Активы'], [0.420, x4, 'СК / Обязательства'], [0.998, x5, 'Выручка / Активы']];
        const z = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(z, [1.23, 2.90], ZL);
        push({ formula: 'Z′ = 0,717·X₁ + 0,847·X₂ + 3,107·X₃ + 0,420·X₄ + 0,998·X₅', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Z′ < 1,23 — высокая вероятность банкротства; 1,23…2,90 — неопределённость; > 2,90 — устойчивость. Коэффициенты и пороги — из модификации для непубличных компаний, где X₄ — балансовый, а не рыночный капитал.', kind: 'z' });
      }
      }
    },
    /* Альтман Z'' — непроизводственные / развивающиеся рынки */
    {
      id: 'altmanZ2',
      name: 'Модель Альтмана Z″ · непроизводственные компании',
      need: { c: ['1600', '1200', '1500', '1370', '2300', '2330', '1300', '1400'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      if (x4 !== null) {
        const t = [[6.56, x1, 'ЧОК / Активы'], [3.26, x2, 'Нераспр. прибыль / Активы'], [6.72, x3, 'EBIT / Активы'], [1.05, x4, 'СК / Обязательства']];
        const z = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(z, [1.1, 2.6], ZL);
        push({ formula: 'Z″ = 6,56·X₁ + 3,26·X₂ + 6,72·X₃ + 1,05·X₄', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Для рынков капитала с низкой ликвидностью к Z″ добавляют 3,25 (поправка на страновой риск).', kind: 'z' });
      }
      }
    },
    /* Таффлер */
    {
      id: 'taffler',
      name: 'Модель Таффлера',
      need: { c: ['2200', '1500', '1200', '1400', '1600', '2110'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      {
        const a = div(c.op, c.CL) || 0, b = div(c.CA, c.L) || 0, d = div(c.CL, TA) || 0, e = div(c.sales, TA) || 0;
        const t = [[0.53, a, 'Прибыль от продаж / КО'], [0.13, b, 'Оборотные активы / Обязательства'], [0.18, d, 'КО / Активы'], [0.16, e, 'Выручка / Активы']];
        const z = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(z, [0.2, 0.3], ZL);
        push({ formula: 'Z = 0,53·X₁ + 0,13·X₂ + 0,18·X₃ + 0,16·X₄', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Z > 0,3 — низкий риск; Z < 0,2 — высокий.', kind: 'z' });
      }
      }
    },
    /* Лис */
    {
      id: 'lis',
      name: 'Модель Лиса',
      need: { c: ['1200', '1500', '2200', '1370', '1600', '1300', '1400'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      {
        const t = [[0.063, div(c.wc, TA) || 0, 'ЧОК / Активы'], [0.092, div(c.op, TA) || 0, 'Прибыль от продаж / Активы'], [0.057, div(c.retained, TA) || 0, 'Нераспр. прибыль / Активы'], [0.001, x4 === null ? 0 : x4, 'СК / Обязательства']];
        const z = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(z, [0.037, 0.06], ['Высокий риск', 'Пограничное состояние', 'Низкий риск']);
        push({ formula: 'Z = 0,063·X₁ + 0,092·X₂ + 0,057·X₃ + 0,001·X₄', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Пороговое значение 0,037.', kind: 'z' });
      }
      }
    },
    /* Спрингейт */
    {
      id: 'springate',
      name: 'Модель Спрингейта',
      need: { c: ['1200', '1500', '1600', '2300', '2330', '2110'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      {
        const t = [[1.03, x1, 'ЧОК / Активы'], [3.07, x3, 'EBIT / Активы'], [0.66, div(c.ebt, c.CL) || 0, 'Прибыль до налога / КО'], [0.4, x5, 'Выручка / Активы']];
        const z = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(z, [0.862, 1.5], ZL);
        push({ formula: 'Z = 1,03·A + 3,07·B + 0,66·C + 0,4·D', value: z, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'Z < 0,862 — компания в зоне банкротства.', kind: 'z' });
      }
      }
    },
    /* Ольсон O-score */
    {
      id: 'ohlson',
      name: 'Модель Ольсона · O-score',
      need: { c: ['1600', '1400', '1500', '1200', '2400'], p: ['2400'], e: ['amort'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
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
          push({ formula: 'P = 1 / (1 + e^−O)', value: p * 100, unit: '%', zone: 2 - zz.zone, label: zz.label, note: 'Логит-модель: вероятность банкротства в течение года. Факторы оригинала: OENEG (обязательства > активов), INTWO (убыток два года), CHIN (динамика ЧП). Адаптация: размер активов нормирован к млн ₽ вместо ln(TA/GNP).', kind: 'p', terms: [{ w: 1, x: o, label: 'O-score (логит)', c: o }] });
        }
      }
      }
    },
    /* Бивер — набор из 5 индикаторов */
    {
      id: 'beaver',
      name: 'Система показателей Бивера',
      need: { c: ['2400', '1400', '1500', '1600', '1200'], e: ['amort'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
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
        push({ formula: '5 индикаторов · три состояния', value: bad, unit: 'шт', zone: zone, label: ['Кризисное состояние', 'Неустойчивое состояние', 'Благополучное состояние'][zone], note: 'Сравнение с эталонами «благополучие / за 5 лет / за 1 год до банкротства».', kind: 'beaver', items: items });
      }
      }
    },
    /* Сайфуллин — Кадыков */
    {
      id: 'saifulin',
      name: 'Модель Сайфуллина — Кадыкова',
      need: { c: ['1300', '1100', '1200', '1500', '2110', '1600', '2200', '2400'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      {
        const k1 = div(c.sos, c.CA) || 0, k2 = div(c.CA, c.CL) || 0, k3 = div(c.sales, TA) || 0,
          k4 = div(c.op, c.sales) || 0, k5 = div(c.np, c.E) || 0;
        const t = [[2, k1, 'Обеспеченность СОС'], [0.1, k2, 'Текущая ликвидность'], [0.08, k3, 'Оборот активов'], [0.45, k4, 'Рентабельность продаж'], [1, k5, 'Рентабельность СК']];
        const r = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(r, [1, 1.6], ['Неудовлетворительное', 'Удовлетворительное', 'Устойчивое']);
        push({ formula: 'R = 2·K₁ + 0,1·K₂ + 0,08·K₃ + 0,45·K₄ + K₅', value: r, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zz.zone, label: zz.label, note: 'R < 1 — финансовое состояние неудовлетворительное.', kind: 'z' });
      }
      }
    },
    /* Иркутская модель (ГМУ) */
    {
      id: 'irkutsk',
      name: 'Иркутская модель (ИГЭА)',
      need: { c: ['1200', '1500', '1600', '2400', '1300', '2110', '2120', '2210', '2220'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      {
        const t = [[8.38, div(c.wc, TA) || 0, 'ЧОК / Активы'], [1, div(c.np, c.E) || 0, 'ЧП / СК'], [0.054, div(c.sales, TA) || 0, 'Выручка / Активы'], [0.63, div(c.np, c.costs) || 0, 'ЧП / Затраты']];
        const r = t.reduce((s, i) => s + i[0] * i[1], 0);
        const zz = zoneOf(r, [0, 0.18, 0.32, 0.42], ['Максимальный риск', 'Высокий риск', 'Средний риск', 'Низкий риск', 'Минимальный риск']);
        const zone = zz.zone >= 3 ? 2 : (zz.zone === 2 ? 1 : 0);
        push({ formula: 'R = 8,38·K₁ + K₂ + 0,054·K₃ + 0,63·K₄', value: r, unit: 'x', terms: t.map(i => ({ w: i[0], x: i[1], label: i[2], c: i[0] * i[1] })), zone: zone, label: zz.label, note: 'R > 0,42 — минимальная вероятность банкротства (до 10 %).', kind: 'z' });
      }
      }
    },
    /* Федорова, 2-факторная */
    {
      id: 'fedorova',
      name: 'Двухфакторная модель Федоровой',
      need: { c: ['1200', '1500', '1400', '1600'] },
      compute: function (ctx) {
        const c = ctx.c, params = ctx.params, push = ctx.push;
        const TA = ctx.x.TA, x1 = ctx.x.x1, x2 = ctx.x.x2, x3 = ctx.x.x3, x4 = ctx.x.x4, x5 = ctx.x.x5;
      {
        const ctl = div(c.CA, c.CL) || 0;
        // Классическая запись — доля долга в долях единицы (0…1). Вариант ×100 даёт
        // заметно более чувствительную шкалу и включается переключателем в параметрах.
        const debt = (params.fedorovaScale === 'percent' ? pct(div(c.L, TA)) : div(c.L, TA)) || 0;
        const z = -0.3877 - 1.0736 * ctl + 0.0579 * debt;
        // Чем выше Z, тем хуже состояние — зона тоже инвертируется.
        const zz = zoneOf(z, [-0.2, 0], ['Низкий риск', 'Пограничное', 'Высокий риск']);
        push({ formula: 'Z = −0,3877 − 1,0736·Ктл + 0,0579·(ЗК/А, %)', value: z, unit: 'x',                 terms: [{ w: -1.0736, x: ctl, label: 'Текущая ликвидность', c: -1.0736 * ctl }, { w: 0.0579, x: debt, label: 'Доля ЗК, %', c: 0.0579 * debt }], zone: 2 - zz.zone, label: zz.label, note: 'Z > 0 — высокая вероятность банкротства. Доля заёмного капитала — в долях единицы (0…1); при таком масштабе модель реагирует в основном на низкую ликвидность, поэтому в параметрах можно включить запись ×100.', kind: 'z' });
      }
      }
    },
    ];
  }

  const api = { createBankruptcyModels: createBankruptcyModels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinModels = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
