import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTimetable, emptyTimetable, nextPeriod, lessonsOn, classNow, classLine, lessonsToAlert, MAX_PERIODS, MAX_TEXT } from '../src/timetable.mjs';
import { holidaysOf } from '../src/holidays.mjs';

const tt = cleanTimetable({ cells: { '1-1': '2-3 국어', '1-2': '1-2 국어', '1-4': '동아리', '3-1': '2-1 국어' } });
// 2026-12-07은 월요일, 12-25(금)는 성탄절
const MON = '2026-12-07';

test('clean keeps good values and drops bad ones', () => {
  const t = cleanTimetable({
    periods: [{ start: '09:00', end: '09:45' }, { start: '25:00', end: 'x' }, { start: '10:00', end: '09:00' }],
    cells: { '1-1': '  2-3   국어 ', '6-1': '토요일', '1-9': '없는 교시', '2-2': '', 'x': 'y', '5-3': 'ㄱ'.repeat(80) },
    show: false, alert: true, alertBefore: 7,
  });
  assert.equal(t.periods.length, 3);
  assert.deepEqual(t.periods[0], { start: '09:00', end: '09:45' });
  assert.deepEqual(t.periods[1], { start: '09:50', end: '10:40' }); // 고장 난 시각은 기본값
  assert.deepEqual(t.periods[2], { start: '10:00', end: '10:50' }); // 끝이 시작보다 이르면 50분 뒤
  assert.deepEqual(Object.keys(t.cells).sort(), ['1-1', '5-3']);
  assert.equal(t.cells['1-1'], '2-3 국어');
  assert.equal(Array.from(t.cells['5-3']).length, MAX_TEXT);
  assert.equal(t.show, false);
  assert.equal(t.alert, true);
  assert.equal(t.alertBefore, 5);
  assert.deepEqual(cleanTimetable(null), emptyTimetable());
  assert.equal(cleanTimetable({ periods: Array(20).fill({ start: '08:00', end: '08:30' }) }).periods.length, MAX_PERIODS);
  assert.equal(cleanTimetable({ periods: [] }).periods.length, 7);
});

test('next period follows the last one with the same length', () => {
  assert.deepEqual(nextPeriod([{ start: '15:40', end: '16:30' }]), { start: '16:40', end: '17:30' });
  assert.deepEqual(nextPeriod([{ start: '23:00', end: '23:45' }]), { start: '23:13', end: '23:58' });
  // 8교시 이상은 7교시 뒤로 이어 붙임
  const eight = cleanTimetable({ periods: [...emptyTimetable().periods, { start: '?', end: '?' }] });
  assert.deepEqual(eight.periods[7], { start: '16:40', end: '17:30' });
});

test('lessons only on school days', () => {
  assert.equal(lessonsOn(tt, MON).length, 7);
  assert.equal(lessonsOn(tt, MON)[0].text, '2-3 국어');
  assert.deepEqual(lessonsOn(tt, '2026-12-06'), []); // 일요일
  assert.deepEqual(lessonsOn(tt, '2026-12-25', holidaysOf(2026)), []); // 성탄절
  assert.equal(lessonsOn(tt, '2026-12-25').length, 7); // 공휴일을 안 넘기면 보통 금요일
});

test('class now and next', () => {
  assert.equal(classLine(classNow(tt, MON, '08:00')), '1교시 08:50 2-3 국어');
  assert.equal(classLine(classNow(tt, MON, '09:00')), '1교시 2-3 국어 ~09:40 · 다음 2교시 09:50 1-2 국어');
  assert.equal(classLine(classNow(tt, MON, '09:45')), '2교시 09:50 1-2 국어'); // 쉬는 시간
  assert.equal(classLine(classNow(tt, MON, '11:00')), '3교시 빈 시간 · 다음 4교시 11:50 동아리');
  assert.equal(classLine(classNow(tt, MON, '12:00')), '4교시 동아리 ~12:40');
  assert.equal(classNow(tt, MON, '13:00'), null); // 오늘 수업 끝
  assert.equal(classNow(tt, '2026-12-08', '09:00'), null); // 화요일은 수업이 없다
  assert.equal(classNow(tt, '2026-12-12', '09:00'), null); // 토요일
});

test('alerts n minutes before a lesson, only when turned on', () => {
  assert.deepEqual(lessonsToAlert(tt, MON, '08:45'), []);
  const on = { ...tt, alert: true, alertBefore: 5 };
  const due = lessonsToAlert(on, MON, '08:45');
  assert.equal(due.length, 1);
  assert.equal(due[0].no, 1);
  assert.equal(due[0].key, `${MON}|1`);
  assert.deepEqual(lessonsToAlert(on, MON, '10:45'), []); // 3교시는 빈 시간
  assert.deepEqual(lessonsToAlert(on, '2026-12-25', '08:45', holidaysOf(2026)), []);
});
