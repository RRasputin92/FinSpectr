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
    assert.deepEqual(a.ratingDroppedGroups, [], co.id + ': выпавших групп нет');
    // Строки заполнены у всех компаний демо-набора: коэффициенты, которые
    // не считаются по формуле (EBITDA ≤ 0 и т. п.), полноту базы не снижают.
    assert.equal(a.ratingRatioCoverage, 1, co.id + ': все коэффициенты обеспечены строками');
    assert.equal(a.ratingProvisional, false, co.id + ': класс не предварительный');
    a.ratingSparseGroups.forEach(function (g) {
      assert.ok(g.count < g.total && g.total > 0, co.id + ': неполная группа с числами');
    });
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

test('неполная группа внутри: база 100 % весов, но доля коэффициентов ниже порога', () => {
  const row = (grp, filled) => ({ grp: grp, status: filled ? 'good' : 'na', health: filled ? 1 : null, partial: !filled });
  const rows = [];
  // Ликвидность: 1 коэффициент из 6 — группа целиком попадает в базу весов.
  for (let i = 0; i < 6; i++) rows.push(row('liq', i === 0));
  for (let i = 0; i < 13; i++) rows.push(row('stab', true));
  for (let i = 0; i < 12; i++) rows.push(row('prof', true));
  for (let i = 0; i < 13; i++) rows.push(row('act', true));
  for (let i = 0; i < 13; i++) rows.push(row('flow', true));
  const sc = E.scoreGroups(rows, params);
  assert.equal(sc.coverage, 1, 'группа с одним коэффициентом всё равно в базе');
  assert.ok(sc.groups.liq.value !== null, 'группа оценена');
  assert.equal(sc.groups.liq.ratioCoverage, 1 / 6);
  // Взвешенная по группам потеря: 20 % весов × 5/6 коэффициентов.
  assert.ok(Math.abs(sc.ratioCoverage - (1 - 20 * (5 / 6) / 100)) < 1e-12);
  assert.ok(sc.ratioCoverage < E.COVERAGE_MIN, 'порог по коэффициентам');
});

test('анализ: класс предварительный из-за неполных групп при полной базе весов', () => {
  const c = demo();
  // Проценты к уплате не заполнены — часть коэффициентов устойчивости,
  // рентабельности и потоков остаётся без оценки, но ни одна группа не выпадает.
  delete lastYear(c).data['2330'];
  const a = E.analyze(c, params);
  assert.equal(a.weightCoverage, 1, 'все группы в базе');
  assert.deepEqual(a.ratingDroppedGroups, [], 'выпавших групп нет');
  assert.ok(a.ratingRatioCoverage < E.COVERAGE_MIN, 'доля коэффициентов ниже порога');
  assert.equal(a.ratingProvisional, true, 'класс помечен предварительным');
  assert.ok(a.ratingSparseGroups.length > 0, 'неполные группы перечислены');
  const gaps = E.coverageGaps(a.ratingDroppedGroups, a.ratingSparseGroups);
  assert.match(gaps, /неполные группы/);
  assert.match(gaps, /из \d+/);
  const text = a.conclusions.find(x => x.grp === 'summary').text;
  assert.match(text, /коэффициентов/);
  assert.match(text, /класс предварительный/);
});

test('экспорт CSV выгружает базу и пометку предварительного класса', () => {
  const read = a => {
    const lines = E.csvOf(a, params).split('\r\n');
    const head = lines.findIndex(l => l.indexOf('Рейтинг;Балл;') === 0);
    assert.ok(head > 0, 'в CSV есть блок рейтинга');
    assert.match(lines[head], /Диапазон балла/, 'диапазон выгружается вместе с баллом');
    // Диапазон стоит перед классом — так же, как в массовой сводке.
    const cols = lines[head].split(';');
    assert.equal(cols[6], 'Диапазон балла', 'диапазон — шестая колонка');
    assert.equal(cols[7], 'Класс рейтинга', 'класс замыкает блок — как в сводке');
    const cells = lines[head + 1].split(';');
    return { weights: cells[4], ratios: cells[5], band: cells[6], cls: cells[7] };
  };
  const full = read(E.analyze(demo(), params));
  assert.equal(full.weights, '100', 'база весов');
  assert.equal(full.ratios, '100', 'база коэффициентов');
  assert.equal(full.cls, 'итоговый', 'полный класс без пометки');
  assert.equal(full.band, '—', 'на полной базе диапазона нет');
  // Без строки 2330 ни одна группа не выпадает, но 30 % коэффициентов
  // остаются без оценки — класс должен уехать в файл как предварительный.
  const c = demo();
  delete lastYear(c).data['2330'];
  const a = E.analyze(c, params);
  const partial = read(a);
  assert.equal(partial.weights, '100');
  assert.equal(partial.ratios, String(Math.round(a.ratingRatioCoverage * 100)));
  assert.equal(partial.cls, 'предварительный');
  assert.equal(partial.band, E.bandText(a.ratingBand), 'границы балла в CSV');
  assert.match(partial.band, /^\d+–\d+$/, 'неполная база даёт непустой диапазон');
});

test('интервал балла: на полной базе схлопнут, на неполной — вокруг балла', () => {
  const full = E.analyze(demo(), params);
  assert.deepEqual(full.ratingBand,
    { low: full.ratingScore, high: full.ratingScore, capped: false, provisional: false }, 'полная база — точка');
  assert.equal(full.ratingProvisional, false);
  // Без 2330 все группы остаются в базе, но коэффициентов меньше порога.
  const c = demo();
  delete lastYear(c).data['2330'];
  const a = E.analyze(c, params);
  assert.equal(a.ratingProvisional, true);
  assert.ok(a.ratingBand.low < a.ratingBand.high, 'диапазон не схлопнут');
  assert.ok(a.ratingBand.low <= a.ratingScore && a.ratingScore <= a.ratingBand.high, 'балл внутри границ');
  assert.ok(a.ratingBand.high <= 100 && a.ratingBand.low >= 0, 'границы в шкале 0–100');
});

test('интервал балла учитывает выпавшую группу, но не меняет сам балл', () => {
  const base = E.analyze(demo(), params);
  const c = demo();
  delete lastYear(c).data['2110'];
  const a = E.analyze(c, params);
  // Балл считается по-прежнему — только по оценённым группам.
  const sc = a.score;
  let acc = 0, tw = 0;
  Object.keys(sc.groups).forEach(function (g) {
    const x = sc.groups[g];
    if (x.value !== null) { acc += x.value * x.weight; tw += x.weight; }
  });
  assert.equal(sc.total, Math.round(acc / tw * 100), 'расчёт балла не изменился');
  assert.ok(a.ratingBand.low < base.ratingBand.low || a.ratingBand.high > a.ratingBand.low, 'границы шире точки');
  assert.ok(a.ratingBand.high <= 100 && a.ratingBand.low >= 0);
  // Потолок за убыток ограничивает только верхнюю границу.
  assert.ok(a.ratingBand.low <= a.ratingBand.high, 'нижняя граница не выше верхней');
  assert.equal(a.ratingBand.high, a.ratingScore, 'верхняя граница упирается в потолок 48');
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
