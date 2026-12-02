const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createBoxes, tryOut } = require('../electron/boxes.cjs');
const { placeFor, safeName } = require('../electron/files.cjs');
const { writeAtomic } = require('../electron/store.cjs');

async function setup(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락함-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'root');
  const out = path.join(base, 'out');
  await fs.mkdir(root);
  await fs.mkdir(out);
  return { base, root, out, home: path.join(root, '_파일함'), config: path.join(root, '_앱데이터', '파일함.json'), boxes: createBoxes(root, writeAtomic) };
}
const put = async (file, text = 'x') => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  return file;
};
const names = async (boxes) => (await boxes.list()).map((b) => b.name);
const ids = async (boxes, id) => (await boxes.files(id)).files.map((f) => f.id);
const there = (p) => fs.access(p).then(() => true, () => false);

test('처음에는 기본 파일함 하나가 있고, 마음대로 더 만들 수 있다', async (t) => {
  const { boxes, home, config } = await setup(t);
  assert.deepEqual(await names(boxes), ['파일함']);
  assert.equal(await there(config), false); // 보기만 해서는 아무것도 쓰지 않는다.
  const { id } = await boxes.create({ name: '  수업  자료 ' });
  assert.deepEqual(await names(boxes), ['파일함', '수업 자료']);
  assert.equal(await there(path.join(home, '수업 자료')), true);
  await assert.rejects(boxes.create({ name: '수업 자료' }), /같은 이름/);
  await assert.rejects(boxes.create({ name: ' ' }), /이름을 적어/);
  await assert.rejects(boxes.create({ name: '///' }), /폴더 이름/);
  await boxes.move(id, -1);
  assert.deepEqual(await names(boxes), ['수업 자료', '파일함']);
  await boxes.move(id, -1); // 맨 앞에서는 그대로
  assert.deepEqual(await names(boxes), ['수업 자료', '파일함']);
});

test('다른 파일함의 파일은 기본 파일함에 겹쳐 보이지 않는다', async (t) => {
  const { boxes, home } = await setup(t);
  const { id } = await boxes.create({ name: '사진함' });
  await put(path.join(home, '사진함', 'a.png'));
  await put(path.join(home, '그냥폴더', 'b.txt'));
  assert.deepEqual(await ids(boxes, 'default'), ['그냥폴더/b.txt']);
  assert.deepEqual(await ids(boxes, id), ['a.png']);
});

test('이름을 바꾸면 폴더 이름도 바뀌고, 파일은 그대로 있다', async (t) => {
  const { boxes, home } = await setup(t);
  const { id } = await boxes.create({ name: '처음' });
  await put(path.join(home, '처음', '글.hwp'), '내용');
  assert.deepEqual(await boxes.update(id, { name: '나중', renameFolder: true }), { id, kept: false });
  assert.equal(await fs.readFile(path.join(home, '나중', '글.hwp'), 'utf8'), '내용');
  assert.equal(await there(path.join(home, '처음')), false);
  await boxes.update(id, { name: '표시만 바꾼 이름' });
  assert.deepEqual(await ids(boxes, id), ['글.hwp']);
  assert.equal(await there(path.join(home, '나중')), true);
  // 이미 있는 폴더와 합치거나 덮어쓰지 않는다.
  await put(path.join(home, '겹침', '남의것.txt'));
  await boxes.update(id, { name: '겹침', renameFolder: true });
  assert.deepEqual(await ids(boxes, id), ['글.hwp']);
  assert.equal(await there(path.join(home, '겹침', '남의것.txt')), true);
  assert.equal((await boxes.list()).find((b) => b.id === id).path, path.join(home, '겹침_2'));
  // 기본 파일함은 이름만 바뀐다.
  await boxes.update('default', { name: '잡동사니', renameFolder: true });
  assert.deepEqual(await names(boxes), ['잡동사니', '겹침']);
  assert.equal(await there(home), true);
});

test('규칙대로 골라 보여 준다', async (t) => {
  const { boxes, home } = await setup(t);
  for (const f of ['안내문.hwpx', '작품.png', '공모전/요강.pdf', '공모전/백업/옛날.pdf', '표.xlsx']) await put(path.join(home, f));
  const old = new Date(Date.now() - 40 * 86400000);
  await fs.utimes(path.join(home, '안내문.hwpx'), old, old);
  const see = async (rules) => {
    await boxes.update('default', { rules });
    return (await ids(boxes, 'default')).sort();
  };
  const none = { kinds: [], exts: [], include: [], exclude: [], days: 0, sub: true };
  assert.deepEqual(await see({ ...none, kinds: ['사진'] }), ['작품.png']);
  assert.deepEqual(await see({ ...none, kinds: ['사진'], exts: '.XLSX, *.pdf' }), ['공모전/백업/옛날.pdf', '공모전/요강.pdf', '작품.png', '표.xlsx'].sort());
  assert.deepEqual(await see({ ...none, include: '공모전', exclude: '백업' }), ['공모전/요강.pdf']);
  assert.deepEqual(await see({ ...none, sub: false }), ['안내문.hwpx', '작품.png', '표.xlsx']);
  assert.equal((await see({ ...none, days: 30 })).includes('안내문.hwpx'), false);
  assert.equal((await boxes.files('default')).hidden, 1);
  assert.equal((await see(none)).length, 5);
});

test('넣을 때 규칙대로 하위 폴더를 나누고, 원본과 같은 이름을 지킨다', async (t) => {
  const { boxes, home, out } = await setup(t);
  const file = await put(path.join(out, '계획.hwp'), '원본');
  const { id } = await boxes.create({ name: '정리', place: 'kind', datePrefix: false });
  assert.equal((await boxes.add([file], id)).added[0].file, '문서/계획.hwp');
  assert.equal((await boxes.add([file], id)).added[0].file, '문서/계획_2.hwp');
  await boxes.update(id, { place: 'custom', pattern: '{연도}\\{종류}/묶음', datePrefix: true });
  const r = (await boxes.add([file], id)).added[0].file;
  assert.match(r, /^\d{4}\/문서\/묶음\/\d{4}-\d{2}-\d{2}_계획\.hwp$/);
  assert.equal(await fs.readFile(file, 'utf8'), '원본');
  assert.equal(await there(path.join(home, '정리', ...r.split('/'))), true);
  await assert.rejects(boxes.update(id, { place: 'custom', pattern: '{없는것}' }), /쓸 수 없는 낱말/);
  await assert.rejects(boxes.update(id, { place: 'custom', pattern: '{연도' }), /괄호/);
  await assert.rejects(boxes.update(id, { place: 'custom', pattern: ' ' }), /적어/);
});

test('하위 폴더 규칙으로 파일함 밖에 나갈 수 없다', async (t) => {
  const now = new Date(2026, 10, 25);
  const at = (pattern, name = 'a.hwp') => placeFor({ place: 'custom', pattern }, { name, isDir: false }, now);
  assert.deepEqual(at('../../밖'), ['밖']);
  assert.deepEqual(at('C:\\Windows\\{월}'), ['C', 'Windows', '11']);
  assert.deepEqual(at('{연도}/{월}/{일}/{확장자}'), ['2026', '11', '25', 'hwp']);
  assert.deepEqual(at('con/{종류}.'), ['con_', '문서']);
  assert.deepEqual(['..', '.', ' . ', 'a/b', 'nul', '정상'].map(safeName), ['', '', '', 'a b', 'nul_', '정상']);
  // 하위 폴더가 바로 가기여도 밖에는 쓰지 않는다.
  const { boxes, home, out, base } = await setup(t);
  const file = await put(path.join(out, 'x.hwp'));
  const target = path.join(base, 'elsewhere');
  await fs.mkdir(target);
  await fs.mkdir(home, { recursive: true });
  await fs.symlink(target, path.join(home, '문서'), 'junction');
  await boxes.update('default', { place: 'kind' });
  const r = await boxes.add([file], 'default');
  assert.deepEqual(r.added, []);
  assert.match(r.failed[0].message, /밖을 가리킵니다/);
  assert.deepEqual(await fs.readdir(target), []);
});

test('파일함을 정하지 않고 놓으면 자동 규칙에 맞는 곳에 넣는다', async (t) => {
  const { boxes, out } = await setup(t);
  await boxes.create({ name: '사진함', rules: { kinds: ['사진'] }, auto: true });
  await boxes.create({ name: '공문함', rules: { include: ['공문'], exts: ['hwp'] }, auto: true });
  await boxes.create({ name: '조건 없음', auto: true }); // 조건이 없으면 자동으로 받지 않는다.
  await boxes.create({ name: '꺼 둔 표', rules: { kinds: ['표'] }, auto: false });
  const files = [];
  for (const n of ['a.jpg', '공문 1.hwp', '공문.pdf', '계획.hwp', 'b.xlsx']) files.push(await put(path.join(out, n)));
  const { added } = await boxes.add(files);
  assert.ok(added.every((a) => a.hidden === false));
  const photo = (await boxes.list()).find((b) => b.name === '사진함').id;
  assert.equal((await boxes.add([await put(path.join(out, '직접.hwp'))], photo)).added[0].hidden, true); // 직접 넣으면 들어가되 숨겨진다고 알린다.
  assert.deepEqual(Object.fromEntries(added.map((a) => [a.file, a.boxName])), { 'a.jpg': '사진함', '공문 1.hwp': '공문함', '공문.pdf': '파일함', '계획.hwp': '파일함', 'b.xlsx': '파일함' });
});

test('이미 있는 폴더를 연결할 수 있고, 없애도 파일은 남으며 되돌릴 수 있다', async (t) => {
  const { boxes, out, home } = await setup(t);
  await put(path.join(out, '자료', '가.pdf'));
  const linked = path.join(out, '자료');
  const { id } = await boxes.create({ name: '연결', outside: linked });
  assert.deepEqual(await ids(boxes, id), ['가.pdf']);
  assert.equal((await boxes.list()).find((b) => b.id === id).outside, true);
  await assert.rejects(boxes.create({ name: '또 연결', outside: linked }), /이미 다른 파일함/);
  await assert.rejects(boxes.create({ name: '없는 곳', outside: path.join(out, '없음') }), /찾을 수 없습니다/);
  await boxes.update(id, { name: '이름만', renameFolder: true }); // 연결한 폴더의 이름은 바꾸지 않는다.
  assert.equal(await there(path.join(linked, '가.pdf')), true);
  await boxes.remove(id);
  assert.deepEqual(await names(boxes), ['파일함']);
  assert.equal(await there(path.join(linked, '가.pdf')), true);
  await boxes.restore(id);
  assert.deepEqual(await names(boxes), ['파일함', '이름만']);
  await assert.rejects(boxes.remove('default'), /없앨 수 없습니다/);
  await fs.rm(linked, { recursive: true });
  assert.equal((await boxes.files(id)).missing, true);
  // 안에 만든 파일함을 없애면 기본 파일함의 하위 폴더로 다시 보인다.
  const inner = await boxes.create({ name: '안쪽' });
  await put(path.join(home, '안쪽', '나.txt'));
  assert.deepEqual(await ids(boxes, 'default'), []);
  await boxes.remove(inner.id);
  assert.deepEqual(await ids(boxes, 'default'), ['안쪽/나.txt']);
});

test('깨진 설정은 덮어쓰지 않고, 이상한 항목은 무시한다', async (t) => {
  const { boxes, config, home } = await setup(t);
  await put(config, '{ 깨짐');
  await assert.rejects(boxes.list(), /읽을 수 없습니다/);
  await assert.rejects(boxes.create({ name: '새것' }), /읽을 수 없습니다/);
  assert.equal(await fs.readFile(config, 'utf8'), '{ 깨짐');
  const odd = { id: 'x', name: '탈출', inside: '../..' };
  await put(config, JSON.stringify({ version: 1, boxes: [odd, { id: 'y', name: '정상', inside: '정상', place: 'custom', pattern: '{나쁨}' }] }));
  assert.deepEqual(await names(boxes), ['파일함', '정상']);
  await assert.rejects(boxes.files('x'), /찾을 수 없습니다/);
  assert.equal((await boxes.list())[1].place, 'none');
  await boxes.create({ name: '추가' });
  const saved = JSON.parse(await fs.readFile(config, 'utf8')).boxes;
  assert.ok(saved.some((b) => b.id === 'x')); // 모르는 항목도 파일에서는 지우지 않는다.
  assert.equal(await there(path.join(home, '추가')), true);
});

test('숨긴 파일을 이유와 함께 볼 수 있다', async (t) => {
  const { boxes, home } = await setup(t);
  for (const f of ['작품.png', '계획.hwp', '임시 작품.png']) await put(path.join(home, f));
  await boxes.update('default', { rules: { kinds: ['사진'], exclude: '임시' } });
  assert.deepEqual((await boxes.files('default')).hiddenFiles, []);
  const r = await boxes.files('default', true);
  assert.deepEqual(r.files.map((f) => f.id), ['작품.png']);
  assert.deepEqual(Object.fromEntries(r.hiddenFiles.map((f) => [f.id, f.why])), { '계획.hwp': '문서 파일은 모으지 않습니다', '임시 작품.png': '빼기로 한 말(임시)이 들어 있습니다' });
});

test('저장하기 전에 파일 이름으로 시험해 볼 수 있다', () => {
  const now = new Date(2026, 10, 25);
  const photo = { rules: { kinds: ['사진'], include: '', exclude: '임시' }, place: 'month', auto: true };
  assert.deepEqual(tryOut(photo, '작품.JPG', now), { visible: true, why: null, kind: '사진', path: '2026 › 11월 › 작품.JPG', takes: true });
  assert.deepEqual(tryOut(photo, '계획.hwp', now), { visible: false, why: '문서 파일은 모으지 않습니다', kind: '문서', path: '2026 › 11월 › 계획.hwp', takes: false });
  assert.match(tryOut(photo, '임시.png', now).why, /임시/);
  assert.match(tryOut({ rules: { include: '공모전' } }, '요강.pdf', now).why, /공모전/);
  assert.equal(tryOut({ rules: { sub: false }, place: 'kind' }, 'a.pdf', now).visible, false);
  assert.equal(tryOut({ place: 'none', datePrefix: true }, 'C:\\폴더\\a.pdf', now).path, '2026-11-25_a.pdf');
  assert.equal(tryOut({ auto: true }, 'a.pdf', now).takes, false);
  assert.throws(() => tryOut({}, '  '), /적어/);
  assert.throws(() => tryOut({ place: 'custom', pattern: '' }, 'a.pdf'), /적어/);
});

test('동시에 바꿔도 잃어버리지 않는다', async (t) => {
  const { boxes } = await setup(t);
  await Promise.all(Array.from({ length: 12 }, (_, i) => boxes.create({ name: `함${i}` })));
  assert.equal((await boxes.list()).length, 13);
});
