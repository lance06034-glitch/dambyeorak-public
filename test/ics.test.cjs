const test = require('node:test');
const assert = require('node:assert/strict');
const { buildIcs, parseIcs, fold } = require('../electron/ics.cjs');

const now = new Date(Date.UTC(2026, 10, 29, 1, 2, 3));

test('담벼락 일정을 .ics로 만든다: 시간 있는 일정, 하루 종일, 할 일, 알림', () => {
  const text = buildIcs([
    { id: 'a1', date: '2026-12-03', time: '15:30', title: '교과협의회, 2층', remind: 30 },
    { id: 'b2', date: '2026-12-10', time: null, title: '체험학습' },
    { id: 'c3', date: '2026-12-01', time: null, title: '성적 입력', todo: true, doneAt: '2026-11-30T00:00:00Z' },
  ], { now });
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(text, /UID:a1@dambyeorak\r\nDTSTAMP:20261129T010203Z\r\nDTSTART;TZID=Asia\/Seoul:20261203T153000\r\nDTEND;TZID=Asia\/Seoul:20261203T163000\r\nSUMMARY:교과협의회\\, 2층/);
  assert.match(text, /TRIGGER:-PT30M/);
  assert.match(text, /DTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211/);
  assert.match(text, /SUMMARY:\[끝냄\] 성적 입력/);
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  // 만든 파일을 다시 읽으면 같은 일정
  const back = parseIcs(text);
  assert.deepEqual(back.map((e) => [e.date, e.time, e.endTime, e.title]), [
    ['2026-12-01', null, null, '[끝냄] 성적 입력'], ['2026-12-03', '15:30', '16:30', '교과협의회, 2층'], ['2026-12-10', null, null, '체험학습'],
  ]);
});

test('긴 줄은 75바이트로 접고 한글을 쪼개지 않는다', () => {
  const line = `SUMMARY:${'가'.repeat(60)}`;
  const folded = fold(line);
  for (const part of folded.split('\r\n')) assert.ok(Buffer.byteLength(part, 'utf8') <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), line);
});

const ics = (events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');

test('구글 캘린더 반복 일정을 펼친다: 매주 요일, 빠진 날, 바뀐 날', () => {
  const text = ics([
    ['UID:w1', 'DTSTART;TZID=Asia/Seoul:20261102T080000', 'DTEND;TZID=Asia/Seoul:20261102T083000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261118T235959Z', 'EXDATE;TZID=Asia/Seoul:20261111T080000', 'SUMMARY:아침 협의'],
    ['UID:w1', 'RECURRENCE-ID;TZID=Asia/Seoul:20261116T080000', 'DTSTART;TZID=Asia/Seoul:20261116T090000', 'DTEND;TZID=Asia/Seoul:20261116T093000', 'SUMMARY:아침 협의(시간 바뀜)'],
  ]);
  assert.deepEqual(parseIcs(text).map((e) => `${e.date} ${e.time} ${e.title}`), [
    '2026-11-02 08:00 아침 협의', '2026-11-04 08:00 아침 협의', '2026-11-09 08:00 아침 협의',
    '2026-11-16 09:00 아침 협의(시간 바뀜)', '2026-11-18 08:00 아침 협의',
  ]);
});

test('매달 몇째 요일, 매달 날짜, 횟수 제한, 매년', () => {
  const text = ics([
    ['UID:m1', 'DTSTART;VALUE=DATE:20260901', 'RRULE:FREQ=MONTHLY;BYDAY=1WE;COUNT=3', 'SUMMARY:직원회의'],
    ['UID:m2', 'DTSTART;VALUE=DATE:20260131', 'RRULE:FREQ=MONTHLY;COUNT=3', 'SUMMARY:말일'],
    ['UID:y1', 'DTSTART;VALUE=DATE:20250301', 'RRULE:FREQ=YEARLY', 'SUMMARY:개학'],
  ]);
  const got = parseIcs(text, { from: new Date(2026, 0, 1), to: new Date(2027, 3, 1) });
  assert.deepEqual(got.filter((e) => e.uid === 'm1').map((e) => e.date), ['2026-09-02', '2026-10-07', '2026-11-04']);
  assert.deepEqual(got.filter((e) => e.uid === 'm2').map((e) => e.date), ['2026-01-31', '2026-03-31', '2026-05-31']); // 31일이 없는 달은 건너뛰고 횟수에도 세지 않는다(표준대로)
  assert.deepEqual(got.filter((e) => e.uid === 'y1').map((e) => e.date), ['2026-03-01', '2027-03-01']);
});

test('여러 날 하루 종일 일정, UTC 시각, 취소된 일정, 글자 되돌리기', () => {
  const text = ics([
    ['UID:v1', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261227', 'SUMMARY:겨울 방학식\\, 준비'],
    ['UID:u1', 'DTSTART:20261203T063000Z', 'DTEND:20261203T073000Z', 'SUMMARY:연수', 'LOCATION:시청각실'],
    ['UID:c1', 'DTSTART;VALUE=DATE:20261205', 'STATUS:CANCELLED', 'SUMMARY:취소됨'],
  ]);
  const got = parseIcs(text);
  assert.deepEqual(got.filter((e) => e.uid === 'v1').map((e) => e.date), ['2026-12-24', '2026-12-25', '2026-12-26']);
  assert.equal(got[0].title, '연수'); // 12-03이 먼저
  assert.deepEqual([got[0].time, got[0].endTime, got[0].location], ['15:30', '16:30', '시청각실']); // 한국 시각
  assert.equal(got.find((e) => e.uid === 'v1').title, '겨울 방학식, 준비');
  assert.equal(got.some((e) => e.uid === 'c1'), false);
});

test('캘린더가 아닌 글은 알려 준다', () => {
  assert.throws(() => parseIcs('<html>login</html>'), /캘린더 주소가 아닌/);
});
