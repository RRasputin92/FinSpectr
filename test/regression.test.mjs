/* ============================================================================
   Регрессия этапа 1: после выноса данных в src/data.js, формул — в
   src/ratios.js и разбиения analyze() числа демо-портфеля не меняются.
   Эталон снят с исходного движка до рефакторинга (test/fixtures).
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const golden = JSON.parse(readFileSync(new URL('./fixtures/seed-analysis.json', import.meta.url), 'utf8'));
const round = v => (v === null || v === undefined || !isFinite(v)) ? null : Number(v.toPrecision(12));

test('демо-портфель: коэффициенты, модели и рейтинг совпадают с эталоном', () => {
  const params = Object.assign(E.defaultParams(), golden.params);
  assert.deepEqual(E.RATIOS.map(r => [r.id, r.dir, r.norm, r.unit]), golden.meta,
    'направления, нормативы и единицы совпадают с эталоном');
  const companies = E.seedCompanies();
  assert.equal(companies.length, golden.companies.length, 'состав демо-портфеля');

  companies.forEach((co, i) => {
    const want = golden.companies[i];
    assert.equal(co.id, want.id);
    const a = E.analyze(co, params);
    assert.equal(a.ratingScore, want.ratingScore, co.id + ': интегральный балл');
    assert.deepEqual([a.rating.code, a.rating.zone], want.rating, co.id + ': рейтинг');
    assert.deepEqual(a.rows.map(r => [r.id, round(r.value), r.status, round(r.health)]), want.ratios, co.id + ': коэффициенты');
    assert.deepEqual(a.models.map(m => [m.id, round(m.value), m.zone, m.label]), want.models, co.id + ': модели');
    assert.deepEqual([a.donor.points, a.donor.cls, a.donor.name], want.donor, co.id + ': класс ДН');
    assert.deepEqual(a.checks.map(c => [c.id, c.severity]), want.checks, co.id + ': проверки отчётности');
  });
});

test('слой данных отделён от логики: метаданные сериализуемы, формулы — в реестре', () => {
  assert.equal(E.RATIOS.length, 63);
  for (const r of E.RATIOS) {
    assert.equal(typeof r.formula, 'string', r.id + ': formula — идентификатор, а не лямбда');
    assert.equal(typeof r.f, 'function', r.id + ': функция подставлена из реестра');
  }
  assert.doesNotThrow(
    () => JSON.stringify(E.BALANCE.concat(E.PNL, E.EXTRAS, E.INDUSTRIES, E.RATIOS)),
    'данные пригодны для выгрузки в JSON'
  );
  assert.ok(E.DATA && Array.isArray(E.DATA.RATIOS), 'слой данных доступен как FinData');
});

test('реестр моделей: { id, name, compute(ctx) } и демо-данные вне ядра', () => {
  assert.equal(E.MODELS.length, 10);
  const ids = new Set();
  for (const m of E.MODELS) {
    assert.equal(typeof m.id, 'string', 'у модели есть id');
    assert.equal(typeof m.name, 'string', m.id + ': у модели есть name');
    assert.equal(typeof m.compute, 'function', m.id + ': у модели есть compute');
    assert.equal(m.compute.length, 1, m.id + ': compute принимает контекст');
    ids.add(m.id);
  }
  assert.equal(ids.size, 10, 'идентификаторы моделей уникальны');
  const seed = require('../src/seed.js');
  assert.equal(typeof seed.createSeedData, 'function', 'генератор демо-портфеля — в слое данных');
});

