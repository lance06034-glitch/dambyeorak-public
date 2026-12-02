import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeLinks } from '../src/links.mjs';

const L = (name, group) => ({ id: name, name, ...(group ? { group } : {}) });

test('묶음 밖 먼저, 묶음 순서대로 놓고, 숫자 키 순서는 펼친 것만 센다', () => {
  const links = [L('가'), L('나', '구매'), L('다', '업무'), L('라'), L('마', '업무')];
  const { loose, sections, visible } = arrangeLinks(links, [{ name: '업무', closed: false }, { name: '구매', closed: true }]);
  assert.deepEqual(loose.map((l) => l.name), ['가', '라']);
  assert.deepEqual(sections.map((s) => `${s.name}:${s.links.map((l) => l.name).join('')}:${s.closed}`), ['업무:다마:false', '구매:나:true']);
  assert.deepEqual(visible.map((l) => l.name), ['가', '라', '다', '마']);
});

test('묶음이 없으면 저장된 순서 그대로, 모르는 묶음은 묶음 밖으로', () => {
  const links = [L('가'), L('나', '없는 묶음'), L('다')];
  assert.deepEqual(arrangeLinks(links).visible.map((l) => l.name), ['가', '나', '다']);
  assert.deepEqual(arrangeLinks(links, []).sections, []);
});
