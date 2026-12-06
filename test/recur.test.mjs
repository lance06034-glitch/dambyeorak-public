import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { expandEvents, starts, covers, cleanSpan, cleanRepeat, repeatNote, spanNote } from '../src/recur.mjs';
import { upcoming } from '../src/dates.mjs';

const require = createRequire(import.meta.url);
const { createStore } = require('../electron/store.cjs');
const days = (e, from, to) => expandEvents([e], from, to).map((x) => x.date + (x.until ? `~${x.until}` : ''));
const ev = (extra) => ({ id: 'a', date: '2026-12-02', title: '학년 협의', ...extra });

test('반복: 매주·2주마다·평일마다·매일, 반복 끝, 이 날만 지운 것', () => {
  assert.deepEqual(days(ev({ repeat: { freq: 'weekly' } }), '2026-12-01', '2026-12-31'), ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
  assert.deepEqual(days(ev({ repeat: { freq: 'biweekly' } }), '2027-01-01', '2027-01-31'), ['2027-01-13', '2027-01-27']);
  assert.deepEqual(days(ev({ date: '2026-12-04', repeat: { freq: 'weekdays' } }), '2026-12-01', '2026-12-08'), ['2026-12-04', '2026-12-07', '2026-12-08']);
  assert.deepEqual(days(ev({ repeat: { freq: 'daily', until: '2026-12-04' } }), '2026-12-01', '2026-12-31'), ['2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(days(ev({ repeat: { freq: 'weekly' }, skip: ['2026-12-09'] }), '2026-12-01', '2026-12-16'), ['2026-12-02', '2026-12-16']);
  assert.deepEqual(days(ev({ repeat: { freq: 'weekly' } }), '2026-11-01', '2026-11-30'), []); // 시작 전
});

test('반복: 매월 31일은 31일이 없는 달을 건너뛰고, 매년 2월 29일은 윤년에만', () => {
  assert.deepEqual(days(ev({ date: '2026-01-31', repeat: { freq: 'monthly' } }), '2026-01-01', '2026-06-30'), ['2026-01-31', '2026-03-31', '2026-05-31']);
  assert.deepEqual(days(ev({ date: '2024-02-29', repeat: { freq: 'yearly' } }), '2025-01-01', '2029-12-31'), ['2028-02-29']);
});

test('여러 날 일정: 기간이 보이는 범위와 겹치면 보이고, 칸마다 기간 안인지 안다', () => {
  const trip = ev({ date: '2026-12-30', until: '2027-01-02', title: '겨울 연수' });
  assert.deepEqual(days(trip, '2027-01-01', '2027-01-31'), ['2026-12-30~2027-01-02']);
  assert.deepEqual(days(trip, '2027-01-03', '2027-01-31'), []);
  assert.ok(covers(trip, '2027-01-01'));
  assert.ok(!covers(trip, '2027-01-03'));
  // 여러 날이면서 매주 반복(월~화 연수)
  assert.deepEqual(days(ev({ date: '2026-11-30', until: '2026-12-01', repeat: { freq: 'weekly' } }), '2026-12-08', '2026-12-15'), ['2026-12-07~2026-12-08', '2026-12-14~2026-12-15']);
  assert.equal(spanNote(trip), '4일간(~1. 2.)');
  assert.equal(repeatNote(ev({ repeat: { freq: 'monthly', until: '2027-02-28' } })), '매월 반복 · 2/28까지');
});

test('잘못된 값은 버린다(끝나는 날이 앞이거나 1년 넘게, 모르는 반복)', () => {
  assert.equal(cleanSpan('2026-12-02', '2026-12-01'), null);
  assert.equal(cleanSpan('2026-12-02', '2028-12-02'), null);
  assert.equal(cleanSpan('2026-12-02', '2026-12-05'), '2026-12-05');
  assert.equal(cleanRepeat('2026-12-02', { freq: 'hourly' }), null);
  assert.deepEqual(cleanRepeat('2026-12-02', { freq: 'weekly', until: '2026-11-01' }), { freq: 'weekly' });
  assert.equal(starts(ev({ repeat: { freq: 'daily' } }), '2026-12-01', '2046-12-31').length, 4000); // 한도
});

test('임박 일정: 반복은 날마다, 이미 시작한 여러 날 일정은 진행 중', () => {
  const events = expandEvents([ev({ repeat: { freq: 'weekly' } }), ev({ id: 'b', date: '2026-12-05', until: '2026-12-09', title: '연수' })], '2026-11-07', '2027-01-07');
  const list = upcoming(events, '2026-12-07', '09:00');
  assert.deepEqual(list.slice(0, 3).map((e) => `${e.title} ${e.date} ${e.ongoing ? '진행 중' : e.days}`), ['연수 2026-12-05 진행 중', '학년 협의 2026-12-09 2', '학년 협의 2026-12-16 9']);
});

test('저장: 여러 날·반복을 넣고 고치고, 이 날만 지우기와 되돌리기, 반복은 할 일이 되지 않음', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = createStore(root);
  const a = await store.addEvent({ date: '2026-12-02', time: '15:00', title: '학년 협의', repeat: { freq: 'weekly' }, todo: true });
  assert.deepEqual([a.repeat, a.todo], [{ freq: 'weekly' }, false]);
  const b = await store.addEvent({ date: '2026-12-28', title: '겨울 연수', until: '2026-12-30' });
  assert.equal(b.until, '2026-12-30');
  await store.skipOccurrence(a.id, '2026-12-09');
  assert.deepEqual((await store.listEvents()).find((e) => e.id === a.id).skip, ['2026-12-09']);
  await store.skipOccurrence(a.id, '2026-12-09', true);
  assert.equal((await store.listEvents()).find((e) => e.id === a.id).skip, undefined);
  // 날짜를 옮기며 끝나는 날을 안 넘기면 기간이 맞지 않을 때 없앤다, 반복을 null로 없앤다
  await store.updateEvent(b.id, { date: '2026-12-31', title: '겨울 연수' });
  assert.equal((await store.listEvents()).find((e) => e.id === b.id).until, undefined);
  await store.updateEvent(a.id, { date: '2026-12-02', time: '15:00', title: '학년 협의', repeat: null });
  assert.equal((await store.listEvents()).find((e) => e.id === a.id).repeat, undefined);
  await assert.rejects(store.skipOccurrence(a.id, '2026-12-09'), /반복 일정이 아닙니다/);
});
