const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../electron/store.cjs');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, store: createStore(dir) };
}

test('보관한 글을 앱을 다시 켠 뒤에도 보고 되돌릴 수 있다', async (t) => {
  const { dir, store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '회의 메모\n견적서' });
  await store.updateNote(note.id, { summary: '견적 회의' });
  await store.archiveNote(note.id);

  const later = createStore(dir);
  const { list, more } = await later.listArchived();
  assert.equal(more, false);
  assert.equal(list.length, 1);
  assert.equal(list[0].summary, '견적 회의');
  assert.equal(list[0].date, '2026-11-24');
  assert.ok(!('text' in list[0]));
  assert.ok(Math.abs(Date.now() - new Date(list[0].archivedAt)) < 60000);
  assert.equal((await later.readArchived(list[0].archived)).text, '회의 메모\n견적서');

  const back = await later.restoreNote({ id: list[0].id, archived: list[0].archived });
  assert.equal(back.id, note.id);
  assert.equal((await later.readNote(back.id)).summary, '견적 회의');
  assert.deepEqual((await later.listArchived()).list, []);
});

test('보관한 사이에 같은 이름의 글이 생겨도 서로의 요약이 바뀌지 않는다', async (t) => {
  const { store } = await setup(t);
  const first = await store.createNote({ date: '2026-11-24', text: '메모\n첫째', title: '메모' });
  await store.updateNote(first.id, { summary: '첫째 요약' });
  const a = await store.archiveNote(first.id);
  const second = await store.createNote({ date: '2026-11-24', text: '메모\n둘째', title: '메모' });
  assert.equal(second.id, first.id);
  await store.updateNote(second.id, { summary: '둘째 요약' });

  const back = await store.restoreNote(a);
  assert.notEqual(back.id, second.id);
  assert.equal((await store.readNote(back.id)).summary, '첫째 요약');
  assert.equal((await store.readNote(second.id)).summary, '둘째 요약');
});

test('같은 이름으로 두 번 보관해도 저마다 제자리로 돌아간다', async (t) => {
  const { store } = await setup(t);
  const make = async (text, summary) => {
    const n = await store.createNote({ date: '2026-11-24', text, title: '메모' });
    await store.updateNote(n.id, { summary });
    return store.archiveNote(n.id);
  };
  await make('하나', '요약 하나');
  await make('둘', '요약 둘');
  const { list } = await store.listArchived();
  assert.deepEqual(list.map((n) => n.summary), ['요약 둘', '요약 하나']); // 나중에 치운 것부터
  for (const n of list) {
    const { text } = await store.readArchived(n.archived);
    const back = await store.restoreNote({ id: n.id, archived: n.archived });
    const note = await store.readNote(back.id);
    assert.equal(note.text, text);
    assert.equal(note.summary, n.summary);
  }
});

test('예전에 보관했거나 탐색기로 넣은 글도 보이고 되돌아간다', async (t) => {
  const { dir, store } = await setup(t);
  await fs.mkdir(path.join(dir, '_보관함', '2025', '05'), { recursive: true });
  await fs.writeFile(path.join(dir, '_보관함', '2025', '05', '2025-05-03_옛글.md'), '옛글 내용');
  await fs.writeFile(path.join(dir, '_보관함', '2025', '05', '메모.txt'), '글이 아님');
  const { list } = await store.listArchived();
  assert.deepEqual(list.map((n) => n.archived), ['2025/05/2025-05-03_옛글.md']);
  const back = await store.restoreNote({ id: list[0].id, archived: list[0].archived });
  assert.equal((await store.readNote(back.id)).text, '옛글 내용');
});

test('보관함에 같은 이름의 다른 글이 놓이면 예전 기록을 쓰지 않는다', async (t) => {
  const { dir, store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '원래 글', title: '메모' });
  await store.updateNote(note.id, { summary: '원래 요약' });
  const moved = await store.archiveNote(note.id);
  await store.restoreNote(moved);
  await fs.writeFile(path.join(dir, '_보관함', ...moved.archived.split('/')), '전혀 다른 글');
  const { list } = await store.listArchived();
  const back = await store.restoreNote({ id: list[0].id, archived: list[0].archived });
  assert.equal((await store.readNote(back.id)).text, '전혀 다른 글');
  assert.equal((await store.readNote(note.id)).text, '원래 글');
});

test('보관함 밖은 읽거나 되돌릴 수 없다', async (t) => {
  const { store } = await setup(t);
  for (const bad of ['../2026/11/2026-11-24_a.md', '2026/11/../../x.md', 'C:/x.md', '2026/11/2026-11-24_a.txt', null]) {
    await assert.rejects(store.readArchived(bad));
    await assert.rejects(store.restoreNote({ id: '2026/11/2026-11-24_a.md', archived: bad }));
  }
});

test('일정을 고치면 원문 연결은 남고, 되돌릴 수 있다', async (t) => {
  const { store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '메모' });
  const e = await store.addEvent({ date: '2026-11-26', time: '10:00', title: '회의', noteId: note.id });
  const { before, after } = await store.updateEvent(e.id, { date: '2026-12-01', time: '', title: '  미뤄진   회의 ' });
  assert.deepEqual(before, e);
  const plain = ({ updatedAt: _when, ...rest }) => rest; // 고친 때는 되돌려도 남는다.
  assert.ok(Date.parse(after.updatedAt) >= Date.parse(e.createdAt));
  assert.deepEqual(plain(after), { ...e, date: '2026-12-01', time: null, title: '미뤄진 회의' });
  assert.deepEqual(await store.listEvents(), [after]);
  await store.updateEvent(e.id, before);
  assert.deepEqual((await store.listEvents()).map(plain), [e]);
  await assert.rejects(store.updateEvent(e.id, { date: '2026-13-01', title: '회의' }));
  await assert.rejects(store.updateEvent(e.id, { date: '2026-12-01', title: ' ' }));
  await assert.rejects(store.updateEvent(e.id, { date: '2026-12-01', time: '25:00', title: '회의' }));
  await assert.rejects(store.updateEvent('없는 것', { date: '2026-12-01', title: '회의' }));
  assert.deepEqual((await store.listEvents()).map(plain), [e]);
});

test('일정마다 정한 알림을 저장하고, 지웠다 되돌려도 남는다', async (t) => {
  const { store } = await setup(t);
  const e = await store.addEvent({ date: '2026-11-26', time: '10:00', title: '회의', remind: 60 });
  assert.equal(e.remind, 60);
  assert.equal((await store.updateEvent(e.id, { date: e.date, time: e.time, title: '회의 2' })).after.remind, 60);
  assert.equal((await store.updateEvent(e.id, { ...e, remind: 'off' })).after.remind, 'off');
  assert.equal((await store.updateEvent(e.id, { ...e, remind: null })).after.remind, null);
  await store.updateEvent(e.id, { ...e, remind: 10 });
  assert.equal((await store.addEvent(await store.removeEvent(e.id))).remind, 10);
  assert.equal((await store.addEvent({ date: '2026-11-26', title: '이상한 값', remind: '아무거나' })).remind, null);
});
