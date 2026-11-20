import puppeteer from 'puppeteer';
import { mkdirSync, existsSync, statSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PAGE_URL = process.env.QA_URL || 'http://127.0.0.1:8080/index.html';
// fileURLToPath, а не .pathname: на Windows pathname даёт «/D:/…» и mkdir валится в D:\D:\…
const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url));
const DL = fileURLToPath(new URL('./downloads/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
rmSync(DL, { recursive: true, force: true });
mkdirSync(DL, { recursive: true });

const errors = [], warnings = [];
const results = [];
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log(`${cond ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning') warnings.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('requestfailed', r => errors.push('REQFAIL: ' + r.url() + ' ' + r.failure()?.errorText));

const client = await page.createCDPSession();
await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });

await page.goto(PAGE_URL, { waitUntil: 'networkidle0' });
await sleep(900);

/* ---------------------------------------------------------------- 1. старт */
ok('Стартовый экран отрисован', await page.$eval('#work', el => el.innerText.length > 500));
ok('8 демо-компаний в сайдбаре', (await page.$$('.co-card')).length === 8, String((await page.$$('.co-card')).length));
ok('KPI-карточки на месте', (await page.$$('.kpi')).length === 8);
ok('Графики SVG отрисованы', (await page.$$('#work svg.chart')).length >= 4, String((await page.$$('#work svg.chart')).length));
ok('Панель параметров видима', await page.$eval('#params', el => el.getBoundingClientRect().width > 200));
const ctrlCount = await page.$$eval('#params input[type=range], #params select, #params .switch, #params .seg button, #params .stepper button', els => els.length);
ok('≥7 живых органов управления в панели', ctrlCount >= 7, ctrlCount + ' контролов');
await page.screenshot({ path: SHOTS + '01-dashboard.png' });

/* ------------------------------------------------------- 2. переключение видов */
for (const [id, marker] of [['statements', 'БАЛАНС'], ['ratios', 'Коэффициент'], ['risk', 'Альтман'], ['report', 'Резюме'], ['dashboard', 'Выручка']]) {
  await page.click(`.nav-tab[data-view="${id}"]`);
  await sleep(450);
  const txt = await page.$eval('#work', el => el.innerText);
  ok(`Раздел «${id}» открывается`, txt.includes(marker), txt.length + ' симв.');
  await page.screenshot({ path: SHOTS + `02-${id}.png` });
}

/* --------------------------------------------------------- 3. поиск и фильтры */
await page.type('#sideSearch', 'Софтверк');
await sleep(350);
ok('Поиск по названию фильтрует список', (await page.$$('.co-card')).length === 1);
await page.$eval('#sideSearch', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(250);
await page.click('.chip[data-filter="risk"]');
await sleep(400);
const riskCount = (await page.$$('.co-card')).length;
ok('Фильтр «Зона риска» работает', riskCount > 0 && riskCount < 8, riskCount + ' компаний');
await page.click('.chip[data-filter="all"]');
await sleep(300);
await page.select('#sideSort', 'revenue');
await sleep(400);
const firstByRevenue = await page.$eval('.co-card .co-name', el => el.textContent.trim());
ok('Сортировка по выручке меняет порядок', firstByRevenue.includes('Астра'), firstByRevenue);
await page.select('#sideSort', 'rating');
await sleep(300);

/* ------------------------------------------------------- 4. выбор компании */
await page.click('.co-card:nth-child(3)');
await sleep(500);
const heroName = await page.$eval('.hero h1', el => el.textContent);
ok('Выбор компании обновляет обзор', heroName.length > 2, heroName);

/* ---------------------------------------------------------- 5. карточка/drawer */
await page.click('.hero-actions [data-act="drawer"]');
await sleep(500);
ok('Drawer открывается', await page.$eval('#drawer', el => el.classList.contains('show')));
await page.$eval('#dNote', el => { el.value = 'QA: заметка аналитика'; });
await page.click('[data-act="drawer-save"]');
await sleep(500);
ok('Drawer закрывается после сохранения', !(await page.$eval('#drawer', el => el.classList.contains('show'))));
await page.screenshot({ path: SHOTS + '03-after-drawer.png' });

/* ------------------------------------------------------- 6. отчётность и ввод */
await page.click('.nav-tab[data-view="statements"]');
await sleep(500);
const beforeTotal = await page.$eval('[data-total="1600_0"]', el => el.textContent);
const cell = await page.$('input.cell[data-code="1250"][data-yi="0"]');
await cell.click({ clickCount: 3 });
await cell.type('999999');
await sleep(300);
const afterTotal = await page.$eval('[data-total="1600_0"]', el => el.textContent);
ok('Правка ячейки пересчитывает итоги вживую', beforeTotal !== afterTotal, `${beforeTotal} → ${afterTotal}`);
const bannerBad = await page.$eval('#balanceBanner', el => el.className.includes('bad'));
ok('Дисбаланс подсвечивается', bannerBad);
await page.click('#balanceBanner [data-act="autobalance"]');
await sleep(500);
ok('Автобаланс выравнивает актив и пассив', await page.$eval('#balanceBanner', el => el.className.includes('ok')));
await page.screenshot({ path: SHOTS + '04-statements.png' });

await page.click('[data-act="add-year"]');
await sleep(500);
const yearCols = await page.$$eval('.tbl-wrap thead th', ths => ths.length);
ok('Добавление года работает', yearCols >= 6, yearCols + ' колонок');
await page.click('[data-act="del-year"]');
await sleep(400);
await page.keyboard.down('Control'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Control');
await sleep(500);
ok('Ctrl+Z отменяет удаление года', (await page.$$eval('.tbl-wrap thead th', t => t.length)) === yearCols);

/* --------------------------------------------------------- 7. коэффициенты */
await page.click('.nav-tab[data-view="ratios"]');
await sleep(500);
const allRows = await page.$$eval('table.data tbody tr', r => r.length);
ok('Таблица коэффициентов заполнена', allRows > 50, allRows + ' строк');
await page.click('.chip[data-act="rgroup"][data-g="liq"]');
await sleep(400);
const liqRows = await page.$$eval('table.data tbody tr', r => r.length);
ok('Фильтр по группе работает', liqRows > 5 && liqRows < allRows, liqRows + ' строк');
await page.click('.chip[data-act="rstatus"][data-s="bad"]');
await sleep(350);
await page.click('.chip[data-act="rstatus"][data-s="all"]');
await sleep(250);
await page.click('.chip[data-act="rgroup"][data-g="all"]');
await sleep(350);
await page.click('table.data tbody tr');
await sleep(450);
ok('Строка раскрывает методику и график', (await page.$$('table.data tbody tr td[colspan]')).length === 1);
await page.screenshot({ path: SHOTS + '05-ratio-open.png' });
await page.click('[data-act="rmode"][data-m="heat"]');
await sleep(450);
ok('Тепловая карта строится', (await page.$$('.heat-cell')).length > 40, (await page.$$('.heat-cell')).length + ' ячеек');
await page.screenshot({ path: SHOTS + '06-heatmap.png' });
await page.click('[data-act="rmode"][data-m="table"]');
await sleep(350);
await page.type('#ratioSearch', 'ликвид');
await sleep(450);
const searchRows = await page.$$eval('table.data tbody tr', r => r.length);
ok('Поиск по коэффициентам работает', searchRows > 0 && searchRows < 30, searchRows + ' строк');
ok('Фокус сохраняется при поиске', await page.evaluate(() => document.activeElement.id === 'ratioSearch'));
await page.$eval('#ratioSearch', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(350);

/* ------------------------------------------------------------- 8. риск-модели */
await page.click('.nav-tab[data-view="risk"]');
await sleep(500);
ok('10 риск-моделей отрисованы', (await page.$$('.mcard')).length >= 10, (await page.$$('.mcard')).length + ' карточек');
await page.click('.chip[data-act="risk-sel"]');
await sleep(400);
ok('Переключение модели на графике работает', await page.$eval('#work', el => el.querySelectorAll('svg.chart').length > 0));
await page.screenshot({ path: SHOTS + '07-risk.png' });

/* ---------------------------------------------------------- 9. параметры live */
await page.click('.nav-tab[data-view="dashboard"]');
await sleep(450);
const scoreBefore = await page.$eval('.gauge-score', el => el.textContent);
await page.$eval('#p_sc_sales', el => { el.value = '65'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(600);
const scoreAfter = await page.$eval('.gauge-score', el => el.textContent);
ok('Сценарий «выручка 65 %» меняет рейтинг', scoreBefore !== scoreAfter, `${scoreBefore} → ${scoreAfter}`);
ok('Сценарная плашка видна', await page.$eval('.eyebrow', el => el.textContent.includes('СЦЕНАРИЙ')));
await page.screenshot({ path: SHOTS + '08-scenario.png' });
await page.$eval('#p_wacc', el => { el.value = '32'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(500);
await page.$eval('[data-param="w_prof"]', el => { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(500);
ok('Слайдеры WACC и весов не роняют приложение', errors.length === 0, errors.slice(0, 2).join(' | '));
await page.click('[data-act="randomize"]');
await sleep(600);
await page.click('[data-act="reset-params"]');
await sleep(600);
ok('Сброс параметров возвращает базовый рейтинг', (await page.$eval('.gauge-score', el => el.textContent)) === scoreBefore, await page.$eval('.gauge-score', el => el.textContent));

/* --------------------------------------------------------- 10. единицы и тема */
await page.click('[data-act="units"][data-u="million"]');
await sleep(500);
ok('Переключение на млн ₽ работает', await page.$eval('.kpi-u', el => el.textContent.includes('млн')));
await page.click('[data-act="units"][data-u="thousand"]');
await sleep(400);
await page.click('#themeBtn');
await sleep(700);
ok('Светлая тема применяется', await page.evaluate(() => document.documentElement.dataset.theme === 'light'));
await page.screenshot({ path: SHOTS + '09-light.png' });
await page.click('.nav-tab[data-view="report"]');
await sleep(700);
await page.screenshot({ path: SHOTS + '10-report-light.png', fullPage: false });
await page.click('#themeBtn');
await sleep(600);

/* ------------------------------------------------------------- 11. отчёт/экспорт */
const tables = await page.$$eval('#paper table', t => t.length);
ok('Отчёт содержит таблицы', tables >= 8, tables + ' таблиц');
ok('Отчёт содержит графики', (await page.$$('#paper svg.chart')).length >= 3);
await page.click('[data-act="report-opt"][data-o="appendix"]');
await sleep(600);
const tablesNoApp = await page.$$eval('#paper table', t => t.length);
ok('Тумблер приложения меняет отчёт', tablesNoApp === tables - 1, `${tables} → ${tablesNoApp}`);
await page.click('[data-act="report-opt"][data-o="appendix"]');
await sleep(600);

await page.click('.toolbar [data-act="export-docx"]');
await sleep(4000);
const docx = readdirSync(DL).filter(f => f.endsWith('.docx'));
ok('DOCX скачивается', docx.length === 1 && statSync(DL + docx[0]).size > 8000, docx[0] ? `${docx[0]} · ${statSync(DL + docx[0]).size} байт` : 'нет файла');
await page.click('.toolbar [data-act="export-csv"]');
await sleep(1200);
ok('CSV коэффициентов скачивается', readdirSync(DL).some(f => f.endsWith('.csv')));
await page.click('.toolbar [data-act="export-json"]');
await sleep(1200);
ok('JSON проекта скачивается', readdirSync(DL).some(f => f.endsWith('.json')));

/* --------------------------------------------------------- 12. новая компания */
await page.click('.nav [data-act="new-co"]');
await sleep(500);
await page.type('#nName', 'QA Тестовая компания');
await page.type('#nInn', '7701234567');
await page.select('#nTemplate', 'demo');
await page.click('[data-act="create-co"]');
await sleep(800);
ok('Новая компания создаётся и открывается', await page.$eval('#work', el => el.innerText.includes('БАЛАНС')));
ok('Компания появилась в списке', await page.$eval('#coList', el => el.innerText.includes('QA Тестовая')));
await page.screenshot({ path: SHOTS + '11-new-company.png' });

/* --------------------------------------------------- 13. массовые операции/undo */
await page.click('.co-card:nth-child(2) .co-check');
await page.click('.co-card:nth-child(3) .co-check');
await sleep(400);
ok('Массовый выбор показывает панель', (await page.$$('.bulk-bar')).length === 1);
await page.click('[data-act="bulk-del"]');
await sleep(600);
const afterBulk = (await page.$$('.co-card')).length;
ok('Массовое удаление работает', afterBulk === 7, afterBulk + ' карточек');
await page.click('.toast .t-act');
await sleep(700);
ok('Undo из тоста возвращает компании', (await page.$$('.co-card')).length === 9);

/* ------------------------------------------------------------- 14. командная палитра */
await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control');
await sleep(450);
ok('Ctrl+K открывает палитру', await page.$eval('#cmdk', el => el.classList.contains('show')));
await page.type('#cmdkInput', 'Альтман');
await sleep(400);
await page.screenshot({ path: SHOTS + '12-cmdk.png' });
await page.keyboard.press('Enter');
await sleep(600);
ok('Палитра выполняет команду', await page.$eval('#cmdk', el => !el.classList.contains('show')));

/* ------------------------------------------------------------- 15. персистентность */
await page.reload({ waitUntil: 'networkidle0' });
await sleep(900);
ok('Состояние сохраняется после перезагрузки', await page.$eval('#coList', el => el.innerText.includes('QA Тестовая')));

/* ------------------------------------------------------------- 16. подсказки графиков */
await page.click('.nav-tab[data-view="dashboard"]');
await sleep(600);
const bar = await page.$('#work rect.bar');
if (bar) { await bar.hover(); await sleep(350); }
ok('Тултип на графике показывается', await page.$eval('#tooltip', el => el.classList.contains('show')));
await page.screenshot({ path: SHOTS + '13-tooltip.png' });

/* ------------------------------------------------------------- 17. мобильная версия */
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await sleep(700);
await page.screenshot({ path: SHOTS + '14-mobile-dashboard.png' });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
ok('Нет горизонтального переполнения на 390px', overflow <= 1, overflow + 'px');
await page.click('[data-act="toggle-sidebar"]');
await sleep(500);
ok('Мобильный сайдбар открывается', await page.$eval('#sidebar', el => el.classList.contains('show')));
await page.screenshot({ path: SHOTS + '15-mobile-sidebar.png' });
await page.click('[data-act="toggle-sidebar"]');
await sleep(400);
await page.click('[data-act="toggle-params"]');
await sleep(500);
ok('Мобильная панель параметров открывается', await page.$eval('#params', el => el.classList.contains('show')));
await page.screenshot({ path: SHOTS + '16-mobile-params.png' });
await page.click('[data-act="toggle-params"]');
await sleep(400);
await page.click('#mobileTabs .nav-tab[data-view="ratios"]');
await sleep(600);
await page.screenshot({ path: SHOTS + '17-mobile-ratios.png' });
const mOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
ok('Коэффициенты на мобильном без переполнения страницы', mOverflow <= 1, mOverflow + 'px');

/* ------------------------------------------------------------- 18. планшет */
await page.setViewport({ width: 1024, height: 800 });
await sleep(600);
await page.click('.nav-tab[data-view="dashboard"]');
await sleep(600);
await page.screenshot({ path: SHOTS + '18-tablet.png' });
ok('Планшетная раскладка без переполнения', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);

/* ------------------------------------- 19. математика ядра, а не только рендер */
// Раньше QA проверял только рендер и консоль — инверсия зон Ольсона/Фёдоровой прошла мимо.
const math = await page.evaluate(() => {
  const E = window.FinEngine;
  if (!E) return null;
  const p = E.defaultParams();
  const mk = (data, extra) => ({ id: 'qa', name: 'QA', industry: 'manufact', years: [{ year: 2025, data, extra }] });
  const healthy = E.analyze(mk({
    '1150': 800, '1210': 400, '1230': 300, '1250': 500,
    '1310': 100, '1370': 1500, '1410': 100, '1510': 50, '1520': 250,
    '2110': 5000, '2120': 3000, '2210': 300, '2220': 300, '2330': 20, '2410': 276
  }, { amort: 100 }), p);
  const distressed = E.analyze(mk({
    '1150': 500, '1210': 300, '1230': 150, '1250': 50,
    '1310': 100, '1370': 0, '1410': 400, '1510': 200, '1520': 300,
    '2110': 2000, '2120': 1800, '2210': 100, '2220': 100, '2330': 80, '2410': 0
  }, { amort: 50 }), p);
  const altman = healthy.models.find(m => m.id === 'altman5');
  const pct = Object.assign({}, p, { fedorovaScale: 'percent' });
  const pctH = E.analyze(mk({
    '1150': 800, '1210': 400, '1230': 300, '1250': 500,
    '1310': 100, '1370': 1500, '1410': 100, '1510': 50, '1520': 250,
    '2110': 5000, '2120': 3000, '2210': 300, '2220': 300, '2330': 20, '2410': 276
  }, { amort: 100 }), pct).models.find(m => m.id === 'fedorova');
  const pctB = E.analyze(mk({
    '1150': 500, '1210': 300, '1230': 150, '1250': 50,
    '1310': 100, '1370': 0, '1410': 400, '1510': 200, '1520': 300,
    '2110': 2000, '2120': 1800, '2210': 100, '2220': 100, '2330': 80, '2410': 0
  }, { amort: 50 }), pct).models.find(m => m.id === 'fedorova');
  return {
    fedorovaPct: [pctH.zone, pctB.zone],
    count: healthy.models.length,
    zones: healthy.models.map((m, i) => ({ id: m.id, h: m.zone, b: distressed.models[i].zone, hl: m.label, bl: distressed.models[i].label })),
    ctl: healthy.byId.ctl.value, ca: healthy.last.CA, cl: healthy.last.CL,
    ratingH: healthy.ratingScore, ratingB: distressed.ratingScore,
    altmanValue: altman.value, altmanTerms: altman.terms.reduce((s, t) => s + t.c, 0)
  };
});
ok('Движок доступен в странице', !!math);
if (math) {
  ok('10 моделей банкротства посчитаны', math.count === 10, String(math.count));
  const inverted = math.zones.filter(z => z.h < z.b);
  ok('Зоны моделей не инвертированы: здоровая не хуже предбанкротной', inverted.length === 0,
    inverted.map(z => `${z.id}: ${z.h} vs ${z.b}`).join('; '));
  ok('Здоровая компания: все модели в зоне низкого риска', math.zones.every(z => z.h === 2),
    math.zones.filter(z => z.h !== 2).map(z => `${z.id}=${z.h}`).join(', '));
  const ohlson = math.zones.find(z => z.id === 'ohlson');
  ok('Ольсон: зона совпадает со смыслом вероятности', ohlson.h === 2 && ohlson.b === 0, `${ohlson.h}/${ohlson.b}`);
  ok('Фёдорова (×100): здоровая — низкий риск, предбанкротная — высокий',
    math.fedorovaPct[0] === 2 && math.fedorovaPct[1] === 0, math.fedorovaPct.join('/'));
  const fed = math.zones.find(z => z.id === 'fedorova');
  ok('Фёдорова (доли): классическая запись не инвертирована', fed.h >= fed.b, `${fed.h}/${fed.b}`);
  ok('Ктл = ОА / КО', Math.abs(math.ctl - math.ca / math.cl) < 1e-9,
    `${math.ctl.toFixed(4)} vs ${(math.ca / math.cl).toFixed(4)}`);
  ok('Рейтинг здоровой выше предбанкротной', math.ratingH > math.ratingB, `${math.ratingH} > ${math.ratingB}`);
  ok('Альтман Z′: сумма слагаемых = значению', Math.abs(math.altmanValue - math.altmanTerms) < 1e-9,
    math.altmanValue.toFixed(4));
}

/* ------------------------------------------- 20. чтение .xlsx прямо в браузере */
const xl = await page.evaluate(async () => {
  const L = window.FinLib;
  if (!L || typeof L.parseXlsx !== 'function' || typeof L.zipStore !== 'function') return null;
  const sheet = '<worksheet><sheetData>' +
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Код</t></is></c><c r="C1"><v>2024</v></c><c r="D1"><v>2025</v></c></row>' +
    '<row r="2"><c r="A2" t="inlineStr"><is><t>1150</t></is></c><c r="C2"><v>4321</v></c><c r="D2"><v>4567</v></c></row>' +
    '</sheetData></worksheet>';
  const zip = L.zipStore([{ name: 'xl/worksheets/sheet1.xml', data: sheet }]);
  return await L.parseXlsx(zip);
});
ok('Ридер .xlsx доступен в странице', !!xl);
if (xl) {
  ok('.xlsx: заголовок с годами прочитан', xl[0][2] === '2024' && xl[0][3] === '2025', JSON.stringify(xl[0]));
  ok('.xlsx: строки отчётности и значения на месте', xl[1][0] === '1150' && xl[1][2] === '4321', JSON.stringify(xl[1]));
  const xlsxBtn = await page.evaluate(async () => {
    const nav = document.querySelector('[data-act="view"][data-view="statements"]');
    if (nav) nav.click();
    await new Promise(r => setTimeout(r, 400));
    return !!document.querySelector('[data-act="import-xlsx"]');
  });
  ok('.xlsx: кнопка импорта есть в разделе отчётности', xlsxBtn);
}

/* ---------------------------------------- 21. разбор форм отчётности ФНС */
const rep = await page.evaluate(() => {
  const L = window.FinLib;
  if (!L || typeof L.parseReport !== 'function') return null;
  return L.parseReport([
    {
      name: 'Сведения об организации',
      rows: [['', 'Полное наименование юридического лица', '', 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "КЛЕРК. РУ"'], ['', 'ИНН', '', '2312097520']]
    },
    {
      name: 'Бухгалтерский баланс',
      rows: [
        ['', '', 'Наименование показателя', 'Код', 'На 31 декабря 2025 г.', 'На 31 декабря 2024 г.'],
        ['', '', 'Основные средства', '1150', '1 200', '-'],
        ['', '', 'Финансовые вложения', '1170', '21 867', '18 110']
      ]
    },
    {
      name: 'Отчет о финансовых результатах',
      rows: [
        ['', 'Наименование показателя', 'Код', 'За 2025 г.', 'За 2024 г.'],
        ['', 'Выручка', '2110', '(1 500)', '9 500']
      ]
    }
  ]);
});
ok('Формы ФНС: парсер доступен в странице', !!rep);
if (rep) {
  ok('Формы ФНС: годы из шапок форм', rep.years.join(',') === '2024,2025', JSON.stringify(rep.years));
  ok('Формы ФНС: коды строк и числа с пробелами', rep.codes['1170'][2025] === 21867 && rep.codes['1170'][2024] === 18110);
  ok('Формы ФНС: прочерк не превращается в ноль', rep.codes['1150'][2025] === 1200 && rep.codes['1150'][2024] === undefined);
  ok('Формы ФНС: скобки — отрицательное значение', rep.codes['2110'][2025] === -1500);
  ok('Формы ФНС: ИНН и наименование из шапки', rep.meta.inn === '2312097520' && /КЛЕРК/.test(rep.meta.name), rep.meta.inn);
}

/* ------------------------------- 22. вкладка «Отчётность»: список форм */
const stmtList = await page.evaluate(async () => {
  const nav = document.querySelector('[data-act="view"][data-view="statements"]');
  if (nav) nav.click();
  await new Promise(r => setTimeout(r, 400));
  return Array.from(document.querySelectorAll('.stmt-nav .stmt-item')).map(i => i.querySelector('.sn').textContent.trim());
});
const STMT_WANT = [
  'Форма №1 — Баланс',
  'Форма №2 — Отчёт о финансовых результатах',
  'Форма №3 — Отчёт об изменениях капитала',
  'Форма №4 — Отчёт о движении денежных средств',
  'Форма №5 — Пояснения к балансу',
  'Дополнительные данные к блоку',
  'Проверка взаимоувязки форм',
  'Абсолютные показатели финансового анализа'
];
ok('Отчётность: в списке 8 форм, как в референсе', STMT_WANT.every(t => stmtList.indexOf(t) >= 0), stmtList.length + ': ' + stmtList.join(' | '));

const stmtOpen = [];
for (let i = 0; i < 8; i++) {
  stmtOpen.push(await page.evaluate(async (n) => {
    const items = document.querySelectorAll('.stmt-nav .stmt-item');
    if (items[n]) items[n].click();
    await new Promise(r => setTimeout(r, 220));
    const h2 = document.querySelector('.stmt-body .sect-title h2');
    return {
      id: items[n] ? items[n].dataset.s : '',
      title: h2 ? h2.textContent.trim() : '',
      rows: document.querySelectorAll('.stmt-body table.data tbody tr').length
    };
  }, i));
}
ok('Отчётность: каждая форма открывается своей таблицей', stmtOpen.every(o => o.title && o.rows > 1), stmtOpen.map(o => o.id + ':' + o.rows).join(' '));

const stmtDetail = await page.evaluate(async () => {
  const click = async (s) => {
    const b = document.querySelector('.stmt-nav .stmt-item[data-s="' + s + '"]');
    if (b) b.click();
    await new Promise(r => setTimeout(r, 220));
  };
  await click('p7');
  const checks = document.querySelectorAll('.stmt-body table.data tbody tr').length;
  const marks = (document.querySelector('.stmt-body table.data tbody').innerText.match(/✓|Δ/g) || []).length;
  await click('p1');
  const inputs = document.querySelectorAll('.stmt-body input.cell').length;
  return { checks, marks, inputs };
});
ok('Отчётность: взаимоувязка форм показывает контрольные соотношения', stmtDetail.checks >= 4 && stmtDetail.marks > 0, JSON.stringify(stmtDetail));
ok('Отчётность: баланс остался редактируемым на форме №1', stmtDetail.inputs >= 20, stmtDetail.inputs + ' полей');

/* --------------------------------------------- 23. локальный ассистент */
await page.evaluate(() => {
  const nav = document.querySelector('.nav-tab[data-view="assistant"]');
  if (nav) nav.click();
});
await sleep(400);
const asStart = await page.evaluate(() => ({
  input: !!document.querySelector('#asInput'),
  setup: !!document.querySelector('#asUrl'),
  status: (document.querySelector('.as-status') || {}).textContent || ''
}));
ok('Ассистент: раздел открывается с полем запроса', asStart.input);
const asA11y = await page.evaluate(() => {
  const c = document.querySelector('#asChat');
  return c ? { live: c.getAttribute('aria-live'), role: c.getAttribute('role') } : null;
});
ok('Ассистент: лента ответов озвучивается скринридером (aria-live)', asA11y && asA11y.live === 'polite' && asA11y.role === 'log',
  asA11y ? asA11y.role + '/' + asA11y.live : 'нет #asChat');
ok('Ассистент: до подключения видна настройка сервера', asStart.setup && asStart.status.indexOf('не подключена') >= 0, asStart.status.trim());

// Локальный сервер модели подменяем заглушкой: QA не требует запущенного Ollama.
await page.evaluate(() => {
  window.fetch = function (url) {
    const u = String(url);
    if (u.indexOf('/api/tags') >= 0) {
      return Promise.resolve(new Response(JSON.stringify({ models: [{ name: 'qa-model:latest' }, { name: 'qa-small:1b' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    if (u.indexOf('/api/chat') >= 0) {
      const body = '{"message":{"content":"Привет"},"done":false}\n' +
        '{"message":{"content":", мир"},"done":false}\n' +
        '{"message":{"content":"!"},"done":true}\n';
      return Promise.resolve(new Response(body, { status: 200 }));
    }
    return Promise.reject(new TypeError('Failed to fetch'));
  };
});
await page.click('[data-act="as-connect"]');
await sleep(500);
const asStatus = await page.$eval('.as-status', el => el.textContent);
ok('Ассистент: статус показывает выбранную модель', asStatus.indexOf('qa-model:latest') >= 0, asStatus.trim());
// Настройки после успешного подключения скрыты — открываем, чтобы проверить список моделей.
await page.evaluate(() => { const b = document.querySelector('.as-head [data-act="as-setup"]'); if (b) b.click(); });
await sleep(250);
const asModels = await page.evaluate(() => Array.from(document.querySelectorAll('#asModel option')).map(o => o.value));
ok('Ассистент: список моделей получен от локального сервера', asModels.join(',') === 'qa-model:latest,qa-small:1b', asModels.join(','));

await page.type('#asInput', 'Что с выручкой?');
await page.click('[data-act="as-send"]');
await sleep(800);
const asChat = await page.$eval('#asChat', el => el.innerText);
ok('Ассистент: ответ модели приходит потоком в чат', asChat.indexOf('Привет, мир!') >= 0, JSON.stringify(asChat.slice(-60)));
ok('Ассистент: вопрос пользователя остаётся в переписке', asChat.indexOf('Что с выручкой?') >= 0);

// Сервер выключен: пользователь видит причину, а не пустой экран.
await page.evaluate(() => {
  window.fetch = function () { return Promise.reject(new TypeError('Failed to fetch')); };
});
await page.click('[data-act="as-connect"]');
await sleep(500);
const asErr = await page.$eval('.as-status', el => el.textContent);
ok('Ассистент: без сервера — статус «нет связи»', asErr.indexOf('Нет связи') >= 0, asErr.trim());
const asNote = await page.$eval('.as-note', el => el.textContent).catch(() => '');
ok('Ассистент: подсказка про запуск сервера и OLLAMA_ORIGINS', /OLLAMA_ORIGINS/.test(asNote), asNote.slice(0, 48));
await page.screenshot({ path: SHOTS + '03-assistant.png' });

/* ---------------------------------------- 24. шапка на средних экранах */
const navFits = [];
for (const w of [1280, 1024, 960, 768]) {
  await page.setViewport({ width: w, height: 900 });
  await sleep(250);
  navFits.push(await page.evaluate(() => {
    const nav = document.querySelector('.nav');
    const tabs = document.querySelector('#navTabs');
    const doc = document.documentElement;
    const kids = Array.from(nav.children).filter(e => e.getBoundingClientRect().width > 0);
    const rightmost = Math.max.apply(null, kids.map(e => e.getBoundingClientRect().right));
    return {
      doc: doc.scrollWidth - doc.clientWidth,
      nav: nav.scrollWidth - nav.clientWidth,
      tabs: tabs.clientWidth ? tabs.scrollWidth - tabs.clientWidth : 0,
      spill: Math.round(rightmost - nav.getBoundingClientRect().right)
    };
  }));
}
ok('Шапка не переполняется на 1280/1024/960/768 px', navFits.every(m => m.doc <= 0 && m.nav <= 0 && m.spill <= 0),
  navFits.map(m => m.doc + '/' + m.nav + '/' + m.spill).join(' · '));
ok('Вкладки шапки не обрезаны на 1280/1024/960 px', navFits.slice(0, 3).every(m => m.tabs <= 1),
  navFits.map(m => m.tabs + 'px').join(' '));
// 901–1100 px: поиск в шапке остаётся, импорт .xlsx лежит в разделе «Отчётность».
await page.setViewport({ width: 1024, height: 900 });
await sleep(250);
const band = await page.evaluate(async () => {
  const nav = document.querySelector('[data-act="view"][data-view="statements"]');
  if (nav) nav.click();
  await new Promise(r => setTimeout(r, 350));
  const box = s => {
    const el = document.querySelector(s);
    return !!(el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
  };
  return {
    search: box('.nav-search'),
    sectImport: box('.toolbar [data-act="import-xlsx"]')
  };
});
ok('Шапка 901–1100 px: поиск на месте, импорт .xlsx — в разделе «Отчётность»',
  band.search && band.sectImport,
  JSON.stringify(band));
await page.setViewport({ width: 1280, height: 900 });
await sleep(250);
const excelWide = await page.evaluate(() => {
  const el = document.querySelector('.toolbar [data-act="import-xlsx"]');
  const r = el && el.getBoundingClientRect();
  return { visible: !!r && r.width > 0 && r.height > 0, text: el ? el.textContent.trim() : '' };
});
ok('Отчётность 1280 px: кнопка «Импорт Excel» видна и подписана',
  excelWide.visible && /Excel/.test(excelWide.text), JSON.stringify(excelWide));
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(250);

/* -------------------------------- 25. живой импорт .xlsx из testdata/ кнопкой */
const xlsxPath = name => fileURLToPath(new URL('./testdata/' + name, import.meta.url));
const xlsxMissing = ['import-template.xlsx', 'import-fns.xlsx'].filter(f => !existsSync(xlsxPath(f)));
ok('testdata: обе тестовые книги .xlsx на месте', !xlsxMissing.length, xlsxMissing.join(', ') || 'шаблон и формы ФНС');

// Значения читаем из настоящих полей ввода и итоговых ячеек формы — как их видит бухгалтер.
const readStmtForm = () => page.evaluate(() => {
  const table = document.querySelector('.stmt-body table.data');
  if (!table) return null;
  const years = Array.from(table.querySelectorAll('thead th')).slice(1).map(t => t.textContent.trim().replace(/\s*●$/, ''));
  const cells = {}, totals = {};
  table.querySelectorAll('tbody input.cell[data-code]').forEach(inp => {
    (cells[inp.dataset.code] = cells[inp.dataset.code] || {})[years[+inp.dataset.yi]] = inp.value;
  });
  table.querySelectorAll('tbody td[data-total]').forEach(td => {
    const at = td.dataset.total.lastIndexOf('_');
    const code = td.dataset.total.slice(0, at);
    (totals[code] = totals[code] || {})[years[+td.dataset.total.slice(at + 1)]] = td.textContent.replace(/\s/g, '');
  });
  const banner = document.querySelector('#balanceBanner');
  return { years, cells, totals, banner: banner ? banner.innerText.replace(/\s+/g, ' ') : '' };
});
const openStmtForm = async s => {
  await page.evaluate(async s => {
    const b = document.querySelector('.stmt-nav .stmt-item[data-s="' + s + '"]');
    if (b) b.click();
    await new Promise(r => setTimeout(r, 250));
  }, s);
};
// Загрузка через ту же кнопку, что нажимает пользователь: диалог выбора файла → файл из testdata/.
const importExcel = async file => {
  const chooser = page.waitForFileChooser({ timeout: 5000 });
  await page.click('.toolbar [data-act="import-xlsx"]');
  await (await chooser).accept([file]);
  await sleep(900);
  return page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
};
await page.evaluate(async () => {
  const nav = document.querySelector('[data-act="view"][data-view="statements"]');
  if (nav) nav.click();
  const all = document.querySelector('.chip[data-filter="all"]');
  if (all) all.click();
  const s = document.querySelector('#sideSearch');
  if (s) { s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 400));
});

if (!xlsxMissing.length) {
  // Шаблон «Код | Показатель | годы»: дописывает 2026 и 2027 в текущую компанию.
  await openStmtForm('p1');
  const tplBefore = await readStmtForm();
  const tplToast = await importExcel(xlsxPath('import-template.xlsx'));
  await openStmtForm('p1');
  const tplP1 = await readStmtForm();
  const keepOld = tplBefore.years.every(y => Object.keys(tplBefore.cells).every(code => tplBefore.cells[code][y] === tplP1.cells[code][y]));
  ok('Импорт шаблона через кнопку сообщает число значений', /импортировано значений: \d+/.test(tplToast), tplToast.slice(-70));
  ok('Импорт шаблона: в форме №1 появились годы 2026 и 2027',
    tplP1.years.includes('2026') && tplP1.years.includes('2027'), tplP1.years.join(', '));
  ok('Импорт шаблона: строки легли в форму №1',
    tplP1.cells['1110']['2026'] === '100' && tplP1.cells['1150']['2027'] === '2500' && tplP1.cells['1370']['2026'] === '2090',
    '1110=' + tplP1.cells['1110']['2026'] + ' · 1150=' + tplP1.cells['1150']['2027']);
  ok('Импорт шаблона: итоги формы №1 пересчитаны',
    tplP1.totals['1600']['2026'] === '3400' && tplP1.totals['1700']['2027'] === '4170',
    '1600=' + tplP1.totals['1600']['2026'] + ' · 1700=' + tplP1.totals['1700']['2027']);
  ok('Импорт шаблона: прежние годы не перезаписаны', tplBefore.years.length > 0 && keepOld, tplBefore.years.join(', '));
  await openStmtForm('p2');
  const tplP2 = await readStmtForm();
  ok('Импорт шаблона: значения попали в форму №2',
    tplP2.cells['2110']['2026'] === '5000' && tplP2.cells['2120']['2027'] === '4200' && tplP2.totals['2400']['2026'] === '870',
    '2110=' + tplP2.cells['2110']['2026'] + ' · 2400=' + tplP2.totals['2400']['2026']);

  // Формы ФНС: создают компанию по ИНН из шапки и заполняют формы №1 и №2.
  const coBefore = (await page.$$('.co-card')).length;
  const fnsToast = await importExcel(xlsxPath('import-fns.xlsx'));
  const coAfter = (await page.$$('.co-card')).length;
  const hasInn = await page.$$eval('.co-card', els => els.some(e => e.innerText.indexOf('9999000011') >= 0));
  await openStmtForm('p1');
  const fnsP1 = await readStmtForm();
  ok('Импорт ФНС через кнопку создаёт компанию',
    coAfter === coBefore + 1 && /Создана «/.test(fnsToast), coBefore + ' → ' + coAfter + ' · ' + fnsToast.slice(-60));
  ok('Импорт ФНС: компания с ИНН из шапки есть в портфеле', hasInn);
  ok('Импорт ФНС: форма №1 — годы и строки из файла',
    fnsP1.years.join(',') === '2026,2027' && fnsP1.cells['1150']['2026'] === '5000' && fnsP1.cells['1150']['2027'] === '6000',
    fnsP1.years.join(',') + ' · 1150=' + fnsP1.cells['1150']['2026']);
  ok('Импорт ФНС: валюта баланса сходится по импортированным годам',
    fnsP1.totals['1600']['2027'] === '9550' && fnsP1.totals['1700']['2027'] === '9550' && /2027: ✓/.test(fnsP1.banner),
    '1600=' + fnsP1.totals['1600']['2027'] + ' · 1700=' + fnsP1.totals['1700']['2027']);
  await openStmtForm('p2');
  const fnsP2 = await readStmtForm();
  ok('Импорт ФНС: форма №2 заполнена из листа ОФР',
    fnsP2.cells['2110']['2026'] === '7000' && fnsP2.cells['2120']['2027'] === '5600' && fnsP2.totals['2400']['2027'] === '1490',
    '2110=' + fnsP2.cells['2110']['2026'] + ' · 2400=' + fnsP2.totals['2400']['2027']);
}

/* ------------------------------------------------------------------ итог */
console.log('\n--- Ошибки консоли ---');
console.log(errors.length ? errors.slice(0, 12).join('\n') : 'нет');
const failed = results.filter(r => !r.pass);
console.log(`\nИТОГ: ${results.length - failed.length}/${results.length} проверок пройдено`);
if (failed.length) console.log('Провалены:\n' + failed.map(f => ' · ' + f.name + ' ' + f.extra).join('\n'));
await browser.close();
process.exit(failed.length || errors.length ? 1 : 0);
