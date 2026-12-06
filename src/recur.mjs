// 반복 일정과 여러 날 일정. 저장은 일정 하나로 하고, 보여 줄 때만 날짜별로 펼친다(달력·임박 일정·날짜 창·알림·내보내기).
//  event.until  : 끝나는 날 'YYYY-MM-DD'(여러 날 일정, 그날 포함). 없으면 하루 일정
//  event.repeat : { freq, until? } 반복(freq는 아래 FREQS), until은 반복이 끝나는 날(없으면 계속)
//  event.skip   : ['YYYY-MM-DD'] 반복 가운데 이 날만 지운 것
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const parse = (key) => key.split('-').map(Number);
const toDate = (key) => { const [y, m, d] = parse(key); return new Date(y, m - 1, d); };
const fromDate = (dt) => keyOf(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
export const addDays = (key, n) => { const dt = toDate(key); dt.setDate(dt.getDate() + n); return fromDate(dt); };
export const daysFrom = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
const isKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && fromDate(toDate(v)) === v;

export const FREQS = [
  ['daily', '매일'],
  ['weekdays', '평일마다(월~금)'],
  ['weekly', '매주'],
  ['biweekly', '2주마다'],
  ['monthly', '매월'],
  ['yearly', '매년'],
];
export const freqLabel = (freq) => FREQS.find(([f]) => f === freq)?.[1] ?? '';
const MAX_SPAN = 366; // 여러 날 일정은 1년까지
const MAX_STEPS = 4000; // 한 번 펼칠 때 넘지 않을 반복 수

// 저장하기 전에 다듬기(잘못된 값은 버린다). 반복 일정은 할 일로 두지 않는다(끝냄 표시가 모든 날에 걸리므로).
export function cleanSpan(date, until) {
  if (!isKey(until) || !isKey(date) || until <= date || daysFrom(date, until) > MAX_SPAN) return null;
  return until;
}
export function cleanRepeat(date, repeat) {
  if (!repeat || typeof repeat !== 'object' || !FREQS.some(([f]) => f === repeat.freq)) return null;
  const out = { freq: repeat.freq };
  if (isKey(repeat.until) && repeat.until >= date) out.until = repeat.until;
  return out;
}
export const cleanSkip = (date, skip) => (Array.isArray(skip) ? [...new Set(skip.filter((k) => isKey(k) && k >= date))].sort().slice(-1000) : []);

const spanOf = (e) => (e.until && e.until > e.date ? daysFrom(e.date, e.until) : 0);

// 반복의 시작 날짜들(from ~ to와 겹치는 것만, 여러 날 일정이면 끝나는 날이 from 뒤인 것까지)
export function starts(e, from, to) {
  const span = spanOf(e);
  if (!e.repeat) return e.date <= to && addDays(e.date, span) >= from ? [e.date] : [];
  const out = [];
  const skip = new Set(e.skip ?? []);
  const last = e.repeat.until && e.repeat.until < to ? e.repeat.until : to;
  const [y0, m0, d0] = parse(e.date);
  const first = from > e.date ? addDays(from, -span) : e.date;
  const push = (key) => { if (key >= e.date && key <= last && addDays(key, span) >= from && !skip.has(key)) out.push(key); };
  const { freq } = e.repeat;
  if (freq === 'daily' || freq === 'weekdays') {
    let key = first < e.date ? e.date : first;
    for (let i = 0; i < MAX_STEPS && key <= last; i++, key = addDays(key, 1)) {
      if (freq === 'weekdays') { const w = toDate(key).getDay(); if (w === 0 || w === 6) continue; }
      push(key);
    }
  } else if (freq === 'weekly' || freq === 'biweekly') {
    const step = freq === 'weekly' ? 7 : 14;
    const skipAhead = first > e.date ? Math.floor(daysFrom(e.date, first) / step) : 0;
    let key = addDays(e.date, skipAhead * step);
    for (let i = 0; i < MAX_STEPS && key <= last; i++, key = addDays(key, step)) push(key);
  } else if (freq === 'monthly') {
    const [fy, fm] = parse(first);
    let n = Math.max(0, (fy - y0) * 12 + (fm - m0) - 1);
    for (let i = 0; i < MAX_STEPS; i++, n++) {
      const dt = new Date(y0, m0 - 1 + n, 1);
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      if (keyOf(y, m, 1) > last) break;
      if (d0 <= new Date(y, m, 0).getDate()) push(keyOf(y, m, d0)); // 31일처럼 없는 달은 건너뜀
    }
  } else if (freq === 'yearly') {
    for (let y = Math.max(y0, parse(first)[0] - 1); y <= parse(last)[0]; y++) {
      if (d0 <= new Date(y, m0, 0).getDate()) push(keyOf(y, m0, d0)); // 2월 29일은 윤년에만
    }
  }
  return out;
}

// 일정들을 from ~ to에 보이는 모양으로 펼친다. 반복 일정은 날마다 하나씩(id는 그대로, series: true),
// 여러 날 일정은 시작 날짜 그대로 두고 until로 끝을 안다. 반환 순서는 시작 날짜·시간 순.
export function expandEvents(events, from, to) {
  const out = [];
  for (const e of events) {
    if (!e || !isKey(e.date)) continue;
    const span = spanOf(e);
    for (const key of starts(e, from, to)) {
      out.push(e.repeat ? { ...e, date: key, until: span ? addDays(key, span) : null, series: true, seriesDate: e.date } : e);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
}

// day가 이 일정(펼친 것)의 기간 안인지
export const covers = (e, day) => e.date === day || (Boolean(e.until) && e.date < day && e.until >= day);

// 화면에 붙이는 말: '매주 · ~12/31', '3일(~3. 6.)'
export function repeatNote(e) {
  if (!e.repeat) return '';
  const end = e.repeat.until ? ` · ${Number(e.repeat.until.slice(5, 7))}/${Number(e.repeat.until.slice(8))}까지` : '';
  return `${freqLabel(e.repeat.freq)} 반복${end}`;
}
export function spanNote(e) {
  if (!e.until || e.until <= e.date) return '';
  return `${daysFrom(e.date, e.until) + 1}일간(~${Number(e.until.slice(5, 7))}. ${Number(e.until.slice(8))}.)`;
}
