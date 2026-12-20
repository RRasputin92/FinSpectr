/* ============================================================================
   Арифметика в ячейке: разбор выражения без браузера.
   ----------------------------------------------------------------------------
   Грамматика узкая и одна: число, знак только у первого числа, дальше
   «оператор + число». Всё, что не подходит (текст, скобки, «2*-3», «1++2»,
   деление на ноль), — undefined: поле не меняется, как при вводе нечисла.

   - «2100+150» и «=1200+300» считаются при уходе из поля;
   - «*1,2» и «/2» берут текущее значение ячейки;
   - пустая ячейка для «*1,2» — ошибка;
   - одно число — число: обычные числа пишет ручной ввод, до разбора они не доходят.

   Запись результата, отдельный шаг истории на правку и отмена проверяются
   в браузерном qa.mjs.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const expr = require('../src/cellmath.js').expression;

test('сложение прямо в ячейке', () => {
  assert.equal(expr('2100+150', null), 2250);
  assert.equal(expr('=1200+300', null), 1500);
  // Пробелы и запятая — то же правило, что у ручного ввода чисел.
  assert.equal(expr(' 2 100 + 150 ', null), 2250);
  assert.equal(expr('=0,1+0,2', null), 0.3, 'хвост плавающей точки округляется');
});

test('умножение и деление считаются раньше сложения', () => {
  assert.equal(expr('1000-250*2', null), 500);
  assert.equal(expr('=2+3*4', null), 14);
  assert.equal(expr('=100/4/5', null), 5);
});

test('«*1,2» и «/2» считаются от текущего значения ячейки', () => {
  assert.equal(expr('*1,2', 5000), 6000);
  assert.equal(expr('*1,2', 1000), 1200);
  assert.equal(expr('/2', 5000), 2500);
  assert.equal(expr('=*1,1', 1000), 1100);
  assert.equal(expr('*1,2', -100), -120, 'отрицательная база — число со знаком');
});

test('в пустой ячейке «*1,2» и «/2» не считаются', () => {
  assert.equal(expr('*1,2', null), undefined);
  assert.equal(expr('/2', null), undefined);
});

test('деление на ноль и оборванное выражение поле не меняют', () => {
  assert.equal(expr('=5/0', null), undefined);
  assert.equal(expr('5/0', null), undefined);
  assert.equal(expr('=1200+', null), undefined);
  assert.equal(expr('=abc', null), undefined);
});

test('знак — только у первого числа', () => {
  assert.equal(expr('=-5+10', null), 5);
  assert.equal(expr('+1200', null), 1200);
  assert.equal(expr('=2*-3', null), undefined);
  assert.equal(expr('=1200--300', null), undefined);
  assert.equal(expr('=--5', null), undefined);
});

test('между операторами и после них должно стоять число', () => {
  assert.equal(expr('1++2', null), undefined);
  assert.equal(expr('1+', null), undefined);
  assert.equal(expr('*/2', 100), undefined);
  assert.equal(expr('=(2+3)*4', null), undefined, 'скобок нет');
  assert.equal(expr('1200 руб', null), undefined);
});

test('одно число — это число', () => {
  assert.equal(expr('1200', null), 1200);
  assert.equal(expr('1 200', null), 1200);
  assert.equal(expr('=1200', null), 1200);
  assert.equal(expr('', null), undefined);
  assert.equal(expr('=', null), undefined);
});
