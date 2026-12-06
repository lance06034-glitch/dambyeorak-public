const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createReminders, cleanOptions, cleanRemind, DEFAULTS } = require('../electron/reminders.cjs');

const at = (text) => new Date(text.replace(' ', 'T'));
const timed = { ...DEFAULTS, eveOn: false, morningOn: false };
const event = (extra) => ({ id: 'a', date: '2026-11-26', time: '14:00', title: '학부모 총회', remind: null, createdAt: at('2026-11-01 09:00').toISOString(), ...extra });

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'reminders.json');
  return { file, r: createReminders(file) };
}

test('정한 시간 전에 한 번만 알리고, 다시 켜도 되풀이하지 않는다', (t) => {
  const { file, r } = setup(t);
  const events = [event()];
  assert.equal(r.check(events, timed, at('2026-11-26 13:29:50')), null);
  const m = r.check(events, timed, at('2026-11-26 13:30:10'));
  assert.deepEqual(m, { title: '일정 알림 · 30분 뒤', body: '14:00 학부모 총회', target: { date: '2026-11-26', id: 'a' } });
  assert.equal(r.check(events, timed, at('2026-11-26 13:30:30')), null);
  assert.equal(createReminders(file).check(events, timed, at('2026-11-26 13:40')), null);
});

test('PC를 늦게 켜도 시작하고 10분까지는 알린다', (t) => {
  assert.equal(setup(t).r.check([event()], timed, at('2026-11-26 13:48:10')).title, '일정 알림 · 12분 뒤');
  assert.equal(setup(t).r.check([event()], timed, at('2026-11-26 14:00:10')).title, '일정 알림 · 지금 시작');
  assert.equal(setup(t).r.check([event()], timed, at('2026-11-26 14:07')).title, '일정 알림 · 7분 전에 시작');
  assert.equal(setup(t).r.check([event()], timed, at('2026-11-26 14:10')), null);
});

test('일정마다 고른 시간과 알리지 않음을 따른다', (t) => {
  const { r } = setup(t);
  const events = [event({ id: 'a', remind: 10 }), event({ id: 'b', title: '조용한 일정', remind: 'off' }), event({ id: 'c', title: '하루 전', remind: 1440, date: '2026-11-27' })];
  const eve = r.check(events, timed, at('2026-11-26 14:00:00'));
  assert.equal(eve.body, '지금 시작 · 14:00 학부모 총회\n내일 · 14:00 하루 전');
  assert.equal(setup(t).r.check(events, timed, at('2026-11-26 13:49')), null);
  assert.equal(setup(t).r.check(events, timed, at('2026-11-26 13:50')).title, '일정 알림 · 10분 뒤');
});

test('기본을 알리지 않음으로 해도 따로 고른 일정은 알린다', (t) => {
  const { r } = setup(t);
  const off = { ...timed, lead: null };
  assert.equal(r.check([event(), event({ id: 'b', title: '이것만', remind: 30 })], off, at('2026-11-26 13:31')).body, '14:00 이것만');
});

test('알릴 때가 지난 뒤에 적은 일정은 시작할 때 알린다', (t) => {
  const { r } = setup(t);
  const events = [event({ createdAt: at('2026-11-26 13:45').toISOString() })];
  assert.equal(r.check(events, timed, at('2026-11-26 13:46')), null);
  assert.equal(r.check(events, timed, at('2026-11-26 14:00')).title, '일정 알림 · 지금 시작');
});

test('제목만 고치면 다시 알리지 않고, 시간을 옮기면 새 시간에 알린다', (t) => {
  const { r } = setup(t);
  r.check([event()], timed, at('2026-11-26 13:30'));
  const edited = event({ title: '바뀐 제목', updatedAt: at('2026-11-26 13:35').toISOString() });
  assert.equal(r.check([edited], timed, at('2026-11-26 14:00')), null);
  const moved = event({ time: '16:00', updatedAt: at('2026-11-26 13:36').toISOString() });
  assert.equal(r.check([moved], timed, at('2026-11-26 15:29')), null);
  assert.equal(r.check([moved], timed, at('2026-11-26 15:30')).title, '일정 알림 · 30분 뒤');
});

test('알린 뒤에 더 가까운 시간으로 바꾸면 그때 한 번 더 알린다', (t) => {
  const { r } = setup(t);
  r.check([event()], timed, at('2026-11-26 13:30'));
  const again = event({ remind: 10, updatedAt: at('2026-11-26 13:32').toISOString() });
  assert.equal(r.check([again], timed, at('2026-11-26 13:49')), null);
  assert.equal(r.check([again], timed, at('2026-11-26 13:50')).title, '일정 알림 · 10분 뒤');
  const earlier = event({ remind: 60, updatedAt: at('2026-11-26 13:51').toISOString() });
  assert.equal(r.check([earlier], timed, at('2026-11-26 13:52')), null);
  assert.equal(r.check([earlier], timed, at('2026-11-26 14:00')), null);
});

test('전날에 내일 일정을, 아침에 오늘 남은 일정을 모아 알린다', (t) => {
  const { r } = setup(t);
  const digest = { ...DEFAULTS, lead: null };
  const events = [event(), event({ id: 'b', time: null, title: '원서 마감' }), event({ id: 'c', date: '2026-11-25', time: '08:00', title: '지난 회의' }), event({ id: 'd', remind: 'off', title: '빼기' })];
  assert.equal(r.check(events, digest, at('2026-11-25 08:31')), null);
  assert.equal(r.check(events, digest, at('2026-11-25 15:59')), null);
  assert.deepEqual(r.check(events, digest, at('2026-11-25 16:00')), { title: '내일 일정 2개', body: '원서 마감\n14:00 학부모 총회', target: { date: '2026-11-26', id: null } });
  assert.equal(r.check(events, digest, at('2026-11-25 18:00')), null);
  assert.equal(r.check(events, digest, at('2026-11-26 08:30')).title, '오늘 일정 2개');
  assert.equal(r.check(events, digest, at('2026-11-26 08:31')), null);
});

test('늦게 켜서 아침 알림과 전날 알림이 겹치면 한 번에 보여 준다', (t) => {
  const { r } = setup(t);
  const m = r.check([event({ id: 'a', date: '2026-11-25', time: null, title: '오늘 것' }), event()], { ...DEFAULTS, lead: null }, at('2026-11-25 17:00'));
  assert.equal(m.title, '담벼락 일정 알림');
  assert.equal(m.body, '오늘 · 오늘 것\n내일 · 14:00 학부모 총회');
});

test('곧 시작할 일정은 모아 알리기에 되풀이하지 않는다', (t) => {
  const { r } = setup(t);
  const m = r.check([event({ date: '2026-11-25' }), event({ id: 'b', title: '내일 것' })], DEFAULTS, at('2026-11-25 16:00'));
  assert.equal(m.body, '14:00 내일 것');
  const both = setup(t).r.check([event({ date: '2026-11-25' }), event({ id: 'b', date: '2026-11-25', time: null, title: '오늘 것' })], DEFAULTS, at('2026-11-25 13:30'));
  assert.equal(both.body, '30분 뒤 · 14:00 학부모 총회\n오늘 · 오늘 것');
});

test('모아 알리는 시각이 지난 뒤에 켜면 다음 날부터, 늦은 시각으로 바꾸면 그때 알린다', (t) => {
  const { r } = setup(t);
  const on = { ...DEFAULTS, lead: null, morningOn: false, changedAt: at('2026-11-25 17:00').getTime() };
  assert.equal(r.check([event()], on, at('2026-11-25 17:01')), null);
  const later = { ...on, eveAt: '18:00', changedAt: at('2026-11-25 17:05').getTime() };
  assert.equal(r.check([event()], later, at('2026-11-25 17:59')), null);
  assert.equal(r.check([event()], later, at('2026-11-25 18:00')).title, '내일 일정 1개');
});

test('알린 일정은 확인을 누르거나 시작하고 한 시간이 지날 때까지 남는다', (t) => {
  const { file, r } = setup(t);
  r.check([event(), event({ id: 'b', title: '또 하나' })], timed, at('2026-11-26 13:30'));
  assert.deepEqual(r.open(at('2026-11-26 13:40').getTime()).map((o) => o.id), ['a', 'b']);
  r.dismiss('a');
  const again = createReminders(file);
  assert.deepEqual(again.open(at('2026-11-26 14:59').getTime()).map((o) => o.id), ['b']);
  assert.deepEqual(again.open(at('2026-11-26 15:00').getTime()), []);
});

test('꺼 두면 알리지 않고, 많으면 네 줄까지만 보인다', (t) => {
  const many = Array.from({ length: 6 }, (_, i) => event({ id: `e${i}`, title: '가'.repeat(90) }));
  assert.equal(setup(t).r.check(many, { ...timed, on: false }, at('2026-11-26 13:30')), null);
  const m = setup(t).r.check(many, timed, at('2026-11-26 13:30'));
  assert.equal(m.body.split('\n').length, 5);
  assert.match(m.body, /그 밖에 2개$/);
  assert.ok(m.body.length <= 255);
  assert.equal(m.target.id, null);
});

test('깨진 설정과 일정은 기본값으로 다룬다', (t) => {
  assert.deepEqual(cleanOptions({ lead: 7, eveAt: '25:00', on: 'yes' }), DEFAULTS);
  assert.equal(cleanOptions({ lead: null }).lead, null);
  assert.equal(cleanRemind(45), null);
  assert.equal(cleanRemind('off'), 'off');
  assert.equal(cleanRemind(0), 0);
  const { r } = setup(t);
  assert.equal(r.check([event({ time: '이상한 시간' }), event({ id: 'x', remind: 'nonsense', createdAt: undefined })], timed, at('2026-11-26 13:30')).title, '일정 알림 · 30분 뒤');
});

test('윈도우 시각이 자정을 넘겨도 어제 것과 섞이지 않는다', (t) => {
  const { r } = setup(t);
  const e = event({ date: '2026-11-27', time: '00:10' });
  assert.equal(r.check([e], timed, at('2026-11-26 23:39')), null);
  assert.equal(r.check([e], timed, at('2026-11-26 23:40')).title, '일정 알림 · 30분 뒤');
});

test('놓친 알림: 꺼져 있던 동안 알릴 때가 지난 일정은 켰을 때 한 번 모아 알리고 알림 줄에 남긴다', (t) => {
  const { file, r } = setup(t);
  const events = [event(), event({ id: 'b', time: '10:00', title: '교직원 회의' }), event({ id: 'c', time: '16:00', title: '아직 안 지남' })];
  assert.equal(r.check(events, timed, at('2026-11-26 08:00')), null); // 아침에 켜 두었다가
  const m = r.check(events, timed, at('2026-11-26 15:00')); // 꺼져 있다 오후에 켬
  assert.equal(m.title, '꺼져 있던 동안 지난 일정 2개');
  assert.equal(m.body, '10:00 교직원 회의\n14:00 학부모 총회');
  assert.deepEqual(r.open(at('2026-11-26 15:00').getTime()).map((o) => [o.id, o.missed]), [['b', true], ['a', true]]);
  assert.equal(r.check(events, timed, at('2026-11-26 15:00:20')), null); // 되풀이하지 않음
  assert.equal(createReminders(file).check(events, timed, at('2026-11-26 15:01')), null); // 다시 켜도
  assert.deepEqual(createReminders(file).open(at('2026-11-26 23:00').getTime()).map((o) => o.id), ['a']); // 12시간까지 남김
});

test('놓친 알림이 아닌 것: 처음 켤 때, 켜져 있어 이미 알린 것, 알릴 때가 지난 뒤에 적은 것, 이틀보다 오래된 것', (t) => {
  assert.equal(setup(t).r.check([event()], timed, at('2026-11-26 15:00')), null); // 처음 켬(언제부터 꺼져 있었는지 모름)
  const running = setup(t).r;
  running.check([event()], timed, at('2026-11-26 13:00'));
  assert.equal(running.check([event()], timed, at('2026-11-26 13:30')).title, '일정 알림 · 30분 뒤');
  assert.equal(running.check([event()], timed, at('2026-11-26 15:00')), null);
  const late = setup(t).r;
  late.check([], timed, at('2026-11-26 08:00'));
  assert.equal(late.check([event({ createdAt: at('2026-11-26 14:30').toISOString() })], timed, at('2026-11-26 15:00')), null);
  const long = setup(t).r;
  long.check([], timed, at('2026-11-20 08:00'));
  const m = long.check([event({ date: '2026-11-21' }), event({ id: 'b', date: '2026-11-25', title: '어제' })], timed, at('2026-11-26 09:00'));
  assert.equal(m.body, '14:00 어제');
  assert.match(m.title, /지난 일정 1개/);
});

test('마지막으로 살핀 때는 5분에 한 번만 파일에 적는다', (t) => {
  const { file, r } = setup(t);
  r.check([], timed, at('2026-11-26 09:00'));
  const first = JSON.parse(fs.readFileSync(file, 'utf8')).seen;
  r.check([], timed, at('2026-11-26 09:00:20'));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).seen, first);
  r.check([], timed, at('2026-11-26 09:06'));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).seen, at('2026-11-26 09:06').getTime());
});

test('알림 미루기: 알림 줄에서 빠졌다가 10분 뒤 다시 알리고, 그사이 지운 일정은 버린다', (t) => {
  const { file, r } = setup(t);
  const events = [event()];
  r.check(events, timed, at('2026-11-26 13:30'));
  r.snooze('a', '2026-11-26', '14:00', 10, at('2026-11-26 13:31').getTime());
  assert.deepEqual(r.open(at('2026-11-26 13:31').getTime()), []);
  assert.equal(r.check(events, timed, at('2026-11-26 13:40')), null);
  const m = createReminders(file).check(events, timed, at('2026-11-26 13:41')); // 껐다 켜도 기억
  assert.deepEqual([m.title, m.body], ['다시 알림', '14:00 학부모 총회']);
  const again = createReminders(file);
  assert.deepEqual(again.open(at('2026-11-26 14:30').getTime()).map((o) => [o.id, o.again]), [['a', true]]);
  assert.deepEqual(again.open(at('2026-11-26 14:42').getTime()), []); // 다시 알린 뒤 1시간까지
  again.snooze('a', '2026-11-26', '14:00', 10, at('2026-11-26 13:45').getTime());
  assert.equal(again.check([], timed, at('2026-11-26 14:00')), null); // 지운 일정
});
