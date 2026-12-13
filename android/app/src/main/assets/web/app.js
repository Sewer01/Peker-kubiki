// Игра «шестёрки»: у каждого игрока 6 полос (попыток) на каждую строку + 7-я клетка — премия строки.
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const key = (p, r, s) => p + '|' + r + '|' + s;

// kind: 'school' — ряды 1–6 (очки = (кубиков − 3) × номер, 3 кубика = Х),
//       'line' — комбинации, 'chance' — два ряда «Шанс», заполняются с одной комбинации.
// pick — готовые значения для быстрого выбора (шаг 5), rows — две строки кнопок.
const DEFAULT_ROWS = [
  { id: 'n1', name: '1', alias: ['один', 'первый', 'единицы', 'единички', 'единка'], kind: 'school', num: 1, group: 0 },
  { id: 'n2', name: '2', alias: ['два', 'второй', 'двойки', 'двойка', 'двести'], kind: 'school', num: 2, group: 0 },
  { id: 'n3', name: '3', alias: ['три', 'третий', 'тройки', 'триста'], kind: 'school', num: 3, group: 0 },
  { id: 'n4', name: '4', alias: ['четыре', 'четвёртый', 'четвёрки', 'четверки', 'четвёрка', 'четыреста'], kind: 'school', num: 4, group: 0 },
  { id: 'n5', name: '5', alias: ['пять', 'пятый', 'пятёрки', 'пятьерки', 'пятёрка', 'пятьсот', 'питёрки', 'питёрка'], kind: 'school', num: 5, group: 0 },
  { id: 'n6', name: '6', alias: ['шесть', 'шестой', 'шестёрки', 'шестерки', 'шестёрка', 'шестьсот'], kind: 'school', num: 6, group: 0 },
  { id: 'para', name: 'Пара', alias: ['одна пара'], kind: 'line', group: 1, pick: { from: 5, to: 25, step: 5 } },
  { id: 'trip', name: 'Тройка', alias: ['три одинаковых', 'три одинаковые', 'треугольник', 'треуголник'], kind: 'line', group: 1, pick: { from: 5, to: 35, step: 5 } },
  { id: 'kare', name: 'Каре', alias: ['четыре одинаковых', 'четыре одинаковые', 'квадрат'], kind: 'line', group: 1, pick: { from: 5, to: 50, step: 5 } },
  { id: 'twopair', name: 'Две пары', alias: ['два плюс два', 'два и два', 'два два'], kind: 'line', group: 2, pick: { from: 5, to: 50, step: 5 } },
  { id: 'full', name: 'Фул', alias: ['три плюс два', 'два плюс три', 'три и два', 'два и три', 'три два', 'два три', 'фулл', 'фулл хаус'], kind: 'line', group: 2, pick: { from: 5, to: 60, step: 5 } },
  { id: 'small', name: 'Малый стрит', alias: ['малый', 'маленький стрит', 'малыш'], kind: 'line', group: 3, pick: { list: [15, 30] } },
  { id: 'big', name: 'Большой стрит', alias: ['большой'], kind: 'line', group: 3, pick: { list: [20, 40] } },
  { id: 'chance1', name: 'Шанс', alias: ['шанс', 'шанс один', 'сумма'], kind: 'chance', group: 4, pick: { from: 5, to: 30, step: 5 } },
  { id: 'chance2', name: 'Шанс', alias: ['шанс', 'шанс два', 'сумма'], kind: 'chance', group: 4, pick: { from: 5, to: 30, step: 5 } },
  { id: 'poker', name: 'Покер', alias: [], kind: 'line', group: 5, pick: { rows: [[55, 60, 65, 70, 75, 80], [110, 120, 130, 140, 150, 160]] } }
];

const DEFAULT_SETTINGS = {
  strips: 6,              // сколько полос (попыток) на каждую строку
  schoolStep: 5,          // премия ряда школы = schoolStep × номер ряда
  schoolAllXBonus: 200,   // вся школа Х в полосе
  schoolPenalty: 100,     // штраф, если сумма школы в полосе отрицательная
  linePremium: 'max',     // 'max' — максимум игрока в строке, 'fixed' — фиксированная
  linePremiumFixed: 10,
  chancePremium: false,   // давать ли премию за ряды «Шанс»
  killOnNegative: true,   // минус лишает премий
  killOnX: true,          // X (прокол) вне школы лишает премий
  fillDir: 'ltr'          // в какую сторону идут полосы: ltr — слева направо, rtl — справа налево
};

function defaultState() {
  return {
    version: 4, party: 1, seq: 1,
    players: [{ id: 'p1', name: 'Игрок 1' }, { id: 'p2', name: 'Игрок 2' }],
    rounds: DEFAULT_ROWS.map(r => Object.assign({}, r, { alias: r.alias.slice() })),
    cells: {}, bank: {}, lastInput: null,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    voice: { mode: 'auto', tts: true, wake: true, deviceId: '' }
  };
}

let state = defaultState();
let undoStack = [];
let serverOk = false;
let voskReady = false;
let stateRebuilt = false;
let chanceRestored = false;
let calcCache = null;

/* ---------------- хранение ---------------- */
function migrateCells(s) {
  const out = {};
  Object.keys(s.cells || {}).forEach(k => {
    const c = s.cells[k];
    if (typeof c === 'number' || typeof c === 'string') { s.cells[k] = { v: Number(c) || 0, x: false, t: 1 }; }
  });
  // старый формат «игрок|строка» без номера полосы → кладём в первую полосу
  Object.keys(s.cells || {}).forEach(k => {
    if (k.split('|').length === 2) { out[k + '|0'] = s.cells[k]; delete s.cells[k]; }
    else out[k] = s.cells[k];
  });
  s.cells = out;
  s.seq = s.seq || (Object.keys(s.cells).length + 1);
  delete s.scores;
  return s;
}

function sanitize(s) {
  const d = defaultState();
  if (!s || typeof s !== 'object') return d;
  // Сохранение с другой сеткой (было по одной клетке на строку) — начинаем заново, имена бережём.
  if (s.version !== 4) {
    const keep = Array.isArray(s.players) && s.players.length
      ? s.players.slice(0, 6).map((p, i) => ({ id: 'p' + (i + 1), name: p.name || ('Игрок ' + (i + 1)) }))
      : d.players;
    stateRebuilt = (s.version === 2 || s.version === 3) ? false : true;
    return Object.assign(d, { players: keep });
  }
  s.players = Array.isArray(s.players) && s.players.length ? s.players.slice(0, 6) : d.players;
  s.rounds = Array.isArray(s.rounds) && s.rounds.length ? s.rounds : d.rounds;
  s.players.forEach((p, i) => { p.id = p.id || 'p' + (i + 1); p.name = p.name || ('Игрок ' + (i + 1)); });
  s.rounds.forEach((r, i) => {
    r.id = r.id || 'r' + (i + 1); r.name = r.name || ('Поле ' + (i + 1));
    r.alias = Array.isArray(r.alias) ? r.alias : [];
    r.kind = r.kind || 'line';
    r.group = typeof r.group === 'number' ? r.group : 0;
    if (r.kind === 'school' && !r.num) {
      const n = parseInt(String(r.name).replace(/\D/g, ''), 10);
      r.num = isNaN(n) ? i + 1 : n;
    }
    const def = DEFAULT_ROWS.find(x => x.id === r.id);
    if (def) {
      if (!r.pick && def.pick) r.pick = def.pick;
      if (def.kind === 'chance') r.name = def.name;   // «Шанс 1/2» из старого сохранения → «Шанс»
      def.alias.forEach(a => { if (r.alias.indexOf(a) < 0) r.alias.push(a); });  // новые слова подтягиваются в старую партию
    }
  });
  // строк «Шанс» снова две: если сохранение успели свести к одной — возвращаем вторую
  const chanceRows = s.rounds.filter(r => r.kind === 'chance');
  if (chanceRows.length === 1) {
    const only = chanceRows[0];
    only.id = 'chance1'; only.name = 'Шанс';
    if (s.cells) Object.keys(s.cells).forEach(k => {
      const p = k.split('|');
      if (p[1] === 'chance' || p[1] === 'chance2') { p[1] = 'chance1'; s.cells[p.join('|')] = s.cells[k]; delete s.cells[k]; }
    });
    if (s.lastInput && (s.lastInput.rid === 'chance' || s.lastInput.rid === 'chance2')) s.lastInput.rid = 'chance1';
    const def = DEFAULT_ROWS.find(r => r.id === 'chance2');
    if (def) s.rounds.splice(s.rounds.indexOf(only) + 1, 0, Object.assign({}, def, { alias: def.alias.slice() }));
    chanceRestored = true;
  }
  s.bank = s.bank || {};
  s.lastInput = (s.lastInput && s.lastInput.pid) ? s.lastInput : null;
  s.settings = Object.assign({}, DEFAULT_SETTINGS, s.settings || {});
  s.settings.strips = Math.max(1, Math.min(8, Number(s.settings.strips) || 6));
  s.voice = Object.assign(d.voice, s.voice || {});
  s.party = s.party || 1;
  return migrateCells(s);
}

async function load() {
  let raw = null;
  try {
    const r = await fetch('/api/health');
    if (r.ok) { const h = await r.json(); serverOk = true; voskReady = !!h.vosk; }
  } catch (e) { serverOk = false; }
  if (serverOk) {
    try { const r = await fetch('/api/state'); if (r.ok) raw = await r.json(); } catch (e) { }
  }
  if ((!raw || !Object.keys(raw).length) && !stateRebuilt) {
    try {
      const local = JSON.parse(localStorage.getItem('dice66') || 'null');
      if (local && local.version === 4) raw = local;
    } catch (e) { }
  }
  state = sanitize(raw);
}

let saveTimer = null;
function save() {
  const s = JSON.stringify(state);
  try { localStorage.setItem('dice66', s); } catch (e) { }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!serverOk) return;
    fetch('/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: s })
      .catch(() => { });
  }, 300);
}

function snapshot() {
  undoStack.push(JSON.stringify({
    cells: state.cells, bank: state.bank, party: state.party, seq: state.seq,
    players: state.players, rounds: state.rounds, settings: state.settings
  }));
  if (undoStack.length > 50) undoStack.shift();
}

function undo() {
  if (!undoStack.length) { toast('Отменять нечего', true); return false; }
  Object.assign(state, JSON.parse(undoStack.pop()));
  save(); render(); renderSettings();
  return true;
}

// Крайний ввод храним в самих данных, поэтому «отмена» работает и после перезапуска программы.
function rollbackLast() {
  const l = state.lastInput;
  if (!l || !l.pid) return false;
  const p = playerById(l.pid), r = roundById(l.rid), k = key(l.pid, l.rid, l.strip);
  if (!p || !r) { state.lastInput = null; return false; }
  if (!state.cells[k]) { state.lastInput = null; save(); render(); return false; }
  if (l.had) state.cells[k] = { v: l.had.v, x: !!l.had.x, t: state.seq++ }; else delete state.cells[k];
  state.lastInput = null;
  save(); render();
  log('отменён крайний ввод: ' + p.name + ', ' + r.name + ' (полоса ' + (l.strip + 1) + ')', 'ok');
  speak(p.name + ', отменено');
  return true;
}

// Один и тот же откат — и для кнопки, и для слова «отмена».
function undoCommand() {
  closePad();
  if (undoStack.length) { if (undo()) { log('отменено: крайний ввод', 'ok'); speak('отменено'); } return; }
  if (rollbackLast()) return;
  toast('Отменять нечего', true); speak('отменять нечего'); log('отмена: нечего отменять', 'err');
}

/* ---------------- правила ---------------- */
const N = () => Number(state.settings.strips) || 6;
const entryRows = () => state.rounds.filter(r => r.kind !== 'total');
const schoolRows = () => state.rounds.filter(r => r.kind === 'school');
const cellOf = (pid, rid, s) => state.cells[key(pid, rid, s)];
const cellPoints = (c) => (!c || c.x) ? 0 : (Number(c.v) || 0);
const playerById = (pid) => state.players.find(p => p.id === pid);
const roundById = (rid) => state.rounds.find(r => r.id === rid);
const filledCount = (pid) => entryRows().reduce((a, r) => {
  for (let s = 0; s < N(); s++) if (cellOf(pid, r.id, s)) a++;
  return a;
}, 0);
// Порядок полос: слева направо или справа налево — куда идём при автоматическом выборе клетки.
const stripOrder = () => {
  const a = [];
  for (let s = 0; s < N(); s++) a.push(s);
  return state.settings.fillDir === 'rtl' ? a.reverse() : a;
};
const firstEmptyStrip = (pid, rid) => {
  const list = stripOrder();
  for (let i = 0; i < list.length; i++) if (!cellOf(pid, rid, list[i])) return list[i];
  return -1;
};
const nextEmptyRow = (pid) => entryRows().find(r => firstEmptyStrip(pid, r.id) >= 0);

// Куда попадёт запись: группа «шанс» заполняется колонками (сверху вниз, потом следующая полоса),
// остальные строки — первая пустая полоса строки.
function targetCell(pid, rids) {
  const list = (rids && rids.length ? rids.map(roundById).filter(Boolean) : entryRows());
  const chance = list.length > 1 && list.every(r => r.kind === 'chance');
  const order = stripOrder();
  if (chance) {
    for (let i = 0; i < order.length; i++) {
      for (let j = 0; j < list.length; j++) {
        if (!cellOf(pid, list[j].id, order[i])) return { rid: list[j].id, strip: order[i] };
      }
    }
    return null;
  }
  for (let j = 0; j < list.length; j++) {
    const s = firstEmptyStrip(pid, list[j].id);
    if (s >= 0) return { rid: list[j].id, strip: s };
  }
  return null;
}

// Полный расчёт: клетки, закрытие строк, премии строк, штрафы полос, итог.
function calc(force) {
  if (calcCache && !force) return calcCache;
  const S = state.settings, strips = N();
  const rows = entryRows();
  const res = { row: {}, byRow: {}, byCol: {}, strip: {}, premia: {}, rowPrems: {}, colPrems: {}, lost: {}, credited: {}, deadRow: {}, deadCol: {} };

  // 1) состояние каждой строки у каждого игрока
  state.players.forEach(p => {
    rows.forEach(r => {
      const st = { filled: 0, closed: false, last: 0, sum: 0, max: 0, neg: false, prokol: false, allX: true };
      for (let s = 0; s < strips; s++) {
        const c = cellOf(p.id, r.id, s);
        if (!c) { st.allX = false; continue; }
        st.filled++;
        st.last = Math.max(st.last, c.t || 0);
        if (c.x) { if (r.kind !== 'school') st.prokol = true; continue; }
        st.allX = false;
        const v = Number(c.v) || 0;
        st.sum += v;
        if (v > st.max) st.max = v;
        if (v < 0) st.neg = true;
      }
      st.closed = st.filled >= strips;
      res.row[p.id + '|' + r.id] = st;
    });
  });

  // 2) минус или прокол снимает премию только СВОЕЙ строки и СВОЕЙ колонки
  state.players.forEach(p => {
    rows.forEach(r => {
      for (let s = 0; s < strips; s++) {
        const c = cellOf(p.id, r.id, s);
        if (!c) continue;
        const why = (c.x && r.kind !== 'school' && S.killOnX) ? 'отказ'
          : (!c.x && (Number(c.v) || 0) < 0 && S.killOnNegative) ? 'минус' : '';
        if (!why) continue;
        res.deadRow[p.id + '|' + r.id] = why;
        res.deadCol[p.id + '|' + s] = why;
      }
    });
  });

  // 3) премия строки: забирает первый, кто закрыл все полосы и не потерял премию в этой строке
  rows.forEach(r => {
    res.byRow[r.id] = null;
    if (r.kind === 'chance' && !S.chancePremium) return;
    const cand = state.players
      .map(p => ({ p: p, st: res.row[p.id + '|' + r.id] }))
      .filter(o => o.st.closed && !res.deadRow[o.p.id + '|' + r.id])
      .sort((a, b) => a.st.last - b.st.last);
    if (!cand.length) return;
    let value;
    if (r.kind === 'school') value = (Number(S.schoolStep) || 0) * (r.num || 1);
    else if (S.linePremium === 'fixed') value = Number(S.linePremiumFixed) || 0;
    else value = cand[0].st.max;
    if (!(value > 0)) return;
    res.byRow[r.id] = { pid: cand[0].p.id, value: value };
  });

  // 3) полосы: очки, штраф за школу, бонус «вся школа Х»
  state.players.forEach(p => {
    for (let s = 0; s < strips; s++) {
      const st = { points: 0, schoolSum: 0, schoolFilled: 0, schoolDone: 0, schoolAllX: true, penalty: 0, allX: true, filled: 0, last: 0, max: 0, neg: false, prokol: false, closed: false };
      rows.forEach(r => {
        const c = cellOf(p.id, r.id, s);
        if (!c) { st.allX = false; if (r.kind === 'school') st.schoolAllX = false; return; }
        if (r.kind === 'school') st.schoolDone++;
        st.filled++;
        st.last = Math.max(st.last, c.t || 0);
        if (c.x) { if (r.kind !== 'school') { st.allX = false; st.prokol = true; } return; }   // X вне школы — не «всё Х»
        st.allX = false;
        const v = Number(c.v) || 0;
        st.points += v;
        if (v > st.max) st.max = v;
        if (v < 0) st.neg = true;
        if (r.kind === 'school') { st.schoolSum += v; st.schoolFilled++; st.schoolAllX = false; }
      });
      st.schoolAllX = st.schoolAllX && schoolRows().length > 0 && st.schoolFilled === schoolRows().length;
      st.closed = st.filled >= rows.length;
      st.bonusAllX = 0;
      if (st.schoolAllX) st.bonusAllX = Number(S.schoolAllXBonus) || 0;
      // Штраф за отрицательную школу — только когда школа в этой колонке заполнена целиком
      const schoolNeed = schoolRows().length;
      st.penalty = (schoolNeed > 0 && st.schoolDone === schoolNeed && st.schoolSum < 0)
        ? -Math.abs(Number(S.schoolPenalty) || 0) : 0;
      st.total = st.points + st.penalty;
      res.strip[p.id + '|' + s] = st;
    }
  });

  // 3б) премия колонки (полосы) — та же логика, что и поперёк строки: забирает первый закрывший
  for (let s = 0; s < strips; s++) {
    res.byCol[s] = null;
    const cand = state.players
      .map(p => ({ p: p, st: res.strip[p.id + '|' + s] }))
      .filter(o => o.st.closed && !res.deadCol[o.p.id + '|' + s])
      .sort((a, b) => a.st.last - b.st.last);
    if (!cand.length) continue;
    const value = cand[0].st.max;
    if (!(value > 0)) continue;
    res.byCol[s] = { pid: cand[0].p.id, value: value };
  }

  // 4) премии игрока: отдельно по строкам и отдельно по колонкам (+ бонус «вся школа Х» — он за колонку)
  state.players.forEach(p => {
    let sum = 0, lost = 0, byRows = 0, byCols = 0;
    rows.forEach(r => {
      const b = res.byRow[r.id];
      if (b && b.pid === p.id) { sum += b.value; byRows += b.value; } else if (res.deadRow[p.id + '|' + r.id]) lost++;
    });
    for (let s = 0; s < strips; s++) {
      const b = res.byCol[s];
      if (b && b.pid === p.id) { sum += b.value; byCols += b.value; }
      byCols += res.strip[p.id + '|' + s].bonusAllX;
      sum += res.strip[p.id + '|' + s].bonusAllX;
      if (res.deadCol[p.id + '|' + s]) lost++;
    }
    res.premia[p.id] = sum;
    res.rowPrems[p.id] = byRows;
    res.colPrems[p.id] = byCols;
    res.lost[p.id] = lost;
    res.credited[p.id] = true;
  });

  calcCache = res;
  return res;
}

const stripPoints = (pid, s) => calc().strip[pid + '|' + s].points + calc().strip[pid + '|' + s].penalty;
const sheetPoints = (pid) => { let a = 0; for (let s = 0; s < N(); s++) a += stripPoints(pid, s); return a; };
const premiumOf = (pid) => calc().premia[pid] || 0;
const partyTotal = (pid) => sheetPoints(pid) + premiumOf(pid);
const grand = (pid) => (Number(state.bank[pid]) || 0) + partyTotal(pid);

// Чей сейчас ход: игрок, идущий после того, кто вносил последнюю запись.
// Пока в партии нет ни одной записи — хода нет, писать может любой.
// Последняя внесённая запись: её и только её можно править или очищать.
function lastCellRef() {
  let best = null;
  Object.keys(state.cells).forEach(k => {
    const c = state.cells[k], t = c && c.t ? c.t : 0;
    if (c && (!best || t > best.t)) best = { k: k, t: t };
  });
  if (!best) return null;
  const parts = best.k.split('|');
  return { pid: parts[0], rid: parts[1], strip: Number(parts[2]) };
}

function editableCell(pid, rid, strip) {
  const l = lastCellRef();
  return !!l && l.pid === pid && l.rid === rid && l.strip === strip;
}

function onlyLastEdit() {
  toast('Править и очищать можно только последнюю запись', true);
  speak('можно править только последнюю запись');
  log('отклонено: правка не последней записи', 'err');
}

function turnPlayer() {
  const list = state.players;
  if (!list.length) return null;
  const last = lastCellRef();
  if (!last) return null;
  const i = list.findIndex(p => p.id === last.pid);
  if (i < 0) return null;
  return list[(i + 1) % list.length].id;
}

// Следующая клетка по порядку: обычно первая пустая полоса строки, для шансов — колонками (сверху вниз).
function nextSlot(pid, rid) {
  const r = roundById(rid);
  if (r && r.kind === 'chance') {
    const pair = entryRows().filter(x => x.kind === 'chance');
    const order = stripOrder();
    for (let i = 0; i < order.length; i++) {
      for (let j = 0; j < pair.length; j++) {
        if (!cellOf(pid, pair[j].id, order[i])) return { rid: pair[j].id, strip: order[i] };
      }
    }
    return { rid: rid, strip: -1 };
  }
  return { rid: rid, strip: firstEmptyStrip(pid, rid) };
}

/* ---------------- таблица ---------------- */
function render() {
  calcCache = null;
  const pr = calc();
  const t = $('#board');
  const strips = N();
  const turnPid = turnPlayer();
  const lastCell = lastCellRef();      // её можно править — подсветим
  const rows = entryRows();
  const max = Math.max.apply(null, state.players.map(p => grand(p.id)).concat([-Infinity]));
  const perPlayer = strips + 1;

  let h = '<thead><tr><th class="corner rowhead" rowspan="2">Поле</th>';
  state.players.forEach((p, pi) => {
    const closed = rows.filter(r => pr.row[p.id + '|' + r.id].closed).length;
    h += '<th colspan="' + perPlayer + '" class="' + (turnPid === p.id ? 'turn ' : '') + (pi ? 'pstart' : '') + '">' +
      '<span class="pname">' + esc(p.name) + (turnPid === p.id ? '<i class="turnbadge">ход</i>' : '') + '</span><span class="psub">всего ' + grand(p.id) +
      ' · строк закрыто ' + closed + '/' + rows.length + (pr.lost[p.id] ? ' · снято премий: ' + pr.lost[p.id] : '') + '</span></th>';
  });
  h += '</tr><tr class="strips">';
  state.players.forEach((p, pi) => {
    for (let s = 0; s < strips; s++) h += '<th class="st' + (pi && !s ? ' pstart' : '') + '">' + (s + 1) + '</th>';
    h += '<th class="st pr" title="Премия строки">пр.</th>';
  });
  h += '</tr></thead><tbody>';

  let group = null;
  rows.forEach(r => {
    if (group !== null && r.group !== group) h += sepRow(perPlayer);
    group = r.group;
    h += '<tr><th class="rowhead">' + esc(r.name) + rowHint(r, pr) + '</th>';
    state.players.forEach(p => {
      for (let s = 0; s < strips; s++) h += cellHtml(p, r, s, pr, lastCell);
      h += premiumCell(p, r, pr);
    });
    h += '</tr>';
  });

  // премия за колонку (полосу) — сразу после Покера, отбита жёлтой линией
  h += sepRow(perPlayer, true);
  h += '<tr class="colprem"><th class="rowhead" title="Премия за первое закрытие колонки целиком: максимум в колонке">Премия колонки</th>';
  state.players.forEach((p, pi) => {
    for (let s = 0; s < strips; s++) h += colPremiumCell(p, s, pr);
    h += '<td class="cell readonly prcell na" title="итоги премий — в строке «Итог колонки»">·</td>';
  });
  h += '</tr>';

  // итоги: по колонкам, а в колонке премий — только суммы премий по строкам
  h += sepRow(perPlayer, true);
  h += '<tr class="total"><th class="rowhead" title="Очки каждой колонки; в клетке «пр.» — сумма премий по строкам (премии колонок считаются в общей сумме)">Итог колонки</th>';
  state.players.forEach((p, pi) => {
    for (let s = 0; s < strips; s++) {
      const st = pr.strip[p.id + '|' + s];
      h += '<td class="cell readonly sum' + (pi && !s ? ' pstart' : '') + (st.penalty ? ' neg' : '') + '" title="очки ' + st.points +
        (st.penalty ? ', штраф ' + st.penalty : '') + '">' + (st.filled ? stripPoints(p.id, s) : '·') + '</td>';
    }
    const v = pr.rowPrems[p.id];
    h += '<td class="cell readonly sum total-cell" title="премии по строкам' +
      (pr.colPrems[p.id] > 0 ? '; премии колонок +' + pr.colPrems[p.id] + ' учтены в итоге партии' : '') + '">' +
      (v > 0 ? v : '·') + '</td>';
  });
  h += '</tr>';

  // итоги партии и всех партий — разница относительно среднего: в сумме у всех ноль
  const diffs = zeroSum(state.players.map(p => partyTotal(p.id)));
  const gDiffs = zeroSum(state.players.map(p => grand(p.id)));
  h += '<tr class="total"><th class="rowhead" title="Разница относительно среднего по партии: у всех игроков в сумме ноль">Итог партии</th>';
  state.players.forEach((p, pi) => {
    const t = partyTotal(p.id);
    h += diffCell(diffs[pi], t, perPlayer, (pi ? ' pstart' : ''),
      'очки ' + t + ' = ' + sheetPoints(p.id) + ' по колонкам + ' + premiumOf(p.id) + ' премий' +
      ' (по строкам ' + pr.rowPrems[p.id] + ', по колонкам ' + pr.colPrems[p.id] + ');' +
      ' средняя по партии ' + Math.round(state.players.reduce((a, q) => a + partyTotal(q.id), 0) / state.players.length) +
      ', разница ' + (diffs[pi] > 0 ? '+' : '') + diffs[pi]);
  });
  h += '</tr><tr class="grand"><th class="rowhead" title="Разница относительно среднего по всем партиям: у всех игроков в сумме ноль">Всего с прошлых партий</th>';
  state.players.forEach((p, pi) => {
    const g = grand(p.id);
    h += diffCell(gDiffs[pi], g, perPlayer, (pi ? ' pstart' : '') + (grand(p.id) === max ? ' lead' : ''),
      'очки ' + g + ' = ' + (Number(state.bank[p.id]) || 0) + ' с прошлых партий + ' + partyTotal(p.id) +
      ' эта партия; разница ' + (gDiffs[pi] > 0 ? '+' : '') + gDiffs[pi]);
  });
  h += '</tr></tbody>';
  t.innerHTML = h;

  $$('#board td.cell[data-s]').forEach(td => {
    const go = () => openPad(td.dataset.p, td.dataset.r, Number(td.dataset.s));
    td.addEventListener('click', go);
    td.addEventListener('keydown', e => {
      if (!$('#padOverlay').classList.contains('hidden')) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    });
  });

  $('#partyLabel').textContent = 'партия ' + state.party + ' · премия: ' +
    state.players.map(p => p.name + ' ' + (pr.premia[p.id] > 0 ? pr.premia[p.id] : '—')).join(', ');
  $('#btnUndo').disabled = !(undoStack.length || state.lastInput);
  const p = state.players[0];
  $('#hintExample').textContent = p ? p.name + ', 4, минус восемь' : 'имя, поле, очки';
  diceSync();   // сообщаем окну кубиков, кто ходит и какие строки закрыты (и после ручного ввода)
}

function sepRow(span, gold) {
  return '<tr class="sep' + (gold ? ' gold' : '') + '"><th class="rowhead"></th><td colspan="' + span * state.players.length + '"></td></tr>';
}

function cellHtml(p, r, s, pr, last) {
  const c = cellOf(p.id, r.id, s);
  const isX = c && c.x;
  const neg = c && !c.x && (Number(c.v) || 0) < 0;
  const isLast = !!c && !!last && last.pid === p.id && last.rid === r.id && last.strip === s;
  const cls = ['cell', s === 0 ? 'pstart' : '', c ? 'set' : 'empty', isX ? (r.kind === 'school' ? 'schoolx' : 'xmark') : '',
    neg ? 'neg' : '', isLast ? 'last' : ''].join(' ');
  const txt = !c ? '' : (isX ? (r.kind === 'school' ? 'X' : '---') : c.v);   // вне школы «отказ» — длинная черта
  const label = esc(p.name) + ', ' + esc(r.name) + ', полоса ' + (s + 1) +
    (c ? (isX ? (r.kind === 'school' ? ', свои' : ', отказ') : ', ' + c.v) : ', пусто') + (isLast ? ', последняя — её можно править' : '');
  return '<td class="' + cls + '" data-p="' + p.id + '" data-r="' + r.id + '" data-s="' + s +
    '" tabindex="0" role="button" aria-label="' + label + '">' + txt + '</td>';
}

function premiumCell(p, r, pr) {
  const w = pr.byRow[r.id];
  const st = pr.row[p.id + '|' + r.id];
  let txt, cls = 'cell readonly prcell';
  if (r.kind === 'chance' && !state.settings.chancePremium) return '<td class="cell readonly prcell xmark" title="в «шанс» премия не ставится">X</td>';
  const dead = pr.deadRow[p.id + '|' + r.id];
  if (dead) return '<td class="cell readonly prcell xmark" title="премия строки снята: ' + dead + ' в этой строке">X</td>';
  if (w && w.pid === p.id) { txt = '+' + w.value; cls += ' won'; }
  else if (w) { txt = 'X'; cls += ' xmark'; }          // премию уже забрал другой — сразу видно
  else if (!st.closed) { txt = st.filled ? st.filled + '/' + N() : '·'; cls += ' wait'; }
  else { txt = 'X'; cls += ' xmark'; }
  const tip = w && w.pid === p.id ? 'премия за первое закрытие строки: +' + w.value
    : w ? 'премию строки забрал ' + playerById(w.pid).name
      : st.neg ? 'минус в строке — премии нет'
        : st.prokol ? 'отказ в строке — премии нет'
          : 'заполнены не все полосы: ' + st.filled + ' из ' + N();
  return '<td class="' + cls + '" title="' + esc(tip) + '">' + txt + '</td>';
}

function colPremiumCell(p, s, pr) {
  const st = pr.strip[p.id + '|' + s];
  const w = pr.byCol[s];
  const cls0 = 'cell readonly prcell' + (s === 0 ? ' pstart' : '');
  const dead = pr.deadCol[p.id + '|' + s];
  if (dead) return '<td class="' + cls0 + ' xmark" title="премия колонки снята: ' + dead + ' в этой колонке">X</td>';
  if (w && w.pid === p.id) return '<td class="' + cls0 + ' won" title="колонка закрыта первой: +' + w.value + '">' + '+' + w.value + '</td>';
  if (w) return '<td class="' + cls0 + ' xmark" title="премию колонки забрал ' + esc(playerById(w.pid).name) + '">X</td>';
  if (!st.closed) {
    const tip = w ? 'премию колонки забрал ' + playerById(w.pid).name : 'колонка закрыта не полностью: ' + st.filled + ' из ' + entryRows().length;
    return '<td class="' + cls0 + ' wait" title="' + esc(tip) + '">' + (st.filled ? st.filled + '/' + entryRows().length : '·') + '</td>';
  }
  const tip = w ? 'премию колонки забрал ' + playerById(w.pid).name : 'колонка закрыта, но премию сняли';
  return '<td class="' + cls0 + ' xmark" title="' + esc(tip) + '">X</td>';
}

function premiumTip(p, pr) {
  const lost = pr.lost[p.id] || 0;
  return lost ? ('линий с минусом или отказом: ' + lost) : 'сумма премий по строкам и колонкам';
}

function rowHint(r, pr) {
  const S = state.settings;
  let txt = '';
  if (r.kind === 'school' && (Number(S.schoolStep) || 0) > 0) txt = '+' + S.schoolStep * (r.num || 1);
  else if (r.kind === 'line') txt = S.linePremium === 'fixed' ? '+' + (Number(S.linePremiumFixed) || 0) : '+макс';
  else if (r.kind === 'chance' && S.chancePremium) txt = '+макс';
  if (!txt) return '';
  const b = pr.byRow[r.id];
  return '<i class="rowbonus"' + (b ? ' title="премию забрал ' + esc(playerById(b.pid).name) + '"' : '') + '>' + txt + '</i>';
}

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// Разница, у которой сумма по всем игрокам равна нулю.
// Для двух игроков — полная разница между ними (+N и −N), для трёх и больше — относительно среднего.
function zeroSum(values) {
  const n = values.length;
  if (!n) return [];
  if (n === 2) { const d = values[0] - values[1]; return [d, -d]; }
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const raw = values.map(v => v - mean);
  const out = raw.map(v => Math.floor(v));
  const rest = -out.reduce((a, b) => a + b, 0);          // целые единицы, которые надо раздать, чтобы сумма стала ноль
  const frac = raw.map((v, i) => i).sort((a, b) => (raw[b] - Math.floor(raw[b])) - (raw[a] - Math.floor(raw[a])));
  for (let i = 0; i < rest; i++) out[frac[i % n]]++;
  return out;
}

function diffCell(diff, total, span, extraCls, tip) {
  const txt = diff === 0 ? '0' : (diff > 0 ? '+' : '-') + Math.abs(diff);
  const cls = 'cell readonly diff' + (diff > 0 ? ' up' : diff < 0 ? ' down' : '') + (extraCls || '');
  return '<td class="' + cls + '" colspan="' + span + '" title="' + esc(tip || ('очки ' + total)) + '">' + txt +
    '<span class="absg">всего ' + total + '</span></td>';
}

/* ---------------- ввод ---------------- */
function notYourTurn(pid) {
  const p = playerById(pid);
  toast('Сейчас ход ' + (p ? p.name : 'другого игрока'), true);
  speak('сейчас ход ' + (p ? p.name : 'другой игрок'));
  log('отклонено: не его очередь (ходит ' + (p ? p.name : '?') + ')', 'err');
}

function setScore(pid, rid, strip, value, source, isX) {
  if (!roundById(rid)) return false;
  let k = key(pid, rid, strip);
  let prev = state.cells[k];
  let moved = false;
  if (!prev) {
    // пустую клетку заполняет только тот, чей ход, и только следующую по порядку
    const tp = turnPlayer();
    if (tp && tp !== pid) { notYourTurn(tp); return false; }
    const t = nextSlot(pid, rid);
    if (t.strip >= 0 && (t.rid !== rid || t.strip !== strip)) {
      rid = t.rid; strip = t.strip; moved = true;
      k = key(pid, rid, strip); prev = state.cells[k];
    }
  }
  if (prev && !editableCell(pid, rid, strip)) { onlyLastEdit(); return false; }
  const r = roundById(rid);
  if (prev && !!prev.x === !!isX && (!isX && Number(prev.v) === Number(value))) return true;
  const penaltyBefore = ((calc().strip[pid + '|' + strip] || {}).penalty) || 0;   // штраф мог появиться именно сейчас
  snapshot();
  state.lastInput = { pid: pid, rid: rid, strip: strip, had: prev ? { v: prev.v, x: !!prev.x } : null };
  state.cells[k] = { v: isX ? 0 : Number(value) || 0, x: !!isX, t: state.seq++ };
  save(); render();
  const cell = $('#board td.cell[data-p="' + pid + '"][data-r="' + rid + '"][data-s="' + strip + '"]');
  if (cell) { cell.classList.add('flash'); setTimeout(() => cell.classList.remove('flash'), 800); }
  const p = playerById(pid);
  if (moved) toast('По порядку: ' + r.name + ', полоса ' + (strip + 1), true);
  log((source ? source + ': ' : '') + p.name + ', ' + r.name + ' (полоса ' + (strip + 1) + ') = ' + (isX ? (r.kind === 'school' ? 'X' : 'отказ') : value) +
    (moved ? ' — по порядку' : ''), 'ok');
  const pr = calc();
  const won = [];
  if (pr.byRow[rid] && pr.byRow[rid].pid === pid) won.push('премия строки ' + words(pr.byRow[rid].value));
  if (pr.byCol[strip] && pr.byCol[strip].pid === pid) won.push('премия колонки ' + words(pr.byCol[strip].value));
  const bonusAllX = (pr.strip[pid + '|' + strip] || {}).bonusAllX || 0;
  if (bonusAllX) won.push('сверхпремия ' + words(bonusAllX));
  const penaltyNow = (pr.strip[pid + '|' + strip] || {}).penalty || 0;
  if (penaltyNow && penaltyNow !== penaltyBefore) won.push('штраф ' + words(Math.abs(penaltyNow)));
  const said = (isX && r.kind !== 'school')
    ? p.name + ', отказался от ' + speakRow(r)
    : p.name + ', ' + speakRow(r) + ', ' + speakValue(r, isX, value);
  speak(said + (won.length ? '. ' + won.join(', ') : ''));
  pauseVoice(1700);                       // следующий игрок говорит после паузы
  checkFinished(source);
  return true;
}

// Числа в озвучке всегда словами: так понимают и системный движок, и встроенные фрагменты.
function words(n) { return RU.toWords(Number(n) || 0); }

// Школу называем по-игровому: не «пять», а «пятёрки»; вместо «икс» — «свои».
const SCHOOL_SAY = { 1: 'единицы', 2: 'двойки', 3: 'тройки', 4: 'четвёрки', 5: 'пятёрки', 6: 'шестёрки' };

function speakRow(r) {
  const n = Number(String(r.name).trim());
  if (r.kind === 'school' && SCHOOL_SAY[n]) return SCHOOL_SAY[n];
  return /^\d+$/.test(String(r.name).trim()) ? RU.toWords(n) : r.name.toLowerCase();
}

function speakValue(r, isX, value) {
  if (r.kind === 'school') {
    if (isX) return 'свои';
    const v = Number(value) || 0;
    return (v < 0 ? 'минус ' : v > 0 ? 'плюс ' : '') + RU.toWords(Math.abs(v));
  }
  return isX ? 'отказался' : RU.toWords(Number(value) || 0);
}

function checkFinished(source) {
  const rows = entryRows();
  if (state.players.some(p => filledCount(p.id) < rows.length * N())) return;
  const best = state.players.slice().sort((a, b) => grand(b.id) - grand(a.id))[0];
  toast('Все полосы заполнены. Впереди ' + best.name + ' (' + grand(best.id) + '). Можно закрыть партию.');
  if (source === 'голос') speak('Лист сыгран, впереди ' + best.name);
}

/* ---------------- клавиатура ---------------- */
const pad = { p: null, r: null, s: 0, txt: '' };
function openPad(pid, rid, strip) {
  const r = roundById(rid);
  if (!r) return;
  pad.p = pid; pad.r = rid; pad.s = strip;
  const c = cellOf(pid, rid, strip);
  if (c && !editableCell(pid, rid, strip)) { onlyLastEdit(); return; }   // правим только последнюю запись
  pad.txt = c && !c.x ? String(c.v) : '';
  $('#padPlayer').textContent = playerById(pid).name;
  $('#padRound').textContent = r.name + ' · полоса ' + (strip + 1);
  const school = r.kind === 'school';
  const manual = !school && !r.pick;
  $('#padSchool').classList.toggle('hidden', !school);
  $('#padPick').classList.toggle('hidden', school || !r.pick);
  $('#padNumber').classList.toggle('hidden', !manual);
  $('#padSchoolLink').classList.toggle('hidden', !school);
  if (school) buildDice(r);
  else if (r.pick) buildPick(r);
  else paintPad();
  $('#padOverlay').classList.remove('hidden');
}

// Готовые значения строки: шаг 5, список или две строки кнопок (как в «Покере»).
function pickValues(r) {
  const p = r.pick || {};
  if (p.rows) return p.rows.map(row => row.slice());
  let list = [];
  if (p.list) list = p.list.slice();
  else if (p.from != null) for (let v = Number(p.from); v <= Number(p.to); v += Number(p.step) || 5) list.push(v);
  const lines = [];
  for (let i = 0; i < list.length; i += 6) lines.push(list.slice(i, i + 6));   // не больше 6 в ряд, чтобы влезало в окно
  return lines.length ? lines : [[]];
}

function buildPick(r) {
  const grid = pickValues(r);
  $('#padPickHint').textContent = 'очки за «' + r.name + '»' +
    (r.pick && r.pick.rows ? ': нижний ряд вдвое больше верхнего' : ': выбери готовое');
  $('#padPickGrid').innerHTML = grid.map(row =>
    '<div class="pickrow" style="grid-template-columns:repeat(' + row.length + ',1fr)">' +
    row.map(v => '<button data-v="' + v + '">' + v + '</button>').join('') + '</div>').join('');
  $$('#padPickGrid button').forEach(b => b.addEventListener('click', () => {
    const p = pad.p, rid = pad.r, s = pad.s; closePad();
    setScore(p, rid, s, Number(b.dataset.v), 'кнопки', false);
  }));
}

// Для школы: кнопки 0–5 кубиков, очки = (кубиков − 3) × номер, три кубика = Х
function buildDice(r) {
  const n = r.num || 1;
  $('#padDiceHint').textContent = 'сколько кубиков номинала ' + n + ' выпало в этой полосе';
  $('#diceKeys').innerHTML = [0, 1, 2, 3, 4, 5].map(k => {
    const v = (k - 3) * n;
    return '<button data-dice="' + k + '"><b>' + (k === 3 ? '3 · Х' : k) + '</b><i>' +
      (k === 3 ? '0 очков' : (v > 0 ? '+' + v : v)) + '</i></button>';
  }).join('');
  $$('#diceKeys button').forEach(b => b.addEventListener('click', () => {
    const k = Number(b.dataset.dice);
    const p = pad.p, rid = pad.r, s = pad.s; closePad();
    setScore(p, rid, s, (k - 3) * n, 'клавиатура', k === 3);
  }));
}

function paintPad() { $('#padDisplay').textContent = (pad.txt === '' || pad.txt === '-') ? '0' : pad.txt; }
function closePad() { $('#padOverlay').classList.add('hidden'); }

// Убрать запись из клетки (на случай неверного ввода) — с возможностью отменить.
function clearCell(pid, rid, strip) {
  const k = key(pid, rid, strip);
  if (!state.cells[k]) { toast('Ячейка и так пустая'); return false; }
  if (!editableCell(pid, rid, strip)) { onlyLastEdit(); return false; }
  snapshot();
  delete state.cells[k];
  state.lastInput = null;
  save(); render();
  log('ячейка очищена: ' + playerById(pid).name + ', ' + roundById(rid).name + ' (полоса ' + (strip + 1) + ')', 'ok');
  speak('очищено');
  return true;
}

function padKey(k) {
  if (k === 'cancel') return closePad();
  if (k === 'clear') { const { p, r, s } = pad; closePad(); return clearCell(p, r, s); }
  if (k === 'toNumber') { $('#padSchool').classList.add('hidden'); $('#padPick').classList.add('hidden'); $('#padNumber').classList.remove('hidden'); paintPad(); return; }
  if (k === 'toPick') { const r = roundById(pad.r); $('#padNumber').classList.add('hidden'); $('#padPick').classList.remove('hidden'); buildPick(r); return; }
  if (k === 'toDice') { const r = roundById(pad.r); $('#padNumber').classList.add('hidden'); $('#padSchool').classList.remove('hidden'); buildDice(r); return; }
  if (k === 'del') { pad.txt = pad.txt.slice(0, -1); return paintPad(); }
  if (k === 'neg') { pad.txt = pad.txt.charAt(0) === '-' ? pad.txt.slice(1) : ('-' + pad.txt); return paintPad(); }
  if (k === 'x') { const { p, r, s } = pad; closePad(); return setScore(p, r, s, 0, 'клавиатура', true); }
  if (k === 'ok') {
    const v = parseInt(pad.txt, 10);
    const { p, r, s } = pad; closePad();
    return setScore(p, r, s, isNaN(v) ? 0 : v, 'клавиатура', false);
  }
  if (/^\d$/.test(k)) { pad.txt = (pad.txt + k).slice(0, 5); return paintPad(); }
}
function buildChips() {
  $('#padChips').innerHTML = [0, 5, 10, 15, 20, 25, 30, 40, 50, 60]
    .map(v => '<button data-chip="' + v + '">' + v + '</button>').join('');
  $$('#padChips button').forEach(b => b.addEventListener('click', () => { pad.txt = String(b.dataset.chip); paintPad(); }));
}

/* ---------------- настройки ---------------- */
function renderSettings() {
  $('#playerList').innerHTML = state.players.map(p =>
    '<div class="set-row"><input data-pname="' + p.id + '" value="' + esc(p.name) + '">' +
    (state.players.length > 1 ? '<button class="del" data-pdel="' + p.id + '">✕</button>' : '') + '</div>').join('');

  const list = entryRows();
  $('#roundList').innerHTML = list.map((r, i) =>
    '<div class="set-row"><span class="kindtag">' + kindName(r.kind) + '</span>' +
    '<input data-rname="' + r.id + '" value="' + esc(r.name + (r.alias && r.alias.length ? ', ' + r.alias.join(', ') : '')) + '">' +
    '<button data-rup="' + r.id + '" ' + (i === 0 ? 'disabled' : '') + '>↑</button>' +
    '<button data-rdown="' + r.id + '" ' + (i === list.length - 1 ? 'disabled' : '') + '>↓</button>' +
    (list.length > 1 ? '<button class="del" data-rdel="' + r.id + '">✕</button>' : '') + '</div>').join('');

  const S = state.settings;
  $('#setStrips').value = S.strips;
  $('#setSchoolStep').value = S.schoolStep;
  $('#setAllX').value = S.schoolAllXBonus;
  $('#setPenalty').value = S.schoolPenalty;
  $('#setLineFixed').value = S.linePremiumFixed;
  $('#setKillNeg').checked = !!S.killOnNegative;
  $('#setKillX').checked = !!S.killOnX;
  $$('[data-rule]').forEach(b => {
    const f = b.dataset.rule;
    b.classList.toggle('on', String(f === 'chancePremium' ? (S.chancePremium ? 1 : 0) : S[f]) === b.dataset.val);
  });

  $$('#playerList input').forEach(inp => inp.addEventListener('input', () => {
    playerById(inp.dataset.pname).name = inp.value.trim() || 'Игрок';
    render(); syncGrammar(); save();
  }));
  $$('#roundList input').forEach(inp => inp.addEventListener('input', () => {
    const parts = inp.value.split(',').map(s => s.trim()).filter(Boolean);
    const r = roundById(inp.dataset.rname);
    r.name = parts[0] || 'Поле'; r.alias = parts.slice(1);
    if (r.kind === 'school') { const n = parseInt(String(r.name).replace(/\D/g, ''), 10); if (!isNaN(n)) r.num = n; }
    render(); syncGrammar(); save();
  }));
  $$('#playerList [data-pdel]').forEach(b => b.addEventListener('click', () => {
    snapshot();
    const id = b.dataset.pdel;
    state.players = state.players.filter(p => p.id !== id);
    Object.keys(state.cells).forEach(k => { if (k.split('|')[0] === id) delete state.cells[k]; });
    delete state.bank[id];
    save(); render(); renderSettings(); syncGrammar();
  }));
  $$('#roundList [data-rdel]').forEach(b => b.addEventListener('click', () => {
    snapshot();
    const id = b.dataset.rdel;
    state.rounds = state.rounds.filter(r => r.id !== id);
    Object.keys(state.cells).forEach(k => { if (k.split('|')[1] === id) delete state.cells[k]; });
    save(); render(); renderSettings(); syncGrammar();
  }));
  const move = (id, dir) => {
    const all = state.rounds;
    const i = all.findIndex(r => r.id === id);
    const j = i + dir;
    if (j < 0 || j >= all.length) return;
    snapshot();
    all.splice(j, 0, all.splice(i, 1)[0]);
    save(); render(); renderSettings();
  };
  $$('#roundList [data-rup]').forEach(b => b.addEventListener('click', () => move(b.dataset.rup, -1)));
  $$('#roundList [data-rdown]').forEach(b => b.addEventListener('click', () => move(b.dataset.rdown, 1)));
}

function kindName(kind) {
  return kind === 'school' ? 'школа' : kind === 'chance' ? 'шанс' : 'линия';
}

function bindRules() {
  const num = (sel, field, check) => $(sel).addEventListener('change', e => {
    state.settings[field] = Number(e.target.value) || 0;
    if (check) state.settings[field] = check(state.settings[field]);
    save(); render(); renderSettings();
  });
  num('#setStrips', 'strips', v => Math.max(1, Math.min(8, Math.round(v))));
  num('#setSchoolStep', 'schoolStep');
  num('#setAllX', 'schoolAllXBonus');
  num('#setPenalty', 'schoolPenalty');
  num('#setLineFixed', 'linePremiumFixed');
  $('#setKillNeg').addEventListener('change', e => { state.settings.killOnNegative = e.target.checked; save(); render(); });
  $('#setKillX').addEventListener('change', e => { state.settings.killOnX = e.target.checked; save(); render(); });
  $$('[data-rule]').forEach(b => b.addEventListener('click', () => {
    const f = b.dataset.rule;
    state.settings[f] = f === 'chancePremium' ? b.dataset.val === '1' : b.dataset.val;
    save(); render(); renderSettings();
  }));
  $('#btnRulesReset').addEventListener('click', () => {
    snapshot();
    state.settings = Object.assign({}, DEFAULT_SETTINGS);
    save(); render(); renderSettings();
    toast('Правила вернулись к обычным');
  });
}

/* ---------------- голос ---------------- */
function syncGrammar() { Voice.setGrammar(Command.grammarWords(state)); }

let pendingAsk = null;   // программа спросила «сколько очков» — ждём короткий ответ

// Короткий ответ без имени игрока: «крест», «ноль», «закрыть», «двадцать», «три кубика».
function answerToPending(text) {
  if (!pendingAsk) return null;
  const tokens = RU.norm(text).split(' ').filter(Boolean);
  if (!tokens.length) return null;
  if (Command.X_WORDS.some(w => tokens.includes(w))) return { x: true, value: 0 };
  const num = RU.parseNumber(tokens);
  if (!num) return null;
  const row = roundById(pendingAsk.rid);
  if (row && row.kind === 'school' && tokens.some(t => ['кубик', 'кубика', 'кубиков'].includes(t))) {
    const n = Math.max(0, Math.min(5, num.value));
    return { x: n === 3, value: (n - 3) * (row.num || 1) };
  }
  return { x: false, value: Math.max(-9999, Math.min(999999, num.value)) };
}

// Очки, которых нет в списке строки: не записываем, коротко говорим об этом.
function rejectValue(row, value) {
  toast('В «' + row.name + '» столько нет', true);
  speak('таких очков нет');
  log('отклонено: ' + row.name + ' = ' + value + ' (таких очков нет)', 'err');
}

// Пауза после ввода/озвучки: микрофон не должен подхватывать эхо программы и обрывки
// фраз следующего игрока, пока запись ещё не осмыслена.
let voicePauseUntil = 0;
function pauseVoice(ms) { voicePauseUntil = Math.max(voicePauseUntil, Date.now() + (ms || 1200)); }
function voiceBusy() {
  if (Date.now() < voicePauseUntil) return 'пауза после ввода';
  if (state.voice.tts && window.speechSynthesis && speechSynthesis.speaking) return 'программа отвечает';
  return null;
}

function applyCommand(text) {
  const c = Command.parse(state, text);
  // голое число сразу после вопроса «сколько очков» — это ответ на вопрос, а не новая клетка
  if (c && c.kind === 'set' && !c.rids && pendingAsk && Date.now() - pendingAsk.t < 30000) c.kind = 'ignore';
  // Настройка «обязательно называть игрока»: без имени команду не выполняем — так стол не
  // реагирует на фоновый шум. Ответ на вопрос «сколько очков?» и вопросы «премии»/«итоги» не в счёт.
  if (state.voice.wake !== false && c && !c.pid && c.kind !== 'ignore' && c.kind !== 'totals' && c.kind !== 'bonuses') {
    log('пропущено, нужно имя игрока: ' + text);
    return;
  }
  if (c && (c.kind === 'set' || c.kind === 'askPoints') && !c.pid) {
    const tp = turnPlayer();
    if (!tp) {
      toast('Назови имя игрока — партия ещё не начата', true);
      speak('назови имя игрока');
      log('пропущено: для первой записи нужно имя: ' + text);
      return;
    }
    c.pid = tp;
    log('имя не названо — пишу ' + playerById(tp).name + ' (его ход)', 'ok');
  }
  if (c && c.kind !== 'askPoints') pendingAsk = null;
  if (!c || c.kind === 'askPoints' || c.kind === 'ignore') {
    const a = (pendingAsk && Date.now() - pendingAsk.t < 30000) ? answerToPending(text) : null;
    if (a) {
      const q = pendingAsk, strip = firstEmptyStrip(q.pid, q.rid);
      if (strip < 0) {
        pendingAsk = null;
        toast('У ' + playerById(q.pid).name + ' строка «' + roundById(q.rid).name + '» заполнена', true);
        return;
      }
      if (!Command.valueAllowed(state, q.rid, a.value, a.x)) { rejectValue(roundById(q.rid), a.value); return; }
      pendingAsk = null;
      setScore(q.pid, q.rid, strip, a.value, 'голос', a.x);
      return;
    }
  }
  if (!c) {
    // нераспознанную фразу показываем только в журнале — вслух комментировать случайные слова незачем
    log('не понял: ' + text);
    return;
  }
  switch (c.kind) {
    case 'set': {
      const t = targetCell(c.pid, c.rids);
      if (!t) {
        const what = (c.rids && c.rids.length) ? 'строка «' + roundById(c.rids[0]).name + '»' : 'лист';
        toast('У ' + playerById(c.pid).name + ' ' + what + ' заполнена — правь кликом', true);
        speak('уже заполнено');
        break;
      }
      if (!c.x && Math.abs(c.value) > 200) {
        toast('Голосом такие большие очки не записываю', true);
        speak('таких очков не бывает');
        log('отклонено: ' + c.value + ' — слишком много для голоса', 'err');
        break;
      }
      if (!Command.valueAllowed(state, t.rid, c.value, c.x)) { rejectValue(roundById(t.rid), c.value); break; }
      setScore(c.pid, t.rid, t.strip, c.value, 'голос', c.x);
      break;
    }
    case 'undo': undoCommand(); break;
    case 'newParty': newParty('голос'); break;
    case 'reset': resetTotals('голос'); break;
    case 'totals': announceTotals(); break;
    case 'bonuses': announcePremium(); break;
    case 'askPoints': {
      const t2 = targetCell(c.pid, [c.rid]);
      if (!t2) { speak('уже заполнено'); toast('Эта строка у тебя заполнена', true); break; }
      const opt = diceOption(c.rid) || (roundById(t2.rid).kind === 'school' ? { value: 0, isX: true } : null);
      if (opt) {
        if (opt.isX) {
          log('голос: ' + roundById(t2.rid).name + ' — ' + (diceOption(c.rid) ? 'X из последнего броска' : 'свои: в броске этой школы нет'), 'ok');
          setScore(c.pid, t2.rid, t2.strip, 0, 'голос', true); break;
        }
        if (Math.abs(opt.value) > 400) { speak('таких очков не бывает'); break; }
        log('голос: ' + roundById(t2.rid).name + ' — очки взяты из последнего броска: ' + opt.value, 'ok');
        setScore(c.pid, t2.rid, t2.strip, opt.value, 'голос', false);
        break;
      }
      pendingAsk = { pid: c.pid, rid: c.rid, t: Date.now() };

      toast('Сколько очков в «' + roundById(c.rid).name + '»? Скажи число или «крест».', true);
      speak('сколько очков? назови число или скажи крест');
      break;
    }
  }
}

function announceTotals() {
  const list = state.players.map(p => p.name + ' — ' + grand(p.id)).join(', ');
  const say = state.players.map(p => p.name + ' — ' + words(grand(p.id))).join(', ');
  log('итоги: ' + list, 'ok'); speak('Итоги. ' + say); toast('Итоги: ' + list);
}

function announcePremium() {
  const pr = calc();
  const list = state.players.map(p => p.name + ' — ' + (pr.premia[p.id] > 0 ? pr.premia[p.id] : 'нет')).join(', ');
  const say = state.players.map(p => p.name + ' — ' + (pr.premia[p.id] > 0 ? words(pr.premia[p.id]) : 'нет')).join(', ');
  log('премии: ' + list, 'ok'); speak('Премии. ' + say); toast('Премии: ' + list);
}

function newParty(source) {
  if (!Object.keys(state.cells).length) { toast('Партия и так пустая'); return; }
  setDiceOptions([]);
  snapshot();
  state.players.forEach(p => { state.bank[p.id] = (Number(state.bank[p.id]) || 0) + partyTotal(p.id); });
  state.cells = {};
  state.lastInput = null;
  state.party++;
  save(); render();
  log('партия закрыта, общий счёт обновлён', 'ok');
  speak('Партия ' + words(state.party - 1) + ' закрыта');
  toast('Партия закрыта. Общий счёт: ' + state.players.map(p => p.name + ' — ' + state.bank[p.id]).join(', '));
}

function resetTotals(source) {
  if (!confirm('Сбросить общий счёт и все поля? Это удалит накопленные очки.')) return;
  snapshot();
  const keep = { voice: state.voice, players: state.players, rounds: state.rounds, settings: state.settings };
  state = Object.assign(defaultState(), keep);
  save(); render(); renderSettings();
  log('общий счёт сброшен', 'ok'); speak('Сброшено');
}

/* ---------------- озвучка, журнал ---------------- */
let ruVoice = null;
function speak(text) {
  if (!state.voice.tts) return;
  if (window.AndroidBridge && window.AndroidBridge.talk) {   // в приложении озвучивает сам Android
    try { window.AndroidBridge.talk(text); return; } catch (e) { }
  }
  if (!window.speechSynthesis) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ru-RU';
    if (!ruVoice) ruVoice = speechSynthesis.getVoices().find(v => /^ru/i.test(v.lang));
    if (ruVoice) u.voice = ruVoice;
    u.rate = 1.08;
    u.onend = () => pauseVoice(600);
    u.onerror = () => pauseVoice(600);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch (e) { }
}
function log(text, cls) {
  const li = document.createElement('li');
  li.textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + ' ' + text;
  if (cls) li.className = cls;
  const ul = $('#cmdLog');
  ul.insertBefore(li, ul.firstChild);
  while (ul.children.length > 8) ul.removeChild(ul.lastChild);
}
let toastTimer = null;
function toast(text, isErr) {
  const el = $('#toast');
  el.textContent = text;
  el.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3400);
}

/* ---------------- обвязка ---------------- */
function paintEngine(s) {
  const b = $('#engineBadge');
  const name = s.engine === 'online' ? 'интернет' : s.engine === 'offline' ? 'офлайн Vosk' : '—';
  b.textContent = s.listening ? '🎙 ' + name : '🎤 ' + (s.mode === 'auto' ? 'авто' : s.mode === 'online' ? 'интернет' : 'офлайн');
  b.className = 'badge ' + (s.listening ? (s.engine === 'offline' && !voskReady ? 'warn' : 'good') : '');
  if (s.note) b.title = s.note;
  $('#voiceLabel').textContent = s.listening ? 'остановить' : 'голос';
  $('#btnVoice').className = s.listening ? 'voice-on' : 'voice-off';
  $('#btnMic').classList.toggle('on', !!s.listening);
  $('#btnMic').textContent = s.listening ? 'Остановить' : 'Слушать';
  $('#engineNote').textContent = s.note || (!voskReady && serverOk
    ? 'офлайн-модель не найдена — положи папку model рядом с программой' : '');
  $$('.seg button[data-engine]').forEach(x => x.classList.toggle('on', x.dataset.engine === state.voice.mode));
  if (!s.listening) { const m = $('#liveMeter'); if (m) m.style.width = '0%'; }
}

function showTab(name) {
  $$('.tabs button[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  ['players', 'rows', 'rules', 'mic', 'about'].forEach(t => { const el = $('#tab-' + t); if (el) el.classList.toggle('hidden', t !== name); });
  if (name === 'mic') { try { renderMic(); } catch (e) { $('#micNote').textContent = 'список микрофонов не получен: ' + (e && e.message || e); } }
}

/* ---------------- микрофон ---------------- */
async function renderMic() {
  const sel = $('#micList');
  if (!sel) return;
  const list = await Voice.devices();
  const needAsk = list.length && !list[0].label;
  sel.innerHTML = '<option value="">системный (по умолчанию)</option>' +
    list.map((d, i) => '<option value="' + d.deviceId + '">' + esc(d.label || ('Микрофон ' + (i + 1))) + '</option>').join('');
  sel.value = state.voice.deviceId || '';
  if (sel.value !== (state.voice.deviceId || '')) sel.value = '';
  if (needAsk) $('#micNote').textContent = 'список без имён: сначала нажми «Проверить» и разреши браузеру микрофон — тогда появятся названия.';
}

function bindMic() {
  $('#micList').addEventListener('change', e => {
    state.voice.deviceId = e.target.value; save();
    Voice.setDevice(e.target.value);
    toast('Микрофон выбран, проверь его кнопкой «Проверить»');
  });
  $('#btnMicTest').addEventListener('click', async () => {
    if (Voice.listening) Voice.stop();
    $('#micHeard').textContent = 'слушаю…';
    $('#micNote').textContent = 'говори: полоса — громкость, текст — что слышно. «Стоп» — выключить.';
    const ok = await Voice.test({
      level: (v) => { $('#micMeter').style.width = Math.round(Math.min(1, v) * 100) + '%'; },
      text: (t) => { $('#micHeard').textContent = t || '…'; },
      error: (e) => { $('#micNote').textContent = 'не открыл микрофон: ' + (e && (e.name || e.message) || e); }
    });
    if (!ok) $('#micNote').textContent = 'браузер не дал доступ к микрофону — разреши его для 127.0.0.1 и повтори';
    else renderMic();
  });
  $('#btnMicStop').addEventListener('click', () => {
    Voice.stopTest();
    $('#micMeter').style.width = '0%';
    $('#micHeard').textContent = 'нажми «Проверить» и скажи что-нибудь';
  });
}

function bind() {
  $('#btnMic').addEventListener('click', () => Voice.toggle());
  $('#btnVoice').addEventListener('click', () => Voice.toggle());
  $$('.seg button[data-engine]').forEach(b => b.addEventListener('click', () => {
    state.voice.mode = b.dataset.engine; save(); paintEngine(Voice.info()); Voice.setMode(b.dataset.engine);
  }));
  $('#chkTts').addEventListener('change', e => { state.voice.tts = e.target.checked; save(); });
  $('#chkWake').addEventListener('change', e => { state.voice.wake = e.target.checked; save(); });
  $('#btnUndo').addEventListener('click', () => undoCommand());
  $('#btnNewParty').addEventListener('click', () => newParty());
  $('#btnResetTotals').addEventListener('click', () => resetTotals());
  $('#btnSettings').addEventListener('click', () => { renderSettings(); showTab('players'); $('#setOverlay').classList.remove('hidden'); });
  $('#btnSetClose').addEventListener('click', () => { $('#setOverlay').classList.add('hidden'); syncGrammar(); });
  $$('.tabs button[data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#btnAddPlayer').addEventListener('click', () => {
    if (state.players.length >= 6) { toast('Максимум 6 игроков', true); return; }
    snapshot();
    let i = 1; while (state.players.some(p => p.id === 'p' + i)) i++;
    state.players.push({ id: 'p' + i, name: 'Игрок ' + i });
    save(); render(); renderSettings(); syncGrammar();
  });
  $('#btnAddRound').addEventListener('click', () => {
    snapshot();
    let i = 1; while (state.rounds.some(r => r.id === 'x' + i)) i++;
    state.rounds.push({ id: 'x' + i, name: 'Поле ' + i, alias: [], kind: 'line', group: 5 });
    save(); render(); renderSettings(); syncGrammar();
  });
  $$('#padOverlay [data-k]').forEach(b => b.addEventListener('click', () => padKey(b.dataset.k)));
  $('#padOverlay').addEventListener('click', e => { if (e.target.id === 'padOverlay') closePad(); });
  bindRules();
  bindMic();
  document.addEventListener('keydown', e => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (!$('#setOverlay').classList.contains('hidden')) { if (e.key === 'Escape') $('#btnSetClose').click(); return; }
    if ($('#padOverlay').classList.contains('hidden')) {
      if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undoCommand(); }
      if (e.key === ' ' && e.altKey) { e.preventDefault(); Voice.toggle(); }
      return;
    }
    const school = !$('#padSchool').classList.contains('hidden');
    if (school && /^[0-5]$/.test(e.key)) { const b = $('#diceKeys button[data-dice="' + e.key + '"]'); if (b) b.click(); return; }
    if (/^[0-9]$/.test(e.key)) padKey(e.key);
    else if (e.key === 'Backspace') padKey('del');
    else if (e.key === 'Enter') padKey('ok');
    else if (e.key === '-') padKey('neg');
    else if (e.key === 'x' || e.key === 'ч') padKey('x');
    else if (e.key === 'Delete') padKey('clear');
    else if (e.key === 'Escape') closePad();
  });
}

/* Обновление программы: показываем значок только у установленной копии (из %LOCALAPPDATA%\Programs) */
async function checkUpdate() {
  const b = $('#updBadge');
  if (!b || !serverOk) return;
  try {
    const r = await fetch('/api/update');
    if (!r.ok) return;
    const u = await r.json();
    if (!u.available || !u.installed) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.textContent = '⬆ обновление ' + u.version;
    b.title = 'Сейчас стоит ' + u.current + '. Нажми, чтобы установить новую версию.';
    b.onclick = async () => {
      if (!confirm('Установить версию ' + u.version + '? Игра закроется и откроется сама.')) return;
      b.textContent = '⬆ скачиваю…';
      try {
        const res = await fetch('/api/update', { method: 'POST' });
        const j = await res.json();
        b.textContent = '⬆ ' + (j.message || 'устанавливаю');
      } catch (e) { b.textContent = '⬆ не получилось'; }
    };
  } catch (e) { /* интернета нет — молчим */ }
}

// значения из последнего броска в окне кубиков: rid -> { value, isX }
let diceOptions = {};
function setDiceOptions(list) {
  diceOptions = {};
  (list || []).forEach(o => { if (o && o.rid) diceOptions[o.rid] = { value: Number(o.value) || 0, isX: !!o.isX }; });
}
function diceOption(rid) {
  const k = (rid === 'chance1' || rid === 'chance2') ? 'chance' : rid;
  return diceOptions[k] || null;
}

// все сообщения от страницы кубиков приходят сюда
function diceMsg(d) {
  if (!d || !d.type) return;
  if (d.type === 'dice-write') diceAccept(d);
  else if (d.type === 'dice-reset') diceSync();
  else if (d.type === 'dice-close') diceClose();
  else if (d.type === 'dice-options') { if (d.t !== diceOptT) { diceOptT = d.t; setDiceOptions(d.options); log('кубики: вариантов для голоса — ' + Object.keys(diceOptions).length, 'ok'); } }
}
let diceOptT = 0;
// ── Окно с кубиками ---------------------------------------------------------------
// В приложении на Android второго окна нет: кубики открываются слоем поверх таблицы,
// а переключаются между собой свайпом в любую сторону.
const IN_APK = !!(window.AndroidBridge || window.kubikiApk);
let diceWin = null;
let diceCmdT = 0;

// приказ «записать» может прийти двумя каналами (postMessage и хранилище) —
// повторяющийся по времени приказ пропускаем один раз, иначе ход уходит на два игрока
function diceAccept(d) {
  if (!d || !d.t || d.t === diceCmdT) return;
  diceCmdT = d.t;
  diceWrite(d);
}

function rowFullFor(pid, rid) {
  const n = state.settings.strips || 6;
  for (let s = 0; s < n; s++) if (!cellOf(pid, rid, s)) return false;
  return true;
}

// отправляем в окно: кто ходит, что у него закрыто, и что подсветить —
// жёлтым нужное в первой незаполненной колонке (если в ней осталось не больше 3 клеток),
// красным — комбинация, которая закрывает строку (последняя перед премией)
function diceSync() {
  if (!IN_APK && (!diceWin || diceWin.closed)) return;   // в приложении канал — оболочка
  const pid = turnPlayer();
  const taken = {}, urgent = {}, last = {};
  const out = (rid) => (rid === 'chance1' || rid === 'chance2') ? 'chance' : rid;   // в окне «Шанс» один
  if (pid) {
    const rows = entryRows();
    const n = state.settings.strips || 6;
    const empties = {};
    rows.forEach(r => {
      let e = 0;
      for (let s = 0; s < n; s++) if (!cellOf(pid, r.id, s)) e++;
      const k = out(r.id);
      empties[k] = (empties[k] || 0) + e;
      if (rowFullFor(pid, r.id)) taken[k] = true;
    });
    Object.keys(empties).forEach(k => { if (empties[k] === 1) last[k] = true; });
    let col = -1;
    for (let s = 0; s < n && col < 0; s++) {
      for (let i = 0; i < rows.length; i++) if (!cellOf(pid, rows[i].id, s)) { col = s; break; }
    }
    if (col >= 0) {
      const set = {};
      rows.forEach(r => { if (!cellOf(pid, r.id, col)) set[out(r.id)] = true; });
      const left = Object.keys(set);
      if (left.length <= 3) left.forEach(k => { urgent[k] = true; });   // считаем только одну колонку по порядку
    }
  }
  const msg = { type: 'sync', turn: pid ? { pid, name: playerById(pid).name } : null,
    taken, urgent, last, series: state.party + '#' + Object.keys(state.cells || {}).length };
  if (IN_APK && window.AndroidBridge && window.AndroidBridge.pushDice) { window.AndroidBridge.pushDice(JSON.stringify(msg)); return; }
  if (diceWin) diceWin.postMessage(msg, '*');
}

function diceOpen() {
  if (IN_APK) {
    if (window.AndroidBridge && window.AndroidBridge.showDice) {
      window.AndroidBridge.showDice();
      setTimeout(diceSync, 250);
      return;
    }
    toast('Оболочка не открыла кубики', true);
    return;
  }
  if (diceWin && !diceWin.closed) { diceWin.focus(); diceSync(); return; }
  diceWin = window.open('dice.html', 'kubiki-dice', 'width=920,height=780');
  if (!diceWin) { toast('Браузер не открыл окно — разреши всплывающие окна', true); return; }
  setTimeout(diceSync, 800);
}

// первый бросок партии: спрашиваем, кому записать
function diceClose() {
  if (IN_APK && window.AndroidBridge && window.AndroidBridge.hideDice) { window.AndroidBridge.hideDice(); return; }
  const layer = $('#diceLayer');
  if (layer) layer.classList.add('hidden');
  if (diceWin && diceWin.postMessage) { try { diceWin.postMessage({ type: 'dice-hidden' }, '*'); } catch (e) { } }
}

// команда пришла из страницы кубиков через оболочку
window.diceCmd = (json) => { try { diceMsg(JSON.parse(json)); } catch (e) { } };

// свайп по горизонтали в любую сторону: таблица ⇄ кубики по кругу
function installSwipe() {
  let x0 = 0, y0 = 0, t0 = 0, armed = false;
  document.addEventListener('touchstart', (ev) => {
    const layer = $('#diceLayer');
    armed = !!layer && layer.classList.contains('hidden');   // на слое свайп ловит сам слой
    if (!armed) return;
    const t = ev.changedTouches[0];
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now();
  }, { passive: true });
  document.addEventListener('touchend', (ev) => {
    if (!armed) return;
    armed = false;
    const t = ev.changedTouches[0];
    const dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 < 700 && Math.abs(dx) > 80 && Math.abs(dx) > 1.6 * Math.abs(dy)) diceOpen();
  }, { passive: true });
}

// слой кубиков; если разметка не подхватилась — собираем его на лету
function diceLayer() {
  let layer = $('#diceLayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'diceLayer';
    layer.innerHTML = '<iframe id="diceFrame" title="Кубики"></iframe>';
    document.body.appendChild(layer);
  }
  return layer;
}

// переключение по жесту оболочки: таблица ⇄ кубики по кругу
window.kubikiToggleDice = () => {
  const note = (m) => { if (window.AndroidBridge && window.AndroidBridge.note) { try { window.AndroidBridge.note(m); } catch (e) { } } };
  const layer = diceLayer();
  const hidden = layer.classList.contains('hidden');
  note('жест: слой скрыт=' + hidden + ' ; IN_APK=' + IN_APK);
  if (hidden) diceOpen(); else diceClose();
}

function diceAskWho(cb) {
  const box = $('#whoList');
  box.innerHTML = '';
  state.players.forEach(p => {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.onclick = () => { $('#whoOverlay').classList.add('hidden'); cb(p.id); };
    box.appendChild(b);
  });
  $('#whoOverlay').querySelector('[data-who="cancel"]').onclick =
    () => { $('#whoOverlay').classList.add('hidden'); log('кубики: запись отменена', 'err'); };
  $('#whoOverlay').classList.remove('hidden');
}

function diceWrite(d) {
  const put = (pid) => {
    const slot = nextSlot(pid, d.rid === 'chance' ? 'chance1' : d.rid);
    if (!slot) { toast('В этой строке всё заполнено', true); speak('в этой строке всё заполнено'); diceSync(); return; }
    const r = roundById(slot.rid);
    const isX = !!d.isX;
    const value = isX ? 0 : (r && r.kind === 'school' ? d.value : Combi.snap(slot.rid, d.value));
    setScore(pid, slot.rid, slot.strip, value, 'кубики', isX);
    diceSync();
  };
  const pid = turnPlayer();
  if (!pid) { diceAskWho(put); return; }
  put(pid);
}

/* ---------------- обновление программы ---------------- */
/* Оболочка спрашивает GitHub и вызывает onUpdate / onUpdateProgress ниже. */
function updParts() {
  return { el: document.getElementById('upd'), txt: document.getElementById('updText'), btn: document.getElementById('updBtn') };
}
window.onUpdate = (info) => {
  const p = updParts();
  if (!p.el || !info) return;
  if (info.state === 'offline') {
    updStatus('не удалось проверить: нет связи с GitHub'); showUpdateButton(false);
    toast('Нет связи — проверить обновление не вышло', true); return;
  }
  if (info.state === 'found') {
    const mb = Math.max(1, Math.round((info.size || 0) / 1048576));
    updStatus('есть версия ' + info.version + ' — размер ' + mb + ' МБ, нажми «Обновить»'); showUpdateButton(true);
    p.txt.textContent = 'Есть версия ' + info.version + ' — размер ' + mb + ' МБ';
    p.btn.textContent = 'Скачать и установить'; p.btn.disabled = false;
    p.el.classList.remove('hidden');
    speak('вышло обновление ' + info.version);
  } else if (info.state === 'latest') {
    updStatus('обновлений нет'); showUpdateButton(false);
    p.el.classList.add('hidden'); toast('Обновлений нет');
  } else if (info.state === 'ready') {
    updStatus('скачано и проверено, открываю установку'); showUpdateButton(false);
    p.txt.textContent = 'Скачано и проверено, открываю установку'; p.btn.disabled = true;
  } else if (info.state === 'error') {
    updStatus(info.why === 'signature' ? 'файл не подписан нашим ключом — не устанавливаю'
      : info.why === 'install' ? 'не открылась установка: разрешите установку из неизвестных источников'
        : 'скачивание оборвалось — попробуйте снова');
    showUpdateButton(true);
    p.txt.textContent = info.why === 'signature' ? 'Скачанный файл не подписан нашим ключом — не устанавливаю'
      : info.why === 'install' ? 'Не открылась установка: разрешите установку из неизвестных источников'
        : 'Скачивание оборвалось — попробуйте снова';
    p.btn.textContent = 'Повторить'; p.btn.disabled = false;
  }
};
window.onUpdateProgress = (pct) => {
  const p = updParts();
  if (!p.txt) return;
  p.el.classList.remove('hidden');
  p.txt.textContent = 'Скачиваю обновление: ' + pct + '%';
  if (p.btn) { p.btn.textContent = 'Скачиваю…'; p.btn.disabled = true; }
};
let updCurrent = '';
function updStatus(text) { const el = $('#aboutUpd'); if (el) el.textContent = text; }
function showUpdateButton(show) { const b = $('#btnDoUpdate'); if (b) b.classList.toggle('hidden', !show); }
function appVersion() {
  if (window.AndroidBridge && window.AndroidBridge.version) { try { return window.AndroidBridge.version() || ''; } catch (e) { } }
  return updCurrent;
}
function paintVersion() {
  const v = appVersion();
  const h = $('#verLabel'); if (h) h.textContent = v ? 'версия ' + v : '';
  const a = $('#aboutVer'); if (a) a.textContent = v || '—';
}
function bindAbout() {
  paintVersion();
  const apk = !!(window.AndroidBridge || window.kubikiApk);
  const check = $('#btnCheckUpdate');
  if (check) check.onclick = () => {
    updStatus('проверяю…'); showUpdateButton(false);
    if (apk && window.AndroidBridge && window.AndroidBridge.checkUpdate) { window.AndroidBridge.checkUpdate(); return; }
    pcCheck();
  };
  const doIt = $('#btnDoUpdate');
  if (doIt) doIt.onclick = () => {
    if (apk && window.AndroidBridge && window.AndroidBridge.downloadUpdate) { window.AndroidBridge.downloadUpdate(); return; }
    pcUpdate();
  };
}
async function pcCheck() {
  try {
    const r = await fetch('/api/update');
    if (!r.ok) { updStatus('не удалось: сервер ответил ' + r.status); return; }
    const u = await r.json();
    updCurrent = u.current || ''; paintVersion();
    if (u.available) { updStatus('есть версия ' + u.version + ' — нажми «Обновить»'); showUpdateButton(true); }
    else { updStatus('обновлений нет, стоит ' + u.current); showUpdateButton(false); }
  } catch (e) { updStatus('не удалось проверить: нет связи'); }
}
async function pcUpdate() {
  updStatus('устанавливаю…');
  try { const res = await fetch('/api/update', { method: 'POST' }); const j = await res.json(); updStatus(j.message || 'устанавливаю'); }
  catch (e) { updStatus('не получилось начать установку'); }
}function initUpdate() {
  paintVersion();
  bindAbout();
  if (!IN_APK) return;
  const p = updParts();
  if (p.btn) p.btn.onclick = () => {
    if (!(window.AndroidBridge && window.AndroidBridge.downloadUpdate)) { toast('Оболочка не поддерживает обновление', true); return; }
    p.btn.textContent = 'Скачиваю…'; p.btn.disabled = true;
    window.AndroidBridge.downloadUpdate();
  };
  if (p.txt) {
    p.txt.title = 'Нажми, чтобы снова проверить обновления';
    p.txt.onclick = () => { if (window.AndroidBridge && window.AndroidBridge.checkUpdate) window.AndroidBridge.checkUpdate(); };
  }
}
function initDice() {
  initUpdate();
  const b = $('#btnDice');
  if (b) b.onclick = diceOpen;
  // свайп ловит оболочка (GestureDetector): страничный слушатель удваивал переключение
  window.addEventListener('message', (e) => {
    const d = e.data || {};
    diceMsg(d);
  });
  // тот же канал, если окно открыто отдельной вкладкой (без opener)
  window.addEventListener('storage', (e) => {
    if (e.key !== 'kubiki-dice-cmd' || !e.newValue) return;
    try { diceMsg(JSON.parse(e.newValue)); } catch (err) { }
  });
}

async function boot() {
  await load();
  buildChips(); bind(); render(); renderSettings(); initDice();
  $('#chkTts').checked = state.voice.tts !== false;
  $('#chkWake').checked = state.voice.wake !== false;
  setTimeout(() => { checkUpdate(); paintVersion(); }, 4000);
  Voice.init({
    text: (t) => {
      $('#heardText').textContent = t;
      const busy = voiceBusy();
      if (busy) { log('голос пропущен (' + busy + '): ' + t); return; }
      applyCommand(t);
      pauseVoice(1400);                      // даём договорить и не слушаем собственную озвучку
    },
    partial: (t) => { $('#heardText').textContent = t + '…'; },
    level: (v) => { const m = $('#liveMeter'); if (m) m.style.width = Math.round(Math.min(1, v) * 100) + '%'; },
    state: paintEngine
  });
  Voice.setDevice(state.voice.deviceId || '');
  Voice.setMode(state.voice.mode || 'auto');
  syncGrammar();
  paintEngine(Voice.info());
  if (serverOk) setInterval(() => fetch('/api/ping').catch(() => { }), 4000);
  if (!serverOk) toast('Программа запущена не через свой файл: офлайн-голос и сохранение в файл недоступны', true);
  else if (chanceRestored) toast('Строк «Шанс» снова две — вторая пустая, заполни её заново');
  else if (stateRebuilt) toast('Сетка изменилась: теперь по 6 полос на строку — старая партия очищена, имена игроков остались');
  if (window.speechSynthesis) speechSynthesis.getVoices();
}
boot();
