/* ============================================================================
   Управленческий анализ: целевые KPI, рычаги DuPont и прогноз.
   Проверяем целостность слоя данных и неизменность чисел Модулей 1–2.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const M = require('../src/management.js');

const STATUSES = ['good', 'warn', 'bad', 'na'];

test('реестр целевых KPI и рычагов целостен', () => {
  const ids = new Set();
  const ratioIds = E.RATIOS.map(r => r.id);
  const econIds = E.ECON_INDICATORS.map(r => r.id);
  E.MGMT_KPIS.forEach(function (k) {
    assert.ok(!ids.has(k.id), 'дубликат id: ' + k.id);
    ids.add(k.id);
    assert.ok(k.name && k.short && k.cfo && k.period && k.note, k.id + ': не заполнены паспортные поля');
    assert.ok(k.unit === 'x' || k.unit === '%', k.id + ': неизвестная единица ' + k.unit);
    assert.ok(Array.isArray(k.target) && k.target.length === 2, k.id + ': цель должна быть парой границ');
    assert.ok(k.target[0] !== null || k.target[1] !== null, k.id + ': обе границы цели пусты');
    if (k.dir === 'high') assert.notEqual(k.target[0], null, k.id + ': у цели «не ниже» нет нижней границы');
    else if (k.dir === 'low') assert.notEqual(k.target[1], null, k.id + ': у цели «не выше» нет верхней границы');
    else if (k.dir === 'range') assert.ok(k.target[0] !== null && k.target[1] !== null, k.id + ': у коридора нет границ');
    else assert.fail(k.id + ': неизвестное направление ' + k.dir);
    const list = k.source.kind === 'ratio' ? ratioIds : k.source.kind === 'econ' ? econIds : null;
    assert.ok(list, k.id + ': неизвестный источник ' + k.source.kind);
    assert.ok(list.indexOf(k.source.id) >= 0, k.id + ': нет источника ' + k.source.id);
  });
  assert.equal(E.MGMT_LEVERS.length, 3, 'в DuPont должно быть три рычага');
  assert.equal(E.FORECAST_METHODS.length, 3, 'должно быть три метода прогноза');
});

test('KPI сравниваются с целями и дают статус по каждому показателю', () => {
  E.seedCompanies().forEach(function (co) {
    const a = E.analyze(co, E.defaultParams());
    const k = E.managementKpis(a);
    assert.equal(k.rows.length, E.MGMT_KPIS.length, co.name + ': не все KPI рассчитаны');
    assert.equal(k.counts.good + k.counts.warn + k.counts.bad + k.counts.na, k.rows.length, co.name + ': счётчики не сходятся');
    const econ = {}; E.economicRows(a.ctxs).forEach(r => econ[r.id] = r);
    k.rows.forEach(function (r) {
      assert.ok(STATUSES.indexOf(r.status) >= 0, co.name + ' · ' + r.id + ': неизвестный статус');
      const src = r.id && E.MGMT_KPIS.find(d => d.id === r.id);
      if (src.source.kind === 'ratio') assert.equal(r.value, a.byId[src.source.id].value, co.name + ' · ' + r.id + ': факт не из коэффициентов');
      else assert.equal(r.value, econ[src.source.id].value, co.name + ' · ' + r.id + ': факт не из экономического слоя');
      assert.ok(r.deviation === null || isFinite(r.deviation), co.name + ' · ' + r.id + ': отклонение не число');
    });
  });
});

test('рычаги DuPont масштабируют ROE согласованно', () => {
  const base = { margin: 10, turn: 1.5, lev: 2, roe: 30 };
  const same = E.applyDupontLevers(base, { margin: 100, turn: 100, lev: 100 });
  assert.deepEqual(same, base);
  const up = E.applyDupontLevers(base, { margin: 110, turn: 100, lev: 100 });
  assert.ok(Math.abs(up.roe - 33) < 1e-9, 'маржа +10 % должна дать ROE 33 %');
  const all = E.applyDupontLevers(base, { margin: 90, turn: 80, lev: 120 });
  assert.ok(Math.abs(all.roe - base.roe * 0.9 * 0.8 * 1.2) < 1e-9);
  assert.equal(E.applyDupontLevers(null, {}), null);
});

test('прогноз: тренд продолжает прямую, среднее сглаживает, данных мало — пусто', () => {
  const trend = E.forecastSeries([10, 20, 30, 40], 3, 'trend');
  assert.deepEqual(trend.map(v => Math.round(v * 1e6) / 1e6), [50, 60, 70]);
  assert.deepEqual(E.forecastSeries([7, 7, 7], 2, 'sma'), [7, 7]);
  const exp = E.forecastSeries([5, 9, 13, 17], 5, 'exp');
  assert.equal(exp.length, 5);
  exp.forEach(v => assert.ok(isFinite(v)));
  assert.deepEqual(E.forecastSeries([42], 3, 'trend'), [], 'одного наблюдения недостаточно');
  assert.deepEqual(E.forecastSeries([], 3, 'sma'), []);
  assert.deepEqual(E.forecastSeries([1, 2], 0, 'trend'), [3], 'горизонт не меньше одного периода');
});

test('управленческий модуль не меняет анализ, контексты и экономику', () => {
  const co = E.seedCompanies()[0];
  const a = E.analyze(co, E.defaultParams());
  const base = JSON.stringify(a);
  const ctxs = JSON.stringify(a.ctxs);
  const econ = JSON.stringify(E.economicRows(a.ctxs));

  E.managementKpis(a);
  E.applyDupontLevers(a.dupont, { margin: 90, turn: 110, lev: 105 });
  E.forecastSeries(a.ctxs.map(c => c.sales), 3, 'trend');

  assert.equal(JSON.stringify(a), base, 'анализ изменился после управленческих расчётов');
  assert.equal(JSON.stringify(a.ctxs), ctxs, 'контексты годов изменены');
  assert.equal(JSON.stringify(E.economicRows(a.ctxs)), econ, 'экономические показатели изменились');
});
