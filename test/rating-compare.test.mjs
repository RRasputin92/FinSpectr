/* ============================================================================
   Сопоставимость рейтингов
   ----------------------------------------------------------------------------
   Балл без базы и диапазона не сравнивается: у компании с пропусками он —
   лишь точка внутри интервала. ratingCompare формализует правило для
   ассистента: напрямую сравниваются итоговые баллы, иначе — диапазоны;
   пересечение запрещает ранжирование, непересечение даёт устойчивый порядок.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

const params = E.defaultParams();
const clone = v => JSON.parse(JSON.stringify(v));
const lastYear = c => c.years[c.years.length - 1];
const analysis = i => E.analyze(E.seedCompanies()[i], params);
// Компания демо-набора без одной строки последнего года.
const withMiss = (i, code) => {
  const c = clone(E.seedCompanies()[i]);
  delete lastYear(c).data[code];
  return E.analyze(c, params);
};

test('полная база: баллы сравниваются напрямую, разница — delta', () => {
  const a = analysis(0), b = analysis(1);
  const r = E.ratingCompare(a, b);
  assert.equal(r.full, true, 'оба класса итоговые');
  assert.equal(r.comparable, true);
  assert.equal(r.delta, a.ratingScore - b.ratingScore);
  assert.equal(r.delta, 13);
  assert.equal(r.overlap, false, 'точки 90 и 77 не пересекаются');
  assert.equal(r.order, 'above');
  assert.equal(r.low, null, 'пересечения нет — границ пересечения тоже');
  assert.equal(r.high, null);
});

test('неполная база и пересечение диапазонов: ранжировать нельзя', () => {
  const a = analysis(2);                 // 47 баллов, класс итоговый
  const b = withMiss(5, '2110');         // 48, класс предварительный, 41–48
  assert.equal(b.ratingProvisional, true);
  assert.equal(b.ratingBand.low, 41);
  assert.equal(b.ratingBand.high, 48);
  const r = E.ratingCompare(a, b);
  assert.equal(r.full, false);
  assert.equal(r.overlap, true, '47 попадает в 41–48');
  assert.equal(r.low, 47);
  assert.equal(r.high, 47);
  assert.equal(r.delta, null, 'разница баллов не выводится');
  assert.equal(r.order, null, 'порядок не определён');
  assert.equal(r.comparable, false);
});

test('непересекающиеся диапазоны: порядок устойчив и при неполной базе', () => {
  const a = withMiss(7, '1110');         // 22, предварительный, 22–22
  const b = withMiss(5, '2110');         // 48, предварительный, 41–48
  assert.equal(a.ratingProvisional, true);
  assert.equal(b.ratingProvisional, true);
  const r = E.ratingCompare(a, b);
  assert.equal(r.full, false);
  assert.equal(r.overlap, false);
  assert.equal(r.order, 'below', '22 ниже 41 при любом заполнении');
  assert.equal(r.comparable, true);
  assert.equal(r.delta, null, 'разницы баллов нет, есть только порядок');
});

test('совпадающие баллы: пересечение — точка, разница 0', () => {
  const a = analysis(0);
  const r = E.ratingCompare(a, a);
  assert.equal(r.full, true);
  assert.equal(r.overlap, true);
  assert.equal(r.low, a.ratingScore);
  assert.equal(r.high, a.ratingScore);
  assert.equal(r.delta, 0);
  assert.equal(r.order, null);
  assert.equal(r.comparable, true);
});
