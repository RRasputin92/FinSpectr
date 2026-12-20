/* ============================================================================
   ФинСпектр · сборка установщика для Windows
   ----------------------------------------------------------------------------
   npm run installer

   Что делает: собирает приложение npm run desktop, собирает иконку, готовит
   полезную нагрузку из двух наборов — app/ (Electron) и web/ (index.html для
   окна браузера, запасной режим), упаковывает её в zip, компилирует
   installer/Setup.cs штатным csc.exe из .NET Framework и получает
   dist/installer.exe.

   Внешних инструментов не нужно: ни Inno Setup, ни NSIS, ни 7-Zip. Нужен
   только .NET Framework 4.x, который есть в Windows 10/11 по умолчанию.
   ========================================================================== */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeIcon } from './make-icon.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const WORK = join(DIST, 'installer');
const PAYLOAD = join(WORK, 'payload');
const NAME = 'FinSpectr';

function fail(message) {
  console.error('✗ ' + message);
  process.exit(1);
}

function run(file, args, options) {
  const res = spawnSync(file, args, Object.assign({ stdio: 'inherit', cwd: ROOT }, options || {}));
  if (res.error) throw res.error;
  return res.status;
}

/* csc.exe ищется в стандартных местах .NET Framework 4.x. */
function findCsc() {
  const candidates = [
    process.env.CSC,
    join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ].filter(Boolean);
  for (const path of candidates) if (existsSync(path)) return path;
  return null;
}

const README = [
  'ФинСпектр — рабочее место финансового аналитика',
  '===============================================',
  '',
  'Запуск: ярлык «ФинСпектр» в меню «Пуск» (или на рабочем столе).',
  '',
  'Два способа запуска — выбираются при установке:',
  '  приложение (по умолчанию) — app\\FinSpectr.exe: свой Chromium, окно с меню,',
  '    печать отчёта по Ctrl+P, браузер на компьютере не нужен;',
  '  окно браузера (ключ --web) — web\\index.html в Edge или Chrome с --app;',
  '    этот вариант ставится, если Chromium уже есть и лишний браузер не нужен.',
  '',
  'Где хранятся данные',
  '  Приложение держит рабочее место в профиле пользователя:',
  '  %APPDATA%\\ФинСпектр. Браузерный режим — в localStorage браузера,',
  '  привязанного к file:///…\\web\\index.html.',
  '  Резервная копия — «Отчёт» → «Проект JSON».',
  '  Удаление приложения данные не стирает.',
  '',
  'Локальный ассистент (необязательно)',
  '  Нужен сервер модели: Ollama (по умолчанию http://127.0.0.1:11434) или',
  '  OpenAI-совместимый сервер, например LM Studio (:1234/v1).',
  '  Для Ollama разрешите адрес приложения и перезапустите сервер:',
  '    set OLLAMA_ORIGINS=*',
  '    ollama serve',
  '',
  'Документация — папка docs (Markdown открывается любым редактором или',
  'браузером). Методика расчётов — docs/methodology.md.',
  '',
  'Удаление: «Параметры» → «Приложения» → «ФинСпектр» → «Удалить»,',
  'либо запустите FinSpectrUninstall.exe из папки установки.',
  ''
].join('\r\n');

async function main() {
  if (process.platform !== 'win32') fail('установщик собирается только на Windows');

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version || '0.0.0';

  const csc = findCsc();
  if (!csc) fail('не найден csc.exe (.NET Framework 4.x). Установите .NET Framework или задайте переменную CSC.');

  console.log('• сборка приложения (Electron)');
  if (run(process.execPath, [join(ROOT, 'scripts', 'build-desktop.mjs')]) !== 0) fail('сборка приложения не удалась');
  const APP_SRC = join(DIST, 'desktop', NAME + '-win32-x64');
  if (!existsSync(join(APP_SRC, NAME + '.exe'))) fail('нет папки приложения: ' + APP_SRC);

  console.log('• подготовка файлов установки');
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(PAYLOAD, { recursive: true });
  // app/ — установка по умолчанию: Electron со своим Chromium.
  cpSync(APP_SRC, join(PAYLOAD, 'app'), { recursive: true });
  // web/ — запасной режим (--web): то же окно, но в Edge или Chrome.
  mkdirSync(join(PAYLOAD, 'web'));
  cpSync(join(ROOT, 'index.html'), join(PAYLOAD, 'web', 'index.html'));
  if (existsSync(join(ROOT, 'docs'))) cpSync(join(ROOT, 'docs'), join(PAYLOAD, 'web', 'docs'), { recursive: true });
  for (const name of ['CHANGELOG.md', 'README.md']) {
    if (existsSync(join(ROOT, name))) cpSync(join(ROOT, name), join(PAYLOAD, 'web', name));
  }
  cpSync(join(ROOT, 'LICENSE'), join(PAYLOAD, 'LICENSE.txt'));
  writeFileSync(join(PAYLOAD, 'README.txt'), README, 'utf8');

  console.log('• иконка');
  const ico = join(WORK, 'FinSpectr.ico');
  const icoBytes = writeIcon(ico);
  cpSync(ico, join(PAYLOAD, 'FinSpectr.ico'));

  console.log('• упаковка в zip (внутри Electron — минуты две)');
  const zip = join(WORK, 'payload.zip');
  const psCommand = 'Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
    '[System.IO.Compression.ZipFile]::CreateFromDirectory(' +
    "'" + PAYLOAD + "', '" + zip + "', [System.IO.Compression.CompressionLevel]::Optimal, $false)";
  if (run('powershell', ['-NoProfile', '-NonInteractive', '-Command', psCommand]) !== 0) fail('не удалось упаковать файлы');
  if (!existsSync(zip)) fail('zip не создан: ' + zip);

  const info = [
    '/* Сгенерировано scripts/build-installer.mjs — не редактировать. */',
    'namespace FinSpectr.Setup',
    '{',
    '    static class SetupInfo',
    '    {',
    '        public const string Version = "' + version + '";',
    '        public const string Built = "' + new Date().toISOString().slice(0, 10) + '";',
    '    }',
    '}',
    ''
  ].join('\n');
  const infoFile = join(WORK, 'SetupInfo.g.cs');
  writeFileSync(infoFile, info, 'utf8');

  const exe = join(DIST, 'installer.exe');
  console.log('• компиляция установщика');
  const args = [
    '/nologo', '/noconfig', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001',
    '/win32icon:' + ico,
    '/out:' + exe,
    '/resource:' + zip + ',FinSpectrPayload.zip',
    '/r:System.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    '/r:System.IO.Compression.dll',
    '/r:System.IO.Compression.FileSystem.dll',
    join(ROOT, 'installer', 'Setup.cs'),
    infoFile
  ];
  if (run(csc, args) !== 0) fail('компиляция установщика не удалась');
  if (!existsSync(exe)) fail('установщик не создан');

  const kb = Math.round(statSync(exe).size / 1024);
  console.log('✓ установщик готов: ' + exe + ' (' + kb + ' КБ, иконка ' + icoBytes + ' байт)');
  console.log('  установка без диалога: "' + exe + '" --silent');
  console.log('  удаление без диалога:  "' + exe + '" --uninstall --silent');
}

main().catch(function (e) {
  fail(e && e.message ? e.message : String(e));
});
