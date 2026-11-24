/* ============================================================================
   Слой стандартов отчётности: маппинг статей МСФО на строки РСБУ.
   Проверяем, что связь корректна, а суммы РСБУ переносятся без изменений.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const STD = require('../src/standards.js');

test('маппинг ссылается только на существующие строки РСБУ', () => {
  const codes = Object.keys(E.LINE_BY_CODE);
  const methods = Object.keys(E.IFRS_METHODS);
  const stmts = E.IFRS_STATEMENTS.map(s => s.id);
  const ids = new Set();
  E.IFRS_LINES.forEach(function (l) {
    assert.ok(!ids.has(l.id), 'дубликат id: ' + l.id);
    ids.add(l.id);
    assert.ok(l.name && l.ref && l.note, l.id + ': не заполнены название, ссылка или комментарий');
    assert.ok(methods.indexOf(l.method) >= 0, l.id + ': неизвестный способ переноса ' + l.method);
    assert.ok(stmts.indexOf(l.stmt) >= 0, l.id + ': неизвестный отчёт ' + l.stmt);
    (l.src || []).forEach(function (p) {
      assert.ok(codes.indexOf(p.code) >= 0, l.id + ': строки ' + p.code + ' нет в РСБУ');
      assert.ok(p.sign === 1 || p.sign === -1, l.id + ': знак ' + p.sign);
    });
  });
  E.IFRS_STATEMENTS.forEach(function (s) {
    assert.ok(E.IFRS_LINES.some(function (l) { return l.id === s.total && l.stmt === s.id; }), s.id + ': нет итоговой строки');
  });
  assert.ok(E.IFRS_LINES.some(l => l.method === 'estimated'), 'нет ни одной оценочной строки');
  assert.deepEqual(E.IFRS_LINES.filter(l => !l.src.length).map(l => l.id), ['leaseLiabilities']);
});

test('МСФО-представление собирается из сумм РСБУ без их изменения', () => {
  E.seedCompanies().forEach(function (co) {
    const norm = E.normalize(co.years[co.years.length - 1].data);
    const before = JSON.stringify(norm);
    const rows = E.standardRows(norm);
    const by = {};
    rows.forEach(function (r) { by[r.id] = r; });

    assert.equal(JSON.stringify(norm), before, co.name + ': normalize изменил входные данные');
    assert.equal(by.totalAssets.value, norm['1600']);
    assert.equal(by.totalEquityLiabilities.value, norm['1700']);
    assert.equal(by.totalAssets.value, by.totalEquityLiabilities.value);
    assert.equal(by.grossProfit.value, norm['2100']);
    assert.equal(by.netProfit.value, norm['2400']);
    assert.equal(by.totalComprehensive.value, norm['2500']);
    assert.equal(by.costOfSales.value, -norm['2120']);
    assert.equal(by.shareCapital.value, norm['1310'] - norm['1320']);
    assert.equal(by.cash.value, norm['1240'] + norm['1250']);
    assert.equal(by.leaseLiabilities.value, null, 'у аренды нет строки РСБУ');

    const sumAssets = rows
      .filter(r => r.stmt === 'assets' && r.id !== 'totalAssets' && r.value !== null)
      .reduce((s, r) => s + r.value, 0);
    const sumEquity = rows
      .filter(r => r.stmt === 'equity' && r.id !== 'totalEquityLiabilities' && r.value !== null)
      .reduce((s, r) => s + r.value, 0);
    assert.equal(Math.round(sumAssets), Math.round(norm['1600']), co.name + ': активы по статьям не сходятся');
    assert.equal(Math.round(sumEquity), Math.round(norm['1700']), co.name + ': пассивы по статьям не сходятся');
  });
});

test('статистика маппинга и оценочные пересчёты согласованы', () => {
  const s = E.mappingStats();
  assert.equal(s.total, E.IFRS_LINES.length);
  assert.equal(s.direct + s.aggregate + s.estimated, s.total);
  assert.ok(s.estimated >= 5, 'оценочных пересчётов слишком мало: ' + s.estimated);
  assert.equal(s.unmapped, 1);

  E.IFRS_ADJUSTMENTS.forEach(function (x) {
    assert.ok(x.name && x.ref && x.effect && x.note, x.id + ': не заполнены поля пересчёта');
    x.lines.forEach(function (id) {
      assert.ok(E.IFRS_LINES.some(l => l.id === id), x.id + ': статья ' + id + ' не найдена');
    });
  });
});

test('слой стандартов сериализуется в JSON без функций', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(STD)), STD);
  assert.equal(E.IFRS_STATEMENTS.length, 4);
});

test('построение маппинга не влияет на анализ и данные РСБУ', () => {
  const co = E.seedCompanies()[0];
  const base = JSON.stringify(E.analyze(co, E.defaultParams()));
  const norm = E.normalize(co.years[co.years.length - 1].data);
  const copy = E.normalize(co.years[co.years.length - 1].data);

  E.standardRows(norm);
  E.mappingStats();

  assert.deepEqual(norm, copy, 'normalize после маппинга отдаёт другие суммы РСБУ');
  assert.equal(JSON.stringify(E.analyze(co, E.defaultParams())), base, 'анализ изменился после построения маппинга');
});
