const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createFinder } = require('../electron/search.cjs');
const { createStore } = require('../electron/store.cjs');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, store: createStore(dir) };
}

test('낱말이 모두 있어야 찾고, 띄어쓰기와 대소문자는 달라도 찾는다', () => {
  const f = createFinder('학부모총회 PDF');
  assert.ok(f.test('11월 학부모 총회 안내.pdf'));
  assert.ok(!f.test('학부모 총회 안내'));
  assert.ok(!createFinder('총회').test('총\n회')); // 줄이 다르면 다른 말이다.
  assert.equal(createFinder('   '), null);
  assert.equal(createFinder(undefined), null);
});

test('기호를 적어도 글자 그대로 찾는다', () => {
  for (const q of ['(주)', 'C++', '1.5', '[공지]', 'a|b', '50%', 'x\\y', '$10', '{월}', 'a/b', '#-&~']) {
    assert.ok(createFinder(q).test(`앞 ${q} 뒤`), q);
    assert.doesNotThrow(() => new RegExp(createFinder(q).patterns.join('|'), 'giu'), q);
  }
  assert.ok(!createFinder('1.5').test('1x5'));
});

test('나온 곳의 앞뒤를 한 줄로 보여 주고 글자 가운데를 자르지 않는다', () => {
  const s = createFinder('견적').snippet(`${'😀'.repeat(40)}\n견적\n서를 ${'가'.repeat(200)}`);
  assert.ok(s.startsWith('…') && s.endsWith('…') && s.includes('견적'));
  assert.ok(!s.includes('\n') && s.isWellFormed());
  assert.equal(createFinder('견적').snippet('없음'), '');
});

test('모든 달의 글과 일정, 보관한 글에서 찾는다', async (t) => {
  const { store } = await setup(t);
  await store.createNote({ date: '2024-03-02', text: '입학식 안내\n강당에서 열립니다' });
  const now = await store.createNote({ date: '2026-11-25', text: '회의 메모\n내년 입학식 준비' });
  const gone = await store.createNote({ date: '2025-03-04', text: '지난 입학식 사진' });
  const { archived } = await store.archiveNote(gone.id);
  await store.addEvent({ date: '2027-03-02', time: '10:00', title: '입학식' });
  const r = await store.search('입학식');
  assert.deepEqual(r.notes.map((n) => n.date), ['2026-11-25', '2024-03-02']); // 최근 것부터
  assert.equal(r.notes[0].id, now.id);
  assert.ok(r.notes[0].snippet.includes('입학식'));
  assert.deepEqual(r.archived.map((n) => n.archived), [archived]);
  assert.deepEqual(r.events.map((e) => e.date), ['2027-03-02']);
  assert.equal(r.more, false);
  assert.deepEqual((await store.search('입학식 강당')).notes.map((n) => n.date), ['2024-03-02']);
  assert.deepEqual((await store.search('2026년 11월 25일')).notes.map((n) => n.date), ['2026-11-25']);
  assert.deepEqual(await store.search(''), { patterns: [], notes: [], events: [], archived: [], more: false });
});

test('제목과 직접 고친 요약에서도 찾고, 파일함이나 앱 자료는 찾지 않는다', async (t) => {
  const { dir, store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '본문' });
  await store.updateNote(note.id, { summary: '운동회 준비물' });
  await fs.mkdir(path.join(dir, '_파일함'), { recursive: true });
  await fs.writeFile(path.join(dir, '_파일함', '2026-11-24_운동회.md'), '운동회');
  await fs.mkdir(path.join(dir, '2026', '11', '2026-11-30_폴더.md'), { recursive: true }); // 글이 아닌 폴더
  const r = await store.search('운동회');
  assert.deepEqual(r.notes.map((n) => n.id), [note.id]);
  assert.equal(r.notes[0].snippet, '');
});

test('많으면 정한 만큼만 돌려주고 더 있다고 알린다', async (t) => {
  const { dir, store } = await setup(t);
  await fs.mkdir(path.join(dir, '2026', '10'), { recursive: true });
  await Promise.all(Array.from({ length: 40 }, (_, i) => fs.writeFile(path.join(dir, '2026', '10', `2026-10-${String((i % 28) + 1).padStart(2, '0')}_글${i}.md`), '같은 말')));
  const r = await store.search('같은말', 10);
  assert.equal(r.notes.length, 10);
  assert.equal(r.more, true);
  assert.equal((await store.search('같은말', 40)).more, false);
});
