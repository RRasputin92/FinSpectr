/* ==========================================================================
   ФинСпектр · интерфейс рабочего места аналитика
   ========================================================================== */
(function () {
  'use strict';
  const E = window.FinEngine, L = window.FinLib, FSN = window.FinSensitivity, SCEN = window.FinScenario, ASH = window.FinAssistant;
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
      dashRatio: 'ctl', structMode: 'pass', standard: 'rsbu', report: { charts: true, appendix: true, recs: true },
      mgmtDupont: { margin: 100, turn: 100, lev: 100 }, mgmtForecast: 'sales', mgmtMethod: 'trend', mgmtHorizon: 3
    },
    undo: [], redo: [], dragId: null, cmdkSel: 0, cmdkItems: []
  };
  S.params.scenario = scDefaults();
  let REV = 0;
  let lastEditedCell = ''; // ключ ячейки, для которой уже взят snapshot
  const memo = new Map();
  // Чувствительность дороже обычного анализа: сетка 5×5 и tornado — это
  // около сорока пересчётов, поэтому результат живёт до смены сценария.
  const sensMemo = new Map();

  const VIEWS = [
    { id: 'dashboard', name: 'Обзор', icon: 'grid' },
    { id: 'statements', name: 'Отчётность', icon: 'table' },
    { id: 'standards', name: 'РСБУ / МСФО', icon: 'book' },
    { id: 'economics', name: 'Экономика', icon: 'pulse' },
    { id: 'management', name: 'Управление', icon: 'sliders' },
    { id: 'ratios', name: 'Коэффициенты', icon: 'chart' },
    { id: 'risk', name: 'Риск-модели', icon: 'shield' },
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
  const clone = o => JSON.parse(JSON.stringify(o));

  function snapshot(label) {
    // Параметры тоже в снимке: иначе «сброс параметров» отменяется только формально.
    S.undo.push({ label: label, companies: clone(S.companies), activeId: S.activeId, yearIdx: S.yearIdx, params: clone(S.params) });
    if (S.undo.length > 40) S.undo.shift();
    S.redo.length = 0;
  }
  function undo() {
    if (!S.undo.length) return toast('Нечего отменять', 'info');
    const st = S.undo.pop();
    S.redo.push({ label: st.label, companies: clone(S.companies), activeId: S.activeId, yearIdx: S.yearIdx, params: clone(S.params) });
    S.companies = st.companies; S.activeId = st.activeId; S.yearIdx = st.yearIdx;
    if (st.params) S.params = st.params;
    lastEditedCell = '';
    REV++; save(); render(); toast('Отменено: ' + st.label, 'good');
  }
  function redo() {
    if (!S.redo.length) return toast('Нечего повторять', 'info');
    const st = S.redo.pop();
    S.undo.push({ label: st.label, companies: clone(S.companies), activeId: S.activeId, yearIdx: S.yearIdx, params: clone(S.params) });
    S.companies = st.companies; S.activeId = st.activeId; S.yearIdx = st.yearIdx;
    if (st.params) S.params = st.params;
    lastEditedCell = '';
    REV++; save(); render(); toast('Повторено: ' + st.label, 'good');
  }

  let saveTimer = null;
  let ratioSearchTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 220);
  }
  function saveNow() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        companies: S.companies, params: S.params, activeId: S.activeId,
        savedViews: S.ui.savedViews, view: S.view, yearIdx: S.yearIdx
      }));
    } catch (e) { /* приватный режим — работаем в памяти */ }
  }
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
    p.theme = src.theme === 'light' ? 'light' : 'dark';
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
      return true;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------- анализ с кэшем */
  // Пересчёт года под сценарий — в модуле, чтобы его можно было проверять
  // золотыми числами без DOM. Параметры и сценарий берутся из состояния.
  function effective(co, idx, scenario) {
    return SCEN.effective(co, idx, S.params, scenario || S.params.scenario);
  }
  function analysisFor(co, idx) {
    if (!co) return null;
    const key = co.id + '|' + REV + '|' + idx + '|' + paramsSig();
    if (memo.has(key)) return memo.get(key);
    if (memo.size > 120) memo.clear();
    const a = E.analyze(effective(co, idx), S.params);
    memo.set(key, a);
    return a;
  }
  const A = () => { const c = active(); return c ? analysisFor(c, Math.min(S.yearIdx, c.years.length - 1)) : null; };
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
    const el = document.createElement('div');
    el.className = 'toast tone-' + (tone || 'info');
    el.innerHTML = '<span>' + L.icon(tone === 'bad' ? 'warn' : tone === 'good' ? 'check' : 'info', 15) + '</span><span>' + h(msg) + '</span>' +
      (action ? '<button class="t-act">' + h(action.label) + '</button>' : '');
    if (action) el.querySelector('.t-act').addEventListener('click', () => { action.fn(); dismiss(); });
    wrap.appendChild(el);
    const timer = setTimeout(dismiss, action ? 8000 : 3600);
    function dismiss() { clearTimeout(timer); el.classList.add('out'); setTimeout(() => el.remove(), 280); }
    return dismiss;
  }

  /* ============================================================ НАВИГАЦИЯ */
  function renderNav() {
    $('#navTabs').innerHTML = VIEWS.map(v => {
      const a = A();
      let cnt = '';
      if (v.id === 'ratios' && a) cnt = '<span class="cnt">' + a.rows.length + '</span>';
      if (v.id === 'risk' && a) cnt = '<span class="cnt">' + a.models.length + '</span>';
      return '<button class="nav-tab" role="tab" data-act="view" data-view="' + v.id + '" aria-selected="' + (S.view === v.id) + '">' +
        L.icon(v.icon, 15) + v.name + cnt + '</button>';
    }).join('');
    $('#mobileTabs').innerHTML = VIEWS.map(v => '<button class="nav-tab" data-act="view" data-view="' + v.id + '" aria-selected="' + (S.view === v.id) + '">' + L.icon(v.icon, 14) + v.name + '</button>').join('');
    $('#themeBtn').innerHTML = L.icon(S.params.theme === 'dark' ? 'sun' : 'moon', 16);
  }

  /* ============================================================== САЙДБАР */
  function filtered() {
    const q = S.ui.search.trim().toLowerCase();
    let list = S.companies.filter(c => {
      if (S.ui.industry !== 'all' && c.industry !== S.ui.industry) return false;
      if (q && !(c.name.toLowerCase().includes(q) || c.inn.includes(q) || (c.tags || []).join(' ').toLowerCase().includes(q) || (c.note || '').toLowerCase().includes(q) || (c.region || '').toLowerCase().includes(q))) return false;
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
      return '<button class="view-pill' + (on ? ' active' : '') + '" data-act="apply-view" data-id="' + v.id + '">' + h(v.name) +
        (v.fixed ? '' : '<span class="x" data-act="del-view" data-id="' + v.id + '">×</span>') + '</button>';
    }).join('') + '<button class="view-pill" data-act="save-view">' + L.icon('plus', 12) + ' вид</button>';

    $('#bulkBar').innerHTML = sel.length ? '<div class="bulk-bar">' +
      '<div class="bulk-count"><b>' + sel.length + '</b> выбрано</div>' +
      '<div class="bulk-actions">' +
      '<button class="btn sm ghost" data-act="bulk-export">' + L.icon('download', 13) + 'CSV</button>' +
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
        '<div><div class="co-name">' + (S.ui.sort === 'manual' ? '<span class="grip" title="Перетащите для сортировки">' + L.icon('drag', 12) + '</span>' : '') + h(c.name) +
        '<button class="star' + (c.starred ? ' on' : '') + '" data-act="star" data-id="' + c.id + '" title="В избранное" aria-label="В избранное: ' + h(c.name) + '" aria-pressed="' + !!c.starred + '">' + L.icon('star', 12) + '</button></div>' +
        '<div class="co-meta">ИНН ' + h(c.inn) + ' · ' + h((E.IND_BY_ID[c.industry] || {}).name || '') + '</div>' +
        '<div class="co-tags">' + (c.tags || []).slice(0, 3).map(t => '<span class="tag">' + h(t) + '</span>').join('') + '</div></div>' +
        '<div class="co-right"><span class="rating-pill r-' + zoneColor + '">' + a.ratingScore + ' ' + a.rating.code + '</span>' +
        L.spark(rev, P()[zoneColor] || P().cyan, 62, 20) +
        '<button class="icon-btn" style="width:24px;height:24px;border-radius:7px" data-act="drawer" data-id="' + c.id + '" title="Карточка" aria-label="Карточка компании: ' + h(c.name) + '">' + L.icon('sliders', 12) + '</button></div>' +
        '</div>';
    }).join('') : '<div class="empty">' + L.icon('search', 34) + '<h3>Ничего не найдено</h3><p>Измените поисковый запрос или фильтры.</p><button class="btn sm" data-act="clear-filters">Сбросить фильтры</button></div>';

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
      [['shares', 'в долях (0…1) — классическая запись'], ['percent', 'в процентах (×100) — чувствительнее']].map(o => '<option value="' + o[0] + '"' + (p.fedorovaScale === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>' +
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
      const col = r.status === 'good' ? 'green' : r.status === 'warn' ? 'amber' : r.status === 'bad' ? 'red' : 'dim';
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
    const prev = ctxs.length > 1 ? ctxs[ctxs.length - 2] : null;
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

    return '' +
      '<section class="hero">' +
      '<div class="hero-grid"><div>' +
      '<div class="eyebrow"><span class="pulse"></span> Аналитическая сессия · ' + h(c.form || 'ООО') + ' · ' + years[0] + '–' + years[years.length - 1] +
      (scActive() ? ' · <span style="color:var(--amber)">СЦЕНАРИЙ</span>' : '') + '</div>' +
      '<h1>' + h(c.name) + '</h1>' +
      '<div class="hero-meta"><span>ИНН <b>' + h(c.inn) + '</b></span><span>' + h((E.IND_BY_ID[c.industry] || {}).name || '') + '</span><span>' + h(c.region || '') + '</span>' +
      '<span>Методик в расчёте: <b>' + a.methodologyCount + '</b></span><span>Реальный рост выручки: <b>' + (realGrowth === null ? '—' : fmt(realGrowth, 1) + ' %') + '</b></span>' +
      '<span title="' + (a.completeness.assumed.length ? 'Не заполнено и принято за ноль: ' + h(a.completeness.assumed.join(', ')) : 'Все вводимые строки заполнены явно') + '">Полнота данных: <b' + (a.completeness.criticalMissing.length ? ' style="color:var(--amber)"' : '') + '>' + a.completeness.filled + '/' + a.completeness.total + '</b>' + (a.completeness.criticalMissing.length ? ' · ' + a.completeness.partial + ' без оценки' : '') + '</span></div>' +
      '<div class="year-chips">' + c.years.map((y, i) => '<button class="year-chip" data-act="year" data-idx="' + i + '" aria-pressed="' + (i === S.yearIdx) + '">' + y.year + '</button>').join('') + '</div>' +
      '<div class="hero-actions">' +
      '<button class="btn primary" data-act="view" data-view="report">' + L.icon('doc', 15) + 'Сформировать отчёт</button>' +
      '<button class="btn" data-act="export-docx">' + L.icon('download', 15) + 'Word .docx</button>' +
      '<button class="btn" data-act="view" data-view="statements">' + L.icon('table', 15) + 'Ввести отчётность</button>' +
      '<button class="btn ghost" data-act="drawer" data-id="' + c.id + '">' + L.icon('sliders', 15) + 'Карточка</button>' +
      '</div></div>' +
      '<div class="gauge-wrap"><div class="gauge">' + L.gauge({ value: a.ratingScore, color: P()[a.rating.color] }) +
      '<div class="gauge-center"><div class="gauge-score" style="color:var(--' + a.rating.color + ')">' + a.ratingScore + '</div><div class="gauge-label">' + h(a.rating.code) + ' · ' + h(a.rating.label) + '</div></div></div>' +
      '<div class="gauge-side">' +
      '<div class="verdict"><div class="k">Класс платёжеспособности</div><div class="v">' + h(a.donor.partial ? 'нет данных — не заполнены строки' : a.donor.name) + '</div></div>' +
      '<div class="verdict"><div class="k">Модели банкротства</div><div class="v" style="color:var(--' + (rs.bad > 3 ? 'red' : 'green') + ')">' +
      (rs.full.length ? rs.bad + ' из ' + rs.full.length + ' за риск' : 'нет данных') + (rs.skipped ? ' · ' + rs.skipped + ' без данных' : '') + '</div></div>' +
      '<div class="verdict"><div class="k">Отклонений от норм</div><div class="v">' + a.rows.filter(r => r.status === 'bad').length + ' критических · ' + a.rows.filter(r => r.status === 'warn').length + ' пограничных</div></div>' +
      // Балл нормируется на сумму весов фактически оценённых групп.
      '<div class="verdict"><div class="k">База рейтинга</div><div class="v"' +
      (a.ratingProvisional ? ' style="color:var(--amber)"' : '') +
      (a.ratingDroppedGroups.length ? ' title="Не оценены группы: ' + h(a.ratingDroppedGroups.join(', ')) + '"' : '') + '>' +
      Math.round(a.weightCoverage * 100) + ' % весов' + (a.ratingProvisional ? ' · предварительный' : '') + '</div></div>' +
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
    const a = analysisFor(c, idx);
    const years = c.years.map(y => y.year);
    const norms = c.years.map(y => E.normalize(y.data || {}));
    const ctxs = a.ctxs;
    const pad = S.params.density === 'compact' ? '5px 9px' : S.params.density === 'wide' ? '11px 13px' : '8px 11px';
    const sec = STMT_SECTIONS.some(s => s.id === S.ui.stmtSection) ? S.ui.stmtSection : 'p1';
    const num = v => v === null || v === undefined || !isFinite(v) ? '—' : money(v);
    const pctCell = v => v === null || v === undefined || !isFinite(v) ? '—' : fmt(v, 1) + ' %';
    // Пустая ячейка = «не заполнено», а не ноль: 0 пользователь вводит явно.
    const inputVal = v => (v === undefined || v === null || v === '' ? '' : v);

    function rowHtml(l) {
      const isSum = !!l.sum;
      const cls = l.grand ? 'grand-row' : (l.total ? 'tot-row' : '');
      return '<tr class="' + cls + '"><td style="padding:' + pad + '">' + (isSum ? '' : '<span style="color:var(--dim);font-family:var(--mono);font-size:11px;margin-right:7px">' + l.code + '</span>') + h(l.label) + '</td>' +
        c.years.map(function (y, i) {
          const v = norms[i][l.code];
          if (isSum) return '<td class="num" style="padding:' + pad + '" data-total="' + l.code + '_' + i + '">' + money(v) + '</td>';
          const rawV = y.data[l.code];
          return '<td style="padding:2px 4px"><input class="cell' + (l.neg ? ' neg' : '') + (inputVal(rawV) === '' ? ' blank' : '') + '" inputmode="decimal" data-code="' + l.code + '" data-yi="' + i + '" placeholder="0" value="' + inputVal(rawV) + '" aria-label="' + h(l.label) + ' ' + y.year + '"></td>';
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
        c.years.map((y, i) => '<td style="padding:2px 4px"><input class="cell' + (inputVal((y.extra || {})[x.key]) === '' ? ' blank' : '') + '" inputmode="decimal" data-extra="' + x.key + '" data-yi="' + i + '" placeholder="0" value="' + inputVal((y.extra || {})[x.key]) + '"></td>').join('') + '</tr>').join('') +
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

    return '<div class="toolbar">' +
      '<button class="btn sm" data-act="add-year">' + L.icon('plus', 13) + 'Год</button>' +
      '<button class="btn sm" data-act="copy-year">' + L.icon('copy', 13) + 'Копировать ' + (c.years[idx] ? c.years[idx].year : '') + '</button>' +
      '<button class="btn sm" data-act="del-year"' + (c.years.length < 2 ? ' disabled' : '') + '>' + L.icon('trash', 13) + 'Удалить год</button>' +
      '<div class="sep"></div>' +
      '<button class="btn sm" data-act="import-xml">' + L.icon('upload', 13) + 'Импорт XML ФНС</button>' +
      '<button class="btn sm" data-act="import-csv">' + L.icon('upload', 13) + 'CSV</button>' +
      '<button class="btn sm" data-act="import-xlsx" title="' + XLSX_TIP + '">' + L.icon('upload', 13) + 'Импорт Excel</button>' +
      '<button class="btn sm ghost" data-act="sample-xml">' + L.icon('download', 13) + 'Образец XML</button>' +
      '<button class="btn sm ghost" data-act="export-stmt-csv">' + L.icon('download', 13) + 'Шаблон CSV</button>' +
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

    return '<div class="toolbar">' +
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
    lines.push(a.company.name + ' · ' + a.last.year + ' · рейтинг ' + a.ratingScore + ' / 100 (' + a.rating.label + ')' +
      (a.ratingProvisional ? ' · предварительный, на ' + Math.round(a.weightCoverage * 100) + ' % весов' : ''));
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
      const col = r.status === 'good' ? 'green' : r.status === 'warn' ? 'amber' : r.status === 'bad' ? 'red' : 'dim';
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
  const modelFmt = m => m.partial ? '—' : fmt(m.value, m.unit === '%' ? 1 : 3);
  // Вопрос о модели: формула, итог, зона и вклад каждого фактора — ровно то,
  // что видно на карточке, плюс вопрос о смысле результата.
  function riskAsk(a, m) {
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
      '<div style="color:var(--' + (a.ratingProvisional ? 'amber' : 'muted') + ');font-size:12px">база: ' + Math.round(a.weightCoverage * 100) + ' % весов' +
      (a.ratingProvisional ? ' · класс предварительный' : '') + '</div></div></div>' +
      [0, 1, 2].map(z => '<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px"><span style="color:var(--' + zoneColor[z] + ')">' + zoneName[z] + '</span><b style="font-family:var(--mono)">' + votes[z] + '</b></div>' +
        '<div class="meter" style="--gc:var(--' + zoneColor[z] + ')"><i style="width:' + (votes[z] / (full.length || 1) * 100) + '%"></i></div></div>').join('') +
      '<div class="hint-box" style="margin-top:12px">Интегральный балл = 80 % нормированных коэффициентов (веса настраиваются) + 20 % голосов моделей банкротства. Отрицательные чистые активы ограничивают балл 22 пунктами, убыток отчётного года — 48.' +
      (rs.skipped ? ' ' + rs.skipped + ' моделей' + (dn.partial ? ' и класс ДН' : '') + ' не голосуют: не заполнены строки.' : (dn.partial ? ' Класс ДН не голосует: не заполнены строки.' : '')) +
      (a.ratingProvisional
        ? ' Класс предварительный: балл посчитан на ' + Math.round(a.weightCoverage * 100) + ' % весов, не оценены группы ' + h(a.ratingDroppedGroups.join(', ')) + '.'
        : ' Балл посчитан на ' + Math.round(a.weightCoverage * 100) + ' % весов групп.') + '</div>' +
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
  function buildReport(a, opts) {
    const c = a.company, last = a.last, years = a.ctxs.map(x => x.year);
    const B = [];
    const RP = L.PAL_LIGHT; // графики отчёта всегда на светлой «бумаге»
    const toneHex = { good: '12864F', warn: 'A66A05', bad: 'C42B45' };
    const cell = (t, tone, b) => ({ t: t, tone: tone, color: tone ? toneHex[tone] : undefined, b: b });
    const now = new Date();
    const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
    // Риск-часть отчёта опирается только на модели с полными данными.
    const rs = riskStats(a);

    B.push({ type: 'title', company: c, years: years, date: dateStr });
    B.push({ type: 'h2', text: 'Резюме' });
    B.push({
      type: 'callout', tone: a.rating.zone === 2 ? 'good' : a.rating.zone === 1 ? 'warn' : 'bad',
      text: 'Интегральная оценка финансового состояния — ' + a.ratingScore + ' из 100 (' + a.rating.label + ', условный рейтинг ' + a.rating.code + '). ' +
        (a.ratingProvisional
          ? 'Класс предварительный: балл посчитан на ' + Math.round(a.weightCoverage * 100) + ' % весов, не оценены группы ' + a.ratingDroppedGroups.join(', ') + '. '
          : 'Балл посчитан на ' + Math.round(a.weightCoverage * 100) + ' % весов групп. ') +
        (a.donor.partial ? 'Класс платёжеспособности не определён: не заполнены строки.' : a.donor.name + '.') +
        ' По ' + rs.bad + ' из ' + rs.full.length + ' моделей с полными данными вероятность банкротства высокая.' +
        (rs.skipped ? ' ' + rs.skipped + ' моделей не оценены и не голосуют за рейтинг.' : '') +
        (a.completeness.criticalMissing.length
          ? ' Оценка предварительная: не заполнено ' + a.completeness.criticalMissing.length + ' строк, ' + a.completeness.partial + ' коэффициентов оставлены без оценки.'
          : '')
    });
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
    B.push({ type: 'p', text: 'Анализ выполнен по данным бухгалтерской отчётности ' + c.name + ' (ИНН ' + c.inn + ', ' + (E.IND_BY_ID[c.industry] || {}).name + ') за ' + years.join(', ') + ' годы. Все суммы приведены в ' + moneyU() + '. Расчёт выполнен по ' + a.methodologyCount + ' методикам, включая ' + E.RATIOS.length + ' финансовых коэффициентов и ' + a.models.length + ' моделей прогнозирования несостоятельности.' });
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

  function reportHtml(B) {
    return B.map(function (b) {
      switch (b.type) {
        case 'title':
          return '<div class="doc-head"><div><div style="font-family:var(--mono);font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;color:#7A6A4F">Аналитический отчёт</div>' +
            '<h1>Финансовое состояние<br>' + h(b.company.name) + '</h1>' +
            '<div style="font-family:var(--sans);font-size:12.5px;color:#55606F;margin-top:6px">' + h((E.IND_BY_ID[b.company.industry] || {}).name || '') + ' · период ' + b.years[0] + '–' + b.years[b.years.length - 1] + '</div></div>' +
            '<div class="doc-meta">ИНН ' + h(b.company.inn) + '<br>' + h(b.company.region || '') + '<br>Дата: ' + h(b.date) + '<br>Система: ФинСпектр 1.0</div></div>';
        case 'h2': return '<h2 class="reveal">' + h(b.text) + '</h2>';
        case 'h3': return '<h3 class="reveal">' + h(b.text) + '</h3>';
        case 'p': return '<p class="reveal">' + h(b.text) + '</p>';
        case 'small': return '<p class="reveal" style="font-size:11px;color:#6B7280;font-family:var(--sans);margin-top:22px">' + h(b.text) + '</p>';
        case 'callout': return '<div class="p-callout ' + (b.tone || '') + ' reveal">' + h(b.text) + '</div>';
        case 'list': return '<ul class="reveal" style="font-family:var(--sans);font-size:12.6px">' + b.items.map(i => '<li style="margin-bottom:7px">' + h(i) + '</li>').join('') + '</ul>';
        case 'table':
          return '<div style="overflow-x:auto" class="reveal"><table><thead><tr>' + b.rows[0].map(c => '<th>' + h(typeof c === 'object' ? c.t : c) + '</th>').join('') + '</tr></thead><tbody>' +
            b.rows.slice(1).map(r => '<tr' + (r[0] && r[0].b ? ' class="p-total"' : '') + '>' + r.map(c => {
              const o = typeof c === 'object' ? c : { t: c };
              return '<td class="' + (o.tone ? 'p-' + o.tone : '') + '">' + h(o.t) + '</td>';
            }).join('') + '</tr>').join('') + '</tbody></table></div>';
        case 'image': return '<figure class="reveal" style="margin:14px 0">' + b.svg + '<figcaption style="font-family:var(--sans);font-size:11px;color:#6B7280;text-align:center;margin-top:6px">' + h(b.caption || '') + '</figcaption></figure>';
        case 'pagebreak': return '<div style="height:1px;background:#D8CFBC;margin:26px 0"></div>';
        default: return '';
      }
    }).join('');
  }

  function viewReport() {
    const a = A(); if (!a) return emptyState();
    const B = buildReport(a, S.ui.report);
    return '<div class="toolbar">' +
      '<button class="btn primary" data-act="export-docx">' + L.icon('download', 15) + 'Скачать .docx</button>' +
      '<button class="btn" data-act="print">' + L.icon('print', 15) + 'Печать / PDF</button>' +
      '<button class="btn" data-act="export-csv">' + L.icon('table', 15) + 'Коэффициенты CSV</button>' +
      '<button class="btn" data-act="export-json">' + L.icon('download', 15) + 'Проект JSON</button>' +
      '<div class="sep"></div>' +
      '<div class="chips" style="margin:0">' +
      [['charts', 'Графики'], ['appendix', 'Приложение А'], ['recs', 'Рекомендации']].map(o =>
        '<button class="chip" data-act="report-opt" data-o="' + o[0] + '" aria-pressed="' + S.ui.report[o[0]] + '">' + o[1] + '</button>').join('') +
      '</div>' +
      '<span style="margin-left:auto;color:var(--dim);font-size:11.5px">' + B.filter(b => b.type === 'table').length + ' таблиц · ' + B.filter(b => b.type === 'image').length + ' графиков</span>' +
      '</div>' +
      '<div class="report-shell"><article class="paper" id="paper">' + reportHtml(B) + '</article></div>';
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
  // Что модель знает о компании: рейтинг и ключевые показатели активного периода.
  function asContext() {
    const a = A();
    if (!a) return 'Активная компания не выбрана: в рабочем месте нет данных отчётности.';
    const c = a.company;
    return [
      'Активная компания: ' + c.name + (c.inn ? ' (ИНН ' + c.inn + ')' : ''),
      'Отрасль: ' + ((E.IND_BY_ID[c.industry] || {}).name || 'не указана') + '. Годы: ' + a.ctxs.map(x => x.year).join(', ') + '.',
      'Показатели в ' + L.unitName('thous', units()) + ': ' + a.ctxs.map(x =>
        x.year + ' — выручка ' + money(x.sales) + ', чистая прибыль ' + money(x.np) +
        ', активы ' + money(x.A) + ', собственный капитал ' + money(x.E)).join('; ') + '.',
      'Интегральный рейтинг: ' + a.ratingScore + ' из 100 (' + a.rating.label + '), база — ' + Math.round(a.weightCoverage * 100) + ' % весов групп' +
        (a.ratingProvisional ? '; класс предварительный, не оценены: ' + a.ratingDroppedGroups.join(', ') : '') + '.',
      'Полнота отчётности за ' + a.last.year + ': заполнено ' + a.completeness.filled + ' из ' + a.completeness.total + ' вводимых строк' +
        (a.completeness.assumed.length
          ? '; не заполнено и принято за ноль: ' + a.completeness.missingLabels.slice(0, 8).join('; ') +
            (a.completeness.missingLabels.length > 8 ? ' и ещё ' + (a.completeness.missingLabels.length - 8) : '')
          : '; пропусков нет') + '.',
      (a.completeness.partial
        ? 'Без оценки из-за пропусков: ' + a.completeness.partial + ' коэффициентов. Их значения не называй и напоминай, что данные неполные.'
        : 'Все коэффициенты рассчитаны на заполненных строках.')
    ].join('\n');
  }
  function asSystem() {
    return 'Ты — ассистент финансового аналитика в приложении «ФинСпектр». Отвечай по-русски, кратко и по делу, ' +
      'опираясь на данные ниже. Не выдумывай цифры: если показателя нет — скажи, что его нужно ввести в отчётность.\n\n' + asContext();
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
      '</div>';
    return '<div class="as-shell">' +
      '<div class="card as-head"><div class="as-head-l">' +
      '<span class="as-badge">' + L.icon('sparkle', 16) + '</span>' +
      '<div><div class="as-title">Ассистент</div><div class="as-status" title="' + (AS.latency !== null ? 'Ответ сервера модели: ' + AS.latency + ' мс' : 'Сервер модели ещё не проверен') + '"><i class="as-dot ' + (AS.status === 'ok' ? 'on' : AS.status === 'error' ? 'err' : AS.status === 'check' ? 'warn' : '') + '"></i>' + h(asStatus()) + '</div></div>' +
      '</div><div class="as-head-r">' +
      (AS.status === 'ok' ? '<button class="btn sm ghost" data-act="as-setup">' + L.icon('sliders', 13) + (AS.setup ? 'Скрыть настройки' : 'Настройки') + '</button>' : '') +
      (AS.messages.length ? '<button class="btn sm ghost" data-act="as-clear">' + L.icon('trash', 13) + 'Очистить</button>' : '') +
      '</div></div>' +
      (AS.setup || AS.status !== 'ok' ? asSetupHtml() : '') +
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
  let rafId = null;
  function scheduleRender() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () { rafId = null; renderSidebar(); renderMain(); });
  }
  function renderMain() {
    L.TIPS.length = 0;
    const el = $('#work');
    const map = { dashboard: viewDashboard, statements: viewStatements, standards: viewStandards, economics: viewEconomics, management: viewManagement, ratios: viewRatios, risk: viewRisk, report: viewReport, assistant: viewAssistant };
    el.innerHTML = '<div class="view active" id="view-' + S.view + '">' + (map[S.view] || viewDashboard)() + '</div>';
    if (S.view === 'report') revealInit();
    if (S.view === 'assistant') asScroll();
    const scroller = $('#workRoot');
    scroller.scrollTop = S.view === 'report' ? scroller.scrollTop : 0;
  }
  function render(opts) {
    document.documentElement.setAttribute('data-theme', S.params.theme);
    L.readPalette();
    renderNav(); renderSidebar(); renderMain();
    if (!opts || opts.params !== false) renderParams();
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
    S.view = v; save();
    render({ params: false });
    $('#workRoot').scrollTop = 0;
    if (location.hash !== '#/' + v) history.replaceState(null, '', '#/' + v);
    closeMobilePanels();
    // opts.quiet — вход по кнопке «Объяснить»: вопрос уходит сразу, без опроса.
    if (v === 'assistant' && prev !== v && !(opts && opts.quiet)) asRefresh();
  }
  function closeMobilePanels() { $('#sidebar').classList.remove('show'); $('#params').classList.remove('show'); }

  function selectCompany(id) {
    S.activeId = id;
    const c = active();
    S.yearIdx = c ? c.years.length - 1 : 0;
    save(); render();
    closeMobilePanels();
  }

  function openDrawer(id) {
    const c = S.companies.find(x => x.id === id); if (!c) return;
    const a = analysisFor(c, c.years.length - 1);
    $('#drawerTitle').textContent = c.name;
    $('#drawerSub').textContent = 'ИНН ' + c.inn + ' · ' + c.years.length + ' ' + plural(c.years.length, ['период', 'периода', 'периодов']);
    $('#drawerBody').innerHTML =
      '<div style="display:flex;gap:12px;align-items:center;margin-bottom:16px;padding:12px;border-radius:14px;background:var(--surface-2);border:1px solid var(--line)">' +
      '<div style="font:700 32px/1 var(--mono);color:var(--' + a.rating.color + ')">' + a.ratingScore + '</div>' +
      '<div><div style="font-weight:650">' + h(a.rating.label) + ' · ' + a.rating.code + '</div><div style="font-size:12px;color:var(--muted)">' + h(a.donor.name) + '</div></div>' +
      '<div style="margin-left:auto">' + L.spark(a.ctxs.map(x => x.sales), P()[a.rating.color], 90, 30) + '</div></div>' +
      '<div class="form-row"><label>Наименование</label><input id="dName" value="' + h(c.name) + '"></div>' +
      '<div class="form-2"><div class="form-row"><label>ИНН</label><input id="dInn" value="' + h(c.inn) + '" inputmode="numeric"></div>' +
      '<div class="form-row"><label>Форма</label><select id="dForm">' + ['ООО', 'АО', 'ПАО', 'ИП', 'ГУП', 'НКО'].map(f => '<option' + (c.form === f ? ' selected' : '') + '>' + f + '</option>').join('') + '</select></div></div>' +
      '<div class="form-2"><div class="form-row"><label>Отрасль</label><select id="dIndustry">' + E.INDUSTRIES.map(i => '<option value="' + i.id + '"' + (c.industry === i.id ? ' selected' : '') + '>' + h(i.name) + '</option>').join('') + '</select></div>' +
      '<div class="form-row"><label>Регион</label><input id="dRegion" value="' + h(c.region || '') + '"></div></div>' +
      '<div class="form-row"><label>Теги (через запятую)</label><input id="dTags" value="' + h((c.tags || []).join(', ')) + '"></div>' +
      '<div class="form-row"><label>Заметка аналитика</label><textarea id="dNote">' + h(c.note || '') + '</textarea></div>' +
      '<div class="form-row"><label>Периоды</label><div style="display:flex;gap:6px;flex-wrap:wrap">' +
      c.years.map((y, i) => '<span class="tag" style="font-family:var(--mono)">' + y.year + ' · выручка ' + money(E.normalize(y.data)['2110']) + '</span>').join('') + '</div></div>' +
      '<div class="hint-box">Изменения применяются сразу после нажатия «Сохранить». Удаление компании можно отменить в течение 8 секунд или через Ctrl+Z.</div>';
    $('#drawerFoot').innerHTML =
      '<button class="btn primary" data-act="drawer-save" data-id="' + c.id + '">' + L.icon('check', 14) + 'Сохранить</button>' +
      '<button class="btn" data-act="dup-co" data-id="' + c.id + '">' + L.icon('copy', 14) + 'Дублировать</button>' +
      '<button class="btn" data-act="export-one" data-id="' + c.id + '">' + L.icon('download', 14) + 'JSON</button>' +
      '<button class="btn danger" data-act="del-co" data-id="' + c.id + '">' + L.icon('trash', 14) + 'Удалить</button>';
    $('#drawer').classList.add('show'); $('#scrim').classList.add('show');
  }
  function closeOverlays() {
    $('#drawer').classList.remove('show'); $('#scrim').classList.remove('show');
    $('#modal').classList.remove('show'); $('#cmdk').classList.remove('show');
  }

  function modal(title, sub, body, foot) {
    $('#modalTitle').textContent = title; $('#modalSub').textContent = sub || '';
    $('#modalBody').innerHTML = body; $('#modalFoot').innerHTML = foot;
    $('#modal').classList.add('show'); $('#scrim').classList.add('show');
    const f = $('#modalBody input, #modalBody select'); if (f) setTimeout(() => f.focus(), 120);
  }

  function newCompanyDialog() {
    modal('Новая компания', 'Заполните реквизиты — отчётность можно ввести вручную или импортировать из XML ФНС.',
      '<div class="form-row"><label>Наименование</label><input id="nName" placeholder="Например, Северный завод"></div>' +
      '<div class="form-2"><div class="form-row"><label>ИНН</label><input id="nInn" placeholder="10 или 12 цифр" inputmode="numeric"></div>' +
      '<div class="form-row"><label>Форма</label><select id="nForm"><option>ООО</option><option>АО</option><option>ПАО</option><option>ИП</option></select></div></div>' +
      '<div class="form-2"><div class="form-row"><label>Отрасль</label><select id="nIndustry">' + E.INDUSTRIES.map(i => '<option value="' + i.id + '">' + h(i.name) + '</option>').join('') + '</select></div>' +
      '<div class="form-row"><label>Регион</label><input id="nRegion" placeholder="Москва"></div></div>' +
      '<div class="form-2"><div class="form-row"><label>Первый год</label><input id="nYear" type="number" value="2023"></div>' +
      '<div class="form-row"><label>Количество периодов</label><input id="nCount" type="number" value="3" min="1" max="8"></div></div>' +
      '<div class="form-row"><label>Стартовые данные</label><select id="nTemplate"><option value="empty">Пустые формы</option><option value="demo">Типовой пример по отрасли</option><option value="copy">Копия текущей компании</option></select></div>',
      '<button class="btn ghost" data-act="close">Отмена</button><button class="btn primary" data-act="create-co">' + L.icon('plus', 14) + 'Создать</button>');
  }

  function createCompany() {
    const name = ($('#nName').value || '').trim() || 'Новая компания';
    const inn = ($('#nInn').value || '').replace(/\D/g, '') || String(Math.floor(1e9 + Math.random() * 8e9));
    const industry = $('#nIndustry').value, region = $('#nRegion').value.trim(), form = $('#nForm').value;
    const y0 = parseInt($('#nYear').value, 10) || 2023, n = Math.max(1, Math.min(8, parseInt($('#nCount').value, 10) || 3));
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
    const names = S.companies.filter(c => ids.includes(c.id)).map(c => c.name);
    snapshot('удаление: ' + names.join(', '));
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
  function importXml() {
    pickFile('.xml', function (buf, fname) {
      const res = L.parseXmlBytes(buf);
      const c = active(); if (!c) return toast('Сначала создайте компанию', 'bad');
      snapshot('импорт XML');
      let y = res.year ? c.years.find(v => v.year === res.year) : null;
      let created = false;
      if (!y && res.year) {
        // Несовпадение года раньше молча перезаписывало активный год: теперь создаём отдельный,
        // взяв за основу ближайший отчёт, чтобы баланс не остался полупустым.
        const base = c.years[Math.min(S.yearIdx, c.years.length - 1)];
        y = { year: res.year, data: Object.assign({}, base ? base.data : {}), extra: Object.assign({}, base && base.extra) };
        c.years.push(y);
        c.years.sort((x1, x2) => x1.year - x2.year);
        S.yearIdx = c.years.indexOf(y);
        created = true;
      }
      if (!y) { y = c.years[Math.min(S.yearIdx, c.years.length - 1)]; }
      Object.keys(res.data).forEach(k => { if (E.LINE_BY_CODE[k] && E.LINE_BY_CODE[k].input) y.data[k] = res.data[k]; });
      REV++; save(); render();
      toast('Импортировано строк: ' + res.count + ' → ' + (created ? 'создан год ' : 'год ') + y.year + ' (' + fname + ')', 'good', { label: 'Отменить', fn: undo });
    });
  }
  // Разбор CSV с учётом кавычек: подписи шаблона содержат запятые («численность, чел.»),
  // поэтому резать строку по любому из разделителей нельзя — колонки съезжают.
  function csvDelimiter(line) {
    const counts = { ';': 0, ',': 0, '\t': 0 };
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { q = !q; continue; }
      if (!q && counts[ch] !== undefined) counts[ch]++;
    }
    // при равенстве приоритет у «;», затем у табуляции, затем у запятой
    return [';', '\t', ','].reduce((best, d) => counts[d] > counts[best] ? d : best);
  }
  function splitCsvLine(line, delim) {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }
  // Общий приём таблицы отчётности для CSV и XLSX: строка 1 — заголовок, колонка 1 — код
  // строки (1150, x_amort…), колонки с годами — значения.
  function applyStatement(head, rows, tag, opts) {
    opts = opts || {};
    const c = active(); if (!c) { toast('Сначала создайте компанию', 'bad'); return 0; }
    const yearCols = head.map((v, i) => ({ y: parseInt(v, 10), i: i })).filter(o => /^\d{4}$/.test(String(o.y)));
    if (!yearCols.length) throw new Error('В заголовке не найдены колонки с годами (например 2023;2024)');
    if (!opts.skipSnapshot) snapshot(tag);
    let count = 0;
    rows.forEach(function (cells) {
      const code = (cells[0] || '').trim();
      const isExtra = code.slice(0, 2) === 'x_';           // x_amort, x_headcount…
      const key = isExtra ? code.slice(2) : code;
      const knownExtra = isExtra && E.EXTRAS.some(x => x.key === key);
      if (!knownExtra && !(E.LINE_BY_CODE[key] && E.LINE_BY_CODE[key].input)) return;
      yearCols.forEach(function (yc) {
        let y = c.years.find(v => v.year === yc.y);
        if (!y) { y = { year: yc.y, data: {}, extra: {} }; c.years.push(y); c.years.sort((a, b) => a.year - b.year); }
        const raw = String(cells[yc.i] === undefined ? '' : cells[yc.i]).replace(/\s/g, '').replace(',', '.');
        const val = parseFloat(raw);
        if (raw === '' || !isFinite(val)) return;
        if (isExtra) y.extra[key] = val; else y.data[key] = val;
        count++;
      });
    });
    S.yearIdx = c.years.length - 1; REV++; save(); render();
    if (!opts.silent) toast('Импортировано значений: ' + count, 'good', { label: 'Отменить', fn: undo });
    return count;
  }
  function importCsv() {
    pickFile('.csv,.txt', function (buf) {
      const lines = L.decodeText(buf).replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
      if (!lines.length) throw new Error('Файл пуст');
      const delim = csvDelimiter(lines[0]);
      const head = splitCsvLine(lines[0], delim).map(s => s.trim());
      applyStatement(head, lines.slice(1).map(ln => splitCsvLine(ln, delim)), 'импорт CSV');
    });
  }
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
  // Отчётность ФНС: коды строк совпадают с кодами движка, поэтому раскладываем
  // найденные значения в шаблон «Код | Показатель | годы» и переиспользуем applyStatement.
  // Компания берётся по ИНН из шапки отчёта, а если её ещё нет — создаётся.
  function importReport(rep) {
    const years = (rep.years || []).slice();
    if (!years.length) throw new Error('В файле не нашлись годы отчётности');
    const head = ['Код', 'Показатель'].concat(years.map(String));
    const rows = Object.keys(rep.codes).map(function (code) {
      const row = [code, ''];
      years.forEach(y => row.push(rep.codes[code][y] === undefined ? '' : String(rep.codes[code][y])));
      return row;
    });
    const meta = rep.meta || {};
    const title = cleanCompanyName(meta.name);
    // Без ИНН компанию ищем по названию, чтобы повторная загрузка не создавала дубль.
    const existing = meta.inn
      ? S.companies.find(c => c.inn === meta.inn)
      : S.companies.find(c => title && cleanCompanyName(c.name).toLowerCase() === title.toLowerCase());
    snapshot('импорт отчётности');
    let co = existing;
    if (!co) {
      co = {
        id: uid(), name: title || ('Компания ' + (meta.inn || 'из отчёта')),
        inn: meta.inn || '',
        industry: 'manufact', region: '', form: formOfName(meta.name), tags: [], note: '',
        years: [], created: new Date().toISOString().slice(0, 10), starred: false
      };
      S.companies.unshift(co);
    }
    S.activeId = co.id;
    const n = applyStatement(head, rows, 'импорт отчётности', { skipSnapshot: true, silent: true });
    const span = years.length > 1 ? years[0] + '–' + years[years.length - 1] : String(years[0]);
    toast((existing ? 'Обновлена «' : 'Создана «') + co.name + '»: ' + n + ' значений за ' + span, 'good', { label: 'Отменить', fn: undo });
  }

  // Одна подпись и подсказка для обоих входов импорта .xlsx: пустое место и раздел «Отчётность».
  const XLSX_LABEL = 'Загрузить отчётность .xlsx';
  const XLSX_TIP = XLSX_LABEL + ': шаблон «Код | Показатель | годы» или формы ФНС — баланс и ОФР';
  function importXlsx() {
    pickFile('.xlsx,.xlsm,.xls', function (buf) {
      L.parseXlsxBook(buf).then(function (book) {
        if (!book.length) throw new Error('В книге нет ни одного листа');
        // 1) Шаблон ФинСпектр «Код | Показатель | 2023 | 2024».
        const tpl = L.parseTemplate(book);
        if (tpl) {
          if (!active()) throw new Error('Это шаблон «Код | Показатель | годы» — сначала создайте компанию, в которую переносить строки');
          const n = applyStatement(tpl.head, tpl.rows, 'импорт Excel', { silent: true });
          toast('Из листа «' + tpl.sheet + '» импортировано значений: ' + n, n ? 'good' : 'bad', { label: 'Отменить', fn: undo });
          return;
        }
        // 2) Формы ФНС / ГИР БО: баланс и отчёт о финансовых результатах.
        const rep = L.parseReport(book);
        if (!Object.keys(rep.codes).some(L.knownCode)) throw new Error(xlsxHelp(book, rep));
        importReport(rep);
      }).catch(e => toast('Ошибка загрузки .xlsx: ' + e.message, 'bad'));
    });
  }
  // Подсказка, если файл не похож ни на шаблон, ни на формы отчётности: что нашлось.
  function xlsxHelp(book, rep) {
    const names = book.slice(0, 6).map(s => '«' + s.name + '»').join(', ');
    const years = rep.years.length ? ' Найдены годы: ' + rep.years.join(', ') + '.' : '';
    return 'В файле нет ни шаблона «Код | Показатель | 2024 | 2025», ни форм баланса и ОФР. Листы: ' + names + '.' + years;
  }

  function importJson() {
    pickFile('.json', function (buf) {
      let d = null;
      try { d = JSON.parse(L.decodeText(buf)); } catch (e) { throw new Error('Файл не является корректным JSON'); }
      if (!d || !Array.isArray(d.companies)) throw new Error('Это не проект ФинСпектр');
      const companies = E.sanitizeCompanies(d.companies);
      if (!companies.length) throw new Error('В файле нет ни одной компании с периодами отчётности');
      const dropped = d.companies.length - companies.length;
      snapshot('загрузка проекта');
      S.companies = companies;
      S.params = sanitizeParams(d.params);
      S.activeId = companies[0].id;
      S.yearIdx = companies[0].years.length - 1;
      REV++; save(); render();
      toast('Проект загружен: ' + companies.length + ' компаний' + (dropped ? ' · пропущено записей без периодов: ' + dropped : ''), 'good', { label: 'Отменить', fn: undo });
    });
  }
  function exportJson(one) {
    const payload = one ? { version: 1, companies: [one], params: S.params } : { version: 1, exported: new Date().toISOString(), companies: S.companies, params: S.params };
    L.download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), one ? 'finspectr-' + one.inn + '.json' : 'finspectr-project.json');
    toast('Проект выгружен в JSON', 'good');
  }
  function exportStmtCsv() {
    const c = active(); if (!c) return;
    const years = c.years.map(y => y.year);
    const rows = [['Код', 'Показатель'].concat(years).join(';')];
    E.ALL_LINES.filter(l => l.input).forEach(l => rows.push([l.code, '"' + l.label + '"'].concat(c.years.map(y => y.data[l.code] || 0)).join(';')));
    E.EXTRAS.forEach(x => rows.push(['x_' + x.key, '"' + x.label + '"'].concat(c.years.map(y => (y.extra || {})[x.key] || 0)).join(';')));
    L.download(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'finspectr-shablon-' + c.inn + '.csv');
    toast('Шаблон CSV выгружен — заполните и импортируйте обратно', 'good');
  }
  function exportCsv() {
    const a = A(); if (!a) return;
          L.download(new Blob([E.csvOf(a, S.params)], { type: 'text/csv;charset=utf-8' }), 'finspectr-koeffitsienty-' + a.company.inn + '.csv');
    toast('Коэффициенты выгружены в CSV', 'good');
  }
  function exportBulk() {
    const ids = S.ui.selected;
    const list = S.companies.filter(c => ids.includes(c.id));
    if (!list.length) return;
    const head = ['Наименование', 'ИНН', 'Отрасль', 'Год', 'Выручка', 'Чистая прибыль', 'Активы', 'СК', 'Ктл', 'Автономия', 'ROE %', 'Балл', 'Рейтинг'];
    const rows = [head.join(';')];
    list.forEach(function (c) {
      const a = analysisFor(c, c.years.length - 1);
      rows.push([c.name, c.inn, (E.IND_BY_ID[c.industry] || {}).name, a.last.year, Math.round(a.last.sales), Math.round(a.last.np), Math.round(a.last.A), Math.round(a.last.E),
      fmt(a.byId.ctl.value, 2), fmt(a.byId.autonomy.value, 2), fmt(a.byId.roe.value, 1), a.ratingScore, a.rating.code].map(v => '"' + String(v).replace(/\s/g, ' ') + '"').join(';'));
    });
    L.download(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'finspectr-svodka.csv');
    toast('Сводка по ' + list.length + ' компаниям выгружена', 'good');
  }
  async function exportDocx() {
    const a = A(); if (!a) return;
    const dismiss = toast('Формируем документ Word…', 'info');
    try {
      const blocks = buildReport(a, S.ui.report);
      const blob = await L.buildDocx(blocks, { title: 'Финансовый анализ — ' + a.company.name, author: 'ФинСпектр' });
      dismiss();
      L.download(blob, 'Финанализ_' + a.company.name.replace(/[^\wа-яА-ЯёЁ-]+/g, '_') + '_' + a.last.year + '.docx');
      toast('Отчёт .docx готов (' + Math.round(blob.size / 1024) + ' КБ)', 'good');
    } catch (e) { dismiss(); toast('Не удалось сформировать docx: ' + e.message, 'bad'); }
  }

  /* ============================================================ КОМАНДНАЯ ПАЛИТРА */
  function openCmdk() {
    $('#cmdk').classList.add('show'); $('#scrim').classList.add('show');
    $('#cmdkInput').value = ''; S.cmdkSel = 0; renderCmdk('');
    setTimeout(() => $('#cmdkInput').focus(), 60);
  }
  function renderCmdk(q) {
    q = q.trim().toLowerCase();
    const items = [];
    S.companies.forEach(c => { if (!q || c.name.toLowerCase().includes(q) || c.inn.includes(q)) items.push({ k: 'Компания', t: c.name, s: 'ИНН ' + c.inn, fn: () => selectCompany(c.id) }); });
    VIEWS.forEach(v => { if (!q || v.name.toLowerCase().includes(q)) items.push({ k: 'Раздел', t: v.name, s: 'перейти', fn: () => setView(v.id) }); });
    if (q) E.RATIOS.forEach(r => { if (r.name.toLowerCase().includes(q) || r.short.toLowerCase().includes(q)) items.push({ k: 'Показатель', t: r.name, s: r.short, fn: () => { S.ui.ratioSearch = r.short; S.ui.ratioGroup = 'all'; S.ui.ratioStatus = 'all'; S.ui.ratioOpen = r.id; setView('ratios'); render(); } }); });
    const actions = [
      { t: 'Новая компания', s: 'N', fn: newCompanyDialog },
      { t: 'Скачать отчёт .docx', s: 'Word', fn: exportDocx },
      { t: 'Экспорт коэффициентов CSV', s: 'CSV', fn: exportCsv },
      { t: 'Импорт XML ФНС', s: 'XML', fn: importXml },
      { t: 'Импорт отчётности .xlsx', s: 'Excel', fn: importXlsx },
      { t: 'Печать отчёта', s: 'PDF', fn: () => { setView('report'); setTimeout(() => window.print(), 350); } },
      { t: 'Сменить тему', s: 'T', fn: toggleTheme },
      { t: 'Сбросить параметры анализа', s: '', fn: resetParams },
      { t: 'Загрузить демо-данные', s: '8 компаний', fn: resetDemo }
    ];
    actions.forEach(x => { if (!q || x.t.toLowerCase().includes(q)) items.push({ k: 'Действие', t: x.t, s: x.s, fn: x.fn }); });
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
        return;
      }
      const act = t.dataset.act, id = t.dataset.id;
      if (act === 'check-co') { ev.stopPropagation(); return; }
      switch (act) {
        case 'view': setView(t.dataset.view); break;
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
          snapshot('правка карточки');
          c.name = $('#dName').value.trim() || c.name; c.inn = $('#dInn').value.trim() || c.inn;
          c.form = $('#dForm').value; c.industry = $('#dIndustry').value; c.region = $('#dRegion').value.trim();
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
        case 'export-one': exportJson(S.companies.find(x => x.id === id)); break;
        case 'new-co': newCompanyDialog(); break;
        case 'create-co': createCompany(); break;
        case 'close': closeOverlays(); break;
        case 'year': S.yearIdx = parseInt(t.dataset.idx, 10); save(); render(); break;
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
          const c = active(); snapshot('добавление года');
          const lastY = c.years[c.years.length - 1];
          c.years.push({ year: lastY.year + 1, data: clone(lastY.data), extra: clone(lastY.extra || {}) });
          S.yearIdx = c.years.length - 1; REV++; save(); render(); toast('Добавлен ' + (lastY.year + 1) + ' год (копия предыдущего)', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'copy-year': {
          const c = active(); const i = Math.min(S.yearIdx, c.years.length - 1);
          snapshot('копирование года');
          c.years.splice(i + 1, 0, { year: c.years[i].year + 1, data: clone(c.years[i].data), extra: clone(c.years[i].extra || {}) });
          c.years.forEach((y, k) => { if (k > i) y.year = c.years[i].year + (k - i); });
          S.yearIdx = i + 1; REV++; save(); render(); toast('Год скопирован', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'del-year': {
          const c = active(); if (c.years.length < 2) return;
          snapshot('удаление года'); const y = c.years.splice(Math.min(S.yearIdx, c.years.length - 1), 1)[0];
          S.yearIdx = c.years.length - 1; REV++; save(); render(); toast('Удалён ' + y.year + ' год', 'bad', { label: 'Отменить', fn: undo }); break;
        }
        case 'clear-year': {
          const c = active(); snapshot('очистка года');
          c.years[Math.min(S.yearIdx, c.years.length - 1)].data = {}; REV++; save(); render();
          toast('Отчётность года очищена', 'bad', { label: 'Отменить', fn: undo }); break;
        }
        case 'autobalance': {
          const c = active(); snapshot('выравнивание баланса');
          c.years.forEach(y => E.balancePlug(y.data)); REV++; save(); render();
          toast('Баланс уравнен через нераспределённую прибыль (стр. 1370)', 'good', { label: 'Отменить', fn: undo }); break;
        }
        case 'import-xml': importXml(); break;
        case 'import-csv': importCsv(); break;
        case 'import-xlsx': importXlsx(); break;
        case 'import-json': importJson(); break;
        case 'sample-xml': {
          const c = active(); const y = c.years[Math.min(S.yearIdx, c.years.length - 1)];
          L.download(new Blob([L.sampleXml(c, y)], { type: 'application/xml' }), 'obrazec-FNS-' + c.inn + '-' + y.year + '.xml');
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
        case 'report-opt': S.ui.report[t.dataset.o] = !S.ui.report[t.dataset.o]; renderMain(); break;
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
        case 'as-send': asSend(); break;
        case 'as-ask': asSend(t.dataset.q); break;
        case 'as-clear': AS.messages = []; asSave(); renderMain(); toast('Переписка очищена', 'info'); break;
        case 'toggle-sidebar': $('#sidebar').classList.toggle('show'); break;
        case 'toggle-params': $('#params').classList.toggle('show'); break;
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
      if (el.dataset.param === 'yearIdx') { S.yearIdx = parseInt(el.value, 10); save(); render(); return; }
      if (el.dataset.param === 'ratioSort') { S.ui.ratioSort = el.value; renderMain(); return; }
      if (el.dataset.param === 'dashRatio') { S.ui.dashRatio = el.value; renderMain(); return; }
      if (el.dataset.param === 'mgForecastMetric') { S.ui.mgmtForecast = el.value; renderMain(); return; }
      if (el.dataset.mgmtSc) {
        const key = el.dataset.mgmtSc;
        if (!S.params.scenario || S.params.scenario[key] === undefined) return;
        S.params.scenario[key] = parseFloat(el.value);
        REV++; save(); renderMain(); return;
      }
      if (el.classList.contains('cell')) { REV++; save(); renderSidebar(); renderNav(); }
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
        // Один snapshot на всю правку ячейки; другая ячейка или отмена/повтор — новый шаг истории.
        const cellKey = el.dataset.yi + ':' + (el.dataset.code || el.dataset.extra);
        if (cellKey !== lastEditedCell) { snapshot('правка отчётности'); lastEditedCell = cellKey; }
        const raw = el.value.replace(/\s/g, '').replace(',', '.');
        const yi = parseInt(el.dataset.yi, 10);
        // Пустое поле удаляет строку: ноль и «не заполнено» — разные состояния.
        if (raw === '' || raw === '-') {
          if (el.dataset.code) delete c.years[yi].data[el.dataset.code];
          else if (el.dataset.extra && c.years[yi].extra) delete c.years[yi].extra[el.dataset.extra];
          updateTotals();
          return;
        }
        const val = parseFloat(raw);
        if (!isFinite(val)) return;
        if (el.dataset.code) c.years[yi].data[el.dataset.code] = val;
        else if (el.dataset.extra) { c.years[yi].extra = c.years[yi].extra || {}; c.years[yi].extra[el.dataset.extra] = val; }
        updateTotals();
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
      tt.innerHTML = '<div class="tt-t">' + h(d.t) + '</div>' + d.rows.map(r => '<div class="tt-r"><span>' + (r[2] ? '<i style="background:' + r[2] + '"></i>' : '') + h(r[0]) + '</span><b>' + h(r[1]) + '</b></div>').join('');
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

    // клавиатура
    document.addEventListener('keydown', function (ev) {
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      // Ctrl+Z в поле ввода — нативная отмена текста; ячейки отчётности (.cell) остаются за глобальной историей.
      const nativeUndoField = inField && !document.activeElement.classList.contains('cell');
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); openCmdk(); return; }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { if (nativeUndoField) return; ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
      if (ev.key === 'Escape') { closeOverlays(); return; }
      if ($('#cmdk').classList.contains('show')) {
        if (ev.key === 'ArrowDown') { ev.preventDefault(); S.cmdkSel = Math.min(S.cmdkItems.length - 1, S.cmdkSel + 1); renderCmdk($('#cmdkInput').value); }
        if (ev.key === 'ArrowUp') { ev.preventDefault(); S.cmdkSel = Math.max(0, S.cmdkSel - 1); renderCmdk($('#cmdkInput').value); }
        if (ev.key === 'Enter') { ev.preventDefault(); const it = S.cmdkItems[S.cmdkSel]; closeOverlays(); if (it) it.fn(); }
        return;
      }
      if (ev.target.id === 'asInput' && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); asSend(); return; }
      if (inField) return;
      if (ev.key === '/') { ev.preventDefault(); $('#sideSearch').focus(); }
      if (ev.key.toLowerCase() === 'n') newCompanyDialog();
      if (ev.key.toLowerCase() === 't') toggleTheme();
      if (/^[1-6]$/.test(ev.key)) setView(VIEWS[parseInt(ev.key, 10) - 1].id);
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
    window.addEventListener('hashchange', function () {
      const v = location.hash.replace('#/', '');
      if (VIEWS.some(x => x.id === v) && v !== S.view) setView(v);
    });
  }

  function debounce(fn, ms) { let t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }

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
    const hashView = location.hash.replace('#/', '');
    if (VIEWS.some(v => v.id === hashView)) S.view = hashView;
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
