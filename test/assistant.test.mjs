/* ============================================================================
   Тест разбора потока локальной модели: NDJSON (Ollama) и SSE (OpenAI-совместимые).
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/engine.js');
require('../src/lib.js');
const L = globalThis.FinLib;

test('поток Ollama: NDJSON-строка даёт приращение ответа', () => {
  assert.equal(L.streamDelta('{"message":{"role":"assistant","content":"Выручка"},"done":false}'), 'Выручка');
  assert.equal(L.streamDelta('{"done":true}'), '');
});

test('поток OpenAI: SSE-строка, полный message и конец потока', () => {
  assert.equal(L.streamDelta('data: {"choices":[{"delta":{"content":"росла"}}]}'), 'росла');
  assert.equal(L.streamDelta('data:{"choices":[{"message":{"content":"итог"}}]}'), 'итог');
  assert.equal(L.streamDelta('data: [DONE]'), '');
});

test('поток: пустые строки, служебные события и битый JSON игнорируются', () => {
  ['', '   ', ': keep-alive', 'event: ping', '{битый', 'просто текст'].forEach(function (line) {
    assert.equal(L.streamDelta(line), '', JSON.stringify(line));
  });
  assert.equal(L.streamDelta(null), '');
});
