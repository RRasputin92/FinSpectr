/* ============================================================================
   База интегрального рейтинга
   ----------------------------------------------------------------------------
   scoreGroups перенормирует веса на те группы, где есть оценённые показатели:
   выпавшая группа уменьшает знаменатель, и класс может быть получен на
   неполном наборе измерений. Проверяем долю весов, порог предварительного
   класса и то, что сама шкала от покрытия не меняется.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

const params = E.defaultParams();
const clone = v => JSON.parse(JSON.stringify(v));
const demo = () => clone(E.seedCompanies()[0]);
const lastYear = c => c.years[c.years.length - 1];

test('демо-набор: все группы оценены, база рейтинга 100 %', () => {
  E.seedCompanies().forEach(function (co) {
    const a = E.analyze(co, params);
    assert.equal(a.weightCoverage, 1, co.id + ': покрытие весов');
    assert.equal(a.ratingProvisional, false, co.id + ': класс не предварительный');
    assert.deepEqual(a.ratingDroppedGroups, [], co.id + ': выпавших групп нет');
  });
});

test('покрытие считается по весам оценённых групп', () => {
  const row = grp => ({ grp: grp, status: 'good', health: 1 });
  const all = ['liq', 'stab', 'prof', 'act', 'flow'].map(row);
  assert.equal(E.scoreGroups(all, params).coverage, 1, 'все группы — 100 %');
  // Без группы денежных потоков (вес 15 из 100) остаётся 85 %.
  const noFlow = all.filter(r => r.grp !== 'flow');
  const sc = E.scoreGroups(noFlow, params);
  assert.equal(sc.coverage, 0.85);
  assert.equal(sc.weightUsed, 85);
  assert.equal(sc.weightTotal, 100);
  assert.ok(sc.coverage < E.COVERAGE_MIN, 'порог предварительного класса');
  // Группа с нулевым весом на покрытие не влияет: она ничего не добавляла.
  const zeroFlow = Object.assign({}, params, { weights: { liq: 20, stab: 25, prof: 25, act: 15, flow: 0 } });
  assert.equal(E.scoreGroups(noFlow, zeroFlow).coverage, 1);
});

test('выпавшая группа делает класс предварительным', () => {
  const c = demo();
  const y = lastYear(c).data;
  // Без выручки не считается ни один показатель рентабельности —
  // группа с весом 25 целиком уходит из балла.
  delete y['2110'];
  const a = E.analyze(c, params);
  assert.ok(a.weightCoverage < E.COVERAGE_MIN, 'покрытие ниже порога');
  assert.equal(a.weightCoverage, 0.75, 'осталось 75 % весов');
  assert.deepEqual(a.ratingDroppedGroups, ['Рентабельность и отдача']);
  assert.equal(a.ratingProvisional, true, 'класс помечен предварительным');
  assert.ok(a.ratingDroppedGroups.length > 0, 'выпавшие группы названы');
  assert.match(a.conclusions.find(x => x.grp === 'summary').text, /База рейтинга/);
  assert.match(a.conclusions.find(x => x.grp === 'summary').text, /предварительный/);
});

test('балл остаётся взвешенным средним оценённых групп', () => {
  const a = E.analyze(demo(), params);
  const sc = a.score;
  let acc = 0, tw = 0;
  Object.keys(sc.groups).forEach(function (g) {
    const x = sc.groups[g];
    if (x.value !== null) { acc += x.value * x.weight; tw += x.weight; }
  });
  assert.equal(sc.total, Math.round(acc / tw * 100), 'нормировка на фактические веса');
  assert.equal(sc.weightUsed, tw);
  assert.equal(sc.coverage, sc.weightUsed / sc.weightTotal);
});
