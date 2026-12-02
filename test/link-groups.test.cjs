const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../electron/store.cjs');

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = createStore(root);
  const add = (name, group) => store.addLink({ name, url: `${encodeURIComponent(name)}.example.com`, group });
  const file = () => fs.readFile(path.join(root, '_앱데이터', '즐겨찾기.json'), 'utf8').then(JSON.parse);
  const shape = async () => {
    const [links, groups] = await Promise.all([store.listLinks(), store.listLinkGroups()]);
    return [links.filter((l) => !l.group).map((l) => l.name).join(''), ...groups.map((g) => `${g.name}${g.closed ? '(접힘)' : ''}:${links.filter((l) => l.group === g.name).map((l) => l.name).join('')}`)];
  };
  return { root, store, add, file, shape };
}

test('묶음이 없으면 예전과 같고, 묶음을 만들어 즐겨찾기를 넣는다', async (t) => {
  const { store, add, file, shape } = await setup(t);
  await add('가'); await add('나'); await add('다');
  assert.deepEqual(await store.listLinkGroups(), []);
  assert.deepEqual(await shape(), ['가나다']);
  assert.equal(await store.addLinkGroup('  업무  '), '업무');
  await store.addLinkGroup('구매');
  await assert.rejects(store.addLinkGroup('업무'), /이미 있는 묶음/);
  await assert.rejects(store.addLinkGroup('   '), /이름을 적어/);
  const na = (await store.listLinks()).find((l) => l.name === '나');
  await store.setLinkGroup(na.id, '구매');
  await add('라', '업무'); // 추가하면서 묶음 고르기
  await add('마', '수업'); // 없는 묶음이면 새로 만든다
  assert.deepEqual(await shape(), ['가다', '업무:라', '구매:나', '수업:마']);
  const saved = await file();
  assert.deepEqual(saved.groups.map((g) => g.name), ['업무', '구매', '수업']);
  assert.equal(saved.links.find((l) => l.name === '나').group, '구매');
});

test('같은 묶음 안에서만 앞뒤로 옮기고, 끌어다 놓으면 놓은 곳의 묶음으로 간다', async (t) => {
  const { store, add, shape } = await setup(t);
  await add('가'); await add('나', '업무'); await add('다'); await add('라', '업무'); await add('마', '업무');
  const id = async (name) => (await store.listLinks()).find((l) => l.name === name).id;
  await store.moveLink(await id('라'), -1); // 사이의 '다'(묶음 밖)는 건너뛴다
  assert.deepEqual(await shape(), ['가다', '업무:라나마']);
  await store.moveLink(await id('라'), -1); // 묶음의 맨 앞이면 그대로
  assert.deepEqual(await shape(), ['가다', '업무:라나마']);
  await store.placeLinkNear(await id('가'), await id('나'), true); // 업무의 '나' 뒤로
  assert.deepEqual(await shape(), ['다', '업무:라나가마']);
  await store.placeLinkNear(await id('마'), await id('다'), false); // 묶음 밖 '다' 앞으로
  assert.deepEqual(await shape(), ['마다', '업무:라나가']);
  await store.setLinkGroup(await id('라'), ''); // 묶음 밖으로
  assert.deepEqual(await shape(), ['마다라', '업무:나가']);
  await assert.rejects(store.placeLinkNear(await id('나'), '없는 것', true), /찾을 수 없습니다/);
});

test('묶음 이름 바꾸기·순서·접기, 지우면 안의 즐겨찾기는 남고 되돌린다', async (t) => {
  const { store, add, shape } = await setup(t);
  await add('가', '업무'); await add('나', '구매'); await add('다', '업무');
  await store.renameLinkGroup('업무', '학교 업무');
  await assert.rejects(store.renameLinkGroup('구매', '학교 업무'), /이미 있는 묶음/);
  await store.moveLinkGroup('구매', -1);
  await store.setLinkGroupClosed('학교 업무', true);
  assert.deepEqual(await shape(), ['', '구매:나', '학교 업무(접힘):가다']);
  const removed = await store.removeLinkGroup('학교 업무');
  assert.deepEqual([removed.index, removed.closed, removed.ids.length], [1, true, 2]);
  assert.deepEqual(await shape(), ['가다', '구매:나']);
  await store.restoreLinkGroup(removed);
  assert.deepEqual(await shape(), ['', '구매:나', '학교 업무(접힘):가다']);
});

test('지운 즐겨찾기를 되돌리면 묶음도 돌아오고, 고치면서 묶음을 바꾼다', async (t) => {
  const { store, add, shape } = await setup(t);
  const a = await add('가', '업무');
  await add('나');
  const removed = await store.removeLink(a.id);
  await store.removeLinkGroup('업무');
  await store.addLink(removed); // 되돌리기: 없어진 묶음도 다시 만든다
  assert.deepEqual(await shape(), ['나', '업무:가']);
  const changed = await store.updateLink(a.id, { name: '가2', url: 'ga.example.com', group: '' });
  assert.equal(changed.group, undefined);
  await store.updateLink(a.id, { name: '가3', url: 'ga.example.com' }); // group을 안 주면 그대로
  const nb = (await store.listLinks()).find((l) => l.name === '나');
  await store.updateLink(nb.id, { name: '나', url: nb.url, group: '구매' });
  assert.deepEqual(await shape(), ['가3', '업무:', '구매:나']);
});

test('손으로 고쳐 목록에 없는 묶음을 가리켜도 묶음으로 보여 준다', async (t) => {
  const { root, store } = await setup(t);
  await fs.mkdir(path.join(root, '_앱데이터'), { recursive: true });
  await fs.writeFile(path.join(root, '_앱데이터', '즐겨찾기.json'), JSON.stringify({ version: 1, links: [{ id: '00000000-0000-4000-8000-000000000001', name: '가', url: 'https://a.example.com/', group: '수업' }], groups: [{ name: '업무', closed: true }, { name: 7 }] }));
  assert.deepEqual(await store.listLinkGroups(), [{ name: '업무', closed: true }, { name: '수업', closed: false }]);
});
