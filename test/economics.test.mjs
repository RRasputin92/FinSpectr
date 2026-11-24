/* ============================================================================
   Экономический анализ: добавленная стоимость, ресурсы, производительность.
   Проверяем целостность слоя данных и то, что модуль не меняет числа РСБУ.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const ECON = require('../src/economics.js');

const UNITS = ['thous', '%', 'x', 'rub'];

test('реестр экономических показателей целостен', () => {
  const groups = E.ECON_GROUPS.map(g => g.id);
  const fns = ECON.createEconFormulas({ num: E.num, div: E.div, pct: E.pct });
  const ids = new Set();
  E.ECON_INDICATORS.forEach(function (r) {
    assert.ok(!ids.has(r.id), 'дубликат id: ' + r.id);
    ids.add(r.id);
    assert.ok(groups.indexOf(r.grp) >= 0, r.id + ': неизвестная группа ' + r.grp);
    assert.ok(r.name && r.short && r.note, r.id + ': не заполнены название, сокращение или комментарий');
    assert.ok(UNITS.indexOf(r.unit) >= 0, r.id + ': неизвестная единица ' + r.unit);
    assert.equal(typeof fns[r.formula], 'function', r.id + ': нет формулы ' + r.formula);
  });
  groups.forEach(function (g) {
    assert.ok(E.ECON_INDICATORS.some(r => r.grp === g), g + ': группа без показателей');
  });
});

test('добавленная стоимость считается от выручки и материальных затрат', () => {
  E.seedCompanies().forEach(function (co) {
    const ctxs = co.years.map((y, i) => E.makeCtx(co, i, E.defaultParams()));
    const by = {};
    E.economicRows(ctxs).forEach(r => by[r.id] = r);
    ctxs.forEach(function (c, i) {
      const material = Math.max(0, c.cogs - c.amort);
      assert.equal(by.va.values[i], c.sales - material, co.name + ': ДС не равна выручке минус материалы');
      assert.equal(by.material.values[i], material);
      if (c.sales !== 0) assert.equal(by.vaShare.values[i], (c.sales - material) / c.sales * 100);
      if (c.cogs >= c.amort) assert.equal(by.va.values[i], c.gp + c.amort, co.name + ': ДС ≠ валовая прибыль + амортизация');
    });
  });
});

test('показатели считаются по всем годам и не дают NaN', () => {
  E.seedCompanies().forEach(function (co) {
    const ctxs = co.years.map((y, i) => E.makeCtx(co, i, E.defaultParams()));
    E.economicRows(ctxs).forEach(function (r) {
      assert.equal(r.values.length, ctxs.length, co.name + ' · ' + r.id + ': не все годы');
      r.values.forEach(v => assert.ok(v === null || isFinite(v), co.name + ' · ' + r.id + ': не число'));
    });
    const by = {}; E.economicRows(ctxs).forEach(r => by[r.id] = r);
    assert.notEqual(by.va.value, null, co.name + ': нет добавленной стоимости');
    assert.equal(by.vaGrowth.values[0], null, co.name + ': темп роста за первый год невозможен');
  });
});

test('экономический модуль не меняет анализ и суммы РСБУ', () => {
  const co = E.seedCompanies()[0];
  const base = JSON.stringify(E.analyze(co, E.defaultParams()));
  const ctxs = co.years.map((y, i) => E.makeCtx(co, i, E.defaultParams()));
  const snapshot = JSON.stringify(ctxs);

  E.economicRows(ctxs);

  assert.equal(JSON.stringify(ctxs), snapshot, 'контексты годов изменены модулем');
  assert.equal(JSON.stringify(E.analyze(co, E.defaultParams())), base, 'анализ изменился после экономических показателей');
});
