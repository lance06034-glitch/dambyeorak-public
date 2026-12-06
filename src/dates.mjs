// 날짜는 모두 'YYYY-MM-DD' 글자로 다루고, 이 PC의 시간대를 기준으로 한다.
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const pad = (n) => String(n).padStart(2, '0');

export function toKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function shiftMonth({ year, month }, by) {
  const d = new Date(year, month - 1 + by, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

// 그 달이 들어가는 주를 일요일부터 모두 돌려준다.
export function monthGrid({ year, month }) {
  const first = new Date(year, month - 1, 1);
  const days = new Date(year, month, 0).getDate();
  const weeks = Math.ceil((first.getDay() + days) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(year, month - 1, 1 - first.getDay() + i);
    return { key: toKey(d), day: d.getDate(), weekday: d.getDay(), inMonth: d.getMonth() === month - 1 };
  });
}

export function daysBetween(fromKeyValue, toKeyValue) {
  const utc = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(toKeyValue) - utc(fromKeyValue)) / 86400000);
}

export function dayLabel(key) {
  const d = fromKey(key);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`;
}

// 다른 해의 날짜와 섞여 나올 때 쓴다.
export function fullDayLabel(key) {
  return `${fromKey(key).getFullYear()}년 ${dayLabel(key)}`;
}

export function ddayLabel(days) {
  if (days < 0) return `${-days}일 지남`;
  if (days === 0) return '오늘';
  if (days === 1) return '내일';
  return `D-${days}`;
}

export function compareEvents(a, b) {
  return a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.createdAt.localeCompare(b.createdAt);
}

// 오늘부터 정해진 날수 안의 일정. 오늘 일정은 시간이 지나면 빠진다.
// events는 반복을 펼친 것(recur.mjs의 expandEvents). 여러 날 일정이 이미 시작해 오늘도 이어지면 '진행 중'(ongoing)으로 넣는다.
export function upcoming(events, todayKey, nowTime, withinDays = 30) {
  return events
    .map((e) => {
      const days = daysBetween(todayKey, e.date);
      const ongoing = days < 0 && Boolean(e.until) && e.until >= todayKey;
      return { ...e, days: ongoing ? 0 : days, ongoing };
    })
    .filter((e) => !e.doneAt && (e.ongoing || (e.days >= 0 && e.days <= withinDays && !(e.days === 0 && e.time && e.time < nowTime && !e.todo && !e.until)) || (e.todo && e.days < 0 && e.days >= -60)))
    .sort(compareEvents);
}
