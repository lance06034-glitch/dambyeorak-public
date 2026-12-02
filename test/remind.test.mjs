import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LEADS, backupLabel, defaultRemind, openAlerts, remindNote, untilLabel } from '../src/remind.mjs';

const engine = createRequire(import.meta.url)('../electron/reminders.cjs');

test('화면에서 고르는 시간과 실제로 알리는 시간이 같다', () => {
  assert.deepEqual(LEADS.map(([value]) => value), engine.LEADS);
});

test('설정대로 두면 언제 알리는지 적어 준다', () => {
  assert.equal(defaultRemind(engine.DEFAULTS, true), '30분 전, 전날 16:00, 당일 08:30');
  assert.equal(defaultRemind(engine.DEFAULTS, false), '전날 16:00, 당일 08:30');
  assert.equal(defaultRemind({ ...engine.DEFAULTS, lead: null, eveOn: false, morningOn: false }, true), '알리지 않음');
  assert.equal(defaultRemind({ ...engine.DEFAULTS, on: false }, true), '알림이 꺼져 있음');
  assert.equal(defaultRemind(undefined, true), '알림이 꺼져 있음');
});

test('일정에 따로 정한 알림만 적는다', () => {
  assert.equal(remindNote({ time: '10:00', remind: 60 }), '1시간 전 알림');
  assert.equal(remindNote({ time: null, remind: 60 }), null);
  assert.equal(remindNote({ time: null, remind: 'off' }), '알림 없음');
  assert.equal(remindNote({ time: '10:00' }), null);
});

test('남은 시간을 적는다', () => {
  assert.equal(untilLabel('2026-11-26', '14:00', '2026-11-26', '13:30'), '30분 뒤');
  assert.equal(untilLabel('2026-11-26', '14:00', '2026-11-26', '14:00'), '지금 시작');
  assert.equal(untilLabel('2026-11-26', '14:00', '2026-11-26', '14:05'), '5분 전에 시작');
  assert.equal(untilLabel('2026-11-26', '14:00', '2026-11-26', '12:30'), '1시간 30분 뒤');
  assert.equal(untilLabel('2026-11-27', '00:10', '2026-11-26', '23:40'), '30분 뒤');
  assert.equal(untilLabel('2026-11-27', '14:00', '2026-11-26', '14:00'), '내일');
});

test('지우거나 옮긴 일정의 알림은 보이지 않는다', () => {
  const events = [{ id: 'a', date: '2026-11-26', time: '14:00' }, { id: 'b', date: '2026-11-26', time: '15:00' }];
  const alerts = [{ id: 'b', date: '2026-11-26', time: '09:00' }, { id: 'a', date: '2026-11-26', time: '14:00' }, { id: 'c', date: '2026-11-26', time: '14:00' }];
  assert.deepEqual(openAlerts(alerts, events).map((e) => e.id), ['a']);
  assert.deepEqual(openAlerts(undefined, events), []);
});

test('마지막 백업이 언제인지 적는다', () => {
  const now = new Date(2026, 10, 25, 20, 0);
  assert.equal(backupLabel(new Date(2026, 10, 25, 9, 5).toISOString(), now), '오늘 09:05');
  assert.equal(backupLabel(new Date(2026, 10, 24, 23, 59).toISOString(), now), '어제 23:59');
  assert.equal(backupLabel(new Date(2026, 10, 1, 8, 0).toISOString(), now), '11월 1일 08:00 (24일 전)');
});
