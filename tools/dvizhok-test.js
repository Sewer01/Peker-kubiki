const o = [];
function need(dice, first, rid, val, j) {
  const c = Combi.list(dice, j ? 4 : -1, first).find(x => x.rid === rid);
  const got = c ? (c.isX ? 'X' : c.value) : 'нет';
  o.push((String(got) === String(val) ? 'ok  ' : 'НЕ ТАК ') + dice.join('-') + (first ? ' x2' : '   ') + (j ? ' джокер' : '        ') + ' → ' + rid + ' = ' + got + (c && c.how ? '  [' + c.how + ']' : '') + '  (ожидалось ' + val + ')');
}
o.push('=== примеры игрока (без джокера) ===');
need([2,6,5,5,6], true, 'para', 25, 0); need([2,6,5,5,6], true, 'twopair', 45, 0); need([2,6,5,5,6], true, 'chance', 25, 0);
need([6,6,5,5,6], false, 'n6', 'X', 0); need([6,6,5,5,6], false, 'para', 10, 0); need([6,6,5,5,6], false, 'trip', 20, 0);
need([6,6,5,5,6], false, 'twopair', 20, 0); need([6,6,5,5,6], false, 'full', 30, 0); need([6,6,5,5,6], false, 'chance', 30, 0);
o.push('=== стриты: малый = 1-2-3-4-5, большой = 2-3-4-5-6 ===');
need([1,2,3,4,5], false, 'small', 15, 0); need([1,2,3,4,5], false, 'big', 'нет', 0);
need([2,3,4,5,6], false, 'big', 20, 0); need([2,3,4,5,6], false, 'small', 'нет', 0);
need([1,2,3,4,6], false, 'small', 'нет', 0); need([1,2,3,4,6], false, 'big', 'нет', 0);
need([1,2,3,4,5], true, 'small', 30, 0);
o.push('=== джокер = только единица пятого кубика ===');
need([6,6,3,2,6], false, 'para', 10, 1); need([6,6,3,2,6], false, 'n6', 'X', 1);   // три реальные шестёрки: грань 6 у джокера — обычный кубик
need([2,3,4,5,6], false, 'big', 20, 1); need([2,3,4,5,6], false, 'small', 'нет', 1);
need([2,6,5,5,1], false, 'twopair', 20, 1); need([6,6,2,3,1], false, 'n6', 'X', 1); need([6,6,2,3,1], false, 'trip', 20, 1);
need([5,5,5,2,1], false, 'full', 20, 1); need([2,2,2,2,1], false, 'poker', 60, 1);
need([1,2,3,4,1], false, 'small', 15, 1); need([1,2,3,4,1], false, 'big', 'нет', 1);
need([6,5,3,2,1], false, 'big', 20, 1); need([6,5,3,2,1], false, 'small', 'нет', 1);
need([3,3,1,4,1], false, 'chance', 10, 1); need([1,1,2,3,1], true, 'trip', 5, 1);
o.push('=== шанс один ===');
o.push((Combi.list([2,6,5,5,6], -1, true).filter(x => x.rid.indexOf('chance') === 0).length === 1 ? 'ok  ' : 'НЕ ТАК ') + 'строка «Шанс» в списке одна');
o.push('=== полный перебор ===');
let bad = 0, checked = 0, primer = [];
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) for (let d = 1; d <= 6; d++) {
  [1, 2, 6].forEach(face => {
    const dice = [a, b, c, d, face];
    const wild = face === 1;
    [false, true].forEach(first => {
      Combi.list(dice, 4, first).forEach(x => {
        checked++;
        const idx = x.use || [];
        if (new Set(idx).size !== idx.length) { bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': один кубик дважды → ' + x.how); return; }
        const jv = (wild && x.jokerAs > 0) ? x.jokerAs : dice[4];
        const s = idx.reduce((t, i) => t + (i === 4 ? jv : dice[i]), 0);
        if (x.base != null && ['para','trip','kare','twopair','full'].indexOf(x.rid) >= 0 && s !== x.base) {
          bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': [' + x.how + '] = ' + s + ', посчитано ' + x.base);
        }
        if (x.rid[0] === 'n') {
          const n = Number(x.rid.slice(1));
          let cnt = 0;
          const vals = wild ? [1,2,3,4,5,6] : [dice[4]];
          vals.forEach(v => { const dd = dice.slice(); dd[4] = v; cnt = Math.max(cnt, dd.filter(z => z === n).length); });
          if (x.value !== (cnt - 3) * n || x.isX !== (cnt === 3)) { bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': школа ' + x.value + ' != ' + ((cnt - 3) * n)); }
        }
        if (x.rid === 'small' || x.rid === 'big') {
          const want = x.rid === 'small' ? [1,2,3,4,5] : [2,3,4,5,6];
          const have = [];
          idx.forEach(i => have.push(i === 4 ? jv : dice[i]));
          const okSet = want.every(v => have.indexOf(v) >= 0) && idx.length === 5;
          if (!okSet) { bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': кубики [' + x.how + '] не дают ' + want.join('-')); }
        }
      });
    });
  });
}
o.push('проверено комбинаций: ' + checked + ' · расхождений: ' + bad);
if (primer.length) o.push(primer.join('\n'));
document.getElementById('o').textContent = o.join('\n');