const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../electron/store.cjs');

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), '바로가기-'));
  t.after(() => Promise.all([fs.rm(root, { recursive: true, force: true }), fs.rm(outside, { recursive: true, force: true })]));
  await fs.mkdir(path.join(outside, '학년 공유'));
  await fs.writeFile(path.join(outside, '공문 양식.hwp'), 'x');
  await fs.writeFile(path.join(outside, '출결 정리.bat'), '@echo off');
  return { store: createStore(root), outside };
}

test('폴더·파일·프로그램을 즐겨찾기에 넣고 종류와 이름을 정한다', async (t) => {
  const { store, outside } = await setup(t);
  const folder = await store.addLink({ path: path.join(outside, '학년 공유') });
  const file = await store.addLink({ path: `"${path.join(outside, '공문 양식.hwp')}"` }); // 탐색기 '경로로 복사'는 따옴표가 붙는다
  const program = await store.addLink({ name: '출결', path: path.join(outside, '출결 정리.bat') });
  assert.deepEqual([folder.kind, folder.name], ['folder', '학년 공유']);
  assert.deepEqual([file.kind, file.name, file.path], ['file', '공문 양식', path.join(outside, '공문 양식.hwp')]);
  assert.deepEqual([program.kind, program.name], ['program', '출결']);
  const web = await store.addLink({ url: 'naver.com' });
  assert.deepEqual((await store.listLinks()).map((l) => l.name), ['학년 공유', '공문 양식', '출결', 'naver.com']);
  assert.deepEqual(await store.linkTarget(folder.id), { name: '학년 공유', path: path.join(outside, '학년 공유'), kind: 'folder' });
  assert.deepEqual(await store.linkTarget(web.id), { name: 'naver.com', url: 'https://naver.com/' });
  await assert.rejects(store.linkUrl(folder.id), /홈페이지 즐겨찾기가 아닙니다/);
});

test('같은 경로, 없는 경로, 전체 경로가 아닌 것은 받지 않는다', async (t) => {
  const { store, outside } = await setup(t);
  await store.addLink({ path: path.join(outside, '학년 공유') });
  await assert.rejects(store.addLink({ path: path.join(outside, '학년 공유').toUpperCase() }), /이미 있는 바로 가기/);
  await assert.rejects(store.addLink({ path: path.join(outside, '없는 폴더') }), /찾을 수 없습니다/);
  await assert.rejects(store.addLink({ path: '업무\양식' }), /전체 경로/);
  await assert.rejects(store.addLink({ path: 'C:' }), /전체 경로/);
});

test('홈페이지를 폴더로 바꾸고, 지운 바로 가기를 되돌린다', async (t) => {
  const { store, outside } = await setup(t);
  const web = await store.addLink({ name: '업무', url: 'neis.go.kr' });
  const changed = await store.updateLink(web.id, { name: '', path: path.join(outside, '학년 공유') });
  assert.deepEqual([changed.name, changed.kind, changed.url], ['학년 공유', 'folder', undefined]);
  const back = await store.updateLink(web.id, { name: '나이스', url: 'neis.go.kr' });
  assert.deepEqual([back.name, back.url, back.path, back.kind], ['나이스', 'https://neis.go.kr/', undefined, undefined]);
  const file = await store.addLink({ path: path.join(outside, '공문 양식.hwp') });
  const removed = await store.removeLink(file.id);
  await store.addLink(removed);
  const again = (await store.listLinks()).find((l) => l.id === file.id);
  assert.deepEqual([again.name, again.kind, again.path], ['공문 양식', 'file', path.join(outside, '공문 양식.hwp')]);
});
