// Комбинации из пяти кубиков (пятый — джокер: считается любым номиналом).
// Правила сняты с примеров игрока: очки = сумма кубиков комбинации, на первом
// броске всё удваивается (кроме «шанса»), результат округляется к 5.
const Combi = (() => {
  const R5 = (n) => Math.round(n / 5) * 5;

  // списки допустимых очков те же, что в таблице (см. DEFAULT_ROWS)
  const PICK = {
    para: [5, 10, 15, 20, 25],
    trip: [5, 10, 15, 20, 25, 30, 35],
    kare: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
    twopair: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
    full: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60],
    small: [15, 30],
    big: [20, 40],
    chance1: [5, 10, 15, 20, 25, 30],
    chance2: [5, 10, 15, 20, 25, 30],
    poker: [55, 60, 65, 70, 75, 80, 110, 120, 130, 140, 150, 160]
  };

  function snap(rid, v) {
    const list = PICK[rid];
    if (!list) return v;
    let best = list[0], bd = Infinity;
    list.forEach(x => { const d = Math.abs(x - v); if (d < bd) { bd = d; best = x; } });
    return best;
  }

  // значения для одного предположения о джокере
  function score(rid, d) {
    const cnt = [0, 0, 0, 0, 0, 0, 0];
    d.forEach(v => cnt[v]++);
    const sum = d.reduce((a, b) => a + b, 0);
    const kinds = [];
    for (let n = 1; n <= 6; n++) if (cnt[n] >= 2) kinds.push({ n, c: cnt[n] });

    switch (rid) {
      case 'para': {
        const p = kinds.filter(k => k.c >= 2).sort((a, b) => b.n - a.n)[0];
        return p ? 2 * p.n : null;
      }
      case 'trip': {
        const p = kinds.filter(k => k.c >= 3).sort((a, b) => b.n - a.n)[0];
        return p ? 3 * p.n : null;
      }
      case 'kare': {
        const p = kinds.filter(k => k.c >= 4).sort((a, b) => b.n - a.n)[0];
        return p ? 4 * p.n : null;
      }
      case 'twopair': {
        const two = kinds.slice().sort((a, b) => b.n - a.n);
        if (two.length < 2) return null;
        return 2 * two[0].n + 2 * two[1].n;
      }
      case 'full': {
        const t = kinds.filter(k => k.c >= 3).sort((a, b) => b.n - a.n)[0];
        if (!t) return null;
        const rest = kinds.filter(k => k.n !== t.n && k.c >= 2).sort((a, b) => b.n - a.n)[0];
        if (rest) return 3 * t.n + 2 * rest.n;
        if (t.c >= 5) return 3 * t.n + 2 * t.n;          // пять одинаковых — и фул есть
        const second = kinds.filter(k => k.n !== t.n && k.c >= 3)[0];
        return second ? 3 * t.n + 2 * second.n : null;
      }
      case 'small': {
        const uniq = d.slice().sort((a, b) => a - b).filter((v, i, a) => !i || v !== a[i - 1]);
        let run = 1, best = 1;
        for (let i = 1; i < uniq.length; i++) { if (uniq[i] === uniq[i - 1] + 1) { run++; best = Math.max(best, run); } else run = 1; }
        return best >= 4 ? 15 : null;
      }
      case 'big': {
        const uniq = d.slice().sort((a, b) => a - b).filter((v, i, a) => !i || v !== a[i - 1]);
        return uniq.length === 5 && uniq[4] === uniq[0] + 4 ? 20 : null;
      }
      case 'chance1':
      case 'chance2': return sum;
      case 'poker': {
        const p = kinds.filter(k => k.c >= 5)[0];
        return p ? 50 + 5 * p.n : null;
      }
    }
    return null;
  }

  const ORDER = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'para', 'trip', 'kare', 'twopair', 'full', 'small', 'big', 'chance1', 'chance2', 'poker'];
  const NAME = { n1: 'единицы', n2: 'двойки', n3: 'тройки', n4: 'четвёрки', n5: 'пятёрки', n6: 'шестёрки',
    para: 'Пара', trip: 'Тройка', kare: 'Каре', twopair: 'Две пары', full: 'Фул',
    small: 'Малый стрит', big: 'Большой стрит', chance1: 'Шанс', chance2: 'Шанс (второй)', poker: 'Покер' };

  // d — кубики без джокера, j — его значение-маска
  // все возможные значения джокера: 1..6 (если джокера нет — один вариант как есть)
  function variants(dice, jokerIdx) {
    if (jokerIdx < 0 || jokerIdx >= dice.length) return [dice.slice()];
    return [1, 2, 3, 4, 5, 6].map(v => { const x = dice.slice(); x[jokerIdx] = v; return x; });
  }

  function list(dice, jokerIdx, firstThrow) {
    const vs = variants(dice, jokerIdx);
    const res = [];
    // школа: (кубиков номинала − 3) × номер; ровно 3 = X («свои»); не удваивается
    for (let n = 1; n <= 6; n++) {
      let best = -99, bestCnt = 0;
      vs.forEach(d => {
        const c = d.filter(x => x === n).length;
        const v = (c - 3) * n;
        if (c >= 3 && v > best) { best = v; bestCnt = c; }
      });
      if (bestCnt >= 3) res.push({ rid: 'n' + n, name: NAME['n' + n], value: best, isX: bestCnt === 3 });
    }
    ORDER.filter(r => r[0] !== 'n').forEach(rid => {
      const chance = rid === 'chance1' || rid === 'chance2';
      // в «шансе» джокер считается по своей выпавшей грани, а не подставляется
      const set = chance ? [dice.slice()] : vs;
      let best = null;
      set.forEach(d => {
        const s = score(rid, d);
        if (s != null && (best === null || s > best)) best = s;
      });
      if (best === null) return;
      let v = best * (firstThrow && !chance ? 2 : 1);
      v = chance ? R5(v) : snap(rid, R5(v));
      res.push({ rid, name: NAME[rid], value: v, isX: false });
    });
    return res;
  }

  // сумма для «шанса»: джокер считается по своей выпавшей грани
  function sum(dice, jokerIdx) { return dice.reduce((a, b) => a + b, 0); }

  return { list, sum, snap, PICK };
})();
