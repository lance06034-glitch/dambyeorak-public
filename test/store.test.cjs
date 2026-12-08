const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore, titleFromText, fileSafe, isDate } = require('../electron/store.cjs');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, store: createStore(dir) };
}

test('붙여넣은 글이 그 날짜의 파일로 글자 그대로 저장된다', async (t) => {
  const { dir, store } = await setup(t);
  const text = '회의 메모\r\n\r\n- 견적서 26일까지 😀\n  들여쓰기 유지';
  const note = await store.createNote({ date: '2026-11-24', text });
  assert.equal(note.id, '2026/11/2026-11-24_회의 메모.md');
  assert.equal(await fs.readFile(path.join(dir, ...note.id.split('/')), 'utf8'), text);
  assert.equal((await store.readNote(note.id)).text, text);
});

test('같은 제목으로 동시에 저장해도 덮어쓰지 않는다', async (t) => {
  const { store } = await setup(t);
  const made = await Promise.all(
    Array.from({ length: 8 }, (_, i) => store.createNote({ date: '2026-11-24', title: '같은 제목', text: `글 ${i}` })),
  );
  assert.equal(new Set(made.map((n) => n.id)).size, 8);
  const texts = await Promise.all(made.map((n) => store.readNote(n.id).then((r) => r.text)));
  assert.equal(new Set(texts).size, 8);
});

test('파일 이름에 못 쓰는 글자가 있어도 제목은 그대로 보인다', async (t) => {
  const { store } = await setup(t);
  const title = '팀 회의 15:00 / 3층? <확정>';
  const note = await store.createNote({ date: '2026-11-24', text: '내용', title });
  assert.equal((await store.listNotes(2026, 11))[0].title, title);
  assert.ok(!/[<>:"\\|?*]/.test(path.posix.basename(note.id)));
  assert.equal(fileSafe('CON'), 'CON_');
  assert.equal(fileSafe('???'), '기록');
  assert.equal(fileSafe('끝에 점...'), '끝에 점');
});

test('제목은 첫 줄에서 만들고 길면 줄인다', () => {
  assert.equal(titleFromText('\n\n# 공지 사항\n본문'), '공지 사항');
  assert.equal(titleFromText('   '), '제목 없음');
  assert.equal(Array.from(titleFromText('가'.repeat(80))).length, 41);
});

test('원문을 고치면 이전 원문이 남는다', async (t) => {
  const { dir, store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '처음 글' });
  const updated = await store.updateNote(note.id, { title: '바꾼 제목', text: '고친 글' });
  assert.equal(updated.title, '바꾼 제목');
  assert.equal(updated.text, '고친 글');
  const history = await fs.readdir(path.join(dir, '_앱데이터', '이전원문'));
  assert.equal(history.length, 1);
  assert.equal(await fs.readFile(path.join(dir, '_앱데이터', '이전원문', history[0]), 'utf8'), '처음 글');
});

test('제목만 바꾸면 원문 파일은 건드리지 않는다', async (t) => {
  const { dir, store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '그대로' });
  await store.updateNote(note.id, { title: '새 제목' });
  assert.equal((await store.readNote(note.id)).text, '그대로');
  await assert.rejects(fs.readdir(path.join(dir, '_앱데이터', '이전원문')));
});

test('기록을 치우면 보관함으로 옮겨지고 되돌릴 수 있다', async (t) => {
  const { dir, store } = await setup(t);
  const note = await store.createNote({ date: '2026-11-24', text: '치울 글', title: '원래 제목' });
  const moved = await store.archiveNote(note.id);
  assert.equal((await store.listNotes(2026, 11)).length, 0);
  assert.equal(await fs.readFile(path.join(dir, '_보관함', ...moved.archived.split('/')), 'utf8'), '치울 글');
  // 그 사이 같은 이름이 생겨도 둘 다 남는다.
  await store.createNote({ date: '2026-11-24', text: '새 글', title: '원래 제목' });
  await store.restoreNote(moved);
  const list = await store.listNotes(2026, 11);
  assert.deepEqual(list.map((n) => n.title), ['원래 제목', '원래 제목']);
  const texts = await Promise.all(list.map((n) => store.readNote(n.id).then((r) => r.text)));
  assert.deepEqual(texts.sort(), ['새 글', '치울 글']);
});

test('탐색기에서 직접 넣은 .md 파일도 목록에 보이고 다른 파일은 무시한다', async (t) => {
  const { dir, store } = await setup(t);
  const month = path.join(dir, '2026', '11');
  await fs.mkdir(month, { recursive: true });
  await fs.writeFile(path.join(month, '2026-11-05_직접 넣음.md'), '\uFEFF본문');
  await fs.writeFile(path.join(month, '2026-11-31_없는 날.md'), 'x');
  await fs.writeFile(path.join(month, '2026-12-01_다른 달.md'), 'x');
  await fs.writeFile(path.join(month, '메모.txt'), 'x');
  const list = await store.listNotes(2026, 11);
  assert.deepEqual(list.map((n) => [n.date, n.title, n.summary]), [['2026-11-05', '직접 넣음', '본문']]);
});

test('한 줄 요약은 자동으로 만들고, 고치면 그 값을 쓰고, 비우면 자동으로 돌아간다', async (t) => {
  const { store } = await setup(t);
  const long = `${'아주 긴 첫 줄이 이어집니다 '.repeat(20)}\n둘째 줄`;
  const note = await store.createNote({ date: '2026-11-24', text: long });
  const auto = (await store.listNotes(2026, 11))[0].summary;
  assert.ok(Array.from(auto).length <= 31);
  await store.updateNote(note.id, { summary: '  내가 쓴\n요약 ' });
  assert.equal((await store.listNotes(2026, 11))[0].summary, '내가 쓴 요약');
  await store.updateNote(note.id, { summary: '' });
  assert.equal((await store.listNotes(2026, 11))[0].summary, auto);
  assert.equal((await store.readNote(note.id)).text, long);
  // 글을 고치면 자동 요약도 따라 바뀐다.
  await store.updateNote(note.id, { text: '새 안내\n내용' });
  assert.equal((await store.listNotes(2026, 11))[0].summary, '새 안내');
  // 예전 방식으로 직접 바꾼 제목은 요약으로 쓴다.
  await store.updateNote(note.id, { title: '직접 바꾼 제목' });
  assert.equal((await store.listNotes(2026, 11))[0].summary, '직접 바꾼 제목');
});

test('즐겨찾기를 넣고 고치고 순서를 바꾸고, 지운 자리에 되돌린다', async (t) => {
  const { store } = await setup(t);
  const a = await store.addLink({ url: 'www.naver.com' });
  const b = await store.addLink({ name: '메일', url: 'https://mail.google.com/mail/u/0/' });
  const c = await store.addLink({ url: 'localhost:3000/app' });
  assert.deepEqual([a.name, a.url, c.url], ['naver.com', 'https://www.naver.com/', 'http://localhost:3000/app']);
  await assert.rejects(store.addLink({ url: 'https://www.naver.com/' }), /이미 있는 주소/);
  await store.moveLink(c.id, -1);
  await store.moveLink(a.id, -1); // 맨 앞에서는 그대로
  const names = async () => (await store.listLinks()).map((l) => l.name);
  assert.deepEqual(await names(), ['naver.com', 'localhost', '메일']);
  await store.updateLink(a.id, { name: '네이버', url: 'naver.com' });
  const removed = await store.removeLink(c.id);
  assert.deepEqual(await names(), ['네이버', '메일']);
  await store.addLink(removed);
  assert.deepEqual(await names(), ['네이버', 'localhost', '메일']);
  assert.equal(await store.linkUrl(b.id), 'https://mail.google.com/mail/u/0/');
});

test('홈페이지가 아닌 주소는 저장하지도 열지도 않는다', async (t) => {
  const { dir, store } = await setup(t);
  for (const url of ['javascript:alert(1)', 'file:///C:/Windows', 'ms-settings:', 'https://a:b@naver.com', 'C:\\Windows', '그냥글', '', null]) {
    await assert.rejects(store.addLink({ url }), undefined, String(url));
  }
  await fs.mkdir(path.join(dir, '_앱데이터'), { recursive: true });
  const id = '00000000-0000-4000-8000-000000000000';
  await fs.writeFile(path.join(dir, '_앱데이터', '즐겨찾기.json'), JSON.stringify({ links: [{ id, name: 'x', url: 'file:///C:/x.exe' }] }));
  await assert.rejects(store.linkUrl(id));
});

test('저장 폴더 밖의 파일은 읽거나 고칠 수 없다', async (t) => {
  const { store } = await setup(t);
  for (const id of ['../../x.md', '2026/11/../../x.md', 'C:/x.md', '2026/11/2026-11-24_..\\..\\x.md', '', null]) {
    await assert.rejects(store.readNote(id));
    await assert.rejects(store.updateNote(id, { text: 'x' }));
    await assert.rejects(store.archiveNote(id));
  }
});

test('일정을 동시에 추가해도 빠지지 않고, 지운 일정은 되살릴 수 있다', async (t) => {
  const { store } = await setup(t);
  await Promise.all(
    Array.from({ length: 10 }, (_, i) => store.addEvent({ date: '2026-11-26', time: '18:00', title: `일정 ${i}` })),
  );
  const events = await store.listEvents();
  assert.equal(events.length, 10);
  const removed = await store.removeEvent(events[0].id);
  assert.equal((await store.listEvents()).length, 9);
  await store.addEvent(removed);
  assert.ok((await store.listEvents()).some((e) => e.id === removed.id));
});

test('깨진 일정 파일 위에 덮어쓰지 않는다', async (t) => {
  const { dir, store } = await setup(t);
  await fs.mkdir(path.join(dir, '_앱데이터'), { recursive: true });
  const file = path.join(dir, '_앱데이터', '일정.json');
  await fs.writeFile(file, '{깨짐');
  await assert.rejects(store.addEvent({ date: '2026-11-26', title: '새 일정' }));
  assert.equal(await fs.readFile(file, 'utf8'), '{깨짐');
});

test('잘못된 날짜와 시간은 거절한다', async (t) => {
  const { store } = await setup(t);
  assert.equal(isDate('2026-02-29'), false);
  assert.equal(isDate('2028-02-29'), true);
  await assert.rejects(store.createNote({ date: '2026-13-01', text: 'x' }));
  await assert.rejects(store.createNote({ date: '2026-11-24', text: '   ' }));
  await assert.rejects(store.addEvent({ date: '2026-11-24', time: '25:00', title: 'x' }));
  await assert.rejects(store.addEvent({ date: '2026-11-24', title: ' ' }));
});

test('AI 요약은 원문과 따로 저장되고, 직접 고친 요약이 먼저다', async (t) => {
  const { store } = await setup(t);
  const text = '첫 문장입니다.\r\n둘째 문장입니다.';
  const note = await store.createNote({ date: '2026-11-25', text });
  assert.equal((await store.readNote(note.id)).ai, null);

  const saved = await store.saveAi(note.id, text, { headline: 'AI가 쓴 제목', points: ['핵심 하나', '핵심 둘'], model: 'm' });
  assert.equal(saved.summary, 'AI가 쓴 제목');
  assert.equal(saved.text, text);
  assert.equal(saved.ai.stale, false);
  const listed = (await store.listNotes(2026, 11))[0];
  assert.deepEqual([listed.summary, listed.points], ['AI가 쓴 제목', ['핵심 하나', '핵심 둘']]);

  await store.updateNote(note.id, { summary: '내가 쓴 요약' });
  assert.equal((await store.readNote(note.id)).summary, '내가 쓴 요약');
  await store.updateNote(note.id, { summary: '' });
  assert.equal((await store.readNote(note.id)).summary, 'AI가 쓴 제목');

  // 글을 고치면 오래된 요약은 달력에 쓰지 않는다.
  const changed = await store.updateNote(note.id, { text: '완전히 다른 글' });
  assert.equal(changed.ai.stale, true);
  assert.notEqual(changed.summary, 'AI가 쓴 제목');
  assert.deepEqual((await store.listNotes(2026, 11))[0].points, []);

  // 요약하는 사이에 보관함으로 치운 글에는 남기지 않는다.
  await store.archiveNote(note.id);
  await assert.rejects(store.saveAi(note.id, text, { headline: 'x', points: ['y'], model: 'm' }), { code: 'ENOENT' });
});

test('글 목록은 바뀐 글만 다시 읽고, 고친 글·메타·일정·명단은 바로 따라간다', async (t) => {
  const { dir, store } = await setup(t);
  const a = await store.createNote({ date: '2026-12-01', text: '회의 안내\n12월 15일 15시 학년 협의회\n홍길동 드림' });
  const b = await store.createNote({ date: '2026-12-02', text: '두 번째 글' });
  const first = await store.listNotes(2026, 12);
  assert.deepEqual(first.map((n) => n.id), [a.id, b.id]);
  assert.equal(first[0].found, 1);
  assert.deepEqual([first[0].sender, first[0].dept], ['홍길동', null]); // 명단이 없으면 부서는 모름
  // 두 번 읽어도 같고, 돌려준 것을 고쳐도 다음 목록에 묻어나지 않는다.
  first[0].title = '바꿔 봄';
  first[0].points.push('x');
  const again = await store.listNotes(2026, 12);
  assert.equal(again[0].title, a.title);
  assert.deepEqual(again[0].points, []);
  // 탐색기에서 글을 고치면(크기·시각이 바뀜) 글에서 찾은 날짜가 따라 바뀐다.
  assert.equal(again[1].found, 0);
  await fs.writeFile(path.join(dir, ...b.id.split('/')), '두 번째 글\n12월 20일 14시 교과 협의회가 있습니다');
  assert.equal((await store.listNotes(2026, 12))[1].found, 1);
  // 메타(제목)를 고치면 따라간다.
  await store.updateNote(b.id, { title: '새 제목' });
  assert.equal((await store.listNotes(2026, 12))[1].title, '새 제목');
  // 그 글에서 일정을 넣으면 찾은 날짜 수가 줄고, 지우면 돌아온다.
  const ev = await store.addEvent({ date: '2026-12-15', time: '15:00', title: '학년 협의회', noteId: a.id });
  assert.equal((await store.listNotes(2026, 12))[0].found, 0);
  await store.removeEvent(ev.id);
  assert.equal((await store.listNotes(2026, 12))[0].found, 1);
  // 학기 명단이 생기면 보낸 사람·부서가 붙는다.
  await store.depts.saveTerm({ name: '2학기', start: '2026-08-16', roster: '교무부: 홍길동' });
  const withDept = await store.listNotes(2026, 12);
  assert.deepEqual([withDept[0].sender, withDept[0].dept], ['홍길동', '교무부']);
  // 지운 글은 목록에서 빠진다.
  await fs.rm(path.join(dir, ...b.id.split('/')));
  assert.deepEqual((await store.listNotes(2026, 12)).map((n) => n.id), [a.id]);
  await fs.rm(path.join(dir, '2026', '12'), { recursive: true });
  assert.deepEqual(await store.listNotes(2026, 12), []);
});
