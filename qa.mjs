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
// Прокручиваем баннер к центру: закреплённая шапка иначе перекрывает кнопку,
// и клик puppeteer попадает в шапку, а не в «Уравнять через стр. 1370».
await page.$eval('#balanceBanner', el => el.scrollIntoView({ block: 'center' }));
await sleep(250);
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

/* ---------------------------------------------- 8b. чувствительность */
await page.click('.nav-tab[data-view="management"]');
await sleep(1200);
ok('Карточка чувствительности на месте', (await page.$$('.sens-card')).length === 1);
const gridCells = await page.$$eval('.sens-card .sens-tbl', ts => ts.map(t => t.querySelectorAll('tbody td').length));
ok('Две сетки «цена × объём» по 25 ячеек', gridCells.length === 2 && gridCells.every(n => n === 25), gridCells.join(' / '));
ok('Tornado содержит плечи рычагов', (await page.$$('.sens-tor-row')).length === 6, (await page.$$('.sens-tor-row')).length + ' строк');
const beText = await page.$$eval('.sens-be-v', els => els.map(e => e.textContent));
ok('Точка безубыточности и ЗФП посчитаны', beText.length === 4 && beText.every(t => /[0-9]/.test(t)), beText.join(' | '));
await page.screenshot({ path: SHOTS + '07b-sensitivity.png' });

/* --------------------------------------------- 8c. золотые числа сценариев */
const num = t => Number(String(t).replace(/[\s\u00a0]/g, '').replace(/[−–]/g, '-').replace(',', '.').replace(/[^\d.-]/g, ''));
const mgRow = async label => page.evaluate(l => {
  const tr = [...document.querySelectorAll('.mg-grid-2 table.data tbody tr')].find(r => r.innerText.includes(l));
  return tr ? tr.children[2].innerText : '';
}, label);
await page.click('.co-open[data-id="c4"]');
await sleep(500);
/* Отчётный год — последний в ряду: через селектор панели параметров,
   потому что годовые чипы есть не во всех видах. */
const lastYear = await page.$eval('select[data-param="yearIdx"]', el => String(el.options.length - 1));
await page.select('select[data-param="yearIdx"]', lastYear);
await sleep(500);
await page.click('.nav-tab[data-view="management"]');
await sleep(1500);
const np0 = await mgRow('Чистая прибыль');
ok('Золото: факт по Софтверку — ЧП 177 869', num(np0) === 177869, np0);
const be0 = await page.$$eval('.sens-be-v', els => els.map(e => e.innerText));
ok('Золото: точка безубыточности 294 202 и ЗФП 55,6 %',
  num(be0[0]) === 294202 && Math.abs(num(be0[3]) - 55.6) < 0.05, be0.join(' | '));

const setLever = async (key, v) => {
  await page.$eval('#p_sc_' + key, (el, val) => { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await sleep(500);
};
await page.click('.nav-tab[data-view="dashboard"]');
await sleep(400);
await setLever('sales', '65');
await page.click('.nav-tab[data-view="management"]');
await sleep(1300);
const np65 = await mgRow('Чистая прибыль');
const rate65 = await mgRow('Интегральный рейтинг');
ok('Золото: выручка 65 % даёт ЧП −9 743', num(np65) === -9743, np65);
ok('Золото: рейтинг в стрессе — 48', num(rate65) === 48, rate65);

await page.click('.nav-tab[data-view="dashboard"]');
await sleep(400);
await setLever('sales', '100');
await setLever('price', '110');
await setLever('volume', '90');
await page.click('.nav-tab[data-view="management"]');
await sleep(1300);
const npPV = await mgRow('Чистая прибыль');
const roePV = await mgRow('ROE');
ok('Золото: цена 110 % и объём 90 % дают ЧП 181 651', num(npPV) === 181651, npPV);
ok('Золото: ROE в этом сценарии — 75,4 %', Math.abs(num(roePV) - 75.4) < 0.05, roePV);
await page.screenshot({ path: SHOTS + '07c-scenario-golden.png' });
await page.click('[data-act="mg-sc-reset"]');
await sleep(600);

/* ------------------------------------------- 8d. библиотека сценариев */
await page.$eval('#p_sc_sales', el => { el.value = '80'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(800);
await page.click('.nav-tab[data-view="management"]');
await sleep(1300);
const npStress = await mgRow('Чистая прибыль');
await page.type('#scenName', 'QA стресс выручки');
await page.click('[data-act="scen-save"]');
await sleep(600);
ok('Сценарий сохраняется в библиотеку', (await page.$$('.scen-item')).length === 1);
ok('Сценарий записан в localStorage', await page.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('finspectr.scenarios.v1')).scenarios.length === 1; } catch (e) { return false; }
}));
await page.$eval('#p_sc_sales', el => { el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(700);
await page.click('.nav-tab[data-view="management"]');
await sleep(1100);
await page.click('.scen-apply');
await sleep(1300);
const npApplied = await mgRow('Чистая прибыль');
ok('Применение сценария возвращает его ЧП', num(npApplied) === num(npStress), npStress + ' → ' + npApplied);
ok('Сравнение факт / сценарий / дельта: 10 строк', (await page.$$('.cmp-tbl tbody tr')).length === 10, (await page.$$('.cmp-tbl tbody tr')).length + ' строк');
ok('Водопад изменения ЧП построен', (await page.$$('.wf-col')).length >= 7, (await page.$$('.wf-col')).length + ' столбцов');
await page.screenshot({ path: SHOTS + '07d-scenario-compare.png' });
await page.click('[data-act="scen-export"]');
await sleep(1400);
const scenFile = readdirSync(DL).find(f => f.includes('scenarios') && f.endsWith('.json'));
ok('Экспорт сценариев в JSON', !!scenFile, scenFile || 'нет файла');
if (scenFile) {
  const scenChooser = page.waitForFileChooser({ timeout: 5000 });
  await page.click('[data-act="scen-import"]');
  await (await scenChooser).accept([DL + scenFile]);
  await sleep(900);
  const scenToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  ok('Импорт сценариев из JSON', /Импорт сценариев/.test(scenToast), scenToast.slice(0, 90));
}
await page.click('[data-act="mg-sc-reset"]');
await sleep(700);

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
  window.__tags = 0;
  window.fetch = function (url, opts) {
    const u = String(url);
    if (u.indexOf('/api/tags') >= 0) {
      window.__tags++;
      return Promise.resolve(new Response(JSON.stringify({ models: [{ name: 'qa-model:latest' }, { name: 'qa-small:1b' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    if (u.indexOf('/api/chat') >= 0) {
      // Запрос сохраняем: QA проверяет, что в системный промпт попали портфель и правила.
      let req = null;
      try { req = JSON.parse((opts && opts.body) || '{}'); } catch (e) { req = null; }
      window.__chatReq = req;
      const msgs = (req && req.messages) || [];
      const last = msgs.length ? String(msgs[msgs.length - 1].content || '') : '';
      // На вопрос о сравнении мок отвечает по существу: заглушка «Привет, мир!»
      // попала бы на скриншот рядом с баллами и диапазонами.
      const reply = last.indexOf('Сравни интегральные рейтинги') === 0
        ? 'Обе компании на полной базе, класс итоговый — баллы можно сравнивать напрямую. ' +
          'Диапазоны у обеих совпадают с баллами, поэтому разница корректна.'
        : 'Привет, мир!';
      const a = Math.ceil(reply.length / 2), b = Math.ceil(reply.length * 3 / 4);
      const part = s => JSON.stringify({ message: { content: s }, done: false });
      const body = [reply.slice(0, a), reply.slice(a, b), reply.slice(b)]
        .filter(Boolean).map(part).join('\n') + '\n' + JSON.stringify({ done: true }) + '\n';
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

// Кэш списка моделей: повторный вход в раздел не ждёт сервер, но обновляется в фоне.
const asCached = await page.evaluate(() => {
  const before = window.__tags;
  const dash = document.querySelector('.nav-tab[data-view="dashboard"]');
  if (dash) dash.click();
  const nav = document.querySelector('.nav-tab[data-view="assistant"]');
  if (nav) nav.click();
  return {
    before,
    opts: Array.from(document.querySelectorAll('#asModel option')).map(o => o.value),
    status: (document.querySelector('.as-status') || {}).textContent || ''
  };
});
ok('Ассистент: при повторном входе список моделей берётся из кэша мгновенно',
  asCached.opts.join(',') === 'qa-model:latest,qa-small:1b' && asCached.status.indexOf('qa-model:latest') >= 0,
  asCached.opts.join(',') + ' | ' + asCached.status.trim());
await sleep(400);
asCached.after = await page.evaluate(() => ({ tags: window.__tags, opts: Array.from(document.querySelectorAll('#asModel option')).map(o => o.value) }));
ok('Ассистент: после показа кэша список всё равно обновляется с сервера',
  asCached.after.tags - asCached.before === 1,
  'запросов к /api/tags: ' + asCached.before + ' → ' + asCached.after.tags + ' (один запрос на опрос)');
ok('Ассистент: фоновое обновление не теряет список и выбранную модель',
  asCached.after.opts.join(',') === 'qa-model:latest,qa-small:1b' &&
  (await page.$eval('.as-status', el => el.textContent)).indexOf('qa-model:latest') >= 0,
  asCached.after.opts.join(','));

// Нажатие «Обновить список» во время идущего запроса встаёт в очередь, а не теряется.
const asQueued = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const base = window.fetch;
  const tags = [];
  window.fetch = function (url, opts) {
    if (String(url).indexOf('/api/tags') >= 0) {
      tags.push(1);
      return wait(150).then(() => base(url, opts));
    }
    return base(url, opts);
  };
  const button = () => document.querySelector('[data-act="as-connect"]');
  button().click();
  await wait(30);
  button().click(); // текущий опрос ещё идёт — нажатие должно сохраниться
  await wait(1200);
  window.fetch = base;
  return {
    requests: tags.length,
    status: (document.querySelector('.as-status') || {}).textContent || '',
    opts: Array.from(document.querySelectorAll('#asModel option')).map(o => o.value),
    note: (document.querySelector('.as-note') || {}).textContent || ''
  };
});
ok('Ассистент: «Обновить список» во время опроса не теряется',
  asQueued.requests === 2, 'запросов к /api/tags: ' + asQueued.requests + ' (ожидалось 2 — два опроса)');
// Явное обновление закрывает настройки — список проверяем по статусу и выбранной модели.
ok('Ассистент: после отложенного обновления выбранная модель сохраняется',
  asQueued.status.indexOf('qa-model:latest') >= 0 && !asQueued.note,
  asQueued.status.trim() + (asQueued.note ? ' | ' + asQueued.note : ''));

await page.type('#asInput', 'Что с выручкой?');
await page.click('[data-act="as-send"]');
await sleep(800);
const asChat = await page.$eval('#asChat', el => el.innerText);
ok('Ассистент: ответ модели приходит потоком в чат', asChat.indexOf('Привет, мир!') >= 0, JSON.stringify(asChat.slice(-60)));
ok('Ассистент: вопрос пользователя остаётся в переписке', asChat.indexOf('Что с выручкой?') >= 0);

/* «Объяснить»: аналитика передаёт ассистенту готовый вопрос с контекстом. */
await page.evaluate(() => { const b = document.querySelector('[data-act="view"][data-view="ratios"]'); if (b) b.click(); });
await sleep(300);
const ratioExplain = await page.evaluate(() => {
  const b = document.querySelector('[data-act="ratio-explain"]');
  if (b) b.click();
  return !!b;
});
await sleep(600);
const ratioAsk = await page.evaluate(() => ({
  view: !!document.querySelector('#view-assistant'),
  last: (Array.from(document.querySelectorAll('.as-msg.user .as-text')).pop() || {}).textContent || ''
}));
ok('Ассистент: «Объяснить» у коэффициента открывает раздел с готовым вопросом',
  ratioExplain && ratioAsk.view && ratioAsk.last.indexOf('Объясни коэффициент') === 0 && ratioAsk.last.indexOf('Норматив:') > 0,
  ratioAsk.last.slice(0, 90).replace(/\n/g, ' | '));

await page.evaluate(() => { const b = document.querySelector('[data-act="view"][data-view="risk"]'); if (b) b.click(); });
await sleep(300);
const riskExplain = await page.evaluate(() => {
  const b = document.querySelector('[data-act="risk-explain"]');
  if (b) b.click();
  return !!b;
});
await sleep(600);
const riskAsk = await page.evaluate(() => (Array.from(document.querySelectorAll('.as-msg.user .as-text')).pop() || {}).textContent || '');
ok('Ассистент: «Объяснить» у риск-модели передаёт формулу и факторы',
  riskExplain && riskAsk.indexOf('Объясни результат модели') === 0 && riskAsk.indexOf('Формула:') > 0 && riskAsk.indexOf('зона «') > 0,
  riskAsk.slice(0, 90).replace(/\n/g, ' | '));

// Сценарная дельта: включаем стресс-сценарий и объясняем изменение из карточки.
await page.evaluate(() => {
  const rnd = document.querySelector('[data-act="randomize"]'); if (rnd) rnd.click();
  const nav = document.querySelector('[data-act="view"][data-view="management"]'); if (nav) nav.click();
});
await sleep(500);
const scenarioExplain = await page.evaluate(() => {
  const b = document.querySelector('[data-act="scenario-explain"]');
  if (b) b.click();
  return !!b;
});
await sleep(600);
const scenarioAsk = await page.evaluate(() => (Array.from(document.querySelectorAll('.as-msg.user .as-text')).pop() || {}).textContent || '');
ok('Ассистент: «Объяснить дельту» у сценария передаёт рычаги и строки ОФР',
  scenarioExplain && scenarioAsk.indexOf('Объясни дельту сценария') === 0 && scenarioAsk.indexOf('Активные рычаги:') > 0 && scenarioAsk.indexOf('Δ чистой прибыли') > 0,
  scenarioAsk.slice(0, 90).replace(/\n/g, ' | '));
// Вход по кнопке «Объяснить» не должен запускать фоновый опрос моделей: иначе
// он переводит статус в «Проверяем связь» и перерисовывает раздел перед отправкой.
const explainPoll = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const nav = document.querySelector('[data-act="view"][data-view="ratios"]');
  if (nav) nav.click();
  const before = window.__tags;
  const b = document.querySelector('[data-act="ratio-explain"]');
  if (b) b.click();
  await wait(350);
  return {
    before: before, after: window.__tags,
    status: (document.querySelector('.as-status') || {}).textContent || '',
    last: (Array.from(document.querySelectorAll('.as-msg.user .as-text')).pop() || {}).textContent || ''
  };
});
ok('Ассистент: «Объяснить» не запускает лишний опрос моделей',
  explainPoll.after === explainPoll.before && explainPoll.last.indexOf('Объясни коэффициент') === 0 && explainPoll.status.indexOf('qa-model:latest') >= 0,
  'запросов к /api/tags: ' + explainPoll.before + ' → ' + explainPoll.after + ' · ' + explainPoll.status.trim());

// Возвращаем сценарий к факту, чтобы следующие проверки считались без искажений.
await page.evaluate(() => { const nav = document.querySelector('[data-act="view"][data-view="management"]'); if (nav) nav.click(); });
await sleep(400);
await page.evaluate(() => { const b = document.querySelector('[data-act="mg-sc-reset"]'); if (b) b.click(); });
await sleep(300);
await page.evaluate(() => { const nav = document.querySelector('[data-act="view"][data-view="assistant"]'); if (nav) nav.click(); });
await sleep(400);

/* ------------------- 23a. неполная база рейтинга: компания без выручки */
// Без строки 2110 не считается ни один показатель рентабельности: группа
// с весом 25 выпадает из балла, база — 75 % весов, класс предварительный.
// Демо-компания «АгроНива» в предыдущих проверках не менялась.
// Сценарий из предыдущего блока вернём к факту: база рейтинга должна считаться
// на фактических данных, а не на случайном стрессе.
await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="management"]').click();
  await new Promise(r => setTimeout(r, 400));
  const reset = document.querySelector('[data-act="mg-sc-reset"]');
  if (reset) reset.click();
  await new Promise(r => setTimeout(r, 450));
});
// Компанию после проверки возвращаем прежнюю: дальше в QA идёт импорт в неё.
const prevCo = await page.evaluate(() => {
  const card = document.querySelector('.co-card.active');
  return card ? card.dataset.id : null;
});
await page.evaluate(async () => {
  const s = document.querySelector('#sideSearch');
  if (s) { s.value = 'АгроНива'; s.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 350));
});
await page.click('.co-card');
await sleep(500);
await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="dashboard"]').click();
  await new Promise(r => setTimeout(r, 450));
});
const baseCard = async () => page.evaluate(() => {
  const v = Array.from(document.querySelectorAll('.verdict')).find(x => (x.querySelector('.k') || {}).textContent === 'База рейтинга');
  const val = v && v.querySelector('.v');
  return val ? { text: val.textContent.replace(/\s+/g, ' ').trim(), title: val.title || '' } : null;
});
const baseFull = await baseCard();
ok('База рейтинга: до правки база полная и без пометки',
  baseFull && /100 % весов/.test(baseFull.text) && !/предварительный/.test(baseFull.text), baseFull && baseFull.text);
const bandTile = () => page.evaluate(() => {
  const v = Array.from(document.querySelectorAll('.verdict')).find(x => (x.querySelector('.k') || {}).textContent === 'Диапазон балла');
  return v ? ((v.querySelector('.v') || {}).textContent || '').trim() : null;
});
ok('База рейтинга: на полной базе диапазона балла нет', (await bandTile()) === null, String(await bandTile()));

// Убираем выручку последнего года через ту же ячейку, что и пользователь.
const revenue = await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="statements"]').click();
  await new Promise(r => setTimeout(r, 350));
  document.querySelector('.stmt-nav .stmt-item[data-s="p2"]').click();
  await new Promise(r => setTimeout(r, 300));
  const inputs = Array.from(document.querySelectorAll('input.cell[data-code="2110"]'));
  return inputs.length ? inputs[inputs.length - 1].value : null;
});
ok('Отчётность: выручка последнего года была заполнена', revenue !== null && revenue !== '', revenue || 'нет ячейки');
await page.evaluate(() => {
  const inputs = Array.from(document.querySelectorAll('input.cell[data-code="2110"]'));
  const last = inputs[inputs.length - 1];
  last.focus();
  last.value = '';
  last.dispatchEvent(new Event('input', { bubbles: true }));
  last.dispatchEvent(new Event('change', { bubbles: true }));
  last.blur();
});
await sleep(500);

await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="dashboard"]').click();
  await new Promise(r => setTimeout(r, 400));
});
const basePartial = await baseCard();
ok('База рейтинга: карточка показывает долю коэффициентов и пометку',
  basePartial && /предварительный/.test(basePartial.text) && /% коэффициентов/.test(basePartial.text), basePartial && basePartial.text);
ok('База рейтинга: подсказка называет выпавшую группу',
  basePartial && /не оценены/.test(basePartial.title) && /Рентабельность и отдача/.test(basePartial.title), basePartial && basePartial.title);
const bandPartial = await bandTile();
ok('База рейтинга: на неполной базе виден диапазон балла',
  !!bandPartial && /^\d+–\d+$/.test(bandPartial), bandPartial);

await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="risk"]').click();
  await new Promise(r => setTimeout(r, 450));
});
const verdict = await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('#work div')).find(e => e.children.length === 0 && /база: .*класс предварительный/.test(e.textContent));
  return el ? { text: el.textContent.replace(/\s+/g, ' ').trim(), style: el.getAttribute('style') || '', color: getComputedStyle(el).color } : null;
});
ok('Сводный вердикт: пометка предварительного класса выделена янтарным',
  !!verdict && /var\(--amber\)/.test(verdict.style), verdict && verdict.text);
const bandVerdict = await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('#work div')).find(e => e.children.length === 0 && /^диапазон \d+–\d+$/.test(e.textContent.trim()));
  return el ? el.textContent.trim() : null;
});
ok('Сводный вердикт: диапазон балла стоит рядом с базой', !!bandVerdict, bandVerdict);

await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="report"]').click();
  await new Promise(r => setTimeout(r, 650));
});
const paper = await page.evaluate(() => ({
  head: (document.querySelector('#paper .doc-head') || {}).innerText || '',
  // Первая врезка на «бумаге» — резюме: в ней не должно быть перечня групп.
  resume: (document.querySelector('#paper .p-callout') || {}).innerText || '',
  text: (document.querySelector('#paper') || {}).innerText || ''
}));
ok('Отчёт: на титуле балл с пометкой предварительного класса',
  /Интегральный рейтинг: \d+ \/ 100/.test(paper.head) && /класс предварительный/.test(paper.head),
  paper.head.split('\n').slice(-2).join(' | '));
ok('Отчёт: на титуле рядом с баллом — диапазон', /диапазон \d+–\d+/.test(paper.head),
  (paper.head.match(/диапазон \d+–\d+/) || [])[0] || 'нет');
ok('Отчёт: раздел называет диапазон балла и запрет сравнения',
  /Диапазон балла — \d+–\d+/.test(paper.text) && /сравнивать нельзя|вне их/.test(paper.text),
  (paper.text.match(/Диапазон балла — \d+–\d+/) || [])[0] || 'нет');
ok('Отчёт: раздел «Полнота и ограничения» объясняет неполную базу',
  /Полнота и ограничения/.test(paper.text) && /группа выпала из балла/.test(paper.text) &&
  /Что заполнить/.test(paper.text) && /2110/.test(paper.text),
  paper.text.length + ' симв.');
// Резюме ссылается на раздел, а не повторяет его: перечень групп — только там.
ok('Отчёт: резюме ссылается на раздел, а не дублирует перечень групп',
  /подробности — в разделе «Полнота и ограничения»/.test(paper.resume) && !/неполные группы/.test(paper.resume),
  paper.resume.slice(-90).replace(/\n/g, ' '));
// Один скриншот для документации: титул с пометкой и раздел полноты на «бумаге».
await page.evaluate(() => {
  // Отчёт прокручивается в #workRoot; ставим титул ниже закреплённой панели,
  // чтобы на снимке были и бейдж с пометкой, и начало раздела полноты.
  const root = document.querySelector('#workRoot');
  const head = document.querySelector('#paper .doc-head');
  if (root && head) root.scrollTop += head.getBoundingClientRect().top - root.getBoundingClientRect().top - 160;
  // Служебные тосты к сценарию к снимку отношения не имеют.
  document.querySelectorAll('.toast').forEach(t => t.remove());
});
await sleep(400);
await page.screenshot({ path: SHOTS + '19-partial-base.png' });

// «Объяснить» у модели без полных данных: вопрос о строках, а не о зоне.
await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="risk"]').click();
  await new Promise(r => setTimeout(r, 400));
});
const partialModel = await page.evaluate(() => {
  const card = Array.from(document.querySelectorAll('.mcard')).find(c => c.innerText.indexOf('неполные данные') >= 0);
  const btn = card && card.querySelector('[data-act="risk-explain"]');
  if (btn) btn.click();
  return !!btn;
});
await sleep(700);
const partialAsk = await page.evaluate(() => (Array.from(document.querySelectorAll('.as-msg.user .as-text')).pop() || {}).textContent || '');
ok('Ассистент: «Объяснить» у неполной модели спрашивает о незаполненных строках',
  partialModel && /не рассчитана/.test(partialAsk) && /не заполнено/.test(partialAsk) && partialAsk.indexOf('зона «') < 0,
  partialAsk.slice(0, 110).replace(/\n/g, ' | '));

// Возвращаем выручку: следующие проверки и скриншоты — на полных данных.
await page.evaluate(async value => {
  document.querySelector('[data-act="view"][data-view="statements"]').click();
  await new Promise(r => setTimeout(r, 350));
  document.querySelector('.stmt-nav .stmt-item[data-s="p2"]').click();
  await new Promise(r => setTimeout(r, 300));
  const inputs = Array.from(document.querySelectorAll('input.cell[data-code="2110"]'));
  const last = inputs[inputs.length - 1];
  last.focus();
  last.value = value;
  last.dispatchEvent(new Event('input', { bubbles: true }));
  last.dispatchEvent(new Event('change', { bubbles: true }));
  last.blur();
}, revenue);
await sleep(500);
await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="dashboard"]').click();
  await new Promise(r => setTimeout(r, 400));
});
const baseBack = await baseCard();
ok('База рейтинга: после возврата выручки пометка снимается',
  baseBack && /100 % весов/.test(baseBack.text) && !/предварительный/.test(baseBack.text), baseBack && baseBack.text);
ok('База рейтинга: вместе с пометкой уходит и диапазон', (await bandTile()) === null, String(await bandTile()));
await page.evaluate(async id => {
  const all = document.querySelector('.chip[data-filter="all"]');
  if (all) all.click();
  const s = document.querySelector('#sideSearch');
  if (s) { s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 350));
  // Открывает компанию оверлей-кнопка .co-open, клик по самому div ничего не делает.
  const btn = id && document.querySelector('.co-card[data-id="' + id + '"] .co-open');
  if (btn) btn.click();
  await new Promise(r => setTimeout(r, 400));
}, prevCo);
const coRestored = await page.evaluate(() => {
  const card = document.querySelector('.co-card.active');
  return card ? card.dataset.id : null;
});
ok('QA: после проверки возвращена прежняя компания', coRestored === prevCo, coRestored + ' / ' + prevCo);

/* ------------------ 23b. сравнение рейтингов из массовой панели */
// Две компании → готовый вопрос ассистенту; одно или три → предупреждение
// без отправки. Вопрос обязан назвать балл, базу и диапазон каждой.
// Отмечаем компании щелчком по чекбоксу — как пользователь. Возвращаем
// фактическое число отмеченных: предупреждение проверяется на точном числе.
const pick = ids => page.evaluate(ids => {
  const clear = document.querySelector('[data-act="bulk-clear"]');
  if (clear) clear.click();
  ids.forEach(id => {
    const box = document.querySelector('.co-card[data-id="' + id + '"] .co-check');
    if (box && !box.checked) box.click();
  });
  return document.querySelectorAll('.co-check:checked').length;
}, ids);
const portfolioIds = await page.evaluate(async () => {
  const all = document.querySelector('.chip[data-filter="all"]');
  if (all) all.click();
  const s = document.querySelector('#sideSearch');
  if (s) { s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 350));
  return Array.from(document.querySelectorAll('.co-card')).map(c => c.dataset.id);
});
ok('Сравнение: в портфеле достаточно компаний для выбора', portfolioIds.length >= 3, portfolioIds.length + ' карточек');
// Чистим переписку: скриншот сравнения не должен зависеть от прежних вопросов.
await page.evaluate(async () => {
  const as = document.querySelector('.nav-tab[data-view="assistant"]'); if (as) as.click();
  await new Promise(r => setTimeout(r, 250));
  const clr = document.querySelector('[data-act="as-clear"]'); if (clr) clr.click();
  const dash = document.querySelector('.nav-tab[data-view="dashboard"]'); if (dash) dash.click();
  await new Promise(r => setTimeout(r, 300));
});
const pickedTwo = await pick(portfolioIds.slice(0, 2));
ok('Сравнение: при двух выбранных есть кнопка «Сравнить»',
  pickedTwo === 2 && (await page.$$('[data-act="bulk-compare"]')).length === 1, pickedTwo + ' выбрано');
await page.click('[data-act="bulk-compare"]');
await sleep(900);
const cmpAsk = await page.evaluate(() => ({
  view: !!document.querySelector('#view-assistant'),
  last: (Array.from(document.querySelectorAll('.as-msg.user .as-text')).pop() || {}).textContent || ''
}));
const cmpLine = n => (cmpAsk.last.split('\n').find(l => l.indexOf(n + '. ') === 0) || '');
const cmpFacts = /^[12]\. .+ — \d+ \/ 100 \([A-Z]+\); база \d+ % весов(?: · \d+ % коэффициентов)?; класс (итоговый|предварительный); диапазон (\d+–\d+|\d+ \(потолок\))\.$/;
ok('Сравнение: «Сравнить» отправляет ассистенту вопрос по двум компаниям',
  cmpAsk.view && /^Сравни интегральные рейтинги двух компаний/.test(cmpAsk.last),
  cmpAsk.last.slice(0, 72).replace(/\n/g, ' | '));
ok('Сравнение: в вопросе балл, база и диапазон каждой компании',
  cmpFacts.test(cmpLine(1)) && cmpFacts.test(cmpLine(2)) &&
  cmpAsk.last.split('\n').filter(l => /^\d+\. /.test(l)).length === 2,
  cmpLine(1).slice(0, 120) + ' / ' + cmpLine(2).slice(0, 120));
const cmpPrompt = await page.evaluate(() => {
  const req = window.__chatReq || null;
  const sys = (req && req.messages && req.messages[0] && req.messages[0].content) || '';
  return {
    portfolio: /Портфель: \d+ компаний/.test(sys),
    rules: /Правила сравнения рейтингов/.test(sys),
    band: /диапазон \d+–\d+/.test(sys)
  };
});
ok('Сравнение: в запрос к модели попадают портфель и правила сравнения',
  cmpPrompt.portfolio && cmpPrompt.rules && cmpPrompt.band, JSON.stringify(cmpPrompt));
await page.evaluate(() => {
  const box = document.querySelector('#asChat');
  if (box) box.scrollTop = box.scrollHeight;
  document.querySelectorAll('.toast').forEach(t => t.remove());
});
// Ждём, пока мок дочитает ответ: на кадре не должно быть недописанной реплики.
await sleep(800);
await page.screenshot({ path: SHOTS + '20-compare-ask.png' });

// Предупреждение не должно добавлять ни одного вопроса: сравниваем число
// сообщений до и после нажатия в одном и том же виде.
const compareToast = async ids => {
  const picked = await pick(ids);
  const before = await page.$$eval('.as-msg.user', els => els.length);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
  await page.click('[data-act="bulk-compare"]');
  await sleep(450);
  const toast = await page.$$eval('.toast', els =>
    els.map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  const after = await page.$$eval('.as-msg.user', els => els.length);
  return { picked: picked, before: before, after: after, toast: toast };
};
const onePick = await compareToast(portfolioIds.slice(0, 1));
ok('Сравнение: при одной компании — предупреждение, вопрос не отправлен',
  /ровно две компании/.test(onePick.toast) && onePick.picked === 1 && onePick.after === onePick.before,
  onePick.toast.slice(0, 40) + ' · выбрано ' + onePick.picked + ' · сообщений ' + onePick.before + ' → ' + onePick.after);
const threePick = await compareToast(portfolioIds.slice(0, 3));
ok('Сравнение: при трёх компаниях — предупреждение, вопрос не отправлен',
  /ровно две компании/.test(threePick.toast) && threePick.picked === 3 && threePick.after === threePick.before,
  threePick.toast.slice(0, 40) + ' · выбрано ' + threePick.picked + ' · сообщений ' + threePick.before + ' → ' + threePick.after);

// Снимаем выбор и чистим переписку: дальше проверки ассистента без сервера.
await page.evaluate(() => { const b = document.querySelector('[data-act="bulk-clear"]'); if (b) b.click(); });
await sleep(250);
await page.evaluate(() => { const b = document.querySelector('[data-act="as-clear"]'); if (b) b.click(); });
await sleep(300);

await page.evaluate(async () => {
  document.querySelector('[data-act="view"][data-view="assistant"]').click();
  await new Promise(r => setTimeout(r, 300));
});

// Сервер выключен: пользователь видит причину, а не пустой экран.
await page.evaluate(() => {
  window.fetch = function () { return Promise.reject(new TypeError('Failed to fetch')); };
  const setup = document.querySelector('.as-head [data-act="as-setup"]');
  if (setup && !document.querySelector('#asUrl')) setup.click();
});
await sleep(200);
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
ok('Отчётность 1280 px: кнопка загрузки отчётности видна и подписана',
  excelWide.visible && /Загрузить отчётность/.test(excelWide.text), JSON.stringify(excelWide));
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
// Импорт идёт через предпросмотр: файл → окно с планом → подтверждение.
const importExcel = async (file, confirm = true) => {
  const chooser = page.waitForFileChooser({ timeout: 5000 });
  await page.click('.toolbar [data-act="import-xlsx"]');
  await (await chooser).accept([file]);
  await sleep(700);
  if (confirm) { await page.click('#modalFoot [data-act="apply-import"]'); await sleep(900); }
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

  // Файл выбран, но данные ещё не тронуты: сначала окно с планом импорта.
  await importExcel(xlsxPath('import-template.xlsx'), false);
  const previewState = await page.evaluate(() => {
    const box = document.getElementById('modal');
    const body = document.getElementById('modalBody');
    const foot = document.getElementById('modalFoot');
    return {
      open: !!box && box.classList.contains('show'),
      text: body ? body.innerText.replace(/\s+/g, ' ').trim() : '',
      foot: foot ? foot.innerText.replace(/\s+/g, ' ').trim() : ''
    };
  });
  const tplAfterPreview = await readStmtForm();
  ok('Импорт: сначала предпросмотр, до подтверждения данные не меняются',
    previewState.open && /Распознано/.test(previewState.text) && !tplAfterPreview.years.includes('2026'),
    previewState.text.slice(0, 90));
  ok('Импорт: в предпросмотре значения, годы и незнакомые коды',
    /\d+ значени/.test(previewState.text) && /2026/.test(previewState.text) && /Незнакомые коды/.test(previewState.text),
    previewState.text.slice(0, 120));
  ok('Импорт: в окне есть подтверждение и отмена',
    /Импортировать/.test(previewState.foot) && /Отмена/.test(previewState.foot), previewState.foot);
  await page.click('#modalFoot [data-act="close"]');
  await sleep(350);
  const tplAfterCancel = await readStmtForm();
  ok('Импорт: отмена предпросмотра не пишет данные',
    JSON.stringify(tplAfterCancel.cells) === JSON.stringify(tplBefore.cells),
    'годы ' + tplAfterCancel.years.join(','));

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

  // Повторная загрузка того же файла: план честно говорит, что перезаписывать нечего.
  await importExcel(xlsxPath('import-template.xlsx'), false);
  const repeatPlan = await page.evaluate(() => {
    const body = document.getElementById('modalBody');
    return body ? body.innerText.replace(/\s+/g, ' ').trim() : '';
  });
  await page.click('#modalFoot [data-act="close"]');
  await sleep(300);
  ok('Импорт: повторный импорт показывает, что данные не изменятся',
    /изменится 0\b/.test(repeatPlan) && /без изменений [1-9]/.test(repeatPlan), repeatPlan.slice(0, 120));

  // Окно импорта открыто, а рабочее место откатили (Ctrl+Z): запись должна уйти
  // в живую компанию по id, а не в отвязанный объект из предпросмотра.
  await importExcel(xlsxPath('import-template.xlsx'), false);
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await sleep(700);
  const undoOpen = await page.evaluate(() => ({
    modal: document.getElementById('modal').classList.contains('show'),
    toasts: Array.from(document.querySelectorAll('.toast')).map(t => t.textContent).join(' | ')
  }));
  await page.click('#modalFoot [data-act="apply-import"]');
  await sleep(900);
  await openStmtForm('p1');
  const afterUndoApply = await readStmtForm();
  ok('Импорт: Ctrl+Z при открытом окне не отвязывает компанию от портфеля',
    undoOpen.modal && /Отменено/.test(undoOpen.toasts) &&
      afterUndoApply.cells['1110']['2026'] === '100' && afterUndoApply.totals['1600']['2026'] === '3400',
    '1110/2026=' + JSON.stringify((afterUndoApply.cells['1110'] || {})['2026']) + ' · ' + undoOpen.toasts.slice(0, 70));

  // Автоснимок перед опасной операцией и восстановление из истории.
  await openStmtForm('p1');
  const beforeClear = await readStmtForm();
  await page.click('.toolbar [data-act="clear-year"]');
  await sleep(700);
  const cleared = await readStmtForm();
  const clearedSum = cleared.cells['1150'] && cleared.cells['1150'][cleared.years[cleared.years.length - 1]];
  await page.click('#histUndo');
  await sleep(400);
  const backupRows = await page.$$eval('#histPop [data-act="open-backup"]',
    els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  ok('Копия перед очисткой года записана в историю',
    backupRows.length > 0 && /очистка года/.test(backupRows[0]), backupRows[0] || 'копий нет');
  ok('Копия перед импортом тоже осталась в истории',
    backupRows.some(l => /импорт Excel/.test(l)), backupRows.join(' | ').slice(0, 110));
  ok('Очистка года действительно стёрла значения', clearedSum === '', JSON.stringify(clearedSum));
  await page.click('#histPop [data-act="open-backup"]');
  await sleep(400);
  const backupDiff = await page.evaluate(() => ({
    body: (document.getElementById('modalBody') || {}).innerText || '',
    foot: (document.getElementById('modalFoot') || {}).innerText || ''
  }));
  ok('Копия открывается со сравнением, а не сразу восстанавливается',
    /Компаний в копии/.test(backupDiff.body) && /Восстановить всё/.test(backupDiff.foot),
    backupDiff.body.replace(/\s+/g, ' ').slice(0, 90));
  await page.click('#modalFoot [data-act="restore-backup-all"]');
  await sleep(900);
  await openStmtForm('p1');
  const restored = await readStmtForm();
  ok('Восстановление копии возвращает данные года',
    JSON.stringify(restored.cells) === JSON.stringify(beforeClear.cells),
    'лет ' + beforeClear.years.length + ', значений ' + Object.keys(beforeClear.cells).length);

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

/* ------------------------------ 26. арифметика в ячейке отчётности */
// Выражение считается при уходе из поля: в ячейке остаётся результат, данные
// меняются один раз и отменяются одним Ctrl+Z. Ошибка выражения поле не меняет.
await page.evaluate(async () => {
  const nav = document.querySelector('[data-act="view"][data-view="statements"]');
  if (nav) nav.click();
  await new Promise(r => setTimeout(r, 400));
});
await openStmtForm('p1');
const exprSel = 'input.cell[data-code="1150"][data-yi="0"]';
const cellText = sel => page.$eval(sel, el => el.value);
const typeCell = async (sel, text) => {
  await page.$eval(sel, el => { el.focus(); el.select(); });
  await page.type(sel, text);
  await page.$eval(sel, el => { el.blur(); });
  await sleep(350);
};
const undoStep = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Control');
  await sleep(500);
};
const baseSum = (await cellText(exprSel)).trim();
ok('Арифметика: в строке 1150 есть число для проверки', /^-?\d+([.,]\d+)?$/.test(baseSum), baseSum);

await typeCell(exprSel, '2100+150');
ok('Арифметика: «2100+150» даёт 2250', (await cellText(exprSel)) === '2250', await cellText(exprSel));
await undoStep();
ok('Арифметика: вся правка отменяется одним Ctrl+Z', (await cellText(exprSel)) === baseSum,
  baseSum + ' → ' + await cellText(exprSel));

await typeCell(exprSel, '=1200+300');
ok('Арифметика: «=1200+300» даёт 1500', (await cellText(exprSel)) === '1500', await cellText(exprSel));
await undoStep();
ok('Арифметика: явное выражение тоже отменяется одним шагом', (await cellText(exprSel)) === baseSum,
  await cellText(exprSel));

await typeCell(exprSel, '*1,2');
const times = Number((await cellText(exprSel)).replace(',', '.'));
ok('Арифметика: «*1,2» считается от текущего значения',
  Math.abs(times - Number(baseSum) * 1.2) < 1e-6, baseSum + ' → ' + times);
await undoStep();
ok('Арифметика: «*1,2» отменяется одним шагом', (await cellText(exprSel)) === baseSum, await cellText(exprSel));

await typeCell(exprSel, '/2');
const half = Number((await cellText(exprSel)).replace(',', '.'));
ok('Арифметика: «/2» делит текущее значение', Math.abs(half - Number(baseSum) / 2) < 1e-6,
  baseSum + ' → ' + half);
await undoStep();

await typeCell(exprSel, '=5/0');
await openStmtForm('p2');
await openStmtForm('p1');
ok('Арифметика: деление на ноль данные не меняет', (await cellText(exprSel)) === baseSum, await cellText(exprSel));

// Ошибка выражения не добавляет шаг истории, а повторная правка той же ячейки —
// отдельный шаг: Ctrl+Z откатывает ровно одну правку.
await typeCell(exprSel, '2100+150');
await typeCell(exprSel, '/2');
await typeCell(exprSel, '=5/0');
await undoStep();
ok('Арифметика: ошибка выражения не добавила шаг истории',
  (await cellText(exprSel)) === '2250', await cellText(exprSel));
await undoStep();
ok('Арифметика: вторая правка той же ячейки — отдельный шаг',
  (await cellText(exprSel)) === baseSum, await cellText(exprSel));

const emptySel = await page.evaluate(() => {
  const table = document.querySelector('.stmt-body table.data');
  if (!table) return null;
  const el = Array.from(table.querySelectorAll('input.cell[data-code]')).find(i => i.value === '');
  return el ? 'input.cell[data-code="' + el.dataset.code + '"][data-yi="' + el.dataset.yi + '"]' : null;
});
ok('Арифметика: в форме есть пустая строка для проверки', !!emptySel, emptySel || 'все строки заполнены');
if (emptySel) {
  await typeCell(emptySel, '*1,2');
  await openStmtForm('p2');
  await openStmtForm('p1');
  ok('Арифметика: «*1,2» в пустой ячейке оставляет её пустой', (await cellText(emptySel)) === '',
    JSON.stringify(await cellText(emptySel)));
}

/* --------------- 26d. автосохранение: индикатор и запись при уходе --------- */
// Правка числа сразу попадает в данные, а в localStorage — с задержкой 220 мс.
// Уход со страницы (pagehide) обязан дописать снимок, не дожидаясь таймера.
const saveProbe = await page.evaluate((sel) => {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.querySelector(sel);
  el.focus(); el.select();
  el.value = '987654';
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const box = document.getElementById('saveState');
  const read = () => ({
    state: box ? box.dataset.state : '',
    text: box ? box.innerText.replace(/\s+/g, ' ').trim() : ''
  });
  const pending = read();
  window.dispatchEvent(new Event('pagehide'));
  const raw = localStorage.getItem('finspectr.workspace.v1') || '';
  return { pending: pending, after: read(), stored: raw.indexOf('987654') >= 0,
    indicator: raw.indexOf('Сохранено') >= 0 || raw.indexOf('Сохраняем') >= 0 };
}, exprSel);
ok('Сохранение: индикатор показывает «Сохраняем…» сразу после правки',
  saveProbe.pending.state === 'pending' && /Сохраняем/.test(saveProbe.pending.text),
  saveProbe.pending.state + ' · ' + saveProbe.pending.text);
ok('Сохранение: уход со страницы записывает правку без ожидания таймера',
  saveProbe.stored && saveProbe.after.state === 'saved' && /Сохранено в \d\d:\d\d/.test(saveProbe.after.text),
  'в снимке: ' + saveProbe.stored + ' · ' + saveProbe.after.text);
ok('Сохранение: подпись индикатора не попадает в снимок', !saveProbe.indicator,
  saveProbe.indicator ? 'в снимке есть подпись индикатора' : 'снимок без подписи');
await typeCell(exprSel, baseSum);
ok('Сохранение: после возврата значения в ячейке прежнее число', (await cellText(exprSel)) === baseSum,
  await cellText(exprSel));

// Неразобранный ввод не остаётся в поле «фантомом»: возвращается прежнее значение,
// а тост объясняет, что именно не поняли.
await typeCell(exprSel, 'abc');
const badToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast'))
  .map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
ok('Ввод: неразобранное выражение возвращает прежнее значение', (await cellText(exprSel)) === baseSum,
  '«abc» → ' + (await cellText(exprSel)));
ok('Ввод: о неразобранном выражении есть сообщение', /Не понял/.test(badToast), badToast.slice(0, 90));

/* ---------------- 26b. Ctrl+D: одиночная ячейка и диапазон */
// Одиночная ячейка берёт значение сверху (как в Excel), диапазон повторяет
// верхнюю строку вниз; вся операция — один шаг истории с отменой.
const gridPick = await page.evaluate(() => {
  const table = document.querySelector('.stmt-body table.data');
  if (!table) return null;
  const rows = Array.from(table.querySelectorAll('tr')).map(tr => Array.from(tr.querySelectorAll('input.cell[data-yi="0"]')));
  const found = [];
  for (let s = 0; s + 2 < rows.length; s++) {
    if (!rows[s].length || !rows[s + 1].length || !rows[s + 2].length) continue;
    if (rows[s][0].value === '') continue;
    found.push({
      src: rows[s][0].dataset.code, mid: rows[s + 1][0].dataset.code, end: rows[s + 2][0].dataset.code,
      srcVal: rows[s][0].value, midVal: rows[s + 1][0].value, endVal: rows[s + 2][0].value
    });
  }
  // Окно, где значение источника отличается от цели: иначе копию не отличить.
  return found.find(f => f.srcVal !== f.midVal) || found[0] || null;
});
ok('Ctrl+D: в форме есть три строки подряд для проверки', !!gridPick,
  gridPick ? [gridPick.src, gridPick.mid, gridPick.end].join(' → ') : 'нет строк');
const gridSel = code => 'input.cell[data-code="' + code + '"][data-yi="0"]';
const gridVals = codes => page.evaluate(cs => cs.map(c =>
  (document.querySelector('input.cell[data-code="' + c + '"][data-yi="0"]') || {}).value), codes || [gridPick.mid, gridPick.end]);
const ctrlD = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('KeyD'); await page.keyboard.up('Control');
  await sleep(400);
};
const gridUndo = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Control');
  await sleep(500);
};

if (gridPick) {
  await page.focus(gridSel(gridPick.mid));
  await ctrlD();
  const one = await gridVals();
  ok('Ctrl+D на одиночной ячейке берёт значение сверху, сосед ниже цел',
    one[0] === gridPick.srcVal && one[1] === gridPick.endVal, one.join(' / ') + ' при источнике ' + gridPick.srcVal);
  await gridUndo();
  ok('Ctrl+D: заполнение одной ячейки отменяется одним Ctrl+Z',
    (await gridVals())[0] === gridPick.midVal, (await gridVals()).join(' / '));

  await page.click(gridSel(gridPick.src));
  await page.keyboard.down('Shift');
  await page.click(gridSel(gridPick.end));
  await page.keyboard.up('Shift');
  await ctrlD();
  const two = await gridVals();
  const gridToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast'))
    .map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  ok('Ctrl+D на диапазоне повторяет верхнюю строку вниз', two[0] === gridPick.srcVal && two[1] === gridPick.srcVal,
    two.join(' / ') + ' при источнике ' + gridPick.srcVal);
  ok('Ctrl+D: в тосте две заполненные ячейки', /Заполнение вниз: 2 ячейки/.test(gridToast), gridToast.slice(-60));
  await gridUndo();
  const back = await gridVals();
  ok('Ctrl+D: диапазон отменяется одним Ctrl+Z', back[0] === gridPick.midVal && back[1] === gridPick.endVal, back.join(' / '));
}

/* ------------- 26b-2. Ctrl+R: одиночная ячейка берёт прошлый год */
// Без выделения Ctrl+R копирует значение из левого столбца — подсказку можно
// принять без ввода; на диапазоне по-прежнему повторяется левая колонка.
await openStmtForm('p1');
const yearRows = await page.evaluate(() => {
  const out = [];
  Array.from(document.querySelectorAll('.stmt-body table.data tr')).forEach(tr => {
    const a = tr.querySelector('input.cell[data-code][data-yi="0"]');
    const b = tr.querySelector('input.cell[data-code][data-yi="1"]');
    if (a && b && a.value !== '' && b.value !== '' && a.value !== b.value) {
      out.push({ code: a.dataset.code, prev: a.value, cur: b.value });
    }
  });
  return out;
});
ok('Ctrl+R: есть строки с разными значениями двух лет', yearRows.length >= 2, yearRows.length + ' строк');
if (yearRows.length) {
  const row = yearRows[0];
  const sel0 = 'input.cell[data-code="' + row.code + '"][data-yi="0"]';
  const sel1 = 'input.cell[data-code="' + row.code + '"][data-yi="1"]';
  const ctrlR = async () => {
    await page.keyboard.down('Control'); await page.keyboard.press('KeyR'); await page.keyboard.up('Control');
    await sleep(400);
  };
  await page.focus(sel1);
  await ctrlR();
  const gotR = await page.$eval(sel1, el => el.value);
  ok('Ctrl+R на одиночной ячейке копирует прошлый год', gotR === row.prev, gotR + ' при прошлом ' + row.prev);
  const rToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast'))
    .map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  ok('Ctrl+R: тост называет заполнение из прошлого года', /Заполнение из прошлого года: 1 ячейка/.test(rToast), rToast.slice(-60));
  await gridUndo();
  const backR = await page.$eval(sel1, el => el.value);
  ok('Ctrl+R: копия из прошлого года отменяется одним Ctrl+Z', backR === row.cur, backR + ' было ' + row.cur);

  await page.focus(sel0);
  await ctrlR();
  const firstToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast'))
    .map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  ok('Ctrl+R в первом году сообщает, что левее брать нечего', /Левее первого года/.test(firstToast), firstToast.slice(-60));
  ok('Ctrl+R в первом году не меняет значение', (await page.$eval(sel0, el => el.value)) === row.prev,
    await page.$eval(sel0, el => el.value));

  if (yearRows.length >= 2) {
    const second = yearRows[1];
    await page.click(sel0);
    await page.keyboard.down('Shift');
    await page.click('input.cell[data-code="' + second.code + '"][data-yi="1"]');
    await page.keyboard.up('Shift');
    await ctrlR();
    const filledR = await page.evaluate(codes => codes.map(c =>
      document.querySelector('input.cell[data-code="' + c + '"][data-yi="1"]').value), [row.code, second.code]);
    ok('Ctrl+R на диапазоне по-прежнему тянет левую колонку вправо',
      filledR[0] === row.prev && filledR[1] === second.prev, filledR.join(' / '));
    await gridUndo();
    const restoredR = await page.evaluate(codes => codes.map(c =>
      document.querySelector('input.cell[data-code="' + c + '"][data-yi="1"]').value), [row.code, second.code]);
    ok('Ctrl+R: диапазон отменяется одним Ctrl+Z', restoredR[0] === row.cur && restoredR[1] === second.cur,
      restoredR.join(' / '));
  }
}

/* --------- 26c. Подсказка прошлого года и Δ к нему в ячейках формы */
// В пустой ячейке вместо «0» — значение прошлого года, под числом — разница
// к нему в текущих единицах. Это только DOM: данные года не меняются.
await openStmtForm('p1');
const hintView = await page.evaluate(() => {
  const table = document.querySelector('.stmt-body table.data');
  if (!table) return null;
  const inputs = Array.from(table.querySelectorAll('input.cell[data-code]'));
  const state = el => {
    if (!el) return null;
    const td = el.parentNode;
    const prev = td.closest('tr').querySelector('input.cell[data-code][data-yi="0"]');
    const delta = td.querySelector('.cell-delta');
    return {
      code: el.dataset.code, value: el.value, placeholder: el.placeholder,
      title: el.title || '', prev: prev ? prev.value : '',
      delta: delta ? delta.textContent : ''
    };
  };
  const next = inputs.filter(el => el.dataset.yi === '1');
  return {
    filled: state(next.find(el => el.value !== '' && el.placeholder !== '0')),
    empty: state(next.find(el => el.value === '' && el.placeholder !== '0'))
  };
});
ok('Подсказка: в форме есть ячейки с прошлым годом',
  !!hintView && (!!hintView.filled || !!hintView.empty),
  hintView ? [hintView.filled && hintView.filled.code, hintView.empty && hintView.empty.code].filter(Boolean).join(', ') : 'нет таблицы');

if (hintView && hintView.filled) {
  const f = hintView.filled;
  ok('Подсказка: placeholder показывает число прошлого года, а не 0',
    f.placeholder !== '0' && num(f.placeholder) === num(f.prev) && num(f.prev) !== 0,
    f.placeholder + ' при прошлом ' + f.prev);
  ok('Подсказка: под значением видна разница к прошлому году',
    Math.abs(num(f.delta) - (num(f.value) - num(f.prev))) < 0.5,
    f.delta + ' при ' + f.value + ' и ' + f.prev);
  ok('Подсказка: прошлый год назван и в подсказке ячейки', /Прошлый год:/.test(f.title), f.title);

  // Δ пересчитывается прямо на вводе, не дожидаясь ухода из поля.
  const hintSel = 'input.cell[data-code="' + f.code + '"][data-yi="1"]';
  const typed = String(num(f.prev) + 50);
  await page.$eval(hintSel, el => { el.focus(); el.select(); });
  await page.keyboard.type(typed);
  await sleep(250);
  const live = await page.$eval(hintSel, el => {
    const d = el.parentNode.querySelector('.cell-delta');
    return d ? d.textContent : '';
  });
  ok('Подсказка: разница пересчитывается на вводе', Math.abs(num(live) - 50) < 0.5,
    live + ' при вводе ' + typed);
  await page.$eval(hintSel, el => { el.blur(); });
  await sleep(300);
  await undoStep();
  const restored = await page.$eval(hintSel, el => el.value);
  ok('Подсказка: правка отменяется одним Ctrl+Z', restored === f.value, restored + ' было ' + f.value);
}

// Пустая ячейка показывает прошлый год вместо «0»: очищаем ячейку с прошлым
// годом — подсказка остаётся, значения в ней нет.
const probe = hintView && (hintView.empty || hintView.filled);
if (probe) {
  const probeSel = 'input.cell[data-code="' + probe.code + '"][data-yi="1"]';
  const before = await page.$eval(probeSel, el => el.value);
  if (before !== '') {
    await page.$eval(probeSel, el => { el.focus(); el.select(); });
    await page.keyboard.press('Backspace');
    await page.$eval(probeSel, el => { el.blur(); });
    await sleep(350);
  }
  const emptyState = await page.$eval(probeSel, el => ({
    value: el.value, placeholder: el.placeholder, blank: el.classList.contains('blank')
  }));
  ok('Подсказка: пустая ячейка вместо 0 показывает прошлый год',
    emptyState.value === '' && emptyState.placeholder !== '0' && num(emptyState.placeholder) === num(probe.prev),
    JSON.stringify(emptyState));
  ok('Подсказка: очищенная ячейка помечена как незаполненная', emptyState.blank === true, JSON.stringify(emptyState));

  // Ctrl+R в пустой ячейке принимает подсказку: в данные уходит число прошлого
  // года, а не текст подсказки, и это один шаг истории.
  await page.focus(probeSel);
  await page.keyboard.down('Control'); await page.keyboard.press('KeyR'); await page.keyboard.up('Control');
  await sleep(400);
  const accepted = await page.$eval(probeSel, el => ({ value: el.value, blank: el.classList.contains('blank') }));
  ok('Подсказка: Ctrl+R принимает прошлый год без ввода',
    accepted.value === emptyState.placeholder && !accepted.blank, JSON.stringify(accepted));
  await gridUndo();
  const reverted = await page.$eval(probeSel, el => ({ value: el.value, blank: el.classList.contains('blank') }));
  ok('Подсказка: принятый прошлый год отменяется одним Ctrl+Z',
    reverted.value === '' && reverted.blank === true, JSON.stringify(reverted));

  // Подсказка — не источник: Ctrl+D по диапазону от пустой ячейки не подставляет
  // прошлый год и не стирает строки ниже.
  const ghostBelow = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    const cells = Array.from(document.querySelectorAll('.stmt-body input.cell[data-code][data-yi="1"]'));
    const below = cells.slice(cells.indexOf(el) + 1).find(c => c.value !== '');
    return below ? { code: below.dataset.code, value: below.value } : null;
  }, probeSel);
  ok('Подсказка: под пустой ячейкой есть заполненная строка', !!ghostBelow,
    ghostBelow ? ghostBelow.code + '=' + ghostBelow.value : 'нет строки');
  if (ghostBelow) {
    const belowSel = 'input.cell[data-code="' + ghostBelow.code + '"][data-yi="1"]';
    await page.click(probeSel);
    await page.keyboard.down('Shift');
    await page.click(belowSel);
    await page.keyboard.up('Shift');
    await page.keyboard.down('Control'); await page.keyboard.press('KeyD'); await page.keyboard.up('Control');
    await sleep(400);
    const belowAfter = await page.$eval(belowSel, el => el.value);
    const ghostToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast'))
      .map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    ok('Подсказка: Ctrl+D от пустой ячейки не стирает строки ниже',
      belowAfter === ghostBelow.value, belowAfter + ' было ' + ghostBelow.value);
    ok('Подсказка: Ctrl+D от пустой ячейки сообщает, что заполнять нечем',
      /Заполнять нечем/.test(ghostToast), ghostToast.slice(-70));
  }

  await openStmtForm('p2');
  await openStmtForm('p1');
  const stillEmpty = await page.$eval(probeSel, el => el.value);
  ok('Подсказка: подсказка не записалась в данные года', stillEmpty === '', JSON.stringify(stillEmpty));
  const inSnapshot = await page.evaluate((code) => {
    const raw = localStorage.getItem('finspectr.workspace.v1') || '';
    const snap = raw ? JSON.parse(raw) : null;
    const card = document.querySelector('.co-card.active');
    const co = snap && card ? snap.companies.find(c => c.id === card.dataset.id) : null;
    return !!(co && co.years[1] && co.years[1].data && co.years[1].data[code] !== undefined);
  }, probe.code);
  ok('Подсказка: в снимке localStorage её тоже нет', !inSnapshot,
    inSnapshot ? 'ключ ' + probe.code + ' записан' : 'ключа нет');
  if (before !== '') await undoStep();
}

// Те же подсказки — в таблице дополнительных показателей (форма №6).
// У импортированной компании они пустые, поэтому прошлый год готовим сами.
await openStmtForm('p6');
const extraKey = await page.evaluate(() => {
  const el = document.querySelector('.stmt-body input.cell[data-extra][data-yi="0"]');
  return el ? el.dataset.extra : null;
});
ok('Подсказка: в форме №6 есть доп. показатель для проверки', !!extraKey, extraKey || 'нет таблицы');
if (extraKey) {
  await typeCell('input.cell[data-extra="' + extraKey + '"][data-yi="0"]', '100');
  await openStmtForm('p6');   // placeholder строится при рендере формы
  const extrasHint = await page.evaluate(key => {
    const el = document.querySelector('input.cell[data-extra="' + key + '"][data-yi="1"]');
    const prev = document.querySelector('input.cell[data-extra="' + key + '"][data-yi="0"]');
    if (!el || !prev) return null;
    return {
      prev: prev.value, placeholder: el.placeholder,
      hasDelta: !!el.parentNode.querySelector('.cell-delta')
    };
  }, extraKey);
  ok('Подсказка: в доп. показателях тоже виден прошлый год',
    !!extrasHint && extrasHint.placeholder !== '0' && num(extrasHint.placeholder) === num(extrasHint.prev) && extrasHint.hasDelta,
    extrasHint ? JSON.stringify(extrasHint) : 'нет строки');
  await undoStep();
}
await openStmtForm('p1');

/* --------------------- 27. смена года не сбрасывает прокрутку и курсор */
// Год меняют щелчком по заголовку столбца: таблица перерисовывается, но рабочая
// область остаётся на той же прокрутке, а курсор — в той же строке нового года.
await openStmtForm('p1');
// Источник для Ctrl+D после смены года: строка над 1150 в новом году.
await typeCell('input.cell[data-code="1120"][data-yi="1"]', '777');
const yearSwitch = await page.evaluate(async () => {
  const cell = document.querySelector('.cell[data-code="1150"][data-yi="0"]');
  const root = document.querySelector('#workRoot');
  if (!cell || !root) return null;
  cell.focus();
  root.scrollTop = 160;
  await new Promise(r => setTimeout(r, 600));   // плавная прокрутка успевает встать
  const before = root.scrollTop;
  const th = document.querySelector('.stmt-body th[data-act="year"][data-idx="1"]');
  if (!th) return null;
  th.click();                                   // без прокрутки к заголовку
  await new Promise(r => setTimeout(r, 500));
  const a = document.activeElement;
  return {
    before: before,
    top: root.scrollTop,
    code: a && a.dataset ? a.dataset.code || '' : '',
    yi: a && a.dataset ? a.dataset.yi : '',
    head: (document.querySelector('.stmt-body th[data-act="year"][data-idx="1"]') || {}).textContent || ''
  };
});
ok('Смена года: заголовок столбца переключает год', !!yearSwitch && /●/.test(yearSwitch.head),
  yearSwitch && yearSwitch.head);
ok('Смена года: прокрутка рабочей области не сбрасывается',
  !!yearSwitch && yearSwitch.before > 100 && Math.abs(yearSwitch.top - yearSwitch.before) <= 1,
  yearSwitch ? yearSwitch.before + ' → ' + yearSwitch.top : 'нет таблицы');
ok('Смена года: курсор остаётся в той же строке нового года',
  !!yearSwitch && yearSwitch.code === '1150' && yearSwitch.yi === '1',
  yearSwitch ? yearSwitch.code + ' / yi=' + yearSwitch.yi : 'ячейка не найдена');

// Поток «значение → следующий год → Ctrl+D»: значение приготовлено в строке над
// 1150, курсор после смены года уже стоит в 1150 — заполнение идёт без
// повторного щелчка по ячейке.
const flowBefore = await page.$eval('input.cell[data-code="1150"][data-yi="1"]', el => el.value);
await page.keyboard.down('Control'); await page.keyboard.press('KeyD'); await page.keyboard.up('Control');
await sleep(400);
const filled = await page.$eval('input.cell[data-code="1150"][data-yi="1"]', el => el.value);
ok('Смена года: Ctrl+D сразу работает в восстановленной строке', filled === '777',
  filled + ' при значении сверху 777');
await undoStep();
const back = await page.$eval('input.cell[data-code="1150"][data-yi="1"]', el => el.value);
ok('Смена года: это заполнение отменяется одним Ctrl+Z', back === flowBefore, back + ' было ' + flowBefore);
await undoStep();   // убираем подготовленное значение в строке выше

// Тот же возврат в строку — при выборе года в панели параметров.
const panelSwitch = await page.evaluate(async () => {
  const cell = document.querySelector('.cell[data-code="1210"][data-yi="1"]');
  const sel = document.querySelector('select[data-param="yearIdx"]');
  if (!cell || !sel) return null;
  cell.focus();
  sel.value = '0';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 450));
  const a = document.activeElement;
  return { code: a && a.dataset ? a.dataset.code || '' : '', yi: a && a.dataset ? a.dataset.yi : '' };
});
ok('Смена года из панели параметров: курсор в той же строке выбранного года',
  !!panelSwitch && panelSwitch.code === '1210' && panelSwitch.yi === '0',
  panelSwitch ? panelSwitch.code + ' / yi=' + panelSwitch.yi : 'нет списка года');

await page.evaluate(() => {
  const th = document.querySelector('.stmt-body th[data-act="year"][data-idx="0"]');
  if (th) th.click();
});
await sleep(400);

/* ---- 28. импорт ФНС в созданную вручную компанию не заводит дубль -------- */
// Сценарий пользователя: создать компанию и загрузить в неё баланс и ОФР.
// Раньше компания искалась только по ИНН из файла, а у созданной вручную ИНН
// нет — импорт добавлял вторую компанию вместо заполнения её форм.
if (!xlsxMissing.length) {
  const ctx = await browser.createBrowserContext();
  const p2 = await ctx.newPage();
  await p2.setViewport({ width: 1600, height: 1000 });
  await p2.goto(PAGE_URL, { waitUntil: 'networkidle0' });
  await sleep(900);
  const seeded = (await p2.$$('.co-card')).length;
  await p2.click('.new-co-btn');
  await sleep(300);
  await p2.type('#nName', 'ООО «РОМАШКА»');
  await p2.click('[data-act="create-co"]');
  await sleep(700);
  const made = (await p2.$$('.co-card')).length;
  const noInnCard = await p2.$$eval('.co-card', els => els.some(e => e.innerText.indexOf('ИНН не задан') >= 0));
  ok('Компания, созданная без ИНН, подписана «ИНН не задан»', noInnCard, noInnCard ? '' : 'подписи нет');
  const chooser2 = p2.waitForFileChooser({ timeout: 5000 });
  await p2.click('.toolbar [data-act="import-xlsx"]');
  await (await chooser2).accept([xlsxPath('import-fns.xlsx')]);
  await sleep(700);
  await p2.click('#modalFoot [data-act="apply-import"]');
  await sleep(900);
  const after2 = (await p2.$$('.co-card')).length;
  const dupToast = await p2.evaluate(() => Array.from(document.querySelectorAll('.toast'))
    .map(t => t.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  const dupYears = await p2.evaluate(() => Array.from(document.querySelectorAll('.stmt-body thead th'))
    .slice(1).map(t => t.textContent.trim().replace(/\s*●$/, '')));
  const gotInn = await p2.$$eval('.co-card', els => els.some(e => e.innerText.indexOf('9999000011') >= 0));
  ok('Импорт ФНС в созданную вручную компанию не создаёт вторую',
    made === seeded + 1 && after2 === made, seeded + ' → ' + made + ' → ' + after2);
  ok('Импорт ФНС заполняет формы созданной компании и подхватывает её ИНН',
    /Обновлена «/.test(dupToast) && dupYears.includes('2026') && dupYears.includes('2027') && gotInn,
    dupToast.slice(-90) + ' · ИНН ' + (gotInn ? 'из файла' : 'не подхвачен'));

  // Тёзка с другим ИНН не перехватывает импорт: данные идут той компании,
  // которой принадлежит ИНН из файла, а не первой по названию.
  await p2.click('.new-co-btn');
  await sleep(300);
  await p2.type('#nName', 'ООО «РОМАШКА»');
  await p2.type('#nInn', '1234567890');
  await p2.click('[data-act="create-co"]');
  await sleep(700);
  const chooser3 = p2.waitForFileChooser({ timeout: 5000 });
  await p2.click('.toolbar [data-act="import-xlsx"]');
  await (await chooser3).accept([xlsxPath('import-fns.xlsx')]);
  await sleep(700);
  await p2.click('#modalFoot [data-act="apply-import"]');
  await sleep(900);
  const twin = await p2.evaluate(() => {
    const card = Array.from(document.querySelectorAll('.co-card')).find(el => el.innerText.indexOf('1234567890') >= 0);
    if (card) { const open = card.querySelector('.co-open'); if (open) open.click(); }
    return new Promise(r => setTimeout(() => r(Array.from(document.querySelectorAll('.stmt-body thead th'))
      .slice(1).map(t => t.textContent.trim().replace(/\s*●$/, ''))), 450));
  });
  const withTwin = (await p2.$$('.co-card')).length;
  ok('Импорт ФНС: тёзка с другим ИНН не получает чужие данные',
    withTwin === seeded + 2 && !twin.includes('2026') && !twin.includes('2027'),
    withTwin + ' компаний · годы тёзки ' + twin.join(','));
  await ctx.close();

  // Та же проверка для карточки без ИНН, куда уже введены данные: она не
  // «только что созданная», поэтому импорт заводит отдельную компанию.
  const ctx2 = await browser.createBrowserContext();
  const p3 = await ctx2.newPage();
  await p3.setViewport({ width: 1600, height: 1000 });
  await p3.goto(PAGE_URL, { waitUntil: 'networkidle0' });
  await sleep(900);
  await p3.click('.new-co-btn');
  await sleep(300);
  await p3.type('#nName', 'ООО «РОМАШКА»');
  await p3.click('[data-act="create-co"]');
  await sleep(700);
  await p3.evaluate(() => {
    const el = document.querySelector('input.cell[data-code="1150"][data-yi="0"]');
    el.focus(); el.value = '777';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.blur();
  });
  await sleep(500);

  // Компания без ИНН: нигде не должно быть выдуманного номера, пустых скобок
  // или пустого места в имени файла.
  const noInn = await p3.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const out = { card: '', drawer: '', hero: '', report: '', file: '' };
    const card = document.querySelector('.co-card.active');
    out.card = card ? card.innerText.replace(/\s+/g, ' ') : '';
    const save = window.FinLib.download;
    window.FinLib.download = (blob, name) => { out.file = name; };
    const csv = document.querySelector('.toolbar [data-act="export-stmt-csv"]');
    if (csv) csv.click();
    window.FinLib.download = save;
    const open = card ? card.querySelector('[data-act="drawer"]') : null;
    if (open) open.click();
    await wait(300);
    const sub = document.getElementById('drawerSub');
    out.drawer = sub ? sub.textContent : '';
    const close = document.querySelector('#drawer [data-act="close"]');
    if (close) close.click();
    await wait(200);
    const dash = document.querySelector('[data-act="view"][data-view="dashboard"]');
    if (dash) dash.click();
    await wait(450);
    const hero = document.querySelector('.hero-meta');
    out.hero = hero ? hero.innerText.replace(/\s+/g, ' ') : '';
    const rep = document.querySelector('[data-act="view"][data-view="report"]');
    if (rep) rep.click();
    await wait(700);
    const paper = document.getElementById('paper');
    const text = paper ? paper.innerText.replace(/\s+/g, ' ') : '';
    const at = text.indexOf('Анализ выполнен');
    out.report = at >= 0 ? text.slice(at, at + 150) : '';
    const back = document.querySelector('[data-act="view"][data-view="statements"]');
    if (back) back.click();
    await wait(450);
    return out;
  });
  ok('Компания без ИНН: карточка в портфеле и карточка компании подписаны «ИНН не задан»',
    /ИНН не задан/.test(noInn.card) && /ИНН не задан/.test(noInn.drawer),
    noInn.card.slice(0, 45) + ' · ' + noInn.drawer);
  ok('Компания без ИНН: в шапке анализа нет пустого ИНН',
    /ИНН не задан/.test(noInn.hero), noInn.hero.slice(0, 70));
  ok('Компания без ИНН: в отчёте нет пустых скобок под ИНН',
    noInn.report !== '' && !/ИНН/.test(noInn.report), noInn.report.slice(0, 100));
  ok('Компания без ИНН: в имени файла пометка bez-inn, а не пустота',
    /bez-inn/.test(noInn.file), noInn.file || 'имя не перехвачено');

  const filledCos = (await p3.$$('.co-card')).length;
  const chooser4 = p3.waitForFileChooser({ timeout: 5000 });
  await p3.click('.toolbar [data-act="import-xlsx"]');
  await (await chooser4).accept([xlsxPath('import-fns.xlsx')]);
  await sleep(700);
  await p3.click('#modalFoot [data-act="apply-import"]');
  await sleep(900);
  const nowCos = (await p3.$$('.co-card')).length;
  const manual = await p3.evaluate(() => {
    const card = Array.from(document.querySelectorAll('.co-card')).find(el => el.innerText.indexOf('ИНН не задан') >= 0);
    if (card) { const open = card.querySelector('.co-open'); if (open) open.click(); }
    return new Promise(r => setTimeout(() => r({
      noInn: !!card,
      years: Array.from(document.querySelectorAll('.stmt-body thead th')).slice(1)
        .map(t => t.textContent.trim().replace(/\s*●$/, ''))
    }), 450));
  });
  ok('Импорт ФНС: карточка без ИНН, но с данными, не забирает чужой отчёт',
    nowCos === filledCos + 1 && manual.noInn && !manual.years.includes('2026'),
    filledCos + ' → ' + nowCos + ' · годы ручной карточки ' + manual.years.join(','));
  await ctx2.close();
}

/* ------------------------------------------------------------------ итог */
console.log('\n--- Ошибки консоли ---');
console.log(errors.length ? errors.slice(0, 12).join('\n') : 'нет');
const failed = results.filter(r => !r.pass);
console.log(`\nИТОГ: ${results.length - failed.length}/${results.length} проверок пройдено`);
if (failed.length) console.log('Провалены:\n' + failed.map(f => ' · ' + f.name + ' ' + f.extra).join('\n'));
await browser.close();
process.exit(failed.length || errors.length ? 1 : 0);
