/* ============================================================================
   Полнота данных: пустая ячейка — не ноль.
   ----------------------------------------------------------------------------
   Проверяем три состояния: всё заполнено, заполнено с явными нулями и пропуск
   значимой строки. Отдельно — зависимость от предыдущего года (средние и темпы)
   и выгрузка CSV.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const C = require('../src/completeness.js');
const SCEN = require('../src/scenario.js');

const clone = v => JSON.parse(JSON.stringify(v));
const demo = () => clone(E.seedCompanies()[0]);
const params = E.defaultParams();

test('зависимости полноты покрывают коэффициенты, строки и доп. показатели', () => {
  assert.equal(C.TOTAL, 40);
  assert.equal(C.INPUTS.length, 40);
  const missingNeeds = E.RATIOS.filter(r => !C.NEEDS[r.id]).map(r => r.id);
  assert.deepEqual(missingNeeds, [], 'у каждого коэффициента есть зависимости');
  const unknown = Object.keys(C.NEEDS).filter(id => !E.RATIO_BY_ID[id]);
  assert.deepEqual(unknown, [], 'в зависимостях нет лишних идентификаторов');
  const inputSet = {};
  C.INPUTS.forEach(l => { inputSet[l.code] = true; });
  const extraSet = {};
  E.EXTRAS.forEach(x => { extraSet[x.key] = true; });
  const broken = [];
  Object.keys(C.NEEDS).forEach(function (id) {
    const n = C.NEEDS[id];
    (n.c || []).concat(n.p || []).forEach(function (code) {
      const lv = C.leaves(code);
      if (!lv.length) broken.push(id + ': ' + code);
      lv.forEach(l => { if (!inputSet[l]) broken.push(id + ': ' + code + ' → ' + l); });
    });
    (n.e || []).forEach(k => { if (!extraSet[k]) broken.push(id + ': @' + k); });
  });
  assert.deepEqual(broken, [], 'все зависимости ведут к вводимым строкам и доп. показателям');
});

test('демо-набор заполнен явно: все 40 строк, без пропусков и без оценок «неполные»', () => {
  const a = E.analyze(demo(), params);
  assert.equal(a.completeness.filled, 40);
  assert.deepEqual(a.completeness.assumed, []);
  assert.deepEqual(a.completeness.criticalMissing, []);
  assert.equal(a.completeness.partial, 0);
  assert.equal(a.completeness.level, 'ok');
  // BEP и выработка не имеют норматива и всегда идут как «нет данных».
  assert.ok(a.completeness.coverage > 0.95, 'оценены почти все коэффициенты');
});

test('пустая отчётность: нет оценок и низкая достоверность', () => {
  const blank = { id: 'b', name: 'Пустая', industry: 'manufact', years: [{ year: 2025, data: { '2110': 1000 }, extra: {} }] };
  const a = E.analyze(blank, params);
  assert.equal(a.completeness.filled, 1);
  assert.equal(a.completeness.assumed.length, 39);
  assert.equal(a.completeness.level, 'low');
  // Единственное исключение — темп роста: базы сравнения нет, это не пропуск строки.
  assert.deepEqual(a.rows.filter(r => !r.partial).map(r => r.id), ['salesGrowth']);
  assert.equal(a.rows.filter(r => r.status !== 'na').length, 0);
});

test('явный ноль — заполненная строка: полнота не страдает', () => {
  const c = demo();
  const y = c.years[c.years.length - 1];
  C.INPUTS.forEach(l => { y.data[l.code] = 0; });
  E.EXTRAS.forEach(x => { y.extra[x.key] = 0; });
  const a = E.analyze(c, params);
  assert.equal(a.completeness.filled, 40);
  assert.deepEqual(a.completeness.criticalMissing, []);
  assert.equal(a.completeness.partial, 0);
});

test('пропуск строки делает зависимые коэффициенты неполными и убирает их из оценки', () => {
  const c = demo();
  const a0 = E.analyze(c, params);
  delete c.years[c.years.length - 1].data['1210'];
  const a = E.analyze(c, params);
  assert.deepEqual(a.completeness.criticalMissing, ['1210']);
  assert.equal(a.completeness.level, 'partial');
  assert.ok(a.completeness.partial > 0);
  for (const id of ['ctl', 'dio', 'invTurn', 'wc']) {
    assert.equal(a.byId[id].partial, true, id + ': неполный');
    assert.equal(a.byId[id].status, 'na', id + ': без оценки');
    assert.ok(a.byId[id].missing.includes('1210'), id + ': причина названа');
  }
  assert.equal(a.byId.cal.partial, false, 'коэффициенты без запасов не затронуты');
  assert.ok(a.completeness.partial < a0.rows.length);
  assert.ok(a.byId.ctl.value !== null, 'значение остаётся справочным');
});

test('предыдущий год проверяется только там, где он участвует в формуле', () => {
  const c = demo();
  const before = E.analyze(c, params).byId.dio.value;
  delete c.years[c.years.length - 2].data['1210'];
  const a = E.analyze(c, params);
  assert.equal(a.byId.dio.partial, true, 'DIO усредняет запасы двух лет');
  assert.equal(a.byId.ctl.partial, false, 'К тл берёт только текущий год');
  assert.ok(a.byId.dio.missing.includes('1210'));

  const c2 = demo();
  delete c2.years[c2.years.length - 2].data['2120'];
  const a2 = E.analyze(c2, params);
  assert.equal(a2.byId.dio.partial, false, 'прошлогодняя себестоимость DIO не нужна');
  assert.equal(a2.byId.dio.value, before, 'значение DIO не изменилось');
  assert.equal(a2.byId.dpo.partial, false, 'DPO тоже не усредняет себестоимость');
});

test('CSV помечает неполную оценку вместо статуса', () => {
  const c = demo();
  delete c.years[c.years.length - 1].data['1250'];
  const a = E.analyze(c, params);
  const line = E.csvOf(a, params).split('\r\n').find(l => l.indexOf('cal;') === 0);
  assert.ok(line.endsWith(';неполные данные'), line);
});

test('DuPont: пропуск строки делает факторное разложение неполным', () => {
  const c = demo();
  const ok = E.analyze(c, params).dupont;
  assert.equal(ok.partial, false, 'на заполненных данных разложение полное');
  assert.deepEqual(ok.missing, []);

  // 2400 и 2300 — итоги ОФР: они раскрываются до вводимых строк, поэтому
  // удаляем первичную строку, из которой складывается чистая прибыль.
  delete c.years[c.years.length - 1].data['2330'];
  const a = E.analyze(c, params);
  assert.equal(a.dupont.partial, true, 'ЧП считается из строк ОФР');
  assert.ok(a.dupont.missing.includes('2330'), 'причина названа');
  assert.ok(a.dupont.roe !== null, 'значение остаётся справочным');
  assert.ok(a.conclusions.find(x => x.grp === 'prof').text.indexOf('справочный') > 0, 'выводы предупреждают');
});

test('сценарий не превращает пересчитанную пустую строку в заполненную', () => {
  const c = demo();
  const idx = c.years.length - 1;
  delete c.years[idx].data['1250'];
  delete c.years[idx].data['2410'];
  const fact = E.analyze(c, params);
  assert.ok(fact.completeness.assumed.includes('1250') && fact.completeness.assumed.includes('2410'), 'исходные пропуски');

  // Рычаги долга и выручки дописывают 1250 и 2410 числами — полнота не должна «улучшиться».
  const levers = Object.assign(SCEN.scDefaults(), { sales: 120, debt: 150 });
  const eff = SCEN.effective(c, idx, params, levers);
  assert.equal(eff.years[idx].basis, c.years[idx].data, 'базой полноты остаётся факт');
  const a = E.analyze(eff, params);
  assert.deepEqual(a.completeness.criticalMissing, fact.completeness.criticalMissing, 'значимые пропуски те же');
  assert.ok(a.completeness.assumed.includes('1250'), 'денежные средства остались пропуском');
  assert.ok(a.completeness.assumed.includes('2410'), 'налог остался пропуском');
  assert.equal(a.byId.cal.partial, true, 'коэффициенты на этих строках без оценки');
  assert.equal(typeof a.last.np, 'number', 'сам сценарий при этом считается');
});

test('проверка отчётности показывает полноту данных', () => {
  const c = demo();
  delete c.years[c.years.length - 1].data['1210'];
  const a = E.analyze(c, params);
  const check = a.checks.find(x => x.id === 'completeness');
  assert.ok(check, 'проверка добавлена');
  assert.equal(check.severity, 'warn');
  assert.match(check.detail, /Без оценки|без оценки/);
});
