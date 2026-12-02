import test from 'node:test';
import assert from 'node:assert/strict';
import { initials, nameMatches, suggestNames, typedName } from '../src/names.mjs';

test('초성과 이름 일부로 찾는다', () => {
  assert.equal(initials('김하늘'), 'ㄱㅎㄴ');
  assert.ok(nameMatches('김하늘', 'ㄱㅎㄴ'));
  assert.ok(nameMatches('김하늘', 'ㅎㄴ'));
  assert.ok(nameMatches('김하늘', '김ㅎ'));
  assert.ok(nameMatches('김하늘', '하늘'));
  assert.ok(!nameMatches('김하늘', 'ㄱㅇ'));
  assert.ok(!nameMatches('김하늘', '박'));
  assert.ok(nameMatches('Kim Tae', 'kimt'));
});

test('최근에 고른 사람이 먼저, 이름이 그 글자로 시작하는 것이 먼저, 같은 이름은 한 번', () => {
  const recent = [{ name: '이김수', dept: null }, { name: '김하늘', dept: '연구부' }];
  const people = [{ name: '김하늘', dept: '연구부' }, { name: '김민수', dept: '교무부' }];
  assert.deepEqual(suggestNames('ㄱ', recent, people).map((p) => p.name), ['김하늘', '김민수', '이김수']);
  assert.deepEqual(suggestNames('', recent, people, 2).map((p) => p.name), ['이김수', '김하늘']);
});

test('초성만 친 것은 직접 친 이름으로 보지 않는다', () => {
  assert.equal(typedName('  정다은 '), '정다은');
  assert.equal(typedName('ㅈㄷㅇ'), '');
  assert.equal(typedName(''), '');
});
