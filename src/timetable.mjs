// 내 시간표: 월~금 × 교시 칸, 교시마다 시작·끝 시각. 저장 폴더의 _앱데이터\시간표.json에 둔다.
// 화면(시간표 창·위쪽 '지금 수업')과 main(수업 전 알림·저장할 때 검사)이 함께 쓴다.

export const DAYS = ['월', '화', '수', '목', '금'];
export const MAX_PERIODS = 10;
export const MAX_TEXT = 40;
export const ALERT_BEFORE = [1, 3, 5, 10];

// 처음 시각(고등학교 50분 수업, 쉬는 시간 10분, 4교시 뒤 점심 1시간). 학교마다 다르니 창에서 고친다.
export const DEFAULT_PERIODS = [
  ['08:50', '09:40'], ['09:50', '10:40'], ['10:50', '11:40'], ['11:50', '12:40'],
  ['13:40', '14:30'], ['14:40', '15:30'], ['15:40', '16:30'],
].map(([start, end]) => ({ start, end }));

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export const cellKey = (day, period) => `${day}-${period}`; // day 1(월)~5(금), period 1~
export const emptyTimetable = () => ({ periods: DEFAULT_PERIODS.map((p) => ({ ...p })), cells: {}, show: true, alert: false, alertBefore: 5 });

// 저장하기 전에, 그리고 파일에서 읽은 뒤에 모양을 바로잡는다(모르는 값은 버림).
export function cleanTimetable(input) {
  const base = emptyTimetable();
  if (!input || typeof input !== 'object') return base;
  const raw = Array.isArray(input.periods) && input.periods.length ? input.periods.slice(0, MAX_PERIODS) : base.periods;
  const periods = [];
  for (const [i, p] of raw.entries()) {
    const fallback = DEFAULT_PERIODS[i] ?? nextPeriod(periods);
    const start = TIME_RE.test(String(p?.start)) ? p.start : fallback.start;
    const end = TIME_RE.test(String(p?.end)) && mins(p.end) > mins(start) ? p.end : hhmm(Math.min(mins(start) + 50, 23 * 60 + 59));
    periods.push({ start, end });
  }
  const cells = {};
  if (input.cells && typeof input.cells === 'object') {
    for (const [key, value] of Object.entries(input.cells)) {
      const m = /^([1-5])-(\d{1,2})$/.exec(key);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > periods.length) continue;
      const text = Array.from(String(value ?? '').replace(/\s+/g, ' ').trim()).slice(0, MAX_TEXT).join('');
      if (text) cells[key] = text;
    }
  }
  return {
    periods,
    cells,
    show: input.show !== false,
    alert: input.alert === true,
    alertBefore: ALERT_BEFORE.includes(Number(input.alertBefore)) ? Number(input.alertBefore) : 5,
  };
}

// 마지막 교시 뒤에 한 교시 더(쉬는 시간 10분, 길이는 마지막 교시와 같게)
export function nextPeriod(periods) {
  const last = periods.at(-1);
  if (!last) return { ...DEFAULT_PERIODS[0] };
  const len = Math.max(mins(last.end) - mins(last.start), 10);
  const start = Math.min(mins(last.end) + 10, 23 * 60 + 58 - len);
  return { start: hhmm(start), end: hhmm(start + len) };
}

const weekdayOf = (dayKey) => new Date(Number(dayKey.slice(0, 4)), Number(dayKey.slice(5, 7)) - 1, Number(dayKey.slice(8, 10))).getDay();

// 그날의 수업 목록(주말·공휴일은 빈 목록). holidays: Map 또는 Set(날짜 키)
export function lessonsOn(tt, dayKey, holidays = null) {
  const wd = weekdayOf(dayKey);
  if (wd < 1 || wd > 5 || holidays?.has?.(dayKey)) return [];
  return tt.periods.map((p, i) => ({ no: i + 1, start: p.start, end: p.end, text: tt.cells[cellKey(wd, i + 1)] ?? '' }));
}

// 지금 수업과 다음 수업. 오늘 수업이 하나도 없거나 마지막 수업이 끝났으면 null
export function classNow(tt, dayKey, time, holidays = null) {
  const lessons = lessonsOn(tt, dayKey, holidays);
  if (!lessons.some((l) => l.text)) return null;
  const t = mins(time);
  const current = lessons.find((l) => mins(l.start) <= t && t < mins(l.end)) ?? null;
  const next = lessons.find((l) => l.text && mins(l.start) > t) ?? null;
  if (!next && !current?.text) return null;
  return { current, next };
}

// 지금 알릴 수업(시작 n분 전이 바로 지금인 것). 같은 수업을 두 번 알리지 않는 것은 부르는 쪽이 key로 막는다.
export function lessonsToAlert(tt, dayKey, time, holidays = null) {
  if (!tt.alert) return [];
  const t = mins(time);
  return lessonsOn(tt, dayKey, holidays)
    .filter((l) => l.text && mins(l.start) - tt.alertBefore === t)
    .map((l) => ({ ...l, key: `${dayKey}|${l.no}` }));
}

// 위쪽 한 줄: '3교시 2-3 국어 ~11:40 · 다음 4교시 1-2'
export function classLine(now) {
  if (!now) return '';
  const { current, next } = now;
  const parts = [];
  if (current) parts.push(current.text ? `${current.no}교시 ${current.text} ~${current.end}` : `${current.no}교시 빈 시간`);
  if (next) parts.push(`${current ? '다음 ' : ''}${next.no}교시 ${next.start} ${next.text}`);
  return parts.join(' · ');
}
