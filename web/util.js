// Словарь русских числительных: разбор со слуха и озвучка итогов.
const RU = (() => {
  const UNITS = {
    'ноль': 0, 'нуль': 0, 'нолем': 0, 'пусто': 0,
    'один': 1, 'одна': 1, 'одну': 1, 'раз': 1, 'одиннадцать': 11,
    'два': 2, 'две': 2, 'двенадцать': 12,
    'три': 3, 'тринадцать': 13,
    'четыре': 4, 'четырнадцать': 14,
    'пять': 5, 'пятнадцать': 15,
    'шесть': 6, 'шестнадцать': 16,
    'семь': 7, 'семнадцать': 17,
    'восемь': 8, 'восемнадцать': 18,
    'девять': 9, 'девятнадцать': 19
  };
  const TENS = {
    'десять': 10, 'двадцать': 20, 'тридцать': 30, 'сорок': 40, 'пятьдесят': 50,
    'шестьдесят': 60, 'семьдесят': 70, 'восемьдесят': 80, 'девяносто': 90
  };
  const HUND = {
    'сто': 100, 'двести': 200, 'триста': 300, 'четыреста': 400, 'пятьсот': 500,
    'шестьсот': 600, 'семьсот': 700, 'восемьсот': 800, 'девятьсот': 900
  };
  const THOUS = { 'тысяча': 1, 'тысячи': 1, 'тысяч': 1, 'тысячу': 1 };

  // Слова, которые стоит разрешить распознаванию.
  const WORDS = Object.keys(UNITS).concat(Object.keys(TENS), Object.keys(HUND), Object.keys(THOUS),
    ['ноль', 'сот', 'сотня', 'тысячи', 'тысяч']);

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/ё/g, 'е').replace(/[^a-zа-я0-9\s]/gi, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // "триста сорок" / "340" -> 340. Возвращает {value, used} или null.
  function parseNumber(tokens, from) {
    let i = from || 0;
    while (i < tokens.length) {
      const t = tokens[i];
      if (isNumToken(t)) break;
      if ((t === 'минус' || t === '-') && tokens.slice(i + 1).some(isNumToken)) break;
      i++;
    }
    if (i >= tokens.length) return null;
    let start = i, total = 0, cur = 0, any = false, pure = null, neg = false;
    while (i < tokens.length) {
      const t = tokens[i];
      if (t === 'минус' || t === '-') {
        // «минус десять» — знак перед числом
        if (tokens.slice(i + 1).some(isNumToken)) { neg = true; any = true; i++; continue; }
        break;
      }
      if (/^\d+$/.test(t)) { pure = (pure || 0) * 10 + parseInt(t, 10); cur = 0; any = true; i++; continue; }
      if (t in UNITS) { cur += UNITS[t]; any = true; i++; continue; }
      if (t in TENS) { cur += TENS[t]; any = true; i++; continue; }
      if (t in HUND) { cur += HUND[t]; any = true; i++; continue; }
      if (t in THOUS) { total += (cur === 0 ? 1 : cur) * 1000; cur = 0; any = true; i++; continue; }
      if (t === 'сот') { cur += 100; any = true; i++; continue; }   // "пять сот"
      // Распознавание часто путает «одна» и «отмена»: перед «тысяча» это явно «одна».
      if (t === 'отмена' && i + 1 < tokens.length && tokens[i + 1] in THOUS) { cur += 1; any = true; i++; continue; }
      break;
    }
    if (!any) return null;
    let value = pure != null && cur === 0 && total === 0 ? pure : total + cur;
    if (neg) value = -value;
    return { value, used: tokens.slice(start, i), index: start };
  }

  function isNumToken(t) {
    return /^\d+$/.test(t) || t in UNITS || t in TENS || t in HUND || t in THOUS || t === 'сот';
  }

  const U19 = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять',
    'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать',
    'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  const T29 = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят',
    'восемьдесят', 'девяносто'];
  const H19 = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот',
    'восемьсот', 'девятьсот'];

  function toWords(n) {
    n = Math.round(Number(n) || 0);
    if (n < 0) return 'минус ' + toWords(-n);
    if (n === 0) return 'ноль';
    if (n >= 1000000) return String(n);
    const parts = [];
    const th = Math.floor(n / 1000), rest = n % 1000;
    if (th) {
      parts.push(toWordsUnder1000(th, th % 10 === 1 && th % 100 !== 11 ? 'odna' : 'm'));
      parts.push(th % 10 === 1 && th % 100 !== 11 ? 'тысяча' :
        ([2, 3, 4].includes(th % 10) && ![12, 13, 14].includes(th % 100)) ? 'тысячи' : 'тысяч');
    }
    if (rest) parts.push(toWordsUnder1000(rest, 'm'));
    return parts.join(' ');
  }
  function toWordsUnder1000(n, gender) {
    const out = [];
    const h = Math.floor(n / 100), r = n % 100;
    if (h) out.push(H19[h]);
    if (r >= 20) { out.push(T29[Math.floor(r / 10)]); if (r % 10) out.push(U19[r % 10]); }
    else if (r > 0) out.push(r === 1 && gender === 'odna' ? 'одна' : U19[r]);
    return out.join(' ');
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m || !n) return Math.max(m, n);
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }

  // Ищем фразу (например имя игрока) в потоке слов: сначала точное совпадение,
  // потом похожее на одно слово, чтобы прощать ошибки распознавания.
  function findPhraseEx(tokens, phrase) {
    const p = norm(phrase).split(' ').filter(Boolean);
    if (!p.length) return null;
    for (let i = 0; i + p.length <= tokens.length; i++) {
      let ok = true;
      for (let k = 0; k < p.length; k++) if (tokens[i + k] !== p[k]) { ok = false; break; }
      if (ok) return { idx: i, exact: true };
    }
    if (p.length === 1 && p[0].length >= 4) {
      const tol = p[0].length >= 6 ? 2 : 1;
      let best = -1, bestD = tol + 1;
      tokens.forEach((t, i) => {
        if (/^\d+$/.test(t)) return;
        const d = levenshtein(t, p[0]);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0) return { idx: best, exact: false };
    }
    return null;
  }

  function findPhrase(tokens, phrase) {
    const r = findPhraseEx(tokens, phrase);
    return r ? r.idx : -1;
  }

  return { norm, parseNumber, toWords, WORDS, findPhrase, findPhraseEx, levenshtein, isNumToken };
})();
