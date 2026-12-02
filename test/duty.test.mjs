import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dutyFormBook, readDutyForm, assignDuties, rosterBook, readRoster, dateCell, periodLabel, canDo } from '../src/duty.mjs';

const require = createRequire(import.meta.url);
const { writeXlsx, readXlsx } = require('../electron/xlsx.cjs');

// 담벼락이 만든 양식을 읽어, 사람이 적은 것처럼 칸을 채운다.
function form(start, end, edits) {
  const sheets = readXlsx(writeXlsx(dutyFormBook({ start, end })));
  for (const [name, at, v] of edits) {
    const sheet = sheets.find((s) => s.name.includes(name));
    if (v === null) sheet.cells.delete(at); else sheet.cells.set(at, String(v));
  }
  return sheets;
}
const teachers = (names) => names.map((n, i) => ['명단', `A${5 + i}`, n]);
const dowOf = (key) => new Date(`${key}T00:00`).getDay();

test('기간 이름과 날짜 칸(문자·엑셀 날짜 숫자·해 없는 3/2)', () => {
  assert.equal(periodLabel('2027-03-01', '2027-03-31'), '2027년 3월');
  assert.equal(periodLabel('2027-03-02', '2027-07-16'), '2027. 3. 2. ~ 7. 16.');
  assert.equal(dateCell('2027. 3. 2.'), '2027-03-02');
  assert.equal(dateCell('46448'), '2027-03-02'); // 엑셀이 날짜로 바꿔 저장한 칸
  assert.equal(dateCell('3/2', { start: '2027-03-01', end: '2027-03-31' }), '2027-03-02');
  assert.equal(dateCell('1.5', { start: '2027-12-01', end: '2028-01-31' }), '2028-01-05');
  assert.equal(dateCell('메모'), null);
});

test('양식 읽기: 명단(담임·못 하는 요일·못 하는 날 범위·빼기)과 시간표, 당번 종류(시간·인원·요일·교시·담임 빼기), 근무 날짜(○ 지우면 쉼)', () => {
  const sheets = form('2027-03-01', '2027-03-31', [
    ...teachers(['교사A', '교사B', '교사C']),
    ['명단', 'C5', '○'], ['명단', 'D6', '수, 금'], ['명단', 'E7', '3.15~3.17, 3.30'], ['명단', 'F7', '○'],
    ['명단', 'K5', '과학'], // 교사A 월요일 5교시(G부터 월1 → K = 월5)
    ['종류', 'A6', '야자 감독'], ['종류', 'B6', '18:00~21:00'], ['종류', 'C6', '1'], ['종류', 'D6', '월,수'], ['종류', 'E6', '5~6'],
    ['날짜', 'C5', null], // 3/2 근무 지움(4줄이 머리줄, 5줄 = 3/1 공휴일 ×, … 실제로는 3/1이 첫 줄)
  ]);
  const f = readDutyForm(sheets);
  assert.equal(f.label, '2027년 3월');
  assert.deepEqual(f.kinds.map((k) => [k.name, k.time?.start, k.need, [...k.days].join(''), k.periods.join(','), k.noHomeroom]), [
    ['급식지도', '12:30', 2, '12345', '', false],
    ['등교지도', '07:50', 1, '12345', '', true],
    ['야자 감독', '18:00', 1, '13', '5,6', false],
  ]);
  const [a, b, c] = f.teachers;
  assert.equal(a.homeroom, true);
  assert.ok(a.classes.has('1-5'));
  assert.deepEqual([...b.offDays].sort(), [3, 5]);
  assert.deepEqual([...c.offDates].sort(), ['2027-03-15', '2027-03-16', '2027-03-17', '2027-03-30']);
  assert.equal(c.skip, true);
  assert.equal(f.days.find((d) => d.date === '2027-03-01').work, false); // 삼일절 ×
  assert.equal(f.days.filter((d) => d.work).length, 21); // 22 평일 - 삼일절 - 지운 하루
  assert.deepEqual(f.problems, []);
});

test('배정: 조건은 하나도 어기지 않고, 하루에 한 번, 횟수 차이는 1 이하, 같은 seed면 같은 결과', () => {
  const sheets = form('2027-03-01', '2027-04-30', [
    ...teachers(['교사A', '교사B', '교사C', '교사D', '교사E', '교사F', '교사G']),
    ['명단', 'C5', '○'], ['명단', 'C6', '○'], // 담임 둘
    ['명단', 'D7', '화목'], ['명단', 'E8', '4.1~4.10'],
    ['명단', 'R9', '국어'], ['명단', 'S9', '국어'], // 교사E 화요일 5·6교시(화1 = N열 → 화5 = R)
    ['종류', 'E4', '5'], // (4줄 = 급식지도) 급식지도는 5교시에 수업 있으면 빼기
  ]);
  const f = readDutyForm(sheets);
  const r = assignDuties(f, { seed: 42 });
  for (const s of r.slots) {
    for (const n of s.names) assert.ok(canDo(f.teachers.find((t) => t.name === n), f.kinds[s.k], s.date), `${n} ${s.date} ${s.kind}`);
  }
  const perDay = new Map();
  for (const s of r.slots) for (const n of s.names) { const k = `${s.date}|${n}`; assert.ok(!perDay.has(k), `하루 두 번 ${k}`); perDay.set(k, 1); }
  assert.equal(r.empty.length, 0);
  assert.ok(r.max - r.min <= 1, `${r.min}~${r.max}`);
  assert.ok(!r.slots.some((s) => s.kind === '급식지도' && dowOf(s.date) === 2 && s.names.includes('교사E')));
  assert.ok(!r.slots.some((s) => s.kind === '등교지도' && s.names.some((n) => n === '교사A' || n === '교사B')));
  assert.deepEqual(assignDuties(f, { seed: 42 }).slots.map((s) => s.names.join()), r.slots.map((s) => s.names.join()));
});

test('사람이 모자라면 빈 자리를 알려 주고, 할 수 있는 사람만 고르게', () => {
  const sheets = form('2027-03-02', '2027-03-05', [...teachers(['교사A', '교사B']), ['종류', 'C4', '3'], ['종류', 'A5', null]]); // 급식지도 3명, 등교지도 줄 지움
  const r = assignDuties(readDutyForm(sheets), { seed: 1 });
  assert.equal(r.empty.length, 4); // 4일 × 1자리 모자람
  assert.deepEqual(r.counts.map((c) => c.total), [4, 4]);
});

test('당번표 → 내 이름만: 시간·함께하는 사람, 이름 없으면 0건, 손으로 만든 표(3/2, 엑셀 날짜 숫자)도 읽음', () => {
  const sheets = form('2027-03-02', '2027-03-12', [...teachers(['교사A', '교사B', '교사C', '교사D']), ['종류', 'A5', null]]);
  const f = readDutyForm(sheets);
  const r = assignDuties(f, { seed: 3 });
  const roster = readXlsx(writeXlsx(rosterBook(f, r)));
  assert.deepEqual(roster.map((s) => s.name), ['당번표', '사람별 횟수']);
  const mine = readRoster(roster, { name: '교사 B' }); // 띄어 써도 같은 이름
  const expected = r.slots.filter((s) => s.names.includes('교사B'));
  assert.equal(mine.title, '2027. 3. 2. ~ 3. 12.');
  assert.equal(mine.events.length, expected.length);
  assert.equal(mine.events[0].time, '12:30');
  assert.match(mine.events[0].title, /^급식지도 당번\(함께: 교사[ACD]\)$/);
  assert.deepEqual(mine.people.sort(), ['교사A', '교사B', '교사C', '교사D']);
  assert.equal(readRoster(roster, { name: '없는사람' }).events.length, 0);

  const hand = [{ name: 'Sheet1', cells: new Map([
    ['A1', '2027년 5월 야간 당번'], ['A3', '날짜'], ['B3', '요일'], ['C3', '야간 자율학습 감독\n18:00~21:00'], ['D3', '비고'],
    ['A4', '5/3'], ['C4', '홍길동, 김철수'], ['A5', '46514'], ['C5', '김철수'], ['A6', '합계'],
  ]) }];
  const got = readRoster(hand, { name: '김철수' });
  assert.equal(got.title, '2027년 5월 야간 당번');
  assert.deepEqual(got.events, [
    { date: '2027-05-03', time: '18:00', title: '야간 자율학습 감독 당번(함께: 홍길동)' },
    { date: '2027-05-07', time: '18:00', title: '야간 자율학습 감독 당번' },
  ]);
});
