// 당번 배정: 엑셀 양식(교사 명단·시간표, 당번 종류, 근무 날짜) → 횟수가 고르게 배정 → 당번표(엑셀) → 내 이름만 달력에.
// 엑셀 파일 쓰기·읽기는 electron/xlsx.cjs, 여기는 모양과 셈만 한다(노드·브라우저 어디서나 돌아감).
import { holidaysOf, keyOf } from './holidays.mjs';

export const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const PERIODS = 7;
const PEOPLE_ROWS = 60;
const pad = (n) => String(n).padStart(2, '0');
const parseKey = (key) => key.split('-').map(Number);
const dateOfKey = (key) => { const [y, m, d] = parseKey(key); return new Date(y, m - 1, d); };
const keyOfDate = (dt) => keyOf(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
const dowOf = (key) => dateOfKey(key).getDay();
const fullText = (key) => { const [y, m, d] = parseKey(key); return `${y}. ${m}. ${d}.`; };
const shortText = (key) => { const [, m, d] = parseKey(key); return `${m}/${d}`; };
const colName = (c) => { let s = ''; let n = c + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const at = (c, r) => `${colName(c)}${r + 1}`;
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const squash = (v) => String(v ?? '').replace(/\s+/g, '');

function daysBetween(start, end) {
  const out = [];
  for (let dt = dateOfKey(start); keyOfDate(dt) <= end; dt.setDate(dt.getDate() + 1)) out.push(keyOfDate(dt));
  return out;
}
function holidaysIn(start, end) {
  const map = new Map();
  for (let y = parseKey(start)[0]; y <= parseKey(end)[0]; y++) for (const [k, v] of holidaysOf(y)) if (k >= start && k <= end) map.set(k, v);
  return map;
}

// '2027년 3월' 또는 '2027. 3. 2. ~ 7. 16.'
export function periodLabel(start, end) {
  const [y, m, d] = parseKey(start);
  const [y2, m2, d2] = parseKey(end);
  if (y === y2 && m === m2 && d === 1 && d2 === new Date(y, m, 0).getDate()) return `${y}년 ${m}월`;
  return `${y}. ${m}. ${d}. ~ ${y2 !== y ? `${y2}. ` : ''}${m2}. ${d2}.`;
}

// 칸의 날짜: '2027. 3. 2.', '2027-03-02', '3/2'(해는 hint 범위로), 엑셀 날짜 숫자
export function dateCell(value, hint = {}) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const n = Math.floor(Number(v));
    if (n < 30000 || n > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
    return keyOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const valid = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate() ? keyOf(y, m, d) : null);
  let m = /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(v);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(v);
  if (!m) return null;
  const mo = Number(m[1]);
  const day = Number(m[2]);
  const years = hint.start ? [parseKey(hint.start)[0], parseKey(hint.end ?? hint.start)[0]] : [hint.year ?? new Date().getFullYear()];
  for (const y of [...new Set(years)]) {
    const key = valid(y, mo, day);
    if (key && (!hint.start || (key >= addDays(hint.start, -40) && key <= addDays(hint.end ?? hint.start, 40)))) return key;
  }
  return valid(years[0], mo, day);
}
function addDays(key, n) { const dt = dateOfKey(key); dt.setDate(dt.getDate() + n); return keyOfDate(dt); }

const YES = /^(○|◯|o|O|0|●|ㅇ|✓|✔|v|V|y|Y|예|네|1)$/;
const NO_CLASS = /^(-|×|x|X|공강|없음)$/;
// '월~금', '월,수,금', '화목', '' → 요일 번호
function weekdays(text, fallback = [1, 2, 3, 4, 5]) {
  const t = squash(text);
  if (!t || /매일|평일/.test(t)) return new Set(/매일/.test(t) ? [0, 1, 2, 3, 4, 5, 6] : fallback);
  const out = new Set();
  for (const m of t.matchAll(/([일월화수목금토])(?:[~\-–]([일월화수목금토]))?/g)) {
    const a = WEEK.indexOf(m[1]);
    const b = m[2] ? WEEK.indexOf(m[2]) : a;
    for (let i = a; ; i = (i + 1) % 7) { out.add(i); if (i === b) break; }
  }
  return out.size ? out : new Set(fallback);
}
// '5', '5,6', '5~7', '5교시' → [5, 6, 7]
function periodsOf(text) {
  const out = new Set();
  for (const m of squash(text).matchAll(/(\d{1,2})(?:[~\-–](\d{1,2}))?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let p = a; p <= Math.min(b, 12); p++) out.add(p);
  }
  return [...out];
}
// 학교 일과 안의 1 ~ 6시는 오후
function timeOf(text) {
  const m = /(\d{1,2}):([0-5]\d)(?:\s*[~\-–]\s*(\d{1,2}):([0-5]\d))?/.exec(String(text ?? ''));
  if (!m) return null;
  const h = (x) => { const n = Number(x); return n >= 1 && n <= 6 ? n + 12 : n; };
  if (h(m[1]) > 23) return null;
  return { start: `${pad(h(m[1]))}:${m[2]}`, text: m[3] ? `${m[1]}:${m[2]}~${m[3]}:${m[4]}` : `${m[1]}:${m[2]}` };
}

// ---------- 양식
const RED = '#C00000';
const BLUE = '#1F4E9F';
const HEAD = '#E8EEF4';
export const FORM_STYLES = {
  title: { bold: true, size: 15, v: 'center' },
  hint: { italic: true, size: 9, color: '#7F7F7F', v: 'center', wrap: true },
  text: { size: 10, v: 'center', wrap: true },
  head: { bold: true, h: 'center', v: 'center', fill: HEAD, border: true, wrap: true },
  headSun: { bold: true, h: 'center', v: 'center', fill: HEAD, border: true, color: RED },
  cell: { v: 'center', border: true, wrap: true },
  mid: { h: 'center', v: 'center', border: true },
  sat: { h: 'center', v: 'center', border: true, color: BLUE },
  sun: { h: 'center', v: 'center', border: true, color: RED },
  off: { h: 'center', v: 'center', border: true, color: RED, fill: '#FCE9E9' },
  offText: { v: 'center', border: true, color: RED, fill: '#FCE9E9', wrap: true },
  empty: { h: 'center', v: 'center', border: true, color: RED, fill: '#FCE9E9', bold: true },
  none: { border: true, fill: '#F3F3F3' },
};
const row = (cells, height) => ({ height, cells });
const titleRows = (title, hint, width) => ({ rows: [row([{ v: title, s: 'title' }], 28), row([{ v: hint, s: 'hint' }], 30)], merges: [`A1:${colName(width - 1)}1`, `A2:${colName(width - 1)}2`] });

export const KIND_EXAMPLES = [
  ['급식지도', '12:30~13:20', 2, '월~금', '', ''],
  ['등교지도', '07:50~08:20', 1, '월~금', '', '○'],
];

// notes: Map(날짜 → 비고 글) — 담벼락에 넣은 학사일정
export function dutyFormBook({ start, end, notes = new Map() }) {
  const label = periodLabel(start, end);
  const off = holidaysIn(start, end);
  const guide = [
    `${label} 당번 배정 양식`,
    '① ‘교사 명단·시간표’ 시트: 한 줄에 한 사람. 시간표는 수업이 있는 칸에 아무 글(○, 과목, 반)이나 적거나 붙여 넣으세요.',
    '    못 하는 요일(예: 수, 금), 못 하는 날(예: 3.15, 4.2~4.3), 담임(○), 빼기(○: 이번 배정에서 뺌)도 적을 수 있습니다.',
    '② ‘당번 종류’ 시트: 당번마다 시간·하루 인원·요일·겹치는 교시(그 교시에 수업이 있으면 그날 빼기)·담임 빼기(○)를 적으세요.',
    '    예시 두 줄(급식지도, 등교지도)은 학교에 맞게 고치거나 지우세요.',
    '③ ‘근무 날짜’ 시트: 당번이 없는 날은 근무 칸의 ○를 지우세요. 공휴일은 ×로 해 두었고, 비고에는 담벼락에 넣은 학사일정을 적어 두었습니다.',
    '④ 저장한 뒤 담벼락 설정 › 일정·알림 › 당번 › ‘배정하기’에서 이 파일을 고르면, 횟수가 고르게 배정된 당번표가 새 엑셀 파일로 만들어집니다.',
    '배정 규칙: 한 사람은 하루에 당번 하나만 · 사람마다 횟수 차이가 1번을 넘지 않게(조건 때문에 안 되면 가장 고르게) · 같은 횟수면 이틀 이어서 하지 않게.',
  ];
  const guideSheet = { name: '안내', cols: [118], landscape: false, gridLines: false, rows: guide.map((v, i) => row([{ v, s: i === 0 ? 'title' : 'text' }], i === 0 ? 30 : 22)) };

  const kindHead = ['당번', '시간', '하루 인원', '요일', '겹치는 교시', '담임 빼기'];
  const k = titleRows(`${label} · 당번 종류`, '한 줄에 한 당번 · 시간: 12:30~13:20 · 하루 인원: 숫자 · 요일: 월~금, 월·수·금 · 겹치는 교시: 그 교시에 수업이 있는 선생님은 그날 빼기(예: 5 또는 5,6) · 담임 빼기: ○', kindHead.length);
  const kindRows = [...KIND_EXAMPLES, ...Array.from({ length: 8 }, () => ['', '', '', '', '', ''])];
  const kindsSheet = {
    name: '당번 종류', cols: [18, 16, 10, 14, 14, 10], landscape: false,
    rows: [...k.rows, row(kindHead.map((v) => ({ v, s: 'head' })), 22), ...kindRows.map((r) => row(r.map((v, c) => ({ v, s: c === 0 || c === 1 ? 'cell' : 'mid' })), 20))],
    merges: k.merges,
  };

  const dayHead = ['날짜', '요일', '근무', '비고'];
  const d = titleRows(`${label} · 근무 날짜`, '당번이 없는 날은 근무 칸의 ○를 지우세요 · 토요일 등 날짜를 아래에 더 적어도 됩니다 · 공휴일은 ×', dayHead.length);
  const dayRows = daysBetween(start, end).filter((key) => dowOf(key) !== 0 && dowOf(key) !== 6).map((key) => {
    const holiday = off.get(key);
    const note = [holiday?.join('·'), notes.get(key)].filter(Boolean).join(' · ');
    if (holiday) return row([{ v: fullText(key), s: 'offText' }, { v: WEEK[dowOf(key)], s: 'off' }, { v: '×', s: 'off' }, { v: note, s: 'offText' }], 19);
    return row([{ v: fullText(key), s: 'cell' }, { v: WEEK[dowOf(key)], s: 'mid' }, { v: '○', s: 'mid' }, { v: note, s: 'cell' }], 19);
  });
  const daysSheet = { name: '근무 날짜', cols: [14, 6, 7, 52], landscape: false, fitHeight: 0, rows: [...d.rows, row(dayHead.map((v) => ({ v, s: 'head' })), 22), ...dayRows, ...Array.from({ length: 5 }, () => row([{ s: 'cell' }, { s: 'mid' }, { s: 'mid' }, { s: 'cell' }], 19))], merges: d.merges };

  const peopleHead = ['이름', '부서', '담임', '못 하는 요일', '못 하는 날', '빼기'];
  const width = peopleHead.length + 5 * PERIODS;
  const p = titleRows(`${label} · 교사 명단과 수업 시간표`, '한 줄에 한 사람 · 시간표: 수업이 있는 칸에 아무 글(○, 과목, 반)이나 · 못 하는 요일: 수, 금 · 못 하는 날: 3.15, 4.2~4.3 · 담임·빼기: ○', width);
  const group = [...peopleHead.map(() => ({ s: 'head' }))];
  const heads = peopleHead.map((v) => ({ v, s: 'head' }));
  const merges = [...p.merges];
  for (let w = 1; w <= 5; w++) {
    const c0 = peopleHead.length + (w - 1) * PERIODS;
    for (let i = 1; i <= PERIODS; i++) { group.push({ v: i === 1 ? WEEK[w] : undefined, s: 'head' }); heads.push({ v: i, s: 'head' }); }
    merges.push(`${colName(c0)}3:${colName(c0 + PERIODS - 1)}3`);
  }
  const blank = () => row([...peopleHead.map((_, c) => ({ s: c < 2 || c === 4 ? 'cell' : 'mid' })), ...Array.from({ length: 5 * PERIODS }, () => ({ s: 'mid' }))], 19);
  const peopleSheet = {
    name: '교사 명단·시간표', cols: [10, 10, 6, 13, 16, 6, ...Array(5 * PERIODS).fill(3.6)], fitHeight: 0,
    rows: [...p.rows, row(group, 18), row(heads, 18), ...Array.from({ length: PEOPLE_ROWS }, blank)], merges,
  };
  return { title: `${label} 당번 배정 양식`, font: '맑은 고딕', styles: FORM_STYLES, sheets: [guideSheet, peopleSheet, kindsSheet, daysSheet], label };
}

// ---------- 양식 읽기
function grid(sheet) {
  let maxR = 0;
  let maxC = 0;
  for (const key of sheet.cells.keys()) {
    const m = /^([A-Z]+)(\d+)$/.exec(key);
    if (!m) continue;
    let c = 0;
    for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
    maxC = Math.max(maxC, c);
    maxR = Math.max(maxR, Number(m[2]));
  }
  return { get: (c, r) => sheet.cells.get(at(c, r)) ?? '', rows: maxR, cols: maxC };
}
// 머리줄: 앞 12줄 안에서 test(글)를 만족하는 칸이 있는 줄
function headerOf(g, test) {
  for (let r = 0; r < Math.min(g.rows, 12); r++) for (let c = 0; c < g.cols; c++) if (test(squash(g.get(c, r)))) return r;
  return -1;
}
const pick = (sheets, nameTest, headTest) => sheets.find((s) => nameTest.test(s.name) && headerOf(grid(s), headTest) >= 0) ?? sheets.find((s) => headerOf(grid(s), headTest) >= 0) ?? null;

// sheets → { label, start, end, teachers, kinds, days, problems }
export function readDutyForm(sheets, { fileName = '' } = {}) {
  const problems = [];
  const guide = sheets.find((s) => s.name === '안내');
  const label = clean(guide?.cells.get('A1') ?? '').replace(/\s*당번 배정 양식$/, '') || clean(fileName.replace(/\.xlsx$/i, '').replace(/\s*당번 배정 양식.*$/, ''));

  // 근무 날짜(해를 알아야 '3.15' 같은 못 하는 날을 읽으므로 먼저)
  const daysSheet = pick(sheets, /날짜/, (t) => t === '날짜');
  const days = [];
  if (daysSheet) {
    const g = grid(daysSheet);
    const h = headerOf(g, (t) => t === '날짜');
    const col = (name) => { for (let c = 0; c < g.cols; c++) if (squash(g.get(c, h)).includes(name)) return c; return -1; };
    const [cd, cw, cn] = [col('날짜'), col('근무'), col('비고')];
    for (let r = h + 1; r < g.rows; r++) {
      const key = dateCell(g.get(cd, r));
      if (!key) continue;
      const work = cw < 0 ? true : YES.test(clean(g.get(cw, r)));
      if (!days.some((x) => x.date === key)) days.push({ date: key, work, note: cn < 0 ? '' : clean(g.get(cn, r)) });
    }
    days.sort((a, b) => a.date.localeCompare(b.date));
  }
  const start = days[0]?.date ?? null;
  const end = days.at(-1)?.date ?? null;
  const hint = { start, end };

  const kindsSheet = pick(sheets, /종류/, (t) => t === '하루인원' || t === '인원');
  const kinds = [];
  if (kindsSheet) {
    const g = grid(kindsSheet);
    const h = headerOf(g, (t) => t === '하루인원' || t === '인원');
    const col = (test) => { for (let c = 0; c < g.cols; c++) if (test(squash(g.get(c, h)))) return c; return -1; };
    const cName = col((t) => t === '당번' || t === '종류' || t === '당번종류');
    const cTime = col((t) => t.includes('시간'));
    const cNeed = col((t) => t.includes('인원'));
    const cDays = col((t) => t.includes('요일'));
    const cPer = col((t) => t.includes('교시'));
    const cHome = col((t) => t.includes('담임'));
    for (let r = h + 1; r < g.rows; r++) {
      const name = clean(g.get(cName < 0 ? 0 : cName, r));
      if (!name) continue;
      const needText = clean(g.get(cNeed, r));
      const need = needText ? Math.min(Math.max(Number(/\d+/.exec(needText)?.[0] ?? 1), 0), 10) : 1;
      const time = cTime < 0 ? null : timeOf(g.get(cTime, r));
      if (kinds.some((x) => x.name === name)) { problems.push(`당번 ‘${name}’이 두 번 적혀 있어 처음 것만 씁니다.`); continue; }
      kinds.push({ name, time, need, days: weekdays(cDays < 0 ? '' : g.get(cDays, r)), periods: cPer < 0 ? [] : periodsOf(g.get(cPer, r)), noHomeroom: cHome >= 0 && YES.test(clean(g.get(cHome, r))) });
    }
  }

  const peopleSheet = pick(sheets, /명단/, (t) => t === '이름');
  const teachers = [];
  if (peopleSheet) {
    const g = grid(peopleSheet);
    const h = headerOf(g, (t) => t === '이름');
    const col = (test) => { for (let c = 0; c < g.cols; c++) if (test(squash(g.get(c, h)))) return c; return -1; };
    const cName = col((t) => t === '이름');
    const cDept = col((t) => t === '부서');
    const cHome = col((t) => t.startsWith('담임'));
    const cOffDay = col((t) => t.includes('요일'));
    const cOffDate = col((t) => t.includes('못하는날') || t === '못하는날짜');
    const cSkip = col((t) => t.startsWith('빼기') || t === '제외');
    // 시간표 칸: 머리줄의 '월1' 꼴, 또는 윗줄 요일 + 머리줄 숫자
    const periodCols = [];
    let week = -1;
    for (let c = 0; c < g.cols; c++) {
      const top = squash(g.get(c, h - 1));
      if (/^[월화수목금토]/.test(top)) week = WEEK.indexOf(top[0]);
      const label2 = squash(g.get(c, h));
      const m = /^([월화수목금토])(\d{1,2})/.exec(label2);
      if (m) periodCols.push({ c, dow: WEEK.indexOf(m[1]), p: Number(m[2]) });
      else if (/^\d{1,2}(교시)?$/.test(label2) && week >= 0) periodCols.push({ c, dow: week, p: Number(/\d+/.exec(label2)[0]) });
    }
    for (let r = h + 1; r < g.rows; r++) {
      const name = clean(g.get(cName < 0 ? 0 : cName, r));
      if (!name) continue;
      if (teachers.some((x) => x.name === name)) { problems.push(`‘${name}’ 선생님이 두 번 적혀 있어 처음 줄만 씁니다.`); continue; }
      const classes = new Set();
      for (const { c, dow, p } of periodCols) { const v = clean(g.get(c, r)); if (v && !NO_CLASS.test(v)) classes.add(`${dow}-${p}`); }
      const offDates = new Set();
      for (const part of clean(g.get(cOffDate, r)).split(/[,，、;]|\s{2,}/)) {
        const [a, b] = part.split(/[~∼～]/).map((x) => dateCell(x.trim(), hint));
        if (a && b && b >= a) for (const key of daysBetween(a, b).slice(0, 62)) offDates.add(key);
        else if (a) offDates.add(a);
      }
      teachers.push({
        name,
        dept: clean(g.get(cDept, r)),
        homeroom: cHome >= 0 && YES.test(clean(g.get(cHome, r))),
        offDays: cOffDay < 0 || !clean(g.get(cOffDay, r)) ? new Set() : weekdays(g.get(cOffDay, r), []),
        offDates,
        skip: cSkip >= 0 && YES.test(clean(g.get(cSkip, r))),
        classes,
      });
    }
  }
  if (!teachers.length) problems.unshift('교사 명단이 비어 있습니다.');
  if (!kinds.length) problems.unshift('당번 종류가 비어 있습니다.');
  if (!days.some((x) => x.work)) problems.unshift('근무 날짜가 없습니다(근무 칸에 ○).');
  return { label, start, end, teachers, kinds, days, problems };
}

// ---------- 배정
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function canDo(t, kind, date) {
  const dow = dowOf(date);
  if (t.skip || t.offDays.has(dow) || t.offDates.has(date)) return false;
  if (kind.noHomeroom && t.homeroom) return false;
  return !kind.periods.some((p) => t.classes.has(`${dow}-${p}`));
}

// form → { slots: [{ date, kind, need, names }], counts: [{ name, total, byKind }], empty: [{ date, kind, missing }], min, max }
export function assignDuties(form, { seed = 1 } = {}) {
  const rand = random(seed);
  const pool = form.teachers.filter((t) => !t.skip);
  const jitter = new Map(pool.map((t) => [t.name, rand()]));
  const workDays = form.days.filter((d) => d.work);
  const slots = [];
  workDays.forEach((day, di) => {
    form.kinds.forEach((kind, k) => { if (kind.need > 0 && kind.days.has(dowOf(day.date))) slots.push({ di, date: day.date, k, need: kind.need, names: [] }); });
  });
  const count = new Map(pool.map((t) => [t.name, 0]));
  const kindCount = new Map();
  const daysOf = new Map(pool.map((t) => [t.name, new Set()]));
  const busy = (t, date) => daysOf.get(t.name).has(date);
  const nearPenalty = (t, di) => { const set = daysOf.get(t.name); const prev = workDays[di - 1]?.date; const next = workDays[di + 1]?.date; return (prev && set.has(prev) ? 1 : 0) + (next && set.has(next) ? 1 : 0); };
  const give = (t, slot) => { slot.names.push(t.name); count.set(t.name, count.get(t.name) + 1); kindCount.set(`${t.name}|${slot.k}`, (kindCount.get(`${t.name}|${slot.k}`) ?? 0) + 1); daysOf.get(t.name).add(slot.date); };
  const take = (name, slot) => { slot.names = slot.names.filter((n) => n !== name); count.set(name, count.get(name) - 1); kindCount.set(`${name}|${slot.k}`, kindCount.get(`${name}|${slot.k}`) - 1); daysOf.get(name).delete(slot.date); };
  const empty = [];
  for (const slot of slots) {
    for (let n = 0; n < slot.need; n++) {
      const kind = form.kinds[slot.k];
      const cands = pool.filter((t) => canDo(t, kind, slot.date) && !busy(t, slot.date));
      if (!cands.length) { empty.push({ date: slot.date, kind: kind.name, missing: slot.need - n }); break; }
      const score = (t) => count.get(t.name) * 1000 + (kindCount.get(`${t.name}|${slot.k}`) ?? 0) * 40 + nearPenalty(t, slot.di) * 150 + jitter.get(t.name) * 20 + rand() * 5;
      give(cands.reduce((best, t) => (score(t) < score(best) ? t : best)), slot);
    }
  }
  // 고르게: 가장 많은 사람의 자리를 가장 적은 사람에게 옮길 수 있으면 옮긴다(차이가 1이 될 때까지)
  for (let guard = 0; guard < 2000; guard++) {
    const order = [...pool].sort((a, b) => count.get(a.name) - count.get(b.name));
    let moved = false;
    for (let hi = order.length - 1; hi >= 0 && !moved; hi--) {
      for (let lo = 0; lo < hi && !moved; lo++) {
        const P = order[hi];
        const Q = order[lo];
        if (count.get(P.name) - count.get(Q.name) < 2) break;
        const slot = slots.find((s) => s.names.includes(P.name) && !busy(Q, s.date) && canDo(Q, form.kinds[s.k], s.date));
        if (slot) { take(P.name, slot); give(Q, slot); moved = true; }
      }
    }
    if (!moved) break;
  }
  const counts = form.teachers.map((t) => ({ name: t.name, skip: t.skip, total: count.get(t.name) ?? 0, byKind: form.kinds.map((_, k) => kindCount.get(`${t.name}|${k}`) ?? 0) }));
  const totals = counts.filter((c) => !c.skip).map((c) => c.total);
  return { slots: slots.map(({ date, k, need, names }) => ({ date, kind: form.kinds[k].name, k, need, names })), counts, empty, min: totals.length ? Math.min(...totals) : 0, max: totals.length ? Math.max(...totals) : 0 };
}

// ---------- 당번표
export function rosterBook(form, result) {
  const label = form.label || periodLabel(form.start, form.end);
  const head = ['날짜', '요일', ...form.kinds.map((k) => (k.time ? `${k.name}\n${k.time.text}` : k.name)), '비고'];
  const width = head.length;
  const t = titleRows(`${label} 당번표`, '고칠 때는 이름을 바꿔 적고 저장하세요 · 여러 명은 쉼표로 · 담벼락 설정 › 일정·알림 › 당번 › ‘내 당번 넣기’로 자기 당번만 달력에 넣을 수 있습니다', width);
  const bySlot = new Map(result.slots.map((s) => [`${s.date}|${s.k}`, s]));
  const rows = [...t.rows, row(head.map((v) => ({ v, s: 'head' })), 34)];
  for (const day of form.days.filter((d) => d.work)) {
    const dow = dowOf(day.date);
    const cells = [{ v: fullText(day.date), s: 'cell' }, { v: WEEK[dow], s: dow === 0 ? 'sun' : dow === 6 ? 'sat' : 'mid' }];
    form.kinds.forEach((kind, k) => {
      const slot = bySlot.get(`${day.date}|${k}`);
      if (!slot) cells.push({ s: 'none' });
      else if (slot.names.length < slot.need) cells.push({ v: [...slot.names, '(빈 자리)'].join(', '), s: 'empty' });
      else cells.push({ v: slot.names.join(', '), s: 'mid' });
    });
    cells.push({ v: day.note, s: 'cell' });
    rows.push(row(cells, 20));
  }
  const nameCol = Math.max(14, ...form.kinds.map((k) => k.need * 8 + 2));
  const roster = { name: '당번표', cols: [14, 6, ...form.kinds.map(() => Math.min(nameCol, 40)), 26], landscape: false, fitHeight: 0, rows, merges: t.merges };

  const countHead = ['이름', '합계', ...form.kinds.map((k) => k.name), '당번 날짜'];
  const c = titleRows(`${label} 사람별 횟수`, '배정할 때 기준입니다(당번표를 손으로 고치면 달라질 수 있습니다) · 빼기(○)한 선생님은 0', countHead.length);
  const datesOf = (name) => result.slots.filter((s) => s.names.includes(name)).map((s) => `${shortText(s.date)} ${s.kind}`).join(', ');
  const countRows = result.counts.map((x) => row([{ v: x.name, s: 'cell' }, { v: x.total, s: 'mid' }, ...x.byKind.map((v) => ({ v, s: 'mid' })), { v: x.skip ? '(빼기)' : datesOf(x.name), s: 'cell' }], 20));
  const counts = { name: '사람별 횟수', cols: [12, 7, ...form.kinds.map(() => 10), 70], landscape: false, fitHeight: 0, rows: [...c.rows, row(countHead.map((v) => ({ v, s: 'head' })), 22), ...countRows], merges: c.merges };
  return { title: `${label} 당번표`, font: '맑은 고딕', styles: FORM_STYLES, sheets: [roster, counts], label };
}

// ---------- 당번표에서 내 당번만: { title, events, people, rows }
const NOT_NAME = /^(\(?빈|자리\)?|선생님|교사|쌤|외|명|-|—)$/;
export function readRoster(sheets, { name, fileName = '' } = {}) {
  const me = squash(name);
  const sheet = sheets.find((s) => s.name === '당번표' && headerOf(grid(s), (t) => t === '날짜') >= 0) ?? sheets.find((s) => headerOf(grid(s), (t) => t === '날짜') >= 0);
  if (!sheet) return null;
  const g = grid(sheet);
  const h = headerOf(g, (t) => t === '날짜');
  const top = h > 0 ? clean(g.get(0, 0)) : '';
  const title = (top || fileName.replace(/\.xlsx$/i, '')).replace(/\s*당번표.*$/, '').trim() || '당번';
  const yearHint = Number(/(\d{4})/.exec(top || fileName)?.[1] ?? new Date().getFullYear());
  let cDate = -1;
  const kinds = [];
  for (let c = 0; c < g.cols; c++) {
    const raw = String(g.get(c, h));
    const label = clean(raw.split('\n')[0]);
    const flat = squash(label);
    if (flat === '날짜') { cDate = c; continue; }
    if (!flat || ['요일', '비고', '번호', '구분', '메모'].includes(flat)) continue;
    kinds.push({ c, name: label, time: timeOf(raw) });
  }
  const events = [];
  const people = new Set();
  let rows = 0;
  for (let r = h + 1; r < g.rows; r++) {
    const date = dateCell(g.get(cDate, r), { year: yearHint });
    if (!date) continue;
    rows++;
    for (const kind of kinds) {
      const names = String(g.get(kind.c, r)).replace(/\(빈 자리\)/g, ' ').split(/[\s,，、·/]+/).map((x) => x.trim()).filter((x) => x && !NOT_NAME.test(x));
      names.forEach((x) => people.add(x));
      if (!me || !names.some((x) => squash(x) === me)) continue;
      const others = names.filter((x) => squash(x) !== me);
      events.push({ date, time: kind.time?.start ?? null, title: `${kind.name} 당번${others.length ? `(함께: ${others.join(', ')})` : ''}` });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  return { title, events, people: [...people], rows };
}
