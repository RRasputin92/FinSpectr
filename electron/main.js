/* ============================================================================
   ФинСпектр · десктопное приложение (Electron)
   ----------------------------------------------------------------------------
   Главный процесс: окно, меню, внешние ссылки, размер окна. Интерфейс — тот же
   однофайловый index.html, что открывается в браузере, поэтому отдельной
   сборки для Electron нет: `npm run build` остаётся единственным источником
   бандла.

   Запуск:    npm start              (electron .)
   Сборка:    npm run desktop        (scripts/build-desktop.mjs → dist/desktop)
   Проверка:  electron . --smoke     подгружает electron/smoke.js: окно закрывается
                                     само и пишет JSON в FINSPECTR_SMOKE_LOG.
                                     В обычном запуске этот файл не загружается.

   Здесь CommonJS: в package.json нет "type": "module", а главному процессу
   Electron ESM не нужен.
   ========================================================================== */
'use strict';

const { app, BrowserWindow, Menu, dialog, session, shell } = require('electron');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const ROOT = join(__dirname, '..');
const INDEX = join(ROOT, 'index.html');
const ICON = join(ROOT, 'FinSpectr.ico');
const DOCS = join(ROOT, 'docs');
/* Тёмный фон окна совпадает с фоном приложения: без него при старте на долю
   секунды мелькает белое полотно. */
const BACKGROUND = '#0b1220';

const SMOKE = process.argv.includes('--smoke');

let mainWindow = null;

/* Окно для меню и модальных диалогов берём в момент вызова: меню одно на
   приложение, а окно после «закрыть → активировать» может быть уже другим. */
function currentWindow() {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  return win && !win.isDestroyed() ? win : null;
}

function showBox(options) {
  const win = currentWindow();
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
}

/* Размер окна переживает перезапуск: рабочее место открывают на весь монитор
   или на двух — выставлять окно заново каждый раз незачем. */
const stateFile = () => join(app.getPath('userData'), 'window.json');

function savedBounds() {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8'));
    return [s.width, s.height].every(Number.isFinite) ? s : null;
  } catch {
    return null; // первый запуск или файл испорчен — берём размер по умолчанию
  }
}

/* Пишем при закрытии: на resize/move файл переписывался бы десятки раз
   в секунду, пока окно тянут мышью. */
function saveBounds(win) {
  if (win.isMinimized() || win.isFullScreen()) return;
  try {
    writeFileSync(stateFile(), JSON.stringify(win.getNormalBounds()));
  } catch {
    // Не сохранить размер окна не повод падать: приложение уже открыто.
  }
}

function about() {
  showBox({
    type: 'info',
    title: 'О программе',
    message: 'ФинСпектр ' + app.getVersion(),
    detail: 'Рабочее место финансового аналитика.\n\n' +
      'Electron ' + process.versions.electron + '\n' +
      'Chrome ' + process.versions.chrome + '\n' +
      'Node ' + process.versions.node + '\n\n' +
      'Данные рабочего места хранятся на этом компьютере, в папке:\n' + app.getPath('userData')
  });
}

function openDocs() {
  if (existsSync(DOCS)) shell.openPath(DOCS);
  else showBox({ type: 'info', title: 'Документация', message: 'Папка docs/ не входит в эту сборку.' });
}

/* Клавиши те же, что в браузере: печать отчёта (Ctrl+P) и масштаб. */
const MENU = [
  {
    label: 'Файл',
    submenu: [
      {
        label: 'Печать…',
        accelerator: 'CmdOrCtrl+P',
        click: () => {
          const win = currentWindow();
          if (win) win.webContents.print();
        }
      },
      { label: 'Папка данных', click: () => shell.openPath(app.getPath('userData')) },
      { type: 'separator' },
      { label: 'Закрыть окно', role: 'close' },
      { label: 'Выход', role: 'quit' }
    ]
  },
  {
    label: 'Правка',
    submenu: [
      // Без role: role-пункт перехватывает Ctrl+Z на уровне Electron, и страница
      // не получает отмену — после вставки из Excel она уходила в пустой нативный undo.
      // Акселератор только показывается, клавишу обрабатывает сама страница.
      { label: 'Отменить', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false,
        click: (_item, win) => win && win.webContents.executeJavaScript('document.dispatchEvent(new CustomEvent("app-undo"))') },
      { label: 'Повторить', accelerator: 'CmdOrCtrl+Shift+Z', registerAccelerator: false,
        click: (_item, win) => win && win.webContents.executeJavaScript('document.dispatchEvent(new CustomEvent("app-redo"))') },
      { type: 'separator' },
      { label: 'Вырезать', role: 'cut' },
      { label: 'Копировать', role: 'copy' },
      { label: 'Вставить', role: 'paste' },
      { label: 'Выделить всё', role: 'selectAll' }
    ]
  },
  {
    label: 'Вид',
    submenu: [
      { label: 'Перезагрузить', role: 'reload' },
      { type: 'separator' },
      { label: 'Увеличить масштаб', role: 'zoomIn' },
      { label: 'Уменьшить масштаб', role: 'zoomOut' },
      { label: 'Масштаб 100 %', role: 'resetZoom' },
      { type: 'separator' },
      { label: 'Во весь экран', role: 'togglefullscreen' },
      { label: 'Инструменты разработчика', role: 'toggleDevTools' }
    ]
  },
  {
    label: 'Справка',
    submenu: [
      { label: 'Документация', click: openDocs },
      { type: 'separator' },
      { label: 'О программе', click: about }
    ]
  }
];

const isWeb = url => /^https?:/i.test(url);

/* Ссылки на внешние сайты — в системном браузере: в окне приложения им нечего
   делать, а `window.open` без обработчика открыл бы второе окно Electron. */
function externalLinks(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (url.startsWith('file:')) return;
    event.preventDefault();
    if (isWeb(url)) shell.openExternal(url);
  });
}

function createWindow() {
  const saved = savedBounds();
  const win = new BrowserWindow({
    width: saved ? saved.width : 1440,
    height: saved ? saved.height : 940,
    x: saved ? saved.x : undefined,
    y: saved ? saved.y : undefined,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: BACKGROUND,
    title: 'ФинСпектр',
    icon: existsSync(ICON) ? ICON : undefined,
    // Интерфейсу Node не нужен: он целиком живёт в одном index.html.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });

  // FINSPECTR_HIDDEN — прогон интерфейса без окна на экране (автопроверки).
  win.once('ready-to-show', () => { if (!SMOKE && process.env.FINSPECTR_HIDDEN !== '1') win.show(); });
  win.on('close', () => saveBounds(win));
  externalLinks(win.webContents);
  if (SMOKE) require('./smoke')(win); // код проверки подгружается только с флагом
  win.loadFile(INDEX);
  return win;
}

function focusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

/* В режиме --smoke замок не берём: проверка должна идти, даже если приложение
   уже открыто. В обычном запуске второй экземпляр не открывает второе окно,
   а поднимает первое. */
if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', focusWindow);

  app.whenReady().then(() => {
    app.setAppUserModelId('ru.finspectr.app'); // имя в панели задач и в «Программах»
    /* Экспорт отчёта (DOCX, CSV, проект JSON) — обычная ссылка `download`: диалог
       сохранения показывает Chromium. Подставляем только папку по умолчанию,
       иначе файл молча уезжает в «Загрузки». Обработчик живёт на сессии, а не на
       окне: в web-contents-created он вешался бы заново на каждое окно и DevTools. */
    session.defaultSession.on('will-download', (event, item) => {
      item.setSaveDialogOptions({ defaultPath: join(app.getPath('documents'), item.getFilename()) });
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate(MENU));
    mainWindow = createWindow();
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) mainWindow = createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
