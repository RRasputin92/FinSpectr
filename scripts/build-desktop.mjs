/* ============================================================================
   ФинСпектр · сборка десктопного приложения для Windows
   ----------------------------------------------------------------------------
   npm run desktop

   Что делает: пересобирает index.html, складывает в dist/desktop/app только то,
   что нужно приложению (бандл, папку electron/, иконку, лицензию и главы
   документации), и упаковывает эту папку вместе с Electron
   через @electron/packager. Результат — dist/desktop/FinSpectr-win32-x64/
   FinSpectr.exe: папка запускается как есть, установщик не нужен. Временная
   dist/desktop/app после упаковки удаляется — в dist/desktop остаётся только
   готовая папка приложения.

   asar выключен намеренно: рядом с приложением лежат главы docs/ и index.html,
   их открывают из меню «Справка → Документация» и из проводника, а из архива
   .asar проводник их не покажет.
   ========================================================================== */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';
import { buildHtml } from './build.mjs';
import { writeIcon } from './make-icon.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist', 'desktop');
const APP = join(OUT, 'app');
const NAME = 'FinSpectr';

function fail(message) {
  console.error('✗ ' + message);
  process.exit(1);
}

/* Итоговый размер приложения — это Electron (≈250 МБ), а не сам бандл;
   печатаем его, чтобы было видно цену упаковки. */
function dirSize(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(path) : statSync(path).size;
  }
  return total;
}

async function main() {
  if (process.platform !== 'win32') fail('десктопная сборка собирается только на Windows');

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const electron = join(ROOT, 'node_modules', 'electron', 'package.json');
  if (!existsSync(electron)) fail('нет Electron: выполните npm install');
  const electronVersion = JSON.parse(readFileSync(electron, 'utf8')).version;

  console.log('• сборка index.html');
  writeFileSync(join(ROOT, 'index.html'), await buildHtml());

  console.log('• подготовка файлов приложения');
  rmSync(APP, { recursive: true, force: true });
  mkdirSync(APP, { recursive: true });
  cpSync(join(ROOT, 'index.html'), join(APP, 'index.html'));
  cpSync(join(ROOT, 'electron'), join(APP, 'electron'), { recursive: true });
  for (const name of ['LICENSE', 'README.md', 'CHANGELOG.md']) {
    if (existsSync(join(ROOT, name))) cpSync(join(ROOT, name), join(APP, name));
  }
  // Главы набора — целиком: меню «Справка → Документация» открывает папку,
  // а docs/README.md ссылается на шаблон главы, поэтому набор должен быть полным.
  if (existsSync(join(ROOT, 'docs'))) cpSync(join(ROOT, 'docs'), join(APP, 'docs'), { recursive: true });

  // Манифест приложения: имя процесса, точка входа и версия для «О программе».
  writeFileSync(join(APP, 'package.json'), JSON.stringify({
    name: 'finspectr',
    productName: 'ФинСпектр',
    version: pkg.version,
    description: 'ФинСпектр — рабочее место финансового аналитика',
    author: 'ФинСпектр',
    license: pkg.license || 'Apache-2.0',
    main: 'electron/main.js',
    private: true
  }, null, 2) + '\n');

  const ico = join(APP, 'FinSpectr.ico');
  writeIcon(ico);

  console.log('• упаковка Electron ' + electronVersion);
  const paths = await packager({
    dir: APP,
    out: OUT,
    name: NAME,
    platform: 'win32',
    arch: 'x64',
    electronVersion,
    appVersion: pkg.version,
    icon: ico,
    asar: false,
    overwrite: true,
    prune: false,
    win32metadata: {
      CompanyName: 'ФинСпектр',
      FileDescription: 'ФинСпектр — рабочее место финансового аналитика',
      ProductName: 'ФинСпектр',
      InternalName: NAME
    }
  });

  rmSync(APP, { recursive: true, force: true }); // исходники сборки не нужны: они остались в репозитории
  const dir = paths[0];
  const exe = join(dir, NAME + '.exe');
  if (!existsSync(exe)) fail('exe не создан: ' + exe);

  console.log('✓ приложение готово: ' + exe);
  console.log('  проверка без человека: "' + exe + '" --smoke');
  console.log('  размер папки: ' + Math.round(dirSize(dir) / 1048576) + ' МБ');
}

main().catch(function (e) {
  fail(e && e.message ? e.message : String(e));
});
