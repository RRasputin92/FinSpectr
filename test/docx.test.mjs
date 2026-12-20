/* ============================================================================
   Тест выгрузки Word: титульный блок отчёта (название, период, дата).
   buildDocx не трогает DOM, пока в блоках нет графиков, поэтому работает в Node.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/engine.js');
require('../src/lib.js');
const L = globalThis.FinLib;

const docXml = async blocks => {
  const blob = await L.buildDocx(blocks, { title: 'Финанализ' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const xml = new TextDecoder('utf-8').decode(bytes);
  return xml.slice(xml.indexOf('<w:document'), xml.indexOf('</w:document>') + '</w:document>'.length);
};

test('buildDocx: титульный блок содержит название, период и дату', async () => {
  const doc = await docXml([{
    type: 'title',
    company: { name: 'Промтехнология', inn: '7728145920', region: 'Москва', industry: 'manufact' },
    years: [2022, 2023, 2024, 2025],
    date: '17 ноября 2026 г.'
  }]);

  assert.ok(doc.includes('Промтехнология'), 'название компании');
  assert.ok(doc.includes('период 2022–2025'), 'период отчётности');
  assert.ok(doc.includes('Дата: 17 ноября 2026 г.'), 'дата формирования');
  assert.ok(doc.includes('Обрабатывающее производство'), 'отрасль');
  assert.ok(doc.includes('ИНН 7728145920'), 'ИНН');
  assert.ok(doc.includes('<w:bottom w:val="double"'), 'линия под шапкой, как в HTML');
  assert.equal((doc.match(/<w:p>/g) || []).length, (doc.match(/<\/w:p>/g) || []).length, 'абзацы закрыты');
});

test('buildDocx: шапка идёт первой, до содержимого отчёта', async () => {
  const doc = await docXml([
    { type: 'title', company: { name: 'Тест' }, years: [2025], date: '1 января 2026 г.' },
    { type: 'h2', text: 'Резюме' }
  ]);
  assert.ok(doc.indexOf('Тест') < doc.indexOf('Резюме'));
  assert.ok(doc.includes('период 2025'), 'один год — без диапазона');
});

test('buildDocx: на титуле балл и пометка предварительного класса', async () => {
  const doc = await docXml([{
    type: 'title', company: { name: 'Астра-Ритейл', inn: '7701234567' }, years: [2025], date: '25 ноября 2026 г.',
    score: 96, rating: 'Отличное · AAA', provisional: true, base: '100 % весов · 69 % коэффициентов',
    band: 'диапазон 72–97'
  }]);
  assert.ok(doc.includes('Интегральный рейтинг: 96 / 100 · Отличное · AAA'), 'балл рядом с названием');
  assert.ok(doc.includes('КЛАСС ПРЕДВАРИТЕЛЬНЫЙ'), 'пометка предварительного класса');
  assert.ok(doc.includes('100 % весов · 69 % коэффициентов'), 'база рейтинга');
  assert.ok(doc.includes('диапазон 72–97'), 'границы сравнения балла');
  assert.ok(doc.includes('w:fill="FBF4E6"'), 'пометка выделена, а не спрятана в тексте');
});

test('buildDocx: итоговый класс выводится без пометки', async () => {
  const doc = await docXml([{
    type: 'title', company: { name: 'Тест' }, years: [2025],
    score: 90, rating: 'Отличное · AAA', provisional: false, base: '100 % весов'
  }]);
  assert.ok(doc.includes('Интегральный рейтинг: 90 / 100'), 'балл на титуле');
  assert.ok(!doc.includes('ПРЕДВАРИТЕЛЬНЫЙ'), 'без пометки');
  assert.ok(!doc.includes('диапазон'), 'у итогового класса диапазона нет');
  assert.ok(!doc.includes('Подробности'), 'без ссылки на раздел полноты');
});

test('buildDocx: титульный блок без необязательных полей не падает', async () => {
  const doc = await docXml([{ type: 'title', company: {}, years: [] }]);
  assert.ok(doc.includes('Без названия'));
  assert.ok(!doc.includes('период'), 'без периодов строка периода не выводится');
});
