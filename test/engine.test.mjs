/* ============================================================================
   Тесты аналитического ядра: формулы коэффициентов и моделей банкротства.
   Запуск: npm test  (node --test)
   ----------------------------------------------------------------------------
   Ожидания записаны как арифметика по числам фикстуры, а не «магическими»
   константами: так видно саму формулу, и любая правка движка сразу видна.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

// Пустая ячейка теперь означает «не заполнено», а не ноль. Фикстуры ниже
// проверяют формулы, поэтому объявляют нули явно — как это делает демо-набор.
const INPUT_CODES = E.ALL_LINES.filter(l => l.input).map(l => l.code);
const fill = data => { const o = Object.assign({}, data); INPUT_CODES.forEach(c => { if (o[c] === undefined) o[c] = 0; }); return o; };
const fillExtra = extra => Object.assign({ amort: 0, headcount: 0, dividends: 0, invest: 0 }, extra || {});

/* ---------------------------------------------------------------- фикстура */
// Баланс сходится: Актив = 2300, Пассив = 1000 (СК) + 500 (ДО) + 800 (КО).
// Прошлый год (2024) нужен для средних величин и темпов роста.
const company = {
  id: 'test-1', name: 'Тестовая компания', inn: '7700000001',
  industry: 'manufact', region: 'Москва', form: 'ООО',
  years: [
    {
      year: 2024,
      data: fill({
        '1110': 280, '1150': 920,
        '1210': 380, '1230': 260, '1240': 90, '1250': 120,
        '1310': 100, '1370': 740,
        '1410': 480, '1510': 130, '1520': 600,
        '2110': 4200, '2120': 3000, '2210': 260, '2220': 340, '2330': 90, '2410': 102
      }),
      extra: { amort: 180, headcount: 110, dividends: 120, invest: 260 }
    },
    {
      year: 2025,
      data: fill({
        '1110': 300, '1150': 1000,
        '1210': 400, '1230': 300, '1240': 100, '1250': 200,
        '1310': 100, '1370': 900,
        '1410': 500, '1510': 100, '1520': 700,
        '2110': 5000, '2120': 3500, '2210': 300, '2220': 400, '2330': 100, '2410': 140
      }),
      extra: { amort: 200, headcount: 120, dividends: 160, invest: 300 }
    }
  ]
};

const params = Object.assign(E.defaultParams(), { taxRate: 25, wacc: 18, fixedShare: 35 });
const analysis = E.analyze(company, params);
const v = id => analysis.byId[id].value;
const model = id => analysis.models.find(m => m.id === id);

/* ------------------------------------ два полюса для проверки направления зон */
const mkCompany = (data, extra) => ({ id: 'z', name: 'Z', industry: 'manufact', years: [{ year: 2025, data: fill(data), extra: fillExtra(extra) }] });
// Здоровая: ОС 800, запасы 400, ДЗ 300, ДС 500, СК 1600, долг 400, выручка 5000, ЧП 1104
const healthyCompany = mkCompany({
  '1150': 800, '1210': 400, '1230': 300, '1250': 500,
  '1310': 100, '1370': 1500, '1410': 100, '1510': 50, '1520': 250,
  '2110': 5000, '2120': 3000, '2210': 300, '2220': 300, '2330': 20, '2410': 276
}, { amort: 100 });
// Предбанкротная: Ктл 1,0, долг 90 % активов, убыток
const distressedCompany = mkCompany({
  '1150': 500, '1210': 300, '1230': 150, '1250': 50,
  '1310': 100, '1370': 0, '1410': 400, '1510': 200, '1520': 300,
  '2110': 2000, '2120': 1800, '2210': 100, '2220': 100, '2330': 80, '2410': 0
}, { amort: 50 });
const healthyAnalysis = E.analyze(healthyCompany, params);
const distressedAnalysis = E.analyze(distressedCompany, params);

const near = (actual, expected, eps = 1e-6) => {
  assert.ok(actual !== null, 'значение не должно быть null');
  assert.ok(Math.abs(actual - expected) <= eps, `ожидалось ${expected}, получено ${actual}`);
};

/* ------------------------------------------------- базовые величины контекста */
test('контекст последнего года считается корректно', () => {
  const c = analysis.last;
  assert.equal(c.year, 2025);
  assert.equal(c.A, 2300, 'актив: 1300 внеоборотных + 1000 оборотных');
  assert.equal(c.CA, 1000);
  assert.equal(c.CL, 800, '500 краткосрочных кредитов + 700 кредиторки − 400 = 800');
  assert.equal(c.NCA, 1300);
  assert.equal(c.E, 1000, 'уставный 100 + нераспределённая 900');
  assert.equal(c.L, 1300);
  assert.equal(c.np, 560, 'выручка 5000 − себестоимость 3500 − коммерческие 300 − управленческие 400 + прочие 20 − проценты 100 − налог 140');
  assert.equal(c.ebit, 800);
  assert.equal(c.ebitda, 1000, 'EBIT + амортизация 200');
  assert.equal(c.wc, 200);
  assert.equal(c.Aavg, 2175, '(2300 + 2050) / 2');
  assert.equal(c.Eavg, 920, '(1000 + 840) / 2');
});

/* ------------------------------------------------------------- ликвидность */
test('ликвидность: формулы и статусы', () => {
  near(v('cal'), (200 + 100) / 800);              // (ДС + краткосрочные вложения) / КО
  near(v('cbl'), (200 + 100 + 300) / 800);        // + дебиторка
  near(v('ctl'), 1000 / 800);                     // оборотные активы / КО
  assert.equal(analysis.byId.ctl.norm[0], 1.5);
  assert.equal(analysis.byId.ctl.norm[1], 2.5);
  assert.equal(analysis.byId.ctl.value, 1.25);
  assert.equal(analysis.byId.ctl.status, 'warn', '1,25 ниже коридора 1,5…2,5, но в пределах 50 %');

  assert.equal(v('wc'), 200);
  near(v('wcShare'), 200 / 2300 * 100);
  assert.equal(v('sos'), 1000 - 1300, 'СК − внеоборотные активы');
  near(v('sosInv'), -300 / 400);
  near(v('permInv'), (1000 + 500 - 1300) / 400);
  near(v('maneuver'), -300 / 1000);
  near(v('payAbility'), 800 / (5000 / 12));
  near(v('restore'), (1.25 + 0.5 * (1.25 - 850 / 730)) / 2);
  near(v('liquidAssets'), 300 / 2300 * 100);
});

/* ---------------------------------------------------------- устойчивость */
test('финансовая устойчивость: формулы', () => {
  near(v('autonomy'), 1000 / 2300);
  near(v('leverage'), 1300 / 1000);
  near(v('debtRatio'), 1300 / 2300);
  near(v('financing'), 1000 / 1300);
  near(v('finStab'), (1000 + 500) / 2300);
  near(v('permIndex'), 1300 / 1000);
  near(v('debtEbitda'), (500 + 100) / 1000);
  near(v('netDebtEbitda'), (600 - 200 - 100) / 1000);
  near(v('icr'), 800 / 100);
  near(v('debtService'), 600 / 5000);
  near(v('shortDebtShare'), 800 / 2300 * 100);
  near(v('equityGrowth'), 900 / 1000 * 100);
  near(v('realAssets'), (1000 + 400 + 0) / 2300 * 100);
});

/* ---------------------------------------------------------- рентабельность */
test('рентабельность: формулы', () => {
  near(v('gpm'), 1500 / 5000 * 100);
  near(v('ebitdaMargin'), 1000 / 5000 * 100);
  near(v('opm'), 800 / 5000 * 100);
  near(v('ros'), 560 / 5000 * 100);
  near(v('roa'), 560 / 2175 * 100);
  near(v('roaEbit'), 800 / 2175 * 100);
  near(v('roe'), 560 / 920 * 100);
  near(v('roic'), (800 * 0.75) / (1000 + 600 - 200 - 100) * 100);
  near(v('costReturn'), 800 / (3500 + 300 + 400) * 100);
  near(v('prodReturn'), 5000 / 120);
  near(v('fixedAssetReturn'), 560 / 1000 * 100);
  near(v('spread'), (800 * 0.75) / 1300 * 100 - 18);
});

/* ------------------------------------------------------------ оборачиваемость */
test('деловая активность: периоды и циклы', () => {
  near(v('assetTurn'), 5000 / 2175);
  near(v('faTurn'), 5000 / 1000);
  near(v('equityTurn'), 5000 / 920);
  near(v('wcTurn'), 5000 / ((1000 + 850) / 2));
  near(v('dio'), 390 / 3500 * 365);
  near(v('dso'), 280 / 5000 * 365);
  near(v('dpo'), 650 / 3500 * 365);
  near(v('opCycle'), v('dio') + v('dso'));
  near(v('ccc'), v('dio') + v('dso') - v('dpo'), 1e-9);
  assert.ok(v('ccc') < 0);
  near(v('invTurn'), 3500 / 390);
  near(v('arTurn'), 5000 / 280);
  near(v('arApRatio'), 300 / 700);
  near(v('cashTurn'), 5000 / 200);
});

/* ----------------------------------------------------- потоки и рычаги */
test('денежные потоки, рычаги и стоимость: формулы', () => {
  const costs = 3500 + 300 + 400;
  const variable = costs - costs * 0.35;
  near(v('ebitda'), 1000);
  near(v('dOL'), (5000 - variable) / 800);
  near(v('dFL'), 800 / 700);
  near(v('cmRatio'), (5000 - variable) / 5000 * 100);
  near(v('bep'), (costs * 0.35) / ((5000 - variable) / 5000));
  near(v('safetyMargin'), (5000 - v('bep')) / 5000 * 100);
  near(v('eva'), 800 * 0.75 - 1300 * 0.18);
  near(v('sgr'), 560 / 920 * 100 * (1 - 160 / 560));
  near(v('retention'), 1 - 160 / 560);
  near(v('fcfProxy'), 1000 - 300 - Math.max(0, 200 - (850 - 730)) - 140);
  near(v('salesGrowth'), 5000 / 4200 * 100);
  near(v('profitGrowth'), 560 / 408 * 100);
  near(v('assetGrowth'), 2300 / 2050 * 100);
});

/* -------------------------------------------------- модели банкротства */
test('модели: значения зафиксированы', () => {
  const expected = {
    altman5: 3.967120, altmanZ2: 4.991171, taffler: 1.040435, lis: 0.060552,
    springate: 2.604457, ohlson: 53.706942, beaver: 0, saifulin: 0.330913,
    irkutsk: 1.490087, fedorova: -1.696974
  };
  assert.equal(analysis.models.length, 10);
  for (const [id, value] of Object.entries(expected)) {
    const m = model(id);
    assert.ok(m, 'модель ' + id + ' должна быть в анализе');
    near(m.value, value, 1e-6);
  }
});

test('модели: зоны риска зафиксированы', () => {
  const zones = {
    altman5: [2, 'Низкий риск'], altmanZ2: [2, 'Низкий риск'], taffler: [2, 'Низкий риск'],
    lis: [2, 'Низкий риск'], springate: [2, 'Низкий риск'], ohlson: [0, 'Высокий риск'],
    beaver: [1, 'Неустойчивое состояние'], saifulin: [0, 'Неудовлетворительное'],
    irkutsk: [2, 'Минимальный риск'], fedorova: [2, 'Низкий риск']
  };
  for (const [id, [zone, label]] of Object.entries(zones)) {
    assert.equal(model(id).zone, zone, id + ': зона');
    assert.equal(model(id).label, label, id + ': подпись');
  }
});

test('модели: считаются по опубликованным весам', () => {
  const c = analysis.last;
  const TA = c.A;
  const x1 = c.wc / TA, x2 = c.retained / TA, x3 = c.ebit / TA, x4 = c.E / c.L, x5 = c.sales / TA;

  // Z′ — модификация для непубличных компаний (X₄ — балансовый СК)
  near(model('altman5').value, 0.717 * x1 + 0.847 * x2 + 3.107 * x3 + 0.420 * x4 + 0.998 * x5);
  near(model('altmanZ2').value, 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4);
  near(model('taffler').value, 0.53 * (c.op / c.CL) + 0.13 * (c.CA / c.L) + 0.18 * (c.CL / TA) + 0.16 * (c.sales / TA));
  near(model('lis').value, 0.063 * x1 + 0.092 * x3 + 0.057 * x2 + 0.001 * x4);

  // Аддитивные Z-модели: сумма слагаемых в карточке должна давать значение
  for (const id of ['altman5', 'altmanZ2', 'taffler', 'lis']) {
    const m = model(id);
    assert.ok(m.terms.length > 0, id + ': слагаемые должны быть заполнены');
    near(m.value, m.terms.reduce((s, t) => s + t.c, 0), 1e-9);
    for (const t of m.terms) near(t.c, t.w * t.x, 1e-12);
  }
});

/* ------------------------------------------------------------ интеграл */
test('Ольсон и Фёдорова: зона совпадает со смыслом вероятности', () => {
  const pctParams = Object.assign(E.defaultParams(), { fedorovaScale: 'percent' });
  const pctBad = E.analyze(distressedCompany, pctParams).models.find(m => m.id === 'fedorova');
  const pctOk = E.analyze(healthyCompany, pctParams).models.find(m => m.id === 'fedorova');
  const checks = [
    ['ohlson', healthyAnalysis.models.find(m => m.id === 'ohlson'), distressedAnalysis.models.find(m => m.id === 'ohlson')],
    ['fedorova (×100)', pctOk, pctBad]
  ];
  for (const [id, ok, bad] of checks) {
    assert.equal(ok.label, 'Низкий риск', id + ': здоровая компания — низкий риск');
    assert.equal(ok.zone, 2, id + ': низкий риск = зона 2');
    assert.equal(bad.label, 'Высокий риск', id + ': предбанкротная — высокий риск');
    assert.equal(bad.zone, 0, id + ': высокий риск = зона 0');
  }
});

test('все 10 моделей: зона здоровой компании не хуже, чем у предбанкротной', () => {
  const all = ['altman5', 'altmanZ2', 'taffler', 'lis', 'springate', 'ohlson', 'beaver', 'saifulin', 'irkutsk', 'fedorova'];
  assert.deepEqual(healthyAnalysis.models.map(m => m.id).sort(), all.slice().sort(), 'состав моделей');

  for (const id of all) {
    const ok = healthyAnalysis.models.find(m => m.id === id);
    const bad = distressedAnalysis.models.find(m => m.id === id);
    assert.ok(ok.zone >= bad.zone,
      id + ': зона здоровой (' + ok.zone + ' · ' + ok.label + ') не должна быть хуже зоны предбанкротной (' + bad.zone + ' · ' + bad.label + ')');
    for (const m of [ok, bad]) assert.ok(m.zone >= 0 && m.zone <= 2, id + ': зона лежит в 0…2');
  }

  // Здоровая — все 10 в низком риске; у предбанкротной почти все красные
  assert.equal(healthyAnalysis.models.filter(m => m.zone === 2).length, 10);
  // 9 моделей ловят кризис; Фёдорова в долях практически нечувствительна к долгу
  assert.ok(distressedAnalysis.models.filter(m => m.zone === 0).length >= 7, 'предбанкротная — минимум 7 зон высокого риска');
  assert.ok(healthyAnalysis.ratingScore > distressedAnalysis.ratingScore, 'рейтинг здоровой выше');
});

test('граничные случаи: нулевая база, отрицательный капитал, убыток', () => {
  // Ни у одного знаменателя нет данных — коэффициенты не превращаются в Infinity/NaN
  const empty = E.analyze(mkCompany({ '2110': 0 }, {}), params);
  const ctl = empty.rows.find(r => r.id === 'ctl');
  assert.equal(ctl.value, null, 'нулевые краткосрочные обязательства дают null');
  assert.equal(ctl.status, 'na');
  assert.equal(empty.rows.filter(r => typeof r.value === 'number' && !isFinite(r.value)).length, 0, 'нет Infinity/NaN');
  assert.equal(empty.ratingScore, 0);

  // Отрицательные чистые активы ограничивают рейтинг 22 баллами
  const negative = E.analyze(mkCompany({ '1150': 900, '1210': 100, '1310': 100, '1370': -300, '1410': 300, '1520': 800, '2110': 1000, '2120': 900 }, {}), params);
  assert.ok(negative.last.E <= 0, 'чистые активы отрицательны');
  assert.equal(negative.ratingScore, 22);
  assert.equal(negative.checks.find(c => c.id === 'equity').severity, 'bad');

  // Убыток при положительном капитале — потолок 48
  const loss = E.analyze(mkCompany({ '1150': 300, '1210': 500, '1310': 100, '1370': 900, '1410': 100, '1520': 300, '2110': 1000, '2120': 1100, '2210': 100, '2220': 100, '2330': 50, '2410': 0 }, {}), params);
  assert.ok(loss.last.np < 0 && loss.last.E > 0, 'убыток при живом капитале');
  assert.equal(loss.ratingScore, 48);
  assert.equal(loss.checks.find(c => c.id === 'profit').severity, 'bad');
});

test('health: точное попадание в норматив даёт 1, норматив ≥ 0 работает', () => {
  assert.equal(E.health(0.5, [0.5, null], 'high'), 1, 'ровно на границе');
  assert.equal(E.health(0.7, [0.5, null], 'high'), 1, 'выше границы');
  const below = E.health(0.4, [0.5, null], 'high');
  assert.ok(below < 1 && below > 0, 'ниже границы — градиент');
  assert.equal(E.health(0, [0, null], 'high'), 1, 'норматив ≥ 0: ноль приемлем');
  assert.equal(E.health(0.5, [0, null], 'high'), 1, 'норматив ≥ 0: положительный спред — полное здоровье');
  assert.equal(E.health(-1, [0, null], 'high'), 0, 'отрицательное значение — ноль');
  assert.equal(E.health(5, [0, null], 'high'), 1);
  assert.equal(E.health(0.5, [null, 1], 'low'), 1, 'верхняя граница достигнута');
});

test('отрицательные значения dir low — «риск», а не «норма» (CCC — исключение)', () => {
  assert.equal(E.statusOf(-2, [null, 1], 'low'), 'bad', 'плечо −2 при отрицательном капитале');
  assert.equal(E.health(-2, [null, 1], 'low'), 0);
  assert.equal(E.statusOf(-5, [null, 90], 'low', true), 'good', 'CCC: отрицательный цикл — хорошо');
  assert.equal(E.health(-5, [null, 90], 'low', true), 1);
  assert.equal(E.statusOf(-0.65, [null, 2.5], 'low', true), 'good', 'ЧД/EBITDA: чистый денежный запас — норма');
  assert.equal(E.health(-0.65, [null, 2.5], 'low', true), 1);
  assert.equal(E.statusOf(0.5, [null, 1], 'low'), 'good', 'обычное значение не затронуто');

  // Отрицательный собственный капитал: плечо и индекс постоянного актива — не достижения
  const negative = E.analyze(mkCompany({ '1150': 900, '1210': 100, '1310': 100, '1370': -300, '1410': 300, '1520': 800, '2110': 1000, '2120': 900 }, {}), params);
  for (const id of ['leverage', 'permIndex']) {
    assert.ok(negative.byId[id].value < 0, id + ': значение отрицательно');
    assert.equal(negative.byId[id].status, 'bad', id + ': не «норма»');
    assert.equal(negative.byId[id].health, 0);
  }
  assert.equal(analysis.byId.ccc.status, 'good', 'CCC здоровой компании остаётся в норме');
});

test('отрицательное значение разрешено только там, где оно не риск', () => {
  const allowed = E.RATIOS.filter(r => r.allowNeg).map(r => r.id).sort();
  assert.deepEqual(allowed, ['ccc', 'netDebtEbitda'],
    'allowNeg — только у финансового цикла и чистого долга к EBITDA');
});

test('направление соответствует границам норматива у всех коэффициентов', () => {
  const broken = [];
  E.RATIOS.forEach(function (r) {
    const lo = r.norm[0], hi = r.norm[1];
    if (lo === null && hi === null) return;
    const want = (lo !== null && hi !== null) ? 'range' : (lo !== null ? 'high' : 'low');
    if (r.dir !== want) broken.push(r.id + ': ' + r.dir + ' при ' + JSON.stringify(r.norm));
    if (want === 'range' && !(lo < hi)) broken.push(r.id + ': пустой коридор ' + JSON.stringify(r.norm));
  });
  assert.deepEqual(broken, [], 'направление и норматив не противоречат друг другу');
});

test('ROIC и EVA не считаются при неположительном инвестированном капитале', () => {
  // Деньги (500) больше СК (100) и долга (0): инвестированный капитал отрицателен
  const cash = E.analyze(mkCompany({ '1150': 100, '1210': 0, '1250': 500, '1310': 100, '1370': 0, '1520': 500, '2110': 100, '2120': 50 }, {}), params);
  assert.ok(cash.last.invested <= 0, 'инвестированный капитал неположителен');
  assert.equal(cash.byId.roic.value, null);
  assert.equal(cash.byId.roic.status, 'na');
  assert.equal(cash.byId.eva.value, null);
});

test('Фёдорова: доля долга в долях, вариант ×100 — по переключателю', () => {
  const z = (ctl, share) => -0.3877 - 1.0736 * ctl + 0.0579 * share;
  near(model('fedorova').value, z(1000 / 800, 1300 / 2300));
  assert.ok(z(2.5, 0.3) < 0, 'устойчивая: Ктл 2,5 при долге 30 % — вне зоны');
  assert.ok(z(0.8, 0.9) < 0, 'в долях 0…1 модель не выходит в положительную зону даже при 90 % долга');

  const pct = E.analyze(company, Object.assign(E.defaultParams(), { fedorovaScale: 'percent' }));
  const m = pct.models.find(x => x.id === 'fedorova');
  near(m.value, z(1000 / 800, 1300 / 2300 * 100));
  assert.equal(m.zone, 0, 'запись ×100 ловит долговую нагрузку');
  assert.ok(z(0.8, 90) > 0, 'слабая: Ктл 0,8 при долге 90 % — в зоне банкротства');
});

test('params.norms переопределяют норматив и приоритетнее отраслевого', () => {
  const run = patch => E.analyze(company, Object.assign(E.defaultParams(), patch));
  const row = (a, id) => a.rows.find(r => r.id === id);

  // К тл фикстуры = 1000 / 800 = 1,25; базовый норматив 1,5…2,5 → «внимание»
  const base = row(run({}), 'ctl');
  assert.deepEqual(base.norm, [1.5, 2.5]);
  assert.equal(base.status, 'warn');
  assert.deepEqual(base.baseNorm, [1.5, 2.5]);

  // Свой порог 1…1,5 → 1,25 попадает в норму, базовый норматив не подменяется
  const custom = row(run({ norms: { ctl: [1, 1.5] } }), 'ctl');
  assert.deepEqual(custom.norm, [1, 1.5]);
  assert.equal(custom.status, 'good');
  assert.deepEqual(custom.baseNorm, [1.5, 2.5]);

  // Заведомо недостижимый порог → «риск»
  assert.equal(row(run({ norms: { ctl: [5, 6] } }), 'ctl').status, 'bad');

  // Отраслевой норматив действует только на односторонние показатели:
  // DSO в обрабатывающем производстве ≤ 52 при базовом ≤ 60, а двусторонние
  // (К тл) сохраняют редакционный коридор.
  const ind = row(run({ industryNorms: true }), 'dso');
  assert.deepEqual(ind.norm, [null, 52]);
  assert.deepEqual(ind.baseNorm, [null, 60]);
  assert.deepEqual(row(run({ industryNorms: true }), 'ctl').norm, [1.5, 2.5]);
  assert.deepEqual(row(run({ industryNorms: true }), 'dpo').norm, [30, 75],
    'коридор DPO не подменяется отраслевым ориентиром');

  // Свой порог важнее отраслевого: DSO 20,4 дня при лимите 12 — существенное отклонение
  const both = row(run({ industryNorms: true, norms: { dso: [null, 12] } }), 'dso');
  assert.deepEqual(both.norm, [null, 12], 'индивидуальный порог приоритетнее отраслевого');
  assert.equal(both.status, 'bad');

  // Пустое переопределение не влияет: действует базовый (или отраслевой) норматив
  assert.deepEqual(row(run({ norms: { ctl: [null, null] } }), 'ctl').norm, [1.5, 2.5]);
  assert.deepEqual(row(run({ norms: { dso: [null, null] }, industryNorms: true }), 'dso').norm, [null, 52]);

  // Односторонний порог «не ниже»: автономия 1000 / 2300 = 0,43 при норме ≥ 0,8 — существенное отклонение
  const oneSide = row(run({ norms: { autonomy: [0.8, null] } }), 'autonomy');
  assert.deepEqual(oneSide.norm, [0.8, null]);
  assert.equal(oneSide.status, 'bad');
});

test('интегральный балл, рейтинг и проверки отчётности', () => {
  assert.equal(analysis.ratingScore, 89);
  assert.equal(analysis.rating.code, 'AAA');
  assert.equal(analysis.checks.find(c => c.id === 'balance').severity, 'ok', 'баланс сходится');
  assert.equal(analysis.checks.find(c => c.id === 'equity').severity, 'ok');
  assert.equal(analysis.checks.find(c => c.id === 'profit').severity, 'ok');
  assert.equal(analysis.methodologyCount, E.RATIOS.length + analysis.models.length + 6);
});

test('все коэффициенты рассчитаны, ни один не остался пустым', () => {
  assert.equal(analysis.rows.length, 63);
  assert.equal(E.RATIOS.length, 63);
  const empty = analysis.rows.filter(r => r.value === null).map(r => r.id);
  assert.deepEqual(empty, [], 'без значения: ' + empty.join(', '));
  const ids = new Set(analysis.rows.map(r => r.id));
  assert.equal(ids.size, 63, 'идентификаторы коэффициентов уникальны');
});

test('статусы и здоровье: пороги 0,2…0,5 / ≥ 0,5', () => {
  assert.equal(E.statusOf(null, [0, 1], 'high'), 'na');
  assert.equal(E.statusOf(0.3, [0.2, 0.5], 'range'), 'good');
  assert.equal(E.statusOf(0.6, [0.2, 0.5], 'range'), 'warn');
  assert.equal(E.statusOf(1.5, [0.2, 0.5], 'range'), 'bad');
  assert.equal(E.statusOf(0.5, [0.5, null], 'high'), 'good');
  assert.equal(E.statusOf(0.2, [0.5, null], 'high'), 'bad');
  assert.equal(E.statusOf(4, [null, 3], 'low'), 'warn');
  assert.equal(E.health(0.3, [0.2, 0.5], 'range'), 1);
});

test('sanitizeCompany сохраняет реквизиты из выгрузки ФНС', () => {
  const co = E.sanitizeCompany({
    name: 'Клерк', kpp: '231001001', ogrn: '1022300000000', okpo: '26989563', okved: '62.01',
    address: '350000, Краснодарский край, г. Краснодар', years: [{ year: 2025, data: { '2110': 100 } }]
  }, 'x');
  assert.equal(co.kpp, '231001001');
  assert.equal(co.ogrn, '1022300000000');
  assert.equal(co.okpo, '26989563');
  assert.equal(co.okved, '62.01');
  assert.match(co.address, /Краснодар/);
});

test('sanitizeCompaniesReport: выброшенные компании не теряются молча', () => {
  const list = [
    { id: 'ok', name: 'Живая', years: [{ year: 2025, data: { '2110': 100 } }] },
    { id: 'no-years', name: 'Без периодов', years: [] },
    { id: 'bad-years', name: 'Битые годы', years: [{ year: 'abcd' }] },
    { name: '   ' },
    null
  ];
  const report = E.sanitizeCompaniesReport(list);
  assert.equal(report.companies.length, 1, 'восстановлена только одна компания');
  assert.equal(report.companies[0].id, 'ok');
  assert.deepEqual(report.dropped, ['Без периодов', 'Битые годы', 'Без названия', 'Без названия']);
  assert.deepEqual(E.sanitizeCompanies(list), report.companies, 'старый API остался прежним');
  assert.deepEqual(E.sanitizeCompaniesReport(null), { companies: [], dropped: [] });
});

test('отраслевые нормативы подменяют ориентир, но не значения', () => {
  const withNorms = E.analyze(company, Object.assign({}, params, { industryNorms: true }));
  for (const r of withNorms.rows) {
    const base = analysis.byId[r.id].value;
    assert.equal(r.value, base, r.id + ': значение не должно зависеть от отраслевых норм');
  }
  // Обрабатывающее производство: DSO ≤ 52 дня (вместо базовых 60), DPO 30…75
  assert.deepEqual(analysis.byId.dso.norm, [null, 60], 'базовый ориентир');
  assert.deepEqual(withNorms.byId.dso.norm, [null, 52], 'ориентир отрасли');
});
