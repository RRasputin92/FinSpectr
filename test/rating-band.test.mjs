/* ============================================================================
   Диапазон балла: инвариант «балл внутри границ»
   ----------------------------------------------------------------------------
   Диапазон — рамка для сравнения, а не второй балл: как бы ни был неполон
   набор строк, сам балл обязан лежать внутри него. Проверяем это на всех
   демо-компаниях — там есть и полная база, и убыток с потолком 48, и
   отрицательный капитал с потолком 22, — и на единичных пропусках каждой
   вводимой строки: так на границе оказываются и выпавшие группы, и потолки.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

const params = E.defaultParams();
const clone = v => JSON.parse(JSON.stringify(v));
const inputCodes = E.ALL_LINES.filter(l => l.input).map(l => l.code);
const extraKeys = (E.EXTRAS || []).map(x => x.key);
const lastYear = c => c.years[c.years.length - 1];

// Инвариант один на все сценарии: границы целые, по порядку, в шкале 0–100,
// а балл лежит между ними.
function assertBandHolds(a, label) {
  const b = a.ratingBand, s = a.ratingScore;
  assert.ok(Number.isInteger(b.low) && Number.isInteger(b.high), label + ': границы целые');
  assert.ok(b.low >= 0 && b.low <= b.high && b.high <= 100,
    label + ': границы по порядку и в шкале — ' + b.low + '–' + b.high);
  assert.ok(b.low <= s && s <= b.high, label + ': балл ' + s + ' внутри ' + b.low + '–' + b.high);
}

test('демо-набор: на полной базе диапазон схлопнут ровно в балл', () => {
  E.seedCompanies().forEach(function (co) {
    const a = E.analyze(co, params);
    assert.equal(a.ratingProvisional, false, co.id + ': база полная');
    assert.equal(a.ratingBand.low, a.ratingScore, co.id + ': нижняя граница — балл');
    assert.equal(a.ratingBand.high, a.ratingScore, co.id + ': верхняя граница — балл');
    assert.equal(a.ratingBand.provisional, false, co.id + ': диапазон не предварительный');
    // capped при полной базе бывает — у убыточной компании потолок срезает
    // оценку групп; на отображение это не влияет: диапазон всё равно точка.
    assert.equal(typeof a.ratingBand.capped, 'boolean', co.id + ': пометка потолка есть');
    assert.equal(E.bandText(a.ratingBand), '—', co.id + ': на полной базе строки диапазона нет');
  });
});

test('инвариант: единичный пропуск любой строки не выносит балл за границы', () => {
  E.seedCompanies().forEach(function (co) {
    inputCodes.forEach(function (code) {
      const c = clone(co);
      delete lastYear(c).data[code];
      assertBandHolds(E.analyze(c, params), co.id + ' без строки ' + code);
    });
    extraKeys.forEach(function (key) {
      const c = clone(co);
      delete lastYear(c).extra[key];
      assertBandHolds(E.analyze(c, params), co.id + ' без x_' + key);
    });
  });
});

test('инвариант: выпавшая группа и потолок вместе не разрывают границы', () => {
  // Наборы, которые чаще всего доводят диапазон до края: без выручки
  // выпадает группа рентабельности, без процентов — часть коэффициентов,
  // без оборотных строк — группа ликвидности, а убыток включает потолок 48.
  const sets = [
    ['2110'], ['2110', '2330'], ['2120'], ['2330'],
    ['1150', '1160', '1170'], ['1250'], ['1310', '1350'], ['1510', '1520']
  ];
  E.seedCompanies().forEach(function (co) {
    sets.forEach(function (set) {
      const c = clone(co);
      set.forEach(code => { delete lastYear(c).data[code]; });
      const a = E.analyze(c, params);
      assertBandHolds(a, co.id + ' без ' + set.join('+'));
      // Потолок ограничивает диапазон сверху, но не поднимает его.
      if (a.last.A <= 0) assert.equal(a.ratingBand.high, 0, co.id + ': нет активов — 0');
      else if (a.last.E <= 0) assert.ok(a.ratingBand.high <= 22, co.id + ': потолок 22');
      else if (a.last.np < 0) assert.ok(a.ratingBand.high <= 48, co.id + ': потолок 48');
    });
  });
});

test('убыток: верхняя граница упирается в потолок, балл остаётся внутри', () => {
  const c = clone(E.seedCompanies()[0]);
  delete lastYear(c).data['2110'];            // без выручки отчётный год убыточен
  const a = E.analyze(c, params);
  assert.ok(a.last.np < 0, 'год убыточный');
  assert.equal(a.ratingProvisional, true, 'класс предварительный');
  assert.equal(a.ratingBand.high, 48, 'верхняя граница — потолок 48');
  assert.equal(a.ratingBand.capped, true, 'потолок помечен');
  assertBandHolds(a, 'убыток без 2110');
});

test('без голосов моделей диапазон считается по одной оценке групп', () => {
  // Без строки 1110 ни одна модель не обеспечена данными: риск-компонента
  // выпадает, и балл равен оценке групп. Диапазон — по той же формуле без неё.
  const c = clone(E.seedCompanies()[0]);
  delete lastYear(c).data['1110'];
  const a = E.analyze(c, params);
  assert.equal(a.riskVotes, 0, 'модели не голосуют');
  assert.equal(a.ratingScore, a.score.total, 'балл — оценка групп');
  assert.ok(a.ratingBand.high > a.ratingBand.low, 'диапазон не схлопнут');
  assertBandHolds(a, 'c1 без 1110');
});

test('bandText — один форматер для панели, бейджа и выгрузки', () => {
  const full = E.analyze(E.seedCompanies()[0], params).ratingBand;
  assert.equal(E.bandText(full), '—', 'выгрузка: у полной базы прочерк');
  assert.equal(E.bandText(full, { empty: '' }), '', 'панель: у полной базы пусто');
  assert.equal(E.bandText(full, { prefix: true, point: true }), 'диапазон 90–90',
    'сравнение: полная база показывается точкой');
  // «АгроНива» без выручки: диапазон расширен и показывается во всех местах.
  const c = clone(E.seedCompanies()[5]);
  delete lastYear(c).data['2110'];
  const b = E.analyze(c, params).ratingBand;
  assert.equal(E.bandText(b), '41–48', 'выгрузка: только границы');
  assert.equal(E.bandText(b, { prefix: true }), 'диапазон 41–48', 'бейдж: с префиксом');
  assert.equal(E.bandText(b, { empty: '' }), '41–48', 'панель: без префикса');
  // Схлопнутый на потолке диапазон одинаков в обоих режимах.
  const capped = clone(E.seedCompanies()[3]);
  delete lastYear(capped).data['2110'];
  const cb = E.analyze(capped, params).ratingBand;
  assert.equal(E.bandText(cb, { prefix: true }), 'диапазон 48 (потолок)', 'точка с пометкой потолка');
  assert.equal(E.bandText(cb, { empty: '' }), '48 (потолок)', 'панель не скрывает потолок');
});

test('схлопнутый диапазон предварительного класса не выдаётся за полную базу', () => {
  // У «Софтверка» остаток базы даёт балл выше потолка 48, поэтому при любом
  // заполнении пропусков итог один — 48. Диапазон схлопнут, но «—» здесь
  // читалось бы как полная база: точка выводится с пометкой потолка.
  const c = clone(E.seedCompanies()[3]);
  delete lastYear(c).data['2110'];
  const a = E.analyze(c, params);
  assert.equal(a.ratingProvisional, true, 'класс предварительный');
  assert.equal(a.ratingBand.low, a.ratingBand.high, 'диапазон схлопнут');
  assert.equal(a.ratingBand.capped, true, 'схлопнулся на потолке');
  assert.equal(E.bandText(a.ratingBand), '48 (потолок)', 'точка с пометкой потолка');
  assertBandHolds(a, 'Софтверк без 2110');
});
