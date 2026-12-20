/* ============================================================================
   ФинСпектр · сборка однофайлового бандла index.html из src/
   ----------------------------------------------------------------------------
   npm run build          — пересобрать index.html
   npm run build:check    — проверить, что index.html совпадает с src/ (exit 1)
   ========================================================================== */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const toLF = s => s.replace(/\r\n/g, '\n');
const trimEnd = s => s.replace(/\s+$/, '');

const read = p => {
  const file = join(ROOT, p);
  if (!existsSync(file)) throw new Error('нет файла: ' + p);
  return toLF(readFileSync(file, 'utf8'));
};

/** Отрасли для <select> берутся из движка — единый источник правды. */
async function industryOptions() {
  const engine = await import(pathToFileURL(join(ROOT, 'src/engine.js')).href);
  const api = engine.default || engine;
  return api.INDUSTRIES.map(i => `<option value="${i.id}">${i.name}</option>`).join('\n          ');
}

/**
 * Собирает index.html как строку. Чистая функция от содержимого src/.
 * Вставки оборачиваются в переводы строк, чтобы блоки читались в бандле.
 */
export async function buildHtml() {
  const fill = {
    CSS: '\n' + trimEnd(read('src/styles.css')) + '\n',
    INDUSTRY_OPTIONS: await industryOptions(),
    DATA: '\n' + trimEnd(read('src/data.js')) + '\n',
    STANDARDS: '\n' + trimEnd(read('src/standards.js')) + '\n',
    ECONOMICS: '\n' + trimEnd(read('src/economics.js')) + '\n',
    MANAGEMENT: '\n' + trimEnd(read('src/management.js')) + '\n',
    SENSITIVITY: '\n' + trimEnd(read('src/sensitivity.js')) + '\n',
    RATIOS: '\n' + trimEnd(read('src/ratios.js')) + '\n',
    MODELS: '\n' + trimEnd(read('src/models.js')) + '\n',
    SEED: '\n' + trimEnd(read('src/seed.js')) + '\n',
    COMPLETENESS: '\n' + trimEnd(read('src/completeness.js')) + '\n',
    ENGINE: '\n' + trimEnd(read('src/engine.js')) + '\n',
    SCENARIO: '\n' + trimEnd(read('src/scenario.js')) + '\n',
    ASSISTANT: '\n' + trimEnd(read('src/assistant.js')) + '\n',
    LIB: '\n' + trimEnd(read('src/lib.js')) + '\n',
    CELLMATH: '\n' + trimEnd(read('src/cellmath.js')) + '\n',
    APP: '\n' + trimEnd(read('src/app.js')) + '\n'
  };

  let html = read('src/shell.html').replace(/^\n+/, '');
  for (const [key, value] of Object.entries(fill)) {
    const token = '{{' + key + '}}';
    if (!html.includes(token)) throw new Error('в shell.html нет плейсхолдера ' + token);
    html = html.split(token).join(value);
  }
  const left = html.match(/\{\{[A-Z_]+\}\}/);
  if (left) throw new Error('незаполненный плейсхолдер: ' + left[0]);
  return html;
}

/* ------------------------------------------------------------------- CLI */
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const check = process.argv.includes('--check');
  const target = join(ROOT, 'index.html');
  const html = await buildHtml();
  if (check) {
    const current = existsSync(target) ? toLF(readFileSync(target, 'utf8')) : '';
    if (current !== html) {
      console.error('✗ index.html расходится с src/ — запустите npm run build');
      process.exit(1);
    }
    console.log('✓ index.html совпадает с src/ (' + html.split('\n').length + ' строк)');
  } else {
    writeFileSync(target, html);
    console.log('✓ index.html собран из src/ (' + html.split('\n').length + ' строк, ' + html.length + ' байт)');
  }
}
