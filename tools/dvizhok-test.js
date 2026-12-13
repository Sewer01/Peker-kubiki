const o = [];
function need(dice, first, rid, val, j) {
  const c = Combi.list(dice, j ? 4 : -1, first).find(x => x.rid === rid);
  const got = c ? (c.isX ? 'X' : c.value) : 'нет';
  o.push((String(got) === String(val) ? 'ok  ' : 'НЕ ТАК ') + dice.join('-') + (first ? ' x2' : '   ') + (j ? ' джокер' : '        ') + ' → ' + rid + ' = ' + got + (c && c.how ? '  [' + c.how + ']' : '') + '  (ожидалось ' + val + ')');
}
o.push('=== примеры игрока ===');
need([2,6,5,5,6], true, 'para', 25, 0); need([2,6,5,5,6], true, 'twopair', 45, 0); need([2,6,5,5,6], true, 'chance1', 25, 0);
need([6,6,5,5,6], false, 'n6', 'X', 0); need([6,6,5,5,6], false, 'para', 10, 0); need([6,6,5,5,6], false, 'trip', 20, 0);
need([6,6,5,5,6], false, 'twopair', 20, 0); need([6,6,5,5,6], false, 'full', 30, 0); need([6,6,5,5,6], false, 'chance1', 30, 0);
o.push('=== джокер ===');
need([2,6,5,5,1], false, 'twopair', 20, 1); need([6,6,1,2,3], false, 'n6', 'X', 1); need([6,6,1,2,3], false, 'trip', 20, 1);
need([5,5,5,2,1], false, 'full', 20, 1); need([2,2,2,2,1], false, 'poker', 60, 1); need([1,2,3,4,1], false, 'big', 20, 1);
need([3,3,1,4,1], false, 'chance1', 10, 1); need([1,1,2,3,1], true, 'trip', 5, 1);
need([6,5,3,2,1], false, 'para', 10, 1); need([6,5,3,2,1], false, 'big', 20, 1); need([6,5,3,2,1], false, 'small', 15, 1);
need([6,5,3,2,1], false, 'trip', 'нет', 1);
o.push('=== джокер не тратится, если не нужен (в скобках — из каких кубиков) ===');
need([6,6,3,2,6], false, 'para', 10, 1);
o.push('=== полный перебор ===');
let bad = 0, checked = 0, primer = [];
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) for (let d = 1; d <= 6; d++) {
  [1, 3, 5].forEach(face => {
    const dice = [a, b, c, d, face];
    [false, true].forEach(first => {
      Combi.list(dice, 4, first).forEach(x => {
        checked++;
        const idx = x.use || [];
        if (new Set(idx).size !== idx.length) { bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': один кубик дважды → ' + x.how); return; }
        const jv = x.jokerAs > 0 ? x.jokerAs : dice[4];
        const s = idx.reduce((t, i) => t + (i === 4 ? jv : dice[i]), 0);
        if (x.base != null && ['para', 'trip', 'kare', 'twopair', 'full'].indexOf(x.rid) >= 0 && s !== x.base) {
          bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': [' + x.how + '] = ' + s + ', посчитано ' + x.base);
        }
        if (x.rid[0] === 'n') {
          const n = Number(x.rid.slice(1));
          let cnt = 0;
          for (let v = 1; v <= 6; v++) { const dd = dice.slice(); dd[4] = v; cnt = Math.max(cnt, dd.filter(z => z === n).length); }
          if (x.value !== (cnt - 3) * n || x.isX !== (cnt === 3)) { bad++; if (primer.length < 4) primer.push(dice.join('-') + ' ' + x.rid + ': школа ' + x.value + ' != ' + ((cnt - 3) * n)); }
        }
      });
    });
  });
}
o.push('проверено комбинаций: ' + checked + ' · расхождений: ' + bad);
if (primer.length) o.push(primer.join('\n'));
document.getElementById('o').textContent = o.join('\n');