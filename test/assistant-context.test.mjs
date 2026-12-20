/* ============================================================================
   Контекст ассистента: факты о компании, портфель и правила сравнения
   ----------------------------------------------------------------------------
   Строки промпта собирают чистые функции src/assistant.js. Проверяем главное,
   на чём держится сравнение: у каждой компании рядом с баллом есть база и
   диапазон, а правила прямо запрещают ранжировать предварительный балл.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');
require('../src/assistant.js');
const ASH = globalThis.FinAssistant;

const params = E.defaultParams();
const clone = v => JSON.parse(JSON.stringify(v));
const lastYear = c => c.years[c.years.length - 1];
const analyses = () => E.seedCompanies().map(co => E.analyze(co, params));

test('факты о компании: балл всегда с базой и диапазоном', () => {
  analyses().forEach(function (a) {
    const s = ASH.ratingFacts(a);
    assert.match(s, new RegExp('^' + a.ratingScore + ' / 100 \\(' + a.rating.code + '\\); база '),
      a.company.name + ': балл и база первыми');
    assert.match(s, /база \d+ % весов/, a.company.name + ': доля весов в базе');
    assert.match(s, /диапазон \d+–\d+( \(потолок\))?/, a.company.name + ': диапазон границами');
    assert.match(s, a.ratingProvisional ? /класс предварительный/ : /класс итоговый/,
      a.company.name + ': класс назван');
  });
  // Неполная база: диапазон расширяется, класс становится предварительным,
  // но база и границы из строки не исчезают.
  const c = clone(E.seedCompanies()[5]);
  delete lastYear(c).data['2110'];
  const prov = E.analyze(c, params);
  assert.equal(prov.ratingProvisional, true);
  const s = ASH.ratingFacts(prov);
  assert.match(s, /база .*%/, 'база есть и у предварительного класса');
  assert.match(s, /диапазон 41–48/, 'границы не схлопнуты');
  assert.match(s, /класс предварительный/);
});

test('портфель: в строке каждой компании есть база и диапазон', () => {
  const list = analyses();
  const text = ASH.portfolioContext(list, { activeId: list[0].company.id });
  const lines = text.split('\n');
  assert.ok(lines[0].startsWith('Портфель: ' + list.length + ' компаний, порядок — как в рабочем списке, не рейтинг'),
    'заголовок называет размер портфеля и порядок списка');
  assert.equal(lines.length, 1 + list.length, 'заголовок и по строке на компанию');
  list.forEach(function (a, i) {
    const line = lines[i + 1];
    assert.ok(line.startsWith('— ' + a.company.name), a.company.name + ': строка компании');
    assert.match(line, /база \d+ % весов/, a.company.name + ': база в контексте');
    assert.match(line, /диапазон \d+–\d+/, a.company.name + ': диапазон в контексте');
    assert.equal(line.includes('[активная]'), i === 0, a.company.name + ': пометка только у активной');
  });
});

test('портфель: предварительный балл остаётся с диапазоном и пометкой класса', () => {
  const c = clone(E.seedCompanies()[5]);
  delete lastYear(c).data['2110'];
  const list = [E.analyze(c, params)];
  const line = ASH.portfolioContext(list).split('\n')[1];
  assert.match(line, /класс предварительный/);
  assert.match(line, /база .*%/);
  assert.match(line, /диапазон 41–48/);
});

test('портфель: в контекст попадают первые 12 компаний и хвост', () => {
  const base = analyses();
  const many = Array.from({ length: 14 }, function (_, i) {
    const a = base[i % base.length];
    return Object.assign({}, a, {
      company: Object.assign({}, a.company, { id: 'x' + i, name: 'Компания ' + (i + 1) })
    });
  });
  const text = ASH.portfolioContext(many);
  const lines = text.split('\n');
  assert.equal(ASH.CONTEXT_LIMIT, 12);
  assert.equal(lines.filter(l => l.startsWith('— ')).length, 12, 'ровно 12 строк компаний');
  assert.match(lines[lines.length - 1], /^…и ещё 2 компаний\.$/, 'хвост назван числом');
  assert.equal(ASH.portfolioContext([]), 'Портфель пуст.');
});

test('правила сравнения запрещают ранжировать предварительный балл', () => {
  const rules = ASH.COMPARE_RULES;
  assert.equal(rules.length, 4, 'четыре правила');
  const provisional = rules.filter(r => /предварительн/i.test(r));
  assert.equal(provisional.length, 1, 'правило о предварительном классе одно');
  assert.match(provisional[0], /Не ранжируй/, 'прямой запрет ранжирования');
  assert.match(provisional[0], /порядок не определён/, 'причина запрета названа');
  assert.match(rules[0], /только при полной базе/, 'прямое сравнение — только на полной базе');
  assert.match(rules[0], /базу и диапазон/, 'база и диапазон обязательны в ответе');
});
