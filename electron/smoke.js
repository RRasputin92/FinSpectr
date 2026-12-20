/* ============================================================================
   ФинСпектр · проверка запуска без человека
   ----------------------------------------------------------------------------
   Подключается из electron/main.js только при `--smoke` (или `--smoke` у
   собранного FinSpectr.exe). Дожидается отрисованного интерфейса, пишет паспорт
   страницы в FINSPECTR_SMOKE_LOG (по умолчанию — во временную папку) и выходит
   с кодом 0 или 1. Нужна там, где у GUI-процесса нет stdout.
   ========================================================================== */
'use strict';

const { app } = require('electron');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

module.exports = function smoke(win) {
  const out = process.env.FINSPECTR_SMOKE_LOG || join(app.getPath('temp'), 'finspectr-smoke.json');

  const finish = (result, ok) => {
    try {
      writeFileSync(out, JSON.stringify(Object.assign({
        ok,
        electron: process.versions.electron,
        chrome: process.versions.chrome
      }, result), null, 2));
    } catch (e) {
      console.error('не удалось записать отчёт проверки: ' + e.message);
    }
    console.log((ok ? 'SMOKE OK ' : 'SMOKE FAIL ') + out);
    app.exit(ok ? 0 : 1);
  };

  win.webContents.once('did-fail-load', (_event, code, desc) => finish({ error: code + ' ' + desc }, false));
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise(resolve => setTimeout(resolve, 300)); // интерфейс строится после DOMContentLoaded
      const info = await win.webContents.executeJavaScript(`({
        title: document.title,
        brand: (document.querySelector('.brand-name') || {}).textContent || '',
        tabs: document.querySelectorAll('#navTabs button').length,
        companies: document.querySelectorAll('.co-card').length
      })`);
      finish(info, Boolean(info.brand) && info.tabs >= 5);
    } catch (e) {
      finish({ error: e && e.message ? e.message : String(e) }, false);
    }
  });
};
