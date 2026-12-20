/* ============================================================================
   Тест сборки: index.html не должен расходиться с src/.
   Запуск: npm test  |  отдельно: npm run build:check
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildHtml } from '../scripts/build.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const trimEnd = s => s.replace(/\s+$/, '');

test('index.html совпадает с результатом сборки из src/', async () => {
  const built = await buildHtml();
  assert.equal(
    read('index.html'),
    built,
    'index.html устарел: запустите npm run build'
  );
});

test('в бандле нет незаполненных плейсхолдеров, пятнадцать скриптов и стили', async () => {
  const html = await buildHtml();
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/);
  assert.equal((html.match(/<script>/g) || []).length, 15);
  assert.equal((html.match(/<\/script>/g) || []).length, 15);
  assert.equal((html.match(/<style>/g) || []).length, 1);

  const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
  assert.equal(css, '\n' + trimEnd(read('src/styles.css')) + '\n', 'блок стилей отстаёт от src/styles.css');
});

test('скрипты в бандле побайтово совпадают с src/', async () => {
  const html = await buildHtml();
  const blocks = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
  assert.equal(blocks.length, 15);
  const names = ['data', 'standards', 'economics', 'management', 'sensitivity', 'ratios', 'models', 'seed', 'completeness', 'engine', 'scenario', 'assistant', 'lib', 'cellmath', 'app'];
  names.forEach((name, i) => {
    assert.equal(blocks[i], trimEnd(read('src/' + name + '.js')), name + '.js в бандле отличается от src/');
  });
});
