/* ============================================================================
   ФинСпектр · арифметика в ячейке отчётности
   ----------------------------------------------------------------------------
   В ячейку можно вписать выражение — «=1200+300», «2100+150», «1000-250*2».
   Числа читаются тем же правилом, что ручной ввод (cellNumber в app.js):
   пробелы убираются, запятая — десятичный разделитель. Умножение и деление
   считаются раньше сложения; скобок и степеней нет.

   Выражение, начинающееся с * или /, считается от base — значения, которое
   было в ячейке: «*1,2» — наценка 20 %, «/2» — половина. Пустую ячейку
   умножать не на что (base = null), поэтому такое выражение не считается.

   Грамматика намеренно узкая: число, знак только у первого числа, дальше
   «оператор число». «2*-3», «1200--300», текст и оборванный знак — undefined:
   поле тогда не меняется, как и при обычном вводе нечисла.

   Одно число («1200», «=1200») — это число: до разбора доходят только
   выражения, обычные числа записывает ручной ввод.

   Модуль не зависит от DOM: разбор проверяется в test/cellmath.test.mjs,
   в браузере остаётся только запись результата (commitCell в app.js).
   ========================================================================== */
(function (root) {
  'use strict';

  // Число без знака: «12», «12.», «.5». Экспонента и разделители групп — нет.
  const NUM = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

  function cellExpression(raw, base) {
    let src = String(raw).trim().replace(/^=/, '').replace(/\s/g, '').replace(/,/g, '.');
    // «*1,2» и «/2» — от текущего значения ячейки.
    if (/^[*/]/.test(src)) {
      if (base === null) return undefined;
      src = String(base) + src;
    }
    // Знак — только у первого числа; пустой кусок между операторами не проходит.
    const body = src.replace(/^[+-]/, '');
    const parts = body.split(/[+\-*/]/);
    if (parts.some(function (s) { return !NUM.test(s); })) return undefined;
    const nums = parts.map(Number);
    const ops = body.match(/[+\-*/]/g) || [];
    if (src.charAt(0) === '-') nums[0] = -nums[0];
    // Сначала произведения, потом сумма: умножение и деление старше сложения.
    const terms = [nums[0]];
    for (let i = 0; i < ops.length; i++) {
      const n = nums[i + 1];
      if (ops[i] === '*') terms[terms.length - 1] *= n;
      else if (ops[i] === '/') {
        if (!n) return undefined;                // деление на ноль — ошибка
        terms[terms.length - 1] /= n;
      } else terms.push(ops[i] === '-' ? -n : n);
    }
    const total = terms.reduce(function (s, v) { return s + v; }, 0);
    return isFinite(total) ? Math.round(total * 1e6) / 1e6 : undefined;
  }

  const api = { expression: cellExpression };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FinCellMath = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
