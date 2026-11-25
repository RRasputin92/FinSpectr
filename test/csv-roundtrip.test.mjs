/* ============================================================================
   Шаблон отчётности CSV: выгрузка → загрузка
   ----------------------------------------------------------------------------
   Пустая ячейка не должна превращаться в ноль: импорт пропускает пустые
   ячейки как «нет данных», поэтому и выгрузка обязана отдавать их пустыми,
   иначе пропуск возвращается нулём и правило «пустая ячейка ≠ ноль» теряется.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

const demo = () => JSON.parse(JSON.stringify(E.seedCompanies()[0]));
const lastData = c => c.years[c.years.length - 1].data;
const csvLine = (csv, code) => csv.split('\r\n').find(l => l.indexOf(code + ';') === 0) || '';
const freshCompany = () => ({ id: 'rt', name: 'RT', inn: '0000000000', industry: 'it', years: [] });

test('шаблон CSV: незаполненная строка выгружается пустой, явный ноль — нулём', () => {
  const c = demo();
  const d = lastData(c);
  delete d['2110'];
  assert.ok(csvLine(E.statementCsv(c), '1150').length > 0, 'строка есть в шаблоне');
  assert.ok(/;$/.test(csvLine(E.statementCsv(c), '2110')), 'пропуск в последнем году пуст: ' + csvLine(E.statementCsv(c), '2110'));
  d['2120'] = 0;
  assert.ok(/;0$/.test(csvLine(E.statementCsv(c), '2120')), 'явный ноль выгружается нулём');
});

test('round-trip: пропуск остаётся пропуском, нули и числа возвращаются как есть', () => {
  const c = demo();
  const d = lastData(c);
  const year = c.years[c.years.length - 1].year;
  delete d['2110'];
  d['2120'] = 0;
  d['2410'] = -1234.5;
  const t = E.readStatementCsv(E.statementCsv(c));
  const back = freshCompany();
  E.statementRows(back, t.head, t.rows);
  const got = back.years.find(y => y.year === year).data;
  assert.equal('2110' in got, false, 'пропуск не стал нулём');
  assert.equal(got['2120'], 0, 'явный ноль вернулся нулём');
  assert.equal(got['2410'], -1234.5, 'дробное отрицательное значение не потерялось');
  Object.keys(d).forEach(k => assert.equal(got[k], d[k], 'строка ' + k));
  assert.equal(back.years.length, c.years.length, 'число лет сохранилось');
});

test('round-trip: дополнительные показатели x_* не зануляются', () => {
  const c = demo();
  const y = c.years[c.years.length - 1];
  y.extra = y.extra || {};
  delete y.extra.headcount;
  y.extra.amort = 0;
  const t = E.readStatementCsv(E.statementCsv(c));
  const back = freshCompany();
  E.statementRows(back, t.head, t.rows);
  const got = back.years.find(v => v.year === y.year).extra;
  assert.equal('headcount' in got, false, 'пропуск доп. показателя остался пропуском');
  assert.equal(got.amort, 0, 'ноль доп. показателя сохранился');
});

test('CSV с запятой как разделителем читается без съезда колонок', () => {
  const text = 'Код,Показатель,2024\n2110,Выручка,1000\n2120,"Себестоимость, руб.",\n';
  const t = E.readStatementCsv(text);
  assert.equal(t.head[2], '2024');
  const c = { years: [] };
  const n = E.statementRows(c, t.head, t.rows);
  assert.equal(n, 1, 'записано одно значение');
  assert.equal(c.years[0].data['2110'], 1000);
  assert.equal('2120' in c.years[0].data, false, 'пустая ячейка в кавычках — пропуск');
});
