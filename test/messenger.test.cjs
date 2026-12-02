const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseRoster, findSender, termFor } = require('../electron/depts.cjs');
const { matchAttachments } = require('../electron/attach.cjs');
const { createStore } = require('../electron/store.cjs');

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return { root, store: createStore(root) };
}

test('명단을 콜론 줄과 엑셀 표 모두 읽는다', () => {
  const { depts, problems } = parseRoster(`교무부: 홍길동, 김철수 부장
학생부 : 이영희 / 박민수
# 메모 줄은 건너뜀
연구부\t최지원
정보부장\t정우성\t서지수
한소희\t교육과정부
이름만 있는 줄
교무부: 이영희`);
  assert.deepEqual(depts, [
    { name: '교무부', people: ['홍길동', '김철수'] },
    { name: '학생부', people: ['이영희', '박민수'] },
    { name: '연구부', people: ['최지원'] },
    { name: '정보부장', people: ['정우성', '서지수'] },
    { name: '교육과정부', people: ['한소희'] },
  ]);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /‘:’가 없습니다/);
  assert.match(problems[1], /이영희 선생님이 학생부와 교무부/);
});

test('보낸 사람을 이름으로 찾는다', () => {
  const names = ['홍길동', '김민', '김민수', '이영희'];
  assert.equal(findSender('보낸 사람 : 김민수(교무부)\n회의 안내', names), '김민수');
  assert.equal(findSender('보낸사람: 모르는분 선생님\n안내', names), '모르는분');
  assert.equal(findSender('회의 안내\n자료를 확인해 주세요.\n교무부 홍길동 드림', names), '홍길동');
  assert.equal(findSender('[학생부] 안내\n담당: 이영희 선생님께 문의\n...\n...\n...\n...', names), '이영희');
  assert.equal(findSender('김민수입니다. 안내드립니다.', names), '김민수');
  assert.equal(findSender('학교홍길동', names), null);
  assert.equal(findSender('아무 이름 없음', names), null);
});

test('글 날짜에 맞는 학기 명단을 쓴다', () => {
  const terms = [{ start: '2026-03-01', name: '1학기' }, { start: '2026-08-16', name: '2학기' }];
  assert.equal(termFor(terms, '2026-08-15').name, '1학기');
  assert.equal(termFor(terms, '2026-08-16').name, '2학기');
  assert.equal(termFor(terms, '2027-02-10').name, '2학기');
  assert.equal(termFor(terms, '2026-02-28'), null);
});

test('학기 명단을 저장하고, 글마다 보낸 사람과 부서가 붙는다', async (t) => {
  const { store } = await setup(t);
  const first = await store.depts.saveTerm({ name: '2026학년도 1학기', start: '2026-03-01', roster: '교무부: 홍길동\n학생부: 이영희' });
  await store.depts.saveTerm({ name: '2026학년도 2학기', start: '2026-08-16', roster: '연구부: 홍길동\n학생부: 이영희' });
  await assert.rejects(store.depts.saveTerm({ start: '2026-03-01', roster: '교무부: 김' }), /한 줄 이상/);
  await assert.rejects(store.depts.saveTerm({ start: '2026-08-16', roster: '교무부: 김철수' }), /같은 날/);
  const spring = await store.createNote({ date: '2026-05-01', text: '회의 안내\n홍길동 드림' });
  const fall = await store.createNote({ date: '2026-11-26', text: '회의 안내\n홍길동 드림' });
  const none = await store.createNote({ date: '2026-11-26', text: '모르는 사람 글' });
  assert.deepEqual([(await store.readNote(spring.id)).dept, (await store.readNote(fall.id)).dept], ['교무부', '연구부']);
  const list = await store.listNotes(2026, 11);
  assert.deepEqual(list.map((n) => [n.sender, n.dept]), [['홍길동', '연구부'], [null, null]]);
  // 직접 고르면 그것을 쓰고, 비우면 모름, null이면 다시 자동
  await store.updateNote(none.id, { from: '이영희' });
  assert.equal((await store.readNote(none.id)).dept, '학생부');
  await store.updateNote(fall.id, { from: '' });
  assert.equal((await store.readNote(fall.id)).sender, null);
  await store.updateNote(fall.id, { from: null });
  assert.equal((await store.readNote(fall.id)).sender, '홍길동');
  // 찾기에서 부서 이름이나 보낸 사람으로도 찾는다.
  assert.equal((await store.search('연구부')).notes.length, 1);
  assert.equal((await store.search('이영희')).notes.length, 1);
  assert.equal((await store.depts.list())[1].id, first);
  assert.equal((await store.depts.removeTerm(first)).name, '2026학년도 1학기');
  assert.equal((await store.readNote(spring.id)).dept, null);
});

test('쪽지에 적힌 파일과 저장할 즈음 받은 파일을 고른다', () => {
  const files = [
    { id: 'a', name: '2026 학업성적관리규정(1).hwp', created: '2026-11-26T01:00:00Z' },
    { id: 'b', name: '회의록 양식.hwpx', created: '2026-11-20T01:00:00Z' },
    { id: 'c', name: '사진.jpg', created: '2026-11-26T00:20:00Z' },
    { id: 'd', name: '오래된.pdf', created: '2026-11-25T01:00:00Z' },
    { id: 'e', name: 'a.txt', created: '2026-11-26T00:59:00Z' },
  ];
  const text = '첨부: 2026 학업성적관리규정.hwp, 회의록양식.hwpx 확인 바랍니다.';
  const r = matchAttachments(text, '2026-11-26T01:10:00Z', files);
  assert.deepEqual(r.byName.map((f) => f.id), ['a', 'b']);
  assert.deepEqual(r.byTime.map((f) => f.id), ['e', 'c']);
  assert.deepEqual(matchAttachments('', 'x', files), { byName: [], byTime: [] });
});

test('할 일을 끝냄으로 두고 되돌린다', async (t) => {
  const { store } = await setup(t);
  const e = await store.addEvent({ date: '2026-11-30', title: '회의록 제출', todo: true });
  assert.deepEqual([e.todo, e.doneAt], [true, null]);
  const { before, after } = await store.setEventDone(e.id, true);
  assert.equal(before.doneAt, null);
  assert.ok(Date.parse(after.doneAt));
  assert.equal((await store.setEventDone(e.id, false)).after.doneAt, null);
  await store.setEventDone(e.id, true);
  const back = await store.addEvent(await store.removeEvent(e.id));
  assert.ok(back.doneAt);
  assert.equal((await store.updateEvent(e.id, { ...back, todo: false })).after.doneAt, null);
  const plainEvent = await store.addEvent({ date: '2026-11-30', title: '회의' });
  assert.equal(plainEvent.todo, false);
  await assert.rejects(store.setEventDone(plainEvent.id, true), /할 일이 아닙니다/);
});

test('찾은 날짜를 무시하면 다시 권하지 않고, 넣은 것은 세지 않는다', async (t) => {
  const { store } = await setup(t);
  const n = await store.createNote({ date: '2026-11-26', text: '회의록 제출 안내\n제출 기한: 11. 30.(월)까지\n일시: 12. 3.(목) 15:30 협의회' });
  assert.equal((await store.listNotes(2026, 11))[0].found, 2);
  await store.dismissFound(n.id, '2026-11-30|');
  await store.addEvent({ date: '2026-12-03', time: '15:30', title: '협의회', noteId: n.id });
  const read = await store.readNote(n.id);
  assert.deepEqual(read.dismissed, ['2026-11-30|']);
  assert.equal((await store.listNotes(2026, 11))[0].found, 0);
  assert.ok(Date.parse(read.createdAt));
});
