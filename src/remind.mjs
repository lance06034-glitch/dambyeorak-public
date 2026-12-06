// 일정 알림을 화면에 적는 말. 알리는 규칙은 electron/reminders.cjs에 있다.
import { daysBetween } from './dates.mjs';

export const LEADS = [[0, '시작할 때'], [10, '10분 전'], [30, '30분 전'], [60, '1시간 전'], [120, '2시간 전'], [1440, '하루 전']];

export const leadLabel = (lead) => LEADS.find(([value]) => value === lead)?.[1] ?? '알리지 않음';

// 설정대로 두면 언제 알리는지
export function defaultRemind(options, hasTime) {
  if (!options?.on) return '알림이 꺼져 있음';
  const parts = [];
  if (hasTime && options.lead !== null) parts.push(leadLabel(options.lead));
  if (options.eveOn) parts.push(`전날 ${options.eveAt}`);
  if (options.morningOn) parts.push(`당일 ${options.morningAt}`);
  return parts.join(', ') || '알리지 않음';
}

// 일정에 따로 정한 알림이 있으면 그 말
export function remindNote(event) {
  if (event.remind === 'off') return '알림 없음';
  return event.time && LEADS.some(([value]) => value === event.remind) ? `${leadLabel(event.remind)} 알림` : null;
}

const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function untilLabel(date, time, today, nowTime) {
  const left = daysBetween(today, date) * 1440 + minutes(time) - minutes(nowTime);
  if (left < 0) return `${-left}분 전에 시작`;
  if (left === 0) return '지금 시작';
  if (left < 60) return `${left}분 뒤`;
  if (left > 180 && date !== today) return '내일';
  return `${Math.floor(left / 60)}시간${left % 60 ? ` ${left % 60}분` : ''} 뒤`;
}

// 알렸지만 아직 확인하지 않은 일정. 그사이 지우거나 옮긴 일정은 뺀다.
// missed: 담벼락이 꺼져 있던 동안 알릴 때가 지나 버린 일정
export function openAlerts(alerts, events) {
  return (alerts ?? [])
    .map((a) => { const e = events.find((x) => x.id === a.id && x.date === a.date && x.time === a.time); return e && (a.missed ? { ...e, missed: true } : e); })
    .filter(Boolean)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

// 놓친 일정: '놓침 · 오늘 3시간 전' / '놓침 · 12월 5일'
export function missedLabel(date, time, today, nowTime) {
  if (date !== today) return `놓침 · ${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
  const ago = minutes(nowTime) - minutes(time);
  return `놓침 · ${ago >= 60 ? `${Math.floor(ago / 60)}시간 전` : `${Math.max(ago, 0)}분 전`}`;
}

// 마지막 백업을 적는 말
export function backupLabel(iso, now = new Date()) {
  const at = new Date(iso);
  const days = daysBetween(...[at, now].map((d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`));
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  if (days === 0) return `오늘 ${time}`;
  if (days === 1) return `어제 ${time}`;
  return `${at.getMonth() + 1}월 ${at.getDate()}일 ${time}${days > 1 ? ` (${days}일 전)` : ''}`;
}
