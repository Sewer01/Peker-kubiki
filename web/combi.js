// Комбинации из пяти кубиков (пятый — джокер: считается любым номиналом).
// Правила по примерам игрока: очки = сумма кубиков комбинации; на первом броске
// всё удваивается (кроме «шанса»); результат округляется к 5 и подгоняется под
// допустимые очки строки. Школа: (кубиков номинала − 3) × номер, не удваивается.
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

  const at = (d, n) => { const out = []; d.forEach((v, i) => { if (v === n) out.push(i); }); return out; };
  const kindsOf = (d) => { const k = []; for (let n = 1; n <= 6; n++) if (at(d, n).length >= 2) k.push(n); return k.sort((a, b) => b - a); };
  const uniqOf = (d) => d.slice().sort((a, b) => a - b).filter((v, i, a) => !i || v !== a[i - 1]);

  // индексы кубиков, из которых складывается комбинация (джокер встречается один раз)
  function useOf(rid, d) {
    if (rid[0] === 'n') return at(d, Number(rid.slice(1)));
    if (rid === 'chance1' || rid === 'chance2') return d.map((_, i) => i);
    const k = kindsOf(d);
    if (rid === 'para') return k.length ? at(d, k[0]).slice(0, 2) : [];
    if (rid === 'trip') { const n = k.filter(x => at(d, x).length >= 3)[0]; return n ? at(d, n).slice(0, 3) : []; }
    if (rid === 'kare') { const n = k.filter(x => at(d, x).length >= 4)[0]; return n ? at(d, n).slice(0, 4) : []; }
    if (rid === 'poker') { const n = k.filter(x => at(d, x).length >= 5)[0]; return n ? at(d, n).slice(0, 5) : []; }
    if (rid === 'twopair') return k.length >= 2 ? at(d, k[0]).slice(0, 2).concat(at(d, k[1]).slice(0, 2)) : [];
    if (rid === 'full') {
      const t = k.filter(x => at(d, x).length >= 3)[0];
      if (!t) return [];
      const p = k.filter(x => x !== t && at(d, x).length >= 2)[0];
      if (p) return at(d, t).slice(0, 3).concat(at(d, p).slice(0, 2));
      if (at(d, t).length >= 5) return at(d, t).slice(0, 5);
      const t2 = k.filter(x => x !== t && at(d, x).length >= 3)[0];
      return t2 ? at(d, t).slice(0, 3).concat(at(d, t2).slice(0, 2)) : [];
    }
    if (rid === 'small' || rid === 'big') {
      const need = rid === 'small' ? 4 : 5, uniq = uniqOf(d);
      for (let s = 1; s + need - 1 <= 6; s++) {
        const want = [];
        for (let i = 0; i < need; i++) want.push(s + i);
        if (want.every(v => uniq.includes(v))) {
          const idx = [];
          want.forEach(v => { const i = d.indexOf(v); if (i >= 0 && !idx.includes(i)) idx.push(i); });
          return idx.length === need ? idx : [];
        }
      }
      return [];
    }
    return [];
  }

  // очки комбинации по её кубикам
  function base(rid, d) {
    const idx = useOf(rid, d);
    if (!idx.length) return null;
    const s = (list) => list.reduce((a, i) => a + d[i], 0);
    switch (rid) {
      case 'para': return idx.length >= 2 ? s(idx.slice(0, 2)) : null;
      case 'trip': return idx.length >= 3 ? s(idx.slice(0, 3)) : null;
      case 'kare': return idx.length >= 4 ? s(idx.slice(0, 4)) : null;
      case 'twopair': return idx.length >= 4 ? s(idx.slice(0, 4)) : null;
      case 'full': return idx.length >= 5 ? s(idx.slice(0, 5)) : null;
      case 'small': return 15;
      case 'big': return 20;
      case 'chance1':
      case 'chance2': return s(d.map((_, i) => i));
      case 'poker': { const n = d[idx[0]]; return 50 + 5 * n; }
    }
    return null;
  }

  // все возможные значения джокера: 1..6 (если джокера нет — вариант как есть).
  // Первым идёт «джокер = своя грань», а сравнение строгое, поэтому джокер
  // тратится только там, где он действительно добавляет очки.
  function variants(dice, jokerIdx) {
    if (jokerIdx < 0 || jokerIdx >= dice.length) return [{ d: dice.slice(), j: -1 }];
    const face = dice[jokerIdx];
    const order = [face].concat([1, 2, 3, 4, 5, 6].filter(v => v !== face));
    return order.map(v => { const x = dice.slice(); x[jokerIdx] = v; return { d: x, j: v }; });
  }

  const label = (idx, d, jokerIdx, spent) => idx.map(i => (i === jokerIdx && spent ? 'Д' : String(d[i]))).join(' + ');

  const ORDER = ['para', 'trip', 'kare', 'twopair', 'full', 'small', 'big', 'chance1', 'chance2', 'poker'];
  const NAME = {
    n1: 'единицы', n2: 'двойки', n3: 'тройки', n4: 'четвёрки', n5: 'пятёрки', n6: 'шестёрки',
    para: 'Пара', trip: 'Тройка', kare: 'Каре', twopair: 'Две пары', full: 'Фул',
    small: 'Малый стрит', big: 'Большой стрит', chance1: 'Шанс', chance2: 'Шанс (второй)', poker: 'Покер'
  };

  function list(dice, jokerIdx, firstThrow) {
    const vs = variants(dice, jokerIdx);
    const res = [];

    // школа: (кубиков номинала − 3) × номер; ровно 3 = X («свои»); не удваивается
    for (let n = 1; n <= 6; n++) {
      let bestCnt = 0, bestVar = null;
      vs.forEach(v => {
        const c = v.d.filter(x => x === n).length;
        if (c >= 3 && c > bestCnt) { bestCnt = c; bestVar = v; }
      });
      if (bestCnt >= 3) {
        const u = useOf('n' + n, bestVar.d);
        res.push({ rid: 'n' + n, name: NAME['n' + n], value: (bestCnt - 3) * n, isX: bestCnt === 3, use: u, jokerAs: bestVar.j, how: label(u, bestVar.d, jokerIdx, bestVar.j !== dice[jokerIdx]) });
      }
    }

    ORDER.forEach(rid => {
      const chance = rid === 'chance1' || rid === 'chance2';
      // в «шансе» джокер считается по своей выпавшей грани, а не подставляется
      const set = chance ? [{ d: dice.slice(), j: -1 }] : vs;
      let best = null, bestVar = null;
      set.forEach(v => {
        const s = base(rid, v.d);
        if (s != null && (best === null || s > best)) { best = s; bestVar = v; }
      });
      if (best === null) return;
      const u = useOf(rid, bestVar.d);
      const value = snap(rid, R5(best * (firstThrow && !chance ? 2 : 1)));
      res.push({ rid, name: NAME[rid], value, isX: false, base: best, use: u, jokerAs: bestVar.j, how: label(u, bestVar.d, jokerIdx, bestVar.j !== dice[jokerIdx]) });
    });
    return res;
  }

  function sum(dice) { return dice.reduce((a, b) => a + b, 0); }

  return { list, sum, snap, useOf, base, PICK, NAME };
})();
