const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSnippets, copyName, DEFAULTS } = require('../electron/snippets.cjs');
const { writeAtomic } = require('../electron/store.cjs');

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return { root, s: createSnippets(root, writeAtomic) };
}

test('처음에는 기본 문구를 보여 주고, 고치기 전에는 파일을 만들지 않는다', async (t) => {
  const { root, s } = await setup(t);
  const items = await s.list();
  assert.equal(items.length, DEFAULTS.length);
  assert.deepEqual([...new Set(items.map((i) => i.group))], ['쿨메신저', '공문 양식', '담임 양식', '문서 양식']);
  assert.deepEqual(items.filter((i) => i.group === '공문 양식').map((i) => i.name), ['일반 공문', '품의', '출결 공문']);
  assert.deepEqual(items.filter((i) => i.group === '담임 양식').map((i) => i.name), ['알림장', '결석 확인 연락', '결석 서류 안내', '상담 기록']);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.equal(items.some((i) => i.id.endsWith('000000000013')), false); // 예전 기본 문구 번호는 다시 쓰지 않는다
  await assert.rejects(fs.access(path.join(root, '_앱데이터', '문구.json')));
});

test('예전 파일의 담임 양식은 공문 양식으로 한 번만 옮기고, 학급 관리 양식을 그 뒤에 더한다', async (t) => {
  const { root, s } = await setup(t);
  const file = path.join(root, '_앱데이터', '문구.json');
  const old = [
    { id: DEFAULTS[0].id, group: '쿨메신저', name: '인사', body: '안녕하세요' },
    { id: '00000000-0000-4000-a000-000000000006', group: '공문 양식', name: '일반 공문', body: '고친 공문' },
    { id: '00000000-0000-4000-a000-000000000008', group: '담임 양식', name: '출결 공문', body: '고친 출결' },
    { id: '11111111-1111-4111-8111-111111111111', group: '담임 양식', name: '내가 만든 공문', body: '내 공문' },
    { id: '00000000-0000-4000-a000-000000000009', group: '문서 양식', name: '가정통신문', body: '통신문' },
  ];
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ version: 1, items: old }));
  const items = await s.list();
  assert.deepEqual(items.map((i) => `${i.group}:${i.name}`), [
    '쿨메신저:인사', '공문 양식:일반 공문', '공문 양식:출결 공문', '공문 양식:내가 만든 공문',
    '담임 양식:알림장', '담임 양식:결석 확인 연락', '담임 양식:결석 서류 안내', '담임 양식:상담 기록',
    '문서 양식:가정통신문',
  ]);
  assert.equal(items.find((i) => i.name === '출결 공문').body, '고친 출결'); // 고친 내용은 그대로
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(saved.version, 2);
  assert.equal(saved.items.length, 9);
  // 새로 만든 담임 양식은 다시 옮기지 않는다
  await s.put({ group: '담임 양식', name: '학급 규칙', body: '1. 서로 존중하기' });
  const again = await s.list();
  assert.equal(again.length, 10);
  assert.equal(again.find((i) => i.name === '학급 규칙').group, '담임 양식');
});

test('문구를 더하고 고치고 지운 뒤 되돌린다', async (t) => {
  const { root, s } = await setup(t);
  const made = await s.put({ group: '학년', body: '내일 {준비물=실내화} 챙겨 오세요.\n둘째 줄' });
  assert.deepEqual([made.name, made.group], ['내일 {준비물=실내화} 챙겨 오세요.', '학년']);
  const saved = JSON.parse(await fs.readFile(path.join(root, '_앱데이터', '문구.json'), 'utf8'));
  assert.equal(saved.items.length, DEFAULTS.length + 1);
  assert.ok(saved.items.every((i) => !('seed' in i)));
  const fixed = await s.put({ id: made.id, name: '준비물 안내', group: '학년', body: '준비물: {준비물}' });
  assert.deepEqual([fixed.name, fixed.body], ['준비물 안내', '준비물: {준비물}']);
  const seedFixed = await s.put({ ...DEFAULTS[1], body: '확인했습니다!' });
  assert.equal(seedFixed.body, '확인했습니다!');
  const removed = await s.remove(made.id);
  assert.equal((await s.list()).some((i) => i.id === made.id), false);
  await s.put(removed);
  const all = await s.list();
  const at = all.findIndex((i) => i.id === made.id);
  assert.deepEqual([all[at].name, at], ['준비물 안내', removed.index]);
  await assert.rejects(s.put({ body: '   ' }), /내용을 적어/);
});

test('한글 양식 파일을 넣고, 사본 이름은 날짜를 붙이고 겹치면 번호를 붙인다', async (t) => {
  const { root, s } = await setup(t);
  const form = path.join(root, '가정통신문 양식.hwp');
  await fs.writeFile(form, 'x');
  const item = await s.put({ file: `"${form}"` });
  assert.deepEqual([item.name, item.file, item.group], ['가정통신문 양식', form, '쿨메신저']);
  await assert.rejects(s.put({ file: path.join(root, '없는.hwp') }), /찾을 수 없습니다/);
  await assert.rejects(s.put({ file: path.join(root, 'a.exe') }), /한글·워드·엑셀/);
  const first = await copyName(root, '2026-11-29', '가정통신문', '.hwp');
  assert.equal(path.basename(first), '2026-11-29 가정통신문.hwp');
  await fs.writeFile(first, 'x');
  assert.equal(path.basename(await copyName(root, '2026-11-29', '가정통신문', '.hwp')), '2026-11-29 가정통신문 (2).hwp');
});
