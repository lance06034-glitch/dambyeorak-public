const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { guessSender, findSender } = require('../electron/depts.cjs');
const { createStore } = require('../electron/store.cjs');

test('명단 없이도 쪽지 첫머리와 끝맺음에서 이름을 찾는다', () => {
  assert.equal(guessSender('부재중 수신된 메시지입니다.\n제목 : 안내\n선생님 안녕하세요 교육연구부 김하늘입니다.\n안내드립니다.'), '김하늘');
  assert.equal(guessSender('안녕하세요. 홍길동입니다.\n회의 안내드립니다.'), '홍길동');
  assert.equal(guessSender('안녕하세요 선생님, 교무부 박서준입니다'), '박서준');
  assert.equal(guessSender('행정실 김민수 주무관입니다. 급여 안내'), '김민수');
  assert.equal(guessSender('3학년부 부장 이영희입니다.'), '이영희');
  assert.equal(guessSender('회의 안내\n자료를 확인해 주세요.\n교무부 홍길동 드림'), '홍길동');
  assert.equal(guessSender('감사합니다.\n최지원 올림'), '최지원');
});

test('이름이 아닌 말은 이름으로 보지 않는다', () => {
  for (const text of ['부탁입니다. 꼭 제출해 주세요', '내일 협의회입니다.', '교무부 드림', '정보입니다. 안내드립니다.', '오늘은 공문입니다', '감사합니다.\n교무기획부 올림', '학년 협의 메모', '교무부 선생님 드림']) {
    assert.equal(guessSender(text), null, text);
  }
});

test('첫머리·끝의 아는 이름 → 꼴로 찾은 이름 → 본문 가운데의 아는 이름 차례로 본다', () => {
  assert.equal(findSender('교무부 박민수입니다.\n김하늘 선생님께 제출', ['김하늘']), '김하늘');
  assert.equal(findSender('안내\n...\n...\n교무부 박민수입니다.\n김하늘 선생님께 제출해 주세요.\n...\n...\n...\n...', ['김하늘']), '박민수');
  assert.equal(findSender('안내\n...\n...\n...\n...\n...\n...\n김하늘 선생님께 제출해 주세요.\n...\n...\n...\n...\n...\n...\n...', ['김하늘']), '김하늘');
});

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return { root, store: createStore(root) };
}

test('한 번 고른 보낸 사람은 기억해 두었다가 다음 쪽지에서 찾는다', async (t) => {
  const { root, store } = await setup(t);
  const a = await store.createNote({ date: '2026-11-27', text: '체험학습 안내\n자료 확인 바랍니다.' });
  assert.equal((await store.readNote(a.id)).sender, null);
  const picked = await store.updateNote(a.id, { from: '정다은' });
  assert.deepEqual([picked.sender, picked.senderAuto], ['정다은', false]);
  assert.deepEqual(picked.recent.map((p) => p.name), ['정다은']);
  const saved = JSON.parse(await fs.readFile(path.join(root, '_앱데이터', '보낸사람.json'), 'utf8'));
  assert.deepEqual(saved.people.map((p) => [p.name, p.uses]), [['정다은', 1]]);

  const b = await store.createNote({ date: '2026-11-28', text: '급식 안내\n문의는 정다은 선생님께' });
  const nb = await store.readNote(b.id);
  assert.deepEqual([nb.sender, nb.senderAuto], ['정다은', true]);
  const listed = (await store.listNotes(2026, 11)).find((n) => n.id === b.id);
  assert.deepEqual([listed.sender, listed.senderSet], ['정다은', false]);
});

test('직함이 붙은 이름이나 모름은 기억하지 않고, 뺀 이름은 다시 찾지 않는다', async (t) => {
  const { store } = await setup(t);
  const a = await store.createNote({ date: '2026-11-27', text: '안내' });
  await store.updateNote(a.id, { from: '김장학 장학사' });
  await store.updateNote(a.id, { from: '' });
  assert.deepEqual((await store.depts.senders('2026-11-27')).recent, []);
  const listed = (await store.listNotes(2026, 11)).find((n) => n.id === a.id);
  assert.deepEqual([listed.sender, listed.senderSet], [null, true]);

  await store.updateNote(a.id, { from: '한소라' });
  const b = await store.createNote({ date: '2026-11-27', text: '회신 부탁\n한소라' });
  assert.equal((await store.readNote(b.id)).sender, '한소라');
  assert.equal(await store.depts.forget('한소라'), true);
  assert.equal((await store.readNote(b.id)).sender, null);
  assert.equal(await store.depts.learn('한소라'), true);
  assert.equal((await store.readNote(b.id)).sender, '한소라');
});
