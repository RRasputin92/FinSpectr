/* ==========================================================================
   ФинСпектр · интерфейс рабочего места аналитика
   ========================================================================== */
(function () {
  'use strict';
  const E = window.FinEngine, L = window.FinLib, FSN = window.FinSensitivity, SCEN = window.FinScenario, ASH = window.FinAssistant;
  const CM = window.FinCellMath;   // разбор арифметики в ячейке — src/cellmath.js
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const h = L.esc, fmt = L.fmt, P = () => L.PAL;
  // Склонение: plural(5, ['период', 'периода', 'периодов']) → 'периодов'
  const plural = (n, forms) => { const a = Math.abs(n) % 100, b = a % 10; return forms[a > 10 && a < 20 ? 2 : b === 1 ? 0 : (b >= 2 && b <= 4 ? 1 : 2)]; };
  const normTitle = n => n ? 'Изменено: ' + n + ' · настроить' : 'Настроить пороги';
  const STORE_KEY = 'finspectr.workspace.v1';
  // Сюда при нечитаемом снимке складывается исходная строка localStorage,
  // чтобы демо-данные не затёрли его безвозвратно.
  const STORE_BACKUP_KEY = 'finspectr.workspace.v1.unreadable';
  let loadIssue = null;
  // Компании, которые не удалось восстановить из снимка: показываем один раз при старте.
  let loadDropped = null, loadRaw = null;

  /* ---------------------------------------------------------------- сценарий */
  // Реестр рычагов и пересчёт живут в src/scenario.js: оттуда же их берут
  // золотые тесты. Здесь остаются привычные имена и привязка к состоянию:
  // значения, подписи и диапазоны рычагов не меняются.
  const SC_LEVERS = SCEN.SC_LEVERS, SC_DEFAULT = SCEN.SC_DEFAULT, SC_HINT = SCEN.SC_HINT;
  const scNeutral = SCEN.scNeutral, scDefaults = SCEN.scDefaults, scSummary = SCEN.scSummary;
  const scActive = sc => SCEN.scActive(sc || S.params.scenario);

  /* ------------------------------------------- библиотека сценариев */
  // Именованные сценарии живут отдельным ключом: они не зависят от компаний
  // и переживают сброс рабочего места. Снимок рабочего места их не хранит.
  const SCEN_KEY = 'finspectr.scenarios.v1';
  let namedScen = [];
  function loadNamed() {
    try {
      const d = JSON.parse(localStorage.getItem(SCEN_KEY) || 'null');
      const list = Array.isArray(d) ? d : (d && Array.isArray(d.scenarios) ? d.scenarios : []);
      namedScen = list.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && s.levers && typeof s.levers === 'object')
        .map(s => ({ id: s.id, name: s.name.slice(0, 60), levers: SCEN.sanitizeLevers(s.levers), savedAt: s.savedAt || null }));
    } catch (e) { namedScen = []; }
  }
  function persistNamed() {
    try { localStorage.setItem(SCEN_KEY, JSON.stringify({ version: 1, scenarios: namedScen })); }
    catch (e) { toast('Не удалось сохранить сценарии: ' + e.message, 'bad'); }
  }
  function saveNamedScenario() {
    if (!scActive()) { toast('Все рычаги в нейтральных значениях — сохранять нечего', 'info'); return; }
    const box = $('#scenName');
    const name = ((box && box.value) || '').trim().slice(0, 60) || 'Сценарий без названия';
    const dupe = namedScen.find(s => s.name.toLowerCase() === name.toLowerCase());
    const levers = scDefaults();
    SC_LEVERS.forEach(l => { levers[l.key] = S.params.scenario[l.key]; });
    if (dupe) { dupe.levers = levers; dupe.savedAt = new Date().toISOString(); }
    else namedScen.push({ id: 'sc' + Date.now(), name: name, levers: levers, savedAt: new Date().toISOString() });
    persistNamed(); renderMain();
    toast('Сценарий «' + name + '» ' + (dupe ? 'обновлён' : 'сохранён'), 'good');
  }
  function applyNamedScenario(id) {
    const s = namedScen.find(x => x.id === id); if (!s) return;
    S.params.scenario = SCEN.sanitizeLevers(s.levers);
    REV++; save(); render();
    toast('Применён сценарий «' + s.name + '»', 'info');
  }
  function deleteNamedScenario(id) {
    namedScen = namedScen.filter(x => x.id !== id);
    persistNamed(); renderMain(); toast('Сценарий удалён', 'info');
  }
  function exportNamedScenarios() {
    if (!namedScen.length) { toast('Список сценариев пуст', 'info'); return; }
    const payload = { version: 1, exported: new Date().toISOString(), scenarios: namedScen };
    L.download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), 'finspectr-scenarios.json');
    toast('Сценарии выгружены в JSON', 'good');
  }
  function importNamedScenarios() {
    pickFile('.json', function (buf) {
      let d = null;
      try { d = JSON.parse(L.decodeText(buf)); } catch (e) { throw new Error('Файл не является корректным JSON'); }
      const list = Array.isArray(d) ? d : (d && Array.isArray(d.scenarios) ? d.scenarios : null);
      if (!list) throw new Error('Это не файл сценариев ФинСпектр');
      let added = 0, updated = 0;
      list.forEach(function (raw, i) {
        if (!raw || typeof raw.name !== 'string' || !raw.levers || typeof raw.levers !== 'object') return;
        const name = raw.name.trim().slice(0, 60) || 'Сценарий';
        const levers = SCEN.sanitizeLevers(raw.levers);
        const dupe = namedScen.find(s => s.name.toLowerCase() === name.toLowerCase());
        if (dupe) { dupe.levers = levers; updated++; return; }
        let id = typeof raw.id === 'string' && raw.id ? raw.id : 'sc' + Date.now() + i;
        if (namedScen.some(s => s.id === id)) id = 'sc' + Date.now() + i;
        namedScen.push({ id: id, name: name, levers: levers, savedAt: raw.savedAt || null });
        added++;
      });
      persistNamed(); renderMain();
      toast('Импорт сценариев: добавлено ' + added + ', обновлено ' + updated, added + updated ? 'good' : 'bad');
    });
  }
  loadNamed();

  /* ------------------------------------------------------------------ состояние */
  const S = {
    companies: [], params: E.defaultParams(), activeId: null, view: 'dashboard', yearIdx: 0,
    ui: {
      search: '', sort: 'rating', filter: 'all', industry: 'all', selected: [],
      savedViews: [], ratioSearch: '', ratioGroup: 'all', ratioStatus: 'all', ratioSort: 'group',
      ratioMode: 'table', ratioOpen: null, stmtSection: 'p1', riskSel: ['altman5', 'taffler', 'irkutsk'],
      dashRatio: 'ctl', structMode: 'pass', standard: 'rsbu', report: { charts: true, appendix: true, recs: true, fact: false },
      mgmtDupont: { margin: 100, turn: 100, lev: 100 }, mgmtForecast: 'sales', mgmtMethod: 'trend', mgmtHorizon: 3
    },
    undo: [], redo: [], dragId: null, cmdkSel: 0, cmdkItems: [], trash: []
  };
  S.params.scenario = scDefaults();
  let REV = 0;
  let lastEditedCell = ''; // ключ ячейки, для которой уже взят snapshot
  let gridAnchor = null;   // начало прямоугольника выделения в формах отчётности
  // Позиция в формах отчётности — память сеанса, а не данные: в S её не кладём,
  // поэтому в рабочее место и снимки истории она не попадает.
  const gridMemory = { field: '', key: '', scrollTop: 0 };
  const memo = new Map();
  // Чувствительность дороже обычного анализа: сетка 5×5 и tornado — это
  // около сорока пересчётов, поэтому результат живёт до смены сценария.
  const sensMemo = new Map();

  const VIEWS = [
    { id: 'dashboard', name: 'Обзор', icon: 'grid' },
    { id: 'statements', name: 'РСБУ', icon: 'table' },
    { id: 'standards', name: 'МСФО', icon: 'book' },
    { id: 'economics', name: 'Экономика', icon: 'pulse' },
    { id: 'management', name: 'Управление', icon: 'sliders' },
    { id: 'ratios', name: 'Показатели', icon: 'chart' },
    { id: 'risk', name: 'Риск', icon: 'shield' },
    { id: 'report', name: 'Отчёт', icon: 'doc' },
    { id: 'assistant', name: 'Ассистент', icon: 'sparkle' }
  ];
  const DEFAULT_VIEWS = [
    { id: 'v_all', name: 'Все компании', ui: { filter: 'all', industry: 'all', search: '', sort: 'rating' }, fixed: true },
    { id: 'v_risk', name: 'Зона риска', ui: { filter: 'risk', industry: 'all', search: '', sort: 'rating' }, fixed: true },
    { id: 'v_star', name: 'Избранные', ui: { filter: 'star', industry: 'all', search: '', sort: 'name' }, fixed: true },
    { id: 'v_big', name: 'Крупные > 300 млн', ui: { filter: 'big', industry: 'all', search: '', sort: 'revenue' }, fixed: true }
  ];

  /* --------------------------------------------------------------- утилиты */
  const uid = () => 'c' + Math.random().toString(36).slice(2, 9);
  const active = () => S.companies.find(c => c.id === S.activeId) || S.companies[0] || null;
  const paramsSig = () => JSON.stringify(S.params);
  const dec = () => S.params.decimals;
  const units = () => S.params.units;
  const money = (v, d) => fmt(L.toUnits(v, 'thous', units()), d === undefined ? 0 : d);
  const moneyU = () => L.unitName('thous', units());
  // Подписи пропущенных строк в пометках о полноте: «1250 · Денежные средства».
  const missText = list => list.map(x => E.COMPLETENESS.labelOf(x)).join('; ');
  // Неполные данные не выдаются за проверенные: зона, класс и число — справочные.
  const MISS = 'неполные данные';
  const missTitle = list => 'Не заполнено: ' + missText(list);
  // Модели без полных данных не выдают зону и не голосуют — считаем их отдельно.
  const riskStats = function (a) {
    const full = a.models.filter(m => !m.partial);
    return { full: full, bad: full.filter(m => m.zone === 0).length, skipped: a.models.length - full.length };
  };
  // Одно форматирование числовых колонок для таблиц и вопросов ассистенту:
  // деньги — целыми, коэффициенты — с выбранной точностью.
  const unitFmt = (v, unit) => v == null || !isFinite(v) ? '—' : fmt(L.toUnits(v, unit, units()), unit === 'thous' || unit === 'rub' ? 0 : dec());
  const unitText = (v, unit) => v == null || !isFinite(v) ? '—' : unitFmt(v, unit) + ' ' + L.unitName(unit, units());
  const signedFmt = (v, unit) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + unitFmt(v, unit);
  const signedMoney = v => (v > 0 ? '+' : '') + money(v);
  // Прошлый год строки — только для подсказки: число или null (нет года/значения).
  function prevNumber(c, yi, field, key) {
    const y = yi > 0 ? c.years[yi - 1] : null;
    const raw = y ? (field === 'code' ? y.data[key] : (y.extra || {})[key]) : undefined;
    return raw === undefined || raw === null || raw === '' || !isFinite(Number(raw)) ? null : Number(raw);
  }
  // Подсказка в текущих единицах: текст для placeholder и title, не данные.
  const prevHint = v => (v === null ? '' : money(v));
  const clone = o => JSON.parse(JSON.stringify(o));

  function snapshot(label) {
    // Параметры тоже в снимке: иначе «сброс параметров» отменяется только формально.
    S.undo.push({ label: label, companies: clone(S.companies), activeId: S.activeId, yearIdx: S.yearIdx, params: clone(S.params) });
    if (S.undo.length > 40) S.undo.shift();
    S.redo.length = 0;
  }
  // quiet — шаг истории без тоста: переход по списку сам покажет итог.
  function undo(quiet) {
    if (!S.undo.length) return quiet || toast('Нечего отменять', 'info');
    const st = S.undo.pop();
    S.redo.push({ label: st.label, companies: clone(S.companies), activeId: S.activeId, yearIdx: S.yearIdx, params: clone(S.params) });
    S.companies = st.companies; S.activeId = st.activeId; S.yearIdx = st.yearIdx;
    if (st.params) S.params = st.params;
    lastEditedCell = '';
    REV++; save(); render(); if (!quiet) toast('Отменено: ' + st.label, 'good');
  }
  function redo(quiet) {
    if (!S.redo.length) return quiet || toast('Нечего повторять', 'info');
    const st = S.redo.pop();
    S.undo.push({ label: st.label, companies: clone(S.companies), activeId: S.activeId, yearIdx: S.yearIdx, params: clone(S.params) });
    S.companies = st.companies; S.activeId = st.activeId; S.yearIdx = st.yearIdx;
    if (st.params) S.params = st.params;
    lastEditedCell = '';
    REV++; save(); render(); if (!quiet) toast('Повторено: ' + st.label, 'good');
  }

  // Нативная отмена текста нужна только вне ячеек отчётности: в ячейках историю
  // ведёт приложение, поэтому сразу после вставки из Excel Ctrl+Z снимает всю
  // вставку одним шагом, а не пустой стек браузера.
  function nativeUndoField() {
    const el = document.activeElement;
    // SELECT в списке нет: в выпадающем списке нечего отменять нативно, а фокус
    // в нём (например, на «Единицах файла» в окне импорта) глушил Ctrl+Z.
    return /^(INPUT|TEXTAREA)$/.test(el.tagName) && !el.classList.contains('cell');
  }

  /* ---------------------------------------------------------- история действий */
  // В S.undo лежат состояния «до шага», ярлык шага — в самом снимке. Поповер у кнопок
  // истории в шапке показывает шаги; клик откатывает к состоянию перед выбранным.
  function histToggle(btn) {
    const pop = $('#histPop');
    if (!pop.hidden && pop.dataset.kind === btn.dataset.kind) { histClose(true); return; }
    // Ширину и левый край считаем от шапки: на 390 px поповер должен влезть целиком.
    const box = $('#hist').getBoundingClientRect();
    const w = Math.min(304, window.innerWidth - 24);
    const left = Math.min(Math.max(12, box.right - w), window.innerWidth - 12 - w);
    pop.style.width = w + 'px';
    pop.style.left = Math.round(left - box.left) + 'px';
    pop.dataset.kind = btn.dataset.kind;
    pop.hidden = false;
    $('#histUndo').setAttribute('aria-expanded', String(btn.dataset.kind === 'undo'));
    $('#histRedo').setAttribute('aria-expanded', String(btn.dataset.kind === 'redo'));
    histRender();
    const first = pop.querySelector('.hp-row');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function histClose(back) {
    const pop = $('#histPop');
    if (pop.hidden) return false;
    pop.hidden = true; pop.dataset.kind = '';
    $('#histUndo').setAttribute('aria-expanded', 'false');
    $('#histRedo').setAttribute('aria-expanded', 'false');
    if (back) $('#histUndo').focus();
    return true;
  }
  function histRender() {
    const pop = $('#histPop');
    if (pop.hidden) return;
    const rows = function (list, kind) {
      return list.map(function (st, i) {
        return '<button class="hp-row" role="menuitem" data-act="hist-step" data-kind="' + kind + '" data-n="' + i + '">' +
          '<span class="hp-i" aria-hidden="true">' + (kind === 'undo' ? '↶' : '↷') + '</span>' +
          '<span class="hp-t">' + h(st.label) + '</span></button>';
      }).join('');
    };
    const undoList = S.undo.slice().reverse(), redoList = S.redo.slice().reverse();
    const backups = backupsRead();
    const backupRows = backups.slice(0, 8).map(function (b) {
      return '<button class="hp-row" role="menuitem" data-act="open-backup" data-at="' + h(b.at) + '">' +
        '<span class="hp-i" aria-hidden="true">' + (b.pinned ? '📌' : '⟲') + '</span>' +
        '<span class="hp-t">' + h(b.name || b.label) + ' · ' + backupStamp(b.at) + '</span></button>';
    }).join('');
    pop.innerHTML = '<div class="hp-head">История действий</div>' +
      (redoList.length ? '<div class="hp-sec">Впереди</div>' + rows(redoList, 'redo') : '') +
      (undoList.length ? '<div class="hp-sec">Сделано</div>' + rows(undoList, 'undo') : '') +
      (!undoList.length && !redoList.length ? '<div class="hp-empty">Пока пусто: правки появятся здесь.</div>' : '') +
      (backups.length ? '<div class="hp-sec">Резервные копии</div>' + backupRows : '') +
      '<div class="hp-sec">Журнал и корзина</div>' +
      '<button class="hp-row" role="menuitem" data-act="open-journal"><span class="hp-i" aria-hidden="true">✎</span>' +
        '<span class="hp-t">Журнал изменений · ' + journal.length + '</span></button>' +
      '<button class="hp-row" role="menuitem" data-act="open-trash"><span class="hp-i" aria-hidden="true">🗑</span>' +
        '<span class="hp-t">Корзина · ' + trashCount() + '</span></button>' +
      '<button class="hp-row" role="menuitem" data-act="checkpoint"><span class="hp-i" aria-hidden="true">📌</span>' +
        '<span class="hp-t">Сохранить контрольную точку</span></button>' +
      '<div class="hp-foot">Клик по шагу — вернуться к состоянию до него, по копии — сравнить и восстановить · Esc — закрыть</div>' +
      '<div class="hp-store" id="hpStore">' + backupsBudget() + '</div>';
    updateStoreBudget();
  }
  function histJump(kind, n) {
    const steps = n + 1;
    const list = (kind === 'undo' ? S.undo : S.redo).slice().reverse();
    const label = list[n] && list[n].label;
    for (let i = 0; i < steps; i++) { if (kind === 'undo') undo(true); else redo(true); }
    histRender();
    if (!$('#histPop').hidden) ($('#histPop').querySelector('.hp-row') || $('#histPop')).focus();
    if (label) toast((kind === 'undo' ? 'Откат: ' : 'Возврат: ') + steps + ' ' + plural(steps, ['шаг', 'шага', 'шагов']) + ' · ' + label, 'good');
  }

  let saveTimer = null;
  let ratioSearchTimer = null;
  // Индикатор в подвале портфеля: «Сохраняем…» → «Сохранено в 14:32».
  function saveState(state, text) {
    const box = $('#saveState');
    if (!box) return;
    box.dataset.state = state;
    $('#saveStateText').textContent = text;
  }
  function save() {
    saveState('pending', 'Сохраняем…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 220);
  }
  function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        companies: S.companies, params: S.params, activeId: S.activeId,
        savedViews: S.ui.savedViews, view: S.view, yearIdx: S.yearIdx, trash: S.trash
      }));
      const d = new Date();
      saveState('saved', 'Сохранено в ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2));
    } catch (e) {
      // Приватный режим: работаем в памяти, но пользователь должен это видеть.
      saveState('failed', 'Сохранение недоступно');
    }
  }
  // Уход со страницы и скрытие вкладки не ждут таймера: иначе последние
  // набранные цифры терялись.
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') saveNow();
  });
  // Приводит параметры из внешнего проекта к допустимым значениям: битое число
  // десятичных знаков раньше валило toLocaleString на каждом рендере.
  function sanitizeParams(raw) {
    const p = E.defaultParams();
    const src = (raw && typeof raw === 'object') ? raw : {};
    const n = function (v, min, max, dflt) {
      const x = (typeof v === 'number') ? v : parseFloat(v);
      return isFinite(x) ? Math.min(max, Math.max(min, x)) : dflt;
    };
    p.taxRate = n(src.taxRate, 0, 35, p.taxRate);
    p.wacc = n(src.wacc, 0, 100, p.wacc);
    p.inflation = n(src.inflation, -50, 100, p.inflation);
    p.fixedShare = n(src.fixedShare, 0, 95, p.fixedShare);
    p.decimals = Math.round(n(src.decimals, 0, 4, p.decimals));
    p.units = src.units === 'million' ? 'million' : 'thousand';
    p.fedorovaScale = src.fedorovaScale === 'percent' ? 'percent' : 'shares';
    p.density = ['compact', 'cozy', 'wide'].indexOf(src.density) >= 0 ? src.density : p.density;
    p.theme = src.theme === 'dark' ? 'dark' : 'light';
    if (typeof src.sparks === 'boolean') p.sparks = src.sparks;
    if (typeof src.industryNorms === 'boolean') p.industryNorms = src.industryNorms;
    if (typeof src.compareIndustry === 'boolean') p.compareIndustry = src.compareIndustry;
    p.norms = (src.norms && typeof src.norms === 'object') ? src.norms : {};
    p.weights = {};
    Object.keys(E.GROUP_WEIGHTS).forEach(function (k) {
      p.weights[k] = n((src.weights || {})[k], 0, 40, E.GROUP_WEIGHTS[k]);
    });
    const sc = (src.scenario && typeof src.scenario === 'object') ? src.scenario : {};
    p.scenario = {};
    SC_LEVERS.forEach(function (l) { p.scenario[l.key] = n(sc[l.key], l.min, l.max, scNeutral(l)); });
    return p;
  }
  function keepBroken(raw, reason) {
    try { localStorage.setItem(STORE_BACKUP_KEY, raw); } catch (e) { /* места нет — оставляем снимок в основном ключе */ }
    loadIssue = reason;
    return false;
  }
  function downloadBackup() {
    try {
      const raw = localStorage.getItem(STORE_BACKUP_KEY);
      if (!raw) return toast('Резервная копия не найдена', 'info');
      L.download(new Blob([raw], { type: 'application/json' }), 'finspectr-backup-unreadable.json');
    } catch (e) { toast('Не удалось прочитать резервную копию: ' + e.message, 'bad'); }
  }
  function downloadRawSnapshot() {
    try {
      if (!loadRaw) return toast('Исходный снимок недоступен', 'info');
      L.download(new Blob([loadRaw], { type: 'application/json' }), 'finspectr-snapshot.json');
    } catch (e) { toast('Не удалось выгрузить снимок: ' + e.message, 'bad'); }
  }
  // Что именно не восстановилось при загрузке рабочего места.
  function loadDroppedMessage() {
    const names = loadDropped.slice(0, 3).map(n => '«' + n + '»').join(', ');
    const more = loadDropped.length > 3 ? ' и ещё ' + (loadDropped.length - 3) : '';
    return 'Не восстановлено компаний из снимка: ' + loadDropped.length + ' (' + names + more + '). ' +
      'У них нет периодов отчётности, поэтому они не загружены. Доступно компаний: ' + S.companies.length + '.';
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      let d = null;
      try { d = JSON.parse(raw); } catch (e) { return keepBroken(raw, 'JSON повреждён'); }
      const report = E.sanitizeCompaniesReport(d && d.companies);
      const companies = report.companies;
      if (!companies.length) return keepBroken(raw, 'в снимке нет компаний с периодами отчётности');
      loadDropped = report.dropped.length ? report.dropped : null;
      loadRaw = raw;
      S.companies = companies;
      S.params = sanitizeParams(d.params);
      S.activeId = companies.some(c => c.id === d.activeId) ? d.activeId : companies[0].id;
      S.ui.savedViews = Array.isArray(d.savedViews)
        ? d.savedViews.filter(v => v && typeof v.id === 'string' && typeof v.name === 'string' && v.ui && typeof v.ui === 'object')
        : [];
      S.view = d.view || 'dashboard'; S.yearIdx = d.yearIdx || 0;
      S.trash = Array.isArray(d.trash) ? d.trash.filter(t => t && t.at && Array.isArray(t.companies)).slice(0, TRASH_MAX) : [];
      return true;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------- анализ с кэшем */
  // Пересчёт года под сценарий — в модуле, чтобы его можно было проверять
  // золотыми числами без DOM. Параметры и сценарий берутся из состояния.
  function effective(co, idx, scenario) {
    return SCEN.effective(co, idx, S.params, scenario || S.params.scenario);
  }
  // Сценарий пересчитывает только отчётный год, поэтому годы после него
  // возвращаются к анализу как есть: выбор года меняет текущий год, а не
  // сокращает историю до него.
  function withHistory(co, idx, eff) {
    if (!co || idx >= co.years.length - 1) return eff;
    return Object.assign({}, eff, { years: eff.years.concat(co.years.slice(idx + 1)) });
  }
  function yearIndexOf(co, idx) {
    const i = Math.round(+idx || 0);
    return Math.min(Math.max(0, i), co.years.length - 1);
  }
  function analysisFor(co, idx) {
    if (!co) return null;
    const i = yearIndexOf(co, idx);
    const key = co.id + '|' + REV + '|' + i + '|' + paramsSig();
    if (memo.has(key)) return memo.get(key);
    if (memo.size > 120) memo.clear();
    const a = E.analyze(withHistory(co, i, effective(co, i)), S.params, i);
    memo.set(key, a);
    return a;
  }
  const A = () => { const c = active(); return c ? analysisFor(c, Math.min(S.yearIdx, c.years.length - 1)) : null; };
  // Отчёт собирается либо по активному сценарию, либо по факту отчётности:
  // второй вариант нужен, чтобы docx и PDF не выдавали прогноз за данные РСБУ.
  // Расчёт по факту не идёт через analysisFor: у него ключ кэша без сценария,
  // а сам сценарий снимается четвёртым аргументом effective().
  // Один признак для всех выгрузок: отчёт, docx, PDF и CSV считают либо по
  // сценарию, либо по факту отчётности — во втором случае рычаги сняты.
  // Единственное место, где решается, по какому источнику считать отчёт и все
  // выгрузки. null — рычаги нейтральны: числа совпадают с РСБУ, пометки не нужны.
  function scenarioInfo() {
    if (!scActive()) return null;
    const byFact = !!S.ui.report.fact;
    const lines = scSummary(S.params.scenario).join(', ');
    return {
      byFact: byFact,
      lines: lines,
      title: byFact ? 'По факту отчётности · сценарий не применён'
        : 'Сценарий «что если»: ' + lines + ' к факту',
      csv: byFact ? '# По факту отчётности: сценарий «что если» (' + lines + ') не применён.'
        : '# Сценарий «что если»: ' + lines + ' к факту. Прогнозный расчёт, а не отчётные данные.',
      suffix: byFact ? '' : '_сценарий',
      tail: byFact ? ' · по факту' : ' · по сценарию',
      label: byFact ? 'по факту' : 'сценарий'
    };
  }
  function analysisByFact(co, idx) {
    const i = yearIndexOf(co, idx);
    return E.analyze(withHistory(co, i, SCEN.effective(co, i, S.params, scDefaults())), S.params, i);
  }
  // HTML, печать/PDF, docx и CSV получают отсюда один анализ и одну пометку.
  function reportSource() {
    const c = active(); if (!c) return null;
    const scen = scenarioInfo();
    const idx = Math.min(S.yearIdx, c.years.length - 1);
    return { a: scen && scen.byFact ? analysisByFact(c, idx) : analysisFor(c, idx), scen: scen };
  }
  // Чувствительность строится тем же движком: solve() подменяет рычаги в
  // копии текущего сценария, остальные параметры остаются как есть.
  function sensitivityFor(co, idx, ctxs) {
    if (!co || !FSN) return null;
    const key = 'sens|' + co.id + '|' + REV + '|' + idx + '|' + paramsSig();
    if (sensMemo.has(key)) return sensMemo.get(key);
    if (sensMemo.size > 40) sensMemo.clear();
    const sc = S.params.scenario;
    const solve = function (over) {
      const r = E.analyze(effective(co, idx, Object.assign({}, sc, over || {})), S.params);
      return { np: r.last.np, ebitda: r.last.ebitda };
    };
    // Оси сетки — проценты к текущим цене и объёму, поэтому центральная ячейка
    // совпадает с текущим сценарием, а не с фактом.
    const grid = FSN.priceVolumeGrid(function (over) {
      return solve({ price: sc.price * over.price / 100, volume: sc.volume * over.volume / 100 });
    }, FSN.PRICE_STEPS, FSN.VOLUME_STEPS);
    const levers = SC_LEVERS.filter(l => l.pnl).map(l => ({ key: l.key, label: l.label }));
    const tor = FSN.tornado(levers, FSN.SHIFT, solve);
    const f = co.years[idx].data;
    const be = FSN.breakeven({
      sales: f['2110'] || 0,
      costs: (f['2120'] || 0) + (f['2210'] || 0) + (f['2220'] || 0),
      varShare: sc.varShare, price: sc.price, volume: sc.volume
    });
    // Полнота — из готовых контекстов года: сценарий строк не заполняет.
    const ctx = ctxs && ctxs[idx];
    const missing = ctx
      ? E.COMPLETENESS.missingFor(FSN.NEED, ctx.presence, idx > 0 ? ctxs[idx - 1].presence : null)
      : [];
    const out = { grid: grid, tornado: tor, breakeven: be, partial: missing.length > 0, missing: missing };
    sensMemo.set(key, out);
    return out;
  }

  /* ------------------------------------------------------------------ тосты */
  function toast(msg, tone, action) {
    const wrap = $('#toasts');
    // В стеке не больше трёх: лишние старые убираем, иначе они уезжают под экран.
    while (wrap.children.length >= 3) wrap.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast tone-' + (tone || 'info');
    el.innerHTML = '<span>' + L.icon(tone === 'bad' ? 'warn' : tone === 'good' ? 'check' : 'info', 15) + '</span><span>' + h(msg) + '</span>' +
      (action ? '<button class="t-act">' + h(action.label) + '</button>' : '') +
      '<button class="t-close" aria-label="Закрыть уведомление" title="Закрыть">' +
      '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
      '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg></button>';
    if (action) el.querySelector('.t-act').addEventListener('click', () => { action.fn(); dismiss(); });
    el.querySelector('.t-close').addEventListener('click', dismiss);
    wrap.appendChild(el);
    let timer = null;
    function dismiss() { clearTimeout(timer); el.classList.add('out'); setTimeout(() => el.remove(), 280); }
    // Тост с действием живёт до нажатия: «Отменить» — единственный путь назад.
    // Обычный гаснет через 3,6 с, но таймер стоит, пока на него смотрят или он в фокусе.
    if (!action) {
      let hover = false, focused = false;
      const start = () => { timer = setTimeout(dismiss, 3600); };
      const sync = () => { clearTimeout(timer); timer = null; if (!hover && !focused) start(); };
      start();
      el.addEventListener('mouseenter', () => { hover = true; sync(); });
      el.addEventListener('mouseleave', () => { hover = false; sync(); });
      el.addEventListener('focusin', () => { focused = true; sync(); });
      el.addEventListener('focusout', () => { focused = false; sync(); });
    }
    return dismiss;
  }

  /* ============================================================ НАВИГАЦИЯ */
  function renderNav() {
    const standard = S.ui.standard === 'ifrs' ? 'ifrs' : 'rsbu';
    $('#navTabs').innerHTML = VIEWS.map(v => {
      const a = A();
      let cnt = '';
      if (v.id === 'ratios' && a) cnt = '<span class="cnt">' + a.rows.length + '</span>';
      if (v.id === 'risk' && a) cnt = '<span class="cnt">' + a.models.length + '</span>';
      return '<button class="nav-tab" role="tab" data-act="view" data-view="' + v.id + '" aria-selected="' + (S.view === v.id) + '">' +
        L.icon(v.icon, 15) + v.name + cnt + '</button>';
    }).join('');
    $('#mobileTabs').innerHTML = VIEWS.map(v => '<button class="nav-tab" data-act="view" data-view="' + v.id + '" aria-selected="' + (S.view === v.id) + '">' + L.icon(v.icon, 14) + v.name + '</button>').join('');
    $('#standardSwitch').innerHTML =
      '<button class="standard-tab rsbu" data-act="standard-mode" data-s="rsbu" aria-pressed="' + (standard === 'rsbu') + '">' +
        '<span class="standard-code">РСБУ</span><span class="standard-note">исходная отчётность</span></button>' +
      '<span class="standard-divider" aria-hidden="true">/</span>' +
      '<button class="standard-tab ifrs" data-act="standard-mode" data-s="ifrs" aria-pressed="' + (standard === 'ifrs') + '">' +
        '<span class="standard-code">МСФО</span><span class="standard-note">сверка и bridge</span></button>';
    $('#themeBtn').innerHTML = L.icon(S.params.theme === 'dark' ? 'sun' : 'moon', 16);

    // Узкая шапка прокручивает ряд вкладок, но не обрезает активную подпись.
    // Положение считаем по реальным экранным координатам: offsetLeft у flex-рядов
    // может быть относительным к другому offsetParent и оставлять кнопку наполовину.
    const revealActiveTab = () => ['#navTabs', '#mobileTabs'].forEach(sel => {
      const row = $(sel);
      const tab = row && row.querySelector('.nav-tab[aria-selected="true"]');
      if (!row || !tab || row.clientWidth === 0) return;
      const rr = row.getBoundingClientRect();
      const tr = tab.getBoundingClientRect();
      const pad = Math.min(8, row.clientWidth / 4);
      let delta = 0;
      if (tr.left < rr.left + pad) delta = tr.left - (rr.left + pad);
      else if (tr.right > rr.right - pad) delta = tr.right - (rr.right - pad);
      const max = Math.max(0, row.scrollWidth - row.clientWidth);
      row.scrollLeft = Math.max(0, Math.min(max, row.scrollLeft + delta));
    });
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(revealActiveTab);
    else revealActiveTab();
  }

  /* ============================================================== САЙДБАР */
  function filtered() {
    const q = S.ui.search.trim().toLowerCase();
    let list = S.companies.filter(c => {
      if (S.ui.industry !== 'all' && c.industry !== S.ui.industry) return false;
      if (q && !(c.name.toLowerCase().includes(q) || (c.inn || '').includes(q) || (c.tags || []).join(' ').toLowerCase().includes(q) || (c.note || '').toLowerCase().includes(q) || (c.region || '').toLowerCase().includes(q))) return false;
      const a = analysisFor(c, c.years.length - 1);
      if (S.ui.filter === 'risk') return a.rating.zone === 0 || a.last.np < 0;
      if (S.ui.filter === 'star') return c.starred;
      if (S.ui.filter === 'profit') return a.last.np > 0 && a.rating.zone === 2;
      if (S.ui.filter === 'big') return a.last.sales > 300000;
      return true;
    });
    const key = S.ui.sort;
    const av = c => analysisFor(c, c.years.length - 1);
    if (key === 'rating') list.sort((a, b) => av(b).ratingScore - av(a).ratingScore);
    else if (key === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    else if (key === 'revenue') list.sort((a, b) => av(b).last.sales - av(a).last.sales);
    else if (key === 'risk') list.sort((a, b) => av(a).ratingScore - av(b).ratingScore);
    else if (key === 'manual') { /* порядок массива */ }
    return list;
  }

  function renderSidebar() {
    const list = filtered();
    const sel = S.ui.selected;
    $('#coCount').textContent = list.length + ' / ' + S.companies.length;
    $('#viewsRow').innerHTML = DEFAULT_VIEWS.concat(S.ui.savedViews).map(v => {
      const on = JSON.stringify(v.ui) === JSON.stringify({ filter: S.ui.filter, industry: S.ui.industry, search: S.ui.search, sort: S.ui.sort });
      return '<button class="view-pill' + (on ? ' active' : '') + '" data-act="apply-view" data-id="' + v.id + '" aria-pressed="' + on + '">' + h(v.name) +
        (v.fixed ? '' : '<span class="x" data-act="del-view" data-id="' + v.id + '">×</span>') + '</button>';
    }).join('') + '<button class="view-pill" data-act="save-view">' + L.icon('plus', 12) + ' вид</button>';

    const scen = scenarioInfo();
    $('#bulkBar').innerHTML = sel.length ? '<div class="bulk-bar">' +
      '<div class="bulk-count"><b>' + sel.length + '</b> выбрано</div>' +
      // Источник рядом с кнопкой CSV: прогнозные числа не выглядят отчётными.
      (scen ? '<span style="font:600 11px/1 var(--mono);color:var(--amber)" title="' + h(scen.title) +
        '">' + scen.label + '</span>' : '') +
      '<div class="bulk-actions">' +
      '<button class="btn sm ghost" data-act="bulk-export">' + L.icon('download', 13) + 'CSV</button>' +
      '<button class="btn sm ghost" data-act="bulk-compare" title="Сравнить рейтинги двух компаний в ассистенте">' + L.icon('sparkle', 13) + 'Сравнить</button>' +
      '<button class="btn sm danger" data-act="bulk-del">' + L.icon('trash', 13) + 'Удалить</button>' +
      '<button class="btn sm ghost" data-act="bulk-clear">Снять</button></div></div>' : '';

    $('#coList').innerHTML = list.length ? list.map(function (c, i) {
      const a = analysisFor(c, c.years.length - 1);
      const rev = a.ctxs.map(x => x.sales);
      const zoneColor = a.rating.color;
      // Карточка — контейнер, а не кликабельный div: открытие компании вынесено в оверлей-кнопку,
      // чтобы работали Tab/Enter и не было вложенных интерактивных элементов внутри «кнопки».
      return '<div class="co-card' + (c.id === S.activeId ? ' active' : '') + (sel.includes(c.id) ? ' selected' : '') + '" data-id="' + c.id + '"' +
        ' draggable="' + (S.ui.sort === 'manual') + '" style="animation-delay:' + Math.min(i * 35, 300) + 'ms">' +
        '<button class="co-open" data-act="select-co" data-id="' + c.id + '"' + (S.ui.sort === 'manual' ? ' draggable="true"' : '') +
        (c.id === S.activeId ? ' aria-current="true"' : '') + ' aria-label="Открыть карточку: ' + h(c.name) + '"></button>' +
        '<input type="checkbox" class="co-check" data-act="check-co" data-id="' + c.id + '"' + (sel.includes(c.id) ? ' checked' : '') + ' aria-label="Выбрать ' + h(c.name) + '">' +
        '<div><div class="co-name">' + (S.ui.sort === 'manual' ? '<span class="grip" data-act="select-co" data-id="' + c.id + '" title="Перетащите для сортировки">' + L.icon('drag', 12) + '</span>' : '') + h(c.name) +
        '<button class="star' + (c.starred ? ' on' : '') + '" data-act="star" data-id="' + c.id + '" title="В избранное" aria-label="В избранное: ' + h(c.name) + '" aria-pressed="' + !!c.starred + '">' + L.icon('star', 12) + '</button></div>' +
        '<div class="co-meta">' + (c.inn ? 'ИНН ' + h(c.inn) : 'ИНН не задан') + ' · ' + h((E.IND_BY_ID[c.industry] || {}).name || '') + '</div>' +
        '<div class="co-tags">' + (c.tags || []).slice(0, 3).map(t => '<span class="tag">' + h(t) + '</span>').join('') + '</div></div>' +
        '<div class="co-right"><span class="rating-pill r-' + zoneColor + '">' + a.ratingScore + ' ' + a.rating.code + '</span>' +
        L.spark(rev, P()[zoneColor] || P().cyan, 62, 20) +
        '<button class="icon-btn" style="width:24px;height:24px" data-act="drawer" data-id="' + c.id + '" title="Карточка" aria-label="Карточка компании: ' + h(c.name) + '">' + L.icon('sliders', 12) + '</button></div>' +
        '</div>';
    }).join('') : '<div class="empty">' + L.icon('search', 34) + '<h3>Ничего не найдено</h3><p>Измените поисковый запрос или фильтры.</p><button class="btn sm" data-act="clear-filters">Сбросить фильтры</button>' +
      '<p class="keys-hint">Быстрый поиск — <kbd>Ctrl K</kbd>, разделы — <kbd>1</kbd>–<kbd>6</kbd>, все сочетания — <button class="keys-open" data-act="keys" aria-label="Показать горячие клавиши">?</button></p></div>';

    $('#sideSearch').value = S.ui.search;
    $('#sideSort').value = S.ui.sort;
    $('#sideIndustry').value = S.ui.industry;
    $$('#filterChips .chip').forEach(ch => ch.setAttribute('aria-pressed', String(ch.dataset.filter === S.ui.filter)));
  }

  /* ========================================================= ПАНЕЛЬ ПАРАМЕТРОВ */
  function slider(id, label, val, min, max, step, suffix) {
    return '<div class="ctrl"><label for="p_' + id + '">' + label + ' <b id="lbl_' + id + '">' + fmt(val, step < 1 ? 1 : 0) + (suffix || '') + '</b></label>' +
      '<input type="range" id="p_' + id + '" data-param="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></div>';
  }
  function switchRow(id, label, on) {
    return '<button class="switch" data-act="switch" data-param="' + id + '" aria-pressed="' + !!on + '"><span>' + label + '</span><span class="track"><i></i></span></button>';
  }
  function renderParams() {
    const p = S.params, c = active();
    const g = E.GROUPS;
    const normCount = Object.keys(p.norms).length;
    $('#paramsBody').innerHTML =
      '<h2>' + L.icon('sliders', 14) + ' Параметры анализа</h2>' +
      '<div class="psub">Все изменения применяются мгновенно — к расчётам, нормативам и отчёту.</div>' +

      '<div class="pblock"><div class="pt">' + L.icon('table', 12) + ' Объект и период</div>' +
      '<div class="ctrl"><label>Отрасль компании</label><select data-param="industry">' +
      E.INDUSTRIES.map(i => '<option value="' + i.id + '"' + (c && c.industry === i.id ? ' selected' : '') + '>' + h(i.name) + '</option>').join('') + '</select></div>' +
      '<div class="ctrl"><label>Отчётный год</label><select data-param="yearIdx">' +
      (c ? c.years.map((y, i) => '<option value="' + i + '"' + (i === S.yearIdx ? ' selected' : '') + '>' + y.year + '</option>').join('') : '') + '</select></div>' +
      switchRow('industryNorms', 'Отраслевые нормативы', p.industryNorms) +
      switchRow('compareIndustry', 'Сравнение с отраслью', p.compareIndustry) +
      '</div>' +

      '<div class="pblock"><div class="pt">' + L.icon('pulse', 12) + ' Экономические допущения</div>' +
      slider('taxRate', 'Ставка налога на прибыль', p.taxRate, 0, 35, 1, ' %') +
      slider('wacc', 'WACC · стоимость капитала', p.wacc, 4, 40, 0.5, ' %') +
      slider('inflation', 'Инфляция (ИПЦ)', p.inflation, 0, 25, 0.5, ' %') +
      slider('fixedShare', 'Доля постоянных затрат', p.fixedShare, 0, 90, 1, ' %') +
      '<div class="ctrl"><label>Фёдорова · доля долга в модели</label><select data-param="fedorovaScale">' +
      [['shares', 'Доли (0…1) — классика'], ['percent', 'Проценты (×100) — чувствительно']].map(o => '<option value="' + o[0] + '"' + (p.fedorovaScale === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>' +
      '</div>' +

      '<div class="pblock"><div class="pt">' + L.icon('dice', 12) + ' Сценарий «что если»</div>' +
      SC_LEVERS.map(l => slider('sc_' + l.key, l.label, p.scenario[l.key], l.min, l.max, 1, ' %')).join('') +
      '<div class="hint-box">' + SC_HINT + '</div>' +
      '</div>' +

      '<div class="pblock"><div class="pt">' + L.icon('sliders', 12) + ' Нормативы коэффициентов</div>' +
      '<div class="hint-box">Пустое поле — норматив по умолчанию' + (p.industryNorms ? '; сейчас действуют отраслевые' : '') + '. Свои пороги применяются к оценке, рейтингу и отчёту.</div>' +
      '<details class="norms"' + (normCount ? ' open' : '') + '><summary>' + normTitle(normCount) + '</summary>' +
      E.RATIOS.map(function (r) {
        const ov = p.norms[r.id] || [null, null];
        const inp = function (side) {
          const v = ov[side];
          return '<input type="number" step="any" inputmode="decimal" data-norm="' + r.id + '" data-side="' + side + '" value="' + (v === null || v === undefined ? '' : v) + '" placeholder="' + (r.norm[side] === null ? '—' : r.norm[side]) + '" aria-label="' + h(r.name) + '">';
        };
        return '<div class="norm-row' + (p.norms[r.id] ? ' on' : '') + '"><span class="nl" title="' + h(r.name) + '">' + h(r.short) + '</span>' + inp(0) + inp(1) + '</div>';
      }).join('') +
      '<button class="btn sm ghost" data-act="reset-norms">' + L.icon('reset', 13) + 'Вернуть все нормативы</button>' +
      '</details></div>' +

      '<div class="pblock"><div class="pt">' + L.icon('shield', 12) + ' Веса групп в рейтинге</div>' +
      Object.keys(g).map(k => '<div class="weight-row" style="--wc:var(--' + g[k].color + ')"><span class="wl">' + g[k].name.split(' ')[0] + '</span><span class="wv" id="wv_' + k + '">' + p.weights[k] + '</span>' +
        '<input type="range" data-param="w_' + k + '" min="0" max="40" step="1" value="' + p.weights[k] + '" aria-label="Вес группы ' + g[k].name + '"></div>').join('') +
      '</div>' +

      '<div class="pblock"><div class="pt">' + L.icon('grid', 12) + ' Представление</div>' +
      '<div class="ctrl"><label>Единицы измерения</label><div class="seg">' +
      ['thousand', 'million'].map(u => '<button data-act="units" data-u="' + u + '" aria-pressed="' + (p.units === u) + '">' + (u === 'thousand' ? 'тыс. ₽' : 'млн ₽') + '</button>').join('') + '</div></div>' +
      '<div class="ctrl"><label>Знаков после запятой</label><div class="stepper"><button data-act="dec" data-d="-1">−</button><span class="sv">' + p.decimals + '</span><button data-act="dec" data-d="1">+</button></div></div>' +
      '<div class="ctrl"><label>Плотность таблиц</label><div class="seg">' +
      ['compact', 'cozy', 'wide'].map(d => '<button data-act="density" data-d="' + d + '" aria-pressed="' + (p.density === d) + '">' + ({ compact: 'Плотно', cozy: 'Средне', wide: 'Просторно' })[d] + '</button>').join('') + '</div></div>' +
      switchRow('sparks', 'Спарклайны в таблицах', p.sparks) +
      '<div class="ctrl"><label>Тема оформления</label><div class="seg">' +
      ['dark', 'light'].map(t => '<button data-act="theme" data-t="' + t + '" aria-pressed="' + (p.theme === t) + '">' + (t === 'dark' ? 'Чернила' : 'Бумага') + '</button>').join('') + '</div></div>' +
      '</div>' +

      '<div class="pblock"><div class="pt">' + L.icon('download', 12) + ' Действия</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:7px">' +
      '<button class="btn sm" data-act="randomize">' + L.icon('dice', 13) + 'Случайный сценарий</button>' +
      '<button class="btn sm" data-act="reset-params">' + L.icon('reset', 13) + 'Сбросить</button>' +
      '<button class="btn sm" data-act="export-json">' + L.icon('download', 13) + 'Проект JSON</button>' +
      '<button class="btn sm" data-act="import-json">' + L.icon('upload', 13) + 'Загрузить</button>' +
      '<button class="btn sm danger" data-act="reset-demo">' + L.icon('trash', 13) + 'Демо-данные</button>' +
      '</div></div>';
  }

  /* ============================================================== ДАШБОРД */
  function kpi(o) {
    const d = o.delta;
    const cls = d === null || Math.abs(d) < 0.05 ? 'flat' : (d > 0 ? (o.inverse ? 'down' : 'up') : (o.inverse ? 'up' : 'down'));
    return '<div class="kpi" style="--kc:' + o.color + ';animation-delay:' + (o.i * 45) + 'ms">' +
      '<div class="kpi-k">' + L.icon(o.icon, 13, o.color) + h(o.label) + '</div>' +
      '<div class="kpi-v">' + o.value + '<span class="kpi-u">' + h(o.unit || '') + '</span></div>' +
      '<div class="kpi-d"><span class="delta ' + cls + '">' + (d === null ? '—' : (d > 0 ? '▲' : d < 0 ? '▼' : '■') + ' ' + fmt(Math.abs(d), 1) + '%') + '</span>' +
      L.spark(o.series, o.color, 74, 22) + '</div></div>';
  }

  // Управленческие KPI на «Обзоре»: тот же расчёт, что во вкладке «Управление»,
  // поэтому светофоры дашборда и контура управления совпадают.
  function mgmtDashCard(a) {
    const k = E.managementKpis(a);
    const items = k.rows.map(function (r) {
      const col = r.status === 'good' ? 'amber' : r.status === 'warn' ? 'amber' : r.status === 'bad' ? 'red' : 'dim';
      const dev = r.deviation === null ? '—' : (r.deviation > 0 ? '+' : '') + fmt(r.deviation, 1) + ' %';
      return '<button class="mgd" style="--mg:var(--' + col + ')" data-act="view" data-view="management" ' +
        'title="' + h(r.name + ' · ' + mgmtTargetText(r) + ' · ' + r.cfo) + '">' +
        '<span class="mgd-h"><i class="mg-light"></i>' + h(r.short) + '</span>' +
        '<span class="mgd-v">' + mgmtValue(r.value, r.unit) + '<small>' + (r.unit === 'x' ? '×' : '%') + '</small></span>' +
        '<span class="mgd-d">' + dev + '</span></button>';
    }).join('');
    const bad = k.rows.filter(r => r.status === 'bad').map(r => r.short);
    return '<div class="card mgd-card"><div class="card-head"><div><h3>' + L.icon('sliders', 15, 'var(--violet)') +
      'Управленческие KPI</h3><div class="sub">факт ' + a.last.year + ' против целей · KPI-скор ' + k.score + ' / 100</div></div>' +
      '<button class="btn sm ghost" data-act="view" data-view="management">Контур управления ' + L.icon('trend', 12) + '</button></div>' +
      '<div class="card-body"><div class="mgd-grid">' + items + '</div>' +
      '<div class="mgd-foot"><span>В цели <b>' + k.counts.good + '</b></span><span>Пограничных <b>' + k.counts.warn + '</b></span>' +
      '<span>Вне цели <b>' + k.counts.bad + '</b></span>' +
      (bad.length ? '<span style="margin-left:auto">Требуют решения: <b>' + h(bad.slice(0, 3).join(', ')) + '</b></span>' : '') +
      '</div></div></div>';
  }

  function viewDashboard() {
    const a = A(); if (!a) return emptyState();
    const c = a.company, last = a.last, ctxs = a.ctxs, years = ctxs.map(x => x.year);
    // Прошлый год — соседний с выбранным, а не предпоследний в истории.
    const li = a.lastIdx === undefined ? ctxs.length - 1 : a.lastIdx;
    const prev = li > 0 ? ctxs[li - 1] : null;
    const gr = (v, pv) => (pv && pv !== 0 && v !== null) ? (v / pv - 1) * 100 : null;
    const infl = S.params.inflation;
    const realGrowth = prev ? (gr(last.sales, prev.sales) === null ? null : ((1 + gr(last.sales, prev.sales) / 100) / (1 + infl / 100) - 1) * 100) : null;

    const kpis = [
      { label: 'Выручка', value: money(last.sales), unit: moneyU(), delta: gr(last.sales, prev && prev.sales), series: ctxs.map(x => x.sales), color: P().cyan, icon: 'trend' },
      { label: 'Чистая прибыль', value: money(last.np), unit: moneyU(), delta: gr(last.np, prev && prev.np), series: ctxs.map(x => x.np), color: last.np >= 0 ? P().green : P().red, icon: 'pulse' },
      { label: 'EBITDA', value: money(last.ebitda), unit: moneyU(), delta: gr(last.ebitda, prev && prev.ebitda), series: ctxs.map(x => x.ebitda), color: P().lime, icon: 'chart' },
      { label: 'Активы', value: money(last.A), unit: moneyU(), delta: gr(last.A, prev && prev.A), series: ctxs.map(x => x.A), color: P().blue, icon: 'table' },
      { label: 'Собственный капитал', value: money(last.E), unit: moneyU(), delta: gr(last.E, prev && prev.E), series: ctxs.map(x => x.E), color: last.E > 0 ? P().violet : P().red, icon: 'shield' },
      { label: 'Чистый оборотный капитал', value: money(last.wc), unit: moneyU(), delta: gr(last.wc, prev && prev.wc), series: ctxs.map(x => x.wc), color: P().teal, icon: 'drop' },
      { label: 'Долг / EBITDA', value: a.byId.debtEbitda.value === null ? '—' : fmt(a.byId.debtEbitda.value, 2), unit: '×', delta: null, series: ctxs.map(x => x.ebitda > 0 ? x.debt / x.ebitda : null), color: P().amber, icon: 'warn' },
      { label: 'ROE', value: a.byId.roe.value === null ? '—' : fmt(a.byId.roe.value, 1), unit: '%', delta: null, series: ctxs.map(x => x.Eavg > 0 ? x.np / x.Eavg * 100 : null), color: P().magenta, icon: 'trend' }
    ];

    const groupCards = Object.keys(E.GROUPS).map(function (g) {
      const G = E.GROUPS[g], rows = a.rows.filter(r => r.grp === g);
      const sc = a.score.groups[g];
      const good = rows.filter(r => r.status === 'good').length, warn = rows.filter(r => r.status === 'warn').length, bad = rows.filter(r => r.status === 'bad').length;
      const val = sc.value === null ? 0 : Math.round(sc.value * 100);
      return '<button class="gcard" style="--gc:var(--' + G.color + ')" data-act="goto-group" data-g="' + g + '">' +
        '<div class="gt">' + L.icon(G.icon, 14, 'var(--' + G.color + ')') + h(G.name.split(' и ')[0]) + '</div>' +
        '<div class="gv">' + val + '<span style="font-size:12px;color:var(--muted)"> / 100</span></div>' +
        '<div class="meter"><i style="width:' + val + '%"></i></div>' +
        '<div class="stat-dots"><span style="color:var(--green)"><i style="background:var(--green)"></i>' + good + '</span>' +
        '<span style="color:var(--amber)"><i style="background:var(--amber)"></i>' + warn + '</span>' +
        '<span style="color:var(--red)"><i style="background:var(--red)"></i>' + bad + '</span>' +
        '<span style="color:var(--dim);margin-left:auto">вес ' + S.params.weights[g] + '</span></div></button>';
    }).join('');

    const modelChips = a.models.map(function (m) {
      const col = m.partial ? 'dim' : m.zone === 2 ? 'green' : m.zone === 1 ? 'amber' : 'red';
      return '<button class="mchip" style="--mc:var(--' + col + ')" data-act="view" data-view="risk"' +
        (m.partial ? ' title="' + h(missTitle(m.missing)) + '"' : '') + '>' +
        '<div class="mn">' + h(m.name.replace('Модель ', '').replace(' · 5 факторов', ' Z5').replace('Система показателей ', '')) + '</div>' +
        '<div class="mv">' + (m.partial ? '—' : fmt(m.value, m.unit === '%' ? 1 : 2)) + '<span style="font-size:11px"> ' + (m.unit === 'шт' ? 'пробл.' : m.unit) + '</span></div>' +
        '<div class="mz">' + h(m.partial ? MISS : m.label) + '</div></button>';
    }).join('');

    const structRows = S.ui.structMode === 'pass'
      ? [{ label: 'Собственный капитал', short: 'СК', color: P().violet, values: ctxs.map(x => E.pct(E.div(x.E, x.A))) },
      { label: 'Долгосрочные обязательства', short: 'ДО', color: P().blue, values: ctxs.map(x => E.pct(E.div(x.b['1400'], x.A))) },
      { label: 'Краткосрочные кредиты', short: 'Кр.кред', color: P().red, values: ctxs.map(x => E.pct(E.div(x.b['1510'], x.A))) },
      { label: 'Кредиторская задолженность', short: 'КЗ', color: P().amber, values: ctxs.map(x => E.pct(E.div(x.ap, x.A))) },
      { label: 'Прочие краткосрочные', short: 'Проч', color: P().magenta, values: ctxs.map(x => E.pct(E.div(x.CL - x.b['1510'] - x.ap, x.A))) }]
      : [{ label: 'Внеоборотные активы', short: 'ВнеА', color: P().blue, values: ctxs.map(x => E.pct(E.div(x.NCA, x.A))) },
      { label: 'Запасы', short: 'Запасы', color: P().amber, values: ctxs.map(x => E.pct(E.div(x.inv, x.A))) },
      { label: 'Дебиторская задолженность', short: 'ДЗ', color: P().magenta, values: ctxs.map(x => E.pct(E.div(x.ar, x.A))) },
      { label: 'Денежные средства', short: 'ДС', color: P().green, values: ctxs.map(x => E.pct(E.div(x.cash, x.A))) },
      { label: 'Прочие оборотные', short: 'Проч', color: P().cyan, values: ctxs.map(x => E.pct(E.div(x.CA - x.inv - x.ar - x.cash, x.A))) }];

    const dashRatio = E.RATIO_BY_ID[S.ui.dashRatio] || E.RATIO_BY_ID.ctl;
    const dr = a.byId[dashRatio.id];
    const bm = (E.IND_BY_ID[c.industry] || {}).bm || {};
    // В вердикте — только модели, обеспеченные заполненными строками.
    const rs = riskStats(a);
    // Плитка без префикса: подпись «Диапазон балла» уже стоит над значением.
    const bandTile = E.bandText(a.ratingBand, { empty: '' });

    return '' +
      '<section class="hero">' +
      '<div class="hero-grid"><div>' +
      '<div class="eyebrow"><span class="pulse"></span> Аналитическая сессия · ' + h(c.form || 'ООО') + ' · ' + years[0] + '–' + years[years.length - 1] +
      (scActive() ? ' · <span style="color:var(--amber)">СЦЕНАРИЙ</span>' : '') + '</div>' +
      '<h1>' + h(c.name) + '</h1>' +
      '<div class="hero-meta"><span>' + (c.inn ? 'ИНН <b>' + h(c.inn) + '</b>' : 'ИНН не задан') + '</span><span>' + h((E.IND_BY_ID[c.industry] || {}).name || '') + '</span><span>' + h(c.region || '') + '</span>' +
      '<span>Методик в расчёте: <b>' + a.methodologyCount + '</b></span><span>Реальный рост выручки: <b>' + (realGrowth === null ? '—' : fmt(realGrowth, 1) + ' %') + '</b></span>' +
      '<span title="' + (a.completeness.assumed.length ? 'Не заполнено и принято за ноль: ' + h(a.completeness.assumed.join(', ')) : 'Все вводимые строки заполнены явно') + '">Полнота данных: <b' + (a.completeness.criticalMissing.length ? ' style="color:var(--amber)"' : '') + '>' + a.completeness.filled + '/' + a.completeness.total + '</b>' + (a.completeness.criticalMissing.length ? ' · ' + a.completeness.partial + ' без оценки' : '') + '</span></div>' +
      '<div class="year-chips">' + c.years.map((y, i) => '<button class="year-chip" data-act="year" data-idx="' + i + '" aria-pressed="' + (i === S.yearIdx) + '">' + y.year + '</button>').join('') + '</div>' +
      '<div class="hero-actions">' +
      '<button class="btn primary" data-act="view" data-view="report">' + L.icon('doc', 15) + 'Сформировать отчёт</button>' +
      '<button class="btn" data-act="export-docx">' + L.icon('download', 15) + 'Word .docx</button>' +
      '<button class="btn" data-act="standard-mode" data-s="rsbu">' + L.icon('table', 15) + 'Открыть РСБУ</button>' +
      '<button class="btn ghost" data-act="standard-mode" data-s="ifrs">' + L.icon('book', 15) + 'Открыть МСФО</button>' +
      '<button class="btn ghost" data-act="drawer" data-id="' + c.id + '">' + L.icon('sliders', 15) + 'Карточка</button>' +
      '</div></div>' +
      '<div class="gauge-wrap"><div class="gauge">' + L.gauge({ value: a.ratingScore, color: P()[a.rating.color] }) +
      '<div class="gauge-center"><div class="gauge-score" style="color:var(--' + a.rating.color + ')">' + a.ratingScore + '</div><div class="gauge-label">' + h(a.rating.code) + ' · ' + h(a.rating.label) + '</div></div></div>' +
      '<div class="gauge-side">' +
      '<div class="verdict"><div class="k">Класс платёжеспособности</div><div class="v">' + h(a.donor.partial ? 'нет данных — не заполнены строки' : a.donor.name) + '</div></div>' +
      '<div class="verdict"><div class="k">Модели банкротства</div><div class="v" style="color:var(--' + (rs.bad > 3 ? 'red' : 'green') + ')">' +
      (rs.full.length ? rs.bad + ' из ' + rs.full.length + ' за риск' : 'нет данных') + (rs.skipped ? ' · ' + rs.skipped + ' без данных' : '') + '</div></div>' +
      '<div class="verdict"><div class="k">Отклонений от норм</div><div class="v">' + a.rows.filter(r => r.status === 'bad').length + ' критических · ' + a.rows.filter(r => r.status === 'warn').length + ' пограничных</div></div>' +
      // Балл нормируется на сумму весов фактически оценённых групп,
      // а доля коэффициентов внутри групп показывается рядом.
      '<div class="verdict"><div class="k">База рейтинга</div><div class="v"' +
      (a.ratingProvisional ? ' style="color:var(--amber)"' : '') +
      ' title="' + h(baseText(a)) + '">' +
      basePct(a) + (a.ratingProvisional ? ' · предварительный' : '') + '</div></div>' +
      // Сравнивать баллы можно только внутри этих границ: на неполной базе
      // неизвестно, куда бы ушли выпавшие показатели.
      (bandTile
        ? '<div class="verdict"><div class="k">Диапазон балла</div><div class="v" style="color:var(--amber)">' +
          bandTile + '</div></div>'
        : '') +
      '</div></div></div></section>' +

      '<div class="kpi-row">' + kpis.map((k, i) => kpi(Object.assign({ i: i }, k))).join('') + '</div>' +

      mgmtDashCard(a) +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><div><h3>' + L.icon('chart', 15, 'var(--cyan)') + 'Выручка, EBITDA и прибыль</h3><div class="sub">' + moneyU() + ' · по данным форм №1 и №2</div></div>' +
      '<div class="legend"><span><i style="background:' + P().cyan + '"></i>Выручка</span><span><i style="background:' + P().lime + '"></i>EBITDA</span><span><i style="background:' + P().green + '"></i>Чистая прибыль</span></div></div>' +
      '<div class="card-body">' + L.barChart({
        id: 'd1', years: years, height: 250, unit: moneyU(), dec: 0,
        series: [
          { name: 'Выручка', color: P().cyan, values: ctxs.map(x => L.toUnits(x.sales, 'thous', units())) },
          { name: 'EBITDA', color: P().lime, values: ctxs.map(x => L.toUnits(x.ebitda, 'thous', units())) },
          { name: 'Чистая прибыль', color: P().green, values: ctxs.map(x => L.toUnits(x.np, 'thous', units())) }
        ]
      }) + '</div></div>' +

      '<div class="card"><div class="card-head"><div><h3>' + L.icon('shield', 15, 'var(--magenta)') + 'Профиль финансового здоровья</h3><div class="sub">нормированная близость к нормативам, %</div></div>' +
      '<div class="legend"><span><i style="background:' + P().cyan + '"></i>Компания</span><span><i style="background:' + P().magenta + '"></i>Эталон отрасли</span></div></div>' +
      '<div class="card-body">' + L.radarChart({
        axes: Object.keys(E.GROUPS).map(g => ({ label: E.GROUPS[g].name.split(' ')[0] })),
        series: [
          { name: 'Компания', color: P().cyan, values: Object.keys(E.GROUPS).map(g => a.score.groups[g].value || 0) },
          { name: 'Эталон', color: P().magenta, values: Object.keys(E.GROUPS).map(() => 0.85) }
        ]
      }) + '</div></div></div>' +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><div><h3>' + L.icon('table', 15, 'var(--blue)') + 'Структура ' + (S.ui.structMode === 'pass' ? 'источников финансирования' : 'имущества') + '</h3><div class="sub">вертикальный анализ, % валюты баланса</div></div>' +
      '<div class="seg"><button data-act="struct" data-m="asset" aria-pressed="' + (S.ui.structMode === 'asset') + '">Актив</button><button data-act="struct" data-m="pass" aria-pressed="' + (S.ui.structMode === 'pass') + '">Пассив</button></div></div>' +
      '<div class="card-body">' + L.stackedChart({ id: 'st', years: years, rows: structRows, patterns: true }) + '</div></div>' +

      '<div class="card"><div class="card-head"><div><h3>' + L.icon('pulse', 15, 'var(--green)') + 'Формирование финансового результата</h3><div class="sub">' + last.year + ' · ' + moneyU() + '</div></div></div>' +
      '<div class="card-body">' + L.waterfall({
        unit: moneyU(), height: 250, steps: [
          { label: 'Выручка', value: L.toUnits(last.sales, 'thous', units()), type: 'total' },
          { label: 'Себестоимость', value: -L.toUnits(last.cogs, 'thous', units()) },
          { label: 'Коммерч. расходы', value: -L.toUnits(last.b['2210'], 'thous', units()) },
          { label: 'Управленч. расходы', value: -L.toUnits(last.b['2220'], 'thous', units()) },
          { label: 'Проценты и прочее', value: L.toUnits(last.ebt - last.op, 'thous', units()) },
          { label: 'Налог', value: -L.toUnits(last.b['2410'], 'thous', units()) },
          { label: 'Чистая прибыль', value: L.toUnits(last.np, 'thous', units()), type: 'total' }
        ]
      }) + '</div></div></div>' +

      '<div class="sect-title"><h2>Здоровье по группам показателей</h2><span class="line"></span><span class="hint">клик — перейти к коэффициентам группы</span></div>' +
      '<div class="group-cards">' + groupCards + '</div>' +

      '<div class="grid-2" style="margin-top:16px">' +
      '<div class="card"><div class="card-head"><div><h3>' + L.icon('cycle', 15, 'var(--violet)') + 'Динамика показателя</h3><div class="sub">' + h(dr.name) + '</div></div>' +
      '<select class="bare" data-param="dashRatio">' + E.RATIOS.map(r => '<option value="' + r.id + '"' + (r.id === dashRatio.id ? ' selected' : '') + '>' + h(r.short + ' · ' + r.name) + '</option>').join('') + '</select></div>' +
      '<div class="card-body">' + L.lineChart({
        id: 'dr', years: years, height: 236, unit: L.unitName(dr.unit, units()), dec: dec(),
        norm: dr.norm[0] !== null ? dr.norm[0] : dr.norm[1],
        series: [{ name: dr.short, color: P().violet, values: dr.values.map(v => L.toUnits(v, dr.unit, units())) }]
          .concat(S.params.compareIndustry && bm[dr.id] !== undefined ? [{ name: 'Отрасль', color: P().magenta, values: years.map(() => bm[dr.id]) }] : [])
      }) + '<div class="hint-box" style="margin-top:10px">' + h(dr.desc) + '</div></div></div>' +

      '<div class="card"><div class="card-head"><div><h3>' + L.icon('check', 15, 'var(--green)') + 'Контроль качества данных</h3><div class="sub">проверки перед выпуском отчёта</div></div></div>' +
      '<div class="card-body"><div class="checks">' + a.checks.map(ch => '<div class="check ' + ch.severity + '"><span class="ci">' + (ch.severity === 'ok' ? '✓' : ch.severity === 'bad' ? '!' : ch.severity === 'warn' ? '▲' : 'i') + '</span><div><b>' + h(ch.label) + '</b><span>' + h(ch.detail) + '</span></div></div>').join('') + '</div></div></div></div>' +

      '<div class="sect-title"><h2>Экспресс-диагностика банкротства</h2><span class="line"></span><span class="hint">' + a.models.length + ' моделей · клик — подробный разбор</span></div>' +
      '<div class="model-strip">' + modelChips + '</div>' +

      '<div class="sect-title"><h2>Аналитические выводы</h2><span class="line"></span><button class="btn sm ghost" data-act="view" data-view="report">Полный отчёт ' + L.icon('doc', 13) + '</button></div>' +
      '<div class="concl">' + a.conclusions.slice(0, 4).map(cn => '<div class="concl-item tone-' + cn.tone + '"><h4>' + L.icon(cn.tone === 'good' ? 'check' : cn.tone === 'bad' ? 'warn' : 'info', 14, 'var(--tc)') + h(cn.title) + '</h4><p>' + h(cn.text) + '</p></div>').join('') + '</div>';
  }

  /* ============================================================ ОТЧЁТНОСТЬ */
  /* --------------------------------------------------------- формы отчётности */
  // Список форм как в бухгалтерских программах: каждая форма — отдельный экран.
  // Вводимые строки остаются в формах №1 и №2, остальные экраны считаются по ним.
  const STMT_SECTIONS = [
    { id: 'p1', icon: 'table', name: 'Форма №1 — Баланс', hint: 'актив и пассив' },
    { id: 'p2', icon: 'table', name: 'Форма №2 — Отчёт о финансовых результатах', hint: 'доходы и расходы' },
    { id: 'p3', icon: 'table', name: 'Форма №3 — Отчёт об изменениях капитала', hint: 'раздел III баланса' },
    { id: 'p4', icon: 'table', name: 'Форма №4 — Отчёт о движении денежных средств', hint: 'расчётно по формам №1 и №2' },
    { id: 'p5', icon: 'table', name: 'Форма №5 — Пояснения к балансу', hint: 'структура активов и пассивов' },
    { id: 'p6', icon: 'plus', name: 'Дополнительные данные к блоку', hint: 'амортизация, численность, дивиденды, CAPEX' },
    { id: 'p7', icon: 'check', name: 'Проверка взаимоувязки форм', hint: 'контрольные соотношения' },
    { id: 'p8', icon: 'chart', name: 'Абсолютные показатели финансового анализа', hint: 'динамика и темпы роста' }
  ];
  const STMT_NOTES = {
    p3: 'Строки раздела III «Капитал и резервы» вводятся в форме №1 — здесь они показаны вместе с изменением за год (мелким шрифтом под значением).',
    p4: 'Форма №4 не импортируется построчно: потоки считаются по формам №1 и №2, капитальные вложения и дивиденды берутся из дополнительных данных.',
    p5: 'Доли посчитаны по введённым строкам баланса; детализация видов основных средств и запасов в форме не вводится.',
    p7: 'Расхождение до 0,5 тыс. ₽ считается округлением. Красным — ошибки ввода, жёлтым — справочные расхождения.'
  };

  function viewStatements() {
    const c = active(); if (!c) return emptyState();
    const idx = Math.min(S.yearIdx, c.years.length - 1);
    // Таблицы форм №3–№8 показывают все годы компании, поэтому анализ берётся
    // по последнему году: effective() обрезает историю выбранным годом, и при
    // переходе на прошлый год контекстов не хватало на всю таблицу.
    const a = analysisFor(c, c.years.length - 1);
    const years = c.years.map(y => y.year);
    const norms = c.years.map(y => E.normalize(y.data || {}));
    const ctxs = a.ctxs;
    const pad = S.params.density === 'compact' ? '5px 9px' : S.params.density === 'wide' ? '11px 13px' : '8px 11px';
    const sec = STMT_SECTIONS.some(s => s.id === S.ui.stmtSection) ? S.ui.stmtSection : 'p1';
    const num = v => v === null || v === undefined || !isFinite(v) ? '—' : money(v);
    const pctCell = v => v === null || v === undefined || !isFinite(v) ? '—' : fmt(v, 1) + ' %';
    // Пустая ячейка = «не заполнено», а не ноль: 0 пользователь вводит явно.
    const inputVal = v => (v === undefined || v === null || v === '' ? '' : v);
    // Поле ввода: одно место для формы №1/№2 и доп. показателей. Подсказка —
    // прошлый год: в пустой ячейке вместо «0», у заполненной — в title; Δ под
    // числом рисует updateDeltas.
    function cellTd(field, key, yi, raw, hint, opt) {
      const o = opt || {};
      const value = inputVal(raw);
      return '<td style="padding:2px 4px"><input class="cell' + (o.neg ? ' neg' : '') + (value === '' ? ' blank' : '') +
        '" inputmode="decimal" data-' + field + '="' + key + '" data-yi="' + yi +
        '" placeholder="' + (hint || '0') + '"' + (hint ? ' title="Прошлый год: ' + hint + '"' : '') +
        ' value="' + value + '"' + (o.label ? ' aria-label="' + o.label + '"' : '') + '>' +
        (hint ? '<span class="cell-delta"></span>' : '') + '</td>';
    }

    function rowHtml(l) {
      const isSum = !!l.sum;
      const cls = l.grand ? 'grand-row' : (l.total ? 'tot-row' : '');
      return '<tr class="' + cls + '"><td style="padding:' + pad + '">' + (isSum ? '' : '<span style="color:var(--dim);font-family:var(--mono);font-size:11px;margin-right:7px">' + l.code + '</span>') + h(l.label) + '</td>' +
        c.years.map(function (y, i) {
          const v = norms[i][l.code];
          if (isSum) return '<td class="num" style="padding:' + pad + '" data-total="' + l.code + '_' + i + '">' + money(v) + '</td>';
          return cellTd('code', l.code, i, y.data[l.code], prevHint(prevNumber(c, i, 'code', l.code)),
            { neg: l.neg, label: h(l.label) + ' ' + y.year });
        }).join('') + '</tr>';
    }
    function sectionRows(list, title, color) {
      return '<tr class="grp-row" style="--gc:var(--' + color + ')"><td colspan="' + (years.length + 1) + '">' + h(title) + '</td></tr>' +
        list.map(rowHtml).join('');
    }
    function table(inner) {
      return '<div class="tbl-wrap"><table class="data"><thead><tr><th style="min-width:260px">Строка отчётности</th>' +
        years.map((y, i) => '<th data-act="year" data-idx="' + i + '" style="' + (i === idx ? 'color:var(--amber)' : '') + '">' + y + (i === idx ? ' ●' : '') + '</th>').join('') +
        '</tr></thead><tbody>' + inner + '</tbody></table></div>';
    }
    // Таблица «только чтение» по строкам движка: значение за год, под ним — Δ к предыдущему году.
    // Изменение живёт в той же ячейке, поэтому все годы видны без горизонтальной прокрутки.
    function readTable(list) {
      return '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th style="min-width:260px">Строка отчётности</th>' +
        years.map(y => '<th>' + y + '</th>').join('') + '</tr></thead><tbody>' +
        list.map(function (l) {
          return '<tr class="' + (l.total ? 'tot-row' : '') + '"><td><span style="color:var(--dim);font-family:var(--mono);font-size:11px;margin-right:7px">' + l.code + '</span>' + h(l.label) + '</td>' +
            c.years.map(function (y, i) {
              const d = i > 0 ? norms[i][l.code] - norms[i - 1][l.code] : null;
              return '<td class="num">' + money(norms[i][l.code]) +
                (d === null ? '' : '<span class="stmt-delta" style="color:var(--' + (d > 0 ? 'green' : d < 0 ? 'red' : 'muted') + ')">' + (d > 0 ? '+' : '') + money(d) + '</span>') +
                '</td>';
            }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    }

    const balanceDiff = norms.map(n => n['1600'] - n['1700']);
    const anyBad = balanceDiff.some(d => Math.abs(d) > 0.5);

    /* --- форма №1: баланс --- */
    const balanceTable = table(
      sectionRows(E.BALANCE.filter(l => l.sec === 1), 'Актив · Раздел I. Внеоборотные активы', 'blue') +
      sectionRows(E.BALANCE.filter(l => l.sec === 2), 'Актив · Раздел II. Оборотные активы', 'cyan') +
      sectionRows(E.BALANCE.filter(l => l.sec === 3), 'Пассив · Раздел III. Капитал и резервы', 'violet') +
      sectionRows(E.BALANCE.filter(l => l.sec === 4), 'Пассив · Раздел IV. Долгосрочные обязательства', 'amber') +
      sectionRows(E.BALANCE.filter(l => l.sec === 5), 'Пассив · Раздел V. Краткосрочные обязательства', 'red'));

    /* --- форма №2: ОФР --- */
    const pnlTable = table(
      sectionRows(E.PNL.filter(l => l.sec === 6), 'Прибыль от продаж', 'green') +
      sectionRows(E.PNL.filter(l => l.sec === 7), 'Прочие доходы и расходы', 'lime') +
      sectionRows(E.PNL.filter(l => l.sec === 8), 'Совокупный финансовый результат', 'magenta'));

    /* --- форма №3: изменения капитала --- */
    const capitalTable = readTable(E.BALANCE.filter(l => l.sec === 3));

    /* --- форма №4: движение денежных средств --- */
    const cashRows = [
      { label: 'Остаток денежных средств на начало года', get: i => i > 0 ? norms[i - 1]['1250'] : null },
      { label: 'Остаток денежных средств на конец года', total: true, get: i => norms[i]['1250'] },
      { label: 'Изменение остатка за год', get: i => i > 0 ? norms[i]['1250'] - norms[i - 1]['1250'] : null },
      {
        label: 'Операционный поток: EBITDA − налог − ΔЧОК',
        get: function (i) {
          const x = ctxs[i];
          const dwc = x.prev ? x.wc - (x.prev['1200'] - x.prev['1500']) : 0;
          return x.ebitda - Math.max(0, x.p['2410']) - dwc;
        }
      },
      { label: 'Капитальные вложения (доп. данные)', get: i => -ctxs[i].capex },
      { label: 'Свободный денежный поток', total: true, get: i => a.byId.fcfProxy.values[i] },
      { label: 'Выплаченные дивиденды (доп. данные)', get: i => -ctxs[i].dividends }
    ];
    const cashTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th style="min-width:260px">Показатель</th>' +
      years.map(y => '<th>' + y + '</th>').join('') + '</tr></thead><tbody>' +
      cashRows.map(r => '<tr class="' + (r.total ? 'tot-row' : '') + '"><td>' + h(r.label) + '</td>' +
        c.years.map((y, i) => '<td class="num">' + num(r.get(i)) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>';

    /* --- форма №5: пояснения к балансу --- */
    const noteRows = [
      { label: 'Нематериальные активы и НИОКР', codes: ['1110', '1120'], base: '1600' },
      { label: 'Основные средства', codes: ['1150'], base: '1600' },
      { label: 'Финансовые вложения (долгосрочные)', codes: ['1170'], base: '1600' },
      { label: 'Запасы', codes: ['1210'], base: '1600' },
      { label: 'Дебиторская задолженность', codes: ['1230'], base: '1600' },
      { label: 'Денежные средства и эквиваленты', codes: ['1250'], base: '1600' },
      { label: 'Собственный капитал', codes: ['1300'], base: '1700' },
      { label: 'Долгосрочные обязательства', codes: ['1400'], base: '1700' },
      { label: 'Краткосрочные обязательства', codes: ['1500'], base: '1700' }
    ];
    const notesTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th style="min-width:260px">Показатель, доля в валюте баланса</th>' +
      years.map(y => '<th>' + y + '</th>').join('') + '</tr></thead><tbody>' +
      noteRows.map(function (r) {
        return '<tr><td>' + h(r.label) + '</td>' + c.years.map(function (y, i) {
          const n = norms[i];
          const v = r.codes.reduce((s, code) => s + (n[code] || 0), 0);
          return '<td class="num">' + pctCell(n[r.base] ? v / n[r.base] * 100 : null) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';

    /* --- форма №6: дополнительные данные --- */
    const extrasTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th style="min-width:260px">Дополнительные данные</th>' +
      years.map(y => '<th>' + y + '</th>').join('') + '</tr></thead><tbody>' +
      E.EXTRAS.map(x => '<tr><td>' + h(x.label) + '<span style="color:var(--dim);font-size:11px"> · ' + h(x.hint) + '</span></td>' +
        c.years.map((y, i) => cellTd('extra', x.key, i, (y.extra || {})[x.key],
          prevHint(prevNumber(c, i, 'extra', x.key)))).join('') + '</tr>').join('') +
      '</tbody></table></div>';

    /* --- проверка взаимоувязки форм --- */
    const checkDefs = [
      { label: 'Актив = Пассив (стр. 1600 = 1700)', bad: true, f: n => n['1600'] - n['1700'] },
      {
        label: 'Δ нераспределённой прибыли (1370) = чистая прибыль − дивиденды', bad: false,
        f: function (n, i) {
          if (!i) return null;
          const div = (c.years[i].extra || {}).dividends || 0;
          return (n['1370'] - norms[i - 1]['1370']) - (n['2400'] - div);
        }
      },
      {
        label: 'Δ капитала (1300) = совокупный финансовый результат (2500)', bad: false,
        f: (n, i) => i ? (n['1300'] - norms[i - 1]['1300']) - n['2500'] : null
      },
      {
        label: 'Δ денежных средств (1250) = свободный денежный поток', bad: false,
        f: function (n, i) {
          const fcf = a.byId.fcfProxy.values[i];
          return i && fcf !== null ? (n['1250'] - norms[i - 1]['1250']) - fcf : null;
        }
      },
      { label: 'Себестоимость не больше выручки (2120 ≤ 2110)', bad: false, f: n => (n['2110'] > 0 ? Math.max(0, n['2120'] - n['2110']) : null) }
    ];
    const badChecks = checkDefs.filter(function (d) {
      const v = d.f(norms[norms.length - 1], norms.length - 1);
      return d.bad && v !== null && Math.abs(v) >= 0.5;
    }).length;
    const checksTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th style="min-width:260px">Контрольное соотношение</th>' +
      years.map(y => '<th>' + y + '</th>').join('') + '</tr></thead><tbody>' +
      checkDefs.map(function (d) {
        return '<tr><td>' + h(d.label) + '</td>' + c.years.map(function (y, i) {
          const v = d.f(norms[i], i);
          if (v === null) return '<td class="num" style="color:var(--dim)">—</td>';
          const ok = Math.abs(v) < 0.5;
          return '<td class="num" style="color:var(--' + (ok ? 'green' : d.bad ? 'red' : 'amber') + ')">' + (ok ? '✓' : 'Δ ' + money(v)) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';

    // Те же проверки, что в карточке «Проверки»: они смотрят на исходные
    // значения года, а не на пересчитанные из них итоги.
    const yearChecks = '<div style="margin-top:18px"><div class="sens-cap">Проверки отчётного года · ' + years[years.length - 1] + '</div><div class="checks">' +
      a.checks.map(ch => '<div class="check ' + ch.severity + '"><span class="ci">' +
        (ch.severity === 'ok' ? '✓' : ch.severity === 'bad' ? '!' : ch.severity === 'warn' ? '▲' : 'i') + '</span><div><b>' +
        h(ch.label) + '</b><span>' + h(ch.detail) + '</span></div></div>').join('') +
      '</div></div>';

    /* --- абсолютные показатели --- */
    const horiz = a.horizontal;
    const horizTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th style="min-width:260px">Показатель</th>' + years.map(y => '<th>' + y + '</th>').join('') + '<th>CAGR</th>' + years.slice(1).map(y => '<th>Δ ' + y + '</th>').join('') + '</tr></thead><tbody>' +
      horiz.map(r => '<tr><td><span style="color:var(--dim);font-family:var(--mono);font-size:11px;margin-right:6px">' + r.code + '</span>' + h(r.label) + '</td>' +
        r.values.map(v => '<td class="num">' + money(v) + '</td>').join('') +
        '<td class="num" style="color:var(--violet)">' + (r.cagr === null ? '—' : fmt(r.cagr, 1) + '%') + '</td>' +
        r.chain.slice(1).map(v => '<td class="num ' + (v === null ? '' : v >= 100 ? 'cell-good' : 'cell-bad') + '">' + (v === null ? '—' : fmt(v, 1) + '%') + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>' +
      (a.golden ? '<div class="concl" style="margin-top:14px"><div class="concl-item tone-' + (a.golden.ok ? 'good' : 'warn') + '"><h4>«Золотое правило экономики предприятия»</h4><p>' +
        'T прибыли ' + fmt(a.golden.tp, 1) + ' % ' + (a.golden.tp > a.golden.ts ? '>' : '≤') + ' T выручки ' + fmt(a.golden.ts, 1) + ' % ' + (a.golden.ts > a.golden.ta ? '>' : '≤') + ' T активов ' + fmt(a.golden.ta, 1) + ' % ' + (a.golden.ta > 100 ? '>' : '≤') + ' 100 %. ' +
        (a.golden.ok ? 'Соотношение выполняется — интенсивный тип развития, эффективность использования ресурсов растёт.' : 'Соотношение нарушено — рост носит экстенсивный характер, требуется работа над эффективностью.') + '</p></div></div>' : '');

    const bodies = { p1: balanceTable, p2: pnlTable, p3: capitalTable, p4: cashTable, p5: notesTable, p6: extrasTable, p7: checksTable + yearChecks, p8: horizTable };
    const current = STMT_SECTIONS.find(s => s.id === sec);

    const nav = '<nav class="stmt-nav" aria-label="Формы бухгалтерской отчётности">' +
      STMT_SECTIONS.map((s, si) => (s.id === 'p6' ? '<div class="stmt-sep"></div>' : '') +
        '<button class="stmt-item" data-act="stmt-section" data-s="' + s.id + '" aria-current="' + (sec === s.id) + '" title="' + h(s.name) + '">' +
        '<span class="si">' + (si < 5 ? (si + 1) : L.icon(s.icon, 12)) + '</span><span class="sn">' + h(s.name) + '</span>' +
        (s.id === 'p7' && badChecks ? '<span class="sb" title="Расхождений в последнем году: ' + badChecks + '">' + badChecks + '</span>' : '') +
        '</button>').join('') + '</nav>';
    const rsbuHeader = '<section class="standard-hero rsbu-hero"><div class="standard-hero-copy"><div class="standard-eyebrow"><span class="source-dot"></span>РСБУ · факт</div><h1>Исходная отчётность</h1><p>Единый контур для форм бухгалтерской отчётности, контроля качества и загрузки данных. Эти строки — источник всех коэффициентов и моделей ФинСпектра.</p></div><div class="standard-hero-stats"><div><b>' + years.length + '</b><span>периода</span></div><div><b>' + a.completeness.filled + '/' + a.completeness.total + '</b><span>строк заполнено</span></div><div><b>' + (anyBad ? '!' : '✓') + '</b><span>' + (anyBad ? 'баланс требует внимания' : 'баланс сходится') + '</span></div></div></section>';

    return rsbuHeader + '<div class="toolbar">' +
      '<button class="btn sm" data-act="add-year">' + L.icon('plus', 13) + 'Год</button>' +
      '<button class="btn sm" data-act="copy-year">' + L.icon('copy', 13) + 'Копировать ' + (c.years[idx] ? c.years[idx].year : '') + '</button>' +
      '<button class="btn sm" data-act="fill-prev"' + (idx === 0 ? ' disabled' : '') + ' title="' + (idx === 0 ? 'Первый год компании: предыдущего года нет' : 'Перенести незаполненные строки из ' + years[idx - 1] + ' года') + '">' + L.icon('copy', 13) + 'Дозаполнить из ' + (idx === 0 ? '—' : years[idx - 1]) + '</button>' +
      '<button class="btn sm" data-act="del-year"' + (c.years.length < 2 ? ' disabled' : '') + '>' + L.icon('trash', 13) + 'Удалить год</button>' +
      '<div class="sep"></div>' +
      '<button class="btn sm primary" data-act="import-xlsx" title="' + XLSX_TIP + '">' + L.icon('upload', 13) + 'Загрузить отчётность</button>' +
      '<button class="btn sm" data-act="import-xml" title="XML-выгрузка ФНС: строки 1100–2400">' + L.icon('upload', 13) + 'XML</button>' +
      '<button class="btn sm" data-act="import-csv" title="CSV: Код;Показатель;годы">' + L.icon('table', 13) + 'CSV</button>' +
      '<button class="btn sm ghost" data-act="export-stmt-csv" title="Скачать введённые данные таблицей CSV — её же можно загрузить обратно">' + L.icon('download', 13) + 'Скачать CSV</button>' +
      '<button class="btn sm ghost" data-act="sample-xml" title="Скачать образец XML ФНС">' + L.icon('download', 13) + 'Образец XML</button>' +
      '<div class="sep"></div>' +
      '<button class="btn sm" data-act="autobalance">' + L.icon('reset', 13) + 'Уравнять баланс</button>' +
      '<button class="btn sm ghost" data-act="clear-year">Очистить год</button>' +
      '</div>' +

      '<div class="balance-banner ' + (anyBad ? 'bad' : 'ok') + '" id="balanceBanner">' +
      L.icon(anyBad ? 'warn' : 'check', 16, anyBad ? 'var(--red)' : 'var(--green)') +
      '<b>' + (anyBad ? 'Баланс не сходится' : 'Баланс сходится по всем годам') + '</b>' +
      balanceDiff.map((d, i) => '<span style="font-family:var(--mono);color:var(--' + (Math.abs(d) > 0.5 ? 'red' : 'muted') + ')">' + years[i] + ': ' + (Math.abs(d) < 0.5 ? '✓' : 'Δ ' + money(d)) + '</span>').join('') +
      (anyBad ? '<button class="btn sm" data-act="autobalance">Уравнять через стр. 1370</button>' : '') +
      '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">Значения в тыс. ₽ · отрицательные статьи вводите положительным числом — знак учтён в формуле</span>' +
      '</div>' +

      '<div class="balance-banner ' + (a.completeness.criticalMissing.length ? 'warn' : 'ok') + '">' +
      L.icon(a.completeness.criticalMissing.length ? 'warn' : 'check', 16, a.completeness.criticalMissing.length ? 'var(--amber)' : 'var(--green)') +
      '<b>Заполнено ' + a.completeness.filled + ' из ' + a.completeness.total + ' строк</b>' +
      (a.completeness.assumed.length
        ? '<span>' + a.completeness.assumed.length + ' не заполнено — при расчёте принято за ноль</span>'
        : '<span>Все строки заполнены явно</span>') +
      (a.completeness.partial
        ? '<span style="color:var(--amber)">' + a.completeness.partial + ' коэффициентов без оценки</span>'
        : '') +
      (a.completeness.extrasAssumed.length
        ? '<span style="color:var(--dim)">доп. показатели: ' + a.completeness.extrasAssumed.length + ' не задано</span>'
        : '') +
      (a.completeness.assumed.length
        ? '<details style="margin-left:auto;max-width:100%"><summary style="cursor:pointer;color:var(--muted);font-size:11.5px">Какие строки не заполнены</summary>' +
          '<div style="margin-top:7px;color:var(--text-2);font-size:11.5px;line-height:1.7">' + h(a.completeness.missingLabels.join('; ')) + '</div></details>'
        : '') +
      '</div>' +

      '<div class="stmt-shell">' + nav +
      '<div class="stmt-body"><div class="sect-title" style="margin-top:0"><h2>' + h(current.name) + '</h2><span class="line"></span><span class="hint">' + h(current.hint) + '</span></div>' +
      bodies[sec] +
      (STMT_NOTES[sec] ? '<div class="hint-box" style="margin-top:12px">' + h(STMT_NOTES[sec]) + '</div>' : '') +
      '</div></div>';
  }

  /* ========================================================= РСБУ И МСФО */
  // Переключатель стандарта, таблица маппинга статей и пометка оценочных
  // пересчётов. Числа РСБУ не пересчитываются: статья МСФО собирается из тех
  // же строк (слой данных — src/standards.js), а способ переноса говорит,
  // нужна ли профессиональная корректировка.
  function viewStandards() {
    const a = A(); if (!a) return emptyState();
    const c = active();
    const idx = Math.min(S.yearIdx, c.years.length - 1);
    const year = c.years[idx].year;
    const norm = E.normalize(c.years[idx].data || {});
    const std = S.ui.standard === 'ifrs' ? 'ifrs' : 'rsbu';
    const lines = E.standardRows(norm);
    const stat = E.mappingStats();
    const M = E.IFRS_METHODS;
    const info = E.STANDARDS.find(s => s.id === std) || E.STANDARDS[0];

    const badge = l => {
      const m = M[l.method];
      const tone = l.method === 'estimated' ? 'warn' : l.method === 'direct' ? 'good' : 'na';
      return '<span class="st-badge st-' + tone + '">' + h(m.short + ' · ' + m.name) + '</span>';
    };
    const srcLabel = l => l.src.length
      ? l.src.map(p => '<span style="font-family:var(--mono)">' + (p.sign === -1 ? '−' : '') + p.code + '</span> ' + h((E.LINE_BY_CODE[p.code] || {}).label || '')).join('<br>')
      : '<span style="color:var(--amber)">строки-аналога в РСБУ нет</span>';

    function mapTable(list) {
      return '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr>' +
        '<th style="min-width:250px">Статья МСФО</th><th>Ссылка</th><th style="min-width:230px">Строки РСБУ</th>' +
        '<th>Способ переноса</th><th>' + year + ', тыс. ₽</th><th style="min-width:260px">Комментарий</th></tr></thead><tbody>' +
        list.map(function (l) {
          const est = l.method === 'estimated';
          return '<tr class="' + (l.total ? 'tot-row' : '') + '"><td>' + h(l.name) + '</td>' +
            '<td style="font-family:var(--mono);font-size:11px;color:var(--dim)">' + h(l.ref) + '</td>' +
            '<td style="font-size:11.5px;color:var(--text-2);line-height:1.5">' + srcLabel(l) + '</td>' +
            '<td>' + badge(l) + '</td>' +
            '<td class="num' + (est ? ' cell-warn' : '') + '">' + (l.value === null ? '—' : (est ? '≈ ' : '') + money(l.value)) + '</td>' +
            '<td style="font-size:11.5px;color:var(--muted);white-space:normal;line-height:1.5">' + h(l.note) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    const blocks = E.IFRS_STATEMENTS.map(function (s) {
      const list = lines.filter(l => l.stmt === s.id);
      return '<div class="sect-title"><h2>' + h(s.name) + '</h2><span class="line"></span>' +
        '<span class="hint">' + h(s.hint) + '</span></div>' + mapTable(list);
    }).join('');

    const banner = std === 'ifrs'
      ? '<div class="balance-banner warn">' + L.icon('warn', 16, 'var(--amber)') +
        '<b>Стандарт: МСФО · представление из РСБУ</b>' +
        '<span>Оценочных пересчётов: <b>' + stat.estimated + ' из ' + stat.total + '</b> строк. Суммы перенесены из РСБУ без корректировок и помечены знаком ≈ — перед публикацией отчётности по МСФО их нужно подтвердить.</span>' +
        '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">Период: ' + year + ' · ' + h(c.name) + '</span></div>'
      : '<div class="balance-banner ok">' + L.icon('check', 16, 'var(--green)') +
        '<b>Стандарт: РСБУ</b>' +
        '<span>Числа анализа берутся из форм №1 и №2 без пересчёта: коэффициенты, модели банкротства и отчёт остаются неизменными. Маппинг ниже показывает, как эти же суммы ложатся в статьи МСФО.</span>' +
        '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">Период: ' + year + ' · ' + h(c.name) + '</span></div>';

    const adjTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr>' +
      '<th style="min-width:250px">Оценочный пересчёт</th><th>Стандарт</th><th style="min-width:210px">Затрагивает статьи</th>' +
      '<th style="min-width:220px">Влияние</th><th style="min-width:280px">Почему нужна оценка</th></tr></thead><tbody>' +
      E.IFRS_ADJUSTMENTS.map(function (x) {
        const names = x.lines.map(function (id) { const l = lines.find(v => v.id === id); return h(l ? l.name : id); });
        return '<tr><td>' + h(x.name) + '</td><td style="font-family:var(--mono);font-size:11px;color:var(--dim)">' + h(x.ref) + '</td>' +
          '<td style="font-size:11.5px;color:var(--text-2);line-height:1.5">' + names.join('<br>') + '</td>' +
          '<td style="font-size:11.5px;color:var(--amber);line-height:1.5">' + h(x.effect) + '</td>' +
          '<td style="font-size:11.5px;color:var(--muted);white-space:normal;line-height:1.5">' + h(x.note) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    const ifrsHeader = '<section class="standard-hero ' + (std === 'ifrs' ? 'ifrs-hero' : 'rsbu-hero') + '"><div class="standard-hero-copy"><div class="standard-eyebrow"><span class="source-dot"></span>' + (std === 'ifrs' ? 'МСФО · bridge' : 'РСБУ · методическая карта') + '</div><h1>' + (std === 'ifrs' ? 'Сверка РСБУ → МСФО' : 'Карта соответствия стандартов') + '</h1><p>' + (std === 'ifrs' ? 'Представление статей МСФО из исходных строк РСБУ: прямой перенос, агрегация и места, где требуется профессиональное суждение.' : 'Проверьте, как строки РСБУ сопоставляются со статьями МСФО. Этот экран объясняет методику и не меняет исходные суммы.') + '</p></div><div class="standard-hero-stats"><div><b>' + stat.total + '</b><span>статей bridge</span></div><div><b>' + stat.direct + '</b><span>прямой перенос</span></div><div><b>' + stat.estimated + '</b><span>оценочных зон</span></div></div></section>';

    return ifrsHeader + '<div class="toolbar">' +
      '<div class="seg" style="min-width:240px">' +
      E.STANDARDS.map(s => '<button data-act="std" data-s="' + s.id + '" aria-pressed="' + (std === s.id) + '">' + L.icon('book', 13) + h(s.name) + '</button>').join('') +
      '</div>' +
      '<span style="font-size:11.5px;color:var(--muted)">' + h(info.full) + ' · ' + h(info.basis) + '</span>' +
      '<div class="sep"></div>' +
      '<span style="font-size:11.5px;color:var(--dim)">Строк в маппинге: ' + stat.total + ' · прямых ' + stat.direct + ' · агрегация ' + stat.aggregate + ' · оценочных ' + stat.estimated + '</span>' +
      '<button class="btn sm ghost" data-act="view" data-view="statements">' + L.icon('table', 13) + 'Исходные формы</button>' +
      '</div>' + banner +
      blocks +
      '<div class="sect-title" style="margin-top:18px"><h2>Оценочные пересчёты</h2><span class="line"></span>' +
      '<span class="hint">' + stat.estimated + ' статей требуют профессионального суждения</span></div>' + adjTable +
      '<div class="hint-box" style="margin-top:12px">Маппинг — методический ориентир, а не замена учётной политики: он показывает, из каких строк РСБУ собирается каждая статья МСФО и где сумма переносится с допущением.</div>';
  }

  /* ==================================================== ЭКОНОМИЧЕСКИЙ АНАЛИЗ */
  // Добавленная стоимость, эффективность ресурсов и производительность.
  // Показатели считаются из тех же контекстов года, что и коэффициенты, и не
  // меняют ни их, ни числа РСБУ; слой данных — src/economics.js.
  function viewEconomics() {
    const a = A(); if (!a) return emptyState();
    const c = active();
    const years = a.ctxs.map(x => x.year);
    const rows = E.economicRows(a.ctxs);
    const by = {}; rows.forEach(r => by[r.id] = r);
    const last = a.last;
    const pad = S.params.density === 'compact' ? '4px 9px' : S.params.density === 'wide' ? '11px 13px' : '7px 11px';

    const va = by.va, share = by.vaShare, perHead = by.vaPerHead, matReturn = by.materialReturn;
    const econPartial = rows.filter(r => r.partial).length;
    const banner = '<div class="balance-banner ' + (va.value > 0 ? 'ok' : 'warn') + '">' + L.icon('pulse', 16, 'var(--' + (va.value > 0 ? 'green' : 'amber') + ')') +
      '<b>Добавленная стоимость за ' + last.year + '</b>' +
      '<span>ДС: <b>' + money(va.value) + ' ' + moneyU() + '</b>' + (share.value === null ? '' : ' · ' + fmt(share.value, 1) + ' % выручки') + '</span>' +
      '<span>На работника: <b>' + (perHead.value === null ? 'нужна численность' : money(perHead.value) + ' ' + L.unitName('rub', units())) + '</b></span>' +
      '<span>Материалоотдача: <b>' + (matReturn.value === null ? '—' : fmt(matReturn.value, 2) + ' ₽/₽') + '</b></span>' +
      '<span>Без оценки: <b' + (econPartial ? ' style="color:var(--amber)"' : '') + '>' + econPartial + '</b> из ' + rows.length + '</span>' +
      '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">' + h(c.name) + '</span></div>';

    const chart = '<div class="card" style="padding:14px;margin-bottom:16px">' +
      '<div class="sect-title" style="margin-top:0"><h2>Созданная и потреблённая стоимость</h2><span class="line"></span>' +
      '<span class="hint">' + h(moneyU()) + ' по годам</span></div>' +
      L.lineChart({
        id: 'econ-va', years: years, height: 210, width: 640, unit: moneyU(), dec: 0,
        series: [
          { name: 'Добавленная стоимость', color: P().cyan, values: by.va.values.map(v => L.toUnits(v, 'thous', units())) },
          { name: 'Материальные затраты', color: P().amber, values: by.material.values.map(v => L.toUnits(v, 'thous', units())) }
        ]
      }) + '</div>';

    function table(list) {
      return '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr>' +
        '<th style="min-width:290px">Показатель</th><th>Ед.</th>' +
        years.map(y => '<th>' + y + '</th>').join('') +
        '<th>Δ год</th>' + (S.params.sparks ? '<th>Тренд</th>' : '') +
        '<th style="min-width:280px">Комментарий</th></tr></thead><tbody>' +
        list.map(function (r) {
          const up = r.delta === null ? null : r.delta > 0;
          const col = r.delta === null ? 'dim' : (r.dir === 'low' ? !up : up) ? 'green' : 'red';
          return '<tr><td style="padding:' + pad + '"><div class="rname"><span class="dot" style="background:var(--' + (E.ECON_GROUPS.find(g => g.id === r.grp) || {}).color + ')"></span>' +
            '<span>' + h(r.name) + '</span><span style="color:var(--dim);font-family:var(--mono);font-size:11px">' + h(r.short) + '</span>' +
            (r.partial ? '<span style="color:var(--amber);cursor:help" title="' + h(missTitle(r.missing)) + '">•</span>' : '') + '</div></td>' +
            '<td style="color:var(--muted);font-size:11px;white-space:nowrap">' + h(L.unitName(r.unit, units())) + '</td>' +
            r.values.map(function (v, i) {
              const lastCell = i === r.values.length - 1;
              return '<td class="num" style="padding:' + pad + (lastCell ? ';font-weight:650' : ';color:var(--text-2)') + '">' + unitFmt(v, r.unit) + '</td>';
            }).join('') +
            '<td class="num" style="color:var(--' + col + ')">' + signedFmt(r.delta, r.unit) + '</td>' +
            (S.params.sparks ? '<td>' + L.spark(r.values.map(v => L.toUnits(v, r.unit, units())), P()[col] || P().dim, 66, 20) + '</td>' : '') +
            '<td style="font-size:11.5px;color:var(--muted);white-space:normal;line-height:1.5">' + h(r.note) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    const blocks = E.ECON_GROUPS.map(function (g) {
      return '<div class="sect-title"><h2>' + h(g.name) + '</h2><span class="line"></span>' +
        '<span class="hint">' + h(g.hint) + '</span></div>' + table(rows.filter(r => r.grp === g.id));
    }).join('');

    return banner + chart + blocks +
      '<div class="hint-box" style="margin-top:12px">Добавленная стоимость — выручка минус материальные затраты. Материальные затраты оценены как себестоимость без амортизации: оплата труда в формах №1–№2 отдельной строкой не выделяется, поэтому показатель и производные от него — оценка, а не данные управленческого учёта. Коэффициенты, модели и отчёт считаются по неизменённым суммам РСБУ.</div>';
  }

  /* ===================================================== УПРАВЛЕНЧЕСКИЙ АНАЛИЗ */
  // KPI против целей, рычаги DuPont, сценарий «что если», прогноз и записка
  // для руководства. Всё считается по результатам Модулей 1–2; числа РСБУ,
  // коэффициенты и модели не пересчитываются — слой данных src/management.js.
  function mgmtForecast(a) {
    const defs = {
      sales: { name: 'Выручка', series: a.ctxs.map(x => x.sales) },
      ebitda: { name: 'EBITDA', series: a.ctxs.map(x => x.ebitda) },
      np: { name: 'Чистая прибыль', series: a.ctxs.map(x => x.np) }
    };
    const key = defs[S.ui.mgmtForecast] ? S.ui.mgmtForecast : 'sales';
    const def = defs[key];
    return {
      key: key, name: def.name, method: S.ui.mgmtMethod, horizon: S.ui.mgmtHorizon,
      values: def.series, forecast: E.forecastSeries(def.series, S.ui.mgmtHorizon, S.ui.mgmtMethod),
      years: a.ctxs.map(x => x.year)
    };
  }
  function mgmtTargetText(k) {
    const u = k.unit === 'x' ? '×' : '%';
    const d = k.unit === 'x' ? 2 : 0;
    if (k.dir === 'range') return 'цель ' + fmt(k.target[0], 2) + '–' + fmt(k.target[1], 2) + ' ' + u;
    if (k.dir === 'high') return 'цель ≥ ' + fmt(k.target[0], d) + ' ' + u;
    return 'цель ≤ ' + fmt(k.target[1], d) + ' ' + u;
  }
  function mgmtValue(v, unit) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return fmt(v, unit === 'x' ? 2 : 1);
  }
  // Пересчитывает узлы DuPont при движении рычага без полной перерисовки:
  // иначе ползунок терял бы фокус на каждом шаге.
  function syncDupont() {
    const a = A();
    if (!a || !a.dupont) return;
    const d = E.applyDupontLevers(a.dupont, S.ui.mgmtDupont);
    E.MGMT_LEVERS.forEach(function (l) {
      const v = l.id === 'margin' ? d.margin : l.id === 'turn' ? d.turn : d.lev;
      const el = $('#mg_val_' + l.id);
      if (el) el.textContent = fmt(v, l.id === 'margin' ? 1 : 2) + (l.id === 'margin' ? ' %' : ' ×');
      const lb = $('#mg_lbl_' + l.id);
      if (lb) lb.textContent = S.ui.mgmtDupont[l.id] + ' %';
    });
    const roe = $('#mg_roe_adj');
    if (roe) roe.textContent = fmt(d.roe, 1) + ' %';
    const dl = $('#mg_roe_delta');
    if (dl) {
      dl.textContent = (d.roe >= a.dupont.roe ? '+' : '') + fmt(d.roe - a.dupont.roe, 1) + ' п. п.';
      dl.className = d.roe >= a.dupont.roe ? 'mg-dev-up' : 'mg-dev-down';
    }
  }
  function mgmtNoteText(a, k) {
    const lines = [];
    lines.push('ФинСпектр · управленческая записка');
    lines.push(a.company.name + ' · ' + a.last.year + ' · рейтинг ' + a.ratingScore + ' / 100 (' + a.rating.label + ')');
    // База, диапазон и пометка предварительного класса — рядом с рейтингом,
    // как в карточке: в записке нет места для отдельной сноски.
    lines.push(baseText(a) + '.');
    const bandNote = E.bandText(a.ratingBand, { empty: '' });
    if (bandNote) lines.push('Диапазон балла — ' + bandNote + '.');
    lines.push('');
    lines.push('KPI: в цели ' + k.counts.good + ' из ' + k.rows.length + ', пограничных ' + k.counts.warn + ', вне цели ' + k.counts.bad + ' (KPI-скор ' + k.score + ' / 100).');
    k.rows.filter(r => r.status !== 'good').slice(0, 5).forEach(function (r) {
      lines.push('• ' + r.name + ': ' + (r.partial ? 'нет данных' : mgmtValue(r.value, r.unit) + (r.unit === 'x' ? ' ×' : ' %')) + ' при ' + mgmtTargetText(r) + ' · ' + r.cfo + '.');
    });
    if (scActive()) {
      lines.push('');
      lines.push('Сценарий «что если»: ' + scSummary(S.params.scenario).join(', ') + ' к факту.');
    }
    if (a.dupont) {
      const d = E.applyDupontLevers(a.dupont, S.ui.mgmtDupont);
      lines.push('');
      lines.push('DuPont: ROE = маржа ' + fmt(d.margin, 1) + ' % × оборачиваемость ' + fmt(d.turn, 2) + ' × рычаг ' + fmt(d.lev, 2) + ' = ' + fmt(d.roe, 1) + ' % (факт ' + fmt(a.dupont.roe, 1) + ' %).');
    }
    const f = mgmtForecast(a);
    if (f.forecast.length) {
      const m = E.FORECAST_METHODS.find(x => x.id === f.method) || E.FORECAST_METHODS[0];
      lines.push('');
      lines.push('Прогноз · ' + m.name.toLowerCase() + ', ' + f.horizon + ' пер.: ' + f.name + ' ' +
        f.forecast.map((v, i) => (f.years[f.years.length - 1] + i + 1) + ' — ' + money(v)).join(', ') + '.');
    }
    const rec = a.conclusions.find(x => x.grp === 'rec');
    if (rec) {
      lines.push('');
      lines.push('Решения: ' + rec.items.slice(0, 3).join(' '));
    }
    return lines.join('\n');
  }
  /* ------------------------------------------------ чувствительность */
  // Таблица сетки: строки — объём, столбцы — цена. Цвет ячейки — отклонение
  // от базовой (100 % / 100 %), которая выделяется рамкой.
  function sensTable(cap, values, prices, volumes) {
    const baseVal = values[2] && values[2][2];
    return '<div class="sens-block"><div class="sens-cap">' + h(cap) + '</div>' +
      '<div class="tbl-wrap" style="max-height:none"><table class="data sens-tbl"><thead><tr>' +
      '<th>Объём \\ Цена</th>' +
      prices.map(p => '<th class="num">' + p + ' %</th>').join('') + '</tr></thead><tbody>' +
      volumes.map(function (v, ri) {
        return '<tr><th class="num sens-rh">' + v + ' %</th>' + values[ri].map(function (val, ci) {
          const d = val - baseVal;
          const cls = (ri === 2 && ci === 2) ? 'sens-base' : d > 0 ? 'sens-up' : d < 0 ? 'sens-down' : '';
          return '<td class="num ' + cls + '">' + money(val) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  /* ---------------------------------------- факт / сценарий / дельта */
  const CMP_LINES = [
    { code: '2110', name: 'Выручка', inv: false },
    { code: '2120', name: 'Себестоимость', inv: true },
    { code: '2210', name: 'Коммерческие расходы', inv: true },
    { code: '2220', name: 'Управленческие расходы', inv: true },
    { code: '2200', name: 'Прибыль от продаж', inv: false },
    { code: '2330', name: 'Проценты к уплате', inv: true },
    { code: '2300', name: 'Прибыль до налога', inv: false },
    { code: '2410', name: 'Налог на прибыль', inv: true },
    { code: '2400', name: 'Чистая прибыль', inv: false }
  ];
  /* Строки «факт → сценарий»: одна арифметика для таблицы и вопроса, чтобы
     дельта в чате не расходилась с экраном. */
  function scenarioRows(factD, curD) {
    return CMP_LINES.map(function (l) {
      const fact = factD[l.code] || 0, cur = curD[l.code] || 0;
      return { name: l.name, inv: l.inv, fact: fact, cur: cur, delta: cur - fact };
    });
  }
  /* Вопрос о дельте: рычаги, строки ОФР и водопад — всё, что модели нужно
     знать, не угадывая источник изменения. */
  function scenarioAsk(a, factD, curD, bridge) {
    const changes = scenarioRows(factD, curD).filter(r => Math.abs(r.delta) >= 1)
      .map(r => r.name + ' ' + signedMoney(r.delta)).join('; ');
    const steps = bridge.steps.filter(s => s.value).map(s => s.label + ' ' + signedMoney(s.value)).join('; ');
    return 'Объясни дельту сценария «что если» к факту для компании ' + a.company.name + ' (' + a.last.year + ').\n' +
      'Активные рычаги: ' + scSummary(S.params.scenario).join(', ') + ' к факту.\n' +
      'Итог: Δ чистой прибыли ' + signedMoney(bridge.delta) + ' ' + moneyU() +
      ' (факт ' + money(bridge.fact) + ' → сценарий ' + money(bridge.cur) + ').\n' +
      (changes ? 'Изменения по строкам ОФР: ' + changes + '.\n' : '') +
      (steps ? 'Водопад: ' + steps + '.\n' : '') +
      'Какой рычаг дал основной эффект, почему дельта именно такая и что из этого следует для управленческого решения?';
  }
  function scenarioCompareCard(factD, curD, factEbitda, curEbitda, bridge) {
    const row = function (r) {
      const better = r.inv ? r.delta < 0 : r.delta > 0;
      const col = Math.abs(r.delta) < 1 ? 'dim' : better ? 'green' : 'red';
      return '<tr><td>' + h(r.name) + '</td><td class="num">' + money(r.fact) + '</td>' +
        '<td class="num" style="font-weight:650">' + money(r.cur) + '</td>' +
        '<td class="num" style="color:var(--' + col + ')">' + (Math.abs(r.delta) < 1 ? '—' : signedMoney(r.delta)) + '</td></tr>';
    };
    const table = '<div class="tbl-wrap" style="max-height:none"><table class="data cmp-tbl"><thead><tr>' +
      '<th>Строка ОФР</th><th class="num">Факт</th><th class="num">Сценарий</th><th class="num">Δ</th></tr></thead><tbody>' +
      scenarioRows(factD, curD).map(row).join('') +
      row({ name: 'EBITDA', fact: factEbitda, cur: curEbitda, delta: curEbitda - factEbitda, inv: false }) + '</tbody></table></div>';

    /* Короткий водопад: факт → шаги по строкам ОФР → сценарий. Сумма шагов
       равна ΔЧП, поэтому последний столбец всегда сходится с таблицей. */
    const cols = [{ label: 'Факт', v: bridge.fact, from: 0, total: true }];
    let run = bridge.fact;
    bridge.steps.forEach(function (s) {
      cols.push({ label: s.short, v: s.value, from: run, total: false, title: s.label });
      run += s.value;
    });
    cols.push({ label: 'Сценарий', v: bridge.cur, from: 0, total: true });
    const levels = [];
    cols.forEach(c => { levels.push(c.from, c.from + c.v); });
    const min = Math.min.apply(null, levels.concat([0]));
    const max = Math.max.apply(null, levels.concat([0]));
    const span = (max - min) || 1;
    const wf = '<div class="wf">' + cols.map(function (c) {
      const cls = c.total ? 'total' : c.v >= 0 ? 'up' : 'down';
      const top = c.from + Math.max(0, c.v);
      const style = 'bottom:' + ((top - min) / span * 100).toFixed(2) + '%;height:' + (Math.abs(c.v) / span * 100).toFixed(2) + '%';
      return '<div class="wf-col" title="' + h((c.title || c.label) + ': ' + money(c.v)) + '">' +
        '<span class="wf-v ' + cls + '">' + (c.total ? '' : (c.v > 0 ? '+' : '')) + L.compact(c.v) + '</span>' +
        '<div class="wf-track"><i class="wf-bar ' + cls + '" style="' + style + '"></i>' +
        '<i class="wf-zero" style="bottom:' + ((0 - min) / span * 100).toFixed(2) + '%"></i></div>' +
        '<span class="wf-k">' + h(c.label) + '</span></div>';
    }).join('') + '</div>';

    return '<div class="card cmp-card" style="margin-bottom:16px"><div class="card-head"><div><h3>' +
      L.icon('table', 15, 'var(--cyan)') + 'Факт / сценарий / дельта</h3>' +
      '<div class="sub">ключевые строки ОФР и EBITDA · Δ ЧП <b style="color:var(--' + (bridge.delta >= 0 ? 'green' : 'red') + ')">' +
      signedMoney(bridge.delta) + '</b></div></div>' +
      (scActive() ? '<button class="btn sm ghost" data-act="scenario-explain">' + L.icon('sparkle', 12) + 'Объяснить дельту</button>' : '') +
      '</div>' +
      '<div class="card-body"><div class="cmp-grid">' + table + wf + '</div>' +
      '<div class="hint-box" style="margin-top:10px">Водопад объясняет изменение ЧП: выручка, затраты, проценты и налог, а остаток отнесён к прочим доходам и расходам. При нейтральном сценарии все дельты нулевые.</div></div></div>';
  }
  function scenarioLibraryCard() {
    const items = namedScen.length
      ? namedScen.map(s => '<div class="scen-item"><button class="chip scen-apply" data-act="scen-apply" data-id="' + s.id + '" title="Применить сценарий">' +
        L.icon('dice', 11) + h(s.name) + '</button><button class="scen-del" data-act="scen-del" data-id="' + s.id + '" aria-label="Удалить сценарий">×</button></div>').join('')
      : '<span style="color:var(--dim);font-size:11.5px">Пока пусто: задайте рычаги и сохраните набор.</span>';
    return '<div class="card scen-card" style="margin-bottom:16px"><div class="card-head"><div><h3>' +
      L.icon('copy', 15, 'var(--lime)') + 'Сценарии</h3>' +
      '<div class="sub">наборы рычагов в localStorage · экспорт и импорт JSON</div></div>' +
      '<div class="scen-io"><button class="btn sm ghost" data-act="scen-export">' + L.icon('download', 12) + 'Экспорт</button>' +
      '<button class="btn sm ghost" data-act="scen-import">' + L.icon('upload', 12) + 'Импорт</button></div></div>' +
      '<div class="card-body"><div class="scen-save"><input id="scenName" placeholder="Название сценария" maxlength="60" aria-label="Название сценария">' +
      '<button class="btn sm primary" data-act="scen-save">' + L.icon('check', 12) + 'Сохранить</button></div>' +
      '<div class="scen-list">' + items + '</div>' +
      '<div class="hint-box" style="margin-top:10px">Клик по названию применяет набор рычагов; сохранение с тем же именем обновляет сценарий. Сценарии хранятся в браузере и не попадают в снимок рабочего места.</div></div></div>';
  }

  function sensitivityCard(sens) {
    if (!sens) return '';
    const tor = sens.tornado, be = sens.breakeven;
    const maxSwing = tor.reduce((m, r) => Math.max(m, Math.abs(r.npHigh), Math.abs(r.npLow)), 0) || 1;
    const torRows = tor.map(function (r) {
      const lo = Math.min(r.npDown, r.npUp), hi = Math.max(r.npDown, r.npUp);
      const left = 50 + lo / maxSwing * 50;
      const width = Math.max(1.5, (hi - lo) / maxSwing * 50);
      const cls = hi <= 0 ? 'down' : lo >= 0 ? 'up' : 'mix';
      return '<div class="sens-tor-row">' +
        '<span class="sens-tor-k">' + h(r.label) + '</span>' +
        '<span class="sens-tor-track"><i class="sens-tor-zero"></i>' +
        '<i class="sens-tor-bar ' + cls + '" style="left:' + left.toFixed(2) + '%;width:' + width.toFixed(2) + '%"></i></span>' +
        '<span class="sens-tor-v"><b class="' + (r.npLow < 0 ? 'down' : '') + '">' + (r.npLow > 0 ? '+' : '') + money(r.npLow) + '</b>' +
        ' <b class="' + (r.npHigh > 0 ? 'up' : '') + '">' + (r.npHigh > 0 ? '+' : '') + money(r.npHigh) + '</b></span></div>';
    }).join('');
    const tile = function (name, value, unit, extra) {
      return '<div class="sens-be-tile"><span class="sens-be-k">' + h(name) + '</span>' +
        '<b class="sens-be-v">' + value + (unit ? '<small>' + unit + '</small>' : '') + '</b>' +
        (extra ? '<span class="sens-be-n">' + h(extra) + '</span>' : '') + '</div>';
    };
    const beTiles = be.reachable
      ? tile('Точка безубыточности', money(be.beRevenue), '', 'выручка без прибыли') +
        tile('Безубыточный объём', fmt(be.beVolume, 0), ' %', 'к базовому объёму') +
        tile('Маржинальный доход', fmt(be.cmRatio, 1), ' %', 'доля в выручке') +
        tile('Запас финансовой прочности', fmt(be.safety, 1), ' %', 'падение выручки до нуля')
      : tile('Точка безубыточности', 'не достигается', '', 'маржинальный доход не положителен') +
        tile('Маржинальный доход', fmt(be.cmRatio, 1), ' %', 'доля в выручке') +
        tile('Постоянные затраты', money(be.fixed), '', 'не покрываются выручкой') +
        tile('Запас прочности', '—', '', 'нет точки отсчёта');
    return '<div class="card sens-card" style="margin-bottom:16px"><div class="card-head"><div><h3>' +
      L.icon('pulse', 15, 'var(--violet)') + 'Чувствительность · цена, объём, рычаги</h3>' +
      '<div class="sub">сетка 5×5 к текущему сценарию, tornado ±' + FSN.SHIFT + ' %, точка безубыточности по полным затратам</div></div></div>' +
      '<div class="card-body">' +
      (sens.partial
        ? '<div class="hint-box" style="margin-bottom:10px;border-color:var(--amber)">Сетка, tornado и безубыточность считаны по неполным данным: ' +
          h(missTitle(sens.missing)) + '. Числа справочные.</div>'
        : '') +
      '<div class="sens-grids">' + sensTable('Чистая прибыль', sens.grid.np, sens.grid.prices, sens.grid.volumes) +
      sensTable('EBITDA', sens.grid.ebitda, sens.grid.prices, sens.grid.volumes) + '</div>' +
      '<div class="sens-tor"><div class="sens-cap">Tornado · отклонение ЧП при сдвиге рычага</div>' +
      '<div class="sens-tor-head"><span>Рычаг</span><span>−' + FSN.SHIFT + ' % … +' + FSN.SHIFT + ' %</span></div>' +
      torRows + '</div>' +
      '<div class="sens-be">' + beTiles + '</div>' +
      '<div class="hint-box" style="margin-top:10px">Сетка и tornado пересчитывают отчётный год тем же движком: остальные рычаги остаются в текущем положении, поэтому нейтральный сценарий возвращает фактические числа РСБУ. Безубыточность считается по полным затратам (себестоимость, коммерческие и управленческие) с делением на переменную и постоянную часть по доле переменных затрат.</div>' +
      '</div></div>';
  }

  function viewManagement() {
    const a = A(); if (!a) return emptyState();
    const c = active();
    const idx = Math.min(S.yearIdx, c.years.length - 1);
    const k = E.managementKpis(a);
    const f = mgmtForecast(a);
    const sc = S.params.scenario;
    const scOn = scActive();
    const baseA = scOn ? E.analyze(effective(c, idx, scDefaults()), S.params) : a;
    const baseEcon = {}; E.economicRows(baseA.ctxs).forEach(r => baseEcon[r.id] = r);
    const curEcon = {}; E.economicRows(a.ctxs).forEach(r => curEcon[r.id] = r);
    const dup = a.dupont ? E.applyDupontLevers(a.dupont, S.ui.mgmtDupont) : null;
    const sens = sensitivityFor(c, idx, a.ctxs);
    const factD = E.normalize(c.years[idx].data);
    const curD = E.normalize(effective(c, idx).years[idx].data);
    const bridge = SCEN.npBridge(factD, curD);

    /* ------------------------------------------------------------ KPI */
    const cards = k.rows.map(function (r) {
      const col = r.status === 'good' ? 'amber' : r.status === 'warn' ? 'amber' : r.status === 'bad' ? 'red' : 'dim';
      const dev = r.deviation === null ? '—' : (r.deviation > 0 ? '+' : '') + fmt(r.deviation, 1) + ' % к цели';
      return '<div class="mg-kpi ' + r.status + '">' +
        '<div class="mg-kpi-h"><span class="mg-light"></span><b>' + h(r.short) + '</b><span class="mg-cfo">' + h(r.cfo) + '</span></div>' +
        '<div class="mg-kpi-v"' + (r.partial ? ' title="' + h(missTitle(r.missing)) + '"' : '') + '>' + (r.partial ? '—' : mgmtValue(r.value, r.unit)) + '<span>' + (r.unit === 'x' ? '×' : '%') + '</span></div>' +
        '<div class="mg-kpi-t">' + h(mgmtTargetText(r)) + ' · <b style="color:var(--' + col + ')">' + dev + '</b></div>' +
        (S.params.sparks ? '<div class="mg-kpi-s">' + L.spark(r.values, P()[col] || P().dim, 96, 20) + '</div>' : '') +
        '</div>';
    }).join('');
    const worst = k.rows.filter(r => r.status === 'bad').slice(0, 2);
    const banner = '<div class="balance-banner ' + (k.counts.bad ? 'bad' : k.counts.warn ? 'warn' : 'ok') + '">' +
      L.icon(k.counts.bad ? 'warn' : 'check', 16, 'var(--' + (k.counts.bad ? 'red' : k.counts.warn ? 'amber' : 'green') + ')') +
      '<b>KPI в цели: ' + k.counts.good + ' из ' + k.rows.length + '</b>' +
      '<span>Пограничных: <b>' + k.counts.warn + '</b> · вне цели: <b>' + k.counts.bad + '</b></span>' +
      (k.counts.na ? '<span>Без оценки: <b>' + k.counts.na + '</b> — неполные данные или норматив не задан</span>' : '') +
      (worst.length ? '<span>Требуют решения: <b>' + worst.map(r => h(r.short)).join(', ') + '</b></span>' : '<span>Критических отклонений от целей нет.</span>') +
      '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">' + h(c.name) + ' · ' + a.last.year + ' · KPI-скор ' + k.score + ' / 100</span></div>';

    /* --------------------------------------------------------- DuPont */
    // Незаполненные строки делают разложение справочным: предупреждаем рядом
    // с числом, а не только в таблице коэффициентов.
    const dupNote = (a.dupont && a.dupont.partial)
      ? '<div class="hint-box" style="margin-top:10px">Разложение опирается на незаполненные строки: ' +
        h(missText(a.dupont.missing)) +
        '. ROE по факторам справочный — введите эти строки или явный 0.</div>'
      : '';
    const dupBody = (a.dupont && dup)
      ? '<div class="mg-levers">' + E.MGMT_LEVERS.map(function (l) {
        const adj = l.id === 'margin' ? dup.margin : l.id === 'turn' ? dup.turn : dup.lev;
        return '<div class="mg-lever"><div class="mg-lever-k">' + h(l.name) +
          '<b id="mg_val_' + l.id + '">' + fmt(adj, l.id === 'margin' ? 1 : 2) + (l.id === 'margin' ? ' %' : ' ×') + '</b></div>' +
          '<div><input type="range" data-mgmt="' + l.id + '" min="70" max="130" step="1" value="' + S.ui.mgmtDupont[l.id] + '" aria-label="' + h(l.name) + '">' +
          '<div class="mg-lever-h">' + h(l.hint) + ' · <span id="mg_lbl_' + l.id + '">' + S.ui.mgmtDupont[l.id] + ' %</span> к факту</div></div></div>';
      }).join('') + '</div>' +
        '<div class="mg-roe"><span>ROE при этих рычагах</span><b id="mg_roe_adj">' + fmt(dup.roe, 1) + ' %</b>' +
        '<small>факт ' + fmt(a.dupont.roe, 1) + ' % · <span id="mg_roe_delta" class="' + (dup.roe >= a.dupont.roe ? 'mg-dev-up' : 'mg-dev-down') + '">' +
        (dup.roe >= a.dupont.roe ? '+' : '') + fmt(dup.roe - a.dupont.roe, 1) + ' п. п.</span></small></div>' + dupNote
      : '<div class="hint-box">DuPont не рассчитывается: собственный капитал не положителен, поэтому ROE не определён.</div>';
    const dupCard = '<div class="card"><div class="card-head"><div><h3>' + L.icon('trend', 15, 'var(--cyan)') + 'DuPont · рычаги ROE</h3>' +
      '<div class="sub">ROE = маржа × оборачиваемость × мультипликатор капитала</div></div>' +
      '<button class="btn sm ghost" data-act="mg-dup-reset">' + L.icon('reset', 12) + 'К факту</button></div>' +
      '<div class="card-body">' + dupBody + '</div></div>';

    /* ------------------------------------------------------- сценарий */
    function mgSlider(l) {
      return '<div class="ctrl"><label for="mg_sc_' + l.key + '">' + h(l.label) + ' <b id="mg_sclbl_' + l.key + '">' + sc[l.key] + ' %</b></label>' +
        '<input type="range" id="mg_sc_' + l.key + '" data-mgmt-sc="' + l.key + '" min="' + l.min + '" max="' + l.max + '" step="1" value="' + sc[l.key] + '"></div>';
    }
    const sRows = [
      { name: 'Интегральный рейтинг', b: baseA.ratingScore, c: a.ratingScore, dec: 0 },
      { name: 'ROE', b: baseA.byId.roe.value, c: a.byId.roe.value, dec: 1, unit: '%' },
      { name: 'Текущая ликвидность', b: baseA.byId.ctl.value, c: a.byId.ctl.value, dec: 2, unit: '×' },
      { name: 'Автономия', b: baseA.byId.autonomy.value, c: a.byId.autonomy.value, dec: 2, unit: '×' },
      { name: 'Чистая прибыль', b: baseA.last.np, c: a.last.np, money: true },
      { name: 'Добавленная стоимость', b: baseEcon.va.value, c: curEcon.va.value, money: true }
    ];
    const sTable = '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr>' +
      '<th>Показатель</th><th>Факт</th><th>Сценарий</th><th>Δ</th></tr></thead><tbody>' +
      sRows.map(function (r) {
        const val = (v) => v === null ? '—' : (r.money ? money(v) : fmt(v, r.dec) + (r.unit || ''));
        const d = (r.b !== null && r.c !== null) ? r.c - r.b : null;
        const col = d === null ? 'dim' : d > 0 ? 'green' : d < 0 ? 'red' : 'muted';
        return '<tr><td>' + h(r.name) + '</td><td class="num">' + val(r.b) + '</td>' +
          '<td class="num" style="font-weight:650">' + val(r.c) + '</td>' +
          '<td class="num" style="color:var(--' + col + ')">' + (d === null ? '—' : (d > 0 ? '+' : '') + (r.money ? money(d) : fmt(d, r.dec))) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    const scCard = '<div class="card"><div class="card-head"><div><h3>' + L.icon('dice', 15, 'var(--amber)') + 'Сценарий «что если»</h3>' +
      '<div class="sub">' + (scOn ? 'сценарий активен · пересчёт отчётного года' : 'все рычаги в нейтральных значениях') + '</div></div>' +
      (scOn ? '<button class="btn sm ghost" data-act="mg-sc-reset">' + L.icon('reset', 12) + 'Сбросить</button>' : '') + '</div>' +
      '<div class="card-body">' + SC_LEVERS.map(mgSlider).join('') +
      sTable + '<div class="hint-box" style="margin-top:10px">Таблица показывает чувствительность показателей к факту; порядок пересчёта описан в панели параметров.</div></div></div>';

    /* -------------------------------------------------------- прогноз */
    const fy = f.forecast.map((_, i) => f.years[f.years.length - 1] + i + 1);
    const histVals = f.values.map(v => L.toUnits(v, 'thous', units()));
    const fcVals = f.values.map((v, i) => i === f.values.length - 1 ? histVals[i] : null)
      .concat(f.forecast.map(v => L.toUnits(v, 'thous', units())));
    const chart = L.lineChart({
      id: 'mg-fc', years: f.years.concat(fy), height: 230, unit: moneyU(), dec: 0,
      series: [
        { name: 'Факт', color: P().cyan, values: histVals.concat(fy.map(() => null)) },
        { name: 'Прогноз', color: P().lime, values: fcVals }
      ]
    });
    const fTable = f.forecast.length
      ? '<div class="tbl-wrap" style="max-height:none"><table class="data"><thead><tr><th>Период</th><th>' + h(f.name) + ', ' + h(moneyU()) + '</th><th>Δ к предыдущему</th></tr></thead><tbody>' +
        f.forecast.map(function (v, i) {
          const prev = i === 0 ? f.values[f.values.length - 1] : f.forecast[i - 1];
          const growth = (prev && isFinite(prev) && prev !== 0) ? (v / prev - 1) * 100 : null;
          return '<tr><td>' + fy[i] + '</td><td class="num" style="font-weight:650">' + money(v) + '</td>' +
            '<td class="num" style="color:var(--' + (growth === null ? 'dim' : growth >= 0 ? 'green' : 'red') + ')">' +
            (growth === null ? '—' : (growth > 0 ? '+' : '') + fmt(growth, 1) + ' %') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="hint-box">Для прогноза нужно минимум два периода отчётности: в истории пока ' + f.values.length + '.</div>';
    const fcCard = '<div class="card" style="margin-bottom:16px"><div class="card-head"><div><h3>' + L.icon('pulse', 15, 'var(--lime)') + 'Прогноз · ' + h(f.name.toLowerCase()) + '</h3>' +
      '<div class="sub">на ' + f.horizon + ' ' + plural(f.horizon, ['период', 'периода', 'периодов']) + ' вперёд · ' + h((E.FORECAST_METHODS.find(m => m.id === f.method) || {}).name || '') + '</div></div>' +
      '<select class="bare" data-param="mgForecastMetric">' +
      [['sales', 'Выручка'], ['ebitda', 'EBITDA'], ['np', 'Чистая прибыль']].map(o => '<option value="' + o[0] + '"' + (f.key === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
      '</select></div><div class="card-body">' +
      '<div class="mg-fc-controls"><div class="chips" style="margin:0">' + E.FORECAST_METHODS.map(m =>
        '<button class="chip" data-act="mg-method" data-m="' + m.id + '" aria-pressed="' + (f.method === m.id) + '">' + h(m.name) + '</button>').join('') + '</div>' +
      '<div class="seg">' + [3, 5].map(n => '<button data-act="mg-horizon" data-h="' + n + '" aria-pressed="' + (f.horizon === n) + '">' + n + ' ' + plural(n, ['период', 'периода', 'периодов']) + '</button>').join('') + '</div></div>' +
      chart + fTable + '<div class="hint-box" style="margin-top:10px">' + h((E.FORECAST_METHODS.find(m => m.id === f.method) || {}).hint || '') + ' Прогноз — ориентир по тренду, а не бюджет: он не учитывает сезонность и решения менеджмента.</div></div></div>';

    /* --------------------------------------------------------- записка */
    const note = mgmtNoteText(a, k);
    const noteCard = '<div class="card"><div class="card-head"><div><h3>' + L.icon('doc', 15, 'var(--violet)') + 'Записка для руководства</h3>' +
      '<div class="sub">цели, сценарий, DuPont и прогноз одним текстом</div></div>' +
      '<button class="btn sm ghost" data-act="mg-note">' + L.icon('download', 12) + 'Скачать .txt</button></div>' +
      '<div class="card-body"><div class="mg-note">' + note.split('\n').filter(Boolean).map(function (line, i) {
        return '<p' + (i === 0 ? ' style="font-weight:650;color:var(--text)"' : '') + '>' + h(line) + '</p>';
      }).join('') + '</div></div></div>';

    return banner + '<div class="mg-kpis">' + cards + '</div>' +
      '<div class="mg-grid-2">' + dupCard + scCard + '</div>' +
      scenarioLibraryCard() + scenarioCompareCard(factD, curD, baseA.last.ebitda, a.last.ebitda, bridge) +
      sensitivityCard(sens) + fcCard + noteCard +
      '<div class="hint-box" style="margin-top:12px">Управленческий контур надстроен над Модулями 1–2: KPI сравниваются с целями, рычаги DuPont и сценарий меняют только интерфейсный расчёт, а коэффициенты, модели и числа РСБУ остаются прежними. Цели заданы в слое данных src/management.js и являются методическими ориентирами, а не утверждённым бюджетом.</div>';
  }

  /* =========================================================== КОЭФФИЦИЕНТЫ */
  function ratioRowsFiltered(a) {
    const q = S.ui.ratioSearch.trim().toLowerCase();
    let rows = a.rows.filter(r => {
      if (S.ui.ratioGroup !== 'all' && r.grp !== S.ui.ratioGroup) return false;
      if (S.ui.ratioStatus !== 'all' && r.status !== S.ui.ratioStatus) return false;
      if (q && !(r.name.toLowerCase().includes(q) || r.short.toLowerCase().includes(q) || r.id.includes(q))) return false;
      return true;
    });
    const s = S.ui.ratioSort;
    if (s === 'name') rows = rows.slice().sort((x, y) => x.name.localeCompare(y.name, 'ru'));
    else if (s === 'deviation') rows = rows.slice().sort((x, y) => (x.health === null ? 2 : x.health) - (y.health === null ? 2 : y.health));
    else if (s === 'delta') rows = rows.slice().sort((x, y) => Math.abs(y.delta || 0) - Math.abs(x.delta || 0));
    return rows;
  }

  /* Вопрос о коэффициенте: берём те же объекты и то же форматирование, что и
     таблица, поэтому цифры, норматив и оценка совпадают с экраном. */
  function ratioAsk(a, r) {
    const years = a.ctxs.map(x => x.year);
    const unit = L.unitName(r.unit, units());
    const stName = { good: 'норма', warn: 'внимание', bad: 'риск', na: 'нет данных' }[r.status];
    const dir = r.dir === 'high' ? 'больше — лучше' : r.dir === 'low' ? 'меньше — лучше' : 'коридор';
    const delta = r.delta === null ? 'нет базы сравнения' : signedFmt(r.delta, r.unit) + ' ' + unit;
    return 'Объясни коэффициент «' + r.name + '» (' + r.short + ', ' + E.GROUPS[r.grp].name + ') для компании ' +
      a.company.name + ', ' + a.last.year + ' год.\n' +
      'Методика: ' + r.desc + '\n' +
      'Факт: ' + r.values.map((v, i) => years[i] + ' — ' + unitText(v, r.unit)).join('; ') + '.\n' +
      'Норматив: ' + E.normLabel(r.norm, r.dir) + ' ' + unit + ' (' + dir + '), оценка: ' + stName + '.\n' +
      'Δ за последний год: ' + delta + '.\n' +
      'Что означает уровень, почему он сложился и что проверить в отчётности первым?';
  }

  function viewRatios() {
    const a = A(); if (!a) return emptyState();
    const years = a.ctxs.map(x => x.year);
    const rows = ratioRowsFiltered(a);
    const pad = S.params.density === 'compact' ? '4px 9px' : S.params.density === 'wide' ? '11px 13px' : '7px 11px';
    const stName = { good: 'норма', warn: 'внимание', bad: 'риск', na: 'нет данных' };

    const table = '<div class="tbl-wrap"><table class="data"><thead><tr>' +
      '<th data-act="rsort" data-s="name" style="min-width:300px">Показатель <span class="sort-ind">' + (S.ui.ratioSort === 'name' ? '▼' : '↕') + '</span></th>' +
      '<th>Норматив</th>' +
      (S.params.compareIndustry ? '<th>Отрасль</th>' : '') +
      years.map(y => '<th>' + y + '</th>').join('') +
      '<th data-act="rsort" data-s="delta">Δ год <span class="sort-ind">' + (S.ui.ratioSort === 'delta' ? '▼' : '↕') + '</span></th>' +
      (S.params.sparks ? '<th>Тренд</th>' : '') +
      '<th data-act="rsort" data-s="deviation">Оценка <span class="sort-ind">' + (S.ui.ratioSort === 'deviation' ? '▼' : '↕') + '</span></th></tr></thead><tbody>' +
      rows.map(function (r) {
        const col = r.status === 'good' ? 'green' : r.status === 'warn' ? 'amber' : r.status === 'bad' ? 'red' : 'dim';
        const open = S.ui.ratioOpen === r.id;
        const cells = r.values.map(function (v, i) {
          const partial = r.partialYears[i];
          const st = partial ? 'na' : E.statusOf(v, r.norm, r.dir);
          const cc = st === 'good' ? 'cell-good' : st === 'warn' ? 'cell-warn' : st === 'bad' ? 'cell-bad' : 'cell-na';
          const miss = partial && r.missingYears ? r.missingYears[i] : [];
          const tip = miss && miss.length ? ' title="Неполные данные: не заполнено ' + h(miss.join(', ')) + '"' : '';
          return '<td class="num ' + (i === r.values.length - 1 ? cc : '') + '"' + tip + ' style="padding:' + pad + (i === r.values.length - 1 ? ';font-weight:650' : ';color:var(--text-2)') + '">' +
            unitFmt(v, r.unit) + (partial ? ' <span style="color:var(--amber)">*</span>' : '') + '</td>';
        }).join('');
        return '<tr data-act="ratio-open" data-id="' + r.id + '" style="cursor:pointer">' +
          '<td style="padding:' + pad + '"><div class="rname"><span class="info-i" style="color:var(--' + col + ');border-color:var(--' + col + ')">i</span>' +
          '<span>' + h(r.name) + '</span><span style="color:var(--dim);font-family:var(--mono);font-size:11px">' + h(r.short) + '</span></div></td>' +
          '<td class="num" style="color:var(--muted)">' + h(E.normLabel(r.norm, r.dir)) + '</td>' +
          (S.params.compareIndustry ? '<td class="bm-cell">' + (r.bm === null ? '—' : fmt(r.bm, dec())) + '</td>' : '') +
          cells +
          '<td class="num" style="color:var(--' + (r.delta === null ? 'dim' : (r.trend > 0 ? 'green' : r.trend < 0 ? 'red' : 'muted')) + ')">' + signedFmt(r.delta, r.unit) + '</td>' +
          (S.params.sparks ? '<td>' + L.spark(r.values.map(v => L.toUnits(v, r.unit, units())), P()[col] || P().dim, 66, 20) + '</td>' : '') +
          '<td style="white-space:nowrap"><span class="st-badge st-' + r.status + '"' + (r.partial ? ' title="Не заполнено: ' + h(r.missing.join(', ')) + '"' : '') + '>' + (r.partial ? 'неполные' : stName[r.status]) + '</span>' +
          '<button class="btn sm ghost" data-act="ratio-explain" data-id="' + r.id + '" title="Объяснить в ассистенте" aria-label="Объяснить коэффициент «' + h(r.name) + '»" style="margin-left:6px;padding:2px 6px">' + L.icon('sparkle', 12) + '</button></td></tr>' +
          (open ? '<tr><td colspan="' + (6 + years.length + (S.params.sparks ? 1 : 0) + (S.params.compareIndustry ? 1 : 0)) + '" style="background:var(--surface-2);position:static">' +
            '<div style="display:grid;grid-template-columns:minmax(240px,1fr) minmax(260px,1.2fr);gap:16px;padding:10px 4px;white-space:normal">' +
            '<div><div style="font-size:12.5px;color:var(--text-2);line-height:1.6">' + h(r.desc) + '</div>' +
            '<div style="margin-top:9px;display:flex;gap:8px;flex-wrap:wrap">' +
            '<span class="tag">единица: ' + h(L.unitName(r.unit, units())) + '</span>' +
            '<span class="tag">направление: ' + (r.dir === 'high' ? 'больше — лучше' : r.dir === 'low' ? 'меньше — лучше' : 'коридор') + '</span>' +
            '<span class="tag">базовый норматив: ' + h(E.normLabel(r.baseNorm, r.dir)) + '</span>' +
            '<span class="tag">группа: ' + h(E.GROUPS[r.grp].name) + '</span></div></div>' +
            '<div>' + L.lineChart({ id: 'ri' + r.id, years: years, height: 170, width: 420, unit: L.unitName(r.unit, units()), dec: dec(), norm: r.norm[0] !== null ? r.norm[0] : r.norm[1], series: [{ name: r.short, color: P()[col] || P().cyan, values: r.values.map(v => L.toUnits(v, r.unit, units())) }] }) + '</div>' +
            '</div></td></tr>' : '');
      }).join('') + '</tbody></table></div>';

    const heat = '<div class="tbl-wrap" style="padding:12px"><div class="heat" style="grid-template-columns:minmax(220px,1.6fr) repeat(' + years.length + ',minmax(70px,1fr))">' +
      '<div></div>' + years.map(y => '<div style="text-align:center;font:600 11px/1 var(--mono);color:var(--muted);padding-bottom:6px">' + y + '</div>').join('') +
      rows.map(r => '<div style="display:flex;align-items:center;font-size:12px;padding-right:10px;color:var(--text-2)">' + h(r.short) + ' <span style="color:var(--dim);margin-left:6px;font-size:10.5px">' + h(r.name.slice(0, 28)) + '</span></div>' +
        r.values.map(function (v, i) {
          const partial = r.partialYears[i];
          const st = partial ? 'na' : E.statusOf(v, r.norm, r.dir);
          const bg = partial ? 'var(--surface-3)' : st === 'good' ? 'color-mix(in srgb, var(--green) 26%, transparent)' : st === 'warn' ? 'color-mix(in srgb, var(--amber) 30%, transparent)' : st === 'bad' ? 'color-mix(in srgb, var(--red) 30%, transparent)' : 'var(--surface-3)';
          const miss = partial ? r.missingYears[i] : [];
          const t = L.tip({ t: r.name + ' · ' + years[i], rows: [['Значение', fmt(v, dec()) + ' ' + L.unitName(r.unit, units()), ''], ['Норматив', E.normLabel(r.norm, r.dir), ''], ['Оценка', partial ? 'неполные данные' : stName[st], '']].concat(miss && miss.length ? [['Не заполнено', miss.join(', '), '']] : []) });
          return '<div class="heat-cell" data-tip="' + t + '" style="background:' + bg + ';color:var(--' + (st === 'na' ? 'dim' : st === 'good' ? 'green' : st === 'warn' ? 'amber' : 'red') + ')">' + (v === null ? '—' : fmt(L.toUnits(v, r.unit, units()), r.unit === 'thous' ? 0 : 1)) + (partial ? '*' : '') + '</div>';
        }).join('')).join('') + '</div></div>';

    const counts = { good: a.rows.filter(r => r.status === 'good').length, warn: a.rows.filter(r => r.status === 'warn').length, bad: a.rows.filter(r => r.status === 'bad').length, na: a.rows.filter(r => r.status === 'na').length };

    return '<div class="toolbar">' +
      '<div class="field" style="min-width:200px">' + L.icon('search', 14) + '<input id="ratioSearch" placeholder="Поиск показателя…" value="' + h(S.ui.ratioSearch) + '"></div>' +
      '<div class="chips" style="margin:0">' +
      '<button class="chip" data-act="rgroup" data-g="all" aria-pressed="' + (S.ui.ratioGroup === 'all') + '">Все ' + a.rows.length + '</button>' +
      Object.keys(E.GROUPS).map(g => '<button class="chip" data-act="rgroup" data-g="' + g + '" aria-pressed="' + (S.ui.ratioGroup === g) + '"><span class="dot" style="background:var(--' + E.GROUPS[g].color + ')"></span>' + E.GROUPS[g].name.split(' ')[0] + '</button>').join('') +
      '</div><div class="sep"></div>' +
      '<div class="chips" style="margin:0">' +
      [['all', 'Любая оценка', ''], ['good', 'Норма ' + counts.good, 'tone-good'], ['warn', 'Внимание ' + counts.warn, 'tone-warn'], ['bad', 'Риск ' + counts.bad, 'tone-bad']].map(s =>
        '<button class="chip ' + s[2] + '" data-act="rstatus" data-s="' + s[0] + '" aria-pressed="' + (S.ui.ratioStatus === s[0]) + '">' + s[1] + '</button>').join('') +
      '</div><div class="sep"></div>' +
      '<select class="bare" data-param="ratioSort">' + [['group', 'По группам'], ['name', 'По алфавиту'], ['deviation', 'По отклонению от нормы'], ['delta', 'По изменению за год']].map(o => '<option value="' + o[0] + '"' + (S.ui.ratioSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' +
      '<div class="seg"><button data-act="rmode" data-m="table" aria-pressed="' + (S.ui.ratioMode === 'table') + '">' + L.icon('table', 13) + 'Таблица</button><button data-act="rmode" data-m="heat" aria-pressed="' + (S.ui.ratioMode === 'heat') + '">' + L.icon('grid', 13) + 'Тепловая карта</button></div>' +
      '<button class="btn sm ghost" data-act="export-csv">' + L.icon('download', 13) + 'CSV</button>' +
      '</div>' +
      (rows.length ? (S.ui.ratioMode === 'table' ? table : heat) : '<div class="empty">' + L.icon('search', 34) + '<h3>Показатели не найдены</h3><p>Смягчите фильтры или очистите поиск.</p></div>') +
      (a.completeness.criticalMissing.length
        ? '<div class="hint-box" style="margin-top:12px;border-color:color-mix(in srgb, var(--amber) 45%, transparent)"><b style="color:var(--amber)">Без оценки: ' + a.completeness.partial + ' коэффициентов.</b> Не заполнены строки: ' + h(a.completeness.criticalMissing.join(', ')) + '. Значения со звёздочкой показаны справочно: они не входят в группу, балл и рейтинг, пока строки не заполнены (явный 0 тоже считается заполнением).</div>'
        : '') +
      '<div class="hint-box" style="margin-top:12px">Нормативы — редакционные ориентиры для коммерческих организаций РФ. Включите «Отраслевые нормативы» в панели параметров, чтобы сравнивать со средними по отрасли ' + h((E.IND_BY_ID[a.company.industry] || {}).name || '') + '. Клик по строке раскрывает методику расчёта и график.</div>';
  }

  /* ============================================================ РИСК-МОДЕЛИ */
  // Значение модели — то же форматирование в карточке и в вопросе ассистенту.
  // Модель на неполных строках не показывает число: только «нет данных».
  // База рейтинга считается в движке (E.basePct): одна формулировка для
  // панели, отчёта и контекста модели.
  const basePct = a => E.basePct(a);
  // База одной фразой: доли весов и коэффициентов, а у предварительного класса —
  // ещё и перечень выпавших и неполных групп. Без завершающей точки.
  function baseText(a) {
    const gaps = a.ratingProvisional ? E.coverageGaps(a.ratingDroppedGroups, a.ratingSparseGroups) : '';
    return 'База рейтинга — ' + basePct(a) + (gaps ? '; класс предварительный — ' + gaps : '');
  }
  // Диапазон балла форматирует E.bandText — один форматер на интерфейс,
  // отчёт и выгрузки: панель просит пустую строку у полной базы, бейдж рядом
  // с баллом — префикс «диапазон».
  const modelFmt = m => m.partial ? '—' : fmt(m.value, m.unit === '%' ? 1 : 3);
  // Вопрос о модели: формула, итог, зона и вклад каждого фактора — ровно то,
  // что видно на карточке, плюс вопрос о смысле результата.
  // Вопрос повторяет карточку: у неполной модели нет ни значения, ни зоны,
  // поэтому спрашиваем не о вкладе факторов, а о недостающих строках.
  function riskAsk(a, m) {
    if (m.partial) {
      return m.name + ' — ' + a.company.name + ', ' + a.last.year + ' год: не рассчитана, не заполнено — ' + missText(m.missing || []) + '.\n' +
        'Формула: ' + m.formula + '.\n' +
        'Пустая ячейка — не ноль, поэтому модель не показывает ни значения, ни зоны и не голосует за интегральный рейтинг.\n' +
        'Какие строки нужно заполнить, чтобы модель заработала, и как читать её результат, когда данные появятся?';
    }
    const terms = m.terms ? 'Факторы: ' + m.terms.map(t => t.label + ' × ' + fmt(t.w, 3) + ' × ' + fmt(t.x, 3) + ' = ' + fmt(t.c, 3)).join('; ') + '.' : '';
    const items = m.items ? 'Компоненты: ' + m.items.map(t => t.name + ' ' + (t.v === null ? '—' : fmt(t.v, 2)) +
      ' (эталон ' + (t.dir === 'high' ? '≥' : '≤') + ' ' + t.good + ')').join('; ') + '.' : '';
    return 'Объясни результат модели «' + m.name + '» для компании ' + a.company.name + ', ' + a.last.year + ' год: ' +
      modelFmt(m) + ' ' + m.unit + ', зона «' + m.label + '».\n' +
      'Формула: ' + m.formula + '.' + (terms ? '\n' + terms : '') + (items ? '\n' + items : '') + '\n' +
      'Как читать это значение, какой фактор вносит наибольший вклад и какие данные стоит уточнить?';
  }
  function viewRisk() {
    const a = A(); if (!a) return emptyState();
    const years = a.ctxs.map(x => x.year);
    // Голоса — только модели с полными данными: пропуск не голосует.
    const rs = riskStats(a), full = rs.full;
    const votes = [0, 1, 2].map(z => full.filter(m => m.zone === z).length);
    const zoneName = ['Высокий риск', 'Неопределённость', 'Низкий риск'];
    const zoneColor = ['red', 'amber', 'green'];
    const bandLabel = E.bandText(a.ratingBand, { empty: '', prefix: true });

    const cards = a.models.map(function (m, i) {
      const col = m.partial ? 'dim' : zoneColor[m.zone];
      let inner = '';
      if (m.terms) {
        const maxC = Math.max(...m.terms.map(t => Math.abs(t.c)), 0.0001);
        inner = '<div class="terms">' + m.terms.map(t => '<div class="term"><span class="tl">' + h(t.label) + ' <span style="color:var(--dim)">× ' + fmt(t.w, 3) + '</span></span>' +
          '<span class="tv">' + fmt(t.x, 3) + ' → <b style="color:var(--mc)">' + fmt(t.c, 3) + '</b></span>' +
          '<span class="tbar"><i style="width:' + Math.round(Math.abs(t.c) / maxC * 100) + '%"></i></span></div>').join('') + '</div>';
      } else if (m.items) {
        inner = '<div class="terms">' + m.items.map(t => '<div class="term"><span class="tl">' + h(t.name) + '</span>' +
          '<span class="tv" style="color:var(--' + (t.state === 'good' ? 'green' : t.state === 'warn' ? 'amber' : t.state === 'bad' ? 'red' : 'dim') + ')">' +
          (t.v === null ? '—' : fmt(t.v, 2)) + ' <span style="color:var(--dim)">эталон ' + (t.dir === 'high' ? '≥' : '≤') + ' ' + t.good + '</span></span></div>').join('') + '</div>';
      }
      return '<div class="mcard" style="--mc:var(--' + col + ');animation-delay:' + i * 40 + 'ms">' +
        '<div class="mcard-top"><div><h3>' + h(m.name) + '</h3><div class="mcard-formula">' + h(m.formula) + '</div></div>' +
        '<div class="mcard-val"' + (m.partial ? ' title="' + h(missTitle(m.missing)) + '"' : '') + '><b>' + modelFmt(m) + '</b><span style="font-size:11px;color:var(--muted)">' + h(m.unit) + '</span>' +
        '<div class="zone-badge">' + h(m.partial ? MISS : m.label) + '</div></div></div>' + inner +
        '<div class="mnote">' + h(m.note) + '</div>' +
        '<div style="padding:0 15px 12px"><button class="btn sm ghost" data-act="risk-explain" data-id="' + m.id + '">' + L.icon('sparkle', 12) + 'Объяснить</button></div></div>';
    }).join('');

    const selSeries = S.ui.riskSel.map(function (id, i) {
      const vals = a.ctxs.map(function (ctx) {
        const ms = E.models(ctx, S.params);
        const m = ms.find(x => x.id === id);
        return m && !m.partial ? m.value : null;
      });
      const nm = (a.models.find(m => m.id === id) || {}).name || id;
      return { name: nm.replace('Модель ', ''), color: P().series[i % 8], values: vals };
    });

    const dn = a.donor;
    return '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><div><h3>' + L.icon('shield', 15, 'var(--' + a.rating.color + ')') + 'Сводный вердикт</h3><div class="sub">' + a.models.length + ' моделей · ' + years[years.length - 1] + ' год' +
      (rs.skipped ? ' · ' + full.length + ' с данными' : '') + '</div></div></div>' +
      '<div class="card-body">' +
      '<div style="display:flex;gap:14px;align-items:center;margin-bottom:12px">' +
      '<div style="font:700 40px/1 var(--mono);color:var(--' + a.rating.color + ')">' + a.ratingScore + '</div>' +
      '<div><div style="font-weight:650">' + h(a.rating.label) + ' · ' + h(a.rating.code) + '</div><div style="color:var(--muted);font-size:12px">' +
      h(dn.partial ? 'класс ДН не определён: нет данных' : dn.name + ' · ' + dn.points + ' баллов') + '</div>' +
      '<div style="color:var(--' + (a.ratingProvisional ? 'amber' : 'muted') + ');font-size:12px">база: ' + basePct(a) +
      (a.ratingProvisional ? ' · класс предварительный' : '') + '</div>' +
      (bandLabel ? '<div style="color:var(--amber);font-size:12px">' + bandLabel + '</div>' : '') +
      '</div></div>' +
      [0, 1, 2].map(z => '<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px"><span style="color:var(--' + zoneColor[z] + ')">' + zoneName[z] + '</span><b style="font-family:var(--mono)">' + votes[z] + '</b></div>' +
        '<div class="meter" style="--gc:var(--' + zoneColor[z] + ')"><i style="width:' + (votes[z] / (full.length || 1) * 100) + '%"></i></div></div>').join('') +
      '<div class="hint-box" style="margin-top:12px">Интегральный балл = 80 % нормированных коэффициентов (веса настраиваются) + 20 % голосов моделей банкротства. Отрицательные чистые активы ограничивают балл 22 пунктами, убыток отчётного года — 48.' +
      (rs.skipped ? ' ' + rs.skipped + ' моделей' + (dn.partial ? ' и класс ДН' : '') + ' не голосуют: не заполнены строки.' : (dn.partial ? ' Класс ДН не голосует: не заполнены строки.' : '')) +
      ' ' + h(baseText(a)) + '.</div>' +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h3>' + L.icon('trend', 15, 'var(--cyan)') + 'Динамика оценок по годам</h3><div class="sub">выберите модели для сравнения</div></div></div>' +
      '<div class="card-body"><div class="chips" style="margin:0 0 10px">' +
      a.models.filter(m => m.kind === 'z').map(m => '<button class="chip" data-act="risk-sel" data-id="' + m.id + '" aria-pressed="' + S.ui.riskSel.includes(m.id) + '">' + h(m.name.replace('Модель ', '').split(' · ')[0]) + '</button>').join('') +
      '</div>' + L.lineChart({ id: 'rk', years: years, height: 230, dec: 2, zero: true, series: selSeries }) +
      '<div class="legend" style="margin-top:8px">' + selSeries.map(s => '<span><i style="background:' + s.color + '"></i>' + h(s.name) + '</span>').join('') + '</div>' +
      '</div></div></div>' +
      '<div class="sect-title"><h2>Разбор моделей</h2><span class="line"></span><span class="hint">вклад каждого фактора в итоговую оценку</span></div>' +
      '<div class="model-grid">' + cards + '</div>';
  }

  /* ================================================================= ОТЧЁТ */
  function buildReport(a, opts, scen) {
    const c = a.company, last = a.last, years = a.ctxs.map(x => x.year);
    const B = [];
    const RP = L.PAL_LIGHT; // графики отчёта всегда на светлой «бумаге»
    const toneHex = { good: '1F7651', warn: '9B5600', bad: 'C2212A' };
    const cell = (t, tone, b) => ({ t: t, tone: tone, color: tone ? toneHex[tone] : undefined, b: b });
    const now = new Date();
    const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
    // Риск-часть отчёта опирается только на модели с полными данными.
    const rs = riskStats(a);

    B.push({
      type: 'title', company: c, years: years, date: dateStr,
      // Пометка предварительного класса — на титуле, рядом с баллом.
      score: a.ratingScore, rating: a.rating.label + ' · ' + a.rating.code,
      base: basePct(a), provisional: a.ratingProvisional, band: E.bandText(a.ratingBand, { empty: '', prefix: true }),
      // Одну и ту же строку ставит HTML-титул и DOCX.
      scenario: scen ? scen.title : '',
      scenarioByFact: !!(scen && scen.byFact)
    });
    // Предупреждение стоит до резюме: читатель узнаёт, что числа прогнозные,
    // раньше, чем увидит сами числа.
    if (scen) {
      B.push({
        type: 'callout', tone: scen.byFact ? 'good' : 'warn',
        text: scen.byFact
          ? 'Отчёт составлен по фактическим данным бухгалтерской отчётности. Сценарий «что если» (' +
            scen.lines + ') в расчёт не включён.'
          : 'Показатели отчёта пересчитаны по сценарию «что если»: ' + scen.lines +
            ' к фактическим данным. Выручка, прибыль, коэффициенты и балл — прогнозный расчёт, а не отчётные данные; ' +
            'для документа по данным РСБУ выберите вариант «По факту отчётности».'
      });
    }
    B.push({ type: 'h2', text: 'Резюме' });
    B.push({
      type: 'callout', tone: a.rating.zone === 2 ? 'good' : a.rating.zone === 1 ? 'warn' : 'bad',
      text: 'Интегральная оценка финансового состояния — ' + a.ratingScore + ' из 100 (' + a.rating.label + ', условный рейтинг ' + a.rating.code + '). ' +
        // В резюме — только база: перечень групп и строк живёт в разделе полноты.
        'База рейтинга — ' + basePct(a) +
        (a.ratingProvisional ? '; класс предварительный, подробности — в разделе «Полнота и ограничения»' : '') + '. ' +
        (a.donor.partial ? 'Класс платёжеспособности не определён: не заполнены строки.' : a.donor.name + '.') +
        ' По ' + rs.bad + ' из ' + rs.full.length + ' моделей с полными данными вероятность банкротства высокая.' +
        (rs.skipped ? ' ' + rs.skipped + ' моделей не оценены и не голосуют за рейтинг.' : '')
    });
    // Полнота рейтинга — отдельным разделом сразу после резюме: предварительный
    // класс виден до чтения расчётов, а не сноской под таблицей.
    const coverageGroups = Object.keys(a.score.groups)
      .map(g => ({ name: E.GROUPS[g].name, x: a.score.groups[g] }))
      .filter(o => o.x.value === null || o.x.complete < o.x.total);
    const fill = a.completeness.criticalMissing.map(function (code) {
      const line = E.LINE_BY_CODE[code];
      return line ? code + ' — ' + line.label : code;
    }).concat(a.completeness.extrasAssumed.map(function (k) {
      const extra = E.EXTRAS.find(x => x.key === k);
      return extra ? extra.label : k;
    }));
    // У полной базы фраза из резюме не повторяется: раздел говорит, что именно
    // посчитано целиком, а перечень ограничений остаётся только у неполной.
    const covTotal = Object.keys(a.score.groups).reduce((n, g) => n + a.score.groups[g].total, 0);
    // Диапазон в разделе называется всегда у предварительного класса, даже если
    // потолок схлопнул его в точку.
    const bandR = E.bandText(a.ratingBand, { empty: '' });
    B.push({ type: 'h2', text: 'Полнота и ограничения' });
    B.push({
      type: 'callout', tone: a.ratingProvisional ? 'warn' : 'good',
      text: a.ratingProvisional
        ? baseText(a) + '. ' + (a.ratingBand.high > a.ratingBand.low
          ? 'Диапазон балла — ' + bandR +
            ': границы дают незаполненные данные в крайних случаях, вне их балл сравнивать нельзя.'
          : 'Диапазон балла — ' + bandR + ': он схлопнулся, потому что потолок ограничивает балл при любом ' +
            'заполнении, но база неполная — класс остаётся предварительным, для сравнения балл не годится.')
        : 'Посчитаны все коэффициенты — ' + covTotal + ' из ' + covTotal + ': база полная, класс итоговый.'
    });
    if (coverageGroups.length) {
      B.push({
        type: 'table', widths: [3200, 1700, 1300, 3000],
        rows: [[
          { t: 'Группа коэффициентов' }, { t: 'Посчитано' }, { t: 'Вес' },
          { t: 'Влияние на балл', align: 'left' }
        ]].concat(coverageGroups.map(o => [
          cell(o.name, null, false),
          cell(o.x.complete + ' из ' + o.x.total),
          cell(Math.round(o.x.weight) + ' %'),
          // Это текст, а не число: в DOCX правый край обрезал бы его о границу.
          { t: o.x.value === null ? 'группа выпала из балла' : 'посчитана не целиком', tone: 'warn', color: toneHex.warn, align: 'left' }
        ]))
      });
    }
    if (fill.length) {
      const shown = fill.slice(0, 12);
      if (fill.length > shown.length) shown.push('и ещё ' + (fill.length - shown.length) + ' строк');
      B.push({ type: 'h3', text: 'Что заполнить' });
      B.push({ type: 'list', items: shown });
      B.push({ type: 'p', text: 'После заполнения пересчитайте отчёт: коэффициенты вернутся в группы и в базу' +
        (a.ratingProvisional ? ', а класс перестанет быть предварительным.' : '.') });
    }
    // «Изменение»: деньги — темпом (без деления на нулевую базу), коэффициенты — приращением.
    const pr = a.ctxs.length > 1 ? a.ctxs[a.ctxs.length - 2] : null;
    const prevOf = id => { const vs = a.byId[id].values; return vs.length > 1 ? vs[vs.length - 2] : null; };
    const pctChg = (prev, cur) => (typeof prev === 'number' && prev > 0 && typeof cur === 'number') ? fmt((cur / prev - 1) * 100, 1) + ' %' : '—';
    const absChg = (prev, cur) => (typeof prev === 'number' && typeof cur === 'number') ? (cur - prev >= 0 ? '+' : '') + fmt(cur - prev, 2) : '—';
    B.push({
      type: 'table', widths: [3400, 1900, 1900, 2000],
      rows: [['Ключевой показатель', years.length > 1 ? String(years[years.length - 2]) : '—', String(years[years.length - 1]), 'Изменение']].concat([
        ['Выручка, ' + moneyU(), pr ? money(pr.sales) : '—', money(last.sales), pctChg(pr && pr.sales, last.sales)],
        ['Чистая прибыль, ' + moneyU(), pr ? money(pr.np) : '—', money(last.np), pctChg(pr && pr.np, last.np)],
        ['Активы, ' + moneyU(), pr ? money(pr.A) : '—', money(last.A), pctChg(pr && pr.A, last.A)],
        ['Собственный капитал, ' + moneyU(), pr ? money(pr.E) : '—', money(last.E), pctChg(pr && pr.E, last.E)],
        ['Коэффициент текущей ликвидности', fmt(prevOf('ctl'), 2), fmt(a.byId.ctl.value, 2), absChg(prevOf('ctl'), a.byId.ctl.value)],
        ['Коэффициент автономии', fmt(prevOf('autonomy'), 2), fmt(a.byId.autonomy.value, 2), absChg(prevOf('autonomy'), a.byId.autonomy.value)],
        ['Рентабельность собственного капитала, %', fmt(prevOf('roe'), 1), fmt(a.byId.roe.value, 1), absChg(prevOf('roe'), a.byId.roe.value)]
      ].map(r => r.map((v, i) => cell(v, null, i === 0))))
    });
    if (opts.charts) {
      B.push({
        type: 'image', w: 620, h: 250, caption: 'Рисунок 1 — Динамика выручки, EBITDA и чистой прибыли, ' + moneyU(),
        svg: L.withPalette(RP, () => L.barChart({
          id: 'r1', years: years, width: 620, height: 250, unit: moneyU(), dec: 0,
          series: [
            { name: 'Выручка', color: RP.cyan, values: a.ctxs.map(x => L.toUnits(x.sales, 'thous', units())) },
            { name: 'EBITDA', color: RP.lime, values: a.ctxs.map(x => L.toUnits(x.ebitda, 'thous', units())) },
            { name: 'Чистая прибыль', color: RP.green, values: a.ctxs.map(x => L.toUnits(x.np, 'thous', units())) }
          ]
        }))
      });
    }

    B.push({ type: 'h2', text: '1. Исходные данные и достоверность' });
    B.push({ type: 'p', text: 'Анализ выполнен по данным бухгалтерской отчётности ' + c.name + (c.inn ? ' (ИНН ' + c.inn + ')' : '') + ', ' + (E.IND_BY_ID[c.industry] || {}).name + ' за ' + years.join(', ') + ' годы. Все суммы приведены в ' + moneyU() + '. Расчёт выполнен по ' + a.methodologyCount + ' методикам, включая ' + E.RATIOS.length + ' финансовых коэффициентов и ' + a.models.length + ' моделей прогнозирования несостоятельности.' });
    // Блок достоверности: что заполнено явно, что принято за ноль и какие
    // показатели из-за этого остались без оценки.
    B.push({ type: 'h3', text: 'Полнота исходных данных' });
    B.push({
      type: 'p',
      text: 'Заполнено явно ' + a.completeness.filled + ' из ' + a.completeness.total + ' вводимых строк отчётного года' +
        (a.completeness.assumed.length ? ', ' + a.completeness.assumed.length + ' не заполнено и принято за ноль при расчёте' : ', пустых строк нет') + '. ' +
        (a.completeness.extrasAssumed.length ? 'Дополнительные показатели не заданы: ' + a.completeness.extrasAssumed.join(', ') + '. ' : '') +
        (a.completeness.criticalMissing.length
          ? 'Из-за пропуска значимых строк ' + a.completeness.partial + ' коэффициентов не оценены и не входят в интегральный балл.'
          : 'Все коэффициенты рассчитаны на заполненных строках.')
    });
    if (a.completeness.assumed.length) {
      B.push({
        type: 'p',
        text: 'Не заполнено (принято за ноль): ' + a.completeness.missingLabels.join('; ') + '.'
      });
    }
    B.push({
      type: 'table', widths: [4200].concat(years.map(() => Math.floor(5000 / years.length))),
      rows: [['Агрегированный баланс'].concat(years.map(String))].concat(
        [['1600', 'Активы, всего'], ['1100', 'Внеоборотные активы'], ['1200', 'Оборотные активы'], ['1300', 'Собственный капитал'], ['1400', 'Долгосрочные обязательства'], ['1500', 'Краткосрочные обязательства'], ['2110', 'Выручка'], ['2200', 'Прибыль от продаж'], ['2400', 'Чистая прибыль']]
          .map(function (r) {
            return [cell(r[1] + ' (' + r[0] + ')', null, false)].concat(a.ctxs.map(function (x) {
              const v = parseInt(r[0], 10) <= 1700 ? x.b[r[0]] : x.p[r[0]];
              return cell(money(v));
            }));
          }))
    });
    B.push({ type: 'p', text: 'Контроль: ' + a.checks.map(ch => ch.label + ' — ' + (ch.severity === 'ok' ? 'выполнено' : ch.severity === 'info' ? 'информация' : 'требует внимания')).join('; ') + '.' });

    B.push({ type: 'h2', text: '2. Горизонтальный и вертикальный анализ' });
    const gr = a.golden;
    B.push({ type: 'p', text: gr ? 'Темпы роста за последний год: прибыль ' + fmt(gr.tp, 1) + ' %, выручка ' + fmt(gr.ts, 1) + ' %, активов ' + fmt(gr.ta, 1) + ' %. ' + (gr.ok ? '«Золотое правило экономики предприятия» выполняется: развитие носит интенсивный характер.' : '«Золотое правило экономики предприятия» нарушено: рост активов опережает рост финансового результата.') : 'Недостаточно данных для расчёта темпов роста.' });
    if (opts.charts) {
      B.push({
        type: 'image', w: 620, h: 200, caption: 'Рисунок 2 — Структура источников финансирования, % валюты баланса',
        svg: L.withPalette(RP, () => L.stackedChart({
          id: 'r2', years: years, width: 620, patterns: true, rows: [
            { label: 'Собственный капитал', short: 'СК', color: RP.violet, values: a.ctxs.map(x => E.pct(E.div(x.E, x.A))) },
            { label: 'Долгосрочные обязательства', short: 'ДО', color: RP.blue, values: a.ctxs.map(x => E.pct(E.div(x.b['1400'], x.A))) },
            { label: 'Краткосрочные кредиты', short: 'Кредиты', color: RP.red, values: a.ctxs.map(x => E.pct(E.div(x.b['1510'], x.A))) },
            { label: 'Кредиторская задолженность', short: 'КЗ', color: RP.amber, values: a.ctxs.map(x => E.pct(E.div(x.ap, x.A))) },
            { label: 'Прочие', short: 'Прочие', color: RP.magenta, values: a.ctxs.map(x => E.pct(E.div(x.CL - x.b['1510'] - x.ap, x.A))) }
          ]
        }))
      });
    }

    const groupSection = function (g, num, extra) {
      const rows = a.rows.filter(r => r.grp === g);
      B.push({ type: 'h2', text: num + '. ' + E.GROUPS[g].name });
      if (extra) B.push({ type: 'p', text: extra });
      B.push({
        type: 'table', widths: [3600, 1200].concat(years.map(() => Math.floor(3200 / years.length))).concat([1200]),
        rows: [['Показатель', 'Норматив'].concat(years.map(String)).concat(['Оценка'])].concat(
          rows.map(r => [cell(r.name)].concat([cell(E.normLabel(r.norm, r.dir))])
            .concat(r.values.map(v => cell(fmt(L.toUnits(v, r.unit, units()), r.unit === 'thous' ? 0 : dec()))))
            .concat([cell(r.status === 'na' ? (r.partial ? 'нет данных' : '—') : { good: 'норма', warn: 'внимание', bad: 'риск' }[r.status], r.status === 'na' ? null : r.status)])))
      });
      const cn = a.conclusions.find(x => x.grp === g);
      if (cn) B.push({ type: 'callout', tone: cn.tone, text: cn.text });
    };
    groupSection('liq', 3);
    groupSection('stab', 4);
    groupSection('prof', 5, a.dupont ? 'Факторное разложение ROE по модели DuPont: ROE = ' + fmt(a.dupont.margin, 2) + ' % (маржа) × ' + fmt(a.dupont.turn, 2) + ' (оборачиваемость активов) × ' + fmt(a.dupont.lev, 2) + ' (мультипликатор капитала) = ' + fmt(a.dupont.roe, 2) + ' %.' +
      (a.dupont.partial ? ' Расчёт опирается на незаполненные строки (' + missText(a.dupont.missing) + '), поэтому факторный ROE справочный.' : '') : '');
    groupSection('act', 6);
    groupSection('flow', 7);

    if (opts.charts) {
      B.push({
        type: 'image', w: 620, h: 230, caption: 'Рисунок 3 — Динамика ликвидности и автономии',
        svg: L.withPalette(RP, () => L.lineChart({
          id: 'r3', years: years, width: 620, height: 230, dec: 2,
          series: [
            { name: 'К текущей ликвидности', color: RP.cyan, values: a.byId.ctl.values },
            { name: 'К быстрой ликвидности', color: RP.green, values: a.byId.cbl.values },
            { name: 'К автономии', color: RP.magenta, values: a.byId.autonomy.values }
          ]
        }))
      });
    }

    B.push({ type: 'h2', text: '8. Прогнозирование вероятности банкротства' });
    B.push({
      type: 'table', widths: [4200, 1600, 1400, 2000],
      rows: [['Модель', 'Формула', 'Значение', 'Заключение']].concat(
        a.models.map(m => m.partial
          ? [cell(m.name), cell(m.formula), cell('—'), cell('нет данных')]
          : [cell(m.name), cell(m.formula), cell(fmt(m.value, m.unit === '%' ? 1 : 3), null, true), cell(m.label, m.zone === 2 ? 'good' : m.zone === 1 ? 'warn' : 'bad')]))
    });
    B.push({
      type: 'p',
      text: (a.donor.partial
        ? 'Классификация Донцовой — Никифоровой не определена: не заполнено ' + missText(a.donor.missing) + '. '
        : 'Классификация Донцовой — Никифоровой: ' + a.donor.name + ' (' + a.donor.points + ' баллов из 100). ') +
        (rs.skipped
          ? 'Модели, опирающиеся на незаполненные строки (' + rs.skipped + '), показаны как «нет данных» и не участвуют в интегральном балле: пустая ячейка — не ноль. '
          : 'Все модели рассчитаны на заполненных строках. ') +
        'Модели зарубежного происхождения применены к российской отчётности без корректировки на отраслевую специфику, поэтому их результаты рассматриваются совместно с системой коэффициентов.'
    });

    B.push({ type: 'h2', text: '9. Выводы' });
    a.conclusions.filter(x => x.grp !== 'rec').forEach(cn => { B.push({ type: 'h3', text: cn.title }); B.push({ type: 'p', text: cn.text }); });
    if (opts.recs) {
      B.push({ type: 'h2', text: '10. Рекомендации' });
      B.push({ type: 'list', items: (a.conclusions.find(x => x.grp === 'rec') || { items: [] }).items });
    }
    if (opts.appendix) {
      B.push({ type: 'pagebreak' });
      B.push({ type: 'h2', text: 'Приложение А. Формы отчётности' });
      const norm = a.ctxs.map(x => x.b);
      B.push({
        type: 'table', widths: [4600].concat(years.map(() => Math.floor(4600 / years.length))),
        rows: [['Код и наименование строки'].concat(years.map(String))].concat(
          E.ALL_LINES.map(l => [cell((l.total || l.grand ? '' : l.code + ' ') + l.label, null, !!(l.total || l.grand))]
            .concat(norm.map(n => cell(money(n[l.code]), null, !!(l.total || l.grand)))))
        )
      });
    }
    B.push({ type: 'small', text: 'Отчёт сформирован автоматически в аналитической системе «ФинСпектр» ' + dateStr + '. Нормативные значения носят справочный характер и могут быть переопределены пользователем. Отчёт не является аудиторским заключением.' });
    return B;
  }

  // Пометка сценария на титуле — рядом с плашкой рейтинга: документ с
  // прогнозными числами не должен читаться как отчётность.
  function docScenarioBadge(b) {
    if (!b.scenario) return '';
    const fact = !!b.scenarioByFact;
    return '<div style="display:inline-block;margin-top:9px;padding:7px 11px;border-radius:var(--r-s);' +
      'font-family:var(--sans);font-size:12.5px;font-weight:650;color:' + (fact ? '#1F7651' : '#9B5600') + ';' +
      'background:' + (fact ? '#EDF7F0' : '#FBF4E6') + ';border:1px solid ' + (fact ? '#1F7651' : '#9B5600') + '">' +
      h(b.scenario) + '</div>';
  }

  // Плашка рейтинга на титуле: у предварительного класса — янтарная, с базой.
  function docBadge(b) {
    if (b.score === undefined) return '';
    const p = !!b.provisional;
    const color = p ? '#9B5600' : '#1A2130';
    return '<div style="display:inline-block;margin-top:9px;padding:7px 11px;border-radius:var(--r-s);font-family:var(--sans);font-size:12.5px;font-weight:650;' +
      'color:' + color + ';background:' + (p ? '#FBF4E6' : '#F3EDE1') + ';border:1px solid ' + (p ? '#9B5600' : '#D8CFBC') + '">' +
      'Интегральный рейтинг: ' + b.score + ' / 100 · ' + h(b.rating) + (p ? ' · класс предварительный' : '') +
      (b.band ? ' · ' + h(b.band) : '') + '</div>' +
      (p && b.base
        ? '<div style="margin-top:6px;font-family:var(--sans);font-size:11.5px;color:' + color + '">База рейтинга: ' + h(b.base) + '. Подробности — в разделе «Полнота и ограничения».</div>'
        : '');
  }

  // Тело отчёта и его содержание собираются одним проходом по блокам: h2 получают
  // якоря, из них же строится список разделов, поэтому подписи и ссылки не расходятся.
  // Возвращает { html, toc } — в печать содержание не попадает.
  function reportHtml(B) {
    let secNo = 0;
    const toc = [];
    const html = B.map(function (b) {
      switch (b.type) {
        case 'title':
          return '<div class="doc-head"><div><div style="font-family:var(--mono);font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;color:#7A6A4F">Аналитический отчёт</div>' +
            '<h1>Финансовое состояние<br>' + h(b.company.name) + '</h1>' +
            '<div style="font-family:var(--sans);font-size:12.5px;color:#55606F;margin-top:6px">' + h((E.IND_BY_ID[b.company.industry] || {}).name || '') + ' · период ' + b.years[0] + '–' + b.years[b.years.length - 1] + '</div>' +
            docBadge(b) + docScenarioBadge(b) +
            '</div>' +
            '<div class="doc-meta">ИНН ' + h(b.company.inn || '—') + '<br>' + h(b.company.region || '') + '<br>Дата: ' + h(b.date) + '<br>Система: ФинСпектр 1.0</div></div>';
        case 'h2': {
          secNo++;
          const id = 'p-sec-' + secNo;
          toc.push({ id: id, text: b.text });
          return '<h2 class="reveal" id="' + id + '">' + h(b.text) + '</h2>';
        }
        case 'h3': return '<h3 class="reveal">' + h(b.text) + '</h3>';
        case 'p': return '<p class="reveal">' + h(b.text) + '</p>';
        case 'small': return '<p class="reveal" style="font-size:11px;color:#6B7280;font-family:var(--sans);margin-top:22px">' + h(b.text) + '</p>';
        case 'callout': return '<div class="p-callout ' + (b.tone || '') + ' reveal">' + h(b.text) + '</div>';
        case 'list': return '<ul class="reveal" style="font-family:var(--sans);font-size:12.6px">' + b.items.map(i => '<li style="margin-bottom:7px">' + h(i) + '</li>').join('') + '</ul>';
        case 'table':
          return '<div class="p-table-wrap reveal"><table><thead><tr>' + b.rows[0].map(c => '<th>' + h(typeof c === 'object' ? c.t : c) + '</th>').join('') + '</tr></thead><tbody>' +
            b.rows.slice(1).map(r => '<tr' + (r[0] && r[0].b ? ' class="p-total"' : '') + '>' + r.map(c => {
              const o = typeof c === 'object' ? c : { t: c };
              return '<td class="' + (o.tone ? 'p-' + o.tone : '') + '">' + h(o.t) + '</td>';
            }).join('') + '</tr>').join('') + '</tbody></table></div>';
        case 'image': return '<figure class="reveal" style="margin:14px 0">' + b.svg + '<figcaption style="font-family:var(--sans);font-size:11px;color:#6B7280;text-align:center;margin-top:6px">' + h(b.caption || '') + '</figcaption></figure>';
        case 'pagebreak': return '<div class="p-break" aria-hidden="true"></div>';
        default: return '';
      }
    }).join('');
    return { html: html, toc: toc };
  }

  function viewReport() {
    const src = reportSource(); if (!src) return emptyState();
    const B = buildReport(src.a, S.ui.report, src.scen);
    const built = reportHtml(B);
    const tocHtml = built.toc.length > 1
      ? '<nav class="p-toc" aria-label="Содержание отчёта"><div class="p-toc-h">Содержание</div>' +
        built.toc.map(function (t) {
          return '<button class="p-toc-a" data-act="toc-go" data-id="' + t.id + '">' + h(t.text) + '</button>';
        }).join('') + '</nav>'
      : '';
    // «По факту» нужен только при активном сценарии: без рычагов варианты совпадают.
    const opts = [['charts', 'Графики'], ['appendix', 'Приложение А'], ['recs', 'Рекомендации']];
    if (src.scen) opts.unshift(['fact', 'По факту отчётности', 'Считать отчёт по фактическим данным, без рычагов сценария']);
    return '<div class="toolbar">' +
      '<button class="btn primary" data-act="export-docx">' + L.icon('download', 15) + 'Скачать .docx</button>' +
      '<button class="btn" data-act="print">' + L.icon('print', 15) + 'Печать / PDF</button>' +
      '<button class="btn" data-act="export-csv">' + L.icon('table', 15) + 'Коэффициенты CSV</button>' +
      '<button class="btn" data-act="export-json">' + L.icon('download', 15) + 'Проект JSON</button>' +
      '<div class="sep"></div>' +
      '<div class="chips" style="margin:0">' +
      opts.map(o =>
        '<button class="chip" data-act="report-opt" data-o="' + o[0] + '" aria-pressed="' + S.ui.report[o[0]] + '"' +
        (o[2] ? ' title="' + o[2] + '"' : '') + '>' + o[1] + '</button>').join('') +
      '</div>' +
      '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">' + B.filter(b => b.type === 'table').length + ' таблиц · ' + B.filter(b => b.type === 'image').length + ' графиков</span>' +
      '</div>' +
      '<div class="report-shell"><article class="paper" id="paper">' + tocHtml + built.html + '</article></div>';
  }

  function emptyState() {
    return '<div class="empty" style="padding:80px 20px">' + L.icon('table', 46) +
      '<h3>Нет ни одной компании</h3><p>Создайте компанию или загрузите демонстрационный набор из восьми организаций.</p>' +
      '<button class="btn primary" data-act="new-co">' + L.icon('plus', 15) + 'Новая компания</button> ' +
      '<button class="btn" data-act="import-xlsx" title="' + XLSX_TIP + '">' + L.icon('upload', 15) + XLSX_LABEL + '</button> ' +
      '<button class="btn" data-act="reset-demo">Загрузить демо-данные</button>' +
      '<p style="margin-top:14px;font-size:12.5px">Подойдёт выгрузка ГИР БО или ФНС с листами «Бухгалтерский баланс» и «Отчет о финансовых результатах» — компания, годы и строки определятся сами.</p></div>';
  }

  /* ============================================================== АССИСТЕНТ */
  // Локальная модель без интернета: Ollama (:11434) или OpenAI-совместимый сервер
  // (LM Studio :1234/v1, llama.cpp, vLLM). Настройки и переписка лежат отдельно от
  // рабочего места, чтобы не попадать в экспорт проекта JSON.
  const AS_KEY = 'finspectr.assistant.v1';
  // Провайдеры, проверка связи и загрузка списка моделей живут в src/assistant.js:
  // оттуда же их берут тесты на мок-сервере. Здесь — состояние интерфейса и
  // кэш списка моделей парой {items, fetchedAt} с TTL на пять минут.
  const AS_PROVIDERS = ASH.PROVIDERS;
  const AS = {
    provider: 'ollama', url: AS_PROVIDERS.ollama.base, model: '',
    models: { items: [], fetchedAt: 0 }, latency: null,
    status: 'off', note: '', messages: [], busy: false, draft: '', setup: true, abort: null,
    probing: false, pending: false
  };
  const asUrl = path => String(AS.url || '').trim().replace(/\/+$/, '') + path;
  function asSave() {
    try {
      localStorage.setItem(AS_KEY, JSON.stringify({
        provider: AS.provider, url: AS.url, model: AS.model, messages: AS.messages.slice(-40)
      }));
    } catch (e) { /* приватный режим — переписка живёт до перезагрузки */ }
  }
  function asLoad() {
    try {
      const d = JSON.parse(localStorage.getItem(AS_KEY) || 'null');
      if (!d || typeof d !== 'object') return;
      if (AS_PROVIDERS[d.provider]) AS.provider = d.provider;
      if (typeof d.url === 'string' && d.url.trim()) AS.url = d.url.trim();
      if (typeof d.model === 'string') AS.model = d.model;
      if (Array.isArray(d.messages)) {
        AS.messages = d.messages.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-40);
      }
    } catch (e) { /* битый снимок ассистента — начинаем с чистого листа */ }
  }
  function asStatus() {
    if (AS.busy) return 'Модель отвечает…';
    if (AS.status === 'check') return 'Проверяем связь…';
    if (AS.status === 'ok' && AS.model) {
      return 'Модель: ' + AS.model + ' · локально' +
        (typeof AS.latency === 'number' ? ' · ' + AS.latency + ' мс' : '');
    }
    if (AS.status === 'error') return 'Нет связи с сервером модели';
    return 'Модель не подключена';
  }
  // Строки контекста и факты о рейтинге собирает src/assistant.js: чистые
  // функции без DOM, поэтому их проверяют тесты. Здесь только выбор данных:
  // порядок компаний — как в рабочем списке, не рейтинг.
  function asPortfolio() {
    return ASH.portfolioContext(
      S.companies.map(co => analysisFor(co, co.years.length - 1)),
      { activeId: S.activeId });
  }
  // Вопрос о паре: разрешение или запрет ранжирования берём у движка,
  // остальные правила — в ASH.COMPARE_RULES.
  function asCompareAsk(a, b) {
    const c = E.ratingCompare(a, b);
    const ask = c.full
      ? 'База у обеих полная — сравни баллы напрямую: насколько и за счёт чего разница.'
      : c.overlap
        ? 'Диапазоны пересекаются в ' + c.low + '–' + c.high + ' — объясни, почему баллы нельзя ранжировать, ' +
          'что можно сравнить вместо них и какие строки заполнить, чтобы базы стали сопоставимы.'
        : 'Диапазоны не пересекаются — проверь, устойчив ли порядок при неполных данных, и что из этого следует.';
    return 'Сравни интегральные рейтинги двух компаний с учётом базы и диапазона.\n' +
      '1. ' + a.company.name + ' — ' + ASH.ratingFacts(a) + '.\n' +
      '2. ' + b.company.name + ' — ' + ASH.ratingFacts(b) + '.\n' + ask;
  }
  // Что модель знает о компании: рейтинг и ключевые показатели активного периода.
  function asContext() {
    const a = A();
    const parts = [];
    if (!a) {
      parts.push('Активная компания не выбрана: в рабочем месте нет данных отчётности.');
    } else {
      const c = a.company;
      const band = E.bandText(a.ratingBand, { empty: '', prefix: true });
      parts.push(
        'Активная компания: ' + c.name + (c.inn ? ' (ИНН ' + c.inn + ')' : ''),
        'Отрасль: ' + ((E.IND_BY_ID[c.industry] || {}).name || 'не указана') + '. Годы: ' + a.ctxs.map(x => x.year).join(', ') + '.',
        'Показатели в ' + L.unitName('thous', units()) + ': ' + a.ctxs.map(x =>
          x.year + ' — выручка ' + money(x.sales) + ', чистая прибыль ' + money(x.np) +
          ', активы ' + money(x.A) + ', собственный капитал ' + money(x.E)).join('; ') + '.',
        'Интегральный рейтинг: ' + a.ratingScore + ' из 100 (' + a.rating.label + '). ' + baseText(a) + '.' +
          (band ? ' ' + band + '.' : ''),
        'Полнота отчётности за ' + a.last.year + ': заполнено ' + a.completeness.filled + ' из ' + a.completeness.total + ' вводимых строк' +
          (a.completeness.assumed.length
            ? '; не заполнено и принято за ноль: ' + a.completeness.missingLabels.slice(0, 8).join('; ') +
              (a.completeness.missingLabels.length > 8 ? ' и ещё ' + (a.completeness.missingLabels.length - 8) : '')
            : '; пропусков нет') + '.',
        (a.completeness.partial
          ? 'Без оценки из-за пропусков: ' + a.completeness.partial + ' коэффициентов. Их значения не называй и напоминай, что данные неполные.'
          : 'Все коэффициенты рассчитаны на заполненных строках.'),
        (a.models.some(m => m.partial)
          ? 'Модели без полных данных: ' + a.models.filter(m => m.partial).map(m => m.name).join('; ') +
            '. Их значения и зоны не называй, вместо этого перечисли незаполненные строки.'
          : 'Все модели банкротства рассчитаны.')
      );
    }
    // Портфель — чтобы можно было сравнить две компании, а не только активную.
    parts.push(asPortfolio());
    return parts.join('\n');
  }
  // Правила сравнения идут с каждым запросом, а не только в вопросе о паре.
  // Текст живёт в src/assistant.js рядом с контекстом и проверяется тестами.
  function asSystem() {
    return 'Ты — ассистент финансового аналитика в приложении «ФинСпектр». Отвечай по-русски, кратко и по делу, ' +
      'опираясь на данные ниже. Не выдумывай цифры: если показателя нет — скажи, что его нужно ввести в отчётность.\n\n' +
      'Правила сравнения рейтингов:\n' + ASH.COMPARE_RULES.map((r, i) => (i + 1) + '. ' + r).join('\n') + '\n\n' + asContext();
  }
  /* Подключение — один запрос к серверу модели: он же проверка связи, он же
     список моделей и время ответа (loadModels → latencyMs).
     force — явное «Обновить список»: кэш пропускается, запрос идёт в сервер.
     Без force свежий кэш (до пяти минут) показывается сразу, а сервер опрашивается
     в фоне — вход в раздел и открытие настроек не ждут сети. */
  async function asConnect(force) {
    // Явное «Обновить список» во время опроса не теряем: ставим в очередь и
    // повторяем сразу, как только текущий запрос закончится (кэш уже не поможет).
    if (AS.probing) {
      if (force) AS.pending = true;
      return;
    }
    const field = $('#asUrl');
    if (field) AS.url = field.value.trim() || AS_PROVIDERS[AS.provider].base;
    AS.note = '';
    const cached = force ? null : ASH.cacheItems(AS.models, Date.now());
    if (cached && cached.indexOf(AS.model) < 0) AS.model = cached[0];
    AS.status = cached ? 'ok' : 'check';
    renderMain();
    AS.probing = true;
    try {
      const fresh = await ASH.loadModels(Object.assign({}, AS_PROVIDERS[AS.provider], { base: AS.url }));
      AS.latency = fresh.latencyMs;
      AS.models = { items: fresh.items, fetchedAt: fresh.fetchedAt };
      if (fresh.items.indexOf(AS.model) < 0) AS.model = fresh.items[0];
      AS.status = 'ok'; AS.note = '';
      // Фоновое обновление не трогает открытые настройки и не шумит тостом.
      if (!cached) { AS.setup = false; toast('Подключена локальная модель ' + AS.model, 'good'); }
    } catch (e) {
      if (cached) {
        // Кэш остаётся рабочим списком — лишь поясняем, почему не обновили.
        AS.note = (e && e.note) || 'Не удалось обновить список моделей';
      } else {
        AS.status = 'error';
        AS.models = { items: [], fetchedAt: 0 };
        AS.note = (e && e.note) || (e && e.message) || 'Не удалось подключиться';
      }
    } finally {
      AS.probing = false;
    }
    asSave(); renderMain();
    if (AS.pending) { AS.pending = false; asConnect(true); }
  }
  /* Вход в раздел и открытие настроек: если список моделей уже загружали, кэш
     отдаёт его мгновенно, а свежесть проверяется в фоне. Пока списка нет —
     ждём явного «Подключить», чтобы не дёргать сеть без запроса пользователя. */
  function asRefresh() {
    if (!AS.models.items.length || AS.busy) return;
    asConnect(false);
  }
  /* Кнопки «Объяснить»: ассистент открывается с готовым вопросом. Вход тихий —
     фоновый опрос моделей не запускается: он переводит статус в «Проверяем
     связь» и перерисовывает раздел как раз перед отправкой вопроса. Без
     подключённой модели вопрос остаётся в поле ввода и видна настройка. */
  function asExplain(question) {
    const text = String(question || '').trim();
    if (!text) return;
    AS.draft = text;
    if (S.view !== 'assistant') setView('assistant', { quiet: true });
    else renderMain();
    if (AS.status !== 'ok' || !AS.model) {
      AS.setup = true; renderMain();
      const box = $('#asInput');
      if (box) box.focus();
      return;
    }
    if (!AS.busy) asSend(text);
  }
  function asSend(text) {
    if (AS.busy) { if (AS.abort) AS.abort.abort(); return; }
    if (AS.status !== 'ok' || !AS.model) {
      AS.setup = true; renderMain();
      toast('Сначала подключите локальную модель', 'warn');
      return;
    }
    const box = $('#asInput');
    const msg = String(text !== undefined ? text : (box ? box.value : AS.draft)).trim();
    if (!msg) { if (box) box.focus(); return; }
    AS.draft = '';
    AS.messages.push({ role: 'user', content: msg });
    if (AS.messages.length > 40) AS.messages = AS.messages.slice(-40);
    asSave(); renderMain(); asStream();
  }
  async function asStream() {
    AS.busy = true; AS.abort = new AbortController();
    const reply = { role: 'assistant', content: '' };
    AS.messages.push(reply);
    asSave(); renderMain();
    const chat = $('#asChat');
    let bubble = chat ? chat.querySelector('.as-msg.bot:last-child .as-text') : null;
    asScroll();
    function say(add) {
      if (!add) return;
      reply.content += add;
      // Перерисовка во время потока (фоновая проверка моделей) заменяет пузырь;
      // находим актуальный узел, иначе текст замирал бы до конца ответа.
      if (!bubble || !bubble.isConnected) {
        const box = $('#asChat');
        bubble = box ? box.querySelector('.as-msg.bot:last-child .as-text') : null;
      }
      if (bubble) bubble.textContent = reply.content;
      asScroll();
    }
    try {
      const history = AS.messages.filter(m => m.content.trim()).map(m => ({ role: m.role, content: m.content }));
      const res = await fetch(asUrl(AS_PROVIDERS[AS.provider].chat), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AS.abort.signal,
        body: JSON.stringify({ model: AS.model, stream: true, messages: [{ role: 'system', content: asSystem() }].concat(history) })
      });
      if (!res.ok) throw new Error('Сервер ответил ' + res.status + (res.status === 404 ? ': модель «' + AS.model + '» не найдена' : ''));
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const step = await reader.read();
        if (step.done) break;
        buf += decoder.decode(step.value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        lines.forEach(line => say(L.streamDelta(line)));
      }
      say(L.streamDelta(buf));
    } catch (e) {
      if (e && e.name === 'AbortError') say('\n\n⏹ остановлено');
      else {
        const note = (e && e.name === 'TypeError')
          ? 'Нет связи с сервером модели. Проверьте, что он запущен и разрешает запросы с этого адреса.'
          : ((e && e.message) || 'Ошибка запроса');
        say((reply.content ? '\n\n' : '') + '⚠ ' + note);
        toast(note, 'bad');
      }
    }
    if (!reply.content) reply.content = 'Модель вернула пустой ответ.';
    AS.busy = false; AS.abort = null;
    asSave(); renderMain();
  }
  function asSetupHtml() {
    const cfg = AS_PROVIDERS[AS.provider];
    return '<div class="card as-setup-card"><div class="card-body">' +
      '<div class="form-row"><label>Сервер модели</label><div class="seg">' +
      Object.keys(AS_PROVIDERS).map(p => '<button data-act="as-provider" data-p="' + p + '" aria-pressed="' + (AS.provider === p) + '">' + AS_PROVIDERS[p].name + '</button>').join('') +
      '</div></div>' +
      '<div class="as-form">' +
      '<div class="form-row"><label>Адрес</label><input id="asUrl" value="' + h(AS.url) + '" spellcheck="false" placeholder="' + cfg.base + '"></div>' +
      '<div class="form-row"><label>Модель</label><select id="asModel">' +
      (AS.models.items.length
        ? AS.models.items.map(m => '<option' + (m === AS.model ? ' selected' : '') + '>' + h(m) + '</option>').join('')
        : '<option value="">— подключитесь, чтобы увидеть список —</option>') +
      '</select></div></div>' +
      '<button class="btn primary sm" data-act="as-connect">' + L.icon('cycle', 13) + (AS.models.items.length ? 'Обновить список' : 'Подключить') + '</button>' +
      (AS.note ? '<div class="as-note">' + h(AS.note) + '</div>' : '') +
      '<div class="hint-box" style="margin-top:11px">Модель работает на этом компьютере, интернет не нужен. Ollama: <code>ollama serve</code> и <code>OLLAMA_ORIGINS=*</code>, чтобы браузер мог обратиться к <code>127.0.0.1:11434</code>. LM Studio: включите локальный сервер и укажите адрес вида <code>http://127.0.0.1:1234/v1</code>.</div>' +
      '</div></div>';
  }
  // Переписка живёт в собственной прокручиваемой области — держим её у последнего сообщения.
  function asScroll() {
    const chat = $('#asChat');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }
  function viewAssistant() {
    const a = A();
    const empty = '<div class="as-empty">' +
      '<div class="as-badge big">' + L.icon('sparkle', 26) + '</div>' +
      '<h3>' + (a ? 'Спросите про «' + h(a.company.name) + '»' : 'Спросите про отчётность') + '</h3>' +
      '<p>' + (AS.status === 'ok'
        ? 'Отвечает локальная модель ' + h(AS.model) + '. В запрос попадают показатели активной компании, данные не покидают компьютер.'
        : 'Подключите локальную модель — Ollama или OpenAI-совместимый сервер. Интернет не нужен, данные остаются на компьютере.') + '</p>' +
      (AS.status === 'ok' ? '<div class="chips">' +
        ['Где слабые места в отчётности?', 'Что показывает динамика выручки?', 'Какие коэффициенты под угрозой?'].map(q =>
          '<button class="chip" data-act="as-ask" data-q="' + h(q) + '">' + h(q) + '</button>').join('') + '</div>' : '') +
      '<p class="keys-hint">Разделы — <kbd>1</kbd>–<kbd>6</kbd>, поиск — <kbd>Ctrl K</kbd>, все сочетания — <button class="keys-open" data-act="keys" aria-label="Показать горячие клавиши">?</button></p>' +
      '</div>';
    return '<div class="as-shell">' +
      '<div class="card as-head"><div class="as-head-l">' +
      '<span class="as-badge">' + L.icon('sparkle', 16) + '</span>' +
      '<div><div class="as-title">Ассистент</div><div class="as-status" title="' + (AS.latency !== null ? 'Ответ сервера модели: ' + AS.latency + ' мс' : 'Сервер модели ещё не проверен') + '"><i class="as-dot ' + (AS.status === 'ok' ? 'on' : AS.status === 'error' ? 'err' : AS.status === 'check' ? 'warn' : '') + '"></i>' + h(asStatus()) + '</div></div>' +
      '</div><div class="as-head-r">' +
      (AS.status === 'ok' ? '<button class="btn sm ghost" data-act="as-setup" aria-expanded="' + (AS.setup || AS.status !== 'ok') + '" aria-controls="asSetup">' + L.icon('sliders', 13) + (AS.setup ? 'Скрыть настройки' : 'Настройки') + '</button>' : '') +
      (AS.messages.length ? '<button class="btn sm ghost" data-act="as-clear">' + L.icon('trash', 13) + 'Очистить</button>' : '') +
      '</div></div>' +
      (AS.setup || AS.status !== 'ok' ? '<div id="asSetup">' + asSetupHtml() + '</div>' : '') +
      '<div class="as-chat" id="asChat" role="log" aria-live="polite" aria-atomic="false" aria-busy="' + (AS.busy ? 'true' : 'false') + '" aria-label="Переписка с ассистентом">' +
      (AS.messages.length
        ? AS.messages.map(m => '<div class="as-msg ' + (m.role === 'user' ? 'user' : 'bot') + '"><div class="as-text">' + h(m.content || '…') + '</div></div>').join('')
        : empty) +
      '</div>' +
      '<div class="as-composer">' +
      '<textarea id="asInput" rows="2" aria-label="Запрос к локальной модели" placeholder="Спросите про отчётность… (Enter — отправить, Shift+Enter — новая строка)">' + h(AS.draft) + '</textarea>' +
      '<div class="as-bar"><span class="as-hint">' + L.icon('shield', 12) + ' Локальная модель · без интернета</span>' +
      '<button class="btn primary" data-act="as-send">' + (AS.busy ? L.icon('close', 14) + 'Стоп' : L.icon('sparkle', 14) + 'Отправить') + '</button></div>' +
      '</div></div>';
  }

  /* ============================================================== РЕНДЕР */
  // Единая плашка источника данных держит в поле зрения бухгалтера главный
  // контекст: где сейчас находимся — в исходном РСБУ или в аналитическом bridge
  // к МСФО. Это не декоративный переключатель: он ведёт в отдельный рабочий
  // контур и не смешивает фактические строки с оценочными поправками.
  function workspaceContext() {
    const c = active();
    const standard = S.ui.standard === 'ifrs' ? 'ifrs' : 'rsbu';
    const isIfrs = standard === 'ifrs';
    if (!c) {
      return '<div class="workspace-context empty-context"><span class="source-dot"></span><div><b>Рабочий контур</b><span>Добавьте компанию, чтобы начать анализ</span></div></div>';
    }
    const a = A();
    const year = c.years[Math.min(S.yearIdx, c.years.length - 1)]?.year || '—';
    const completeness = a && a.completeness ? a.completeness : null;
    const quality = completeness
      ? (completeness.criticalMissing.length ? 'Нужно дозаполнить ' + completeness.criticalMissing.length + ' строк' : 'Данные готовы к анализу')
      : 'Проверка данных';
    return '<div class="workspace-context ' + (isIfrs ? 'ifrs-context' : 'rsbu-context') + '">' +
      '<div class="workspace-context-main"><span class="source-dot"></span><div><div class="source-kicker">Активный контур · ' + (isIfrs ? 'IFRS bridge' : 'Фактические данные') + '</div>' +
      '<b>' + h(c.name) + '</b><span>' + (isIfrs ? 'МСФО · сверка статей и оценочных корректировок' : 'РСБУ · формы бухгалтерской отчётности') + '</span></div></div>' +
      '<div class="workspace-context-meta"><span><small>ПЕРИОД</small><b>' + year + '</b></span><span><small>КАЧЕСТВО</small><b class="' + (completeness && completeness.criticalMissing.length ? 'quality-warn' : 'quality-ok') + '">' + h(quality) + '</b></span></div>' +
      '<div class="workspace-context-actions"><button class="context-action" data-act="standard-mode" data-s="rsbu" aria-pressed="' + (!isIfrs) + '">РСБУ</button><button class="context-action" data-act="standard-mode" data-s="ifrs" aria-pressed="' + isIfrs + '">МСФО</button></div>' +
      '</div>';
  }
  let rafId = null;
  function scheduleRender() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () { rafId = null; renderSidebar(); renderMain(); });
  }
  function renderMain() {
    L.TIPS.length = 0;
    // Таблица перерисовывается: прежний якорь указывает на удалённые ячейки.
    gridAnchor = null;
    const el = $('#work');
    const map = { dashboard: viewDashboard, statements: viewStatements, standards: viewStandards, economics: viewEconomics, management: viewManagement, ratios: viewRatios, risk: viewRisk, report: viewReport, assistant: viewAssistant };
    el.innerHTML = workspaceContext() + '<div class="view active" id="view-' + S.view + '">' + (map[S.view] || viewDashboard)() + '</div>';
    if (S.view === 'statements') updateDeltas();
    if (S.view === 'report') { revealInit(); watchTables(); }
    if (S.view === 'assistant') asScroll();
    const scroller = $('#workRoot');
    scroller.scrollTop = S.view === 'report' ? scroller.scrollTop : 0;
    syncReportFab();
  }
  // Смена года перерисовывает вид целиком, поэтому позицию возвращаем вручную:
  // прокрутку рабочей области — числом, курсор — по коду строки и номеру года.
  // Ссылку на ячейку хранить нельзя: DOM к этому моменту уже новый.
  function renderYear() {
    const scroller = $('#workRoot');
    if (scroller) gridMemory.scrollTop = scroller.scrollTop;
    const onSelect = document.activeElement === $('select[data-param="yearIdx"]');
    const c = active();
    const yi = c ? Math.min(S.yearIdx, c.years.length - 1) : 0;
    render();
    // Курсор возвращается в ту же строку формы: иначе поток «значение → следующий
    // год → Ctrl+D» обрывается на перерисовке таблицы.
    const f = gridMemory.field
      ? $('.cell[data-' + gridMemory.field + '="' + gridMemory.key + '"][data-yi="' + yi + '"]')
      : null;
    if (f) { f.focus(); f.select(); }
    else if (onSelect) {
      // В форме курсора нет (год меняют на «Обзоре») — фокус остаётся в списке,
      // чтобы год можно было листать стрелками.
      const sel = $('select[data-param="yearIdx"]');
      if (sel) { sel.focus(); sel.scrollIntoView({ block: 'nearest' }); }
    }
    // Мгновенно: иначе плавная прокрутка сначала уводит вид к началу, а потом
    // анимирует обратно — заметный рывок на каждой смене года.
    if (scroller) scroller.scrollTo({ top: gridMemory.scrollTop, behavior: 'instant' });
  }
  function render(opts) {
    document.documentElement.setAttribute('data-theme', S.params.theme);
    L.readPalette();
    renderNav(); renderSidebar(); renderMain();
    if (!opts || opts.params !== false) renderParams();
  }
  // Признак прокрутки: тень у правого края таблицы, пока справа остались столбцы.
  // Класс ставится по фактической прокрутке, поэтому у влезающей таблицы тени нет,
  // а в конце она гаснет. Положение прокрутки иначе как событием не узнать, поэтому
  // её ловит один обработчик на скроллере в фазе перехвата, а ширину обёрток —
  // ResizeObserver (он же срабатывает на поворот экрана и смену кегля).
  const tableHints = 'ResizeObserver' in window ? new ResizeObserver(function () { syncTableHints(); }) : null;
  // Узкий экран — одно и то же условие у панелей и у кнопки отчёта.
  const mqNarrow = window.matchMedia('screen and (max-width: 900px)');
  // Меню навигации по отчёту: открывается кнопкой, закрывается выбором пункта,
  // Esc и кликом мимо; aria-expanded повторяет фактическое состояние меню.
  function setReportMenu(open) {
    const fab = $('#reportFab'), menu = $('#reportFabMenu');
    if (!fab || !menu) return;
    menu.hidden = !open;
    fab.setAttribute('aria-expanded', String(!!open));
  }
  // Кнопка нужна только на телефоне и только после первого экрана; спряталась
  // (прокрутили вверх, ушли из отчёта) — меню закрывается вместе с ней.
  function syncReportFab() {
    const work = $('#workRoot');
    const show = mqNarrow.matches && S.view === 'report' && !!$('#paper') &&
      work.scrollTop > work.clientHeight * 0.8;
    $('#reportFab').hidden = !show;
    if (!show) setReportMenu(false);
  }
  // Прокрутка к элементу отчёта: оставляет место под липкую строку разделов,
  // плавность берёт CSS scroll-behavior (она же гаснет при reduced-motion).
  function scrollWorkTo(el) {
    const work = $('#workRoot');
    if (!el || !work) return;
    const tabs = $('#mobileTabs');
    const pad = (tabs && tabs.offsetHeight ? tabs.offsetHeight : 0) + 10;
    const y = work.scrollTop + el.getBoundingClientRect().top - work.getBoundingClientRect().top - pad;
    work.scrollTo({ top: Math.max(0, y) });
  }

  function syncTableHints() {
    $$('.paper .p-table-wrap').forEach(function (w) {
      w.classList.toggle('more-right', w.scrollWidth - w.clientWidth - w.scrollLeft > 2);
    });
  }
  function watchTables() {
    syncTableHints();
    if (!tableHints) return;
    tableHints.disconnect();
    $$('.paper .p-table-wrap').forEach(function (w) { tableHints.observe(w); });
  }
  function revealInit() {
    const els = $$('.reveal');
    if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { root: $('#workRoot'), threshold: 0.05 });
    els.forEach(e => io.observe(e));
  }

  /* ================================================================ ДЕЙСТВИЯ */
  function setView(v, opts) {
    const prev = S.view;
    if (v === 'statements') S.ui.standard = 'rsbu';
    if (v === 'standards') S.ui.standard = 'ifrs';
    S.view = v; save();
    render({ params: false });
    $('#workRoot').scrollTop = 0;
    if (location.hash !== '#/' + v) history.replaceState(null, '', '#/' + v);
    closeMobilePanels();
    // opts.quiet — вход по кнопке «Объяснить»: вопрос уходит сразу, без опроса.
    if (v === 'assistant' && prev !== v && !(opts && opts.quiet)) asRefresh();
  }
  function closeMobilePanels() { $('#sidebar').classList.remove('show'); $('#params').classList.remove('show'); syncPanelState(); }
  // Состояние панелей для скринридера: на телефоне это «раскрыто/свёрнуто»,
  // на широком экране обе панели видны постоянно.
  function syncPanelState() {
    const set = function (sel, open) { const b = $(sel); if (b) b.setAttribute('aria-expanded', String(open)); };
    set('[data-act="toggle-sidebar"]', mqNarrow.matches ? $('#sidebar').classList.contains('show') : true);
    set('[data-act="toggle-params"]', mqNarrow.matches ? $('#params').classList.contains('show') : true);
  }

  function selectCompany(id) {
    S.activeId = id;
    const c = active();
    S.yearIdx = c ? c.years.length - 1 : 0;
    save(); render();
    closeMobilePanels();
  }

  let focusBack = null;   // элемент, открывший оверлей: сюда вернётся фокус
  function openDrawer(id) {
    const c = S.companies.find(x => x.id === id); if (!c) return;
    const a = analysisFor(c, c.years.length - 1);
    $('#drawerTitle').textContent = c.name;
    $('#drawerSub').textContent = [c.inn ? 'ИНН ' + c.inn : 'ИНН не задан', c.kpp ? 'КПП ' + c.kpp : '', c.ogrn ? 'ОГРН ' + c.ogrn : '',
      c.years.length + ' ' + plural(c.years.length, ['период', 'периода', 'периодов'])].filter(Boolean).join(' · ');
    const oddYears = c.years.filter(y => yearIssue(y.year)).map(y => y.year);
    $('#drawerBody').innerHTML =
      '<div style="display:flex;gap:12px;align-items:center;margin-bottom:16px;padding:12px;border-radius:var(--r-s);background:var(--surface-2);border:1px solid var(--line)">' +
      '<div style="font:700 32px/1 var(--mono);color:var(--' + a.rating.color + ')">' + a.ratingScore + '</div>' +
      '<div><div style="font-weight:650">' + h(a.rating.label) + ' · ' + a.rating.code + '</div><div style="font-size:12px;color:var(--muted)">' + h(a.donor.name) + '</div></div>' +
      '<div style="margin-left:auto">' + L.spark(a.ctxs.map(x => x.sales), P()[a.rating.color], 90, 30) + '</div></div>' +
      '<div class="form-row"><label>Наименование</label><input id="dName" value="' + h(c.name) + '"></div>' +
      '<div class="form-2"><div class="form-row"><label>ИНН</label><input id="dInn" value="' + h(c.inn) + '" inputmode="numeric" placeholder="не задан"></div>' +
      '<div class="form-row"><label>Форма</label><select id="dForm">' + ['ООО', 'АО', 'ПАО', 'ИП', 'ГУП', 'НКО'].map(f => '<option' + (c.form === f ? ' selected' : '') + '>' + f + '</option>').join('') + '</select></div></div>' +
      '<div class="form-2"><div class="form-row"><label>КПП</label><input id="dKpp" value="' + h(c.kpp || '') + '" inputmode="numeric" placeholder="9 цифр"></div>' +
      '<div class="form-row"><label>ОГРН</label><input id="dOgrn" value="' + h(c.ogrn || '') + '" inputmode="numeric" placeholder="13 цифр"></div></div>' +
      '<div class="form-2"><div class="form-row"><label>ОКПО</label><input id="dOkpo" value="' + h(c.okpo || '') + '" inputmode="numeric" placeholder="8 цифр"></div>' +
      '<div class="form-row"><label>ОКВЭД</label><input id="dOkved" value="' + h(c.okved || '') + '" placeholder="62.01"></div></div>' +
      '<div class="form-row"><label>Адрес</label><input id="dAddress" value="' + h(c.address || '') + '" placeholder="из выгрузки ФНС"></div>' +
      '<div class="form-2"><div class="form-row"><label>Отрасль</label><select id="dIndustry">' + E.INDUSTRIES.map(i => '<option value="' + i.id + '"' + (c.industry === i.id ? ' selected' : '') + '>' + h(i.name) + '</option>').join('') + '</select></div>' +
      '<div class="form-row"><label>Регион</label><input id="dRegion" value="' + h(c.region || '') + '"></div></div>' +
      '<div class="form-row"><label>Теги (через запятую)</label><input id="dTags" value="' + h((c.tags || []).join(', ')) + '"></div>' +
      '<div class="form-row"><label>Заметка аналитика</label><textarea id="dNote">' + h(c.note || '') + '</textarea></div>' +
      '<div class="form-row"><label>Периоды</label><div style="display:flex;gap:6px;flex-wrap:wrap">' +
      c.years.map((y, i) => '<span class="tag" style="font-family:var(--mono)">' + y.year + ' · выручка ' + money(E.normalize(y.data)['2110']) + '</span>').join('') + '</div></div>' +
      (oddYears.length ? '<div class="hint-box" style="border-color:color-mix(in srgb, var(--amber) 45%, transparent)">' +
        '<b style="color:var(--amber)">Периоды вне диапазона ' + YEAR_MIN + '–' + YEAR_MAX + ': ' + h(oddYears.join(', ')) + '.</b> ' +
        'Они попадают в отчёт наравне с остальными годами. Удаление уберёт только эти периоды, данные других лет не изменятся.' +
        '<div style="margin-top:8px"><button class="btn sm ghost" data-act="drop-odd-years" data-id="' + c.id + '">' + L.icon('trash', 13) + 'Убрать эти периоды</button></div></div>' : '') +
      '<div class="hint-box">Изменения применяются сразу после нажатия «Сохранить». Удаление компании можно отменить в уведомлении, кнопкой истории в шапке или через Ctrl+Z.</div>';
    $('#drawerFoot').innerHTML =
      '<button class="btn primary" data-act="drawer-save" data-id="' + c.id + '">' + L.icon('check', 14) + 'Сохранить</button>' +
      '<button class="btn" data-act="dup-co" data-id="' + c.id + '">' + L.icon('copy', 14) + 'Дублировать</button>' +
      '<button class="btn" data-act="export-one" data-id="' + c.id + '">' + L.icon('download', 14) + 'JSON</button>' +
      '<button class="btn danger" data-act="del-co" data-id="' + c.id + '">' + L.icon('trash', 14) + 'Удалить</button>';
    focusBack = document.activeElement;
    $('#drawer').removeAttribute('inert');
    $('#drawer').classList.add('show'); $('#scrim').classList.add('show');
  }
  // Окно импорта держит выбранный файл, пока пользователь не подтвердит запись.
  let pendingImport = null;
  function closeOverlays() {
    pendingImport = null;                 // «Отмена» в окне импорта ничего не пишет
    $('#drawer').classList.remove('show'); $('#drawer').setAttribute('inert', '');
    $('#scrim').classList.remove('show');
    $('#modal').classList.remove('show'); $('#cmdk').classList.remove('show');
    // Возврат фокуса на элемент, который открыл оверлей: иначе после Escape он
    // остаётся на body и Tab начинает путь с начала страницы.
    const back = focusBack; focusBack = null;
    if (back && back !== document.body && back.isConnected && !back.closest('[inert]')) back.focus();
    // Оверлеи скрываются прозрачностью, поэтому фокус с их кнопки надо снять:
    // иначе Tab продолжит путь из невидимого окна.
    else if (document.activeElement && document.activeElement.closest('.modal, .cmdk, .drawer')) document.activeElement.blur();
  }
  // Tab в открытом оверлее ходит по кругу: страница под ним объявлена недоступной
  // (aria-modal), значит фокус туда уходить не должен.
  function trapTab(ev) {
    const box = $$('[role="dialog"].show').pop();   // последний в DOM — верхний слой
    if (!box) return false;
    const items = $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', box)
      .filter(function (el) { return el.offsetParent !== null; });
    if (!items.length) return false;
    const first = items[0], last = items[items.length - 1], cur = document.activeElement;
    if (!box.contains(cur)) { ev.preventDefault(); first.focus(); return true; }
    if (ev.shiftKey && cur === first) { ev.preventDefault(); last.focus(); return true; }
    if (!ev.shiftKey && cur === last) { ev.preventDefault(); first.focus(); return true; }
    return false;
  }

  function modal(title, sub, body, foot) {
    $('#modalTitle').textContent = title; $('#modalSub').textContent = sub || '';
    $('#modalBody').innerHTML = body; $('#modalFoot').innerHTML = foot;
    focusBack = document.activeElement;
    $('#modal').classList.add('show'); $('#scrim').classList.add('show');
    const f = $('#modalBody input, #modalBody select') || $('#modalFoot .btn');
    if (f) setTimeout(() => f.focus(), 120);
  }

  // Список сочетаний для шпаргалки; обработчики тех же клавиш — в keydown ниже,
  // поэтому правя один, сверяйтесь с другим.
  const KEYS = [
    ['Ctrl K', 'Быстрый поиск по компаниям и командам'],
    ['1 – 6', 'Разделы: ' + VIEWS.slice(0, 6).map(v => v.name).join(' · ')],
    ['/', 'Поиск по списку компаний'],
    ['N', 'Новая компания'],
    ['Ctrl Z', 'Отменить действие; Ctrl Shift Z — вернуть'],
    ['T', 'Светлая и тёмная тема'],
    ['Enter, ↑ ↓', 'В формах отчётности — переход по строкам формы'],
    ['← →', 'Движение по числу, на его краю — к соседнему году'],
    ['Shift + клик / стрелки', 'Выделить диапазон ячеек'],
    ['Ctrl D / Ctrl R', 'Заполнить вниз / вправо; без выделения Ctrl+D берёт значение сверху, Ctrl+R — из прошлого года'],
    ['Esc', 'Закрыть окно, панель или поиск; снять выделение'],
    ['?', 'Эта шпаргалка']
  ];
  // Шпаргалка — обычная модалка: ловушка Tab, возврат фокуса и кольцо на кнопках
  // достаются от общего механизма оверлеев.
  function openKeys() {
    if ($$('[role="dialog"].show').length) return;   // поверх других оверлеев не открываем
    modal('Горячие клавиши', 'Работают, когда курсор не в поле ввода; в ячейках форм отчётности — свои сочетания.',
      '<dl class="keys">' + KEYS.map(function (k) {
        return '<dt><kbd>' + k[0] + '</kbd></dt><dd>' + k[1] + '</dd>';
      }).join('') + '</dl>',
      '<button class="btn" data-act="close">Закрыть</button>');
  }

  /* ------------------------------------------------- данные, попадающие в отчёт */
  // ИНН, год и повторы периодов проверяются до записи в состояние: отчёт печатают
  // и показывают, поэтому невозможные значения не должны туда попасть.
  const YEAR_MIN = 1990, YEAR_MAX = 2030;
  function innIssue(v) {
    const t = String(v == null ? '' : v).trim();
    if (!t) return '';
    if (!/^\d+$/.test(t)) return 'ИНН — только цифры, без пробелов и букв';
    if (t.length === 10 || t.length === 12) return '';
    return 'ИНН — 10 цифр у организации или 12 у ИП, введено ' + t.length;
  }
  function yearIssue(y) {
    if (!Number.isInteger(y)) return 'Год — целое число, например 2026';
    return (y < YEAR_MIN || y > YEAR_MAX) ? 'Год вне диапазона ' + YEAR_MIN + '–' + YEAR_MAX + ': ' + y : '';
  }
  function dupYears(years) {
    const seen = {}, dup = [];
    (years || []).forEach(function (y) {
      const k = String(y.year);
      if (seen[k]) { if (dup.indexOf(y.year) < 0) dup.push(y.year); } else seen[k] = 1;
    });
    return dup;
  }
  // Годы вне диапазона отчёта. Движок принимает 1900–2200 ради старых снимков,
  // но в отчёт такие периоды попадать не должны — их отсекаем при загрузке проекта.
  function pruneYears(companies) {
    const dropped = [], kept = [];
    (companies || []).forEach(function (c) {
      const bad = [], good = [];
      c.years.forEach(function (y) { (yearIssue(y.year) ? bad : good).push(y); });
      if (bad.length) {
        dropped.push({ name: c.name, years: bad.map(function (y) { return y.year; }) });
        c.years = good;
      }
      if (c.years.length) kept.push(c);
    });
    return { companies: kept, dropped: dropped };
  }

  // Подсказка у поля: сообщение под ним и красная рамка вместо alert. Своя подсказка
  // ищется по ключу поля, поэтому перерисованная форма не получает чужую ошибку,
  // а отвязанное поле молча пропускается.
  function setFieldIssue(el, msg) {
    if (!el || !el.isConnected) return true;
    const row = el.closest('.form-row') || el.parentNode;
    const key = el.id || 'f';
    let err = null;
    Array.prototype.forEach.call(row.querySelectorAll('.f-err'), function (node) {
      if (node.dataset.for === key) err = node;
    });
    if (!msg) {
      if (err) err.remove();
      el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby');
      return true;
    }
    if (!err) {
      err = document.createElement('div');
      err.className = 'f-err'; err.id = 'ferr-' + key; err.dataset.for = key;
      row.appendChild(err);
    }
    err.textContent = msg;
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-describedby', err.id);
    return false;
  }
  // Первый год и число периодов считаются в одном месте: и живая подсказка, и
  // «Создать» берут отсюда, поэтому проверка не расходится сама с собой.
  const PLAN_DEFAULT_Y = 2023, PLAN_MAX_N = 8;
  function planPeriods() {
    const yEl = $('#nYear'), nEl = $('#nCount');
    if (!yEl || !nEl) return null;
    const y0 = parseInt(yEl.value, 10) || PLAN_DEFAULT_Y;   // пустое поле — как и при создании, 2023
    const n = Math.max(1, Math.min(PLAN_MAX_N, parseInt(nEl.value, 10) || 3));
    return { y0: y0, n: n, issue: yearIssue(y0) || yearIssue(y0 + n - 1) };
  }
  function planYearIssue() {
    const plan = planPeriods();
    if (!plan) return '';
    setFieldIssue($('#nYear'), plan.issue);
    return plan.issue;
  }

  function newCompanyDialog() {
    modal('Новая компания', 'Заполните реквизиты — отчётность можно ввести вручную или импортировать из XML ФНС.',
      '<div class="form-row"><label>Наименование</label><input id="nName" placeholder="Например, Северный завод"></div>' +
      '<div class="form-2"><div class="form-row"><label>ИНН</label><input id="nInn" placeholder="10 или 12 цифр · можно не заполнять" inputmode="numeric"></div>' +
      '<div class="form-row"><label>Форма</label><select id="nForm"><option>ООО</option><option>АО</option><option>ПАО</option><option>ИП</option></select></div></div>' +
      '<div class="form-2"><div class="form-row"><label>Отрасль</label><select id="nIndustry">' + E.INDUSTRIES.map(i => '<option value="' + i.id + '">' + h(i.name) + '</option>').join('') + '</select></div>' +
      '<div class="form-row"><label>Регион</label><input id="nRegion" placeholder="Москва"></div></div>' +
      '<div class="form-2"><div class="form-row"><label>Первый год</label><input id="nYear" type="number" value="2023" min="1990" max="2030"></div>' +
      '<div class="form-row"><label>Количество периодов</label><input id="nCount" type="number" value="3" min="1" max="8"></div></div>' +
      '<div class="form-row"><label>Стартовые данные</label><select id="nTemplate"><option value="empty">Пустые формы</option><option value="demo">Типовой пример по отрасли</option><option value="copy">Копия текущей компании</option></select></div>',
      '<button class="btn ghost" data-act="close">Отмена</button><button class="btn primary" data-act="create-co">' + L.icon('plus', 14) + 'Создать</button>');
  }

  function createCompany() {
    const name = ($('#nName').value || '').trim() || 'Новая компания';
    const innRaw = ($('#nInn').value || '').trim();
    const innMsg = innIssue(innRaw);
    if (innMsg) { setFieldIssue($('#nInn'), innMsg); $('#nInn').focus(); return; }
    // ИНН не выдумываем: пустое поле остаётся пустым, настоящий номер
    // подтянет импорт отчётности или его введут в карточке.
    const inn = innRaw;
    const industry = $('#nIndustry').value, region = $('#nRegion').value.trim(), form = $('#nForm').value;
    const plan = planPeriods(); if (!plan) return;
    if (plan.issue) { setFieldIssue($('#nYear'), plan.issue); $('#nYear').focus(); return; }
    const y0 = plan.y0, n = plan.n;   // периоды идут подряд, поэтому повтор года здесь невозможен
    const tpl = $('#nTemplate').value;
    snapshot('создание компании');
    let years = [];
    if (tpl === 'copy' && active()) years = clone(active().years).slice(0, n);
    else if (tpl === 'demo') {
      const donor = E.seedCompanies().find(c => c.industry === industry) || E.seedCompanies()[0];
      years = clone(donor.years).slice(0, n);
    }
    if (!years.length || years.length < n) {
      const base = years.length ? clone(years[years.length - 1]) : { data: {}, extra: {} };
      while (years.length < n) years.push({ year: 0, data: clone(base.data), extra: clone(base.extra) });
    }
    years = years.slice(0, n).map((y, i) => ({ year: y0 + i, data: y.data, extra: y.extra || {} }));
    const co = { id: uid(), name: name, inn: inn, industry: industry, region: region, form: form, tags: [], note: '', years: years, created: new Date().toISOString().slice(0, 10), starred: false };
    S.companies.unshift(co); S.activeId = co.id; S.yearIdx = n - 1; REV++;
    closeOverlays(); save(); setView('statements'); render();
    toast('Компания «' + name + '» создана', 'good', { label: 'Отменить', fn: undo });
  }

  function deleteCompanies(ids) {
    const removed = S.companies.filter(c => ids.includes(c.id));
    const names = removed.map(c => c.name);
    backupBefore('удаление компании');
    snapshot('удаление: ' + names.join(', '));
    if (removed.length) {
      S.trash.unshift({ at: new Date().toISOString(), companies: clone(removed) });
      S.trash = S.trash.slice(0, TRASH_MAX);
      journalAdd({ act: 'удаление', note: names.join(', ') + ' → корзина' });
    }
    S.companies = S.companies.filter(c => !ids.includes(c.id));
    S.ui.selected = S.ui.selected.filter(id => !ids.includes(id));
    if (!S.companies.find(c => c.id === S.activeId)) { S.activeId = S.companies[0] ? S.companies[0].id : null; S.yearIdx = S.companies[0] ? S.companies[0].years.length - 1 : 0; }
    REV++; closeOverlays(); save(); render();
    toast(names.length === 1 ? 'Удалена «' + names[0] + '»' : 'Удалено компаний: ' + names.length, 'bad', { label: 'Отменить', fn: undo });
  }

  /* ---------------------------------------------------------- файловые операции */
  function pickFile(accept, cb) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', function () {
      const f = inp.files[0]; if (!f) { inp.remove(); return; }
      const r = new FileReader();
      r.onload = () => { try { cb(r.result, f.name); } catch (e) { toast('Ошибка: ' + e.message, 'bad'); } inp.remove(); };
      r.onerror = () => { toast('Не удалось прочитать файл', 'bad'); inp.remove(); };
      r.readAsArrayBuffer(f); // байты: кодировку определяет L.decodeText / L.parseXmlBytes
    });
    inp.click();
  }
  /* ==================================== хранилище: IndexedDB поверх localStorage */
  // Копии и журнал перерастают 5 МБ localStorage: копии уходят в IndexedDB,
  // а в localStorage остаётся зеркало последних пяти — на случай, если IDB нет.
  const IDB_NAME = 'finspectr-store', IDB_VER = 1;
  let idbDb = null, idbOk = false;
  function idbOpen() {
    if (idbDb) return Promise.resolve(idbDb);
    return new Promise(function (res) {
      let rq = null;
      try { rq = indexedDB.open(IDB_NAME, IDB_VER); } catch (e) { return res(null); }
      rq.onupgradeneeded = function () {
        const db = rq.result;
        ['backups', 'journal'].forEach(function (s) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        });
      };
      rq.onsuccess = function () { idbDb = rq.result; idbOk = true; res(idbDb); };
      rq.onerror = function () { res(null); };
      rq.onblocked = function () { res(null); };
    });
  }
  function idbPut(store, val) {
    if (!val || !val.id) return;
    idbOpen().then(function (db) {
      if (!db) return;
      try { db.transaction(store, 'readwrite').objectStore(store).put(val); } catch (e) { /* квота или приватный режим */ }
    });
  }
  function idbDel(store, id) {
    if (!id) return;
    idbOpen().then(function (db) {
      if (!db) return;
      try { db.transaction(store, 'readwrite').objectStore(store).delete(id); } catch (e) { /* уже нет */ }
    });
  }
  function idbList(store) {
    return idbOpen().then(function (db) {
      if (!db) return [];
      return new Promise(function (res) {
        try {
          const rq = db.transaction(store).objectStore(store).getAll();
          rq.onsuccess = function () { res(rq.result || []); };
          rq.onerror = function () { res([]); };
        } catch (e) { res([]); }
      });
    });
  }

  /* --------------------------------------------------- журнал изменений */
  // Кто что менял: ручные правки ячеек, импорт, восстановления и удаления.
  // Хранится списком строк, поэтому дешевле снимков и переживает перезагрузку.
  const JOURNAL_KEY = 'finspectr.journal.v1';
  const JOURNAL_MAX = 500;
  let journal = [];
  let journalTimer = null;
  function journalRead() {
    try {
      const d = JSON.parse(localStorage.getItem(JOURNAL_KEY) || 'null');
      journal = Array.isArray(d && d.items) ? d.items.filter(x => x && x.at && x.act) : [];
    } catch (e) { journal = []; }
  }
  function journalSave() {
    clearTimeout(journalTimer);
    journalTimer = setTimeout(function () {
      const items = journal.slice(0, JOURNAL_MAX);
      try { localStorage.setItem(JOURNAL_KEY, JSON.stringify({ version: 1, items: items })); }
      catch (e) {
        journal = items.slice(0, 120);
        try { localStorage.setItem(JOURNAL_KEY, JSON.stringify({ version: 1, items: journal })); } catch (e2) { /* места нет */ }
      }
    }, 200);
  }
  function journalAdd(entry) {
    const c = active();
    journal.unshift({
      at: new Date().toISOString(),
      coId: entry.coId === undefined ? (c ? c.id : '') : entry.coId,
      co: entry.co === undefined ? (c ? c.name : '') : entry.co,
      act: entry.act,
      note: entry.note || ''
    });
    if (journal.length > JOURNAL_MAX + 100) journal.length = JOURNAL_MAX;
    journalSave();
  }
  function openJournal() {
    const list = journal.slice(0, 200);
    const body = list.length ? '<div style="max-height:52vh;overflow:auto">' + list.map(function (x) {
      return '<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)">' +
        '<span style="font:600 11px/1.4 var(--mono);color:var(--dim);white-space:nowrap">' + backupStamp(x.at) + '</span>' +
        '<span style="flex:1"><b>' + h(x.act) + '</b> · ' + h(x.co || '—') +
        (x.note ? '<div style="font-size:12px;color:var(--muted)">' + h(x.note) + '</div>' : '') + '</span></div>';
    }).join('') + '</div>' : '<div class="empty" style="padding:20px"><p>Журнал пуст: правки, импорт и восстановления появятся здесь.</p></div>';
    modal('Журнал изменений', 'Что и когда менялось в рабочем месте · последние ' + JOURNAL_MAX + ' записей', body,
      '<button class="btn ghost" data-act="close">Закрыть</button>' +
      (list.length ? '<button class="btn" data-act="journal-csv">Выгрузить CSV</button><button class="btn danger" data-act="journal-clear">Очистить</button>' : ''));
  }
  function journalCsv() {
    if (!journal.length) return toast('Журнал пуст', 'info');
    const lines = ['Дата;Компания;Действие;Детали'];
    journal.forEach(function (x) {
      const d = new Date(x.at);
      const at = backupStamp(x.at) + '.' + d.getFullYear();
      lines.push([at, x.co, x.act, x.note].map(function (v) {
        return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      }).join(';'));
    });
    L.download(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), 'finspectr-zhurnal.csv');
    toast('Журнал выгружен в CSV', 'good');
  }

  /* ------------------------------------------------------ резервные копии */
  const BACKUP_KEY = 'finspectr.backups.v1';
  const BACKUP_KEEP = 20;       // обычных копий в IDB
  const BACKUP_PIN_KEEP = 20;   // именованных контрольных точек
  const BACKUP_MIRROR = 5;      // сколько держим в localStorage
  let backupCache = [];
  function backupsLocalRead() {
    try {
      const d = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null');
      return d && Array.isArray(d.items) ? d.items.filter(b => b && typeof b.raw === 'string' && b.at) : [];
    } catch (e) { return []; }
  }
  function backupsRead() { return backupCache; }
  function backupsBudget() {
    const kb = Math.round(backupCache.reduce((s, b) => s + (b.raw ? b.raw.length : 0), 0) / 1024);
    return 'Копий: ' + backupCache.length + ' · ' + (kb ? kb + ' КБ' : 'пусто');
  }
  function updateStoreBudget() {
    const el = $('#hpStore'); if (!el) return;
    if (!navigator.storage || !navigator.storage.estimate) return;
    navigator.storage.estimate().then(function (q) {
      if (!q || !q.quota) return;
      const pct = Math.round((q.usage || 0) / q.quota * 100);
      el.textContent = backupsBudget() + ' · занято ' + pct + '% хранилища браузера';
    }).catch(function () { /* старый браузер */ });
  }
  function backupsLoad() {
    backupCache = backupsLocalRead();
    idbList('backups').then(function (list) {
      if (!list.length) return;
      const seen = {};
      backupCache.forEach(function (b) { seen[b.at] = 1; });
      list.forEach(function (b) { if (b && b.at && !seen[b.at]) backupCache.push(b); });
      backupCache.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      if (!$('#histPop').hidden) histRender();
    });
  }
  function backupStamp(at) {
    const d = new Date(at), p = function (n) { return ('0' + n).slice(-2); };
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function backupTrim() {
    const pinned = [], plain = [];
    backupCache.forEach(b => (b.pinned ? pinned : plain).push(b));
    const removed = pinned.slice(BACKUP_PIN_KEEP).concat(plain.slice(BACKUP_KEEP));
    backupCache = pinned.slice(0, BACKUP_PIN_KEEP).concat(plain.slice(0, BACKUP_KEEP))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return removed;
  }
  function backupsMirror() {
    try {
      localStorage.setItem(BACKUP_KEY, JSON.stringify({ version: 1, items: backupCache.slice(0, BACKUP_MIRROR) }));
      return true;
    } catch (e) { return false; }
  }
  // Снимок рабочего места перед необратимой операцией: свежая копия первой.
  function backupBefore(label, opts) {
    const o = opts || {};
    const at = new Date().toISOString();
    const entry = {
      id: 'b' + at.replace(/\D/g, '') + Math.random().toString(36).slice(2, 6),
      at: at, label: label, name: o.name || '', pinned: !!o.pinned,
      raw: JSON.stringify({
        companies: S.companies, params: S.params, activeId: S.activeId,
        savedViews: S.ui.savedViews, yearIdx: S.yearIdx
      })
    };
    backupCache.unshift(entry);
    const removed = backupTrim();
    const ok = backupsMirror();
    idbPut('backups', entry);
    removed.forEach(b => idbDel('backups', b.id || b.at));
    if (!ok && !idbOk) toast('Резервная копия не поместилась: в хранилище браузера нет места', 'bad');
    return ok || idbOk;
  }
  function backupEntry(at) { return backupCache.find(b => b.at === at) || null; }
  function yearDiff(a, b) {
    const A = {}, B = {};
    ((a && a.years) || []).forEach(y => { A[y.year] = JSON.stringify(y.data) + JSON.stringify(y.extra || {}); });
    ((b && b.years) || []).forEach(y => { B[y.year] = JSON.stringify(y.data) + JSON.stringify(y.extra || {}); });
    const out = [];
    Object.keys(B).forEach(function (y) { if (A[y] !== B[y]) out.push(+y); });
    Object.keys(A).forEach(function (y) { if (!(y in B)) out.push(+y); });
    return out.sort();
  }
  // Что изменится, если восстановить копию: сравнение с текущим портфелем.
  function backupPlan(at) {
    const b = backupEntry(at);
    if (!b) return null;
    let d = null;
    try { d = JSON.parse(b.raw); } catch (e) { return null; }
    const cos = d ? E.sanitizeCompanies(d.companies) : [];
    if (!cos.length) return null;
    const cur = {}, old = {};
    S.companies.forEach(c => { cur[c.id] = c; });
    cos.forEach(c => { old[c.id] = c; });
    return {
      b: b, data: d, companies: cos,
      added: cos.filter(c => !cur[c.id]).map(c => ({ id: c.id, name: c.name })),
      removed: S.companies.filter(c => !old[c.id]).map(c => ({ id: c.id, name: c.name })),
      changed: cos.filter(c => cur[c.id] && JSON.stringify(cur[c.id]) !== JSON.stringify(c))
        .map(c => ({ id: c.id, name: c.name, years: yearDiff(cur[c.id], c) }))
    };
  }
  function openBackup(at) {
    const pl = backupPlan(at);
    if (!pl) { toast('Копия не читается или в ней нет компаний с периодами', 'bad'); return; }
    const line = function (label, value) {
      return '<div style="display:flex;gap:10px;padding:5px 0;border-bottom:1px solid var(--line)">' +
        '<span style="color:var(--muted);min-width:150px">' + label + '</span><span>' + value + '</span></div>';
    };
    const coRow = function (name, sub, btn) {
      return '<div style="display:flex;gap:8px;align-items:center;padding:5px 0">' +
        '<span style="flex:1">' + name + '<span style="color:var(--muted);font-size:11.5px"> ' + sub + '</span></span>' + (btn || '') + '</div>';
    };
    const body = '<div class="hint-box" style="margin-bottom:10px">' +
        (pl.b.name ? '<b>' + h(pl.b.name) + '</b> · ' : '') + h(pl.b.label) + '</div>' +
      line('Компаний в копии', pl.companies.length) +
      line('Вернутся', pl.added.length ? h(pl.added.slice(0, 5).map(c => c.name).join(', ')) + (pl.added.length > 5 ? ' и ещё ' + (pl.added.length - 5) : '') : 'нет') +
      line('Пропадут из портфеля', pl.removed.length ? h(pl.removed.slice(0, 5).map(c => c.name).join(', ')) + (pl.removed.length > 5 ? ' и ещё ' + (pl.removed.length - 5) : '') : 'нет') +
      line('Изменятся', pl.changed.length ? String(pl.changed.length) + ' ' + plural(pl.changed.length, ['компания', 'компании', 'компаний']) : 'нет') +
      (pl.changed.length ? '<div style="margin-top:10px"><div class="hp-sec" style="padding-left:0">По компаниям</div>' +
        pl.changed.slice(0, 8).map(c => coRow(h(c.name), c.years.length ? 'годы ' + c.years.join(', ') : 'карточка',
          '<button class="btn sm" data-act="restore-backup-co" data-at="' + h(pl.b.at) + '" data-id="' + h(c.id) + '">Вернуть эту</button>')).join('') +
        (pl.changed.length > 8 ? '<div style="font-size:12px;color:var(--muted)">и ещё ' + (pl.changed.length - 8) + '</div>' : '') + '</div>' : '');
    modal('Резервная копия · ' + backupStamp(pl.b.at), 'Сравнение с текущим рабочим местом', body,
      '<button class="btn ghost" data-act="close">Отмена</button>' +
      '<button class="btn primary" data-act="restore-backup-all" data-at="' + h(pl.b.at) + '">Восстановить всё</button>');
  }
  function restoreBackup(at) {
    const pl = backupPlan(at);
    if (!pl) { toast('Копия не читается или в ней нет компаний с периодами', 'bad'); return; }
    snapshot('восстановление копии («' + pl.b.label + '»)');
    S.companies = pl.companies;
    S.params = sanitizeParams(pl.data.params);
    if (Array.isArray(pl.data.savedViews)) {
      S.ui.savedViews = pl.data.savedViews.filter(v => v && typeof v.id === 'string' && typeof v.name === 'string' && v.ui && typeof v.ui === 'object');
    }
    const keep = pl.companies.find(c => c.id === pl.data.activeId) || pl.companies[0];
    S.activeId = keep.id;
    S.yearIdx = Math.min(Math.max(0, parseInt(pl.data.yearIdx, 10) || 0), keep.years.length - 1);
    journalAdd({ act: 'восстановление', note: 'всё рабочее место из копии ' + backupStamp(pl.b.at) + ' («' + pl.b.label + '»)' });
    REV++; histClose(false); closeOverlays(); save(); render();
    toast('Восстановлено состояние на ' + backupStamp(pl.b.at) + ' · компаний: ' + pl.companies.length, 'good', { label: 'Отменить', fn: undo });
  }
  function restoreBackupCompany(at, id) {
    const pl = backupPlan(at);
    if (!pl) return;
    const src = pl.companies.find(c => c.id === id);
    if (!src) return toast('В копии нет такой компании', 'bad');
    snapshot('восстановление «' + src.name + '» из копии');
    const i = S.companies.findIndex(c => c.id === id);
    if (i >= 0) S.companies[i] = src; else S.companies.unshift(src);
    S.activeId = src.id; S.yearIdx = src.years.length - 1;
    journalAdd({ coId: src.id, co: src.name, act: 'восстановление', note: 'компания из копии ' + backupStamp(pl.b.at) });
    REV++; closeOverlays(); save(); render();
    toast('«' + src.name + '» восстановлена из копии', 'good', { label: 'Отменить', fn: undo });
  }
  function checkpointDialog() {
    modal('Контрольная точка', 'Снимок всего рабочего места с названием: его видно в истории, он не вытесняется обычными копиями.',
      '<div class="form-row"><label>Название точки</label><input id="cpName" placeholder="Например, отчётность за 2025 сдана"></div>',
      '<button class="btn ghost" data-act="close">Отмена</button><button class="btn primary" data-act="checkpoint-ok">Сохранить точку</button>');
  }
  function checkpointSave() {
    const box = $('#cpName');
    const name = ((box && box.value) || '').trim().slice(0, 60) || 'Контрольная точка';
    if (!backupBefore('контрольная точка', { name: name, pinned: true })) { closeOverlays(); return; }
    closeOverlays();
    journalAdd({ act: 'копия', note: 'контрольная точка «' + name + '»' });
    toast('Точка «' + name + '» сохранена', 'good');
  }

  /* --------------------------------------------------- корзина компаний */
  const TRASH_DAYS = 30, TRASH_MAX = 40;
  function trashPurge() {
    const list = Array.isArray(S.trash) ? S.trash : [];
    const keep = list.filter(t => t && t.at && Array.isArray(t.companies) && t.companies.length &&
      (Date.now() - Date.parse(t.at)) < TRASH_DAYS * 864e5);
    if (keep.length !== list.length) S.trash = keep;
  }
  function trashCount() {
    return (S.trash || []).reduce((n, t) => n + ((t.companies || []).length), 0);
  }
  function openTrash() {
    const items = S.trash || [];
    const body = items.length ? items.map(function (t) {
      return '<div class="hint-box" style="margin:0 0 8px">' + (t.companies || []).map(function (c, j) {
        return '<div style="display:flex;gap:8px;align-items:center;padding:4px 0">' +
          '<span style="flex:1">' + h(c.name) + ' <span style="color:var(--muted);font-size:11.5px">' +
            h(c.inn || 'без ИНН') + ' · лет: ' + ((c.years || []).length) + '</span></span>' +
          '<button class="btn sm" data-act="trash-restore" data-i="' + items.indexOf(t) + '" data-j="' + j + '">Вернуть</button>' +
          '<button class="btn sm ghost" data-act="trash-drop" data-i="' + items.indexOf(t) + '" data-j="' + j + '">Удалить</button></div>';
      }).join('') + '<div style="font-size:11px;color:var(--dim)">удалено ' + backupStamp(t.at) + '</div></div>';
    }).join('') : '<div class="empty" style="padding:20px"><p>Корзина пуста.</p></div>';
    modal('Корзина компаний', 'Удалённые компании хранятся ' + TRASH_DAYS + ' дней и возвращаются с данными.', body,
      '<button class="btn ghost" data-act="close">Закрыть</button>' +
      (items.length ? '<button class="btn danger" data-act="trash-clear">Очистить корзину</button>' : ''));
  }
  function trashRestore(i, j) {
    const t = (S.trash || [])[i];
    if (!t || !t.companies[j]) return;
    const clean = E.sanitizeCompanies([t.companies[j]]);
    if (!clean.length) return toast('У этой компании нет периодов отчётности', 'bad');
    const c = clean[0];
    t.companies.splice(j, 1);
    if (!t.companies.length) S.trash.splice(i, 1);
    if (S.companies.some(x => x.id === c.id)) c.id = uid();
    snapshot('восстановление из корзины');
    S.companies.unshift(c); S.activeId = c.id; S.yearIdx = c.years.length - 1;
    journalAdd({ coId: c.id, co: c.name, act: 'восстановление', note: 'из корзины' });
    REV++; save(); render(); openTrash();
    toast('«' + c.name + '» возвращена в портфель', 'good', { label: 'Отменить', fn: undo });
  }
  function trashDrop(i, j) {
    const t = (S.trash || [])[i];
    if (!t || !t.companies[j]) return;
    const name = t.companies[j].name;
    t.companies.splice(j, 1);
    if (!t.companies.length) S.trash.splice(i, 1);
    save(); render(); openTrash();
    toast('«' + name + '» удалена навсегда', 'bad');
  }

  /* ------------------------------------------------ импорт: подготовка */
  const IMPORT_MAP_KEY = 'finspectr.import-map.v1';
  const IMPORT_LOG_KEY = 'finspectr.imports.v1';
  let importMap = { codes: {} };
  let importLog = [];
  let batchItems = null;
  const SCALES = [
    { v: 1, t: 'как в файле (руб.)' },
    { v: 1000, t: 'тыс. руб. (×1000)' },
    { v: 1000000, t: 'млн руб. (×1 000 000)' }
  ];
  function mapRead() {
    try {
      const d = JSON.parse(localStorage.getItem(IMPORT_MAP_KEY) || 'null');
      if (d && d.codes && typeof d.codes === 'object') importMap = { codes: d.codes };
    } catch (e) { importMap = { codes: {} }; }
  }
  function mapWrite() {
    try { localStorage.setItem(IMPORT_MAP_KEY, JSON.stringify({ version: 1, codes: importMap.codes })); } catch (e) { /* места нет */ }
  }
  function logRead() {
    try {
      const d = JSON.parse(localStorage.getItem(IMPORT_LOG_KEY) || 'null');
      importLog = Array.isArray(d && d.items) ? d.items.filter(x => x && x.coId && x.at) : [];
    } catch (e) { importLog = []; }
  }
  function logWrite() {
    try { localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify({ version: 1, items: importLog.slice(0, 30) })); } catch (e) { /* места нет */ }
  }
  // Хэш содержимого файла: не криптография, а «этот же файл или другой».
  function hashOf(src) {
    const text = typeof src === 'string' ? src : L.decodeText(src);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'f' + h.toString(16) + '-' + text.length.toString(16);
  }
  function scaleHint(text) {
    const s = String(text || '');
    if (/млн\.?\s*(руб|₽)|million/i.test(s)) return 1000000;
    if (/тыс\.?\s*(руб|₽)|thousand/i.test(s)) return 1000;
    return 1;
  }
  function bookText(book) {
    const parts = [];
    (book || []).forEach(function (s) { (s.rows || []).forEach(function (r) { parts.push((r || []).join(' ')); }); });
    return parts.join(' ').slice(0, 40000);
  }
  function applyCodeMap(rows) {
    const m = importMap.codes;
    if (!Object.keys(m).length) return rows;
    return rows.map(function (r) {
      const src = String((r && r[0]) == null ? '' : r[0]).trim();
      const dst = m[src];
      return dst ? [dst].concat(r.slice(1)) : r;
    });
  }
  const IMPORT_TARGETS = Object.keys(E.LINE_BY_CODE).filter(k => E.LINE_BY_CODE[k].input).sort();
  // Карточка без ИНН с тем же названием: единственная — иначе выбор неоднозначен.
  function blankByName(name) {
    const title = cleanCompanyName(name || '').toLowerCase();
    if (!title) return null;
    const list = S.companies.filter(c => !c.inn && isEmptyCompany(c) && cleanCompanyName(c.name).toLowerCase() === title);
    return list.length === 1 ? list[0] : null;
  }
  function sameName(a, b) {
    const x = cleanCompanyName(a || '').toLowerCase();
    return !!x && x === cleanCompanyName(b || '').toLowerCase();
  }
  function newCompanyFor(meta) {
    const m = meta || {};
    return {
      id: uid(), name: cleanCompanyName(m.name || '') || (m.inn ? 'Компания ' + m.inn : 'Компания из отчёта'),
      inn: m.inn || '', industry: 'manufact', region: m.region || '', form: m.form || formOfName(m.name || ''),
      kpp: m.kpp || '', ogrn: m.ogrn || '', okpo: m.okpo || '', okved: m.okved || '', address: m.address || '',
      tags: [], note: '', years: [], created: new Date().toISOString().slice(0, 10), starred: false
    };
  }
  // Реквизиты, которые переносятся из выгрузки ФНС. Пустое поле карточки
  // заполняется, введённое вручную не перезаписывается.
  const REQ_FIELDS = [['inn', 'ИНН'], ['kpp', 'КПП'], ['ogrn', 'ОГРН'], ['okpo', 'ОКПО'], ['okved', 'ОКВЭД'], ['address', 'Адрес'], ['region', 'Регион']];
  function missingRequisites(c, meta) {
    const m = meta || {};
    return REQ_FIELDS.filter(f => m[f[0]] && !c[f[0]]).map(f => ({ key: f[0], label: f[1], value: m[f[0]] }));
  }
  function fillRequisites(c, meta) {
    const add = missingRequisites(c, meta);
    add.forEach(r => { c[r.key] = r.value; });
    return add;
  }
  // Выбранная компания важнее ИНН: пустая карточка или карточка с тем же
  // названием принимает файл, совпадение ИНН — та же организация.
  function reportFits(act, meta) {
    if (act.inn) return !!meta.inn && act.inn === meta.inn;
    return isEmptyCompany(act) || (!meta.inn && sameName(act.name, meta.name));
  }
  // Компания для файла: по ИНН, затем единственная пустая карточка с тем же именем.
  function resolveTarget(meta) {
    const m = meta || {};
    const byInn = m.inn ? S.companies.find(c => c.inn === m.inn) : null;
    if (byInn) return { company: byInn, isNew: false, kind: 'inn' };
    const blank = blankByName(m.name);
    if (blank) return { company: blank, isNew: false, kind: 'blank' };
    return { company: newCompanyFor(m), isNew: true, kind: 'new' };
  }
  function reportTarget(cand) {
    const meta = cand.meta || {};
    const act = active();
    if (act && reportFits(act, meta)) return { company: act, isNew: false, kind: 'active' };
    return resolveTarget(meta);
  }
  // Выбор в окне и запись берут карточку одной функцией: показанное и запишется.
  function choiceCompany(v, meta) {
    if (v === 'active') return active();
    if (v === 'inn') return meta.inn ? S.companies.find(c => c.inn === meta.inn) || null : null;
    if (v === 'blank') return blankByName(meta.name);
    return null;
  }
  function targetOptions(p) {
    const meta = p.meta || {};
    const act = active();
    const out = [];
    if (act) out.push({ v: 'active', t: 'Выбранная: ' + act.name + (act.inn ? ' · ИНН ' + act.inn : ' · без ИНН') });
    const inn = choiceCompany('inn', meta);
    if (inn && (!act || inn.id !== act.id)) out.push({ v: 'inn', t: 'Найти по ИНН ' + meta.inn + ': ' + inn.name });
    const blank = choiceCompany('blank', meta);
    if (blank && (!act || blank.id !== act.id) && (!inn || inn.id !== blank.id)) out.push({ v: 'blank', t: 'Пустая карточка: ' + blank.name });
    out.push({ v: 'new', t: 'Новая компания' + (meta.inn ? ' · ИНН ' + meta.inn : (meta.name ? ': ' + cleanCompanyName(meta.name) : '')) });
    return out;
  }
  function pickTarget(p, v) {
    const c = choiceCompany(v, p.meta || {});
    if (c) { p.company = c; p.isNew = false; p.targetKind = v; return; }
    p.company = newCompanyFor(p.meta || {});
    p.isNew = true;
    p.targetKind = 'new';
  }
  // Таблицы значений — в выбранную компанию; в пакете без метаданных — своя карточка.
  function candidateTarget(cand, inBatch) {
    if (!inBatch && active()) return { company: active(), isNew: false };
    const base = String(cand.name || 'импорт').replace(/\.[^.]+$/, '');
    return { company: newCompanyFor({ name: 'Компания «' + base + '»' }), isNew: true };
  }
  function importLogAdd(c, p, plan) {
    const values = {};
    plan.cells.forEach(function (x) { values[x.year + '|' + x.key + '|' + x.field] = x.val; });
    importLog = importLog.filter(x => !(x.coId === c.id && x.hash && x.hash === p.hash));
    importLog.unshift({
      coId: c.id, co: c.name, hash: p.hash || '', name: p.name || '',
      at: new Date().toISOString(), values: values, count: plan.cells.length
    });
    if (importLog.length > 30) importLog = importLog.slice(0, 30);
    logWrite();
  }
  function importMemoryNote(c, p) {
    const prev = importLog.filter(x => x.coId === c.id).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    if (!prev) return '';
    if (p.hash && prev.hash === p.hash) return 'Этот файл уже загружали ' + backupStamp(prev.at) + ' — значения не изменились.';
    return 'Прошлая загрузка: ' + backupStamp(prev.at) + (prev.name ? ' (' + h(prev.name) + ')' : '') + '.';
  }

  /* ------------------------------------------------ импорт: план и окно */
  // План не запоминается: он пересчитывается по тем же строкам и живой компании
  // и в предпросмотре, и при записи, поэтому показанное и записанное не расходятся.
  const yearsText = list => list.join(', ');
  // Компания из портфеля: при записи берём ту же карточку по id, а не копию.
  function liveCompany(p) {
    return p.isNew ? p.company : (S.companies.find(x => x.id === p.company.id) || p.company);
  }
  function planFor(p) {
    return E.planStatement(liveCompany(p), p.head, p.rows, { scale: p.scale, years: p.years });
  }
  function importBody(p, plan) {
    const c = liveCompany(p);
    const changedYears = [];
    plan.changed.forEach(function (cell) { if (changedYears.indexOf(cell.year) < 0) changedYears.push(cell.year); });
    const shown = y => plan.cells.some(c => c.year === y);
    const addedYears = plan.years.filter(y => !y.exists && shown(y.year)).map(y => y.year);
    const overYears = plan.years.filter(y => y.exists && shown(y.year) && changedYears.indexOf(y.year) >= 0).map(y => y.year);
    const sameYears = plan.years.filter(y => y.exists && shown(y.year) && changedYears.indexOf(y.year) < 0).map(y => y.year);
    const row = function (label, value) {
      return '<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)">' +
        '<span style="color:var(--muted);min-width:150px">' + label + '</span><span>' + value + '</span></div>';
    };
    const scaleSel = '<div class="form-row" style="margin:12px 0 0"><label>Единицы в файле</label>' +
      '<select id="impScale" data-act="import-scale">' + SCALES.map(s =>
        '<option value="' + s.v + '"' + (s.v === p.scale ? ' selected' : '') + '>' + s.t + '</option>').join('') + '</select></div>';
    const yearPick = plan.years.length > 1 ? '<div class="form-row" style="margin-top:8px"><label>Годы</label>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' + plan.years.map(function (y) {
        const on = !p.years || p.years.indexOf(y.year) >= 0;
        return '<label style="display:flex;gap:5px;align-items:center;font:500 12px/1 var(--mono)">' +
          '<input type="checkbox" data-act="import-year" data-year="' + y.year + '"' + (on ? ' checked' : '') + '>' + y.year + '</label>';
      }).join('') + '</div></div>' : '';
    const overwrite = plan.overwritten ? '<details style="margin-top:10px"><summary style="cursor:pointer;color:var(--amber)">' +
      'Перезапись: ' + plan.overwritten + ' ' + plural(plan.overwritten, ['ячейка', 'ячейки', 'ячеек']) + ' — что изменится</summary>' +
      '<div style="max-height:170px;overflow:auto;margin-top:6px;font:500 11.5px/1.6 var(--mono)">' +
      plan.changed.filter(x => x.before !== undefined && x.before !== null).slice(0, 60).map(x =>
        x.key + ' · ' + x.year + ': ' + fmt(x.before, 2) + ' → ' + fmt(x.val, 2)).join('<br>') +
      (plan.overwritten > 60 ? '<br>… и ещё ' + (plan.overwritten - 60) : '') + '</div></details>' : '';
    const unknown = plan.unknown.length ? '<div class="hint-box" style="margin-top:10px;border-color:color-mix(in srgb, var(--amber) 45%, transparent)">' +
      '<b style="color:var(--amber)">Незнакомые коды: ' + plan.unknown.length + '.</b> Можно указать строку — соответствие запомнится для следующих файлов.' +
      plan.unknown.slice(0, 8).map(function (code) {
        return '<div style="display:flex;gap:8px;align-items:center;margin-top:6px">' +
          '<span style="font:600 12px/1 var(--mono);min-width:64px">' + h(code) + '</span>' +
          '<select data-act="import-map" data-code="' + h(code) + '" style="flex:1">' +
          '<option value="">— пропустить —</option>' +
          IMPORT_TARGETS.map(t => '<option value="' + t + '">' + t + ' · ' + h((E.LINE_BY_CODE[t] && E.LINE_BY_CODE[t].name) || '') + '</option>').join('') +
          '</select></div>';
      }).join('') +
      (plan.unknown.length > 8 ? '<div style="margin-top:6px;font-size:12px">и ещё ' + (plan.unknown.length - 8) + ' — они пропускаются</div>' : '') +
      '<div style="margin-top:8px"><button class="btn sm ghost" data-act="import-map-reset">Сбросить запомненные соответствия (' + Object.keys(importMap.codes).length + ')</button></div></div>' : '';
    const mem = importMemoryNote(c, p);
    const meta = p.meta || {};
    const fileReqs = p.kind === 'report' ? REQ_FIELDS.filter(f => f[0] !== 'inn' && meta[f[0]]) : [];
    const addReqs = fileReqs.filter(f => !c[f[0]]);
    const reqRow = fileReqs.length ? row('Реквизиты в файле',
      fileReqs.map(f => h(f[1] + ': ' + meta[f[0]])).join('<br>') +
      '<div style="font-size:11.5px;color:var(--muted);margin-top:4px">' +
      (p.isNew ? 'Запишутся в новую карточку: ' + h(fileReqs.map(f => f[1]).join(', '))
        : addReqs.length ? 'Добавятся в карточку: ' + h(addReqs.map(f => f[1]).join(', ')) : 'в карточке уже заполнены') +
      '</div>') : '';
    const targetPick = p.kind === 'report' ? '<div class="form-row" style="margin-top:10px"><label>Куда загрузить</label>' +
      '<select data-act="import-target" style="flex:1">' + targetOptions(p).map(o =>
        '<option value="' + o.v + '"' + (o.v === p.targetKind ? ' selected' : '') + '>' + h(o.t) + '</option>').join('') + '</select></div>' : '';
    const innWarn = p.kind === 'report' && p.targetKind === 'active' && meta.inn && c.inn && meta.inn !== c.inn
      ? '<div class="hint-box" style="margin-top:10px;border-color:color-mix(in srgb, var(--red) 45%, transparent)">' +
        'В файле ИНН ' + h(meta.inn) + ', у компании — ' + h(c.inn) + '. Если это разные организации, выберите «Новая компания» или «Найти по ИНН».</div>'
      : '';
    return '<div class="hint-box" style="margin-bottom:10px"><b>' +
        (p.isNew ? 'Новая компания' : h(c.name)) + '</b>' +
        (c.inn || p.inn ? ' · ИНН ' + h(c.inn || p.inn) : ' · ИНН не задан') +
        (p.isNew ? '' : ' · ' + c.years.length + ' ' + plural(c.years.length, ['период', 'периода', 'периодов'])) +
        (p.name ? '<div style="font-size:11.5px;color:var(--muted);margin-top:4px">' + h(p.name) + (p.sheet ? ' · лист «' + h(p.sheet) + '»' : '') + '</div>' : '') +
      '</div>' +
      row('Распознано', plan.cells.length + ' ' + plural(plan.cells.length, ['значение', 'значения', 'значений']) +
        ' в ' + plan.rowsRecognized + ' ' + plural(plan.rowsRecognized, ['строке', 'строках', 'строках']) +
        ' из ' + plan.rowsRead) +
      row('Незнакомые коды', plan.unknown.length
        ? h(plan.unknown.slice(0, 8).join(', ')) + (plan.unknown.length > 8 ? ' и ещё ' + (plan.unknown.length - 8) : '')
        : 'нет') +
      row('Пустые ячейки', plan.emptyCells ? 'пропущено ' + plan.emptyCells : 'нет') +
      row('Годы добавятся', addedYears.length ? yearsText(addedYears) : 'нет') +
      row('Годы перезапишутся', overYears.length ? yearsText(overYears) : 'нет') +
      (sameYears.length ? row('Без изменений', yearsText(sameYears)) : '') +
      row('Ячейки', 'изменится ' + plan.changed.length + ' · новых ' + plan.added +
        ' · перезаписано ' + plan.overwritten + ' · без изменений ' + plan.same) +
      reqRow + targetPick + innWarn +
      (p.kind === 'report' && p.isNew && active()
        ? '<div class="hint-box" style="margin-top:10px">Файл ляжет в новую компанию' +
          (meta.inn ? ' · ИНН ' + h(meta.inn) : '') + '. ' +
          '<button class="btn sm" data-act="import-use-active" style="margin-left:6px">Загрузить в выбранную «' +
          h(active().name) + '»</button></div>'
        : '') +
      (mem ? '<div class="hint-box" style="margin-top:10px;font-size:12px">' + mem + '</div>' : '') +
      scaleSel + yearPick + overwrite + unknown;
  }
  function importFoot(p, plan) {
    return '<button class="btn ghost" data-act="close">Отмена</button>' +
      '<button class="btn primary" data-act="apply-import">' + L.icon('check', 14) + 'Импортировать ' +
      plan.cells.length + ' ' + plural(plan.cells.length, ['значение', 'значения', 'значений']) + '</button>';
  }
  function paintImportModal() {
    const p = pendingImport;
    if (!p) return;
    let plan;
    try { plan = planFor(p); }
    catch (e) { toast('Импорт: ' + e.message, 'bad'); return; }
    $('#modalTitle').textContent = p.title || 'Импорт отчётности';
    $('#modalSub').textContent = p.sub || '';
    $('#modalBody').innerHTML = importBody(p, plan);
    $('#modalFoot').innerHTML = importFoot(p, plan);
  }
  // Одна компания и один план для окна: запись берёт ровно то, что показано.
  function pendingFor(cand, inBatch) {
    const target = cand.kind === 'report' ? reportTarget(cand) : candidateTarget(cand, inBatch);
    return {
      head: cand.head, rows: applyCodeMap(cand.rows), rawRows: cand.rows,
      company: target.company, isNew: target.isNew,
      kind: cand.kind || 'values', tag: cand.tag || 'импорт',
      inn: (cand.meta && cand.meta.inn) || '',
      scale: cand.scale || 1, years: null,
      name: cand.name || '', sheet: cand.sheet || '', hash: cand.hash || '',
      meta: cand.meta || {}, targetKind: target.kind || (target.isNew ? 'new' : 'active'),
      title: cand.title || 'Импорт отчётности', sub: cand.sub || ''
    };
  }
  function beginPreview(cand) {
    if (!cand) return;
    const p = pendingFor(cand, false);
    let plan;
    try { plan = planFor(p); } catch (e) { toast('Импорт: ' + e.message, 'bad'); return; }
    pendingImport = p;
    modal(p.title, p.sub, importBody(p, plan), importFoot(p, plan));
  }
  // Одна запись для окна и пакета: карточка, значения и журнал в одном месте.
  function commitPlan(c, p, plan) {
    if (p.isNew) S.companies.unshift(c);
    E.applyStatementPlan(c, plan);
    fillRequisites(c, p.meta || {});
    S.activeId = c.id;
    S.yearIdx = c.years.length - 1;
    importLogAdd(c, p, plan);
    journalAdd({
      coId: c.id, co: c.name, act: 'импорт',
      note: (p.name ? p.name + ': ' : '') + plan.cells.length + ' значений, изменено ' + plan.changed.length +
        (plan.overwritten ? ', перезаписано ' + plan.overwritten : '')
    });
  }
  function applyPendingImport() {
    const p = pendingImport;
    pendingImport = null;
    if (!p) { closeOverlays(); return; }
    closeOverlays();
    const c = liveCompany(p);
    if (!p.isNew && S.companies.indexOf(c) < 0) { toast('Компания из импорта больше не в портфеле — повторите импорт', 'bad'); return; }
    let plan;
    try { plan = planFor(p); } catch (e) { toast('Импорт: ' + e.message, 'bad'); return; }
    if (!plan.cells.length) { toast('Импортировать нечего: значения не распознаны', 'bad'); return; }
    backupBefore(p.tag);
    snapshot(p.tag);
    commitPlan(c, p, plan);
    REV++; save(); render();
    const years = plan.years.map(y => y.year);
    const span = years.length > 1 ? years[0] + '–' + years[years.length - 1] : String(years[0]);
    const extra = plan.overwritten ? ' · перезаписано ' + plan.overwritten : '';
    toast(p.kind === 'report'
      ? (p.isNew ? 'Создана «' : 'Обновлена «') + c.name + '»: ' + plan.cells.length + ' значений за ' + span + extra
      : 'Из файла импортировано значений: ' + plan.cells.length + extra,
      'good', { label: 'Отменить', fn: undo });
  }

  /* ------------------------------------------- импорт: годы из заголовка */
  function yearFromName(name) {
    const m = String(name || '').match(/(19|20)\d{2}/g);
    return m ? +m[m.length - 1] : 0;
  }
  let yearSetupCand = null;
  function openYearSetup(cand) {
    const guess = yearFromName(cand.name);
    const body = '<p style="margin-bottom:10px">В заголовке не нашлось годов. Укажите, какой столбец какому году соответствует: пустое поле — столбец не берём.</p>' +
      cand.head.map(function (v, i) {
        return '<div style="display:flex;gap:10px;align-items:center;padding:5px 0">' +
          '<span style="flex:1;font:500 12px/1.4 var(--mono)">' + h(String(v || ('колонка ' + (i + 1)))) + '</span>' +
          '<input type="number" min="1990" max="2100" step="1" data-col="' + i + '" value="' +
          (i === 0 ? '' : (yearFromName(v) || (guess && i === cand.head.length - 1 ? guess : ''))) + '" style="width:96px"></div>';
      }).join('');
    modal('Настроить годы', 'Файл разобран, но годы в заголовке не распознаны.',
      body, '<button class="btn ghost" data-act="close">Отмена</button><button class="btn primary" data-act="import-years-ok">Продолжить</button>');
    yearSetupCand = cand;
  }
  function importYearsOk() {
    const cand = yearSetupCand;
    yearSetupCand = null;
    if (!cand) { closeOverlays(); return; }
    const head = cand.head.slice();
    $$('#modalBody input[data-col]').forEach(function (inp) {
      const i = parseInt(inp.dataset.col, 10);
      const y = parseInt(inp.value, 10);
      head[i] = (isFinite(y) && y > 1900 && y < 2100) ? String(y) : '';
    });
    if (!E.yearColumns(head).length) { toast('Укажите хотя бы один год', 'bad'); return; }
    cand.head = head;
    closeOverlays();
    beginPreview(cand);
  }

  /* --------------------------------------------- импорт: файлы и пакет */
  function readFile(file, cb) {
    const r = new FileReader();
    r.onload = function () { cb(r.result, file.name); };
    r.onerror = function () { toast('Не удалось прочитать «' + file.name + '»', 'bad'); };
    r.readAsArrayBuffer(file);
  }
  function pickFiles(accept, cb) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.multiple = true; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', function () {
      const files = Array.prototype.slice.call(inp.files || []);
      inp.remove();
      if (files.length) cb(files);
    });
    inp.click();
  }
  // Универсальный разбор: CSV/XML сразу, книга .xlsx — через парсер lib.
  function candidateOf(buf, name) {
    const ext = String(name || '').toLowerCase().split('.').pop();
    if (ext === 'xml') {
      const text = L.decodeText(buf);
      const res = L.parseXmlBytes(buf);
      const year = res.year || 0;
      if (year && yearIssue(year)) throw new Error('В файле год ' + year + ': допустимо ' + YEAR_MIN + '–' + YEAR_MAX);
      const y = year || (active() ? active().years[Math.min(S.yearIdx, active().years.length - 1)].year : 0);
      const head = ['Код', 'Показатель', String(y)];
      const rows = Object.keys(res.data).map(k => [k, '', String(res.data[k])]);
      return Promise.resolve({
        head: head, rows: rows, meta: {}, kind: 'values', tag: 'импорт XML', scale: 1,
        name: name, hash: hashOf(text), title: 'Импорт XML ФНС',
        sub: 'Строк в файле: ' + res.count + ' · год ' + y + ' · данные изменятся только после подтверждения.'
      });
    }
    if (ext === 'csv' || ext === 'txt') {
      const text = L.decodeText(buf);
      const t = E.readStatementCsv(text);
      return Promise.resolve({
        head: t.head, rows: t.rows, meta: {}, kind: 'values', tag: 'импорт CSV',
        scale: scaleHint(text), name: name, hash: hashOf(text), title: 'Импорт CSV',
        sub: 'Данные изменятся только после подтверждения.'
      });
    }
    return L.parseXlsxBook(buf).then(function (book) {
      if (!book.length) throw new Error('В книге нет ни одного листа');
      const hint = bookText(book);
      const scale = scaleHint(hint);
      const tpl = L.parseTemplate(book);
      if (tpl) {
        return {
          head: tpl.head, rows: tpl.rows, meta: {}, kind: 'values', tag: 'импорт Excel',
          scale: scale, name: name, hash: hashOf(hint), sheet: tpl.sheet || '',
          title: 'Импорт шаблона отчётности',
          sub: (tpl.sheet ? 'Лист «' + tpl.sheet + '» · ' : '') + 'данные изменятся только после подтверждения.'
        };
      }
      const rep = L.parseReport(book);
      if (!Object.keys(rep.codes).some(L.knownCode)) throw new Error(xlsxHelp(book, rep));
      const years = rep.years.slice();
      const head = ['Код', 'Показатель'].concat(years.map(String));
      // Формы №3 и №4 построчно не ведутся: капитал и потоки считаются из баланса
      // и ОФР, поэтому их коды не выдаём за «незнакомые» и не предлагаем сопоставлять.
      let formDrop = 0;
      const rows = Object.keys(rep.codes).filter(function (code) {
        if (E.LINE_BY_CODE[code]) return true;
        if (/^[34]\d{3}$/.test(code)) { formDrop++; return false; }
        return true;
      }).map(function (code) {
        const r = [code, ''];
        years.forEach(y => r.push(rep.codes[code][y] === undefined ? '' : String(rep.codes[code][y])));
        return r;
      });
      const sheetText = (rep.stats || []).filter(s => s.rows).map(s => s.name + ' — ' + s.rows).join(', ');
      const zeroText = (rep.stats || []).filter(s => !s.rows && s.name).length;
      return {
        head: head, rows: rows, meta: rep.meta || {}, kind: 'report', tag: 'импорт отчётности',
        scale: rep.meta.scale || scale, name: name, hash: hashOf(hint), title: 'Импорт отчётности',
        sub: 'Формы ФНС' + (sheetText ? ' · ' + sheetText + ' строк' : '') +
          (formDrop ? ' · строки форм №3/№4 (' + formDrop + ')' + ' ведутся расчётом, не построчно' : '') +
          (zeroText ? ' · листов без строк отчётности: ' + zeroText : '') +
          ' · компания выбирается в окне, запись — только после подтверждения.'
      };
    });
  }
  function startImport(cand) {
    if (!cand) return;
    if (!E.yearColumns(cand.head).length) return openYearSetup(cand);
    beginPreview(cand);
  }
  function importOneFile(file) {
    readFile(file, function (buf, name) {
      candidateOf(buf, name).then(startImport).catch(function (e) {
        toast('Ошибка импорта: ' + e.message, 'bad');
      });
    });
  }
  function importFiles(files) {
    const list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    if (list.length > 1) return batchImport(list);
    importOneFile(list[0]);
  }
  function batchImport(files) {
    toast('Читаю файлов: ' + files.length, 'info');
    Promise.all(files.map(function (f) {
      return new Promise(function (res) {
        readFile(f, function (buf, name) {
          candidateOf(buf, name).then(c => res(c)).catch(e => res({ error: e.message, name: name }));
        });
      });
    })).then(function (list) {
      const good = list.filter(c => c && !c.error);
      const bad = list.filter(c => c && c.error);
      if (!good.length) return toast('Ни один файл не разобран: ' + (bad[0] ? bad[0].error : ''), 'bad');
      batchItems = good;
      renderBatch(bad);
    });
  }
  function renderBatch(bad) {
    const rows = (batchItems || []).map(function (cand, i) {
      const p = pendingFor(cand, true);
      let plan = null;
      try { plan = planFor(p); } catch (e) { plan = null; }
      return '<tr><td style="padding:6px 8px"><input type="checkbox" data-act="batch-toggle" data-i="' + i + '" checked></td>' +
        '<td style="padding:6px 8px">' + h(cand.name) + '</td>' +
        '<td style="padding:6px 8px">' + (p.isNew ? '<i>новая</i>' : h(p.company.name)) + '</td>' +
        '<td style="padding:6px 8px;font:500 11.5px/1.5 var(--mono)">' + (plan ? plan.years.map(y => y.year).join(', ') : '—') + '</td>' +
        '<td style="padding:6px 8px;text-align:right">' + (plan ? plan.changed.length : '—') + '</td>' +
        '<td style="padding:6px 8px;text-align:right">' + (plan ? plan.overwritten : '—') + '</td>' +
        '<td style="padding:6px 8px">' + (plan ? '' : 'годы не распознаны') + '</td></tr>';
    }).join('');
    const body = '<div style="max-height:50vh;overflow:auto"><table class="data" style="width:100%">' +
      '<thead><tr><th></th><th>Файл</th><th>Компания</th><th>Годы</th><th>Изменится</th><th>Перезапишется</th><th></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      (bad && bad.length ? '<div class="hint-box" style="margin-top:10px">Не разобраны: ' + bad.map(b => h(b.name + ' — ' + b.error)).join('; ') + '</div>' : '');
    modal('Пакетный импорт', 'Файлов: ' + (batchItems || []).length + ' · одна копия перед записью', body,
      '<button class="btn ghost" data-act="close">Отмена</button><button class="btn primary" data-act="batch-apply">Импортировать всё</button>');
  }
  function applyBatch() {
    const items = batchItems || [];
    batchItems = null;
    const boxes = $$('#modalBody input[data-act="batch-toggle"]');
    const chosen = items.filter(function (c, i) { return !boxes[i] || boxes[i].checked; });
    closeOverlays();
    if (!chosen.length) return;
    backupBefore('пакетный импорт');
    snapshot('пакетный импорт');
    let files = 0, cells = 0;
    chosen.forEach(function (cand) {
      const p = pendingFor(cand, true);
      let plan;
      try { plan = planFor(p); } catch (e) { return; }
      if (!plan.cells.length) return;
      commitPlan(p.company, p, plan);
      files++;
      cells += plan.changed.length;
    });
    REV++; save(); render();
    toast('Импортировано файлов: ' + files + ' · изменено значений: ' + cells, 'good', { label: 'Отменить', fn: undo });
  }
  function importCsv() { pickFiles('.csv,.txt', importFiles); }
  function importXlsx() { pickFiles('.xlsx,.xlsm,.xls', importFiles); }
  function importXml() { pickFiles('.xml', importFiles); }

  // «ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "КЛЕРК. РУ"» → «Клерк. Ру»
  function cleanCompanyName(raw) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/^(ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО|ОТКРЫТОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО|ЗАКРЫТОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО|АКЦИОНЕРНОЕ ОБЩЕСТВО|ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ|ООО|ПАО|ЗАО|АО|ИП)\s+/i, '');
    s = s.replace(/[«»"']/g, '').replace(/\s+/g, ' ').trim();
    if (s && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s\-.()])([а-яёa-z])/g, (m, a, b) => a + b.toUpperCase());
    return s;
  }
  function formOfName(raw) {
    const s = String(raw || '').toUpperCase();
    if (/ПУБЛИЧНОЕ|\bПАО\b/.test(s)) return 'ПАО';
    if (/АКЦИОНЕРНОЕ ОБЩЕСТВО|\bАО\b|\bЗАО\b/.test(s)) return 'АО';
    if (/ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ|\bИП\b/.test(s)) return 'ИП';
    return 'ООО';
  }
  // Компания без единого введённого значения: её только что создали и в неё
  // можно загрузить отчётность.
  function isEmptyCompany(c) {
    return (c.years || []).every(y => !Object.keys(y.data || {}).length && !Object.keys(y.extra || {}).length);
  }
  // Одна подпись и подсказка для обоих входов импорта .xlsx: пустое место и раздел «Отчётность».
  const XLSX_LABEL = 'Загрузить отчётность .xlsx';
  const XLSX_TIP = XLSX_LABEL + ': шаблон «Код | Показатель | годы» или формы ФНС — баланс и ОФР';
  // Подсказка, если файл не похож ни на шаблон, ни на формы отчётности: что нашлось.
  function xlsxHelp(book, rep) {
    const names = book.slice(0, 6).map(s => '«' + s.name + '»').join(', ');
    const years = rep.years.length ? ' Найдены годы: ' + rep.years.join(', ') + '.' : '';
    // Что именно прочитано на каждом листе: видно, где разбор остановился.
    const stats = (rep.stats || []).filter(s => s && s.name && s.total !== undefined)
      .map(s => '«' + s.name + '» — строк ' + s.total + ', кодов ' + s.rows).join('; ');
    return 'В файле нет ни шаблона «Код | Показатель | 2024 | 2025», ни форм баланса и ОФР. Листы: ' + names + '.' + years +
      (stats ? ' Разобрано: ' + stats + '.' : '');
  }

  function importJson() {
    pickFile('.json', function (buf) {
      let d = null;
      try { d = JSON.parse(L.decodeText(buf)); } catch (e) { throw new Error('Файл не является корректным JSON'); }
      if (!d || !Array.isArray(d.companies)) throw new Error('Это не проект ФинСпектр');
      const clean = E.sanitizeCompanies(d.companies);
      if (!clean.length) throw new Error('В файле нет ни одной компании с периодами отчётности');
      const pruned = pruneYears(clean);
      const companies = pruned.companies;
      if (!companies.length) throw new Error('В файле нет периодов в диапазоне ' + YEAR_MIN + '–' + YEAR_MAX);
      const dropped = d.companies.length - companies.length;
      const oddCount = pruned.dropped.reduce(function (n, x) { return n + x.years.length; }, 0);
      // sanitizeYears молча оставляет первый период из повторов — говорим, сколько их было.
      const dupCount = (d.companies || []).reduce(function (n, c) {
        return n + (c && Array.isArray(c.years) ? dupYears(c.years).length : 0);
      }, 0);
      const oddList = pruned.dropped.slice(0, 3).map(function (x) { return '«' + x.name + '» — ' + x.years.join(', '); }).join('; ');
      backupBefore('загрузка проекта');
      snapshot('загрузка проекта');
      S.companies = companies;
      S.params = sanitizeParams(d.params);
      S.activeId = companies[0].id;
      S.yearIdx = companies[0].years.length - 1;
      journalAdd({ co: '—', coId: '', act: 'загрузка проекта', note: 'компаний: ' + companies.length });
      REV++; save(); render();
      toast('Проект загружен: ' + companies.length + ' компаний' +
        (dropped ? ' · пропущено записей без периодов: ' + dropped : '') +
        (oddCount ? ' · отброшено периодов вне ' + YEAR_MIN + '–' + YEAR_MAX + ': ' + oddCount + ' (' + oddList + ')' : '') +
        (dupCount ? ' · повторяющихся лет в файле: ' + dupCount : ''),
        oddCount ? 'info' : 'good', { label: 'Отменить', fn: undo });
    });
  }
  // ИНН в имени файла: у компании без ИНН — понятная пометка вместо пустоты.
  function innTag(c) { return c.inn || 'bez-inn'; }
  function exportJson(one) {
    const payload = one ? { version: 1, companies: [one], params: S.params } : { version: 1, exported: new Date().toISOString(), companies: S.companies, params: S.params };
    L.download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), one ? 'finspectr-' + innTag(one) + '.json' : 'finspectr-project.json');
    toast('Проект выгружен в JSON', 'good');
  }
  function exportStmtCsv() {
    const c = active(); if (!c) return;
    L.download(new Blob(['\ufeff' + E.statementCsv(c)], { type: 'text/csv;charset=utf-8' }), 'finspectr-shablon-' + innTag(c) + '.csv');
    toast('Шаблон CSV выгружен — заполните и импортируйте обратно', 'good');
  }
  function exportCsv() {
    const src = reportSource(); if (!src) return;
    const a = src.a;
    // Пометка идёт первой строкой файла: её видно и в Excel, и в любом парсере.
    // csvOf отдаёт файл с BOM: он должен остаться первым байтом, иначе Excel
    // прочитает кириллицу как ANSI. Пометка встаёт сразу после BOM.
    const note = src.scen ? [src.scen.csv] : [];
    const table = E.csvOf(a, S.params).replace(/^\uFEFF/, '');
    const body = '\ufeff' + note.concat([table]).join('\r\n');
    L.download(new Blob([body], { type: 'text/csv;charset=utf-8' }),
      'finspectr-koeffitsienty-' + innTag(a.company) + (src.scen ? src.scen.suffix : '') + '.csv');
    toast('Коэффициенты выгружены в CSV' + (src.scen ? src.scen.tail : ''), 'good');
  }
  function exportBulk() {
    const ids = S.ui.selected;
    const list = S.companies.filter(c => ids.includes(c.id));
    if (!list.length) return;
    // Сводка берёт тот же источник, что и отчёт.
    const scen = scenarioInfo();
    const notes = scen ? [scen.csv] : [];
    const head = ['Наименование', 'ИНН', 'Отрасль', 'Год', 'Выручка', 'Чистая прибыль', 'Активы', 'СК', 'Ктл', 'Автономия', 'ROE %', 'Балл', 'Рейтинг', 'База весов, %', 'Диапазон балла', 'Класс рейтинга'];
    const rows = notes.concat([head.join(';')]);
    list.forEach(function (c) {
      const a = scen && scen.byFact ? analysisByFact(c, c.years.length - 1) : analysisFor(c, c.years.length - 1);
      rows.push([c.name, c.inn, (E.IND_BY_ID[c.industry] || {}).name, a.last.year, Math.round(a.last.sales), Math.round(a.last.np), Math.round(a.last.A), Math.round(a.last.E),
      fmt(a.byId.ctl.value, 2), fmt(a.byId.autonomy.value, 2), fmt(a.byId.roe.value, 1), a.ratingScore, a.rating.code,
      Math.round(a.weightCoverage * 100), E.bandText(a.ratingBand), a.ratingProvisional ? 'предварительный' : 'итоговый'].map(v => '"' + String(v).replace(/\s/g, ' ') + '"').join(';'));
    });
    L.download(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'finspectr-svodka' + (scen ? scen.suffix : '') + '.csv');
    toast('Сводка по ' + list.length + ' компаниям выгружена' + (scen ? scen.tail : ''), 'good');
  }
  async function exportDocx() {
    const src = reportSource(); if (!src) return;
    const a = src.a;
    const dismiss = toast('Формируем документ Word…', 'info');
    try {
      const blocks = buildReport(a, S.ui.report, src.scen);
      const blob = await L.buildDocx(blocks, { title: 'Финансовый анализ — ' + a.company.name, author: 'ФинСпектр' });
      dismiss();
      // Прогнозный вариант помечен и в имени файла: по названию видно, что это
      // сценарий, а не отчётность.
      const mark = src.scen ? src.scen.suffix : '';
      L.download(blob, 'Финанализ_' + a.company.name.replace(/[^\wа-яА-ЯёЁ-]+/g, '_') + '_' + a.last.year + mark + '.docx');
      toast('Отчёт .docx готов (' + Math.round(blob.size / 1024) + ' КБ)' + (src.scen ? src.scen.tail : ''), 'good');
    } catch (e) { dismiss(); toast('Не удалось сформировать docx: ' + e.message, 'bad'); }
  }

  /* ============================================================ КОМАНДНАЯ ПАЛИТРА */
  function openCmdk() {
    focusBack = document.activeElement;
    $('#cmdk').classList.add('show'); $('#scrim').classList.add('show');
    $('#cmdkInput').value = ''; S.cmdkSel = 0; renderCmdk('');
    setTimeout(() => $('#cmdkInput').focus(), 60);
  }
  function renderCmdk(q) {
    q = q.trim().toLowerCase();
    const items = [];
    S.companies.forEach(c => { if (!q || c.name.toLowerCase().includes(q) || (c.inn || '').includes(q)) items.push({ k: 'Компания', t: c.name, s: c.inn ? 'ИНН ' + c.inn : 'ИНН не задан', fn: () => selectCompany(c.id) }); });
    VIEWS.forEach(v => { if (!q || v.name.toLowerCase().includes(q)) items.push({ k: 'Раздел', t: v.name, s: 'перейти', fn: () => setView(v.id) }); });
    if (q) E.RATIOS.forEach(r => { if (r.name.toLowerCase().includes(q) || r.short.toLowerCase().includes(q)) items.push({ k: 'Показатель', t: r.name, s: r.short, fn: () => { S.ui.ratioSearch = r.short; S.ui.ratioGroup = 'all'; S.ui.ratioStatus = 'all'; S.ui.ratioOpen = r.id; setView('ratios'); render(); } }); });
    const actions = [
      { t: 'Новая компания', s: 'N', fn: newCompanyDialog },
      { t: 'Скачать отчёт .docx', s: 'Word', fn: exportDocx },
      { t: 'Экспорт коэффициентов CSV', s: 'CSV', fn: exportCsv },
      { t: 'Импорт XML ФНС', s: 'XML', fn: importXml },
      { t: 'Импорт CSV', s: 'CSV', fn: importCsv },
      { t: 'Журнал изменений', s: 'аудит', fn: openJournal },
      { t: 'Корзина компаний', s: 'удалённые', fn: openTrash },
      { t: 'Контрольная точка', s: 'копия с названием', fn: checkpointDialog },
      { t: 'Импорт отчётности .xlsx', s: 'Excel', fn: importXlsx },
      { t: 'Печать отчёта', s: 'PDF', fn: () => { setView('report'); setTimeout(() => window.print(), 350); } },
      { t: 'Сменить тему', s: 'T', fn: toggleTheme },
      { t: 'Горячие клавиши', s: '?', a: 'шпаргалка сочетания клавиш', fn: openKeys },
      { t: 'Сбросить параметры анализа', s: '', fn: resetParams },
      { t: 'Загрузить демо-данные', s: '8 компаний', fn: resetDemo }
    ];
    actions.forEach(x => { if (!q || x.t.toLowerCase().includes(q) || (x.a && x.a.indexOf(q) >= 0)) items.push({ k: 'Действие', t: x.t, s: x.s, fn: x.fn }); });
    S.cmdkItems = items.slice(0, 40);
    if (S.cmdkSel >= S.cmdkItems.length) S.cmdkSel = 0;
    let lastK = '';
    $('#cmdkList').innerHTML = S.cmdkItems.length ? S.cmdkItems.map(function (it, i) {
      const g = it.k !== lastK ? '<div class="cmdk-group">' + it.k + '</div>' : ''; lastK = it.k;
      return g + '<div class="cmdk-item' + (i === S.cmdkSel ? ' sel' : '') + '" data-act="cmdk-run" data-i="' + i + '"><span class="ck-k">' + it.k.slice(0, 3) + '</span>' + h(it.t) + '<span class="ck-s">' + h(it.s) + '</span></div>';
    }).join('') : '<div class="empty" style="padding:26px"><p>Ничего не найдено</p></div>';
  }

  /* -------------------------------------------------------------- параметры */
  function toggleTheme() {
    S.params.theme = S.params.theme === 'dark' ? 'light' : 'dark';
    save(); render();
    toast('Тема: ' + (S.params.theme === 'dark' ? 'чернила' : 'бумага'), 'info');
  }
  function resetParams() {
    snapshot('сброс параметров');
    const th = S.params.theme;
    S.params = E.defaultParams(); S.params.theme = th;
    S.params.scenario = scDefaults();
    save(); render(); toast('Параметры анализа сброшены к базовым', 'good');
  }
  function resetNorms() {
    snapshot('сброс нормативов');
    S.params.norms = {}; REV++; save(); render();
    toast('Нормативы возвращены к базовым', 'good');
  }
  function randomize() {
    const r = () => Math.random();
    S.params.scenario = scDefaults();
    SC_LEVERS.forEach(function (l) {
      const v = scNeutral(l) * (0.7 + r() * 0.6);
      S.params.scenario[l.key] = Math.round(Math.max(l.min, Math.min(l.max, v)));
    });
    S.params.wacc = Math.round((10 + r() * 18) * 2) / 2;
    S.params.fixedShare = Math.round(20 + r() * 45);
    S.params.inflation = Math.round((3 + r() * 12) * 2) / 2;
    save(); render();
    toast('Случайный стресс-сценарий применён', 'info', { label: 'Сбросить', fn: () => { S.params.scenario = scDefaults(); save(); render(); } });
  }
  function resetDemo() {
    backupBefore('загрузка демо-данных');
    snapshot('перезагрузка демо-данных');
    S.companies = E.seedCompanies(); S.activeId = S.companies[0].id; S.yearIdx = S.companies[0].years.length - 1;
    S.ui.selected = []; REV++; save(); render();
    toast('Демо-набор из 8 компаний загружен', 'good', { label: 'Отменить', fn: undo });
  }

  /* ================================================================= СОБЫТИЯ */
  function bind() {
    document.addEventListener('click', function (ev) {
      const t = ev.target.closest('[data-act]');
      if (!t) {
        if (ev.target.id === 'scrim') closeOverlays();
        else if (!$('#histPop').hidden) histClose(false);
        else if (!$('#reportFabMenu').hidden) setReportMenu(false);
        return;
      }
      const act = t.dataset.act, id = t.dataset.id;
      if (act === 'check-co') { ev.stopPropagation(); return; }
      if (act !== 'report-fab') setReportMenu(false);   // любое действие меню закрывает
      switch (act) {
        case 'view': setView(t.dataset.view); break;
        case 'standard-mode': {
          const source = t.dataset.s === 'ifrs' ? 'ifrs' : 'rsbu';
          S.ui.standard = source;
          setView(source === 'ifrs' ? 'standards' : 'statements');
          break;
        }
        case 'report-fab': {
          const open = $('#reportFabMenu').hidden;
          setReportMenu(open);
          if (open) { const first = $('#reportFabMenu button'); if (first) setTimeout(() => first.focus(), 40); }
          break;
        }
        case 'hist': histToggle(t); break;
        case 'report-top': scrollWorkTo($('#paper')); break;
        case 'toc-open': scrollWorkTo($('#paper .p-toc')); break;
        case 'toc-go': { const el = document.getElementById(t.dataset.id); if (el) scrollWorkTo(el); break; }
        case 'hist-step': histJump(t.dataset.kind, +t.dataset.n); break;
        case 'open-backup': openBackup(t.dataset.at); break;
        case 'restore-backup-all': restoreBackup(t.dataset.at); break;
        case 'restore-backup-co': restoreBackupCompany(t.dataset.at, t.dataset.id); break;
        case 'open-journal': openJournal(); break;
        case 'journal-csv': journalCsv(); break;
        case 'journal-clear': journal = []; journalSave(); closeOverlays(); toast('Журнал очищен', 'info'); break;
        case 'open-trash': openTrash(); break;
        case 'trash-restore': trashRestore(parseInt(t.dataset.i, 10), parseInt(t.dataset.j, 10)); break;
        case 'trash-drop': trashDrop(parseInt(t.dataset.i, 10), parseInt(t.dataset.j, 10)); break;
        case 'trash-clear': S.trash = []; save(); closeOverlays(); render(); toast('Корзина очищена', 'info'); break;
        case 'checkpoint': checkpointDialog(); break;
        case 'checkpoint-ok': checkpointSave(); break;
        case 'import-years-ok': importYearsOk(); break;
        case 'batch-apply': applyBatch(); break;
        case 'import-map-reset':
          importMap = { codes: {} }; mapWrite(); pendingImport.rows = applyCodeMap(pendingImport.rawRows); paintImportModal(); break;
        case 'apply-import': applyPendingImport(); break;
        case 'select-co': selectCompany(id); break;
        case 'star': {
          ev.stopPropagation();
          const c = S.companies.find(x => x.id === id);
          if (!c) break;
          c.starred = !c.starred; save(); renderSidebar(); break;
        }
        case 'drawer': ev.stopPropagation(); openDrawer(id || S.activeId); break;
        case 'drawer-save': {
          const c = S.companies.find(x => x.id === id);
          // Мягкая блокировка: неверный ИНН не пишется, окно остаётся открытым с подсказкой.
          const innMsg = innIssue($('#dInn').value);
          if (innMsg) { setFieldIssue($('#dInn'), innMsg); $('#dInn').focus(); break; }
          snapshot('правка карточки');
          // Пустое поле допустимо: компания снова «без ИНН», и импорт сможет
          // подставить номер из файла.
          c.name = $('#dName').value.trim() || c.name; c.inn = $('#dInn').value.trim();
          c.form = $('#dForm').value; c.industry = $('#dIndustry').value; c.region = $('#dRegion').value.trim();
          c.kpp = ($('#dKpp').value || '').replace(/\D/g, ''); c.ogrn = ($('#dOgrn').value || '').replace(/\D/g, '');
          c.okpo = ($('#dOkpo').value || '').replace(/\D/g, ''); c.okved = ($('#dOkved').value || '').trim();
          c.address = ($('#dAddress').value || '').trim();
          c.tags = $('#dTags').value.split(',').map(s => s.trim()).filter(Boolean); c.note = $('#dNote').value;
          REV++; save(); closeOverlays(); render(); toast('Карточка обновлена', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'dup-co': {
          const c = S.companies.find(x => x.id === id); snapshot('дублирование');
          const cp = clone(c); cp.id = uid(); cp.name = c.name + ' (копия)'; cp.starred = false;
          S.companies.unshift(cp); S.activeId = cp.id; REV++; save(); closeOverlays(); render();
          toast('Создана копия «' + c.name + '»', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'del-co': deleteCompanies([id]); break;
        case 'drop-odd-years': {
          const c = S.companies.find(x => x.id === id); if (!c) break;
          const keep = c.years.filter(y => !yearIssue(y.year));
          const gone = c.years.length - keep.length;
          if (!keep.length) return toast('Нельзя удалить все периоды компании', 'bad');
          backupBefore('удаление периодов');
          snapshot('удаление периодов вне ' + YEAR_MIN + '–' + YEAR_MAX);
          journalAdd({ act: 'удаление', note: 'периоды вне ' + YEAR_MIN + '–' + YEAR_MAX + ': ' + c.years.filter(y => yearIssue(y.year)).map(y => y.year).join(', ') });
          c.years = keep;
          S.yearIdx = Math.min(S.yearIdx, c.years.length - 1);
          REV++; save(); closeOverlays(); render();
          toast('Убрано периодов: ' + gone, 'good', { label: 'Отменить', fn: undo });
          break;
        }
        case 'export-one': exportJson(S.companies.find(x => x.id === id)); break;
        case 'keys': openKeys(); break;
        case 'new-co': newCompanyDialog(); break;
        case 'create-co': createCompany(); break;
        case 'close': closeOverlays(); break;
        case 'year': S.yearIdx = parseInt(t.dataset.idx, 10); save(); renderYear(); break;
        case 'filter': S.ui.filter = t.dataset.filter; renderSidebar(); break;
        case 'clear-filters': S.ui.search = ''; S.ui.filter = 'all'; S.ui.industry = 'all'; renderSidebar(); break;
        case 'apply-view': {
          const v = DEFAULT_VIEWS.concat(S.ui.savedViews).find(x => x.id === id);
          if (v) { Object.assign(S.ui, clone(v.ui)); renderSidebar(); toast('Вид «' + v.name + '» применён', 'info'); }
          break;
        }
        case 'del-view': ev.stopPropagation(); S.ui.savedViews = S.ui.savedViews.filter(v => v.id !== id); save(); renderSidebar(); break;
        case 'save-view': {
          modal('Сохранить текущий вид', 'Фильтры, поиск и сортировка сохранятся в рабочем месте.',
            '<div class="form-row"><label>Название вида</label><input id="vName" placeholder="Например, Стройка Юг — риск"></div>',
            '<button class="btn ghost" data-act="close">Отмена</button><button class="btn primary" data-act="save-view-ok">Сохранить</button>');
          break;
        }
        case 'save-view-ok': {
          const nm = ($('#vName').value || '').trim() || 'Мой вид';
          S.ui.savedViews.push({ id: 'v' + Date.now(), name: nm, ui: { filter: S.ui.filter, industry: S.ui.industry, search: S.ui.search, sort: S.ui.sort } });
          save(); closeOverlays(); renderSidebar(); toast('Вид «' + nm + '» сохранён', 'good'); break;
        }
        case 'bulk-clear': S.ui.selected = []; renderSidebar(); break;
        case 'bulk-del': deleteCompanies(S.ui.selected.slice()); break;
        case 'bulk-export': exportBulk(); break;
        case 'goto-group': S.ui.ratioGroup = t.dataset.g; S.ui.ratioStatus = 'all'; S.ui.ratioSearch = ''; setView('ratios'); render(); break;
        case 'struct': S.ui.structMode = t.dataset.m; renderMain(); break;
        case 'stmt-section': S.ui.stmtSection = t.dataset.s; renderMain(); break;
        case 'std': S.ui.standard = t.dataset.s === 'ifrs' ? 'ifrs' : 'rsbu'; renderMain(); break;
        case 'mg-method': S.ui.mgmtMethod = t.dataset.m; renderMain(); break;
        case 'mg-horizon': S.ui.mgmtHorizon = parseInt(t.dataset.h, 10) === 5 ? 5 : 3; renderMain(); break;
        case 'mg-dup-reset': S.ui.mgmtDupont = { margin: 100, turn: 100, lev: 100 }; renderMain(); break;
        case 'mg-sc-reset': S.params.scenario = scDefaults(); REV++; save(); render(); toast('Сценарий сброшен к факту', 'info'); break;
        case 'scen-save': saveNamedScenario(); break;
        case 'scen-apply': applyNamedScenario(id); break;
        case 'scen-del': deleteNamedScenario(id); break;
        case 'scen-export': exportNamedScenarios(); break;
        case 'scen-import': importNamedScenarios(); break;
        case 'mg-note': {
          const a = A(); if (!a) break;
          const txt = mgmtNoteText(a, E.managementKpis(a));
          L.download(new Blob([txt], { type: 'text/plain;charset=utf-8' }), 'finspectr-management-note-' + a.last.year + '.txt');
          toast('Управленческая записка сохранена', 'good'); break;
        }
        case 'add-year': {
          const c = active(); const lastY = c.years[c.years.length - 1];
          const nextY = lastY.year + 1;
          // Тот же диапазон и та же уникальность, что у полей формы: год не входит в отчёт молча.
          if (yearIssue(nextY)) return toast('Год ' + nextY + ': допустимо ' + YEAR_MIN + '–' + YEAR_MAX, 'bad');
          if (c.years.some(y => y.year === nextY)) return toast('Год ' + nextY + ' у компании уже есть', 'bad');
          snapshot('добавление года');
          c.years.push({ year: lastY.year + 1, data: clone(lastY.data), extra: clone(lastY.extra || {}) });
          S.yearIdx = c.years.length - 1; REV++; save(); renderYear(); toast('Добавлен ' + (lastY.year + 1) + ' год (копия предыдущего)', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'copy-year': {
          const c = active(); const i = Math.min(S.yearIdx, c.years.length - 1);
          snapshot('копирование года');
          c.years.splice(i + 1, 0, { year: c.years[i].year + 1, data: clone(c.years[i].data), extra: clone(c.years[i].extra || {}) });
          c.years.forEach((y, k) => { if (k > i) y.year = c.years[i].year + (k - i); });
          S.yearIdx = i + 1; REV++; save(); renderYear(); toast('Год скопирован', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'fill-prev': {
          // Следующий год обычно повторяет предыдущий, поэтому переносим только
          // пустые строки — заполненное вручную не перетираем.
          const c = active(); const i = Math.min(S.yearIdx, c.years.length - 1);
          if (i < 1) return toast('У первого года компании нет предыдущего — заполнять нечем', 'info');
          const src = c.years[i - 1], dst = c.years[i];
          // Один проход на оба набора строк: строки формы и доп. показатели.
          const plan = [];
          const take = function (field, from, to) {
            Object.keys(from || {}).forEach(function (key) {
              const cur = (to || {})[key];
              if (cur === undefined || cur === null || cur === '') plan.push({ field: field, key: key, val: from[key] });
            });
          };
          take('code', src.data, dst.data);
          take('extra', src.extra, dst.extra);
          if (!plan.length) return toast('В ' + dst.year + ' заполнено всё, что есть в ' + src.year, 'info');
          snapshot('дозаполнение из ' + src.year);
          plan.forEach(function (p) { setCell(dst, p.field, p.key, p.val); });
          lastEditedCell = '';
          REV++; save(); renderMain();
          toast('Из ' + src.year + ' перенесено ' + plan.length + ' ' + plural(plan.length, ['значение', 'значения', 'значений']) + ' · заполненные строки не менялись', 'good', { label: 'Отменить', fn: undo });
          break;
        }
        case 'del-year': {
          const c = active(); if (c.years.length < 2) return;
          backupBefore('удаление года');
          snapshot('удаление года'); const y = c.years.splice(Math.min(S.yearIdx, c.years.length - 1), 1)[0];
          journalAdd({ act: 'удаление', note: 'период ' + y.year });
          S.yearIdx = c.years.length - 1; REV++; save(); renderYear(); toast('Удалён ' + y.year + ' год', 'bad', { label: 'Отменить', fn: undo }); break;
        }
        case 'clear-year': {
          const c = active();
          backupBefore('очистка года'); snapshot('очистка года');
          const cy = c.years[Math.min(S.yearIdx, c.years.length - 1)];
          c.years[Math.min(S.yearIdx, c.years.length - 1)].data = {}; REV++; save(); render();
          journalAdd({ act: 'очистка', note: 'период ' + cy.year });
          toast('Отчётность года очищена', 'bad', { label: 'Отменить', fn: undo }); break;
        }
        case 'autobalance': {
          const c = active(); snapshot('выравнивание баланса');
          c.years.forEach(y => E.balancePlug(y.data)); REV++; save(); render();
          journalAdd({ act: 'выравнивание', note: 'баланс через строку 1370' });
          toast('Баланс уравнен через нераспределённую прибыль (стр. 1370)', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'import-xml': importXml(); break;
        case 'import-csv': importCsv(); break;
        case 'import-xlsx': importXlsx(); break;
        case 'import-json': importJson(); break;
        case 'sample-xml': {
          const c = active(); const y = c.years[Math.min(S.yearIdx, c.years.length - 1)];
          L.download(new Blob([L.sampleXml(c, y)], { type: 'application/xml' }), 'obrazec-FNS-' + innTag(c) + '-' + y.year + '.xml');
          toast('Образец XML выгружен — его можно импортировать обратно', 'good'); break;
        }
        case 'export-stmt-csv': exportStmtCsv(); break;
        case 'export-csv': exportCsv(); break;
        case 'export-json': exportJson(null); break;
        case 'export-docx': exportDocx(); break;
        case 'print': setView('report'); setTimeout(() => window.print(), 300); break;
        case 'rgroup': S.ui.ratioGroup = t.dataset.g; renderMain(); break;
        case 'rstatus': S.ui.ratioStatus = t.dataset.s; renderMain(); break;
        case 'rmode': S.ui.ratioMode = t.dataset.m; renderMain(); break;
        case 'rsort': S.ui.ratioSort = S.ui.ratioSort === t.dataset.s ? 'group' : t.dataset.s; renderMain(); break;
        case 'ratio-open': S.ui.ratioOpen = S.ui.ratioOpen === id ? null : id; renderMain(); break;
        case 'ratio-explain': {
          ev.stopPropagation();
          const a = A(); const row = a && a.rows.find(x => x.id === id);
          if (row) asExplain(ratioAsk(a, row));
          break;
        }
        case 'risk-explain': {
          const a = A(); const m = a && a.models.find(x => x.id === id);
          if (m) asExplain(riskAsk(a, m));
          break;
        }
        case 'scenario-explain': {
          const a = A(); const c = active(); if (!a || !c) break;
          const idx = Math.min(S.yearIdx, c.years.length - 1);
          const factD = E.normalize(c.years[idx].data);
          const curD = E.normalize(effective(c, idx).years[idx].data);
          asExplain(scenarioAsk(a, factD, curD, SCEN.npBridge(factD, curD)));
          break;
        }
        case 'risk-sel': {
          const i = S.ui.riskSel.indexOf(id);
          if (i >= 0) S.ui.riskSel.splice(i, 1); else if (S.ui.riskSel.length < 6) S.ui.riskSel.push(id);
          renderMain(); break;
        }
        case 'report-opt':
          S.ui.report[t.dataset.o] = !S.ui.report[t.dataset.o];
          renderMain();
          // Источник выгрузки показывается и у списка компаний — обновляем подпись.
          if (t.dataset.o === 'fact') renderSidebar();
          break;
        case 'units': S.params.units = t.dataset.u; save(); render(); break;
        case 'dec': S.params.decimals = Math.max(0, Math.min(4, S.params.decimals + parseInt(t.dataset.d, 10))); save(); render(); break;
        case 'density': S.params.density = t.dataset.d; save(); render(); break;
        case 'theme': if (t.dataset.t === 'toggle') toggleTheme(); else { S.params.theme = t.dataset.t; save(); render(); } break;
        case 'switch': {
          const k = t.dataset.param; S.params[k] = !S.params[k];
          t.setAttribute('aria-pressed', String(S.params[k])); save(); render({ params: false }); break;
        }
        case 'reset-params': resetParams(); break;
        case 'reset-norms': resetNorms(); break;
        case 'randomize': randomize(); break;
        case 'reset-demo': resetDemo(); break;
        case 'cmdk': openCmdk(); break;
        case 'cmdk-run': { const it = S.cmdkItems[parseInt(t.dataset.i, 10)]; closeOverlays(); if (it) it.fn(); break; }
        case 'as-setup': AS.setup = !AS.setup; renderMain(); if (AS.setup) asRefresh(); break;
        case 'as-provider': {
          const p = t.dataset.p;
          if (!AS_PROVIDERS[p] || p === AS.provider) break;
          AS.provider = p; AS.url = AS_PROVIDERS[p].base;
          AS.model = ''; AS.models = { items: [], fetchedAt: 0 }; AS.latency = null;
          AS.status = 'off'; AS.note = ''; AS.pending = false;
          asSave(); renderMain(); break;
        }
        case 'as-connect': asConnect(true); break;
        case 'bulk-compare': {
          const pair = S.ui.selected.map(id => S.companies.find(c => c.id === id)).filter(Boolean);
          if (pair.length !== 2) { toast('Для сравнения выберите ровно две компании', 'warn'); break; }
          const aa = pair.map(c => analysisFor(c, c.years.length - 1));
          asExplain(asCompareAsk(aa[0], aa[1]));
          break;
        }
        case 'as-send': asSend(); break;
        case 'as-ask': asSend(t.dataset.q); break;
        case 'as-clear': AS.messages = []; asSave(); renderMain(); toast('Переписка очищена', 'info'); break;
        case 'toggle-sidebar': $('#sidebar').classList.toggle('show'); syncPanelState(); break;
        case 'toggle-params': $('#params').classList.toggle('show'); syncPanelState(); break;
      }
    });

    document.addEventListener('change', function (ev) {
      const el = ev.target;
      if (el.dataset.act === 'check-co') {
        const id = el.dataset.id;
        if (el.checked) { if (!S.ui.selected.includes(id)) S.ui.selected.push(id); }
        else S.ui.selected = S.ui.selected.filter(x => x !== id);
        renderSidebar(); return;
      }
      if (el.id === 'asUrl') { AS.url = el.value.trim() || AS_PROVIDERS[AS.provider].base; asSave(); return; }
      if (el.id === 'asModel') { AS.model = el.value; AS.status = AS.model ? 'ok' : 'off'; asSave(); renderMain(); return; }
      if (el.id === 'sideSort') { S.ui.sort = el.value; renderSidebar(); return; }
      if (el.id === 'sideIndustry') { S.ui.industry = el.value; renderSidebar(); return; }
      if (el.dataset.param === 'fedorovaScale') { S.params.fedorovaScale = el.value === 'percent' ? 'percent' : 'shares'; REV++; save(); render(); return; }
      if (el.dataset.param === 'industry') { const c = active(); if (c) { c.industry = el.value; REV++; save(); render(); } return; }
      if (el.dataset.param === 'yearIdx') { S.yearIdx = parseInt(el.value, 10); save(); renderYear(); return; }
      if (el.dataset.param === 'ratioSort') { S.ui.ratioSort = el.value; renderMain(); return; }
      if (el.dataset.param === 'dashRatio') { S.ui.dashRatio = el.value; renderMain(); return; }
      if (el.dataset.param === 'mgForecastMetric') { S.ui.mgmtForecast = el.value; renderMain(); return; }
      if (el.dataset.mgmtSc) {
        const key = el.dataset.mgmtSc;
        if (!S.params.scenario || S.params.scenario[key] === undefined) return;
        S.params.scenario[key] = parseFloat(el.value);
        REV++; save(); renderMain(); return;
      }
      if (el.classList.contains('cell')) {
        commitCell(el);
        // Правка закончена по уходу из поля: следующая — даже в той же ячейке —
        // отдельный шаг истории, как у любого другого поля.
        lastEditedCell = '';
        REV++; save(); renderSidebar(); renderNav();
      }
    });

    // Вставка таблицы из Excel в формы отчётности — до обычного input.
    document.addEventListener('paste', pasteCells);

    // Якорь выделения: обычный клик начинает новый прямоугольник, Shift+клик
    // растягивает его от прежнего и переносит туда курсор.
    document.addEventListener('mousedown', function (ev) {
      const el = ev.target.closest('.cell');
      const pos = el && gridPos(el);
      if (!pos) return;
      if (ev.shiftKey && gridAnchor) { gridPaint(gridAnchor, pos); el.focus(); return; }
      gridAnchor = pos; gridClear();
    });

    // Строка под курсором — без ссылки на DOM: после смены года таблица
    // перерисована, и ячейку надо найти заново по коду строки.
    document.addEventListener('focusin', function (ev) {
      const el = ev.target;
      if (!el.classList || !el.classList.contains('cell')) return;
      gridMemory.field = el.dataset.code ? 'code' : 'extra';
      gridMemory.key = el.dataset.code || el.dataset.extra;
    });

    document.addEventListener('input', function (ev) {
      const el = ev.target;
      if (el.id === 'sideSearch') { S.ui.search = el.value; renderSidebar(); return; }
      if (el.id === 'asInput') { AS.draft = el.value; return; }
      if (el.id === 'ratioSearch') {
        // Перерисовка с задержкой и возвратом каретки: иначе курсор прыгал в конец на каждом символе.
        S.ui.ratioSearch = el.value;
        const pos = el.selectionStart;
        clearTimeout(ratioSearchTimer);
        ratioSearchTimer = setTimeout(function () {
          renderMain();
          const f = $('#ratioSearch');
          if (f) { f.focus(); f.setSelectionRange(pos, pos); }
        }, 120);
        return;
      }
      if (el.id === 'cmdkInput') { S.cmdkSel = 0; renderCmdk(el.value); return; }
      if (el.classList.contains('cell')) {
        const c = active(); if (!c) return;
        // Правило числа общее со вставкой: не число — поле не трогаем.
        const val = cellNumber(el.value);
        if (val === undefined) return;
        // Один snapshot на всю правку ячейки; другая ячейка или отмена — новый шаг.
        const cellKey = el.dataset.yi + ':' + (el.dataset.code || el.dataset.extra);
        if (cellKey !== lastEditedCell) { snapshot('правка отчётности'); lastEditedCell = cellKey; }
        setCell(c.years[parseInt(el.dataset.yi, 10)], el.dataset.code ? 'code' : 'extra',
          el.dataset.code || el.dataset.extra, val);
        el.classList.toggle('blank', val === null);   // как в commitCell и заполнении
        updateTotals();
        // Ввод числа сразу отмечает снимок изменённым: индикатор говорит правду,
        // а уход со страницы дописывает именно эти цифры, не дожидаясь ухода из поля.
        save();
        return;
      }
      if (el.dataset.norm) {
        const id = el.dataset.norm, side = el.dataset.side === '1' ? 1 : 0;
        const cur = (S.params.norms[id] || [null, null]).slice();
        const raw = el.value.trim().replace(',', '.');
        const v = raw === '' ? null : Number(raw);
        if (v !== null && !isFinite(v)) return;
        cur[side] = v;
        if (cur[0] === null && cur[1] === null) delete S.params.norms[id]; else S.params.norms[id] = cur;
        const row = el.closest('.norm-row'); if (row) row.classList.toggle('on', !!S.params.norms[id]);
        const det = el.closest('details.norms');
        if (det) det.querySelector('summary').textContent = normTitle(Object.keys(S.params.norms).length);
        REV++; save(); scheduleRender();
        return;
      }
      if (el.dataset.mgmtSc) {
        const lb = $('#mg_sclbl_' + el.dataset.mgmtSc);
        if (lb) lb.textContent = fmt(parseFloat(el.value), 0) + ' %';
        return;
      }
      if (el.dataset.mgmt) {
        const key = el.dataset.mgmt;
        if (!S.ui.mgmtDupont || S.ui.mgmtDupont[key] === undefined) return;
        S.ui.mgmtDupont[key] = parseFloat(el.value) || 100;
        syncDupont();
        return;
      }
      const pk = el.dataset.param;
      if (pk && el.type === 'range') {
        const v = parseFloat(el.value);
        if (pk.startsWith('w_')) { const g = pk.slice(2); S.params.weights[g] = v; const lbl = $('#wv_' + g); if (lbl) lbl.textContent = v; }
        else if (pk.startsWith('sc_')) { S.params.scenario[pk.slice(3)] = v; const lb = $('#lbl_' + pk); if (lb) lb.textContent = fmt(v, 0) + ' %'; }
        else { S.params[pk] = v; const lb = $('#lbl_' + pk); if (lb) lb.textContent = fmt(v, el.step && parseFloat(el.step) < 1 ? 1 : 0) + ' %'; }
        REV++; save(); scheduleRender();
      }
    });

    // подсказки на графиках
    const tt = $('#tooltip');
    document.addEventListener('mouseover', function (ev) {
      const el = ev.target.closest('[data-tip]');
      if (!el) return;
      const d = L.TIPS[parseInt(el.dataset.tip, 10)];
      if (!d) return;
      // Цвет серии — тоже через esc: сегодня это внутренние палитры, но единая
      // точка вывода подсказки не должна зависеть от того, что в r[2] окажется завтра.
      tt.innerHTML = '<div class="tt-t">' + h(d.t) + '</div>' + d.rows.map(r => '<div class="tt-r"><span>' + (r[2] ? '<i style="background:' + h(r[2]) + '"></i>' : '') + h(r[0]) + '</span><b>' + h(r[1]) + '</b></div>').join('');
      tt.classList.add('show');
    });
    document.addEventListener('mousemove', function (ev) {
      if (!tt.classList.contains('show')) return;
      const w = tt.offsetWidth, hh = tt.offsetHeight;
      let x = ev.clientX + 14, y = ev.clientY + 16;
      if (x + w > window.innerWidth - 8) x = ev.clientX - w - 14;
      if (y + hh > window.innerHeight - 8) y = ev.clientY - hh - 14;
      tt.style.left = x + 'px'; tt.style.top = y + 'px';
    });
    document.addEventListener('mouseout', function (ev) {
      if (ev.target.closest('[data-tip]') && !(ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('[data-tip]'))) tt.classList.remove('show');
    });

    // перетаскивание компаний
    document.addEventListener('dragstart', function (ev) {
      const card = ev.target.closest('.co-card'); if (!card || S.ui.sort !== 'manual') return;
      S.dragId = card.dataset.id; card.classList.add('dragging');
      ev.dataTransfer.effectAllowed = 'move';
      try { ev.dataTransfer.setData('text/plain', S.dragId); } catch (e) { }
    });
    document.addEventListener('dragover', function (ev) {
      const card = ev.target.closest('.co-card'); if (!card || !S.dragId) return;
      ev.preventDefault(); card.classList.add('drop-target');
    });
    document.addEventListener('dragleave', function (ev) { const card = ev.target.closest('.co-card'); if (card) card.classList.remove('drop-target'); });
    document.addEventListener('drop', function (ev) {
      const card = ev.target.closest('.co-card'); if (!card || !S.dragId) return;
      ev.preventDefault();
      const from = S.companies.findIndex(c => c.id === S.dragId), to = S.companies.findIndex(c => c.id === card.dataset.id);
      if (from >= 0 && to >= 0 && from !== to) {
        snapshot('порядок компаний');
        const [m] = S.companies.splice(from, 1); S.companies.splice(to, 0, m);
        save(); toast('Порядок изменён', 'info', { label: 'Отменить', fn: undo });
      }
      S.dragId = null; renderSidebar();
    });
    document.addEventListener('dragend', function () { S.dragId = null; $$('.co-card').forEach(c => c.classList.remove('dragging', 'drop-target')); });

    // Подсказки у полей считаются на вводе, чтобы ошибка была видна до «Сохранить».
    document.addEventListener('input', function (ev) {
      const el = ev.target;
      if (el.id === 'dInn' || el.id === 'nInn') setFieldIssue(el, innIssue(el.value));
      else if (el.id === 'nYear' || el.id === 'nCount') planYearIssue();
    });

    // Клавиатура. Список для шпаргалки «?» — константа KEYS рядом с openKeys().
    // Выбор единиц, года и соответствий кода в окне импорта — пересборка плана.
    document.addEventListener('change', function (ev) {
      const t = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!t) return;
      const act = t.dataset.act;
      if (act === 'import-scale') {
        if (!pendingImport) return;
        pendingImport.scale = parseInt(t.value, 10) || 1;
        paintImportModal();
      } else if (act === 'import-year') {
        if (!pendingImport) return;
        const all = planFor(pendingImport).years.map(y => y.year);
        const on = $$('#modalBody input[data-act="import-year"]').filter(b => b.checked).map(b => parseInt(b.dataset.year, 10));
        pendingImport.years = on.length === all.length ? null : on;
        paintImportModal();
      } else if (act === 'import-use-active') {
        if (!pendingImport) return;
        pickTarget(pendingImport, 'active');
        paintImportModal();
      } else if (act === 'import-target') {
        if (!pendingImport) return;
        pickTarget(pendingImport, t.value);
        paintImportModal();
      } else if (act === 'import-map') {
        if (!pendingImport) return;
        if (t.value) importMap.codes[t.dataset.code] = t.value; else delete importMap.codes[t.dataset.code];
        mapWrite();
        pendingImport.rows = applyCodeMap(pendingImport.rawRows);
        paintImportModal();
      }
    });
    // Вставка таблицы из Excel/CSV прямо на страницу и перетаскивание файлов.
    document.addEventListener('paste', function (ev) {
      const el = ev.target;
      if (!el || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return;
      const text = ev.clipboardData && ev.clipboardData.getData('text/plain');
      if (!text || text.indexOf('\n') < 0) return;
      let parsed = null;
      try { parsed = E.readStatementCsv(text); } catch (e) { return; }
      if (!E.yearColumns(parsed.head).length || !active()) return;
      ev.preventDefault();
      beginPreview({
        head: parsed.head, rows: parsed.rows, meta: {}, kind: 'values', tag: 'вставка из буфера',
        scale: 1, name: 'из буфера обмена', hash: hashOf(text), title: 'Вставка из буфера',
        sub: 'Таблица распознана · данные изменятся только после подтверждения.'
      });
    });
    const dropZone = $('#workRoot');
    if (dropZone) {
      dropZone.addEventListener('dragover', function (ev) {
        if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) {
          ev.preventDefault();
          dropZone.classList.add('dropping');
        }
      });
      dropZone.addEventListener('dragleave', function () { dropZone.classList.remove('dropping'); });
      dropZone.addEventListener('drop', function (ev) {
        if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) return;
        ev.preventDefault();
        dropZone.classList.remove('dropping');
        importFiles(ev.dataTransfer.files);
      });
    }
    document.addEventListener('keydown', function (ev) {
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      // Ctrl+Z в поле ввода — нативная отмена текста; ячейки отчётности (.cell) остаются за глобальной историей.
      const nativeField = nativeUndoField();
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); openCmdk(); return; }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { if (nativeField) return; ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
      if (ev.key === 'Escape') {
        if (histClose(true)) return;
        if (!$('#reportFabMenu').hidden) { setReportMenu(false); const f = $('#reportFab'); if (f) f.focus(); return; }
        if (gridAnchor && ev.target.classList && ev.target.classList.contains('cell')) {
          ev.preventDefault(); ev.stopPropagation();
          gridAnchor = null; gridClear();
          return;
        }
        closeOverlays(); return;
      }
      if (ev.key === 'Tab' && trapTab(ev)) return;
      if ($('#cmdk').classList.contains('show')) {
        if (ev.key === 'ArrowDown') { ev.preventDefault(); S.cmdkSel = Math.min(S.cmdkItems.length - 1, S.cmdkSel + 1); renderCmdk($('#cmdkInput').value); }
        if (ev.key === 'ArrowUp') { ev.preventDefault(); S.cmdkSel = Math.max(0, S.cmdkSel - 1); renderCmdk($('#cmdkInput').value); }
        if (ev.key === 'Enter') { ev.preventDefault(); const it = S.cmdkItems[S.cmdkSel]; closeOverlays(); if (it) it.fn(); }
        return;
      }
      if (ev.target.id === 'asInput' && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); asSend(); return; }
      if (inField && gridKey(ev)) return;
      if (inField) return;
      if (ev.key === '?') { ev.preventDefault(); openKeys(); return; }
      if (ev.key === '/') { ev.preventDefault(); $('#sideSearch').focus(); }
      if (ev.key.toLowerCase() === 'n') newCompanyDialog();
      if (ev.key.toLowerCase() === 't') toggleTheme();
      if (/^[1-6]$/.test(ev.key)) setView(VIEWS[parseInt(ev.key, 10) - 1].id);
    });

    // Пункты меню «Правка» шлют событие: клик по меню ведёт себя как Ctrl+Z.
    document.addEventListener('app-undo', function () {
      if (nativeUndoField()) { try { document.execCommand('undo'); } catch (e) {} return; }
      undo();
    });
    document.addEventListener('app-redo', function () {
      if (nativeUndoField()) { try { document.execCommand('redo'); } catch (e) {} return; }
      redo();
    });

    // Полная перерисовка на каждый resize рвёт ввод в таблице и отчёт — перерисовываем только при смене раскладки.
    let layoutClass = window.innerWidth <= 900 ? 'narrow' : 'wide';
    window.addEventListener('resize', debounce(function () {
      L.readPalette();
      const cls = window.innerWidth <= 900 ? 'narrow' : 'wide';
      if (cls === layoutClass) return;
      layoutClass = cls;
      render();
    }, 220));
    // Прокрутка таблиц не всплывает, но перехват на скроллере до неё доходит.
    // Один слушатель на скроллер: он же обновляет подсказку таблиц и кнопку возврата.
    $('#workRoot').addEventListener('scroll', function () { syncTableHints(); syncReportFab(); }, { capture: true, passive: true });
    window.addEventListener('resize', function () { syncReportFab(); syncPanelState(); });
    syncPanelState();
    window.addEventListener('hashchange', function () {
      const v = location.hash.replace('#/', '');
      if (VIEWS.some(x => x.id === v) && v !== S.view) setView(v);
    });
  }

  function debounce(fn, ms) { let t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }

  // Одна запись значения в год: строка формы (code) или доп. показатель (extra).
  // null — «не заполнено»: ключ удаляется, а не пишется нулём.
  function setCell(year, field, key, val) {
    let bag = year.data;
    if (field === 'extra') bag = year.extra = year.extra || {};
    const before = bag[key];
    if (val === null) delete bag[key]; else bag[key] = val;
    if (before !== val) {
      journalAdd({ act: 'правка', note: year.year + ' · ' + key + ': ' +
        (before == null || before === '' ? '—' : before) + ' → ' + (val == null ? '—' : val) });
    }
  }

  // Число из ячейки — одно правило для ручного ввода и вставки: пробелы убираем,
  // запятая — десятичный разделитель. null — «не заполнено», undefined — не число.
  function cellNumber(raw) {
    const s = String(raw).replace(/\s/g, '').replace(',', '.');
    if (s === '' || s === '-') return null;
    const n = Number(s);
    return isFinite(n) ? n : undefined;
  }
  // Разбор выражения живёт в src/cellmath.js (window.FinCellMath): он не зависит
  // от DOM и покрыт юнит-тестами. Здесь — только запись результата в год.
  // Выражение считается при уходе из поля: в ячейке остаётся результат,
  // в истории — один шаг, как у обычной правки.
  function commitCell(el) {
    const c = active(); if (!c) return;
    if (cellNumber(el.value) !== undefined) return;   // число уже записано на вводе
    const yi = parseInt(el.dataset.yi, 10), code = el.dataset.code, extra = el.dataset.extra;
    const cur = code ? c.years[yi].data[code] : (c.years[yi].extra || {})[extra];
    const val = CM.expression(el.value, cur === undefined || cur === null ? null : cur);
    if (val === undefined) {
      // Молча отбрасывать ввод нельзя: в поле оставался текст, которого нет в
      // данных, и он исчезал при первой перерисовке формы. Возвращаем прежнее
      // значение и говорим, что именно не разобрали.
      const raw = el.value.trim();
      const wasEmpty = cur === undefined || cur === null;
      el.value = wasEmpty ? '' : cur;
      el.classList.toggle('blank', wasEmpty);
      // Пустого raw здесь не бывает: '' и '-' отсекает проверка числа выше.
      toast('Не понял «' + (raw.length > 28 ? raw.slice(0, 28) + '…' : raw) +
        '»: в ячейке прежнее значение. Можно число или выражение — 1200+300, *1,2', 'warn');
      return;
    }
    const key = yi + ':' + (code || extra);
    if (key !== lastEditedCell) { snapshot('правка отчётности'); lastEditedCell = key; }
    setCell(c.years[yi], code ? 'code' : 'extra', code || extra, val);
    el.value = val;
    el.classList.remove('blank');
    updateTotals();
  }
  // Вставка диапазона из Excel: строки разделены переводом строки, столбцы —
  // табуляцией. Значения раскладываются от активной ячейки, история — один шаг
  // на всю вставку. Одиночное значение не перехватываем: его разберёт обычный
  // ввод ячейки тем же правилом чисел.
  function pasteCells(ev) {
    const el = ev.target;
    if (!el.classList || !el.classList.contains('cell')) return;
    const buf = ev.clipboardData || window.clipboardData;
    const text = buf && buf.getData ? buf.getData('text') : '';
    if (!/[\t\n\r]/.test(text)) return;
    const c = active(); if (!c) return;
    const table = el.closest('table');
    const key = el.dataset.code ? 'code' : el.dataset.extra ? 'extra' : '';
    if (!table || !key) return;
    // Раскладка по видимым строкам: у итоговых строк и заголовков разделов полей
    // нет, их значения пропускаем — иначе блок ниже съезжал.
    const trs = Array.from(table.querySelectorAll('tr'));
    const inputsOf = tr => Array.from(tr.querySelectorAll('.cell[data-' + key + ']'));
    const start = el.closest('tr');
    const row0 = trs.indexOf(start), col0 = inputsOf(start).indexOf(el);
    if (row0 < 0 || col0 < 0) return;
    // Excel всегда добавляет перевод строки в конце буфера — это не значение.
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
    const plan = [];
    let skipped = 0;
    lines.forEach(function (line, r) {
      const tds = trs[row0 + r] ? inputsOf(trs[row0 + r]) : [];
      line.split('\t').forEach(function (raw, col) {
        const input = tds[col0 + col];
        const val = cellNumber(raw);
        if (!input || val === undefined) { skipped++; return; }
        plan.push({ input: input, val: val });
      });
    });
    // Это всё равно табличный блок: в одну ячейку сырой текст не вставляем.
    ev.preventDefault();
    if (!plan.length) { toast('В буфере нет чисел для вставки', 'info'); return; }
    snapshot('вставка из Excel');
    let filled = 0, cleared = 0;
    plan.forEach(function (p) {
      setCell(c.years[parseInt(p.input.dataset.yi, 10)], p.input.dataset.code ? 'code' : 'extra',
        p.input.dataset.code || p.input.dataset.extra, p.val);
      if (p.val === null) cleared++; else filled++;
    });
    lastEditedCell = '';
    REV++; save();
    renderMain();
    const d = plan[0].input.dataset;
    const f = $(d.code ? '.cell[data-code="' + d.code + '"][data-yi="' + d.yi + '"]'
      : '.cell[data-extra="' + d.extra + '"][data-yi="' + d.yi + '"]');
    if (f) f.focus();
    const parts = filled ? ['Вставлено ' + filled + ' ' + plural(filled, ['значение', 'значения', 'значений'])] : [];
    if (cleared) parts.push('очищено ' + cleared);
    if (skipped) parts.push('пропущено ' + skipped);
    toast(parts.join(' · '), filled ? 'good' : 'info');
  }
  /* ------------------------------------------ сетка форм: диапазон и клавиатура */
  // Выделение живёт в DOM и в снимок рабочего места не попадает: это способ
  // ввода, а не данные. Якорь — ячейка, с которой начинается прямоугольник;
  // сама переменная объявлена рядом с lastEditedCell.
  // Позиция ячейки — строка и колонка в матрице полей одной формы; строки без
  // полей («Итого», заголовки разделов) в матрицу не входят.
  function gridPos(el) {
    const table = el.closest('table');
    const field = el.dataset.code ? 'code' : el.dataset.extra ? 'extra' : '';
    if (!table || !field) return null;
    const sel = '.cell[data-' + field + ']';
    const grid = [];
    let row = -1, col = -1;
    Array.from(table.querySelectorAll('tr')).forEach(function (tr) {
      const cells = Array.from(tr.querySelectorAll(sel));
      if (!cells.length) return;
      const at = cells.indexOf(el);
      if (at >= 0) { row = grid.length; col = at; }
      grid.push(cells);
    });
    return col < 0 ? null : { grid: grid, row: row, col: col };
  }
  function gridCell(pos, row, col) {
    return (pos.grid[row] || [])[col] || null;
  }
  function gridClear() { $$('.cell.sel').forEach(el => el.classList.remove('sel')); }
  function gridPaint(from, to) {
    gridClear();
    const r0 = Math.min(from.row, to.row), r1 = Math.max(from.row, to.row);
    const c0 = Math.min(from.col, to.col), c1 = Math.max(from.col, to.col);
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const el = gridCell(from, row, col);
        if (el) el.classList.add('sel');
      }
    }
  }
  // Заполнить вниз/вправо: вниз колонка повторяет верхнюю ячейку диапазона,
  // вправо строка — левую. Вся операция — один шаг истории.
  function gridFill(axis) {
    const el = document.activeElement;
    if (!el || !el.classList.contains('cell')) return toast('Поставьте курсор в ячейку формы отчётности', 'info');
    const focus = gridPos(el);
    if (!focus) return;
    const down = axis === 'down';
    const from = gridAnchor || focus;   // без выделения работаем с одной ячейкой
    const r0 = Math.min(from.row, focus.row), r1 = Math.max(from.row, focus.row);
    const c0 = Math.min(from.col, focus.col), c1 = Math.max(from.col, focus.col);
    const one = r0 === r1 && c0 === c1;
    if (!down && c0 === c1 && !one) return toast('Для заполнения вправо выделите годы правее', 'info');
    // Одиночная ячейка берёт значение с края, как в Excel: Ctrl+D — сверху,
    // Ctrl+R — из прошлого года. Диапазон повторяет свою крайнюю строку (вниз)
    // или колонку (вправо).
    const srcRow = down && one ? r0 - 1 : r0;
    const srcCol = !down && one ? c0 - 1 : c0;
    if (srcRow < 0) return toast('Выше первой строки формы брать нечего', 'info');
    if (srcCol < 0) return toast('Левее первого года брать нечего', 'info');
    const firstRow = srcRow + 1;   // заполняем всё ниже источника
    const plan = [];
    if (down) {
      for (let col = c0; col <= c1; col++) {
        const cell = gridCell(focus, srcRow, col);
        const val = cell ? cellNumber(cell.value) : undefined;
        if (val == null) continue;   // пустая ячейка (в т.ч. с подсказкой) — не источник
        for (let row = firstRow; row <= r1; row++) plan.push({ input: gridCell(focus, row, col), val: val });
      }
    } else {
      for (let row = r0; row <= r1; row++) {
        const cell = gridCell(focus, row, srcCol);
        const val = cell ? cellNumber(cell.value) : undefined;
        if (val == null) continue;   // пустая ячейка (в т.ч. с подсказкой) — не источник
        for (let col = srcCol + 1; col <= c1; col++) plan.push({ input: gridCell(focus, row, col), val: val });
      }
    }
    if (!plan.length) return toast('Заполнять нечем: в ячейке-источнике нет числа', 'info');
    gridWrite(plan, down ? 'заполнение вниз' : (one ? 'заполнение из прошлого года' : 'заполнение вправо'));
  }
  // Запись без перерисовки: значения меняются на месте, поэтому курсор и выделение
  // остаются там же, а итоги и плашка баланса пересчитываются сразу.
  function gridWrite(plan, label) {
    const c = active();
    if (!c) return;
    snapshot(label);
    plan.forEach(function (p) {
      const el = p.input, code = el.dataset.code;
      setCell(c.years[parseInt(el.dataset.yi, 10)], code ? 'code' : 'extra', code || el.dataset.extra, p.val);
      el.value = p.val === null ? '' : p.val;
      el.classList.toggle('blank', p.val === null);
    });
    lastEditedCell = '';
    updateTotals(); REV++; save(); renderSidebar(); renderNav();
    toast(label.charAt(0).toUpperCase() + label.slice(1) + ': ' + plan.length + ' ' +
      plural(plan.length, ['ячейка', 'ячейки', 'ячеек']), 'good', { label: 'Отменить', fn: undo });
  }
  // Клавиатура в ячейках: Enter и ↑↓ ведут по строкам формы, ←→ двигают каретку
  // внутри числа и переходят к соседнему году на его краю; Shift растягивает
  // выделение, Ctrl+D/R заполняют его вниз и вправо; на одиночной ячейке
  // Ctrl+D берёт значение сверху, Ctrl+R — из прошлого года.
  function gridKey(ev) {
    const el = ev.target;
    if (!el.classList || !el.classList.contains('cell')) return false;
    if (ev.metaKey || ev.ctrlKey) {
      const k = ev.key.toLowerCase();
      if (k !== 'd' && k !== 'r') return false;
      ev.preventDefault();
      gridFill(k === 'd' ? 'down' : 'right');
      return true;
    }
    // Tab уводит курсор в следующее поле: старое выделение к нему не относится.
    if (ev.key === 'Tab') { gridAnchor = null; gridClear(); return false; }
    const pos = gridPos(el);
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
    const dRow = step ? step[0] : ev.key === 'Enter' ? (ev.shiftKey ? -1 : 1) : 0;
    const dCol = step ? step[1] : 0;
    if (!pos || (!dRow && !dCol)) return false;
    // Горизонтальная стрелка сначала двигает каретку внутри числа; с Shift она
    // всегда растягивает выделение, даже если текст ячейки выделен целиком.
    if (dCol && !ev.shiftKey) {
      const start = el.selectionStart, end = el.selectionEnd;
      if (start !== end || (dCol < 0 ? start > 0 : start < el.value.length)) return false;
    }
    const next = gridCell(pos, pos.row + dRow, pos.col + dCol);
    if (!next) return false;
    ev.preventDefault();
    if (ev.shiftKey && step) {
      gridAnchor = gridAnchor || pos;
      gridPaint(gridAnchor, gridPos(next));
    } else if (!ev.shiftKey) {
      gridAnchor = null; gridClear();
    }
    next.focus();
    next.select();
    return true;
  }
  function updateTotals() {
    const c = active(); if (!c) return;
    const norms = c.years.map(y => E.normalize(y.data));
    $$('[data-total]').forEach(function (td) {
      const parts = td.dataset.total.split('_');
      td.textContent = money(norms[parseInt(parts[1], 10)][parts[0]]);
    });
    const banner = $('#balanceBanner');
    if (banner) {
      const diffs = norms.map(n => n['1600'] - n['1700']);
      const bad = diffs.some(d => Math.abs(d) > 0.5);
      banner.className = 'balance-banner ' + (bad ? 'bad' : 'ok');
      banner.innerHTML = L.icon(bad ? 'warn' : 'check', 16, bad ? 'var(--red)' : 'var(--green)') +
        '<b>' + (bad ? 'Баланс не сходится' : 'Баланс сходится по всем годам') + '</b>' +
        diffs.map((d, i) => '<span style="font-family:var(--mono);color:var(--' + (Math.abs(d) > 0.5 ? 'red' : 'muted') + ')">' + c.years[i].year + ': ' + (Math.abs(d) < 0.5 ? '✓' : 'Δ ' + money(d)) + '</span>').join('') +
        (bad ? '<button class="btn sm" data-act="autobalance">Уравнять через стр. 1370</button>' : '') +
        '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">Значения в тыс. ₽ · отрицательные статьи вводите положительным числом — знак учтён в формуле</span>';
    }
    updateDeltas();
  }
  // Δ к прошлому году — подсказка, а не данные: живёт в DOM, пересчитывается
  // на вводе и после отмены, в год ничего не пишет.
  function updateDeltas() {
    const c = active(); if (!c) return;
    $$('.cell[data-yi]').forEach(function (input) {
      const span = input.nextElementSibling;          // Δ идёт сразу за полем
      if (!span || !span.classList.contains('cell-delta')) return;
      const yi = parseInt(input.dataset.yi, 10), code = input.dataset.code;
      const prev = prevNumber(c, yi, code ? 'code' : 'extra', code || input.dataset.extra);
      const cur = cellNumber(input.value);
      const diff = prev === null || cur === undefined || cur === null ? null : cur - prev;
      span.textContent = diff === null ? '' : signedMoney(diff);
      span.classList.toggle('up', diff !== null && diff > 0);
      span.classList.toggle('down', diff !== null && diff < 0);
    });
  }

  /* ==================================================================== СТАРТ */
  function boot() {
    document.documentElement.setAttribute('data-theme', S.params.theme);
    L.readPalette();
    asLoad();
    if (!load()) {
      S.companies = E.seedCompanies();
      S.activeId = S.companies[0].id;
      S.yearIdx = S.companies[0].years.length - 1;
    }
    const c = active();
    if (c) S.yearIdx = Math.min(S.yearIdx, c.years.length - 1);
    journalRead();
    mapRead();
    logRead();
    trashPurge();
    backupsLoad();
    idbOpen();
    const hashView = location.hash.replace('#/', '');
    if (VIEWS.some(v => v.id === hashView)) S.view = hashView;
    if (S.view === 'standards') S.ui.standard = 'ifrs';
    else if (S.view === 'statements') S.ui.standard = 'rsbu';
    bind();
    render();
    document.body.classList.add('ready');
    if (loadIssue) toast('Рабочее место не прочитано: ' + loadIssue + '. Загружены демо-данные, исходный снимок сохранён в резервной копии.', 'bad', { label: 'Скачать копию', fn: downloadBackup });
    if (loadDropped) toast(loadDroppedMessage(), 'warn', { label: 'Скачать копию', fn: downloadRawSnapshot });
    setTimeout(() => {
      const a = A();
      if (a) toast('Рабочее место готово: ' + S.companies.length + ' компаний, ' + a.methodologyCount + ' методик. Ctrl+K — быстрый поиск.', 'good');
    }, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
