/* ============================================================================
   ФинСпектр · локальный ассистент: провайдеры, связь и список моделей
   ----------------------------------------------------------------------------
   Чистый слой без DOM: им пользуются и интерфейс (src/app.js), и тесты на
   мок-сервере. loadModels() одним запросом получает и список моделей, и время
   ответа сервера; готовый список кэшируется парой {items, fetchedAt} и живёт
   CACHE_TTL миллисекунд.
   ========================================================================== */
(function (root) {
  'use strict';

  /* TTL кэша списка моделей: пять минут, затем список перезапрашивается. */
  const CACHE_TTL = 5 * 60 * 1000;

  /* Провайдеры за одним интерфейсом: эндпоинты чата и списка моделей.
     Список моделей одновременно служит проверкой связи. */
  const PROVIDERS = {
    ollama: { id: 'ollama', name: 'Ollama', base: 'http://127.0.0.1:11434', chat: '/api/chat', list: '/api/tags', kind: 'ollama' },
    openai: { id: 'openai', name: 'OpenAI-совместимый', base: 'http://127.0.0.1:1234/v1', chat: '/chat/completions', list: '/models', kind: 'openai' }
  };

  const nowOf = opts => (opts && typeof opts.now === 'function' ? opts.now() : Date.now());
  const fetchOf = opts => (opts && opts.fetch) || (typeof fetch === 'function' ? fetch : null);

  function joinUrl(base, path) {
    return String(base == null ? '' : base).trim().replace(/\/+$/, '') + path;
  }

  /* Сервер не отвечает: подсказка, которую показываем вместо пустого списка. */
  function offlineNote(url) {
    return 'Нет ответа от ' + url + '. Запустите сервер модели и разрешите адрес приложения (для Ollama: OLLAMA_ORIGINS=* ollama serve).';
  }
  function errorNote(url, err) {
    if (err && err.name === 'TypeError') return offlineNote(url);
    return (err && err.message) || 'Не удалось подключиться';
  }
  /* Ошибка с готовым текстом для интерфейса: e.note показывает пользователю. */
  function fail(message, note, kind) {
    const err = new Error(message);
    err.note = note || message;
    err.kind = kind || 'network';
    return err;
  }

  /* --------------------------------------------------------- список моделей */
  function parseModels(kind, data) {
    const d = (data && typeof data === 'object') ? data : {};
    const list = (kind === 'ollama' || Array.isArray(d.models))
      ? (d.models || []).map(m => (m && (m.name || m.model)) || '')
      : (d.data || []).map(m => (m && m.id) || '');
    return list.filter(Boolean).sort();
  }

  /* loadModels(cfg) → {items, fetchedAt, latencyMs}. Один запрос к серверу даёт
     и список моделей, и время ответа — отдельная проверка связи не нужна.
     Ошибки несут e.note и e.kind: offline | http | json | empty — каждому
     состоянию своё сообщение для интерфейса. */
  async function loadModels(cfg, opts) {
    const o = opts || {};
    const f = fetchOf(o);
    const url = joinUrl(cfg.base, cfg.list);
    if (!f) throw fail('Браузер не поддерживает fetch', null, 'fetch');
    const started = nowOf(o);
    let res;
    try {
      res = await f(url, { headers: { Accept: 'application/json' }, signal: o.signal });
    } catch (e) {
      const note = errorNote(url, e);
      throw fail(note, note, e && e.name === 'TypeError' ? 'offline' : 'network');
    }
    const latencyMs = Math.max(0, Math.round(nowOf(o) - started));
    if (!res || !res.ok) throw fail('Сервер ответил ' + (res ? res.status : '?'), null, 'http');
    let data = null;
    try { data = await res.json(); } catch (e) { throw fail('Сервер вернул не JSON', null, 'json'); }
    const items = parseModels(cfg.kind || cfg.id, data);
    if (!items.length) throw fail('Сервер отвечает, но моделей нет — сначала загрузите модель', null, 'empty');
    return { items: items, fetchedAt: nowOf(o), latencyMs: latencyMs };
  }

  /* ---------------------------------------------------------------- кэш */
  /* Свежий кэш: есть хотя бы одна модель и с загрузки прошло меньше TTL. */
  function cacheFresh(cache, at, ttl) {
    if (!cache || !Array.isArray(cache.items) || !cache.items.length) return false;
    const fetchedAt = Number(cache.fetchedAt);
    if (!isFinite(fetchedAt) || fetchedAt <= 0) return false;
    const age = (Number(at) || 0) - fetchedAt;
    return age < (isFinite(ttl) && ttl > 0 ? ttl : CACHE_TTL);
  }
  /* Модели из кэша либо null, если кэш пуст или устарел. */
  function cacheItems(cache, at, ttl) {
    return cacheFresh(cache, at, ttl) ? cache.items.slice() : null;
  }

  /* -------------------------------------- контекст и правила для модели */
  /* Контекст собирается чистыми функциями: на входе готовые анализы, на
     выходе строки промпта. Ни DOM, ни состояния интерфейса здесь нет —
     поэтому и строки можно проверять тестами без браузера. */
  const CONTEXT_LIMIT = 12;

  /* Правила сравнения идут с каждым запросом, а не только в вопросе о паре. */
  const COMPARE_RULES = [
    'Баллы сравнивай напрямую только при полной базе у обеих компаний (класс итоговый): тогда корректна и разница. ' +
      'В любом сравнении называй базу и диапазон.',
    'Предварительный балл — точка внутри диапазона: если диапазоны пересекаются, порядок не определён. ' +
      'Не ранжируй, не ставь балл в топ и не называй компанию лучше.',
    'Если диапазоны не пересекаются, порядок устойчив и при неполной базе: верхняя граница одной ниже нижней другой — ' +
      'говори об этом со ссылкой на границы.',
    'Что можно сравнить вместо балла: коэффициенты, посчитанные у обеих, модели с полными данными и динамику; ' +
      'отмечай, что осталось без оценки.'
  ];

  /* Одна компания для контекста и сравнения: балл без базы и диапазона не
     значит ничего, поэтому они всегда рядом. point — диапазон нужен и у
     полной базы (точка 90–90), иначе сравнение теряет границу. */
  function ratingFacts(a) {
    const E = root.FinEngine;
    const band = E.bandText(a.ratingBand, { prefix: true, point: true });
    return a.ratingScore + ' / 100 (' + a.rating.code + '); база ' + E.basePct(a) +
      (a.ratingProvisional ? '; класс предварительный' : '; класс итоговый') + (band ? '; ' + band : '');
  }

  /* Портфель: ассистент видит компании в порядке рабочего списка, но
     сравнивать их можно только с базой и диапазоном. analyses — готовые
     результаты analyze(), activeId — только для пометки активной строки. */
  function portfolioContext(analyses, opts) {
    const o = opts || {};
    const list = Array.isArray(analyses) ? analyses : [];
    if (!list.length) return 'Портфель пуст.';
    const limit = isFinite(o.limit) && o.limit > 0 ? Math.floor(o.limit) : CONTEXT_LIMIT;
    const shown = list.slice(0, limit);
    const lines = ['Портфель: ' + list.length + ' компаний, порядок — как в рабочем списке, не рейтинг; у каждой — последний заполненный год.'];
    shown.forEach(function (a) {
      lines.push('— ' + a.company.name + (a.company.id === o.activeId ? ' [активная]' : '') + ': ' + ratingFacts(a));
    });
    if (list.length > shown.length) lines.push('…и ещё ' + (list.length - shown.length) + ' компаний.');
    return lines.join('\n');
  }

  root.FinAssistant = {
    CACHE_TTL: CACHE_TTL,
    PROVIDERS: PROVIDERS,
    joinUrl: joinUrl,
    parseModels: parseModels,
    loadModels: loadModels,
    cacheFresh: cacheFresh,
    cacheItems: cacheItems,
    CONTEXT_LIMIT: CONTEXT_LIMIT,
    COMPARE_RULES: COMPARE_RULES,
    ratingFacts: ratingFacts,
    portfolioContext: portfolioContext
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
