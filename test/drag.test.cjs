const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore, writeAtomic } = require('../electron/store.cjs');
const { createBoxes } = require('../electron/boxes.cjs');

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const read = (...p) => fs.readFile(path.join(root, ...p), 'utf8');
  const has = (...p) => fs.access(path.join(root, ...p)).then(() => true, () => false);
  const put = async (rel, text) => {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  };
  return { root, read, has, put, store: createStore(root), boxes: createBoxes(root, writeAtomic) };
}

test('글을 다른 날짜로 옮기면 글과 요약, 이어 둔 일정이 따라간다', async (t) => {
  const { store, has } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '회의 메모\n준비물' });
  await store.updateNote(note.id, { summary: '내가 적은 요약' });
  await store.addEvent({ date: '2026-11-30', title: '회의', noteId: note.id });
  await store.addEvent({ date: '2026-11-30', title: '상관없는 일정' });
  const moved = await store.moveNote(note.id, '2026-12-03');
  assert.equal(moved.id, '2026/12/2026-12-03_회의 메모.md');
  const read = await store.readNote(moved.id);
  assert.deepEqual([read.date, read.text, read.summary, read.title], ['2026-12-03', '회의 메모\n준비물', '내가 적은 요약', '회의 메모']);
  assert.deepEqual((await store.listEvents()).map((e) => e.noteId), [moved.id, null]);
  assert.deepEqual(await store.listNotes(2026, 11), []);
  assert.equal(await has('_앱데이터', '2026', '11', '2026-11-24_회의 메모.json'), false);

  const back = await store.moveNote(moved.id, '2026-11-24', note.id);
  assert.equal(back.id, note.id);
  assert.equal((await store.readNote(note.id)).summary, '내가 적은 요약');
  assert.equal((await store.listEvents())[0].noteId, note.id);
});

test('옮길 날짜에 같은 이름의 글이 있어도 덮어쓰지 않고, 되돌리면 원래 이름이 된다', async (t) => {
  const { store } = await setup(t);
  const a = await store.createNote({ date: '2026-11-24', text: '같은 제목\n가' });
  const b = await store.createNote({ date: '2026-11-25', text: '같은 제목\n나' });
  const moved = await store.moveNote(a.id, '2026-11-25');
  assert.equal(moved.id, '2026/11/2026-11-25_같은 제목_2.md');
  assert.equal((await store.readNote(b.id)).text, '같은 제목\n나');
  assert.equal((await store.readNote(moved.id)).text, '같은 제목\n가');
  assert.equal((await store.moveNote(moved.id, '2026-11-24', a.id)).id, a.id);
});

test('같은 날짜나 잘못된 날짜, 없는 글은 옮기지 않는다', async (t) => {
  const { store } = await setup(t);
  const a = await store.createNote({ date: '2026-11-24', text: '글' });
  assert.equal((await store.moveNote(a.id, '2026-11-24')).id, a.id);
  await assert.rejects(store.moveNote(a.id, '2026-02-30'));
  await assert.rejects(store.moveNote('2026/11/2026-11-24_없음.md', '2026-11-25'));
  await assert.rejects(store.moveNote('../밖.md', '2026-11-25'));
  await assert.rejects(store.moveNote(a.id, '2026-11-25', '../밖.md'));
  assert.equal((await store.readNote(a.id)).text, '글');
});

test('옮긴 자리에 남아 있던 다른 글의 요약이 섞이지 않는다', async (t) => {
  const { store, put } = await setup(t);
  const old = await store.createNote({ date: '2026-11-25', text: '메모' });
  await store.updateNote(old.id, { summary: '치운 글의 요약' });
  await store.archiveNote(old.id);
  await put('2026/11/2026-11-24_메모.md', '탐색기에서 넣은 글');
  const moved = await store.moveNote('2026/11/2026-11-24_메모.md', '2026-11-25');
  assert.equal((await store.readNote(moved.id)).summary, '탐색기에서 넣은 글');
});

test('즐겨찾기를 끌어다 놓은 자리로 옮긴다', async (t) => {
  const { store } = await setup(t);
  for (const name of ['가', '나', '다', '라']) await store.addLink({ name, url: `https://${encodeURIComponent(name)}.example.com`.replace(/%/g, 'x') });
  const names = async () => (await store.listLinks()).map((l) => l.name).join('');
  const id = async (name) => (await store.listLinks()).find((l) => l.name === name).id;
  await store.placeLink(await id('라'), 0);
  assert.equal(await names(), '라가나다');
  await store.placeLink(await id('가'), 3);
  assert.equal(await names(), '라나다가');
  await store.placeLink(await id('나'), 99);
  assert.equal(await names(), '라다가나');
  await assert.rejects(store.placeLink('없는 것', 0));
});

test('파일을 다른 파일함으로 옮기고 되돌린다', async (t) => {
  const { boxes, put, has, read } = await setup(t);
  const { id } = await boxes.create({ name: '사진', place: 'kind', rules: { kinds: ['사진'] } });
  await put('_파일함/받은 것/a.jpg', '그림');
  await put('_파일함/사진/사진/a.jpg', '먼저 있던 그림');
  const r = await boxes.moveFile('default', '받은 것/a.jpg', id);
  assert.deepEqual([r.boxName, r.file, r.hidden, r.copied], ['사진', '사진/a_2.jpg', false, false]);
  assert.equal(await read('_파일함', '사진', '사진', 'a_2.jpg'), '그림');
  assert.equal(await read('_파일함', '사진', '사진', 'a.jpg'), '먼저 있던 그림');
  assert.equal(await has('_파일함', '받은 것', 'a.jpg'), false);
  await boxes.undoMove(r.undo);
  assert.equal(await read('_파일함', '받은 것', 'a.jpg'), '그림');
  await assert.rejects(boxes.undoMove(r.undo), /되돌릴 것이/);
});

test('규칙에 안 맞으면 숨겨진다고 알리고, 원래 자리가 차 있으면 되돌리지 않는다', async (t) => {
  const { boxes, put, read } = await setup(t);
  const { id } = await boxes.create({ name: '사진', rules: { kinds: ['사진'] } });
  await put('_파일함/글.hwp', '문서');
  const r = await boxes.moveFile('default', '글.hwp', id);
  assert.equal(r.hidden, true);
  await put('_파일함/글.hwp', '새 문서');
  await assert.rejects(boxes.undoMove(r.undo), /같은 이름/);
  assert.equal(await read('_파일함', '글.hwp'), '새 문서');
  assert.equal(await read('_파일함', '사진', '글.hwp'), '문서');
});

test('파일함 밖의 파일이나 같은 파일함으로는 옮기지 않는다', async (t) => {
  const { boxes, put, has } = await setup(t);
  const { id } = await boxes.create({ name: '사진' });
  await put('비밀.txt', '밖');
  await put('_파일함/a.txt', '안');
  await assert.rejects(boxes.moveFile('default', '../비밀.txt', id));
  await assert.rejects(boxes.moveFile('default', 'a.txt', 'default'), /이미/);
  await assert.rejects(boxes.moveFile('default', '없음.txt', id));
  await assert.rejects(boxes.moveFile('default', 'a.txt', '없는 파일함'));
  assert.ok(await has('비밀.txt') && await has('_파일함', 'a.txt'));
});

test('놓은 자리를 계산한다', async () => {
  const { landing } = await import('../src/drag.mjs');
  assert.equal(landing(0, 2, false), 1);
  assert.equal(landing(0, 2, true), 2);
  assert.equal(landing(3, 0, false), 0);
  assert.equal(landing(3, 0, true), 1);
  assert.equal(landing(1, 1, true), 1);
  assert.equal(landing(1, 1, false), 1);
});
