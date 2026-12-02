const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runBackup, folderFor, isBackup, assertApart } = require('../electron/backup.cjs');
const { createStore } = require('../electron/store.cjs');

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, '담벼락기록');
  const dir = path.join(base, '담벼락백업');
  const put = (rel, text, time) => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
    if (time) fs.utimesSync(full, new Date(time), new Date(time));
    return full;
  };
  const run = (extra = {}) => runBackup({ root, dir, computer: 'PC1', make: true, now: new Date(2026, 10, 25, 9), ...extra });
  const home = path.join(dir, '담벼락기록 (PC1)');
  const latest = (rel) => path.join(home, '최신', rel);
  const old = (day, rel) => path.join(home, '이전', day, rel);
  return { base, root, dir, put, run, home, latest, old };
}

// 폴더 안의 모든 파일과 내용
function tree(dir) {
  return Object.fromEntries(fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((i) => i.isFile())
    .map((i) => path.join(i.parentPath, i.name))
    .sort()
    .map((f) => [path.relative(dir, f), `${fs.readFileSync(f, 'utf8')}@${fs.statSync(f).mtimeMs}`]));
}

test('기록을 그대로 복사하고, 기록 폴더는 건드리지 않는다', async (t) => {
  const { root, put, run, home, latest } = setup(t);
  put('2026/11/2026-11-25_회의.md', '회의 내용');
  put('_앱데이터/일정.json', '{}');
  put('_파일함/사진/a.jpg', 'x'.repeat(5000));
  const before = tree(root);
  const r = await run();
  assert.deepEqual([r.total, r.copied, r.moved, r.failed], [3, 3, 0, 0]);
  assert.deepEqual(tree(root), before);
  assert.deepEqual(Object.keys(tree(latest(''))), Object.keys(before));
  assert.equal(fs.readFileSync(latest('2026/11/2026-11-25_회의.md'), 'utf8'), '회의 내용');
  assert.match(fs.readFileSync(path.join(home, '읽어 주세요.txt'), 'utf8'), /되살리려면/);
});

test('바뀐 것만 복사하고 옛것은 이전 폴더에 남긴다', async (t) => {
  const { put, run, latest, old } = setup(t);
  put('a.md', '처음', '2026-11-20');
  put('b.md', '그대로', '2026-11-20');
  await run();
  assert.equal((await run()).copied, 0);
  put('a.md', '고침', '2026-11-25');
  const r = await run({ now: new Date(2026, 10, 26, 9) });
  assert.deepEqual([r.copied, r.moved], [1, 0]);
  assert.equal(fs.readFileSync(latest('a.md'), 'utf8'), '고침');
  assert.equal(fs.readFileSync(old('2026-11-26', 'a.md'), 'utf8'), '처음');
  put('a.md', '또 고침', '2026-11-26');
  await run({ now: new Date(2026, 10, 26, 18) });
  assert.equal(fs.readFileSync(old('2026-11-26', 'a (2).md'), 'utf8'), '고침');
});

test('지우거나 옮긴 글도 백업에서 사라지지 않는다', async (t) => {
  const { root, put, run, latest, old } = setup(t);
  put('2026/11/a.md', '치울 글');
  put('b.md', '남는 글');
  await run();
  fs.mkdirSync(path.join(root, '_보관함'));
  fs.renameSync(path.join(root, '2026', '11', 'a.md'), path.join(root, '_보관함', 'a.md'));
  const r = await run();
  assert.deepEqual([r.copied, r.moved], [1, 1]);
  assert.equal(fs.readFileSync(latest('_보관함/a.md'), 'utf8'), '치울 글');
  assert.equal(fs.existsSync(latest('2026/11/a.md')), false);
  assert.equal(fs.readFileSync(old('2026-11-25', '2026/11/a.md'), 'utf8'), '치울 글');
});

test('저장 폴더가 비었거나 없으면 백업을 건드리지 않는다', async (t) => {
  const { root, put, run, home, base } = setup(t);
  put('a.md', '글');
  await run();
  const before = tree(home);
  fs.renameSync(root, path.join(base, '잃어버림'));
  await assert.rejects(run(), /저장 폴더를 찾을 수 없어/);
  fs.mkdirSync(root);
  await assert.rejects(run(), /파일이 없어/);
  assert.deepEqual(tree(home), before);
});

test('고른 폴더가 없으면 만들지 않고 알려 준다', async (t) => {
  const { dir, put, run } = setup(t);
  put('a.md', '글');
  await assert.rejects(run({ make: false }), /USB나 드라이브/);
  assert.equal(fs.existsSync(dir), false);
});

test('다른 PC나 다른 저장 폴더의 백업과 섞지 않는다', async (t) => {
  const { base, dir, put, run, latest } = setup(t);
  put('a.md', '1번 PC');
  await run();
  await run({ computer: 'PC2' });
  const other = path.join(base, '다른 곳', '담벼락기록');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'z.md'), '다른 기록');
  const r = await run({ root: other });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['담벼락기록 (PC1)', '담벼락기록 (PC1) 2', '담벼락기록 (PC2)']);
  assert.equal(r.folder, path.join(dir, '담벼락기록 (PC1) 2'));
  assert.equal(fs.readFileSync(latest('a.md'), 'utf8'), '1번 PC');
  assert.equal((await run()).copied, 0); // 처음 것을 다시 찾아 쓴다.
});

test('저장 폴더와 백업 폴더가 겹치면 하지 않는다', async (t) => {
  const { base, root, put, run } = setup(t);
  put('a.md', '글');
  await assert.rejects(run({ dir: path.join(root, '백업') }), /저장 폴더 안/);
  await assert.rejects(run({ dir: base }), /백업 폴더 안/);
  await assert.rejects(run({ dir: root }), /저장 폴더 안/);
  await assertApart(path.join(base, '기록'), path.join(base, '기록2')); // 이름만 비슷한 것은 괜찮다.
  fs.symlinkSync(root, path.join(base, '지름길'), 'junction');
  await assert.rejects(run({ dir: path.join(base, '지름길', '백업') }), /저장 폴더 안/);
});

test('백업 폴더를 저장 폴더로 고르는 것을 알아챈다', async (t) => {
  const { base, dir, put, run, home } = setup(t);
  put('a.md', '글');
  await run();
  assert.equal(await isBackup(path.join(home, '최신')), true);
  assert.equal(await isBackup(home), true);
  assert.equal(await isBackup(dir), false);
  assert.equal(await isBackup(base), false);
  assert.equal(await folderFor(home), dir);
  assert.equal(await folderFor(dir), dir);
  assert.equal(await folderFor(base), dir);
});

test('임시 파일과 바로 가기 폴더는 건너뛰고, 복사하다 만 조각은 치운다', async (t) => {
  const { base, root, put, run, latest } = setup(t);
  put('a.md', '글');
  put('일정.json.0f8fad5b-d9cb-469f-a165-70867728950e.tmp', '쓰는 중');
  put('~$문서.docx', '잠금');
  const outside = path.join(base, '바깥');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, '비밀.txt'), '바깥 파일');
  fs.symlinkSync(outside, path.join(root, '연결'), 'junction');
  assert.equal((await run()).total, 1);
  fs.writeFileSync(`${latest('b.md')}.담벼락복사중-0a1b2c3d`, '조각');
  const r = await run();
  assert.equal(r.moved, 0);
  assert.deepEqual(Object.keys(tree(latest(''))), ['a.md']);
});

test('읽기 전용 파일도 백업하고 다음에 바꿀 수 있다', async (t) => {
  const { put, run, latest, old } = setup(t);
  const file = put('a.md', '처음', '2026-11-20');
  fs.chmodSync(file, 0o444);
  await run();
  fs.chmodSync(file, 0o666);
  put('a.md', '다음 것', '2026-11-25');
  assert.equal((await run()).failed, 0);
  assert.equal(fs.readFileSync(latest('a.md'), 'utf8'), '다음 것');
  assert.equal(fs.readFileSync(old('2026-11-25', 'a.md'), 'utf8'), '처음');
});

test('최신 폴더를 복사해 저장 폴더로 쓰면 글과 일정이 그대로 보인다', async (t) => {
  const { base, root, run, latest } = setup(t);
  const store = createStore(root);
  const note = await store.createNote({ date: '2026-11-25', text: '체험학습 안내\n버스 시간 9시' });
  await store.addEvent({ date: '2026-11-26', time: '10:00', title: '체험학습' });
  const gone = await store.createNote({ date: '2026-11-24', text: '치울 글' });
  await store.archiveNote(gone.id);
  await run();
  const copy = path.join(base, '되살림');
  fs.cpSync(latest(''), copy, { recursive: true });
  const again = createStore(copy);
  assert.equal((await again.readNote(note.id)).text, '체험학습 안내\n버스 시간 9시');
  assert.equal((await again.listEvents())[0].title, '체험학습');
  assert.equal((await again.listArchived()).list.length, 1);
});
