// 학사일정 양식: 학년도(3월 ~ 이듬해 2월) 달마다 한 시트, 엑셀 달력 모양(일 ~ 토, 날짜 줄 + 일정 칸).
// schoolYearBook(year)은 electron/xlsx.cjs의 writeXlsx가 받는 모양을 만들고,
// parseSchoolYear(sheets)는 readXlsx로 읽은 시트에서 날짜 칸 아래에 적힌 일정을 꺼낸다.
import { schoolHolidays, keyOf } from './holidays.mjs';

export const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const COLS = 'ABCDEFG';
const cellRef = (c, r) => `${COLS[c]}${r + 1}`;
export const schoolMonths = (year) => [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2].map((month) => ({ year: month >= 3 ? year : year + 1, month }));
const lastDay = (y, m) => new Date(y, m, 0).getDate();
const weekdayOf = (y, m, d) => new Date(y, m - 1, d).getDay();

// 달력의 주: [[null, null, 1, 2, …], …] (칸 = 일 ~ 토)
export function monthWeeks(y, m) {
  const first = weekdayOf(y, m, 1);
  const weeks = [];
  let week = Array(7).fill(null);
  for (let d = 1, last = lastDay(y, m); d <= last; d++) {
    const c = (first + d - 1) % 7;
    week[c] = d;
    if (c === 6 || d === last) { weeks.push(week); week = Array(7).fill(null); }
  }
  return weeks;
}

const RED = '#C00000';
const BLUE = '#1F4E9F';
const OFF_FILL = '#FCE9E9';
const OUT_FILL = '#F3F3F3';
const HEAD_FILL = '#E8EEF4';
const top = { top: true, left: true, right: true };
const bottom = { bottom: true, left: true, right: true };
export const STYLES = {
  title: { bold: true, size: 16, v: 'center' },
  hint: { italic: true, size: 9, color: '#7F7F7F', v: 'center' },
  head: { bold: true, h: 'center', v: 'center', fill: HEAD_FILL, border: true },
  headSun: { bold: true, h: 'center', v: 'center', fill: HEAD_FILL, border: true, color: RED },
  headSat: { bold: true, h: 'center', v: 'center', fill: HEAD_FILL, border: true, color: BLUE },
  day: { bold: true, h: 'left', v: 'center', border: top },
  daySun: { bold: true, h: 'left', v: 'center', border: top, color: RED },
  daySat: { bold: true, h: 'left', v: 'center', border: top, color: BLUE },
  dayOff: { bold: true, h: 'left', v: 'center', border: top, color: RED, fill: OFF_FILL },
  dayOut: { border: top, fill: OUT_FILL },
  ev: { v: 'top', wrap: true, border: bottom },
  evOff: { v: 'top', wrap: true, border: bottom, fill: OFF_FILL },
  evOut: { v: 'top', wrap: true, border: bottom, fill: OUT_FILL },
  memoHead: { bold: true, size: 9, color: '#595959', h: 'center', v: 'center', fill: HEAD_FILL, border: true },
  memo: { v: 'top', wrap: true, border: true },
  // 연간 한 장
  yTitle: { bold: true, size: 14, v: 'center' },
  yHint: { italic: true, size: 8, color: '#7F7F7F', v: 'center' },
  yHead: { bold: true, size: 9, h: 'center', v: 'center', fill: HEAD_FILL, border: true },
  yDay: { bold: true, size: 8, h: 'center', v: 'center', fill: HEAD_FILL, border: true },
  yWk: { size: 8, h: 'center', v: 'center', border: true },
  yWkSun: { size: 8, h: 'center', v: 'center', border: true, color: RED },
  yWkSat: { size: 8, h: 'center', v: 'center', border: true, color: BLUE },
  yEv: { size: 8, v: 'center', wrap: true, border: true },
  yEvEnd: { size: 8, v: 'center', wrap: true, border: true, fill: '#F6F6F6' },
  yEvOff: { size: 8, v: 'center', wrap: true, border: true, color: RED, fill: OFF_FILL },
  yNone: { border: true, fill: '#D9D9D9' },
};
export const YEAR_SHEET = '연간';
export const YEAR_HINT = '날짜 칸에 일정을 적으세요 · 여럿이면 Alt+Enter로 줄 바꿈 · 시간: 14:00 학부모 총회 · 여러 날: 수학여행(~3.6) · 적은 일정은 달별 시트(3월~2월)에도 저절로 나타납니다 · A4 가로 한 장으로 인쇄됩니다';
export const HINT = '일정은 ‘연간’ 시트에 적으면 여기에 저절로 나타납니다 · 여기에 직접 적어도 담벼락은 읽지만 연간 한 장에는 나오지 않습니다 · 아래 메모 칸은 달력에 넣지 않습니다';
const colName = (c) => { let s = ''; let n = c + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
// 연간 시트: A열 = 날(1 ~ 31), 그 뒤 달마다 [요일, 일정] 두 칸. i번째 달(0부터)의 일정 칸, d일의 줄(엑셀 번호)
const yearEventCol = (i) => 2 * i + 2;
const yearRow = (d) => d + 3;

// A4 가로 한 장: 줄 = 1 ~ 31일, 열 = 3월 ~ 2월
function yearSheet(year, off) {
  const months = schoolMonths(year);
  const last = colName(months.length * 2);
  const rows = [
    { height: 26, cells: [{ v: `${year}학년도 학사일정 (${year}. 3. ~ ${year + 1}. 2.)`, s: 'yTitle' }] },
    { height: 15, cells: [{ v: YEAR_HINT, s: 'yHint' }] },
    { height: 18, cells: [{ v: '날', s: 'yHead' }, ...months.flatMap(({ month }) => [{ v: `${month}월`, s: 'yHead' }, { s: 'yHead' }])] },
  ];
  for (let d = 1; d <= 31; d++) {
    const cells = [{ v: d, s: 'yDay' }];
    for (const { year: y, month: m } of months) {
      if (d > lastDay(y, m)) { cells.push({ s: 'yNone' }, { s: 'yNone' }); continue; }
      const dow = weekdayOf(y, m, d);
      const names = off.get(keyOf(y, m, d));
      cells.push({ v: DAYS[dow], s: names || dow === 0 ? 'yWkSun' : dow === 6 ? 'yWkSat' : 'yWk' });
      cells.push(names ? { v: names.join('·'), s: 'yEvOff' } : { s: dow === 0 || dow === 6 ? 'yEvEnd' : 'yEv' });
    }
    rows.push({ cells }); // 높이를 정하지 않아, 두 줄 넘게 적으면 엑셀이 줄을 늘린다
  }
  const merges = [`A1:${last}1`, `A2:${last}2`, ...months.map((_, i) => `${colName(2 * i + 1)}3:${colName(2 * i + 2)}3`)];
  return { name: YEAR_SHEET, cols: [3.4, ...months.flatMap(() => [2.6, 11.5])], rows, merges, gridLines: false, freeze: { col: 1, row: 3 } };
}

// 엑셀 파일 한 권(writeXlsx에 넘길 모양): 연간 한 장 + 달별 달력(연간에 적은 것을 수식으로 보여 줌)
export function schoolYearBook(year) {
  const off = schoolHolidays(year);
  const monthSheets = schoolMonths(year).map(({ year: y, month: m }, i) => {
    const linked = (d) => { const at = `'${YEAR_SHEET}'!${colName(yearEventCol(i))}${yearRow(d)}`; return `IF(${at}="","",${at})`; };
    const rows = [
      { height: 30, cells: [{ v: `${year}학년도 학사일정 · ${y}년 ${m}월`, s: 'title' }] },
      { height: 18, cells: [{ v: HINT, s: 'hint' }] },
      { height: 21, cells: DAYS.map((v, c) => ({ v, s: c === 0 ? 'headSun' : c === 6 ? 'headSat' : 'head' })) },
    ];
    for (const week of monthWeeks(y, m)) {
      const dayCells = [];
      const evCells = [];
      week.forEach((d, c) => {
        if (d === null) { dayCells.push({ s: 'dayOut' }); evCells.push({ s: 'evOut' }); return; }
        const names = off.get(keyOf(y, m, d));
        // 공휴일 이름은 연간 시트의 칸에 있어 수식으로 함께 보인다
        if (names) { dayCells.push({ v: d, s: 'dayOff' }); evCells.push({ f: linked(d), s: 'evOff' }); return; }
        dayCells.push({ v: d, s: c === 0 ? 'daySun' : c === 6 ? 'daySat' : 'day' });
        evCells.push({ f: linked(d), s: 'ev' });
      });
      rows.push({ height: 17, cells: dayCells }, { height: 66, cells: evCells });
    }
    rows.push({ height: 54, cells: [{ v: '메모', s: 'memoHead' }, ...Array(6).fill({ s: 'memo' })] });
    const memoRow = rows.length;
    return {
      name: `${m}월`,
      cols: [12, 20, 20, 20, 20, 20, 12],
      rows,
      merges: ['A1:G1', 'A2:G2', `B${memoRow}:G${memoRow}`],
      gridLines: false,
    };
  });
  return { title: `${year}학년도 학사일정`, font: '맑은 고딕', styles: STYLES, sheets: [yearSheet(year, off), ...monthSheets] };
}

// ---------- 읽기
const BULLET = /^[\s\-–—•·∙○●◎◇◆□■▶►▷*※]+/;
const T = '(\\d{1,2}):([0-5]\\d)(?:\\s*[~∼～\\-–]\\s*\\d{1,2}:[0-5]\\d)?';
const K = '(오전|오후)?\\s*(\\d{1,2})\\s*시(?!간|험|행|작|상|청|민|설|기)\\s*(?:(\\d{1,2})\\s*분|(반))?(?:\\s*[~∼～\\-–]\\s*(?:오전|오후)?\\s*\\d{1,2}\\s*시(?:\\s*\\d{1,2}\\s*분|반)?)?';
const W = '(?:\\s*\\([월화수목금토일]\\))?';
const U = `(?:\\d{1,2}\\s*[./]\\s*\\d{1,2}\\s*\\.?${W}\\s*)?[~∼～]\\s*(?:(\\d{1,2})\\s*[./월]\\s*)?(\\d{1,2})\\s*[.일]?${W}`;
const wrapOrBare = (core) => [new RegExp(`\\(\\s*${core}\\s*\\)`), new RegExp(core)];
const TIME_NUM = wrapOrBare(T);
const TIME_KOR = wrapOrBare(K);
const UNTIL = wrapOrBare(U);
const pad = (n) => String(n).padStart(2, '0');

function take(text, pair) {
  for (const re of pair) {
    const m = re.exec(text);
    if (m) return { m, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` };
  }
  return null;
}
// 학교 일과 안에서 '1시 ~ 6시'는 오후로 본다(오전·오후를 적으면 그대로).
const hour24 = (h, ampm) => (ampm === '오후' && h < 12 ? h + 12 : ampm === '오전' ? h % 12 : !ampm && h >= 1 && h <= 6 ? h + 12 : h);

// 한 줄 → { title, time, until: { month, day } | null }
export function readLine(line) {
  let text = String(line ?? '').replace(BULLET, '').trim();
  if (!text) return null;
  let time = null;
  let got = take(text, TIME_NUM);
  if (got && Number(got.m[1]) <= 23) {
    time = `${pad(hour24(Number(got.m[1]), null))}:${got.m[2]}`;
    text = got.rest;
  } else if ((got = take(text, TIME_KOR)) && Number(got.m[2]) <= 23) {
    const minute = got.m[4] ? 30 : Number(got.m[3] ?? 0);
    if (minute <= 59) { time = `${pad(hour24(Number(got.m[2]), got.m[1]))}:${pad(minute)}`; text = got.rest; }
  }
  let until = null;
  got = take(text, UNTIL);
  if (got) {
    until = { month: got.m[1] ? Number(got.m[1]) : null, day: Number(got.m[2]) };
    text = got.rest;
  }
  const title = text.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;·:\-–]+|[\s,;·:\-–]+$/g, '').trim();
  return title ? { title, time, until } : null;
}

const toKey = (dt) => keyOf(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
const LONG = 7; // 이보다 긴 기간은 첫날·끝날만 넣는다

// 기간을 날짜들로: 평일에 시작한 일정은 사이의 주말·공휴일을 건너뛴다.
function spread(y, m, d, until, off) {
  const start = new Date(y, m - 1, d);
  if (!until) return [{ key: toKey(start) }];
  let em = until.month ?? m;
  let ey = y;
  if (until.month === null && until.day < d) em += 1;
  if (em < m - 6) ey += 1; // 12월 → 1월
  if (em > 12) { em -= 12; ey += 1; }
  const end = new Date(ey, em - 1, until.day);
  const days = Math.round((end - start) / 86400000);
  if (!(days > 0) || days > 200 || end.getDate() !== until.day) return [{ key: toKey(start) }];
  if (days + 1 > LONG) return [{ key: toKey(start), note: `(~${em}. ${until.day}.)` }, { key: toKey(end), note: '끝' }];
  const out = [];
  const weekdayStart = start.getDay() !== 0 && start.getDay() !== 6 && !off.has(toKey(start));
  for (let i = 0; i <= days; i++) {
    const dt = new Date(y, m - 1, d + i);
    const key = toKey(dt);
    if (i > 0 && weekdayStart && (dt.getDay() === 0 || dt.getDay() === 6 || off.has(key))) continue;
    out.push({ key });
  }
  return out;
}

const titleYear = (text) => { const m = /(\d{4})\s*학년도/.exec(text); return m ? Number(m[1]) : null; };

// sheets: [{ name, cells: Map('A1' → 글) }] → { year, months, events: [{ date, time, title }] }
// 연간 시트(줄 = 날, 열 = 달)와 달별 달력 시트를 모두 읽고, 같은 일정(날짜·시간·제목)은 한 번만 넣는다.
export function parseSchoolYear(sheets, { fileName = '' } = {}) {
  let year = titleYear(fileName);
  for (const sheet of sheets) for (const at of ['A1', 'A2', 'B1']) year ??= titleYear(sheet.cells.get(at) ?? '');
  const off = year ? schoolHolidays(year) : new Map();
  const found = new Map(); // date|time|title → event
  const months = new Set();
  const holidayNames = (y, m, d) => off.get(keyOf(y, m, d)) ?? schoolHolidays(m >= 3 ? y : y - 1).get(keyOf(y, m, d)) ?? [];
  // 공휴일 이름만 적힌 줄(양식이 미리 넣어 둔 것, 수식으로 따라온 것)은 일정이 아니다
  const onlyHoliday = (line, names) => names.length > 0 && ![...names, '대체공휴일'].reduce((t, n) => t.split(n).join(' '), line).replace(/[\s·,]/g, '');
  const add = (y, m, d, text) => {
    const names = holidayNames(y, m, d);
    for (const line of String(text ?? '').split('\n')) {
      if (onlyHoliday(line, names)) continue;
      const item = readLine(line);
      if (!item) continue;
      for (const { key, note } of spread(y, m, d, item.until, off)) {
        const title = note ? (note === '끝' ? `${item.title} 끝` : `${item.title} ${note}`) : item.title;
        const id = `${key}|${item.time ?? ''}|${title}`;
        if (!found.has(id)) found.set(id, { date: key, time: item.time, title });
      }
    }
  };
  const maxRowOf = (sheet) => { let n = 0; for (const at of sheet.cells.keys()) n = Math.max(n, Number(/\d+$/.exec(at)?.[0] ?? 0)); return n; };

  for (const sheet of sheets) {
    // ---- 연간 시트: 앞 8줄 안에 '3월', '4월' … 머리칸이 여섯 개 넘게 있는 줄
    const yearly = (() => {
      for (let r = 0; r < 8; r++) {
        const heads = [];
        for (const [at, v] of sheet.cells) {
          const p = /^([A-Z]+)(\d+)$/.exec(at);
          if (!p || Number(p[2]) !== r + 1) continue;
          const mm = /^\s*(\d{1,2})\s*월\s*$/.exec(v);
          if (mm) { let c = 0; for (const ch of p[1]) c = c * 26 + (ch.charCodeAt(0) - 64); heads.push({ c: c - 1, m: Number(mm[1]) }); }
        }
        if (heads.length >= 6) return { r, heads };
      }
      return null;
    })();
    if (yearly) {
      if (!year) continue;
      const maxRow = maxRowOf(sheet);
      for (let r = yearly.r + 1; r < maxRow; r++) {
        const dm = /^\s*(\d{1,2})\s*$/.exec(sheet.cells.get(`A${r + 1}`) ?? '');
        const d = dm ? Number(dm[1]) : 0;
        if (!(d >= 1 && d <= 31)) continue;
        for (const { c, m } of yearly.heads) {
          const y = m >= 3 ? year : year + 1;
          if (d > lastDay(y, m)) continue;
          months.add(`${y}-${pad(m)}`);
          add(y, m, d, sheet.cells.get(`${colName(c + 1)}${r + 1}`));
        }
      }
      continue;
    }

    // ---- 달별 달력 시트
    let y = null;
    let m = null;
    for (const [at, v] of sheet.cells) {
      if (!/^[A-G][1-4]$/.test(at)) continue;
      const t = /(\d{4})\s*년\s*(\d{1,2})\s*월/.exec(v);
      if (t) { y = Number(t[1]); m = Number(t[2]); break; }
    }
    if (!y && year) {
      const t = /^\s*(\d{1,2})\s*월/.exec(sheet.name);
      if (t) { m = Number(t[1]); y = m >= 3 ? year : year + 1; }
    }
    if (!y || !(m >= 1 && m <= 12)) continue;
    const maxRow = maxRowOf(sheet);
    // 날짜 줄: 채워진 칸이 모두 '그 요일에 맞는 날짜 숫자'로 시작하는 줄
    const dayRow = (r) => {
      const hits = [];
      for (let c = 0; c < 7; c++) {
        const v = sheet.cells.get(cellRef(c, r));
        if (v === undefined || !v.trim()) continue;
        const dm = /^\s*(\d{1,2})(?:\s+([\s\S]*))?$/.exec(v);
        const d = dm ? Number(dm[1]) : 0;
        if (!d || d > lastDay(y, m) || weekdayOf(y, m, d) !== c) return null;
        hits.push({ c, d, rest: dm[2] ?? '' });
      }
      return hits.length ? hits : null;
    };
    let any = false;
    for (let r = 0; r < maxRow; r++) {
      const hits = dayRow(r);
      if (!hits) continue;
      any = true;
      const below = dayRow(r + 1) ? null : r + 1;
      for (const { c, d, rest } of hits) {
        add(y, m, d, rest); // 날짜 칸 숫자 뒤에 적은 글
        if (below !== null) add(y, m, d, sheet.cells.get(cellRef(c, below)));
      }
    }
    if (any) months.add(`${y}-${pad(m)}`);
  }
  const monthList = [...months].sort();
  if (!year && monthList.length) { const [fy, fm] = monthList[0].split('-').map(Number); year = fm >= 3 ? fy : fy - 1; }
  const events = [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  return { year, months: monthList, events };
}
