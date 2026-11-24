/* ============================================================================
   Проверки отчётности: итоги против сумм строк, баланс, налог и отрицательные
   значения. Каждая проверка получает свой тест — и на срабатывание, и на
   отсутствие ложного срабатывания.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

const params = E.defaultParams();
const INPUT_CODES = E.ALL_LINES.filter(l => l.input).map(l => l.code);
// Фикстуры объявляют нули явно: пустая ячейка — это «не заполнено».
const fill = data => { const o = Object.assign({}, data); INPUT_CODES.forEach(c => { if (o[c] === undefined) o[c] = 0; }); return o; };
const mk = data => ({
  id: 'chk', name: 'Проверки', inn: '7700000009', industry: 'manufact',
  years: [{ year: 2025, data: fill(data), extra: { amort: 0, headcount: 0, dividends: 0, invest: 0 } }]
});
const check = (a, id) => a.checks.find(c => c.id === id);

// Сбалансированная база: активы 1000 = капитал 600 + краткосрочные 400;
// прибыль до налога 500, налог 100 — как 20 % из 25 %-й ставки в пределах допуска.
const base = {
  '1210': 600, '1250': 400,
  '1310': 100, '1370': 500,
  '1520': 400,
  '2110': 2000, '2120': 1500, '2410': 100
};

test('сверка итогов: заявленный итог сравнивается с суммой строк', () => {
  const plain = E.analyze(mk(base), params);
  assert.equal(check(plain, 'sums').severity, 'ok', 'без заявленных итогов');
  assert.match(check(plain, 'sums').detail, /пересчитаны из строк/);

  // Источник передал итоги, и они совпадают.
  const exact = E.analyze(mk(Object.assign({}, base, { '1200': 1000, '1600': 1000, '1700': 1000 })), params);
  assert.equal(check(exact, 'sums').severity, 'ok');
  assert.match(check(exact, 'sums').detail, /Заявленные итоги \(3\)/);

  // Итог раздела и валюта баланса расходятся с суммами строк.
  const bad = E.analyze(mk(Object.assign({}, base, { '1200': 1100, '1600': 1200 })), params);
  const c = check(bad, 'sums');
  assert.equal(c.severity, 'bad');
  assert.match(c.detail, /стр\. 1200/);
  assert.match(c.detail, /стр\. 1600/);
  assert.match(c.detail, /в источнике 1\s100, по строкам 1\s000/);
});

test('баланс: 1600 = 1700', () => {
  assert.equal(check(E.analyze(mk(base), params), 'balance').severity, 'ok', 'актив равен пассиву');

  const bad = E.analyze(mk(Object.assign({}, base, { '1520': 300 })), params);
  const c = check(bad, 'balance');
  assert.equal(c.severity, 'bad');
  assert.match(c.detail, /Расхождение 100/);
});

test('налог на прибыль: 2410 против 2300 × ставка', () => {
  const ok = check(E.analyze(mk(base), params), 'tax');
  assert.equal(ok.severity, 'ok', '20 % от прибыли при ставке 25 % — в пределах допуска');
  assert.match(ok.detail, /2410 = 100/);
  assert.match(ok.detail, /25,0 %/);

  const none = check(E.analyze(mk(Object.assign({}, base, { '2410': 0 })), params), 'tax');
  assert.equal(none.severity, 'warn', 'налог не начислен при прибыли');
  assert.match(none.detail, /расхождение/);

  const atRate = check(E.analyze(mk(base), Object.assign(E.defaultParams(), { taxRate: 20 })), 'tax');
  assert.equal(atRate.severity, 'ok', 'ровно по ставке');
});

test('отрицательные значения допустимы только там, где возможны', () => {
  assert.equal(check(E.analyze(mk(base), params), 'negatives').severity, 'ok');

  const loss = E.analyze(mk(Object.assign({}, base, { '1370': -500 })), params);
  assert.equal(check(loss, 'negatives').severity, 'ok', 'непокрытый убыток бывает отрицательным');

  const asset = E.analyze(mk(Object.assign({}, base, { '1210': -600 })), params);
  const c = check(asset, 'negatives');
  assert.equal(c.severity, 'bad');
  assert.match(c.detail, /1210 = -600/);

  const expense = E.analyze(mk(Object.assign({}, base, { '2120': -1500 })), params);
  assert.equal(check(expense, 'negatives').severity, 'bad', 'расходы вводятся положительными');
});

test('демо-набор проходит новые проверки без расхождений', () => {
  const p = Object.assign(E.defaultParams(), { taxRate: 25 });
  E.seedCompanies().forEach(function (co) {
    const a = E.analyze(co, p);
    ['sums', 'balance', 'tax', 'negatives'].forEach(id => {
      assert.equal(check(a, id).severity, 'ok', co.id + ': ' + id);
    });
  });
});
