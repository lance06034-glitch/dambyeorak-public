// 우리나라 공휴일(학사일정 양식에 미리 표시). 음력 공휴일은 브라우저·노드에 들어 있는 한국 음력(dangi)으로 셈하고,
// 대체공휴일은 「관공서의 공휴일에 관한 규정」대로 붙인다.
//  - 설날·추석 연휴: 일요일이나 다른 공휴일과 겹치면 연휴 다음 첫 평일
//  - 삼일절·어린이날·부처님오신날·광복절·개천절·한글날·성탄절: 토·일요일이나 다른 공휴일과 겹치면 다음 첫 평일
//  - 신정·현충일·선거일: 대체공휴일 없음

const pad = (n) => String(n).padStart(2, '0');
export const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dateOf = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const keyFrom = (dt) => keyOf(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
const addDays = (key, n) => { const dt = dateOf(key); dt.setDate(dt.getDate() + n); return keyFrom(dt); };
const dow = (key) => dateOf(key).getDay();

const WEEKEND = 'weekend'; // 토·일·겹침 모두 대체
const SUNDAY = 'sunday'; // 일요일·겹침만 대체(설날·추석)
const FIXED = [
  [1, 1, '신정', null],
  [3, 1, '삼일절', WEEKEND],
  [5, 5, '어린이날', WEEKEND],
  [6, 6, '현충일', null],
  [8, 15, '광복절', WEEKEND],
  [10, 3, '개천절', WEEKEND],
  [10, 9, '한글날', WEEKEND],
  [12, 25, '성탄절', WEEKEND],
];
// 선거일도 법정 공휴일이지만 날짜가 법으로 미리 정해진 것만 넣는다(보궐·재선거는 빼고).
const ELECTIONS = { '2026-06-03': '지방선거', '2028-04-12': '국회의원 선거' };

let lunarFormat = null;
// 그 해 양력 from월~to월 안에서 음력 month월 day일(윤달 아님)인 날
function lunarDay(year, month, day, from, to) {
  lunarFormat ??= new Intl.DateTimeFormat('ko-KR-u-ca-dangi', { month: 'numeric', day: 'numeric' });
  const dt = new Date(year, from - 1, 1);
  while (dt.getMonth() + 1 <= to && dt.getFullYear() === year) {
    const parts = lunarFormat.formatToParts(dt);
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (m === String(month) && d === String(day)) return keyFrom(dt);
    dt.setDate(dt.getDate() + 1);
  }
  return null;
}

const cache = new Map();
// year년의 공휴일: Map('YYYY-MM-DD' → ['설날', …]) — 대체공휴일은 '대체공휴일'
export function holidaysOf(year) {
  if (cache.has(year)) return cache.get(year);
  const found = new Map(); // key → [{ name, rule, end }]
  const add = (key, name, rule, end = key) => {
    if (!key) return;
    if (!found.has(key)) found.set(key, []);
    found.get(key).push({ name, rule, end });
  };
  for (const [m, d, name, rule] of FIXED) add(keyOf(year, m, d), name, rule);
  const seollal = lunarDay(year, 1, 1, 1, 2);
  if (seollal) for (const n of [-1, 0, 1]) add(addDays(seollal, n), '설날', SUNDAY, addDays(seollal, 1));
  add(lunarDay(year, 4, 8, 4, 6), '부처님오신날', WEEKEND);
  const chuseok = lunarDay(year, 8, 15, 9, 10);
  if (chuseok) for (const n of [-1, 0, 1]) add(addDays(chuseok, n), '추석', SUNDAY, addDays(chuseok, 1));
  for (const [key, name] of Object.entries(ELECTIONS)) if (key.startsWith(`${year}-`)) add(key, name, null);

  const out = new Map([...found].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => [key, list.map((h) => h.name)]));
  const isOff = (key) => out.has(key) || dow(key) === 0 || dow(key) === 6;
  for (const [key, list] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
    const day = dow(key);
    const eligible = list.filter((h) => h.rule);
    let lost = 0;
    if (day === 0) lost = eligible.length;
    else if (day === 6) lost = eligible.filter((h) => h.rule === WEEKEND).length;
    if (day !== 0 && day !== 6 && list.length > 1 && eligible.length) lost = list.length - 1;
    if (day === 6 && list.length > 1 && eligible.length) lost = Math.max(lost, list.length - 1);
    let from = eligible.reduce((m, h) => (h.end > m ? h.end : m), key);
    for (let i = 0; i < lost; i++) {
      let next = addDays(from, 1);
      while (isOff(next)) next = addDays(next, 1);
      out.set(next, ['대체공휴일']);
      from = next;
    }
  }
  const sorted = new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
  cache.set(year, sorted);
  return sorted;
}

// 학년도(3월 ~ 이듬해 2월)의 공휴일
export function schoolHolidays(year) {
  const all = new Map();
  for (const [key, names] of holidaysOf(year)) if (key >= keyOf(year, 3, 1)) all.set(key, names);
  for (const [key, names] of holidaysOf(year + 1)) if (key < keyOf(year + 1, 3, 1)) all.set(key, names);
  return all;
}
