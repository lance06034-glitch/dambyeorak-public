const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createFileBox, kindOf, isRunnable } = require('../electron/files.cjs');

async function setup(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락파일-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'root');
  const out = path.join(base, 'out');
  await fs.mkdir(root);
  await fs.mkdir(out);
  return { base, root, out, box: createFileBox(path.join(root, '_파일함')) };
}
const put = async (file, text = 'x') => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
};

test('폴더에 넣은 파일을 하위 폴더까지 경로별로 보여 준다', async (t) => {
  const { box } = await setup(t);
  assert.deepEqual(await box.list(), { files: [], more: false, hidden: 0, missing: true, hiddenFiles: [] }); // 아직 폴더가 없어도 오류가 아니다.
  await put(path.join(box.dir, '안내.hwpx'));
  await put(path.join(box.dir, '공모전', '2026', '포스터.png'));
  await put(path.join(box.dir, '공모전', '요강.pdf'));
  for (const junk of ['~$안내.hwpx', '.숨김', 'desktop.ini', 'Thumbs.db', '받는중.crdownload']) await put(path.join(box.dir, junk));
  const { files } = await box.list();
  assert.deepEqual(files.map((f) => [f.folder, f.name, f.kind]), [['', '안내.hwpx', '문서'], ['공모전', '요강.pdf', '문서'], ['공모전/2026', '포스터.png', '사진']]);
  assert.equal(files[2].id, '공모전/2026/포스터.png');
  assert.equal(files[0].size, 1);
});

test('파일함 밖의 파일은 가리킬 수 없다', async (t) => {
  const { box, root, out } = await setup(t);
  await put(path.join(box.dir, 'a', 'b.txt'));
  await put(path.join(root, '밖.txt'));
  await put(path.join(out, 'secret.txt'));
  assert.equal(await box.resolve('a/b.txt'), path.join(box.dir, 'a', 'b.txt'));
  for (const id of ['', '..', '../밖.txt', 'a/../../밖.txt', 'a\\..\\..\\밖.txt', path.join(root, '밖.txt'), 'C:/Windows/win.ini', 'a/./b.txt', 'a//b.txt', '없음.txt', 'a/b.txt:stream', null, {}]) {
    await assert.rejects(box.resolve(id), /찾을 수 없습니다/, String(id));
  }
  await fs.symlink(out, path.join(box.dir, '링크'), 'junction');
  await assert.rejects(box.resolve('링크/secret.txt'), /찾을 수 없습니다/);
  assert.deepEqual((await box.list()).files.map((f) => f.id), ['a/b.txt']);
});

test('넣을 때는 복사만 하고, 같은 이름을 덮어쓰지 않는다', async (t) => {
  const { box, out } = await setup(t);
  const file = path.join(out, '보고서.docx');
  await put(file, '처음');
  assert.deepEqual(await box.add([file]), { added: ['보고서.docx'], failed: [] });
  await put(file, '두번째');
  assert.deepEqual((await box.add([file])).added, ['보고서_2.docx']);
  assert.equal(await fs.readFile(path.join(box.dir, '보고서.docx'), 'utf8'), '처음');
  assert.equal(await fs.readFile(path.join(box.dir, '보고서_2.docx'), 'utf8'), '두번째');
  assert.equal(await fs.readFile(file, 'utf8'), '두번째'); // 원본은 그대로
});

test('폴더째 넣을 수 있고, 잘못된 것은 나머지를 막지 않는다', async (t) => {
  const { box, root, out } = await setup(t);
  await put(path.join(out, '자료', '안쪽', '표.xlsx'));
  await put(path.join(out, '하나.txt'));
  const r = await box.add([path.join(out, '자료'), path.join(out, '없는 파일.txt'), '상대경로.txt', root, path.join(out, '하나.txt'), path.join(box.dir, '하나.txt')]);
  assert.deepEqual(r.added, ['자료', '하나.txt']);
  assert.deepEqual(r.failed.map((f) => f.name), ['없는 파일.txt', '상대경로.txt', path.basename(root), '하나.txt']);
  assert.deepEqual((await box.list()).files.map((f) => f.id), ['하나.txt', '자료/안쪽/표.xlsx']);
  await assert.rejects(box.add([]), /없습니다/);
});

test('프로그램으로 실행되는 파일을 구분하고 종류를 나눈다', () => {
  for (const n of ['a.exe', 'A.BAT', 'x.lnk', 'y.url', 'z.ps1', 'p.py', 'q.pdf.exe', 'r.exe. ']) assert.equal(isRunnable(n), true, n);
  for (const n of ['a.hwp', 'b.pdf', 'c.png', 'exe', 'd.exe.txt']) assert.equal(isRunnable(n), false, n);
  assert.deepEqual(['a.HWP', 'b.csv', 'c.pptx', 'd.JPG', 'e.fcstd', 'f.mp4', 'g.zip', 'h.xyz', '이름만'].map(kindOf), ['문서', '표', '발표', '사진', '도면·3D', '영상·소리', '압축', '기타', '기타']);
});
