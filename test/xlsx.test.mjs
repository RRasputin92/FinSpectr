/* ============================================================================
   Тест чтения .xlsx: свой мини-ридер без зависимостей (ZIP + sharedStrings).
   Собираем архивы прямо в тесте — и с deflate (как настоящий Excel), и stored.
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
require('../src/engine.js');
require('../src/lib.js');
const L = globalThis.FinLib;

function makeZip(files, deflate) {
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const raw = Buffer.from(f.data, 'utf8');
    const body = deflate ? zlib.deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);
    central.push({ name, method, raw, body, offset });
    offset += local.length + name.length + body.length;
  }
  const cdStart = offset;
  const cd = [];
  for (const c of central) {
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(c.method, 10);
    head.writeUInt32LE(c.body.length, 20);
    head.writeUInt32LE(c.raw.length, 24);
    head.writeUInt16LE(c.name.length, 28);
    head.writeUInt32LE(c.offset, 42);
    cd.push(head, c.name);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(cd.reduce((s, b) => s + b.length, 0), 12);
  end.writeUInt32LE(cdStart, 16);
  return Buffer.concat([...parts, ...cd, end]);
}

const SHEET = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>
<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2"><v>1000</v></c><c r="D2"><v>1200.5</v></c></row>
<row r="3"><c r="A3" t="s"><v>6</v></c><c r="C3"><v>100</v></c></row>
<row r="4"><c r="A4" t="inlineStr"><is><t>2410</t></is></c><c r="B4" t="inlineStr"><is><t>Чистая прибыль &amp; прочее</t></is></c><c r="C4"><v>140</v></c></row>
<row r="5"><c r="D5"><v>5</v></c></row>
</sheetData></worksheet>`;

const STRINGS = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="7" uniqueCount="7">
<si><t>Код</t></si><si><t>Показатель</t></si><si><t>2024</t></si><si><t>2025</t></si>
<si><t>1150</t></si><si><t>Основные средства</t></si><si><t>x_amort</t></si>
</sst>`;

const xlsx = deflate => makeZip([
  { name: 'xl/workbook.xml', data: '<workbook/>' },
  { name: 'xl/sharedStrings.xml', data: STRINGS },
  { name: 'xl/worksheets/sheet1.xml', data: SHEET }
], deflate);

test('xlsx: deflate-архив читается, shared strings и числа на месте', async () => {
  const rows = await L.parseXlsx(xlsx(true));
  assert.equal(rows.length, 5, 'пять строк листа');
  assert.deepEqual(rows[0], ['Код', 'Показатель', '2024', '2025']);
  assert.deepEqual(rows[1].slice(0, 4), ['1150', 'Основные средства', '1000', '1200.5']);
  assert.equal(rows[2][0], 'x_amort');
  assert.equal(rows[2][2], '100', 'значение из второй колонки');
});

test('xlsx: inlineStr, сущности XML и пропущенные ячейки', async () => {
  const rows = await L.parseXlsx(xlsx(false));
  assert.equal(rows[3][0], '2410');
  assert.equal(rows[3][1], 'Чистая прибыль & прочее');
  assert.equal(rows[4][0], undefined, 'пустая A5 не сдвигает колонки');
  assert.equal(rows[4][3], '5', 'значение осталось в колонке D');
});

test('xlsx: пустая строка <si/> не сдвигает остальные строки книги', async () => {
  // Выгрузка ФНС держит в таблице строк пустые записи; раньше они выпадали,
  // и все тексты после них читались со сдвигом — кодов строк в книге не было.
  const strings = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">
<si/><si><t>Код</t></si><si><t>1150</t></si>
</sst>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>2</v></c></row>
</sheetData></worksheet>`;
  const book = makeZip([
    { name: 'xl/workbook.xml', data: '<workbook/>' },
    { name: 'xl/sharedStrings.xml', data: strings },
    { name: 'xl/worksheets/sheet1.xml', data: sheet }
  ], true);
  assert.deepEqual(await L.parseXlsx(book), [['Код', '1150']]);
});

test('xlsx: богатая ячейка inlineStr со сноской и самозакрытыми тегами', async () => {
  // Так выгружает ФНС: текст лежит кусками <r>, а в оформлении есть <rFont .../>
  // и <color ... />. Раньше ячейка обрывалась на первом "/>" и текст терялся.
  const sheet = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" s="2" t="inlineStr"></c><c r="B1" s="2" t="inlineStr"><is><r><rPr><rFont val="Times New Roman"/><color rgb="000000" /><sz val="12.0" /></rPr><t xml:space="preserve">На 31 декабря 2025 г.</t></r><r><rPr><vertAlign val="superscript" /></rPr><t xml:space="preserve">2</t></r></is></c><c r="C1"><v>0</v></c></row>
<row r="2"><c r="B2" s="6" t="inlineStr"><is><r><rPr><rFont val="Times New Roman"/><color rgb="000000" /></rPr><t xml:space="preserve">ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ &quot;КЛЕРК. РУ&quot;</t></r></is></c></row>
</sheetData></worksheet>`;
  const book = makeZip([
    { name: 'xl/workbook.xml', data: '<workbook/>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheet }
  ], true);
  const rows = await L.parseXlsx(book);
  assert.deepEqual(rows[0], ['', 'На 31 декабря 2025 г.2', '0']);
  assert.equal(rows[1][1], 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "КЛЕРК. РУ"');
});

test('xlsx: не архив — понятная ошибка', async () => {
  await assert.rejects(() => L.parseXlsx(Buffer.from('PK-нет, обычный текст')), /ZIP/);
});

test('xlsx: годы и коды совместимы с шаблоном CSV', async () => {
  const rows = await L.parseXlsx(xlsx(true));
  const head = rows[0];
  const yearCols = head.map((v, i) => ({ y: parseInt(v, 10), i })).filter(o => /^\d{4}$/.test(String(o.y)));
  assert.deepEqual(yearCols, [{ y: 2024, i: 2 }, { y: 2025, i: 3 }]);
  assert.equal(rows[1][yearCols[1].i], '1200.5');
});
/* ------------------------------------------------- отчётность ФНС / ГИР БО */

test('xlsx: книга читается по листам из workbook.xml', async () => {
  const strings = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">
<si><t>Сведения об организации</t></si><si><t>Бухгалтерский баланс</t></si><si><t>Выручка</t></si>
</sst>`;
  const sheet = row => `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${row}</sheetData></worksheet>`;
  const book = makeZip([
    { name: 'xl/workbook.xml', data: '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Сведения об организации" sheetId="1" r:id="rId1"/><sheet name="Бухгалтерский баланс" sheetId="2" r:id="rId2"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>' },
    { name: 'xl/sharedStrings.xml', data: strings },
    { name: 'xl/worksheets/sheet1.xml', data: sheet('<row r="1"><c r="A1" t="s"><v>0</v></c></row>') },
    { name: 'xl/worksheets/sheet2.xml', data: sheet('<row r="1"><c r="A1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>1500</v></c></row>') }
  ], true);
  const sheets = await L.parseXlsxBook(book);
  assert.deepEqual(sheets.map(s => s.name), ['Сведения об организации', 'Бухгалтерский баланс']);
  assert.equal(sheets[1].rows[1][0], 'Выручка');
  assert.equal(sheets[1].rows[1][1], '1500');
});

test('отчётность ФНС: реквизиты, годы и коды строк разложены по годам', () => {
  const book = [
    {
      name: 'Сведения об организации',
      rows: [
        ['', '', 'Полное наименование юридического лица', '', 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "КЛЕРК. РУ"'],
        ['', '', 'ИНН', '', '2312097520'],
        ['', '', 'КПП', '', '231001001'],
        ['', '', 'Код по ОКПО', '', '26989563'],
        ['', '', 'Организационно-правовая форма (по ОКОПФ)', '', '12300 Общества с ограниченной ответственностью'],
        ['', '', 'Местонахождение (адрес)', '', '350000, Краснодарский край, г. Краснодар, ул. Красноармейская, д. 55/1'],
        ['', '', 'Единица измерения', '', 'Тыс. руб.']
      ]
    },
    {
      name: 'Бухгалтерский баланс',
      rows: [
        ['', 'Пояснения', 'Наименование показателя', 'Код', 'На 31 декабря 2025 г.', 'На 31 декабря 2024 г.', 'На 31 декабря 2023 г.'],
        ['', '', 'Основные средства', '1150', '0', '-', '-'],
        ['', '', '', '', '', '0', '-'],
        ['', '', 'Финансовые вложения', '1170', '20 317', '21 867', '18 110'],
        ['', '', 'БАЛАНС', '1700', '12 345', '11 000', '10 000']
      ]
    },
    {
      name: 'Отчет о финансовых результатах',
      rows: [
        ['', 'Наименование показателя', 'Код', 'За 2025 г.', 'За 2024 г.'],
        ['', 'Выручка', '2110', '(1 500)', '9 500'],
        ['', 'Чистая прибыль', '2400', '700', '600']
      ]
    }
  ];
  const rep = L.parseReport(book);
  assert.deepEqual(rep.years, [2023, 2024, 2025]);
  assert.equal(rep.meta.inn, '2312097520');
  assert.match(rep.meta.name, /КЛЕРК/);
  assert.equal(rep.meta.kpp, '231001001');
  assert.equal(rep.meta.okpo, '26989563');
  assert.equal(rep.meta.form, 'ООО', 'ОКОПФ переводится в форму карточки');
  assert.equal(rep.meta.region, 'Краснодарский край', 'регион берётся из адреса');
  assert.match(rep.meta.address, /Красноармейская/);
  assert.equal(rep.meta.scale, 1000, 'единица измерения — множитель к рублям');
  assert.equal(rep.codes['1170'][2025], 20317, 'пробелы в числе убраны');
  assert.equal(rep.codes['1170'][2024], 21867);
  assert.equal(rep.codes['1170'][2023], 18110);
  assert.equal(rep.codes['1150'][2025], 0, 'ноль сохраняется');
  assert.equal(rep.codes['1150'][2024], undefined, 'прочерк не превращается в ноль');
  assert.equal(rep.codes['1700'][2024], 11000);
  assert.equal(rep.codes['2110'][2025], -1500, 'скобки — отрицательное значение');
  assert.equal(rep.codes['2400'][2024], 600);
  assert.ok(rep.forms >= 2);
});

test('отчётность ФНС: пустая книга не даёт кодов', () => {
  const rep = L.parseReport([{ name: 'Лист1', rows: [['что-то', 'без кодов']] }]);
  assert.deepEqual(rep.years, []);
  assert.deepEqual(rep.codes, {});
});
test('шаблон: лист «Сведения об организации» с годом не считается шаблоном', () => {
  const book = [
    { name: 'Сведения об организации', rows: [['', 'Отчетный год', '2025'], ['', 'ИНН', '2312097520']] },
    { name: 'Шаблон', rows: [['Код', 'Показатель', '2023', '2024'], ['1150', 'Основные средства', '100', '200']] }
  ];
  const tpl = L.parseTemplate(book);
  assert.equal(tpl.sheet, 'Шаблон', 'найден настоящий шаблон, а не служебный лист');
  assert.deepEqual(tpl.head.slice(0, 4), ['Код', 'Показатель', '2023', '2024']);
  assert.equal(tpl.rows.length, 1);
  assert.equal(L.parseTemplate([book[0]]), null, 'один служебный лист шаблоном не считается');
});

test('шаблон: нужен хотя бы один известный код', () => {
  const tpl = L.parseTemplate([{ name: 'Лист1', rows: [['Код', 'Показатель', '2024', '2025'], ['не код', 'что-то', '1', '2']] }]);
  assert.equal(tpl, null);
});

test('отчётность ФНС: подписи «31.12.2025» и код с апострофом', () => {
  const book = [{
    name: 'Баланс',
    rows: [
      ['Наименование показателя', 'Код', '31.12.2025', '31.12.2024'],
      ['Основные средства', "'1150", '0', '-'],
      ['Финансовые вложения', ' 1170 ', '20 317', '21 867']
    ]
  }];
  const rep = L.parseReport(book);
  assert.deepEqual(rep.years, [2024, 2025]);
  assert.equal(rep.codes['1170'][2025], 20317);
  assert.equal(rep.codes['1170'][2024], 21867);
  assert.equal(rep.codes['1150'][2025], 0);
});

test('отчётность ФНС: даты служебного листа не попадают в годы', () => {
  const book = [
    { name: 'Сведения об организации', rows: [['Дата формирования информации', '17.11.2026'], ['Дата выгрузки', '01.01.2020']] },
    { name: 'Баланс', rows: [['Код', 'На 31 декабря 2025 г.', 'На 31 декабря 2024 г.'], ['1600', '100', '90']] }
  ];
  const rep = L.parseReport(book);
  assert.deepEqual(rep.years, [2024, 2025]);
  assert.deepEqual(rep.sheets, ['Баланс']);
});
