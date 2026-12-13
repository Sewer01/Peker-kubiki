// Разбор голосовой команды «имя игрока, поле, очки» и список слов для распознавания.
const Command = (() => {
  const EXTRA = ['запиши', 'записать', 'новая', 'партия', 'отмена', 'отменить', 'отмени', 'откат', 'ошибся', 'забудь',
    'сброс', 'сбросить', 'общий', 'общего', 'счёт', 'счета', 'итог', 'итоги', 'всего',
    'очки', 'очков', 'поле', 'премия', 'премии', 'икс', 'минус',
    'плюс', 'малый', 'маленький', 'большой', 'стрит', 'пара', 'пары', 'две', 'тройка',
    'каре', 'покер', 'шанс', 'первый', 'второй', 'третий', 'четвёртый', 'четвертый',
    'пятый', 'шестой', 'кубик', 'кубика', 'кубиков', 'школа', 'фул', 'фулл', 'хаус', 'прокол',
    'крест', 'закрыть', 'закрылся', 'закрыт', 'нуль',
    'вычеркиваем', 'вычеркнуть', 'вычеркнул', 'убираем', 'убрать', 'отказываюсь', 'отказаться', 'отказ', 'отказался', 'отказалась',
    'игроков', 'игрока', 'игроки', 'таблица', 'питёрки', 'питёрка',
    'треугольник', 'треуголник', 'квадрат', 'одинаковые', 'одинаковых', 'сумма', 'свои'];

  // Слова, означающие «икс» (пустая клетка с нулём очков).
  const X_WORDS = ['икс', 'х', 'крест', 'закрыть', 'закрылся', 'закрыт', 'ноль', 'нуль', 'прокол',
    'вычеркиваем', 'вычеркнуть', 'вычеркнул', 'убираем', 'убрать', 'отказываюсь', 'отказаться', 'отказ', 'отказался', 'отказалась', 'свои'];

  const DIGIT_WORDS = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
  const ORDINAL_WORDS = ['', 'первый', 'второй', 'третий', 'четвёртый', 'пятый', 'шестой', 'седьмой', 'восьмой', 'девятый'];

  // Как имя произносится вслух: «Игрок 1» — это и «игрок 1», и «игрок один», и «игрок первый».
  function spokenNames(name) {
    const n = String(name || '').trim();
    const out = [];
    const push = (v) => { if (v && out.indexOf(v) < 0) out.push(v); };
    push(n);
    const byDigit = (repl) => n.replace(/\d+/g, d => {
      const v = parseInt(d, 10);
      return (v >= 1 && v <= 9) ? repl[v] : (RU.toWords ? RU.toWords(v) : String(v));
    });
    push(byDigit(DIGIT_WORDS));
    push(byDigit(ORDINAL_WORDS));
    // имя могут написать словами: «Игрок один» → принимаем и «игрок 1»
    let asDigit = n;
    Object.keys(DIGIT_WORDS).forEach(k => {
      if (!DIGIT_WORDS[k]) return;
      asDigit = asDigit.replace(new RegExp('\\b' + DIGIT_WORDS[k] + '\\b', 'gi'), k);
    });
    push(asDigit);
    return out;
  }

  function roundPhrases(r) {
    const list = [r.name];
    (r.alias || []).forEach(a => { if (a && a.trim()) list.push(a); });
    return list;
  }

  // Слова, которые разрешаем распознаванию: имена, поля, числительные, служебные команды.
  function grammarWords(state) {
    const words = [];
    state.players.forEach(p => spokenNames(p.name).forEach(v => words.push(v)));
    state.rounds.forEach(r => { if (r.kind !== 'total') roundPhrases(r).forEach(p => words.push(p)); });
    EXTRA.forEach(w => words.push(w));
    RU.WORDS.forEach(w => words.push(w));
    return words;
  }

  function findBest(tokens, items) {
    let best = null;
    items.forEach(it => it.phrases.forEach(ph => {
      const m = RU.findPhraseEx(tokens, ph);
      if (!m) return;
      const len = RU.norm(ph).split(' ').length;
      const rank = [len, m.exact ? 1 : 0];
      if (!best || betterThan(rank, m.idx, best)) best = { id: it.id, idx: m.idx, len: len, exact: m.exact };
    }));
    return best;
  }

  // Сравниваем варианты: сначала более длинная фраза, потом точное совпадение, потом то,
  // что сказано раньше («двойка минус четыре» — это поле 2, а не поле 4).
  function betterThan(rank, idx, best) {
    if (rank[0] !== best.len) return rank[0] > best.len;
    if (rank[1] !== (best.exact ? 1 : 0)) return rank[1] > (best.exact ? 1 : 0);
    return idx < best.idx;
  }

  // Одно слово может относиться к двум одинаковым полям («шанс» и «шанс») — собираем все,
  // кто совпал так же хорошо и на том же месте.
  function matchRound(tokens, rounds) {
    let best = null;
    const hits = [];
    rounds.forEach(r => {
      if (r.kind === 'total') return;
      roundPhrases(r).forEach(ph => {
        const m = RU.findPhraseEx(tokens, ph);
        if (!m) return;
        const len = RU.norm(ph).split(' ').length;
        const same = m.idx === (best && best.idx) && len === (best && best.len) && !!m.exact === !!(best && best.exact);
        if (!best || betterThan([len, m.exact ? 1 : 0], m.idx, best)) {
          best = { len: len, idx: m.idx, exact: m.exact };
          hits.length = 0;
          hits.push(r.id);
        } else if (same && hits.indexOf(r.id) < 0) {
          hits.push(r.id);
        }
      });
    });
    if (!best) return null;
    const order = rounds.filter(r => hits.indexOf(r.id) >= 0).map(r => r.id);
    return { ids: order, idx: best.idx, len: best.len, exact: best.exact };
  }

  // kind: set | undo | newParty | reset | totals | bonuses | askPoints
  // У set поле rid может быть null — тогда программа берёт первую пустую строку игрока.
  function parse(state, raw) {
    const tokens = RU.norm(raw).split(' ').filter(Boolean);
    if (!tokens.length) return null;
    const has = (...ws) => ws.some(w => tokens.includes(w));
    const said = tokens.join(' ');
    const isX = X_WORDS.some(w => tokens.includes(w));

    const p = findBest(tokens, state.players.map(x => ({ id: x.id, phrases: spokenNames(x.name) })));
    // слово из имени («игрок ОДИН») не должно утаскивать поле «1»: ищем поле без tokens имени
    const tokensWoPlayer = tokens.slice();
    if (p) for (let i = p.idx; i < p.idx + (p.len || 1); i++) tokensWoPlayer[i] = '';
    const r = matchRound(tokensWoPlayer, state.rounds);

    const rest = tokensWoPlayer.slice();
    [r, p].forEach(m => {
      if (!m) return;
      const from = m.idx, len = m.len || 1;
      for (let i = from; i < from + len; i++) rest[i] = '';
    });
    // очки берём из того, что сказано ПОСЛЕ названия поля: «игрок один пятьдесят пара двадцать» = 20
    const after = r ? r.idx + (r.len || 1) : 0;
    const tail = [], head = [];
    rest.forEach((tk, i) => { if (tk) (i >= after ? tail : head).push(tk); });
    let num = RU.parseNumber(tail);
    if (!num) num = RU.parseNumber(head);
    if (!num) num = RU.parseNumber(rest.filter(Boolean));

    // «четвёрка, два кубика» — в школе можно называть количество кубиков, очки посчитаем сами
    const diceMode = has('кубик', 'кубика', 'кубиков');

    // «плюс три» или «минус три» без названия строки — это строка школы 3 со знаком
    if (!r && num && !diceMode) {
      const abs = Math.abs(num.value);
      if ((num.value < 0 || has('плюс')) && abs >= 1 && abs <= 9) {
        const row = state.rounds.find(x => x.kind === 'school' && Number(x.num) === abs);
        if (row) return { kind: 'set', pid: p ? p.id : null, rids: [row.id], value: num.value, x: false, said: said };
      }
    }

    // «минус три» / «плюс три»: слово числа само называет строку школы, а знак задаёт очки
    if (!num && r) {
      const signIdx = Math.max(tokens.lastIndexOf('минус'), tokens.lastIndexOf('плюс'));
      if (signIdx >= 0 && signIdx === r.idx - 1) {
        const row = state.rounds.find(x => x.id === r.ids[0]);
        if (row && row.kind === 'school') {
          const v = (tokens[signIdx] === 'минус' ? -1 : 1) * (Math.abs(Number(row.num) || 0));
          return { kind: 'set', pid: p ? p.id : null, rids: [row.id], value: v, x: false, said: said };
        }
      }
    }

    // Имя игрока обязательно только до первой записи партии: дальше ход и так известен (см. app.js).
    if (r && (num || isX)) {
      const row = state.rounds.find(x => x.id === r.ids[0]);
      let value = isX ? 0 : Math.max(-9999, Math.min(999999, num.value));
      let x = !!isX;
      if (diceMode && num && row && row.kind === 'school') {
        const n = Math.max(0, Math.min(5, num.value));
        x = n === 3;                       // три кубика номинала = спасся, Х и 0 очков
        value = (n - 3) * (row.num || 1);
      }
      return { kind: 'set', pid: p ? p.id : null, rids: r.ids, value: value, x: x, said: said };
    }
    if (!r && (num || isX) && !has('премия', 'премии', 'итог', 'итоги', 'всего', 'партия', 'сброс',
      'сбросить', 'отмена', 'отменить', 'отмени', 'откат', 'забудь')) {
      const value = isX ? 0 : Math.max(-9999, Math.min(999999, num.value));
      return { kind: 'set', pid: p ? p.id : null, rids: null, value: value, x: !!isX, said: said };
    }

    if (has('отмена', 'отменить', 'отмени', 'откат', 'ошибся', 'забудь')) return { kind: 'undo', said: said };
    if (has('сброс', 'сбросить') && has('общий', 'общего', 'счёт', 'счета', 'очков')) return { kind: 'reset', said: said };
    if (has('партия')) return { kind: 'newParty', said: said };
    if (!p && has('премия', 'премии')) return { kind: 'bonuses', said: said };
    // «итоги» вслух — только по фразе из двух слов («итоги игроков», «итоги партии»):
    // одиночное «итоги», которое распознаватель иногда подсовывает вместо «пятёрки», должно молчать.
    if (!p && !r && has('итог', 'итоги', 'всего') &&
      has('игроков', 'игрока', 'игроки', 'партии', 'партия', 'счёта', 'счета', 'счёт', 'очков', 'таблица')) {
      return { kind: 'totals', said: said };
    }
    // Названная строка школы без очков раньше сразу означала «спасся» (Х). Теперь она, как и
    // остальные строки, уходит на разбор очков: если в последнем броске эта школа сыграла,
    // возьмётся её значение; если нет — очками станет Х (решает app.js).
    if (r && r.exact && !num && !isX && !diceMode) {
      const row = state.rounds.find(x => x.id === r.ids[0]);
      if (row && row.kind === 'school') return { kind: 'askPoints', pid: p ? p.id : null, rid: row.id, said: said };
    }

    // Спрашивать «сколько очков?» только когда строка названа точно: иначе любое похожее слово
    // заставляет программу задавать вопрос и ждать ответ.
    if (r && r.exact && !num && !isX) return { kind: 'askPoints', pid: p ? p.id : null, rid: r.ids[0], said: said };
    return null;
  }

  // Список допустимых очков строки (те же значения, что на экране ручного выбора).
  // В школе допустимы только очки, которые получаются из 0, 1, 2, 4 или 5 кубиков.
  function schoolValues(r) {
    const n = Math.abs(Number(r.num) || 1);
    return [-3 * n, -2 * n, -n, n, 2 * n];
  }

  function pickList(r) {
    if (!r) return null;
    if (r.kind === 'school') return schoolValues(r);
    const p = r.pick;
    if (p.rows) return p.rows.reduce((a, row) => a.concat(row), []);
    if (p.list) return p.list.slice();
    if (p.from != null) {
      const out = [];
      for (let v = Number(p.from); v <= Number(p.to); v += Number(p.step) || 5) out.push(v);
      return out;
    }
    return null;
  }

  // Голосом можно называть только допустимые очки: школа — свои значения, остальные строки — свой список.
  function valueAllowed(state, rid, value, isX) {
    if (isX) return true;
    const r = (state.rounds || []).find(x => x.id === rid);
    if (!r) return true;
    const list = pickList(r);
    if (!list || !list.length) return true;
    return list.indexOf(Number(value)) >= 0;
  }

  return { parse, grammarWords, roundPhrases, spokenNames, pickList, schoolValues, valueAllowed, EXTRA, X_WORDS };
})();
