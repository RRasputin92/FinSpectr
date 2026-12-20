/* ============================================================================
   ФинСпектр · сборка документации в PDF и DOCX
   ----------------------------------------------------------------------------
   npm run docs            — один сводный документ
   npm run docs:chapters   — свод плюс отдельные файлы по главам
   Читает README.md, docs/*.md и CHANGELOG.md, собирает документ с оглавлением,
   таблицами, кодом и скриншотами:
     dist/docs/FinSpectr-documentation.pdf   — через headless Chrome (Puppeteer)
     dist/docs/FinSpectr-documentation.docx  — через Word COM (Windows)
     dist/docs/chapters/01-readme.*          — по главе, с --chapters
   Промежуточный HTML и копии картинок остаются в dist/docs/ для отладки;
   HTML глав лежит там же (01-readme.html), поэтому пути к картинкам в нём те же,
   что в своде, и Word находит вставки из любой папки вывода.

   Разметка поддерживается ровно в том объёме, в каком она есть в главах:
   заголовки #..####, абзацы, списки (с одним уровнем вложенности), таблицы,
   блоки кода, картинки, ссылки, **жирный** и *курсив*.

   Скриншоты — PNG по ~1 МБ; в документы они идут JPEG (ширина ≤ 1440 px), иначе
   PDF и DOCX весят 11–12 МБ, хотя на странице картинка занимает 17 см.
   ========================================================================== */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, basename, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist', 'docs');
const NAME = 'FinSpectr-documentation';
const CHAPTERS_DIR = join(OUT, 'chapters');
const HTML_PATH = join(OUT, 'docs.html');
const PDF_PATH = join(OUT, NAME + '.pdf');
const DOCX_PATH = join(OUT, NAME + '.docx');

/* Отдельные файлы по главам — по флагу: свод остаётся основным артефактом,
   а главы нужны, когда документ отдают по частям. */
const SPLIT = process.argv.includes('--chapters');

/* Порядок чтения: от первого запуска к методике, затем эксплуатация.
   Якорь раздела — имя файла без расширения: quick-start.md → #quick-start. */
const DOCS = [
  'README.md',
  'docs/quick-start.md',
  'docs/user-guide.md',
  'docs/methodology.md',
  'docs/data.md',
  'docs/assistant.md',
  'docs/installer.md',
  'docs/development.md',
  'docs/reference.md',
  'docs/glossary.md',
  'CHANGELOG.md'
].map(file => ({ file, id: basename(file, '.md').toLowerCase() }));

const read = p => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const quotes = s => String(s).replace(/"/g, '&quot;');
const PKG = JSON.parse(read('package.json')); // версия приложения — на титуле

/* Картинка печатается шириной 640 px (≈17 см), так что 1440 px — запас 2×
   для печати; JPEG качества 82 на таком уменьшении текст остаётся чётким.
   Высота вставки ограничена 900 px (≈24 см): вертикальный скриншот телефона
   780×1688 иначе не влезает в лист A4. */
const IMG_WIDTH = 1440;
const IMG_QUALITY = 0.82;
const IMG_BOX = [640, 900];
const imgOut = rel => rel.replace(/\.png$/i, '.jpg');

/* Ссылки и картинки в главах относительны файлу главы: docs/user-guide.md +
   ../shots/10.png → shots/10.png. Отдельных .md-файлов в PDF/DOCX нет, поэтому
   ссылка на главу свода превращается в якорь, а ссылка на файл вне свода
   (LICENSE, шаблон главы) остаётся текстом. Оглавление пакета docs/README.md
   в свод не входит — вместо него ссылка ведёт на «Содержание». */
const DOC_BY_PATH = new Map(DOCS.map(d => [d.file, d.id]).concat([['docs/README.md', 'toc']]));
const relativeTo = (fromFile, ref) => posix.normalize(posix.join(posix.dirname(fromFile), ref));

/* Какие якоря документ вообще содержит, решает набор путей: в своде это все
   главы, в отдельном файле — он сам и оглавление пакета. Всё остальное
   остаётся текстом: в главе переходу вести некуда. */
const ALL_LINKS = new Set(DOC_BY_PATH.keys());
const chapterLinks = doc => new Set([doc.file, 'docs/README.md']);

function linkHref(file, href, allow) {
  if (/^(https?:|mailto:|#)/i.test(href)) return href;
  const path = relativeTo(file, href.split('#')[0]);
  const id = allow.has(path) && DOC_BY_PATH.get(path);
  return id ? '#' + id : null;
}

/* Одна регулярка на всю строчную разметку: побеждает первое совпадение слева,
   поэтому код, картинки и ссылки не переразмечаются, а текст внутри жирного и
   курсива уходит в render повторно — так ссылка может быть жирной и наоборот. */
const INLINE_SRC = [
  '`([^`]+)`',                                            // код
  '!\\[([^\\]]*)\\]\\(([^)\\s]+)(?:\\s+"[^"]*")?\\)',      // картинка
  '\\[([^\\]]+)\\]\\(([^)\\s]+)(?:\\s+"[^"]*")?\\)',       // ссылка
  '\\*\\*([^*]+)\\*\\*',                                  // жирный
  '\\*([^*\\n]+)\\*'                                      // курсив
].join('|');

function render(text, ctx) {
  return text.replace(new RegExp(INLINE_SRC, 'g'), (m, code, alt, img, label, href, strong, em) => {
    if (code !== undefined) return '<code>' + code + '</code>';
    if (img !== undefined) {
      const src = imgOut(relativeTo(ctx.file, img));
      const size = ctx.dims.get(src);
      if (!size) throw new Error('картинка не обработана: ' + src);
      // Размеры в пикселях нужны Word: он берёт из HTML только атрибуты width/height.
      // Без height картинка растягивается до натуральных пикселей по высоте, а без
      // пары атрибутов вставляется в 1024 px и обрезается по правому краю страницы.
      const k = Math.min(IMG_BOX[0] / size.w, IMG_BOX[1] / size.h);
      return '<img src="' + quotes(src) + '" alt="' + quotes(alt) +
        '" width="' + Math.round(size.w * k) + '" height="' + Math.round(size.h * k) + '">';
    }
    if (label !== undefined) {
      const to = linkHref(ctx.file, href, ctx.allow);
      const inner = render(label, ctx);
      return to ? '<a href="' + quotes(to) + '">' + inner + '</a>' : inner;
    }
    return strong !== undefined ? '<strong>' + render(strong, ctx) + '</strong>'
      : '<em>' + render(em, ctx) + '</em>';
  });
}

const inline = (s, ctx) => render(esc(s), ctx);

const isHeading = l => /^#{1,6}\s+/.test(l);
const isFence = l => /^```/.test(l);
const isItem = l => /^(\s*)([-*]|\d+\.)\s+/.test(l);
const isRow = l => /^\s*\|/.test(l || '');
const isDelimiter = l => /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(l || '');
const isTable = (lines, i) => isRow(lines[i]) && isDelimiter(lines[i + 1]);
const isBlockStart = (lines, i) =>
  !lines[i].trim() || isFence(lines[i]) || isHeading(lines[i]) || isItem(lines[i]) || isTable(lines, i);

const cells = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

/* Список: уровни задаются отступом, смена маркера на том же уровне начинает
   новый список — Word иначе продолжит нумерацию предыдущего. */
function list(lines, start, ctx) {
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    if (m) {
      items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), text: m[3] });
      i++;
    } else if (/^\s{2,}\S/.test(lines[i]) && items.length) {
      items[items.length - 1].text += ' ' + lines[i].trim(); // перенос строки внутри пункта
      i++;
    } else {
      break;
    }
  }
  let html = '';
  const open = [];
  for (const it of items) {
    while (open.length && it.indent < open[open.length - 1].indent) html += '</' + open.pop().tag + '>';
    const tag = it.ordered ? 'ol' : 'ul';
    const top = open[open.length - 1];
    if (!top || it.indent > top.indent) {
      html += '<' + tag + '>';
      open.push({ indent: it.indent, tag });
    } else if (top.tag !== tag) {
      html += '</' + top.tag + '><' + tag + '>';
      top.tag = tag;
    }
    html += '<li>' + inline(it.text, ctx) + '</li>';
  }
  while (open.length) html += '</' + open.pop().tag + '>';
  return { html, end: i };
}

function mdToHtml(md, ctx) {
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    if (isFence(line)) {
      const lang = line.slice(3).trim();
      const buf = [];
      for (i++; i < lines.length && !isFence(lines[i]); i++) buf.push(lines[i]);
      i++;
      out.push('<pre><code' + (lang ? ' class="lang-' + quotes(lang) + '"' : '') + '>' +
        esc(buf.join('\n')) + '</code></pre>');
      continue;
    }

    if (isHeading(line)) {
      const level = line.match(/^#+/)[0].length;
      const text = line.replace(/^#+\s+/, '').trim();
      const id = 'doc-' + ctx.id + '-h' + (ctx.headingSeq++);
      if (level === 1) ctx.title = ctx.title || text;
      if (level === 2) ctx.toc.push({ id, text });
      out.push('<h' + level + ' id="' + id + '">' + inline(text, ctx) + '</h' + level + '>');
      i++;
      continue;
    }

    if (isTable(lines, i)) {
      const head = cells(lines[i]);
      i += 2;
      const rows = [];
      while (isRow(lines[i])) rows.push(cells(lines[i++]));
      out.push('<table><thead><tr>' + head.map(c => '<th>' + inline(c, ctx) + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + r.map(c => '<td>' + inline(c, ctx) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table>');
      continue;
    }

    if (isItem(line)) {
      const block = list(lines, i, ctx);
      out.push(block.html);
      i = block.end;
      continue;
    }

    const para = [];
    while (i < lines.length && !isBlockStart(lines, i)) para.push(lines[i++].trim());
    out.push('<p>' + inline(para.join(' '), ctx) + '</p>');
  }
  return out.join('\n');
}

const STYLE = `
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1b2430; }
  h1, h2, h3, h4 { color: #14213d; page-break-after: avoid; }
  h1 { font-size: 20pt; margin: 0 0 12px; padding-bottom: 6px; border-bottom: 2px solid #2f6fed; page-break-before: always; }
  h2 { font-size: 14pt; margin: 20px 0 8px; }
  h3 { font-size: 12pt; margin: 16px 0 6px; }
  h4 { font-size: 11pt; margin: 12px 0 4px; }
  p { margin: 0 0 9px; }
  ul, ol { margin: 6px 0 10px 22px; padding: 0; }
  li { margin: 3px 0; }
  a { color: #1f5fbf; text-decoration: none; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 14px; font-size: 9pt; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #b9c4d3; padding: 4px 6px; vertical-align: top; text-align: left; }
  th { background: #eef3fb; }
  code { font-family: Consolas, "Courier New", monospace; font-size: 9pt; background: #f2f4f7; padding: 0 3px; border-radius: 3px; }
  pre { background: #f5f7fa; border: 1px solid #d6dee8; border-radius: 4px; padding: 8px 10px; margin: 8px 0 12px; page-break-inside: avoid; }
  pre code { background: none; padding: 0; white-space: pre-wrap; word-break: break-word; }
  img { display: block; max-width: 100%; height: auto; margin: 10px auto 14px; page-break-inside: avoid; }
  .title-page { page-break-after: always; padding-top: 55mm; text-align: center; }
  .title-page h1 { border: 0; page-break-before: avoid; font-size: 32pt; margin-bottom: 8px; }
  .title-page .sub { font-size: 14pt; color: #4b5b72; margin-bottom: 40mm; }
  .title-page .meta { font-size: 10pt; color: #6b7a90; line-height: 1.9; }
  .toc { page-break-after: always; }
  .toc h1 { page-break-before: avoid; }
  .toc-doc { margin: 9px 0 4px; font-weight: 600; }
  .toc-sub { margin: 1px 0 1px 14px; font-weight: 400; font-size: 9.5pt; }
`;

/* PNG → JPEG силами самого Chrome: отдельный кодировщик картинок в зависимостях
   не нужен, а браузер всё равно запускается для PDF. Фон заливается белым —
   у скриншотов со скруглёнными углами прозрачность иначе станет чёрной. */
async function encodeImage(page, from, to) {
  await page.setContent('<img src="data:image/png;base64,' + readFileSync(from).toString('base64') + '">');
  const dataUrl = await page.evaluate(async (maxWidth, quality) => {
    const img = document.images[0];
    await img.decode();
    const k = Math.min(1, maxWidth / img.naturalWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { url: canvas.toDataURL('image/jpeg', quality), w: canvas.width, h: canvas.height };
  }, IMG_WIDTH, IMG_QUALITY);
  writeFileSync(to, Buffer.from(dataUrl.url.slice(dataUrl.url.indexOf(',') + 1), 'base64'));
  return { w: dataUrl.w, h: dataUrl.h };
}

/* Все картинки глав за один проход: сначала собираем ссылки из Markdown, затем
   кодируем. В результате известны пиксельные габариты для вставки в HTML, а
   свод и отдельные главы переиспользуют одни и те же JPEG. */
async function assets(page) {
  const refs = new Set();
  for (const doc of DOCS) {
    for (const m of read(doc.file).matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) refs.add(relativeTo(doc.file, m[1]));
  }
  const dims = new Map();
  let sourceBytes = 0;
  for (const rel of refs) {
    const from = join(ROOT, rel);
    if (!existsSync(from)) throw new Error('нет картинки: ' + rel);
    const to = join(OUT, imgOut(rel));
    mkdirSync(dirname(to), { recursive: true });
    dims.set(imgOut(rel), await encodeImage(page, from, to));
    sourceBytes += readFileSync(from).length;
  }
  const dir = join(OUT, 'shots');
  const outBytes = existsSync(dir)
    ? readdirSync(dir).reduce((n, f) => n + readFileSync(join(dir, f)).length, 0)
    : 0;
  console.log('Картинки: ' + refs.size + ' → ' + (outBytes / 1048576).toFixed(1) +
    ' МБ (было ' + (sourceBytes / 1048576).toFixed(1) + ' МБ)');
  return dims;
}

/* Заголовок h1 даёт имя главы, h2 — её оглавление. Глава рендерится отдельно
   для свода и для своего файла: набор внутренних ссылок у них разный, а якоря
   и картинки — одни и те же, поэтому HTML совпадает везде, кроме ссылок. */
function renderDoc(doc, dims, allow) {
  const ctx = { id: doc.id, file: doc.file, title: '', toc: [], dims, headingSeq: 0, allow };
  const html = mdToHtml(read(doc.file), ctx);
  return { id: doc.id, html, title: ctx.title || doc.id, items: ctx.toc };
}

const section = part => '<section class="doc" id="' + part.id + '">\n' + part.html + '\n</section>';

// Оглавление без списков: в заголовках уже есть свои номера («1. Запуск»),
// а <ol>/<ul> в Word дали бы лишнюю нумерацию или маркеры. Отступы — inline,
// чтобы Word перенёс их из HTML без потерь.
const tocList = parts => parts.map(d =>
  '<div class="toc-doc" style="margin:9px 0 4px;font-weight:600"><a href="#' + d.id + '">' + esc(d.title) + '</a>' +
  d.items.map(t => '<div class="toc-sub" style="margin:1px 0 1px 14px;font-size:9.5pt">' +
    '<a href="#' + t.id + '">' + esc(t.text) + '</a></div>').join('') +
  '</div>').join('\n');

/* Титул, оглавление и оформление у свода и у глав — из одной функции, поэтому
   отдельная глава выглядит так же, как соответствующая страница свода. */
function docHtml({ title, sub, note, parts, body }) {
  return '<!doctype html>\n<html lang="ru"><head><meta charset="utf-8">' +
    '<title>' + esc(title) + '</title><style>' + STYLE + '</style></head><body>' +
    '<div class="title-page"><h1>ФинСпектр</h1><div class="sub">' + esc(sub) + '</div>' +
    '<div class="meta">Версия приложения ' + esc(PKG.version) + '<br>Собрано ' + new Date().toISOString().slice(0, 10) +
    '<br>' + esc(note) + '</div></div>' +
    '<nav class="toc" id="toc"><h1>Содержание</h1>' + tocList(parts) + '</nav>' +
    '<main>' + body + '</main></body></html>';
}

/* Возвращает список документов сборки: HTML для печати, PDF и DOCX для него.
   Свод идёт первым, главы — за ним. */
async function build(page) {
  // Старые копии картинок не должны смешиваться с новыми: до этого здесь лежали PNG.
  rmSync(join(OUT, 'shots'), { recursive: true, force: true });
  rmSync(CHAPTERS_DIR, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  // HTML глав прошлой сборки: они названы `NN-глава.html`, поэтому обычный
  // `npm run docs` не оставляет в папке файлов, которых в наборе больше нет.
  for (const name of readdirSync(OUT)) if (/^\d\d-.*\.html$/.test(name)) rmSync(join(OUT, name));

  const dims = await assets(page);
  const parts = DOCS.map(doc => renderDoc(doc, dims, ALL_LINKS));

  writeFileSync(HTML_PATH, docHtml({
    title: 'ФинСпектр — документация',
    sub: 'Документация рабочего места финансового аналитика',
    note: 'PDF и DOCX из Markdown-источников',
    parts,
    body: parts.map(section).join('\n')
  }), 'utf8');
  console.log('HTML: ' + HTML_PATH);
  const jobs = [{ html: HTML_PATH, pdf: PDF_PATH, docx: DOCX_PATH }];

  if (!SPLIT) return jobs;

  mkdirSync(CHAPTERS_DIR, { recursive: true });
  DOCS.forEach(function (doc, i) {
    // Номер в имени держит порядок чтения глав и в проводнике.
    const part = renderDoc(doc, dims, chapterLinks(doc));
    const stem = String(i + 1).padStart(2, '0') + '-' + part.id;
    const html = join(OUT, stem + '.html');
    writeFileSync(html, docHtml({
      title: 'ФинСпектр — ' + part.title,
      sub: 'Документация · ' + part.title,
      note: 'Отдельная глава свода документации',
      parts: [part],
      body: section(part)
    }), 'utf8');
    jobs.push({ html, pdf: join(CHAPTERS_DIR, stem + '.pdf'), docx: join(CHAPTERS_DIR, stem + '.docx') });
  });
  console.log('Главы: ' + DOCS.length + ' шт. → ' + CHAPTERS_DIR);
  return jobs;
}

async function pdf(page, html, out) {
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
  await page.pdf({
    path: out,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: '<div style="width:100%;font-size:8px;color:#7a8798;text-align:center;padding:0 14mm;">' +
      'ФинСпектр · документация · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    margin: { top: '18mm', right: '16mm', bottom: '18mm', left: '16mm' }
  });
  console.log('PDF:  ' + out);
}

/* Word открывает и сохраняет все документы одним окном: запуск Word на каждый
   файл — это десятки секунд и забытые процессы word.exe. Вызовы Export-Html
   дописываются между началом try и его finally. */
const WORD_SCRIPT = `$ErrorActionPreference = 'Stop'

function Export-Html($html, $docx) {
  $doc = $word.Documents.Open($html, $false, $true)
  $doc.PageSetup.PaperSize = 7
  $doc.PageSetup.TopMargin = 51
  $doc.PageSetup.BottomMargin = 51
  $doc.PageSetup.LeftMargin = 45
  $doc.PageSetup.RightMargin = 45
  # HTML-картинки Word подключает ссылками; вкладываем их в .docx, чтобы файл был самодостаточным.
  foreach ($shape in $doc.InlineShapes) {
    if ($shape.Type -eq 4) {
      $shape.LinkFormat.SavePictureWithDocument = $true
      # Разрываем ссылку на файл: иначе .docx без папки shots/ покажет пустые места.
      $shape.LinkFormat.BreakLink()
    }
  }
  if (Test-Path $docx) { Remove-Item $docx -Force }
  $doc.SaveAs2($docx, 16)
  $doc.Close($false)
}

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$word.AutomationSecurity = 3
try {`;

const WORD_END = `} finally {
  $word.Quit()
}`;

function docx(jobs) {
  if (process.platform !== 'win32') throw new Error('DOCX собирается через Word COM и доступен только на Windows');
  const ps1 = join(OUT, 'word-export.ps1');
  // Пути только ASCII, сам файл — UTF-8 с BOM: иначе PowerShell 5 читает
  // кириллицу в комментариях как ANSI.
  const q = p => "'" + p.replace(/'/g, "''") + "'";
  const calls = jobs.map(job => '  Export-Html ' + q(job.html) + ' ' + q(job.docx)).join('\n');
  writeFileSync(ps1, '\uFEFF' + [WORD_SCRIPT, calls, WORD_END].join('\n').replace(/\n/g, '\r\n'), 'utf8');
  const run = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error('Word COM: ' + (run.stderr || run.stdout || 'код ' + run.status).trim());
  for (const job of jobs) console.log('DOCX: ' + job.docx);
}

const started = Date.now();
const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH ||
  (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined);
const browser = await puppeteer.launch({ headless: true, executablePath, args: ['--allow-file-access-from-files'] });
let jobs;
try {
  const page = await browser.newPage();
  jobs = await build(page);
  for (const job of jobs) await pdf(page, job.html, job.pdf);
} finally {
  await browser.close();
}
docx(jobs);
console.log('Готово за ' + ((Date.now() - started) / 1000).toFixed(1) + ' с');
