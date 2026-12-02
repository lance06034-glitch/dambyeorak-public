import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { holidaysOf, schoolHolidays } from '../src/holidays.mjs';
import { schoolYearBook, parseSchoolYear, readLine, monthWeeks, schoolMonths } from '../src/school-year.mjs';

const require = createRequire(import.meta.url);
const { writeXlsx, readXlsx, writeZip, readZip, parseRef, ref } = require('../electron/xlsx.cjs');
const list = (map) => [...map].map(([k, v]) => `${k.slice(5)} ${v.join('·')}`);

test('2026년 공휴일: 음력(설날·부처님오신날·추석)과 대체공휴일(3/2, 5/25, 8/17, 10/5), 토요일 추석·현충일은 대체 없음', () => {
  assert.deepEqual(list(holidaysOf(2026)), [
    '01-01 신정', '02-16 설날', '02-17 설날', '02-18 설날', '03-01 삼일절', '03-02 대체공휴일', '05-05 어린이날',
    '05-24 부처님오신날', '05-25 대체공휴일', '06-03 지방선거', '06-06 현충일', '08-15 광복절', '08-17 대체공휴일',
    '09-24 추석', '09-25 추석', '09-26 추석', '10-03 개천절', '10-05 대체공휴일', '10-09 한글날', '12-25 성탄절',
  ]);
});

test('2028년: 우리 음력이라 설날은 1/27(중국보다 하루 늦음), 추석과 개천절이 겹치면 대체공휴일 하나', () => {
  const h = holidaysOf(2028);
  assert.deepEqual(['01-26', '01-27', '01-28'].map((d) => h.get(`2028-${d}`)?.[0]), ['설날', '설날', '설날']);
  assert.deepEqual(h.get('2028-10-03'), ['개천절', '추석']);
  assert.deepEqual(h.get('2028-10-05'), ['대체공휴일']);
  assert.equal(h.get('2028-10-06'), undefined);
});

test('학년도 공휴일은 3월 ~ 이듬해 2월', () => {
  const keys = [...schoolHolidays(2027).keys()];
  assert.equal(keys[0], '2027-03-01');
  assert.ok(keys.every((k) => k >= '2027-03-01' && k < '2028-03-01'));
  assert.ok(keys.includes('2028-01-01'));
});

test('달력의 주: 2027년 3월은 월요일 1일, 31일 수요일', () => {
  const weeks = monthWeeks(2027, 3);
  assert.deepEqual(weeks[0], [null, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(weeks.at(-1), [28, 29, 30, 31, null, null, null]);
  assert.deepEqual(schoolMonths(2027).map((m) => `${m.year}.${m.month}`).slice(-3), ['2027.12', '2028.1', '2028.2']);
});

test('zip과 엑셀 칸 주소', () => {
  const files = readZip(writeZip([{ name: 'a.txt', data: '가나다' }, { name: '폴더/b.xml', data: '<x/>' }]));
  assert.equal(files.get('a.txt').toString(), '가나다');
  assert.equal(files.get('폴더/b.xml').toString(), '<x/>');
  assert.deepEqual(parseRef('AB12'), { c: 27, r: 11 });
  assert.equal(ref(27, 11), 'AB12');
  assert.throws(() => readZip(Buffer.from('not a zip at all, definitely not')), /엑셀 파일/);
});

test('엑셀 쓰기·읽기: 줄바꿈·특수문자·숫자, 엑셀이 저장한 꼴(공유 문자열 + 서식 있는 글)도 읽는다', () => {
  const buf = writeXlsx({ styles: { a: { bold: true } }, sheets: [{ name: '시트 <1>', rows: [{ cells: [{ v: '첫 줄\n둘째 & "셋"', s: 'a' }, { v: 42 }] }] }] });
  const [sheet] = readXlsx(buf);
  assert.equal(sheet.name, '시트 <1>');
  assert.equal(sheet.cells.get('A1'), '첫 줄\n둘째 & "셋"');
  assert.equal(sheet.cells.get('B1'), '42');
  // 엑셀이 저장한 모양 흉내: 서식 있는 글(r/t 여럿), 읽는 법(rPh)은 빼고, _x000D_ 줄바꿈
  const files = readZip(buf);
  files.set('xl/sharedStrings.xml', Buffer.from('<sst><si><r><t>입학식</t></r><r><rPr/><t xml:space="preserve"> 시업식_x000D_\n</t></r><rPh><t>읽기</t></rPh></si></sst>'));
  files.set('xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>바로 쓴 글</t></is></c></row></sheetData></worksheet>'));
  const [again] = readXlsx(writeZip([...files].map(([name, data]) => ({ name, data }))));
  assert.equal(again.cells.get('A1'), '입학식 시업식\n'); // _x000D_ + 줄바꿈 = 줄바꿈 하나
  assert.equal(again.cells.get('C1'), '바로 쓴 글');
});

test('한 줄 읽기: 시간(14:00, 오후 3시 30분, 학교 일과의 2:30은 오후), 기간(~3.6, ~12일, 4.24.~4.28.), 머리표', () => {
  assert.deepEqual(readLine('14:00 학부모 총회(교무부)'), { title: '학부모 총회(교무부)', time: '14:00', until: null });
  assert.deepEqual(readLine('교직원 회의 (15:30~16:30)'), { title: '교직원 회의', time: '15:30', until: null });
  assert.deepEqual(readLine('- 2:30 동아리 발표'), { title: '동아리 발표', time: '14:30', until: null });
  assert.deepEqual(readLine('오후 3시 30분 운영위원회'), { title: '운영위원회', time: '15:30', until: null });
  assert.deepEqual(readLine('오전 9시 시험'), { title: '시험', time: '09:00', until: null });
  assert.deepEqual(readLine('3시간 연수'), { title: '3시간 연수', time: null, until: null });
  assert.deepEqual(readLine('수학여행(~3.6)'), { title: '수학여행', time: null, until: { month: 3, day: 6 } });
  assert.deepEqual(readLine('중간고사 4.24.~4.28.'), { title: '중간고사', time: null, until: { month: 4, day: 28 } });
  assert.deepEqual(readLine('체험학습 (~ 12일)'), { title: '체험학습', time: null, until: { month: null, day: 12 } });
  assert.equal(readLine('  · '), null);
});

// 만든 양식에 사람이 적은 것처럼 칸을 채운다.
function filled(year, edits) {
  const sheets = readXlsx(writeXlsx(schoolYearBook(year)));
  for (const [sheetName, at, value] of edits) sheets.find((s) => s.name === sheetName).cells.set(at, value);
  return sheets;
}

test('빈 양식은 일정 0건(공휴일 이름은 넣지 않음), 12달 모두 알아본다', () => {
  const r = parseSchoolYear(readXlsx(writeXlsx(schoolYearBook(2027))), { fileName: '2027학년도 학사일정.xlsx' });
  assert.equal(r.year, 2027);
  assert.equal(r.months.length, 12);
  assert.deepEqual(r.events, []);
});

test('양식에 적은 일정 읽기: 여러 줄·시간·기간(주말·공휴일 건너뜀)·날짜 칸에 적은 글·12월→1월', () => {
  // 2027년 3월: 4줄(B4…)이 첫 주 날짜, 5줄이 그 아래 일정 칸. C5 = 3/2(화)
  const sheets = filled(2027, [
    ['3월', 'C5', '입학식·시업식\n14:00 학부모 총회(교무부)'],
    ['3월', 'E5', '수학여행(~3.8)'], // 3/4(목) ~ 3/8(월): 토·일 건너뜀 → 4, 5, 8
    ['3월', 'F6', '12  개교기념일'], // 날짜 칸에 적은 글
    ['5월', 'F7', '체육대회'], // 5월 둘째 주 금요일 = 5/7
    ['12월', 'E11', '겨울방학(~1.5)'], // 12/23(목)부터 2주 → 첫날·끝날만
  ]);
  const r = parseSchoolYear(sheets);
  const got = r.events.map((e) => `${e.date}${e.time ? ` ${e.time}` : ''} ${e.title}`);
  assert.ok(got.includes('2027-03-02 입학식·시업식'));
  assert.ok(got.includes('2027-03-02 14:00 학부모 총회(교무부)'));
  assert.deepEqual(got.filter((g) => g.includes('수학여행')), ['2027-03-04 수학여행', '2027-03-05 수학여행', '2027-03-08 수학여행']);
  assert.ok(got.includes('2027-03-12 개교기념일'));
  assert.ok(got.includes('2027-05-07 체육대회'));
  assert.ok(got.includes('2027-12-23 겨울방학 (~1. 5.)'));
  assert.ok(got.includes('2028-01-05 겨울방학 끝'));
  assert.ok(!got.some((g) => g.includes('삼일절')));
});

test('줄을 끼워 넣거나 시트 이름만 있어도(제목을 지워도) 날짜 칸을 찾아 읽는다', () => {
  const sheets = readXlsx(writeXlsx(schoolYearBook(2027)));
  const march = sheets.find((s) => s.name === '3월');
  // 제목을 지우고 모든 칸을 한 줄 아래로 민다(사용자가 위에 줄을 넣은 경우)
  const moved = new Map();
  for (const [at, v] of march.cells) { const p = parseRef(at); if (p.r > 0) moved.set(ref(p.c, p.r + 1), v); }
  moved.set('C6', '진단평가');
  march.cells = moved;
  const r = parseSchoolYear(sheets, { fileName: '2027학년도 학사일정.xlsx' });
  assert.deepEqual(r.events, [{ date: '2027-03-02', time: null, title: '진단평가' }]);
});

test('연간 한 장(줄 = 1 ~ 31일, 열 = 3월 ~ 2월): 첫 시트, 공휴일 이름은 미리 들어가고, 없는 날(4/31)은 비움', () => {
  const book = schoolYearBook(2027);
  assert.equal(book.sheets[0].name, '연간');
  assert.equal(book.sheets.length, 13);
  const [year] = readXlsx(writeXlsx(book));
  assert.equal(year.cells.get('B3'), '3월');
  assert.equal(year.cells.get('X3'), '2월');
  assert.equal(year.cells.get('A4'), '1');
  assert.equal(year.cells.get('B4'), '월'); // 2027-03-01 월요일
  assert.equal(year.cells.get('C4'), '삼일절');
  assert.equal(year.cells.get('E34'), undefined); // 4월 31일 없음
  assert.equal(year.cells.get('X32'), '화'); // 2028-02-29(윤년)
});

test('연간 시트에 적은 일정 읽기: 공휴일 이름 줄은 빼고 덧붙인 줄은 넣고, 달별 시트에 수식으로 따라온 같은 글은 한 번만', () => {
  const sheets = readXlsx(writeXlsx(schoolYearBook(2027)));
  const year = sheets[0];
  year.cells.set('C5', '입학식\n14:00 학부모 총회'); // 3월 2일
  year.cells.set('C4', '삼일절\n3·1절 기념 행사'); // 3월 1일(공휴일)
  year.cells.set('Y32', '종업식'); // 2028년 2월 29일
  sheets.find((s) => s.name === '3월').cells.set('C5', '입학식\n14:00 학부모 총회'); // 엑셀이 셈한 수식 값
  const r = parseSchoolYear(sheets);
  assert.deepEqual(r.events.map((e) => `${e.date}${e.time ? ` ${e.time}` : ''} ${e.title}`), [
    '2027-03-01 3·1절 기념 행사', '2027-03-02 입학식', '2027-03-02 14:00 학부모 총회', '2028-02-29 종업식',
  ]);
  assert.equal(r.months.length, 12);
});
