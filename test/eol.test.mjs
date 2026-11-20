/* ============================================================================
   Гигиена репозитория: исходники и тесты — только LF.
   CRLF в src/ ломает побайтовое сравнение бандла (build:check) и засоряет диффы,
   поэтому любой \r в этих папках считается ошибкой.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
});

test('src/ и test/ без CRLF', () => {
  const files = ['src', 'test'].flatMap(d => walk(join(root, d)));
  assert.ok(files.length >= 8, 'обход должен найти файлы, найдено ' + files.length);
  const bad = files.filter(f => readFileSync(f).includes(0x0d)).map(f => relative(root, f));
  assert.deepEqual(bad, [], 'CRLF найден в файлах');
});
