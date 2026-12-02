import test from 'node:test';
import assert from 'node:assert/strict';
import { actionFor, FIXED_KEYS } from '../src/shortcuts.mjs';
import { APP_KEYS, buildAppKeymap } from '../src/keys.mjs';

const key = (code, extra = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, isComposing: false, ...extra });
const ctrl = (code, extra = {}) => key(code, { ctrlKey: true, ...extra });

test('기능마다 맞는 단축키가 연결된다', () => {
  assert.deepEqual(actionFor(ctrl('KeyN')), ['write']);
  assert.deepEqual(actionFor(ctrl('Digit3')), ['openLink', 2]);
  assert.deepEqual(actionFor(ctrl('Numpad9')), ['openLink', 8]);
  assert.deepEqual(actionFor(key('ArrowUp')), ['moveDay', -7]);
  assert.deepEqual(actionFor(key('F1')), ['help']);
});

test('글을 쓰는 중에는 방향키를 가로채지 않고 저장과 닫기는 먹는다', () => {
  assert.equal(actionFor(key('ArrowLeft'), true), null);
  assert.equal(actionFor(key('PageUp'), true), null);
  assert.deepEqual(actionFor(ctrl('KeyS'), true), ['save']);
  assert.deepEqual(actionFor(key('Escape'), true), ['back']);
});

test('한글 조합 중이거나 다른 조합키, 붙여넣기·복사는 건드리지 않는다', () => {
  assert.equal(actionFor(ctrl('KeyN', { isComposing: true })), null);
  assert.equal(actionFor(ctrl('KeyN', { altKey: true })), null);
  assert.equal(actionFor(ctrl('KeyN', { shiftKey: true })), null);
  for (const code of ['KeyV', 'KeyC', 'KeyX', 'KeyA', 'KeyZ']) assert.equal(actionFor(ctrl(code)), null);
  assert.equal(actionFor(key('KeyN')), null);
});

test('창을 닫고 옮기고 크기를 바꾸는 단축키가 연결된다', () => {
  assert.deepEqual(actionFor(ctrl('KeyQ')), ['quit']);
  assert.deepEqual(actionFor(ctrl('KeyM')), ['maximize']);
  assert.deepEqual(actionFor(ctrl('KeyD')), ['nextDisplay']);
  assert.deepEqual(actionFor(ctrl('Minus')), ['zoom', -1]);
  assert.deepEqual(actionFor(ctrl('Equal', { shiftKey: true })), ['zoom', 1]);
  assert.deepEqual(actionFor(ctrl('Digit0')), ['zoom', 0]);
  assert.deepEqual(actionFor(ctrl('ArrowLeft', { shiftKey: true })), ['layout', 'left-half']);
  assert.deepEqual(actionFor(ctrl('KeyB', { shiftKey: true })), ['drawer']);
  assert.deepEqual(actionFor(ctrl('KeyB')), ['addLink']);
  assert.deepEqual(actionFor(ctrl('KeyF', { shiftKey: true })), ['files']);
  assert.deepEqual(actionFor(ctrl('KeyF'), true), ['search']);
  // 글을 쓰는 중에는 단어 선택이 먼저다.
  assert.equal(actionFor(ctrl('ArrowLeft', { shiftKey: true }), true), null);
});

test('누르고 있어도 한 번만 실행되고, 날짜 이동은 이어진다', () => {
  assert.equal(actionFor(ctrl('KeyP', { repeat: true })), null);
  assert.equal(actionFor(ctrl('Digit1', { repeat: true })), null);
  assert.deepEqual(actionFor(key('ArrowRight', { repeat: true })), ['moveDay', 1]);
});

test('바꿀 수 있는 키와 바꿀 수 없는 키가 겹치지 않는다', () => {
  const keys = APP_KEYS.map((k) => k.def);
  assert.equal(new Set(keys).size, keys.length);
  const ids = APP_KEYS.map((k) => k.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(FIXED_KEYS.length > 0);
});

test('바꾼 키를 따르고, 원래 키는 더 이상 먹지 않는다', () => {
  const map = buildAppKeymap({ write: 'Control+J', search: 'Alt+S', help: 'F2' });
  assert.deepEqual(actionFor(ctrl('KeyJ'), false, map), ['write']);
  assert.equal(actionFor(ctrl('KeyN'), false, map), null);
  assert.deepEqual(actionFor(key('KeyS', { altKey: true }), false, map), ['search']);
  assert.deepEqual(actionFor(key('KeyS', { altKey: true }), true, map), ['search']);
  assert.deepEqual(actionFor(key('F2'), true, map), ['help']);
  assert.equal(actionFor(key('F1'), false, map), null);
  // 바꾸지 않은 키와 고정 키는 그대로
  assert.deepEqual(actionFor(ctrl('KeyS'), false, map), ['save']);
  assert.deepEqual(actionFor(ctrl('Digit2'), false, map), ['openLink', 1]);
  assert.deepEqual(actionFor(key('Escape'), true, map), ['back']);
});

test('Delete와 쉼표 같은 키도 바꿀 수 있고, Delete는 글을 쓰는 중에는 글자를 지운다', () => {
  assert.deepEqual(actionFor(ctrl('Comma')), ['settings']);
  assert.deepEqual(actionFor(key('Delete')), ['remove']);
  assert.equal(actionFor(key('Delete'), true), null);
  const map = buildAppKeymap({ remove: 'Shift+Delete', settings: 'Control+.' });
  assert.deepEqual(actionFor(key('Delete', { shiftKey: true }), false, map), ['remove']);
  assert.equal(actionFor(key('Delete'), false, map), null);
  assert.deepEqual(actionFor(ctrl('Period'), false, map), ['settings']);
});
