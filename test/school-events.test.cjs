const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../electron/store.cjs');

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return createStore(root);
}
const shape = (events) => events.map((e) => `${e.date}${e.time ? ` ${e.time}` : ''} ${e.title}${e.source ? ` [${e.source}]` : ''}`).sort();

test('문서에서 가져온 일정 묶음: 넣기 → 같은 학년도 다시 넣으면 통째로 바뀜, 직접 넣은 일정은 그대로', async (t) => {
  const store = await setup(t);
  await store.addEvent({ date: '2027-03-02', title: '내 일정' });
  const first = await store.replaceEventsFrom('학사일정 2027', [
    { date: '2027-03-02', title: '입학식' },
    { date: '2027-03-02', time: '14:00', title: '학부모 총회' },
  ]);
  assert.equal(first.before.length, 0);
  assert.equal(await store.countEventsFrom('학사일정 2027'), 2);
  const second = await store.replaceEventsFrom('학사일정 2027', [{ date: '2027-03-03', title: '진단평가' }]);
  assert.equal(second.before.length, 2);
  assert.deepEqual(shape(await store.listEvents()), ['2027-03-02 내 일정', '2027-03-03 진단평가 [학사일정 2027]']);
  // 다른 학년도는 따로
  await store.replaceEventsFrom('학사일정 2028', [{ date: '2028-03-02', title: '입학식' }]);
  assert.equal(await store.countEventsFrom('학사일정 2027'), 1);

  // 되돌리기: 두 번째로 넣은 것을 빼고 첫 번째 것을 같은 id로 돌려놓음
  await store.undoReplaceEvents(second.after.map((e) => e.id), second.before);
  const events = await store.listEvents();
  assert.deepEqual(shape(events), ['2027-03-02 14:00 학부모 총회 [학사일정 2027]', '2027-03-02 내 일정', '2027-03-02 입학식 [학사일정 2027]', '2028-03-02 입학식 [학사일정 2028]']);
  assert.deepEqual(events.filter((e) => e.source === '학사일정 2027').map((e) => e.id).sort(), first.after.map((e) => e.id).sort());
});

test('잘못된 일정은 하나라도 있으면 아무것도 넣지 않는다, 시간은 HH:MM만', async (t) => {
  const store = await setup(t);
  await assert.rejects(store.replaceEventsFrom('학사일정 2027', [{ date: '2027-03-02', title: '좋음' }, { date: '2027-13-40', title: '나쁜 날짜' }]));
  await assert.rejects(store.replaceEventsFrom('학사일정 2027', [{ date: '2027-03-02', title: '   ' }]));
  assert.equal((await store.listEvents()).length, 0);
  const res = await store.replaceEventsFrom('학사일정 2027', [{ date: '2027-03-02', time: '25:00', title: '시간 이상' }]);
  assert.equal(res.after[0].time, null);
});

test('가져온 일정도 고칠 수 있고, 고쳐도 어디서 왔는지(source)는 남는다', async (t) => {
  const store = await setup(t);
  const { after } = await store.replaceEventsFrom('학사일정 2027', [{ date: '2027-03-02', title: '입학식' }]);
  await store.updateEvent(after[0].id, { date: '2027-03-03', title: '입학식(연기)' });
  assert.deepEqual(shape(await store.listEvents()), ['2027-03-03 입학식(연기) [학사일정 2027]']);
});
