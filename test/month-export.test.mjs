import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { monthData, monthBook, monthHtml } from '../src/month-export.mjs';

const require = createRequire(import.meta.url);
const { writeXlsx, readXlsx } = require('../electron/xlsx.cjs');

const events = [
  { id: 'a', date: '2026-12-02', time: '15:00', title: '학년 협의', repeat: { freq: 'weekly' }, skip: ['2026-12-16'] },
  { id: 'b', date: '2026-12-28', until: '2027-01-02', title: '겨울 연수' },
  { id: 'c', date: '2026-12-24', title: '방학식', todo: true },
];

test('이달 내보내기: 반복은 날마다(이 날만 지운 날 빼고), 여러 날은 (계속), 공휴일, 목록', () => {
  const d = monthData(events, 2026, 12);
  const day = (key) => d.weeks.flat().find((x) => x.key === key);
  assert.deepEqual(day('2026-12-09').lines, ['15:00 ↻학년 협의']);
  assert.deepEqual(day('2026-12-16').lines, []);
  assert.deepEqual(day('2026-12-28').lines, ['겨울 연수(~1/2)']);
  assert.deepEqual(day('2026-12-29').lines, ['(계속) 겨울 연수']);
  assert.deepEqual(day('2026-12-25').holiday, ['성탄절']);
  assert.deepEqual(day('2026-12-24').lines, ['☐방학식']);
  assert.deepEqual(d.list.map((e) => `${e.date} ${e.title} ${e.note}`), [
    '2026-12-02 학년 협의 매주 반복', '2026-12-09 학년 협의 매주 반복', '2026-12-23 학년 협의 매주 반복',
    '2026-12-24 방학식 할 일', '2026-12-28 겨울 연수 6일간(~1. 2.)', '2026-12-30 학년 협의 매주 반복',
  ]);
  const sheets = readXlsx(writeXlsx(monthBook(d)));
  assert.deepEqual(sheets.map((s) => s.name), ['12월 달력', '목록']);
  assert.match(monthHtml(d), /성탄절/);
  assert.ok(!monthHtml({ ...d, weeks: [[{ ...day('2026-12-02'), lines: ['<script>'] }]] }).includes('<script>'));
});
