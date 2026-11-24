/* ============================================================================
   Сценарный слой: золотые числа ненейтральных сценариев и арифметика рычагов.
   ----------------------------------------------------------------------------
   Эталон test/fixtures/scenario-golden.json снят с рабочей сборки до выноса
   пересчёта в src/scenario.js: те же ЧП, EBITDA, рейтинг, точка безубыточности
   и запас прочности видны на экране «Управление». Если семантика рычагов или
   порядок пересчёта изменятся, тест упадёт на конкретном числе.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const SCEN = require('../src/scenario.js');
const FSN = require('../src/sensitivity.js');
const golden = JSON.parse(readFileSync(new URL('./fixtures/scenario-golden.json', import.meta.url), 'utf8'));

const params = Object.assign(E.defaultParams(), golden.params);
const byId = {};
E.seedCompanies().forEach(co => { byId[co.id] = co; });

test('золото: ненейтральные сценарии дают снятые с экрана числа', () => {
  assert.ok(golden.cases.length >= 10, 'в эталоне должно быть несколько сценариев');
  golden.cases.forEach(function (want) {
    const co = byId[want.id];
    assert.ok(co, want.id + ': нет демо-компании');
    const idx = co.years.length - 1;
    const eff = SCEN.effective(co, idx, params, want.levers);
    const a = E.analyze(eff, params);
    const d = eff.years[idx].data;
    const n = E.normalize(d);
    const at = want.id + ' · ' + want.scenario;
    assert.equal(co.years[idx].year, want.year, at + ': год');
    assert.equal(a.last.np, want.np, at + ': чистая прибыль');
    assert.equal(a.last.ebitda, want.ebitda, at + ': EBITDA');
    assert.equal(n['2110'], want.sales, at + ': выручка');
    assert.equal(n['2120'] + n['2210'] + n['2220'], want.costs, at + ': полные затраты');
    assert.equal(n['2330'], want.interest, at + ': проценты к уплате');
    assert.equal(n['2410'], want.tax, at + ': налог на прибыль');
    assert.equal(n['1600'], want.assets, at + ': валюта баланса');
    assert.equal(n['1300'], want.equity, at + ': собственный капитал');
    assert.equal(n['1250'], want.cash, at + ': денежные средства');
    assert.equal(a.ratingScore, want.rating, at + ': интегральный рейтинг');
  });
});

test('золото: точка безубыточности и ЗФП совпадают с экраном', () => {
  const cases = golden.cases.filter(c => c.id === 'c4');
  const neutral = cases.find(c => c.scenario === 'neutral');
  const shifted = cases.find(c => c.scenario === 'price110-volume90');
  const value = function (be) {
    return [be.beRevenue, be.beVolume, be.cmRatio, be.safety].map(v => Number(v.toPrecision(9)));
  };
  /* С экрана: 294 202 · 44 % · 60,0 % · 55,6 % и при цене 110 / объёме 90 — 277 417 · 38 % · 63,7 % · 57,7 %. */
  assert.deepEqual(value(neutral.be), value({ beRevenue: 294201.60086928523, beVolume: 44.36881122836772, cmRatio: 60.04086975668168, safety: 55.63118877163228 }));
  assert.deepEqual(value(shifted.be), value({ beRevenue: 277417.0576050905, beVolume: 38.034108163927954, cmRatio: 63.673517960619705, safety: 57.73987981785782 }));
});

test('нейтральный сценарий не меняет ни одной строки РСБУ', () => {
  const co = byId.c4, idx = co.years.length - 1;
  const eff = SCEN.effective(co, idx, params, {});
  assert.deepEqual(eff.years, co.years, 'история и отчётный год должны совпасть');
  assert.equal(SCEN.scActive(SCEN.scDefaults()), false, 'полный нейтральный сценарий не активен');
});

test('доля переменных затрат без сдвига объёма — не сценарий', () => {
  const co = byId.c4, idx = co.years.length - 1;
  const eff = SCEN.effective(co, idx, params, { varShare: 30 });
  assert.deepEqual(eff.years[idx].data, co.years[idx].data, 'varShare сам чисел не меняет');
  assert.equal(SCEN.scActive(Object.assign(SCEN.scDefaults(), { varShare: 30 })), false);
});

/* Синтетическая компания с балансом, который сходится: 700 = 500 + 100 + 100. */
function synth() {
  return {
    id: 't', name: 'Тест', years: [{
      year: 2025, extra: {},
      data: {
        '2110': 1000, '2120': 600, '2210': 100, '2220': 100, '2100': 400, '2200': 200,
        '2300': 160, '2330': 40, '2400': 120, '2410': 40,
        '1410': 100, '1510': 100, '1250': 50, '1300': 500, '1600': 700
      }
    }]
  };
}
const row = function (sc) { return E.normalize(SCEN.effective(synth(), 0, params, sc).years[0].data); };

test('арифметика рычагов: выручка, переменные затраты и налог', () => {
  const d = row({ price: 110, volume: 90 });
  assert.equal(d['2110'], 990, 'выручка = факт × цена × объём');
  assert.equal(d['2120'], 564, 'себестоимость: 600 × 0,94');
  assert.equal(d['2210'], 94);
  assert.equal(d['2220'], 94);
  assert.equal(d['2300'], 198);
  assert.equal(d['2410'], 50, 'налог пересчитан по ставке 25 %');
});

test('арифметика рычагов: выручка падает, затраты стоят', () => {
  const d = row({ sales: 50 });
  assert.equal(d['2110'], 500);
  assert.equal(d['2120'], 600);
  assert.equal(d['2300'], -340);
  assert.equal(d['2410'], 0, 'при убытке налог обнуляется');
});

test('арифметика рычагов: долг переносит деньги на счёт, срок — нет', () => {
  const debt = row({ debt: 150 });
  assert.deepEqual([debt['1410'], debt['1510']], [150, 150]);
  assert.equal(debt['2330'], 60, 'проценты растут вместе с портфелем');
  assert.equal(debt['1250'], 150, 'занятые деньги приходят в денежные средства');
  assert.equal(debt['2410'], 35);

  const term = row({ term: 50 });
  assert.deepEqual([term['1410'], term['1510']], [0, 200], 'срок только перекладывает долг');
  assert.equal(term['2410'], 40, 'срок не меняет прибыль и налог остаётся фактическим');
  assert.equal(SCEN.scPnlChanged(Object.assign(SCEN.scDefaults(), { term: 50 })), false);
});

/* Числа сняты с рабочей сборки: ЧП и EBITDA для каждой компании. Если
   пересчёт молча сдвинется (например, объём перестанет тянуть переменную
   часть затрат или ставка перестанет масштабировать проценты), тест
   покажет конкретную пару значений. */
const SNAP = {
  'price110-volume80-var100': { c1: [71719, 139067], c4: [173314, 237459], c7: [45326, 186263] },
  'price110-volume80-var0': { c1: [-29695, 13746], c4: [107074, 149139], c7: [-69683, 56145] },
  rate150: { c1: [34868, 97108], c4: [165661, 228709], c7: [-1360, 139873] },
  term50: { c1: [42934, 97108], c4: [177869, 228709], c7: [11236, 139873] },
  term200: { c1: [42934, 97108], c4: [177869, 228709], c7: [11236, 139873] }
};

const run = function (id, levers) {
  const co = byId[id];
  const idx = co.years.length - 1;
  const eff = SCEN.effective(co, idx, params, levers);
  const a = E.analyze(eff, params);
  return { np: a.last.np, ebitda: a.last.ebitda, data: E.normalize(eff.years[idx].data) };
};

test('снапшоты: цена 110 / объём 80 при varShare 100 и 0, ставка 150, срок 50 и 200 %', () => {
  Object.keys(SNAP).forEach(function (name) {
    const want = golden.cases.find(c => c.scenario === name && c.id === 'c1');
    assert.ok(want, name + ': сценарий есть в эталоне');
    Object.keys(SNAP[name]).forEach(function (id) {
      const exp = SNAP[name][id];
      const got = run(id, want.levers);
      assert.deepEqual([got.np, got.ebitda], exp, id + ' · ' + name + ': ЧП и EBITDA');
      const goldenCase = golden.cases.find(c => c.scenario === name && c.id === id);
      assert.deepEqual([goldenCase.np, goldenCase.ebitda], exp, id + ' · ' + name + ': эталон в фикстуре');
    });
  });
});

test('снапшоты: срок кредита меняет только структуру долга', () => {
  ['c1', 'c4', 'c7'].forEach(function (id) {
    const neutral = golden.cases.find(c => c.id === id && c.scenario === 'neutral');
    [50, 200].forEach(function (term) {
      const got = run(id, { term: term });
      assert.deepEqual([got.np, got.ebitda], [neutral.np, neutral.ebitda],
        id + ' · срок ' + term + ': прибыль и EBITDA не зависят от срока');
      const debt = (got.data['1410'] || 0) + (got.data['1510'] || 0);
      const base = byId[id].years[byId[id].years.length - 1].data;
      assert.equal(debt, (base['1410'] || 0) + (base['1510'] || 0), id + ' · срок ' + term + ': сумма долга неизменна');
    });
    const t50 = run(id, { term: 50 }).data['1510'];
    const t200 = run(id, { term: 200 }).data['1510'];
    assert.ok(t200 <= t50, id + ': длинный срок не может увеличивать краткосрочную часть');
  });
});

test('varShare 100 и 0 дают разную чувствительность затрат к объёму', () => {
  ['c1', 'c4', 'c7'].forEach(function (id) {
    const full = run(id, { price: 110, volume: 80, varShare: 100 }).data;
    const none = run(id, { price: 110, volume: 80, varShare: 0 }).data;
    const wrap = function (d) { return (d['2120'] || 0) + (d['2210'] || 0) + (d['2220'] || 0); };
    assert.ok(wrap(none) > wrap(full), id + ': при varShare 100 затраты падают вместе с объёмом, при 0 — нет');
  });
});

test('водопад ЧП сходится к ΔЧП и к золотому числу', () => {
  const co = byId.c4, idx = co.years.length - 1;
  const fact = E.normalize(co.years[idx].data);
  const cur = E.normalize(SCEN.effective(co, idx, params, { price: 110, volume: 90 }).years[idx].data);
  const b = SCEN.npBridge(fact, cur);
  const want = golden.cases.find(c => c.id === 'c4' && c.scenario === 'price110-volume90');
  assert.equal(b.fact, 177869, 'старт водопада — факт');
  assert.equal(b.cur, want.np, 'финиш водопада — золотая ЧП');
  assert.equal(b.delta, b.cur - b.fact);
  assert.equal(b.steps.reduce((s, x) => s + x.value, 0), b.delta, 'сумма шагов равна ΔЧП');
  assert.ok(b.steps.length >= 6, 'в водопаде есть выручка, затраты, проценты и налог');
  b.steps.forEach(s => assert.equal(typeof s.value, 'number', s.label + ': шаг должен быть числом'));
});

test('импорт сценария не пропускает мусор и выход за диапазон', () => {
  const s = SCEN.sanitizeLevers({ sales: 999, price: 'x', term: 10.6, volume: 40, junk: 5 });
  assert.equal(s.sales, 150, 'верхняя граница рычага');
  assert.equal(s.price, 100, 'нечисло — нейтральное значение');
  assert.equal(s.term, 50, 'нижняя граница рычага');
  assert.equal(s.volume, 50);
  assert.equal(s.junk, undefined, 'неизвестные ключи отбрасываются');
  assert.deepEqual(Object.keys(s).sort(), SCEN.SC_LEVERS.map(l => l.key).sort(), 'набор рычагов полный');
});

test('сетка «цена × объём» и безубыточность сходятся с движком', () => {
  const co = byId.c4, idx = co.years.length - 1;
  const solve = function (over) {
    const a = E.analyze(SCEN.effective(co, idx, params, Object.assign({}, over)), params);
    return { np: a.last.np, ebitda: a.last.ebitda };
  };
  const g = FSN.priceVolumeGrid(solve, FSN.PRICE_STEPS, FSN.VOLUME_STEPS);
  const fact = E.analyze(co, params).last;
  assert.equal(g.np[2][2], fact.np, 'центр сетки — факт');
  assert.equal(g.ebitda[2][2], fact.ebitda);
  assert.deepEqual([g.np[0][0], g.np[4][4], g.np[4][0], g.np[0][4]], [92134, 251315, 141907, 181651],
    'углы сетки сняты с экрана');
});
