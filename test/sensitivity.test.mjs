/* ============================================================================
   Анализ чувствительности: сетка «цена × объём», tornado и безубыточность.
   Проверяем чистую математику на синтетическом решателе — без сценарного слоя
   и движка, чтобы тест ловил ошибки формул, а не настройки интерфейса.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const FSN = require('../src/sensitivity.js');

/* Синтетическая модель: выручка 1000 × цена × объём, переменные затраты 600
   следуют за объёмом, проценты 100 — за ставкой. */
function solve(over) {
  const sc = Object.assign({ price: 100, volume: 100, rate: 100 }, over || {});
  const revenue = 1000 * sc.price / 100 * sc.volume / 100;
  return {
    np: Math.round(revenue - 600 * sc.volume / 100 - 100 * sc.rate / 100),
    ebitda: Math.round(revenue - 500 * sc.volume / 100)
  };
}

test('сетка цена × объём: форма 5×5 и базовая ячейка из solve({})', () => {
  const g = FSN.priceVolumeGrid(solve, FSN.PRICE_STEPS, FSN.VOLUME_STEPS);
  assert.deepEqual(g.prices, [90, 95, 100, 105, 110]);
  assert.deepEqual(g.volumes, [90, 95, 100, 105, 110]);
  assert.equal(g.np.length, 5);
  assert.equal(g.ebitda.length, 5);
  g.np.forEach(row => assert.equal(row.length, 5));
  g.ebitda.forEach(row => assert.equal(row.length, 5));
  const base = solve({});
  assert.equal(g.np[2][2], base.np, 'центр сетки должен совпадать с фактом');
  assert.equal(g.ebitda[2][2], base.ebitda);
});

test('сетка растёт по цене и объёму и совпадает с прямым вызовом решателя', () => {
  const g = FSN.priceVolumeGrid(solve, FSN.PRICE_STEPS, FSN.VOLUME_STEPS);
  g.np.forEach(function (row) {
    for (let i = 1; i < row.length; i++) assert.ok(row[i] > row[i - 1], 'ЧП должна расти с ценой');
  });
  for (let i = 1; i < g.volumes.length; i++) {
    assert.ok(g.np[i][2] > g.np[i - 1][2], 'ЧП должна расти с объёмом');
  }
  for (let i = 0; i < g.volumes.length; i++) {
    for (let j = 0; j < g.prices.length; j++) {
      assert.equal(g.np[i][j], solve({ price: g.prices[j], volume: g.volumes[i] }).np);
      assert.equal(g.ebitda[i][j], solve({ price: g.prices[j], volume: g.volumes[i] }).ebitda);
    }
  }
});

test('tornado: порядок по силе влияния и знаки отклонений', () => {
  const levers = [
    { key: 'price', label: 'Цена реализации' },
    { key: 'volume', label: 'Физический объём' },
    { key: 'rate', label: 'Ставка по кредитам' }
  ];
  const tor = FSN.tornado(levers, 10, solve);
  assert.equal(tor.length, 3);
  /* цена двигает всю выручку, объём — только маржу, ставка — проценты */
  assert.deepEqual(tor.map(r => r.key), ['price', 'volume', 'rate']);
  tor.forEach(function (r) {
    assert.ok(r.swing > 0, r.key + ': плечо должно менять ЧП');
    assert.equal(r.swing, Math.abs(r.npUp - r.npDown));
    assert.ok(r.npLow <= 0 && r.npHigh >= 0, r.key + ': отклонения должны быть двусторонними');
  });
  assert.equal(tor[1].npLow, -40);
  assert.equal(tor[1].npHigh, 40);
  assert.equal(tor[1].swing, 80);
  assert.equal(tor[0].swing, 200);
});

test('tornado без влияния рычага даёт нулевое плечо, а не NaN', () => {
  const tor = FSN.tornado([{ key: 'rate', label: 'Ставка', neutral: 100 }], 10, function () {
    return { np: 100, ebitda: 150 };
  });
  assert.equal(tor[0].swing, 0);
  assert.equal(tor[0].npLow, 0);
  assert.equal(tor[0].npHigh, 0);
});

test('безубыточность и запас прочности по полным затратам', () => {
  const be = FSN.breakeven({ sales: 1000, costs: 800, varShare: 60, price: 100, volume: 100 });
  assert.equal(be.reachable, true);
  assert.equal(be.revenue, 1000);
  assert.equal(be.variable, 480);
  assert.equal(be.fixed, 320);
  assert.equal(be.contribution, 520);
  assert.ok(Math.abs(be.cmRatio - 52) < 1e-9);
  assert.ok(Math.abs(be.beRevenue - 615.3846153846154) < 1e-9);
  assert.ok(Math.abs(be.beVolume - 61.53846153846153) < 1e-9);
  assert.ok(Math.abs(be.safety - 38.46153846153847) < 1e-9);
});

test('безубыточность учитывает сдвиг цены и объёма', () => {
  const be = FSN.breakeven({ sales: 1000, costs: 800, varShare: 60, price: 110, volume: 90 });
  assert.equal(be.revenue, 990);
  assert.equal(be.variable, 432);
  assert.equal(be.fixed, 320);
  assert.ok(Math.abs(be.beVolume - 51.61290322580645) < 1e-9, 'объём безубыточности считается от базового');
  assert.ok(Math.abs(be.safety - 42.6523) < 5e-4);
});

test('отрицательный маржинальный доход: точка безубыточности не достигается', () => {
  [[100, 800, 60], [0, 500, 60], [500, 800, 100]].forEach(function (pair, i) {
    const be = FSN.breakeven({ sales: pair[0], costs: pair[1], varShare: pair[2], price: 100, volume: 100 });
    assert.equal(be.reachable, false, 'кейс ' + i);
    assert.equal(be.beRevenue, null);
    assert.equal(be.beVolume, null);
    assert.equal(be.safety, null);
  });
});

test('нулевые и отсутствующие данные не дают NaN', () => {
  const be = FSN.breakeven({ sales: 0, costs: 0 });
  assert.equal(be.reachable, false);
  assert.equal(be.cmRatio, null);
  const grid = FSN.priceVolumeGrid(function () { return { np: 0, ebitda: 0 }; });
  assert.equal(grid.np.length, 5);
  assert.ok(grid.np.every(row => row.every(v => v === 0)));
});
