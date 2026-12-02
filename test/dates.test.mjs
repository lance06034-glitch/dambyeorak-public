import test from 'node:test';
import assert from 'node:assert/strict';
import { monthGrid, shiftMonth, daysBetween, upcoming, dayLabel } from '../src/dates.mjs';

test('2026년 11월은 일요일에 시작해 5주로 그려진다', () => {
  const grid = monthGrid({ year: 2026, month: 11 });
  assert.equal(grid.length, 35);
  assert.equal(grid[0].key, '2026-11-01');
  assert.equal(grid.at(-1).key, '2026-12-05');
  assert.equal(dayLabel('2026-11-24'), '11월 24일 화요일');
});

test('6주짜리 달과 4주짜리 달도 맞게 그려진다', () => {
  assert.equal(monthGrid({ year: 2026, month: 8 }).length, 42);
  assert.equal(monthGrid({ year: 2026, month: 2 }).length, 28);
});

test('연말과 연초를 넘겨 달을 바꾼다', () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.equal(daysBetween('2026-12-30', '2027-01-02'), 3);
});

test('임박 일정은 지난 것을 빼고 가까운 순서로 나온다', () => {
  const make = (date, time, title) => ({ date, time, title, createdAt: title });
  const list = upcoming(
    [
      make('2026-11-30', '10:00', '발표'),
      make('2026-11-24', '09:00', '지난 회의'),
      make('2026-11-24', '15:00', '팀 회의'),
      make('2026-11-24', null, '종일'),
      make('2026-11-23', null, '어제'),
      make('2027-03-01', null, '먼 일정'),
    ],
    '2026-11-24',
    '13:00',
  );
  assert.deepEqual(list.map((e) => [e.title, e.days]), [['종일', 0], ['팀 회의', 0], ['발표', 6]]);
});

test('할 일: 끝낸 것은 빼고, 기한이 지난 것은 남긴다', async () => {
  const { upcoming, ddayLabel } = await import('../src/dates.mjs');
  const e = (id, date, extra = {}) => ({ id, date, time: null, title: id, createdAt: '2026-01-01', ...extra });
  const list = upcoming([e('지난 일정', '2026-11-20'), e('지난 할 일', '2026-11-20', { todo: true, doneAt: null }), e('끝낸 할 일', '2026-11-28', { todo: true, doneAt: '2026-11-26T00:00:00Z' }), e('오늘 할 일', '2026-11-26', { todo: true, time: '09:00' }), e('오늘 일정', '2026-11-26', { time: '09:00' })], '2026-11-26', '10:00');
  assert.deepEqual(list.map((x) => `${x.title} ${ddayLabel(x.days)}`), ['지난 할 일 6일 지남', '오늘 할 일 오늘']);
});
