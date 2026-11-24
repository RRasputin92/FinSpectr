/* ============================================================================
   Полнота данных в риск-слое, экономике, KPI и чувствительности
   ----------------------------------------------------------------------------
   Правило одно: расчёт по пропущенной строке не выдаёт уверенную зону и не
   голосует за интегральный рейтинг. Проверяем зависимости моделей и класса ДН,
   исключение неполных голосов, пометки экономических показателей и KPI, а
   также список строк, без которых справочны сетка и tornado.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
const C = require('../src/completeness.js');
const FSN = require('../src/sensitivity.js');

const params = E.defaultParams();
const clone = v => JSON.parse(JSON.stringify(v));
const demo = () => clone(E.seedCompanies()[0]);
const lastYear = c => c.years[c.years.length - 1];

test('у каждой модели объявлены зависимости от строк и доп. показателей', () => {
  const noNeed = E.MODELS.filter(m => !m.need).map(m => m.id);
  assert.deepEqual(noNeed, [], 'need есть у всех моделей');
  const extras = {};
  E.EXTRAS.forEach(x => { extras[x.key] = true; });
  const broken = [];
  E.MODELS.forEach(function (m) {
    (m.need.c || []).concat(m.need.p || []).forEach(function (code) {
      const lv = C.leaves(code);
      if (!lv.length) broken.push(m.id + ': ' + code);
    });
    (m.need.e || []).forEach(k => { if (!extras[k]) broken.push(m.id + ': @' + k); });
  });
  assert.deepEqual(broken, [], 'все зависимости ведут к вводимым строкам');
});

test('демо-набор: модели и класс ДН полные, голосуют все', () => {
  const a = E.analyze(demo(), params);
  assert.deepEqual(a.models.filter(m => m.partial).map(m => m.id), []);
  assert.equal(a.donor.partial, false);
  assert.equal(a.riskVotes, a.riskVotesTotal);
  // Девять моделей без «Бивера» плюс класс платёжеспособности.
  assert.equal(a.riskVotesTotal, 10);
});

test('пропуск строки убирает модель из голосования и из зоны', () => {
  const c = demo();
  delete lastYear(c).data['1370'];
  const a = E.analyze(c, params);
  const by = {};
  a.models.forEach(m => { by[m.id] = m; });

  ['altman5', 'altmanZ2', 'lis'].forEach(function (id) {
    assert.equal(by[id].partial, true, id + ': модель неполная');
    assert.ok(by[id].missing.includes('1370'), id + ': причина названа');
  });
  assert.equal(by.taffler.partial, false, 'Таффлер не читает нераспределённую прибыль');
  assert.ok(a.riskVotes < a.riskVotesTotal, 'неполные модели не голосуют');
  const voters = a.models.filter(m => !m.partial && m.id !== 'beaver').length + (a.donor.partial ? 0 : 1);
  assert.equal(a.riskVotes, voters, 'голосуют только полные модели (без «Бивера») и класс ДН');
});

test('класс Донцовой без денежных средств не определяется и не голосует', () => {
  const c = demo();
  delete lastYear(c).data['1250'];
  const a = E.analyze(c, params);
  assert.equal(a.donor.partial, true);
  assert.ok(a.donor.missing.includes('1250'));
  assert.equal(a.riskVotes, a.models.filter(m => !m.partial).length, 'класс ДН выведен из голосования');
  assert.match(a.conclusions.find(x => x.grp === 'summary').text, /не определён/);
});

test('без полных голосов рейтинг равен оценке групп', () => {
  const blank = { id: 'b', name: 'Пустая', industry: 'manufact', years: [{ year: 2025, data: { '2110': 1000 }, extra: {} }] };
  const a = E.analyze(blank, params);
  assert.ok(a.models.every(m => m.partial), 'все модели неполные');
  assert.equal(a.donor.partial, true);
  assert.equal(a.riskVotes, 0);
  assert.equal(a.ratingScore, a.score.total, 'риск-компонента не участвует');
});

test('экономический слой: показатель по пропущенной строке справочный', () => {
  const c = demo();
  delete lastYear(c).data['2120'];
  const a = E.analyze(c, params);
  const by = {};
  E.economicRows(a.ctxs).forEach(r => { by[r.id] = r; });

  ['va', 'vaShare', 'material', 'materialReturn', 'materialShare', 'vaPerCosts', 'vaPerAsset'].forEach(function (id) {
    assert.equal(by[id].partial, true, id + ': неполный');
    assert.ok(by[id].missing.includes('2120'), id + ': причина названа');
  });
  assert.equal(by.amortReturn.partial, false, 'амортизациоотдача не читает себестоимость');
  assert.ok(by.va.value !== null, 'значение остаётся справочным');
});

test('KPI на неполных данных не получает светофор и отклонение', () => {
  const c = demo();
  delete lastYear(c).data['2210'];
  const a = E.analyze(c, params);
  const k = E.managementKpis(a);
  const zm = k.rows.find(r => r.id === 'safetyMargin');
  assert.equal(zm.partial, true, 'запас прочности считается от прибыли от продаж');
  assert.equal(zm.status, 'na');
  assert.equal(zm.deviation, null);
  assert.equal(k.rows.find(r => r.id === 'assetTurn').partial, false, 'оборачиваемость активов от коммерческих расходов не зависит');
  assert.equal(k.counts.na, k.rows.filter(r => r.status === 'na').length);
});

test('чувствительность знает, без каких строк её числа справочные', () => {
  assert.ok(C.missingFor(FSN.NEED, C.presence({ '2110': 100 }, {}), null).includes('2120'),
    'себестоимость входит в зависимость');
  const y = E.seedCompanies()[0].years[0];
  assert.deepEqual(C.missingFor(FSN.NEED, C.presence(y.data, y.extra), null), [], 'на заполненном годе пропусков нет');
});
