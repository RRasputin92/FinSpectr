/* ============================================================================
   Тест сетевого слоя ассистента: listModels() с латентностью и кэш
   {items, fetchedAt} с TTL. Сервер поднимается локально (node:http), поэтому
   тесту не нужен ни Ollama, ни интернет.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/engine.js');
require('../src/lib.js');
require('../src/assistant.js');
const L = globalThis.FinLib;
const ASH = globalThis.FinAssistant;

/* Мок-сервер: /api/tags (Ollama), /v1/models (OpenAI), /empty/api/tags (пусто). */
function mockServer() {
  const server = http.createServer((req, res) => {
    const path = req.url || '/';
    const json = (body, status) => {
      res.writeHead(status || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (path.indexOf('/empty/api/tags') === 0) return json({ models: [] });
    if (path.indexOf('/api/tags') === 0) return json({ models: [{ name: 'qa-small:1b' }, { name: 'qa-model:latest' }, { model: 'dup:latest' }] });
    if (path.indexOf('/v1/models') === 0) return json({ data: [{ id: 'local-7b' }, { id: 'local-1b' }] });
    if (path.indexOf('/broken/api/tags') === 0) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{не json');
    }
    if (path.indexOf('/fail/api/tags') === 0) return json({ error: 'boom' }, 500);
    return json({ error: 'not found' }, 404);
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const base = 'http://127.0.0.1:' + server.address().port;
      resolve({ base: base, close: () => new Promise(done => server.close(done)) });
    });
  });
}

/* Закрытый порт: сервер подняли и сразу погасили, чтобы получить ECONNREFUSED. */
async function deadBase() {
  const s = await mockServer();
  await s.close();
  return s.base;
}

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

test('listModels: один запрос сообщает время ответа сервера', async () => {
  const s = await mockServer();
  try {
    let tick = 1000;
    const res = await ASH.loadModels({ kind: 'ollama', base: s.base, list: '/api/tags' }, { now: () => (tick += 12) });
    assert.equal(res.latencyMs, 12);
    assert.deepEqual(res.items, ['dup:latest', 'qa-model:latest', 'qa-small:1b']);
  } finally { await s.close(); }
});

test('listModels: Ollama отдаёт имена моделей по алфавиту и fetchedAt', async () => {
  const s = await mockServer();
  try {
    const res = await ASH.loadModels({ kind: 'ollama', base: s.base, list: '/api/tags' }, { now: () => 4242 });
    assert.deepEqual(res.items, ['dup:latest', 'qa-model:latest', 'qa-small:1b']);
    assert.equal(res.fetchedAt, 4242);
    assert.equal(typeof res.latencyMs, 'number');
  } finally { await s.close(); }
});

test('listModels: OpenAI-совместимый сервер отдаёт id моделей', async () => {
  const s = await mockServer();
  try {
    const res = await ASH.loadModels({ kind: 'openai', base: s.base + '/v1', list: '/models' });
    assert.deepEqual(res.items, ['local-1b', 'local-7b']);
    assert.ok(res.fetchedAt > 0);
  } finally { await s.close(); }
});

test('listModels: пустой список — понятное сообщение про загрузку модели', async () => {
  const s = await mockServer();
  try {
    await assert.rejects(
      ASH.loadModels({ kind: 'ollama', base: s.base + '/empty', list: '/api/tags' }),
      err => err.kind === 'empty' && /моделей нет/.test(err.note)
    );
  } finally { await s.close(); }
});

test('listModels: недоступный сервер и HTTP-ошибка дают note для интерфейса', async () => {
  const base = await deadBase();
  await assert.rejects(
    ASH.loadModels({ kind: 'ollama', base: base, list: '/api/tags' }),
    err => err.kind === 'offline' && /OLLAMA_ORIGINS/.test(err.note)
  );
  const s = await mockServer();
  try {
    await assert.rejects(
      ASH.loadModels({ kind: 'ollama', base: s.base + '/fail', list: '/api/tags' }),
      err => err.kind === 'http' && /Сервер ответил 500/.test(err.note)
    );
    await assert.rejects(
      ASH.loadModels({ kind: 'ollama', base: s.base + '/broken', list: '/api/tags' }),
      err => err.kind === 'json'
    );
  } finally { await s.close(); }
});

test('кэш моделей: свежий отдаёт список, по истечении TTL — null', () => {
  const cache = { items: ['a:1b', 'b:7b'], fetchedAt: 10_000 };
  assert.equal(ASH.cacheFresh(cache, 10_000, 5000), true);
  assert.deepEqual(ASH.cacheItems(cache, 14_999, 5000), ['a:1b', 'b:7b']);
  assert.equal(ASH.cacheFresh(cache, 15_000, 5000), false);
  assert.equal(ASH.cacheItems(cache, 15_000, 5000), null);
  assert.equal(ASH.CACHE_TTL, 300_000);
});

test('кэш моделей: пустой, без fetchedAt и битый кэш считаются устаревшими', () => {
  assert.equal(ASH.cacheFresh({ items: [], fetchedAt: Date.now() }), false);
  assert.equal(ASH.cacheFresh({ items: ['x'], fetchedAt: 0 }), false);
  assert.equal(ASH.cacheFresh({ items: ['x'] }), false);
  assert.equal(ASH.cacheFresh(null), false);
  const items = ASH.cacheItems({ items: ['x'], fetchedAt: 1000 }, 1001);
  items.push('y');
  assert.deepEqual(items, ['x', 'y'], 'кэш отдаёт копию, а не сам массив');
});
